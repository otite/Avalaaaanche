import { clamp, displayOffset, fmtDay, HOUR } from '../core/util.js';

// Repère horaire commun aux tracés, au pointeur et au curseur de la simulation.
export function timeScale(left, right, count) {
  const width = right - left;
  return {
    x: i => count === 1 ? left + width / 2 : left + width * i / (count - 1),
    index: x => clamp(Math.round((x - left) * (count - 1) / width), 0, count - 1),
  };
}

export function weatherTicks(start, count, width) {
  const minimum = (count - 1) * 62 / width;
  const step = [1, 2, 3, 6, 12, 24, 48, 72, 120, 168, 336, 672].find(n => n >= minimum)
    ?? Math.ceil(minimum / 24) * 24;
  const ticks = [];
  // Aligner chaque jour sur minuit local, même lors d’un changement d’heure.
  const origin = Math.floor((start + displayOffset(start)) / (24 * HOUR));
  for (let i = 0; i < count;) {
    const time = start + i * HOUR;
    const localHour = (time + displayOffset(time)) / HOUR;
    const hour = ((localHour % 24) + 24) % 24;
    const interval = Math.min(step, 24);
    if (hour % interval === 0 && (step < 24 || (Math.floor(localHour / 24) - origin) % (step / 24) === 0)) {
      const label = step < 24 && hour ? String(hour).padStart(2, '0') + ':00' : fmtDay(time);
      if (!ticks.length || (label !== ticks.at(-1).label && (i - ticks.at(-1).i) * width / (count - 1) >= 52)) {
        ticks.push({ i, label });
      }
    }
    // Recalculer le décalage à chaque graduation potentielle (heure d’été/hiver).
    const next = Math.ceil(interval - hour % interval);
    i += next > 1 ? next - 1 : 1;
  }
  if (!ticks.length) ticks.push({ i: 0, label: fmtDay(start) });
  return ticks;
}

// Les observations et le BERA ne sont pas interpolés entre leurs heures de mesure.
export function weatherSeries(sim, ci, bulletin) {
  const count = sim.metLog.length;
  const index = t => Math.round((t - sim.t0) / HOUR);
  const braAltitudes = new Map();
  function observations(rows, altitudes) {
    const points = new Map();
    for (const row of rows) {
      const i = index(row.t);
      if (!Number.isFinite(i) || i < 0 || i >= count || !Number.isFinite(row.HS)) continue;
      points.set(i, 100 * row.HS);
      if (Number.isFinite(row.altitude)) altitudes?.set(i, row.altitude);
    }
    return points;
  }
  const here = new Map(), other = new Map();
  for (const event of sim.events) {
    const i = index(event.t);
    if (i < 0 || i >= count) continue;
    const bucket = event.aspect === sim.cols[ci].id ? here : other;
    bucket.set(i, (bucket.get(i) || 0) + 1);
  }
  const m = sim.metLog;
  return {
    hs: i => sim.snaps[ci][i].HS * 100,
    flat: i => sim.snaps[0][i].HS * 100,
    temp: i => m[i].TA, wind: i => m[i].VW,
    snow: i => m[i].snow, rain: i => Math.max(0, m[i].PSUM - m[i].snow),
    obs: observations(sim.forcing?.obsHS || []), bra: observations(bulletin || [], braAltitudes), braAltitudes,
    here, other,
  };
}

// Bornes arrondies, y compris pour un manteau absent ou une journée sans précipitations.
export function weatherDomains(series, count, hidden) {
  let depth = 1, cold = -1, warm = 1, water = 1, speed = 1;
  for (let i = 0; i < count; i++) {
    if (!hidden.has('hs')) depth = Math.max(depth, series.hs(i));
    if (!hidden.has('flat')) depth = Math.max(depth, series.flat(i));
    cold = Math.min(cold, series.temp(i));
    warm = Math.max(warm, series.temp(i));
    const rain = hidden.has('rain') ? 0 : series.rain(i);
    water = Math.max(water, rain + (hidden.has('snow') ? 0 : series.snow(i)));
    speed = Math.max(speed, series.wind(i));
  }
  for (const key of ['obs', 'bra']) {
    if (!hidden.has(key)) for (const v of series[key].values()) depth = Math.max(depth, v);
  }
  const round = (n, step) => Math.ceil(n / step) * step;
  return {
    depth: [0, round(depth, depth > 100 ? 40 : depth > 20 ? 10 : 4)],
    temperature: [-round(-cold, 5), round(warm, 5)],
    precip: [0, round(water, water > 5 ? 2 : 1)],
    wind: [0, round(speed, speed > 5 ? 5 : 2)],
  };
}
