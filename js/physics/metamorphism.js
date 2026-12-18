import { PHYS } from '../core/constants.js';
import { clamp } from '../core/util.js';
import { Layer, isWindSlab } from './layer.js';
import { snowConductivity } from './heat.js';

// Gradient de température (K m-1) de chaque couche, à partir des températures d'interface.
export function temperatureGradients(layers, Ts, Tsoil, slope = 0) {
  const n = layers.length;
  const G = new Float64Array(n);
  const cos = Math.cos(slope * Math.PI / 180);
  const resistance = layers.map(l => Math.max(l.h, 1e-4) * cos / (2 * snowConductivity(l.rho)));
  const edge = (i, j) => (layers[i].T * resistance[j] + layers[j].T * resistance[i]) / (resistance[i] + resistance[j]);
  for (let j = 0; j < n; j++) {
    const l = layers[j];
    const below = j > 0 ? layers[j - 1] : null;
    const above = j < n - 1 ? layers[j + 1] : null;
    const Tb = below ? edge(j, j - 1) : Tsoil;
    const Tt = above ? edge(j, j + 1) : Ts;
    G[j] = Math.abs(Tt - Tb) / Math.max(l.h * cos, 1e-4);
  }
  return G;
}

// Taux de la neige sèche, par jour, repris de SNOWPACK (Metamorphism::ddRate et spRateDEFAULT,
// code source vérifié le 17/12/2026) : formes de Crocus (Brun et al. 1992) recalées par M. Lehning
// et S. Bellaire. Au-delà de 5 K/m, la sphéricité baisse en (G − 5) et non en G^0.4 : un gradient
// modéré (5–15 K/m) ne transforme presque plus la neige en faces planes en quelques jours.
// e = exp(−6000 / T).
export function ddRate(g, e) {
  return Math.max(-1, g < 5 ? -3e8 * e : -1.5e8 * e * Math.sqrt(g));
}
export function spRate(g, e, s) {
  if (g < 5) return s < 0.49 ? (5 - g) * 0.2e8 * e * Math.max(s, 0.01) : (5 - g) * 0.5e8 * e;
  return -((g - 5) * 0.5e8 * e) / 17;
}

// Métamorphose (SNOWPACK pour la dendricité et la sphéricité de la neige sèche, Brun 1989 pour la
// neige humide, Marbouty 1980 pour la croissance des faces). Taux exprimés par jour.
export function metamorphose(layers, G, dt) {
  const dtd = dt / 86400;
  for (let j = 0; j < layers.length; j++) {
    const l = layers[j];
    const g = G[j];
    const TK = Math.min(l.T, 0) + PHYS.Tf;
    const e = Math.exp(-6000 / TK);
    const wet = l.W > 1e-3 && l.lwc > 1e-4;
    l.age += dt / 3600;

    if (l.sh) { // givre de surface : évolue peu une fois enfoui ; l'humidification le détruit
      if (wet) { l.sh = false; l.d = 0; l.s = 0.5; }
      else continue;
    }

    if (wet) {
      const th = clamp((100 * l.W) / (l.M + l.W), 0, 15); // % massique
      const r = (th ** 3) / 16;
      if (l.d > 0) { l.d -= r * dtd; l.s += r * dtd; }
      else {
        l.s += r * dtd;
        // croissance des grains humides (Brun 1989) : dv/dt = 1.28e-8 + 4.22e-10 θ³ (mm³ s-1)
        const v = (Math.PI * l.gs ** 3) / 6 + (1.28e-8 + 4.22e-10 * th ** 3) * dt;
        l.gs = Math.cbrt((6 * v) / Math.PI);
      }
    } else if (l.d > 0) {
      l.d += ddRate(g, e) * dtd;
      l.s += spRate(g, e, l.s) * dtd;
    } else {
      l.s += spRate(g, e, l.s) * dtd;
      if (g < 5) {
        // mûrissement lent des grains ronds
        l.gs += 0.01 * Math.exp(-6000 * (1 / TK - 1 / PHYS.Tf)) * dtd / Math.max(l.gs, 0.2);
      } else {
        if (g > 15) { // croissance des faces (Marbouty 1980)
          const fT = l.T >= -6 ? 1 : Math.max(0, 1 + (l.T + 6) / 34);
          const rhoD = l.rhoDry;
          const hR = rhoD < 150 ? 1 : Math.max(0, 1 - (rhoD - 150) / 250);
          const gG = Math.min(1, (g - 15) / 10);
          l.gs += fT * hR * gG * 0.09 * dtd; // 1.0417e-9 m s-1 = 0.09 mm j-1
        }
      }
    }
    if (l.d < 0) { l.s = clamp(l.s, 0, 1); l.gs = Math.max(l.gs, 0.1 * (4 - l.s)); l.d = 0; }
    l.d = clamp(l.d, 0, 1); l.s = clamp(l.s, 0, 1); l.gs = clamp(l.gs, 0.1, 10);
    if (wet || l.W > 0) l.wetHist = true;
  }
}

// Classification morphologique (Fierz et al. 2009) à partir des variables d'état.
export function classify(l, G = 0) {
  if (l.rhoDry > 700) return 'IF';
  if (l.sh) return 'SH';
  if (l.wetHist && (l.W > 0 || l.s > 0.35)) {
    if (l.W > 1e-3) return 'MF';
    return l.frozenCrust ? 'MFcr' : 'MF';
  }
  if (l.d > 0.75 && l.age < 48) return 'PP';
  if (l.d > 0) return 'DF';
  if (l.s < 0.1 && l.gs > 1.5) return 'DH';
  if (l.s < 0.4) return 'FC';
  if (isWindSlab(l.windFraction)) return 'RGwp';
  return 'RG';
}

// Givre de surface : croissance par dépôt de vapeur (flux latent négatif vers la neige)
// par nuit claire et vent faible (Föhn 2001 ; Hachikubo & Akitaya 1997).
export function surfaceHoar(col, depo, met, t) {
  const L = col.layers;
  if (!L.length) return;
  const top = L[L.length - 1];
  // destruction par le vent
  if (top.sh && met.VW > 7) { col.blownTot = (col.blownTot || 0) + top.swe; L.pop(); return; }
  if (depo <= 0) return;
  // conditions de formation : vent faible, ciel dégagé (refroidissement radiatif), pas de précipitations.
  // Sinon, le dépôt de vapeur s'ajoute simplement à la couche de surface (bilan de masse fermé).
  if (met.VW > 4 || col.Ts > -0.5 || met.PSUM > 0.02 || met.CC > 0.5) {
    top.addIce(depo); top.h += depo / Math.max(top.rhoDry, 100);
    return;
  }
  const rhoSH = 100;
  if (top.sh) {
    top.addIce(depo); top.h += depo / rhoSH;
    top.gs = clamp(1 + 25 * top.M, 1, 10);
  } else {
    L.push(new Layer({ M: depo, h: depo / rhoSH, T: col.Ts, d: 0, s: 0, gs: 1, born: t, sh: true, type: 'SH', origin: 'hoar' }));
  }
}
