import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, gzipSync } from 'node:zlib';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildDepartment } from '../scripts/build-mf.js';
import { searchHourly } from '../js/forcing/stationArchive.js';
import { parseMFHourly, stationRecords, stationsNear } from '../js/forcing/meteofrance.js';
import { DEFAULT_PARAMS } from '../js/core/constants.js';
import { generateScenario, presetSegments } from '../js/forcing/scenarios.js';
import { Simulation, decodeSnapshot } from '../js/terrain/simulation.js';
import { layerData, packHistory } from '../js/terrain/history.js';
import { appendBatch, runSimulation } from '../js/terrain/runSimulation.js';
import { simulationCSV } from '../js/analysis/export.js';
import { sharedProject, encodeProject, decodeProject } from '../js/ui/shareProject.js';
import { stationNetwork } from '../js/ui/project.js';
import { closestHour, projectChanges } from '../js/ui/projectEdits.js';
import { createSiteHorizon } from '../js/ui/siteHorizon.js';
import { massifAt } from '../js/forcing/massifs.js';
import { fetchLandmark, nearestLandmark } from '../js/forcing/landmarks.js';
import { bulletinPeriod, bulletinPoints, fetchBulletins, snowReference } from '../js/forcing/bra.js';
import { weatherSeries } from '../js/ui/weatherSeries.js';

test('Lieu · privilégie le relief proche et ignore les commerces et les communes', () => {
  const poi = (toponym, type, distance) => ({ properties: { toponym, category: [type], distance } });
  const other = [poi('La Clusaz', 'administratif', 5), poi('Le Col', 'restaurant', 12), poi('Aiguille', 'pic', 501)];
  assert.equal(nearestLandmark(other), undefined);
  const places = [...other, poi('Trou de la Mouche', 'col', 469), poi('Combe de Paccaly', 'vallée', 259)];
  assert.deepEqual(nearestLandmark(places), { name: 'Combe de Paccaly', distance: 259 });
  assert.equal(nearestLandmark([...places, poi('Tête de Paccaly', 'sommet', 82)]).name, 'Tête de Paccaly');
});

test('Lieu · recherche IGN centrée sur le clic et limitée à 500 m', async t => {
  const controller = new AbortController();
  const request = t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('index'), 'poi');
    assert.deepEqual(JSON.parse(params.get('searchgeom')), { type: 'Circle', coordinates: [6.51, 45.92], radius: 500 });
    assert.equal(signal, controller.signal);
    return Response.json({ features: [] });
  });
  assert.equal(await fetchLandmark({ latitude: 45.92, longitude: 6.51 }, controller.signal), undefined);
  assert.equal(await fetchLandmark({ latitude: 47, longitude: -120 }), undefined);
  assert.equal(request.mock.callCount(), 1);
});

test('BERA · associe la carte au massif sans rabattre les points hors couverture', () => {
  for (const [latitude, longitude, name] of [
    [45.89, 6.48, 'Aravis'], [45.9, 6.9, 'Mont-Blanc'], [45.16, 5.98, 'Belledonne'],
    [42.32, 8.98, 'Cinto Rotondo'], [42.9, 0.12, 'Haute-Bigorre'], [48, 2, ''],
  ]) assert.equal(massifAt({ latitude, longitude }), name);
});

test('BERA · dernière hauteur du matin, jours valables, cache et nouvelle tentative', async t => {
  let published = false;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    const date = url.includes('/01/05/') ? '05' : '06';
    if (date === '06' && !published) return new Response('', { status: 404 });
    if (url.endsWith('/xml/')) return new Response('<a href="Aravis_202501' + date + '150000.xml">XML</a>');
    return new Response(`<BULLETINS_NEIGE_AVALANCHE MASSIF="Aravis" DATEVALIDITE="2025-01-0${Number(date) + 1}">
      <ENNEIGEMENT DATE="2025-01-${date}"><NIVEAU ALTI="1800" N="100" S="60"/><NIVEAU ALTI="2200" N="140" S="80"/></ENNEIGEMENT>
    </BULLETINS_NEIGE_AVALANCHE>`);
  });
  const load = () => bulletinPeriod('Aravis', '2025-01-06', '2025-01-06');
  const first = await load();
  assert.equal(first.failed, 0);
  assert.equal(first.snow.length, 0);
  published = true;
  const { bulletins, snow } = await load();
  assert.deepEqual(bulletins.map(b => b.valid), ['2025-01-06']);
  assert.equal(requests.filter(url => url.includes('/01/05/xml/')).length, 2);
  assert.deepEqual(bulletinPoints(snow, 2000, 'NE'), [{ t: Date.parse('2025-01-06T06:00:00Z'), HS: 1.2, altitude: 2000 }]);
  assert.equal(bulletinPoints(snow, 2000, 'S')[0].HS, 0.7);
  assert.deepEqual(bulletinPoints(snow, 2300, 'S'), [{ t: Date.parse('2025-01-06T06:00:00Z'), HS: 0.8, altitude: 2200 }]);
});

