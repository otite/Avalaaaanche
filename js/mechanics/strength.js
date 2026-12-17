import { PHYS, PERSISTENT } from '../core/constants.js';
import { clamp } from '../core/util.js';

// Résistance au cisaillement (Pa) par classe de grains : loi puissance de la densité,
// de la forme utilisée par Jamieson & Johnston (2001).
// ATTENTION : les coefficients n'ont pas pu être vérifiés dans l'article original. Ils sont calés
// sur les ordres de grandeur mesurés au cadre de cisaillement : couches fragiles persistantes
// 0.3–2 kPa, grains ronds 1–10 kPa. Voir docs/PARAMETRES.md.
export function shearStrength(l, sigmaN = 0) {
  const r = l.rhoDry / PHYS.rhoIce;
  let kPa;
  switch (l.type) {
    case 'PP': case 'DF': kPa = 18.5 * r ** 2.11; break;
    case 'FC': case 'DH': kPa = 9.4 * r ** 1.66; break;
    // givre enfoui : 0.3–1.4 kPa sur le terrain (Jamieson & Schweizer 2000), plus faible pour les grands cristaux
    case 'SH': kPa = clamp(0.7 - 0.12 * l.gs, 0.25, 0.7); break;
    case 'IF': kPa = 50; break;
    default: kPa = 14.5 * r ** 1.73; // RG, RGwp, MF, MFcr
  }
  let tau = kPa * 1000;
  // gain de résistance sous charge pour les couches persistantes (frittage sous pression, simplifié)
  if (PERSISTENT.has(l.type)) {
    tau += 0.08 * sigmaN;
    // renforcement lent par frittage après l'enfouissement (~3 % par jour, plafonné à ×1.8)
    tau *= Math.min(1.8, 1 + 0.03 * (l.age / 24));
  }
  // affaiblissement par l'eau liquide (simplifié)
  tau *= 1 - Math.min(0.8, 10 * l.lwc);
  return tau;
}

// Module d'Young (Pa) : E = 1.873e5 · exp(0.0149 ρ) (Scapozza 2004, utilisé par Gaume et al. 2017).
export const youngModulus = (rho) => 1.873e5 * Math.exp(0.0149 * rho);
export const POISSON = 0.2;

// Résistance à la traction (Pa) : σt = 2.4e5 (ρ/ρice)^2.44 (Sigrist 2006).
export const tensileStrength = (rho) => 2.4e5 * (rho / PHYS.rhoIce) ** 2.44;

// Indice de dureté main (1=F, 2=4F, 3=1F, 4=P, 5=K, 6=I) estimé depuis la densité et le type
// (relations densité-dureté de type Geldsetzer & Jamieson 2000, valeurs approchées).
const ANCHORS = [150, 215, 290, 375, 480, 650];
export function handHardness(l) {
  if (l.type === 'IF') return 6;
  let f = 1;
  if (l.type === 'PP' || l.type === 'DF') f = 0.8;
  else if (l.type === 'FC' || l.type === 'DH' || l.type === 'SH') f = 1.15;
  else if (l.type === 'RGwp') f = 0.9;
  const rho = l.rhoDry;
  let hh;
  const a = ANCHORS.map((x) => x * f);
  if (rho <= a[0]) hh = 1 - (a[0] - rho) / a[0] * 0.5;
  else if (rho >= a[5]) hh = 6;
  else {
    let k = 0; while (rho > a[k + 1]) k++;
    hh = 1 + k + (rho - a[k]) / (a[k + 1] - a[k]);
  }
  if (l.type === 'MFcr') hh = Math.max(hh, 4.5);
  if (l.W > 0) hh = Math.min(hh, 3.5);
  return clamp(hh, 0.5, 6);
}
