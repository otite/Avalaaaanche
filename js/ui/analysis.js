import { t } from './i18n.js';
import { exposure } from '../physics/wind.js';
import { fmtDate } from '../core/util.js';
import { GRAIN_BY_CODE } from '../core/constants.js';
import { decodeSnapshot } from '../terrain/simulation.js';
import { sensitivity, indicators } from '../analysis/ensemble.js';
import { stationComparison } from '../analysis/station.js';
import { compareStation, parseReference } from '../analysis/validation.js';

const el = id => document.getElementById(id);
const fmt = x => Number.isFinite(x) ? x.toFixed(2) : '—';
const jobs = {};
let current, position, referenceAspect;

function note(box, text) {
  const p = document.createElement('p');
  p.className = 'help'; p.textContent = text; box.append(p);
}
function windReport(box, s, m, az, hours, sim) {
  const section = document.createElement('section');
  section.className = 'wind-report';
  const heading = document.createElement('strong');
  const facing = exposure(az, m.DWt);
  const side = facing > .3 ? 'windward' : facing < -.3 ? 'lee' : 'cross';
  heading.textContent = t('windTransport') + ' · ' + t('windSignal.' + side);
  const list = document.createElement('dl');
  const add = (label, value) => {
    const term = document.createElement('dt'), data = document.createElement('dd');
    term.textContent = label;
    data.textContent = value;
    list.append(term, data);
  };
  const speed = v => (3.6 * v).toFixed(1) + ' km/h';
  const mass = v => fmt(v) + ' kg/m²';
  add(t('windSignal.total') + ' · ' + hours + ' h', mass(s.wind24));
  add(t('windSignal.redeposited'), mass(s.windIn24));
  add(t('windSignal.duringFall'), mass(s.windSnow24));
  if (sim.relief) add(t('windSignal.lateral') + ' · ' + hours + ' h', mass(s.windCross24));
  add(t('windSignal.stock'), mass(s.windStock));
  add(t('windSignal.transportSpeed'), speed(m.VWt));
  if (m.terrainFactor != null) {
    const pct = Math.round((m.terrainFactor - 1) * 100);
    add(t('windSignal.speedChange'), (pct > 0 ? '+' : '') + pct + ' %');
  }
  if (s.windThreshold != null) add(t('windSignal.erosionThreshold'), speed(s.windThreshold));
  if (m.VWmax != null) add(t('windSignal.gust'), speed(m.VWmax));
  section.append(heading, list);
  if (sim.p.terrainWind) note(section, t('windSignal.' + (sim.relief ? 'terrainNote' : 'noRelief')));
  if (s.gustOnly) note(section, t('windSignal.gustOnly'));
  box.append(section);
}
function table(box, header, rows) {
  const table = document.createElement('table');
  for (const [i, values] of [header, ...rows].entries()) {
    const row = table.insertRow();
    for (const value of values) {
      const cell = document.createElement(i ? 'td' : 'th');
      cell.textContent = value; row.append(cell);
    }
  }
  box.append(table);
}
function clear(key) {
  jobs[key]?.abort();
  delete jobs[key];
  el(key + 'Result').replaceChildren();
}
export function renderAnalysis(sim, ci, idx, visible = true) {
  if (sim !== current) { clear('station'); current = sim; position = null; }
  el('referenceFile').disabled = !sim?.done;
  if (referenceAspect !== ci || position == null) {
    el('refResult').replaceChildren(); el('referenceFile').value = ''; referenceAspect = ci;
  }
  const pos = ci + '/' + idx;
  if (pos !== position) { clear('ensemble'); position = pos; }
  if (!visible) return;
  const s = sim?.snaps[ci][idx], r = sim?.recs[idx];
  for (const key of ['ensemble','station']) {
    const b = el(key + 'Btn');
    b.disabled = !sim?.done;
    b.textContent = t(jobs[key] ? 'cancelAction' : key + 'Btn');
  }
  const box = el('loads'), candidates = el('interfaces');
  box.replaceChildren(); candidates.replaceChildren();
  if (!s) { note(box,t('noData')); return; }
  table(box, [t('timestamp'),t('fall'),t('input'),t('net')], [6,12,24,72].map(n =>
    [n + ' h' + (idx + 1 < n ? '*' : ''), fmt(100 * s['fall' + n]), fmt(s['load' + n]), fmt(s['net' + n])]));
  if (idx < 71) note(box, '* ' + t('partial'));
  if (sim.p.windTransport && ci) windReport(box, s, sim.metLog[idx], sim.cols[ci].az, Math.min(24, idx + 1), sim);
  note(box, t('reportHour') + ' · ΔHS ' + fmt(s.deltaHS * 100) + ' cm · ' + t('compaction') + ' ' + fmt(s.settled * 100) + ' cm');
  note(box, [[t('windDeposit'),s.windIn],[t('windSnow'),s.windSnow],[t('erosion'),s.windOut],[t('meltLabel'),s.eb.melt],['Sublimation',s.subl],[t('drain'),s.drainage]]
    .map(([k,v]) => k + ' ' + fmt(v)).join(' · ') + ' kg/m²');
  const layers = decodeSnapshot(s);
  note(candidates, fmtDate(s.t) + ' · ' + sim.cols[ci].id + ' · ' + sim.p.phaseLaw + ' · ' + layers.length + '/' + sim.p.maxLayers);
  if (!s.sum.interfaces?.length) note(candidates, t('noLayers'));
  else {
    table(candidates, ['', 'cm','SK','rc (cm)', t('mass'),t('ageHours'),t('cycle')], s.sum.interfaces.map(({ j, mass }) => {
      const l = layers[j];
      return [t('grains.' + GRAIN_BY_CODE[l.type] + '.n'), fmt(100 * (s.HS - l.z1)),fmt(l.SK),fmt(l.rc * 100),fmt(mass),Math.round(l.age),l.cycles];
    }));
    for (const { id, j } of s.sum.interfaces) note(candidates, GRAIN_BY_CODE[layers[j].type] + ' · ' + id);
  }
  const origin = Object.entries(r.provenance ?? {}).map(([key,v]) => key + ' ' + v);
  note(candidates, [t('sources'), sim.forcing.meta?.source, ...origin, r.lapseRate > 0 && t('inversion'),
    r.interpolated && t('interpolation')].filter(Boolean).join(' · '));
  const missing = ['RH','VW','DW','PSUM'].filter(k => r[k] == null);
  if (missing.length) note(candidates,t('defaults') + ' · ' + missing.join(', '));
  if (r.quality && Object.keys(r.quality).length) note(candidates, Object.entries(r.quality).map(([k,q]) => 'Q' + k + ' ' + q).join(' · '));
}

