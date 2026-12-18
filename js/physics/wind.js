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
    else { const f = (l.M - rem) / l.M; l.M -= rem; l.h *= f; l.refrozen *= f; rem = 0; }
  }
  return mass - rem;
}

// Une plaque à vent reste ouverte 6 h après son premier dépôt : elle reçoit la neige soufflée
// et la neige qui tombe pendant ce temps (voir Column.step). Une seule couche par épisode et non
// une alternance de pellicules soufflées et de neige tombée, heure par heure.
export const DRIFT_WINDOW = 6 * 3600 * 1000;

// Dépôt d'une plaque à vent (grains fragmentés, densité élevée).
export function deposit(layers, mass, TA, t, rho) {
  if (mass <= 0) return;
  const top = layers[layers.length - 1];
  if (top && top.windSlab && t - top.born < DRIFT_WINDOW) {
    top.M += mass; top.h += mass / rho; return;
  }
  layers.push(new Layer({
    M: mass, h: mass / rho, T: Math.min(TA, 0), d: 0.15, s: 0.6, gs: 0.25,
    born: t, type: 'DF', windSlab: true, origin: 'wind',
  }));
}

// Flux de saltation (Pomeroy & Gray 1990, sous la forme de Liston & Sturm 1998, éq. 2, 5 et 6,
// vérifiées dans l'article) :
//   u* = U κ / ln(z / z0), avec z0 = 0.12 u*² / (2 g) pendant la saltation (au moins z0 de la neige) ;
//   Q = (0.68 / u*) (ρa / g) u*t (u*² − u*t²)   (kg m-1 s-1).
// Le seuil u*t est tiré du seuil à 10 m (Li & Pomeroy 1997) avec la rugosité de la neige immobile.
// Masse déplacée par m² et par heure : Q × 3600 / windDriftLength, longueur sur laquelle la neige
// arrachée se dépose sous le vent.
export function saltationFlux(U, Ut, z0snow, rhoA = 1.0) {
  if (!(U > Ut)) return 0;
  const k = 0.4, zr = 10, g = 9.81;
  const ust = (k * Ut) / Math.log(zr / z0snow);
  let us = (k * U) / Math.log(zr / z0snow);
  for (let i = 0; i < 8; i++) us = (k * U) / Math.log(zr / Math.max(z0snow, (0.12 * us * us) / (2 * g)));
  if (us <= ust) return 0;
  return (0.68 / us) * (rhoA / g) * ust * (us * us - ust * ust);
}
export function transportRate(U, Ut, p) {
  const rhoA = 1.225 * Math.exp(-(p.altitude || 0) / 8500);
  return (saltationFlux(U, Ut, p.z0, rhoA) * 3600) / p.windDriftLength;
}

// Facteur d'exposition au vent : +1 face au vent (érosion), −1 sous le vent (dépôt).
export function exposure(aspectAz, windFrom) {
  return Math.cos(((aspectAz - windFrom) * Math.PI) / 180);
}

export const windPackFactor = (U) => clamp((U - 5) / 5, 0, 3);
