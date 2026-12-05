import { describe, expect, it } from 'vitest';
import data from '../src/data/airports.json';
import { fromRow, type Airport, type AirportRow } from '../src/data/format.ts';
import { buildIndex, byCode, search } from '../src/data/search.ts';
import { blockMinutes, CRUISE_TAS_KT } from '../src/geo/blockTime.ts';
import { analyseLeg, MIN_RUNWAY_M, radiusNm, requiredRule } from '../src/geo/etops.ts';
import { toVec } from '../src/geo/geodesy.ts';
import { parseState, stateToSearch } from '../src/lib/url.ts';

const airports: Airport[] = (data.rows as AirportRow[]).map(fromRow);
const suitable = airports.filter((a) => a.runwayM >= MIN_RUNWAY_M).map(toVec);
const get = (code: string) => byCode(airports, code)!;

describe('airport data', () => {
  it('has the big hubs with sensible runways', () => {
    expect(airports.length).toBeGreaterThan(3000);
    for (const code of ['JFK', 'LHR', 'SIN', 'SYD', 'SCL', 'HNL', 'DXB']) expect(get(code).runwayM).toBeGreaterThan(3000);
    expect(get('LCY').runwayM).toBeLessThan(MIN_RUNWAY_M);
  });
});

describe('search', () => {
  const index = buildIndex(airports);
  it('ranks exact codes first', () => {
    expect(search(index, 'lhr')[0]!.iata).toBe('LHR');
    expect(search(index, 'EGLL')[0]!.iata).toBe('LHR');
  });
  it('finds by city and name, big airports first, ignoring accents', () => {
    expect(search(index, 'london')[0]!.iata).toBe('LHR');
    expect(search(index, 'heathrow')[0]!.iata).toBe('LHR');
    expect(search(index, 'zurich')[0]!.iata).toBe('ZRH');
    expect(search(index, 'changi')[0]!.iata).toBe('SIN');
  });
  it('tolerates gaps (subsequence)', () => {
    expect(search(index, 'snfrncsco').map((a) => a.iata)).toContain('SFO');
  });
});

describe('ETOPS', () => {
  it('turns minutes and speed into a radius', () => {
    expect(radiusNm(180, 420)).toBe(1260);
  });

  it('HNL–LAX needs more than 60 minutes but fits in 180', () => {
    const [a, b] = [get('HNL'), get('LAX')];
    const at60 = analyseLeg(a, b, suitable, 60, 420);
    expect(at60.gaps).toHaveLength(1);
    expect(at60.gaps[0]!.lengthKm).toBeGreaterThan(2000);
    expect(analyseLeg(a, b, suitable, 180, 420).gaps).toHaveLength(0);
    expect(requiredRule(at60.worst.minutes)).toBe(180);
  });

  it('SYD–SCL is an ETOPS-330 route (the Southern Ocean has no alternates)', () => {
    const leg = analyseLeg(get('SYD'), get('SCL'), suitable, 180, 420);
    expect(leg.gaps.length).toBeGreaterThan(0);
    expect(requiredRule(leg.worst.minutes)).toBe(330);
  });

  it('gap ends are exactly one radius from the nearest airport', () => {
    const leg = analyseLeg(get('SYD'), get('SCL'), suitable, 180, 420);
    for (const gap of leg.gaps) {
      for (const p of [gap.from, gap.to]) {
        const v = toVec(p);
        const nearestKm = Math.min(...suitable.map((c) => Math.acos(Math.min(1, v[0] * c[0] + v[1] * c[1] + v[2] * c[2])))) * 6371.0088;
        expect(nearestKm / 1.852).toBeCloseTo(1260, 3);
      }
    }
  });

  it('JFK–LHR never needs more than ETOPS 120', () => {
    const leg = analyseLeg(get('JFK'), get('LHR'), suitable, 120, 420);
    expect(leg.gaps).toHaveLength(0);
  });

  it('maps worst-case minutes to approval levels', () => {
    expect(requiredRule(45)).toBe('none');
    expect(requiredRule(61)).toBe(120);
    expect(requiredRule(200)).toBe(207);
    expect(requiredRule(400)).toBe('beyond');
  });
});

describe('block time', () => {
  it('cruises at about 490 kt TAS', () => {
    expect(CRUISE_TAS_KT).toBeGreaterThan(485);
    expect(CRUISE_TAS_KT).toBeLessThan(495);
  });
  it('JFK–LHR comes out near seven hours', () => {
    const min = blockMinutes(5540);
    expect(min).toBeGreaterThan(6.5 * 60);
    expect(min).toBeLessThan(7.5 * 60);
  });
  it('grows monotonically, including short legs', () => {
    let last = 0;
    for (let km = 50; km < 16000; km += 50) {
      const m = blockMinutes(km);
      expect(m).toBeGreaterThan(last);
      last = m;
    }
  });
});

describe('url state', () => {
  it('round-trips', () => {
    const s = parseState('?r=SIN-LHR-JFK&etops=207&kt=400&view=mercator');
    expect(s).toEqual({ codes: ['SIN', 'LHR', 'JFK'], etops: 207, kt: 400, view: 'mercator' });
    expect(parseState(stateToSearch(s))).toEqual(s);
  });
  it('falls back on bad input', () => {
    const s = parseState('?r=<script>&etops=999&kt=9000&view=x');
    expect(s.codes).toEqual([]);
    expect(s.etops).toBe(180);
    expect(s.kt).toBe(480);
    expect(s.view).toBe('globe');
    expect(parseState('?etops=off').etops).toBeNull();
  });
});
