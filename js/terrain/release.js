import { PERSISTENT, GRAIN_BY_CODE } from '../core/constants.js';
import { isWindSlab } from '../physics/layer.js';
import { RECENT_SLAB_HOURS, WIND_LOAD } from '../mechanics/stability.js';

const MIN_RELEASE_SLOPE = 28;

// Taille d'avalanche à partir de la masse (classes canadiennes / EAWS : taille 1 ≈ 10 t … taille 5 ≈ 1e5 t,
// McClung & Schaerer). Interpolée et arrondie à la demi-classe.
export function avalancheSize(massT) {
  const s = Math.log10(Math.max(massT, 1));
  return Math.max(1, Math.min(5, Math.round(s * 2) / 2));
}

function slabInfo(layers, j, p) {
  let W = 0, D = 0, wind = 0, solid = 0;
  let thickness = 0, retained = 0, recentWind = 0;
  for (let k = j + 1; k < layers.length; k++) {
    const l = layers[k];
    // Couche physique au départ naturel, couche décodée lors du test skieur.
    const ice = l.M ?? l.h * l.rho;
    solid += ice;
    const blown = ice * (l.windFraction ?? 0);
    wind += blown;
    W += ice + (l.W ?? l.water ?? 0);
    D += l.h;
    // Une même plaque peut mêler chute et transport. Chercher la masse éolienne
    // encore présente dans un ensemble continu de neige récente et cohésive.
    // Une couche trop légère ou mouillée interrompt cet ensemble.
    if (l.age < RECENT_SLAB_HOURS && l.lwc <= 0.03 && (l.rhoDry ?? l.rho) >= p.minSlabRho) {
      thickness += l.h;
      retained += blown;
      if (Math.fround(thickness) >= Math.fround(p.minSlabThickness)) recentWind = Math.max(recentWind, retained);
    } else {
      thickness = retained = 0;
    }
  }
  const windFraction = solid > 0 ? wind / solid : 0;
  const windOrigin = isWindSlab(windFraction) ? 'drift' : Math.fround(recentWind) > WIND_LOAD ? 'mixed' : null;
  return { D, rho: D > 0 ? W / D : 0, windFraction, windOrigin };
}

function slabProblem(weakType, windOrigin) {
  if (PERSISTENT.has(weakType)) return 'persistent';
  return windOrigin ? 'wind' : 'new';
}

// L'origine de la plaque est indépendante de la nature de la couche fragile.
// Une rupture sur givre reste classée « persistante » dans le journal.
export const isWindSlabEvent = event => event?.kind === 'slab' &&
  (event.windOrigin === 'mixed' || isWindSlab(event.windFraction));

export function windSlabSignal(snap, layers, p, skier, natural = snap.natural) {
  const recent = snap.problems?.includes('wind') ?? false;
  const spontaneous = isWindSlabEvent(natural);
  const bySkier = skier?.triggered && isWindSlabEvent(skier.event);
  // Un départ ayant retiré la neige appartient à la coupe avant rupture.
  // Ne jamais reporter son indice sur les couches encore en place.
  if (spontaneous && natural.removed && !bySkier) return { state: 'released', recent, origin: natural.windOrigin };
  const event = spontaneous && !natural.removed ? natural : bySkier ? skier.event : null;
  if (event) return { state: event === natural ? 'natural' : 'skier', recent,
    weakIndex: event.weakIndex, fraction: event.windFraction, origin: event.windOrigin };

  // Sans rupture, rechercher une plaque sur une interface évaluée par le modèle.
  // Une couche isolée à forte part éolienne ne suffit pas.
  const { weak, candidates, snWeak } = snap.sum;
  for (const j of new Set([weak, ...(candidates ?? []), snWeak])) {
    if (!layers[j] || j === layers.length - 1) continue;
    const slab = slabInfo(layers, j, p);
    // Le seul minimum de Sn, parfois très profond, ne suffit pas pour une plaque mixte.
    if (slab.windOrigin === 'mixed' && j !== weak && !candidates?.includes(j)) continue;
    if (slab.D >= p.minSlabThickness && slab.rho >= p.minSlabRho && slab.windOrigin) {
      return { state: 'slab', recent, weakIndex: j, fraction: slab.windFraction, origin: slab.windOrigin };
    }
  }
  return { state: recent ? 'transport' : 'none', recent };
}

