import { parseStamp } from '../core/util.js';
import { decodeSnapshot } from '../terrain/simulation.js';
import { GRAIN_BY_CODE } from '../core/constants.js';
import { isWindSlab } from '../physics/layer.js';

// Appariement aux horodatages exacts. Aucune valeur simulée ne comble une observation absente.
export class Scores {
  constructor() { this.values = {}; this.events = {}; }
  add(name, model, observation) {
    if (!Number.isFinite(observation) || !Number.isFinite(model)) return;
    const s = this.values[name] ??= { n: 0, sum: 0, abs: 0, sq: 0 };
    const error = model - observation;
    s.n++; s.sum += error; s.abs += Math.abs(error); s.sq += error ** 2;
  }
  detect(name, model, observed) {
    const s = this.events[name] ??= { hit: 0, missed: 0, falseAlarm: 0, absent: 0 };
    s[observed ? model ? 'hit' : 'missed' : model ? 'falseAlarm' : 'absent']++;
  }
  report() {
    return Object.fromEntries(Object.entries(this.values).map(([k, s]) => [k, {
      n: s.n, bias: s.sum / s.n, mae: s.abs / s.n, rmse: Math.sqrt(s.sq / s.n)
    }]));
  }
  hour(s, obs, count) {
    this.add('HS_cm', s.HS * 100, obs.HSobs == null ? null : obs.HSobs * 100);
    this.add('SWE_mm', s.SWE, obs.SWE);
    this.add('Ts_C', s.Ts, obs.TSS);
    this.add('runoff_mm', s.drainage, obs.runoff);
    this.add('albedo', s.eb.albedo, obs.albedo);
    for (const n of [1, 3, 6, 24, 72]) {
      if (count >= n) this.add('HN' + n + '_cm', s['fall' + n] * 100, obs['HN' + n]);
    }
    if (obs.depthFC != null) {
      const fc = decodeSnapshot(s).reverse().find(l => l.type === 3);
      this.detect('FC',!!fc,obs.depthFC >= 0);
      if (fc && obs.depthFC >= 0) this.add('FC_cm',100*(s.HS - fc.z1),obs.depthFC);
    }
    if (obs.ESNEIGE != null) {
      const top = decodeSnapshot(s).at(-1);
      this.detect('SH', top?.type === 5, obs.ESNEIGE === 1);
      this.detect('crust', top?.type === 8, [7, 8].includes(obs.ESNEIGE));
      this.detect('wind', isWindSlab(top?.windFraction ?? 0), [3, 4].includes(obs.ESNEIGE));
    }
  }
  pit(s, pit) {
    const layers = decodeSnapshot(s).reverse().map(l => ({ ...l, depth: 100 * (s.HS - l.z1), grain: GRAIN_BY_CODE[l.type] }));
    const at = z => layers.find(l => z >= l.depth - 0.001 && z <= l.depth + 100 * l.h + 0.001);
    for (const o of pit.temperatures) this.add('profile_C', at(o.z)?.T, o.T);
    for (const o of pit.layers) {
      const l = at(o.z + o.h / 2);
      if (l) this.add('density_kg_m3', l.rho + l.lwc * 1000, o.rho);
    }
    for (const type of ['SH', 'FC', 'DH', 'MFcr', 'IF']) {
      const model = layers.find(l => l.grain === type);
      const obs = pit.layers.find(l => l.grain === type);
      this.detect(type, !!model, !!obs);
      if (model && obs) this.add(type + '_cm', model.depth, obs.z);
    }
  }
}

export function compareStation(sim, observations, ci = 0) {
  const scores = new Scores();
  const byTime = new Map(observations.map(r => [r.t, r]));
  sim.snaps[ci].forEach((s, i) => {
    const obs = byTime.get(s.t);
    if (!obs) return;
    scores.hour(s, obs, i + 1);
    if (Number.isFinite(obs.windRef)) scores.add('wind_ms',sim.metLog[i].VWt,obs.windRef);
    if ((obs.drift === 0 || obs.drift === 1) && sim.snaps.length > 1) {
      const slopes = sim.snaps.slice(1).map(a => a[i]);
      const snow = sim.snaps[0][i].snowfall;
      scores.detect('BSO',slopes.some(r => r.windOut > 0 || r.snowfall > snow + 1e-6),obs.drift === 1);
      const peak = Math.max(...slopes.map(r => r.windIn + Math.max(0, r.snowfall - snow)));
      scores.detect('BSO ≥ 0.1 kg/m²/h',peak >= 0.1,obs.drift === 1);
    }
    if (i >= 23 && Number.isFinite(obs.runoff24)) {
      const out = sim.snaps[ci].slice(i-23,i+1).reduce((a,r) => a+r.drainage,0);
      scores.add('runoff24_mm',out,obs.runoff24);
    }
  });
  return { metrics: scores.report(), events: scores.events };
}
// Série indépendante, sans interpolation ni propagation d'observations manquantes.
// Préfiltrer sur un unique massif, une altitude, une pente et une exposition.
export function parseReference(csv) {
  const lines = csv.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
  const sep = lines[0]?.includes(';') ? ';' : ',';
  const fields = lines.shift()?.split(sep).map(k => k.trim().toLowerCase()) ?? [];
  const columns = { hs_m:'HSobs', swe_mm:'SWE', tss_c:'TSS', hn1_cm:'HN1', hn3_cm:'HN3', hn6_cm:'HN6',
    hn24_cm:'HN24', hn72_cm:'HN72', runoff_mm:'runoff', runoff24_mm:'runoff24', albedo:'albedo',
    esneige:'ESNEIGE', fc_cm:'depthFC', wind_ms:'windRef', bso:'drift' };
  const time = fields.indexOf('time'), times = new Set();
  if (time < 0 || !fields.some(k => Object.hasOwn(columns,k))) throw Error('CSV · time,HS_m,SWE_mm,TSS_C');
  return lines.map(line => {
    const cells = line.split(sep);
    const t = parseStamp(cells[time]);
    if (!Number.isFinite(t) || times.has(t)) throw Error('UTC · ' + cells[time]);
    times.add(t);
    const record = {t};
    fields.forEach((name,i) => {
      if (!Object.hasOwn(columns,name) || !cells[i]?.trim()) return;
      const value = Number(cells[i].replace(',','.'));
      if (Number.isFinite(value) && value > -998) record[columns[name]] = value;
    });
    return record;
  });
}
