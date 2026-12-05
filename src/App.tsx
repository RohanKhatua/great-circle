import { useEffect, useMemo, useState } from 'react';
import { MapCanvas } from './components/MapCanvas.tsx';
import { RouteInput } from './components/RouteInput.tsx';
import { AIRPORTS, AIRPORT_SOURCE, SUITABLE } from './data/airports.ts';
import type { Airport } from './data/format.ts';
import { byCode } from './data/search.ts';
import { BLOCK_MODEL, CRUISE_TAS_KT, formatDuration } from './geo/blockTime.ts';
import { DEFAULT_OEI_KT, ETOPS_RULES, MIN_RUNWAY_M, radiusAngle, radiusNm, type EtopsRule } from './geo/etops.ts';
import { fmtCourse, fmtInt, fmtKm, fmtLatLon, fmtMi, fmtNm } from './lib/format.ts';
import { analyseRoute, buildLegs, routeCentre, type Leg } from './lib/route.ts';
import { KT_MAX, KT_MIN, parseState, stateToSearch, type View } from './lib/url.ts';

const EXAMPLES: { codes: string[]; note: string }[] = [
  { codes: ['JFK', 'LHR'], note: 'over Newfoundland' },
  { codes: ['SIN', 'LHR', 'JFK'], note: 'two legs' },
  { codes: ['HNL', 'LAX'], note: 'the classic ETOPS leg' },
  { codes: ['SYD', 'SCL'], note: 'Southern Ocean' },
  { codes: ['SIN', 'EWR'], note: 'over the Pole' },
  { codes: ['PER', 'LHR'], note: 'non-stop' },
];

const VIEW_LABEL: Record<View, string> = { globe: 'Globe', mercator: 'Mercator', flat: 'Equirectangular' };

function resolve(codes: readonly string[]): Airport[] {
  return codes.map((c) => byCode(AIRPORTS, c)).filter((a): a is Airport => !!a);
}

