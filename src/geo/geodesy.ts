/**
 * Spherical-earth geodesy, with no dependencies and no DOM.
 *
 * Model: a sphere of radius 6,371.0088 km (the IUGG mean earth radius R1).
 * Against the WGS-84 ellipsoid this is off by up to about 0.5% in distance
 * (typically 0.1–0.3% on long-haul routes) and a fraction of a degree in
 * course. That is well inside what a route-planning toy needs, and on a
 * sphere every question here has a closed-form answer: geodesics are great
 * circles, a "distance from an airport" area is a spherical cap, and where a
 * great circle enters and leaves a cap is a single trigonometric equation.
 *
 * Positions are handled as unit 3-vectors (n-vectors) internally. Angles
 * between them use atan2(|a×b|, a·b), which is accurate at every separation
 * (haversine loses precision near antipodes, acos near zero), and there is no
 * longitude wrap-around to special-case: the antimeridian and the poles are
 * ordinary points.
 */

export const EARTH_RADIUS_KM = 6371.0088;
export const KM_PER_NM = 1.852;
export const KM_PER_MI = 1.609344;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const TAU = 2 * Math.PI;

export interface LatLon {
  /** Degrees north, −90…90. */
  lat: number;
  /** Degrees east, −180…180. */
  lon: number;
}

export type Vec3 = readonly [number, number, number];

export function toVec({ lat, lon }: LatLon): Vec3 {
  const φ = lat * RAD;
  const λ = lon * RAD;
  return [Math.cos(φ) * Math.cos(λ), Math.cos(φ) * Math.sin(λ), Math.sin(φ)];
}

export function toLatLon(v: Vec3): LatLon {
  const [x, y, z] = v;
  return { lat: Math.atan2(z, Math.hypot(x, y)) * DEG, lon: Math.atan2(y, x) * DEG };
}

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const unit = (a: Vec3): Vec3 => scale(a, 1 / norm(a));

/** Wraps a longitude into −180…180. */
export function normLon(lon: number): number {
  const l = (((lon + 180) % 360) + 360) % 360 - 180;
  return l === -180 && lon > 0 ? 180 : l;
}

/** Central angle between two unit vectors, radians (0…π). */
export function angleBetween(a: Vec3, b: Vec3): number {
  return Math.atan2(norm(cross(a, b)), dot(a, b));
}

/** Great-circle distance in km. */
export function distanceKm(a: LatLon, b: LatLon): number {
  return angleBetween(toVec(a), toVec(b)) * EARTH_RADIUS_KM;
}

/**
 * Initial true course from a to b, degrees clockwise from true north (0…360).
 * Standard spherical formula: θ = atan2(sin Δλ cos φ2, cos φ1 sin φ2 − sin φ1 cos φ2 cos Δλ).
 */
export function initialCourse(a: LatLon, b: LatLon): number {
  const φ1 = a.lat * RAD;
  const φ2 = b.lat * RAD;
  const Δλ = (b.lon - a.lon) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) * DEG + 360) % 360;
}

/** True course on arrival at b: the reverse of the initial course from b, turned 180°. */
export function finalCourse(a: LatLon, b: LatLon): number {
  return (initialCourse(b, a) + 180) % 360;
}

/**
 * The great circle through a and b as an orthonormal frame: P(s) = a·cos s + u·sin s
 * runs along the path, s in radians from a (s = length at b). Undefined for
 * coincident or antipodal points, where the great circle is not unique; then
 * any perpendicular is chosen so callers still get a valid circle.
 */
export function arcFrame(a: Vec3, b: Vec3): { a: Vec3; u: Vec3; length: number } {
  const length = angleBetween(a, b);
  let u: Vec3 = add(b, scale(a, -dot(a, b)));
  if (norm(u) < 1e-12) {
    const helper: Vec3 = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    u = cross(cross(a, helper), a);
  }
  return { a, u: unit(u), length };
}

export function pointOnArc(frame: { a: Vec3; u: Vec3 }, s: number): Vec3 {
  return add(scale(frame.a, Math.cos(s)), scale(frame.u, Math.sin(s)));
}

/** The point a fraction f (0…1) of the way along the great circle from a to b. */
export function interpolate(a: LatLon, b: LatLon, f: number): LatLon {
  const frame = arcFrame(toVec(a), toVec(b));
  return toLatLon(pointOnArc(frame, f * frame.length));
}

export function midpoint(a: LatLon, b: LatLon): LatLon {
  return interpolate(a, b, 0.5);
}

/** Points along the great circle, at most `maxStepKm` apart, including both ends. */
export function greatCirclePoints(a: LatLon, b: LatLon, maxStepKm = 100): LatLon[] {
  const frame = arcFrame(toVec(a), toVec(b));
  const n = Math.max(1, Math.ceil((frame.length * EARTH_RADIUS_KM) / maxStepKm));
  return Array.from({ length: n + 1 }, (_, i) => toLatLon(pointOnArc(frame, (frame.length * i) / n)));
}

