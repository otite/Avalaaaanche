import { clamp, rad } from '../core/util.js';

// Conserver la valeur visée sous le pointeur, même si le centre du geste se déplace.
export function zoomAxis(axis, factor, from, to = from) {
  const { start, size, min, max } = axis;
  const span = factor === 0 ? max : clamp(size / factor, min, max);
  const offset = start + size * from - span * to;
  return { ...axis, start: clamp(offset, 0, max - span), size: span };
}

// Les deux coupes affichent des hauteurs verticales depuis le sol, en mètres.
export function heightScale(top, height, limit, base = 0) {
  return {
    y: z => top + height - (z - base) / limit * height,
    z: y => base + (top + height - y) / height * limit,
  };
}

export function stratHour(g, x, y, count) {
  let index = clamp(Math.floor((g.start ?? 0) + (x - g.L) / g.dx), g.first ?? 0, g.last ?? count - 1);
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

// Repère orthonormé en mètres. L'origine est à la surface, u vers l'aval,
// d dans le manteau. Le dessin et le sondage utilisent la même projection.
export function sectionGeometry(scene, w, h) {
  const angle = rad(scene.slope), c = Math.cos(angle), s = Math.sin(angle);
  const size = Math.min(w, h);
  const scale = size * .5 / (scene.thickness || 1);
  const x = w / 2 + scene.thickness * scale * s / 2;
  const y = h / 2 - scene.thickness * scale * c / 2;
  const crown = -.05 * size / scale;
  function project(u, d) {
    return [x + scale * (c * u - s * d), y + scale * (s * u + c * d)];
  }
  function layerAt(px, py, frame) {
    const u = ((px - x) * c + (py - y) * s) / scale;
    const d = ((py - y) * c - (px - x) * s) / scale;
    if (frame?.crack >= 1 && d < scene.depth && u >= crown &&
        (scene.event?.kind !== 'slab' || u < crown + frame.travel)) return -1;
    return scene.layers.findIndex(l => d >= l.top && d < l.bottom);
  }
  return { angle, scale, project, layerAt, crown, size };
}