export default function App() {
  const initial = useMemo(() => parseState(window.location.search), []);
  const [stops, setStops] = useState<Airport[]>(() => resolve(initial.codes));
  const [etops, setEtops] = useState<EtopsRule | null>(initial.etops);
  const [kt, setKt] = useState(initial.kt);
  const [view, setView] = useState<View>(initial.view);

  // Keep the URL shareable without filling the history with every keystroke.
  useEffect(() => {
    const search = stateToSearch({ codes: stops.map((a) => a.iata), etops, kt, view });
    if (search !== window.location.search) window.history.replaceState(null, '', search);
  }, [stops, etops, kt, view]);

  const legs = useMemo(() => buildLegs(stops), [stops]);
  const analysis = useMemo(() => (etops && legs.length ? analyseRoute(legs, etops, kt) : null), [legs, etops, kt]);
  const centre = useMemo(() => routeCentre(stops, legs), [stops, legs]);
  const radius = etops ? radiusAngle(etops, kt) : null;
  const totalKm = legs.reduce((s, l) => s + l.km, 0);
  const totalBlock = legs.reduce((s, l) => s + l.blockMin, 0);

  const label = legs.length
    ? `Map of ${stops.map((a) => a.iata).join(' to ')}: ${fmtKm(totalKm)} along great circles${
        analysis ? `; ${analysis.gapKm > 0 ? `${fmtKm(analysis.gapKm)} outside` : 'entirely inside'} the ${etops}-minute ETOPS area` : ''
      }.`
    : 'World map. Add two airports to draw a route.';

  return (
    <div className="page">
      <header className="masthead">
        <a className="brand" href="/" aria-label="Great Circle, home">
          <span className="brand-mark" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22">
              <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M3.5 15.5 C 8 5, 16 5, 20.5 15.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
            </svg>
          </span>
          Great Circle
        </a>
        <p className="tagline">Why long-haul flights curve, and where twin-jets may fly.</p>
      </header>

      <main className="layout">
        <section className="controls" aria-label="Route and ETOPS settings">
          <RouteInput stops={stops} onChange={setStops} />
          <div className="examples" aria-label="Examples">
            {EXAMPLES.map((ex) => (
              <button key={ex.codes.join('-')} type="button" className="example" onClick={() => setStops(resolve(ex.codes))}>
                <span className="example-codes">{ex.codes.join('–')}</span>
                <span className="example-note">{ex.note}</span>
              </button>
            ))}
          </div>

          <fieldset className="etops">
            <legend className="eyebrow">ETOPS diversion time</legend>
            <div className="segmented segmented--etops" role="radiogroup" aria-label="ETOPS minutes">
              {[null, ...ETOPS_RULES].map((m) => (
                <button
                  key={m ?? 'off'}
                  type="button"
                  role="radio"
                  aria-checked={etops === m}
                  className={etops === m ? 'is-on' : undefined}
                  onClick={() => setEtops(m)}
                >
                  {m ?? 'Off'}
                </button>
              ))}
            </div>
            <label className="speed">
              <span>
                One-engine cruise <output>{kt} kt</output>
                <span className="muted"> TAS, still air</span>
              </span>
              <input
                type="range"
                min={KT_MIN}
                max={KT_MAX}
                step={5}
                value={kt}
                onChange={(e) => setKt(Number(e.target.value))}
                disabled={!etops}
              />
            </label>
            <p className="hint">
              {etops ? (
                <>
                  {etops} min × {kt} kt = <strong>{fmtInt(radiusNm(etops, kt))} nm</strong> from any of {fmtInt(SUITABLE.length)}{' '}
                  airports with a paved runway of {fmtInt(MIN_RUNWAY_M)} m or more.{' '}
                  {kt !== DEFAULT_OEI_KT && (
                    <button type="button" className="linkish" onClick={() => setKt(DEFAULT_OEI_KT)}>
                      Reset to {DEFAULT_OEI_KT} kt
                    </button>
                  )}
                </>
              ) : (
                'Pick a time to shade where a twin-jet may fly.'
              )}
            </p>
          </fieldset>
        </section>

        <section className="chart" aria-label="Map">
          <div className="chart-bar">
            <div className="segmented" role="radiogroup" aria-label="Projection">
              {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? 'is-on' : undefined} onClick={() => setView(v)}>
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
            <ul className="legend" aria-label="Legend">
              <li>
                <i className="key key--gc" /> Great circle
              </li>
              <li>
                <i className="key key--rhumb" /> Straight on Mercator
              </li>
              {etops && (
                <>
                  <li>
                    <i className="key key--area" /> {etops}-min area
                  </li>
                  <li>
                    <i className="key key--gap" /> Outside it
                  </li>
                </>
              )}
            </ul>
          </div>
          <MapCanvas view={view} stops={stops} legs={legs} radius={radius} analysis={analysis} centre={centre} label={label} />
          <p className="caption">
            {view === 'globe' ? 'Drag to turn the globe. ' : 'Drag to pan. '}
            {view === 'mercator'
              ? 'On Mercator the dashed rhumb line looks straight and the great circle looks bent, but the great circle is the shorter one.'
              : 'The solid line is the shortest path over the sphere; the dashed one keeps a constant compass course.'}
          </p>
        </section>

        <section className="readout" aria-label="Route details" aria-live="polite">
          {legs.length === 0 ? (
            <p className="empty">Add at least two airports, or pick an example.</p>
          ) : (
            <>
              <dl className="totals">
                <div>
                  <dt>Distance</dt>
                  <dd>
                    {fmtKm(totalKm)}
                    <span>
                      {fmtNm(totalKm)} · {fmtMi(totalKm)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Block time, est.</dt>
                  <dd>
                    {formatDuration(totalBlock)}
                    <span>{legs.length > 1 ? `${legs.length} legs, no turnaround` : 'gate to gate, no wind'}</span>
                  </dd>
                </div>
              </dl>
              {analysis && etops && <EtopsVerdict analysis={analysis} etops={etops} kt={kt} legs={legs} />}
              <ol className="legs">
                {legs.map((l, i) => (
                  <LegCard key={`${l.from.iata}-${l.to.iata}-${i}`} leg={l} gaps={analysis?.legs[i]?.gaps ?? []} showEtops={!!etops} />
                ))}
              </ol>
            </>
          )}
        </section>
      </main>

      <Explainer />

      <footer className="footer">
        <p>
          Airports: <a href="https://ourairports.com/data/">OurAirports</a> (public domain), {AIRPORT_SOURCE.split(', ')[1]}. Land:{' '}
          <a href="https://www.naturalearthdata.com/">Natural Earth</a> (public domain) via{' '}
          <a href="https://github.com/topojson/world-atlas">world-atlas</a>. Not for flight planning.
        </p>
        <p>
          <a href="https://github.com/RohanKhatua/great-circle">Source</a> · Made by <a href="https://rohankhatua.dev">Rohan Khatua</a>
        </p>
      </footer>
    </div>
  );
}

function EtopsVerdict({ analysis, etops, kt, legs }: { analysis: NonNullable<ReturnType<typeof analyseRoute>>; etops: number; kt: number; legs: readonly Leg[] }) {
  const ok = analysis.gapKm === 0;
  const w = analysis.worst;
  const req = analysis.required;
  return (
    <div className={`verdict ${ok ? 'verdict--ok' : 'verdict--out'}`}>
      <p className="verdict-head">
        <span className="verdict-badge">{ok ? 'Inside' : 'Outside'}</span>
        {ok
          ? `Stays within ${etops} minutes of a suitable airport the whole way.`
          : `Leaves the ${etops}-minute area for ${fmtKm(analysis.gapKm)}.`}
      </p>
      {w && (
        <p>
          Farthest point from any alternate: <strong>{fmtNm(w.km)}</strong> from {w.airport.iata} ({w.airport.city || w.airport.name}), at{' '}
          {fmtLatLon(w.point)}
          {legs.length > 1 ? ` on ${legs[w.leg]!.from.iata}–${legs[w.leg]!.to.iata}` : ''}: <strong>{Math.round(w.minutes)} min</strong> at {kt} kt.{' '}
          {req === 'none'
            ? 'Within 60 minutes all the way, so no ETOPS approval is needed.'
            : req === 'beyond'
              ? 'Beyond every ETOPS approval: a twin could not fly this direct.'
              : <>A twin would need <strong>ETOPS {req}</strong> to fly it direct.</>}
        </p>
      )}
    </div>
  );
}

function LegCard({ leg, gaps, showEtops }: { leg: Leg; gaps: { fromKm: number; toKm: number; lengthKm: number; from: { lat: number; lon: number }; to: { lat: number; lon: number } }[]; showEtops: boolean }) {
  const extra = leg.rhumbKm - leg.km;
  return (
    <li className="leg">
      <h3 className="leg-title">
        <span className="code">{leg.from.iata}</span>
        <span aria-hidden>→</span>
        <span className="sr-only">to</span>
        <span className="code">{leg.to.iata}</span>
        <span className="leg-places">
          {leg.from.city || leg.from.name} to {leg.to.city || leg.to.name}
        </span>
      </h3>
      <dl className="facts">
        <div>
          <dt>Great circle</dt>
          <dd>
            {fmtKm(leg.km)} · {fmtNm(leg.km)} · {fmtMi(leg.km)}
          </dd>
        </div>
        <div>
          <dt>True course</dt>
          <dd>
            {fmtCourse(leg.initial)} out, {fmtCourse(leg.final)} in
          </dd>
        </div>
        <div>
          <dt>Midpoint</dt>
          <dd>{fmtLatLon(leg.mid)}</dd>
        </div>
        <div>
          <dt>Rhumb line</dt>
          <dd>
            {fmtKm(leg.rhumbKm)} on a constant {fmtCourse(leg.rhumbCourse)}
            {extra > 1 && (
              <span className="muted">
                {' '}
                (+{fmtInt(extra)} km, {((extra / leg.km) * 100).toFixed(1)}% longer)
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Block time, est.</dt>
          <dd>{formatDuration(leg.blockMin)}</dd>
        </div>
        {showEtops && (
          <div>
            <dt>Outside ETOPS area</dt>
            <dd>
              {gaps.length === 0
                ? 'Nowhere'
                : gaps.map((g, i) => (
                    <span key={i} className="gap">
                      {fmtInt(g.fromKm)}–{fmtInt(g.toKm)} km from {leg.from.iata} ({fmtInt(g.lengthKm)} km, {fmtLatLon(g.from)} to {fmtLatLon(g.to)})
                    </span>
                  ))}
            </dd>
          </div>
        )}
      </dl>
    </li>
  );
}

function Explainer() {
  return (
    <section className="explainer" aria-label="How it works">
      <article>
        <h2>Why the line curves</h2>
        <p>
          The shortest path between two points on a sphere is an arc of a <em>great circle</em>, the circle whose centre is the
          centre of the earth. Web maps use Mercator, which keeps compass directions straight by stretching the high latitudes, so
          the line that looks straight there (a <em>rhumb line</em>, constant course) is longer. New York to London on a straight
          Mercator line is about 220 km longer than the great circle, which heads north-east over Newfoundland first.
        </p>
        <p>
          Distances use a sphere of radius 6,371.0088 km (the mean earth radius), within about 0.5% of the WGS-84 ellipsoid.
          Positions are 3D unit vectors, so the poles and the 180th meridian need no special cases.
        </p>
      </article>
      <article>
        <h2>ETOPS, simplified</h2>
        <p>
          A twin-engine airliner must stay within a set time of a suitable diversion airport, flying on one engine. Beyond 60
          minutes it needs an ETOPS approval: 120, 180, 207, 240, 330 or 370 minutes. The shaded area is the union of a spherical
          circle around every airport with scheduled service and a paved runway of at least {fmtInt(MIN_RUNWAY_M)} m. Where the route
          enters and leaves each circle is solved exactly, so the striped stretches are not sampled guesses.
        </p>
        <p>
          The default {DEFAULT_OEI_KT} kt is a typical one-engine-inoperative true airspeed for a 787 or A350 after it drifts down
          to a lower altitude. Real ETOPS planning uses each operator's approved speed, wind, weather at the alternates and fuel
          scenarios. <strong>Not for flight planning.</strong>
        </p>
      </article>
      <article>
        <h2>Block time model</h2>
        <p>
          Gate to gate = {BLOCK_MODEL.taxiOutMin} min taxi out + {BLOCK_MODEL.climbMin} min climb ({BLOCK_MODEL.climbNm} nm) + cruise at
          Mach {BLOCK_MODEL.cruiseMach} ({Math.round(CRUISE_TAS_KT)} kt true at FL350, ISA) + {BLOCK_MODEL.descentMin} min descent (
          {BLOCK_MODEL.descentNm} nm) + {BLOCK_MODEL.taxiInMin} min taxi in, over a track {Math.round((BLOCK_MODEL.routeFactor - 1) * 100)}%
          longer than the great circle.
        </p>
        <p>
          It ignores wind, which matters most: the jet stream makes westbound transatlantic flights about an hour slower than
          eastbound ones, and airline schedules add padding. Treat it as a still-air estimate.
        </p>
      </article>
    </section>
  );
}