function showComparison(box, reports) {
  for (const [key, report] of Object.entries(reports)) {
    const rows = Object.entries(report.metrics).map(([k,v]) => [k,v.n,fmt(v.bias),fmt(v.mae),fmt(v.rmse)]);
    note(box,t(key));
    if (rows.length) table(box, [t('variable'),'n',t('bias'),'MAE','RMSE'],rows);
    if (Object.keys(report.events).length) table(box, ['', t('hits'),t('misses'),t('alarms')],
      Object.entries(report.events).map(([k,v]) => [k,v.hit,v.missed,v.falseAlarm]));
    else if (!rows.length) note(box,t('noMatch'));
  }
}

export function bindAnalysis(state) {
  el('referenceFile').onchange = async e => {
    const { sim,ci } = state;
    const file = e.target.files[0], box = el('refResult');
    if (!file || !sim?.done) return;
    try {
      const rows = parseReference(await file.text());
      if (state.sim !== sim || state.ci !== ci || e.target.files[0] !== file) return;
      box.replaceChildren();
      note(box, file.name + ' · ' + sim.cols[ci].id + ' · ' + sim.p.altitude + ' m');
      showComparison(box, { external: compareStation(sim,rows,ci) });
    } catch (error) { box.textContent = t('loadErr') + ' · ' + error.message; }
  };
  for (const key of ['ensemble','station']) el(key + 'Btn').onclick = async () => {
    const { sim, ci, idx } = state;
    if (jobs[key]) { clear(key); renderAnalysis(sim,ci,idx); return; }
    const job = jobs[key] = new AbortController();
    const box = el(key + 'Result');
    if (!sim?.done) { clear(key); return; }
    renderAnalysis(sim,ci,idx);
    box.textContent = '…';
    try {
      if (key === 'station') {
        const st = sim.forcing.meta?.station;
        const obs = sim.forcing.observations ?? sim.recs.map(r => ({ ...r, HSobs: r.HS }));
        if (!st && !obs.some(r => ['HSobs','TSS','SWE','runoff','HN1','HN3','HN6','HN24','HN72','drift','windRef','depthFC','albedo','ESNEIGE'].some(k => r[k]!=null))) {
          box.textContent = t('obsEmpty'); return;
        }
        const reports = st ? await stationComparison(sim,job.signal) : { model: compareStation(sim,obs) };
        if (job.signal.aborted) return;
        box.replaceChildren();
        if (st) note(box,st.nom + ' · ' + st.alt + ' m');
        if (obs[0]?.HSobs > 0) note(box,t('coldWarning'));
        showComparison(box,reports);
      } else {
        const variants = await sensitivity(sim,ci,idx,job.signal,(n,total) => { if (!job.signal.aborted) box.textContent = n + ' / ' + total; });
        if (job.signal.aborted) return;
        const ref = indicators(sim.snaps[ci][idx]);
        ref.onset = sim.snaps[ci].slice(0,idx+1).find(s => s.sum.lwcSurf >= 2/3)?.t;
        box.replaceChildren();
        table(box,[t('variable'),t('central'),t('range'),'n'],Object.entries({ HS:'HS (cm)', SWE:'SWE (mm)', depthSH:t('depthSH'),drift:t('drift'),SK:'SK',onset:t('firstWet') }).map(([name,label]) => {
          const values = variants.map(v => v[name]).filter(Number.isFinite);
          const show = x => name === 'onset' && Number.isFinite(x) ? fmtDate(x) : fmt(x);
          return [label, show(ref[name]), values.length ? show(Math.min(...values)) + ' – ' + show(Math.max(...values)) : '—',values.length];
        }));
      }
    } catch (e) { if (!job.signal.aborted) box.textContent = t('loadErr') + ' · ' + e.message; }
    finally {
      if (jobs[key] === job) { delete jobs[key]; renderAnalysis(state.sim,state.ci,state.idx); }
    }
  };
}
