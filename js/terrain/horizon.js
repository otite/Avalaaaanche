// Copernicus GLO-90 via Open-Meteo. Horizon local approximé par 16 rayons.
export function horizonAt(profile, az) {
  if (!profile?.angles?.length) return 0;
  const n = profile.angles.length, x = ((az % 360 + 360) % 360) * n / 360;
  const i = Math.floor(x), f = x - i;
  return profile.angles[i] * (1 - f) + profile.angles[(i + 1) % n] * f;
}

export async function fetchHorizon(lat, lon) {
  const latitude = [lat], longitude = [lon], ranges = [150, 400, 900, 2000, 4500, 9000];
  const rad = Math.PI / 180;
  for (let i = 0; i < 16; i++) for (const d of ranges) {
    latitude.push((lat + d * Math.cos(i * Math.PI / 8) / 111320).toFixed(5));
    longitude.push((lon + d * Math.sin(i * Math.PI / 8) / (111320 * Math.cos(lat * rad))).toFixed(5));
  }
  const res = await fetch('https://api.open-meteo.com/v1/elevation?' + new URLSearchParams({ latitude, longitude }));
  if (!res.ok) throw Error('Open-Meteo ' + res.status);
  const { elevation: z } = await res.json();
  if (z?.length !== latitude.length || !z.every(Number.isFinite)) throw Error('DEM');
  const angles = Array.from({ length: 16 }, (_, i) => Math.max(0, ...ranges.map((d, k) =>
    Math.atan2(z[1 + i * ranges.length + k] - z[0], d) / rad)));
  return { lat, lon, angles, sky: angles.reduce((s, a) => s + Math.cos(a * rad) ** 2, 0) / angles.length };
}
