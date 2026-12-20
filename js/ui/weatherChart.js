import { bulletinPoints } from '../forcing/bra.js';
import { clamp, fmtDate } from '../core/util.js';
import { setup, chartColors as C } from './charts.js';
import { getLang, t, referenceAltitude } from './i18n.js';
import { timeScale, weatherDomains, weatherSeries, weatherTicks } from './weatherSeries.js';

const groups = [
  ['depth', 'cm', ['hs', 'flat', 'obs', 'bra']],
  ['temperature', '°C', ['temp']],
  ['precip', 'mm/h', ['snow', 'rain']],
  ['wind', 'm/s', ['wind']],
];
const labels = {
  hs: 'legHS', flat: 'meteoFlat', obs: 'meteoStation', bra: 'meteoBulletin',
  temp: 'legTA', snow: 'meteoSnow', rain: 'meteoRain', wind: 'legVW',
  here: 'meteoHere', other: 'meteoOther',
};
const colors = { flat: 'axis', here: 'danger', other: 'danger' };
const color = key => C[colors[key] || key];
const $ = id => document.getElementById(id);
const read = (series, key, i) => series[key] instanceof Map ? series[key].get(i) : series[key](i);

function line(ctx, x1, y1, x2, y2, stroke, dash = []) {
  ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function point(ctx, x, y, key, size) {
  ctx.setLineDash([]); ctx.beginPath();
  if (key === 'bra') {
    ctx.moveTo(x, y - size); ctx.lineTo(x + size, y);
    ctx.lineTo(x, y + size); ctx.lineTo(x - size, y); ctx.closePath();
  } else ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fillStyle = key === 'bra' ? C.bg : color(key);
  ctx.strokeStyle = key === 'bra' ? C.bra : C.bg;
  ctx.lineWidth = key === 'bra' ? 1.8 : 1.2;
  ctx.fill(); ctx.stroke();
}

function layout(width, data, n, hidden) {
  const left = 53, right = Math.max(left + 1, width - 22);
  const domains = weatherDomains(data, n, hidden);
  const events = data.here.size || data.other.size;
  const top = events ? 25 : 10;
  let y = top;
  const lanes = {};
  for (const [id, unit] of groups) {
    const [min, max] = domains[id];
    const height = { depth: data.obs.size ? 150 : 116, temperature: 76, precip: 76, wind: 56 }[id];
    const bottom = y + height;
    lanes[id] = { top: y, bottom, height, min, max, unit,
      y: v => bottom - height * (v - min) / (max - min) };
    y = bottom + 21;
  }
  const bottom = lanes.wind.bottom;
  return { left, right, lanes, top, bottom, height: bottom + 28, markers: [], ...timeScale(left, right, n) };
}

function axes(ctx, g, start, count) {
  const { left, right, bottom, x, lanes } = g;
  const ticks = weatherTicks(start, count, right - left);
  ctx.fillStyle = C.axis;
  ctx.textAlign = 'center';
  for (const tick of ticks) ctx.fillText(tick.label, x(tick.i), bottom + 19);
  for (const [id, lane] of Object.entries(lanes)) {
    const { top, bottom, unit, min, max, y } = lane;
    for (const tick of ticks) line(ctx, x(tick.i), top, x(tick.i), bottom, C.grid);
    ctx.textAlign = 'right';
    const mid = id === 'temperature' ? 0 : (min + max) / 2;
    const levels = id === 'depth' ? [min, max / 4, mid, 3 * max / 4, max] : [min, mid, max];
    for (const v of levels) {
      const zero = id === 'temperature' && v === 0;
      line(ctx, left, y(v), right, y(v), zero ? C.axis : C.grid, zero ? [4, 4] : []);
      if (zero && Math.min(bottom - y(0), y(0) - top) < 14) continue;
      const label = String(v).replace('.', getLang() === 'fr' ? ',' : '.');
      ctx.fillStyle = C.axis;
      ctx.fillText(label, left - 7, y(v) + 4);
    }
    ctx.save();
    ctx.translate(9, (top + bottom) / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.fillStyle = C.text; ctx.fillText(unit, 0, 0);
    ctx.restore();
  }
}

// Le fond est indépendant du curseur. On ne le redessine pas en parcourant les heures.
function plot(canvas, g, sim, data, hidden) {
  canvas.style.height = g.height + 'px';
  const { ctx } = setup(canvas);
  const { left, right, lanes, x } = g;
  const n = sim.metLog.length, total = sim.recs.length;
  axes(ctx, g, sim.t0, total);
  function curve(key, lane, thickness, shade = false) {
    if (hidden.has(key)) return;
    ctx.setLineDash(key === 'flat' ? [5, 4] : []);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const y = lane.y(data[key](i));
      if (i) ctx.lineTo(x(i), y); else ctx.moveTo(x(i), y);
    }
    ctx.strokeStyle = color(key); ctx.lineWidth = thickness;
    ctx.lineJoin = 'round'; ctx.stroke();
    if (shade) {
      const fill = ctx.createLinearGradient(0, lane.top, 0, lane.bottom);
      fill.addColorStop(0, color(key) + '44'); fill.addColorStop(1, color(key) + '07');
      ctx.lineTo(x(n - 1), lane.bottom); ctx.lineTo(x(0), lane.bottom); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    }
  }
  curve('hs', lanes.depth, 2.2, true);
  curve('flat', lanes.depth, 1.5);
  curve('temp', lanes.temperature, 1.6);
  curve('wind', lanes.wind, 1.5, true);
  for (const key of ['obs', 'bra']) {
    if (hidden.has(key)) continue;
    let previous = -Infinity;
    for (const [i, v] of data[key]) {
      // Espacer les symboles sans perdre la valeur horaire au survol.
      if (x(i) - previous < (key === 'obs' ? 13 : 10)) continue;
      const y = lanes.depth.y(v);
      point(ctx, x(i), y, key, key === 'bra' ? 4.5 : 3);
      g.markers.push({ x: x(i), y, i });
      previous = x(i);
    }
  }
  // Neige et pluie sont des fractions d’un même cumul horaire, y compris en phase mixte.
  const p = lanes.precip, width = clamp(.8 * (right - left) / Math.max(1, total - 1), 1, 16);
  for (let i = 0; i < n; i++) {
    const snow = hidden.has('snow') ? 0 : data.snow(i);
    const rain = hidden.has('rain') ? 0 : data.rain(i);
    const start = x(i) - width / 2;
    ctx.fillStyle = C.snow;
    if (snow) ctx.fillRect(start, p.y(snow), width, p.bottom - p.y(snow));
    ctx.fillStyle = C.rain;
    if (rain) ctx.fillRect(start, p.y(snow + rain), width, p.y(snow) - p.y(snow + rain));
  }
  for (const key of ['other', 'here']) {
    if (hidden.has(key)) continue;
    ctx.fillStyle = key === 'here' ? C.danger : C.danger + '88';
    const y = key === 'here' ? 12 : 2;
    let previous = -Infinity;
    for (const i of data[key].keys()) {
      if (x(i) - previous < 9) continue;
      previous = x(i);
      g.markers.push({ x: x(i), y: y + 3, i });
      ctx.beginPath(); ctx.moveTo(x(i) - 4, y); ctx.lineTo(x(i) + 4, y);
      ctx.lineTo(x(i), y + 7); ctx.fill();
    }
  }
  const cached = document.createElement('canvas');
  cached.width = canvas.width; cached.height = canvas.height;
  cached.getContext('2d').drawImage(canvas, 0, 0);
  return cached;
}

export function createWeatherChart(canvas, select) {
  const legend = $('meteoLegend'), notes = $('meteoNotes'), reset = $('meteoReset');
  const hidden = new Set(), values = new Map();
  let sim, aspect, bulletin, data, g, image, key, current = 0, hover = null, drag = null;
  let number, levelNote, fixedLevel;

  function bulletinLabel() {
    const { phase, total, n } = bulletin;
    if (phase === 'loading' && total) return Math.floor(100 * n / total) + ' %';
    if (phase !== 'ready') return t('braState.' + phase);
    if (data.bra.size) return data.bra.size === 1 ? t('braSingle') : t('braCount').replace('{n}', data.bra.size);
    return t('braState.missing');
  }

  function entry(name, unit, parent) {
    const button = document.createElement('button'), swatch = document.createElement('i');
    const label = document.createElement('span'), value = document.createElement('strong');
    button.type = 'button'; button.dataset.series = name;
    if (name === 'bra') button.disabled = !data.bra.size;
    button.style.setProperty('--series', color(name));
    swatch.setAttribute('aria-hidden', 'true');
    label.textContent = t(labels[name]);
    if (name === 'bra' && levelNote) {
      label.append(' ' + bulletin.massif + ' ', levelNote);
    }
    button.append(swatch, label, value); parent.append(button);
    const total = unit ? null : [...data[name].values()].reduce((a, b) => a + b, 0);
    if (!unit) label.textContent += ' (' + total + ')';
    values.set(name, { button, label, value, unit });
    button.onclick = () => {
      if (hidden.has(name)) hidden.delete(name); else hidden.add(name);
      redraw();
    };
  }

  function buildLegend() {
    values.clear(); legend.replaceChildren(); notes.replaceChildren();
    number = new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    const levels = [...new Set(data.braAltitudes.values())];
    levelNote = levels.some(alt => alt !== sim.p.altitude) ? document.createElement('small') : null;
    fixedLevel = levelNote && levels.length === 1 ? referenceAltitude(levels[0], sim.p.altitude) : '';
    if (levelNote) levelNote.className = 'bra-altitude';
    for (const [id, unit, names] of groups) {
      const group = document.createElement('div');
      group.style.setProperty('--lane', g.lanes[id].height + 'px');
      for (const name of names) {
        if (name === 'flat' && aspect === 0) continue;
        if (name !== 'bra' && data[name] instanceof Map && !data[name].size) continue;
        entry(name, unit, group);
      }
      legend.append(group);
    }
    legend.style.setProperty('--chart-top', g.top + 'px');
    const events = document.createElement('div');
    for (const name of ['here', 'other']) {
      if (data[name].size) entry(name, '', events);
    }
    if (events.childElementCount) notes.append(events);
    const source = document.createElement('span');
    const station = sim.forcing?.meta?.station;
    const details = [t('meteoWater')];
    if (data.obs.size && station) details.push(t('meteoStation') + ' ' + station.nom + ' (' + Math.round(station.alt) + ' m)');
    if (bulletin.massif) details.push([t('meteoBulletin') + ' ' + bulletin.massif, fixedLevel].filter(Boolean).join(' · '));
    if (data.bra.size) details.push(t('braMorning'));
    if (bulletin.failed && bulletin.phase === 'ready') details.push(t('braPartial'));
    source.textContent = details.join(' · '); notes.append(source);
    if (bulletin.failed || bulletin.phase === 'error') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'ghost';
      retry.textContent = t('braRetry');
      retry.onclick = () => $('braLoad').click();
      notes.append(retry);
    }
  }

  function paint() {
    if (!g || !image) return;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0);
    ctx.restore();
    const i = hover ?? current;
    const x = g.x(i);
    line(ctx, g.x(current), g.top - 4, g.x(current), g.bottom, C.cursor + '99');
    if (hover !== null) line(ctx, x, g.top - 4, x, g.bottom, C.cursor, [4, 3]);
    for (const [id, , names] of groups) {
      if (id === 'precip') continue;
      for (const name of names) {
        if (!values.has(name) || hidden.has(name)) continue;
        const v = read(data, name, i);
        if (Number.isFinite(v)) point(ctx, x, g.lanes[id].y(v), name, name === 'bra' ? 5 : 3.8);
      }
    }
    $('meteoMode').textContent = t(hover === null ? 'meteoSelected' : 'meteoPreview');
    $('meteoTime').textContent = fmtDate(sim.metLog[i].t) + t('tzSuffix');
    if (levelNote) {
      const altitude = data.braAltitudes.get(i);
      levelNote.textContent = fixedLevel || (altitude == null ? t('braVariable') : referenceAltitude(altitude, sim.p.altitude));
    }
    for (const [name, { value, unit }] of values) {
      const v = read(data, name, i);
      if (name === 'bra' && (!data.bra.size || (!hidden.has(name) && !Number.isFinite(v)))) value.textContent = bulletinLabel();
      else if (hidden.has(name)) value.textContent = t('meteoMasked');
      else if (!unit) value.textContent = v ? '×' + v : '';
      else value.textContent = Number.isFinite(v) ? number.format(v) + ' ' + unit : '—';
    }
    canvas.setAttribute('aria-valuenow', current);
    if (hover === null) {
      const series = [...values].filter(([name]) => !hidden.has(name))
        .map(([, entry]) => entry.label.textContent + ' ' + entry.value.textContent);
      canvas.setAttribute('aria-valuetext', [$('meteoTime').textContent, ...series].join(', '));
    }
  }

  function redraw() {
    g = layout(canvas.clientWidth || 300, data, sim.metLog.length, hidden);
    image = plot(canvas, g, sim, data, hidden);
    if (!values.size) buildLegend();
    for (const [name, { button }] of values) {
      if (!button.disabled) button.setAttribute('aria-pressed', String(!hidden.has(name)));
    }
    reset.disabled = !hidden.size;
    paint();
  }
  reset.onclick = () => { hidden.clear(); redraw(); };
  function hit(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let distance = 7, index = g.index(x);
    for (const marker of g.markers) {
      const d = Math.hypot(marker.x - x, marker.y - y);
      if (d < distance) { index = marker.i; distance = d; }
    }
    return Math.min(index, sim.metLog.length - 1);
  }
  function preview(i) {
    if (i === hover) return;
    hover = i; paint();
  }
  // Sur les navigateurs qui ne respectent pas entièrement touch-action, garder
  // le glissement à un doigt sur le tracé sans intercepter le zoom à deux doigts.
  canvas.addEventListener('touchmove', event => {
    if (event.cancelable && event.touches.length === 1) event.preventDefault();
  }, { passive: false });
  canvas.onpointermove = event => {
    if (!g || event.isPrimary === false) return;
    const i = hit(event);
    if (drag === event.pointerId) {
      if (i !== current) select(i);
    } else if (event.pointerType !== 'touch') preview(i);
  };
  canvas.onpointerdown = event => {
    if (!g || event.button !== 0 || event.isPrimary === false) return;
    // Éviter le focus natif qui peut recadrer le canevas partiellement visible.
    if (event.pointerType === 'touch') event.preventDefault();
    drag = event.pointerId;
    hover = null;
    canvas.setPointerCapture(event.pointerId);
    select(hit(event));
  };
  canvas.onpointerup = event => {
    if (drag !== event.pointerId) return;
    drag = null; preview(null);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = () => { drag = null; preview(null); };
  canvas.onpointerleave = canvas.onblur = () => preview(null);
  canvas.onkeydown = event => {
    if (!g) return;
    const end = sim.metLog.length - 1, delta = event.shiftKey ? 24 : 1;
    const target = { Home: 0, End: end, ArrowLeft: current - delta, ArrowRight: current + delta,
      ArrowDown: current - delta, ArrowUp: current + delta, PageUp: current + 24, PageDown: current - 24 }[event.key];
    if (target == null) return;
    event.preventDefault(); event.stopPropagation();
    hover = null; select(clamp(target, 0, end));
  };
  return {
    progress(bra) {
      if (bulletin !== bra || !values.has('bra') || (data.bra.size && hidden.has('bra'))) return;
      if (!data.bra.has(hover ?? current)) values.get('bra').value.textContent = bulletinLabel();
    },
    reset() {
      hidden.delete('bra');
      sim = bulletin = data = g = image = hover = drag = null;
      values.clear();
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    },
    update(next, ci, index, bra) {
      if (!next?.metLog.length) return;
      current = index;
      const signature = [next.metLog.length, canvas.clientWidth, window.devicePixelRatio, getLang(), document.documentElement.dataset.theme, bra.phase, bra.snow.length].join('|');
      if (sim === next && ci === aspect && bulletin === bra && signature === key) { paint(); return; }
      sim = next; aspect = ci; bulletin = bra; key = signature; hover = null;
      data = weatherSeries(sim, ci, bulletinPoints(bra.snow, sim.p.altitude, ci ? sim.cols[ci].id : 'FLAT'));
      canvas.setAttribute('aria-valuemin', 0);
      canvas.setAttribute('aria-valuemax', sim.metLog.length - 1);
      values.clear(); redraw();
    },
  };
}
