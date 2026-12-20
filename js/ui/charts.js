// Rendu Canvas 2D : stratigraphie, profil et rose des expositions.
import { GRAIN, GRAIN_BY_CODE, HARDNESS_LABELS, grainColor } from '../core/constants.js';
import { clamp, lerp, rad, HOUR } from '../core/util.js';
import { weatherTicks } from './weatherSeries.js';
import { heightScale } from './snowProbe.js';
import { LABEL_GAP, profileLabels } from './profileLayers.js';
import { layerData } from '../terrain/history.js';
import { NF } from '../terrain/simulation.js';
import { isWindSlab } from '../physics/layer.js';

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

// Le coût des canevas et de leurs copies croît avec le carré du ratio.
const pixelRatio = () => Math.min(window.devicePixelRatio || 1, window.matchMedia?.('(pointer: coarse)').matches ? 2 : 3);

export function setup(cv) {
  syncPalette();
  const dpr = pixelRatio();
  const w = cv.clientWidth || 300;
  // L'attribut height devient une taille en pixels physiques après le premier tracé.
  const h = parseFloat(cv.style.height) || Number(cv.getAttribute('height')) || 200;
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
    case 'grain': return grainColor(a[o + 5]);
    case 'rho': return seqBlue((a[o + 1] - 50) / 500);
    case 'wind': return seqBlue(a[o + 18]);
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
      return `<button type="button" class="tip" data-grain="${k}" aria-controls="grainGuide" aria-label="${t('guide.title')} · ${k} · ${name}"><i style="background:${v.color}"></i>${k}`
        + `<span class="tipbox" role="tooltip"><b>${k} · ${name}</b>${desc}</span></button>`;
    }).join('');
  }
  const grad = (f, a, b, unit) => {
    const stops = Array.from({ length: 6 }, (_, i) => f(i / 5)).join(',');
    return `<span>${a}</span><span class="grad" style="background:linear-gradient(90deg,${stops})"></span><span>${b} ${unit}</span>`;
  };
  switch (mode) {
    case 'rho': return grad(seqBlue, 50, 550, 'kg/m³');
    case 'wind': return grad(seqBlue, 0, 100, '%');
    case 'T': return grad(cold, -20, 0, '°C') + '<span><i style="background:#ff9f43"></i>0 °C + eau</span>';
    case 'lwc': return grad((x) => seqBlue(0.15 + x * 0.85), 0, 8, '%');
    case 'SK': return grad(stab, '0', '≥1.5', '');
    case 'rc': return grad(stab, '0', '≥1.0', 'm');
    case 'born': return `<span>${t('bornLegend')}</span>`;
    default: return '';
  }
}

// ---------- axes ----------
function cursor(ctx, x, y0, y1) {
  ctx.strokeStyle = C.cursor; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
  ctx.beginPath(); ctx.moveTo(x + 0.5, y0); ctx.lineTo(x + 0.5, y1); ctx.stroke(); ctx.setLineDash([]);
}

