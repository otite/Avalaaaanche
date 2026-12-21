// Comparaison appariée, sans appel réseau. Protocole et sources dans docs/VENT-RELIEF.md.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DEFAULT_PARAMS } from '../js/core/constants.js';
import { HOUR } from '../js/core/util.js';
import { parseMFHourly, stationRecords, haversine } from '../js/forcing/meteofrance.js';
import { parseFreeWind } from '../js/forcing/importers.js';
import { Layer } from '../js/physics/layer.js';
import { ridgeSpeedFactor, validWindRelief } from '../js/terrain/windRelief.js';
import { Simulation } from '../js/terrain/simulation.js';

const profiles = JSON.parse(readFileSync(new URL('../docs/relief-nivose.json', import.meta.url)));
const root = process.env.MF_DIR || 'data/mf';
const read = (...path) => gunzipSync(readFileSync(join(root, ...path))).toString();
const stations = ['04', '05', '06', '38', '73', '74'].flatMap(dep =>
  JSON.parse(read(dep, 'index.json.gz')).stations);
const sites = profiles.map(horizon => {
  const s = stations.find(s => s.id === horizon.id);
  if (!s || s.lat !== horizon.lat || s.lon !== horizon.lon || !validWindRelief(horizon.windRelief))
    throw Error('Station ou relief incompatible ' + horizon.id);
  return { ...s, horizon };
});
const distance = (a, b) => haversine(a.lat, a.lon, b.lat, b.lon);
const nearest = (site, list, km) => list.filter(s => s.id !== site.id && distance(s, site) <= km)
  .sort((a, b) => distance(a, site) - distance(b, site) || a.id.localeCompare(b.id));
const months = year => ['01', '02', '03'].map(m => year + m);
function observations(s, year) {
  const rows = months(year).flatMap(m => {
    if (!s.months[m]) return [];
    const csv = read(s.id.slice(0, 2), s.id, m + '.' + s.months[m].hash + '.csv.gz');
    return parseMFHourly(csv, year + '-01-01', year + '-03-31');
  });
  return new Map(stationRecords(rows, s.id).map(r => [r.t, r]));
}

// Test du multiplicateur seul. Les trois autres stations ne sont pas un
// substitut aux niveaux 850/700 hPa pour une utilisation opérationnelle.
const windOK = r => Number.isFinite(r?.VW) && Number.isFinite(r.DW);
function proxyWind(site, obs, scores) {
  const peers = nearest(site, sites, 80).slice(0, 3);
  if (peers.length < 3) return;
  for (const [t, r] of obs.get(site.id)) {
    const winds = peers.map(s => obs.get(s.id).get(t));
    if (!windOK(r) || !winds.every(windOK)) continue;
    const sum = f => winds.reduce((a, w) => a + w.VW * f(w.DW * Math.PI / 180), 0);
    const x = sum(Math.sin), y = sum(Math.cos);
    if (Math.hypot(x, y) < 1e-6) continue;
    const base = sum(() => 1) / winds.length;
    const factor = ridgeSpeedFactor(site.horizon.windRelief, Math.atan2(x, y) * 180 / Math.PI);
    scores.add(r.VW, base, base * factor);
  }
}

// Contrôle direct séparé, uniquement si les archives de niveaux sont présentes.
function pressureWind(site, year, obs, scores) {
  if (!process.env.OM_DIR) return;
  const file = join(process.env.OM_DIR, [site.lat, site.lon, year + '-01-01', year + '-03-31'].join('-') + '.json');
  if (!existsSync(file)) return;
  const data = JSON.parse(readFileSync(file));
  if (data.hourly_units.wind_speed_850hPa !== 'm/s' || data.hourly_units.wind_speed_700hPa !== 'm/s' ||
      data.utc_offset_seconds !== 0) throw Error('Unités ou fuseau incompatible ' + file);
  const make = terrainWind => new Simulation({ records: [{ t: 0 }] }, { ...DEFAULT_PARAMS, terrainWind,
    horizon: site.horizon, altitude: site.alt, latitude: site.lat, longitude: site.lon });
  const base = make(false), relief = make(true);
  for (const [t, PL] of parseFreeWind(data.hourly)) {
    const observed = obs.get(t)?.VW, test = relief.transportWind({ PL });
    if (Number.isFinite(observed) && test.terrainFactor != null)
      scores.add(observed, base.transportWind({ PL }).VWt, test.VWt);
  }
}

