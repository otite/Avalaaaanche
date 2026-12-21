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
  SWE: ['swe_mm'], TSS: ['tsneige'], TW: ['tw'], HN1: [], HN3: [], HN6: [], HN24: [], HN72: [],
  runoff: [], albedo: [], DIF: [], ESNEIGE: [], drift: [], windRef: ['wind_ref'], depthFC: ['fc_cm'],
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
  recs.sort((a, b) => a.t - b.t);
  const mean = (k) => { const v = recs.map((r) => r[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const max = k => recs.reduce((m,r) => Math.max(m,r[k] ?? -Infinity),-Infinity);
  if (mean('TA') > 100) recs.forEach((r) => { if (r.TA != null) r.TA -= 273.15; });
  if (max('RH') <= 1.0001) recs.forEach((r) => { if (r.RH != null) r.RH *= 100; });
  if (max('CC') > 1.0001) recs.forEach((r) => { if (r.CC != null) r.CC /= 100; });
  if (mean('P') != null && mean('P') < 2000) recs.forEach((r) => { if (r.P != null) r.P *= 100; });
  for (const r of recs) if (r.TSS > 100) r.TSS -= 273.15;
  return recs;
}

// Ré-échantillonne au pas horaire (moyennes, cumul pour PSUM, maximum pour les rafales).
export function toHourly(recs) {
  const groups = new Map(), seen = new Set();
  for (const r of recs) {
    if (seen.has(r.t)) throw Error('UTC × 2 · ' + new Date(r.t).toISOString());
    seen.add(r.t);
    const t = Math.floor(r.t / HOUR) * HOUR;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(r);
  }
  const rows = [...groups].sort(([a], [b]) => a - b).map(([t, group]) => {
    if (group.length === 1) return group[0];
    const row = { t };
    for (const k of new Set([...Object.keys(group[0]), 'VWmax'])) {
      if (k === 't') continue;
      const v = group.map(r => r[k]).filter(Number.isFinite);
      if (!v.length) continue;
      if (k === 'VWmax') row.VWmax = Math.max(...v);
      else if (k === 'DW') {
        const sum = f => v.reduce((a, d) => a + f(d * Math.PI / 180), 0);
        row.DW = (Math.atan2(sum(Math.sin), sum(Math.cos)) * 180 / Math.PI + 360) % 360;
      } else row[k] = v.reduce((a,b) => a + b, 0) / (k === 'PSUM' ? 1 : v.length);
    }
    return row;
  });
  const interval = rows.length > 1 ? rows[1].t - rows[0].t : HOUR;
  const regular = rows.every((r,j) => !j || r.t - rows[j-1].t === interval);
  const result = [];
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i], b = rows[i + 1];
    const n = b ? (b.t - a.t) / HOUR : 1;
    if (!Number.isInteger(n) || n > 6 || !Number.isFinite(a.TA)) throw Error('UTC / TA · ' + new Date(a.t).toISOString());
    if (n === 1) { result.push(a); continue; }
    // Une série régulière pluri-horaire représente des cumuls. Une lacune isolée n'en est pas un.
    for (let k = 0; k < n; k++) {
      const row = k ? { t: a.t + k * HOUR, interpolated: true } : { ...a };
      if (k) for (const key of ['TA', 'VW', 'DW', 'RH', 'P', 'CC', 'ISWR', 'ILWR']) {
        if (a[key] == null || b[key] == null) continue;
        const delta = b[key] - a[key];
        row[key] = key === 'DW' ? (a[key] + ((delta + 540) % 360 - 180) * k / n + 360) % 360 : a[key] + delta * k / n;
      }
      if (regular && a.PSUM != null) { row.PSUM = a.PSUM / n; row.distributed = true; }
      result.push(row);
    }
  }
  return result;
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
        const val = v === nodata || !Number.isFinite(v) ? null : v;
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
export async function fetchOpenMeteo(site) {
  const { start, end } = site;
  const day = 86400e3, now = Date.now();
  // Une saison qui se termine aujourd’hui peut dépasser la profondeur de l’API prévision.
  if (Date.parse(end) >= now - 6 * day && Date.parse(start) < now - 90 * day) {
    const split = Date.parse(new Date(now - 7 * day).toISOString().slice(0, 10));
    const archive = await fetchPeriod({ ...site, end: new Date(split - day).toISOString().slice(0, 10) }, true);
    const recent = await fetchPeriod({ ...site, start: new Date(split).toISOString().slice(0, 10) }, false);
    if (recent.records[0].t - archive.records.at(-1).t !== HOUR) throw Error('Open-Meteo · UTC');
    return {
      records: archive.records.concat(recent.records),
      meta: { ...recent.meta, source: 'open-meteo-archive + open-meteo-forecast',
        archiveUrl: archive.meta.url, freeWind: archive.meta.freeWind || recent.meta.freeWind },
    };
  }
  return fetchPeriod(site, Date.parse(end) < now - 6 * day);
}

async function fetchPeriod({ lat, lon, start, end, altitude, signal }, useArchive) {
  const vars = 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,shortwave_radiation,cloud_cover,precipitation,surface_pressure';
  const base = useArchive ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const url = `${base}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${vars}`
    + `&wind_speed_unit=ms&timezone=GMT&elevation=${altitude}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const h = j.hourly;
  if (!h?.time?.length) throw Error('Open-Meteo · UTC');
  const recs = h.time.map((ts, i) => ({
    t: Date.parse(ts + 'Z'), solarOffset: -0.5, TA: h.temperature_2m[i], RH: h.relative_humidity_2m[i],
    VW: h.wind_speed_10m[i], DW: h.wind_direction_10m[i], VWmax: h.wind_gusts_10m?.[i],
    ISWR: h.shortwave_radiation[i], CC: h.cloud_cover[i] != null ? h.cloud_cover[i] / 100 : null,
    PSUM: h.precipitation[i], P: h.surface_pressure?.[i] != null ? h.surface_pressure[i] * 100 : null,
  })).filter((r) => r.TA != null);
  if (recs.length !== h.time.length || recs.some((r,i) => i && r.t - recs[i-1].t !== HOUR)) throw Error('Open-Meteo · UTC / TA');
  // Vent libre à l'altitude du site (niveaux 850 et 700 hPa) pour le transport de la neige par le vent.
  // L'archive ERA5 n'a pas de niveaux de pression : on les prend aux prévisions (passées ou récentes).
  let freeWind = false;
  try {
    const fw = await fetchFreeWind({ lat, lon, start, end, altitude, signal, recent: !useArchive });
    for (const r of recs) { const lv = fw.get(r.t); if (lv) r.PL = lv; }
    freeWind = fw.size > 0;
  } catch (err) { if (signal?.aborted) throw err; /* sans vent d'altitude, le transport utilise le vent à 10 m */ }
  return { records: recs, meta: { source: useArchive ? 'open-meteo-archive' : 'open-meteo-forecast', altitude: j.elevation ?? altitude, url, freeWind } };
}

// Vent à 850 et 700 hPa, interpolé linéairement en altitude entre les deux niveaux (borné en dehors),
// direction interpolée sur les composantes (freeWindAt). Renvoie Map(t → niveaux { v8, d8, z8, v7, d7, z7 }).
export async function fetchFreeWind({ lat, lon, start, end, altitude, recent, signal }) {
  const base = recent ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
  const vars = 'wind_speed_850hPa,wind_direction_850hPa,geopotential_height_850hPa,wind_speed_700hPa,wind_direction_700hPa,geopotential_height_700hPa';
  const res = await fetch(`${base}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${vars}&wind_speed_unit=ms&timezone=GMT`, { signal });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return parseFreeWind((await res.json()).hourly);
}

export function parseFreeWind(h) {
  const out = new Map();
  h.time.forEach((ts, i) => {
    const v8 = h.wind_speed_850hPa[i], v7 = h.wind_speed_700hPa[i], z8 = h.geopotential_height_850hPa[i], z7 = h.geopotential_height_700hPa[i];
    if ([v8, v7, z8, z7].some((v) => v == null)) return;
    out.set(Date.parse(ts + 'Z'), { v8, d8: h.wind_direction_850hPa[i], z8, v7, d7: h.wind_direction_700hPa[i], z7 });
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
  const used = { TA: 0, RH: 0, VW: 0, DW: 0, PSUM: 0, ISWR: 0, P: 0, TW: 0, ILWR: 0, DIF: 0 };
  const records = forcing.records.map((om) => {
    const s = byT.get(om.t);
    if (!s) return om;
    const r = { ...om, quality: s.quality, provenance: {} };
    const set = (key, value) => {
      if (!Number.isFinite(value)) return;
      r[key] = value;
      used[key]++;
      r.provenance[key] = station.id;
    };
    if (s.TA != null) set('TA',s.TA + lapseRate * dz);
    for (const k of ['RH', 'VW', 'DW', 'PSUM', 'ISWR', 'ILWR']) set(k,s[k]);
    if (s.PSUM != null) r.PSUMobs = true;
    if (Math.abs(dz) < 50) { set('TW',s.TW); set('P',s.P); }
    if (s.ISWR != null) { set('DIF',s.DIF); r.solarOffset = -0.5; }
    // la nébulosité reste celle du modèle (indispensable la nuit pour le rayonnement infrarouge)
    return r;
  });
  const n = forcing.records.length || 1;
  const obsHS = station.records.filter((r) => r.HSobs != null).map((r) => ({ t: r.t, HS: r.HSobs }));
  return {
    records,
    obsHS, observations: station.records,
    meta: {
      ...forcing.meta,
      source: `${forcing.meta.source} + Météo-France`,
      station: { lat: station.lat, lon: station.lon, id: station.id, nom: station.nom, alt: station.alt, dist: station.dist,
        used: Object.fromEntries(Object.entries(used).map(([k, v]) => [k, v / n])) },
    },
  };
}
