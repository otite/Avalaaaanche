// Rendu Canvas 2D : météo, stratigraphie, profil, rose des expositions, versant animé.
import { GRAIN, GRAIN_BY_CODE, HARDNESS_LABELS } from '../core/constants.js';
import { clamp, lerp, fmtDay, displayOffset, rad } from '../core/util.js';
import { decodeSnapshot, NF } from '../terrain/simulation.js';

// Palette des graphiques : lue dans les variables CSS --c-* du thème actif (css/app.css).
// Les couleurs suivies d'un suffixe d'opacité (C.hs + '22') doivent être au format #rrggbb.
const C = {
  grid: '#1f2d3c', axis: '#8ea1b6', text: '#e4ebf2', accent: '#7cc4ff', hs: '#7cc4ff', danger: '#e86b6b', warn: '#ffb347', ok: '#57d39b',
  bg: '#111c27', panel2: '#223040', temp: '#ff8a65', snow: '#9ecbff', rain: '#57d39b', wind: '#c792ea', obs: '#ffd166', bra: '#f2b880',
  cursor: '#ffffff', empty: '#3a4656', nosnow: '#2a3542', ground: '#3a3f46', snowfill: '#e8f1fb', sky0: '#16283a', sky1: '#111c27',
  guide: '#ffffff44', rosetext: '#0b1118', outline: '#00000066',
};
const VARS = { grid: 'c-grid', axis: 'c-axis', text: 'c-text', accent: 'c-hs', hs: 'c-hs', danger: 'c-danger', bg: 'c-panel', panel2: 'c-panel2',
  temp: 'c-temp', snow: 'c-snow', rain: 'c-rain', wind: 'c-wind', obs: 'c-obs', bra: 'c-bra', cursor: 'c-cursor', empty: 'c-empty',
  nosnow: 'c-nosnow', ground: 'c-ground', snowfill: 'c-snowfill', sky0: 'c-sky0', sky1: 'c-sky1', guide: 'c-guide', rosetext: 'c-rosetext', outline: 'c-outline' };
let FONT = '12px Inter, "Segoe UI", system-ui, sans-serif';
let paletteKey = '';
function syncPalette() {
  if (typeof document === 'undefined') return;
  const theme = document.documentElement.dataset.theme || 'dark';
  if (theme === paletteKey) return;
  const cs = getComputedStyle(document.documentElement);
  for (const [k, v] of Object.entries(VARS)) { const x = cs.getPropertyValue('--' + v).trim(); if (x) C[k] = x; }
  const body = cs.getPropertyValue('--font-body').trim();
  if (body) FONT = `12px ${body}`;
  paletteKey = theme;
}
export const chartColors = C;

export function setup(cv) {
  syncPalette();
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 300;
  const h = Number(cv.getAttribute('height')) || 200;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.height = h + 'px';
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = FONT;
  return { ctx, w, h };
}

// ---------- échelles de couleur ----------
const ramp = (stops) => (x) => {
  x = clamp(x, 0, 1);
  const n = stops.length - 1, i = Math.min(n - 1, Math.floor(x * n)), f = x * n - i;
  const a = stops[i], b = stops[i + 1];
  return `rgb(${Math.round(lerp(a[0], b[0], f))},${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))})`;
};
const seqBlue = ramp([[230, 240, 250], [140, 190, 235], [60, 120, 200], [40, 50, 140], [30, 20, 70]]);
const cold = ramp([[20, 40, 120], [60, 110, 210], [150, 200, 240], [245, 248, 252]]);
const stab = ramp([[220, 40, 40], [245, 150, 40], [240, 220, 70], [120, 200, 110], [40, 150, 90]]);

