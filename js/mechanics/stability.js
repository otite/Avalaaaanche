import { PHYS, PERSISTENT } from '../core/constants.js';
import { rad, clamp } from '../core/util.js';
import { strengthLaw, shearStrengthFrom, youngModulus, POISSON, handHardness } from './strength.js';
import { lwcIndex, surfacePond } from '../physics/water.js';

// Conserver les six décisions prises avant l'arrondi des couches en Float32.
export const STRUCTURE = { large: 1, sizeGap: 2, soft: 4, hardnessGap: 8, persistent: 16, depth: 32 };
export const MIN_SIGNS = 4;
export const MIN_RTA = 0.75;
export const WIND_LOAD = 5; // kg/m², seuil indicatif de signalement
export const RECENT_SLAB_HOURS = 72;

// Facteur géométrique maximal de la surcharge skieur (Föhn 1987) :
// Δτ = 2R cosα sin²α sin(α+ψ) / (π D) ; on cherche le α qui maximise.
const skierCache = new Map();
function skierFactor(psiDeg) {
  const key = Math.round(psiDeg * 10);
  if (skierCache.has(key)) return skierCache.get(key);
  const psi = rad(psiDeg);
  let m = 0;
  for (let a = 0.001; a < Math.PI / 2; a += 0.002) {
    m = Math.max(m, Math.cos(a) * Math.sin(a) ** 2 * Math.sin(a + psi));
  }
  skierCache.set(key, m);
  return m;
}

