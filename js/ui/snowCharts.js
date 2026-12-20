import { grainColor, GRAIN_BY_CODE, HARDNESS_LABELS } from '../core/constants.js';
import { clamp, fmtDate, HOUR } from '../core/util.js';
import { decodeSnapshot } from '../terrain/simulation.js';
import { skierTestSnapshot, windSlabSignal } from '../terrain/release.js';
import { getLang, t } from './i18n.js';
import { windLabel } from './verdict.js';
import { drawStrat, drawProfile, legendHTML } from './charts.js';
import { stratHour, layerAtHeight, layerDepths } from './snowProbe.js';
import { createGrainGuide } from './grainGuide.js';
import { createCriticalExplanation } from './criticalLayer.js';
import { createStratZoom } from './stratZoom.js';
import { groupProfileLayers } from './profileLayers.js';

const $ = id => document.getElementById(id);
const date = time => fmtDate(time) + t('tzSuffix');
const defaultLayer = snap => snap.sum.weak >= 0 ? snap.sum.weak : snap.n - 1;

function legend(mode) {
  const marks = ['Release', 'Critical'].map((name, i) => {
    const title = t('leg' + name);
    return '<span class="tip" tabindex="0"><i class="mk mk-' + (i ? 'crit' : 'rel') + '"></i>' + title +
      '<span class="tipbox" role="tooltip"><b>' + title + '</b>' + t('leg' + name + 'D') + '</span></span>';
  });
  $('stratLegend').innerHTML = legendHTML(mode, t) + '<span class="legsep"></span>' + marks.join('');
}

