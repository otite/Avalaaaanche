import { clamp } from '../core/util.js';

// Les deux coupes affichent des hauteurs verticales depuis le sol, en mètres.
export function heightScale(top, height, limit) {
  return {
    y: z => top + height - z / limit * height,
    z: y => (top + height - y) / height * limit,
  };
}

export function stratHour(g, x, y, count) {
  let index = clamp(Math.floor((x - g.L) / g.dx), 0, count - 1);
  // Les triangles peuvent être plus larges qu'une heure. Viser le plus proche.
  if (y <= g.T + 2) {
    let best = 7;
    for (const mark of g.markers) {
      const d = Math.abs(mark.x - x);
      if (d < best) { best = d; index = mark.i; }
    }
  }
  return index;
}

export function layerAtHeight(layers, z, weak, tolerance) {
  // Donner la priorité au tireté critique, même si sa couche fait moins d'un pixel.
  if (layers[weak] && Math.abs(z - layers[weak].z1) <= tolerance) return weak;
  if (z < 0 || !layers.length || z > layers.at(-1).z1 + tolerance) return -1;
  const index = layers.findIndex(l => z <= l.z1);
  return index < 0 ? layers.length - 1 : index;
}

export function layerDepths(layers, j) {
  const surface = layers.at(-1).z1;
  return [surface - layers[j].z1, surface - layers[j].z0];
}
