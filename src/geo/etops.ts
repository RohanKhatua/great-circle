/**
 * A simplified ETOPS check: is every point of the route within N minutes'
 * flying, at the one-engine-inoperative cruise speed in still air, of a
 * suitable airport?
 *
 * Simplifications (this is an illustration, not flight planning):
 * - "Suitable" = scheduled service and an open, paved runway of at least
 *   2,500 m in OurAirports. Real suitability also depends on weather minima,
 *   fire cover, opening hours and the operator's approvals.
 * - Diversion distance is the great-circle distance in still air, ISA. Real
 *   operators use the approved OEI speed at the drift-down altitude, and
 *   winds; the area is then "equal-time", not "equal-distance".
 * - The threshold is the 60-minute rule for twins; 120/180/207/240/330/370
 *   minutes are the standard approval levels.
 */
import {
  EARTH_RADIUS_KM,
  KM_PER_NM,
  arcGaps,
  farthestFromCenters,
  interpolate,
  type LatLon,
  type Vec3,
} from './geodesy.ts';

export const ETOPS_RULES = [60, 120, 180, 207, 240, 330, 370] as const;
export type EtopsRule = (typeof ETOPS_RULES)[number];

/**
 * Default one-engine-inoperative TAS. A 787 or A350 diverting on one engine
 * drifts down to around FL200 and flies roughly Mach 0.70–0.75, about
 * 400–440 kt true; operators file a specific figure, often near 420 kt.
 */
export const DEFAULT_OEI_KT = 420;
export const MIN_RUNWAY_M = 2500;

export function radiusNm(minutes: number, kt: number): number {
  return (kt * minutes) / 60;
}

/** Angular radius (radians) of the area reachable in `minutes` at `kt`. */
export function radiusAngle(minutes: number, kt: number): number {
  return (radiusNm(minutes, kt) * KM_PER_NM) / EARTH_RADIUS_KM;
}

export interface Gap {
  fromKm: number;
  toKm: number;
  lengthKm: number;
  from: LatLon;
  to: LatLon;
}

export interface LegEtops {
  lengthKm: number;
  gaps: Gap[];
  /** The point of the leg farthest from any suitable airport. */
  worst: { point: LatLon; km: number; airport: number; minutes: number; alongKm: number };
}

export function analyseLeg(
  a: LatLon,
  b: LatLon,
  centers: readonly Vec3[],
  minutes: number,
  kt: number,
): LegEtops {
  const { length, gaps } = arcGaps(a, b, centers, radiusAngle(minutes, kt));
  const toKm = (s: number) => s * EARTH_RADIUS_KM;
  const worst = farthestFromCenters(a, b, centers);
  const worstKm = toKm(worst.angle);
  return {
    lengthKm: toKm(length),
    gaps: gaps.map(([lo, hi]) => ({
      fromKm: toKm(lo),
      toKm: toKm(hi),
      lengthKm: toKm(hi - lo),
      from: interpolate(a, b, length ? lo / length : 0),
      to: interpolate(a, b, length ? hi / length : 0),
    })),
    worst: {
      point: worst.point,
      km: worstKm,
      airport: worst.index,
      minutes: (worstKm / KM_PER_NM / kt) * 60,
      alongKm: toKm(worst.s),
    },
  };
}

/** The smallest standard ETOPS approval that covers `minutes`, or null for "none needed" / "beyond 370". */
export function requiredRule(minutes: number): EtopsRule | 'none' | 'beyond' {
  if (minutes <= 60) return 'none';
  return ETOPS_RULES.find((r) => r >= minutes) ?? 'beyond';
}