function makeEvent(col, j, kind, trigger, stab, t, p) {
  const L = col.layers;
  const slab = slabInfo(L, j, p);
  const Dn = slab.D * Math.cos((col.slope * Math.PI) / 180);
  const area = p.releaseWidth * p.releaseLength;
  const massT = (area * Dn * slab.rho) / 1000;
  const wl = L[j];
  const r = stab.layers[j] || {};
  const windOrigin = kind === 'slab' ? slab.windOrigin : null;
  const problem = kind === 'slab' ? slabProblem(wl.type, windOrigin) : kind;
  return {
    t, aspect: col.id, slope: col.slope, kind, trigger, problem, windOrigin, windFraction: slab.windFraction,
    depth: Dn, slabRho: slab.rho, weakType: wl.type, weakBorn: wl.born, weakIndex: j,
    Sn: r.Sn, SK: r.SK, rc: r.rc, lwcIdx: stab.summary.lwcIdx, massT, size: avalancheSize(massT),
  };
}

// Évalue les critères de départ naturel pour une colonne. Renvoie un événement ou null.
export function checkNaturalRelease(col, stab, t, p, newSnow24, load24 = newSnow24 * 100) {
  if (!p.naturalRelease || col.slope < MIN_RELEASE_SLOPE) return null;
  if (t - col.lastRelease < p.releaseCooldownH * 3600e3) return null;
  const L = col.layers;
  if (L.length < 2) return null;

  // 1. Plaque sèche : Sn < seuil sur la pente réelle, plaque assez épaisse et cohésive,
  //    et propagation possible (rc court, Gaume et al. 2017).
  //    Pendant un chargement rapide (chute de neige, dépôt éolien), la neige n'a pas le temps de se
  //    renforcer : le seuil de Sn est relevé jusqu'à +30 % (approximation de l'effet de vitesse de chargement).
  const snThr = p.sn38Threshold * (1 + 0.3 * Math.min(1, load24 / 30));
  let best = -1, bestSn = Infinity;
  for (let j = 0; j < L.length - 1; j++) {
    const r = stab.layers[j];
    if (!r || r.Sn >= snThr) continue;
    if (r.depth < p.naturalMinSlab || (r.rhoSlab || 0) < p.minSlabRho) continue;
    if (r.rc > 2 * p.rcThreshold) continue;
    if (L[j].W > 0.01 && L[j].lwc > 0.03) continue; // traité comme neige humide
    if (r.Sn < bestSn) { bestSn = r.Sn; best = j; }
  }
  if (best >= 0) return makeEvent(col, best, 'slab', 'natural', stab, t, p);

  // 2. Neige humide : indice LWC (Mitterer et al. 2011) et eau arrivée sur une interface
  if (stab.summary.lwcIdx >= p.lwcIndexThreshold && col.slope >= 30) {
    let jw = -1;
    for (let j = L.length - 1; j > 0; j--) {
      const l = L[j], b = L[j - 1];
      if (l.lwc > 0.02 && (b.lwc < l.lwc * 0.5 || b.gs > 1.5 * l.gs || b.type === 'MFcr' || PERSISTENT.has(b.type))) { jw = j - 1; }
    }
    if (jw < 0 && stab.summary.lwcIdx >= 1.5 * p.lwcIndexThreshold) {
      // départ ponctuel humide dans les couches de surface saturées
      let z = 0; jw = L.length - 1;
      while (jw > 0 && z < 0.3) { z += L[jw].h; jw--; }
    }
    if (jw >= 0 && slabInfo(L, jw, p).D >= 0.1) return makeEvent(col, jw, 'wet', 'natural', stab, t, p);
  }

  // 3. Avalanche de neige sèche sans cohésion (pentes raides, forte neige fraîche peu liée)
  if (col.slope >= 40 && newSnow24 >= 0.25) {
    const top = L[L.length - 1];
    if ((top.type === 'PP' || top.type === 'DF') && top.rhoDry < 110) {
      let z = 0, j = L.length - 1;
      while (j > 0 && z < newSnow24 && (L[j].type === 'PP' || L[j].type === 'DF')) { z += L[j].h; j--; }
      return makeEvent(col, j, 'loose', 'natural', stab, t, p);
    }
  }
  return null;
}

