# Great Circle

**Why long-haul flights curve, and where twin-jets may fly.** Live at
[gc.rohankhatua.dev](https://gc.rohankhatua.dev).

Type two or more airports (IATA or ICAO codes, cities or names) and see:

- the **great-circle route** on a draggable globe, a Mercator map or an
  equirectangular map, next to the **rhumb line** that looks straight on
  Mercator (the "why does my flight go over Greenland" moment), with distance
  in km, nm and mi, initial and final true course, and the midpoint;
- the **ETOPS area**: everywhere within 60, 120, 180, 207, 240, 330 or 370
  minutes of a suitable airport at a one-engine-inoperative cruise speed,
  whether the direct route stays inside it, which stretches leave it, the
  point farthest from any alternate and the ETOPS approval the route needs;
- an **estimated block time** from a simple, documented model;
- **multi-leg routes** (`SIN-LHR-JFK`) and **shareable URLs**
  (`?r=SYD-SCL&etops=180&kt=420&view=mercator`).

> Not for flight planning. Everything below is a deliberate simplification.

## The maths

All geodesy lives in [`src/geo/geodesy.ts`](src/geo/geodesy.ts): pure
functions with no dependencies, tested in [`test/`](test/).

- **Earth model.** A sphere of radius 6,371.0088 km (the IUGG mean radius).
  Compared with the WGS-84 ellipsoid, distances are off by up to about 0.5%
  (JFK–LHR comes out at 5,540 km against Vincenty's 5,555 km). In exchange,
  every question has a closed-form answer.
- **Positions as unit vectors** (n-vectors). Distance is
  `atan2(|a×b|, a·b)`, accurate at every separation (haversine loses precision
  near antipodes, `acos` near zero), and the poles and the 180th meridian are
  ordinary points with no special cases.
- **Great circles.** Intermediate points by spherical interpolation in the
  plane of the two points; initial course by the standard formula, final
  course as the reverse of the initial course from the other end.
- **Rhumb lines.** Straight in Mercator's `y = ln tan(π/4 + φ/2)`; the length
  uses the usual `q = Δφ/Δψ` stretch factor, taking the short way across the
  antimeridian.
- **Spherical circles.** Each "within N minutes of an airport" area is a cap.
  Its boundary is built from destination points at evenly spaced courses, in
  the clockwise order d3-geo reads as "the small side is inside", so it
  projects correctly across the antimeridian and around the poles. The tests
  check this with d3's own `geoArea` and `geoContains`.
- **Where the route leaves the area, exactly.** Along the path
  `P(s) = a cos s + u sin s`, being inside the cap around `c` means
  `(c·a) cos s + (c·u) sin s ≥ cos r`, which is `R cos(s − φ) ≥ cos r`: one
  closed-form interval per airport. The intervals are merged and the gaps are
  what's left, so the striped stretches on the map are solved, not sampled.
- **The worst place to divert from.** The point of the route farthest from its
  nearest alternate is sampled every 10 km and refined by golden-section
  search; it sets the ETOPS approval the route would need.
- **Drawing the union.** All caps go into one canvas path: stroked thick, then
  filled on top. The fill hides every stroke inside the union and leaves just
  its outline, with no polygon clipping library.

## ETOPS, simplified

- **Suitable airport** = scheduled service and an open, paved runway of at
  least 2,500 m in OurAirports. Real suitability also depends on weather
  minima, rescue and fire cover, opening hours and the operator's approvals.
- **Diversion distance** is still-air, ISA, great-circle distance at a
  one-engine-inoperative true airspeed. The default **420 kt** is typical of a
  787 or A350 after drifting down to a lower altitude; operators file their own
  approved figure, and real areas account for wind.
- **Thresholds**: 60 minutes is the limit without an approval for twins;
  120/180/207/240/330/370 are the standard approval levels.

## Block time model

`16 min taxi out + 22 min climb (130 nm) + cruise at Mach 0.85 (about 490 kt
TAS at FL350, ISA) + 28 min descent (120 nm) + 8 min taxi in`, over a track
4% longer than the great circle; legs shorter than climb plus descent scale
those phases down. It ignores wind (the jet stream alone makes westbound
transatlantic flights about an hour slower) and schedule padding. See
[`src/geo/blockTime.ts`](src/geo/blockTime.ts).

## Data and licences

- **Airports and runways:** [OurAirports](https://ourairports.com/data/),
  public domain. [`scripts/build-airports.ts`](scripts/build-airports.ts)
  keeps airports with an IATA code and scheduled service and records each
  one's longest open, paved runway, into the compact, committed
  `src/data/airports.json`. Refresh it with `bun run airports`.
- **Land:** [Natural Earth](https://www.naturalearthdata.com/), public domain,
  via [world-atlas](https://github.com/topojson/world-atlas) TopoJSON (110m
  while dragging, 50m at rest).
- No map tiles and no API keys.

## Run it

```sh
bun install
bun dev          # http://localhost:5173
bun run test     # vitest: geodesy, ETOPS, block time, search, URL state
bun run lint && bun run type-check
bun run build    # static site in dist/
```

Stack: Vite, React, TypeScript, d3-geo on canvas. Deployed as static assets on
Cloudflare Workers (no Worker script): every push to `main` runs
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which runs the
checks and `bun run deploy` (`vite build && wrangler deploy`).
