import { DEFAULT_PARAMS } from '../core/constants.js';
import { parseDay, HOUR, DAY } from '../core/util.js';
import { PRESETS, SEGMENT_TYPES } from '../forcing/scenarios.js';
import { iso } from './project.js';
import { validWindRelief } from '../terrain/windRelief.js';

// Le fragment est une recette de calcul publique. Aucune série horaire ni URL de téléchargement.
const MAX_FRAGMENT = 8000, MAX_BYTES = 32768, MAX_HOURS = 366 * 24;
const check = ok => { if (!ok) throw Error('Invalid shared project'); };
const number = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const day = v => typeof v === 'string' && parseDay(v) === v;
const label = v => typeof v === 'string' && v.length <= 512;
const object = v => v && typeof v === 'object' && !Array.isArray(v);

function validateParams(params) {
  check(object(params));
  for (const [k, v] of Object.entries(params)) {
    if (k === 'horizon') {
      check(object(v) && number(v.sky, 0, 1) && number(v.plane?.slope, 0, 90) && number(v.plane.aspect, 0, 360));
      check(Array.isArray(v.angles) && v.angles.length === 16 && v.angles.every(a => number(a, 0, 90)));
      if (v.windRelief !== undefined) check(validWindRelief(v.windRelief));
      continue;
    }
    check(Object.hasOwn(DEFAULT_PARAMS, k) && typeof v === typeof DEFAULT_PARAMS[k]);
    if (typeof v === 'number') check(number(v, -100000, 100000));
    if (typeof v === 'string') {
      const choices = { phaseLaw: ['air', 'wetBulb', 'humidity'], newSnowLaw: ['pahaut', 'fixed'] };
      check((choices[k] ?? [DEFAULT_PARAMS[k]]).includes(v));
    }
  }
  const p = { ...DEFAULT_PARAMS, ...params };
  check(number(p.latitude, -90, 90) && number(p.longitude, -180, 180) && number(p.altitude, -500, 10000));
  check(p.slope >= 0 && p.slope < 90 && number(p.skyView, 0, 1) && p.z0 > 0 && p.z0 < 10);
  check(Number.isInteger(p.maxLayers) && number(p.maxLayers, 10, 250) && p.minLayerH > 0);
  check(p.windSlabRho > 0 && p.windDriftLength > 0 && (!p.omPrecipCorrection || p.omPrecipFactor > 0));
}

