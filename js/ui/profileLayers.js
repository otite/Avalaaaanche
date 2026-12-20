import { GRAIN, PHYS } from '../core/constants.js';
import { isWindSlab } from '../physics/layer.js';

// Tolérances d'affichage uniquement. Comparer toute l'étendue du groupe évite
// de masquer un gradient par une suite de petits écarts entre voisins.
const limits = Object.entries({
  rho: 65, gs: .5, hh: 1, d: .4, s: .4, T: 5, lwc: .02, windFraction: .3, age: 72,
});
const separate = new Set([GRAIN.SH.code, GRAIN.IF.code, GRAIN.MFcr.code]);

function compatible(a, b, previous) {
  if (a.type !== b.type || separate.has(a.type)) return false;
  // Le marqueur de dépôt peut subsister pour une trace de neige transportée.
  // Afficher le contraste de part éolienne et le passage au premier regel.
  if (isWindSlab(a.windFraction) !== isWindSlab(b.windFraction)) return false;
  if ((a.cycles > 0) !== (b.cycles > 0) || (a.lwc > .002) !== (b.lwc > .002)) return false;
  // Les dépôts sont horodatés en jours, souvent à quelques heures d'intervalle.
  // Pour les faces planes et les gobelets, limiter un groupe à une journée
  // et le couper dès qu'il y a 6 h d'écart entre deux couches successives.
  if (a.type === GRAIN.FC.code || a.type === GRAIN.DH.code) {
    if (Math.abs(previous.born - b.born) >= .25 || Math.abs(a.born - b.born) >= 1) return false;
  }
  return true;
}

function aggregate(layers, first, last) {
  const base = layers[first], z1 = layers[last].z1;
  const h = z1 - base.z0;
  let mass = 0, wind = 0, water = 0, heat = 0, capacity = 0, hardness = 0;
  for (let i = first; i <= last; i++) {
    const l = layers[i], ice = l.rho * l.h;
    const c = ice * PHYS.cpIce + l.water * PHYS.cpWater;
    mass += ice;
    wind += ice * l.windFraction;
    water += l.water;
    heat += c * l.T;
    capacity += c;
    hardness += l.hh * l.h;
  }
  return {
    first, last, type: base.type, z0: base.z0, z1, h,
    rho: mass / h, hh: hardness / h, lwc: water / (PHYS.rhoWater * h),
    T: capacity ? heat / capacity : base.T, windFraction: mass ? wind / mass : 0,
  };
}

// Les indices des interfaces restent ceux de la simulation, du sol vers la surface.
export function groupProfileLayers(snap, layers, skierRelease = -1, windInterface = -1) {
  const s = snap.sum;
  // Les candidates secondaires peuvent appartenir à un groupe. Conserver la
  // rupture effective du test skieur si elle diffère de la couche critique.
  const protectedLayers = new Set([s.weak, s.snWeak, skierRelease, windInterface]);
  if (snap.natural && !snap.natural.removed) protectedLayers.add(snap.natural.weakIndex);
  const groups = [];
  for (let first = 0; first < layers.length;) {
    let last = first;
    const base = layers[first];
    if (!protectedLayers.has(first)) {
      const min = {}, max = {};
      for (const [k] of limits) min[k] = max[k] = base[k];
      while (last + 1 < layers.length && !protectedLayers.has(last + 1)) {
        const next = layers[last + 1];
        if (!compatible(base, next, layers[last])) break;
        const exceeds = limits.some(([k, limit]) => {
          min[k] = Math.min(min[k], next[k]);
          max[k] = Math.max(max[k], next[k]);
          return max[k] - min[k] >= limit;
        });
        if (exceeds) break;
        last++;
      }
    }
    const row = first === last ? { ...base, first, last } : aggregate(layers, first, last);
    if (protectedLayers.has(first)) row.critical = true;
    groups.push(row);
    first = last + 1;
  }
  return groups;
}

export const LABEL_GAP = 13;

// Les codes seuls se décalent. Les barres et les profondeurs restent à l'échelle.
export function profileLabels(groups, Y, top, bottom, selected) {
  const capacity = Math.floor((bottom - top) / LABEL_GAP) + 1;
  const repeatGap = groups.length > capacity ? 2 * LABEL_GAP : LABEL_GAP;
  const candidates = groups.map((row, i) => {
    const target = Y((row.z0 + row.z1) / 2);
    const priority = row.critical || (row.first <= selected && selected <= row.last) ? 3
      : separate.has(row.type) || row.type === GRAIN.FC.code || row.type === GRAIN.DH.code ? 2 : 1;
    return { i, target, priority, row };
  });
  // Pour une succession de codes identiques, privilégier la barre la plus épaisse.
  candidates.sort((a, b) => b.priority - a.priority || b.row.h - a.row.h);
  // Plusieurs interfaces peuvent tenir dans un seul pixel au ras du sol.
  const reserve = candidates.filter(c => c.priority === 3).length * LABEL_GAP;
  const shift = label => label.priority === 3 ? reserve : LABEL_GAP;
  let kept = [];
  for (const c of candidates) {
    if (kept.length >= capacity) break;
    if (c.priority < 3 && kept.some(k => k.row.type === c.row.type && Math.abs(k.target - c.target) < repeatGap)) continue;
    const next = [...kept, c].sort((a, b) => b.i - a.i);
    // Vérifier qu'on peut insérer le code près de sa barre sans recouvrir
    // un code prioritaire. Les interfaces critiques ont toujours la priorité.
    let y = top - LABEL_GAP;
    const fits = next.every(label => {
      y = Math.max(y + LABEL_GAP, label.target - shift(label));
      return y <= label.target + shift(label) && y <= bottom;
    });
    if (fits) kept = next;
  }
  // Calculer les positions les plus basses possibles, puis rapprocher les codes
  // de leur barre de haut en bas sans empiéter sur le suivant.
  let lower = bottom;
  for (let i = kept.length - 1; i >= 0; i--) {
    const label = kept[i];
    label.max = Math.min(lower, label.target + shift(label));
    lower = label.max - LABEL_GAP;
  }
  const labels = Array(groups.length).fill(null);
  let upper = top;
  for (const label of kept) {
    labels[label.i] = Math.max(upper, Math.min(label.max, label.target));
    upper = labels[label.i] + LABEL_GAP;
  }
  return labels;
}
