import { simulationCSV } from './analysis/export.js';
import { mergeNetwork } from './forcing/network.js';
import { fetchHorizon } from './terrain/horizon.js';
import { bindAnalysis, renderAnalysis } from './ui/analysis.js';
import { DEFAULT_PARAMS, GRAIN, GRAIN_BY_CODE, HARDNESS_LABELS } from './core/constants.js';
import { fmtDate, fmtDay, fmtDayISO, parseDay, clamp } from './core/util.js';
import { t, setLang, getLang, apply, hint } from './ui/i18n.js';
import { SEGMENT_TYPES, PRESETS, presetSegments, generateScenario } from './forcing/scenarios.js';
import { parseCSV, parseSMET, fetchOpenMeteo, toSMET, mergeStation } from './forcing/importers.js';
import { departementsAround, loadDeptsHourly, stationsNear, stationRecords } from './forcing/meteofrance.js';
import { listMassifs, fetchBulletins, fetchBulletinFor, riskAt, compareLevel, braHsFor, parisDay, parisNoon, snowSeries, ASPECT_KEYS } from './forcing/bra.js';
import { braDialogHTML } from './ui/braDialog.js';
import { Simulation, decodeSnapshot } from './terrain/simulation.js';
import { skierTestSnapshot } from './terrain/release.js';
import { verdictLevel } from './mechanics/verdict.js';
import { roseSectors, roseLegend, roseTip } from './ui/rose.js';
import { buildPath, runVoellmy } from './terrain/flow.js';
import { createMapPicker, bindPlaceSearch } from './ui/mapPicker.js';
import { drawMeteo, drawStrat, drawProfile, drawRose, roseHit, drawSlope, legendHTML, stratGeometry } from './ui/charts.js';

const $ = (s) => document.querySelector(s);
const state = {
  p: { ...DEFAULT_PARAMS },
  src: 'scenario', preset: 'buriedHoar', start: '', seed: 42, segments: [],
  fileForcing: null, apiForcing: null,
  apiBase: null, apiRange: null, mfRows: null, mfStations: [], mfStationId: '', // Open-Meteo brut + station Météo-France
  bra: null, // { massif, bulletins, snow } : BERA chargés pour la période simulée
  sim: null, idx: 0, ci: 1, colorBy: 'grain',
  anim: null, shownEvent: null, skier: null, playing: false,
  view: 'snow', placeLabel: '',
};

