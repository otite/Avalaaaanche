import { t } from './i18n.js';
import { fmtDayISO } from '../core/util.js';

const $ = id => document.getElementById(id);

export function weatherLabel(meta) {
  return meta.station ? t('quick.station').replace('{name}', meta.station.nom) : t('quick.fallback');
}

// La validation est attachée au point choisi. Un nouveau clic sur la carte
// invalide à la fois le préchargement et une éventuelle demande de lancement.
export function createQuickStart({ state, range, prepare, launch, customize }) {
  let point = { phase: 'idle' }, timer;
  const button = $('analyzeBtn');
  function paint() {
    if (!point) return;
    const { phase, confirmed } = point;
    $('quickPanel').toggleAttribute('data-empty', phase === 'idle');
    const { latitude, longitude, altitude, slope } = state.p;
    const coordinates = latitude.toFixed(4) + '°, ' + longitude.toFixed(4) + '°';
    const dates = range();
    $('quickPeriod').textContent = dates ? fmtDayISO(dates.start) + ' → ' + fmtDayISO(dates.end) + ' UTC' : '—';
    $('quickLocation').textContent = phase === 'idle' ? t('quick.choose') : state.placeLabel || state.area || coordinates;
    $('quickTerrain').textContent = phase === 'idle' ? t('quick.lead')
      : phase === 'elevation' || phase === 'missing' ? t('quick.' + phase)
      : [state.placeLabel && state.area !== state.placeLabel && state.area, altitude + ' m', t('slopeShort') + ' ' + slope + '°'].filter(Boolean).join(' · ');
    $('quickWeather').textContent = phase === 'ready' ? weatherLabel(state.apiForcing.meta)
      : phase === 'loading' ? t(state.apiBase ? 'quick.stations' : 'quick.model')
      : phase === 'failed' ? t('quick.unavailable') : 'Open-Meteo + Météo-France';
    $('retryAltitude').hidden = phase !== 'missing';
    $('customizeBtn').textContent = t(phase === 'missing' ? 'enterAltitude' : 'quick.customize');
    button.hidden = phase === 'missing';
    button.disabled = phase === 'idle' || phase === 'missing' || !!confirmed;
    button.setAttribute('aria-busy', String(!!confirmed));
    button.textContent = t(confirmed ? 'quick.preparing' : phase === 'failed' ? 'quick.retry' : 'quick.analyze');
  }
  async function load() {
    clearTimeout(timer);
    const target = point;
    target.phase = 'loading';
    paint();
    const ok = await prepare();
    if (point !== target) return;
    target.phase = ok ? 'ready' : 'failed';
    if (!ok) target.confirmed = false;
    paint();
    if (target.confirmed) launch();
  }
  function picked(pending, altitude) {
    if (!point) return;
    clearTimeout(timer);
    if (pending) point = { phase: 'elevation' };
    else if (altitude == null) point = { phase: 'missing' };
    else {
      point.phase = 'waiting';
      if (point.confirmed) { load(); return; }
      timer = setTimeout(load, 350);
    }
    paint();
  }
  button.onclick = () => {
    if (!point || button.disabled) return;
    if (point.phase === 'ready') { launch(); return; }
    point.confirmed = true;
    if (point.phase === 'waiting' || point.phase === 'failed') load();
    else paint();
  };
  $('customizeBtn').onclick = customize;
  return {
    get active() { return !!point; },
    open() { clearTimeout(timer); point = { phase: 'idle' }; },
    close() { clearTimeout(timer); point = null; },
    picked, paint,
  };
}
