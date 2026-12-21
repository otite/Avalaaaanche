import { simulationCSV } from './analysis/export.js';
import { mergeNetwork } from './forcing/network.js';
import { createSiteHorizon } from './ui/siteHorizon.js';
import { hasWindRelief, validWindRelief } from './terrain/windRelief.js';
import { bindAnalysis, renderAnalysis } from './ui/analysis.js';
import { DEFAULT_PARAMS, GRAIN, GRAIN_BY_CODE, HARDNESS_LABELS } from './core/constants.js';
import { fmtDate, fmtDay, fmtDayISO, parseDay, clamp } from './core/util.js';
import { t, setLang, getLang, apply, hint, referenceAltitude } from './ui/i18n.js';
import { SEGMENT_TYPES, PRESETS, presetSegments, generateScenario } from './forcing/scenarios.js';
import { parseCSV, parseSMET, fetchOpenMeteo, toSMET, mergeStation } from './forcing/importers.js';
import { departementsAround } from './forcing/meteofrance.js';
import { searchHourly } from './forcing/stationArchive.js';
import { listMassifs, massifKey, bulletinPeriod, snowSeries, fetchBulletinFor, riskAt, compareLevel, snowReference, parisDay, parisNoon, ASPECT_KEYS } from './forcing/bra.js';
import { massifAt, massifNames } from './forcing/massifs.js';
import { fetchLandmark } from './forcing/landmarks.js';
import { braDialogHTML } from './ui/braDialog.js';
import { renderMobileComparison } from './ui/braComparison.js';
import { runSimulation } from './terrain/runSimulation.js';
import { Simulation, decodeSnapshot } from './terrain/simulation.js';
import { createSlopePlayer } from './ui/slopePlayer.js';
import { createQuickStart, weatherLabel } from './ui/quickStart.js';
import { createMobileNavigation } from './ui/mobile.js';
import { verdictLevel } from './mechanics/verdict.js';
import { verdictMessage, windLabel } from './ui/verdict.js';
import { roseSectors, roseLegend, roseTip } from './ui/rose.js';
import { createMapPicker, bindPlaceSearch, showSiteMap } from './ui/mapPicker.js';
import { bounds, chartWindow, iso, localProjects, periods, rainTotals, recommend, stationNetwork } from './ui/project.js';
import { closestHour, projectChanges } from './ui/projectEdits.js';
import { showStations } from './ui/stationPicker.js';
import { drawRose, roseHit } from './ui/charts.js';
import { createSnowCharts } from './ui/snowCharts.js';
import { criticalReason } from './ui/criticalLayer.js';
import { createWeatherChart } from './ui/weatherChart.js';
import { sharedProject, encodeProject, decodeProject } from './ui/shareProject.js';

const $ = (s) => document.querySelector(s);
const state = {
  p: { ...DEFAULT_PARAMS }, horizonStatus: 'idle',
  src: 'scenario', preset: 'buriedHoar', start: '', seed: 42, segments: [],
  fileForcing: null, apiForcing: null,
  apiBase: null, apiRange: null, mfSource: null, mfStations: [], mfStationId: '', // Open-Meteo brut + station Météo-France
  bra: null, // { massif, bulletins, snow } : BERA chargés pour la période simulée
  sim: null, idx: 0, ci: 1, colorBy: 'grain',
  playing: false,
  view: 'snow', placeLabel: '', placeDistance: null, area: massifAt(DEFAULT_PARAMS),
  stationChoice: '', window: { mode: 'all' },
};
let step = 0, backup = null, version = 0, loading = false, picking = false;
let visible = null, first = 0, last = 0;
const meteoCanvas = $('#cvMeteo');
const weatherChart = createWeatherChart(meteoCanvas, i => selectHour(i, true));
const snowCharts = createSnowCharts(selectHour, event => selectEvent(state.sim.events.indexOf(event)));
const slopePlayer = createSlopePlayer({
  onEvent: selectEvent, stopTimeline, onAspect: changeAspect,
});
const mobile = createMobileNavigation({
  navigate: showView, changeAspect, redraw: render,
  shiftHour(delta) { selectHour(state.idx - first + delta); },
  stop() { stopTimeline(); slopePlayer.pause(); },
});
const horizon = createSiteHorizon(state, updateHorizon);
const quick = createQuickStart({
  state, range,
  async prepare() {
    const [weather] = await Promise.all([downloadWeather(true, false, true), horizon.ensure()]);
    return weather;
  },
  launch() {
    state.window = { mode: 'all' };
    state.ci = 1;
    run(() => {
      // Sur ordinateur, la rosace et la météo précèdent la stratigraphie.
      if (mobile.active || state.view !== 'snow' || window.scrollY > 0) return;
      const top = $('.timebar').getBoundingClientRect().top - $('.topbar').offsetHeight;
      window.scrollTo(0, top);
      $('#viewTabs [data-view="snow"]').focus({ preventScroll: true });
    });
  },
  customize() {
    quick.close();
    if (loading) invalidateWeather();
    showStep(0);
    if (!picking && requireAltitude()) horizon.ensure();
  },
});
const hide = (selector, hidden) => $(selector).classList.toggle('hidden', hidden);

// ---------- formulaires de paramètres ----------
const FIELDS = {
  pOM: [['omPrecipCorrection', 'c'], ['omPrecipFactor', 'n', 0.05], ['ridgeWind', 'c'], ['ridgeWindFactor', 'n', 0.05]],
  pSite: [['altitude', 'n', 10], ['slope', 'n', 1], ['latitude', 'n', 0.1], ['longitude', 'n', 0.1], ['skyView', 'n', 0.05], ['z0', 'n', 0.001], ['soilT0', 'n', 0.5]],
  pModel: [['phaseLaw', 's', ['air', 'wetBulb', 'humidity']], ['maxLayers', 'n', 10], ['rainSnowThreshold', 'n', 0.1], ['rainSnowWidth', 'n', 0.1], ['wetSnowBonus', 'n', 10], ['newSnowLaw', 's', ['pahaut', 'fixed']], ['newSnowFixedRho', 'n', 5], ['windTransport', 'c'],
    ['terrainWind', 'c'], ['windDriftLength', 'n', 5], ['ridgeHeight', 'n', 50], ['windSlabRho', 'n', 10], ['swExtinction', 'c'], ['stabilityCorrection', 'c']],
  pStab: [['naturalRelease', 'c'], ['newSnowRule', 'c'], ['wetSurfaceRule', 'c'], ['releaseRemovesSnow', 'c'], ['sn38Threshold', 'n', 0.05], ['sk38Threshold', 'n', 0.05], ['rcThreshold', 'n', 0.05], ['lwcIndexThreshold', 'n', 0.1],
    ['naturalMinSlab', 'n', 0.05], ['minSlabRho', 'n', 10], ['skierLoad', 'n', 100]],
  pFlow: [['voellmyMu', 'n', 0.01], ['voellmyXi', 'n', 100], ['pathLength', 'n', 50], ['runoutAngle', 'n', 1], ['releaseWidth', 'n', 10], ['releaseLength', 'n', 10]],
};
function buildParams() {
  for (const [box, defs] of Object.entries(FIELDS)) {
    const el = document.getElementById(box);
    el.innerHTML = '';
    let col = 0;
    for (const [key, type, opt] of defs) {
      const lab = document.createElement('label');
      lab.dataset.param = key;
      const pos = type === 'c' || col === 0 ? 'down' : 'down right';
      const name = `<span class="lab"><span data-i18n="${key}"></span>${hint(t('hParams.' + key), pos)}</span>`;
      if (type === 'c') {
        lab.className = 'check';
        lab.innerHTML = `<input type="checkbox" ${state.p[key] ? 'checked' : ''}>${name}`;
        lab.querySelector('input').onchange = (e) => {
          state.p[key] = e.target.checked;
          if (key === 'terrainWind' || key === 'windTransport') {
            if (state.p.terrainWind && state.p.windTransport) horizon.upgrade();
            updateHorizon();
          }
        };
        col = 0;
      } else if (type === 's') {
        lab.innerHTML = `${name}<select>${opt.map((o) => `<option value="${o}" data-i18n="${o}"></option>`).join('')}</select>`;
        const s = lab.querySelector('select'); s.value = state.p[key];
        s.onchange = (e) => { state.p[key] = e.target.value; };
        col = 1 - col;
      } else {
        col = 1 - col;
        lab.innerHTML = `${name}<input type="number" step="${opt}" value="${state.p[key] ?? ''}">`;
        lab.querySelector('input').onchange = (e) => {
          const v = parseFloat(e.target.value);
          if (!Number.isFinite(v) || (key === 'latitude' && Math.abs(v) > 90) || (key === 'longitude' && Math.abs(v) > 180)) {
            e.target.value = state.p[key] ?? ''; return;
          }
          state.p[key] = key === 'maxLayers' ? clamp(Math.round(v), 10, 250) : v;
          if (key === 'maxLayers') e.target.value = state.p[key];
          if (key === 'altitude') {
            picker?.cancel(); picking = false; siteChanged(true);
            $('#mapInfo').textContent = t('mapHelp');
            horizon.ensure();
          }
          if (key === 'latitude' || key === 'longitude') {
            $('#placeSearch').value = ''; $('#mapInfo').textContent = t('mapHelp');
            picker?.setView(state.p.latitude, state.p.longitude); siteChanged();
            locateSite();
            horizon.ensure();
          }
        };
      }
      el.appendChild(lab);
    }
  }
  apply();
}

// ---------- champs de date (jj/mm/aa en français, aaaa-mm-jj en anglais) ----------
// La valeur de référence est stockée en ISO dans data-iso ; l'affichage suit la langue.
function setDay(el, iso) {
  el.dataset.iso = iso || '';
  el.value = fmtDayISO(iso);
  el.removeAttribute('aria-invalid'); el.classList.remove('invalid'); el.title = '';
}
const getDay = (el) => el.dataset.iso || null;
const CAL_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5 1.5v3M11 1.5v3"/></svg>';
function bindDayField(el) {
  el.addEventListener('change', () => {
    const iso = parseDay(el.value);
    if (iso) setDay(el, iso);
    else { el.dataset.iso = ''; el.setAttribute('aria-invalid', 'true'); el.classList.add('invalid'); el.title = t('dateErr'); }
  });
  // Calendrier : bouton qui ouvre le sélecteur natif du navigateur (caché). Le champ texte
  // garde l'affichage jj/mm/aa ; le sélecteur ne sert qu'à choisir le jour.
  const wrap = document.createElement('span');
  wrap.className = 'datewrap';
  el.replaceWith(wrap);
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'calbtn'; btn.innerHTML = CAL_ICON;
  btn.setAttribute('aria-label', t('pickDate')); btn.title = t('pickDate');
  const picker = document.createElement('input');
  picker.type = 'date'; picker.className = 'calpicker'; picker.tabIndex = -1; picker.setAttribute('aria-hidden', 'true');
  wrap.append(el, btn, picker);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    picker.value = el.dataset.iso || '';
    if (typeof picker.showPicker === 'function') { try { picker.showPicker(); return; } catch { /* repli ci-dessous */ } }
    picker.focus(); picker.click();
  });
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    setDay(el, picker.value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.focus();
  });
}
const refreshDayFields = () => ['#scStart', '#apiStart', '#apiEnd'].forEach((id) => {
  const el = $(id);
  if (el.dataset.iso) setDay(el, el.dataset.iso);
  const btn = el.parentElement?.querySelector('.calbtn');
  if (btn) { btn.setAttribute('aria-label', t('pickDate')); btn.title = t('pickDate'); }
});

// ---------- carte du site ----------
let picker = null;
function siteChanged(keepStation = false) {
  picking = false;
  if (!keepStation) {
    horizon.reset(state.horizonStatus === 'off' ? 'off' : 'idle');
    state.stationChoice = '';
    state.area = massifAt(state.p);
    $('#siteMassif').value = state.area;
  }
  invalidateWeather();
}

let weatherRequest;
function cancelWeather() {
  weatherRequest?.abort();
  weatherRequest = new AbortController();
  return ++version;
}

function invalidateWeather() {
  cancelWeather();
  busy(false);
  state.apiForcing = state.apiBase = state.apiRange = null;
  $('#apiInfo').textContent = '';
  resetStation();
  if (state.stationChoice) $('#mfInfo').textContent = t('reloadStation');
  updateWeather();
}

