import { Simulation } from './simulation.js';
import { packHistory } from './history.js';

let sim;
self.onmessage = ({ data }) => {
  if (data) sim = new Simulation(data.forcing, data.params);
  sim.run(96);
  const { snaps, metLog, events, i, done } = sim;
  const buffers = snaps.map(packHistory);
  // Un message commun préserve l'identité entre les événements et les instantanés.
  self.postMessage({ snaps, metLog, events, i, done }, buffers);
  sim.snaps = sim.cols.map(() => []);
  sim.metLog = [];
  sim.events = [];
  // Attendre que le navigateur ait intégré ce bloc avant de calculer le suivant.
};
