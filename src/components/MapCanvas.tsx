import {
  geoDistance,
  geoEquirectangular,
  geoGraticule10,
  geoInterpolate,
  geoMercator,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import type { Feature, MultiPolygon } from 'geojson';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import { SUITABLE } from '../data/airports.ts';
import type { Airport } from '../data/format.ts';
import { capRing, greatCirclePoints, rhumbPoints, type LatLon } from '../geo/geodesy.ts';
import type { View } from '../lib/url.ts';
import type { Leg, RouteEtops } from '../lib/route.ts';

const INK = '#000000';
const PAPER = '#ffffff';
const LAND = '#e6e6e6';
const ETOPS_FILL = '#ffe896'; // taxiway yellow #ffc400, thinned on paper
const YELLOW = '#ffc400';
const MONO = '600 11px "JetBrains Mono", ui-monospace, Menlo, monospace';

type LandFeature = Feature<MultiPolygon>;
const toLand = (t: unknown): LandFeature => {
  const topo = t as Topology<{ land: GeometryCollection }>;
  return feature(topo, topo.objects.land) as unknown as LandFeature;
};
const LAND_110 = toLand(land110);
const GRATICULE = geoGraticule10();

interface Camera {
  lon: number;
  lat: number;
  zoom: number;
}

interface Props {
  view: View;
  stops: readonly Airport[];
  legs: readonly Leg[];
  /** ETOPS area radius in radians, or null when hidden. */
  radius: number | null;
  analysis: RouteEtops | null;
  centre: LatLon | null;
  label: string;
}

function heightFor(view: View, w: number): number {
  if (view === 'globe') return Math.round(Math.min(Math.max(w * 0.92, 340), 720));
  if (view === 'mercator') return Math.round(Math.min(w * 0.78, 760));
  return Math.round(w * 0.56);
}

function makeProjection(view: View, w: number, h: number, cam: Camera): GeoProjection {
  if (view === 'globe') {
    return geoOrthographic()
      .rotate([-cam.lon, -cam.lat])
      .scale((Math.min(w, h) / 2 - 10) * cam.zoom)
      .translate([w / 2, h / 2])
      .precision(0.4);
  }
  const p = view === 'mercator' ? geoMercator() : geoEquirectangular();
  return p
    .rotate([-cam.lon, 0])
    .center([0, cam.lat])
    .scale(((w - 2) / (2 * Math.PI)) * cam.zoom)
    .translate([w / 2, h / 2])
    .precision(0.4);
}

/**
 * The latitude a flat map may be centred on without showing empty space above
 * or below the world (Mercator is cut at 84°, where its y runs away).
 */
function clampFlatLat(view: View, lat: number, w: number, h: number, zoom: number): number {
  const s = ((w - 2) / (2 * Math.PI)) * zoom;
  const merc = view === 'mercator';
  const f = (φ: number) => (merc ? Math.log(Math.tan(Math.PI / 4 + φ / 2)) : φ);
  const inv = (y: number) => (merc ? 2 * Math.atan(Math.exp(y)) - Math.PI / 2 : y);
  const limit = (inv(Math.max(0, f(((merc ? 84 : 90) * Math.PI) / 180) - h / (2 * s))) * 180) / Math.PI;
  return Math.max(-limit, Math.min(limit, lat));
}

/** Centre and zoom a flat map on the route, so a short leg isn't a speck on a phone. */
function fitFlat(view: View, centre: LatLon, legs: readonly Leg[], w: number, h: number): Camera {
  const base = makeProjection(view, w, h, { lon: centre.lon, lat: 0, zoom: 1 });
  const pts = legs.flatMap((l) => greatCirclePoints(l.from, l.to, 200)).map((p) => base([p.lon, p.lat])!);
  if (!pts.length) return { lon: centre.lon, lat: clampFlatLat(view, centre.lat * 0.5, w, h, 1), zoom: 1 };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const bw = Math.max(1, Math.max(...xs) - Math.min(...xs));
  const bh = Math.max(1, Math.max(...ys) - Math.min(...ys));
  const zoom = Math.max(1, Math.min(6, (w * 0.7) / bw, (h * 0.6) / bh));
  const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const lat = base.invert!([w / 2, midY])![1];
  return { lon: centre.lon, lat: clampFlatLat(view, lat, w, h, zoom), zoom };
}

export function MapCanvas({ view, stops, legs, radius, analysis, centre, label }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const legsRef = useRef(legs);
  const [land50, setLand50] = useState<LandFeature | null>(null);
  const cam = useRef<Camera>({ lon: -40, lat: 45, zoom: 1 });
  const interacting = useRef(false);
  const frame = useRef(0);
  const drawRef = useRef<() => void>(() => {});
  const height = width ? heightFor(view, width) : 0;

  // Higher-resolution coastlines once the page is up; the 110m set draws
  // while dragging.
  useEffect(() => {
    let live = true;
    import('world-atlas/land-50m.json').then((m) => live && setLand50(toLand(m.default)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      widthRef.current = Math.floor(entry!.contentRect.width);
      setWidth(widthRef.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // One spherical cap per suitable airport. Drawn as one path: stroke every
  // circle thick, then fill them all on top. The fill hides the strokes
  // inside the union, leaving exactly the union's outline.
  const caps = useMemo(() => {
    if (radius === null) return null;
    const make = (n: number): MultiPolygon => ({
      type: 'MultiPolygon',
      coordinates: SUITABLE.map((a) => [capRing(a, radius, n)]),
    });
    return { fine: make(48), coarse: make(18) };
  }, [radius]);

  const rhumbs = useMemo(
    () => legs.map((l) => ({ type: 'LineString' as const, coordinates: rhumbPoints(l.from, l.to, 160) })),
    [legs],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const c = cam.current;
    const proj = makeProjection(view, width, height, c);
    const path = geoPath(proj, ctx);
    const quick = interacting.current;
    const stroke = (o: GeoPermissibleObjects, color: string, lw: number, dash: number[] = []) => {
      ctx.beginPath();
      path(o);
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Paper
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = PAPER;
    ctx.fill();

    // ETOPS area: union of spherical caps
    if (caps) {
      ctx.beginPath();
      path(quick ? caps.coarse : caps.fine);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = ETOPS_FILL;
      ctx.fill('nonzero');
    }

    // Land, multiplied so the ETOPS area still reads over it
    const land = !quick && land50 ? land50 : LAND_110;
    ctx.beginPath();
    path(land);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = LAND;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    stroke(GRATICULE, 'rgba(0,0,0,0.10)', 0.6);
    stroke(land, 'rgba(0,0,0,0.55)', 0.6);
    stroke({ type: 'Sphere' }, INK, 1.25);

    // Alternates
    if (caps && !quick) {
      path.pointRadius(1.3);
      ctx.beginPath();
      path({ type: 'MultiPoint', coordinates: SUITABLE.map((a) => [a.lon, a.lat]) });
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
    }

    // Rhumb lines: the straight line on a Mercator chart
    for (const r of rhumbs) stroke(r, 'rgba(0,0,0,0.6)', 1.25, [5, 4]);

    // Great circles, with a paper halo so they read over everything
    for (const l of legs) {
      const line = { type: 'LineString' as const, coordinates: [[l.from.lon, l.from.lat], [l.to.lon, l.to.lat]] };
      stroke(line, PAPER, 6);
      stroke(line, INK, 2.5);
    }

    // Stretches outside the ETOPS area: hazard stripes, black and yellow
    if (caps && analysis) {
      for (const leg of analysis.legs) {
        for (const g of leg.gaps) {
          const line = { type: 'LineString' as const, coordinates: [[g.from.lon, g.from.lat], [g.to.lon, g.to.lat]] };
          stroke(line, INK, 8);
          ctx.lineCap = 'butt';
          stroke(line, YELLOW, 4, [7, 7]);
          ctx.lineCap = 'round';
        }
      }
    }

    const centrePoint: [number, number] = [c.lon, c.lat];
    const visible = (lon: number, lat: number): [number, number] | null => {
      if (view === 'globe' && geoDistance([lon, lat], centrePoint) > Math.PI / 2 - 0.02) return null;
      const p = proj([lon, lat]);
      if (!p || p[0] < -20 || p[0] > width + 20 || p[1] < -20 || p[1] > height + 20) return null;
      return p;
    };

    const tag = (text: string, x: number, y: number, fill: string, color: string) => {
      ctx.font = MONO;
      const tw = ctx.measureText(text).width;
      const bx = Math.min(Math.max(x, 2), width - tw - 12);
      const by = Math.min(Math.max(y, 2), height - 20);
      ctx.fillStyle = fill;
      ctx.fillRect(bx, by, tw + 10, 18);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, tw + 9, 17);
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 5, by + 9.5);
    };

    // Leg midpoints
    for (const l of legs) {
      const p = visible(l.mid.lon, l.mid.lat);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 4.5, 0, Math.PI * 2);
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // The worst place to lose an engine
    if (caps && analysis?.worst) {
      const w = analysis.worst;
      const p = visible(w.point.lon, w.point.lat);
      if (p) {
        ctx.save();
        ctx.translate(p[0], p[1]);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = INK;
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
        tag(`${Math.round(w.minutes)} min to ${w.airport.iata}`, p[0] + 9, p[1] + 6, PAPER, INK);
      }
    }

    // Airports on the route
    stops.forEach((a) => {
      const p = visible(a.lon, a.lat);
      if (!p) return;
      ctx.fillStyle = INK;
      ctx.fillRect(p[0] - 4.5, p[1] - 4.5, 9, 9);
      ctx.fillStyle = PAPER;
      ctx.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3);
      tag(a.iata, p[0] + 8, p[1] - 24, YELLOW, INK);
    });
  }, [width, height, view, caps, land50, rhumbs, legs, analysis, stops]);

  const requestDraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      drawRef.current();
    });
  }, []);

  useLayoutEffect(() => {
    legsRef.current = legs;
    drawRef.current = draw;
    requestDraw();
  }, [draw, requestDraw, legs]);

  // Fly to the route when it (or the view) changes.
  const anim = useRef(0);
  const ready = width > 0;
  useEffect(() => {
    // Read the width through a ref: resizing should not re-centre the map.
    const width = widthRef.current;
    if (!centre || !ready) return;
    const from = { ...cam.current };
    const targetLat = view === 'globe' ? Math.max(-60, Math.min(60, centre.lat)) : 0;
    const to: Camera =
      view === 'globe'
        ? { lon: centre.lon, lat: targetLat, zoom: 1 }
        : fitFlat(view, centre, legsRef.current, width, heightFor(view, width));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const interp = geoInterpolate([from.lon, from.lat], [to.lon, to.lat]);
    const start = performance.now();
    const duration = reduce ? 0 : 750;
    cancelAnimationFrame(anim.current);
    const step = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const [lon, lat] = view === 'globe' ? interp(e) : [from.lon + ((to.lon - from.lon + 540) % 360 - 180) * e, from.lat + (to.lat - from.lat) * e];
      cam.current = { lon, lat, zoom: from.zoom + (to.zoom - from.zoom) * e };
      interacting.current = t < 1;
      drawRef.current();
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(anim.current);
  }, [centre, view, ready]);

  // Drag to rotate (globe) or pan (flat maps).
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const idleTimer = useRef(0);
  const onPointerDown = (e: React.PointerEvent) => {
    cancelAnimationFrame(anim.current);
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    const proj = makeProjection(view, width, height, cam.current);
    const degPerPx = 180 / Math.PI / proj.scale();
    const c = cam.current;
    c.lon = ((c.lon - dx * degPerPx + 540) % 360) - 180;
    c.lat =
      view === 'globe'
        ? Math.max(-90, Math.min(90, c.lat + dy * degPerPx))
        : clampFlatLat(view, c.lat + dy * degPerPx, width, height, c.zoom);
    interacting.current = true;
    requestDraw();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      interacting.current = false;
      requestDraw();
    }, 120);
  };

  const zoomBy = (f: number) => {
    const c = cam.current;
    c.zoom = Math.max(1, Math.min(8, c.zoom * f));
    if (view !== 'globe') c.lat = clampFlatLat(view, c.lat, width, height, c.zoom);
    requestDraw();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const c = cam.current;
    const step = 10 / c.zoom;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => (c.lon -= step),
      ArrowRight: () => (c.lon += step),
      ArrowUp: () => (c.lat = Math.min(90, c.lat + step)),
      ArrowDown: () => (c.lat = Math.max(-90, c.lat - step)),
      '+': () => zoomBy(1.4),
      '=': () => zoomBy(1.4),
      '-': () => zoomBy(1 / 1.4),
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    m();
    if (view !== 'globe') c.lat = clampFlatLat(view, c.lat, width, height, c.zoom);
    requestDraw();
  };

  return (
    <div className="map" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className={`map-canvas map-canvas--${view}`}
        style={{ width: '100%', height }}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      />
      <div className="map-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomBy(1.5)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out">
          −
        </button>
      </div>
    </div>
  );
}
