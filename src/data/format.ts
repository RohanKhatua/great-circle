/** Column order of src/data/airports.json (written by scripts/build-airports.ts). */
export const AIRPORT_FIELDS = [
  'iata',
  'icao',
  'name',
  'city',
  'country',
  'lat',
  'lon',
  'runwayM',
  'size',
] as const;

/** One airport as stored: compact positional array to keep the JSON small. */
export type AirportRow = [
  iata: string,
  icao: string,
  name: string,
  city: string,
  country: string,
  lat: number,
  lon: number,
  runwayM: number,
  size: 'L' | 'M' | 'S',
];

export interface Airport {
  iata: string;
  icao: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  /** Longest open, paved runway in metres (0 if none recorded). */
  runwayM: number;
  size: 'L' | 'M' | 'S';
}

export function fromRow(r: AirportRow): Airport {
  const [iata, icao, name, city, country, lat, lon, runwayM, size] = r;
  return { iata, icao, name, city, country, lat, lon, runwayM, size };
}