export function createSnowCharts(selectHour, replay) {
  const guide = createGrainGuide();
  const why = createCriticalExplanation();
  let column, params;
  const strat = $('cvStrat'), profile = $('cvProfile'), probe = $('stratProbe');
  const up = $('layerUp'), down = $('layerDown'), critical = $('layerCritical');
  const hidden = new Set();
  // Ne garder que la coupe consultée, même après lecture d'une saison entière.
  let lastSnap, decoded, groups, wind, simplified = true;
  function layers(snap) {
    if (snap !== lastSnap) {
      decoded = decodeSnapshot(snap);
      const test = skierTestSnapshot(snap, decoded, column.slope, column.id, params);
      wind = windSlabSignal(snap, decoded, params, test);
      groups = groupProfileLayers(snap, decoded, test.triggered ? test.event.weakIndex : -1, wind.weakIndex);
      lastSnap = snap;
    }
    return decoded;
  }
  // La sélection reste toujours un indice physique, même au milieu d'un groupe.
  function rowIndex(j) {
    return simplified && j >= 0 ? groups.findIndex(row => row.last >= j) : j;
  }

  let project, aspect, series, current, mode, start, lang, geometry, scale, selected, hover, drag, pending;
  let number, precise;
  const cm = m => number.format(100 * m) + ' cm';
  const score = v => v < 9 ? precise.format(v) : '—';
  const properties = layer => ({
    rho: Math.round(layer.rho) + ' kg/m³', T: number.format(layer.T) + ' °C',
    lwc: t('cLwc') + ' ' + number.format(layer.lwc * 100) + ' %',
    wind: t('windShare') + ' ' + number.format(layer.windFraction * 100) + ' %',
  });

  const zoom = createStratZoom(strat, () => geometry, () => {
    const layer = layers(series[current])[selected];
    return { time: current + .5, height: layer ? (layer.z0 + layer.z1) / 2 : NaN };
  }, () => {
    drawTimeline();
    if (hover) preview(null);
    else positionProbe(current, layers(series[current])[selected]);
  });
  function drawTimeline() {
    geometry = drawStrat(strat, project, aspect, mode, current, t('axisHeight'), zoom.view, $('windHatch').checked);
    probe.style.top = geometry.T + 'px';
    probe.style.height = geometry.ph + 'px';
  }
  function positionProbe(i, l) {
    const g = geometry;
    probe.classList.toggle('hidden', (!hover && !l) || i < g.first || i > g.last);
    probe.classList.toggle('preview', !!hover && i !== current);
    probe.style.left = clamp(g.x(i), g.L, g.L + g.pw) + 'px';
    const top = l && Math.max(0, g.y(l.z1) - g.T);
    const bottom = l && Math.min(g.ph, g.y(l.z0) - g.T);
    probe.firstElementChild.hidden = !l || top > bottom;
    if (l) probe.firstElementChild.style.top = (top + bottom) / 2 + 'px';
  }

  function paint() {
    const i = hover?.i ?? current, snap = series[i], lay = layers(snap);
    const j = hover?.j ?? selected, l = lay[j], s = snap.sum;
    const time = date(snap.t), crit = s.weak >= 0 ? t('critical') + ' · SK ' + score(s.SK) + ' · rc ' + (s.rc < 9 ? score(s.rc) + ' m' : '—') : '';
    const rows = simplified ? groups : lay, index = rowIndex(j), row = rows[index];
    const count = simplified && row ? row.last - row.first + 1 : 1;
    // Garder les codes fixes pendant le survol et le glissement.
    scale = drawProfile(profile, snap, lay, crit, j, hidden, simplified ? groups : null, i === current ? selected : j, wind.weakIndex);
    const base = lay[wind.weakIndex], button = $('windInterface');
    button.classList.toggle('hidden', !base);
    if (base) {
      button.textContent = [windLabel(wind, t), cm(lay.at(-1).z1 - base.z1) + ' ' + t('windSignal.vertical'),
        t('windSignal.interface') + ' ' + GRAIN_BY_CODE[base.type]].join(' · ');
    }
    $('simpleCount').textContent = groups.length;
    $('detailedCount').textContent = lay.length;
    $('profileTime').textContent = time;
    $('stratTime').textContent = t(hover ? 'meteoPreview' : 'meteoSelected') + ' · ' + time;
    const release = snap.natural?.flow ? snap.natural : null;
    $('stratHS').textContent = 'HS ' + cm(snap.HS) + (release ? ' · ' + t('legRelease') + ' · ' + t('kinds.' + release.kind) : '');
    $('stratRelease').classList.toggle('hidden', !series[current].natural?.flow || i !== current);
    positionProbe(i, l);

    const code = l && GRAIN_BY_CODE[l.type];
    const label = l ? code + ' · ' + t('grains.' + code + '.n') : '';
    for (const el of [$('stratGrain'), $('profileGrain')]) {
      el.textContent = label;
      el.style.setProperty('--grain', l ? grainColor(l.type) : 'transparent');
    }
    $('profileGrain').classList.toggle('empty', !l);
    if (!l) $('profileGrain').textContent = snap.n ? t('layerInspect') : t('emptySlope');
    let depths = '', values = '', indices = '', detail = '';
    if (l) {
      const [top, bottom] = layerDepths(lay, j);
      depths = number.format(top * 100) + '–' + cm(bottom) + ' ' + t('belowSurface');
      const props = {
        ...properties(l),
        SK: 'SK ' + score(l.SK), rc: 'rc ' + (l.rc < 9 ? score(l.rc) + ' m' : '—'),
        born: t('cAge') + ' · ' + date(start + Math.round(l.born * 24) * HOUR),
      };
      detail = [depths, mode === 'grain' ? props.T + ' · ' + props.rho : props[mode]].join(' · ');
      const hardness = HARDNESS_LABELS[clamp(Math.round(row.hh), 1, 6)];
      const shown = count > 1 ? properties(row) : props;
      values = [shown.T, shown.rho, shown.lwc, shown.wind, t('legendHH') + ' ' + hardness].join(' · ');
      indices = [props.SK, props.rc, 'Sn ' + score(l.Sn)].join(' · ');
      if (count > 1) {
        const [upper, lower] = layerDepths(rows, index);
        depths = number.format(upper * 100) + '–' + cm(lower) + ' ' + t('belowSurface');
        indices = t('profileMode.indices').replace('{depth}', cm(top)) + ' · ' + indices;
      }
    }
    $('stratValue').textContent = detail;
    $('profileDepth').textContent = depths;
    const average = count > 1 ? t('profileMode.average').replace('{n}', count) : '';
    $('profileAverage').hidden = !average;
    $('profileAverage').textContent = average;
    $('profileValues').textContent = values;
    $('profileIndices').textContent = indices;
    $('layerNumber').textContent = l ? (index + 1) + ' / ' + rows.length : '—';
    up.disabled = !l || index >= rows.length - 1;
    down.disabled = !l || index <= 0;
    critical.disabled = s.weak < 0;
    why.update(snap, lay, j, column, params, t, lang);
    if (!hover) {
      guide.update(code, mode);
      strat.setAttribute('aria-valuenow', current);
      strat.setAttribute('aria-valuetext', time + ' · ' + $('stratHS').textContent);
      profile.setAttribute('aria-valuemax', Math.max(0, rows.length - 1));
      profile.setAttribute('aria-valuenow', Math.max(0, index));
      profile.setAttribute('aria-disabled', String(!l));
      profile.setAttribute('aria-valuetext', l ? [label, depths, average, values, indices].filter(Boolean).join(', ') : t('emptySlope'));
    }
  }

  function hit(canvas, event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const timeline = canvas === strat;
    const i = timeline ? stratHour(geometry, x, y, series.length) : current;
    const snap = series[i], g = timeline ? geometry : scale;
    const label = g.labelAt?.(x, y);
    if (label >= 0) return { i, j: label };
    const weak = timeline && snap.sum.SK >= 1 ? -1 : snap.sum.weak;
    const j = layerAtHeight(layers(snap), g.z(y), weak, g.z(0) - g.z(2));
    return { i, j };
  }
  function preview(point) {
    if (point?.i === hover?.i && point?.j === hover?.j) return;
    hover = point;
    paint();
  }
  function commit({ i, j }, canvas) {
    hover = null;
    guide.follow();
    // Transmettre la couche visée dès le rendu de la nouvelle heure pour éviter
    // un recadrage intermédiaire sur la couche critique par défaut.
    pending = j >= 0 ? { j, canvas } : null;
    selectHour(i);
    pending = null;
  }
  function choose(j) {
    hover = null;
    guide.follow();
    selected = j;
    if (zoom.reveal()) drawTimeline();
    paint();
  }
  function adjacent(delta) {
    layers(series[current]);
    const row = simplified && groups[rowIndex(selected)];
    return (row ? (delta > 0 ? row.last : row.first) : selected) + delta;
  }
  function setProfileMode(simple) {
    simplified = simple;
    $('profileSimple').setAttribute('aria-pressed', String(simple));
    $('profileDetailed').setAttribute('aria-pressed', String(!simple));
    $('profileModeHelp').hidden = !simple;
    $('profileHelp').hidden = simple;
    $('profileCurves').classList.toggle('hidden', simple);
    profile.setAttribute('aria-describedby', simple ? 'profileModeHelp' : 'profileHelp');
    hover = null;
    if (series) paint();
  }
  $('profileSimple').onclick = () => setProfileMode(true);
  $('profileDetailed').onclick = () => setProfileMode(false);
  $('windHatch').onchange = drawTimeline;
  $('windInterface').onclick = () => {
    layers(series[current]);
    if (wind.weakIndex != null) choose(wind.weakIndex);
  };
  for (const canvas of [strat, profile]) {
    canvas.setAttribute('aria-valuemin', 0);
    canvas.onpointermove = event => {
      if (canvas === strat && zoom.move(event)) return;
      if (!geometry || event.isPrimary === false || (drag == null && event.pointerType === 'touch')) return;
      preview(hit(canvas, event));
    };
    canvas.onpointerdown = event => {
      if (canvas === strat && geometry && zoom.down(event)) {
        drag = null; preview(null);
        return;
      }
      if (!geometry || event.isPrimary === false || event.button !== 0) return;
      drag = event.pointerId;
      if (canvas !== strat) canvas.setPointerCapture(drag);
      preview(hit(canvas, event));
    };
    canvas.onpointerup = event => {
      if (canvas === strat && zoom.up(event)) return;
      if (drag !== event.pointerId) return;
      drag = null;
      commit(hit(canvas, event), canvas);
    };
    canvas.onpointercancel = canvas.onlostpointercapture = event => {
      if (canvas === strat) zoom.up(event);
      drag = null; preview(null);
    };
    canvas.onpointerleave = canvas.onblur = () => { if (drag == null) preview(null); };
    canvas.onkeydown = event => {
      if (!geometry) return;
      const delta = event.shiftKey ? 24 : 1, last = series.length - 1, n = series[current].n;
      const hours = { ArrowLeft: current - delta, ArrowRight: current + delta, PageDown: current - 24, PageUp: current + 24 };
      const positions = { ArrowUp: adjacent(1), ArrowDown: adjacent(-1) };
      Object.assign(canvas === strat ? hours : positions, { Home: 0, End: canvas === strat ? last : n - 1 });
      const key = event.key;
      if (canvas === strat && zoom.key(event)) { event.preventDefault(); event.stopPropagation(); return; }
      if (Object.hasOwn(hours, key)) commit({ i: clamp(hours[key], 0, last), j: -1 });
      else if (Object.hasOwn(positions, key) && n) choose(clamp(positions[key], 0, n - 1));
      else if (key === 'Escape') choose(defaultLayer(series[current]));
      else return;
      event.preventDefault(); event.stopPropagation();
    };
  }
  up.onclick = () => choose(adjacent(1));
  down.onclick = () => choose(adjacent(-1));
  critical.onclick = () => {
    choose(series[current].sum.weak);
    why.reveal();
  };
  $('whySelect').onclick = () => choose(series[current].sum.weak);
  $('stratRelease').onclick = () => replay(series[current].natural);
  for (const button of document.querySelectorAll('[data-curve]')) {
    const name = button.dataset.curve;
    button.onclick = () => {
      if (hidden.has(name)) hidden.delete(name); else hidden.add(name);
      button.setAttribute('aria-pressed', String(!hidden.has(name)));
      paint();
    };
  }

  return {
    snapshot(snap) {
      // Si les observations changent, l'indice de la couche peut changer lui aussi.
      const layer = series?.[current] === snap && layers(snap)[selected];
      const depth = layer ? Math.max(0, snap.HS - (layer.z0 + layer.z1) / 2) : undefined;
      return { simplified, depth, zoom: zoom.snapshot() };
    },
    restore(focus) {
      if (focus.depth != null) {
        const snap = series[current];
        const index = layerAtHeight(layers(snap), snap.HS - focus.depth, -1, 0);
        if (index >= 0) selected = index;
      }
      setProfileMode(focus.simplified);
      zoom.restore(focus.zoom);
    },
    update(sim, ci, index, color, origin) {
      const next = sim.snaps[ci];
      if (!next[index]) return;
      column = sim.cols[ci]; params = sim.p;
      const moved = series?.[current] !== next[index];
      if (pending) selected = pending.j;
      else if (moved) selected = defaultLayer(next[index]);
      if (lang !== getLang() || mode !== color) legend(color);
      if (lang !== getLang()) {
        lang = getLang();
        number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
        precise = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
        up.title = t('shallower'); down.title = t('deeper');
        up.setAttribute('aria-label', up.title); down.setAttribute('aria-label', down.title);
      }
      series = next; current = index; mode = color; start = origin; hover = null;
      project = sim; aspect = ci;
      zoom.update(sim, pending ? pending.canvas === profile : moved);
      drawTimeline();
      strat.setAttribute('aria-valuemax', series.length - 1);
      paint();
    },
  };
}
