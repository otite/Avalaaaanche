// Tests du moteur physique (exécutables dans Node et dans le navigateur via tests/tests.html).
import { DEFAULT_PARAMS, PHYS, GRAIN, grainColor } from '../js/core/constants.js';
import { layerColor, legendHTML } from '../js/ui/charts.js';
import { grainSketch } from '../js/ui/grainSketch.js';
import { solveTridiag, HOUR } from '../js/core/util.js';
import { Layer } from '../js/physics/layer.js';
import { heatStep, snowConductivity } from '../js/physics/heat.js';
import { percolate } from '../js/physics/water.js';
import { compact } from '../js/physics/compaction.js';
import { sunPosition } from '../js/physics/radiation.js';
import { Column } from '../js/physics/model.js';
import { generateScenario, presetSegments } from '../js/forcing/scenarios.js';
import { Simulation, decodeSnapshot, NF } from '../js/terrain/simulation.js';
import { releaseScene, sceneFrame } from '../js/terrain/replay.js';
import { buildPath, runVoellmy } from '../js/terrain/flow.js';
import { stabilityProfile } from '../js/mechanics/stability.js';
import { explainCriticalLayer } from '../js/ui/criticalLayer.js';
import { groupProfileLayers, LABEL_GAP, profileLabels } from '../js/ui/profileLayers.js';
import french from '../locales/fr.js';
import english from '../locales/en.js';
import { parseSMET, parseCSV, mergeStation, fetchOpenMeteo } from '../js/forcing/importers.js';
import { parseMFHourly, stationsNear, stationRecords, stampMF } from '../js/forcing/meteofrance.js';
import { parseBRA, riskAt, hsAt, snowSeries, compareLevel } from '../js/forcing/bra.js';
import { bounds, chartWindow, periods, rainTotals, recommend, sortStations } from '../js/ui/project.js';
import { timeScale, weatherDomains, weatherSeries, weatherTicks } from '../js/ui/weatherSeries.js';
import { heightScale, layerAtHeight, layerDepths, stratHour, sectionGeometry, zoomAxis } from '../js/ui/snowProbe.js';

// Extrait de BERA au format XML de Météo-France (structure du bulletin Aravis du 15/12/2026)
const BRA_XML = `<?xml version="1.0" encoding="utf-8"?>
<BULLETINS_NEIGE_AVALANCHE TYPEBULLETIN="BRA" ID="2" MASSIF="Aravis" DATEBULLETIN="2026-12-15T15:00:00" DATEVALIDITE="2026-12-16T18:00:00">
  <DateValidite>2026-12-16T18:00:00</DateValidite>
  <CARTOUCHERISQUE>
    <RISQUE RISQUE1="2" EVOLURISQUE1="" LOC1="&lt;2000" ALTITUDE="2000" RISQUE2="3" EVOLURISQUE2="" LOC2="&gt;2000" RISQUEMAXI="3" COMMENTAIRE="Au-dessus de 2000m indice de risque marqué" RISQUEMAXIJ2="2" />
    <PENTE NE="false" E="false" SE="true" S="true" SW="true" W="false" NW="false" N="false" COMMENTAIRE="" />
    <ACCIDENTEL>Dans les versants froids, nouvelles plaques à vent.</ACCIDENTEL>
    <NATUREL>Nombreux départs possibles en neige humide &amp; même en altitude.</NATUREL>
  </CARTOUCHERISQUE>
  <STABILITE><SitAvalTyp SAT1="4" SAT2="2" /><TITRE>Manteau neigeux humide en adret en altitude.</TITRE></STABILITE>
  <ENNEIGEMENT DATE="2026-12-15T00:00:00" LimiteSud="1100" LimiteNord="1100">
    <NIVEAU ALTI="1000" N="0" S="0" /><NIVEAU ALTI="1500" N="55" S="35" /><NIVEAU ALTI="2000" N="100" S="80" />
  </ENNEIGEMENT>
  <NEIGEFRAICHE ALTITUDESS="1800"><NEIGE24H DATE="2026-12-14T00:00:00" SS24Min="7" SS24Max="12" RR24="0" /></NEIGEFRAICHE>
  <BSH>
    <ENNEIGEMENTS>
      <ENNEIGEMENT DATE="2026-12-10T00:00:00" LimiteSud="1500" LimiteNord="1300"><NIVEAU ALTI="1500" N="40" S="20" /><NIVEAU ALTI="2000" N="75" S="55" /></ENNEIGEMENT>
    </ENNEIGEMENTS>
    <NEIGEFRAICHE ALTITUDESS="1800"><NEIGE24H DATE="2026-12-09T00:00:00" SS24Min="0" SS24Max="0" RR24="0" /></NEIGEFRAICHE>
  </BSH>
</BULLETINS_NEIGE_AVALANCHE>`;

// Extrait au format Météo-France (colonnes réduites, ordre quelconque, champs vides)
const MF_CSV = [
  'NUM_POSTE;NOM_USUEL;LAT;LON;ALTI;AAAAMMJJHH;RR1;QRR1;FF;DD;T;U;GLO;PSTAT;NEIGETOT',
  '74136005;LE GRAND-BORNAND;45.973333;6.471833;1430;2026121600;0;1;1.5;180;-2.5;80;0;855.2;57',
  '74136005;LE GRAND-BORNAND;45.973333;6.471833;1430;2026121612;0.4;1;3;200;4.1;55;180;854.0;',
  '74056005;LE TOUR;46.003833;6.948500;1500;2026121600;;;2;90;-4;90;;;68',
  '74056005;LE TOUR;46.003833;6.948500;1500;2026103100;;;2;90;-4;90;;;0',
].join('\n');

