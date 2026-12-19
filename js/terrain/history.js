// Stockage de l'historique de l'interface, indépendant du calcul physique.
// Une référence par tranche de 12 h. Chaque bit indique un mot Float32 modifié
// par rapport à cette référence. Lecture directe sans rejouer les heures précédentes.
export function packHistory(series) {
  const capacity = series.reduce((n, s) => n + s.lay.length, 0);
  const words = new Uint32Array(capacity);
  let base, offset = 0;
  for (let h = 0; h < series.length; h++) {
    const snap = series[h], a = new Uint32Array(snap.lay.buffer, snap.lay.byteOffset, snap.lay.length);
    const start = offset;
    if (h % 12 && a.length === base.length && a.length) {
      for (let j = 0; j < a.length && offset - start < a.length; j += 32) {
        const mask = offset++;
        for (let k = j; k < Math.min(a.length, j + 32) && offset - start < a.length; k++) {
          if (a[k] !== base[k]) {
            words[mask] |= 1 << (k - j);
            words[offset++] = a[k];
          }
        }
      }
    }
    if (offset > start && offset - start < a.length) {
      snap.delta = offset - start;
    } else {
      words.set(a, start);
      offset = start + a.length;
      base = a;
    }
  }
  // Un seul tampon transférable par versant et par bloc.
  const buffer = words.buffer.slice(0, offset * 4);
  offset = 0;
  for (const snap of series) {
    if (snap.delta) {
      snap.base = base;
      snap.lay = new Uint32Array(buffer, offset * 4, snap.delta);
      delete snap.delta;
    } else {
      snap.lay = new Float32Array(buffer, offset * 4, snap.lay.length);
      base = new Uint32Array(buffer, offset * 4, snap.lay.length);
    }
    offset += snap.lay.length;
  }
  return buffer;
}

export function layerData(snap) {
  if (!snap.base) return snap.lay;
  const words = snap.base.slice();
  let i = 0;
  for (let j = 0; j < words.length; j += 32) {
    let mask = snap.lay[i++];
    while (mask) {
      const bit = 31 - Math.clz32(mask & -mask);
      words[j + bit] = snap.lay[i++];
      mask &= mask - 1;
    }
  }
  return new Float32Array(words.buffer);
}