export function layerColor(mode, a, o, t0Days = 0) {
  switch (mode) {
    case 'grain': return GRAIN[GRAIN_BY_CODE[a[o + 5]]]?.color ?? '#999';
    case 'rho': return seqBlue((a[o + 1] - 50) / 500);
    case 'T': return a[o + 3] > 0.001 ? '#ff9f43' : cold((a[o + 2] + 20) / 20);
    case 'lwc': return a[o + 3] <= 0.0005 ? C.empty : seqBlue(0.15 + a[o + 3] / 0.08);
    case 'SK': return a[o + 8] >= 9 ? C.empty : stab(a[o + 8] / 1.5);
    case 'rc': return a[o + 9] >= 9 ? C.empty : stab(a[o + 9] / 1.0);
    case 'born': { const d = a[o + 7] - t0Days; return `hsl(${(d * 37) % 360},55%,${50 + (d % 3) * 6}%)`; }
    default: return '#999';
  }
}

export function legendHTML(mode, t) {
  if (mode === 'grain') {
    // infobulle : nom IACS complet + description (Fierz et al. 2009), au survol ou au focus clavier
    return Object.entries(GRAIN).map(([k, v]) => {
      const name = t(`grains.${k}.n`), desc = t(`grains.${k}.d`);
      return `<span class="tip" tabindex="0" aria-label="${k} : ${name}. ${desc}"><i style="background:${v.color}"></i>${k}`
        + `<span class="tipbox" role="tooltip"><b>${k} · ${name}</b>${desc}</span></span>`;
    }).join('');
  }
  const grad = (f, a, b, unit) => {
    const stops = Array.from({ length: 6 }, (_, i) => f(i / 5)).join(',');
    return `<span>${a}</span><span class="grad" style="background:linear-gradient(90deg,${stops})"></span><span>${b} ${unit}</span>`;
  };
  switch (mode) {
    case 'rho': return grad(seqBlue, 50, 550, 'kg/m³');
    case 'T': return grad(cold, -20, 0, '°C') + '<span><i style="background:#ff9f43"></i>0 °C + eau</span>';
    case 'lwc': return grad((x) => seqBlue(0.15 + x * 0.85), 0, 8, '%');
    case 'SK': return grad(stab, '0', '≥1.5', '');
    case 'stabWords': return grad(stab, t('fragile'), t('stable'), '');
    case 'rc': return grad(stab, '0', '≥1.0', 'm');
    case 'born': return `<span>${t('bornLegend')}</span>`;
    default: return '';
  }
}

// ---------- axes ----------
function timeAxis(ctx, x0, x1, y, t0, t1) {
  ctx.fillStyle = C.axis; ctx.strokeStyle = C.grid; ctx.textAlign = 'center';
  const days = (t1 - t0) / 86400e3;
  const step = days > 90 ? 14 : days > 40 ? 7 : days > 14 ? 3 : 1;
  // graduations à minuit de l'heure affichée (heure de Paris en français, UTC sinon)
  const off = displayOffset(t0);
  const start = Math.ceil((t0 + off) / 86400e3) * 86400e3 - off;
  for (let t = start; t <= t1; t += step * 86400e3) {
    const x = x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
    ctx.fillText(fmtDay(t), x, y + 11);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 3); ctx.stroke();
  }
}

