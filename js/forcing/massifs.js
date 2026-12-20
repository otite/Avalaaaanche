import contours from './massifContours.js';

export const massifNames = contours.map(([name]) => name);

function inside(ring, lat, lon) {
  let hit = false;
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = ring[i - 1], [xx, yy] = ring[i];
    if ((y > lat) !== (yy > lat) && lon < x + (lat - y) * (xx - x) / (yy - y)) hit = !hit;
  }
  return hit;
}

// Ne jamais attribuer le massif le plus proche à un site hors couverture.
export function massifAt({ latitude, longitude }) {
  for (const [name, polygons] of contours) {
    for (const [outer, ...holes] of polygons) {
      if (inside(outer, latitude, longitude) && !holes.some(h => inside(h, latitude, longitude))) return name;
    }
  }
  return '';
}