export const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const assert = (c, msg) => { if (!c) throw new Error(msg); };
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b} ± ${tol}`);

test('Stratigraphie · sélectionner une heure ou le triangle de départ le plus proche', () => {
  const g = { L: 42, T: 10, dx: 2, markers: [{ x: 53, i: 5 }, { x: 61, i: 9 }] };
  assert(stratHour(g, 58, 5, 24) === 9, 'priorité au triangle le plus proche');
  assert(stratHour(g, 58, 65, 24) === 8, 'sélection normale sous les triangles');
  assert(stratHour(g, 0, 50, 24) === 0 && stratHour(g, 150, 50, 24) === 23, 'bords');
  assert(stratHour({ ...g, markers: [] }, 150, 50, 1) === 0, 'une seule heure');
});

test('Stratigraphie · zoom ancré, déplacement, limites et remise à zéro', () => {
  const full = { start: 0, size: 720, min: 6, max: 720 };
  const frame = zoomAxis(full, 4, .75);
  near(frame.start + .75 * frame.size, 540, 1e-8, 'heure sous le pointeur');
  near(frame.size, 180, 1e-8, 'zoom ×4');
  const pan = zoomAxis(frame, 1, .75, .5);
  near(pan.start + .5 * pan.size, 540, 1e-8, 'déplacement du centre à deux doigts');
  assert(zoomAxis(pan, 1, 0, 5).start === 0, 'bord gauche');
  assert(zoomAxis(pan, 1, 5, 0).start === 540, 'bord droit');
  const close = zoomAxis(pan, 100, .25);
  assert(close.size === 6 && pan.size === 180, 'six heures minimum, vue de départ intacte');
  const reset = zoomAxis(close, 0, .9);
  assert(reset.start === 0 && reset.size === 720, 'retour à la fenêtre complète');
});

test('Stratigraphie · heures, repères et couches dans une vue agrandie décalée', () => {
  const g = { L: 42, T: 10, dx: 20, start: 95.25, first: 95, last: 101, markers: [{ x: 87, i: 97 }] };
  assert(stratHour(g, 58, 60, 720) === 96, 'heure du projet');
  assert(stratHour(g, 81, 6, 720) === 97, 'triangle du départ');
  assert(stratHour(g, 0, 60, 720) === 95 && stratHour(g, 220, 60, 720) === 101, 'limites visibles');
  const axis = zoomAxis({ start: 0, size: 2, min: .05, max: 2 }, 100, .25);
  const scale = heightScale(10, 250, axis.size, axis.start);
  near(scale.z(260), axis.start, 1e-8, 'hauteur en bas du cadre');
  near(scale.z(scale.y(.501)), .501, 1e-8, 'aller-retour hauteur en mètres');
  const layers = [{ z1: .499 }, { z1: .501 }, { z1: .7 }];
  assert(layerAtHeight(layers, scale.z(scale.y(.5)), -1, 0) === 1, 'sondage d’une couche de 2 mm');
});

function profileFixture(changes) {
  let z = 0;
  return changes.map(patch => {
    const l = { type: GRAIN.RG.code, h: .1, rho: 200, T: -2, water: 0, gs: .6, hh: 2,
      d: 0, s: .8, windFraction: 0, windSlab: 0, born: 0, age: 48, cycles: 0, ...patch };
    const z0 = z;
    z += l.h;
    return Object.freeze({ ...l, z0, z1: z, lwc: l.water / (PHYS.rhoWater * l.h) });
  });
}

test('Profil simplifié · pondération physique et conservation des couches de calcul', () => {
  const snap = { sum: { weak: -1, snWeak: -1, candidates: [] } };
  assert(groupProfileLayers(snap, []).length === 0, 'sol nu');
  const layers = profileFixture([{ water: .4 }, { h: .3, T: -1, rho: 220, hh: 2.4, windFraction: .1, water: 1.8 }]);
  const rows = groupProfileLayers(snap, Object.freeze(layers));
  const r = rows[0], ca = 20 * PHYS.cpIce + .4 * PHYS.cpWater, cb = 66 * PHYS.cpIce + 1.8 * PHYS.cpWater;
  assert(rows.length === 1 && r.first === 0 && r.last === 1 && r.z0 === 0, 'un groupe');
  near(r.z1, .4, 1e-10, 'hauteur');
  near(r.rho, 215, 1e-10, 'densité');
  near(r.hh, 2.3, 1e-10, 'dureté');
  near(r.T, (-2 * ca - cb) / (ca + cb), 1e-10, 'température');
  near(r.lwc, 2.2 / (.4 * PHYS.rhoWater), 1e-10, 'eau liquide');
  near(r.windFraction, 6.6 / 86, 1e-10, 'transport éolien');
  assert(r.SK === undefined && r.rc === undefined && r.Sn === undefined, 'aucun indice moyen artificiel');
});

test('Profil simplifié · regroupement des candidates secondaires sauf en cas de rupture', () => {
  const layers = profileFixture([{}, {}, {}, {}, {}, {}, {}, {}]);
  const snap = { sum: { weak: 1, snWeak: 3, candidates: [1, 2, 6] }, natural: { weakIndex: 4 } };
  const rows = groupProfileLayers(snap, layers, 2);
  for (const i of [1, 2, 3, 4]) assert(rows.some(r => r.first === i && r.last === i), 'interface ' + i);
  assert(rows.at(-1).first === 5 && rows.at(-1).last === 7, 'voisines homogènes regroupées');
  const other = groupProfileLayers(snap, layers, 6);
  assert(other.some(r => r.first === 6 && r.last === 6), 'départ skieur hors couche critique isolé');
});

test('Profil simplifié · tolérances visuelles et contrastes sur toute l’épaisseur', () => {
  const count = changes => groupProfileLayers({ sum: { weak: -1 } }, profileFixture(changes)).length;
  assert(count([{ rho: 200 }, { rho: 220 }, { rho: 240, hh: 2.6, T: -5, windSlab: 1, windFraction: .01 }]) === 1,
    'variations modérées et trace de transport regroupées');
  assert(count([{ rho: 200 }, { rho: 240 }, { rho: 280 }]) === 2, 'pas de dérive par petits écarts');
  assert(count([{ windFraction: .35 }, { windFraction: .45 }]) === 2, 'plaque éolienne préservée');
  for (const patch of [{ rho: 265 }, { gs: 1.2 }, { hh: 3 }, { T: -7 }, { windFraction: .5 }, { age: 120 },
    { cycles: 1 }, { water: .5 }, { type: GRAIN.DF.code }]) {
    assert(count([{}, patch]) === 2, 'contraste conservé ' + JSON.stringify(patch));
  }
  for (const code of ['SH', 'IF', 'MFcr', 'FC', 'DH']) {
    const type = GRAIN[code].code;
    assert(count([{ type }, { type, born: .25 }]) === 2, 'dépôts distincts ' + code);
  }
});

test('Profil simplifié · dépôts rapprochés, discontinuités et croûtes', () => {
  for (const type of [GRAIN.FC.code, GRAIN.DH.code]) {
    const layers = profileFixture([0, 4, 8, 12, 16, 20, 24, 30].map(h => ({ type, born: h / 24 })));
    const rows = groupProfileLayers({ sum: { weak: -1 } }, layers);
    assert(rows.length === 3 && rows[0].last === 5 && rows[1].first === 6 && rows[2].first === 7,
      'dépôts voisins sans franchir une journée ni une interruption de 6 h');
    const split = groupProfileLayers({ sum: { weak: 2 } }, layers);
    assert(split[1].critical && split[1].first === 2 && split[1].last === 2, 'couche critique isolée');
  }
  for (const type of [GRAIN.MFcr.code, GRAIN.IF.code, GRAIN.SH.code]) {
    const layers = profileFixture([{ type }, { type }]);
    assert(groupProfileLayers({ sum: { weak: -1 } }, layers).length === 2, 'pas de fusion des croûtes, glaces et givres');
  }
});

test('Profil simplifié · codes lisibles et sélection prioritaire dans une hauteur fixe', () => {
  const layers = profileFixture(Array.from({ length: 55 }, (_, i) =>
    ({ h: i < 6 ? .0001 : .02, type: GRAIN.MFcr.code })));
  const snap = { sum: { weak: 1, snWeak: 2 }, natural: { weakIndex: 3 } };
  const rows = groupProfileLayers(snap, layers, 4);
  const Y = heightScale(22, 260, 1.12).y;
  for (const selected of [0, 1, 5, 23, 54]) {
    const labels = profileLabels(rows, Y, 28, 276, selected);
    const visible = labels.filter(y => y != null);
    assert(visible.length < rows.length && visible.length > 6, 'filtrage des doublons sans vider le profil');
    assert(visible.every((y, i) => y >= 28 && y <= 276 && (!i || visible[i - 1] - y >= LABEL_GAP - 1e-8)),
      'codes espacés et dans le graphique');
    for (const i of [1, 2, 3, 4, selected]) assert(labels[i] != null, 'code prioritaire ' + i);
  }
  const sparse = groupProfileLayers({ sum: { weak: -1 } }, profileFixture([{ type: GRAIN.SH.code }, {}, { type: GRAIN.IF.code }]));
  const labels = profileLabels(sparse, Y, 28, 276, -1);
  assert(labels.every((y, i) => y === Y((sparse[i].z0 + sparse[i].z1) / 2)), 'aucun décalage quand la place suffit');
});

test('Profil · conversion hauteur et profondeur, couche critique fine, absence de neige', () => {
  const layers = [{ z0: 0, z1: .25 }, { z0: .25, z1: .251 }, { z0: .251, z1: .8 }];
  for (const limit of [1, 2.5]) {
    const g = heightScale(22, 260, limit);
    const hit = z => layerAtHeight(layers, g.z(g.y(z)), 1, g.z(0) - g.z(2));
    assert(hit(0) === 0 && hit(.8) === 2, 'sol et surface');
    assert(hit(.252) === 1, 'pointillé critique plus fin qu’un pixel');
    assert(hit(.9) === -1 && hit(-.05) === -1, 'hors manteau');
  }
  assert(layerAtHeight([], 0, -1, 0) === -1, 'sol nu');
  const [top, bottom] = layerDepths(layers, 1);
  near(top, .549, 1e-8, 'profondeur à partir de la surface');
  near(bottom - top, .001, 1e-8, 'épaisseur');
});

test('Météo · alignement du curseur et espacement des dates', () => {
  for (const width of [150, 280, 900]) {
    for (const count of [1, 2, 24, 168, 2160, 8760]) {
      const { x, index } = timeScale(53, 53 + width, count);
      for (const i of [0, Math.floor(count / 2), count - 1]) assert(index(x(i)) === i, 'aller-retour du pointeur');
      assert(index(0) === 0 && index(5000) === count - 1, 'limites');
      const ticks = weatherTicks(Date.parse('2026-03-28T00:00Z'), count, width);
      assert(ticks.length > 0 && ticks.every(t => t.i >= 0 && t.i < count), 'dates dans la fenêtre');
      for (let i = 1; i < ticks.length; i++) {
        assert(x(ticks[i].i) - x(ticks[i - 1].i) >= 51.99, 'libellés distincts');
      }
    }
  }
});

test('Météo · mesures ponctuelles, départs et précipitations mixtes', () => {
  const sim = {
    t0: HOUR, cols: [{id: 'FLAT'}, {id: 'N'}],
    metLog: [{TA: -1, VW: 2, snow: 2, PSUM: 5}, {TA: 4, VW: 7, snow: 0, PSUM: 0}],
    snaps: [[{HS: 0.6}, {HS: 0.5}], [{HS: 0.4}, {HS: 0.3}]],
    events: [{t: HOUR, aspect: 'N'}, {t: HOUR, aspect: 'S'}, {t: 2 * HOUR, aspect: 'N'}],
    forcing: { obsHS: [{t: 0, HS: 9}, {t: HOUR, HS: 0.8}] },
  };
  const series = weatherSeries(sim, 1, [{t: 2 * HOUR, HS: 1.8}]);
  assert(series.hs(0) === 40 && series.flat(0) === 60, 'hauteurs en cm');
  assert(series.obs.size === 1 && series.obs.get(0) === 80 && !series.obs.has(1), 'station sans extrapolation');
  assert(!series.bra.has(0) && series.bra.get(1) === 180, 'BERA à son heure');
  assert(series.here.size === 2 && series.other.size === 1, 'départs par versant');
  assert(series.snow(0) === 2 && series.rain(0) === 3, 'deux phases simultanées');
  const all = weatherDomains(series, 2, new Set());
  const filtered = weatherDomains(series, 2, new Set(['bra', 'rain']));
  assert(all.depth[1] >= 180 && filtered.depth[1] === 80, 'échelle ajustée aux observations visibles');
  assert(all.precip[1] === 5 && filtered.precip[1] === 2, 'barres empilées et filtrées');
  assert(all.temperature[0] < 0 && all.temperature[1] > 0 && all.wind[1] >= 7, 'axes indépendants');
});

test('Projet · saisons et jours inclusifs', () => {
  const winter = periods(Date.parse('2026-01-03T22:00Z'));
  assert(winter.season.join() === '2025-11-01,2026-01-03', 'début en novembre');
  assert(winter.previous.join() === '2024-11-01,2025-04-30', 'hiver précédent');
  assert(winter[7].join() === '2025-12-28,2026-01-03', 'sept jours');
  assert(periods(Date.parse('2026-11-01')).season[0] === '2026-11-01', 'changement de saison');
});

test('Projet · la fenêtre des graphiques préserve les couches et les événements antérieurs', () => {
  const t0 = Date.parse('2024-02-20');
  const recs = Array.from({ length: 240 }, (_, i) => ({ t: t0 + i * HOUR }));
  const sim = { recs, snaps: [recs], metLog: recs, events: [recs[30], recs[73]], t0 };
  const [a, b] = bounds(recs, { mode: '7' });
  const partial = chartWindow(sim, a, b);
  assert(a === 72 && b === 239 && partial.metLog.length === 168, 'fenêtre glissante');
  assert(partial.snaps[0][0] === sim.snaps[0][72] && sim.snaps[0].length === 240, 'même instant, simulation intacte');
  assert(partial.events.length === 1 && partial.events[0] === recs[73] && sim.events.length === 2, 'journal complet');
  const view = { mode: 'custom', from: '2024-02-29', to: '2024-02-29' };
  assert(bounds(recs, view).join() === '216,239', 'une journée bissextile');
  assert(!bounds(recs, { ...view, to: '2024-02-28' }), 'dates inversées refusées');
  assert(!bounds(recs, { ...view, to: '2024-03-01' }), 'date hors historique refusée');
});

test('Projet · aperçu des précipitations identique au moteur, mesures préservées', () => {
  const forcing = { meta: { source: 'open-meteo-archive + Météo-France' },
    records: [{ t: 0, TA: -5, PSUM: 8, PSUMobs: true }, { t: HOUR, TA: -5, PSUM: 10 }] };
  const params = { ...DEFAULT_PARAMS, omPrecipCorrection: true, omPrecipFactor: 1.2 };
  const totals = rainTotals(forcing, params);
  const sim = new Simulation(forcing, params, { flatOnly: true });
  sim.run(2);
  assert(totals.raw === 18 && totals.observed === 8 && totals.corrected === 20, 'facteur hors mesures');
  assert(sim.metLog.reduce((s, r) => s + r.PSUM, 0) === totals.corrected, 'aperçu fidèle');
  assert(rainTotals({ ...forcing, meta: { source: 'csv' } }, params).corrected === 18, 'CSV inchangé');
});

test('Projet · tri des stations indépendant du choix et du réseau', () => {
  const low = { alt: 1000, dist: 1, cover: { T: 0.6 } }, high = { alt: 1900, dist: 5, cover: { T: 1 } };
  const stations = [low, high];
  assert(recommend(stations, 1950) === high, 'station proche en altitude et mieux couverte');
  for (const by of ['alt','delta','cover']) assert(sortStations(stations, 1950, by)[0] === high, by);
  assert(sortStations(stations, 1950, 'dist')[0] === low && stations[0] === low, 'ordre de fusion préservé');
});

test('Projet · continuité horaire entre archive et prévision pour une longue saison', async () => {
  const realFetch = globalThis.fetch;
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.parse(today) - 120 * 24 * HOUR).toISOString().slice(0, 10);
  try {
    globalThis.fetch = async url => {
      const params = new URL(url).searchParams;
      const lo = Date.parse(params.get('start_date')), hi = Date.parse(params.get('end_date'));
      const time = Array.from({length: (hi - lo) / HOUR + 24}, (_, i) => new Date(lo + i * HOUR).toISOString().slice(0, 16));
      const hourly = { time };
      for (const key of params.get('hourly').split(',')) hourly[key] = time.map(() => 1);
      return { ok: true, json: async () => ({ hourly }) };
    };
    const f = await fetchOpenMeteo({ start, end: today, lat: 46, lon: 6, altitude: 1500 });
    assert(f.meta.archiveUrl && f.records.length === 121 * 24, 'saison entière');
    assert(f.records.every((r,i) => r.t === Date.parse(start) + i * HOUR), 'aucun trou ni doublon');
  } finally { globalThis.fetch = realFetch; }
});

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
  const hasSH = sim.snaps.some((col) => col.some((s) => { for (let j = 0; j < s.n; j++) if (s.lay[j * NF + 5] === 5) return true; return false; }));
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
  // faces planes à 250 kg/m³ (≈ 1.2 kPa) : fragiles mais tiennent seules sous 100 kg/m² à 38°
  const L = [new Layer({ M: 50, h: 0.2, d: 0, s: 0.1, gs: 2, type: 'FC', T: -5 }), new Layer({ M: 100, h: 0.5, d: 0, s: 0.8, type: 'RG', T: -5 })];
  L[0].type = 'FC'; L[1].type = 'RG';
  const st = stabilityProfile(L, 38, DEFAULT_PARAMS);
  assert(st.layers[0].SK38 < st.layers[0].Sn38, 'SK38 < Sn38');
  assert(st.layers[0].rc > 0 && st.layers[0].rc < 5, 'rc plausible : ' + st.layers[0].rc);
});

test('BERA : lecture du XML Météo-France', () => {
  const b = parseBRA(BRA_XML);
  assert(b.massif === 'Aravis' && b.valid === '2026-12-16', 'massif et validité');
  assert(b.risk.r1 === 2 && b.risk.r2 === 3 && b.risk.alt === 2000 && b.risk.loc1 === '<2000', 'risque par altitude');
  assert(riskAt(b, 1500) === 2 && riskAt(b, 2400) === 3, 'risque à une altitude');
  assert(b.aspects.S && b.aspects.SE && !b.aspects.N, 'pentes dangereuses');
  assert(b.title === 'Manteau neigeux humide en adret en altitude.', 'titre');
  assert(b.natural.includes('& même'), 'entités décodées');
  assert(b.hs.length === 2 && b.hs[0].date === '2026-12-10' && b.hs[1].levels.length === 3, 'enneigement du jour + historique');
  assert(b.newSnow.alt === 1800 && b.newSnow.days.length === 1 && b.newSnow.days[0].max === 12, 'neige fraîche du jour (pas celle de l’historique)');
  assert(snowSeries([b, b]).length === 2, 'série sans doublon');
});

test('BERA : fenêtre du bulletin (textes échappés, sections)', async () => {
  const { braDialogHTML } = await import('../js/ui/braDialog.js');
  const b = parseBRA(BRA_XML);
  b.stability = 'Départs spontanés :\nPlaques <b>fines</b>.\n* première puce\n* seconde';
  const html = braDialogHTML(b, { t: (k) => k, fill: (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? ''), lang: 'fr' });
  assert(html.includes('&lt;b&gt;fines&lt;/b&gt;') && !html.includes('<b>fines'), 'texte du bulletin échappé');
  assert(html.includes('<h4>Départs spontanés</h4>') && (html.match(/<li>/g) || []).length >= 2, 'intertitre et puces');
  assert(html.includes('class="risk r3 big"'), 'risque maximal');
});

test('BERA avant décembre 2023 : noms de massifs et titre en tête du texte', async () => {
  const { massifKey } = await import('../js/forcing/bra.js');
  // Noms de fichiers relevés dans l'archive, vérifiés par l'attribut ID (massifs 2, 20, 22, 65, 71, 72).
  for (const [before, after] of [['ARAVIS', 'Aravis'], ['ASPE-OSSAU', 'Aspe Ossau'], ['ANDORRE', 'Andorre (massif)'],
    ['HAUT-VAR_HAUT-VERDON', 'Haut-Var Haut-Verdon'], ['ORLU__ST_BARTHELEMY', 'Orlu St-Barthelemy'],
    ['EMBRUNAIS-PARPAILLON', 'Embrunnais Parpaillon'], ['EMBRUNAIS-PARPAILLON', 'Embrunais Parpaillon'], ['DEVOLUY', 'Dévoluy']])
    assert(massifKey(before) === massifKey(after), `${before} ≠ ${after}`);
  assert(massifKey('Haute-Maurienne') !== massifKey('Maurienne'), 'massifs distincts');
  // Format ancien (Aspe Ossau, 10/02/2023) : racine Bulletins, nom en majuscules, titre dans TEXTE.
  const old = `<?xml version="1.0" encoding="utf-8"?><Bulletins nombre="1">
