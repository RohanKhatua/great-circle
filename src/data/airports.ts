import { MIN_RUNWAY_M } from '../geo/etops.ts';
import { toVec, type Vec3 } from '../geo/geodesy.ts';
import data from './airports.json';
import { fromRow, type Airport, type AirportRow } from './format.ts';
import { buildIndex } from './search.ts';

export const AIRPORTS: readonly Airport[] = (data.rows as AirportRow[]).map(fromRow);
export const AIRPORT_SOURCE: string = data.source;
export const SEARCH_INDEX = buildIndex(AIRPORTS);

/** ETOPS alternates: scheduled service and a paved runway of 2,500 m or more. */
export const SUITABLE: readonly Airport[] = AIRPORTS.filter((a) => a.runwayM >= MIN_RUNWAY_M);
export const SUITABLE_VECS: readonly Vec3[] = SUITABLE.map(toVec);
