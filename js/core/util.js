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

// Composantes de date : heure de Paris (heure d'été comprise) en français, UTC sinon.
// Les calculs restent en UTC ; seul l'affichage change.
let parisFmt = null;
function parts(t) {
  if (dateLang !== 'fr') {
    const d = new Date(t);
    return { Y: d.getUTCFullYear(), M: d.getUTCMonth() + 1, D: d.getUTCDate(), h: d.getUTCHours() };
  }
  parisFmt ??= new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  const o = {};
  for (const p of parisFmt.formatToParts(new Date(t))) o[p.type] = Number(p.value);
  return { Y: o.year, M: o.month, D: o.day, h: o.hour };
}

export function fmtDate(t, withTime = true) {
  const { Y, M, D, h } = parts(t);
  const s = dateLang === 'fr' ? `${p2(D)}/${p2(M)}/${String(Y).slice(2)}` : `${Y}-${p2(M)}-${p2(D)}`;
  return withTime ? `${s} ${p2(h)}:00` : s;
}

// Date seule (sans heure) d'une chaîne ISO « aaaa-mm-jj » pour les champs de saisie.
export function fmtDayISO(iso) {
  if (!iso) return '';
  const [Y, M, D] = iso.split('-');
  return dateLang === 'fr' ? `${D}/${M}/${Y.slice(2)}` : iso;
}

// Analyse une date saisie : jj/mm/aa, jj/mm/aaaa (séparateurs / . -) ou aaaa-mm-jj.
// Renvoie « aaaa-mm-jj » ou null si la date est invalide. Année sur 2 chiffres → 20aa.
export function parseDay(str) {
  const s = String(str || '').trim();
  let Y, M, D, m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, Y, M, D] = m.map(Number);
  else if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/))) {
    [, D, M, Y] = m.map(Number);
    if (Y < 100) Y += 2000;
  } else return null;
  const d = new Date(Date.UTC(Y, M - 1, D));
  if (d.getUTCFullYear() !== Y || d.getUTCMonth() !== M - 1 || d.getUTCDate() !== D) return null;
  return `${Y}-${p2(M)}-${p2(D)}`;
}

// Analyse un horodatage de fichier : ISO (aaaa-mm-jj[ T]hh:mm[:ss]) ou français (jj/mm/aa[aa] hh:mm[:ss]), en UTC.
export function parseStamp(str) {
  const s = String(str || '').trim();
  let m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    let [, D, M, Y, h = 0, mi = 0, se = 0] = m.map((x) => (x === undefined ? undefined : Number(x)));
    if (Y < 100) Y += 2000;
    return Date.UTC(Y, M - 1, D, h || 0, mi || 0, se || 0);
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}${m[7] || 'Z'}`);
  const t = Date.parse(s);
  return Number.isNaN(t) ? NaN : t;
}

// Étiquette courte pour les axes : jour et mois (fr : jj/mm ; en : mm-jj).
export function fmtDay(t) {
  const { M, D } = parts(t);
  return dateLang === 'fr' ? `${p2(D)}/${p2(M)}` : `${p2(M)}-${p2(D)}`;
}

// Décalage (ms) entre l'heure affichée et l'UTC à l'instant t : sert à placer les graduations à minuit local.
export function displayOffset(t) {
  if (dateLang !== 'fr') return 0;
  const { Y, M, D, h } = parts(t);
  const d = new Date(t);
  return Date.UTC(Y, M - 1, D, h, d.getUTCMinutes()) - Math.floor(t / 60000) * 60000;
}

export function angDiff(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return d;
}
