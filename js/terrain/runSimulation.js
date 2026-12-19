import { packHistory } from './history.js';

export function appendBatch(sim, batch) {
  batch.snaps.forEach((list, ci) => sim.snaps[ci].push(...list));
  sim.metLog.push(...batch.metLog);
  sim.events.push(...batch.events);
  sim.i = batch.i;
  sim.done = batch.done;
}

function requestBatch(worker, input) {
  return new Promise((resolve, reject) => {
    worker.onmessage = e => resolve(e.data);
    worker.onerror = e => { e.preventDefault(); reject(Error(e.message || 'Worker')); };
    worker.onmessageerror = () => reject(Error('Worker · message'));
    worker.postMessage(input);
  });
}

// Si le navigateur refuse les workers de type module, rendre la main entre
// de petites tranches de calcul. Le moteur et les paramètres restent identiques.
export async function runSimulation(sim, update) {
  let worker;
  if (typeof Worker === 'function') {
    try {
      worker = new Worker(new URL('./simulationWorker.js', import.meta.url), { type: 'module' });
      const { source, altitude } = sim.forcing.meta ?? {};
      const input = { forcing: { records: sim.recs, meta: { source, altitude } }, params: sim.p };
      while (!sim.done) {
        const batch = await requestBatch(worker, sim.i ? null : input);
        appendBatch(sim, batch);
        if (update() === false) return;
      }
      return;
    } catch (err) {
      // Ne pas mélanger le calcul partiel d'un worker avec des colonnes vierges.
      if (sim.i) throw err;
    } finally { worker?.terminate(); }
  }
  while (!sim.done) {
    const start = sim.i;
    do {
      sim.run(12);
      if (!sim.done) await new Promise(resolve => setTimeout(resolve, 0));
    } while (!sim.done && sim.i < start + 96);
    for (const series of sim.snaps) packHistory(series.slice(start));
    if (update() === false) return;
  }
}
