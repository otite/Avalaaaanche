import { PHYS } from '../core/constants.js';
import { clamp, rad, deg, eSat } from '../core/util.js';

// Position du soleil (algorithme NOAA, précision ~0.1°).
// t : temps UTC (ms). Renvoie cosZ (cos de l'angle zénithal) et l'azimut (° depuis le nord, sens horaire).
export function sunPosition(t, latDeg, lonDeg) {
  const date = new Date(t);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const N = Math.floor((t - start) / 86400000) + 1;
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
  const g = ((2 * Math.PI) / 365) * (N - 1 + (hour - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hour * 60 + eqt + 4 * lonDeg;
  const ha = rad(tst / 4 - 180);
  const lat = rad(latDeg);
  const cosZ = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  let az = deg(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat))) + 180;
  az = (az + 360) % 360;
  const E0 = 1 + 0.033 * Math.cos((2 * Math.PI * N) / 365); // excentricité orbitale
  return { cosZ, az, E0 };
}

// Rayonnement global horizontal par ciel clair (Haurwitz 1945) corrigé de l'altitude,
// atténué par la nébulosité N (Kasten & Czeplak 1980).
export function clearSkyGHI(cosZ, altitude = 0) {
  if (cosZ <= 0.01) return 0;
  return 1098 * cosZ * Math.exp(-0.057 / cosZ) * (1 + 0.06 * altitude / 1000);
}
export const cloudyGHI = (ghiCs, N) => ghiCs * (1 - 0.75 * Math.pow(clamp(N, 0, 1), 3.4));

// Inversion approximative : nébulosité à partir du rapport GHI / GHI ciel clair.
export function cloudFromGHI(ghi, ghiCs) {
  if (ghiCs < 50) return null;
  const r = clamp(ghi / ghiCs, 0, 1);
  return clamp(Math.pow((1 - r) / 0.75, 1 / 3.4), 0, 1);
}

// Partage direct / diffus (Erbs et al. 1982).
export function diffuseFraction(ghi, cosZ, E0) {
  if (cosZ <= 0.01 || ghi <= 0) return 1;
  const kt = clamp(ghi / (PHYS.S0 * E0 * cosZ), 0, 1);
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

// Rayonnement solaire reçu par une pente (W m-2, par m² de pente).
// slope, aspect en degrés.
export function slopeSW(ghi, sun, slopeDeg, aspectDeg, skyView, albSurround, horizon = 0, measuredDiffuse = null) {
  if (ghi <= 0) return { total: 0, direct: 0, diffuse: 0 };
  const kd = diffuseFraction(ghi, sun.cosZ, sun.E0);
  const dif = clamp(measuredDiffuse ?? ghi * kd, 0, ghi);
  const dir = ghi - dif;
  const psi = rad(slopeDeg);
  const sinZ = Math.sqrt(Math.max(0, 1 - sun.cosZ ** 2));
  const cosI = Math.cos(psi) * sun.cosZ + Math.sin(psi) * sinZ * Math.cos(rad(sun.az - aspectDeg));
  const direct = sun.cosZ > Math.max(0.05, Math.sin(rad(horizon))) ? Math.max(0, dir * cosI / sun.cosZ) : 0;
  const diffuse = dif * ((1 + Math.cos(psi)) / 2) * skyView;
  const refl = ghi * albSurround * ((1 - Math.cos(psi)) / 2);
  // ombrage de pente : un soleil sous l'horizon local est bloqué (cosI <= 0)
  return { total: direct + diffuse + refl, direct, diffuse: diffuse + refl };
}

// Rayonnement de grande longueur d'onde incident (Konzelmann et al. 1994).
// Tc : °C, RH : %, N : nébulosité (0..1). Terrain environnant à Ta (facteur de vue).
export function incomingLW(Tc, RH, N, skyView = 1) {
  const T = Tc + PHYS.Tf;
  const e = (eSat(Tc, false) * RH) / 100;
  const epsCs = 0.23 + 0.484 * Math.pow(e / T, 1 / 8);
  const n4 = Math.pow(clamp(N, 0, 1), 4);
  const eps = epsCs * (1 - n4) + 0.952 * n4;
  const sky = eps * PHYS.sigmaSB * T ** 4;
  const terrain = PHYS.sigmaSB * T ** 4;
  return skyView * sky + (1 - skyView) * terrain;
}

// Albédo spectral de Crocus (Vionnet et al. 2012, §3.3), 3 bandes pondérées 0.71/0.21/0.08.
// dopt en mm, ageDays de la couche de surface.
export function snowAlbedo(doptMm, ageDays = 0) {
  const d = doptMm * 1e-3;
  const sd = Math.sqrt(d);
  const a1 = Math.max(0.6, 0.96 - 1.58 * sd - 0.15 * Math.min(1, ageDays / 60));
  const a2 = Math.max(0.3, 0.9 - 15.4 * sd);
  const d3 = Math.min(d, 0.0023);
  const a3 = Math.max(0.05, 346.3 * d3 - 32.31 * Math.sqrt(d3) + 0.88);
  return { bands: [a1, a2, a3], weights: [0.71, 0.21, 0.08], broadband: 0.71 * a1 + 0.21 * a2 + 0.08 * a3 };
}

// Coefficients d'extinction (m-1) par bande (Vionnet et al. 2012).
export function extinction(rho, doptMm) {
  const sd = Math.sqrt(Math.max(doptMm, 0.05) * 1e-3);
  return [Math.max(40, (0.00192 * rho) / sd), Math.max(100, (0.01098 * rho) / sd), Infinity];
}
