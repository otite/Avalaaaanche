import { HOUR } from '../core/util.js';
import { Layer } from './layer.js';
import { mergeLayers } from './layering.js';

const barrier = l => l.W > 0.01 || l.frozenCrust || l.type === 'MFcr' || l.type === 'IF';

// Vitesse seuil du vent à 10 m pour le transport de neige sèche (Li & Pomeroy 1997) :
// U10t = 9.43 + 0.18 T + 0.0033 T² (m s-1). La neige fraîche peu liée part plus tôt (~4–6 m s-1).
export function thresholdWind(top, TA) {
  if (!top) return Infinity;
  if (barrier(top)) return Infinity;
  const base = 9.43 + 0.18 * TA + 0.0033 * TA * TA;
  if (top.d > 0.5 && top.age < 36) return Math.min(base, 5);
  if (top.d > 0) return Math.min(base, 6.5);
  if (top.rhoDry > 300) return base + 4;
  return base;
}

// Couche qui fixe le seuil de transport : la première sous le givre de surface (emporté avec la neige
// meuble qu'il recouvre) et sous les pellicules de moins de 5 mm.
export function transportSurface(layers, start = layers.length - 1) {
  for (let j = start; j >= 0; j--) {
    const l = layers[j];
    if (barrier(l) || l.rhoDry > 300) return l;
    if (l.type !== 'SH' && !l.sh && l.h >= 0.005) return l;
  }
  return layers[start];
}

// Masse érodable : couches sèches et peu denses de surface, jusqu'à la première couche dure.
export function erodibleMass(layers) {
  let m = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (barrier(l) || l.rhoDry > 300) break;
    m += l.M;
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

// Regrouper au plus six heures de dépôts consécutifs sur une même exposition.
export const DRIFT_WINDOW = 6 * HOUR;

// Dépôt d'une plaque à vent (grains fragmentés, densité élevée).
export function deposit(layers, mass, TA, t, rho) {
  if (mass <= 0) return;
  const top = layers[layers.length - 1];
  const drift = new Layer({
    M: mass, h: mass / rho, T: Math.min(TA, 0), d: 0.15, s: 0.6, gs: 0.25,
    born: t, type: 'DF', windSlab: true, origin: 'wind',
  });
  if (top?.windSlab && t - top.lastDrift <= HOUR && t - top.born < DRIFT_WINDOW) {
    layers[layers.length - 1] = mergeLayers(top, drift);
  } else layers.push(drift);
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

// Temps restant dans l'heure : le seuil de poudreuse ne s'applique pas à la
// neige plus ancienne découverte après les premiers millimètres d'érosion.
export function erosionMass(layers, stock, U, TA, facing, p) {
  if (!(stock > 0 && facing > 0.3)) return 0;
  let time = 1, mass = 0;
  for (let j = layers.length - 1; j >= 0 && time > 0 && mass < stock; j--) {
    const threshold = thresholdWind(transportSurface(layers, j), TA);
    const rate = transportRate(U, threshold, p) * facing;
    if (!(rate > 0)) break;
    const take = Math.min(layers[j].M, stock - mass, rate * time);
    mass += take;
    time -= take / rate;
  }
  return mass;
}

// Crocus, option VI12 (version 3.0.2, équations 59–64 et annexe E).
// d et s sont sans dimension, gs en mm. L'indice utilise le vent à 5 m.
export function windDriftIndex(l, U5) {
  const grain = l.d > 0 ? 0.5 * (1 - l.s) + 0.75 * l.d : 0.833 * (1 - l.s) - 0.583 * l.gs;
  const density = 1.25 - 0.004 * (Math.max(50, l.rhoDry) - 50);
  let mobility = 0.34 * grain + 0.66 * density;
  if (l.wetHist) mobility = Math.min(-0.0583, mobility);
  return Math.max(0, mobility + 1 - 2.868 * Math.exp(-0.085 * U5));
}

// Transformation sur place, sans ajout de masse ni changement de provenance.
export function windHardening(layers, U10, dt, p) {
  if (!(U10 > 0)) return;
  const U5 = U10 * Math.log(5 / p.z0) / Math.log(10 / p.z0);
  let depth = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (barrier(l) || l.sh || l.type === 'SH' || !(l.M > 0 && l.h > 0)) break;
    const index = windDriftIndex(l, U5);
    if (!index) break;
    const dz = l.h * (3.25 - index);
    const effect = Math.min(1, index * Math.exp(-10 * (depth + dz / 2)) * dt / (48 * 3600));
    depth += dz;
    const rho = l.rhoDry;
    if (rho < 350) l.h = l.M / (rho + (350 - rho) * Math.min(1, effect * (p.settlingFactor ?? 1)));
    if (l.d > 0) l.d *= 1 - effect / 2;
    else l.gs = Math.max(0.1, l.gs - 0.5 * effect);
    l.s += (1 - l.s) * effect;
  }
}
