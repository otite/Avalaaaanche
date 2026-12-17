// Archives Morin et al. 2012 (CC BY 3.0), doi:10.1594/PANGAEA.774246.
// bsdtar lit uniquement les membres demandés sur stdout, sans extraire de chemins.
import { execFileSync } from 'node:child_process';
import { DEFAULT_PARAMS } from '../js/core/constants.js';
import { eSat } from '../js/core/util.js';
import { Simulation } from '../js/terrain/simulation.js';
import { Scores } from '../js/analysis/validation.js';

const [ascii, profiles, from = '1993', to = '2010', modes = 'observed,air,humidity,wetBulb', grids = '60', bonuses = '100'] = process.argv.slice(2);
if (!ascii || !(+from >= 1993 && +to <= 2010 && +from <= +to)) throw Error('node scripts/validate-cdp.js CDP_ascii.zip CDP_profiles.zip 1993 2010');
const read = (file, member) => execFileSync('tar', ['-xOf', file, member], { encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 });
const start = Date.UTC(+from, 7, 1), end = Date.UTC(+to + 1, 7, 1);
function rows(name, callback) {
  const raw = read(ascii, 'CDP_ascii/CDP_' + name + '.dat');
  for (const line of raw.split(/\r?\n/).slice(2)) {
    const [stamp, ...rest] = line.split(',');
    const t = Date.parse(stamp.replace(' ', 'T') + 'Z');
    if (t >= start && t < end) callback(t, rest.map(x => x.trim() && +x > -900 ? +x : null));
  }
}
const observations = new Map(), pits = new Map(), seasons = new Map();
rows('hor_eval', (t, [hs, , , , , runoff, albedo, ts]) => observations.set(t, {
  HSobs: hs == null ? null : hs / 100, runoff, albedo, TSS: ts == null || !(hs > 0) ? null : ts - 273.15
}));
rows('daily_eval', (t, [, , , , SWE]) => {
  if (observations.has(t)) observations.get(t).SWE = SWE;
});
// Lecture limitée au schéma CAAML V5 de cette archive (cm depuis la surface).
if (profiles && profiles !== '-') {
  const xml = read(profiles, 'CDP_profiles/');
  const val = (s, tag) => s?.match(new RegExp('<' + tag + '[^>]*>([^<]+)</' + tag + '>'))?.[1];
  for (const doc of xml.split('</SnowProfile>')) {
    const t = Date.parse(val(doc, 'timePosition')?.replace(' ', 'T'));
    if (!(t >= start && t < end)) continue;
    const strat = doc.match(/<stratProfile[^>]*>([\s\S]*?)<\/stratProfile>/)?.[1];
    if (!strat) continue;
    const layers = [...strat.matchAll(/<Layer>(.*?)<\/Layer>/gs)].map(([, s]) => ({
      z: +val(s, 'depthTop'), h: +val(s, 'thickness'), grain: val(s, 'grainFormPrimary'), rho: +val(s, 'density')
    })).filter(l => l.grain && l.h > 0);
    const temperatures = [...doc.matchAll(/<Obs>(.*?)<\/Obs>/gs)].map(([, s]) => ({ z: +val(s, 'depth'), T: +val(s, 'snowTemp') }));
    if (layers.length) pits.set(t, { layers, temperatures });
  }
}
rows('met_insitu', (t, [K, q, VW, rain, snow, ILWR, dir, DIF, P, flag]) => {
  if (![K, q, VW, rain, snow, ILWR, dir, DIF, P].every(Number.isFinite)) throw Error('Donnée manquante ' + t);
  const TA = K - 273.15, RH = Math.min(100, 100 * q * P / ((0.622 + 0.378 * q) * eSat(TA, false)));
  const year = new Date(t).getUTCFullYear() - Number(new Date(t).getUTCMonth() < 7);
  if (!seasons.has(year)) seasons.set(year, []);
  seasons.get(year).push({ t, TA, RH, VW, P, ILWR, DIF, ISWR: dir + DIF, PSUM: (rain + snow) * 3600,
    solidFraction: snow + rain ? snow / (snow + rain) : 0, flag });
});
for (const [year, records] of seasons) {
  if (records.length !== (Date.UTC(year + 1, 7, 1) - Date.UTC(year, 7, 1)) / 3600000 ||
      records.some((r, i) => r.t !== Date.UTC(year, 7, 1, i))) throw Error('Chronologie ' + year);
  for (const phaseLaw of modes.split(',')) for (const maxLayers of grids.split(',').map(Number)) for (const wetSnowBonus of bonuses.split(',').map(Number)) {
    if (!['air','wetBulb','observed','humidity'].includes(phaseLaw) || !(maxLayers >= 10) || !(wetSnowBonus >= 0 && wetSnowBonus <= 300)) throw Error('Options');
    const p = { ...DEFAULT_PARAMS, phaseLaw, wetSnowBonus, maxLayers, latitude: 45.3, longitude: 5.77, altitude: 1325, windTransport: false };
    const sim = new Simulation({ records: phaseLaw === 'observed' ? records : records.map(r => ({ ...r, solidFraction: undefined })) }, p, { flatOnly: true });
    const scores = new Scores();
    let profilesUsed = 0, melt, observedMelt, peakLayers = 0;
    for (let i = 0; i < records.length; i++) {
      sim.run(1);
      const s = sim.snaps[0].pop(), obs = observations.get(s.t);
      if (![s.SWE, s.HS, s.Ts].every(Number.isFinite)) throw Error('Simulation ' + s.t);
      if (obs) scores.hour(s, obs, i + 1);
      if (pits.has(s.t)) { scores.pit(s, pits.get(s.t)); profilesUsed++; }
      if (records[i].PSUM > 0) scores.add('snow_mm', sim.metLog[i].snow, records[i].solidFraction * records[i].PSUM);
      if (obs?.HSobs != null && s.t >= Date.UTC(year + 1, 2, 1)) {
        if (s.HS >= 0.02) melt = s.t;
        if (obs.HSobs >= 0.02) observedMelt = s.t;
      }
      peakLayers = Math.max(peakLayers, s.n);
    }
    console.log(JSON.stringify({ year, phaseLaw, wetSnowBonus, maxLayers, peakLayers, profilesUsed,
      lastSnowErrorDays: melt && observedMelt ? (melt - observedMelt) / 86400000 : null,
      metrics: scores.report(), events: scores.events }));
  }
}