/** The point reached from p on initial course `courseDeg` after a central angle of `angle` radians. */
export function destination(p: LatLon, courseDeg: number, angle: number): LatLon {
  const φ1 = p.lat * RAD;
  const θ = courseDeg * RAD;
  const sinφ2 = Math.sin(φ1) * Math.cos(angle) + Math.cos(φ1) * Math.sin(angle) * Math.cos(θ);
  const φ2 = Math.asin(Math.max(-1, Math.min(1, sinφ2)));
  const λ2 =
    p.lon * RAD +
    Math.atan2(Math.sin(θ) * Math.sin(angle) * Math.cos(φ1), Math.cos(angle) - Math.sin(φ1) * sinφ2);
  return { lat: φ2 * DEG, lon: normLon(λ2 * DEG) };
}

/**
 * Boundary of the spherical cap of angular radius `radius` around `center`, as
 * a closed GeoJSON ring ([lon, lat] pairs). The ring runs clockwise when seen
 * from outside the sphere (courses 0°, 90°, 180°… in turn), which is the
 * orientation d3-geo and GeoJSON-on-a-sphere read as "the small side is
 * inside". It is correct across the antimeridian and around a pole because it
 * is just a list of points on the sphere; projections clip it themselves.
 */
export function capRing(center: LatLon, radius: number, segments = 64): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    const p = destination(center, (360 * i) / segments, radius);
    ring.push([p.lon, p.lat]);
  }
  ring.push(ring[0]!);
  return ring;
}

/**
 * Cross-track angle: how far `c` is from the great circle through the frame,
 * radians (0…π/2), measured to the nearest point of the full circle.
 */
export function crossTrackAngle(frame: { a: Vec3; u: Vec3 }, c: Vec3): number {
  return Math.acos(Math.min(1, Math.hypot(dot(frame.a, c), dot(frame.u, c))));
}

export type Interval = readonly [number, number];

/**
 * Where the arc s ∈ [0, frame.length] lies within angular distance `radius`
 * of `c`, as an interval of s, or null if it never does.
 *
 * On the path, c·P(s) = (c·a) cos s + (c·u) sin s = R cos(s − φ) with
 * R = hypot(c·a, c·u) and φ = atan2(c·u, c·a). Being inside the cap means
 * c·P(s) ≥ cos(radius), so s is within w = acos(cos(radius) / R) of φ (mod 2π).
 * R is the cosine of the cross-track angle, so R < cos(radius) is exactly
 * "the great circle passes outside the cap". Radius must be below π/2.
 */
export function capInterval(
  frame: { a: Vec3; u: Vec3; length: number },
  c: Vec3,
  radius: number,
): Interval | null {
  const ca = dot(frame.a, c);
  const cu = dot(frame.u, c);
  const R = Math.hypot(ca, cu);
  const cosr = Math.cos(radius);
  if (R < cosr || R === 0) return null;
  const w = Math.acos(Math.min(1, cosr / R));
  const φ = Math.atan2(cu, ca);
  let best: Interval | null = null;
  // The window [φ − w, φ + w] repeats every 2π; the arc is at most π long, so
  // looking at three copies finds every overlap. (A cap no wider than π/2
  // can't produce two separate overlaps with an arc shorter than π.)
  for (const k of [-1, 0, 1]) {
    const lo = Math.max(0, φ - w + k * TAU);
    const hi = Math.min(frame.length, φ + w + k * TAU);
    if (hi >= lo && (!best || hi - lo > best[1] - best[0])) best = [lo, hi];
  }
  return best;
}

/** Sorts and merges overlapping or touching intervals. */
export function unionIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + 1e-12) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

/** The parts of [0, length] not covered by `covered` (which must be a union). */
export function complement(covered: readonly Interval[], length: number): Interval[] {
  const gaps: Interval[] = [];
  let at = 0;
  for (const [lo, hi] of covered) {
    if (lo > at + 1e-9) gaps.push([at, Math.min(lo, length)]);
    at = Math.max(at, hi);
  }
  if (length > at + 1e-9) gaps.push([at, length]);
  return gaps;
}

/**
 * Which stretches of the arc a→b lie outside every cap of angular radius
 * `radius` around `centers` (the union of spherical circles). Exact: each
 * cap contributes one closed-form interval, the intervals are merged, and the
 * gaps are what is left. Returned in radians along the arc.
 */
export function arcGaps(
  a: LatLon,
  b: LatLon,
  centers: readonly Vec3[],
  radius: number,
): { length: number; covered: Interval[]; gaps: Interval[] } {
  const frame = arcFrame(toVec(a), toVec(b));
  const hits: Interval[] = [];
  for (const c of centers) {
    const iv = capInterval(frame, c, radius);
    if (iv) hits.push(iv);
  }
  const covered = unionIntervals(hits);
  return { length: frame.length, covered, gaps: complement(covered, frame.length) };
}

