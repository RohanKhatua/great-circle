import { geoArea, geoContains, geoDistance } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_KM,
  KM_PER_NM,
  angleBetween,
  arcFrame,
  arcGaps,
  capInterval,
  capRing,
  complement,
  destination,
  distanceKm,
  farthestFromCenters,
  finalCourse,
  greatCirclePoints,
  inAnyCap,
  initialCourse,
  interpolate,
  midpoint,
  normLon,
  pointOnArc,
  rhumbCourse,
  rhumbDistanceKm,
  rhumbPoints,
  toLatLon,
  toVec,
  unionIntervals,
  type LatLon,
} from '../src/geo/geodesy.ts';

const JFK = { lat: 40.6394, lon: -73.7793 };
const LHR = { lat: 51.4707, lon: -0.4599 };
const SYD = { lat: -33.9461, lon: 151.177 };
const SCL = { lat: -33.3903, lon: -70.7947 };
const HKG = { lat: 22.3089, lon: 113.9146 };
const SIN = { lat: 1.3502, lon: 103.994 };
const EWR = { lat: 40.6925, lon: -74.1687 };
const RAD = Math.PI / 180;

/** Independent check: the textbook haversine formula. */
function haversineKm(a: LatLon, b: LatLon): number {
  const dφ = (b.lat - a.lat) * RAD;
  const dλ = (b.lon - a.lon) * RAD;
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dλ / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Deterministic pseudo-random numbers (mulberry32) so failures reproduce. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randomPoint = (r: () => number): LatLon => ({
  lat: (Math.asin(2 * r() - 1) * 180) / Math.PI,
  lon: r() * 360 - 180,
});

describe('distance', () => {
  it('JFK–LHR is about 5,540 km on the sphere', () => {
    // Ellipsoidal (Vincenty) distance is 5,555 km; the sphere is 0.3% short.
    expect(distanceKm(JFK, LHR)).toBeCloseTo(5540, -1);
    expect(distanceKm(JFK, LHR) / KM_PER_NM).toBeCloseTo(2991, -1);
  });

  it('SYD–SCL is about 11,340 km', () => {
    expect(distanceKm(SYD, SCL)).toBeGreaterThan(11300);
    expect(distanceKm(SYD, SCL)).toBeLessThan(11380);
  });

  it('agrees with haversine and with d3-geo everywhere', () => {
    const r = rng(1);
    for (let i = 0; i < 500; i++) {
      const a = randomPoint(r);
      const b = randomPoint(r);
      const d = distanceKm(a, b);
      expect(d).toBeCloseTo(haversineKm(a, b), 3);
      expect(d / EARTH_RADIUS_KM).toBeCloseTo(geoDistance([a.lon, a.lat], [b.lon, b.lat]), 9);
    }
  });

  it('is exact for quarter and half circles', () => {
    const quarter = (Math.PI / 2) * EARTH_RADIUS_KM;
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 90, lon: 0 })).toBeCloseTo(quarter, 6);
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(2 * quarter, 6);
    expect(distanceKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(EARTH_RADIUS_KM * RAD, 6);
  });
});

describe('course', () => {
  it('JFK–LHR leaves heading north-east and arrives heading east-south-east', () => {
    expect(initialCourse(JFK, LHR)).toBeCloseTo(51.4, 0);
    expect(finalCourse(JFK, LHR)).toBeCloseTo(107.9, 0);
  });

  it('is due east along the equator and due north to the pole', () => {
    expect(initialCourse({ lat: 0, lon: 10 }, { lat: 0, lon: 20 })).toBeCloseTo(90, 9);
    expect(initialCourse({ lat: 10, lon: 10 }, { lat: 89, lon: 10 })).toBeCloseTo(0, 9);
    expect(initialCourse({ lat: 0, lon: 179 }, { lat: 0, lon: -179 })).toBeCloseTo(90, 9);
  });

  it('final course is the reverse of the opposite initial course', () => {
    const r = rng(2);
    for (let i = 0; i < 200; i++) {
      const a = randomPoint(r);
      const b = randomPoint(r);
      expect(((finalCourse(a, b) - initialCourse(b, a) - 180 + 540) % 360) - 180).toBeCloseTo(0, 9);
    }
  });

  it('destination inverts course and distance', () => {
    const r = rng(3);
    for (let i = 0; i < 200; i++) {
      const a = randomPoint(r);
      const b = randomPoint(r);
      const p = destination(a, initialCourse(a, b), distanceKm(a, b) / EARTH_RADIUS_KM);
      expect(distanceKm(p, b)).toBeLessThan(1e-3);
    }
  });
});