// ---------- météo ----------
const OBS = () => C.obs;
const BRA = () => C.bra;
// bra (optionnel) : [{ t, HS (m) }] hauteurs de neige du BERA pour l'orientation affichée
export function drawMeteo(cv, sim, ci, idx, labels, bra = []) {
  const { ctx, w, h } = setup(cv);
  if (!sim || !sim.metLog.length) return;
  const m = sim.metLog, S = sim.snaps[ci], F = sim.snaps[0];
  const L = 42, R = 42, T = 8, B = 16;
  const pw = w - L - R, n = m.length, nTot = sim.recs.length;
  const X = (i) => L + (i / Math.max(1, nTot - 1)) * pw;
  const hTop = (h - T - B) * 0.62, yTop0 = T, yBot0 = T + hTop + 6, hBot = h - B - yBot0;
  // HS (droite) et TA (gauche)
  const inRange = (o) => o.t >= sim.t0 && o.t <= sim.recs[nTot - 1].t;
  const obs = (sim.forcing?.obsHS || []).filter(inRange);
  const braPts = bra.filter(inRange);
  const hsMax = Math.max(0.5, ...S.map((s) => s.HS), ...F.map((s) => s.HS), ...obs.map((o) => o.HS), ...braPts.map((o) => o.HS)) * 1.1;
  const tas = m.map((r) => r.TA), tMin = Math.min(-15, ...tas), tMax = Math.max(5, ...tas);
  const YT = (v) => yTop0 + hTop - ((v - tMin) / (tMax - tMin)) * hTop;
  const YH = (v) => yTop0 + hTop - (v / hsMax) * hTop;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(L, YT(0)); ctx.lineTo(L + pw, YT(0)); ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
  // HS aire
  ctx.fillStyle = C.hs + '22'; ctx.strokeStyle = C.hs; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(X(0), YH(0));
  S.forEach((s, i) => ctx.lineTo(X(i), YH(s.HS)));
  ctx.lineTo(X(S.length - 1), YH(0)); ctx.closePath(); ctx.fill();
  ctx.beginPath(); S.forEach((s, i) => (i ? ctx.lineTo(X(i), YH(s.HS)) : ctx.moveTo(X(i), YH(s.HS)))); ctx.stroke();
  if (ci !== 0) { // référence à plat
    ctx.strokeStyle = C.guide; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); F.forEach((s, i) => (i ? ctx.lineTo(X(i), YH(s.HS)) : ctx.moveTo(X(i), YH(s.HS)))); ctx.stroke(); ctx.setLineDash([]);
  }
  // hauteur de neige du BERA (losanges, une valeur par jour)
  ctx.strokeStyle = BRA(); ctx.lineWidth = 1.5;
  braPts.forEach((o) => {
    const x = X((o.t - sim.t0) / 3600e3), y = YH(o.HS);
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 4, y); ctx.closePath(); ctx.stroke();
  });
  // hauteur de neige mesurée par la station (un point toutes les 6 h)
  ctx.fillStyle = OBS();
  obs.forEach((o) => {
    if (new Date(o.t).getUTCHours() % 6) return;
    ctx.beginPath(); ctx.arc(X((o.t - sim.t0) / 3600e3), YH(o.HS), 2, 0, 2 * Math.PI); ctx.fill();
  });
  // température
  ctx.strokeStyle = C.temp; ctx.lineWidth = 1;
  ctx.beginPath(); m.forEach((r, i) => (i ? ctx.lineTo(X(i), YT(r.TA)) : ctx.moveTo(X(i), YT(r.TA)))); ctx.stroke();
  // précipitations (barres) + vent
  const pMax = Math.max(2, ...m.map((r) => r.PSUM));
  m.forEach((r, i) => {
    if (r.PSUM <= 0.01) return;
    const hh = (r.PSUM / pMax) * hBot;
    ctx.fillStyle = r.snow / r.PSUM > 0.5 ? C.snow : C.rain;
    ctx.fillRect(X(i), yBot0 + hBot - hh, Math.max(1, pw / nTot), hh);
  });
  const vMax = Math.max(10, ...m.map((r) => r.VW));
  ctx.strokeStyle = C.wind; ctx.lineWidth = 1;
  ctx.beginPath(); m.forEach((r, i) => { const y = yBot0 + hBot - (r.VW / vMax) * hBot; i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y); }); ctx.stroke();
  // axes
  ctx.fillStyle = C.axis; ctx.textAlign = 'right';
  [tMin, 0, tMax].forEach((v) => ctx.fillText(v.toFixed(0) + '°', L - 4, YT(v) + 3));
  ctx.textAlign = 'left';
  [0, hsMax / 2, hsMax].forEach((v) => ctx.fillText(v.toFixed(1) + ' m', L + pw + 4, YH(v) + 3));
  ctx.fillText(pMax.toFixed(0) + ' mm/h', L + pw + 4, yBot0 + 8);
  ctx.textAlign = 'right'; ctx.fillText(vMax.toFixed(0) + ' m/s', L - 4, yBot0 + 8);
  timeAxis(ctx, L, L + pw, h - B, sim.recs[0].t, sim.recs[nTot - 1].t);
  // légende
  ctx.textAlign = 'left';
  const names = labels || ['HS', 'TA', 'PSUM', 'VW'];
  const leg = [[names[0], C.hs], [names[1], C.temp], [names[2], C.snow], [names[3], C.wind]];
  if (obs.length && names[4]) leg.push([names[4], OBS()]);
  if (braPts.length && names[5]) leg.push([names[5], BRA()]);
  let lx = L + 6;
  leg.forEach(([k, c]) => {
    ctx.fillStyle = c; ctx.fillRect(lx, T + 2, 10, 3); ctx.fillStyle = C.axis; ctx.fillText(k, lx + 14, T + 7);
    lx += 14 + ctx.measureText(k).width + 16;
  });
  // événements
  sim.events.forEach((e) => {
    const i = Math.round((e.t - sim.t0) / 3600e3);
    ctx.fillStyle = e.aspect === sim.cols[ci].id ? C.danger : C.danger + '55';
    ctx.beginPath(); ctx.moveTo(X(i) - 4, T); ctx.lineTo(X(i) + 4, T); ctx.lineTo(X(i), T + 7); ctx.fill();
  });
  cursor(ctx, X(idx), T, h - B);
}

