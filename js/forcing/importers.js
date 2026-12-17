// Import de forçages : CSV générique, SMET (MeteoIO / SNOWPACK), Open-Meteo.
import { HOUR, parseStamp } from '../core/util.js';

const ALIASES = {
  t: ['timestamp', 'time', 'date', 'datetime', 'date_time'],
  TA: ['ta', 'temp', 'temperature', 'temperature_2m', 't_air', 'air_temp'],
  RH: ['rh', 'humidity', 'relative_humidity', 'relative_humidity_2m'],
  VW: ['vw', 'wind', 'wind_speed', 'windspeed', 'wind_speed_10m', 'ff'],
  DW: ['dw', 'wind_dir', 'wind_direction', 'wind_direction_10m', 'dd'],
  VWmax: ['vw_max', 'gust', 'wind_gusts_10m'],
  ISWR: ['iswr', 'sw_in', 'shortwave', 'shortwave_radiation', 'global_radiation', 'ghi'],
  ILWR: ['ilwr', 'lw_in', 'longwave'],
  PSUM: ['psum', 'precip', 'precipitation', 'rr', 'prcp'],
  CC: ['cc', 'cloud', 'cloud_cover', 'cloudiness'],
  HS: ['hs', 'snow_depth', 'snow_height'],
  P: ['p', 'pressure', 'surface_pressure'],
};

function mapHeader(names) {
  const idx = {};
  names.forEach((raw, i) => {
    const n = raw.trim().toLowerCase().replace(/\s*\(.*\)$/, '');
    for (const [k, al] of Object.entries(ALIASES)) if (al.includes(n) || n === k.toLowerCase()) idx[k] = i;
  });
  return idx;
}

// Harmonise les unités : TA en °C (K détecté si moyenne > 100), RH en %, CC en fraction, P en Pa.
function normalize(recs) {
  const mean = (k) => { const v = recs.map((r) => r[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const max = (k) => Math.max(...recs.map((r) => r[k] ?? -Infinity));
  if (mean('TA') > 100) recs.forEach((r) => { if (r.TA != null) r.TA -= 273.15; });
  if (max('RH') <= 1.0001) recs.forEach((r) => { if (r.RH != null) r.RH *= 100; });
  if (max('CC') > 1.0001) recs.forEach((r) => { if (r.CC != null) r.CC /= 100; });
  if (mean('P') != null && mean('P') < 2000) recs.forEach((r) => { if (r.P != null) r.P *= 100; });
  // trous : interpolation simple (dernière valeur connue) pour les variables indispensables
  const last = {};
  for (const r of recs) for (const k of ['TA', 'RH', 'VW', 'DW']) { if (r[k] == null || Number.isNaN(r[k])) r[k] = last[k] ?? null; else last[k] = r[k]; }
  return recs.filter((r) => r.TA != null);
}

// Ré-échantillonne au pas horaire (moyennes ; cumul pour PSUM).
function toHourly(recs) {
  if (recs.length < 2) return recs;
  const step = recs[1].t - recs[0].t;
  if (Math.abs(step - HOUR) < 60e3) return recs;
  const out = new Map();
  for (const r of recs) {
    const h = Math.floor(r.t / HOUR) * HOUR;
    if (!out.has(h)) out.set(h, { t: h, n: {}, s: {} });
    const o = out.get(h);
    for (const [k, v] of Object.entries(r)) {
      if (k === 't' || v == null) continue;
      o.s[k] = (o.s[k] || 0) + v; o.n[k] = (o.n[k] || 0) + 1;
    }
  }
  const res = [];
  for (const o of out.values()) {
    const r = { t: o.t };
    for (const k of Object.keys(o.s)) r[k] = k === 'PSUM' ? o.s[k] : o.s[k] / o.n[k];
    res.push(r);
  }
  // si le pas source est > 1 h : on répartit linéairement
  if (step > HOUR) {
    const fill = [];
    for (let i = 0; i < res.length - 1; i++) {
      const a = res[i], b = res[i + 1];
      const n = Math.round((b.t - a.t) / HOUR);
      for (let k = 0; k < n; k++) {
        const w = k / n, r = { t: a.t + k * HOUR };
        for (const key of Object.keys(a)) if (key !== 't' && typeof a[key] === 'number') r[key] = key === 'PSUM' ? a[key] / n : a[key] * (1 - w) + (b[key] ?? a[key]) * w;
        fill.push(r);
      }
    }
    fill.push(res[res.length - 1]);
    return fill;
  }
  return res.sort((a, b) => a.t - b.t);
}

export function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const sep = [';', ',', '\t'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const header = lines[0].split(sep);
  const idx = mapHeader(header);
  if (idx.t == null || idx.TA == null) throw new Error('csvColumns');
  const recs = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(sep);
    // ISO (aaaa-mm-jj hh:mm) ou français (jj/mm/aaaa hh:mm), interprétés en UTC
    const t = parseStamp(c[idx.t]);
    if (Number.isNaN(t)) continue;
    const r = { t };
    for (const k of Object.keys(ALIASES)) if (k !== 't' && idx[k] != null) {
      const v = parseFloat((c[idx[k]] || '').replace(',', '.'));
      r[k] = Number.isFinite(v) && v > -998 ? v : null;
    }
    recs.push(r);
  }
  return { records: toHourly(normalize(recs)), meta: { source: 'csv', altitude: null } };
}

// SMET (format ASCII de MeteoIO) : [HEADER] fields = timestamp TA RH ... ; nodata ; altitude
export function parseSMET(text) {
  const lines = text.split(/\r?\n/);
  let fields = null, nodata = -999, altitude = null, tz = 0, inData = false;
  const recs = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\[DATA\]/i.test(line)) { inData = true; continue; }
    if (/^\[HEADER\]/i.test(line)) continue;
    if (!inData) {
      const m = line.match(/^(\w+)\s*=\s*(.*)$/);
      if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'fields') fields = v.split(/\s+/);
      if (k === 'nodata') nodata = parseFloat(v);
      if (k === 'altitude') altitude = parseFloat(v);
      if (k === 'tz') tz = parseFloat(v);
      continue;
    }
    const c = line.split(/\s+/);
    const r = {};
    fields.forEach((f, i) => {
      const F = f.toUpperCase();
      if (F === 'TIMESTAMP') r.t = Date.parse(c[i].replace(' ', 'T') + 'Z') - tz * HOUR;
      else {
        const v = parseFloat(c[i]);
        const val = v === nodata ? null : v;
        const map = { TA: 'TA', RH: 'RH', VW: 'VW', DW: 'DW', VW_MAX: 'VWmax', ISWR: 'ISWR', ILWR: 'ILWR', PSUM: 'PSUM', HS: 'HS', P: 'P', TSS: 'TSS', TSG: 'TSG' };
        if (map[F]) r[map[F]] = val;
      }
    });
    if (r.t != null && !Number.isNaN(r.t)) recs.push(r);
  }
  if (!fields) throw new Error('smetHeader');
  return { records: toHourly(normalize(recs)), meta: { source: 'smet', altitude } };
}

