/**
 * Shareable state in the query string:
 *   ?r=SIN-LHR-JFK&etops=180&kt=420&view=globe
 * `etops=off` hides the area. Unknown or invalid values fall back to defaults.
 */
import { DEFAULT_OEI_KT, ETOPS_RULES, type EtopsRule } from '../geo/etops.ts';

export const VIEWS = ['globe', 'mercator', 'flat'] as const;
export type View = (typeof VIEWS)[number];

export interface UrlState {
  codes: string[];
  etops: EtopsRule | null;
  kt: number;
  view: View;
}

export const DEFAULT_STATE: UrlState = { codes: ['JFK', 'LHR'], etops: 180, kt: DEFAULT_OEI_KT, view: 'globe' };
export const KT_MIN = 330;
export const KT_MAX = 480;

export function parseState(search: string): UrlState {
  const p = new URLSearchParams(search);
  const r = p.get('r');
  const codes = r
    ? r
        .split(/[-,\s]+/)
        .map((c) => c.trim().toUpperCase())
        .filter((c) => /^[A-Z0-9]{3,4}$/.test(c))
        .slice(0, 8)
    : DEFAULT_STATE.codes;
  const e = p.get('etops');
  const etopsNum = Number(e);
  const etops =
    e === 'off' ? null : (ETOPS_RULES as readonly number[]).includes(etopsNum) ? (etopsNum as EtopsRule) : DEFAULT_STATE.etops;
  const ktNum = Number(p.get('kt'));
  const kt = p.has('kt') && Number.isFinite(ktNum) ? Math.min(KT_MAX, Math.max(KT_MIN, Math.round(ktNum))) : DEFAULT_STATE.kt;
  const v = p.get('view');
  const view = (VIEWS as readonly string[]).includes(v ?? '') ? (v as View) : DEFAULT_STATE.view;
  return { codes, etops, kt, view };
}

export function stateToSearch(s: UrlState): string {
  const p = new URLSearchParams();
  if (s.codes.length) p.set('r', s.codes.join('-'));
  p.set('etops', s.etops === null ? 'off' : String(s.etops));
  if (s.kt !== DEFAULT_OEI_KT) p.set('kt', String(s.kt));
  if (s.view !== 'globe') p.set('view', s.view);
  return `?${p.toString()}`;
}
