import { PHYS } from '../core/constants.js';

// Rétention capillaire maximale (Coléou & Lesaffre 1998), en fraction massique de la neige humide :
// Wmax = 0.057 Φ/(1−Φ) + 0.017, Φ : porosité.
export function retentionCapacity(l) {
  const phi = Math.max(0.05, Math.min(0.95, 1 - l.M / (PHYS.rhoIce * Math.max(l.h, 1e-6))));
  // la relation a été établie pour des neiges de densité moyenne ; on la plafonne à 15 % massique
  const f = Math.min(0.15, 0.057 * (phi / (1 - phi)) + 0.017);
  // conversion fraction massique -> masse d'eau retenue (kg m-2)
  const byMass = (f * l.M) / (1 - f);
  // limite par l'espace poreux disponible
  return Math.min(byMass, phi * l.h * PHYS.rhoWater * 0.9);
}

// Percolation de type "bucket" : l'excédent passe à la couche inférieure ;
// ce qui sort par la base devient du ruissellement.
// Le transit est limité par pas de temps (vitesse de front ~ 0.3 m/h) pour garder une dynamique.
export function percolate(layers, rainKg, dt) {
  let input = rainKg; // eau entrant par le haut (pluie)
  let runoff = 0;
  const maxFront = (0.3 * dt) / 3600; // m d'avancée de l'eau par pas
  let traveled = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    l.W += input;
    input = 0;
    if (l.W > 0) l.wetHist = true;
    const cap = retentionCapacity(l);
    if (l.W > cap) {
      const excess = l.W - cap;
      // barrière capillaire : passage ralenti vers une couche à grains nettement plus gros
      const below = layers[j - 1];
      let pass = excess;
      if (below && below.gs > l.gs * 2 && below.W < retentionCapacity(below) * 0.5) pass *= 0.3;
      if (traveled > maxFront && below) pass *= 0.5;
      // l'eau retenue ne peut pas dépasser le volume poreux : le surplus est forcé vers le bas
      const vmax = Math.max(0, l.h - l.M / PHYS.rhoIce) * PHYS.rhoWater;
      if (l.W - pass > vmax) pass = l.W - vmax;
      pass = Math.min(Math.max(pass, 0), l.W);
      l.W -= pass;
      input = pass;
    }
    traveled += l.h;
  }
  runoff += input;
  return runoff;
}

// Indice LWC (Mitterer et al. 2011) : teneur moyenne en eau des 50 cm supérieurs / 3 %.
// Eau accumulée à une interface proche de la surface : couche des `depth` m supérieurs dont la teneur
// en eau dépasse `min` et le double de celle de la couche du dessous (barrière capillaire : la neige
// récente mouillée repose sur une neige plus sèche ou à plus gros grains). Renvoie la teneur (0 si aucune).
export function surfacePond(layers, depth = 0.3, min = 0.06) {
  let z = 0, best = 0;
  for (let j = layers.length - 1; j > 0 && z < depth; j--) {
    const l = layers[j], b = layers[j - 1];
    z += l.h;
    if (l.lwc >= min && l.lwc >= 2 * b.lwc) best = Math.max(best, l.lwc);
  }
  return best;
}

export function lwcIndex(layers, depth = 0.5) {
  let acc = 0, z = 0;
  for (let j = layers.length - 1; j >= 0 && z < depth; j--) {
    const l = layers[j];
    const dz = Math.min(l.h, depth - z);
    acc += l.lwc * dz; z += dz;
  }
  if (z <= 0) return 0;
  return acc / z / 0.03;
}