// Open-Meteo (API gratuite, sans clé). Archive ERA5 pour le passé, prévision pour le récent/futur.
// L'option `elevation` fait la réduction statistique de la température à l'altitude du site.
export async function fetchOpenMeteo({ lat, lon, start, end, altitude }) {
  const vars = 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,shortwave_radiation,cloud_cover,precipitation,surface_pressure';
  const recentLimit = Date.now() - 6 * 86400e3;
  const useArchive = Date.parse(end) < recentLimit;
  const base = useArchive ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const url = `${base}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${vars}`
    + `&wind_speed_unit=ms&timezone=GMT&elevation=${altitude}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const h = j.hourly;
  const recs = h.time.map((ts, i) => ({
    t: Date.parse(ts + 'Z'), TA: h.temperature_2m[i], RH: h.relative_humidity_2m[i],
    VW: h.wind_speed_10m[i], DW: h.wind_direction_10m[i], VWmax: h.wind_gusts_10m?.[i],
    ISWR: h.shortwave_radiation[i], CC: h.cloud_cover[i] != null ? h.cloud_cover[i] / 100 : null,
    PSUM: h.precipitation[i], P: h.surface_pressure?.[i] != null ? h.surface_pressure[i] * 100 : null,
  })).filter((r) => r.TA != null);
  // Vent libre à l'altitude du site (niveaux 850 et 700 hPa) pour le transport de la neige par le vent.
  // L'archive ERA5 n'a pas de niveaux de pression : on les prend aux prévisions (passées ou récentes).
  let freeWind = false;
  try {
    const fw = await fetchFreeWind({ lat, lon, start, end, altitude, recent: !useArchive });
    for (const r of recs) { const w = fw.get(r.t); if (w) { r.VWfree = w.V; r.DWfree = w.D; } }
    freeWind = fw.size > 0;
  } catch { /* sans vent d'altitude, le transport utilise le vent à 10 m */ }
  return { records: recs, meta: { source: useArchive ? 'open-meteo-archive' : 'open-meteo-forecast', altitude: j.elevation ?? altitude, url, freeWind } };
}

// Vent à 850 et 700 hPa, interpolé linéairement en altitude entre les deux niveaux (borné en dehors),
// direction interpolée sur les composantes. Renvoie Map(t → { V (m/s), D (°) }).
export async function fetchFreeWind({ lat, lon, start, end, altitude, recent }) {
  const base = recent ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
  const vars = 'wind_speed_850hPa,wind_direction_850hPa,geopotential_height_850hPa,wind_speed_700hPa,wind_direction_700hPa,geopotential_height_700hPa';
  const res = await fetch(`${base}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${vars}&wind_speed_unit=ms&timezone=GMT`);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const h = (await res.json()).hourly;
  const out = new Map();
  h.time.forEach((ts, i) => {
    const v8 = h.wind_speed_850hPa[i], v7 = h.wind_speed_700hPa[i], z8 = h.geopotential_height_850hPa[i], z7 = h.geopotential_height_700hPa[i];
    if ([v8, v7, z8, z7].some((v) => v == null)) return;
    out.set(Date.parse(ts + 'Z'), freeWindAt(altitude, { v8, d8: h.wind_direction_850hPa[i], z8, v7, d7: h.wind_direction_700hPa[i], z7 }));
  });
  return out;
}
export function freeWindAt(alt, { v8, d8, z8, v7, d7, z7 }) {
  const w = Math.min(1, Math.max(0, (alt - z8) / (z7 - z8)));
  const rad = Math.PI / 180;
  // composantes (d'où vient le vent) pour interpoler la direction sans saut à 360°
  const u = (1 - w) * v8 * Math.sin(d8 * rad) + w * v7 * Math.sin(d7 * rad);
  const v = (1 - w) * v8 * Math.cos(d8 * rad) + w * v7 * Math.cos(d7 * rad);
  return { V: (1 - w) * v8 + w * v7, D: (Math.atan2(u, v) / rad + 360) % 360 };
}

// Export SMET (pour réutiliser un scénario dans SNOWPACK).
export function toSMET(recs, meta) {
  const p = (n) => String(n).padStart(2, '0');
  const iso = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:00:00`; };
  const head = ['SMET 1.1 ASCII', '[HEADER]', 'station_id = AVALAAAANCHE', `altitude = ${meta.altitude ?? 0}`,
    `latitude = ${meta.latitude ?? 0}`, `longitude = ${meta.longitude ?? 0}`, 'nodata = -999', 'tz = 0',
    'fields = timestamp TA RH VW DW ISWR PSUM', '[DATA]'];
  const n = (v, f = 2) => (v == null || Number.isNaN(v) ? -999 : v.toFixed(f));
  const rows = recs.map((r) => `${iso(r.t)} ${n(r.TA + 273.15)} ${n(r.RH / 100, 3)} ${n(r.VW, 1)} ${n(r.DW, 0)} ${n(r.ISWR, 0)} ${n(r.PSUM, 2)}`);
  return head.concat(rows).join('\n');
}

