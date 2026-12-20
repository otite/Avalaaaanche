import { PHYS } from '../core/constants.js';

// Critère de composition, distinct du diagnostic de charge éolienne (release.js).
// Les instantanés sont stockés en Float32. Garder la même comparaison à 40 %.
export const isWindSlab = fraction => Math.fround(fraction) > Math.fround(0.4);

// Fraction de la masse solide issue du transport. Un retrait homogène (fonte,
// sublimation, érosion) ou une subdivision ne change pas cette proportion.
export function mixedWindFraction(a, mass, fraction = 0) {
  const total = a.M + mass;
  return total > 0 ? (a.M * a.windFraction + mass * fraction) / total : 0;
}

// Une couche de neige. Coordonnées verticales (épaisseur mesurée à la verticale,
// masses par m² horizontal), comme la hauteur de neige HS mesurée.
// Variables microstructurales de Brun et al. (1992) / Vionnet et al. (2012) :
//   d  : dendricité (0..1), s : sphéricité (0..1), gs : taille de grain (mm).
export class Layer {
  constructor(o = {}) {
    this.M = o.M ?? 0;          // masse de glace, kg m-2
    this.W = o.W ?? 0;          // masse d'eau liquide, kg m-2
    this.h = o.h ?? 0;          // épaisseur, m
    this.T = o.T ?? -5;         // température, °C
    this.d = o.d ?? 1;
    this.s = o.s ?? 0.5;
    this.gs = o.gs ?? 0.3;
    this.born = o.born ?? 0;    // date de dépôt (ms)
    this.id = o.id ?? (o.origin ?? 'snow') + '@' + (o.born ?? 0);
    this.refrozen = o.refrozen ?? 0;
    this.cycles = o.cycles ?? 0;
    this.wasWet = o.wasWet ?? false;
    this.age = o.age ?? 0;      // h
    this.type = o.type ?? 'PP';
    this.wetHist = o.wetHist ?? false; // a été humide
    this.frozenCrust = o.frozenCrust ?? false;
    this.windSlab = o.windSlab ?? false; // interface de dépôt à préserver lors du remaillage
    this.windFraction = o.windFraction ?? (this.windSlab ? 1 : 0);
    this.lastDrift = o.lastDrift ?? (this.windSlab ? this.born : -Infinity);
    this.sh = o.sh ?? false;    // givre de surface
    this.origin = o.origin ?? 'snow'; // snow | rain | wind | hoar
  }
  addIce(mass, fraction = 0) {
    this.windFraction = mixedWindFraction(this, mass, fraction);
    this.M += mass;
  }
  get rho() { return this.h > 0 ? (this.M + this.W) / this.h : 0; }
  get rhoDry() { return this.h > 0 ? this.M / this.h : 0; }
  get lwc() { return this.h > 0 ? this.W / (PHYS.rhoWater * this.h) : 0; } // fraction volumique
  get porosity() { return Math.max(0, 1 - this.M / (PHYS.rhoIce * this.h) - this.lwc); }
  get swe() { return this.M + this.W; }
  // capacité calorifique surfacique (J m-2 K-1)
  get heatCap() { return this.M * PHYS.cpIce + this.W * PHYS.cpWater; }
  // diamètre optique (mm), Vionnet et al. 2012 éq. (dendritique) ou taille de grain
  get dopt() {
    if (this.d > 0) return 0.1 * (this.d + (1 - this.d) * (4 - this.s)) * 1.0;
    // non dendritique (Crocus) : d_opt = s·gs + (1−s)·max(0.4 mm, gs/2)
    return Math.max(0.1, this.s * this.gs + (1 - this.s) * Math.max(0.4, this.gs / 2));
  }
  // surface spécifique approchée (m2 kg-1) : SSA = 6/(rho_ice * dopt)
  get ssa() { return 6 / (PHYS.rhoIce * this.dopt * 1e-3); }
  clone() { return new Layer({ ...this }); }
}

// Sol : couches de sol fixes sous le manteau.
export function makeSoil(T0) {
  const thick = [0.05, 0.1, 0.15, 0.3, 0.6, 1.0];
  return thick.map((h) => ({ h, T: T0, k: 1.5, C: 2.0e6 * h }));
}