// Le journal date le début de l'épisode. Le diagnostic horaire reste disponible
// entre deux entrées du journal, sans créer un nouvel événement ni rejouer le calcul.
export function naturalAt(sim, ci, snap, p = sim.p) {
  const aspect = sim.cols[ci].id;
  const logged = sim.events.find(e => e.aspect === aspect && e.t === snap.t);
  if (logged) return { state: 'logged', event: logged };
  if (snap.natural) return { state: 'possible', event: snap.natural };
  if (!p.naturalRelease) return { state: 'off' };
  if (!ci || sim.cols[ci].slope === 0 || !snap.n) return { state: 'unavailable' };
  if (p.releaseRemovesSnow && sim.events.some(e => e.aspect === aspect && e.removed &&
      e.t < snap.t && snap.t - e.t < p.releaseCooldownH * 3600e3)) return { state: 'cooldown' };
  return { state: 'inactive' };
}

// Test de déclenchement par un skieur sur un instantané (ne modifie pas la simulation).
// lay : couches décodées (decodeSnapshot), snap.sum : couche critique.
// Critère : SK < seuil (Föhn 1987, Jamieson & Johnston 1998) et fissure courte (rc, Gaume et al. 2017),
// couche fragile à portée du skieur (≤ 1.5 m) sous une plaque cohésive.
export function skierTestSnapshot(snap, lay, slope, aspectId, p) {
  const s = snap.sum;
  if (!lay[s.weak] || slope < 1) return { triggered: false, reason: 'noWeak' };
  let primary;
  for (const j of s.candidates ?? [s.weak]) {
    const result = evaluateSkier(snap, lay, slope, aspectId, p, j);
    primary ??= result;
    if (result.triggered) return result;
  }
  return primary ?? { triggered: false, reason: 'criteria' };
}

// Partagé par le test et son explication, y compris les seuils personnalisés.
export function skierChecks(lay, j, slope, p) {
  const slab = slabInfo(lay, j, p), wl = lay[j];
  const below = (value, limit) => ({ value, limit, op: '<', pass: value < limit });
  const atLeast = (value, limit) => ({ value, limit, op: '≥', pass: value >= limit });
  const checks = {
    load: below(wl.SK, p.sk38Threshold),
    crack: below(wl.rc, p.rcThreshold * 1.6),
    slope: atLeast(slope, MIN_RELEASE_SLOPE),
    depth: { value: slab.D, limit: 1.5, op: '≤', pass: slab.D <= 1.5 },
    density: atLeast(slab.rho, p.minSlabRho * 0.8),
  };
  return { ...slab, checks, triggered: Object.values(checks).every(c => c.pass) };
}

function evaluateSkier(snap, lay, slope, aspectId, p, j) {
  const wl = lay[j];
  const { D, rho: rhoSlab, windFraction, windOrigin, triggered } = skierChecks(lay, j, slope, p);
  const Dn = D * Math.cos((slope * Math.PI) / 180);
  const massT = (p.releaseWidth * p.releaseLength * Dn * rhoSlab) / 1000;
  const event = {
    t: snap.t, aspect: aspectId, slope, kind: 'slab', trigger: 'skier',
    problem: slabProblem(GRAIN_BY_CODE[wl.type], windOrigin), windFraction, windOrigin,
    depth: Dn, slabRho: rhoSlab, weakType: GRAIN_BY_CODE[wl.type], weakIndex: j,
    SK: wl.SK, rc: wl.rc, Sn: wl.Sn, massT, size: avalancheSize(massT),
  };
  if (slope < MIN_RELEASE_SLOPE) return { triggered, event, reason: 'slope', minSlope: MIN_RELEASE_SLOPE };
  return { triggered, event };
}