// ---------- stratigraphie ----------
const stratCache = { key: '', img: null };
function windPattern(ctx) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 8;
  const pen = tile.getContext('2d');
  pen.beginPath();
  for (const x of [-8, 0, 8]) {
    pen.moveTo(x, 8); pen.lineTo(x + 8, 0);
  }
  pen.strokeStyle = '#ffffff77'; pen.lineWidth = 3; pen.stroke();
  pen.strokeStyle = '#081a30b0'; pen.lineWidth = 1.3; pen.stroke();
  return ctx.createPattern(pen.canvas, 'repeat');
}
export function stratGeometry(cv, sim) {
  const w = cv.clientWidth || 300, h = parseFloat(cv.style.height) || Number(cv.getAttribute('height'));
  const L = 42, R = 10, T = 10, B = 16;
  return { L, R, T, B, pw: w - L - R, ph: h - T - B, n: sim ? sim.recs.length : 1 };
}
export function drawStrat(cv, sim, ci, mode, idx, yLabel, view, hatch = false) {
  const { ctx, w, h } = setup(cv);
  if (!sim || !sim.snaps[ci].length) return;
  const S = sim.snaps[ci];
  const g = stratGeometry(cv, sim);
  const { time, height } = view;
  const base = height.start, top = base + height.size;
  const key = [ci, mode, hatch, sim.t0, S.length, w, h, time.start, time.size, base, top, paletteKey, cv.width, cv.height].join('|');
  Object.assign(g, heightScale(g.T, g.ph, height.size, base));
  const Y = g.y;
  const dx = g.pw / time.size;
  g.dx = dx;
  g.start = time.start;
  g.first = Math.floor(time.start);
  g.last = Math.min(S.length - 1, Math.ceil(time.start + time.size) - 1);
  g.x = i => g.L + (i + .5 - time.start) * dx;
  g.markers = [];
  if (stratCache.key !== key || stratCache.series !== S) {
    const off = stratCache.img ?? document.createElement('canvas');
    const dpr = pixelRatio();
    if (off.width !== cv.width || off.height !== cv.height) { off.width = cv.width; off.height = cv.height; }
    const o = off.getContext('2d'); o.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pattern = hatch ? windPattern(o) : null;
    o.clearRect(0, 0, w, h);
    o.save(); o.beginPath(); o.rect(g.L, g.T, g.pw, g.ph); o.clip();
    const step = Math.max(1, Math.floor(1 / dx));
    for (let i = g.first; i <= g.last; i += step) {
      const s = S[i], layers = layerData(s); let z = 0;
      const x = g.x(i) - dx / 2, wx = Math.max(1, dx * step) + 0.6;
      for (let j = 0; j < s.n && z < top; j++) {
        const oo = j * NF, hh = layers[oo];
        if (z + hh < base) { z += hh; continue; }
        o.fillStyle = layerColor(mode, layers, oo);
        const y1 = Y(z + hh), y0 = Y(z);
        o.fillRect(x, y1, wx, Math.max(0.6, y0 - y1));
        if (pattern && isWindSlab(layers[oo + 18])) {
          o.fillStyle = pattern;
          o.fillRect(x, y1, wx, Math.max(0.6, y0 - y1));
        }
        if (height.size < height.max && j > 0 && y0 - y1 >= 5) {
          o.fillStyle = C.outline;
          o.fillRect(x, y0 - .5, wx, .75);
        }
        z += hh;
      }
    }
    o.restore();
    stratCache.key = key; stratCache.img = off; stratCache.series = S;
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(stratCache.img, 0, 0); ctx.restore();
  // axes
  ctx.fillStyle = C.axis; ctx.textAlign = 'right'; ctx.strokeStyle = C.grid;
  const dz = [.01, .02, .05, .1, .2, .25, .5, 1, 2, 5].find(d => d * g.ph / height.size >= 26) ?? 10;
  for (let z = Math.ceil(base / dz) * dz; z <= top; z += dz) {
    ctx.fillText(z.toFixed(2), g.L - 4, Y(z) + 3);
    ctx.beginPath(); ctx.moveTo(g.L - 2, Y(z)); ctx.lineTo(g.L, Y(z)); ctx.stroke();
  }
  if (yLabel) { // titre de l'axe vertical
    ctx.save(); ctx.translate(9, g.T + g.ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.fillText(yLabel, 0, 0); ctx.restore();
  }
  ctx.textAlign = 'center';
  const count = g.last - g.first + 1;
  for (const tick of weatherTicks(sim.t0 + g.first * HOUR, count, Math.max(1, (count - 1) * dx))) {
    const x = g.x(g.first + tick.i), half = ctx.measureText(tick.label).width / 2;
    if (x < g.L || x > w - g.R) continue;
    ctx.fillText(tick.label, clamp(x, half, w - half), h - 4);
    ctx.beginPath(); ctx.moveTo(x, h - g.B); ctx.lineTo(x, h - g.B + 3); ctx.stroke();
  }
  // couche critique (pointillés rouges)
  ctx.save(); ctx.beginPath(); ctx.rect(g.L, g.T, g.pw, g.ph); ctx.clip();
  ctx.fillStyle = C.danger + 'cc';
  const stp = Math.max(1, Math.floor(3 / dx));
  for (let i = g.first; i <= g.last; i += stp) {
    const s = S[i];
    if (s.sum.weak < 0 || s.sum.SK >= 1) continue;
    const layers = layerData(s);
    let z = 0; for (let j = 0; j <= s.sum.weak; j++) z += layers[j * NF];
    ctx.fillRect(g.x(i) - dx / 2, Y(z) - 1, Math.max(1.5, dx), 2);
  }
  ctx.restore();
  // événements
  sim.events.filter((e) => e.aspect === sim.cols[ci].id).forEach((e) => {
    const i = Math.round((e.t - sim.t0) / HOUR), x = g.x(i);
    if (x < g.L || x > w - g.R) return;
    g.markers.push({ x, i });
    ctx.fillStyle = C.danger;
    ctx.beginPath(); ctx.moveTo(x - 5, g.T - 8); ctx.lineTo(x + 5, g.T - 8); ctx.lineTo(x, g.T); ctx.fill();
    ctx.strokeStyle = C.danger + '88'; ctx.setLineDash([1, 2]);
    ctx.beginPath(); ctx.moveTo(x, g.T); ctx.lineTo(x, g.T + g.ph); ctx.stroke(); ctx.setLineDash([]);
  });
  if (idx >= g.first && idx <= g.last) cursor(ctx, clamp(g.x(idx), g.L, w - g.R), g.T, h - g.B);
  return g;
}

// ---------- profil ----------
export function drawProfile(cv, snap, lay, critLabel, selected, hidden, groups, pinned = selected, windIndex) {
  const rows = groups ?? lay;
  const active = groups ? groups.find(row => row.first <= selected && selected <= row.last) : lay[selected];
  cv.style.height = '300px';
  const { ctx, w, h } = setup(cv);
  if (!snap) return;
  const HS = lay.length ? lay[lay.length - 1].z1 : 0;
  const zMax = Math.max(0.5, HS * 1.12);
  const windLayer = lay[windIndex];
  const T = 22, B = 18, R = windLayer ? 22 : 8;
  const mid = groups ? w - R : Math.round(w * 0.56);
  const ph = h - T - B;
  const scale = heightScale(T, ph, zMax);
  const Y = scale.y;
  // Réserver deux colonnes distinctes selon la police disponible sur l'appareil.
  const ticks = [], dz = zMax > 2 ? 0.5 : 0.2;
  for (let z = 0; z <= zMax; z += dz) ticks.push({ z, label: z.toFixed(1) });
  const axisRight = 4 + Math.ceil(Math.max(ctx.measureText('m').width, ...ticks.map(t => ctx.measureText(t.label).width)));
  const grainFont = groups ? '11px "Segoe UI", system-ui' : '10px "Segoe UI", system-ui';
  ctx.font = grainFont;
  const grainWidth = Math.ceil(Math.max(...Object.keys(GRAIN).map(code => ctx.measureText(code).width)));
  ctx.font = FONT;
  const grainX = axisRight + 4 + grainWidth / 2, Lsym = axisRight + 8 + grainWidth + (groups ? 10 : 0);
  if (active) {
    const center = Y((active.z0 + active.z1) / 2);
    const height = Math.max(4, Y(active.z0) - Y(active.z1));
    ctx.fillStyle = C.hs + '35';
    ctx.fillRect(Lsym, center - height / 2, w - R - Lsym, height);
    ctx.fillStyle = C.cursor;
    ctx.fillRect(mid - 4, center - height / 2, 4, height);
  }
  // grille
  ctx.strokeStyle = C.grid; ctx.fillStyle = C.axis; ctx.textAlign = 'right';
  for (const { z, label } of ticks) {
    ctx.beginPath(); ctx.moveTo(Lsym, Y(z)); ctx.lineTo(w - R, Y(z)); ctx.stroke();
    ctx.fillText(label, axisRight, Y(z) + 3);
  }
  // dureté (barres alignées à droite : convention des profils)
  const hx0 = Lsym, hx1 = mid - 6, hw = hx1 - hx0;
  rows.forEach((l) => {
    const width = (l.hh / 6) * hw;
    const y1 = Y(l.z1), y0 = Y(l.z0);
    ctx.fillStyle = grainColor(l.type);
    ctx.globalAlpha = 0.85; ctx.fillRect(hx1 - width, y1, width, Math.max(0.8, y0 - y1)); ctx.globalAlpha = 1;
    ctx.strokeStyle = C.outline; ctx.strokeRect(hx1 - width, y1, width, Math.max(0.8, y0 - y1));
  });
  // Décaler les codes trop proches, sans déplacer les interfaces physiques.
  ctx.textAlign = 'center'; ctx.font = grainFont;
  const labels = groups ? profileLabels(groups, Y, T + 6, T + ph - 6, pinned)
    : rows.map(l => Y((l.z0 + l.z1) / 2));
  if (groups) {
    scale.labelAt = (x, y) => {
      if (x <= axisRight || x >= Lsym) return -1;
      const i = labels.findIndex(pos => pos != null && Math.abs(pos - y) <= LABEL_GAP / 2);
      return i < 0 ? -1 : groups[i].last;
    };
  }
  rows.forEach((l, i) => {
    const y1 = Y(l.z1), y0 = Y(l.z0);
    if (labels[i] == null || (!groups && y0 - y1 < 7)) return;
    const code = GRAIN_BY_CODE[l.type];
    if (groups) {
      // Relier le code à sa barre, même pour les couches fines et peu dures.
      const y = (y0 + y1) / 2, left = hx1 - (l.hh / 6) * hw;
      ctx.strokeStyle = l === active ? C.accent : C.axis;
      ctx.globalAlpha = l === active ? .85 : .45;
      ctx.beginPath(); ctx.moveTo(Lsym - 12, labels[i]); ctx.lineTo(Lsym - 1, y);
      if (left > Lsym + 4) ctx.lineTo(left - 4, y);
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = groups ? (l === active ? C.accent : C.text) : grainColor(l.type);
    ctx.fillText(code, grainX, labels[i] + 3);
  });
  ctx.font = FONT;
  // axe de dureté
  ctx.fillStyle = C.axis; ctx.textAlign = 'center';
  for (let k = 1; k <= 6; k++) ctx.fillText(HARDNESS_LABELS[k], hx1 - (k / 6) * hw, h - 5);
  if (!groups) {
    const focus = lay[selected];
    const gx0 = mid + 4, gx1 = w - R, gw = gx1 - gx0;
    const tMin = Math.min(-20, ...lay.map((l) => l.T)), XT = (v) => gx0 + ((v - tMin) / -tMin) * gw;
    const XR = (v) => gx0 + (v / 600) * gw;
    ctx.strokeStyle = C.grid; ctx.strokeRect(gx0, T, gw, ph);
    ctx.fillStyle = C.temp; ctx.textAlign = 'left';
    if (!hidden.has('T')) ctx.fillText(`T ${tMin.toFixed(0)}…0 °C`, gx0, T - 10, gw / 2);
    ctx.fillStyle = C.snow; ctx.textAlign = 'right';
    if (!hidden.has('rho')) ctx.fillText('ρ 0…600', gx1, T - 10, gw / 2 - 4);
    const line = (fx, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.beginPath();
      lay.forEach((l, i) => { const y = Y((l.z0 + l.z1) / 2); i ? ctx.lineTo(fx(l), y) : ctx.moveTo(fx(l), y); });
      ctx.stroke(); ctx.lineWidth = 1;
      if (focus) {
        ctx.beginPath(); ctx.arc(fx(focus), Y((focus.z0 + focus.z1) / 2), 3.5, 0, 2 * Math.PI);
        ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = C.bg; ctx.stroke();
      }
    };
    if (lay.length) {
      if (!hidden.has('T')) line((l) => XT(l.T), C.temp);
      if (!hidden.has('rho')) line((l) => XR(l.rho), C.snow);
      // eau liquide : points
      if (!hidden.has('lwc')) lay.forEach((l) => { if (l.lwc > 0.002) { ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(gx1 - 6, Y((l.z0 + l.z1) / 2), 2 + Math.min(4, l.lwc * 60), 0, 7); ctx.fill(); } });
    }
  }
  // Accolade de la surface au sommet de la couche sous la plaque ventée.
  if (windLayer) {
    const x = w - R + 3, y = Y(HS), base = Y(windLayer.z1);
    ctx.save();
    ctx.strokeStyle = C.wind; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + 6, y); ctx.lineTo(x + 6, base); ctx.lineTo(x, base);
    ctx.stroke();
    ctx.fillStyle = C.wind;
    ctx.beginPath(); ctx.arc(x, base, 2.6, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
  }
  // couche critique
  if (snap.sum.weak >= 0) {
    const l = lay[snap.sum.weak];
    const y = Y(l.z1);
    ctx.strokeStyle = C.danger; ctx.setLineDash([5, 3]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(Lsym, y); ctx.lineTo(w - R, y); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    ctx.fillStyle = C.danger; ctx.textAlign = 'left';
    // La marge de 12 % au-dessus de la neige laisse le libellé hors des courbes.
    ctx.fillText(critLabel, Lsym, T + 15, w - Lsym - R);
  }
  ctx.fillStyle = C.axis; ctx.textAlign = 'left'; ctx.fillText(`HS ${(HS * 100).toFixed(0)} cm`, Lsym, 12);
  // unité de l'axe vertical (hauteur au-dessus du sol)
  ctx.textAlign = 'right'; ctx.fillText('m', axisRight, 12);
  return scale;
}

// ---------- rose des expositions ----------
export function drawRose(cv, sim, idx, selCi, sectors) {
  const { ctx, w, h } = setup(cv);
  const cx = w / 2, cy = h / 2 + 4, R = Math.min(w, h) / 2 - 22, r0 = R * 0.32;
  const geo = { cx, cy, R, r0 };
  if (!sim) return geo;
  for (let k = 0; k < 8; k++) {
    const ci = k + 1, sector = sectors[ci];
    if (!sector) continue;
    const a0 = rad(k * 45 - 22.5 - 90), a1 = rad(k * 45 + 22.5 - 90);
    ctx.fillStyle = sector.color ?? C.empty;
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.arc(cx, cy, r0, a1, a0, true); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ci === selCi ? C.cursor : C.bg; ctx.lineWidth = ci === selCi ? 2.5 : 1.5; ctx.stroke();
    const am = rad(k * 45 - 90), rm = (R + r0) / 2;
    ctx.fillStyle = sector.color ? C.rosetext : C.text; ctx.textAlign = 'center'; ctx.font = '600 12px "Segoe UI", system-ui';
    ctx.fillText(sim.cols[ci].id, cx + Math.cos(am) * rm, cy + Math.sin(am) * rm - 2);
    ctx.font = '10px "Segoe UI", system-ui';
    ctx.fillText(sector.label, cx + Math.cos(am) * rm, cy + Math.sin(am) * rm + 10, R * 0.42);
    // départ dans les dernières 24 h
    if (sector.recent) {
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