// ---------- station Météo-France (fusion avec Open-Meteo) ----------
function resetStation() {
  state.mfSource = null; state.mfStations = []; state.mfStationId = '';
  hide('#stationPicker', true); $('#mfStation').replaceChildren();
  $('#mfInfo').textContent = '';
  if (state.apiBase) state.apiForcing = state.apiBase;
}
async function findStations(token, { start, end }, signal) {
  const near = { lat: state.p.latitude, lon: state.p.longitude, km: 40 };
  const deps = await departementsAround(near.lat, near.lon, near.km, signal);
  signal.throwIfAborted();
  return searchHourly(deps, { near, start, end }, signal, (dep, n) => {
    if (token === version) $('#mfInfo').textContent = fill(t('mfLoading'), { dep: `${dep} (${deps.join(', ')})`, n });
  });
}
async function applyStations(token, source, signal, networkIds) {
  try {
    if (source.error) throw source.error;
    state.mfSource = source;
    state.mfStations = source.stations;
    if (!state.mfStations.length) {
      state.stationChoice = '';
      $('#mfInfo').textContent = t('mfNoStation');
      return;
    }
    const id = state.stationChoice;
    const missing = id && id !== 'auto' && !state.mfStations.some(s => s.id === id);
    await selectStation(missing ? '' : id, false, token, signal, networkIds);
    if (token === version && missing) $('#mfInfo').textContent = t('missingStation');
  } catch (err) {
    if (token !== version) return;
    state.stationChoice = '';
    const msg = err.message === 'mfNoDept' || err.message === 'mfNoFile' ? t(err.message) : err.message;
    $('#mfInfo').textContent = `${t('loadErr')} : ${msg}`;
  }
}
async function selectStation(choice, focus, token = cancelWeather(), signal = weatherRequest.signal, networkIds) {
  const id = choice === 'auto' ? recommend(state.mfStations, state.p.altitude)?.id || '' : choice;
  state.stationChoice = choice;
  state.mfStationId = '';
  state.apiForcing = state.apiBase;
  $('#mfInfo').textContent = '';
  busy(true);
  try {
    if (!id) return;
    const stations = stationNetwork(state.mfStations, id, $('#multi').checked, networkIds);
    if (!stations) throw Error(t('share.station'));
    const network = [];
    for (const s of stations) {
      $('#mfInfo').textContent = s.nom + '…';
      const result = state.mfSource.records(s.id, signal);
      const records = Array.isArray(result) ? result : await result;
      if (token !== version) return;
      network.push({ ...s, records });
    }
    state.apiForcing = network.length > 1 ? mergeNetwork(state.apiBase, network, state.p.lapseRate)
      : mergeStation(state.apiBase, network[0], state.p.lapseRate);
    state.mfStationId = id;
    showStationUsage(stations[0]);
  } catch (err) {
    if (token === version) $('#mfInfo').textContent = t('loadErr') + ' · ' + err.message;
  } finally {
    if (token === version) {
      busy(false);
      updateWeather();
      if (focus) $('#stationList [aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  }
}

function showStationUsage(s) {
  const used = state.apiForcing.meta.station.used;
  const vars = Object.entries(used).filter(([k, v]) => v > 0 && t(`mfVars.${k}`) !== `mfVars.${k}`)
    .map(([k, v]) => `${t(`mfVars.${k}`)} ${Math.round(v * 100)} %`).join(', ');
  const hs = state.apiForcing.obsHS.length ? `${state.apiForcing.obsHS.length} h` : '—';
  const lines = [fill(t('mfUsed'), { nom: s.nom, alt: Math.round(s.alt), dist: s.dist.toFixed(0), vars: vars || '—', hs })];
  const dz = Math.round(s.alt - state.p.altitude);
  if (state.apiForcing.meta.network) lines.push(state.apiForcing.meta.network.map(x => x.nom).join(' · '));
  else if (Math.abs(dz) > 300) lines.push(fill(t('mfWarnAlt'), { dz: Math.abs(dz), dir: t(dz > 0 ? 'mfHigher' : 'mfLower') }));
  if (s.cover.FF > 0.5 && s.alt < state.p.altitude - 200) lines.push(t('mfWarnWind'));
  $('#mfInfo').textContent = lines.join(' ');
}
// La recherche de nom ne retarde ni la météo ni l'ouverture du projet.
let landmarkRequest, landmarkTimer;
function cancelLandmark() {
  clearTimeout(landmarkTimer);
  landmarkRequest?.abort();
  landmarkRequest = null;
}
function locateSite(label = '') {
  cancelLandmark();
  state.placeLabel = label;
  state.placeDistance = null;
  updateSiteSummary();
  if (label) return;
  const request = landmarkRequest = new AbortController();
  landmarkTimer = setTimeout(async () => {
    const timer = setTimeout(() => request.abort(), 4500);
    let point;
    try {
      point = await fetchLandmark(state.p, request.signal);
    } catch { /* Le massif et les coordonnées restent disponibles hors ligne. */ }
    finally {
      clearTimeout(timer);
      if (landmarkRequest === request) landmarkRequest = null;
    }
    if (!point || request.signal.aborted) return;
    state.placeLabel = point.name;
    state.placeDistance = point.distance;
    if (step === -1) {
      const { session } = state.sim;
      session.place = point.name;
      session.placeDistance = point.distance;
      if (!$('#projectName').value.trim()) session.name = projectName();
      $('#projectTitle').textContent = session.name;
    } else if (step === 2) review();
    quick.paint();
    updateSiteSummary();
  }, 200);
}
function onSitePick({ lat, lon, altitude, label, pending }) {
  state.p.latitude = +lat.toFixed(4);
  state.p.longitude = +lon.toFixed(4);
  state.p.altitude = Number.isFinite(altitude) ? Math.round(altitude) : null;
  if (pending) {
    siteChanged();
    if (!label) $('#placeSearch').value = '';
    locateSite(label?.split(',')[0]);
  }
  picking = pending;
  error('');
  buildParams();
  quick.picked(pending, altitude);
  if (!quick.active && !pending) horizon.ensure();
  updateHorizon();
  updateSiteSummary();
  const where = `${label ? label + ' · ' : ''}${state.p.latitude.toFixed(4)}°, ${state.p.longitude.toFixed(4)}°`;
  $('#mapInfo').textContent = pending ? `${where} · …`
    : altitude != null ? `${where} · ${state.p.altitude} m (${t('elevFrom')})` : `${where} · ${t('elevErr')}`;
  if (!quick.active && !pending && state.p.altitude == null) requireAltitude();
}
function requireAltitude() {
  if (Number.isFinite(state.p.altitude)) return true;
  if (step !== 0 || quick.active) { quick.close(); showStep(0); }
  error(t('needAltitude'));
  $('#pSite [data-param="altitude"] input').focus();
  return false;
}
function initMap() {
  picker = createMapPicker({ el: $('#map'), lat: state.p.latitude, lon: state.p.longitude, onPick: onSitePick, getLang });
  if (!picker) return;
  bindPlaceSearch({ input: $('#placeSearch'), list: $('#placeResults'), picker, getLang });
}

// ---------- éditeur de séquences ----------
function loadPreset(name) {
  state.preset = name;
  if (name !== 'custom') {
    const ps = presetSegments(name);
    state.start = ps.start; state.segments = ps.segments;
  }
  setDay($('#scStart'), state.start);
  renderSegments();
}
function renderSegments() {
  const box = $('#segments');
  box.innerHTML = '';
  state.segments.forEach((sg, i) => {
    const d = document.createElement('div');
    d.className = 'seg';
    const isP = sg.type === 'snowfall' || sg.type === 'storm';
    const isR = sg.type === 'rain';
    d.innerHTML = `
      <div class="head">
        <select>${Object.keys(SEGMENT_TYPES).map((k) => `<option value="${k}" ${k === sg.type ? 'selected' : ''}>${t('segTypes.' + k)}</option>`).join('')}</select>
        <button data-a="up" title="${t('segUp')}" aria-label="${t('segUp')}">↑</button><button data-a="down" title="${t('segDown')}" aria-label="${t('segDown')}">↓</button><button data-a="del" title="${t('segDel')}" aria-label="${t('segDel')}">✕</button>
      </div>
      <label>${t('segDays')}<input type="number" step="0.5" min="0.5" data-k="days" value="${sg.days}"></label>
      ${isP ? `<label>${t('HN')}<input type="number" step="5" min="0" data-k="HN" value="${sg.HN ?? 0}"></label>` : ''}
      ${isR ? `<label>${t('RR')}<input type="number" step="5" min="0" data-k="RR" value="${sg.RR ?? 0}"></label>` : ''}
      <label>${t('segTA')}<input type="number" step="1" data-k="TA" value="${sg.TA}"></label>
      <label>${t('segVW')}<input type="number" step="1" min="0" data-k="VW" value="${sg.VW}"></label>
      <label>${t('segDW')}<input type="number" step="10" data-k="DW" value="${sg.DW}"></label>
      <label>${t('segRH')}<input type="number" step="5" data-k="RH" value="${sg.RH}"></label>
      <label>${t('segCC')}<input type="number" step="0.1" min="0" max="1" data-k="CC" value="${sg.CC}"></label>`;
    d.querySelector('select').onchange = (e) => {
      state.segments[i] = { ...SEGMENT_TYPES[e.target.value], type: e.target.value, days: sg.days };
      markCustom(); renderSegments();
    };
    d.querySelectorAll('input').forEach((inp) => {
      inp.onchange = () => { sg[inp.dataset.k] = parseFloat(inp.value); markCustom(); updateScenarioWindow(); };
    });
    d.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.a, S = state.segments;
        if (a === 'del') S.splice(i, 1);
        if (a === 'up' && i > 0) [S[i - 1], S[i]] = [S[i], S[i - 1]];
        if (a === 'down' && i < S.length - 1) [S[i + 1], S[i]] = [S[i], S[i + 1]];
        markCustom(); renderSegments();
      };
    });
    box.appendChild(d);
  });
  updateScenarioWindow();
}
function updateScenarioWindow() {
  if (state.src !== 'scenario') return;
  const hours = state.segments.reduce((sum, sg) => sum + Math.max(1, Math.round(24 * sg.days)), 0);
  const start = getDay($('#scStart'));
  const end = Date.parse(start) + (hours - 1) * 3600000;
  if (!start || !hours || !Number.isFinite(new Date(end).getTime())) {
    $('#initialWindow').replaceChildren(); return;
  }
  if (state.window.mode === 'custom' && (state.window.from < start || state.window.to > iso(end))) state.window = { mode: 'all' };
  renderWindow($('#initialWindow'), [start, iso(end)]);
}
function markCustom() { state.preset = 'custom'; $('#preset').value = 'custom'; }
function buildPresetSelect() {
  const s = $('#preset');
  s.innerHTML = [...Object.keys(PRESETS), 'custom'].map((k) => `<option value="${k}">${t('presets.' + k)}</option>`).join('');
  s.value = state.preset;
}

// ---------- forçage ----------
function currentForcing() {
  if (state.src === 'scenario') {
    state.start = getDay($('#scStart'));
    if (!state.start) throw Error(t('dateErr'));
    if (!state.segments.length || state.segments.some(seg => !(seg.days > 0) || Object.entries(seg).some(([k, v]) => k !== 'type' && !Number.isFinite(v)))) throw Error(t('badSegments'));
    state.seed = parseInt($('#scSeed').value, 10) || 42;
    const f = generateScenario(state.start, state.segments, state.seed, state.p);
    f.meta.altitude = state.p.altitude;
    return f;
  }
  if (state.src === 'file') {
    if (!state.fileForcing) throw new Error(t('fileHelp'));
    const alt = parseFloat($('#fileAlt').value);
    const f = state.fileForcing;
    return { ...f, meta: { ...f.meta, altitude: Number.isFinite(alt) ? alt : (f.meta.altitude ?? state.p.altitude) } }; // copie pour figer la session
  }
  if (!state.apiForcing) throw new Error(t('apiHelp'));
  return state.apiForcing;
}

// ---------- projet, météo et période ----------
function busy(value) {
  loading = value;
  for (const id of ['apiFetch', 'mfSearch', 'nextBtn', 'runBtn']) $('#' + id).disabled = value;
  updateEditBar();
}

function range() {
  const start = getDay($('#apiStart')), end = getDay($('#apiEnd'));
  return start && end && start <= end ? { start, end } : null;
}