// Une journée UTC au maximum par bloc de sept jours, choisie uniquement
// sur le vent et la disponibilité des entrées et des deux mesures de hauteur.
function episodes(site, year, obs, rain) {
  const selected = new Map();
  const start = Date.UTC(year, 0, 1);
  for (let day = 1; start + day * 24 * HOUR < Date.UTC(year, 3, 1); day++) {
    const t = start + day * 24 * HOUR;
    const h = obs.get(t - HOUR)?.HSobs, end = obs.get(t + 23 * HOUR)?.HSobs;
    if (!(h > 0) || !Number.isFinite(end) || end < 0) continue;
    const records = Array.from({ length: 24 }, (_, i) => {
      const time = t + i * HOUR, r = obs.get(time);
      return { t: time, TA: r?.TA, RH: r?.RH, VW: r?.VW, DW: r?.DW, PSUM: rain.get(time)?.PSUM };
    });
    if (!records.every(r => Object.values(r).every(Number.isFinite))) continue;
    const peak = Math.max(...records.map(r => r.VW)), block = Math.floor((day - 1) / 7);
    if (peak >= 7 && peak > (selected.get(block)?.peak ?? 0))
      selected.set(block, { records, peak, h, observed: 100 * (end - h) });
  }
  return selected.values();
}

function delta(site, { records, h }, terrainWind) {
  const { horizon, alt, lat, lon } = site;
  const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, terrainWind, horizon,
    altitude: alt, latitude: lat, longitude: lon, slope: horizon.plane.slope, naturalRelease: false });
  for (const c of sim.cols) c.layers.push(new Layer({ h, M: 300 * h, T: -3, d: 0, s: 0.8,
    type: 'RG', age: 120, born: records[0].t - 120 * HOUR }));
  sim.run(24);
  const ci = 1 + Math.round(horizon.plane.aspect / 45) % 8;
  return 100 * (sim.snaps[ci].at(-1).HS - h);
}

function metric() {
  let n = 0, before = 0, after = 0, changed = 0;
  return {
    add(obs, a, b) {
      if (![obs, a, b].every(Number.isFinite)) throw Error('Valeur non finie');
      n++; before += Math.abs(obs - a); after += Math.abs(obs - b);
      if (Math.abs(a - b) >= 0.01) changed++;
    },
    report() {
      return [n, ...(n ? [before, after].map(v => (v / n).toFixed(4)) : ['', '']), changed];
    },
  };
}
const pairs = (local, global) => ({ add: (...v) => { local.add(...v); global.add(...v); } });
const rows = ['year,site,name,gauge,km,proxy_hours,mae_proxy_ms,mae_proxy_relief_ms,changed_proxy,days,mae_base_cm,mae_relief_cm,changed_snow,pressure_hours,mae_ridge_ms,mae_ridge_relief_ms,changed_ridge'];
const details = ['site,date,gauge,peak_ms,observed_cm,base_cm,relief_cm'];
for (const year of [2025, 2026]) {
  const obs = new Map(sites.map(s => [s.id, observations(s, year)]));
  const winds = metric(), snow = metric(), ridge = metric();
  for (const site of sites) {
    const w = metric(), d = metric(), pl = metric();
    proxyWind(site, obs, pairs(w, winds));
    pressureWind(site, year, obs.get(site.id), pairs(pl, ridge));
    const gauge = nearest(site, stations, 30).find(s => {
      const counts = months(year).map(m => s.months[m]?.counts.RR1 ?? '').join('');
      return [...counts].reduce((n, c) => n + parseInt(c, 36), 0) >= 0.95 * 90 * 24;
    });
    if (gauge) {
      if (!obs.has(gauge.id)) obs.set(gauge.id, observations(gauge, year));
      for (const e of episodes(site, year, obs.get(site.id), obs.get(gauge.id))) {
        const a = delta(site, e, false), b = delta(site, e, true);
        pairs(d, snow).add(e.observed, a, b);
        details.push([site.id, new Date(e.records[0].t).toISOString().slice(0, 10), gauge.id, e.peak,
          ...[e.observed, a, b].map(v => v.toFixed(4))].join(','));
      }
    }
    rows.push([year, site.id, site.nom, gauge?.id, gauge && distance(site, gauge).toFixed(1), ...w.report(), ...d.report(), ...pl.report()].join(','));
  }
  if (!winds.report()[0] || !snow.report()[0]) throw Error('Archives horaires manquantes pour ' + year);
  rows.push([year, 'TOTAL', '', '', '', ...winds.report(), ...snow.report(), ...ridge.report()].join(','));
}
console.log(rows.join('\n'));
if (process.argv[2]) writeFileSync(process.argv[2], details.join('\n') + '\n');
