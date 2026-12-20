// Repères géographiques de la BD TOPO IGN. Le nom est une indication de
// proximité : le point choisi et son altitude ne sont jamais déplacés.
const relief = new Set([
  'sommet', 'pic', 'col', 'vallée', 'vallon', 'combe', 'cirque', 'crête', 'arête',
  'montagne', 'glacier, névé', 'plateau', 'gorge', 'défilé', 'rocher', 'rochers',
  'escarpement', 'versant', 'pointe', 'dôme', 'aiguille', 'lac', 'alpage',
]);
const places = new Set(['lieu-dit non habité', 'lieu-dit habité', 'hameau', 'refuge', 'refuge de montagne']);

export function nearestLandmark(features) {
  let best, score = Infinity;
  for (const { properties: p } of features) {
    const name = p?.toponym?.trim();
    if (!name || name.length > 150 || !Number.isFinite(p.distance) || p.distance < 0 || p.distance > 500) continue;
    const types = p.category || [];
    // Donner la priorité au relief, y compris face aux équipements touristiques.
    const rank = types.some(c => relief.has(c)) ? 0 : types.some(c => places.has(c)) ? 1 : 2;
    if (rank === 2) continue;
    const value = rank * 1000 + p.distance;
    if (value < score) {
      best = { name, distance: Math.round(p.distance) };
      score = value;
    }
  }
  return best;
}

export async function fetchLandmark({ latitude, longitude }, signal) {
  // Couverture métropolitaine (Corse comprise).
  if (latitude < 41 || latitude > 51.2 || longitude < -5.3 || longitude > 9.7) return;
  const lat = +latitude.toFixed(4), lon = +longitude.toFixed(4);
  const searchgeom = JSON.stringify({ type: 'Circle', coordinates: [lon, lat], radius: 500 });
  const query = new URLSearchParams({ index: 'poi', lon, lat, limit: 35, searchgeom });
  const response = await fetch('https://data.geopf.fr/geocodage/reverse?' + query, { signal });
  if (!response.ok) return;
  return nearestLandmark((await response.json()).features || []);
}