test('BERA · altitude de référence au-dessus et en dessous des niveaux publiés', () => {
  const levels = [{ alt: 2000, N: 90, S: 70 }, { alt: 1000, N: 0, S: 0 }, { alt: 1500, N: 50, S: 30 }];
  assert.deepEqual(snowReference(levels, 2150, 'N'), { altitude: 2000, cm: 90 });
  assert.deepEqual(snowReference(levels, 2150, 'SE'), { altitude: 2000, cm: 70 });
  assert.deepEqual(snowReference(levels, 2150, 'FLAT'), { altitude: 2000, cm: 80 });
  assert.deepEqual(snowReference(levels, 800, 'W'), { altitude: 1000, cm: 0 });
  assert.deepEqual(snowReference(levels, 1750, 'NE'), { altitude: 1750, cm: 70 });
  assert.deepEqual(snowReference(levels, 2000, 'N'), { altitude: 2000, cm: 90 });
});

test('BERA · niveaux absents par orientation et altitude variable dans la fenêtre météo', () => {
  const levels = [{ alt: 1500, N: 50, S: 30 }, { alt: 2000, N: 90, S: null }];
  assert.deepEqual(snowReference(levels, 2150, 'SW'), { altitude: 1500, cm: 30 });
  assert.deepEqual(snowReference(levels, 2150, 'E'), { altitude: 1500, cm: 40 });
  assert.equal(snowReference(levels.slice(1), 2150, 'E'), null);
  assert.equal(snowReference([], 2150, 'N'), null);
  const points = bulletinPoints([
    { date: '2026-12-17', levels: levels.slice(0, 1) },
    { date: '2026-12-18', levels },
  ], 2150, 'N');
  const sim = { t0: Date.parse('2026-12-17'), metLog: Array(48), events: [] };
  const series = weatherSeries(sim, 1, points);
  assert.deepEqual([...series.braAltitudes], [[6, 1500], [30, 2000]]);
  assert.deepEqual([...series.bra], [[6, 50], [30, 90]]);
  const clipped = weatherSeries({ ...sim, t0: Date.parse('2026-12-18'), metLog: Array(24) }, 1, points);
  assert.deepEqual([...clipped.braAltitudes], [[6, 2000]]);
});

test('BERA · changer de projet arrête les requêtes en cours et les jours en attente', async t => {
  const controller = new AbortController();
  let calls = 0, progress = 0;
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    calls++;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  const result = fetchBulletins('Bauges', '2025-01-01', '2025-02-01', () => progress++, controller.signal);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(calls, 4);
  assert.equal(progress, 0);
});

test('BERA · un jour en erreur reste distinct d’une archive absente', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response('', { status: url.includes('/01/05/') ? 503 : 404 }));
  const data = await bulletinPeriod('Bauges', '2025-01-06', '2025-01-06');
  assert.equal(data.failed, 1);
  assert.deepEqual(data.snow, []);
});

const sharedSession = {
  name: 'Crête des Écrins 🏔', place: 'Col du Lautaret', massif: 'Oisans',
  params: { ...DEFAULT_PARAMS, altitude: 2058, slope: 36, omPrecipCorrection: true, omPrecipFactor: 1.35 },
  multi: true, window: { mode: 'custom', from: '2026-01-06', to: '2026-01-11' },
};
const focus = {
  idx: 71, ci: 5, view: 'snow', colorBy: 'T', section: 'profile', simplified: false, depth: 0.1,
  roseMode: 'windSlab', windHatch: false,
  zoom: { time: { start: 0.2, size: 0.5 }, height: { start: 0.1, size: 0.25 } },
};