async function downloadWeather(withStations, force = false, automatic = false, networkIds) {
  const dates = range();
  if (!dates) { $('#apiInfo').textContent = t('dateRangeErr'); error(t('dateRangeErr')); return false; }
  const token = cancelWeather();
  const { signal } = weatherRequest;
  // Une panne de la station ne doit pas bloquer le premier affichage.
  const stations = new AbortController();
  signal.addEventListener('abort', () => stations.abort(), { once: true });
  const timeout = automatic ? setTimeout(() => stations.abort(), 15000) : null;
  busy(true);
  $('#wizardError').textContent = '';
  try {
    const nearby = withStations
      ? findStations(token, dates, stations.signal).catch(error => ({ error })) : null;
    if (!state.apiBase || !withStations || force) {
      $('#apiInfo').textContent = '…';
      const { latitude: lat, longitude: lon, altitude } = state.p;
      const f = await fetchOpenMeteo({ lat, lon, ...dates, altitude, signal });
      if (token !== version) return false;
      state.apiForcing = state.apiBase = f;
      state.apiRange = dates;
      $('#apiInfo').textContent = `${f.records.length} h · ${f.meta.source} · ${f.meta.altitude} m${f.meta.freeWind ? ' · ' + t('freeWindOk') : ''}`;
    }
    resetStation();
    if (withStations) {
      if (!state.stationChoice) state.stationChoice = 'auto';
      if (automatic) quick.paint();
      const source = await nearby;
      if (token !== version) return false;
      await applyStations(token, source, stations.signal, networkIds);
      if (token !== version) return false;
      if (automatic && !state.mfStationId) state.stationChoice = '';
    }
    updateWeather();
    return true;
  } catch (err) {
    stations.abort();
    if (token === version) {
      $('#apiInfo').textContent = t('loadErr') + ' · ' + err.message;
      if (automatic || editing()) error($('#apiInfo').textContent);
    }
    return false;
  } finally {
    clearTimeout(timeout);
    if (token === version) busy(false);
  }
}

function presetPeriod(key) {
  const dates = periods()[key];
  if (dates) {
    setDay($('#apiStart'), dates[0]); setDay($('#apiEnd'), dates[1]);
    datesChanged();
  } else {
    $('#apiStart').focus();
    $('#periodOptions button[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    $('#periodOptions button:last-child').setAttribute('aria-pressed', 'true');
  }
}
function datesChanged() {
  if (state.window.mode === 'custom') state.window = { mode: 'all' };
  invalidateWeather();
}

function options(box, names, active, pick) {
  box.replaceChildren();
  for (const [key, name] of names) {
    const b = document.createElement('button');
    b.textContent = name;
    b.setAttribute('aria-pressed', String(active === key));
    b.onclick = () => pick(key);
    box.append(b);
  }
}

function updateWeather() {
  const r = range();
  const selected = Object.entries(periods()).find(([, [a, b]]) => a === r?.start && b === r?.end);
  const days = ['7', '30', '90'].map(n => [n, n + ' ' + t('days')]);
  options($('#periodOptions'), [...days, ['season', t('sinceNov')], ['previous', t('previousSeason')], ['custom', t('customDates')]], selected?.[0] || 'custom', presetPeriod);
  $('#periodCount').textContent = r ? (1 + (Date.parse(r.end) - Date.parse(r.start)) / 86400e3) + ' ' + t('days') : t('dateRangeErr');
  const f = state.src === 'api' ? state.apiForcing : state.src === 'file' ? state.fileForcing : null;
  const om = state.src === 'api' || /^open-meteo/.test(f?.meta?.source);
  hide('#corrections', !om);
  $('#rainPreview').textContent = '';
  if (om && f) {
    const totals = rainTotals(f, state.p);
    $('#rainPreview').textContent = fill(t('rainTotals'), Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.toFixed(1)])));
  }
  if (step === 1 && state.src === 'api') showStations(state, state.stationChoice, selectStation);
  const limits = f?.records.length ? [iso(f.records[0].t), iso(f.records.at(-1).t)] :
    state.src === 'api' && r ? [r.start, r.end] : null;
  if (state.src === 'scenario') updateScenarioWindow();
  else if (limits) renderWindow($('#initialWindow'), limits);
  else $('#initialWindow').replaceChildren();
}

function renderWindow(box, [start, end]) {
  const results = box.id === 'resultWindow';
  const view = state.window;
  box.innerHTML = '<div class="window-head"><strong></strong><span class="help"></span></div><div class="period-options"></div>';
  box.querySelector('strong').textContent = t(results ? 'displayPeriod' : 'initialPeriod');
  const summary = box.querySelector('.help');
  const from = view.mode === 'all' ? start : view.mode === 'custom' ? view.from :
    iso(Math.max(Date.parse(start), Date.parse(end) - (Number(view.mode) - 1) * 86400e3));
  const to = view.mode === 'custom' ? view.to : end;
  if (results) $('#mobileDates').textContent = fmtDayISO(from) + ' → ' + fmtDayISO(to);
  summary.textContent = fmtDayISO(from) + ' → ' + fmtDayISO(to) + ' UTC · ' + t('historyFrom') + ' ' + fmtDayISO(start);
  const choices = ['7', '30', '90'].map(n => [n, n + ' ' + t('days')]);
  function change(next) {
    if (results) stopTimeline();
    state.window = next;
    if (results) { applyWindow(); render(); }
    else renderWindow(box, [start, end]);
  }
  options(box.querySelector('.period-options'), [...choices, ['all', t('allDates')], ['custom', t('customDates')]], view.mode,
    mode => change(mode === 'custom' ? { mode, from, to } : { mode }));
  if (view.mode === 'custom') {
    const fields = document.createElement('div');
    fields.className = 'row2';
    for (const [key, label] of [['from', 'start'], ['to', 'end']]) {
      const field = document.createElement('label'), input = document.createElement('input');
      field.textContent = t(label) + ' UTC';
      input.type = 'date'; input.min = start; input.max = end; input.required = true;
      input.value = view[key]; field.append(input); fields.append(field);
    }
    fields.onchange = () => {
      const [a, b] = fields.querySelectorAll('input');
      const valid = a.checkValidity() && b.checkValidity() && a.value <= b.value;
      fields.classList.toggle('bad-range', !valid);
      if (!valid) { summary.textContent = t('windowError'); return; }
      change({ mode: 'custom', from: a.value, to: b.value });
    };
    box.append(fields);
  }
}

function applyWindow() {
  const sim = state.sim;
  const requested = bounds(sim.recs, state.window);
  if (!requested) state.window = { mode: 'all' };
  [first, last] = requested || [0, sim.recs.length - 1];
  visible = chartWindow(sim, first, last);
  state.idx = clamp(state.idx, first, last);
  Object.assign($('#timeSlider'), { min: first, max: last, value: state.idx });
  renderWindow($('#resultWindow'), [iso(sim.t0), iso(sim.recs.at(-1).t)]);
}

function revealIndex() {
  if (state.idx < first || state.idx > last) { state.window = { mode: 'all' }; applyWindow(); }
  $('#timeSlider').value = state.idx;
}

// ---------- simulation ----------
function run(onDone, resume) {
  if (picking || horizon.pending) { error(t('waitingTerrain')); return; }
  if (!requireAltitude()) return;
  let forcing;
  try { forcing = currentForcing(); } catch (e) { error(e.message); return; }
  if (!(state.p.slope >= 0 && state.p.slope < 90 && state.p.windSlabRho > 0 && state.p.windDriftLength > 0 &&
    state.p.skyView >= 0 && state.p.skyView <= 1 && state.p.z0 > 0 && state.p.z0 < 10)) {
    error(t('invalidPhysics')); return;
  }
  if (!forcing.records.length) { error(t('loadErr')); return; }
  if (state.p.omPrecipCorrection && !(state.p.omPrecipFactor > 0)) { error(t('invalidFactor')); return; }
  quick.close();
  const sim = new Simulation(forcing, state.p);
  sim.session = { src: state.src, preset: state.preset, start: state.start, seed: state.seed, segments: structuredClone(state.segments),
    name: projectName(), place: state.placeLabel, placeDistance: state.placeDistance, massif: $('#siteMassif').value, multi: $('#multi').checked,
    horizonStatus: state.horizonStatus };
  prepareBra(sim, sim.session.massif);
  state.view = resume?.view ?? 'snow';
  backup = null; visible = null; first = 0; last = sim.recs.length - 1;
  const locked = document.querySelectorAll('#settingsBtn, [data-edit], #saveResult, #shareResult, #projectsBtn, #sessionFile, #exampleBtn');
  for (const el of locked) el.disabled = true;
  stopTimeline();
  slopePlayer.reset();
  weatherChart.reset();
  state.sim = sim; state.idx = 0;
  $('#timeSlider').min = 0;
  $('#resultWindow').replaceChildren();
  $('#mobileDates').textContent = '';
  status(t('running')); hide('#progressBarBox', false);
  showResults();
  $('#runBtn').disabled = true; $('#runBtn').textContent = t('running');
  const t0 = performance.now();
  $('.main').inert = true;
  runSimulation(sim, () => {
    if (sim !== state.sim) return false;
    $('.main').inert = false;
    $('#progressBar').style.transform = `scaleX(${sim.progress.toFixed(3)})`;
    state.idx = sim.snaps[0].length - 1;
    $('#timeSlider').max = sim.recs.length - 1;
    $('#timeSlider').value = state.idx;
    if (!sim.done) {
      if (sim.i === 96 || sim.i % 480 === 0) render();
    } else {
      for (const el of locked) el.disabled = false;
      hide('#progressBarBox', true);
      if (resume) state.idx = closestHour(sim.recs, resume.time);
      applyWindow();
      $('#runBtn').disabled = false; $('#runBtn').textContent = t('run');
      status(`${t('done')} · ${((performance.now() - t0) / 1000).toFixed(1)} s · ${sim.events.length} ${t('events')}`, false, true);
      render();
      if (resume) {
        mobile.section(resume.section);
        $('#mobilePeriod').open = resume.periodOpen;
        if (!mobile.active || state.view === 'snow' || state.view === 'more') snowCharts.restore(resume.charts);
        restorePosition(resume);
      }
      if (typeof onDone === 'function') onDone();
      loadBra();
    }
  }).catch(err => {
    if (sim !== state.sim) return;
    $('.main').inert = false;
    for (const el of locked) el.disabled = false;
    hide('#progressBarBox', true);
    $('#runBtn').disabled = false; $('#runBtn').textContent = t('run');
    showStep(2);
    error(t('loadErr') + ' · ' + err.message);
  });
}
function status(msg, err = false, completed = false) {
  const s = $('#status');
  s.textContent = msg; s.style.color = err ? 'var(--danger)' : '';
  s.classList.toggle('completed', completed);
}

// ---------- rendu ----------
let roseGeo = null, sectors = [], hovered = -1;

function showRoseTip(ci) {
  hovered = ci;
  const tip = $('#roseTip'), sector = sectors[ci];
  if (!sector) { tip.className = 'hidden'; tip.textContent = ''; return; }
  tip.textContent = roseTip(sector, verdictMessage(sector.verdict, state.idx + 1, t), t);
  tip.className = ci >= 4 && ci <= 6 ? 'above' : 'below';
}

function renderRose(sim, idx, ci) {
  const mode = $('#roseMode').value;
  sectors = roseSectors(sim, idx, mode, t);
  roseGeo = drawRose($('#cvRose'), sim, idx, ci, sectors);
  $('#roseLegend').innerHTML = roseLegend(mode, sectors, t);
  if (hovered >= 0) showRoseTip(hovered);
}

