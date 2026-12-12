// Leaflet maps over live CARTO / OpenStreetMap tiles, with the real TLC taxi-zone polygons.
/* global L, topojson */
import { ZONE, fmt, esc, nice } from './state.js';
import { seqRamp, divRamp, css, isDark } from './charts.js';

export const GEO = { features: [], byId: {}, centroid: {}, boroughs: null, congestion: null };
export const AIRPORTS = [
  { name: 'JFK Airport', lat: 40.6413, lon: -73.7781 },
  { name: 'LaGuardia Airport', lat: 40.7769, lon: -73.874 },
  { name: 'Newark Airport (EWR)', lat: 40.6895, lon: -74.1745 },
];

export async function loadGeo() {
  const topo = await (await fetch('data/zones.topo.json')).json();
  const key = Object.keys(topo.objects)[0];
  const obj = topo.objects[key];
  const fc = topojson.feature(topo, obj);
  GEO.features = fc.features.map(f => ({ ...f, id: f.properties.location_i }));
  GEO.features.forEach(f => {
    GEO.byId[f.id] = f;
    GEO.centroid[f.id] = centroid(f.geometry);
  });
  // Dissolve zones into real borough outlines.
  const byBoro = {};
  obj.geometries.forEach(g => { (byBoro[g.properties.borough] ||= []).push(g); });
  GEO.boroughs = {
    type: 'FeatureCollection',
    features: Object.entries(byBoro).map(([b, gs]) => ({ type: 'Feature', properties: { borough: b }, geometry: topojson.merge(topo, gs) })),
  };
  // Manhattan south of 96th St (congestion-surcharge area): Manhattan zones whose centroid lies south of
  // the 96th St line (Riverside Dr → FDR Dr). Excludes the harbour islands.
  const a = [-73.9722, 40.7943], b = [-73.9442, 40.7844];
  const side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const south = side([-74.01, 40.70]) > 0;
  const cz = obj.geometries.filter(g => g.properties.borough === 'Manhattan' && ![103, 104, 105].includes(g.properties.location_i)
    && (side(GEO.centroid[g.properties.location_i].slice().reverse()) > 0) === south);
  GEO.congestion = { type: 'Feature', properties: {}, geometry: topojson.merge(topo, cz) };
  GEO.congestionIds = new Set(cz.map(g => g.properties.location_i));
  return GEO;
}

// Area-weighted centroid of the largest polygon. Returns [lat, lon].
function centroid(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best = null, bestA = -1;
  for (const p of polys) {
    const ring = p[0]; let A = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      A += f; cx += (ring[j][0] + ring[i][0]) * f; cy += (ring[j][1] + ring[i][1]) * f;
    }
    if (Math.abs(A) > bestA) { bestA = Math.abs(A); best = [cy / (3 * A), cx / (3 * A)]; }
  }
  return best;
}

