import { clamp } from '../core/util.js';
import { radialValue } from './horizon.js';

// Indicateurs locaux expérimentaux. Les huit pentes restent des hypothèses
// d'orientation au même point, pas huit cellules géographiques indépendantes.
export function validWindRelief(values) {
  return Array.isArray(values) && values.length === 16 &&
    values.every(v => Number.isFinite(v) && Math.abs(v) <= 1);
}

export function hasWindRelief(p) {
  const h = p.horizon;
  return Number.isFinite(p.latitude) && Number.isFinite(p.longitude) &&
    h?.lat === p.latitude && h.lon === p.longitude && validWindRelief(h.windRelief);
}

export function siteWindRelief(p) {
  return p.windTransport && p.terrainWind && hasWindRelief(p) ? p.horizon.windRelief : null;
}

// Une convexité dans l'axe du flux accélère le vent, une combe ou un
// obstacle en amont l'atténuent. Ne pas corriger un vent déjà mesuré sur place.
export function ridgeSpeedFactor(relief, from) {
  const up = radialValue(relief, from);
  const curvature = -(up + radialValue(relief, from + 180)) / 2;
  return clamp(1 + 0.5 * curvature - 0.5 * Math.max(0, up), 0.75, 1.25);
}

// Les flancs d'une combe retiennent une partie du dépôt. Un rebord en amont
// peut charger un versant de travers. Conserver les deux budgets séparément.
export function depositionWeights(relief, from, cols, exposure) {
  const bank = clamp(radialValue(relief, from), 0, 0.5);
  const drift = [0], fall = [0], lateral = [0];
  let baseFall = 0, newFall = 0;
  for (let i = 1; i < cols.length; i++) {
    const e = exposure[i], az = cols[i].az;
    const sides = (radialValue(relief, az - 90) + radialValue(relief, az + 90)) / 2;
    const trap = 1 + clamp(sides, 0, 0.5);
    lateral[i] = bank * Math.max(0, 1 - Math.abs(e) / 0.3);
    drift[i] = Math.max(0, -e - 0.3) * trap + lateral[i];
    fall[i] = Math.max(0, -e) * trap + lateral[i];
    // Part latérale du surplus de chute. Pour le stock érodé, les deux
    // mécanismes sont exclusifs (de part et d'autre du seuil de 0,3).
    lateral[i] = fall[i] ? lateral[i] / fall[i] : 0;
    baseFall += Math.max(0, -e);
    newFall += fall[i];
  }
  // La redistribution de la chute ne crée pas de précipitations. La perte
  // par sublimation reste réservée au stock érodé, dans Simulation.run.
  const scale = newFall > 0 ? baseFall / newFall : 0;
  for (let i = 1; i < fall.length; i++) fall[i] *= scale;
  return { drift, fall, lateral };
}
