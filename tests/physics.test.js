// Tests du moteur physique (exécutables dans Node et dans le navigateur via tests/tests.html).
import { DEFAULT_PARAMS, PHYS } from '../js/core/constants.js';
import { solveTridiag, HOUR } from '../js/core/util.js';
import { Layer } from '../js/physics/layer.js';
import { heatStep, snowConductivity } from '../js/physics/heat.js';
import { percolate } from '../js/physics/water.js';
import { compact } from '../js/physics/compaction.js';
import { sunPosition } from '../js/physics/radiation.js';
import { Column } from '../js/physics/model.js';
import { generateScenario, presetSegments } from '../js/forcing/scenarios.js';
import { Simulation } from '../js/terrain/simulation.js';
import { stabilityProfile } from '../js/mechanics/stability.js';
import { parseSMET, parseCSV } from '../js/forcing/importers.js';

export const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const assert = (c, msg) => { if (!c) throw new Error(msg); };
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b} ± ${tol}`);

test('Thomas : système tridiagonal', () => {
  const x = solveTridiag([0, -1, -1], [2, 2, 2], [-1, -1, 0], [1, 0, 1]);
  [1, 1, 1].forEach((v, i) => near(x[i], v, 1e-12, 'x' + i));
});

test('Conductivité Sturm 1997 croissante avec la densité', () => {
  assert(snowConductivity(100) < snowConductivity(300) && snowConductivity(300) < snowConductivity(500), 'monotonie');
  near(snowConductivity(300), 0.126, 0.01, 'k(300)');
});

test('Soleil : midi solaire à l’équinoxe, lat 45°N → zénith ≈ 45°', () => {
  const s = sunPosition(Date.UTC(2026, 2, 20, 12, 0) - 4 * 60e3 * 0, 45, 0);
  near(Math.acos(s.cosZ) * 180 / Math.PI, 45, 1.5, 'zénith');
  near(s.az, 180, 5, 'azimut');
});

test('Conservation de la masse : percolation', () => {
  const L = [0, 1, 2].map(() => new Layer({ M: 30, h: 0.1, T: 0 }));
  const before = L.reduce((a, l) => a + l.swe, 0) + 20;
  const run = percolate(L, 20, 3600);
  const after = L.reduce((a, l) => a + l.swe, 0) + run;
  near(after, before, 1e-9, 'masse');
});

test('Tassement : la densité augmente, la masse est conservée', () => {
  const L = [new Layer({ M: 50, h: 0.5, T: -5, d: 0 }), new Layer({ M: 20, h: 0.2, T: -5 })];
  const m0 = L[0].M + L[1].M, r0 = L[0].rho;
  for (let i = 0; i < 48; i++) compact(L, 3600, DEFAULT_PARAMS, 0);
  assert(L[0].rho > r0, 'densification');
  near(L[0].M + L[1].M, m0, 1e-9, 'masse');
});

test('Conduction : une neige isolée sans flux tend vers une température uniforme', () => {
  const p = { ...DEFAULT_PARAMS };
  const col = new Column('T', 0, 0, p);
  col.layers = [new Layer({ M: 30, h: 0.1, T: -1 }), new Layer({ M: 30, h: 0.1, T: -9 })];
  col.Ts = -9;
  // Forçage neutre : air à la température de surface, pas de rayonnement solaire
  for (let i = 0; i < 6; i++) heatStep(col, { TA: -5, RH: 80, VW: 0.5, P: 80000 }, 0, PHYS.epsSnow * PHYS.sigmaSB * 268.15 ** 4, p, 3600);
  assert(Math.abs(col.layers[0].T - col.layers[1].T) < 8, 'diffusion');
});

test('Bilan d’énergie : une journée chaude et ensoleillée fait fondre la neige', () => {
  const p = { ...DEFAULT_PARAMS };
  const sc = generateScenario('2026-04-01', [{ type: 'snowfall', days: 1, TA: -2, amp: 1, RH: 95, VW: 2, DW: 0, CC: 1, HN: 40 }, { type: 'warm', days: 3, TA: 8, amp: 8, RH: 50, VW: 2, DW: 0, CC: 0 }], 1);
  const sim = new Simulation(sc, p);
  sim.run(1e6);
  const s = sim.snaps[5]; // exposition S
  const melt = s.reduce((a, x) => a + x.eb.melt, 0);
  assert(melt > 5, 'fonte en exposition sud : ' + melt);
});

test('Scénario « givre enfoui » : formation de SH, puis départ naturel sur une pente à 38°', () => {
  const p = { ...DEFAULT_PARAMS, slope: 38 };
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), p);
  sim.run(1e6);
  const hasSH = sim.snaps.some((col) => col.some((s) => { for (let j = 0; j < s.n; j++) if (s.lay[j * 14 + 5] === 5) return true; return false; }));
  assert(hasSH, 'givre de surface formé');
  assert(sim.events.length > 0, 'au moins un départ');
});

test('Pente faible (25°) : pas de départ de plaque', () => {
  const p = { ...DEFAULT_PARAMS, slope: 25 };
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), p);
  sim.run(1e6);
  assert(sim.events.length === 0, 'départs : ' + sim.events.length);
});

test('Conservation de l’eau sur une saison (colonne plate)', () => {
  const p = { ...DEFAULT_PARAMS, windTransport: false };
  const { start, segments } = presetSegments('springMelt');
  const sim = new Simulation(generateScenario(start, segments, 3), p);
  sim.run(1e6);
  const col = sim.cols[0];
  const precip = sim.metLog.reduce((a, m) => a + m.PSUM, 0);
  // bilan fermé : précipitations + dépôt − sublimation − givre emporté = SWE + ruissellement
  const resid = precip + col.depoTot - col.sublTot - col.blownTot - col.SWE - col.runoff;
  assert(Math.abs(resid) < 0.001 * precip, `résidu ${resid.toFixed(3)} mm sur ${precip.toFixed(1)} mm`);
});

test('Fonte de surface : une fine couche de givre en surface ne bloque pas la fonte', () => {
  const p = { ...DEFAULT_PARAMS };
  const col = new Column('T', 0, 0, p);
  col.layers = [new Layer({ M: 50, h: 0.15, T: 0 }), new Layer({ M: 0.01, h: 0.0001, T: 0, sh: true, type: 'SH' })];
  col.Ts = 0;
  col.soil.forEach((s) => (s.T = 0));
  const d = heatStep(col, { TA: 8, RH: 60, VW: 2, P: 80000 }, 800, 320, p, 3600);
  assert(d.melt > 1, `fonte ${d.melt.toFixed(2)} kg m-2 (limitée à la masse du givre ?)`);
});

test('Énergie sur pente : énergie stockée (par m² de pente) = flux entrant, quelle que soit la pente', () => {
  const p = { ...DEFAULT_PARAMS, swExtinction: false };
  const temps = [];
  for (const slope of [0, 38]) {
    const cp = Math.cos((slope * Math.PI) / 180);
    const col = new Column('T', 180, slope, p);
    col.layers = [new Layer({ M: 60, h: 0.2, T: -8 }), new Layer({ M: 40, h: 0.25, T: -12 })];
    col.Ts = -12;
    // couches : par m² horizontal → ×cosψ pour passer par m² de pente ; sol déjà normal à la pente
    const E = () => col.layers.reduce((a, l) => a + l.heatCap * cp * l.T, 0) + col.soil.reduce((a, s) => a + s.C * s.T, 0);
    const e0 = E();
    let inflow = 0;
    for (let i = 0; i < 6; i++) {
      const d = heatStep(col, { TA: -10, RH: 80, VW: 1, P: 80000 }, 300, 220, p, 3600);
      inflow += (d.G + p.geoFlux) * 3600;
    }
    const ratio = (E() - e0) / inflow;
    assert(ratio > 0.9 && ratio < 1.1, `pente ${slope}° : stocké/entrant = ${ratio.toFixed(3)}`);
    temps.push(col.layers[1].T);
  }
  assert(Math.abs(temps[0] - temps[1]) > 0.05, 'la pente doit modifier l’évolution thermique');
});

test('Import SMET', () => {
  const txt = `SMET 1.1 ASCII\n[HEADER]\naltitude = 2540\nnodata = -999\ntz = 0\nfields = timestamp TA RH VW DW ISWR PSUM\n[DATA]\n2026-01-01T00:00:00 263.15 0.8 3 270 0 0.5\n2026-01-01T01:00:00 262.15 0.85 3 270 0 1.0\n`;
  const f = parseSMET(txt);
  assert(f.records.length === 2, 'n');
  near(f.records[0].TA, -10, 1e-6, 'TA K→°C');
  near(f.records[0].RH, 80, 1e-6, 'RH');
  assert(f.meta.altitude === 2540, 'altitude');
});

test('Import CSV (séparateur ;, virgule décimale)', () => {
  const txt = 'date;TA;RH;VW;precip\n2026-01-01 00:00;-5,2;90;3;1,5\n2026-01-01 01:00;-5,4;91;3;0\n';
  const f = parseCSV(txt);
  assert(f.records.length === 2, 'n');
  near(f.records[0].TA, -5.2, 1e-6, 'TA');
});

test('Stabilité : SK38 plus faible que Sn38', () => {
  const L = [new Layer({ M: 30, h: 0.2, d: 0, s: 0.1, gs: 2, type: 'FC', T: -5 }), new Layer({ M: 100, h: 0.5, d: 0, s: 0.8, type: 'RG', T: -5 })];
  L[0].type = 'FC'; L[1].type = 'RG';
  const st = stabilityProfile(L, 38, DEFAULT_PARAMS);
  assert(st.layers[0].SK38 < st.layers[0].Sn38, 'SK38 < Sn38');
  assert(st.layers[0].rc > 0 && st.layers[0].rc < 5, 'rc plausible : ' + st.layers[0].rc);
});

test('Départs en mode diagnostic (défaut) : la neige reste en place, pas de doublons', () => {
  const p = { ...DEFAULT_PARAMS, slope: 38 };
  assert(p.releaseRemovesSnow === false, 'le mode diagnostic est le défaut');
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), p);
  sim.run(1e6);
  assert(sim.events.length > 0, 'au moins un départ');
  for (const e of sim.events) assert(e.preHS === e.postHS && !e.removed, `neige retirée sur ${e.aspect}`);
  const last = {};
  for (const e of sim.events) {
    const sig = `${e.kind}:${e.weakBorn}`, prev = last[e.aspect];
    assert(!(prev && prev.sig === sig && e.t - prev.t <= 3600e3), `doublon horaire sur ${e.aspect}`);
    last[e.aspect] = { sig, t: e.t };
  }
});

test('Départs avec retrait (option) : la plaque est enlevée', () => {
  const p = { ...DEFAULT_PARAMS, slope: 38, releaseRemovesSnow: true };
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), p);
  sim.run(1e6);
  assert(sim.events.some((e) => e.removed && e.postHS < e.preHS), 'au moins une plaque retirée');
});

// Manteau ancien homogène de grains ronds (cas Aravis 17/12/2026) : pas de couche critique pour le skieur.
const oldRoundedPack = (age = 500) => Array.from({ length: 8 }, (_, k) =>
  new Layer({ M: 0.08 * (240 - 3 * k), h: 0.08, d: 0, s: 0.8, gs: 0.5, T: -5, type: 'RG', age: age - 10 * k }));

test('Couche critique : un manteau ancien homogène n’en a pas (pas de repli sur le SK minimal)', () => {
  const st = stabilityProfile(oldRoundedPack(), 35, DEFAULT_PARAMS);
  assert(st.summary.weak === -1, `couche critique inattendue : ${st.summary.weak} (SK ${st.summary.SK})`);
  assert(st.summary.Sn < 9, 'Sn reste évalué pour les départs naturels');
});

test('Couche critique : une plaque récente (< 72 h) sur neige ancienne crée une interface candidate', () => {
  const L = oldRoundedPack();
  L.push(new Layer({ M: 0.12 * 120, h: 0.12, d: 0.4, s: 0.5, gs: 0.4, T: -6, type: 'DF', age: 100 }));
  L.push(new Layer({ M: 0.2 * 230, h: 0.2, d: 0, s: 0.6, gs: 0.3, T: -6, type: 'RGwp', windSlab: true, age: 20 }));
  const st = stabilityProfile(L, 35, DEFAULT_PARAMS);
  const w = st.summary.weak;
  assert(w >= 0 && w <= L.length - 2 && st.layers[w].recentSlab, `interface sous la plaque récente attendue, obtenu ${w}`);
  // la même plaque, vieille de 5 jours, n'est plus candidate
  L[L.length - 1].age = 120; L[L.length - 2].age = 200;
  assert(stabilityProfile(L, 35, DEFAULT_PARAMS).summary.weak === -1, 'plaque ancienne : plus de candidate');
});

test('Dates : saisie jj/mm/aa, affichage selon la langue, horodatages français', async () => {
  const u = await import('../js/core/util.js');
  assert(u.parseDay('05/01/26') === '2026-01-05', 'jj/mm/aa');
  assert(u.parseDay('5/1/2026') === '2026-01-05', 'j/m/aaaa');
  assert(u.parseDay('2026-01-05') === '2026-01-05', 'ISO');
  assert(u.parseDay('31/02/26') === null, 'date impossible refusée');
  u.setDateLang('fr');
  // affichage en heure de Paris : UTC+1 en hiver, UTC+2 en été
  assert(u.fmtDate(Date.UTC(2026, 0, 14, 7)) === '14/01/26 08:00', 'hiver : ' + u.fmtDate(Date.UTC(2026, 0, 14, 7)));
  assert(u.fmtDate(Date.UTC(2026, 6, 14, 7)) === '14/07/26 09:00', 'été : ' + u.fmtDate(Date.UTC(2026, 6, 14, 7)));
  assert(u.fmtDate(Date.UTC(2026, 0, 14, 23)) === '15/01/26 00:00', 'passage de minuit');
  u.setDateLang('en');
  assert(u.fmtDate(Date.UTC(2026, 0, 14, 7)) === '2026-01-14 07:00', 'anglais en UTC');
  u.setDateLang('fr');
  assert(u.fmtDayISO('2026-01-05') === '05/01/26', 'champ fr');
  assert(u.parseStamp('14/01/2026 07:00') === Date.UTC(2026, 0, 14, 7), 'horodatage fr');
  const f = parseCSV('date;TA\n14/01/2026 07:00;-5\n14/01/2026 08:00;-6\n');
  assert(f.records.length === 2 && f.records[0].t === Date.UTC(2026, 0, 14, 7), 'CSV au format français');
});

test('Le module de graphiques se charge (pas d’erreur de syntaxe)', async () => {
  const m = await import('../js/ui/charts.js');
  assert(typeof m.drawStrat === 'function', 'drawStrat exporté');
});

export { HOUR };