function validate(s) {
  check(object(s) && label(s.name) && label(s.place) && label(s.massif) && !/[<>]/.test(s.massif));
  if (s.placeDistance != null) check(number(s.placeDistance, 0, 500));
  validateParams(s.params);
  if (s.horizonStatus !== undefined) check(!s.params.horizon && ['off', 'failed'].includes(s.horizonStatus));
  check(day(s.start) && typeof s.multi === 'boolean');
  let hours;
  if (s.src === 'api') {
    check(day(s.end) && s.start <= s.end);
    check(Array.isArray(s.stations) && s.stations.length <= (s.multi ? 5 : 1));
    check(new Set(s.stations).size === s.stations.length && !s.stations.includes('auto'));
    check(s.stations.every(id => typeof id === 'string' && /^[\w-]{1,32}$/.test(id)));
    hours = (Date.parse(s.end) - Date.parse(s.start) + DAY) / HOUR;
  } else {
    check(s.src === 'scenario' && Number.isSafeInteger(s.seed) && typeof s.preset === 'string');
    check(s.preset === 'custom' || Object.hasOwn(PRESETS, s.preset));
    check(Array.isArray(s.segments) && s.segments.length > 0 && s.segments.length <= 200);
    hours = 0;
    for (const seg of s.segments) {
      check(object(seg) && typeof seg.type === 'string' && Object.hasOwn(SEGMENT_TYPES, seg.type));
      check(seg.days > 0 && Object.entries(seg).every(([k, v]) => k === 'type' ||
        (Object.hasOwn(SEGMENT_TYPES[seg.type], k) && number(v, -10000, 10000))));
      hours += Math.max(1, Math.round(seg.days * 24));
    }
  }
  // Limiter le travail déclenché par la simple ouverture d'un lien sur un téléphone.
  check(hours <= MAX_HOURS);
  const w = s.window, v = s.focus;
  check(['all', '7', '30', '90', 'custom'].includes(w.mode));
  if (w.mode === 'custom') check(day(w.from) && day(w.to) && w.from >= s.start && w.from <= w.to &&
    w.to <= iso(Date.parse(s.start) + (hours - 1) * HOUR));
  check(Number.isInteger(v.ci) && number(v.ci, 0, 8) && Number.isInteger(v.idx) && number(v.idx, 0, hours - 1));
  check(['snow', 'slope', 'bra', 'details', 'analysis', 'weather', 'summary', 'more'].includes(v.view));
  check(['grain', 'rho', 'T', 'lwc', 'SK', 'rc', 'born', 'wind'].includes(v.colorBy));
  if (v.roseMode !== undefined) check(['overall', 'windSlab', 'SK', 'Sn', 'rc', 'wet', 'hn72', 'wind24'].includes(v.roseMode));
  if (v.windHatch !== undefined) check(typeof v.windHatch === 'boolean');
  check(['strat', 'profile'].includes(v.section) && typeof v.simplified === 'boolean');
  if (v.depth != null) check(number(v.depth, 0, 10000));
  if (v.zoom) for (const axis of [v.zoom.time, v.zoom.height]) {
    check(number(axis.start, 0, 1) && number(axis.size, 0, 1) && axis.size > 0);
  }
  // Même un lien forgé ne doit pas pouvoir injecter de forçage dans loadSession.
  return { name: s.name, place: s.place, massif: s.massif, params: s.params, src: s.src, multi: s.multi,
    ...(s.horizonStatus ? { horizonStatus: s.horizonStatus } : {}),
    ...(s.placeDistance != null && { placeDistance: s.placeDistance }),
    window: w, focus: v, start: s.start, ...(s.src === 'api' ? { end: s.end, stations: s.stations }
      : { seed: s.seed, preset: s.preset, segments: s.segments }) };
}

export function sharedProject(session, focus) {
  const { name, place, massif, multi, forcing, window, preset, start, seed, segments } = session;
  const { meta, records } = forcing;
  const site = ['latitude', 'longitude', 'altitude', 'slope'];
  const params = Object.fromEntries(Object.entries(session.params).filter(([k, v]) => site.includes(k) || v !== DEFAULT_PARAMS[k]));
  const common = { name, place, massif, params, multi, window, focus };
  if (['off', 'failed'].includes(session.horizonStatus)) common.horizonStatus = session.horizonStatus;
  if (session.placeDistance != null) common.placeDistance = session.placeDistance;
  if (/^open-meteo/.test(meta.source)) {
    const stations = (meta.network ?? (meta.station ? [meta.station] : [])).map(s => String(s.id));
    return { ...common, src: 'api', start: iso(records[0].t), end: iso(records.at(-1).t), stations };
  }
  if (meta.source === 'scenario') return { ...common, src: 'scenario', preset, start, seed, segments };
  return null;
}

export async function encodeProject(project) {
  const bytes = new TextEncoder().encode(JSON.stringify(validate(project)));
  check(bytes.length <= MAX_BYTES);
  const zip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  const data = zip ? new Uint8Array(await new Response(new Blob([bytes]).stream()
    .pipeThrough(new CompressionStream('deflate'))).arrayBuffer()) : bytes;
  const base64 = btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const hash = '#p=1' + (zip ? 'z.' : 'u.') + base64;
  check(hash.length <= MAX_FRAGMENT);
  return hash;
}

export async function decodeProject(hash) {
  check(hash.length <= MAX_FRAGMENT && /^#p=1[zu]\.[\w-]+$/.test(hash));
  const data = Uint8Array.from(atob(hash.slice(6).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  let bytes = data;
  if (hash[4] === 'z') {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const buffer = new Uint8Array(MAX_BYTES);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        check(offset + value.length <= MAX_BYTES);
        buffer.set(value, offset);
        offset += value.length;
      }
    } finally { await reader.cancel(); }
    bytes = buffer.subarray(0, offset);
  }
  return validate(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
}