// Fusionne les mesures d'une station dans un forçage Open-Meteo, heure par heure et variable par
// variable : une valeur mesurée remplace la valeur du modèle, une valeur absente garde le modèle.
// TA est ramenée de l'altitude de la station à celle du forçage (gradient lapseRate, K/m) ;
// les précipitations sont prises telles quelles. station : { id, nom, alt, dist, records }.
export function mergeStation(forcing, station, lapseRate = -0.0065) {
  const byT = new Map(station.records.map((r) => [r.t, r]));
  const dz = (forcing.meta.altitude ?? station.alt) - station.alt;
  const used = { TA: 0, RH: 0, VW: 0, DW: 0, PSUM: 0, ISWR: 0, P: 0 };
  const records = forcing.records.map((om) => {
    const s = byT.get(om.t);
    if (!s) return om;
    const r = { ...om };
    if (s.TA != null) { r.TA = s.TA + lapseRate * dz; used.TA++; }
    for (const k of ['RH', 'VW', 'DW', 'PSUM', 'ISWR']) if (s[k] != null) { r[k] = s[k]; used[k]++; }
    if (s.PSUM != null) r.PSUMobs = true; // mesure : pas de correction Open-Meteo
    // la pression mesurée est à l'altitude de la station : on garde celle du modèle si les altitudes diffèrent
    if (s.P != null && Math.abs(dz) < 50) { r.P = s.P; used.P++; }
    // la nébulosité reste celle du modèle (indispensable la nuit pour le rayonnement infrarouge)
    return r;
  });
  const n = forcing.records.length || 1;
  const obsHS = station.records.filter((r) => r.HSobs != null).map((r) => ({ t: r.t, HS: r.HSobs }));
  return {
    records,
    obsHS,
    meta: {
      ...forcing.meta,
      source: `${forcing.meta.source} + Météo-France`,
      station: { id: station.id, nom: station.nom, alt: station.alt, dist: station.dist,
        used: Object.fromEntries(Object.entries(used).map(([k, v]) => [k, v / n])) },
    },
  };
}