// Calcule, pour chaque couche considérée comme couche fragile potentielle,
// les indices de stabilité. slopeDeg : pente réelle de la colonne.
export function stabilityProfile(layers, slopeDeg, p) {
  const n = layers.length;
  const out = new Array(n);
  if (!n) return { layers: out, summary: emptySummary() };
  const psi = rad(slopeDeg), psi38 = rad(38);
  const hh = layers.map(handHardness);

  // densité moyenne des 30 cm supérieurs (pénétration du ski, Jamieson & Johnston 1998)
  let z = 0, m = 0;
  for (let j = n - 1; j >= 0 && z < 0.3; j--) { const dz = Math.min(layers[j].h, 0.3 - z); m += layers[j].rhoDry * dz; z += dz; }
  const rhoTop = z > 0 ? m / z : 100;
  let HS = 0; for (const l of layers) HS += l.h;
  const Pk = Math.min(0.8 * HS, 34.6 / Math.max(rhoTop, 50));

  // Épaisseur normale du dépôt continu, indépendante des subdivisions thermiques.
  const thickness = new Float64Array(n);
  for (let j = 0; j < n;) {
    let end = j + 1, h = layers[j].h;
    while (end < n && layers[end].id === layers[j].id && layers[end].type === layers[j].type &&
           layers[end].frozenCrust === layers[j].frozenCrust && Math.abs(hh[end] - hh[end - 1]) < 1.7)
      h += layers[end++].h;
    thickness.fill(h, j, end);
    j = end;
  }
  let W = 0, Dv = 0; // masse et épaisseur au-dessus de la couche j
  let ageW = 0; // somme masse × âge (h) des couches au-dessus : âge moyen de la plaque = ageW / W
  let cAbove = Infinity; // cohésion de la couche du dessus : l'interface ne peut pas être plus solide (SNOWPACK)
  for (let j = n - 1; j >= 0; j--) {
    const l = layers[j];
    // Interface sous une plaque récente (neige fraîche ou dépôt éolien de moins de 72 h) posée sur
    // une neige nettement plus ancienne : problème « neige fraîche » / « neige ventée » (EAWS), qui
    // n'est pas une couche fragile persistante et échappe donc aux seuils structurels.
    const slabAge = W > 0 ? ageW / W : Infinity;
    const recentSlab = W > 1 && slabAge < RECENT_SLAB_HOURS && l.age > slabAge + 24;
    const res = { Sn38: 9, Sn: 9, SK38: 9, SK: 9, rc: 9, depth: Dv, lemons: 0, rta: 0, hh: hh[j], recentSlab };
    if (recentSlab) res.slabAge = slabAge;
    if (W > 1 && Dv > 0.02) {
      const sigN = W * PHYS.g * Math.cos(psi) ** 2, sigN38 = W * PHYS.g * Math.cos(psi38) ** 2;
      const law = strengthLaw(l, { sigN: sigN38, W, D: Dv, HS });
      law.c = Math.min(law.c, cAbove);
      const scale = p.strengthFactor ?? 1;
      const tauP = shearStrengthFrom(law, l, sigN) * scale, tauP38 = shearStrengthFrom(law, l, sigN38) * scale;
      const tg = (ps) => W * PHYS.g * Math.sin(ps) * Math.cos(ps);
      res.Sn38 = tauP38 / tg(psi38);
      res.Sn = slopeDeg > 1 ? tauP / tg(psi) : 9;
      const Dn = Dv * Math.cos(psi);
      // Le skieur s'enfonce de Pk : les couches situées au-dessus de la pénétration (+10 cm) ne sont pas
      // évaluées (le ski les traverse), comme dans SNOWPACK.
      const Deff = Dn - Pk * Math.cos(psi);
      const Deff38 = Dv * Math.cos(psi38) - Pk * Math.cos(psi38);
      if (Deff38 >= 0.1) {
        const dTau38 = (2 * p.skierLoad * skierFactor(38)) / (Math.PI * Deff38);
        res.SK38 = tauP38 / (tg(psi38) + dTau38);
      }
      if (Deff >= 0.1) {
        const dTau = (2 * p.skierLoad * skierFactor(slopeDeg)) / (Math.PI * Deff);
        res.SK = tauP / (tg(psi) + dTau);
      }
      // longueur critique de fissure (Gaume et al. 2017)
      const rhoSlab = W / Dv;
      const Ep = youngModulus(rhoSlab) / (1 - POISSON ** 2);
      const Ewl = youngModulus(l.rhoDry);
      const Gwl = Ewl / (2 * (1 + POISSON));
      const Dwl = Math.max(thickness[j] * Math.cos(psi), 0.005);
      const Lam = Math.sqrt((Ep * Dn * Dwl) / Gwl);
      const tgS = tg(psi);
      const sN = Math.max(W * PHYS.g * Math.cos(psi) ** 2, 1);
      res.rc = tauP <= tgS ? 0 : (Lam * (-tgS + Math.sqrt(tgS * tgS + 2 * sN * (tauP - tgS)))) / sN;
      res.tauP = tauP; res.tauG = tgS; res.rhoSlab = rhoSlab; res.slabD = Dn;
    }
    out[j] = res;
    cAbove = strengthLaw(l, { sigN: W * PHYS.g * Math.cos(psi38) ** 2, W, D: Dv, HS }).c;
    W += l.swe; Dv += l.h; ageW += l.swe * l.age;
  }

  // Seuils structurels ("lemons", Schweizer & Jamieson 2007) à l'interface supérieure de chaque couche
  const vals = [];
  for (let j = 0; j < n; j++) {
    const l = layers[j], up = layers[j + 1];
    const dGs = up ? Math.abs(l.gs - up.gs) : 0;
    const dHh = up ? Math.abs(hh[j] - hh[j + 1]) : 0;
    const depth = out[j].depth;
    const persistent = PERSISTENT.has(l.type), inRange = depth >= 0.18 && depth <= 0.94;
    let signs = 0;
    if (l.gs >= 1.25) signs |= STRUCTURE.large;
    if (dGs >= 0.75) signs |= STRUCTURE.sizeGap;
    if (hh[j] <= 1.3) signs |= STRUCTURE.soft;
    if (dHh >= 1.7) signs |= STRUCTURE.hardnessGap;
    if (persistent) signs |= STRUCTURE.persistent;
    if (inRange) signs |= STRUCTURE.depth;
    out[j].signs = signs;
    for (let bits = signs; bits; bits &= bits - 1) out[j].lemons++;
    vals.push([l.gs, dGs, -hh[j], dHh, +persistent, +inRange]);
  }
  // Approche relative (RTA, Monti & Schweizer 2013) : chaque variable normalisée dans le profil
  for (let k = 0; k < 6; k++) {
    const col = vals.map((v) => v[k]);
    const mean = col.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(col.reduce((a, b) => a + (b - mean) ** 2, 0) / n) || 1;
    const zs = col.map((x) => (x - mean) / sd);
    const zmin = Math.min(...zs), zmax = Math.max(...zs);
    zs.forEach((zz, j) => { out[j].rta += (zmax > zmin ? (zz - zmin) / (zmax - zmin) : 0) / 6; });
  }
  const summary = summarize(layers, out, p);
  summary.skiPenetration = Pk * Math.cos(psi); // m, normale à la pente, comme dans Deff
  return { layers: out, summary };
}

