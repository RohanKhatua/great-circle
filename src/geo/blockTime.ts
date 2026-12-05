/**
 * Estimated block time (gate to gate) for a jet airliner, from distance alone.
 *
 *   block = taxi out + climb + cruise + descent + taxi in
 *
 * - Taxi: 16 min out, 8 min in (typical of a large hub; real values range
 *   from 5 to 40 min).
 * - Climb: 22 min covering 130 nm; descent and approach: 28 min covering
 *   120 nm.
 * - Cruise at Mach 0.85 at FL350 in the ISA atmosphere: the speed of sound at
 *   −54.3 °C is about 576 kt, so about 490 kt true airspeed.
 * - Flown track is 4% longer than the great circle (airways, departures and
 *   arrivals, and tracks chosen for wind).
 * - Legs shorter than climb + descent scale those phases down in proportion.
 *
 * It ignores wind, which is the biggest real effect: the jet stream makes
 * westbound transatlantic flights about an hour longer than eastbound ones.
 * Airline schedules also pad block times for delays.
 */
import { KM_PER_NM } from './geodesy.ts';

/** Speed of sound in knots at a temperature in kelvin (dry air, γ = 1.4). */
export function speedOfSoundKt(kelvin: number): number {
  return Math.sqrt(1.4 * 287.053 * kelvin) / 0.514444;
}

/** ISA temperature at a pressure altitude in feet (troposphere and lower stratosphere). */
export function isaKelvin(feet: number): number {
  return Math.max(216.65, 288.15 - 0.0019812 * feet);
}

export const BLOCK_MODEL = {
  taxiOutMin: 16,
  taxiInMin: 8,
  climbMin: 22,
  climbNm: 130,
  descentMin: 28,
  descentNm: 120,
  cruiseMach: 0.85,
  cruiseFeet: 35000,
  routeFactor: 1.04,
} as const;

export const CRUISE_TAS_KT = BLOCK_MODEL.cruiseMach * speedOfSoundKt(isaKelvin(BLOCK_MODEL.cruiseFeet));

export function blockMinutes(distanceKm: number): number {
  const m = BLOCK_MODEL;
  const trackNm = (distanceKm / KM_PER_NM) * m.routeFactor;
  const climbDescentNm = m.climbNm + m.descentNm;
  const climbDescentMin = m.climbMin + m.descentMin;
  const airborne =
    trackNm >= climbDescentNm
      ? climbDescentMin + ((trackNm - climbDescentNm) / CRUISE_TAS_KT) * 60
      : climbDescentMin * (trackNm / climbDescentNm);
  return m.taxiOutMin + airborne + m.taxiInMin;
}

export function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const min = total % 60;
  return h ? `${h} h ${String(min).padStart(2, '0')} min` : `${min} min`;
}
