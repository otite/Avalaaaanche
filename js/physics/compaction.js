import { PHYS } from '../core/constants.js';

// Tassement visqueux (Vionnet et al. 2012, éq. 11-12) + tassement par métamorphose
// destructive de la neige fraîche (Anderson 1976, repris dans SNTHERM / Jordan 1991).
// sigma : contrainte de surcharge (Pa) = g × masse sus-jacente (+ moitié de la couche).
export function viscosity(l) {
  const eta0 = 7.62237e6;     // Pa s
  const a = 0.1, b = 0.023, c = 250;
  const f1 = 1 / (1 + 60 * l.lwc); // eau liquide : la neige humide se tasse plus vite
  const f2 = Math.min(4, Math.exp(Math.min(0.4, l.gs - 0.2) / 0.1)); // effet de la taille de grain
  const rho = Math.max(l.rhoDry, 30);
  return f1 * f2 * eta0 * (rho / c) * Math.exp(a * -Math.min(l.T, 0) + b * rho);
}

export function compact(layers, dt, p, windPack = 0, slope = 0) {
  let load = 0; // kg m-2 au-dessus
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (l.h <= 0) continue;
    const sigma = PHYS.g * (load + 0.5 * l.swe) * Math.cos(slope * Math.PI / 180) ** 2;
    let rate = sigma / viscosity(l); // s-1

    // métamorphose destructive (neige récente, Anderson 1976)
    const rhoD = l.rhoDry;
    if (rhoD < 400) {
      let c = 2.778e-6 * Math.exp(-0.04 * -Math.min(l.T, 0));
      if (rhoD > 150) c *= Math.exp(-0.046 * (rhoD - 150));
      if (l.W > 0) c *= 2;
      rate += c * Math.max(l.d, 0.1);
    }
    // tassement par le vent en surface (Crocus, simplifié) : couches proches de la surface
    if (windPack > 0 && load < 15 && rhoD < p.windSlabRho) {
      rate += windPack * 2e-6 * Math.exp(-load / 5);
    }
    const strain = Math.min(rate * dt * (p.settlingFactor ?? 1), 0.5);
    let hn = l.h * (1 - strain);
    // densité plafonnée à la glace
    const hmin = l.M / PHYS.rhoIce + l.W / PHYS.rhoWater;
    l.h = Math.max(hn, hmin);
    load += l.swe;
  }
}