function cursor(ctx, x, y0, y1) {
  ctx.strokeStyle = C.cursor; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
  ctx.beginPath(); ctx.moveTo(x + 0.5, y0); ctx.lineTo(x + 0.5, y1); ctx.stroke(); ctx.setLineDash([]);
}

// ---------- stratigraphie ----------
const stratCache = { key: '', img: null };
export function stratGeometry(cv, sim) {
  const w = cv.clientWidth, h = Number(cv.getAttribute('height'));
  const L = 42, R = 10, T = 10, B = 16;
  return { L, R, T, B, pw: w - L - R, ph: h - T - B, n: sim ? sim.recs.length : 1 };
}
export function drawStrat(cv, sim, ci, mode, idx, yLabel = '') {
  const { ctx, w, h } = setup(cv);
  if (!sim || !sim.snaps[ci].length) return;
  const S = sim.snaps[ci];
  const g = stratGeometry(cv, sim);
  const hsMax = Math.max(0.5, ...sim.snaps.map((ss) => Math.max(...ss.map((s) => s.HS)))) * 1.05;
  const key = [ci, mode, S.length, w, h, hsMax.toFixed(3)].join('|');
  const Y = (z) => g.T + g.ph - (z / hsMax) * g.ph;
  const dx = g.pw / g.n;
  if (stratCache.key !== key) {
    const off = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    off.width = cv.width; off.height = cv.height;
    const o = off.getContext('2d'); o.setTransform(dpr, 0, 0, dpr, 0, 0);
    const step = Math.max(1, Math.floor(1 / dx));
    for (let i = 0; i < S.length; i += step) {
      const s = S[i]; let z = 0;
      const x = g.L + i * dx, wx = Math.max(1, dx * step) + 0.6;
      for (let j = 0; j < s.n; j++) {
        const oo = j * NF, hh = s.lay[oo];
        o.fillStyle = layerColor(mode, s.lay, oo);
        const y1 = Y(z + hh), y0 = Y(z);
        o.fillRect(x, y1, wx, Math.max(0.6, y0 - y1));
        z += hh;
      }
    }
    stratCache.key = key; stratCache.img = off;
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(stratCache.img, 0, 0); ctx.restore();
  // axes
  ctx.fillStyle = C.axis; ctx.textAlign = 'right'; ctx.strokeStyle = C.grid;
  for (let z = 0; z <= hsMax; z += hsMax > 2 ? 0.5 : 0.25) {
    ctx.fillText(z.toFixed(2), g.L - 4, Y(z) + 3);
    ctx.beginPath(); ctx.moveTo(g.L - 2, Y(z)); ctx.lineTo(g.L, Y(z)); ctx.stroke();
  }
  if (yLabel) { // titre de l'axe vertical
    ctx.save(); ctx.translate(9, g.T + g.ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.fillText(yLabel, 0, 0); ctx.restore();
  }
  timeAxis(ctx, g.L, g.L + g.pw, h - g.B, sim.recs[0].t, sim.recs[sim.recs.length - 1].t);
  // couche critique (pointillés rouges)
  ctx.fillStyle = C.danger + 'cc';
  const stp = Math.max(1, Math.floor(3 / dx));
  for (let i = 0; i < S.length; i += stp) {
    const s = S[i];
    if (s.sum.weak < 0 || s.sum.SK > 1) continue;
    let z = 0; for (let j = 0; j <= s.sum.weak; j++) z += s.lay[j * NF];
    ctx.fillRect(g.L + i * dx, Y(z) - 1, Math.max(1.5, dx), 2);
  }
  // événements
  sim.events.filter((e) => e.aspect === sim.cols[ci].id).forEach((e) => {
    const i = Math.round((e.t - sim.t0) / 3600e3), x = g.L + i * dx;
    ctx.fillStyle = C.danger;
    ctx.beginPath(); ctx.moveTo(x - 5, g.T - 8); ctx.lineTo(x + 5, g.T - 8); ctx.lineTo(x, g.T); ctx.fill();
    ctx.strokeStyle = C.danger + '88'; ctx.setLineDash([1, 2]);
    ctx.beginPath(); ctx.moveTo(x, g.T); ctx.lineTo(x, Y(0)); ctx.stroke(); ctx.setLineDash([]);
  });
  cursor(ctx, g.L + idx * dx, g.T, h - g.B);
}

// ---------- profil ----------
export function drawProfile(cv, snap, t, critLabel) {
  const { ctx, w, h } = setup(cv);
  if (!snap) return;
  const lay = decodeSnapshot(snap);
  const HS = lay.length ? lay[lay.length - 1].z1 : 0;
  const zMax = Math.max(0.5, HS * 1.12);
  const T = 22, B = 18, Lsym = 34, mid = Math.round(w * 0.56), R = 8;
  const ph = h - T - B;
  const Y = (z) => T + ph - (z / zMax) * ph;
  // grille
  ctx.strokeStyle = C.grid; ctx.fillStyle = C.axis; ctx.textAlign = 'right';
  for (let z = 0; z <= zMax; z += zMax > 2 ? 0.5 : 0.2) {
    ctx.beginPath(); ctx.moveTo(Lsym, Y(z)); ctx.lineTo(w - R, Y(z)); ctx.stroke();
    ctx.fillText(z.toFixed(1), Lsym - 18, Y(z) + 3);
  }
  // dureté (barres alignées à droite de la zone gauche : convention des profils)
  const hx0 = Lsym, hx1 = mid - 6, hw = hx1 - hx0;
  lay.forEach((l) => {
    const width = (l.hh / 6) * hw;
    const y1 = Y(l.z1), y0 = Y(l.z0);
    ctx.fillStyle = GRAIN[GRAIN_BY_CODE[l.type]]?.color ?? '#999';
    ctx.globalAlpha = 0.85; ctx.fillRect(hx1 - width, y1, width, Math.max(0.8, y0 - y1)); ctx.globalAlpha = 1;
    ctx.strokeStyle = C.outline; ctx.strokeRect(hx1 - width, y1, width, Math.max(0.8, y0 - y1));
  });
  // symboles de grains (couches > 6 px)
  ctx.textAlign = 'center'; ctx.font = '10px "Segoe UI", system-ui';
  lay.forEach((l) => {
    const y1 = Y(l.z1), y0 = Y(l.z0);
    if (y0 - y1 < 7) return;
    const code = GRAIN_BY_CODE[l.type];
    ctx.fillStyle = GRAIN[code]?.color ?? '#999';
    ctx.fillText(code, Lsym - 2 - 0, (y0 + y1) / 2 + 3 + 0);
  });
  ctx.font = FONT;
  // axe de dureté
  ctx.fillStyle = C.axis; ctx.textAlign = 'center';
  for (let k = 1; k <= 6; k++) ctx.fillText(HARDNESS_LABELS[k], hx1 - (k / 6) * hw, h - 5);
  // T et densité à droite
  const gx0 = mid + 4, gx1 = w - R, gw = gx1 - gx0;
  const tMin = Math.min(-20, ...lay.map((l) => l.T)), XT = (v) => gx0 + ((v - tMin) / -tMin) * gw;
  const XR = (v) => gx0 + (v / 600) * gw;
  ctx.strokeStyle = C.grid; ctx.strokeRect(gx0, T, gw, ph);
  ctx.fillStyle = C.temp; ctx.textAlign = 'left'; ctx.fillText(`T ${tMin.toFixed(0)}…0 °C`, gx0, T - 10);
  ctx.fillStyle = C.snow; ctx.textAlign = 'right'; ctx.fillText('ρ 0…600', gx1, T - 10);
  const line = (fx, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.beginPath();
    lay.forEach((l, i) => { const y = Y((l.z0 + l.z1) / 2); i ? ctx.lineTo(fx(l), y) : ctx.moveTo(fx(l), y); });
    ctx.stroke(); ctx.lineWidth = 1;
  };
  if (lay.length) {
    line((l) => XT(l.T), C.temp);
    line((l) => XR(l.rho), C.snow);
    // eau liquide : points
    lay.forEach((l) => { if (l.lwc > 0.002) { ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(gx1 - 6, Y((l.z0 + l.z1) / 2), 2 + Math.min(4, l.lwc * 60), 0, 7); ctx.fill(); } });
  }
  // couche critique
  if (snap.sum.weak >= 0) {
    const l = lay[snap.sum.weak];
    const y = Y(l.z1);
    ctx.strokeStyle = C.danger; ctx.setLineDash([5, 3]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(Lsym, y); ctx.lineTo(w - R, y); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    ctx.fillStyle = C.danger; ctx.textAlign = 'left';
    ctx.fillText(critLabel, Lsym + 4, y - 4);
  }
  ctx.fillStyle = C.axis; ctx.textAlign = 'left'; ctx.fillText(`HS ${(HS * 100).toFixed(0)} cm`, Lsym, 12);
  // unité de l'axe vertical (hauteur au-dessus du sol)
  ctx.textAlign = 'right'; ctx.fillText('m', Lsym - 18, 12);
}

// ---------- rose des expositions ----------
export function drawRose(cv, sim, idx, selCi, metric = 'SK') {
  const { ctx, w, h } = setup(cv);
  const cx = w / 2, cy = h / 2 + 4, R = Math.min(w, h) / 2 - 22, r0 = R * 0.32;
  const geo = { cx, cy, R, r0 };
  if (!sim) return geo;
  const valOf = (snap) => (metric === 'SK' ? snap.sum.SK : snap.sum.pUnst);
  for (let k = 0; k < 8; k++) {
    const ci = k + 1, snap = sim.snaps[ci][idx];
    if (!snap) continue;
    const a0 = rad(k * 45 - 22.5 - 90), a1 = rad(k * 45 + 22.5 - 90);
    const v = valOf(snap);
    ctx.fillStyle = snap.HS < 0.05 ? C.nosnow : v >= 9 ? C.empty : stab(v / 1.5);
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.arc(cx, cy, r0, a1, a0, true); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ci === selCi ? C.cursor : C.bg; ctx.lineWidth = ci === selCi ? 2.5 : 1.5; ctx.stroke();
    const am = rad(k * 45 - 90), rm = (R + r0) / 2;
    ctx.fillStyle = C.rosetext; ctx.textAlign = 'center'; ctx.font = '600 11px "Segoe UI", system-ui';
    ctx.fillText(sim.cols[ci].id, cx + Math.cos(am) * rm, cy + Math.sin(am) * rm - 2);
    ctx.font = '10px "Segoe UI", system-ui';
    ctx.fillText(v >= 9 ? '—' : v.toFixed(2), cx + Math.cos(am) * rm, cy + Math.sin(am) * rm + 10);
    // départ dans les dernières 24 h
    const t = snap.t;
    const recent = sim.events.some((e) => e.aspect === sim.cols[ci].id && e.t <= t && t - e.t < 24 * 3600e3);
    if (recent) {
      const rx = cx + Math.cos(am) * (R + 11), ry = cy + Math.sin(am) * (R + 11);
      ctx.fillStyle = C.danger; ctx.beginPath(); ctx.arc(rx, ry, 6, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 9px system-ui'; ctx.fillText('!', rx, ry + 3);
    }
  }
  ctx.font = FONT;
  const fs = sim.snaps[0][idx];
  if (fs) {
    ctx.fillStyle = selCi === 0 ? C.hs : C.panel2;
    ctx.beginPath(); ctx.arc(cx, cy, r0 - 3, 0, 7); ctx.fill();
    ctx.fillStyle = C.text; ctx.textAlign = 'center';
    ctx.fillText(`${(fs.HS * 100).toFixed(0)} cm`, cx, cy + 4);
  }
  ctx.fillStyle = C.axis; ctx.textAlign = 'left';
  ctx.fillText(`${sim.p.slope}°`, 6, 14);
  return geo;
}
export function roseHit(geo, x, y) {
  const dx = x - geo.cx, dy = y - geo.cy, r = Math.hypot(dx, dy);
  if (r < geo.r0) return 0;
  if (r > geo.R + 4) return -1;
  const ang = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360 + 22.5) % 360;
  return Math.floor(ang / 45) + 1;
}

// ---------- versant + animation ----------
export function drawSlope(cv, path, snap, ev, animT, labels) {
  const { ctx, w, h } = setup(cv);
  if (!path) return;
  const pts = path.pts;
  const xMax = pts[pts.length - 1].x, zMin = pts[pts.length - 1].z;
  const pad = 16;
  // échelle verticale ajustée à la hauteur ; étirement horizontal limité à ×1.8 pour garder des pentes lisibles
  const scz = (h - 2 * pad - 10) / -zMin;
  const scx = Math.min((w - 2 * pad) / xMax, scz * 1.8);
  const sc = scz;
  const X = (x) => pad + x * scx, Z = (z) => pad + 10 - z * scz;
  // ciel/terrain
  const grd = ctx.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, C.sky0); grd.addColorStop(1, C.sky1);
  ctx.fillStyle = grd; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = C.ground;
  ctx.beginPath(); ctx.moveTo(X(0), Z(pts[0].z)); pts.forEach((p) => ctx.lineTo(X(p.x), Z(p.z)));
  ctx.lineTo(X(xMax), h); ctx.lineTo(X(0), h); ctx.closePath(); ctx.fill();
  // manteau : épaisseur exagérée pour rester lisible (~22 px pour la hauteur de neige)
  const HS = snap ? snap.HS : 0;
  const ex = 22 / (Math.max(HS, 0.3) * sc);
  ctx.fillStyle = C.axis; ctx.textAlign = 'right';
  ctx.fillText(`×${ex.toFixed(0)}`, w - 6, h - 6);
  const normal = (p) => { const a = rad(p.a); return [-Math.sin(a), -Math.cos(a)]; };
  const snowTop = (p, d) => { const [nx, nz] = normal(p); return [X(p.x) + nx * d * ex * sc, Z(p.z) + nz * d * ex * sc]; };
  const thickAt = (p) => (p.s < path.Lr ? HS : HS * (p.s < path.Lr * 3 ? 0.8 : 0.6));
  const removed = ev && animT > 0.2 ? ev.depth / Math.cos(rad(ev.slope)) : 0;
  ctx.fillStyle = C.snowfill;
  ctx.beginPath();
  pts.forEach((p, i) => {
    let d = thickAt(p);
    if (removed && p.s <= path.Lr) d = Math.max(0, d - removed);
    const [x, y] = snowTop(p, d);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(X(pts[i].x), Z(pts[i].z));
  ctx.closePath(); ctx.fill();
  // zone de départ
  const pR = pts[Math.min(pts.length - 1, Math.round(path.Lr / path.ds))];
  ctx.strokeStyle = C.guide; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(X(pR.x), Z(pR.z) + 6); ctx.lineTo(X(pR.x), Z(pR.z) - 22); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = C.axis; ctx.textAlign = 'left'; ctx.fillText(`${labels.zone}`, X(pR.x) + 6, Z(pR.z) - 14);

  if (ev && ev.flow) {
    const f = ev.flow;
    const crackT = 0.6;
    if (animT <= crackT) {
      // propagation de la fissure le long de la couche fragile
      const frac = animT / crackT;
      const dWl = thickAt(pts[0]) - removed - ev.depth / Math.cos(rad(ev.slope));
      ctx.strokeStyle = C.danger; ctx.lineWidth = 2.5;
      ctx.beginPath();
      const s0 = path.Lr * 0.5, len = path.Lr * 0.5 * frac;
      for (let s = Math.max(0, s0 - len); s <= Math.min(path.Lr, s0 + len); s += path.ds) {
        const p = pts[Math.round(s / path.ds)];
        const [x, y] = snowTop(p, Math.max(dWl, 0));
        s === Math.max(0, s0 - len) ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.lineWidth = 1;
      // couronne
      if (frac > 0.5) {
        const p = pts[0]; const [x, y] = snowTop(p, thickAt(p));
        ctx.strokeStyle = C.cursor; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(X(p.x), Z(p.z)); ctx.stroke(); ctx.lineWidth = 1;
      }
    } else {
      // écoulement : position du front et de la queue
      const tt = (animT - crackT) * Math.max(8, f.duration / 6); // accélération ×6
      let k = f.traj.findIndex((q) => q.t >= tt); if (k < 0) k = f.traj.length - 1;
      const q = f.traj[k];
      const sFront = Math.min(q.s + path.Lr / 2, pts[pts.length - 1].s);
      const sTail = Math.max(0, sFront - path.Lr * (1 + q.v / 15));
      const vNorm = clamp(q.v / 40, 0, 1);
      ctx.fillStyle = `rgba(${200 + 55 * vNorm},${230 - 120 * vNorm},${255 - 200 * vNorm},0.9)`;
      ctx.beginPath();
      const flowH = Math.max(f.flowH, 1) * 3;
      const seg = [];
      for (let s = sTail; s <= sFront; s += path.ds) seg.push(pts[Math.min(pts.length - 1, Math.round(s / path.ds))]);
      seg.forEach((p, i) => {
        const bump = Math.sin((i / Math.max(1, seg.length - 1)) * Math.PI) * flowH;
        const [x, y] = snowTop(p, thickAt(p) * 0.6 + bump / ex);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(X(seg[i].x), Z(seg[i].z));
      ctx.closePath(); ctx.fill();
      // nuage de poudre pour les avalanches sèches rapides
      if (ev.kind !== 'wet' && q.v > 15) {
        const p = seg[seg.length - 1];
        if (p) { ctx.fillStyle = 'rgba(230,240,255,0.25)'; ctx.beginPath(); ctx.arc(X(p.x), Z(p.z) - 10, 10 + q.v * 0.8, 0, 7); ctx.fill(); }
      }
      if (k === f.traj.length - 1) {
        // point d'arrêt et angle α
        const stop = pts[Math.min(pts.length - 1, Math.round(f.runout / path.ds))];
        ctx.strokeStyle = C.warn; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(X(0), Z(0)); ctx.lineTo(X(stop.x), Z(stop.z)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = C.warn; ctx.textAlign = 'left';
        ctx.fillText(`α = ${f.alpha.toFixed(1)}°`, X(stop.x * 0.5) + 6, Z(stop.z * 0.5) - 6);
      }
    }
  }
}
