// Données climatologiques horaires de Météo-France (data.gouv.fr, licence Etalab 2.0).
// Un fichier CSV.gz par département (séparateur « ; »), horodatage AAAAMMJJHH en UTC.
// Champs utilisés : T (°C), U (%), FF (m/s), DD (°), RR1 (mm/h), GLO (J/cm² sur l'heure),
// PSTAT (hPa), NEIGETOT (hauteur de neige totale, cm).
// Le service est appelé directement depuis le navigateur (CORS ouvert).

const DATASET = 'https://www.data.gouv.fr/api/1/datasets/donnees-climatologiques-de-base-horaires/';
const FIELDS = ['NUM_POSTE', 'NOM_USUEL', 'LAT', 'LON', 'ALTI', 'AAAAMMJJHH', 'T', 'U', 'FF', 'DD', 'RR1', 'GLO', 'PSTAT', 'NEIGETOT'];
const MEASURES = ['T', 'U', 'FF', 'DD', 'RR1', 'GLO', 'PSTAT', 'NEIGETOT'];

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
export function makeMFParser(start, end) {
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
      const r = { id: c[idx.NUM_POSTE], d, nom: c[idx.NOM_USUEL] };
      r.lat = num(c[idx.LAT]); r.lon = num(c[idx.LON]); r.alt = num(c[idx.ALTI]);
      for (const f of MEASURES) r[f] = idx[f] >= 0 ? num(c[idx[f]]) : null;
      rows.push(r);
    },
  };
}
export function parseMFHourly(text, start, end) {
  const p = makeMFParser(start, end);
  for (const l of text.split(/\r?\n/)) p.line(l);
  return p.rows;
}

// Département d'un point (API Géo de l'État).
export async function departementOf(lat, lon) {
  const r = await fetch(`https://geo.api.gouv.fr/communes?lat=${lat}&lon=${lon}&fields=codeDepartement&format=json`);
  if (!r.ok) throw new Error(`geo.api.gouv.fr ${r.status}`);
  const j = await r.json();
  if (!j.length) throw new Error('mfNoDept');
  return j[0].codeDepartement;
}

// Fichiers du département couvrant la période (le nom du fichier « latest » change à chaque saison).
export async function deptFiles(dep, start, end) {
  const r = await fetch(DATASET);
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

const cache = new Map();
// Télécharge et décompresse en flux, en ne gardant que la période (mémoire limitée).
export async function loadDeptHourly(dep, start, end, onProgress = () => {}) {
  const k = `${dep}|${start}|${end}`;
  if (cache.has(k)) return cache.get(k);
  const files = await deptFiles(dep, start, end);
  if (!files.length) throw new Error('mfNoFile');
  const rows = [];
  for (const f of files) {
    const res = await fetch(f.url);
    if (!res.ok) throw new Error(`Météo-France ${res.status}`);
    const p = makeMFParser(start, end);
    const reader = res.body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
    let buf = '', n = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) p.line(l.replace(/\r$/, ''));
      if (++n % 50 === 0) onProgress(p.rows.length);
    }
    p.line(buf);
    rows.push(...p.rows);
  }
  cache.set(k, rows);
  return rows;
}

const haversine = (a, b, c, d) => {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// Stations du fichier proches du point, avec la couverture de chaque variable sur la période.
export function stationsNear(rows, lat, lon, start, end, maxKm = 40, minCover = 0.5) {
  const hours = Math.round((Date.parse(end) - Date.parse(start)) / 3600e3) + 24;
  const st = new Map();
  for (const r of rows) {
    let s = st.get(r.id);
    if (!s) { s = { id: r.id, nom: r.nom, lat: r.lat, lon: r.lon, alt: r.alt, n: {} }; st.set(r.id, s); }
    for (const f of MEASURES) if (r[f] != null) s.n[f] = (s.n[f] || 0) + 1;
  }
  return [...st.values()]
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
    TA: r.T, RH: r.U, VW: r.FF, DW: r.DD, PSUM: r.RR1,
    ISWR: r.GLO != null ? (r.GLO * 1e4) / 3600 : null, // J/cm² sur l'heure → W/m²
    P: r.PSTAT != null ? r.PSTAT * 100 : null,          // hPa → Pa
    HSobs: r.NEIGETOT != null ? r.NEIGETOT / 100 : null, // cm → m
  })).sort((a, b) => a.t - b.t);
}