test('Partage · site, fenêtre, stations et corrections sans les observations ni les URL', async () => {
  const forcing = {
    meta: { source: 'open-meteo-archive + Météo-France', url: 'https://example.org/', network: [{ id: '74001' }, { id: '73002' }] },
    records: [{ t: Date.parse('2026-01-05'), TA: -10 }, { t: Date.parse('2026-01-12T23:00Z'), TA: 1 }],
  };
  const project = sharedProject({ ...sharedSession, forcing }, focus);
  const hash = await encodeProject(project);
  assert.match(hash, /^#p=1[zu]\.[\w-]+$/);
  assert.ok(hash.length < 1500);
  const copy = await decodeProject(hash);
  assert.deepEqual(copy, project);
  const near = sharedProject({ ...sharedSession, forcing, placeDistance: 120 }, focus);
  assert.equal((await decodeProject(await encodeProject(near))).placeDistance, 120);
  await assert.rejects(encodeProject({ ...near, placeDistance: -1 }));
  assert.deepEqual(copy.stations, ['74001', '73002']);
  assert.deepEqual([copy.start, copy.end], ['2026-01-05', '2026-01-12']);
  assert.deepEqual({ ...DEFAULT_PARAMS, ...copy.params }, sharedSession.params);
  assert.equal(copy.forcing, undefined);
  assert.equal(JSON.stringify(copy).includes('example.org'), false);
  forcing.meta = { source: 'open-meteo-forecast' };
  assert.deepEqual(sharedProject({ ...sharedSession, forcing }, focus).stations, []);
  forcing.meta.station = { id: '00123' };
  assert.deepEqual(sharedProject({ ...sharedSession, forcing }, focus).stations, ['00123']);
  for (const source of ['csv', 'smet']) {
    assert.equal(sharedProject({ ...sharedSession, forcing: { meta: { source } } }, focus), null);
  }
});

test('Horizon · une requête par point, réponse tardive ignorée et partage du masque', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise(resolve => {
    const latitudes = new URL(url).searchParams.get('latitude').split(',');
    assert.equal(latitudes.length, 97);
    requests.push({ signal, resolve, latitude: Number(latitudes[0]) });
  }));
  const state = { p: { ...sharedSession.params }, horizonStatus: 'idle' };
  const horizon = createSiteHorizon(state, () => {});
  const first = horizon.ensure();
  assert.equal(horizon.ensure(), first);
  assert.equal(requests.length, 1);
  horizon.reset();
  assert.ok(requests[0].signal.aborted);
  state.p.latitude = 46;
  const second = horizon.ensure();
  assert.equal(requests[1].latitude, 46);
  requests[1].resolve(Response.json({ elevation: Array(97).fill(2000) }));
  await second;
  requests[0].resolve(Response.json({ elevation: Array(97).fill(1500) }));
  await first;
  assert.equal(state.horizonStatus, 'ready');
  assert.equal(state.p.horizon.lat, 46);
  assert.equal(state.p.horizon.sky, 1);
  await horizon.ensure();
  assert.equal(requests.length, 2);

  const forcing = { meta: { source: 'open-meteo' },
    records: [{ t: Date.parse('2026-01-05') }, { t: Date.parse('2026-01-12') }] };
  const share = () => sharedProject({ ...sharedSession, params: state.p, horizonStatus: state.horizonStatus, forcing }, focus);
  const active = share();
  assert.deepEqual((await decodeProject(await encodeProject(active))).params.horizon, state.p.horizon);
  const relief = { ...active, params: { ...active.params, terrainWind: true } };
  assert.equal((await decodeProject(await encodeProject(relief))).params.terrainWind, true);
  for (const windRelief of [[], Array(16).fill(1.1), Array(16).fill(null)]) {
    const params = { ...relief.params, horizon: { ...state.p.horizon, windRelief } };
    await assert.rejects(encodeProject({ ...relief, params }));
  }
  await assert.rejects(encodeProject({ ...active, horizonStatus: 'off' }));
  for (const phase of ['off', 'failed']) {
    horizon.reset(phase);
    await horizon.ensure();
    assert.equal(requests.length, 2);
    const copy = await decodeProject(await encodeProject(share()));
    assert.equal(copy.horizonStatus, phase);
    assert.equal(copy.params.horizon, undefined);
  }
});

