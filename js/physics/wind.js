import { clamp } from '../core/util.js';
import { Layer } from './layer.js';

// Vitesse seuil du vent à 10 m pour le transport de neige sèche (Li & Pomeroy 1997) :
// U10t = 9.43 + 0.18 T + 0.0033 T² (m s-1). La neige fraîche peu liée part plus tôt (~4–6 m s-1).
export function thresholdWind(top, TA) {
  if (!top) return Infinity;
  if (top.W > 0.01 || top.frozenCrust || top.type === 'MFcr' || top.type === 'IF') return Infinity;
  const base = 9.43 + 0.18 * TA + 0.0033 * TA * TA;
  if (top.d > 0.5 && top.age < 36) return Math.min(base, 5);
  if (top.d > 0) return Math.min(base, 6.5);
  if (top.rhoDry > 300) return base + 4;
  return base;
}

// Couche qui fixe le seuil de transport : la première sous le givre de surface (emporté avec la neige
// meuble qu'il recouvre) et sous les pellicules de moins de 5 mm.
export function transportSurface(layers) {
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (l.type !== 'SH' && !l.sh && l.h >= 0.005) return l;
  }
  return layers[layers.length - 1];
}

// Masse érodable : couches sèches et peu denses de surface, jusqu'à la première couche dure.
export function erodibleMass(layers) {
  let m = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (l.W > 0.01 || l.rhoDry > 300 || l.frozenCrust) break;
    m += l.M;
    if (m > 60) break;
  }
  return m;
}

// Retire une masse donnée des couches de surface (érosion).
export function erode(layers, mass) {
  let rem = mass;
  while (rem > 1e-6 && layers.length) {
    const l = layers[layers.length - 1];
    if (l.M <= rem + 1e-9) { rem -= l.M; layers.pop(); }
    else { const f = (l.M - rem) / l.M; l.M -= rem; l.h *= f; rem = 0; }
  }
  return mass - rem;
}

// Dépôt d'une plaque à vent (grains fragmentés, densité élevée).
export function deposit(layers, mass, TA, t, rho) {
  if (mass <= 0.01) return;
  const top = layers[layers.length - 1];
  if (top && top.windSlab && t - top.born < 6 * 3600 * 1000) {
    top.M += mass; top.h += mass / rho; return;
  }
  layers.push(new Layer({
    M: mass, h: mass / rho, T: Math.min(TA, 0), d: 0.15, s: 0.6, gs: 0.25,
    born: t, type: 'DF', windSlab: true, origin: 'wind',
  }));
}

// Taux de transport (kg m-2 h-1) : loi cubique de l'excès de vitesse
// (forme de Pomeroy & Gray 1990 pour la saltation, Q ∝ u*³ ; coefficient calibré simplement).
export function transportRate(U, Ut, coef) {
  if (!(U > Ut)) return 0;
  return coef * (U - Ut) ** 3;
}

// Facteur d'exposition au vent : +1 face au vent (érosion), −1 sous le vent (dépôt).
export function exposure(aspectAz, windFrom) {
  return Math.cos(((aspectAz - windFrom) * Math.PI) / 180);
}

export const windPackFactor = (U) => clamp((U - 5) / 5, 0, 3);
