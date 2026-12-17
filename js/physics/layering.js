import { Layer } from './layer.js';

// Gestion des couches : suppression, subdivision et fusion
// (approche inspirée de SNOWPACK : "join similar layers").
function maxThick(depth) {
  if (depth < 0.3) return 0.03;
  if (depth < 1.0) return 0.08;
  if (depth < 2.0) return 0.2;
  return 0.4;
}

function similar(a, b) {
  if (a.sh || b.sh) return false;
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
    M: a.M + b.M, W: a.W + b.W, h: a.h + b.h,
    T: ca + cb > 0 ? (a.T * ca + b.T * cb) / (ca + cb) : (a.T + b.T) / 2,
    d: a.d * wa + b.d * wb, s: a.s * wa + b.s * wb, gs: a.gs * wa + b.gs * wb,
    age: a.age * wa + b.age * wb, born: Math.min(a.born, b.born),
    type: wa >= wb ? a.type : b.type,
    wetHist: a.wetHist || b.wetHist, frozenCrust: a.frozenCrust || b.frozenCrust,
    windSlab: a.windSlab || b.windSlab, sh: a.sh && b.sh, origin: wa >= wb ? a.origin : b.origin,
  });
}

export function relayer(layers, p) {
  // 1. suppression des couches vides (l'eau rejoint la couche inférieure)
  for (let j = layers.length - 1; j >= 0; j--) {
    const l = layers[j];
    if (l.M < 1e-4 || l.h < 1e-5) {
      if (j > 0) layers[j - 1].W += l.W;
      layers.splice(j, 1);
    }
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
        c.M /= nSplit; c.W /= nSplit; c.h /= nSplit;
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
  // 4. couches trop minces isolées : fusion avec la voisine inférieure.
  //    Un givre enfoui trop mince (< 0.03 kg m-2, soit des cristaux de moins de ~2 mm) n'est pas conservé comme couche fragile.
  for (let j = layers.length - 2; j >= 0; j--) {
    const a = layers[j];
    const tinyHoar = a.sh && a.M < 0.03;
    if ((a.h < p.minLayerH && !a.sh) || tinyHoar) {
      if (tinyHoar) a.sh = false;
      if (j > 0) layers.splice(j - 1, 2, mergeLayers(layers[j - 1], a));
      else layers.splice(0, 2, mergeLayers(a, layers[1]));
    }
  }
  // 5. limite du nombre de couches : fusion des paires les plus fines en profondeur
  while (layers.length > p.maxLayers) {
    let best = -1, bestH = Infinity;
    for (let j = 1; j < layers.length - 5; j++) {
      const a = layers[j], b = layers[j - 1];
      if (a.sh || b.sh) continue;
      const score = a.h + b.h + (a.type === b.type ? 0 : 0.2);
      if (score < bestH) { bestH = score; best = j; }
    }
    if (best < 0) break;
    layers.splice(best - 1, 2, mergeLayers(layers[best - 1], layers[best]));
  }
}