describe('intermediate points', () => {
  it('midpoint is equidistant and on the path', () => {
    const m = midpoint(JFK, LHR);
    expect(distanceKm(JFK, m)).toBeCloseTo(distanceKm(m, LHR), 6);
    expect(distanceKm(JFK, m) + distanceKm(m, LHR)).toBeCloseTo(distanceKm(JFK, LHR), 6);
    // Well north of both ends: the "why over Newfoundland" point.
    expect(m.lat).toBeGreaterThan(51.47);
  });

  it('a trans-polar route crosses the pole', () => {
    const a = { lat: 60, lon: 10 };
    const b = { lat: 60, lon: -170 };
    expect(midpoint(a, b).lat).toBeCloseTo(90, 9);
    expect(distanceKm(a, b)).toBeCloseTo((60 * Math.PI * EARTH_RADIUS_KM) / 180, 6);
  });

  it('SIN–EWR passes within a few hundred km of the North Pole', () => {
    const maxLat = Math.max(...greatCirclePoints(SIN, EWR, 5).map((p) => p.lat));
    expect(maxLat).toBeGreaterThan(87);
    expect(maxLat).toBeLessThan(89);
  });

  it('SYD–SCL dips far south, to about 62°S', () => {
    const minLat = Math.min(...greatCirclePoints(SYD, SCL, 5).map((p) => p.lat));
    expect(minLat).toBeGreaterThan(-63);
    expect(minLat).toBeLessThan(-61);
  });

  it('points along the path are evenly spaced and include both ends', () => {
    const pts = greatCirclePoints(JFK, HKG, 250);
    expect(pts[0]!.lat).toBeCloseTo(JFK.lat, 9);
    expect(pts.at(-1)!.lon).toBeCloseTo(HKG.lon, 9);
    const step = distanceKm(pts[0]!, pts[1]!);
    expect(step).toBeLessThanOrEqual(250);
    for (let i = 1; i < pts.length; i++) expect(distanceKm(pts[i - 1]!, pts[i]!)).toBeCloseTo(step, 6);
  });

  it('interpolate matches d3-geo geoInterpolate', async () => {
    const { geoInterpolate } = await import('d3-geo');
    const f = geoInterpolate([SYD.lon, SYD.lat], [SCL.lon, SCL.lat]);
    for (const t of [0.1, 0.37, 0.5, 0.9]) {
      const [lon, lat] = f(t);
      const p = interpolate(SYD, SCL, t);
      expect(p.lat).toBeCloseTo(lat, 9);
      expect(normLon(p.lon - lon)).toBeCloseTo(0, 9);
    }
  });

  it('round-trips n-vectors', () => {
    const p = toLatLon(toVec({ lat: -45.5, lon: 179.9 }));
    expect(p.lat).toBeCloseTo(-45.5, 12);
    expect(p.lon).toBeCloseTo(179.9, 12);
  });
});

describe('spherical circles', () => {
  const cases: [string, LatLon, number][] = [
    ['mid-latitude', JFK, 15],
    ['across the antimeridian', { lat: -15, lon: 179 }, 20],
    ['around the North Pole', { lat: 80, lon: 40 }, 25],
    ['around the South Pole', { lat: -75, lon: -120 }, 30],
  ];
  for (const [name, c, deg] of cases) {
    it(`cap ring ${name}: every vertex on the circle, d3 sees the small side`, () => {
      const r = deg * RAD;
      const ring = capRing(c, r, 72);
      for (const [lon, lat] of ring) expect(distanceKm(c, { lat, lon }) / EARTH_RADIUS_KM).toBeCloseTo(r, 9);
      const polygon = { type: 'Polygon' as const, coordinates: [ring] };
      // Area of a cap is 2π(1 − cos r); the 72-gon is a hair smaller.
      const cap = 2 * Math.PI * (1 - Math.cos(r));
      expect(geoArea(polygon)).toBeLessThan(cap);
      expect(geoArea(polygon)).toBeGreaterThan(cap * 0.99);
      expect(geoContains(polygon, [c.lon, c.lat])).toBe(true);
      expect(geoContains(polygon, [c.lon + 180, -c.lat])).toBe(false);
    });
  }
});