<BULLETINS_NEIGE_AVALANCHE TYPEBULLETIN="BRA" ID="65" MASSIF="ASPE-OSSAU" DATEBULLETIN="2023-02-10T16:00:00" DATEVALIDITE="2023-02-11T18:00:00">
<CARTOUCHERISQUE><RISQUE RISQUE1="2" LOC1="" ALTITUDE="" RISQUE2="" LOC2="" RISQUEMAXI="2" /></CARTOUCHERISQUE>
<STABILITE><TEXTE>PLAQUES EN NORD, NEIGE HUMIDE EN SUD
Situations avalancheuses typiques : neige vent&#233;e, neige humide.</TEXTE></STABILITE>
</BULLETINS_NEIGE_AVALANCHE></Bulletins>`;
  const b = parseBRA(old);
  assert(b.massif === 'ASPE-OSSAU' && b.valid === '2023-02-11' && riskAt(b, 2000) === 2, 'bulletin lu');
  assert(b.title === 'PLAQUES EN NORD, NEIGE HUMIDE EN SUD', 'titre repris du texte');
  assert(b.stability === 'Situations avalancheuses typiques : neige ventée, neige humide.', 'texte sans le titre');
  // Avant 2020, pas de titre : la première ligne en minuscules reste dans le texte.
  const older = parseBRA(old.replace('PLAQUES EN NORD, NEIGE HUMIDE EN SUD', 'Manteau neigeux souvent instable.'));
  assert(older.title === '' && older.stability.startsWith('Manteau neigeux souvent instable.'), 'pas de titre inventé');
});

test('BERA : hauteur de neige interpolée à l’altitude', () => {
  const lv = parseBRA(BRA_XML).hs[1].levels;
  assert(hsAt(lv, 1750, 'N') === 77.5 && hsAt(lv, 1750, 'S') === 57.5, 'interpolation linéaire');
  assert(hsAt(lv, 800, 'N') === 0, 'sous le plus bas niveau');
  assert(hsAt(lv, 2400, 'N') === null, 'pas d’extrapolation au-dessus');
});

test('Météo-France : lecture, unités et horodatage UTC', () => {
  const rows = parseMFHourly(MF_CSV, '2026-12-16', '2026-12-17');
  assert(rows.length === 3, 'période filtrée : ' + rows.length);
  const r = stationRecords(rows, '74136005');
  assert(r.length === 2 && r[0].t === Date.UTC(2026, 11, 16, 0), 'horodatage UTC');
  near(r[1].ISWR, 500, 0.01, 'GLO 180 J/cm² → 500 W/m²');
  near(r[0].P, 85520, 0.5, 'PSTAT hPa → Pa');
  near(r[0].HSobs, 0.57, 1e-9, 'NEIGETOT cm → m');
  assert(r[1].HSobs === null && r[0].PSUM === 0, 'champ vide = null, zéro conservé');
  assert(stampMF('2026121612') === Date.UTC(2026, 11, 16, 12), 'stampMF');
});

test('Météo-France : stations proches triées par distance', () => {
  const rows = parseMFHourly(MF_CSV, '2026-12-16', '2026-12-16');
  const s = stationsNear(rows, 45.875, 6.465, '2026-12-16', '2026-12-16', 60, 0);
  assert(s.length === 2 && s[0].id === '74136005', 'Le Grand-Bornand en premier');
  assert(s[0].dist > 10 && s[0].dist < 12, 'distance ≈ 11 km : ' + s[0].dist.toFixed(1));
  assert(stationsNear(rows, 45.875, 6.465, '2026-12-16', '2026-12-16', 20, 0).length === 1, 'filtre de distance');
});

test('Météo-France : fusion avec Open-Meteo', () => {
  const t0 = Date.UTC(2026, 11, 16, 0);
  const om = { records: [0, 1, 12].map((h) => ({ t: t0 + h * 3600e3, TA: -10, RH: 90, VW: 1, DW: 0, PSUM: 0.1, ISWR: 0, CC: 0.5, P: 80000 })),
    meta: { source: 'open-meteo-forecast', altitude: 2000 } };
  const st = { id: '74136005', nom: 'LE GRAND-BORNAND', alt: 1430, dist: 11,
    records: stationRecords(parseMFHourly(MF_CSV, '2026-12-16', '2026-12-16'), '74136005') };
  const f = mergeStation(om, st, -0.0065);
  near(f.records[0].TA, -2.5 - 0.0065 * 570, 1e-9, 'TA mesurée ramenée à 2000 m');
  assert(f.records[0].VW === 1.5 && f.records[0].PSUM === 0, 'vent et précipitations de la station');
  assert(f.records[1].TA === -10 && f.records[1].VW === 1, 'heure sans mesure : Open-Meteo conservé');
  assert(f.records[2].CC === 0.5, 'nébulosité du modèle conservée');
  assert(f.records[0].P === 80000, 'pression du modèle si les altitudes diffèrent');
  assert(f.obsHS.length === 1 && f.obsHS[0].HS === 0.57, 'HS observée conservée');
  assert(f.meta.station.nom === 'LE GRAND-BORNAND' && f.meta.station.used.TA > 0.6, 'métadonnées de la station');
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

test('Journal des départs humides : un épisode par cycle de fonte, même quand l’eau change de couche', () => {
  // Avant : chaque heure où le front d'humidité changeait de couche ajoutait un départ au journal,
  // comme chaque répit d'une ou deux heures au milieu d'un après-midi.
  const { start, segments } = presetSegments('springMelt');
  const sim = new Simulation(generateScenario(start, segments, 42, DEFAULT_PARAMS), DEFAULT_PARAMS);
  while (!sim.run(240));
  const quietH = DEFAULT_PARAMS.releaseCooldownH;
  let layerChanges = 0, wet = 0;
  sim.cols.forEach((c, ci) => {
    if (!ci) return;
    const snaps = sim.snaps[ci];
    const logged = sim.events.filter(e => e.aspect === c.id && e.kind === 'wet');
    wet += logged.length;
    snaps.forEach((s, i) => {
      const prev = snaps[i - 1]?.natural;
      if (s.natural?.kind !== 'wet' || prev?.kind !== 'wet') return;
      if (prev.weakBorn !== s.natural.weakBorn) layerChanges++;
      assert(!logged.some(e => e.t === s.t), `${c.id} : départ journalisé en plein épisode`);
    });
    for (let k = 1; k < logged.length; k++) {
      let run = 0, longest = 0;
      for (const s of snaps) if (s.t > logged[k - 1].t && s.t < logged[k].t) {
        run = s.natural ? 0 : run + 1;
        longest = Math.max(longest, run);
      }
      assert(longest >= quietH, `${c.id} : deux départs sans accalmie de ${quietH} h`);
    }
  });
  assert(wet > 0 && layerChanges > 0, 'le scénario fait migrer l’eau de couche en couche');
});

test('Départs avec retrait (option) : la plaque est enlevée', async () => {
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const p = { ...DEFAULT_PARAMS, slope: 38, releaseRemovesSnow: true };
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), p);
  sim.run(1e6);
  assert(sim.events.some((e) => e.removed && e.postHS < e.preHS), 'au moins une plaque retirée');
  for (const e of sim.events) {
    const ci = sim.cols.findIndex(c => c.id === e.aspect);
    const i = sim.snaps[ci].findIndex(s => s.natural === e);
    const scene = releaseScene(sim, ci, i, 'natural');
    assert(e.before.t === e.t && scene.triggered && scene.flow === e.flow, 'départ daté et trajectoire du journal');
    assert(scene.layers[scene.weak].grain === e.weakType, 'couche du départ');
    near(scene.layers[scene.weak].top, e.depth, 1e-6, 'profondeur perpendiculaire');
    near(scene.thickness, e.preHS * Math.cos(e.slope * Math.PI / 180), 1e-6, 'manteau avant retrait');
    const post = releaseScene(sim, ci, i, 'skier');
    const verdict = verdictLevel(sim, ci, sim.snaps[ci][i]);
    assert(verdict.level === 'release' && verdict.ev === e, 'priorité au départ journalisé');
    assert(!!verdict.skier?.triggered === post.triggered, 'test skieur sur les couches restantes');
    const next = sim.snaps[ci][i + 1];
    if (next?.n) assert(verdictLevel(sim, ci, next).natural.state === 'cooldown', 'délai après retrait');
    // Le retrait peut aussi réduire le givre qui vient d'être exposé.
    near(post.thickness, e.postHS * Math.cos(e.slope * Math.PI / 180), 1e-6, 'test skieur après retrait');
  }
});

test('Relecture spontanée pendant une instabilité persistante, sans doublon au journal', () => {
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), { ...DEFAULT_PARAMS, slope: 38 });
  sim.run(1e6);
  const count = sim.events.length;
  const ci = sim.snaps.findIndex(col => col.some(s => s.natural && !s.natural.flow));
  assert(ci > 0, 'conditions réunies au-delà de la première heure');
  const i = sim.snaps[ci].findIndex(s => s.natural && !s.natural.flow);
  const natural = releaseScene(sim, ci, i, 'natural');
  assert(natural.triggered && natural.flow && natural.event.t === sim.snaps[ci][i].t, 'heure du curseur');
  const fracture = sceneFrame(natural, 1);
  assert(fracture.crack > 0 && fracture.crack < 1 && fracture.travel === 0, 'rupture avant écoulement');
  assert(sceneFrame(natural, 5).travel > 0, 'plaque en mouvement');
  const end = sceneFrame(natural, natural.duration);
  near(end.s, natural.flow.runout, 1e-6, 'distance finale');
  assert(sim.events.length === count && !sim.snaps[ci][i].natural.flow, 'aucune mutation');
  const flat = releaseScene(sim, 0, i, 'natural');
  assert(!flat.triggered && !flat.flow && !flat.duration, 'aucun départ sur le plat');
});

test('Guide des grains · une fiche bilingue, une couleur et un schéma distinct par classe', async () => {
  const drawings = new Set();
  for (const language of ['fr','en']) {
    const { default: dict } = await import('../locales/' + language + '.js');
    const html = legendHTML('grain', key => key.split('.').reduce((d,k) => d[k],dict));
    for (const [code, grain] of Object.entries(GRAIN)) {
      const info = dict.grains[code];
      assert(['n','shape','origin','d'].every(k => info[k]?.length), language + ' · ' + code);
      assert(html.includes('data-grain="' + code + '"') && html.includes(grain.color), 'légende ' + code);
      const drawing = grainSketch(code);
      assert(drawing.startsWith('<svg') && !/NaN|undefined/.test(drawing), 'dessin ' + code);
      drawings.add(drawing);
    }
  }
  assert(drawings.size === Object.keys(GRAIN).length, 'un dessin par classe');
});

test('Coupe locale · couleurs identiques à la stratigraphie pour toutes les classes de grains', () => {
  const data = new Float32Array(2 * NF);
  for (const [name, grain] of Object.entries(GRAIN)) {
    data[NF + 5] = grain.code;
    assert(grainColor(grain.code) === grain.color && layerColor('grain',data,NF) === grain.color, name);
  }
});

test('Coupe locale · angle, échelle isotrope, sondage de la plaque en mouvement et du lit', () => {
  for (const slope of [0, 25, 38, 55, 80]) {
    const scene = { slope, thickness: 1.1, depth: .3, event: { kind: 'slab' },
      layers: [{ top: .3, bottom: 1.1 }, { top: 0, bottom: .3 }] };
    const g = sectionGeometry(scene, 640, 380);
    const [x,y] = g.project(0,0), [a,b] = g.project(1,0), [c,d] = g.project(0,1);
    near(Math.atan2(b-y,a-x)*180/Math.PI,slope,1e-10,'pente du dessin');
    near(Math.hypot(a-x,b-y),Math.hypot(c-x,d-y),1e-10,'même échelle en profondeur et en longueur');
    near((a-x)*(c-x)+(b-y)*(d-y),0,1e-9,'normale perpendiculaire');
    const frame = { crack: 1, travel: .5 };
    const gap = g.project(g.crown+.2,.15);
    assert(g.layerAt(...gap) === 1 && g.layerAt(...gap,frame) === -1,'vide après le départ');
    assert(g.layerAt(...g.project(g.crown+.6,.15),frame) === 1,'plaque déplacée');
    assert(g.layerAt(...g.project(g.crown+.2,.35),frame) === 0,'lit de glissement conservé');
    scene.event.kind = 'wet';
    assert(g.layerAt(...g.project(g.crown+.6,.15),frame) === -1,'aucun bloc fictif pour un départ humide');
  }
});

test('Écoulement · distinguer la sortie du couloir d’un arrêt physique', () => {
  for (const limit of [true,false]) {
    const p = { ...DEFAULT_PARAMS, pathLength: limit ? 120 : 1500, voellmyMu: limit ? .1 : .45 };
    const path = buildPath(p,38), flow = runVoellmy(path,.4,p);
    const scene = { mode: 'natural', duration: 9, path, flow };
    const end = sceneFrame(scene,9);
    assert(flow.traj.every((q,i) => !i || q.t > flow.traj[i-1].t), 'horodatage strictement croissant');
    assert(limit ? end.s >= path.pts.at(-1).s && end.v > 0 : end.s < path.pts.at(-1).s && end.v === 0,
      'vitesse finale cohérente avec la fin du calcul');
  }
});

test('Test skieur indépendant de l’option de départ spontané', () => {
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 7), { ...DEFAULT_PARAMS, slope: 38, naturalRelease: false });
  sim.run(1e6);
  assert(sim.snaps.every(col => col.every(s => !s.natural)), 'aucun départ naturel activé');
  const ci = 1;
  const i = sim.snaps[ci].findIndex((s, j) => s.sum.weak >= 0 && releaseScene(sim, ci, j, 'skier').triggered);
  assert(i >= 0, 'déclenchement par un skieur');
  const scene = releaseScene(sim, ci, i, 'skier');
  assert(scene.skierLoad === sim.p.skierLoad && scene.skiPenetration > 0 && scene.depth-scene.skiPenetration >= .1,
    'charge et pénétration du test mécanique');
  near(scene.layers[scene.weak].top, scene.depth, 1e-6, 'interface du test skieur');
  assert(sceneFrame(scene, 1.5).phase === 'fracture', 'rupture au passage du skieur');
  const held = releaseScene(sim, ci, 0, 'skier');
  assert(sceneFrame(held, held.duration).phase === 'held' && !held.flow, 'pas de rupture fictive');
  assert(sim.events.length === 0, 'journal inchangé');
});

// Manteau ancien homogène de grains ronds (cas Aravis 17/12/2026) : pas de couche critique pour le skieur.
const oldRoundedPack = (age = 500) => Array.from({ length: 8 }, (_, k) =>
  new Layer({ M: 0.08 * (240 - 3 * k), h: 0.08, d: 0, s: 0.8, gs: 0.5, T: -5, type: 'RG', age: age - 10 * k }));

function explanation(snap, lay, slope = 35, params = DEFAULT_PARAMS, lang = 'fr') {
  const t = key => key.split('.').reduce((obj, k) => obj[k], lang === 'fr' ? french : english);
  return explainCriticalLayer(snap, lay, { id: 'E', slope }, params, t, lang);
}

test('Explication · signes structurels de la couche retenue et profil sans couche critique', () => {
  const L = oldRoundedPack();
  assert(explanation({ sum: stabilityProfile(L, 35, DEFAULT_PARAMS).summary }, []) === null, 'aucune fiche');
  Object.assign(L[2], { type: 'FC', M: 8, gs: 1.25 });
  const { summary: sum, layers } = stabilityProfile(L, 35, DEFAULT_PARAMS);
  let z = 0;
  const lay = L.map((l, j) => ({ ...layers[j], h: l.h, z1: z += l.h, rho: l.rhoDry, gs: l.gs, type: GRAIN[l.type].code }));
  const info = explanation({ sum }, lay);
  assert(sum.weak === 2 && info.title.includes('40 cm') && info.reason.includes('persistante'), 'couche à faces planes');
  assert(info.signs.length === sum.lemons && info.signs.some(x => x.includes('1,25 mm')), 'signes exacts au seuil');
  assert(info.checks.length === 5 && info.checks.every(c => c.pass), 'départ sur cette couche');
  const flat = explanation({ sum }, lay, 0);
  assert(!flat.checks.length && flat.test === french.why.flat, 'aucun test sur le plat');
});

test('Explication · sélection RTA, seconde interface, seuils personnalisés et départ naturel', () => {
  const lay = [
    { type: 3, SK: .5, rc: 2, h: .1, z1: .1, rho: 200 },
    { type: 3, SK: .8, rc: .1, h: .1, z1: .2, rho: 200 },
    { h: .5, z1: .7, rho: 200 },
  ];
  const snap = { sum: { weak: 0, candidates: [0, 1], SK: .5, rta: .75, lemons: 0, signs: 0 },
    natural: { flow: {}, weakIndex: 1 } };
  const info = explanation(snap, lay);
  assert(info.reason.includes('0,75') && info.title.includes('60 cm'), 'RTA et profondeur de la couche retenue');
  assert(info.test.includes(french.why.failure.crack) && info.test.includes('50 cm'), 'départ ailleurs');
  assert(info.natural.includes('50 cm'), 'profondeur verticale du départ spontané');
  snap.natural.removed = true;
  const limited = explanation(snap, lay, 38, { ...DEFAULT_PARAMS, sk38Threshold: .5 }, 'en');
  assert(!limited.checks[0].pass && limited.test.endsWith(english.why.failure.load), 'seuil strict et aucun départ');
  assert(limited.natural === english.why.after, 'profil après retrait');
});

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
  assert(st.summary.slabAge === st.layers[w].slabAge && st.summary.slabAge < 72, 'âge de plaque conservé');
  const lay = L.map((l, j) => ({ ...st.layers[j], age: l.age, h: l.h, z1: -st.layers[j].depth,
    type: GRAIN[l.type].code, rho: l.rhoDry, gs: l.gs }));
  const info = explanation({ sum: st.summary }, lay);
  assert(info.reason.includes('plaque récente') && info.signs.includes(french.why.recentRule), 'contraste d’âge expliqué');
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

test('Phase et densité de la neige fraîche (calage Grand-Bornand)', async () => {
  const { snowFraction, newSnowDensity } = await import('../js/physics/newsnow.js');
  const p = DEFAULT_PARAMS;
  assert(snowFraction(-0.3, p) === 1 && snowFraction(1.9, p) === 0, 'neige sous −0,2 °C, pluie au-dessus de 1,8 °C');
  assert(Math.abs(snowFraction(0.8, p) - 0.5) < 1e-9, 'moitié-moitié au seuil');
  const pahaut = (T, U) => 109 + 6 * T + 26 * Math.sqrt(U);
  assert(Math.abs(newSnowDensity(-5, 1, p) - pahaut(-5, 1)) < 1e-9, 'neige froide : Pahaut seul');
  assert(Math.abs(newSnowDensity(1, 1, p) - (pahaut(1, 1) + p.wetSnowBonus)) < 1e-9, 'neige humide : supplément complet à +1 °C');
  const r0 = newSnowDensity(0, 1, p);
  assert(r0 > 180 && r0 < 220, `neige à 0 °C, vent faible : ${r0.toFixed(0)} kg/m³`);
});

test('Stations Météo-France : départements voisins dans le rayon de recherche', async () => {
  const { departementsAround } = await import('../js/forcing/meteofrance.js');
  const real = globalThis.fetch;
  // faux service : limite départementale à 45.85° N, hors de France au-delà de 7° E
  globalThis.fetch = async (url) => {
    const q = new URL(url).searchParams, la = +q.get('lat'), lo = +q.get('lon');
    const body = lo > 7 ? [] : [{ codeDepartement: la < 45.85 ? '73' : '74' }];
    return { ok: true, json: async () => body };
  };
  try {
    const deps = await departementsAround(45.848, 6.447, 40);
    assert(deps[0] === '73' && deps.includes('74') && deps.length === 2, `départements : ${deps}`);
  } finally { globalThis.fetch = real; }
});

test('Vent de crête : interpolation entre 850 et 700 hPa', async () => {
  const { freeWindAt } = await import('../js/forcing/importers.js');
  const lv = { v8: 4, d8: 350, z8: 1500, v7: 12, d7: 10, z7: 3100 };
  const mid = freeWindAt(2300, lv);
  assert(Math.abs(mid.V - 8) < 1e-9, `vitesse à mi-hauteur : ${mid.V}`);
  assert(mid.D < 10 || mid.D > 350, `direction sans saut à 360° : ${mid.D}`);
  assert(freeWindAt(1000, lv).V === 4 && freeWindAt(3800, lv).V === 12, 'borné hors des deux niveaux');
  const { transportSurface } = await import('../js/physics/wind.js');
  const L = [new Layer({ M: 20, h: 0.15, d: 0.8, s: 0.5, type: 'PP' }), Object.assign(new Layer({ M: 0.2, h: 0.002, type: 'SH' }), { type: 'SH', sh: true })];
  L[0].type = 'PP';
  assert(transportSurface(L) === L[0], 'le seuil de transport ignore le givre de surface');
});

test('Transport : saltation de Liston & Sturm et vent des crêtes', async () => {
  const { saltationFlux, transportRate } = await import('../js/physics/wind.js');
  assert(saltationFlux(4, 5, 0.002) === 0, 'rien sous le seuil');
  const q6 = saltationFlux(6, 5, 0.002), q9 = saltationFlux(9, 5, 0.002);
  assert(q6 > 0.0005 && q6 < 0.005 && q9 > q6 * 2, `flux ${q6.toFixed(4)} / ${q9.toFixed(4)} kg/m/s`);
  const p = { ...DEFAULT_PARAMS, altitude: 2500 };
  assert(Math.abs(transportRate(9, 5, p) - (saltationFlux(9, 5, p.z0, 1.225 * Math.exp(-2500 / 8500)) * 3600) / p.windDriftLength) < 1e-12, 'kg/m²/h');
  // vent des crêtes : pris à site + ridgeHeight
  const PL = { v8: 4, d8: 0, z8: 1500, v7: 12, d7: 0, z7: 3100 };
  const sim = new Simulation({ records: [{ t: 0, TA: -5, PSUM: 0, PL }], meta: { altitude: 2000 } }, { ...DEFAULT_PARAMS, altitude: 2000, ridgeHeight: 300 });
  const w = sim.transportWind({ PL });
  assert(Math.abs(w.VWt - 0.6 * 8) < 1e-9, `vent de transport à 2300 m : ${w.VWt}`);
  const missing = sim.transportWind({ PL: { ...PL, d7: null }, VWfree: 18, VW: 4, DW: 105 });
  assert(missing.VWt === 4 && missing.DWt === 105, 'repli local si la direction manque en altitude');
});

test('Vent · fragmentation et durcissement décroissent en profondeur, à masse constante', async () => {
  const { windHardening, windDriftIndex } = await import('../js/physics/wind.js');
  const top = new Layer({ M: 2, h: .02, d: .8, s: .5, windFraction: .3 });
  const below = top.clone();
  const U5 = 12 * Math.log(5 / .002) / Math.log(10 / .002);
  // VI12 à 100 kg/m³, mobilité = 0,34 × 0,85 + 0,66 × 1,05.
  near(windDriftIndex(top, U5), .85830239765545, 1e-10, 'indice à 5 m');
  const effect = .01407761167619; // une heure, milieu de la couche à 1 cm
  windHardening([below, top], 12, 3600, DEFAULT_PARAMS);
  near(top.rhoDry, 100 + 250 * effect, 1e-9, 'tassement éolien');
  near(top.d, .8 * (1 - effect / 2), 1e-10, 'perte de dendricité');
  near(top.s, .5 + .5 * effect, 1e-10, 'arrondissement');
  assert(below.rhoDry > 100 && below.rhoDry < top.rhoDry && below.d > top.d, 'atténuation');
  assert(top.M === 2 && below.M === 2 && top.windFraction === .3, 'aucune nouvelle masse transportée');
  const grains = new Layer({ M: 4, h: .02, gs: .6, d: 0, s: .6 });
  windHardening([grains], 18, 3600, DEFAULT_PARAMS);
  assert(grains.gs < .6 && grains.s > .6 && grains.d === 0, 'grains non dendritiques fragmentés');
  for (const patch of [{ frozenCrust: true }, { type: 'IF' }, { W: .2 }, { sh: true }]) {
    const cover = new Layer({ M: 2, h: .02, ...patch }), buried = top.clone();
    windHardening([buried, cover], 25, 3600, DEFAULT_PARAMS);
    assert(cover.h === .02 && buried.h === top.h && buried.d === top.d, 'barrière en surface');
  }
});

test('Vent · un même vent pilote la chute, les grains et le tassement sur pente', async () => {
  const { newSnowDensity } = await import('../js/physics/newsnow.js');
  const record = { t: 0, TA: -8, VW: 1, DW: 270, VWfree: 20, DWfree: 270, RH: 90, PSUM: 8, CC: 1 };
  const run = (p) => {
    const sim = new Simulation({ records: [record] }, { ...DEFAULT_PARAMS, ...p });
    sim.run(1);
    return sim;
  };
  const ridge = run({}), local = run({ ridgeWind: false }), off = run({ windTransport: false });
  const east = sim => sim.snaps[3][0];
  assert(ridge.metLog[0].VW === 1 && ridge.metLog[0].VWt === 12, 'vent local conservé');
  near(east(ridge).snowfall / east(ridge).fresh, newSnowDensity(-8, 12, ridge.p), 1e-8, 'densité de la chute ventée');
  near(east(off).fresh, east(local).fresh, 1e-10, 'hors transport, retour au vent local');
  near(ridge.snaps[0][0].HS, local.snaps[0][0].HS, 1e-10, 'témoin à plat inchangé');
  assert(decodeSnapshot(east(ridge)).at(-1).d < decodeSnapshot(east(local)).at(-1).d, 'grains plus fragmentés');
  assert(east(ridge).windIn === 0 && east(ridge).load24 === east(ridge).snowfall, 'aucun redépôt fictif');
});

test('Vent · le stock et le seuil évoluent à chaque couche découverte', async () => {
  const { erodibleMass, erosionMass, transportRate } = await import('../js/physics/wind.js');
  const p = { ...DEFAULT_PARAMS, windDriftLength: 4 };
  const fresh = new Layer({ M: .6, h: .006, d: 1 }), old = new Layer({ M: 5, h: .025, d: .2, age: 48 });
  const pack = [old, fresh], stock = erodibleMass(pack);
  near(stock, 5.6, 1e-9, 'stock sec');
  near(erosionMass(pack, stock, 6, -6, 1, p), .6, 1e-9, 'ancien manteau résistant au vent de 6 m/s');
  const left = 1 - .6 / transportRate(8, 5, p);
  near(erosionMass(pack, stock, 8, -6, 1, p), .6 + left * transportRate(8, 6.5, p), 1e-9, 'temps restant');
  for (const patch of [{ type: 'IF' }, { type: 'MFcr' }, { frozenCrust: true }, { W: .03 }, { M: .4 }]) {
    const layers = [old, new Layer({ h: .001, M: .2, ...patch }), fresh];
    near(erodibleMass(layers), .6, 1e-9, 'pellicule bloquante');
    near(erosionMass(layers, erodibleMass(layers), 30, -5, 1, p), .6, 1e-9, 'stock jamais dépassé');
  }
});

test('Rafales · maximum horaire et diagnostic sans ajout artificiel de neige', async () => {
  const { toHourly } = await import('../js/forcing/importers.js');
  const [hour] = toHourly([{ t: 0, TA: -5 }, { t: HOUR / 3, TA: -5, VWmax: 15 }, { t: HOUR / 2, TA: -5, VWmax: 9 }]);
  assert(hour.VWmax === 15, 'maximum et non moyenne');
  const run = patch => {
    const records = [0,1].map(i => ({ t: i * HOUR, TA: -6, RH: 90, CC: 1, VW: 3, DW: 270, PSUM: i ? 0 : 10, ...patch }));
    const sim = new Simulation({ records }, DEFAULT_PARAMS);
    sim.run(2);
    return sim;
  };
  const peak = run({ VWmax: 14 }), calm = run({}), west = peak.snaps[7][1];
  assert(west.windThreshold === 5 && west.windStock > 0 && west.gustOnly && !west.windOut, 'rafale seule face au vent');
  assert(!peak.snaps[7][0].gustOnly && !peak.snaps[3][1].gustOnly, 'pas de stock ou sous le vent');
  assert(calm.snaps[7][1].gustOnly == null && run({ VWmax: 5 }).snaps[7][1].gustOnly === false, 'absence et seuil strict');
  assert(run({ VWmax: 14, provenance: { VW: 'station', DW: 'station' } }).metLog[1].VWmax == null, 'sources incompatibles');
  for (let ci = 0; ci < 9; ci++) {
    const a = peak.snaps[ci][1], b = calm.snaps[ci][1];
    assert(a.SWE === b.SWE && a.HS === b.HS && a.wind24 === b.wind24, 'rafale sans durée');
  }
});

test('Règle d’humidité de surface : neige récente mouillée sur neige sèche', async () => {
  const { surfacePond, lwcIndex } = await import('../js/physics/water.js');
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const L = (h, lwc) => ({ h, lwc }); // seules l'épaisseur et la teneur en eau comptent ici
  // 60 cm secs, puis 3 cm à 9 % (base de la neige récente), puis 14 cm à 3.6 %
  const prof = [L(0.6, 0), L(0.03, 0.09), L(0.14, 0.036)];
  assert(lwcIndex(prof) < 0.6 && lwcIndex(prof, 0.2) >= 2 / 3, 'indice 50 cm dilué, indice 20 cm au-dessus du seuil');
  assert(Math.abs(surfacePond(prof) - 0.09) < 1e-9, 'eau accumulée à la base de la neige récente');
  const sim = { cols: [{ id: 'FLAT', slope: 0 }, { id: 'S', slope: 38 }], events: [] };
  const snap = (lwcSurf, wetPond) => ({ t: 0, HS: 1, n: 0, lay: new Float32Array(0), hn72: 0, ns: null,
    sum: { weak: -1, snWeak: -1, SK: 9, SK38: 9, Sn: 9, rc: 9, lwcIdx: 0.4, lwcSurf, wetPond } });
  const p = { ...DEFAULT_PARAMS };
  assert(verdictLevel(sim, 1, snap(0.5, 0), p).level === 'low', 'surface peu humide : stable');
  assert(verdictLevel(sim, 1, snap(0.8, 0), p).level === 'mid', 'surface mouillée : fragile');
  assert(verdictLevel(sim, 1, snap(1.2, 0.09), p).level === 'high', 'eau accumulée : instable');
  assert(verdictLevel(sim, 1, snap(1.2, 0.09), { ...p, wetSurfaceRule: false }).level === 'low', 'règle désactivable');
});

test('Règle de neige fraîche (Munter) : plancher du verdict', async () => {
  const { criticalNewSnow } = await import('../js/mechanics/stability.js');
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  assert(criticalNewSnow(8, -5).crit === 0.15 && criticalNewSnow(3, -1).crit === 0.40 && criticalNewSnow(5, -5).crit === 0.25, 'seuils');
  const sim = { cols: [{ id: 'FLAT' }, { id: 'N' }], events: [] };
  const snap = (hn72) => ({ t: 0, HS: 1, n: 0, lay: new Float32Array(0), hn72, ns: { crit: 0.25, cls: 'mid' },
    sum: { weak: -1, snWeak: -1, SK: 9, SK38: 9, Sn: 9, rc: 9, lwcIdx: 0 } });
  const p = { ...DEFAULT_PARAMS };
  assert(verdictLevel(sim, 1, snap(0.1), p).level === 'low', 'peu de neige fraîche : stable');
  assert(verdictLevel(sim, 1, snap(0.3), p).level === 'mid', 'au-delà du seuil : fragile');
  assert(verdictLevel(sim, 1, snap(0.6), p).level === 'high', 'au double : instable');
  assert(verdictLevel(sim, 1, snap(0.6), { ...p, newSnowRule: false }).level === 'low', 'règle désactivable');
});

test('Bilan et rosace · cumul sur la période disponible et indices réservés aux vues techniques', async () => {
  const { verdictMessage } = await import('../js/ui/verdict.js');
  const { roseSectors, roseTip } = await import('../js/ui/rose.js');
  const snap = { t: 0, HS: 1, n: 0, hn72: 0.34, ns: { crit: 0.25, cls: 'mid' }, sum: { weak: -1, snWeak: -1 } };
  const sim = { cols: [{}, { id: 'N', slope: 38 }], snaps: [[], [snap]], events: [], p: DEFAULT_PARAMS };
  for (const dict of [french, english]) {
    const t = key => key.split('.').reduce((obj, k) => obj[k], dict);
    const sector = roseSectors(sim, 0, 'overall', t)[1];
    const msg = verdictMessage(sector.verdict, 72, t);
    assert(msg.includes('34 cm') && msg.includes(t('snowThreeDays')), msg);
    assert(!/25 cm|mod[eè]l|seuil|threshold/i.test(roseTip(sector, msg, t)), 'pas de seuil interne');
    const partial = verdictMessage(sector.verdict, 16, t);
    assert(partial.includes('16 h') && !partial.includes(t('snowThreeDays')), partial);
  }
});

test('Bilan · distingue une plaque à vent déclenchable des départs spontanés', async () => {
  const { verdictMessage } = await import('../js/ui/verdict.js');
  for (const dict of [french, english]) {
    const t = key => key.split('.').reduce((obj, k) => obj[k], dict);
    const message = (key, kind, state) => verdictMessage({ key, ev: { kind, depth: 0.28 }, wind: { state } }, 72, t);
    const wind = message('vHigh', 'slab', 'skier');
    assert(wind.includes('28 cm') && /vent|wind/.test(wind), wind);
    const natural = ['slab', 'wet', 'loose'].map(kind => message('vRelease', kind, 'none'));
    assert(new Set(natural).size === 3 && natural[0].includes('28 cm'), 'mécanismes distincts');
    for (const text of [...natural, wind, message('vOngoing', 'slab', 'natural')]) {
      assert(!/undefined|\{|mod[eè]l|\b(SK|Sn|rc)\b/i.test(text), text);
    }
  }
});

test('Métamorphose sèche : taux de SNOWPACK (gradient modéré lent)', async () => {
  const { spRate, ddRate } = await import('../js/physics/metamorphism.js');
  const c = Math.exp(-6000 / 268.15); // −5 °C
  assert(Math.abs(spRate(8, c, 0.5) + (3 * 0.5e8 * c) / 17) < 1e-12, 'ds/dt à 8 K/m');
  assert(-spRate(8, c, 0.5) * 7 < 0.02, 'une semaine à 8 K/m retire moins de 0.02 de sphéricité');
  assert(spRate(2, c, 0.6) > 0 && spRate(2, c, 0.3) < spRate(2, c, 0.6), 'arrondissement plus lent pour les grains anguleux');
  assert(ddRate(2, c) === -3e8 * c && Math.abs(ddRate(9, c) + 1.5e8 * c * 3) < 1e-12, 'dendricité');
});

test('Résistance au cisaillement : lois de SNOWPACK (Jamieson & Johnston)', async () => {
  const { strengthLaw, shearStrength } = await import('../js/mechanics/strength.js');
  const L = (type, rho, o = {}) => Object.assign(new Layer({ M: rho * 0.1, h: 0.1, d: 0, s: 0.5, type, T: -5 }), { type }, o);
  const r = 300 / PHYS.rhoIce;
  const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-6, `${msg} : ${a} au lieu de ${b}`);
  near(strengthLaw(L('RG', 300)).c, 7.39 * r ** 1.2, 'RG');
  near(strengthLaw(L('MF', 300)).c, 21 * r ** 1.24, 'MF');
  near(strengthLaw(L('FC', 300)).c, 18.5 * r ** 2.11, 'FC');
  assert(strengthLaw(L('FC', 300)).phi === 0, 'FC sans gain de charge');
  // gain de charge des grains ronds : 2 kPa de contrainte normale ajoutent φ·2 kPa
  const rg = strengthLaw(L('RG', 300));
  near(shearStrength(L('RG', 300), { sigN: 2000 }), (rg.c + rg.phi * 2) * 1000, 'RG sous charge');
  // givre enfoui : régression de 2003, au moins 0.1 kPa
  const sh = strengthLaw(L('SH', 150, { h: 0.01, age: 240, T: -6 }), { W: 100, D: 0.5, HS: 1.5 });
  near(sh.c, 0.429 + 0.0138 * 10 + 1.12 * 100 * PHYS.g / 1000 - 0.596 * 0.5 + 0.0785 * 1.5 - 0.271 - 0.0202 * 6, 'SH');
});

test('Correction des précipitations Open-Meteo : seulement le modèle, pas la station', async () => {
  const t0 = Date.UTC(2026, 11, 1);
  const recs = [0, 1].map((i) => ({ t: t0 + i * 3600e3, TA: -5, RH: 90, VW: 1, DW: 0, ISWR: 0, PSUM: 2 }));
  recs[1].PSUMobs = true;
  const p = { ...DEFAULT_PARAMS, altitude: 1500, latitude: 45.9, longitude: 6.4, omPrecipCorrection: true, omPrecipFactor: 1.2 };
  const sim = new Simulation({ records: recs, meta: { source: 'open-meteo-archive', altitude: 1500 } }, p);
  sim.run(2);
  assert(Math.abs(sim.metLog[0].PSUM - 2.4) < 1e-9, `Open-Meteo corrigé : ${sim.metLog[0].PSUM}`);
  assert(sim.metLog[1].PSUM === 2, 'précipitation mesurée non corrigée');
  const file = new Simulation({ records: recs.map((r) => ({ ...r, PSUMobs: false })), meta: { source: 'file', altitude: 1500 } }, p);
  file.run(1);
  assert(file.metLog[0].PSUM === 2, 'fichier importé non corrigé');
});

test('Le module de graphiques se charge (pas d’erreur de syntaxe)', async () => {
  const m = await import('../js/ui/charts.js');
  assert(typeof m.drawStrat === 'function', 'drawStrat exporté');
});

export { HOUR };

test('Relief proche · accélération de crête directionnelle et vent local préservé', async () => {
  const { horizonProfile, RANGES } = await import('../js/terrain/horizon.js');
  const { ridgeSpeedFactor } = await import('../js/terrain/windRelief.js');
  const { latitude, longitude, ridgeWindFactor } = DEFAULT_PARAMS;
  const dem = grade => horizonProfile(latitude, longitude, [2000, ...Array.from({ length: 16 },
    (_, i) => RANGES.map(d => 2000 + grade * d * Math.abs(Math.sin(i * Math.PI / 8)))).flat()]);
  const h = dem(-0.4);
  near(ridgeSpeedFactor(h.windRelief, 270), 1.2, 1e-10, 'crête perpendiculaire au flux');
  near(ridgeSpeedFactor(h.windRelief, 0), 1, 0, 'le long de la crête');
  near(ridgeSpeedFactor(dem(0.4).windRelief, -90), 0.75, 0, 'combe et abri plafonné');
  near(ridgeSpeedFactor(dem(-1).windRelief, 90), 1.25, 0, 'accélération plafonnée');
  const r = { t: 0, TA: -6, VW: 9, DW: 180, VWfree: 20, DWfree: 270 };
  const make = extra => new Simulation({ records: [r] }, { ...DEFAULT_PARAMS, horizon: h, terrainWind: true, ...extra });
  const sim = make({});
  const m = sim.prepMet(r);
  near(m.VWt, ridgeWindFactor * 20 * 1.2, 1e-9, 'vent libre corrigé une seule fois');
  assert(m.VW === 9 && m.DW === 180, 'vent local du bilan thermique intact');
  const pl = { z7: 3000, z8: 1500, v8: 15, v7: 15, d8: 270, d7: 270 };
  near(sim.transportWind({ ...r, PL: pl }).VWt, ridgeWindFactor * 15 * 1.2, 1e-9, 'niveaux de pression prioritaires');
  assert(make({ ridgeWind: false }).transportWind(r).VWt === 9, 'vent local seul');
  for (const extra of [{ horizon: null }, { horizon: { ...h, windRelief: undefined } },
    { latitude: latitude + 1 }, { windTransport: false }, { terrainWind: false }]) {
    const ref = make(extra);
    assert(!ref.relief && ref.transportWind(r).VWt === 20 * ridgeWindFactor, 'retour au calcul standard');
  }
});

test('Relief proche · conservation des apports, piégeage et part latérale sur 24 h', async () => {
  const { depositionWeights } = await import('../js/terrain/windRelief.js');
  const { exposure } = await import('../js/physics/wind.js');
  const relief = Array.from({ length: 16 }, (_, i) => 0.4 * Math.abs(Math.sin(i * Math.PI / 8)));
  const horizon = { lat: DEFAULT_PARAMS.latitude, lon: DEFAULT_PARAMS.longitude, windRelief: relief };
  const run = (DW, terrainWind = true) => {
    const records = Array.from({ length: 25 }, (_, i) => ({ t: i * HOUR, TA: -6, ISWR: 0,
      VW: i ? 0 : 14, DW, PSUM: i ? 0 : 10, solidFraction: 1 }));
    const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, terrainWind, horizon });
    sim.cols.forEach(c => c.layers.push(new Layer({ M: 20, h: 0.2, T: -6 })));
    sim.run(1);
    return sim;
  };
  const west = run(270);
  const north = west.snaps[1][0];
  assert(north.windIn > 0 && north.windSnow > 0, 'dépôt de travers sur le versant nord');
  near(north.windCross24, north.wind24, 1e-9, 'part incluse dans le total');
  near(run(270, false).snaps[1][0].wind24, 0, 1e-9, 'sans relief');
  near(run(null).snaps[1][0].wind24, 0, 1e-9, 'aucun chargement latéral sur direction par défaut');
  const cols = west.cols;
  const exps = cols.map(c => exposure(c.az, 180));
  const w = depositionWeights(relief, 180, cols, exps);
  assert(w.fall[1] > 1 && w.drift[1] / w.drift[2] > 0.7 / (-exps[2] - 0.3), 'dépôt favorisé dans l’axe de la combe');
  for (const angle of [0, 30, 71, 133, 225, 270, 351]) {
    const sim = run(angle), a = sim.snaps.slice(1).map(s => s[0]);
    const sum = key => a.reduce((n, s) => n + s[key], 0);
    near(sum('snowfall'), 80, 1e-9, 'conservation de la chute');
    assert(sum('windOut') > 0, 'stock mobilisé');
    near(sum('windIn'), 0.8 * sum('windOut'), 1e-9, 'seule perte par sublimation');
    near(sim.snaps[0][0].snowfall, 10, 0, 'plat inchangé');
    assert(a.every(s => s.windCross24 >= 0 && s.windCross24 <= s.wind24 + 1e-10), 'aucun double compte');
  }
  west.run(24);
  assert(west.snaps[1][23].windCross24 > 0 && west.snaps[1][24].windCross24 === 0, 'sortie de la fenêtre');
});

test('Bilan éolien sur 8 pentes, même si le plat est croûté', () => {
  const sim = new Simulation({ records: [{ t: 0, TA: -6, RH: 80, VW: 12, DW: 0, ISWR: 0 }] }, DEFAULT_PARAMS);
  sim.cols.forEach((c, i) => c.layers.push(new Layer({ M: 20, h: 0.2, T: -6, frozenCrust: i === 0 })));
  sim.run(1);
  const a = sim.snaps.slice(1).map(s => s[0]);
  const total = field => a.reduce((s,x) => s + x[field], 0);
  assert(total('windIn') > 0, 'dépôt sur le versant sous le vent');
  near(total('windIn'), total('windOut') * 0.8, 1e-8, 'perte de transport');
  near(total('load24'), total('windIn'), 1e-8, 'surcharge');
  near(total('hn24'), total('windIn') / DEFAULT_PARAMS.windSlabRho, 1e-9, 'hauteur');
  near(total('fall24'), 0, 0, 'aucune chute');
});

test('Chute ventée : la neige qui tombe rejoint la plaque sous le vent, sans pellicules', () => {
  // 24 h de neige à 1 mm/h par vent d'ouest de 8 m/s, puis 24 h calmes. Avant correction :
  // 48 couches sous le vent (une pellicule soufflée puis une couche de neige tombée par heure).
  const t0 = Date.UTC(2026, 0, 10);
  const records = Array.from({ length: 48 }, (_, i) => ({
    t: t0 + i * HOUR, TA: -6, RH: 90, VW: i < 24 ? 8 : 2, DW: 270, PSUM: i < 24 ? 1 : 0, CC: i < 24 ? 1 : 0.3,
  }));
  const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, ridgeWind: false });
  sim.run(48);
  for (const c of sim.cols) {
    assert(c.layers.length <= 10, `${c.id} : ${c.layers.length} couches`);
    assert(c.layers.filter(l => l.h < DEFAULT_PARAMS.minLayerH).length <= 1, `${c.id} : pellicules`);
  }
  const lee = sim.cols.find(c => c.id === 'E'), i = sim.cols.indexOf(lee);
  const drift = sim.snaps[i].reduce((s, x) => s + x.windIn, 0);
  const slab = lee.layers.filter(l => l.windSlab).reduce((s, l) => s + l.swe, 0);
  assert(drift > 0 && slab > drift, 'la plaque contient la neige soufflée et la neige tombée');
});

test('Vent · surplus inclus dans la chute et neige calme distincte du dépôt précédent', () => {
  const records = Array.from({ length: 7 }, (_, i) => ({
    t: Date.UTC(2026, 0, 10, i), TA: -6, RH: 90, VW: i === 1 ? 8 : 1, DW: 270, PSUM: 1, CC: 1,
  }));
  const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, ridgeWind: false });
  sim.run(records.length);
  const east = sim.snaps[sim.cols.findIndex(c => c.id === 'E')];
  const s = east[1], mixed = decodeSnapshot(s).at(-1);
  assert(s.windIn > 0 && s.windSnow > 0, 'les deux apports sont présents');
  near(s.windSnow, s.snowfall - 1, 1e-10, 'surplus de la chute locale');
  near(s.load24, 1 + s.snowfall + s.windIn, 1e-10, 'aucun double compte');
  near(s.windIn24, s.windIn, 1e-10, 'dépôt issu de l’érosion');
  near(s.windSnow24, s.windSnow, 1e-10, 'surplus de la chute');
  near(s.wind24, s.windIn + s.windSnow, 1e-10, 'apports cumulés');
  near(mixed.windFraction, (s.windIn + s.windSnow) / (s.windIn + s.snowfall), 1e-6, 'part du transport');
  const layers = decodeSnapshot(east.at(-1)), j = layers.findIndex(l => l.windSlab);
  assert(j >= 0 && j < layers.length - 1, 'dépôt enfoui');
  near(layers[j].h * layers[j].rho, mixed.h * mixed.rho, 1e-5, 'masse de la couche sous la neige fraîche');
  assert(layers.slice(j + 1).every(l => l.windFraction === 0), 'aucune contribution du vent après accalmie');
  assert(decodeSnapshot(sim.snaps[0].at(-1)).every(l => l.windFraction === 0), 'témoin à plat');
});

test('Vent · une chute redistribuée sur sol nu ne crée aucun dépôt issu de l’érosion', async () => {
  const { indicators } = await import('../js/analysis/ensemble.js');
  const records = [{ t: 0, TA: -6, RH: 90, VW: 8, DW: 270, PSUM: 1, CC: 1 }];
  for (const windTransport of [true, false]) {
    const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, ridgeWind: false, windTransport });
    sim.run(1);
    const s = sim.snaps[sim.cols.findIndex(c => c.id === 'E')][0];
    assert(s.windIn === 0 && s.windIn24 === 0 && s.wind24 === s.windSnow, 'aucune neige à éroder');
    assert(windTransport ? s.windSnow > 0 : s.windSnow === 0, 'redistribution de la chute');
    // La sublimation retire le mélange initial, puis le dépôt de vapeur le dilue.
    const transported = s.windSnow * (1 - s.subl / s.snowfall);
    near(indicators(s).drift, 100 * s.HS * transported / s.SWE, 1e-6, 'épaisseur équivalente');
  }
});

test('Vent · une chute ventée suffit au signal de transport, sans inventer une plaque', async () => {
  const { roseSectors } = await import('../js/ui/rose.js');
  const { simulationCSV } = await import('../js/analysis/export.js');
  const records = Array.from({ length: 25 }, (_, i) =>
    ({ t: i * HOUR, TA: -7, RH: 90, VW: i ? 0 : 15, DW: 270, PSUM: i ? 0 : 10, CC: 1 }));
  for (const windTransport of [true, false]) {
    const sim = new Simulation({ records }, { ...DEFAULT_PARAMS, ridgeWind: false, windTransport });
    sim.run(25);
    const ci = sim.cols.findIndex(c => c.id === 'E'), a = sim.snaps[ci], s = a[0];
    const amount = windTransport ? 6 : 0;
    assert(s.windIn24 === 0 && s.windSnow24 === amount && s.wind24 === amount, 'surplus seul');
    near(s.load24, 10 + amount, 1e-8, 'le surplus est déjà dans la chute');
    assert(a[23].wind24 === amount && a[24].wind24 === 0 && !a[24].problems.includes('wind'), 'sortie exacte à 24 h');
    assert(sim.snaps[0][0].wind24 === 0, 'référence à plat');
    for (const lang of [french, english]) {
      const t = key => key.split('.').reduce((obj, k) => obj[k], lang);
      for (const mode of ['wind24', 'windSlab']) {
        const sector = roseSectors(sim, 0, mode, t)[ci];
        assert(sector.verdict.wind.state === (windTransport ? 'transport' : 'none'), 'aucune interface');
        assert(windTransport ? sector.detail.includes(t('windSignal.duringFall') + ' 6.0') &&
          sector.detail.includes(t('partial')) : sector.off && !sector.color, 'détail du cumul ou transport désactivé');
      }
    }
    const [head, row] = simulationCSV(sim, ci).split('\n').filter(l => !l.startsWith('#')).map(l => l.split(','));
    for (const [k,v] of Object.entries({ wind_in24_mm: 0, wind_snow24_mm: amount, wind24_mm: amount }))
      assert(+row[head.indexOf(k)] === v, 'export ' + k);
  }
});

test('Vent · conservation du traceur, subdivision, érosion, regel et reprise du transport', async () => {
  const { mergeLayers, relayer } = await import('../js/physics/layering.js');
  const { deposit, erode } = await import('../js/physics/wind.js');
  const { refreeze } = await import('../js/physics/water.js');
  const drift = layers => layers.reduce((m, l) => m + l.windFraction * l.M, 0);
  const layers = [mergeLayers(new Layer({ M: 6, h: .03, windSlab: true }),
    new Layer({ M: 9, W: 1, h: .06 }))];
  near(layers[0].windFraction, .4, 1e-12, 'pondération hors eau liquide');
  refreeze(layers[0], PHYS.Lf);
  near(layers[0].windFraction, 6 / 16, 1e-12, 'glace de regel sans origine éolienne');
  relayer(layers, DEFAULT_PARAMS);
  assert(layers.length > 1, 'subdivision');
  near(drift(layers), 6, 1e-12, 'masse transportée après subdivision');
  erode(layers, 2);
  near(drift(layers), 6 * 14 / 16, 1e-12, 'retrait proportionnel');
  const film = [new Layer({ M: 5, h: .02 }), new Layer({ M: .1, h: .0005, windSlab: true }),
    new Layer({ M: 4, h: .02 })];
  relayer(film, DEFAULT_PARAMS);
  assert(film.length === 2 && !film[0].windSlab, 'absorption sans protéger une nouvelle interface');
  near(drift(film), .1, 1e-12, 'masse du film préservée');
  const deposits = [];
  for (const hour of [0, 1, 3]) deposit(deposits, 1, -6, hour * HOUR, 250);
  relayer(deposits, DEFAULT_PARAMS);
  assert(deposits.length === 2 && deposits[0].M === 2, 'deux épisodes distincts après remaillage');
});

test('Vent · même part massique et même problème pour une plaque spontanée ou déclenchée', async () => {
  const { checkNaturalRelease, skierTestSnapshot } = await import('../js/terrain/release.js');
  const r = { Sn: .5, SK: .5, rc: .1, depth: .3, rhoSlab: 170 };
  const stab = { layers: [r], summary: { lwcIdx: 0, weak: 0 } };
  const sim = new Simulation({ records: [{ t: 0 }] }, DEFAULT_PARAMS);
  const col = sim.cols.find(c => c.id === 'E');
  for (const [type, fraction, problem] of [['RG', .8, 'wind'], ['RG', 2/3, 'new'], ['FC', .8, 'persistent']]) {
    col.layers = [new Layer({ type, h: .04, M: 8 }), new Layer({ h: .1, M: 30, age: 100, windSlab: true, windFraction: fraction }),
      new Layer({ h: .2, M: 20, W: 1 })];
    const natural = checkNaturalRelease(col, stab, 0, DEFAULT_PARAMS, 0);
    const snap = sim.snapshot(col, 0, stab, [], 0);
    const skier = skierTestSnapshot(snap, decodeSnapshot(snap), col.slope, col.id, DEFAULT_PARAMS);
    assert(skier.triggered && natural, 'deux départs simulés');
    for (const e of [natural, skier.event]) {
      near(e.windFraction, 30 * fraction / 50, 1e-6, 'part sur toute la plaque');
      near(e.slabRho, 51 / .3, 1e-4, 'eau comprise dans la densité totale');
      assert(e.problem === problem, e.trigger + ' : ' + e.problem + ' au lieu de ' + problem);
    }
  }
});

test('Pellicule enfouie absorbée sans transmettre ses marqueurs ; givre et surface conservés', async () => {
  const { relayer, PELLICLE } = await import('../js/physics/layering.js');
  const host = new Layer({ M: 4, h: 0.02, T: -2, type: 'MF', born: 1 });
  const ice = new Layer({ M: 0.045, W: 0.001, h: 0.00005, T: -1, type: 'IF', frozenCrust: true, refrozen: 0.045, born: 2 });
  const hoar = new Layer({ M: 0.2, h: 0.0008, T: -6, type: 'SH', sh: true, born: 3 });
  const slab = new Layer({ M: 3, h: 0.03, T: -5, type: 'PP', born: 4 });
  const film = new Layer({ M: 0.02, h: 0.0002, T: -5, type: 'DF', windSlab: true, born: 5 });
  const layers = [host, ice, hoar, slab, film];
  const mass = layers.reduce((s, l) => s + l.swe, 0);
  relayer(layers, DEFAULT_PARAMS);
  assert(layers.length === 4 && !layers.includes(ice), 'lentille absorbée');
  assert(layers[0] === host && host.id === 'snow@1' && !host.frozenCrust && host.refrozen === 0, 'marqueurs de l’hôte');
  near(host.M, 4.045, 1e-12, 'glace'); near(host.W, 0.001, 1e-12, 'eau');
  assert(host.T > -2 && host.T < -1, 'chaleur mélangée');
  assert(layers.includes(hoar) && layers.at(-1) === film && film.h < PELLICLE, 'givre et surface conservés');
  near(layers.reduce((s, l) => s + l.swe, 0), mass, 1e-12, 'masse');
});

test('Scénario « givre enfoui » : le nombre de couches reste sous la cible', () => {
  // Avant correction : 97 couches en E et SE pendant la tempête ventée, pour une cible de 60.
  const { start, segments } = presetSegments('buriedHoar');
  const sim = new Simulation(generateScenario(start, segments, 42, DEFAULT_PARAMS), DEFAULT_PARAMS);
  while (!sim.run(240));
  const peak = Math.max(...sim.snaps.flatMap(a => a.map(s => s.n)));
  assert(peak <= DEFAULT_PARAMS.maxLayers, `${peak} couches`);
});

test('Masque de relief : le versant du point n’ombre pas les versants types', async () => {
  const { horizonProfile, RANGES } = await import('../js/terrain/horizon.js');
  // Altitudes au format de l'API : point, puis 16 rayons × 6 distances.
  const dem = (f) => [f(0, 0), ...Array.from({ length: 16 }, (_, i) => RANGES.map(d => f(d * Math.sin(i * Math.PI / 8), d * Math.cos(i * Math.PI / 8)))).flat()];
  const tan35 = Math.tan(35 * Math.PI / 180);
  // Versant nord uniforme de 35° : le terrain monte vers le sud.
  const north = horizonProfile(45.9, 6.4, dem((x, y) => 2000 - y * tan35));
  assert(north.windRelief.every(v => v === 0), 'aucune correction de vent sur un plan incliné');
  near(north.plane.slope, 35, 1e-6, 'pente du versant'); near(north.plane.aspect, 0, 1e-6, 'versant nord');
  near(north.raw[8], 35, 1e-6, 'horizon brut au sud');
  assert(north.angles.every(a => Math.abs(a) < 1e-6) && Math.abs(north.sky - 1) < 1e-9, 'aucun relief au-delà du versant');
  // Replat face à une crête au sud (800 m plus haut, à partir de 2 km) : le masque est conservé.
  const ridge = horizonProfile(45.9, 6.4, dem((x, y) => 2000 + (y < -1500 ? 800 : 0)));
  assert(ridge.windRelief.every(v => v === 0), 'un obstacle lointain affecte uniquement le masque solaire');
  near(ridge.plane.slope, 0, 1e-6, 'replat');
  near(ridge.angles[8], Math.atan2(800, 2000) * 180 / Math.PI, 1e-6, 'crête conservée');
  assert(ridge.angles.every((a, i) => a === ridge.raw[i]), 'replat : masque inchangé');
  // Versant nord sous une paroi qui le dépasse de 600 m à 2 km : seul l'excès compte.
  const wall = horizonProfile(45.9, 6.4, dem((x, y) => 2000 - y * tan35 + (y < -1500 ? 600 : 0)));
  near(wall.angles[8], Math.atan2(600, 2000) * 180 / Math.PI, 1e-6, 'paroi au-delà du versant');
  // Simulation : sur le versant uniforme, le masque ne change plus le soleil reçu par la colonne sud.
  const records = Array.from({ length: 72 }, (_, i) => ({ t: Date.UTC(2025, 11, 20, i), TA: -8, RH: 60, VW: 2, DW: 0, PSUM: i < 12 ? 2 : 0, CC: i < 12 ? 1 : 0 }));
  const p = { ...DEFAULT_PARAMS, latitude: 45.9, longitude: 6.4, windTransport: false, skyView: 1 };
  const sun = (horizon) => { const sim = new Simulation({ records }, { ...p, horizon }); sim.run(72); return sim.snaps[5].reduce((s, x) => s + x.eb.swNet, 0); };
  near(sun(north), sun(undefined), 1e-6, 'colonne sud');
});

test('Soleil de l’heure écoulée, diffuse unique et ombrage', async () => {
  const { slopeSW } = await import('../js/physics/radiation.js');
  const { horizonAt } = await import('../js/terrain/horizon.js');
  const r = { t: Date.UTC(2026, 2, 20, 12), TA: 1, ISWR: 300, solarOffset: -0.5 };
  const sun = new Simulation({records:[r]}, DEFAULT_PARAMS).prepMet(r).sun;
  near(sun.az, sunPosition(r.t - HOUR / 2, DEFAULT_PARAMS.latitude, DEFAULT_PARAMS.longitude).az, 1e-8, 'soleil');
  const sw = slopeSW(300,sun,38,180,0.9,0,85,100);
  near(sw.total, 90 * (1 + Math.cos(38 * Math.PI / 180)) / 2, 1e-8, 'diffus seul');
  near(horizonAt({angles:[0,20,40,60]},315),30,1e-8,'passage au nord');
});

test('Protection des interfaces et identité physique après subdivision', async () => {
  const { relayer } = await import('../js/physics/layering.js');
  const sh = new Layer({ M: 0.2, h: 0.002, type:'SH', sh:true, born:1 });
  const a = [sh, new Layer({M:0.6,h:0.003,type:'DF'}), new Layer({M:40,h:0.2,born:2})];
  relayer(a, DEFAULT_PARAMS);
  assert(a[0] === sh && sh.sh, 'givre conservé');
  const wl = new Layer({M:5,h:0.02,type:'FC',born:3});
  const slab = new Layer({M:45,h:0.3,type:'RG',born:4});
  const half = wl.clone(); half.M /= 2; half.h /= 2;
  const rc = layers => stabilityProfile(layers,38,DEFAULT_PARAMS).layers.at(-2).rc;
  assert(rc([wl,slab]) > 0, 'fissure non nulle');
  near(rc([wl,slab]),rc([half,half.clone(),slab]),1e-8,'rc inchangée');
});

test('Regel avant drainage, chaleur latente et mémoire des cycles', () => {
  const layer = new Layer({ M: 30, h: 0.1, T: -10 });
  const cold = -layer.T * layer.heatCap;
  const drainage = percolate([layer], 1, 900);
  near(drainage + layer.swe,31,1e-8,'masse');
  near(layer.T * layer.heatCap, PHYS.Lf - cold, 1e-7,'énergie');
  assert(layer.W === 0 && layer.cycles === 1,'regel immédiat');
});

test('Gradient thermique selon résistance et pente', async () => {
  const { temperatureGradients } = await import('../js/physics/metamorphism.js');
  const a = [new Layer({M:40,h:0.1,T:-1}),new Layer({M:10,h:0.1,T:-6})];
  const flat = temperatureGradients(a,-6,-1);
  assert(flat[1] > flat[0],'gradient concentré dans la neige isolante');
  near(temperatureGradients(a,-6,-1,60)[1],flat[1]*2,1e-6,'normale');
});

test('Le verdict ignore les départs futurs et le test skieur essaie toutes les interfaces', async () => {
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const { skierTestSnapshot } = await import('../js/terrain/release.js');
  const snap = { t:0, n:0, HS:0, sum:{ weak:-1 } };
  const sim = { cols:[{}, {id:'N',slope:38}], events:[{aspect:'N',t:HOUR}] };
  assert(verdictLevel(sim,1,snap,DEFAULT_PARAMS).level === 'none','pas de fuite temporelle');
  const lay = [{SK:0.5, rc:2, type:3},{SK:0.8,rc:0.1,type:3,h:0.1,rho:200},{h:0.5,rho:200}];
  const res = skierTestSnapshot({t:0,sum:{weak:0,candidates:[0,1]}},lay,38,'N',DEFAULT_PARAMS);
  assert(res.triggered && res.event.weakIndex === 1,'seconde interface');
});

test('Verdict · déclenchement skieur sur la seconde interface et seuils réglables', async () => {
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const { NF, LAYER_FIELDS } = await import('../js/terrain/simulation.js');
  const p = { ...DEFAULT_PARAMS, naturalRelease: false };
  const lay = new Float32Array(3 * NF);
  const set = (j, field, value) => { lay[j * NF + LAYER_FIELDS.indexOf(field)] = value; };
  for (let j = 0; j < 3; j++) {
    set(j, 'h', .2); set(j, 'rho', 200); set(j, 'type', 3);
    set(j, 'SK', .5 + .3 * j); set(j, 'rc', j === 0 ? 2 : .7);
  }
  const snap = { t: 0, n: 3, HS: .6, lay, sum: { weak: 0, candidates: [0,1], SK: .5, rc: 2, snWeak: -1 } };
  const sim = { cols: [{}, { id: 'E', slope: 38 }], snaps: [[], [snap]], events: [], p };
  const v = verdictLevel(sim, 1, snap);
  const scene = releaseScene(sim, 1, 0, 'skier');
  assert(v.natural.state === 'off' && v.level === 'high' && v.key === 'vHigh', 'le test positif impose Instable');
  assert(v.skier.triggered && v.ev.weakIndex === 1 && scene.triggered, 'seconde candidate retenue');
  near(v.ev.depth, scene.depth, 1e-8, 'même profondeur dans la coupe');
  const limited = verdictLevel(sim, 1, snap, { ...p, rcThreshold: .4 });
  assert(limited.level === 'mid' && !limited.skier.triggered, 'propagation limitée');
  sim.cols[1].slope = 25;
  const gentle = verdictLevel(sim, 1, snap);
  assert(gentle.level === 'mid' && gentle.skier.reason === 'slope' && gentle.skier.minSlope === 28, 'pente sous le seuil');
  assert(releaseScene(sim, 1, 0, 'skier').test.reason === 'slope', 'explication commune au simulateur');
  assert(compareLevel('none', 3) === null, 'aucune comparaison sans verdict');
});

test('Verdict · cinq scénarios sur huit expositions à 25°, 38° et 44°', async () => {
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const { roseSectors } = await import('../js/ui/rose.js');
  const { default: fr } = await import('../locales/fr.js');
  const t = key => key.split('.').reduce((obj, k) => obj[k], fr);
  const kinds = new Set();
  let regression = false, skierOnly = false;
  for (const name of ['season', 'buriedHoar', 'windSlab', 'earlyFacets', 'springMelt']) {
    const { start, segments } = presetSegments(name);
    const forcing = generateScenario(start, segments, 42, DEFAULT_PARAMS);
    for (const slope of [25, 38, 44]) {
      const sim = new Simulation(forcing, { ...DEFAULT_PARAMS, slope });
      sim.run(1e6);
      const logged = new Set(sim.events);
      for (let i = 0; i < sim.recs.length; i++) {
        const sectors = roseSectors(sim, i, 'overall', t);
        for (let ci = 1; ci <= 8; ci++) {
          const snap = sim.snaps[ci][i], ev = snap.natural, v = sectors[ci].verdict;
          const where = name + ' ' + slope + '° ' + sim.cols[ci].id + ' h' + i;
          assert(v.natural.event === ev, 'diagnostic horaire ' + where);
          if (ev) {
            kinds.add(ev.kind);
            assert(v.level === (logged.has(ev) ? 'release' : 'high'), 'départ spontané ' + where);
          } else if (v.skier?.triggered) {
            assert(v.level === 'high' && v.ev === v.skier.event, 'test skieur positif ' + where);
            skierOnly = true;
          }
          if (name === 'season' && slope === 44 && sim.cols[ci].id === 'E' && snap.t === Date.UTC(2026, 0, 5, 16)) {
            const direct = verdictLevel(sim, ci, snap);
            const scene = releaseScene(sim, ci, i, 'natural');
            assert(direct.key === 'vOngoing' && direct.level === 'high' && sectors[ci].label === 'Instable', 'cas E, 17 h Paris');
            assert(scene.triggered && scene.event === direct.ev && !logged.has(scene.event), 'relecture hors journal');
            assert(direct.skier.reason === 'noWeak' && snap.load72 < 5, 'absence de couche skieur et faible surcharge');
            regression = true;
          }
        }
      }
      assert(sim.events.length === logged.size, 'journal inchangé');
    }
  }
  assert(regression && skierOnly && kinds.has('slab') && kinds.has('wet'), 'cas de référence couverts');
});

test('Qualité Météo-France, cumuls distincts et température humide', async () => {
  const txt = 'NUM_POSTE;AAAAMMJJHH;T;QT;U;QU;TW;HNEIGEF;HNEIGEFI1;TSNEIGE;DIF;INFRAR\n1;2026121612;9;2;80;9;-1;14;2;-3;36;108';
  const [s] = stationRecords(parseMFHourly(txt,'2026-12-16','2026-12-16'),'1');
  assert(s.TA === null && s.quality.T === 2 && s.quality.U === 9 && s.RH === 80,'qualité');
  assert(s.HN6 === 14 && s.HN1 === 2 && s.TSS === -3 && s.DIF === 100 && s.ILWR === 300,'mesures');
  const { snowFraction } = await import('../js/physics/newsnow.js');
  assert(snowFraction(1.5,{...DEFAULT_PARAMS,phaseLaw:'wetBulb'},80,s.TW) === 1,'TW mesurée');
});

test('Fusion multi-stations et inversion, direction circulaire', async () => {
  const { mergeNetwork } = await import('../js/forcing/network.js');
  const inputs = [1000,1500].map((alt,i) => ({ id:String(i), alt, dist:3, records:[{t:0,TA:i*2,VW:3,DW:i?10:350,PSUM:0}] }));
  const r = mergeNetwork({records:[{t:0,TA:-1}],meta:{altitude:1250}},inputs,-0.0065).records[0];
  near(r.TA,1,1e-8,'interpolation');
  assert(r.lapseRate > 0 && r.PSUMobs && (r.DW<1 || r.DW>359),'inversion');
});

test('Grille horaire, observations absentes et calcul des écarts', async () => {
  const { toHourly } = await import('../js/forcing/importers.js');
  const { Scores } = await import('../js/analysis/validation.js');
  const a = toHourly([0,1,3].map((i,j) => ({t:i*HOUR,TA:i,DW:j===1?350:10,PSUM:2})));
  assert(a.length===4 && a[2].TA===2 && a[2].DW===0 && a[2].interpolated,'heure manquante');
  const scores = new Scores();
  scores.add('HS',20,null); scores.add('HS',10,0); scores.add('HS',0,10);
  const v = scores.report().HS;
  assert(v.n===2 && v.mae===10 && v.bias===0 && v.rmse===10,'métriques');
});

test('Sensibilité reproductible, sans modifier la référence', async () => {
  const { sensitivity } = await import('../js/analysis/ensemble.js');
  const sim = new Simulation({ records:[{ t:0, TA:-5, RH:80, PSUM:10 }] },DEFAULT_PARAMS);
  sim.run(1);
  const go = () => sensitivity(sim,1,0,new AbortController().signal,()=>{},1);
  const a = await go();
  assert(a.length === 2 && a[0].HS !== a[1].HS && JSON.stringify(a)===JSON.stringify(await go()),'variantes');
  assert(sim.recs[0].TA === -5 && sim.recs[0].PSUM === 10,'non destructif');
});

test('Comparaison CSV externe avec décimales françaises, sans combler les trous', async () => {
  const { parseReference, compareStation } = await import('../js/analysis/validation.js');
  const obs = parseReference('time;HS_m;SWE_mm\n1970-01-01T00:00Z;0,35;\n1970-01-01T01:00Z;;10');
  const sim = new Simulation({records:[{t:0,TA:2},{t:HOUR,TA:2}]},DEFAULT_PARAMS);
  sim.run(2);
  const r = compareStation(sim,obs,1);
  assert(r.metrics.HS_cm.n===1 && r.metrics.HS_cm.bias===-35 && r.metrics.SWE_mm.bias===-10, 'appariement');
});

test('BERA à midi civil en France en été comme en hiver', async () => {
  const { parisNoon } = await import('../js/forcing/bra.js');
  assert(parisNoon('2026-04-04')===Date.UTC(2026,3,4,10) && parisNoon('2026-01-04')===Date.UTC(2026,0,4,11),'midi');
});

test('Les champs météo mesurés sont traçables même en cas de valeurs identiques', () => {
  const f = mergeStation({meta:{altitude:1700},records:[{t:0,P:90000,TA:0}]},
    {id:'test',alt:1400,records:[{t:0,P:90000,TA:1,ILWR:300,ISWR:250,DIF:120}]});
  const r = f.records[0];
  assert(r.provenance.ILWR === 'test' && !r.provenance.P && r.DIF === 120, 'origine');
});

test('Export horaire relu comme référence externe', async () => {
  const { simulationCSV } = await import('../js/analysis/export.js');
  const { parseReference, compareStation } = await import('../js/analysis/validation.js');
  const sim = new Simulation({records:[{t:0,TA:-5,PSUM:12},{t:HOUR,TA:-2,PSUM:3}]},DEFAULT_PARAMS);
  sim.run(2);
  const csv = simulationCSV(sim,1);
  const lines = csv.split('\n').filter(l => !l.startsWith('#'));
  assert(new Set(lines.map(l => l.split(',').length)).size === 1,'colonnes alignées');
  const report = compareStation(sim,parseReference(csv),1);
  assert(report.metrics.HS_cm.n === 2 && report.metrics.HS_cm.mae <= 0.051,'arrondi au millimètre');
});

test('Plaque à vent · distinguer dépôt, structure et rupture, même sur une couche persistante', async () => {
  const { windSlabSignal } = await import('../js/terrain/release.js');
  const { avalancheProblem } = await import('../js/mechanics/stability.js');
  const sum = { weak: 0, snWeak: -1, candidates: [0] };
  const layers = profileFixture([{ type: GRAIN.SH.code }, { h: .15, age: 100, windFraction: .8 }, { h: .15, windFraction: 0 }]);
  function signal(deposit, skier, natural) {
    const problems = avalancheProblem(layers, sum, 0, deposit);
    return windSlabSignal({ sum, problems, natural }, layers, DEFAULT_PARAMS, skier);
  }
  assert(signal(5).state === 'none', 'seuils stricts à 5 kg/m² et 40 % sur la plaque entière');
  assert(signal(6).state === 'transport', 'une couche éolienne seule ne suffit pas');
  layers[2] = { ...layers[2], rho: 100 };
  const slab = signal(0);
  assert(slab.state === 'slab' && slab.weakIndex === 0 && !slab.recent, 'plaque sans transport récent');
  near(slab.fraction, .8 * 2 / 3, 1e-6, 'pondération par la masse solide');
  const event = { kind: 'slab', problem: 'persistent', weakIndex: 0, windFraction: slab.fraction };
  assert(signal(0, { event, triggered: false }).state === 'slab', 'critères skieur non réunis');
  const triggered = signal(6, { event, triggered: true });
  assert(triggered.state === 'skier' && triggered.recent && event.problem === 'persistent', 'deux signaux, cause conservée');
  assert(signal(0, null, event).state === 'natural', 'départ spontané');
  const removed = signal(0, null, { ...event, removed: true });
  assert(removed.state === 'released' && removed.weakIndex == null, 'aucune accolade après retrait');
  assert(signal(0, null, { ...event, kind: 'wet' }).state !== 'natural', 'départ humide distinct');
});

test('Plaque mixte · compter la neige encore en place au-dessus de la bonne interface', async () => {
  const { windSlabSignal } = await import('../js/terrain/release.js');
  const sum = { weak: 0, candidates: [0], snWeak: -1 };
  const signal = (cover, indices = sum) => windSlabSignal({ sum: indices, problems: ['wind'] },
    profileFixture([{ windFraction: 1 }, ...cover]), DEFAULT_PARAMS);
  const mixed = { h: .2, rho: 100, windFraction: .30, age: 12 };
  const slab = signal([mixed]);
  assert(slab.state === 'slab' && slab.origin === 'mixed' && slab.weakIndex === 0, '6 kg/m², sans rupture');
  assert(signal([{ ...mixed, h: .1 }, { ...mixed, h: .1 }]).origin === 'mixed', 'invariance à la subdivision');
  for (const patch of [{ age: 72 }, { water: 8 }, { windFraction: .25 }, { windFraction: 0 },
    { h: .09, rho: 300 }, { rho: 90, h: .3 }]) {
    assert(signal([{ ...mixed, ...patch }]).state === 'transport', 'transport seul ' + JSON.stringify(patch));
  }
  const half = { ...mixed, h: .1 };
  assert(signal([half, { water: 6 }, half]).state === 'transport', 'ne pas réunir des apports séparés par de la neige mouillée');
  assert(signal([mixed], { weak: -1, snWeak: 0 }).state === 'transport', 'minimum de Sn isolé');
  assert(signal([mixed, { windFraction: 0 }], { weak: 1, snWeak: -1 }).state === 'transport', 'apport sous la rupture exclu');
});

test('Plaque mixte · même diagnostic pour le skieur et le départ naturel, cause persistante conservée', async () => {
  const { checkNaturalRelease, skierTestSnapshot, windSlabSignal } = await import('../js/terrain/release.js');
  const { verdictMessage, windLabel } = await import('../js/ui/verdict.js');
  const sim = new Simulation({ records: [{ t: 0 }] }, DEFAULT_PARAMS);
  const col = sim.cols[1];
  const stab = { layers: [{ Sn: .5, SK: .5, rc: .1, depth: .2, rhoSlab: 150 }], summary: { weak: 0, lwcIdx: 0 } };
  for (const type of ['SH', 'RG']) {
    col.layers = [new Layer({ type, h: .1, M: 10 }), new Layer({ h: .2, M: 30, windFraction: .375, age: 36 })];
    const natural = checkNaturalRelease(col, stab, 0, DEFAULT_PARAMS, 0);
    const snap = sim.snapshot(col, 0, stab, [], 0), layers = decodeSnapshot(snap);
    const test = skierTestSnapshot(snap, layers, col.slope, col.id, sim.p);
    assert(test.triggered && natural, 'critères mécaniques réunis');
    for (const ev of [natural, test.event]) {
      assert(ev.windOrigin === 'mixed' && ev.problem === (type === 'SH' ? 'persistent' : 'wind'), 'cause du départ');
      near(ev.windFraction, .375, 1e-6, 'la fraction reste une mesure de provenance');
    }
    const wind = windSlabSignal(snap, layers, sim.p, test);
    assert(wind.state === 'skier' && !wind.recent, 'plaque conservée hors de la fenêtre de transport');
    assert(windSlabSignal(snap, layers, sim.p, test, natural).state === 'natural', 'rupture spontanée prioritaire');
    const removed = windSlabSignal(snap, [], sim.p, null, { ...natural, removed: true });
    assert(removed.state === 'released' && removed.weakIndex == null, 'aucune interface après retrait');
    for (const lang of [french, english]) {
      const t = key => key.split('.').reduce((obj, k) => obj[k], lang);
      assert(windLabel(wind, t) === lang.windSignal.mixed.skier, 'libellé de la plaque mixte');
      assert(verdictMessage({ key: 'vHigh', ev: test.event, wind }, 72, t) ===
        lang.vWindLoaded.replace('{depth}', Math.round(test.event.depth * 100)), 'message skieur');
    }
  }
});

test('Plaque à vent · le test skieur et la rosace gardent la plaque après la fin du transport', async () => {
  const { roseSectors, roseLegend, roseTip } = await import('../js/ui/rose.js');
  const t = key => key.split('.').reduce((obj, k) => obj[k], french);
  const { start, segments } = presetSegments('windSlab');
  const sim = new Simulation(generateScenario(start, segments, 42, DEFAULT_PARAMS), DEFAULT_PARAMS);
  const idx = sim.recs.findIndex(r => r.t === Date.UTC(2026, 1, 13, 18));
  sim.run(idx + 1);
  const sectors = roseSectors(sim, idx, 'windSlab', t);
  const north = sectors[1], { wind, skier } = north.verdict;
  assert(north.snap.wind24 < 5 && !wind.recent && wind.state === 'skier', 'dépôt devenu inférieur au seuil');
  assert(skier.triggered && wind.weakIndex === skier.event.weakIndex, 'même rupture sur le profil');
  const slab = sim.cols[1].layers.slice(wind.weakIndex + 1);
  const solid = slab.reduce((m,l) => m + l.M, 0), transported = slab.reduce((m,l) => m + l.M * l.windFraction, 0);
  near(wind.fraction, transported / solid, 1e-6, 'mesure sur la coupe physique avant encodage');
  near(wind.fraction, .47159, .002, 'part éolienne de la plaque');
  assert(north.label === 'Skieur' && roseLegend('windSlab', sectors, t).includes(north.color), 'secteur et légende');
  assert(roseTip(north, '', t).includes('47 %'), 'composition de la plaque');
  assert(roseSectors(sim, idx, 'overall', t)[1].verdict.level === 'high', 'verdict global inchangé');
});

test('Rose · verdict humide au sud-ouest avec huit indices skieur absents', async () => {
  const { roseSectors, roseLegend, roseTip } = await import('../js/ui/rose.js');
  const { verdictLevel } = await import('../js/mechanics/verdict.js');
  const { default: fr } = await import('../locales/fr.js');
  const t = key => key.split('.').reduce((obj, k) => obj[k], fr);
  const { start, segments } = presetSegments('windSlab');
  const sim = new Simulation(generateScenario(start, segments, 42, DEFAULT_PARAMS), DEFAULT_PARAMS);
  // Le cas d'origine (S, 13 h, « Instable ») venait d'une pellicule soufflée de moins de 0.1 mm
  // à 7.7 % d'eau, artefact corrigé : la neige qui tombe rejoint la plaque en formation.
  const idx = sim.recs.findIndex(r => r.t === Date.UTC(2026, 1, 6, 15));
  assert(idx >= 0, 'heure du cas de régression');
  sim.run(idx + 1);
  const all = roseSectors(sim, idx, 'overall', t);
  const skier = roseSectors(sim, idx, 'SK', t);
  assert(skier.slice(1).every(s => s.color === null && s.detail === fr.rose.noLayer), 'SK indisponible');
  const southWest = all.find(s => s?.id === 'SW');
  assert(southWest.label === 'Fragile' && southWest.color && southWest.verdict.key === 'vWetSurf', 'verdict humide visible');
  assert(roseTip(southWest, 'Accumulation', t).includes('Fragile'), 'infobulle');
  assert(roseLegend('overall', all, t).includes(southWest.color), 'couleur de la légende');
  for (let ci = 1; ci <= 8; ci++) {
    const v = verdictLevel(sim, ci, sim.snaps[ci][idx], sim.p);
    assert(all[ci].verdict.level === v.level && skier[ci].verdict.key === v.key, 'verdict commun');
  }
  assert(roseSectors(sim, idx, 'wet', t)[6].label === '2.5', 'eau liquide en %');
  for (const [ci, a] of sim.snaps.entries()) {
    if (!ci) continue;
    for (let i = 0; i <= idx; i++) {
      const window = a.slice(Math.max(0, i - 23), i + 1);
      near(a[i].windIn24, window.reduce((s, x) => s + x.windIn, 0), 1e-8, 'redépôt glissant');
      near(a[i].windSnow24, window.reduce((s, x) => s + x.windSnow, 0), 1e-8, 'surplus glissant');
      near(a[i].wind24, a[i].windIn24 + a[i].windSnow24, 1e-8, 'apport éolien glissant');
    }
  }
});

test('Rose · valeurs physiques, absence de neige et départ récent', async () => {
  const { roseSectors, roseLegend, roseTip } = await import('../js/ui/rose.js');
  const { default: en } = await import('../locales/en.js');
  const t = key => key.split('.').reduce((obj, k) => obj[k], en);
  const snap = {t: 0, HS: 0.6, n: 0, sum: { weak: 0, snWeak: 0, SK: 1.5, Sn: 1.8, rc: 0.37, lwcSurf: 0.5 }, hn72: 0.52, wind24: 12.5};
  const sim = { cols: [{}, {id:'N',slope:38}], snaps: [[],[snap]], events: [], p: DEFAULT_PARAMS };
  const get = mode => roseSectors(sim, 0, mode, t)[1];
  for (const [mode, label] of Object.entries({SK:'1.50',Sn:'1.80',rc:'37',wet:'1.5',hn72:'52.0',wind24:'12.5'})) {
    const s = get(mode);
    assert(s.color && s.label === label, mode);
    assert(!roseLegend(mode, [s], t).includes('undefined') && !roseTip(s, 'Test', t).includes('undefined'), 'traductions');
  }
  snap.HS = 0;
  assert(!get('overall').color, 'peu de neige');
  sim.events.push({aspect:'N',t:HOUR});
  assert(!get('overall').recent, 'pas de départ futur');
  snap.t = HOUR;
  assert(get('overall').label === 'Release' && get('overall').recent, 'départ même après retrait');
  snap.t += HOUR;
  assert(get('overall').recent && !get('overall').color, 'historique et verdict courant distincts');
  snap.t += 23 * HOUR;
  assert(!get('overall').recent, 'fin du rappel');
});
