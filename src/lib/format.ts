import { KM_PER_MI, KM_PER_NM, type LatLon } from '../geo/geodesy.ts';

const int = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

export const fmtInt = (n: number) => int.format(Math.round(n));
export const fmtKm = (km: number) => `${fmtInt(km)} km`;
export const fmtNm = (km: number) => `${fmtInt(km / KM_PER_NM)} nm`;
export const fmtMi = (km: number) => `${fmtInt(km / KM_PER_MI)} mi`;

/** True course as three digits, the way it is read on a chart: 051°. */
export const fmtCourse = (deg: number) => `${String(Math.round(deg) % 360).padStart(3, '0')}°`;

/** 51°28′N 000°28′W */
export function fmtLatLon({ lat, lon }: LatLon): string {
  const part = (v: number, pos: string, neg: string, pad: number) => {
    const a = Math.abs(v);
    let d = Math.floor(a);
    let m = Math.round((a - d) * 60);
    if (m === 60) {
      d += 1;
      m = 0;
    }
    return `${String(d).padStart(pad, '0')}°${String(m).padStart(2, '0')}′${v < 0 ? neg : pos}`;
  };
  return `${part(lat, 'N', 'S', 2)} ${part(lon, 'E', 'W', 3)}`;
}