// Keyless public basemaps (CARTO's CDN now watermarks requests without an API key).
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const esriAttr = 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Esri, HERE, Garmin, &copy; OpenStreetMap contributors';
function tiles() {
  const osmAttr = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  return {
    'Light gray canvas': L.tileLayer(`${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { attribution: esriAttr, maxZoom: 16 }),
    'Dark gray canvas': L.tileLayer(`${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { attribution: esriAttr, maxZoom: 16 }),
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: osmAttr, maxZoom: 19 }),
    'Satellite imagery': L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 18 }),
  };
}
function labelLayer(map) {
  if (!map.getPane('labels')) { map.createPane('labels'); map.getPane('labels').style.zIndex = 450; map.getPane('labels').style.pointerEvents = 'none'; }
  const dark = isDark();
  return L.tileLayer(`${ESRI}/Canvas/World_${dark ? 'Dark' : 'Light'}_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { pane: 'labels', maxZoom: 16, opacity: 0.9 });
}

const live = new Set();
export function disposeMaps() { live.forEach(m => { try { m.remove(); } catch (e) {} }); live.clear(); }

/** Quantile breaks → colour function. diverging uses symmetric breaks around 0. */
export function scale(values, diverging = false) {
  const v = values.filter(x => x != null && isFinite(x));
  if (!v.length) return { color: () => css('--surface-2'), breaks: [], ramp: [] };
  if (diverging) {
    const ramp = divRamp();
    const half = (ramp.length - 1) / 2;
    const abs = v.map(Math.abs).sort((a, b) => a - b);
    const qa = p => abs[Math.min(abs.length - 1, Math.floor(p * abs.length))];
    // Round the cut points so the legend reads 500 / 2K / 10K rather than 653 / 1,796 / 10.3K.
    const steps = [nice(qa(0.15)), nice(qa(0.5)), nice(qa(0.85)), abs[abs.length - 1]];
    for (let i = 1; i < 3; i++) if (steps[i] <= steps[i - 1]) steps[i] = steps[i - 1] * 1.5;
    const color = x => {
      if (x == null || !isFinite(x)) return css('--surface-2');
      if (Math.abs(x) <= steps[0]) return ramp[half];
      let i = steps.findIndex(s => Math.abs(x) <= s); if (i < 0) i = steps.length - 1;
      return x < 0 ? ramp[half - i] : ramp[half + i];
    };
    return { color, ramp, diverging: true, steps };
  }
  const full = seqRamp();
  const s = [...v].sort((a, b) => a - b);
  // Quantile cut points rounded to nice numbers; duplicates collapse, and the ramp is thinned to match.
  const cuts = [];
  for (let i = 1; i < full.length; i++) {
    const c = nice(s[Math.min(s.length - 1, Math.floor(i / full.length * s.length))]);
    if (c > s[0] && c < s[s.length - 1] && !cuts.includes(c) && (!cuts.length || c > cuts[cuts.length - 1])) cuts.push(c);
  }
  const breaks = [...cuts, s[s.length - 1]];
  const ramp = breaks.length === full.length ? full : breaks.map((_, i) => full[Math.round(i * (full.length - 1) / Math.max(1, breaks.length - 1))]);
  const color = x => {
    if (x == null || !isFinite(x)) return css('--surface-2');
    let i = breaks.findIndex(b => x <= b); if (i < 0) i = ramp.length - 1;
    return ramp[i];
  };
  return { color, breaks, ramp, min: s[0] };
}

/**
 * Create a zone map.
 * opts: { onZone(id, ev), layers: {flows, boroughs, airports, congestion} default visibility, zoomControl }
 */
export function zoneMap(el, opts = {}) {
  const map = L.map(el, { zoomControl: true, attributionControl: true, preferCanvas: false, zoomSnap: 0.25 }).setView([40.70, -73.94], 10.25);
  live.add(map);
  const t = tiles();
  const baseName = isDark() ? 'Dark gray canvas' : 'Light gray canvas';
  t[baseName].addTo(map);
  const labels = labelLayer(map);
  labels.addTo(map);

  let values = {}, sc = null, fmtV = v => fmt.n(v), label = '', selected = null, compare = null, extraTip = () => '';
  const zoneLayer = L.geoJSON({ type: 'FeatureCollection', features: GEO.features }, {
    style: f => styleFor(f.id),
    onEachFeature: (f, layer) => {
      layer.on('mouseover', e => { e.target.setStyle({ weight: 2.5, color: css('--text') }); e.target.bringToFront(); });
      layer.on('mouseout', e => { e.target.setStyle(styleFor(f.id)); if (f.id !== selected && f.id !== compare) e.target.bringToBack(); });
      layer.on('click', e => opts.onZone && opts.onZone(f.id, e.originalEvent));
      layer.bindTooltip(() => {
        const z = ZONE[f.id] || {};
        const v = values[f.id];
        return `<b>${esc(z.zone)}</b><br><span class="k">${esc(z.borough)} · ${esc(z.service_zone)}</span><br>${esc(label)}: <b>${v == null ? 'no trips' : fmtV(v)}</b>${extraTip(f.id)}<br><span class="k">Click to filter · Shift-click to compare</span>`;
      }, { sticky: true, direction: 'top', offset: [0, -8], className: 'leaflet-tip' });
    },
  }).addTo(map);

  function styleFor(id) {
    const v = values[id];
    const isSel = id === selected, isCmp = id === compare;
    return {
      fillColor: sc ? sc.color(v) : css('--surface-2'),
      fillOpacity: v == null ? 0.15 : 0.78,
      color: isSel ? css('--text') : isCmp ? css('--s2') : css('--surface'),
      weight: isSel || isCmp ? 3 : 0.6,
      dashArray: isCmp ? '6 4' : null,
    };
  }

  const boroughLayer = L.geoJSON(GEO.boroughs, { style: { color: css('--text-2'), weight: 1.6, fill: false, opacity: 0.9 }, interactive: false });
  const congestionLayer = L.geoJSON(GEO.congestion, { style: { color: css('--s8'), weight: 2.2, dashArray: '6 5', fill: true, fillOpacity: 0.04, fillColor: css('--s8') }, interactive: false });
  const airportLayer = L.layerGroup(AIRPORTS.map(a => L.circleMarker([a.lat, a.lon], { radius: 8, color: css('--surface'), weight: 2, fillColor: css('--s7'), fillOpacity: 1 })
    .bindTooltip(`✈ ${a.name}`, { direction: 'right', offset: [8, 0], className: 'leaflet-tip' })));
  const flowLayer = L.layerGroup();

  const L0 = { boroughs: true, airports: true, congestion: false, flows: false, ...(opts.layers || {}) };
  if (L0.boroughs) boroughLayer.addTo(map);
  if (L0.airports) airportLayer.addTo(map);
  if (L0.congestion) congestionLayer.addTo(map);
  if (L0.flows) flowLayer.addTo(map);
  L.control.layers(t, {
    'Place labels': labels,
    'Origin→destination flows': flowLayer,
    'Borough outlines': boroughLayer,
    'Airports': airportLayer,
    'Congestion zone (Manhattan < 96th St)': congestionLayer,
  }, { collapsed: true, position: 'topright' }).addTo(map);

  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => {
    const d = L.DomUtil.create('div', 'legend'); d.id = el.id + '-legend';
    L.DomEvent.disableClickPropagation(d);
    d.addEventListener('click', e => { if (e.target.closest('.ttl')) { d.classList.toggle('min'); e.target.closest('.ttl').setAttribute('aria-expanded', !d.classList.contains('min')); } });
    return d;
  };
  legend.addTo(map);

  function renderLegend() {
    const d = document.getElementById(el.id + '-legend');
    if (!d || !sc) return;
    if (!sc.ramp.length) { d.innerHTML = `<div class="ttl">${esc(label)}</div><div>No data</div>`; return; }
    let rows;
    if (sc.diverging) {
      const st = sc.steps, a = x => fmt.n(Math.abs(x));
      rows = [[sc.ramp[1], `outflow > ${a(st[2])}`], [sc.ramp[2], `outflow ${a(st[1])}–${a(st[2])}`], [sc.ramp[3], `outflow ${a(st[0])}–${a(st[1])}`], [sc.ramp[4], `balanced (±${a(st[0])})`],
        [sc.ramp[5], `inflow ${a(st[0])}–${a(st[1])}`], [sc.ramp[6], `inflow ${a(st[1])}–${a(st[2])}`], [sc.ramp[7], `inflow > ${a(st[2])}`]];
    } else {
      const b = sc.breaks, n = b.length;
      rows = sc.ramp.map((c, i) => [c, n === 1 ? `up to ${fmtV(b[0])}` : i === 0 ? `under ${fmtV(b[0])}` : i === n - 1 ? `${fmtV(b[n - 2])} and up` : `${fmtV(b[i - 1])} – ${fmtV(b[i])}`]);
    }
    d.innerHTML = `<button class="ttl" type="button" aria-expanded="${!d.classList.contains('min')}" title="Show or hide the legend">${esc(label)} <span aria-hidden="true">▾</span></button>` + rows.map(([c, l]) => `<div class="row"><span class="sw" style="background:${c}"></span>${l}</div>`).join('') + `<div class="row"><span class="sw" style="background:${css('--surface-2')};opacity:.5"></span>no trips</div>`;
  }

  const api = {
    map,
    setValues(v, { label: lb, format, diverging = false, tip, domain } = {}) {
      values = v; label = lb || ''; fmtV = format || fmtV; extraTip = tip || (() => '');
      sc = scale(domain || Object.values(v), diverging);
      zoneLayer.setStyle(f => styleFor(f.id));
      renderLegend();
      el.dispatchEvent(new CustomEvent('chart:updated', { bubbles: true }));
    },
    setSelected(id, cmp = null) {
      selected = id; compare = cmp;
      zoneLayer.eachLayer(l => { l.setStyle(styleFor(l.feature.id)); if (l.feature.id === id || l.feature.id === cmp) l.bringToFront(); });
    },
    flyTo(id) {
      const l = zoneLayer.getLayers().find(x => x.feature.id === id);
      if (l) map.flyToBounds(l.getBounds(), { maxZoom: 13, padding: [40, 40], duration: 0.8 });
    },
    fitAll() { map.fitBounds(zoneLayer.getBounds(), { padding: [10, 10] }); },
    setFlows(list, { color } = {}) {
      flowLayer.clearLayers();
      if (!list.length) return;
      const max = Math.max(...list.map(f => f.n));
      const col = color || css('--s2');
      list.forEach(f => {
        const a = GEO.centroid[f.pu], b = GEO.centroid[f.dz];
        if (!a || !b || f.pu === f.dz) return;
        const pts = curve(a, b);
        const w = 1 + 7 * Math.sqrt(f.n / max);
        L.polyline(pts, { color: col, weight: w, opacity: 0.75, lineCap: 'round' })
          .bindTooltip(`<b>${esc(ZONE[f.pu]?.zone)} → ${esc(ZONE[f.dz]?.zone)}</b><br>${fmt.int(f.n)} trips · ${fmt.usd(f.rev)}`, { sticky: true, className: 'leaflet-tip' })
          .addTo(flowLayer);
        L.circleMarker(b, { radius: 2 + w / 2, color: col, weight: 0, fillOpacity: 0.95 }).addTo(flowLayer);
      });
    },
    showFlows(on) { if (on) flowLayer.addTo(map); else flowLayer.remove(); },
    flowsVisible: () => map.hasLayer(flowLayer),
    pick: (id, ev) => opts.onZone && opts.onZone(id, ev),
    /** Current values as rows, for CSV export and the table view. */
    rows() {
      const rows = Object.entries(values).filter(([id]) => ZONE[id]).map(([id, v]) => ({ id: +id, zone: ZONE[id].zone, borough: ZONE[id].borough, v }));
      rows.sort((a, b) => b.v - a.v);
      return { cols: [{ key: 'id', label: 'Zone ID', num: true, fmt: x => x }, { key: 'zone', label: 'Zone' }, { key: 'borough', label: 'Borough' }, { key: 'v', label: label || 'Value', num: true, fmt: x => fmtV(x) }], rows };
    },
  };
  el.__map = api;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Map of NYC taxi zones. Arrow keys pan, plus and minus zoom. Use the Table button above the map for a keyboard-friendly list of every zone.');
  map.on('overlayadd overlayremove', () => opts.onLayers && opts.onLayers());
  const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  ro.observe(el);
  map.on('unload', () => ro.disconnect());
  setTimeout(() => map.invalidateSize(), 50);
  return api;
}

// Quadratic Bézier between centroids, bowed to the right of travel so A→B and B→A separate.
function curve(a, b, n = 20) {
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[1] - a[1], dy = b[0] - a[0];
  const ctrl = [mid[0] - dx * 0.18, mid[1] + dy * 0.18];
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0], u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1]]);
  }
  return out;
}