function emptySummary() {
  return { weak: -1, snWeak: -1, Sn38: 9, Sn: 9, SK38: 9, SK: 9, rc: 9, lemons: 0, rta: 0, lwcIdx: 0, pUnst: 0 };
}

// Couche critique pour le skieur : minimum de SK parmi les couches structurellement faibles
// (RTA ≥ 0.75 ou "lemons" ≥ 4), comme l'approche RTA + SK38 de Monti et al. (2014),
// ou situées sous une plaque récente (< 72 h, voir recentSlab).
// Sans couche structurellement faible, il n'y a pas de couche critique : un SK bas sur une couche
// homogène juste sous la pénétration du ski reflète la concentration de la charge, pas une fragilité.
// (Les départs naturels restent évalués couche par couche avec Sn, voir release.js.)
function summarize(layers, out, p) {
  const s = emptySummary();
  s.candidates = [];
  let best = -1, bestSK = Infinity;
  const isCand = (r) => r.rta >= MIN_RTA || r.lemons >= MIN_SIGNS || r.recentSlab;
  for (let j = 0; j < layers.length; j++) {
    const r = out[j];
    if (r.depth < p.minSlabThickness || r.SK >= 9 || !isCand(r)) continue;
    s.candidates.push(j);
    if (r.SK < bestSK) { bestSK = r.SK; best = j; }
  }
  s.candidates.sort((a, b) => out[a].SK - out[b].SK || out[a].rc - out[b].rc);
  s.interfaces = s.candidates.slice(0, 3).map(j => ({ j, id: layers[j].id, mass: out[j].rhoSlab * out[j].depth }));
  out.forEach((r, j) => {
    s.Sn38 = Math.min(s.Sn38, r.Sn38);
    if (r.Sn < s.Sn) { s.Sn = r.Sn; s.snWeak = j; } // couche la plus proche de céder naturellement
  });
  s.lwcIdx = lwcIndex(layers);
  s.lwcSurf = lwcIndex(layers, 0.2); // humidité des 20 cm supérieurs (neige récente qui se mouille)
  s.wetPond = surfacePond(layers);
  if (best >= 0) {
    const r = out[best];
    s.signs = r.signs;
    if (r.recentSlab) s.slabAge = r.slabAge;
    Object.assign(s, { weak: best, SK38: r.SK38, SK: r.SK, rc: r.rc, lemons: r.lemons, rta: r.rta, wSn: r.Sn });
    // Probabilité d'instabilité indicative. Ce n'est PAS la forêt aléatoire de Mayer et al. (2022) :
    // c'est une combinaison logistique de variables comparables (SK, rc, structure, persistance).
    const zz = -1.2 + 2.4 * (1 - Math.min(r.SK, 2)) + 2.2 * (0.6 - Math.min(r.rc, 1.5))
      + 0.35 * r.lemons + (PERSISTENT.has(layers[best].type) ? 0.8 : 0);
    s.pUnst = 1 / (1 + Math.exp(-zz));
  }
  return s;
}

// Problème avalancheux type (EAWS), heuristique.
// Quantité critique de neige fraîche en 3 jours (W. Munter, méthode 3×3, 1997) :
// 10–20 cm en conditions défavorables, 20–30 cm en conditions moyennes, 30–50 cm en conditions
// favorables. On prend le milieu de chaque fourchette (m). Conditions évaluées pendant les heures
// de chute de neige : défavorables si vent de crête ≥ 7 m/s ou T ≤ −8 °C ; favorables si vent < 4 m/s
// et T > −3 °C ; moyennes sinon.
export function criticalNewSnow(windMean, taMean) {
  if (windMean >= 7 || taMean <= -8) return { crit: 0.15, cls: 'bad' };
  if (windMean < 4 && taMean > -3) return { crit: 0.40, cls: 'good' };
  return { crit: 0.25, cls: 'mid' };
}

export function avalancheProblem(layers, sum, newSnow72, windLoad24) {
  const probs = [];
  if (sum.lwcIdx >= 0.8) probs.push('wet');
  if (newSnow72 > 0.3) probs.push('new');
  if (windLoad24 > WIND_LOAD) probs.push('wind');
  if (sum.weak >= 0 && PERSISTENT.has(layers[sum.weak].type) && sum.SK < 1.3) probs.push('persistent');
  return probs;
}
