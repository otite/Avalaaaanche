import { PHYS } from '../core/constants.js';
import { solveTridiag } from '../core/util.js';
import { percolate, refreeze } from './water.js';
import { surfaceBalance } from './energybalance.js';
import { snowAlbedo, extinction } from './radiation.js';

// Conductivité thermique effective de la neige (Sturm et al. 1997), rho en kg m-3.
export function snowConductivity(rho) {
  const r = rho / 1000;
  const k = r < 0.156 ? 0.023 + 0.234 * r : 0.138 - 1.01 * r + 3.233 * r * r;
  return Math.max(0.03, k);
}

// Pas de temps thermique : conduction 1D implicite (Euler implicite) couplée au bilan
// d'énergie de surface linéarisé, avec changement de phase.
// col : colonne (layers bas→haut, soil profond→surface, Ts), met : forçage du pas,
// swIn : SW incident sur la pente (W m-2), lwIn : LW incident.
//
// Convention géométrique : les couches stockent M, W par m² HORIZONTAL et h à la VERTICALE
// (comme HS). Tous les flux (SW, LW, H, LE, pluie, flux géothermique) sont par m² DE PENTE.
// Le calcul se fait donc par m² de pente, en géométrie normale à la pente :
//   épaisseur normale = h·cosψ, capacité calorifique = heatCap·cosψ.
// Les masses issues des flux (fonte de surface, sublimation, dépôt), obtenues par m² de pente,
// sont ramenées par m² horizontal (÷ cosψ) avant d'être appliquées aux couches.
// Le sol (profondeurs fixes) est considéré directement en géométrie normale à la pente.
export function heatStep(col, met, swIn, lwIn, p, dt, nSub = 4) {
  const L = col.layers;
  const soil = col.soil;
  const nS = soil.length;
  const hasSnow = L.length > 0;
  const n = nS + L.length;
  const cp = Math.cos(((col.slope || 0) * Math.PI) / 180);
  const k = new Float64Array(n), h = new Float64Array(n), C = new Float64Array(n);
  const T = new Float64Array(n), S = new Float64Array(n);
  for (let i = 0; i < nS; i++) { k[i] = soil[i].k; h[i] = soil[i].h; C[i] = soil[i].C; T[i] = soil[i].T; }
  for (let j = 0; j < L.length; j++) {
    const i = nS + j, l = L[j];
    k[i] = snowConductivity(l.rho); h[i] = Math.max(l.h, 1e-4) * cp; C[i] = Math.max(l.heatCap, 50) * cp; T[i] = l.T;
  }

  // --- Rayonnement solaire : absorption en surface et en profondeur ---
  let swSurf, albedo;
  if (hasSnow) {
    const top = L[L.length - 1];
    const alb = snowAlbedo(top.dopt, top.age / 24);
    albedo = alb.broadband;
    swSurf = swIn * alb.weights[2] * (1 - alb.bands[2]);
    for (let b = 0; b < 2; b++) {
      let I = swIn * alb.weights[b] * (1 - alb.bands[b]);
      if (!p.swExtinction) { swSurf += I; continue; }
      for (let j = L.length - 1; j >= 0 && I > 1e-6; j--) {
        const beta = extinction(L[j].rho, L[j].dopt)[b];
        const a = I * (1 - Math.exp(-beta * h[nS + j])); // trajet normal à la pente
        S[nS + j] += a; I -= a;
      }
      S[nS - 1] += I; // le reste atteint le sol
    }
  } else {
    albedo = p.groundAlbedo;
    swSurf = swIn * (1 - albedo);
  }

  const dts = dt / nSub;
  const diag = { drainage: 0, Ts: 0, swNet: swIn * (1 - albedo), albedo, lwIn, lwOut: 0, H: 0, LE: 0, Qr: 0, melt: 0, subl: 0, depo: 0, G: 0 };
  const top = n - 1;

  for (let s = 0; s < nSub; s++) {
    const Ts0 = col.Ts;
    const eb = surfaceBalance(Ts0, met, swSurf, lwIn, p);
    const Ks = (2 * k[top]) / h[top];
    const F0 = eb.F, F1 = Math.min(eb.dF, -1e-3);

    const build = (dirichlet) => {
      const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), d = new Float64Array(n);
      for (let i = 0; i < n; i++) { b[i] = C[i] / dts; d[i] = (C[i] / dts) * T[i] + S[i]; }
      for (let i = 0; i < n - 1; i++) {
        const K = 1 / (h[i] / (2 * k[i]) + h[i + 1] / (2 * k[i + 1]));
        b[i] += K; b[i + 1] += K; c[i] = -K; a[i + 1] = -K;
      }
      d[0] += p.geoFlux;
      if (dirichlet) { b[top] += Ks; /* Ts = 0 */ }
      else {
        const at = (Ks * (F0 - F1 * Ts0)) / (Ks - F1);
        const bt = (Ks * F1) / (Ks - F1);
        b[top] -= bt; d[top] += at;
      }
      return solveTridiag(a, b, c, d);
    };

    let Tn = build(false);
    let Ts = (F0 - F1 * Ts0 + Ks * Tn[top]) / (Ks - F1);
    let surfMeltE = 0;
    if (hasSnow && Ts > 0) {
      Tn = build(true);
      Ts = 0;
      const eb0 = surfaceBalance(0, met, swSurf, lwIn, p);
      const cond = Ks * (0 - Tn[top]);
      surfMeltE = Math.max(0, (eb0.F - cond) * dts);
    }
    const ebF = surfaceBalance(Ts, met, swSurf, lwIn, p);
    col.Ts = Ts;
    for (let i = 0; i < n; i++) T[i] = Tn[i];

    // sublimation / dépôt (kg par m² horizontal), appliqués à la couche de surface
    const mflux = (ebF.massFlux * dts) / cp;
    if (hasSnow && mflux > 0) diag.depo += mflux; // ajouté à la surface par surfaceHoar

    // écriture + changement de phase
    for (let i = 0; i < nS; i++) soil[i].T = T[i];
    // fonte de surface : appliquée depuis le haut ; si la couche de surface est trop mince
    // (ex. givre résiduel), le reste de l'énergie fond les couches sous-jacentes.
    let meltLeft = surfMeltE / PHYS.Lf / cp;
    for (let j = L.length - 1; j >= 0 && meltLeft > 0; j--) {
      const dm = Math.min(meltLeft, L[j].M);
      meltMass(L[j], dm); diag.melt += dm; meltLeft -= dm;
    }
    for (let j = 0; j < L.length; j++) {
      const l = L[j];
      l.T = T[nS + j];
      if (l.T > 0) {
        const E = l.heatCap * l.T;
        const dm = Math.min(E / PHYS.Lf, l.M);
        meltMass(l, dm); diag.melt += dm;
        l.T = l.M > 0 ? (E - dm * PHYS.Lf) / Math.max(l.heatCap, 1) : 0;
        if (l.M > 0) l.T = Math.min(l.T, 0);
      } else if (l.T < 0 && l.W > 0) {
        refreeze(l, -l.T * l.heatCap);
      }
    }
    if (hasSnow) diag.drainage += percolate(L, (met.rainMass ?? 0) / nSub, dts);
    for (let j = 0; j < L.length; j++) {
      const l = L[j];
      k[nS + j] = snowConductivity(l.rho);
      T[nS + j] = l.T;
      C[nS + j] = Math.max(l.heatCap, 50) * cp;
      h[nS + j] = Math.max(l.h, 1e-4) * cp;
    }
    if (hasSnow && mflux !== 0) {
      const tl = L[L.length - 1];
      if (mflux < 0) {
        const dm = Math.min(-mflux, tl.M);
        diag.subl += dm;
        const f = tl.M > 0 ? (tl.M - dm) / tl.M : 0;
        tl.M -= dm; tl.h *= f; tl.refrozen *= f;
      }
      // le dépôt (givre) est traité par le module de métamorphose (givre de surface)
    }

    diag.Ts += Ts / nSub;
    diag.lwOut += ebF.lwOut / nSub;
    diag.H += ebF.H / nSub; diag.LE += ebF.LE / nSub; diag.Qr += ebF.Qr / nSub;
    diag.G += (Ks * (Ts - T[top])) / nSub;
  }
  return diag;
}

function meltMass(l, dm) {
  if (dm <= 0) return;
  const f = l.M > 0 ? (l.M - dm) / l.M : 0;
  l.refrozen *= f;
  l.M -= dm; l.W += dm;
  // le squelette de glace fond : l'épaisseur diminue, l'eau reste dans la couche
  l.h = Math.max(l.h * f, l.W / PHYS.rhoWater);
  l.wetHist = true;
}
