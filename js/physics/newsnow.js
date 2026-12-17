import { clamp, wetBulb } from '../core/util.js';
import { Layer } from './layer.js';

// Fraction solide des précipitations : transition linéaire autour du seuil
// (SNOWPACK : THRESH_RAIN = 1.2 °C ; zone mixte paramétrable).
export function snowFraction(TA, p, RH, TW) {
  if (p.phaseLaw === 'wetBulb' && (TW != null || RH != null))
    TA = TW ?? Math.min(TA, wetBulb(TA, clamp(RH, 5, 100)));
  // Variante exploratoire, centrée sur le seuil utilisateur à 90 % HR.
  if (p.phaseLaw === 'humidity' && RH != null) {
    const x = (TA - p.rainSnowThreshold + 0.06 * (RH - 90)) * 4 / Math.max(0.1, p.rainSnowWidth);
    // Éviter les traces artificielles de neige sous une pluie chaude.
    return x > 4.6 ? 0 : x < -4.6 ? 1 : 1 / (1 + Math.exp(x));
  }
  const t0 = p.rainSnowThreshold - p.rainSnowWidth / 2;
  return clamp(1 - (TA - t0) / Math.max(p.rainSnowWidth, 1e-6), 0, 1);
}

// Densité de la neige fraîche.
// 'pahaut' : rho = 109 + 6 (Ta − Tf) + 26 U^0.5, min 50 kg m-3 (Pahaut 1976, utilisée par Crocus, Vionnet et al. 2012).
// Supplément de neige humide (calage empirique, pas une loi publiée) : + wetSnowBonus, en rampe
// de 0 à −2 °C jusqu'au plein à +1 °C. Calé sur les hauteurs de neige mesurées au Grand-Bornand
// (74136005, 1430 m) et contrôlé à Flaine (74014004, 1611 m), saison 2026-27 : voir docs/PARAMETRES.md.
export const WET_RAMP = [-2, 1];
export function newSnowDensity(TA, VW, p) {
  if (p.newSnowLaw === 'fixed') return p.newSnowFixedRho;
  const wet = (p.wetSnowBonus || 0) * clamp((TA - WET_RAMP[0]) / (WET_RAMP[1] - WET_RAMP[0]), 0, 1);
  return clamp(109 + 6 * TA + 26 * Math.sqrt(Math.max(VW, 0)) + wet, 50, 350);
}

// Crée une couche de neige fraîche pour une masse donnée (kg m-2).
// Variables initiales Crocus : d = clamp(1.29 − 0.17 U, 0.2, 1), s = clamp(0.08 U + 0.38, 0.5, 0.9).
export function makeNewSnow(mass, TA, VW, t, p) {
  const rho = clamp(newSnowDensity(TA, VW, p) * (p.densityFactor ?? 1), 30, 600);
  return new Layer({
    M: mass, W: 0, h: mass / rho, T: Math.min(TA, 0),
    d: clamp(1.29 - 0.17 * VW, 0.2, 1), s: clamp(0.08 * VW + 0.38, 0.5, 0.9),
    gs: 0.3, born: t, age: 0, type: 'PP', origin: 'snow',
  });
}
