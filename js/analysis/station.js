import { fetchOpenMeteo, mergeStation } from '../forcing/importers.js';
import { Simulation } from '../terrain/simulation.js';
import { compareStation } from './validation.js';

export async function stationComparison(sim, signal) {
  const st = sim.forcing.meta.station;
  const day = t => new Date(t).toISOString().slice(0, 10);
  const base = await fetchOpenMeteo({ lat: st.lat, lon: st.lon, altitude: st.alt,
    start: day(sim.t0), end: day(sim.recs.at(-1).t) });
  signal.throwIfAborted();
  const station = { ...st, records: sim.forcing.observations };
  const fused = mergeStation(base, station, sim.p.lapseRate);
  const p = { ...sim.p, latitude: st.lat, longitude: st.lon, altitude: st.alt, horizon: null, windTransport: false };
  const reports = {};
  for (const [name, forcing] of Object.entries({ model: base, station: fused })) {
    const run = new Simulation(forcing, p, { flatOnly: true });
    while (!run.done) {
      signal.throwIfAborted();
      run.run(240);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    reports[name] = compareStation(run, station.records);
  }
  return reports;
}
