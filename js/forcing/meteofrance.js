// Données climatologiques horaires de Météo-France (data.gouv.fr, licence Etalab 2.0).
// Un fichier CSV.gz par département (séparateur « ; »), horodatage AAAAMMJJHH en UTC.
// Champs utilisés : T (°C), U (%), FF (m/s), DD (°), RR1 (mm/h), GLO (J/cm² sur l'heure),
// PSTAT (hPa), NEIGETOT (hauteur de neige totale, cm).
// Le service est appelé directement depuis le navigateur (CORS ouvert).

const DATASET = 'https://www.data.gouv.fr/api/1/datasets/donnees-climatologiques-de-base-horaires/';
export const MEASURES = ['T', 'U', 'FF', 'DD', 'RR1', 'GLO', 'PSTAT', 'NEIGETOT', 'TW', 'TD',
  'HNEIGEF', 'HNEIGEFI1', 'HNEIGEFI3', 'TSNEIGE', 'ESNEIGE', 'CHARGENEIGE', 'T10', 'T20', 'T50', 'T100',
  'DIR', 'DIF', 'INFRAR', 'WW'];
export const FIELDS = ['NUM_POSTE', 'NOM_USUEL', 'LAT', 'LON', 'ALTI', 'AAAAMMJJHH', ...MEASURES, ...MEASURES.map(f => 'Q' + f)];

const num = (s) => {
  if (s == null) return null;
  const v = s.trim();
  if (v === '') return null;
  const x = Number(v.replace(',', '.'));
  return Number.isFinite(x) ? x : null;
};
// AAAAMMJJHH (UTC) → ms
export const stampMF = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10));
// aaaa-mm-jj → AAAAMMJJ00 (borne comparable aux horodatages)
const key = (iso, hh) => iso.replaceAll('-', '') + hh;

// Analyseur ligne à ligne : garde les lignes de la période [start, end] (aaaa-mm-jj, inclus).
export function makeMFParser(start, end, { near, onRow } = {}) {
  const lo = key(start, '00'), hi = key(end, '23');
  let idx = null;
  const rows = [];
  return {
    rows,
    line(l) {
      if (!l) return;
      const c = l.split(';');
      if (!idx) { idx = Object.fromEntries(FIELDS.map((f) => [f, c.indexOf(f)])); return; }
      const d = c[idx.AAAAMMJJHH];
      if (!d || d < lo || d > hi) return;
      if (near && haversine(near.lat, near.lon, num(c[idx.LAT]), num(c[idx.LON])) > near.km) return;
      const r = { id: c[idx.NUM_POSTE], d, nom: c[idx.NOM_USUEL] };
      r.lat = num(c[idx.LAT]); r.lon = num(c[idx.LON]); r.alt = num(c[idx.ALTI]);
      r.quality = {};
      for (const f of MEASURES) {
        const value = num(c[idx[f]]);
        if (value == null) continue;
        const q = num(c[idx['Q' + f]]);
        if (q != null) r.quality[f] = q;
        if (q == null || [0, 1, 9].includes(q)) r[f] = value;
      }
      if (onRow) onRow(r, c, idx); else rows.push(r);
    },
  };
}
export function parseMFHourly(text, start, end) {
  const p = makeMFParser(start, end);
  for (const l of text.split(/\r?\n/)) p.line(l);
  return p.rows;
}

// Département d'un point (API Géo de l'État).
export async function departementOf(lat, lon, signal) {
  const r = await fetch(`https://geo.api.gouv.fr/communes?lat=${lat}&lon=${lon}&fields=codeDepartement&format=json`, { signal });
  if (!r.ok) throw new Error(`geo.api.gouv.fr ${r.status}`);
  const j = await r.json();
  if (!j.length) throw new Error('mfNoDept');
  return j[0].codeDepartement;
}

// Départements que touche le cercle de recherche (rayon km) : celui du point, plus ceux de 16 points
// répartis à mi-distance et à la distance de recherche. Près d'une limite départementale (fréquent en
// montagne : les Aravis séparent la Savoie de la Haute-Savoie), la station la plus proche peut être
// dans le département voisin. Les points hors de France sont ignorés.
export async function departementsAround(lat, lon, km = 40, signal) {
  const pts = [[lat, lon]];
  const dLat = km / 111.32, dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (const f of [0.5, 1]) for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    pts.push([lat + f * dLat * Math.cos(a), lon + f * dLon * Math.sin(a)]);
  }
  // un point hors de France (mfNoDept) est ignoré ; une erreur réseau sur le point lui-même est remontée
  const found = await Promise.all(pts.map(([la, lo], i) => departementOf(la.toFixed(5), lo.toFixed(5), signal).catch((e) => {
    if (signal?.aborted) throw e;
    if (i === 0 && e.message !== 'mfNoDept') throw e;
    return null;
  })));
  const deps = [...new Set(found.filter(Boolean))];
  if (!deps.length) throw new Error('mfNoDept');
  // le département du point d'abord
  return found[0] ? [found[0], ...deps.filter((d) => d !== found[0])] : deps;
}

