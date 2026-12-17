import { clamp } from '../core/util.js';
import { Layer } from './layer.js';

// Fraction solide des précipitations : transition linéaire autour du seuil
// (SNOWPACK : THRESH_RAIN = 1.2 °C ; zone mixte paramétrable).
export function snowFraction(TA, p) {
  const t0 = p.rainSnowThreshold - p.rainSnowWidth / 2;
  return clamp(1 - (TA - t0) / Math.max(p.rainSnowWidth, 1e-6), 0, 1);
}

// Densité de la neige fraîche.
// 'pahaut' : rho = 109 + 6 (Ta − Tf) + 26 U^0.5, min 50 kg m-3 (Pahaut 1976, utilisée par Crocus, Vionnet et al. 2012).
export function newSnowDensity(TA, VW, p) {
  if (p.newSnowLaw === 'fixed') return p.newSnowFixedRho;
  return clamp(109 + 6 * TA + 26 * Math.sqrt(Math.max(VW, 0)), 50, 350);
}

// Crée une couche de neige fraîche pour une masse donnée (kg m-2).
// Variables initiales Crocus : d = clamp(1.29 − 0.17 U, 0.2, 1), s = clamp(0.08 U + 0.38, 0.5, 0.9).
export function makeNewSnow(mass, TA, VW, t, p) {
  const rho = newSnowDensity(TA, VW, p);
  return new Layer({
    M: mass, W: 0, h: mass / rho, T: Math.min(TA, 0),
    d: clamp(1.29 - 0.17 * VW, 0.2, 1), s: clamp(0.08 * VW + 0.38, 0.5, 0.9),
    gs: 0.3, born: t, age: 0, type: 'PP', origin: 'snow',
  });
}
