import { FIELDS, MEASURES, haversine, loadDeptHourly, makeMFParser, rankStations, readMFStream, stationRecords } from './meteofrance.js';

const root = new URL('../../data/mf/', import.meta.url).href;
const published = 'https://raw.githubusercontent.com/otite/Avalaaaanche/mf-data/';
const CACHE = 'avalaaaanche-mf-v1';
const compact = day => day.replaceAll('-', '');

// Cache facultatif de blocs immuables uniquement. Au plus 128 × 128 Kio.
async function block(url, hash, signal) {
  let cache, cached;
  try {
    cache = await globalThis.caches?.open(CACHE);
    cached = await cache?.match(url);
  } catch { /* stockage désactivé */ }
  const res = cached || await fetch(url, { signal });
  if (!res.ok) throw Error('Archive ' + res.status);
  const bytes = await res.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const actual = Array.from(digest.subarray(0, 8), b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== hash) {
      if (cached) await cache.delete(url);
      throw Error('Archive incomplète');
    }
  }
  if (!cached && cache && bytes.byteLength <= 131072) {
    try {
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - 127))) await cache.delete(k);
      await cache.put(url, new Response(bytes));
    } catch { /* quota indisponible */ }
  }
  return new Response(bytes).body;
}

// Le catalogue contient les effectifs journaliers après contrôle qualité.
// Ils donnent la couverture exacte même pour deux morceaux de mois.
function selectMonths(station, start, end) {
  const lo = compact(start), hi = compact(end), n = {}, parts = [];
  for (const [month, part] of Object.entries(station.months)) {
    if (month < lo.slice(0, 6) || month > hi.slice(0, 6)) continue;
    if (!/^\d{6}$/.test(month) || !/^[a-f0-9]{16}$/.test(part.hash)) throw Error('Index invalide');
    const a = month === lo.slice(0, 6) ? +lo.slice(6) - 1 : 0;
    const b = month === hi.slice(0, 6) ? +hi.slice(6) : 31;
    for (const [f, days] of Object.entries(part.counts)) {
      for (const d of days.slice(a, b)) {
        const count = parseInt(d, 36);
        if (count) n[f] = (n[f] || 0) + count;
      }
    }
    parts.push({ month, hash: part.hash, rows: part.rows });
  }
  return { n, parts };
}

async function archive(dep, base, query, signal) {
  const { start, end, near } = query;
  const url = base + dep + '/';
  const res = await fetch(url + 'index.json.gz', { signal, cache: 'no-cache' });
  if (!res.ok) throw Error('Index absent');
  const index = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
  // Entre minuit UTC et la prochaine publication, conserver le dernier relevé
  // quotidien. Les heures sans observation proviennent toujours d'Open-Meteo.
  const age = Date.now() - Date.parse(index.updated);
  const fresh = age >= 0 && age < 26 * 3600e3;
  if (index.format !== 1 || !index.stations?.length || !index.start || !index.end ||
      index.start > start || index.end < start || (index.end < end && !fresh)) throw Error('Période hors archive');
  const entries = [];
  for (const station of index.stations) {
    const { id, nom, lat, lon, alt } = station;
    if (!/^\d{8}$/.test(id)) throw Error('Station invalide');
    if (haversine(near.lat, near.lon, lat, lon) > near.km) continue;
    const { n, parts } = selectMonths(station, start, end);
    entries.push({ id, nom, lat, lon, alt, n, dep, url, parts });
  }
  return entries;
}

async function archivedRecords(station, start, end, signal) {
  const rows = [];
  for (const { month, hash, rows: count } of station.parts) {
    signal?.throwIfAborted();
    const url = station.url + station.id + '/' + month + '.' + hash + '.csv.gz';
    const parser = makeMFParser('0000-01-01', '9999-12-31');
    await readMFStream(await block(url, hash, signal), parser, { signal });
    if (parser.rows.length !== count || parser.rows.some(r => r.id !== station.id || !r.d.startsWith(month))) {
      throw Error('Observations incomplètes');
    }
    const a = compact(start) + '00', b = compact(end) + '23';
    for (const r of parser.rows) if (r.d >= a && r.d <= b) rows.push(r);
  }
  return stationRecords(rows, station.id);
}

// En accès direct, ne garder que les champs utiles des postes voisins, sous
// forme de lignes compactes. Les objets horaires sont créés pour la sélection.
async function direct(dep, query, signal, progress, only) {
  const { near, start, end } = query, stations = new Map();
  let total = 0;
  await loadDeptHourly(dep, start, end, () => progress(dep, total), {
    near, signal,
    onRow(row, cells, idx) {
      const { id, nom, lat, lon, alt } = row;
      if (only && id !== only) return;
      if (!stations.has(id)) stations.set(id, { id, nom, lat, lon, alt, n: {}, lines: [] });
      const { n, lines } = stations.get(id);
      for (const f of MEASURES) if (row[f] != null) n[f] = (n[f] || 0) + 1;
      lines.push(FIELDS.map(f => cells[idx[f]] ?? '').join(';'));
      total++;
    },
  });
  return [...stations.values()];
}

function directRecords(station, start, end) {
  const parser = makeMFParser(start, end);
  parser.line(FIELDS.join(';'));
  for (const line of station.lines) parser.line(line);
  return stationRecords(parser.rows, station.id);
}

export async function searchHourly(deps, query, signal, progress = () => {}, base = root) {
  const { start, end, near } = query;
  const sources = new Map(), metadata = [];
  for (const dep of deps) {
    signal?.throwIfAborted();
    progress(dep, 0);
    let entries;
    const bases = base === root && root.startsWith('https:') ? [published, root] : [base];
    for (const path of bases) {
      try { entries = await archive(dep, path, query, signal); break; }
      catch { signal?.throwIfAborted(); }
    }
    entries ??= await direct(dep, query, signal, progress);
    for (const entry of entries) {
      const { id, nom, lat, lon, alt, n } = entry;
      metadata.push({ id, nom, lat, lon, alt, n });
      sources.set(id, entry);
    }
  }
  const stations = rankStations(metadata, near.lat, near.lon, start, end, near.km);
  const retained = new Set(stations.map(s => s.id));
  for (const id of sources.keys()) if (!retained.has(id)) sources.delete(id);
  return {
    stations,
    records(id, requestSignal) {
      const source = sources.get(id);
      if (source.lines) return directRecords(source, start, end);
      return archivedRecords(source, start, end, requestSignal).catch(async err => {
        requestSignal?.throwIfAborted();
        // Reprendre toute la période de la station pour éviter de doubler un mois.
        const [live] = await direct(source.dep, query, requestSignal, () => {}, id);
        if (!live) throw err;
        return directRecords(live, start, end);
      });
    },
  };
}
