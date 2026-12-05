import { SUITABLE, SUITABLE_VECS } from '../data/airports.ts';
import type { Airport } from '../data/format.ts';
import { blockMinutes } from '../geo/blockTime.ts';
import { analyseLeg, requiredRule, type LegEtops } from '../geo/etops.ts';
import {
  distanceKm,
  finalCourse,
  initialCourse,
  midpoint,
  rhumbCourse,
  rhumbDistanceKm,
  toLatLon,
  toVec,
  type LatLon,
} from '../geo/geodesy.ts';

export interface Leg {
  from: Airport;
  to: Airport;
  km: number;
  initial: number;
  final: number;
  mid: LatLon;
  rhumbKm: number;
  rhumbCourse: number;
  blockMin: number;
}

export function buildLegs(stops: readonly Airport[]): Leg[] {
  const legs: Leg[] = [];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1]!;
    const to = stops[i]!;
    if (from.iata === to.iata) continue;
    const km = distanceKm(from, to);
    legs.push({
      from,
      to,
      km,
      initial: initialCourse(from, to),
      final: finalCourse(from, to),
      mid: midpoint(from, to),
      rhumbKm: rhumbDistanceKm(from, to),
      rhumbCourse: rhumbCourse(from, to),
      blockMin: blockMinutes(km),
    });
  }
  return legs;
}

export interface RouteEtops {
  legs: LegEtops[];
  gapKm: number;
  /** Worst diversion time anywhere on the route, minutes, and where. */
  worst: { minutes: number; km: number; point: LatLon; airport: Airport; leg: number } | null;
  required: ReturnType<typeof requiredRule>;
}

export function analyseRoute(legs: readonly Leg[], minutes: number, kt: number): RouteEtops {
  const out = legs.map((l) => analyseLeg(l.from, l.to, SUITABLE_VECS, minutes, kt));
  let worst: RouteEtops['worst'] = null;
  out.forEach((l, i) => {
    if (!worst || l.worst.minutes > worst.minutes)
      worst = { minutes: l.worst.minutes, km: l.worst.km, point: l.worst.point, airport: SUITABLE[l.worst.airport]!, leg: i };
  });
  const w = worst as RouteEtops['worst'];
  return {
    legs: out,
    gapKm: out.reduce((s, l) => s + l.gaps.reduce((t, g) => t + g.lengthKm, 0), 0),
    worst: w,
    required: w ? requiredRule(w.minutes) : 'none',
  };
}

/** A point to centre the map on: the normalised mean of points along every leg. */
export function routeCentre(stops: readonly Airport[], legs: readonly Leg[]): LatLon | null {
  if (!stops.length) return null;
  const pts: LatLon[] = legs.length ? legs.flatMap((l) => [l.from, l.mid, l.to]) : [...stops];
  const sum = pts.map(toVec).reduce<[number, number, number]>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  if (Math.hypot(...sum) < 1e-6) return legs[0]?.mid ?? stops[0]!;
  return toLatLon(sum);
}
