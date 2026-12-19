// Les dates de forçage et les limites de fenêtre sont en jours UTC inclusifs.
const DAY = 86400000;
export const iso = ms => new Date(ms).toISOString().slice(0, 10);
export function periods(now = Date.now()) {
  const end = iso(now);
  const year = Number(end.slice(0, 4)) - (end.slice(5, 7) < '11' ? 1 : 0);
  return {
    7: [iso(now - 6 * DAY), end], 30: [iso(now - 29 * DAY), end], 90: [iso(now - 89 * DAY), end],
    season: [year + '-11-01', end], previous: [(year - 1) + '-11-01', year + '-04-30'],
  };
}

export function bounds(records, view) {
  const last = records.length - 1;
  const start = records[0].t, end = records[last].t;
  if (view.mode === 'all') return [0, last];
  if (view.mode !== 'custom') return [Math.max(0, last + 1 - Number(view.mode) * 24), last];
  const lo = Date.parse(view.from), hi = Date.parse(view.to) + DAY - 1;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi || lo < Date.parse(iso(start)) || hi >= Date.parse(iso(end)) + DAY) return null;
  if (iso(lo) !== view.from || iso(hi) !== view.to) return null;
  return [records.findIndex(r => r.t >= lo), records.findLastIndex(r => r.t <= hi)];
}

// Seules les séries dessinées sont découpées. Les calculs gardent leurs indices absolus.
export function chartWindow(sim, first, last) {
  if (first === 0 && last === sim.recs.length - 1) return sim;
  const clip = a => a.slice(first, last + 1);
  const t0 = sim.recs[first].t;
  return {
    recs: clip(sim.recs), metLog: clip(sim.metLog), snaps: sim.snaps.map(clip),
    t0, cols: sim.cols, forcing: sim.forcing, p: sim.p,
    events: sim.events.filter(e => e.t >= t0 && e.t <= sim.recs[last].t),
  };
}

export function rainTotals(forcing, p) {
  const factor = p.omPrecipCorrection && /^open-meteo/.test(forcing.meta.source) ? p.omPrecipFactor : 1;
  let observed = 0, model = 0;
  for (const r of forcing.records) {
    if (r.PSUMobs) observed += Math.max(0, r.PSUM ?? 0);
    else model += Math.max(0, r.PSUM ?? 0);
  }
  return { observed, raw: observed + model, corrected: observed + model * factor };
}

export const coverage = s => Math.max(s.cover.T || 0, s.cover.NEIGETOT || 0);
export function recommend(stations, altitude) {
  // Heuristique de présentation uniquement. Aucun effet sur les poids de la fusion réseau.
  const cost = s => s.dist + Math.abs(altitude - s.alt) / 100 + 20 * (1 - coverage(s));
  return stations.reduce((best, s) => !best || cost(s) < cost(best) ? s : best, null);
}

// La première station est le témoin. Pour un lien, respecter le réseau et son ordre
// même si le classement des stations voisines a changé depuis le partage.
export function stationNetwork(stations, id, multi, sharedIds) {
  const find = key => stations.find(s => s.id === key);
  if (sharedIds) {
    const network = sharedIds.map(find);
    return sharedIds[0] === id && network.every(Boolean) ? network : null;
  }
  const primary = find(id);
  if (!primary) return null;
  const others = multi ? stations.filter(s => s.id !== id && s.cover.T > 0).slice(0, 4) : [];
  return [primary, ...others];
}

export function sortStations(stations, altitude, by) {
  const key = { dist: s => s.dist, alt: s => -s.alt, delta: s => Math.abs(altitude - s.alt), cover: s => -coverage(s) }[by];
  return [...stations].sort((a, b) => key(a) - key(b) || a.dist - b.dist);
}

// Sessions enregistrées sur cet appareil. Une nouvelle sauvegarde conserve les précédentes.
export async function localProjects(operation, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('avalaaaanche', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('projects', operation === 'add' ? 'readwrite' : 'readonly');
      const store = tx.objectStore('projects');
      const rows = [];
      let request;
      if (operation === 'list') {
        request = store.openCursor(null, 'prev');
        request.onsuccess = () => {
          const c = request.result;
          if (!c) return;
          rows.push({ id: c.key, name: c.value.name, saved: c.value.saved });
          c.continue();
        };
      } else request = operation === 'add' ? store.add(value) : store.get(value);
      tx.oncomplete = () => resolve(operation === 'list' ? rows : request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