/** Whether p is within angular `radius` of any of `centers` (point-in-union). */
export function inAnyCap(p: LatLon, centers: readonly Vec3[], radius: number): boolean {
  const v = toVec(p);
  const cosr = Math.cos(radius);
  return centers.some((c) => dot(v, c) >= cosr);
}

/** Index and angular distance of the centre nearest to v. */
export function nearest(v: Vec3, centers: readonly Vec3[]): { index: number; angle: number } {
  let best = -2;
  let index = -1;
  for (let i = 0; i < centers.length; i++) {
    const d = dot(v, centers[i]!);
    if (d > best) {
      best = d;
      index = i;
    }
  }
  return { index, angle: index < 0 ? Math.PI : Math.acos(Math.min(1, best)) };
}

/**
 * The point of the arc a→b farthest from its nearest centre: the worst place
 * to have to divert from. The lower envelope of distances isn't unimodal, so
 * it is sampled every `stepKm` (error at most half a step) and then refined
 * by golden-section search inside the best sample's neighbourhood.
 */
export function farthestFromCenters(
  a: LatLon,
  b: LatLon,
  centers: readonly Vec3[],
  stepKm = 10,
): { s: number; angle: number; index: number; point: LatLon } {
  const frame = arcFrame(toVec(a), toVec(b));
  const n = Math.max(1, Math.ceil((frame.length * EARTH_RADIUS_KM) / stepKm));
  const h = frame.length / n;
  const at = (s: number) => nearest(pointOnArc(frame, s), centers);
  let bestS = 0;
  let best = at(0);
  for (let i = 1; i <= n; i++) {
    const r = at(i * h);
    if (r.angle > best.angle) {
      best = r;
      bestS = i * h;
    }
  }
  let lo = Math.max(0, bestS - h);
  let hi = Math.min(frame.length, bestS + h);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 30 && hi - lo > 1e-9; i++) {
    const m1 = hi - g * (hi - lo);
    const m2 = lo + g * (hi - lo);
    if (at(m1).angle < at(m2).angle) lo = m1;
    else hi = m2;
  }
  const s = (lo + hi) / 2;
  const refined = at(s);
  const final = refined.angle >= best.angle ? { s, ...refined } : { s: bestS, ...best };
  return { ...final, point: toLatLon(pointOnArc(frame, final.s)) };
}

// ── Rhumb lines (loxodromes): straight lines on a Mercator map ──────────────

const mercY = (φ: number) => Math.log(Math.tan(Math.PI / 4 + φ / 2));
const clampLat = (lat: number) => Math.max(-89.9, Math.min(89.9, lat));

/** Longitude difference b − a wrapped to the short way round (−180…180). */
function deltaLon(a: LatLon, b: LatLon): number {
  return normLon(b.lon - a.lon);
}

/** Length of the rhumb line (constant true course) from a to b, km. */
export function rhumbDistanceKm(a: LatLon, b: LatLon): number {
  const φ1 = clampLat(a.lat) * RAD;
  const φ2 = clampLat(b.lat) * RAD;
  const Δφ = φ2 - φ1;
  const Δψ = mercY(φ2) - mercY(φ1);
  const q = Math.abs(Δψ) > 1e-12 ? Δφ / Δψ : Math.cos(φ1);
  const Δλ = deltaLon(a, b) * RAD;
  return Math.hypot(Δφ, q * Δλ) * EARTH_RADIUS_KM;
}

/** The constant true course of the rhumb line from a to b, degrees. */
export function rhumbCourse(a: LatLon, b: LatLon): number {
  const Δψ = mercY(clampLat(b.lat) * RAD) - mercY(clampLat(a.lat) * RAD);
  return (Math.atan2(deltaLon(a, b) * RAD, Δψ) * DEG + 360) % 360;
}

/**
 * Points along the rhumb line, evenly spaced in Mercator y (or in longitude
 * for an east–west line). Longitudes are left unwrapped so consecutive points
 * never jump across the antimeridian; d3 normalises them when projecting.
 */
export function rhumbPoints(a: LatLon, b: LatLon, n = 128): [number, number][] {
  const φ1 = clampLat(a.lat) * RAD;
  const φ2 = clampLat(b.lat) * RAD;
  const ψ1 = mercY(φ1);
  const Δψ = mercY(φ2) - ψ1;
  const Δλ = deltaLon(a, b);
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    if (Math.abs(Δψ) < 1e-12) {
      pts.push([a.lon + f * Δλ, a.lat]);
      continue;
    }
    const ψ = ψ1 + f * Δψ;
    const φ = 2 * Math.atan(Math.exp(ψ)) - Math.PI / 2;
    pts.push([a.lon + f * Δλ, φ * DEG]);
  }
  return pts;
}