function changeAspect(ci) {
  stopTimeline();
  state.ci = ci;
  showRoseTip(-1);
  render();
}
function bindRose() {
  const canvas = $('#cvRose');
  const hit = e => {
    if (!roseGeo || !state.sim) return -1;
    const r = canvas.getBoundingClientRect();
    return roseHit(roseGeo, e.clientX - r.left, e.clientY - r.top);
  };
  const select = ci => {
    if (ci < 0 || !state.sim) return;
    state.ci = ci; hovered = ci;
    render();
  };
  $('#roseMode').onchange = () => renderRose(state.sim, state.idx, state.ci);
  canvas.onpointermove = e => {
    const ci = hit(e);
    if (ci !== hovered) showRoseTip(ci);
  };
  canvas.onpointerleave = canvas.onblur = () => showRoseTip(-1);
  canvas.onclick = e => {
    const ci = hit(e);
    if (ci >= 0 && $('#aspectDialog').open) { mobile.closeRose(); changeAspect(ci); }
    else select(ci);
  };
  canvas.onfocus = () => showRoseTip(state.ci);
  canvas.onkeydown = e => {
    if (e.key === 'Escape') { showRoseTip(-1); return; }
    if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
    const next = back ? (state.ci <= 1 ? 8 : state.ci - 1) : state.ci % 8 + 1;
    select(e.key === 'Home' ? 0 : next);
  };
}
function render() {
  updateSiteSummary();
  const sim = state.sim;
  if (!sim?.metLog.length || step !== -1) return;
  const idx = sim ? clamp(state.idx, 0, sim.snaps[0].length - 1) : 0;
  const ci = state.ci;
  const colId = sim ? sim.cols[ci].id : '';
  $('#aspectLabel').textContent = sim ? `${t('aspect')} : ${ci === 0 ? t('FLAT') : colId}${ci ? ' · ' + sim.p.slope + '°' : ''}` : '';
  renderWeather();
  if (!mobile.active || state.view === 'snow' || state.view === 'more') snowCharts.update(visible || sim, ci, idx - first, state.colorBy, sim.t0);
  const snap = sim.snaps[ci][idx];
  $('#timeLabel').textContent = snap ? fmtDate(snap.t) + t('tzSuffix') : '—';
  $('#timeSlider').setAttribute('aria-valuetext', $('#timeLabel').textContent);
  if (!mobile.active || state.view === 'summary' || $('#aspectDialog').open) renderRose(sim, idx, ci);
  else sectors = []; // renderVerdict calcule alors uniquement le versant affiché.
  renderVerdict(snap);
  mobile.update(sim, ci, idx, first, last);
  if (!mobile.active || state.view === 'details') { renderIndices(snap); renderEvents(); }
  renderAnalysis(sim, ci, idx, !mobile.active || state.view === 'analysis');
  if (!mobile.active || state.view === 'bra') renderBraTable();
  if (state.view === 'slope') slopePlayer.update(sim, ci, idx);
  else slopePlayer.pause();
}

function renderWeather() {
  if (step !== -1 || (mobile.active && state.view !== 'weather')) return;
  const sim = visible || state.sim;
  weatherChart.update(sim, state.ci, clamp(state.idx - first, 0, sim.metLog.length - 1), state.bra);
}

// Le curseur change la journée sélectionnée sans reconstruire les fiches ouvertes.
let lastComparison, markedDay;
function markBraDay(el) {
  const snap = state.sim?.snaps[state.ci][state.idx];
  const date = snap && parisDay(snap.t);
  if (date === markedDay) return;
  markedDay = date;
  el.querySelector('[aria-current="date"]')?.removeAttribute('aria-current');
  if (date) el.querySelector(`[data-date="${date}"] summary`)?.setAttribute('aria-current', 'date');
}
// Confrontation jour par jour : BERA du jour (risque à l'altitude du site, pentes sensibles, hauteur de neige)
// et simulation (verdict à midi heure de Paris pour l'orientation affichée, hauteur de neige du matin).
function renderBraTable() {
  const el = $('#braTable');
  const sim = state.sim, bra = state.bra;
  const key = [bra, bra?.phase, state.ci, getLang(), mobile.active];
  if (lastComparison && key.every((part, i) => part === lastComparison[i])) {
    if (mobile.active) markBraDay(el);
    return;
  }
  lastComparison = key;
  markedDay = null;
  el.classList.remove('gaps-only');
  hide('#braPartial', !bra?.failed || !bra.bulletins.length);
  if (!sim || !bra?.bulletins.length) {
    $('#braSummary').textContent = '';
    if (mobile.active && bra?.phase !== 'loading') $('#mobileBra').open = true;
    el.textContent = t('braState.' + (bra?.phase === 'ready' ? 'empty' : bra?.phase || 'outside'));
    return;
  }
  const ci = state.ci, col = sim.cols[ci], alt = sim.p.altitude;
  const snapAt = (t) => { const i = Math.round((t - sim.t0) / 3600e3); return sim.snaps[ci][i] ? { i, s: sim.snaps[ci][i] } : null; };
  const snowByDate = new Map(bra.snow.map((h) => [h.date, h]));
  const counts = { agree: 0, more: 0, less: 0 };
  const rows = [];
  for (const b of bra.bulletins) {
    const noon = snapAt(parisNoon(b.valid));
    const morning = snapAt(Date.parse(b.valid + 'T06:00:00Z'));
    if (!noon) continue;
    const risk = riskAt(b, alt);
    const { level } = verdictLevel(sim, ci, noon.s, sim.p);
    const cmp = ci > 0 ? compareLevel(level, risk) : null;
    if (cmp) counts[cmp]++;
    const h = snowByDate.get(b.valid);
    const ref = h && snowReference(h.levels, alt, ci === 0 ? 'FLAT' : col.id);
    const hsS = morning ? Math.round(morning.s.HS * 100) : null;
    rows.push({ b, i: noon.i, risk, level, cmp, ref, hsS });
  }
  const selectDay = i => { stopTimeline(); state.idx = i; revealIndex(); render(); };
  if (mobile.active) {
    const aspect = ci ? col.id : null;
    $('#braSummary').textContent = [bra.massif, aspect || t('FLAT'), alt.toLocaleString(getLang()) + ' m'].join(' · ');
    if (!rows.length) { el.textContent = t('braState.empty'); return; }
    renderMobileComparison(el, rows, counts, { aspect, altitude: alt, selectDay, readDay: openBraDay });
    markBraDay(el);
    return;
  }
  const tableRows = rows.map(({ b, i, risk, level, cmp, ref, hsS }) => {
    const levelInfo = ref && ref.altitude !== alt ? ` <small class="bra-altitude">${referenceAltitude(ref.altitude, alt)}</small>` : '';
    const aspIn = ci > 0 && b.aspects[col.id];
    return `<tr data-i="${i}" tabindex="0"><td class="mono">${fmtDay(Date.parse(b.valid + 'T12:00:00Z'))}</td>`
      + `<td><span class="risk r${risk ?? 0}">${risk ?? '—'}</span></td>`
      + `<td title="${aspectsList(b)}">${ci === 0 ? '—' : aspIn ? '●' : '○'}</td>`
      + `<td><span class="vchip v-${level}">${t('vLevel.' + level)}</span></td>`
      + `<td class="cmp-${cmp || 'none'}">${cmp ? t('braCmpShort.' + cmp) : '—'}</td>`
      + `<td>${ref ? Math.round(ref.cm) + ' cm' + levelInfo : '—'}</td><td>${hsS == null ? '—' : hsS + ' cm'}</td>`
      + `<td class="bra-title">${b.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</td></tr>`;
  }).join('');
  const n = counts.agree + counts.more + counts.less;
  $('#braSummary').textContent = ci === 0 ? t('braPickAspect')
    : n ? fill(t('braSummary'), { massif: bra.massif, aspect: col.id, alt, n, agree: counts.agree, more: counts.more, less: counts.less }) : '';
  el.innerHTML = `<table><thead><tr><th>${t('braDay')}</th><th>${t('braRisk')}</th><th>${t('braAspCol')}</th><th>${t('braSim')}</th><th>${t('braGap')}</th>`
    + `<th>${t('braHsB')}</th><th>${t('braHsS')}</th><th>${t('braTitle')}</th></tr></thead><tbody>${tableRows}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach((tr) => {
    const go = () => selectDay(+tr.dataset.i);
    tr.onclick = go; tr.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  });
}
const fmt = (v, d = 2) => (v == null || v >= 9 ? '—' : v.toFixed(d));
function cls(v, bad, mid, invert = false) {
  if (v == null || v >= 9) return '';
  const b = invert ? v > bad : v < bad, m = invert ? v > mid : v < mid;
  return b ? 'bad' : m ? 'mid' : 'good';
}
// Nom d'un indice avec son infobulle d'explication (aligné à gauche dans le panneau étroit).
const kname = (label, help) => `<span class="k">${label}${help ? hint(help, 'up right', label) : ''}</span>`;
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

function renderIndices(snap) {
  const el = $('#indices');
  if (!snap) { el.innerHTML = `<p class="help">${t('noData')}</p>`; return; }
  const s = snap.sum, e = snap.eb;
  const slopeDeg = state.ci ? state.sim.p.slope : 0;
  const rows = [
    [t('iHS'), `${(snap.HS * 100).toFixed(0)} cm`, '', t('hHS')], [t('iSWE'), `${snap.SWE.toFixed(0)} mm`, '', t('hSWE')],
    [t('iHN24'), `${(snap.hn24 * 100).toFixed(0)} cm`, cls(snap.hn24, 0.3, 0.15, true), t('hHN24')], [t('iTs'), `${snap.Ts.toFixed(1)} °C`, '', t('hTs')],
    [t('iSK'), fmt(s.SK), cls(s.SK, 1, 1.3), `${t('hSK')} (${slopeDeg}°)`],
    [t('iRc'), s.rc >= 9 ? '—' : `${(s.rc * 100).toFixed(0)} cm`, cls(s.rc, 0.3, 0.6), t('hRc')],
    [t('iSn38'), fmt(s.Sn38), cls(s.Sn38, 1, 1.5), t('hSn38')], [t('iSK38'), fmt(s.SK38), cls(s.SK38, 1, 1.3), t('hSK38')],
    [t('iLemons'), `${s.lemons} / 6`, cls(s.lemons, 5, 4, true), t('hLemons')], [t('iRta'), s.rta.toFixed(2), cls(s.rta, 0.8, 0.7, true), t('hRta')],
    [t('iLwc'), s.lwcIdx.toFixed(2), cls(s.lwcIdx, 1, 0.6, true), t('hLwc')], [t('iPunst'), `${(s.pUnst * 100).toFixed(0)} / 100`, cls(s.pUnst, 0.77, 0.5, true), t('hPunst')],
  ];
  if (s.weak >= 0) {
    const layers = decodeSnapshot(snap), lay = layers[s.weak];
    const code = GRAIN_BY_CODE[lay.type];
    // ligne pleine largeur : la description est trop longue pour la colonne des valeurs
    const why = criticalReason(s, layers, t('why'), getLang());
    rows.push([t('iWeak'), `${t(`grains.${code}.n`)} · ${lay.gs.toFixed(1)} mm · ${HARDNESS_LABELS[Math.round(clamp(lay.hh, 1, 6))]} · ${((snap.HS - lay.z1) * 100).toFixed(0)} cm`, 'wide', why + ' ' + t('hWeak')]);
  }
  let html = rows.map(([k, v, c = '', h]) => (c === 'wide'
    ? `<span class="k full sect">${k}${hint(h, 'up right', k)}</span><span class="v full wide">${v}</span>`
    : `${kname(k, h)}<span class="v ${c}">${v}</span>`)).join('');
  html += `<span class="k full sect">${t('iEb')}${hint(t('hEb'), 'up right', t('iEb'))}</span>`;
  html += [[t('iSW'), e.swNet], [t('iLW'), e.lwIn - e.lwOut], [t('iH'), e.H], [t('iLE'), e.LE]]
    .map(([k, v]) => `<span class="k">${k}</span><span class="v">${v > 0 ? '+' : ''}${v.toFixed(0)}</span>`).join('');
  html += `${kname(t('iAlb'), t('hAlb'))}<span class="v">${e.albedo.toFixed(2)}</span>`;
  el.innerHTML = html;
}

// Verdict en langage clair pour l'instant et l'orientation choisis.
function renderVerdict(snap) {
  const sim = state.sim;
  const badge = $('#verdictBadge'), text = $('#verdictText'), where = $('#verdictWhere'), chips = $('#verdictChips');
  hide('#triggerSummary', !snap);
  if (!snap) {
    badge.className = 'verdict-badge';
    badge.textContent = '…';
    where.textContent = chips.textContent = '';
    text.textContent = t('verdictEmpty');
    $('#verdictBra').className = 'verdict-bra hidden';
    return;
  }
  const col = sim.cols[state.ci];
  const aspect = state.ci === 0 ? t('FLAT') : `${t('aspect')} ${col.id} · ${col.slope}°`;
  where.textContent = fill(t('verdictAt'), { t: fmtDate(snap.t), aspect, alt: sim.p.altitude });
  const verdict = sectors[state.ci]?.verdict ?? verdictLevel(sim, state.ci, snap, sim.p);
  const { level } = verdict;
  badge.className = `verdict-badge v-${level}`;
  badge.textContent = t('vLevel.' + level);
  text.textContent = verdictMessage(verdict, state.idx + 1, t);
  renderTriggers(verdict);
  chips.innerHTML = snap.problems.filter(p => p !== 'wind').map(p => `<span class="chip">${t('problems.' + p)}</span>`).join('');
  const { wind } = verdict;
  function windBadge(key) {
    const tag = document.createElement('span');
    tag.className = 'chip wind-' + key;
    tag.textContent = key === 'transport'
      ? t('windSignal.transport') + ' · ' + snap.wind24.toFixed(1) + ' kg/m² · ' + Math.min(state.idx + 1, 24) + ' h'
      : windLabel(wind, t);
    chips.append(tag);
  }
  if (wind.recent) windBadge('transport');
  if (wind.state !== 'none' && wind.state !== 'transport') windBadge(wind.state);
  renderBraLine(snap);
}

function renderTriggers({ natural, skier, key, level }) {
  const ev = natural.event, test = skier?.event;
  const logged = natural.state === 'logged';
  const result = $('#naturalResult');
  // Une forte surcharge ou de l’eau accumulée appellent à la vigilance même sans départ à rejouer.
  const watch = level === 'high' && ['vHighNat', 'vNewSnow', 'vWetPond'].includes(key);
  result.textContent = t('trigger.' + (natural.state === 'inactive' && watch ? 'watch' : natural.state));
  result.className = logged ? 'logged' : ev ? 'active' : '';
  hide('#verdictNatural', !ev);
  $('#verdictNatural').textContent = t('seeScenario');

  const skierState = !skier ? 'trigger.unavailable' : skier.triggered ? 'trigger.triggered' :
    skier.reason === 'noWeak' ? 'rose.noLayer' : 'trigger.held';
  const skierInfo = [t(skierState)];
  if (skier?.reason === 'slope') skierInfo.push(t('trigger.minSlope') + ' ' + skier.minSlope + '°');
  if (skier?.triggered && ev) skierInfo.push(t('depth') + ' ' + Math.round(test.depth * 100) + ' cm');
  if (ev?.removed && skier) skierInfo.push(t('remainingSnow'));
  $('#skierResult').textContent = skierInfo.join(' · ');
  $('#skierResult').classList.toggle('active', !!skier?.triggered);
  hide('#verdictSkier', !skier);
}

// ---------- BERA (bulletin d'estimation du risque d'avalanche) ----------
// Le projet reste consultable pendant la lecture des archives. Une seule
// requête de période est active, même en cas de changement rapide de massif.
let braRequest;
function prepareBra(sim, massif) {
  braRequest?.abort();
  braRequest = new AbortController();
  sim.session.massif = massif;
  selectMassif($('#braMassif'), massif);
  state.bra = { massif, phase: massif ? 'loading' : 'outside', bulletins: [], snow: [], n: 0, total: 0 };
  $('#braDayInfo').textContent = '';
  $('#braDay').disabled = !massif;
  showBraStatus();
}

function showBraStatus() {
  const bra = state.bra;
  if (!bra) return;
  const { phase, n, total, massif, bulletins, failed } = bra;
  const pending = phase === 'loading';
  const bar = $('#braBar');
  bar.parentElement.classList.toggle('hidden', !pending);
  bar.style.transform = 'scaleX(' + (total ? n / total : 0) + ')';
  $('#braLoad').disabled = !massif || pending;
  $('#braLoad').textContent = t(failed || phase === 'error' ? 'braRetry' : 'braLoad');
  const message = pending ? fill(t('braLoading'), { n, tot: total || '…' })
    : phase === 'ready' ? fill(t('braLoaded'), { n: bulletins.length, massif })
    : t('braState.' + phase);
  $('#braInfo').textContent = message + (failed && phase === 'ready' ? ' · ' + fill(t('braFailed'), { n: failed }) : '');
}

async function loadBra() {
  const sim = state.sim, bra = state.bra;
  if (!sim?.done || !bra?.massif) return;
  const { signal } = braRequest;
  try {
    let shown = 0;
    const data = await bulletinPeriod(bra.massif, parisDay(sim.t0), parisDay(sim.recs.at(-1).t), (n, total, received) => {
      if (signal.aborted) return;
      bra.n = n;
      bra.total = total;
      showBraStatus();
      // Montrer les premiers losanges sans attendre une saison complète.
      if (n < total && received.length && (!shown || received.length >= shown + 7)) {
        shown = received.length;
        bra.snow = snowSeries(received);
        renderWeather();
      } else weatherChart.progress(bra);
    }, signal);
    if (signal.aborted) return;
    Object.assign(bra, data);
    bra.phase = data.bulletins.length || data.snow.length ? 'ready' : data.failed ? 'error' : 'empty';
  } catch {
    if (signal.aborted) return;
    bra.phase = 'error';
  }
  showBraStatus();
  render();
}

function populateMassifs(extra = []) {
  const options = new Map(massifNames.map(name => [massifKey(name), name]));
  for (const name of extra) if (!options.has(massifKey(name))) options.set(massifKey(name), name);
  for (const id of ['#siteMassif', '#braMassif']) {
    const list = $(id), saved = list.value;
    const none = new Option(t('braChoose'), '');
    none.dataset.i18n = 'braChoose';
    list.replaceChildren(none, ...[...options.values()].sort((a, b) => a.localeCompare(b, 'fr')).map(m => new Option(m, m)));
    selectMassif(list, saved);
  }
}

function selectMassif(list, name) {
  const item = [...list.options].find(o => massifKey(o.value) === massifKey(name));
  if (item) list.value = item.value;
  else list.add(new Option(name, name, false, true));
}

// BERA du jour sélectionné (curseur de temps), dans une fenêtre. Pris parmi les bulletins déjà chargés
// pour la comparaison, sinon téléchargé à la demande pour le massif choisi.
async function openBraDay() {
  const snap = state.sim?.snaps[state.ci]?.[state.idx];
  const day = parisDay(snap ? snap.t : Date.now());
  const massif = $('#braMassif').value;
  if (!massif) return;
  const btn = $('#braDay');
  const { signal } = braRequest;
  btn.disabled = true;
  $('#braDayInfo').textContent = fill(t('braDayLoading'), { massif, day: fmtDay(Date.parse(day + 'T12:00:00Z')) });
  try {
    const known = state.bra?.massif === massif ? state.bra.bulletins.find((b) => b.valid === day) : null;
    const b = known || await fetchBulletinFor(massif, day, signal);
    if (signal.aborted) return;
    if (!b) { $('#braDayInfo').textContent = fill(t('braDayNone'), { massif, day: fmtDay(Date.parse(day + 'T12:00:00Z')) }); return; }
    $('#braDayInfo').textContent = '';
    const dlg = $('#braDialog');
    dlg.innerHTML = braDialogHTML(b, { t, fill, lang: getLang() });
    dlg.showModal();
    dlg.scrollTop = 0;
  } catch (err) { if (!signal.aborted) $('#braDayInfo').textContent = `${t('loadErr')} : ${err.message}`; }
  finally { if (!signal.aborted) btn.disabled = false; }
}

const braFor = (t) => state.bra?.bulletins.find((b) => b.valid === parisDay(t)) || null;
const aspectsList = (b) => ASPECT_KEYS.filter((k) => b.aspects[k]).join(', ');
// Ligne du verdict pour la journée sélectionnée.
function renderBraLine(snap) {
  const el = $('#verdictBra');
  const b = state.bra && braFor(snap.t);
  if (!state.bra?.bulletins.length) { el.textContent = ''; el.className = 'verdict-bra hidden'; return; }
  if (!b) {
    el.textContent = state.bra.failed ? t('braPartial') : fill(t('braNoDay'), { massif: state.bra.massif });
    el.className = 'verdict-bra';
    return;
  }
  const alt = state.sim.p.altitude, col = state.sim.cols[state.ci];
  const risk = riskAt(b, alt);
  const parts = [fill(t('braLine'), { massif: b.massif, risk, alt, max: b.risk.max })];
  const asp = aspectsList(b);
  if (asp) parts.push(fill(t(state.ci > 0 && b.aspects[col.id] ? 'braAspIn' : 'braAsp'), { list: asp }));
  if (b.title) parts.push(`« ${b.title} »`);
  el.className = 'verdict-bra';
  el.textContent = parts.join(' · ');
}
function renderEvents() {
  const sim = state.sim, el = $('#events');
  if (!sim) { el.innerHTML = ''; $('#evCount').textContent = ''; return; }
  $('#evCount').textContent = `${sim.events.length}`;
  if (!sim.events.length) { el.innerHTML = `<p class="help">${t('noEvents')}</p>`; return; }
  const kc = { slab: '#ff5d5d', wet: '#ffb347', loose: '#9ecbff' };
  el.innerHTML = `<table><thead><tr><th>${t('dateUTC')}</th><th>${t('aspect')}</th><th>Type</th><th>${t('size')}</th><th>${t('depth')}</th><th>${t('weak')}</th><th>${t('runout')}${hint(t('flowNote'), 'down left', t('runout'))}</th></tr></thead><tbody>${
    sim.events.map((e, i) => `<tr data-i="${i}" class="${sim.snaps[state.ci][state.idx]?.natural === e ? 'sel' : ''}"><td class="mono">${fmtDate(e.t)}</td><td>${e.aspect}</td>
      <td><span class="sw" style="background:${kc[e.kind]}"></span>${t('kinds.' + e.kind)} · ${t('problems.' + e.problem)}</td><td>${e.size}</td>
      <td>${(e.depth * 100).toFixed(0)} cm</td><td title="${t(`grains.${e.weakType}.n`)}"><span class="sw" style="background:${GRAIN[e.weakType]?.color}"></span>${t(`grains.${e.weakType}.n`)}</td><td>${e.flow.runout.toFixed(0)} m</td></tr>`).join('')
  }</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach((tr) => {
    tr.tabIndex = 0;
    tr.onclick = () => selectEvent(+tr.dataset.i);
    tr.onkeydown = (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); selectEvent(+tr.dataset.i); } };
  });
}
function locateEvent(e) {
  const sim = state.sim;
  state.ci = sim.cols.findIndex(c => c.id === e.aspect);
  state.idx = sim.snaps[state.ci].findIndex(s => s.natural === e);
  revealIndex();
}
function selectEvent(i) {
  const e = state.sim.events[i];
  if (!e) return;
  locateEvent(e);
  playTrigger('natural', state.view !== 'slope');
}