describe('cap intervals on an arc', () => {
  it('matches brute-force sampling on random arcs and caps', () => {
    const r = rng(4);
    for (let i = 0; i < 300; i++) {
      const a = randomPoint(r);
      const b = randomPoint(r);
      const c = toVec(randomPoint(r));
      const radius = (5 + r() * 60) * RAD;
      const frame = arcFrame(toVec(a), toVec(b));
      const iv = capInterval(frame, c, radius);
      const n = 2000;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k <= n; k++) {
        const s = (frame.length * k) / n;
        if (angleBetween(pointOnArc(frame, s), c) <= radius) {
          lo = Math.min(lo, s);
          hi = Math.max(hi, s);
        }
      }
      const tol = frame.length / n + 1e-9;
      if (lo === Infinity) {
        // Sampling can miss a sliver shorter than one step.
        if (iv) expect(iv[1] - iv[0]).toBeLessThan(2 * tol);
      } else {
        expect(iv).not.toBeNull();
        expect(Math.abs(iv![0] - lo)).toBeLessThanOrEqual(tol);
        expect(Math.abs(iv![1] - hi)).toBeLessThanOrEqual(tol);
      }
    }
  });

  it('a cap centred on the path covers 2r of it', () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 0, lon: 90 };
    const iv = capInterval(arcFrame(toVec(a), toVec(b)), toVec({ lat: 0, lon: 45 }), 10 * RAD);
    expect(iv![0]).toBeCloseTo(35 * RAD, 9);
    expect(iv![1]).toBeCloseTo(55 * RAD, 9);
  });

  it('merges intervals and finds the gaps', () => {
    expect(unionIntervals([[3, 4], [0, 1], [0.5, 2]])).toEqual([[0, 2], [3, 4]]);
    expect(complement([[0, 2], [3, 4]], 5)).toEqual([[2, 3], [4, 5]]);
    expect(complement([], 5)).toEqual([[0, 5]]);
    expect(complement([[0, 5]], 5)).toEqual([]);
  });

  it('gaps along a route agree with point-in-union tests', () => {
    // Caps every 30° of longitude along the equator, 10° radius: the equator
    // from 0° to 120° is covered except 10–20°, 40–50°, 70–80°, 100–110°.
    const centers = [0, 30, 60, 90, 120].map((lon) => toVec({ lat: 0, lon }));
    const { gaps } = arcGaps({ lat: 0, lon: 0 }, { lat: 0, lon: 120 }, centers, 10 * RAD);
    expect(gaps.map(([lo, hi]) => [lo / RAD, hi / RAD].map((x) => Math.round(x * 1e6) / 1e6))).toEqual([
      [10, 20],
      [40, 50],
      [70, 80],
      [100, 110],
    ]);
    expect(inAnyCap({ lat: 0, lon: 15 }, centers, 10 * RAD)).toBe(false);
    expect(inAnyCap({ lat: 0, lon: 25 }, centers, 10 * RAD)).toBe(true);
  });

  it('works across the antimeridian and over the pole', () => {
    const across = arcGaps({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }, [toVec({ lat: 0, lon: 180 })], 5 * RAD);
    expect(across.gaps.map(([lo, hi]) => [lo / RAD, hi / RAD].map((x) => Math.round(x * 1e6) / 1e6))).toEqual([
      [0, 5],
      [15, 20],
    ]);
    const polar = arcGaps({ lat: 60, lon: 10 }, { lat: 60, lon: -170 }, [toVec({ lat: 90, lon: 0 })], 10 * RAD);
    expect(polar.gaps.map(([lo, hi]) => [lo / RAD, hi / RAD].map((x) => Math.round(x * 1e6) / 1e6))).toEqual([
      [0, 20],
      [40, 60],
    ]);
  });

  it('finds the point farthest from every centre', () => {
    const centers = [0, 60].map((lon) => toVec({ lat: 0, lon }));
    const worst = farthestFromCenters({ lat: 0, lon: 0 }, { lat: 0, lon: 60 }, centers, 50);
    expect(worst.point.lon).toBeCloseTo(30, 4);
    expect(worst.angle / RAD).toBeCloseTo(30, 4);
  });
});

describe('rhumb lines', () => {
  it('is the great circle along the equator and along a meridian', () => {
    const a = { lat: 0, lon: 10 };
    expect(rhumbDistanceKm(a, { lat: 0, lon: 70 })).toBeCloseTo(distanceKm(a, { lat: 0, lon: 70 }), 6);
    expect(rhumbDistanceKm(a, { lat: 50, lon: 10 })).toBeCloseTo(distanceKm(a, { lat: 50, lon: 10 }), 6);
  });

  it('runs along a parallel at constant course 090', () => {
    const a = { lat: 45, lon: 0 };
    const b = { lat: 45, lon: 90 };
    expect(rhumbDistanceKm(a, b)).toBeCloseTo(EARTH_RADIUS_KM * Math.cos(45 * RAD) * (Math.PI / 2), 6);
    expect(rhumbCourse(a, b)).toBeCloseTo(90, 9);
  });

  it('is longer than the great circle: JFK–LHR by about 220 km', () => {
    const extra = rhumbDistanceKm(JFK, LHR) - distanceKm(JFK, LHR);
    expect(extra).toBeGreaterThan(200);
    expect(extra).toBeLessThan(240);
  });

  it('takes the short way across the antimeridian', () => {
    const pts = rhumbPoints({ lat: 20, lon: 170 }, { lat: 30, lon: -170 }, 10);
    expect(pts.at(-1)![0]).toBeCloseTo(190, 9);
    expect(pts.at(-1)![1]).toBeCloseTo(30, 9);
  });
});