// ---------- formulaires de paramètres ----------
const FIELDS = {
  pOM: [['omPrecipCorrection', 'c'], ['omPrecipFactor', 'n', 0.05], ['ridgeWind', 'c'], ['ridgeWindFactor', 'n', 0.05]],
  pSite: [['altitude', 'n', 10], ['slope', 'n', 1], ['latitude', 'n', 0.1], ['longitude', 'n', 0.1], ['skyView', 'n', 0.05], ['z0', 'n', 0.001], ['soilT0', 'n', 0.5]],
  pModel: [['phaseLaw', 's', ['air', 'wetBulb', 'humidity']], ['maxLayers', 'n', 10], ['rainSnowThreshold', 'n', 0.1], ['rainSnowWidth', 'n', 0.1], ['wetSnowBonus', 'n', 10], ['newSnowLaw', 's', ['pahaut', 'fixed']], ['newSnowFixedRho', 'n', 5], ['windTransport', 'c'],
    ['windDriftLength', 'n', 5], ['ridgeHeight', 'n', 50], ['windSlabRho', 'n', 10], ['swExtinction', 'c'], ['stabilityCorrection', 'c']],
  pStab: [['naturalRelease', 'c'], ['newSnowRule', 'c'], ['wetSurfaceRule', 'c'], ['releaseRemovesSnow', 'c'], ['sn38Threshold', 'n', 0.05], ['sk38Threshold', 'n', 0.05], ['rcThreshold', 'n', 0.05], ['lwcIndexThreshold', 'n', 0.1],
    ['naturalMinSlab', 'n', 0.05], ['minSlabRho', 'n', 10], ['skierLoad', 'n', 100]],
  pFlow: [['voellmyMu', 'n', 0.01], ['voellmyXi', 'n', 100], ['pathLength', 'n', 50], ['runoutAngle', 'n', 1], ['releaseWidth', 'n', 10], ['releaseLength', 'n', 10]],
};
function buildParams() {
  for (const [box, defs] of Object.entries(FIELDS)) {
    const el = document.getElementById(box);
    el.innerHTML = '';
    let col = 0; // colonne de la grille (0 gauche, 1 droite) : place l'infobulle sans sortir de la barre latérale
    for (const [key, type, opt] of defs) {
      const lab = document.createElement('label');
      const pos = type === 'c' || col === 0 ? 'down' : 'down right';
      const name = `<span class="lab"><span data-i18n="${key}"></span>${hint(t('hParams.' + key), pos)}</span>`;
      if (type === 'c') {
        lab.className = 'check';
        lab.innerHTML = `<input type="checkbox" ${state.p[key] ? 'checked' : ''}>${name}`;
        lab.querySelector('input').onchange = (e) => { state.p[key] = e.target.checked; };
        col = 0;
      } else if (type === 's') {
        lab.innerHTML = `${name}<select>${opt.map((o) => `<option value="${o}" data-i18n="${o}"></option>`).join('')}</select>`;
        const s = lab.querySelector('select'); s.value = state.p[key];
        s.onchange = (e) => { state.p[key] = e.target.value; };
        col = 1 - col;
      } else {
        col = 1 - col;
        lab.innerHTML = `${name}<input type="number" step="${opt}" value="${state.p[key]}">`;
        lab.querySelector('input').onchange = (e) => {
          const v = parseFloat(e.target.value);
          if (!Number.isFinite(v)) return;
          state.p[key] = key === 'maxLayers' ? clamp(Math.round(v), 10, 250) : v;
          if (key === 'maxLayers') e.target.value = state.p[key];
          if (key === 'altitude') siteChanged();
          if (key === 'latitude' || key === 'longitude') { picker?.setView(state.p.latitude, state.p.longitude); siteChanged(); }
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
function siteChanged() {
  delete state.p.horizon;
  $('#demInfo').textContent = '';
  $('#dem').dataset.i18n = 'dem'; $('#dem').textContent = t('dem');
  // les données Open-Meteo déjà téléchargées concernent l'ancien site
  if (state.apiForcing) { state.apiForcing = state.apiBase = null; $('#apiInfo').textContent = t('reDownload'); }
  resetStation();
  $('#mfSearch').disabled = true;
}

// ---------- station Météo-France (fusion avec Open-Meteo) ----------
function resetStation() {
  state.mfRows = null; state.mfStations = []; state.mfStationId = '';
  $('#mfStation').classList.add('hidden'); $('#mfStation').innerHTML = '';
  $('#mfInfo').textContent = '';
  if (state.apiBase) state.apiForcing = state.apiBase;
}
async function searchStations() {
  if (!state.apiBase || !state.apiRange) { $('#mfInfo').textContent = t('mfNeedApi'); return; }
  const { start, end } = state.apiRange;
  const btn = $('#mfSearch');
  btn.disabled = true;
  try {
    const deps = await departementsAround(state.p.latitude, state.p.longitude, 40);
    $('#mfInfo').textContent = fill(t('mfLoading'), { dep: deps.join(', '), n: 0 });
    state.mfRows = await loadDeptsHourly(deps, start, end, (dep, n) => { $('#mfInfo').textContent = fill(t('mfLoading'), { dep: `${dep} (${deps.join(', ')})`, n }); });
    state.mfStations = stationsNear(state.mfRows, state.p.latitude, state.p.longitude, start, end);
    const sel = $('#mfStation');
    if (!state.mfStations.length) { $('#mfInfo').textContent = t('mfNoStation'); sel.classList.add('hidden'); return; }
    sel.innerHTML = `<option value="" data-i18n="mfNone">${t('mfNone')}</option>` + state.mfStations.map((s) => {
      const vars = ['T', 'FF', 'RR1', 'GLO', 'NEIGETOT', 'HNEIGEF', 'TSNEIGE', 'ESNEIGE', 'TW'].filter((f) => s.cover[f] > 0.5).map((f) => (f === 'NEIGETOT' ? 'HS' : f)).join(' ');
      return `<option value="${s.id}">${s.nom} · ${Math.round(s.alt)} m · ${s.dist.toFixed(0)} km · ${vars}</option>`;
    }).join('');
    sel.classList.remove('hidden');
    $('#mfInfo').textContent = fill(t('mfFound'), { n: state.mfStations.length });
  } catch (err) {
    const msg = err.message === 'mfNoDept' || err.message === 'mfNoFile' ? t(err.message) : err.message;
    $('#mfInfo').textContent = `${t('loadErr')} : ${msg}`;
  } finally { btn.disabled = false; }
}
function useStation(id) {
  state.mfStationId = id;
  if (!id) { state.apiForcing = state.apiBase; $('#mfInfo').textContent = ''; return; }
  const s = state.mfStations.find((x) => x.id === id);
  const station = { ...s, records: stationRecords(state.mfRows, id) };
  const others = state.mfStations.filter(x => x.id !== id && x.cover.T > 0).slice(0, 4);
  state.apiForcing = $('#multi').checked && others.length
    ? mergeNetwork(state.apiBase, [station, ...others.map(x => ({ ...x, records: stationRecords(state.mfRows, x.id) }))], state.p.lapseRate)
    : mergeStation(state.apiBase, station, state.p.lapseRate);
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
function onSitePick({ lat, lon, altitude, label, pending }) {
  state.p.latitude = +lat.toFixed(4);
  state.p.longitude = +lon.toFixed(4);
  if (altitude != null) state.p.altitude = Math.round(altitude);
  if (label) state.placeLabel = label.split(',')[0];
  else if (!pending) state.placeLabel = '';
  siteChanged();
  buildParams();
  const where = `${label ? label + ' · ' : ''}${state.p.latitude.toFixed(4)}°, ${state.p.longitude.toFixed(4)}°`;
  $('#mapInfo').textContent = pending ? `${where} · …`
    : altitude != null ? `${where} · ${state.p.altitude} m (${t('elevFrom')})` : `${where} · ${t('elevErr')}`;
}
function initMap() {
  picker = createMapPicker({ el: $('#map'), lat: state.p.latitude, lon: state.p.longitude, onPick: onSitePick, getLang });
  if (!picker) return;
  bindPlaceSearch({ input: $('#placeSearch'), list: $('#placeResults'), picker, getLang });
  $('#siteDetails').addEventListener('toggle', () => picker.refresh());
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
      inp.onchange = () => { sg[inp.dataset.k] = parseFloat(inp.value); markCustom(); };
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
    state.start = getDay($('#scStart')) || state.start;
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

// ---------- simulation ----------
function run(onDone) {
  let forcing;
  try { forcing = currentForcing(); } catch (e) { status(e.message, true); return; }
  if (!(state.p.slope >= 0 && state.p.slope < 90 && state.p.windSlabRho > 0 && state.p.windDriftLength > 0 &&
    state.p.skyView >= 0 && state.p.skyView <= 1 && state.p.z0 > 0 && state.p.z0 < 10)) {
    status(t('invalidPhysics'), true); return;
  }
  if (!forcing.records.length) { status(t('loadErr'), true); return; }
  const sim = new Simulation(forcing, state.p);
  sim.session = { src: state.src, preset: state.preset, start: state.start, seed: state.seed, segments: structuredClone(state.segments) };
  state.playing = false;
  state.sim = sim; state.idx = 0; state.anim = null; state.skier = null; state.shownEvent = null;
  $('#runBtn').disabled = true; $('#runBtn').textContent = t('running');
  const t0 = performance.now();
  const chunk = () => {
    if (sim !== state.sim) return;
    const done = sim.run(96);
    $('#progressBar').style.transform = `scaleX(${sim.progress.toFixed(3)})`;
    state.idx = sim.snaps[0].length - 1;
    $('#timeSlider').max = sim.recs.length - 1;
    $('#timeSlider').value = state.idx;
    if (sim.i % 480 < 96 || done) render();
    if (!done) setTimeout(chunk, 0);
    else {
      $('#runBtn').disabled = false; $('#runBtn').textContent = t('run');
      status(`${t('done')} · ${((performance.now() - t0) / 1000).toFixed(1)} s · ${sim.events.length} ${t('events')}`);
      render();
      if (typeof onDone === 'function') onDone();
    }
  };
  chunk();
}
function status(msg, err = false) { const s = $('#status'); s.textContent = msg; s.style.color = err ? 'var(--danger)' : ''; }

// ---------- rendu ----------
let roseGeo = null, sectors = [], hovered = -1;

function showRoseTip(ci) {
  hovered = ci;
  const tip = $('#roseTip'), sector = sectors[ci];
  if (!sector) { tip.className = 'hidden'; tip.textContent = ''; return; }
  tip.textContent = roseTip(sector, formatVerdict(sector.verdict).msg, t);
  tip.className = ci >= 4 && ci <= 6 ? 'above' : 'below';
}

function renderRose(sim, idx, ci) {
  const mode = $('#roseMode').value;
  sectors = roseSectors(sim, idx, mode, t);
  roseGeo = drawRose($('#cvRose'), sim, idx, ci, sectors);
  $('#roseLegend').innerHTML = roseLegend(mode, sectors, t);
  if (hovered >= 0) showRoseTip(hovered);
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
    state.ci = ci; state.skier = null; hovered = ci;
    render();
  };
  $('#roseMode').onchange = () => renderRose(state.sim, state.idx, state.ci);
  canvas.onpointermove = e => {
    const ci = hit(e);
    if (ci !== hovered) showRoseTip(ci);
  };
  canvas.onpointerleave = canvas.onblur = () => showRoseTip(-1);
  canvas.onclick = e => select(hit(e));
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
  const idx = sim ? clamp(state.idx, 0, sim.snaps[0].length - 1) : 0;
  const ci = state.ci;
  const colId = sim ? sim.cols[ci].id : '';
  $('#aspectLabel').textContent = sim ? `${t('aspect')} : ${ci === 0 ? t('FLAT') : colId}${ci ? ' · ' + sim.p.slope + '°' : ''}` : '';
  const st = sim?.forcing?.meta?.station;
  // hauteurs de neige du BERA à l'altitude du site, pour l'orientation affichée (relevé du matin)
  const braPts = state.bra && sim ? state.bra.snow
    .map((h) => ({ t: Date.parse(h.date + 'T06:00:00Z'), v: braHsFor(h.levels, sim.p.altitude, ci === 0 ? 'FLAT' : colId) }))
    .filter((p) => p.v != null).map((p) => ({ t: p.t, HS: p.v / 100 })) : [];
  drawMeteo($('#cvMeteo'), sim, ci, idx, [t('legHS'), t('legTA'), t('legP'), t('legVW'),
    st ? `${t('mfObsHS')} (${st.nom}, ${Math.round(st.alt)} m)` : '',
    state.bra ? fill(t('braLegHS'), { massif: state.bra.massif }) : ''], braPts);
  drawStrat($('#cvStrat'), sim, ci, state.colorBy, idx, t('axisHeight'));
  // légende des repères dessinés par-dessus la stratigraphie
  const marks = `<span class="tip" tabindex="0"><i class="mk mk-rel"></i>${t('legRelease')}<span class="tipbox" role="tooltip"><b>${t('legRelease')}</b>${t('legReleaseD')}</span></span>`
    + `<span class="tip" tabindex="0"><i class="mk mk-crit"></i>${t('legCritical')}<span class="tipbox" role="tooltip"><b>${t('legCritical')}</b>${t('legCriticalD')}</span></span>`;
  $('#stratLegend').innerHTML = legendHTML(state.colorBy, t) + `<span class="legsep"></span>` + marks;
  const snap = sim?.snaps[ci][idx];
  $('#profileTime').textContent = snap ? fmtDate(snap.t) + t('tzSuffix') : '';
  $('#timeLabel').textContent = snap ? fmtDate(snap.t) + t('tzSuffix') : '—';
  const crit = snap && snap.sum.weak >= 0 ? `${t('critical')} · SK ${fmt(snap.sum.SK)} · rc ${fmt(snap.sum.rc)} m` : '';
  drawProfile($('#cvProfile'), snap, snap?.t, crit);
  renderRose(sim, idx, ci);
  renderVerdict(snap);
  renderIndices(snap);
  renderAnalysis(sim, ci, idx);
  renderEvents();
  renderBraTable();
  renderSlope(false);
}

// Confrontation jour par jour : BERA du jour (risque à l'altitude du site, pentes sensibles, hauteur de neige)
// et simulation (verdict à midi heure de Paris pour l'orientation affichée, hauteur de neige du matin).
function renderBraTable() {
  const el = $('#braTable');
  const sim = state.sim, bra = state.bra;
  if (!sim || !bra) {
    $('#braSummary').textContent = '';
    el.innerHTML = `<p class="help">${t(sim ? 'braEmpty' : 'noData')}</p>`;
    return;
  }
  const ci = state.ci, col = sim.cols[ci], alt = sim.p.altitude;
  const snapAt = (t) => { const i = Math.round((t - sim.t0) / 3600e3); return sim.snaps[ci][i] ? { i, s: sim.snaps[ci][i] } : null; };
  const snowByDate = new Map(bra.snow.map((h) => [h.date, h]));
  const counts = { agree: 0, more: 0, less: 0 };
  const rows = bra.bulletins.map((b) => {
    const noon = snapAt(parisNoon(b.valid));
    const morning = snapAt(Date.parse(b.valid + 'T06:00:00Z'));
    if (!noon) return '';
    const risk = riskAt(b, alt);
    const { level } = verdictLevel(sim, ci, noon.s, sim.p);
    const cmp = ci > 0 ? compareLevel(level, risk) : null;
    if (cmp) counts[cmp]++;
    const h = snowByDate.get(b.valid);
    const hsB = h ? braHsFor(h.levels, alt, ci === 0 ? 'FLAT' : col.id) : null;
    const hsS = morning ? Math.round(morning.s.HS * 100) : null;
    const aspIn = ci > 0 && b.aspects[col.id];
    return `<tr data-i="${noon.i}" tabindex="0"><td class="mono">${fmtDay(Date.parse(b.valid + 'T12:00:00Z'))}</td>`
      + `<td><span class="risk r${risk ?? 0}">${risk ?? '—'}</span></td>`
      + `<td title="${aspectsList(b)}">${ci === 0 ? '—' : aspIn ? '●' : '○'}</td>`
      + `<td><span class="vchip v-${level}">${t('vLevel.' + level)}</span></td>`
      + `<td class="cmp-${cmp || 'none'}">${cmp ? t('braCmpShort.' + cmp) : '—'}</td>`
      + `<td>${hsB == null ? '—' : Math.round(hsB) + ' cm'}</td><td>${hsS == null ? '—' : hsS + ' cm'}</td>`
      + `<td class="bra-title">${b.title}</td></tr>`;
  }).join('');
  const n = counts.agree + counts.more + counts.less;
  $('#braSummary').textContent = ci === 0 ? t('braPickAspect')
    : n ? fill(t('braSummary'), { massif: bra.massif, aspect: col.id, alt, n, agree: counts.agree, more: counts.more, less: counts.less }) : '';
  el.innerHTML = `<table><thead><tr><th>${t('braDay')}</th><th>${t('braRisk')}</th><th>${t('braAspCol')}</th><th>${t('braSim')}</th><th>${t('braGap')}</th>`
    + `<th>${t('braHsB')}</th><th>${t('braHsS')}</th><th>${t('braTitle')}</th></tr></thead><tbody>${rows}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach((tr) => {
    const go = () => { state.idx = +tr.dataset.i; $('#timeSlider').value = state.idx; state.skier = null; render(); };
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
const grainName = (code) => t(`grains.${code}.n`).toLowerCase();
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
    const lay = decodeSnapshot(snap)[s.weak];
    const code = GRAIN_BY_CODE[lay.type];
    // ligne pleine largeur : la description est trop longue pour la colonne des valeurs
    rows.push([t('iWeak'), `${t(`grains.${code}.n`)} · ${lay.gs.toFixed(1)} mm · ${HARDNESS_LABELS[Math.round(clamp(lay.hh, 1, 6))]} · ${((snap.HS - lay.z1) * 100).toFixed(0)} cm`, 'wide', t('hWeak')]);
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
  if (!snap) { badge.className = 'verdict-badge'; badge.textContent = '…'; where.textContent = ''; text.textContent = t('noData'); chips.innerHTML = ''; return; }
  const col = sim.cols[state.ci];
  const aspect = state.ci === 0 ? t('FLAT') : `${t('aspect')} ${col.id} · ${col.slope}°`;
  where.textContent = fill(t('verdictAt'), { t: fmtDate(snap.t), aspect });
  const { level, msg } = formatVerdict(sectors[state.ci]?.verdict ?? verdictLevel(sim, state.ci, snap, sim.p));
  badge.className = `verdict-badge v-${level}`;
  badge.textContent = t('vLevel.' + level);
  text.textContent = msg;
  chips.innerHTML = snap.problems.map((p) => `<span class="chip">${t('problems.' + p)}</span>`).join('');
  renderBraLine(snap, level);
}

// Message commun au bandeau et aux infobulles de la rose.
function formatVerdict(v) {
  const vars = v.vars || {};
  if (v.key === 'vRelease') {
    const ev = v.ev;
    return { level: v.level, msg: fill(t('vRelease'), { kind: t('kinds.' + ev.kind).toLowerCase(), size: ev.size, depth: Math.round(ev.depth * 100), weak: grainName(ev.weakType) }) };
  }
  if (v.key === 'vWetSurf' || v.key === 'vWetPond') return { level: v.level, msg: fill(t(v.key), vars) };
  if (v.key === 'vNewSnow') return { level: v.level, msg: fill(t(v.level === 'high' ? 'vNewSnowHigh' : 'vNewSnow'), { hn: vars.hn, crit: vars.crit, cond: t('nsCond.' + vars.cls) }) };
  const weak = vars.weakType != null ? grainName(GRAIN_BY_CODE[vars.weakType]) : '';
  return { level: v.level, msg: fill(t(v.key), { weak, depth: vars.depth }) };
}

// ---------- BERA (bulletin d'estimation du risque d'avalanche) ----------
// BERA du jour sélectionné (curseur de temps), dans une fenêtre. Pris parmi les bulletins déjà chargés
// pour la comparaison, sinon téléchargé à la demande pour le massif choisi.
async function openBraDay() {
  const snap = state.sim?.snaps[state.ci]?.[state.idx];
  const day = parisDay(snap ? snap.t : Date.now());
  const massif = $('#braMassif').value;
  if (!massif) return;
  const btn = $('#braDay');
  btn.disabled = true;
  $('#braInfo').textContent = fill(t('braDayLoading'), { massif, day: fmtDay(Date.parse(day + 'T12:00:00Z')) });
  try {
    const known = state.bra?.massif === massif ? state.bra.bulletins.find((b) => b.valid === day) : null;
    const b = known || await fetchBulletinFor(massif, day);
    if (!b) { $('#braInfo').textContent = fill(t('braDayNone'), { massif, day: fmtDay(Date.parse(day + 'T12:00:00Z')) }); return; }
    $('#braInfo').textContent = '';
    const dlg = $('#braDialog');
    dlg.innerHTML = braDialogHTML(b, { t, fill, lang: getLang() });
    dlg.showModal();
    dlg.scrollTop = 0;
  } catch (err) { $('#braInfo').textContent = `${t('loadErr')} : ${err.message}`; }
  finally { btn.disabled = false; }
}

const braFor = (t) => state.bra?.bulletins.find((b) => b.valid === parisDay(t)) || null;
const aspectsList = (b) => ASPECT_KEYS.filter((k) => b.aspects[k]).join(', ');
// Ligne du verdict : ce que dit le BERA pour la même journée, et l'écart avec la simulation.
function renderBraLine(snap, level) {
  const el = $('#verdictBra');
  const b = state.bra && braFor(snap.t);
  if (!state.bra) { el.textContent = ''; el.className = 'verdict-bra hidden'; return; }
  if (!b) { el.textContent = fill(t('braNoDay'), { massif: state.bra.massif }); el.className = 'verdict-bra'; return; }
  const alt = state.sim.p.altitude, col = state.sim.cols[state.ci];
  const risk = riskAt(b, alt);
  const parts = [fill(t('braLine'), { massif: b.massif, risk, alt, max: b.risk.max })];
  const asp = aspectsList(b);
  if (asp) parts.push(fill(t(state.ci > 0 && b.aspects[col.id] ? 'braAspIn' : 'braAsp'), { list: asp }));
  if (b.title) parts.push(`« ${b.title} »`);
  const cmp = state.ci > 0 ? compareLevel(level, risk) : null;
  el.className = `verdict-bra${cmp ? ' cmp-' + cmp : ''}`;
  el.textContent = parts.join(' · ') + (cmp ? ` — ${t('braCmp.' + cmp)}` : '');
}
function renderEvents() {
  const sim = state.sim, el = $('#events');
  if (!sim) { el.innerHTML = ''; $('#evCount').textContent = ''; return; }
  $('#evCount').textContent = `${sim.events.length}`;
  if (!sim.events.length) { el.innerHTML = `<p class="help">${t('noEvents')}</p>`; return; }
  const kc = { slab: '#ff5d5d', wet: '#ffb347', loose: '#9ecbff' };
  el.innerHTML = `<table><thead><tr><th>${t('dateUTC')}</th><th>${t('aspect')}</th><th>Type</th><th>${t('size')}</th><th>${t('depth')}</th><th>${t('weak')}</th><th>${t('runout')}${hint(t('flowNote'), 'down left', t('runout'))}</th></tr></thead><tbody>${
    sim.events.map((e, i) => `<tr data-i="${i}" class="${state.shownEvent === e ? 'sel' : ''}"><td class="mono">${fmtDate(e.t)}</td><td>${e.aspect}</td>
      <td><span class="sw" style="background:${kc[e.kind]}"></span>${t('kinds.' + e.kind)} · ${t('problems.' + e.problem)}</td><td>${e.size}</td>
      <td>${(e.depth * 100).toFixed(0)} cm</td><td title="${t(`grains.${e.weakType}.n`)}"><span class="sw" style="background:${GRAIN[e.weakType]?.color}"></span>${t(`grains.${e.weakType}.n`)}</td><td>${e.flow.runout.toFixed(0)} m</td></tr>`).join('')
  }</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach((tr) => {
    tr.tabIndex = 0;
    tr.onclick = () => selectEvent(+tr.dataset.i);
    tr.onkeydown = (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); selectEvent(+tr.dataset.i); } };
  });
}
// Va à l'instant juste avant un départ (manteau encore intact) et lance l'animation.
function selectEvent(i) {
  const sim = state.sim, e = sim.events[i];
  state.ci = sim.cols.findIndex((c) => c.id === e.aspect);
  state.idx = Math.max(0, Math.round((e.t - sim.t0) / 3600e3) - 1);
  $('#timeSlider').value = state.idx;
  state.skier = null;
  startAnim(e);
  render();
}

// ---------- accueil ----------
const WELCOME_KEY = 'ava.welcome.v1';
function showWelcome(show) {
  $('#welcome').classList.toggle('hidden', !show);
  if (!show) localStorage.setItem(WELCOME_KEY, 'seen');
}
// Exemple guidé : scénario « givre enfoui », puis lecture du premier départ sur couche persistante.
function runExample() {
  showWelcome(false);
  state.src = 'scenario';
  document.querySelectorAll('#srcTabs button').forEach((x) => x.classList.toggle('on', x.dataset.src === 'scenario'));
  document.querySelectorAll('.src').forEach((x) => x.classList.toggle('hidden', x.dataset.src !== 'scenario'));
  buildPresetSelect(); $('#preset').value = 'buriedHoar'; loadPreset('buriedHoar');
  run(() => {
    const evs = state.sim.events;
    if (!evs.length) return;
    // de préférence un départ sur le givre enfoui, sinon le premier départ sur une couche persistante
    const sh = evs.findIndex((e) => e.weakType === 'SH');
    const i = sh >= 0 ? sh : Math.max(0, evs.findIndex((e) => e.problem === 'persistent'));
    selectEvent(i);
    $('#cvSlope').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

// ---------- versant ----------
function eventAtCursor() {
  const sim = state.sim;
  if (!sim || state.ci === 0) return null;
  const id = sim.cols[state.ci].id;
  const t0 = sim.snaps[0][state.idx]?.t;
  return sim.events.find((e) => e.aspect === id && e.t >= t0 && e.t - t0 <= 3600e3) || null;
}
function startAnim(ev) { state.anim = { ev, start: performance.now() }; state.shownEvent = ev; loopAnim(); }
function loopAnim() {
  if (!state.anim) return;
  renderSlope(true);
  const el = (performance.now() - state.anim.start) / 1000;
  if (el < 12) requestAnimationFrame(loopAnim); else { state.anim = null; renderSlope(false); }
}
function renderSlope(animating) {
  const sim = state.sim;
  const cv = $('#cvSlope'), info = $('#slopeInfo');
  const slope = state.ci === 0 ? state.p.slope : sim?.cols[state.ci].slope ?? state.p.slope;
  const path = buildPath(sim?.p ?? state.p, slope);
  const snap = sim?.snaps[state.ci][state.idx];
  let ev = null, animT = 99;
  if (animating && state.anim) { ev = state.anim.ev; animT = (performance.now() - state.anim.start) / 1000; }
  else if (state.skier?.triggered) ev = state.skier.event;
  else ev = eventAtCursor() || (state.shownEvent && Math.abs(state.shownEvent.t - (snap?.t ?? 0)) < 2 * 3600e3 ? state.shownEvent : null);
  drawSlope(cv, path, snap, ev, ev ? animT : 0, { zone: '▲ ' + (getLang() === 'fr' ? 'zone de départ' : 'release zone') });
  if (!snap) { info.innerHTML = ''; return; }
  let html = '';
  if (state.skier) {
    html += state.skier.triggered ? `<span class="alert">${t('skierYes')}</span>` : `<span class="okmsg">${t('skierNo')}</span>`;
    const e = state.skier.event;
    if (e) html += `<span>SK <b>${fmt(e.SK)}</b></span><span>rc <b>${fmt(e.rc)} m</b></span><span>${t('weak')} <b>${t(`grains.${e.weakType}.n`)}</b></span><span>${t('depth')} <b>${(e.depth * 100).toFixed(0)} cm</b></span>`;
  }
  if (ev && ev.flow) {
    const f = ev.flow;
    html += `<span class="alert">${t('kinds.' + ev.kind)} (${ev.trigger === 'skier' ? t('evSkier') : t('evNatural')})</span>
      <span>${t('size')} <b>${ev.size}</b></span><span>${t('depth')} <b>${(ev.depth * 100).toFixed(0)} cm</b></span>
      <span>${t('weak')} <b>${t(`grains.${ev.weakType}.n`)}</b></span><span>${t('vmax')} <b>${f.vmax.toFixed(0)} m/s</b></span>
      <span>${t('runout')} <b>${f.runout.toFixed(0)} m</b></span><span>${t('alpha')} <b>${f.alpha.toFixed(1)}°</b></span>
      <span>${t('pressure')} <b>${f.pressure.toFixed(0)} kPa</b></span><span>μ <b>${f.mu.toFixed(2)}</b></span>
      <span class="help flow-note">${t('flowNote')}</span>`;
  } else if (!state.skier) html += `<span class="help">${t('noEvent')}</span>`;
  info.innerHTML = html;
}
function skierTest() {
  const sim = state.sim;
  if (!sim) return;
  if (state.ci === 0) { state.ci = 1; }
  const snap = sim.snaps[state.ci][state.idx];
  const lay = decodeSnapshot(snap);
  const res = skierTestSnapshot(snap, lay, sim.cols[state.ci].slope, sim.cols[state.ci].id, sim.p);
  if (res.event) res.event.flow = runVoellmy(buildPath(sim.p, sim.cols[state.ci].slope), res.event.depth, sim.p, res.event.size);
  state.skier = res;
  if (res.triggered) startAnim(res.event); else { state.anim = null; renderSlope(false); }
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
    download('avalaaaanche-session.json', JSON.stringify({ version: 2, forcing: sim?.forcing, params: sim?.p ?? state.p, ...(sim?.session ?? {src: state.src, preset: state.preset, start: state.start, seed: state.seed, segments: state.segments}) }, null, 2), 'application/json');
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

// ---------- câblage ----------
// ---------- coque : tiroir des réglages, onglets des vues, thème, résumé du site ----------
function openDrawer(open) {
  const d = $('#drawer');
  d.classList.toggle('open', open);
  d.setAttribute('aria-hidden', String(!open));
  $('#scrim').classList.toggle('hidden', !open);
  $('#settingsBtn').setAttribute('aria-expanded', String(open));
  if (open) { picker?.refresh(); $('#drawerClose').focus(); } else $('#settingsBtn').focus();
}
function showView(view) {
  state.view = view;
  document.querySelectorAll('#viewTabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.dataset.view !== view));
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
  const sim = state.sim, p = sim?.p ?? state.p;
  const place = state.placeLabel || `${p.latitude.toFixed(3)}°, ${p.longitude.toFixed(3)}°`;
  const parts = [`${place} · ${p.altitude} m · ${t('slopeShort')} ${p.slope}°`];
  if (sim?.recs.length) parts.push(`${fmtDay(sim.recs[0].t)} → ${fmtDay(sim.recs[sim.recs.length - 1].t)}`);
  $('#siteSummary').innerHTML = parts.map((s) => `<span>${s.replace(/</g, '&lt;')}</span>`).join('');
}

function bind() {
  bindAnalysis(state);
  $('#multi').onchange = () => useStation(state.mfStationId);
  $('#dem').onclick = async () => {
    const btn = $('#dem'), out = $('#demInfo');
    if (state.p.horizon) {
      delete state.p.horizon; out.textContent = ''; btn.dataset.i18n = 'dem'; btn.textContent = t('dem'); return;
    }
    const { latitude, longitude } = state.p;
    btn.disabled = true; out.textContent = '…';
    try {
      const profile = await fetchHorizon(latitude, longitude);
      if (latitude !== state.p.latitude || longitude !== state.p.longitude) return;
      state.p.horizon = profile;
      out.textContent = t('skyView') + ' ' + profile.sky.toFixed(2) + ' · ' + profile.angles.map(a => Math.round(a) + '°').join(' ');
      btn.dataset.i18n = 'removeDem'; btn.textContent = t('removeDem');
    } catch (e) { out.textContent = t('loadErr') + ' · ' + e.message; }
    finally { btn.disabled = false; }
  };
  $('#settingsBtn').onclick = () => openDrawer(!$('#drawer').classList.contains('open'));
  $('#drawerClose').onclick = () => openDrawer(false);
  $('#scrim').onclick = () => openDrawer(false);
  $('#drawer').addEventListener('keydown', (e) => { if (e.key === 'Escape') openDrawer(false); });
  $('#drawer').addEventListener('change', () => updateSiteSummary());
  document.querySelectorAll('#viewTabs button').forEach((b) => { b.onclick = () => showView(b.dataset.view); });
  $('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  document.querySelectorAll('.menu-body button, .menu-body a').forEach((b) => b.addEventListener('click', () => { $('.menu').open = false; }));
  $('#runBtn').onclick = () => { openDrawer(false); run(); };
  $('#helpBtn').onclick = () => { showWelcome(true); $('#welcome').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#welcomeClose').onclick = () => showWelcome(false);
  $('#exampleBtn').onclick = runExample;
  document.querySelectorAll('.lang button').forEach((b) => {
    b.onclick = () => { setLang(b.dataset.lang); refreshLang(); };
  });
  document.querySelectorAll('#srcTabs button').forEach((b) => {
    b.onclick = () => {
      state.src = b.dataset.src;
      document.querySelectorAll('#srcTabs button').forEach((x) => x.classList.toggle('on', x === b));
      document.querySelectorAll('.src').forEach((x) => x.classList.toggle('hidden', x.dataset.src !== state.src));
    };
  });
  $('#preset').onchange = (e) => loadPreset(e.target.value);
  ['#scStart', '#apiStart', '#apiEnd'].forEach((id) => bindDayField($(id)));
  $('#scStart').addEventListener('change', () => { const d = getDay($('#scStart')); if (d) state.start = d; });
  $('#addSeg').onclick = () => { state.segments.push({ type: 'clear', ...SEGMENT_TYPES.clear }); markCustom(); renderSegments(); };
  $('#forcingFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const txt = await f.text();
      state.fileForcing = /\[HEADER\]/i.test(txt) ? parseSMET(txt) : parseCSV(txt);
      if (!state.fileForcing.records.length) throw Error(t('noData'));
      const r = state.fileForcing.records;
      $('#fileInfo').textContent = `${f.name} · ${r.length} h · ${fmtDate(r[0].t)} → ${fmtDate(r[r.length - 1].t)}${t('tzSuffix')}`;
      if (state.fileForcing.meta.altitude != null) $('#fileAlt').value = state.fileForcing.meta.altitude;
    } catch (err) { state.fileForcing = null; $('#fileInfo').textContent = `${t('loadErr')} : ${err.message}`; }
  };
  $('#apiFetch').onclick = async () => {
    $('#apiInfo').textContent = '…';
    try {
      const start = getDay($('#apiStart')), end = getDay($('#apiEnd'));
      if (!start || !end || start > end) { $('#apiInfo').textContent = t('dateRangeErr'); return; }
      const f = await fetchOpenMeteo({ lat: state.p.latitude, lon: state.p.longitude, start, end, altitude: state.p.altitude });
      state.apiForcing = state.apiBase = f;
      state.apiRange = { start, end };
      resetStation();
      $('#mfSearch').disabled = false;
      $('#apiInfo').textContent = `${f.records.length} h · ${f.meta.source} · ${f.meta.altitude} m${f.meta.freeWind ? ' · ' + t('freeWindOk') : ''}`;
    } catch (err) { $('#apiInfo').textContent = `${t('loadErr')} : ${err.message}`; }
  };
  $('#mfSearch').onclick = searchStations;
  listMassifs().then((ms) => {
    const saved = localStorage.getItem('ava.braMassif') || 'Aravis';
    $('#braMassif').innerHTML = ms.map((m) => `<option${m === saved ? ' selected' : ''}>${m}</option>`).join('');
  }).catch(() => {});
  $('#braLoad').onclick = async () => {
    const sim = state.sim;
    if (!sim?.done) { $('#braInfo').textContent = t('braNeedSim'); return; }
    const massif = $('#braMassif').value;
    localStorage.setItem('ava.braMassif', massif);
    const start = parisDay(sim.t0), end = parisDay(sim.recs[sim.recs.length - 1].t);
    const bar = $('#braBar'), box = bar.parentElement, btn = $('#braLoad');
    bar.style.transform = 'scaleX(0)'; box.classList.remove('hidden'); btn.disabled = true;
    $('#braInfo').textContent = fill(t('braLoading'), { n: 0, tot: '…' });
    try {
      const bulletins = await fetchBulletins(massif, start, end, (n, tot) => {
        $('#braInfo').textContent = fill(t('braLoading'), { n, tot });
        bar.style.transform = `scaleX(${(n / tot).toFixed(3)})`;
      });
      state.bra = { massif, bulletins, snow: snowSeries(bulletins) };
      $('#braInfo').textContent = fill(t('braLoaded'), { n: bulletins.length, massif })
        + (bulletins.failed ? ` · ${fill(t('braFailed'), { n: bulletins.failed })}` : '');
      render();
    } catch (err) { $('#braInfo').textContent = `${t('loadErr')} : ${err.message}`; }
    finally { box.classList.add('hidden'); btn.disabled = false; }
  };
  $('#braDay').onclick = openBraDay;
  $('#braDialog').addEventListener('click', (e) => { if (e.target.id === 'braDialog' || e.target.id === 'braDlgClose') $('#braDialog').close(); });
  $('#mfStation').onchange = (e) => useStation(e.target.value);
  $('#colorBy').onchange = (e) => { state.colorBy = e.target.value; render(); };
  $('#timeSlider').oninput = (e) => { state.idx = +e.target.value; state.skier = null; render(); };
  $('#cvStrat').onclick = (e) => {
    if (!state.sim) return;
    const g = stratGeometry($('#cvStrat'), state.sim);
    const r = e.target.getBoundingClientRect();
    state.idx = clamp(Math.round(((e.clientX - r.left - g.L) / g.pw) * g.n), 0, state.sim.snaps[0].length - 1);
    $('#timeSlider').value = state.idx; state.skier = null; render();
  };
  bindRose();
  $('#skierBtn').onclick = skierTest;
  $('#replayBtn').onclick = () => { const ev = state.skier?.triggered ? state.skier.event : eventAtCursor() || state.shownEvent; if (ev) startAnim(ev); };
  $('#playBtn').onclick = () => {
    state.playing = !state.playing;
    $('#playBtn').textContent = state.playing ? '❚❚' : '▶';
    const step = () => {
      if (!state.playing || !state.sim) return;
      const n = state.sim.snaps[0].length;
      state.idx = (state.idx + Math.max(1, Math.round(n / 400))) % n;
      $('#timeSlider').value = state.idx; render();
      setTimeout(step, 40);
    };
    step();
  };
  document.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => exportAs(b.dataset.export); });
  $('#sessionFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s.params || Object.keys(DEFAULT_PARAMS).some(k => k in s.params && typeof s.params[k] !== typeof DEFAULT_PARAMS[k]) ||
          (s.segments && (!Array.isArray(s.segments) || s.segments.some(seg =>
            Object.entries(seg).some(([k,v]) => k !== 'type' && !Number.isFinite(v)))))) throw Error('JSON');
      if (s.params.horizon && (!Array.isArray(s.params.horizon.angles) || !s.params.horizon.angles.every(Number.isFinite) ||
          !Number.isFinite(s.params.horizon.sky))) throw Error('JSON · DEM');
      siteChanged();
      state.p = { ...DEFAULT_PARAMS, ...s.params };
      if (s.forcing?.records?.length && s.forcing.meta) {
        if (s.forcing.records.some((r,i) => !Number.isFinite(r.TA) || !Number.isFinite(r.t) ||
          (i && r.t - s.forcing.records[i-1].t !== 3600000))) throw Error('UTC / TA');
        state.fileForcing = s.forcing;
        $('#fileAlt').value = s.forcing.meta.altitude ?? state.p.altitude;
        $('#fileInfo').textContent = f.name + ' · ' + s.forcing.records.length + ' h';
        $('#srcTabs [data-src="file"]').click();
      } else $('#srcTabs [data-src="scenario"]').click();
      if (state.p.horizon) {
        $('#dem').dataset.i18n = 'removeDem';
        $('#demInfo').textContent = t('skyView') + ' ' + state.p.horizon.sky.toFixed(2);
      }
      state.segments = s.segments || state.segments; state.start = s.start || state.start; state.seed = s.seed ?? 42; state.preset = s.preset || 'custom';
      $('#scSeed').value = state.seed; $('#preset').value = state.preset; setDay($('#scStart'), state.start);
      buildParams(); renderSegments(); picker?.setView(state.p.latitude, state.p.longitude); status('Session OK');
    } catch (err) { status(`${t('loadErr')} : ${err.message}`, true); }
  };
  window.addEventListener('resize', () => render());
  document.addEventListener('keydown', (e) => {
    if (!state.sim || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const n = state.sim.snaps[0].length;
    if (e.key === 'ArrowRight') state.idx = Math.min(n - 1, state.idx + (e.shiftKey ? 24 : 1));
    else if (e.key === 'ArrowLeft') state.idx = Math.max(0, state.idx - (e.shiftKey ? 24 : 1));
    else return;
    $('#timeSlider').value = state.idx; state.skier = null; render();
  });
}
function refreshLang() {
  refreshDayFields();
  document.querySelectorAll('.lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === getLang()));
  apply(); buildPresetSelect(); buildParams(); renderSegments();
  updateThemeBtn();
  $('#runBtn').textContent = t('run');
  if (state.sim?.done) status(`${t('done')} · ${state.sim.events.length} ${t('events')}`);
  render();
}

function init() {
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  setDay($('#apiEnd'), iso(new Date(today.getTime() - 7 * 86400e3)));
  setDay($('#apiStart'), iso(new Date(today.getTime() - 67 * 86400e3)));
  setLang(getLang());
  buildPresetSelect();
  loadPreset(state.preset);
  buildParams();
  bind();
  refreshLang();
  initMap();
  showWelcome(localStorage.getItem(WELCOME_KEY) !== 'seen');
  run();
}
init();