function playTrigger(mode, reveal = true) {
  stopTimeline();
  showView('slope');
  if (reveal) $('#cvSlope').scrollIntoView({ block: 'center' });
  slopePlayer.start(mode);
}

// ---------- accueil ----------
function showWelcome(show) {
  $('#welcome').classList.toggle('hidden', !show);
}
// Cadrer la stratigraphie sur le départ sans lancer sa relecture.
function runExample() {
  if (quick.active) {
    quick.close();
    picker?.cancel();
    if (horizon.pending) horizon.reset();
    picking = false;
    invalidateWeather();
  }
  if (picking || horizon.pending || loading) { error(t('waitingTerrain')); return; }
  showWelcome(false);
  state.window = { mode: 'all' };
  setSource('scenario');
  buildPresetSelect(); $('#preset').value = 'buriedHoar'; loadPreset('buriedHoar');
  run(() => {
    const evs = state.sim.events;
    if (!evs.length) return;
    // de préférence un départ sur le givre enfoui, sinon le premier départ sur une couche persistante
    locateEvent(evs.find(e => e.weakType === 'SH') ?? evs.find(e => e.problem === 'persistent') ?? evs[0]);
    render();
  });
}

function stopTimeline() {
  state.playing = false;
  $('#playBtn').textContent = '▶';
  $('#playBtn').setAttribute('aria-label', t('play'));
}