test('Relief du vent · ancien lien, conservation du masque hors ligne et respect de la désactivation', async t => {
  const h = { lat: 46, lon: 6, sky: 0.9, plane: { slope: 3, aspect: 12 }, angles: Array(16).fill(12) };
  const legacy = { ...sharedSession, params: { ...sharedSession.params, horizon: h },
    forcing: { meta: { source: 'open-meteo' }, records: [{ t: Date.parse('2026-01-05') }, { t: Date.parse('2026-01-12') }] } };
  const active = await decodeProject(await encodeProject(sharedProject(legacy, focus)));
  assert.deepEqual(active.params.horizon, h);
  const state = { p: { ...active.params, latitude: 46, longitude: 6, altitude: 2300 }, horizonStatus: 'ready' };
  const horizon = createSiteHorizon(state, () => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ elevation: Array(97).fill(2300) }));
  fetch.mock.mockImplementationOnce(async () => { throw Error('offline'); });
  await horizon.upgrade();
  assert.deepEqual(state.p.horizon, h);
  await horizon.upgrade();
  assert.deepEqual(state.p.horizon.windRelief, Array(16).fill(0));
  await horizon.upgrade();
  horizon.reset('off');
  await horizon.upgrade();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(state.horizonStatus, 'off');
});

test('Horizon · délai dépassé, données incomplètes, nouvel essai et désactivation', async t => {
  const state = { p: { ...DEFAULT_PARAMS }, horizonStatus: 'idle' };
  const horizon = createSiteHorizon(state, () => {}, 20);
  const request = t.mock.method(globalThis, 'fetch', (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  await horizon.ensure();
  assert.equal(state.horizonStatus, 'failed');
  assert.equal(state.p.horizon, undefined);
  assert.equal(horizon.pending, undefined);
  horizon.reset();
  const canceled = horizon.ensure();
  horizon.reset('off');
  await canceled;
  assert.equal(state.horizonStatus, 'off');
  horizon.reset();
  request.mock.mockImplementation(async () => Response.json({ elevation: [2100] }));
  await horizon.ensure();
  assert.equal(state.horizonStatus, 'failed');
  horizon.reset();
  request.mock.mockImplementation(async () => Response.json({ elevation: Array(97).fill(2100) }));
  await horizon.ensure();
  assert.equal(state.horizonStatus, 'ready');
  assert.equal(state.p.horizon.angles.length, 16);
});

test('Partage · le réseau garde son témoin et son ordre, même après reclassement', () => {
  const nearby = ['B', 'C', 'A', 'D'].map(id => ({ id, cover: { T: 1 } }));
  const ids = ['A', 'D', 'B'];
  assert.deepEqual(stationNetwork(nearby, 'A', true, ids).map(s => s.id), ids);
  assert.equal(stationNetwork(nearby.slice(0, 3), 'A', true, ids), null);
  assert.deepEqual(stationNetwork(nearby, 'A', true).map(s => s.id), ['A', 'B', 'C', 'D']);
  assert.deepEqual(stationNetwork(nearby, 'A', false).map(s => s.id), ['A']);
});

test('Partage · un scénario modifié régénère la même météo et la même vue', async () => {
  const { start, segments } = presetSegments('buriedHoar');
  segments[0].HN = 43;
  const seed = 25;
  const forcing = generateScenario(start, segments, seed, sharedSession.params);
  const project = sharedProject({ ...sharedSession, start, segments, preset: 'custom', seed, forcing }, focus);
  const copy = await decodeProject(await encodeProject(project));
  assert.deepEqual(copy.focus, focus);
  assert.deepEqual(copy.window, sharedSession.window);
  assert.deepEqual(generateScenario(copy.start, copy.segments, copy.seed, { ...DEFAULT_PARAMS, ...copy.params }), forcing);
});

test('Partage · rejet des liens tronqués, paramètres inattendus et calculs hors limites', async () => {
  const raw = value => '#p=1u.' + Buffer.from(JSON.stringify(value)).toString('base64url');
  const api = { ...sharedSession, src: 'api', start: '2026-01-05', end: '2026-01-12', stations: [], focus };
  const safe = await decodeProject(raw({ ...api, forcing: { records: [{}] } }));
  assert.equal(safe.forcing, undefined);
  for (const change of [
    { stations: ['https://example.org'] }, { start: '2025-02-29' }, { end: '2056-01-01' },
    { params: { longitude: 181 } }, { params: { maxLayers: 1e6 } }, { params: { altitude: '" onfocus="' } },
    { params: { unknown: true } }, { focus: { ...focus, ci: -1 } }, { focus: { ...focus, zoom: {} } },
    { src: 'scenario', seed: 1, preset: 'custom', segments: [{ type: 'clear', days: 1e7 }] },
  ]) await assert.rejects(decodeProject(raw({ ...api, ...change })));
  await assert.rejects(decodeProject('#p=1z.' + deflateSync(' '.repeat(50000) + JSON.stringify(api)).toString('base64url')));
  await assert.rejects(decodeProject((await encodeProject(api)).slice(0, -6)));
  await assert.rejects(decodeProject('#p=2u.broken'));
});

test('Édition · rétablir les valeurs initiales désactive le recalcul', () => {
  const project = {
    state: { p: { slope: 38, altitude: 2150 }, src: 'api', window: { mode: 'all' } },
    values: { apiStart: '2026-11-01', apiEnd: '2026-12-20', projectName: 'Aravis' },
  };
  const draft = structuredClone(project);
  const changes = () => projectChanges(project, draft, k => k);
  assert.deepEqual(changes(), []);
  draft.state.p.slope = 33;
  assert.match(changes()[0], /38° → 33°/);
  draft.state.p.slope = 38;
  draft.values.stationSort = 'dist';
  assert.deepEqual(changes(), []);
  draft.values.apiStart = '2026-12-14';
  assert.match(changes()[0], /50 → 7/);
  draft.values.apiStart = '2026-11-01';
  draft.state.stationChoice = 'auto';
  assert.deepEqual(changes(), ['mfTitle']);
  draft.state.p.altitude = null;
  assert.equal(changes().length, 2);
});

test('Édition · conserver l’heure absolue ou la rapprocher de la nouvelle période', () => {
  const hours = [10, 11, 12, 13].map(h => ({ t: Date.UTC(2026, 11, 20, h) }));
  const time = hours[2].t;
  assert.equal(closestHour(hours.slice(1), time), 1);
  assert.equal(closestHour(hours.slice(3), time), 0);
  assert.equal(closestHour(hours.slice(0, 2), time), 1);
});

test('Carte · validation anticipée, point remplacé, erreur et nouvel essai', async t => {
  const nodes = {};
  const getElementById = id => nodes[id] ??= { setAttribute() {}, toggleAttribute() {} };
  for (const [name, value] of Object.entries({ document: { getElementById }, localStorage: { getItem: () => 'fr' } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  const { createQuickStart } = await import('../js/ui/quickStart.js');
  const pending = [];
  let launches = 0;
  const quick = createQuickStart({
    state: { p: { latitude: 45, longitude: 6, slope: 38, altitude: 1900 }, apiForcing: { meta: {} } },
    range: () => ({ start: '2026-11-01', end: '2026-12-19' }),
    prepare: () => new Promise(resolve => pending.push(resolve)),
    launch: () => launches++,
  });
  t.after(() => quick.close());
  const button = nodes.analyzeBtn;
  quick.paint();
  assert.ok(button.disabled);
  quick.picked(true);
  button.onclick();
  assert.equal(pending.length, 0);
  quick.picked(false, 1900);
  button.onclick();
  assert.equal(pending.length, 1);
  quick.picked(true);
  pending.shift()(true);
  await Promise.resolve();
  assert.equal(launches, 0);
  quick.picked(false, null);
  assert.ok(button.disabled);
  assert.ok(button.hidden);
  assert.equal(nodes.retryAltitude.hidden, false);
  assert.equal(nodes.customizeBtn.textContent, 'Saisir l’altitude');
  quick.picked(true);
  quick.picked(false, 1800);
  assert.equal(button.hidden, false);
  assert.ok(nodes.retryAltitude.hidden);
  button.onclick();
  pending.shift()(false);
  await Promise.resolve();
  assert.equal(launches, 0);
  assert.ok(!button.disabled);
  button.onclick();
  pending.shift()(true);
  await Promise.resolve();
  assert.equal(launches, 1);
  assert.equal(nodes.quickWeather.textContent, 'Open-Meteo seul');
});

const query = { start: '2026-01-31', end: '2026-02-01', near: { lat: 45.9, lon: 6.5, km: 40 } };
const base = 'https://test.invalid/mf/';
const source = 'https://test.invalid/H_74_2025-2026.csv.gz';
const csv = ['NUM_POSTE;NOM_USUEL;LAT;LON;ALTI;AAAAMMJJHH;T;QT;RR1;QRR1;NEIGETOT;QNEIGETOT;FF;DD'];
for (const [id, lat] of [['74000001',45.91],['74000002',46],['74000003',48]]) {
  for (const date of ['20260130','20260131','20260201','20260202']) {
    for (let h = 0; h < 24; h++) {
      csv.push([id, 'Test', lat, 6.5, 1470, date + String(h).padStart(2,'0'), '-3,5', h === 2 ? 3 : 1,
        h % 2, h === 5 ? 2 : 9, 52, 1, 2, 110].join(';'));
    }
  }
}
const text = csv.join('\r\n'), raw = gzipSync(text);
const rows = parseMFHourly(text, query.start, query.end);

test('Archive MF · deux mois partiels, qualité et station à la demande, repli sans doublons', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'avalaaaanche-mf-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const requests = [];
  let corrupt = false;
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    if (url === source) return new Response(raw);
    if (url.includes('data.gouv.fr')) return Response.json({ resources: [{ url: source }] });
    assert.ok(url.startsWith(base));
    if (corrupt && url.endsWith('.csv.gz')) return new Response('incomplet');
    return new Response(await readFile(join(dir, url.slice(base.length))));
  });
  await buildDepartment(dir, '74', '2026-01-01', '2026-02-28', [{ url: source }]);
  requests.length = 0;
  const catalog = await searchHourly(['74'], query, undefined, undefined, base);
  assert.deepEqual(requests, [base + '74/index.json.gz']);
  assert.deepEqual(catalog.stations, stationsNear(rows, 45.9, 6.5, query.start, query.end));
  assert.equal(catalog.stations.length, 2);
  const id = catalog.stations[0].id;
  assert.deepEqual(await catalog.records(id), stationRecords(rows, id));
  assert.equal(requests.length, 3);
  assert.ok(requests.slice(1).every(url => url.includes('/' + id + '/')));
  corrupt = true;
  assert.deepEqual(await catalog.records(id), stationRecords(rows, id));
  assert.equal(requests.at(-1), source);
});

test('Accès direct · rayon, annulation et libération du cache des plages successives', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith(base)) return new Response(null, { status: 404 });
    if (url === source) { reads++; return new Response(raw); }
    return Response.json({ resources: [{ url: source }] });
  });
  for (let i = 0; i < 2; i++) {
    const data = await searchHourly(['74'], query, undefined, undefined, base);
    assert.deepEqual(data.stations, stationsNear(rows, 45.9, 6.5, query.start, query.end));
    assert.deepEqual(await data.records('74000002'), stationRecords(rows, '74000002'));
  }
  assert.equal(reads, 2);
  await assert.rejects(searchHourly(['74'], query, AbortSignal.abort(), undefined, base), { name: 'AbortError' });
  assert.equal(reads, 2);
});

