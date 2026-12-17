export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg = (r) => (r * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;
export const HOUR = 3600 * 1000;
export const DAY = 24 * HOUR;

// Résolution d'un système tridiagonal (algorithme de Thomas).
// a: sous-diagonale (a[0] ignoré), b: diagonale, c: sur-diagonale (c[n-1] ignoré), d: second membre.
export function solveTridiag(a, b, c, d) {
  const n = b.length;
  const cp = new Float64Array(n);
  const dp = new Float64Array(n);
  cp[0] = c[0] / b[0];
  dp[0] = d[0] / b[0];
  for (let i = 1; i < n; i++) {
    const m = b[i] - a[i] * cp[i - 1];
    cp[i] = c[i] / m;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / m;
  }
  const x = new Float64Array(n);
  x[n - 1] = dp[n - 1];
  for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
  return x;
}

// Pression de vapeur saturante (Pa) sur glace (T<0) ou eau (Magnus, WMO 2008).
export function eSat(Tc, overIce = Tc < 0) {
  return overIce
    ? 611.2 * Math.exp((22.46 * Tc) / (272.62 + Tc))
    : 611.2 * Math.exp((17.62 * Tc) / (243.12 + Tc));
}

// Humidité spécifique (kg/kg) à partir de la pression de vapeur e et de la pression P.
export const specHum = (e, P) => (0.622 * e) / (P - 0.378 * e);

// Pression atmosphérique standard en fonction de l'altitude (Pa).
export const pressureAt = (z) => 101325 * Math.pow(1 - 2.25577e-5 * z, 5.25588);

// Température humide approchée (Stull 2011), °C.
export function wetBulb(Tc, RH) {
  return Tc * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) + Math.atan(Tc + RH)
    - Math.atan(RH - 1.676331) + 0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) - 4.686035;
}

// Générateur pseudo-aléatoire reproductible (mulberry32).
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Format d'affichage des dates (UTC) selon la langue de l'interface :
// fr → jj/mm/aa ; en → aaaa-mm-jj (ISO, sans ambiguïté). Les exports gardent l'ISO 8601.
let dateLang = 'fr';
export const setDateLang = (l) => { dateLang = l; };
const p2 = (n) => String(n).padStart(2, '0');

export function fmtDate(t, withTime = true) {
  const d = new Date(t);
  const D = p2(d.getUTCDate()), M = p2(d.getUTCMonth() + 1), Y = d.getUTCFullYear();
  const s = dateLang === 'fr' ? `${D}/${M}/${String(Y).slice(2)}` : `${Y}-${M}-${D}`;
  return withTime ? `${s} ${p2(d.getUTCHours())}:00` : s;
}

// Étiquette courte pour les axes : jour et mois (fr : jj/mm ; en : mm-jj).
export function fmtDay(t) {
  const d = new Date(t);
  const D = p2(d.getUTCDate()), M = p2(d.getUTCMonth() + 1);
  return dateLang === 'fr' ? `${D}/${M}` : `${M}-${D}`;
}

export function angDiff(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return d;
}
