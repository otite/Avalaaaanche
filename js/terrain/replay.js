import { clamp, lerp, rad } from '../core/util.js';
import { GRAIN_BY_CODE } from '../core/constants.js';
import { decodeSnapshot } from './simulation.js';
import { naturalAt, skierTestSnapshot } from './release.js';
import { buildPath, runVoellmy } from './flow.js';

// La colonne mesure des hauteurs verticales. La profondeur d'un départ se mesure
// perpendiculairement à la pente, depuis la surface jusqu'au sommet de la couche.
export function sectionLayers(snapshot, slope) {
  const layers = decodeSnapshot(snapshot);
  const factor = Math.cos(rad(slope));
  let depth = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const layer = layers[j];
    layer.grain = GRAIN_BY_CODE[layer.type];
    layer.top = depth;
    depth += layer.h * factor;
    layer.bottom = depth;
  }
  return layers;
}

// Aucun recalcul des seuils naturels dans l'interface et aucune modification du journal.
export function releaseScene(sim, ci, index, mode = 'inspect') {
  const snap = sim.snaps[ci][index], col = sim.cols[ci];
  const { event: natural, state: naturalState } = naturalAt(sim, ci, snap);
  if (mode === 'natural' && !natural) mode = 'inspect';
  const profile = mode === 'skier' ? snap : natural?.before ?? snap;
  const layers = sectionLayers(profile, col.slope);
  const test = mode === 'skier' ? skierTestSnapshot(snap, layers, col.slope, col.id, sim.p) : null;
  const event = test ? test.event : natural;
  const triggered = mode === 'skier' ? test.triggered : mode === 'natural' && !!natural;
  const weak = event?.weakIndex ?? profile.sum.weak;
  const depth = event?.depth ?? layers[weak]?.top;
  const path = col.slope > 0 ? buildPath(sim.p, col.slope) : null;
  const flow = triggered ? event.flow ?? runVoellmy(path, depth, sim.p, event.size) : null;
  return {
    mode, natural, naturalState, test, event, triggered, weak, layers, depth, path, flow,
    skierLoad: sim.p.skierLoad, skiPenetration: profile.sum.skiPenetration ?? 0,
    thickness: layers[0]?.bottom ?? 0, slope: col.slope, aspect: col.id,
    duration: mode === 'inspect' ? 0 : triggered ? 9 : 2.4,
  };
}

// Lecture ralentie de la rupture puis accélérée de l'écoulement. Les distances et
// vitesses affichées suivent toujours la trajectoire calculée par Voellmy-Salm.
export function sceneFrame(scene, elapsed) {
  const { mode, duration, flow, path } = scene;
  const time = clamp(elapsed, 0, duration);
  const approach = mode === 'skier' ? 1.1 : 0.45;
  const load = clamp(time / approach, 0, 1);
  const phase = mode === 'inspect' ? 'inspect' : load < 1 ? 'loading' : 'held';
  const frame = { phase, load, time, crack: 0, s: 0, v: 0, seconds: 0, travel: 0 };
  if (!flow) return frame;
  const crack = clamp((time - approach) / 0.95, 0, 1);
  const progress = clamp((time - approach - 0.95) / (duration - approach - 0.95), 0, 1);
  const slow = Math.min(3, flow.duration * .45);
  const seconds = progress < .35 ? slow * progress / .35 : lerp(slow, flow.duration, (progress - .35) / .65);
  const start = path.Lr / 2;
  const trajectory = flow.traj;
  let i = trajectory.findIndex(q => q.t >= seconds);
  if (i < 0) i = trajectory.length - 1;
  const a = i ? trajectory[i - 1] : { t: 0, s: start, v: 0 }, b = trajectory[i];
  const part = clamp((seconds - a.t) / (b.t - a.t || 1), 0, 1);
  const ended = time >= duration;
  const s = ended ? flow.runout : lerp(a.s, b.s, part);
  return { ...frame, s, seconds, v: ended ? trajectory.at(-1).v : lerp(a.v, b.v, part), travel: Math.max(0, s - start), crack,
    phase: ended ? 'stopped' : crack >= 1 ? 'flowing' : load >= 1 ? 'fracture' : 'loading' };
}