test('Historique · masques sur 32 bits, tailles variables, valeurs binaires inchangées', () => {
  const series = [0,70,70,70,70,0,1,1,70].map(n => ({ lay: new Float32Array(n) }));
  series[2].lay[31] = -0;
  series[2].lay[63] = -1.25;
  series[2].lay[69] = Infinity;
  series[3].lay.fill(1);
  const expected = series.map(s => s.lay);
  const buffer = packHistory(series);
  assert.ok(buffer.byteLength < expected.reduce((n, a) => n + a.byteLength, 0));
  for (const [i, s] of series.entries()) assert.deepEqual(layerData(s), expected[i]);
});

test('Worker et repli local · mêmes profils, CSV et journal que le moteur de référence', async t => {
  const { start, segments } = presetSegments('buriedHoar');
  const forcing = generateScenario(start, segments, 7);
  const reference = new Simulation(forcing, DEFAULT_PARAMS);
  reference.run(forcing.records.length);
  assert.ok(reference.events.length);
  const result = new Simulation(forcing, DEFAULT_PARAMS);
  const old = globalThis.self;
  t.after(() => { if (old === undefined) delete globalThis.self; else globalThis.self = old; });
  globalThis.self = {
    postMessage(data, transfer) { appendBatch(result, structuredClone(data, { transfer })); },
  };
  await import('../js/terrain/simulationWorker.js');
  self.onmessage({ data: { forcing, params: DEFAULT_PARAMS } });
  while (!result.done) self.onmessage({ data: null });
  const fallback = new Simulation(forcing, DEFAULT_PARAMS);
  await runSimulation(fallback, () => {});
  for (const actual of [result, fallback]) {
    assert.deepEqual(actual.events, reference.events);
    assert.deepEqual(actual.metLog, reference.metLog);
    for (const [ci, series] of actual.snaps.entries()) {
      assert.equal(simulationCSV(actual, ci), simulationCSV(reference, ci));
      for (const [i, snap] of series.entries()) {
        assert.deepEqual(decodeSnapshot(snap), decodeSnapshot(reference.snaps[ci][i]));
        if (snap.natural?.flow) assert.ok(actual.events.includes(snap.natural));
      }
    }
  }
});
