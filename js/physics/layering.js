import { Layer, mixedWindFraction } from './layer.js';
import { HOUR } from '../core/util.js';

// Gestion des couches : suppression, subdivision et fusion
// (approche inspirée de SNOWPACK : "join similar layers").
function maxThick(depth) {
  if (depth < 0.3) return 0.03;
  if (depth < 1.0) return 0.08;
  if (depth < 2.0) return 0.2;
  return 0.4;
}

// Une limite de résolution ne doit pas supprimer une discontinuité mécanique.
function protectedEdge(a, b) {
  if (a.sh || b.sh || a.frozenCrust !== b.frozenCrust || a.windSlab !== b.windSlab) return true;
  // Ne pas ressouder deux épisodes que le dépôt a séparés après une accalmie.
  if (a.windSlab && (a.born > b.lastDrift + HOUR || b.born > a.lastDrift + HOUR)) return true;
  if (['FC', 'DH', 'MFcr', 'IF'].some(type => a.type === type || b.type === type))
    return a.type !== b.type || a.id !== b.id;
  return Math.abs(a.rhoDry - b.rhoDry) > 100 || Math.abs(a.gs - b.gs) >= 0.75;
}

function similar(a, b) {
  if (protectedEdge(a, b)) return false;
  if (a.type !== b.type) return false;
  if (a.frozenCrust !== b.frozenCrust || a.windSlab !== b.windSlab) return false;
  return Math.abs(a.rhoDry - b.rhoDry) < 25 && Math.abs(a.gs - b.gs) < 0.25
    && Math.abs(a.s - b.s) < 0.2 && Math.abs(a.d - b.d) < 0.2 && Math.abs(a.born - b.born) < 3 * 86400000;
}

export function mergeLayers(a, b) {
  const m = a.swe + b.swe || 1;
  const wa = a.swe / m, wb = b.swe / m;
  const ca = a.heatCap, cb = b.heatCap;
  return new Layer({
    id: a.id, cycles: Math.max(a.cycles, b.cycles), wasWet: a.wasWet || b.wasWet,
    refrozen: a.refrozen + b.refrozen,
    M: a.M + b.M, W: a.W + b.W, h: a.h + b.h,
    T: ca + cb > 0 ? (a.T * ca + b.T * cb) / (ca + cb) : (a.T + b.T) / 2,
    d: a.d * wa + b.d * wb, s: a.s * wa + b.s * wb, gs: a.gs * wa + b.gs * wb,
    age: a.age * wa + b.age * wb, born: Math.min(a.born, b.born),
    type: wa >= wb ? a.type : b.type,
    wetHist: a.wetHist || b.wetHist, frozenCrust: a.frozenCrust || b.frozenCrust,
    windFraction: mixedWindFraction(a, b.M, b.windFraction), lastDrift: Math.max(a.lastDrift, b.lastDrift),
    windSlab: a.windSlab || b.windSlab, sh: a.sh && b.sh, origin: wa >= wb ? a.origin : b.origin,
  });
}

// Épaisseur sous laquelle une couche enfouie n'est plus qu'une pellicule (m).
export const PELLICLE = 0.001;

// La couche hôte reçoit la masse, l'eau et la chaleur de la pellicule. Elle garde son identité, ses
// marqueurs et son historique de regel : la glace regelée d'une lentille ne compte pas dans le critère
// de croûte de l'hôte (5 % de sa masse) : 0.2 mm de glace suffiraient sur une couche de 1.5 cm.
function absorb(host, film) {
  const ch = host.heatCap, cf = film.heatCap;
  if (ch + cf > 0) host.T = (host.T * ch + film.T * cf) / (ch + cf);
  host.addIce(film.M, film.windFraction); host.W += film.W; host.h += film.h;
}

export function relayer(layers, p) {
  let drained = 0;
  // 1. suppression des couches vides (l'eau rejoint la couche inférieure)
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (l.M < 1e-4 || l.h < 1e-5) {
      if (j > 0) layers[j - 1].W += l.W;
      else drained += l.W;
      layers.splice(j, 1);
    }
  }
  // 1 bis. Pellicules enfouies (< 1 mm, hors givre de surface) : résidus d'une fonte presque complète
  // ou d'une heure de dépôt. Elles ne portent pas d'interface mécanique, mais leurs marqueurs (glace,
  // croûte, plaque) les protégeaient de toute fusion. Absorbées par la couche du dessous, ou celle du
  // dessus si elle manque ou si c'est du givre. La couche de surface reste libre de s'épaissir.
  for (let j = layers.length - 2; j >= 0; j--) {
    const film = layers[j];
    if (film.sh || film.h >= PELLICLE) continue;
    const host = j > 0 && !layers[j - 1].sh ? j - 1 : j + 1;
    absorb(layers[host], film);
    layers.splice(j, 1);
  }
  // 2. subdivision des couches trop épaisses (depuis la surface)
  let depth = 0;
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    const hm = maxThick(depth);
    if (l.h > 2 * hm && !l.sh) {
      const nSplit = Math.min(8, Math.ceil(l.h / hm));
      const parts = [];
      for (let k = 0; k < nSplit; k++) {
        const c = l.clone();
        c.refrozen /= nSplit; c.M /= nSplit; c.W /= nSplit; c.h /= nSplit;
        parts.push(c);
      }
      layers.splice(j, 1, ...parts);
    }
    depth += l.h;
  }
  // 3. fusion des couches minces et similaires
  depth = 0;
  for (let j = layers.length - 1; j > 0; j--) {
    const a = layers[j], b = layers[j - 1];
    const hm = maxThick(depth);
    if (a.h + b.h < hm && similar(a, b)) {
      layers.splice(j - 1, 2, mergeLayers(b, a));
      continue;
    }
    depth += a.h;
  }
  // Le seuil de masse s'applique exclusivement au givre lui-même, jamais à son voisin.
  for (let j = layers.length - 2; j >= 0; j--) {
    const l = layers[j];
    if (!l.sh || l.M >= 0.03) continue;
    const target = j > 0 ? j - 1 : 1;
    const neighbour = layers[target];
    if (neighbour.sh) continue;
    layers[target] = mergeLayers(neighbour, l);
    layers.splice(j, 1);
  }
  // 4. Les couches isolées sont conservées si le contact est sensible.
  for (let j = layers.length - 2; j > 0; j--) {
    const a = layers[j], b = layers[j - 1];
    if (a.h < p.minLayerH && !protectedEdge(a, b)) layers.splice(j - 1, 2, mergeLayers(b, a));
  }
  // 5. limite du nombre de couches : fusion des paires les plus fines en profondeur
  while (layers.length > p.maxLayers) {
    let best = -1, bestH = Infinity;
    for (let j = 1; j < layers.length - 5; j++) {
      const a = layers[j], b = layers[j - 1];
      if (protectedEdge(a, b)) continue;
      const score = a.h + b.h + (a.type === b.type ? 0 : 0.2);
      if (score < bestH) { bestH = score; best = j; }
    }
    if (best < 0) break;
    layers.splice(best - 1, 2, mergeLayers(layers[best - 1], layers[best]));
  }
  return drained;
}
