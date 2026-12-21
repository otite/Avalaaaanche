// Copernicus GLO-90 via Open-Meteo. Horizon local approximé par 16 rayons.
export function horizonAt(profile, az) {
  return radialValue(profile?.angles, az);
}

export function radialValue(values, az) {
  if (!values?.length) return 0;
  const n = values.length, x = ((az % 360 + 360) % 360) * n / 360;
  const i = Math.floor(x), f = x - i;
  return values[i] * (1 - f) + values[(i + 1) % n] * f;
}

export const RANGES = [150, 400, 900, 2000, 4500, 9000];
const RAD = Math.PI / 180;

// Relief au-delà du versant. Les colonnes sont des versants types du site : la pente sur laquelle se
// trouve le point ne doit pas ombrer les autres orientations. Sur un versant nord de 35°, l'horizon
// brut culminait à 35° au sud et privait les neuf colonnes du soleil direct de l'hiver (colonne sud :
// −83 %). Pour la colonne qui a l'orientation du versant, cos I assure déjà cet ombrage.
// Un plan est ajusté (moindres carrés) aux cercles de 150 et 400 m. Seul le relief qui dépasse ce plan
// côté amont, ou l'horizontale côté aval, est conservé. Sur un replat, le masque ne baisse que de la
// pente du replat, au plus (Col de Porte, 4° : 11° → 7° au sud). Le versant d'en face et le relief qui
// dépasse le prolongement de la pente restent visibles (point par défaut, versant NNO de 30° : 48° → 32°
// au sud, le massif au sud-est).
// z : altitude du point, puis z[1 + i·6 + k] sur le rayon i (azimut i·22.5°) à la distance RANGES[k].
export function horizonProfile(lat, lon, z) {
  const n = RANGES.length, ray = (i) => [Math.sin(i * Math.PI / 8), Math.cos(i * Math.PI / 8)];
  let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
  for (let i = 0; i < 16; i++) for (let k = 0; k < 2; k++) {
    const [ex, ny] = ray(i), x = RANGES[k] * ex, y = RANGES[k] * ny, dz = z[1 + i * n + k] - z[0];
    sxx += x * x; sxy += x * y; syy += y * y; sxz += x * dz; syz += y * dz;
  }
  const det = sxx * syy - sxy * sxy;
  const a = (sxz * syy - syz * sxy) / det, b = (syz * sxx - sxz * sxy) / det; // pente vers l'est, vers le nord
  const raw = [], angles = [], windRelief = [];
  for (let i = 0; i < 16; i++) {
    const [ex, ny] = ray(i);
    // Pentes résiduelles signées à 150 et 400 m. Une pente plane est neutre,
    // même raide. Un horizon solaire seul ne permet pas de retrouver une crête.
    const grade = k => (z[1 + i * n + k] - z[0]) / RANGES[k];
    const residual = (grade(0) + grade(1)) / 2 - (a * ex + b * ny);
    windRelief.push(Math.round(1000 * Math.max(-1, Math.min(1, residual))) / 1000 || 0);
    let full = 0, beyond = 0;
    RANGES.forEach((d, k) => {
      const dz = z[1 + i * n + k] - z[0], plane = d * (a * ex + b * ny);
      full = Math.max(full, Math.atan2(dz, d));
      beyond = Math.max(beyond, Math.atan2(dz - Math.max(0, plane), d));
    });
    raw.push(full / RAD); angles.push(beyond / RAD);
  }
  return {
    lat, lon, angles, raw, windRelief,
    sky: angles.reduce((s, h) => s + Math.cos(h * RAD) ** 2, 0) / angles.length,
    plane: { slope: Math.atan(Math.hypot(a, b)) / RAD, aspect: (Math.atan2(-a, -b) / RAD + 360) % 360 },
  };
}

export async function fetchHorizon(lat, lon, signal) {
  const latitude = [lat], longitude = [lon];
  for (let i = 0; i < 16; i++) for (const d of RANGES) {
    latitude.push((lat + d * Math.cos(i * Math.PI / 8) / 111320).toFixed(5));
    longitude.push((lon + d * Math.sin(i * Math.PI / 8) / (111320 * Math.cos(lat * RAD))).toFixed(5));
  }
  const res = await fetch('https://api.open-meteo.com/v1/elevation?' + new URLSearchParams({ latitude, longitude }), { signal });
  if (!res.ok) throw Error('Open-Meteo ' + res.status);
  const { elevation: z } = await res.json();
  if (!Array.isArray(z) || z.length !== latitude.length || !z.every(Number.isFinite)) throw Error('DEM');
  return horizonProfile(lat, lon, z);
}