// Fichiers du département couvrant la période (le nom du fichier « latest » change à chaque saison).
export async function deptFiles(dep, start, end, signal) {
  const r = await fetch(DATASET, { signal });
  if (!r.ok) throw new Error(`data.gouv.fr ${r.status}`);
  const ds = await r.json();
  const y0 = +start.slice(0, 4), y1 = +end.slice(0, 4);
  return ds.resources
    .filter((res) => new RegExp(`/H_${dep}_`).test(res.url) && /\.csv\.gz$/.test(res.url))
    .map((res) => {
      // H_74_2010-2019, H_74_previous-2020-2024, H_74_latest-2025-2026
      const m = res.url.match(/(\d{4})-(\d{4})\.csv\.gz$/);
      return { url: res.url, from: m ? +m[1] : 0, to: m ? +m[2] : 9999, size: res.filesize };
    })
    .filter((f) => f.to >= y0 && f.from <= y1);
}

// Même filtre qualité pour les archives préparées et les flux départementaux.
export async function readMFStream(body, parser, { signal, onProgress } = {}) {
  const reader = body.pipeThrough(new DecompressionStream('gzip'), { signal })
    .pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', n = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buf + value).split('\n');
      buf = lines.pop();
      for (const l of lines) parser.line(l.replace(/\r$/, ''));
      if (++n % 50 === 0) onProgress?.(parser.rows.length);
    }
    parser.line(buf);
  } finally { await reader.cancel().catch(() => {}); }
}

export async function loadDeptsHourly(deps, start, end, onProgress = () => {}, options) {
  const rows = [];
  for (const dep of deps) {
    const result = await loadDeptHourly(dep, start, end, n => onProgress(dep, rows.length + n), options);
    for (const row of result) rows.push(row);
  }
  return rows;
}

export async function loadDeptHourly(dep, start, end, onProgress, { near, signal, onRow } = {}) {
  const files = await deptFiles(dep, start, end, signal);
  if (!files.length) throw new Error('mfNoFile');
  const rows = [];
  for (const f of files) {
    let res;
    try { res = await fetch(f.url, { signal }); }
    catch (err) {
      if (signal?.aborted) throw err;
      res = await fetch(f.url, { signal });
    }
    if (!res.ok) throw new Error(`Météo-France ${res.status}`);
    const p = makeMFParser(start, end, { near, onRow });
    await readMFStream(res.body, p, { signal, onProgress });
    for (const row of p.rows) rows.push(row);
  }
  return rows;
}

export const haversine = (a, b, c, d) => {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// Stations du fichier proches du point, avec la couverture de chaque variable sur la période.
export function stationsNear(rows, lat, lon, start, end, maxKm = 40, minCover = 0.5) {
  const st = new Map();
  for (const r of rows) {
    let s = st.get(r.id);
    if (!s) { s = { id: r.id, nom: r.nom, lat: r.lat, lon: r.lon, alt: r.alt, n: {} }; st.set(r.id, s); }
    for (const f of MEASURES) if (r[f] != null) s.n[f] = (s.n[f] || 0) + 1;
  }
  return rankStations([...st.values()], lat, lon, start, end, maxKm, minCover);
}

export function rankStations(stations, lat, lon, start, end, maxKm = 40, minCover = .5) {
  const hours = Math.round((Date.parse(end) - Date.parse(start)) / 3600e3) + 24;
  return stations
    .map((s) => ({
      ...s, dist: haversine(lat, lon, s.lat, s.lon),
      cover: Object.fromEntries(MEASURES.map((f) => [f, Math.min(1, (s.n[f] || 0) / hours)])),
    }))
    .filter((s) => s.dist <= maxKm && (s.cover.T >= minCover || s.cover.NEIGETOT >= minCover) && (s.n.T || s.n.NEIGETOT))
    .sort((a, b) => a.dist - b.dist);
}

// Enregistrements horaires d'une station, dans les unités du simulateur.
export function stationRecords(rows, id) {
  return rows.filter((r) => r.id === id).map((r) => ({
    t: stampMF(r.d),
    quality: r.quality, TA: r.T ?? null, RH: r.U ?? null, VW: r.FF ?? null, DW: r.DD ?? null, PSUM: r.RR1 ?? null,
    TW: r.TW, TD: r.TD, TSS: r.TSNEIGE, ESNEIGE: r.ESNEIGE, WW: r.WW, loadObs: r.CHARGENEIGE,
    HN1: r.HNEIGEFI1, HN3: r.HNEIGEFI3, HN6: r.HNEIGEF, T10: r.T10, T20: r.T20, T50: r.T50, T100: r.T100,
    DIF: r.DIF == null ? null : r.DIF / 0.36, DIR: r.DIR == null ? null : r.DIR / 0.36,
    ILWR: r.INFRAR == null ? null : r.INFRAR / 0.36,
    ISWR: r.GLO != null ? (r.GLO * 1e4) / 3600 : null, // J/cm² sur l'heure → W/m²
    P: r.PSTAT != null ? r.PSTAT * 100 : null,          // hPa → Pa
    HSobs: r.NEIGETOT != null ? r.NEIGETOT / 100 : null, // cm → m
  })).sort((a, b) => a.t - b.t);
}
