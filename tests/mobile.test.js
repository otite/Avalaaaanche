import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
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
  quick.picked(true);
  quick.picked(false, 1800);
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
