import { fmtDate } from '../core/util.js';
import { releaseScene, sceneFrame } from '../terrain/replay.js';
import { isWindSlabEvent } from '../terrain/release.js';
import { prepareSection, drawRunout } from './slopeScene.js';
import { grainColor } from '../core/constants.js';
import { t, getLang } from './i18n.js';

const $ = id => document.getElementById(id);
const centimeters = m => Number((m * 100).toFixed(1)).toLocaleString(getLang());
const cm = m => centimeters(m) + ' cm';
const decimal = x => x.toFixed(1).replace('.', getLang() === 'fr' ? ',' : '.');
const grain = layer => t('grains.' + layer.grain + '.n');
const date = time => fmtDate(time) + t('tzSuffix');

export function createSlopePlayer({ onAspect, onEvent, stopTimeline }) {
  const canvas = $('cvSlope'), runout = $('cvRunout'), scrub = $('slopeScrub');
  const aspect = $('slopeAspect'), events = $('slopeEvents'), layer = $('packLayer');
  const play = $('slopePlay'), speed = $('slopeSpeed'), column = $('packColumn');
  let sim, ci, index, scene, section, lang, size, selected, raf = null;
  let elapsed = 0, lastTime = 0, count = 0;

  function pause() {
    if (raf !== null) window.cancelAnimationFrame(raf);
    raf = null;
    play.textContent = '▶';
    play.setAttribute('aria-label', t('play'));
  }
  function tick(now) {
    elapsed = Math.min(scene.duration, elapsed + Math.max(0, now - lastTime) * Number(speed.value) / 1000);
    lastTime = now;
    draw();
    if (elapsed < scene.duration) raf = window.requestAnimationFrame(tick);
    else pause();
  }
  function resume() {
    stopTimeline();
    if (elapsed >= scene.duration) elapsed = 0;
    lastTime = performance.now();
    play.textContent = 'Ⅱ';
    play.setAttribute('aria-label', t('pause'));
    raf = window.requestAnimationFrame(tick);
  }
  function draw() {
    const frame = sceneFrame(scene, elapsed);
    section.draw(frame, selected, t('localSection'));
    const seam = $('slopeInterface');
    const released = frame.crack > 0;
    seam.classList.toggle('released', released);
    seam.classList.toggle('hidden', !(scene.depth > 0));
    if (scene.depth > 0) seam.textContent = t(released ? 'releasePlane' : 'testPlane') + ' · ' + cm(scene.depth);
    const limit = scene.flow && scene.flow.runout >= scene.path.pts.at(-1).s;
    if (scene.path) drawRunout(runout, scene, frame);
    let phase = frame.phase;
    if (phase === 'loading' && scene.mode === 'natural') phase = 'natural';
    if (phase === 'fracture' && scene.event.kind !== 'slab') phase = 'sliding';
    if (phase === 'stopped' && limit) phase = 'limit';
    $('slopePhase').textContent = t('phases.' + phase);
    $('slopeSpeedInfo').textContent = scene.flow
      ? ['t = ' + decimal(frame.seconds) + ' s', 's = ' + Math.round(frame.s) + ' m', 'v = ' + decimal(frame.v) + ' m/s'].join('  ·  ')
      : '';
    scrub.value = scene.duration ? Math.round(elapsed / scene.duration * 1000) : 0;
  }
  function inspect(j) {
    selected = j;
    layer.value = String(j);
    const l = scene.layers[j];
    $('slopeSelection').classList.toggle('hidden', !l);
    $('slopeSelection').style.setProperty('--grain', l ? grainColor(l.type) : 'transparent');
    $('slopeSelection').textContent = l ? l.grain + ' · ' + grain(l) + ' · ' + centimeters(l.top) + '–' + cm(l.bottom) : '';
    for (const bar of column.children) bar.classList.toggle('chosen', Number(bar.dataset.index) === j);
    $('packDetails').textContent = l ? [grain(l), cm(l.bottom - l.top), Math.round(l.rho) + ' kg/m³',
      l.T.toFixed(1) + ' °C', t('liquidWater') + ' ' + (l.lwc * 100).toFixed(1) + ' %',
      t('windShare') + ' ' + Math.round(l.windFraction * 100) + ' %'].join(' · ') : '';
  }
  function buildInspector() {
    column.replaceChildren();
    layer.replaceChildren();
    layer.disabled = !scene.layers.length;
    for (let j = scene.layers.length - 1; j >= 0; j--) {
      const l = scene.layers[j];
      layer.add(new Option(l.grain + ' · ' + centimeters(l.top) + '–' + cm(l.bottom), j));
      const bar = document.createElement('span');
      bar.dataset.index = j;
      bar.style.top = (100 * l.top / scene.thickness) + '%';
      bar.style.height = (100 * (l.bottom - l.top) / scene.thickness) + '%';
      bar.style.backgroundColor = grainColor(l.type);
      column.append(bar);
    }
    if (scene.depth > 0) {
      const seam = document.createElement('i');
      seam.style.top = 100 * scene.depth / scene.thickness + '%';
      column.append(seam);
    }
    inspect(selected);
  }
  function describe() {
    const { natural, layers, weak, event, flow, triggered, mode, depth } = scene;
    const snap = sim.snaps[ci][index];
    $('slopeTime').textContent = date(snap.t);
    $('skierBtn').disabled = !scene.slope || !snap.n;
    $('naturalBtn').disabled = !natural;
    const status = natural?.removed ? (mode === 'skier' ? 'afterRelease' : 'beforeRelease') :
      ({ off: 'naturalOff', cooldown: 'naturalCooldown', inactive: 'naturalUnavailable',
        unavailable: !ci ? 'chooseAspect' : 'naturalUnavailable' })[scene.naturalState] ?? 'naturalAvailable';
    $('naturalState').textContent = t(status);
    const result = mode === 'skier' ? (triggered ? 'skierYes' : 'skierNo') :
      triggered ? 'naturalShown' : natural ? 'naturalReady' : !layers.length ? 'emptySlope' : weak >= 0 ? 'candidateLayer' : 'packThickness';
    $('slopeResult').textContent = t(result);
    $('slopeDepth').textContent = mode === 'skier' && !event ? '—' : cm(depth ?? scene.thickness);
    $('slopeDepth').classList.toggle('released', triggered);
    $('slopeWeak').textContent = [scene.test?.reason === 'slope' && t('trigger.minSlope') + ' ' + scene.test.minSlope + '°',
      scene.test?.reason === 'noWeak' && t('rose.noLayer'), mode === 'skier' && !triggered && event && t('candidateLayer'),
      event && (triggered || mode === 'inspect') && t(isWindSlabEvent(event)
        ? (event.windOrigin === 'mixed' ? 'windSignal.mixed.name' : 'windSignal.name') : 'kinds.' + event.kind),
      layers[weak] && grain(layers[weak])].filter(Boolean).join(' · ');
    canvas.setAttribute('aria-label', [t('panelSlope'), t(result), $('slopeDepth').textContent, $('slopeWeak').textContent].join(' '));
    runout.setAttribute('aria-label', [t('runoutView'), flow && t('speedGraph')].filter(Boolean).join(' · '));
    runout.classList.toggle('hidden', !scene.path);
    $('pathLegend').classList.toggle('hidden', !scene.path);
    $('massKey').classList.toggle('hidden', !flow);
    speed.setAttribute('aria-label', t('playbackSpeed'));
    play.disabled = scrub.disabled = $('replayBtn').disabled = !scene.duration;
    play.setAttribute('aria-label', t(raf === null ? 'play' : 'pause'));
    const info = $('slopeInfo');
    info.replaceChildren();
    function metric(name, value) {
      const item = document.createElement('span'), b = document.createElement('b');
      b.textContent = value;
      item.append(name + ' ', b);
      info.append(item);
    }
    if (mode === 'skier') {
      metric(t('skierForce'), scene.skierLoad + ' N/m');
      metric(t('skiDepth'), cm(scene.skiPenetration));
    }
    if (event) {
      if (event.kind === 'slab') metric(t('slabWindShare'), Math.round(event.windFraction * 100) + ' %');
      for (const key of ['Sn', 'SK', 'rc']) {
        const value = event[key];
        if (Number.isFinite(value) && value < 9) metric(key, value.toFixed(2) + (key === 'rc' ? ' m' : ''));
      }
    }
    if (flow) {
      metric(t('size'), event.size);
      metric(t('vmax'), flow.vmax.toFixed(1) + ' m/s');
      metric(t(flow.runout >= scene.path.pts.at(-1).s ? 'pathLimit' : 'runout'), Math.round(flow.runout) + ' m');
      metric(t('alpha'), flow.alpha.toFixed(1) + '°');
      metric(t('pressure'), Math.round(flow.pressure) + ' kPa');
      metric('μ', flow.mu.toFixed(2));
    }
  }
  function prepare(mode) {
    pause();
    elapsed = 0;
    scene = releaseScene(sim, ci, index, mode);
    selected = scene.weak >= 0 ? scene.weak : scene.layers.length - 1;
    section = prepareSection(canvas, scene);
    describe();
    buildInspector();
    draw();
  }
  function start(mode) {
    if (!scene || (mode === 'natural' ? !scene.natural : $('skierBtn').disabled)) return;
    stopTimeline();
    prepare(mode);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      elapsed = scene.duration;
      draw();
    } else resume();
  }
  function update(nextSim, nextCi, nextIndex) {
    if (!nextSim.snaps[nextCi]?.[nextIndex]) return;
    canvas.closest('.slopePanel').inert = false;
    const changed = nextSim !== sim || ci !== nextCi || index !== nextIndex;
    const rebuild = nextSim !== sim || lang !== getLang() || count !== nextSim.events.length;
    sim = nextSim; ci = nextCi; index = nextIndex; lang = getLang();
    if (rebuild) {
      count = sim.events.length;
      aspect.replaceChildren(...sim.cols.map((c, i) => new Option(i ? c.id + ' · ' + c.slope + '°' : t('FLAT'), i)));
      events.replaceChildren(new Option(t(count ? 'pickRelease' : 'noReleases'), ''));
      events.disabled = !count;
      sim.events.forEach((e, i) => events.add(new Option(
        [date(e.t), e.aspect, t('kinds.' + e.kind), cm(e.depth)].join(' · '), i)));
    }
    aspect.value = String(ci);
    const current = sim.snaps[ci][index].natural;
    events.value = current?.flow ? String(sim.events.indexOf(current)) : '';
    const layout = [canvas.clientWidth, window.devicePixelRatio, document.documentElement.dataset.theme].join('/');
    const resize = size !== layout;
    size = layout;
    if (changed) prepare('inspect');
    else {
      if (resize) section = prepareSection(canvas, scene);
      if (rebuild) { describe(); buildInspector(); }
      draw();
    }
  }

  $('skierBtn').onclick = () => start('skier');
  $('naturalBtn').onclick = () => start('natural');
  aspect.onchange = () => onAspect(Number(aspect.value));
  events.onchange = () => { if (events.value !== '') onEvent(Number(events.value)); };
  play.onclick = () => raf === null ? resume() : pause();
  $('replayBtn').onclick = () => { pause(); elapsed = 0; draw(); resume(); };
  scrub.oninput = () => { pause(); elapsed = scene.duration * Number(scrub.value) / 1000; draw(); };
  layer.onchange = () => { inspect(Number(layer.value)); draw(); };
  column.onclick = e => {
    const index = e.target.dataset.index;
    if (index != null) { inspect(Number(index)); draw(); }
  };
  canvas.onclick = e => {
    const j = section.layerAt(e.offsetX, e.offsetY);
    if (j >= 0) { inspect(j); draw(); }
  };
  function reset() {
    pause();
    sim = scene = section = null;
    canvas.closest('.slopePanel').inert = true;
  }
  return { update, start, pause, reset };
}
