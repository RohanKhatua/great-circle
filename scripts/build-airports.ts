/**
 * Builds src/data/airports.json from OurAirports (public domain).
 *
 *   bun run airports                        # downloads the latest CSVs
 *   bun run airports -- airports.csv runways.csv   # or uses local copies
 *
 * Keeps airports that have an IATA code and scheduled passenger service, and
 * records each one's longest open, paved runway so the app can decide which
 * airports count as ETOPS diversion alternates. The output is committed, so
 * the app never fetches airport data at runtime.
 */
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AIRPORT_FIELDS, type AirportRow } from '../src/data/format.ts';

const BASE = 'https://davidmegginson.github.io/ourairports-data';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/data/airports.json');

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function records(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

// OurAirports surfaces are free text ("ASP", "ASPH-G", "Concrete", "PEM"...).
const PAVED = /asp|conc|^con$|pem|bit|tar|paved|cement|beton|asfalt|macadam/i;
const UNPAVED = /grass|gravel|grvl|turf|dirt|sand|earth|water|clay|coral|laterite|soil/i;

async function load(arg: string | undefined, name: string): Promise<string> {
  if (arg) return readFile(arg, 'utf8');
  const res = await fetch(`${BASE}/${name}`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.text();
}

async function main() {
  const [airportsArg, runwaysArg] = process.argv.slice(2);
  const airports = records(await load(airportsArg, 'airports.csv'));
  const runways = records(await load(runwaysArg, 'runways.csv'));

  const longestPaved = new Map<string, number>();
  for (const r of runways) {
    if (r.closed === '1') continue;
    if (!PAVED.test(r.surface ?? '') || UNPAVED.test(r.surface ?? '')) continue;
    const ft = Number(r.length_ft);
    if (!Number.isFinite(ft) || ft <= 0) continue;
    const m = Math.round(ft * 0.3048);
    const id = r.airport_ref ?? '';
    if (m > (longestPaved.get(id) ?? 0)) longestPaved.set(id, m);
  }

  const SIZE: Record<string, string> = { large_airport: 'L', medium_airport: 'M', small_airport: 'S' };
  const seen = new Set<string>();
  const rows: AirportRow[] = [];
  for (const a of airports) {
    const iata = (a.iata_code ?? '').trim().toUpperCase();
    const size = SIZE[a.type ?? ''];
    if (!/^[A-Z]{3}$/.test(iata) || !size || a.scheduled_service !== 'yes') continue;
    if (seen.has(iata)) continue; // first one wins; duplicates are data errors
    const lat = Number(a.latitude_deg);
    const lon = Number(a.longitude_deg);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    seen.add(iata);
    const icao = (a.icao_code || a.gps_code || '').trim().toUpperCase();
    rows.push([
      iata,
      /^[A-Z0-9]{4}$/.test(icao) ? icao : '',
      (a.name ?? '').trim(),
      (a.municipality ?? '').trim(),
      a.iso_country ?? '',
      Math.round(lat * 1e4) / 1e4,
      Math.round(lon * 1e4) / 1e4,
      longestPaved.get(a.id ?? '') ?? 0,
      size as AirportRow[8],
    ]);
  }
  rows.sort((x, y) => x[0].localeCompare(y[0]));

  const json = `{"fields":${JSON.stringify(AIRPORT_FIELDS)},"source":"OurAirports (public domain), ${new Date().toISOString().slice(0, 10)}","rows":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
  writeFileSync(OUT, json);
  const suitable = rows.filter((r) => r[7] >= 2500).length;
  console.log(`${rows.length} airports, ${suitable} with a paved runway of 2,500 m or more -> ${OUT}`);
}

if (import.meta.main) await main();
