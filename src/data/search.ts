/**
 * Fast fuzzy airport search over a few thousand airports, no dependencies.
 *
 * Ranking, best first: exact IATA, exact ICAO, IATA prefix, city prefix,
 * a word of the name starting with the query, substring anywhere, then a
 * subsequence match ("snfrncsco" → "San Francisco") scored by how tight it is.
 * Bigger airports (then longer runways) win ties, so "london" lists
 * Heathrow first and Southend last.
 */
import type { Airport } from './format.ts';

export interface Indexed {
  airport: Airport;
  hay: string;
  words: string[];
  city: string;
  bonus: number;
}

export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function buildIndex(airports: readonly Airport[]): Indexed[] {
  return airports.map((airport) => {
    const city = fold(airport.city);
    const name = fold(airport.name);
    return {
      airport,
      hay: `${airport.iata.toLowerCase()} ${airport.icao.toLowerCase()} ${city} ${name}`,
      words: `${city} ${name}`.split(/[^a-z0-9]+/).filter(Boolean),
      city,
      // Size first, then runway length as a rough proxy for the main hub.
      bonus: (airport.size === 'L' ? 30 : airport.size === 'M' ? 10 : 0) + Math.min(airport.runwayM, 5000) / 1000,
    };
  });
}

/** Subsequence score: higher for matches that are contiguous and early. 0 = no match. */
function subsequence(q: string, hay: string): number {
  let at = -1;
  let gaps = 0;
  for (const ch of q) {
    const next = hay.indexOf(ch, at + 1);
    if (next < 0) return 0;
    if (at >= 0) gaps += next - at - 1;
    at = next;
  }
  return Math.max(1, 100 - gaps * 3);
}

export function score(entry: Indexed, query: string): number {
  const q = fold(query.trim());
  if (!q) return 0;
  const { airport } = entry;
  const upper = q.toUpperCase();
  let s = 0;
  if (airport.iata === upper) s = 1000;
  else if (airport.icao === upper) s = 900;
  else if (q.length < 3 && airport.iata.startsWith(upper)) s = 450;
  else if (entry.city.startsWith(q)) s = 400;
  else if (entry.words.some((w) => w.startsWith(q))) s = 300;
  else if (entry.hay.includes(q)) s = 200;
  else s = subsequence(q.replace(/\s+/g, ''), entry.hay);
  return s ? s + entry.bonus : 0;
}

export function search(index: readonly Indexed[], query: string, limit = 8): Airport[] {
  const scored: { a: Airport; s: number }[] = [];
  for (const e of index) {
    const s = score(e, query);
    if (s) scored.push({ a: e.airport, s });
  }
  scored.sort((x, y) => y.s - x.s || x.a.iata.localeCompare(y.a.iata));
  return scored.slice(0, limit).map((x) => x.a);
}

/** Resolves a code from a URL (IATA or ICAO), exact matches only. */
export function byCode(airports: readonly Airport[], code: string): Airport | undefined {
  const c = code.trim().toUpperCase();
  return airports.find((a) => a.iata === c) ?? (c.length === 4 ? airports.find((a) => a.icao === c) : undefined);
}
