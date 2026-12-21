// CRYOBSCLIM.CLB.BSO / SAFRAN / COL, horodatage UTC, 16 hivers.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DEFAULT_PARAMS } from '../js/core/constants.js';
import { eSat, pressureAt } from '../js/core/util.js';
import { Simulation } from '../js/terrain/simulation.js';
import { Scores } from '../js/analysis/validation.js';
import { exposure } from '../js/physics/wind.js';

const [bso, safran, col, start = '2000', end = '2015', era5] = process.argv.slice(2);
if (!col) throw Error('node scripts/validate-clb.js BSO.zip SAFRAN.zip COL.zip [2000 2015 precipitation-era5.json]');
function rows(file, field, fn) {
  const csv = execFileSync('tar', ['-xOf',file,'CRYOBSCLIM.CLB.' + field + '.csv'], { encoding:'utf8', maxBuffer:64*1024**2 });
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [stamp, ...values] = line.split(';');
    const t = Date.parse(stamp.replace(/^(\d+)\/(\d+)\/(\d+)/, '$3-$2-$1').replace(' ', 'T') + 'Z');
    if (!Number.isFinite(t)) throw Error(stamp);
    fn(t, values.map(x => x ? Number(x) : NaN));
  }
}
const events = new Map(), winds = new Map(), seasons = new Map();
rows(bso, 'BSO', (t, [event]) => { if ([0,1,2].includes(event)) events.set(t,event > 0); });
rows(col, 'COL', (t,[dir,speed,,,flux]) => {
  const h = Math.floor(t/3600000)*3600000;
  if (!events.has(h) || !Number.isFinite(speed) || !Number.isFinite(dir)) return;
  if (!winds.has(h)) winds.set(h, []);
  winds.get(h).push({ dir, speed, flux });
});
const p = { ...DEFAULT_PARAMS, latitude:45.13, longitude:6.12, altitude:2720, ridgeWind:false, naturalRelease:false };
const P = pressureAt(p.altitude);
const precipitation = new Map();
if (era5) {
  const { hourly } = JSON.parse(readFileSync(era5, 'utf8'));
  hourly.time.forEach((stamp, i) => precipitation.set(Date.parse(stamp + 'Z'), hourly.precipitation[i]));
}
rows(safran, 'SAFRAN',(t,[K,q,ILWR,dir,DIF,CC,rain,snow,VW,DW]) => {
  const date = new Date(t), m = date.getUTCMonth();
  const year = date.getUTCFullYear() - Number(m < 7);
  if (year < +start || year > +end || (m > 2 && m < 7)) return;
  if (!seasons.has(year)) seasons.set(year,[]);
  const TA = K - 273.15, RH = Math.min(100, 100*q*P / ((0.622 + 0.378*q)*eSat(TA,false)));
  // ERA5 rapporte l'heure écoulée. On affecte le cumul à l'heure qui commence à t.
  const PSUM = era5 ? precipitation.get(t + 3600000) : 3600*(rain+snow);
  if (era5 && t === Date.UTC(+end + 1, 2, 31, 23) && PSUM == null) return;
  if (!Number.isFinite(PSUM)) throw Error('Précipitations absentes ' + new Date(t).toISOString());
  seasons.get(year).push({ t, TA, RH, VW, DW, ILWR, DIF, ISWR:dir + DIF, CC, P, PSUM,
    solidFraction: era5 ? undefined : rain + snow ? snow/(rain+snow) : 0 });
});
for (const [year, records] of seasons) {
  const usable = records.some(r => r.PSUM > 0);
  const sim = new Simulation({ records },p);
  const scores = new Scores();
  let active = 0, longest = 0, reference = 0, longestRef = 0;
  for (const r of records) {
    if (usable) sim.run(1);
    const snaps = sim.snaps.map(a => a.pop());
    if (!events.has(r.t)) continue;
    const transport = usable && snaps.some(s => s.windOut > 0 || s.snowfall > snaps[0].snowfall + 1e-6);
    if (usable) {
      scores.detect('BSO',transport,events.get(r.t));
      // Seuil de signalement en kg/m²/h sur l'exposition qui reçoit le plus.
      // Aucun changement dans le transport physique ni les règles de déclenchement.
      const peak = Math.max(...snaps.map(s => s.windIn + Math.max(0, s.snowfall - snaps[0].snowfall)));
      for (const threshold of [0.01,0.05,0.1,0.25,0.5,1,2])
        scores.detect('BSO_' + threshold,peak >= threshold,events.get(r.t));
    }
    active = transport ? active + 1 : 0;
    reference = events.get(r.t) ? reference + 1 : 0;
    longest = Math.max(longest,active); longestRef = Math.max(longestRef,reference);
    const w = winds.get(r.t);
    if (!w || w.length < 4) continue;
    const avg = f => w.reduce((s,v) => s+f(v),0) / w.length;
    const u = avg(v => v.speed * Math.sin(v.dir*Math.PI/180));
    const v = avg(v => v.speed * Math.cos(v.dir*Math.PI/180));
    const dir = Math.atan2(u,v)*180/Math.PI;
    const speed = avg(x => x.speed);
    // Sensibilité aux variations dans l'heure à stock et direction identiques.
    // Six moyennes de 10 min, pas des rafales instantanées. Ne pas modifier le manteau.
    if (usable && w.length === 6 && snaps[0].snowfall === 0) {
      const upwind = snaps.filter((s, i) => i && s.windStock > 0 && s.windThreshold != null &&
        exposure(sim.cols[i].az, dir) > 0.3);
      const crosses = U => upwind.some(s => U > s.windThreshold);
      scores.detect('COL_hourly_dry', crosses(speed), events.get(r.t));
      scores.detect('COL_any10min_dry', w.some(x => crosses(x.speed)), events.get(r.t));
    }
    scores.add('wind_ms',r.VW,speed);
    scores.detect('wind7',r.VW > 7,speed > 7);
    if (speed > 2) scores.add('angle_deg', (r.DW - dir + 540) % 360 - 180, 0);
    if (usable && w.every(x => Number.isFinite(x.flux))) scores.detect('positiveFlux',transport,avg(x => x.flux) > 0);
  }
  console.log(JSON.stringify({year,precipitation: era5 ? 'ERA5' : usable ? 'SAFRAN' : 'missing',longest:usable ? longest : null,longestRef,metrics:scores.report(),events:scores.events}));
}