// ---------- exports ----------
function download(name, content, type = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportAs(kind) {
  const sim = state.sim;
  const id = sim ? sim.cols[state.ci].id : 'x';
  if (kind === 'json') {
    download('avalaaaanche-session.json', JSON.stringify(sessionData(), null, 2), 'application/json');
    return;
  }
  if (!sim) { status(t('noData'), true); return; }
  if (kind === 'csv') {
    download(`avalaaaanche-${id}.csv`, simulationCSV(sim, state.ci), 'text/csv');
  }
  if (kind === 'png') $('#cvStrat').toBlob((b) => download(`stratigraphie-${id}.png`, b));
  if (kind === 'smet') download('forcage.smet', toSMET(sim.metLog, { altitude: sim.p.altitude, latitude: sim.p.latitude, longitude: sim.p.longitude }));
  if (kind === 'caaml') download(`profil-${id}.caaml`, toCAAML(sim.snaps[state.ci][state.idx], id), 'application/xml');
}
function toCAAML(snap, id) {
  const lay = decodeSnapshot(snap).reverse(); // CAAML : du haut vers le bas
  const HS = snap.HS;
  const hh = (v) => HARDNESS_LABELS[Math.round(clamp(v, 1, 6))];
  const layers = lay.map((l) => `      <caaml:Layer>
        <caaml:depthTop uom="cm">${((HS - l.z1) * 100).toFixed(1)}</caaml:depthTop>
        <caaml:thickness uom="cm">${(l.h * 100).toFixed(1)}</caaml:thickness>
        <caaml:grainFormPrimary>${GRAIN_BY_CODE[l.type].slice(0, 2)}</caaml:grainFormPrimary>
        <caaml:grainSize uom="mm"><caaml:Components><caaml:avg>${l.gs.toFixed(2)}</caaml:avg></caaml:Components></caaml:grainSize>
        <caaml:hardness uom="">${hh(l.hh)}</caaml:hardness>
        <caaml:density uom="kgm-3">${l.rho.toFixed(0)}</caaml:density>
        <caaml:wetness uom="">${l.lwc > 0.03 ? 'W' : l.lwc > 0.005 ? 'M' : 'D'}</caaml:wetness>
      </caaml:Layer>`).join('\n');
  const temps = lay.map((l) => `      <caaml:Obs><caaml:depth uom="cm">${((HS - (l.z0 + l.z1) / 2) * 100).toFixed(1)}</caaml:depth><caaml:snowTemp uom="degC">${l.T.toFixed(1)}</caaml:snowTemp></caaml:Obs>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Avalaaaanche : profil SIMULÉ sur une pente idéale (inclinaison fixée, pas de relief réel), pas une observation.
     Outil pédagogique : ne remplace ni le bulletin avalanche ni l'observation de terrain. -->
<caaml:SnowProfile xmlns:caaml="http://caaml.org/Schemas/SnowProfileIACS/v6.0.3" xmlns:gml="http://www.opengis.net/gml" gml:id="avalaaaanche-${id}">
  <caaml:timeRef><caaml:recordTime><caaml:TimeInstant><caaml:timePosition>${new Date(snap.t).toISOString()}</caaml:timePosition></caaml:TimeInstant></caaml:recordTime></caaml:timeRef>
  <caaml:srcRef><caaml:Operation gml:id="model"><caaml:name>Avalaaaanche (simulation)</caaml:name></caaml:Operation></caaml:srcRef>
  <caaml:locRef gml:id="site"><caaml:name>${id}</caaml:name>
    <caaml:validElevation><caaml:ElevationPosition uom="m"><caaml:position>${state.sim.p.altitude}</caaml:position></caaml:ElevationPosition></caaml:validElevation>
    <caaml:validSlopeAngle><caaml:SlopeAnglePosition uom="deg"><caaml:position>${id === 'FLAT' ? 0 : state.sim.p.slope}</caaml:position></caaml:SlopeAnglePosition></caaml:validSlopeAngle>
  </caaml:locRef>
  <caaml:snowProfileResultsOf><caaml:SnowProfileMeasurements dir="top down">
    <caaml:hS><caaml:Components><caaml:height uom="cm">${(HS * 100).toFixed(1)}</caaml:height></caaml:Components></caaml:hS>
    <caaml:stratProfile>
${layers}
    </caaml:stratProfile>
    <caaml:tempProfile uomDepth="cm" uomTemp="degC">
${temps}
    </caaml:tempProfile>
  </caaml:SnowProfileMeasurements></caaml:snowProfileResultsOf>
</caaml:SnowProfile>`;
}

// ---------- création et modification d’un projet ----------
function projectName() {
  return $('#projectName').value.trim() || state.placeLabel || (state.area || t('project')) + ' · ' + state.p.altitude + ' m';
}
function error(msg) {
  $('#wizardError').textContent = msg;
  if (step === -1) status(msg, true);
}
function setSource(src) {
  state.src = src;
  document.querySelectorAll('#srcTabs button').forEach(b => {
    b.classList.toggle('on', b.dataset.src === src);
    b.setAttribute('aria-pressed', String(b.dataset.src === src));
  });
  document.querySelectorAll('.src').forEach(el => el.classList.toggle('hidden', el.dataset.src !== src));
  updateWeather();
}
function review() {
  const box = $('#review');
  box.replaceChildren();
  $('#projectName').placeholder = projectName();
  function row(index, label, value) {
    const line = document.createElement('div'), title = document.createElement('strong');
    const text = document.createElement('span'), edit = document.createElement('button');
    line.className = 'review-row';
    title.textContent = t(label);
    text.textContent = value;
    edit.className = 'ghost'; edit.textContent = t('edit');
    edit.onclick = () => showStep(index);
    line.append(title, text, edit); box.append(line);
  }
  const p = state.p;
  row(0, 'terrain', [state.placeLabel || p.latitude + '°, ' + p.longitude + '°', p.altitude + ' m', p.slope + '°', $('#siteMassif').value, horizonLabel()].filter(Boolean).join(' · '));
  try {
    const f = currentForcing(), records = f.records;
    if (!records.length) throw Error(t('noData'));
    const name = state.src === 'scenario' ? t('presets.' + state.preset) : f.meta.source;
    row(1, 'weatherStep', [name, f.meta.station?.nom, fmtDate(records[0].t), fmtDate(records.at(-1).t) + t('tzSuffix'), records.length + ' h'].filter(Boolean).join(' · '));
    if ($('#rainPreview').textContent) row(1, 'corrections', $('#rainPreview').textContent);
    const indices = bounds(records, state.window);
    if (indices) row(1, 'initialPeriod', indices.map(i => fmtDate(records[i].t)).join(' → ') + t('tzSuffix'));
  } catch (e) { row(1, 'weatherStep', e.message); }
}

function editing() { return !!backup && !backup.creating; }

function formValues() {
  const values = {};
  for (const id of ['apiStart','apiEnd','scStart','scSeed','projectName','siteMassif','fileAlt','placeSearch','stationSort']) {
    const el = $('#' + id);
    values[id] = el.classList.contains('datefield') ? parseDay(el.value) : el.value;
  }
  return values;
}

function updateEditBar(event) {
  if (!editing()) return;
  // Le champ numérique peut encore avoir le focus, avant son événement change.
  const draft = { state, values: formValues(), multi: $('#multi').checked };
  const input = event?.target;
  if (event?.type === 'input' && input.type === 'number') {
    const key = input.closest('[data-param]')?.dataset.param;
    if (key) draft.state = { ...state, p: { ...state.p, [key]: input.valueAsNumber } };
  }
  const changes = projectChanges(backup, draft, t);
  if (event?.type === 'input' && input.dataset.k && !changes.length) changes.push(t('srcScenario'));
  const summary = $('#editSummary');
  const message = changes.length > 1 ? changes.length + ' ' + t('changes') : changes[0] || t('unchanged');
  if (summary.textContent !== message) summary.textContent = message;
  summary.title = changes.join(' · ');
  // WebKit peut perdre le clic si le blur du champ remplace le texte sous le doigt.
  const cancel = $('#cancelProject'), label = t(changes.length ? 'cancelEdit' : 'close');
  if (cancel.textContent !== label) cancel.textContent = label;
  $('#runBtn').disabled = !changes.length || loading || picking;
}

function positionEditBar() {
  const viewport = window.visualViewport;
  if (!viewport || !editing()) return;
  const inset = viewport.scale === 1 ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
  $('#wizard').style.setProperty('--keyboard', inset + 'px');
}

function showStep(index, focus = true) {
  if (index !== 0) quick.close();
  const edit = editing();
  $('#wizard').classList.toggle('editing', edit);
  $('#wizard').classList.toggle('quick', quick.active);
  slopePlayer.pause();
  mobile.layout(false, state.view);
  step = index;
  hide('.main', true); hide('#wizard', false); hide('#settingsBtn', true);
  hide('#cancelProject', !backup); hide('#quickExample', index !== 0 || !!backup);
  const cancel = $('#cancelProject');
  if (edit) $('#runBtn').before(cancel);
  else { $('.wizard-heading').append(cancel); cancel.textContent = t('cancelChanges'); }
  hide('#backBtn', edit || index === 0); hide('#nextBtn', edit || index === 2);
  hide('#runBtn', !edit && index !== 2);
  $('#runBtn').dataset.i18n = edit ? 'rerun' : 'run';
  $('#runBtn').textContent = t($('#runBtn').dataset.i18n);
  $('#runBtn').disabled = loading;
  const projectTab = $('[data-step="2"] span');
  projectTab.dataset.i18n = edit ? 'project' : 'reviewStep';
  projectTab.textContent = t(projectTab.dataset.i18n);
  document.querySelectorAll('.stage').forEach((el, i) => el.classList.toggle('hidden', i !== step));
  document.querySelectorAll('[data-step]').forEach((b, i) => {
    if (i === step) b.setAttribute('aria-current', edit ? 'page' : 'step');
    else b.removeAttribute('aria-current');
    b.querySelector('b').textContent = i < step ? '✓' : i + 1;
  });
  if (quick.active) quick.paint();
  const titles = edit ? ['editSite', 'editWeather', 'editProject'] : ['terrainTitle', 'weatherTitle', 'reviewTitle'];
  $('#wizardTitle').textContent = quick.active ? t('quick.title') : t(titles[step]);
  $('#wizardLead').textContent = quick.active ? '' : t(['terrainLead', 'weatherLead', 'reviewLead'][step]);
  error(''); status('');
  updateSiteSummary();
  if (step === 0) picker?.refresh();
  if (step === 1) updateWeather();
  updateHorizon();
  positionEditBar();
  if (focus) { window.scrollTo(0, 0); $('#wizardTitle').focus({ preventScroll: true }); }
}
function showResults() {
  step = -1;
  hide('#welcome', true);
  hide('.main', false); hide('#wizard', true); hide('#settingsBtn', false);
  layoutView(state.view, true);
  $('#projectTitle').textContent = state.sim.session.name;
  hide('#horizonWarning', state.sim.session.horizonStatus !== 'failed');
  if (!state.placeLabel && !landmarkRequest) locateSite();
  else updateSiteSummary();
  updateProjectWeather();
  window.scrollTo(0, 0);
}
function updateProjectWeather() {
  const { forcing: { meta }, recs } = state.sim;
  const api = /^open-meteo/.test(meta.source);
  const label = api ? weatherLabel(meta) : meta.source;
  $('#projectWeather').textContent = [meta.source, meta.station?.nom].filter(Boolean).join(' · ');
  const mobileSource = $('#mobileSource');
  mobileSource.textContent = api
    ? [fmtDayISO(iso(recs[0].t)) + ' → ' + fmtDayISO(iso(recs.at(-1).t)) + ' UTC', label].join(' · ') : '';
  mobileSource.title = t('quick.edit');
}
function beginEdit(trigger = document.activeElement) {
  if (backup || !state.sim?.done) return;
  cancelLandmark();
  stopTimeline();
  const resume = { trigger, scroll: window.scrollY, view: state.view, section: $('.main').dataset.section,
    periodOpen: $('#mobilePeriod').open, time: state.sim.recs[state.idx].t,
    charts: snowCharts.snapshot(state.sim.snaps[state.ci][state.idx]) };
  // Le bilan au-dessus des graphiques peut changer de hauteur après recalcul.
  for (const chart of document.querySelectorAll('#cvStrat, #cvProfile, #cvMeteo, #cvSlope')) {
    const { top, bottom } = chart.getBoundingClientRect();
    if (top < innerHeight / 2 && bottom > innerHeight / 2) {
      resume.anchor = { chart, top };
      break;
    }
  }
  const info = {};
  for (const id of ['mapInfo','apiInfo','mfInfo','fileInfo']) info[id] = $('#' + id).textContent;
  backup = { values: formValues(), info, resume, multi: $('#multi').checked,
    state: { ...state, p: { ...state.p }, segments: structuredClone(state.segments) } };
}
function restorePosition({ trigger, scroll, anchor }) {
  trigger.focus({ preventScroll: true });
  if (anchor?.chart.clientHeight) window.scrollBy(0, anchor.chart.getBoundingClientRect().top - anchor.top);
  else window.scrollTo(0, scroll);
}
function cancelEdit() {
  if (!backup) return;
  const { resume } = backup;
  cancelLandmark();
  quick.close();
  horizon.reset();
  cancelWeather(); picking = false; busy(false);
  Object.assign(state, backup.state);
  for (const [id, value] of Object.entries(backup.values)) {
    const el = $('#' + id);
    if (el.classList.contains('datefield')) setDay(el, value); else el.value = value;
  }
  for (const [id, value] of Object.entries(backup.info)) $('#' + id).textContent = value;
  $('#multi').checked = backup.multi;
  backup = null;
  picker?.setView(state.p.latitude, state.p.longitude);
  setSource(state.src); showResults(); refreshLang();
  restorePosition(resume);
}

async function navigate(index, launch = false) {
  if (loading) return;
  if (picking) { error(t('waitingTerrain')); return; }
  if ((launch || index !== 0) && !requireAltitude()) return;
  if (editing() && !launch) { showStep(index); return; }
  if (index === 2 || launch) {
    if (state.src === 'api' && !state.apiForcing) {
      if (step !== 1) showStep(1);
      const needsStation = !!state.stationChoice;
      if (!await downloadWeather(needsStation)) return;
      if (needsStation && !state.mfStationId) { error(t('missingStation')); return; }
    }
    if (state.src === 'api' && state.stationChoice && !state.mfStationId) { error(t('missingStation')); return; }
    if ($('#initialWindow .bad-range')) { error(t('windowError')); return; }
    try {
      const f = currentForcing();
      if (!f.records.length) throw Error(t('noData'));
    } catch (e) { showStep(1); error(e.message); return; }
  }
  if (!launch) { showStep(index); return; }
  if (horizon.pending) {
    const token = version;
    status(t('demLoading'));
    await horizon.pending;
    if (token !== version || step === -1) return;
    status('');
  }
  run(null, editing() ? backup.resume : null);
}

function sessionData() {
  const sim = state.sim;
  return { version: 3, forcing: sim?.forcing, params: sim?.p ?? state.p,
    ...(sim?.session ?? { name: projectName(), src: state.src, preset: state.preset, start: state.start, seed: state.seed, segments: state.segments }),
    window: backup?.state.window ?? state.window, saved: Date.now() };
}
async function projects() {
  $('.menu').open = false;
  if (!$('#projects').open) $('#projects').showModal();
  $('#saveProject').disabled = !state.sim?.done;
  $('#projectInfo').textContent = '';
  const box = $('#savedProjects');
  box.replaceChildren();
  try {
    for (const row of await localProjects('list')) {
      const b = document.createElement('button');
      b.textContent = row.name + ' · ' + new Date(row.saved).toLocaleString(getLang());
      b.onclick = async () => {
        try {
          const data = await localProjects('get', row.id);
          $('#projects').close();
          loadSession(data, row.name);
        } catch (e) { status(e.message, true); }
      };
      box.append(b);
    }
  } catch (e) { $('#projectInfo').textContent = t('saveError') + ' · ' + e.message; }
}
async function saveResult() {
  if (!state.sim?.done) return;
  try {
    await localProjects('add', sessionData());
    status(t('savedProject'));
    if ($('#projects').open) await projects();
  } catch (e) {
    const message = t('saveError') + ' · ' + e.message;
    $('#projectInfo').textContent = message; status(message, true);
  }
}
const shareDialog = $('#shareDialog');
function shareMessage(message, { file = false, opening = false } = {}) {
  $('#shareTitle').textContent = t(opening ? 'share.received' : 'share.title');
  $('#shareMessage').textContent = message;
  hide('#shareLinkBox', true);
  hide('#shareFile', !file);
  $('#copyStatus').textContent = '';
  if (!shareDialog.open) shareDialog.showModal();
}

async function shareResult() {
  if (step !== -1 || !state.sim?.done) return;
  stopTimeline();
  slopePlayer.pause();
  const { sim, idx, ci, view, colorBy } = state;
  const focus = { idx, ci, view, colorBy, section: $('.main').dataset.section,
    roseMode: $('#roseMode').value, windHatch: $('#windHatch').checked,
    ...snowCharts.snapshot(sim.snaps[ci][idx]) };
  const project = sharedProject(sessionData(), focus);
  if (!project) return shareMessage(t('share.file'), { file: true });
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = await encodeProject(project);
    shareMessage(t('share.info') + (project.src === 'api' ? ' ' + t('share.weather') : ''));
    $('#shareLink').value = url.href;
    hide('#shareLinkBox', false);
    hide('#nativeShare', !navigator.share || navigator.canShare?.({ url: url.href }) === false);
    $('#copyLink').focus();
  } catch {
    shareMessage(t('share.fallback'), { file: true });
  }
}

function selectLink() {
  $('#shareLink').focus();
  $('#shareLink').select();
  $('#copyStatus').textContent = t('share.manual');
}

async function openSharedProject() {
  const { location } = window;
  const hash = location.hash;
  if (shareDialog.onclose) {
    shareDialog.onclose = null;
    invalidateWeather();
    shareDialog.close();
  }
  if (!hash.startsWith('#p=')) return;
  shareMessage(t('share.opening'), { opening: true });
  try {
    const project = await decodeProject(hash);
    if (!shareDialog.open || location.hash !== hash) return;
    loadSession(project, '', true);
    if (project.src === 'api') {
      $('#shareMessage').textContent = t('share.loading');
      const station = project.stations[0];
      const request = downloadWeather(!!station, true, false, project.stations);
      const token = version;
      shareDialog.onclose = () => {
        if (shareDialog.open) return;
        shareDialog.onclose = null;
        if (version === token) invalidateWeather();
      };
      const ok = await request;
      if (!shareDialog.open || token !== version || location.hash !== hash) return;
      shareDialog.onclose = null;
      if (!ok || (station && state.mfStationId !== station)) {
        shareDialog.close();
        error(ok ? t('share.station') : $('#apiInfo').textContent);
        $('#wizardError').scrollIntoView({ block: 'center' });
        return;
      }
    }
    shareDialog.close();
    const { focus } = project;
    state.ci = focus.ci;
    state.colorBy = $('#colorBy').value = focus.colorBy;
    $('#roseMode').value = focus.roseMode ?? 'overall';
    $('#windHatch').checked = focus.windHatch ?? true;
    run(() => {
      state.idx = clamp(focus.idx, first, last);
      $('#timeSlider').value = state.idx;
      mobile.section(focus.section);
      render();
      snowCharts.restore(focus);
      if (focus.view !== 'snow') showView(focus.view);
    });
  } catch {
    if (location.hash === hash && shareDialog.open) shareMessage(t('share.invalid'), { opening: true });
  }
}

function newProject() {
  beginEdit();
  cancelLandmark();
  quick.open();
  state.horizonStatus = 'idle';
  if (backup) backup.creating = true;
  state.p = { ...DEFAULT_PARAMS };
  state.placeLabel = ''; state.placeDistance = null; state.fileForcing = null; state.seed = 42; state.window = { mode: 'all' };
  for (const id of ['projectName','fileAlt','fileInfo','placeSearch','forcingFile']) {
    const el = $('#' + id);
    if (el.tagName === 'INPUT') el.value = ''; else el.textContent = '';
  }
  $('#multi').checked = false; $('#scSeed').value = 42;
  $('#mapInfo').textContent = t('mapHelp');
  loadPreset('buriedHoar'); siteChanged(); presetPeriod('season');
  picker?.setView(state.p.latitude, state.p.longitude);
  setSource('api'); showStep(0); refreshLang();
}
function layoutView(requested, opening = false) {
  const view = mobile.normalize(requested);
  const siteVisible = !opening && (!mobile.active || state.view === 'more');
  state.view = view;
  mobile.layout(step === -1, view);
  document.querySelectorAll('#viewTabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.dataset.view !== view));
  if (!siteVisible && (!mobile.active || view === 'more')) {
    showSiteMap($('#resultSiteMap'), state.sim.p, () => $('.project-tools [data-edit="0"]').click());
  }
}
function showView(view) {
  layoutView(view);
  render(); // les canevas d'une vue masquée n'ont pas de largeur : on redessine à l'affichage
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('ava.theme', theme);
  updateThemeBtn();
  render();
}
function updateThemeBtn() {
  const dark = (document.documentElement.dataset.theme || 'dark') === 'dark';
  $('#themeBtn').textContent = t(dark ? 'themeToLight' : 'themeToDark');
}
function updateSiteSummary() {
  const sim = step === -1 ? state.sim : null, p = sim?.p ?? state.p;
  const gps = `${p.latitude.toFixed(4)}°, ${p.longitude.toFixed(4)}°`;
  const place = state.placeLabel, area = state.area === place ? '' : state.area;
  const name = [place, area].filter(Boolean).join(' · ');
  const near = state.placeDistance == null ? '' : fill(t('nearbyLandmark'), { distance: state.placeDistance });
  const terrain = `${p.altitude ?? '—'} m · ${t('slopeShort')} ${p.slope}°`;
  const details = [name && gps];
  if (sim?.recs.length) details.push(`${fmtDay(sim.recs[0].t)} → ${fmtDay(sim.recs.at(-1).t)}`);
  if (sim && /^open-meteo/.test(sim.forcing.meta.source)) details.push(weatherLabel(sim.forcing.meta));
  const set = (id, value) => {
    const node = $(id);
    if (node.textContent !== value) node.textContent = value;
  };
  set('#siteName', name || gps);
  set('#siteTerrain', '· ' + terrain);
  set('#siteDetails', details.filter(Boolean).join(' · '));
  const location = [name, near, gps].filter(Boolean).join(' · ');
  $('#siteSummary').title = [location, terrain, ...details.slice(1)].join(' · ');
  if (!sim) return;
  set('#projectLocation', [location, sim.p.horizon && t('maskOn')].filter(Boolean).join(' · '));
  const preset = sim.session.src === 'scenario' ? t('presets.' + sim.session.preset) : '';
  const shortName = place || $('#projectName').value.trim() || preset || area || gps;
  const slope = state.ci ? p.slope + '°' : t('FLAT');
  set('#mobileName', shortName);
  set('#mobileTerrain', [p.altitude + ' m', slope, area !== shortName && area].filter(Boolean).join(' · '));
  $('#mobileProject').title = location;
}

// Quand le verdict au-dessus du graphe change de hauteur, certains navigateurs
// compensent déjà le déplacement. Ne corriger que le décalage encore visible.
function setTimelineHour(index, fromWeather = false) {
  const rect = meteoCanvas.getBoundingClientRect();
  const center = window.innerHeight / 2;
  const keepChart = rect.height > 0 && (fromWeather || (rect.top < center && rect.bottom > center));
  state.idx = index;
  const slider = $('#timeSlider');
  if (slider.valueAsNumber !== index) slider.value = index;
  render();
  if (keepChart) {
    const shift = meteoCanvas.getBoundingClientRect().top - rect.top;
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
  }
}

function selectHour(relative, fromWeather = false) {
  if (!state.sim?.metLog.length || step !== -1) return;
  stopTimeline();
  setTimelineHour(clamp(first + relative, first, Math.min(last, state.sim.metLog.length - 1)), fromWeather);
}

// Masque de relief : versant du point (retiré du masque) et part du ciel visible.
function horizonLabel() {
  const h = state.p.horizon;
  if (state.horizonStatus === 'loading') return t('demLoading');
  if (h) return fill(t('demReady'), { sky: (h.sky * 100).toLocaleString(getLang(), { maximumFractionDigits: 1 }) });
  const key = { loading: 'demLoading', failed: 'demFailed', off: 'demOff', outdated: 'demOutdated' }[state.horizonStatus];
  return key ? t(key) : '';
}

function updateHorizon() {
  const phase = state.horizonStatus, h = state.p.horizon;
  const label = horizonLabel();
  $('#quickHorizon').textContent = label;
  $('#quickHorizon').className = phase;
  $('#autoHorizon').checked = phase !== 'off';
  $('#demInfo').classList.toggle('failed', phase === 'failed');
  $('#demInfo').textContent = label;
  hide('#demDetails', !h);
  if (h) {
    const directions = getLang() === 'fr' ? 'N NNE NE ENE E ESE SE SSE S SSO SO OSO O ONO NO NNO'
      : 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW';
    const labels = directions.split(' ');
    const slope = Math.round(h.plane.slope);
    if (slope) $('#demInfo').textContent += '. ' + fill(t('demInfo'), {
      slope, aspect: labels[Math.round(h.plane.aspect / 22.5) % 16],
    });
    $('#demAngles').replaceChildren(...h.angles.map((angle, i) => {
      const cell = document.createElement('span'), dir = document.createElement('small');
      dir.textContent = labels[i];
      cell.append(dir, Math.round(angle) + '°');
      return cell;
    }));
  }
  const sky = $('#pSite [data-param="skyView"] input');
  sky.disabled = !!h;
  sky.value = h ? h.sky.toFixed(3) : state.p.skyView;
  const incomplete = h && phase === 'ready' && state.p.terrainWind && state.p.windTransport && !hasWindRelief(state.p);
  if (incomplete) $('#demInfo').textContent += ' · ' + t('windSignal.noRelief');
  hide('#dem', phase !== 'failed' && phase !== 'outdated' && !incomplete);
  $('#dem').textContent = t(phase === 'failed' ? 'demRetry' : 'dem');
  if (step === 2) review();
  updateEditBar();
}

function bind() {
  bindAnalysis(state);
  window.visualViewport?.addEventListener('resize', positionEditBar);
  window.visualViewport?.addEventListener('scroll', positionEditBar);
  $('#retryAltitude').onclick = () => picker?.pick(state.p.latitude, state.p.longitude, state.placeLabel);
  $('#verdictNatural').onclick = () => playTrigger('natural');
  $('#verdictSkier').onclick = () => playTrigger('skier');
  $('#multi').onchange = () => { if (state.mfSource) selectStation(state.stationChoice); };
  $('#dem').onclick = () => horizon.upgrade();
  $('#autoHorizon').onchange = () => {
    horizon.reset($('#autoHorizon').checked ? 'idle' : 'off');
    horizon.ensure();
    updateHorizon();
  };
  $('#settingsBtn').onclick = e => { beginEdit(e.currentTarget); showStep(2); };
  $('#overviewBtn').onclick = () => { window.scrollTo(0, 0); $('#settingsBtn').focus({ preventScroll: true }); };
  $('#projectsBtn').onclick = projects;
  $('#saveProject').onclick = $('#saveResult').onclick = saveResult;
  $('#shareResult').onclick = shareResult;
  $('#shareLink').onclick = e => e.target.select();
  $('#copyLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('#shareLink').value);
      $('#copyStatus').textContent = t('share.copied');
    } catch { selectLink(); }
  };
  $('#nativeShare').onclick = async () => {
    try {
      await navigator.share({ title: state.sim.session.name, url: $('#shareLink').value });
    } catch (e) { if (e.name !== 'AbortError') selectLink(); }
  };
  $('#openSession').onclick = () => { $('#projects').close(); $('#sessionFile').click(); };
  $('#newProject').onclick = () => { $('#projects').close(); newProject(); };
  $('#wizard').addEventListener('change', () => { updateSiteSummary(); error(''); });
  for (const type of ['input', 'change', 'click']) $('#wizard').addEventListener(type, updateEditBar);
  $('#wizard').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target !== $('#placeSearch')) cancelEdit(); });
  document.querySelectorAll('[data-step]').forEach(b => { b.onclick = () => navigate(+b.dataset.step); });
  document.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => { beginEdit(b); showStep(+b.dataset.edit); }; });
  $('#horizonWarning').addEventListener('click', () => $('#dem').focus());
  $('#nextBtn').onclick = () => navigate(step + 1);
  $('#backBtn').onclick = () => navigate(step - 1);
  $('#cancelProject').onclick = cancelEdit;
  $('#quickExample').onclick = runExample;
  $('#pOM').onchange = updateWeather;
  $('#stationSort').onchange = updateWeather;
  document.querySelectorAll('#viewTabs button').forEach((b) => { b.onclick = () => showView(b.dataset.view); });
  $('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  document.querySelectorAll('.menu-body button, .menu-body a').forEach((b) => b.addEventListener('click', () => { $('.menu').open = false; }));
  $('#runBtn').onclick = () => navigate(2, true);
  $('#helpBtn').onclick = () => { showWelcome(true); $('#welcome').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#welcomeClose').onclick = () => showWelcome(false);
  $('#exampleBtn').onclick = runExample;
  document.querySelectorAll('.lang button').forEach((b) => {
    b.onclick = () => { setLang(b.dataset.lang); refreshLang(); };
  });
  document.querySelectorAll('#srcTabs button').forEach(b => {
    b.onclick = () => {
      if (state.src === b.dataset.src) return;
      cancelWeather(); busy(false);
      state.window = { mode: 'all' };
      setSource(b.dataset.src); error('');
    };
  });
  $('#preset').onchange = (e) => loadPreset(e.target.value);
  ['#scStart', '#apiStart', '#apiEnd'].forEach((id) => bindDayField($(id)));
  $('#scStart').addEventListener('change', () => {
    const d = getDay($('#scStart')); if (d) state.start = d;
    updateScenarioWindow();
  });
  $('#addSeg').onclick = () => { state.segments.push({ type: 'clear', ...SEGMENT_TYPES.clear }); markCustom(); renderSegments(); };
  $('#forcingFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const token = cancelWeather();
    state.fileForcing = null;
    $('#fileInfo').textContent = '…';
    try {
      const txt = await f.text();
      if (token !== version) return;
      state.fileForcing = /\[HEADER\]/i.test(txt) ? parseSMET(txt) : parseCSV(txt);
      if (!state.fileForcing.records.length) throw Error(t('noData'));
      const r = state.fileForcing.records;
      $('#fileInfo').textContent = `${f.name} · ${r.length} h · ${fmtDate(r[0].t)} → ${fmtDate(r[r.length - 1].t)}${t('tzSuffix')}`;
      if (state.fileForcing.meta.altitude != null) $('#fileAlt').value = state.fileForcing.meta.altitude;
    } catch (err) {
      if (token !== version) return;
      state.fileForcing = null; $('#fileInfo').textContent = `${t('loadErr')} : ${err.message}`;
    }
    state.window = { mode: 'all' }; updateWeather(); updateEditBar();
  };
  for (const id of ['#apiStart','#apiEnd']) $(id).addEventListener('change', datesChanged);
  $('#apiFetch').onclick = () => downloadWeather(!!state.stationChoice, true);
  $('#mfSearch').onclick = () => downloadWeather(true);
  listMassifs().then(populateMassifs).catch(() => {});
  $('#braMassif').onchange = () => {
    const massif = $('#braMassif').value;
    selectMassif($('#siteMassif'), massif);
    if (!state.sim) return;
    prepareBra(state.sim, massif);
    render();
    loadBra();
  };
  $('#braLoad').onclick = () => {
    if (!state.sim?.done) return;
    prepareBra(state.sim, $('#braMassif').value);
    render();
    loadBra();
  };
  $('#braDay').onclick = openBraDay;
  $('#braDialog').addEventListener('click', (e) => { if (e.target.id === 'braDialog' || e.target.id === 'braDlgClose') $('#braDialog').close(); });
  $('#mfStation').onchange = (e) => selectStation(e.target.value);
  $('#colorBy').onchange = (e) => { state.colorBy = e.target.value; render(); };
  $('#timeSlider').oninput = (e) => selectHour(+e.target.value - first);
  bindRose();
  $('#playBtn').onclick = () => {
    slopePlayer.pause();
    if (state.playing) { stopTimeline(); return; }
    state.playing = true;
    $('#playBtn').textContent = '❚❚';
    $('#playBtn').setAttribute('aria-label', t('pause'));
    const step = () => {
      if (!state.playing || !state.sim) return;
      const n = Math.min(last + 1, state.sim.snaps[0].length) - first;
      setTimelineHour(first + (state.idx - first + Math.max(1, Math.round(n / 400))) % n);
      setTimeout(step, 40);
    };
    step();
  };
  document.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => exportAs(b.dataset.export); });
  $('#sessionFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = ''; $('.menu').open = false;
    try { loadSession(JSON.parse(await f.text()), f.name); }
    catch (err) { status(t('loadErr') + ' · ' + err.message, true); }
  };
  window.addEventListener('resize', () => {
    if (step === -1) layoutView(state.view);
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (step !== -1 || !state.sim || $('dialog[open]') || ['INPUT','SELECT'].includes(e.target.tagName)) return;
    const n = Math.min(last + 1, state.sim.snaps[0].length);
    if (e.key === 'ArrowRight') setTimelineHour(Math.min(n - 1, state.idx + (e.shiftKey ? 24 : 1)));
    else if (e.key === 'ArrowLeft') setTimelineHour(Math.max(first, state.idx - (e.shiftKey ? 24 : 1)));
  });
}
function loadSession(s, filename, shared = false) {
  if (!s.params || Object.keys(DEFAULT_PARAMS).some(k => k in s.params && typeof s.params[k] !== typeof DEFAULT_PARAMS[k]) ||
    (s.segments && (!Array.isArray(s.segments) || s.segments.some(seg =>
      Object.entries(seg).some(([k, v]) => k !== 'type' && !Number.isFinite(v)))))) throw Error('JSON');
  if (s.params.horizon && (!Array.isArray(s.params.horizon.angles) || !s.params.horizon.angles.every(Number.isFinite) ||
    !Number.isFinite(s.params.horizon.sky) ||
    (s.params.horizon.windRelief !== undefined && !validWindRelief(s.params.horizon.windRelief)))) throw Error('JSON · DEM');
  const records = s.forcing?.records;
  if (records && (!Array.isArray(records) || records.some((r, i) => !Number.isFinite(r.TA) ||
    !Number.isFinite(new Date(r.t).getTime()) || !Number.isFinite(r.t) || (i && r.t - records[i - 1].t !== 3600000)))) throw Error('UTC / TA');
  beginEdit();
  quick.close();
  picker?.cancel();
  if (backup) backup.creating = true;
  siteChanged();
  state.p = { ...DEFAULT_PARAMS, ...s.params };
  cancelLandmark();
  state.area = massifAt(state.p);
  state.placeLabel = typeof s.place === 'string' ? s.place : '';
  state.placeDistance = Number.isFinite(s.placeDistance) ? s.placeDistance : null;
  $('#placeSearch').value = state.placeLabel;
  $('#mapInfo').textContent = t('mapHelp');
  $('#projectName').value = s.name || '';
  $('#multi').checked = !!s.multi;
  selectMassif($('#siteMassif'), s.massif || state.area);
  state.fileForcing = null;
  $('#forcingFile').value = ''; $('#fileInfo').textContent = '';
  if (records?.length && s.forcing.meta) {
    state.fileForcing = s.forcing;
    $('#fileAlt').value = s.forcing.meta.altitude ?? state.p.altitude;
    $('#fileInfo').textContent = filename + ' · ' + records.length + ' h';
    if (/^open-meteo/.test(s.forcing.meta.source)) {
      setDay($('#apiStart'), iso(records[0].t));
      setDay($('#apiEnd'), iso(records.at(-1).t));
      state.stationChoice = String(s.forcing.meta.station?.id ?? '');
    }
  }
  state.window = shared || (['all', '7', '30', '90', 'custom'].includes(s.window?.mode) && records?.length && bounds(records, s.window))
    ? s.window : { mode: 'all' };
  // Un masque enregistré avant la séparation du versant comptait la pente du point comme du relief.
  // Ses altitudes n'ont pas été conservées : il faut le recalculer.
  if (state.p.horizon && !state.p.horizon.plane) delete state.p.horizon;
  state.horizonStatus = state.p.horizon ? 'ready'
    : ['off', 'failed'].includes(s.horizonStatus) ? s.horizonStatus : 'outdated';
  state.segments = s.segments || state.segments;
  if (shared && s.src === 'api') {
    setDay($('#apiStart'), s.start); setDay($('#apiEnd'), s.end);
    state.stationChoice = s.stations[0] || '';
  } else state.start = parseDay(s.start) || state.start;
  state.seed = s.seed ?? 42;
  state.preset = Object.hasOwn(PRESETS, s.preset) ? s.preset : 'custom';
  $('#scSeed').value = state.seed; $('#preset').value = state.preset; setDay($('#scStart'), state.start);
  setSource(shared ? s.src : state.fileForcing ? 'file' : 'scenario');
  buildParams(); renderSegments(); picker?.setView(state.p.latitude, state.p.longitude);
  showStep(shared ? 1 : 2);
}
function refreshLang() {
  $('#timeSlider').setAttribute('aria-label', t('mobile.hour'));
  $('#playBtn').setAttribute('aria-label', t(state.playing ? 'pause' : 'play'));
  refreshDayFields();
  document.querySelectorAll('.lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === getLang()));
  apply(); showBraStatus(); buildPresetSelect(); buildParams(); renderSegments();
  updateThemeBtn();
  if (step !== -1) showStep(step, false);
  else if (state.sim?.done) {
    updateProjectWeather();
    status(`${t('done')} · ${state.sim.events.length} ${t('events')}`, false, true);
    renderWindow($('#resultWindow'), [iso(state.sim.t0), iso(state.sim.recs.at(-1).t)]);
  }
  render();
}

function init() {
  const [start, end] = periods().season;
  setDay($('#apiEnd'), end); setDay($('#apiStart'), start);
  populateMassifs();
  $('#siteMassif').value = state.area;
  setLang(getLang());
  buildPresetSelect();
  loadPreset(state.preset);
  buildParams();
  bind();
  setSource('api');
  refreshLang();
  initMap();
  showWelcome(false);
  openSharedProject();
  window.addEventListener('hashchange', openSharedProject);
}
init();
