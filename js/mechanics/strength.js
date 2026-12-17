import { PHYS } from '../core/constants.js';
import { clamp } from '../core/util.js';

// Résistance au cisaillement, reprise de SNOWPACK (StabilityAlgorithms::setShearStrengthDEFAULT,
// code source vérifié le 17/12/2026), d'après Jamieson & Johnston (1998, 2001) :
//   τ = c + φ·σn   (kPa), c = a·(ρ/ρ_glace)^b selon le type de grain, φ = 0.08·c + 0.224
//   (sans gain de charge pour les faces planes et gobelets, comme Jamieson & Johnston 1998).
// Givre de surface enfoui : régression de B. Jamieson (14/02/2003), modèle sh_mod = 2 de SNOWPACK.
// Croûtes de regel : 4 kPa (SNOWPACK). Glace : 50 kPa (choix Avalaaaanche, non évaluée par SNOWPACK).
// ctx : { sigN : contrainte normale (Pa), W : masse au-dessus (kg/m²), D : profondeur du toit de
// la couche (m), HS : hauteur de neige (m) }.
export function strengthLaw(l, ctx = {}) {
  const r = l.rhoDry / PHYS.rhoIce;
  const law = (a, b, load = true) => { const c = a * r ** b; return { c, phi: load ? 0.08 * c + 0.224 : 0 }; };
  switch (l.type) {
    case 'PP': {
      const c = 2.85 * r ** 1.13;
      return { c, phi: 0.08 * c + 0.056 + 0.022 * (ctx.sigN || 0) / 1000 };
    }
    case 'DF': return law(8.75, 1.54);
    case 'RG': case 'RGwp': return law(7.39, 1.2);
    case 'MF': return law(21, 1.24);
    case 'MFcr': return { c: 4, phi: 0.08 * 4 + 0.224 };
    case 'IF': return { c: 50, phi: 0 };
    case 'SH': {
      const W = ctx.W || 0;
      const c = 0.429 + 0.0138 * (l.age / 24) + 1.12 * (W * PHYS.g) / 1000 - 0.596 * (ctx.D || 0)
        + 0.0785 * (ctx.HS || 0) - 27.1 * l.h + 0.0202 * Math.min(l.T, 0);
      return { c: Math.max(0.1, c), phi: 0 };
    }
    default: return law(18.5, 2.11, false); // FC, DH
  }
}
// Résistance (Pa) à partir de la cohésion c (kPa, éventuellement plafonnée par la couche du dessus).
export function shearStrengthFrom({ c, phi }, l, sigN = 0) {
  const tau = (c + phi * sigN / 1000) * 1000;
  // affaiblissement par l'eau liquide (simplifié, propre à Avalaaaanche)
  return tau * (1 - Math.min(0.8, 10 * l.lwc));
}
export const shearStrength = (l, ctx = {}) => shearStrengthFrom(strengthLaw(l, ctx), l, ctx.sigN || 0);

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
