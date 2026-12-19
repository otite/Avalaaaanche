import { clamp } from '../core/util.js';
import { t, getLang } from './i18n.js';
import { zoomAxis } from './snowProbe.js';

const $ = id => document.getElementById(id);
const axes = ['time', 'height'];
const full = (max, min) => ({ start: 0, size: max, max, min: Math.min(min, max) });
const fraction = (axis, value) => (value - axis.start) / axis.size;

// Les heures et hauteurs restent dans le repère du projet, indépendamment du zoom.
export function createStratZoom(canvas, getGeometry, selection, redraw) {
  let view, source, length, locale, format, gesture, frame;
  const pointers = new Map();

  function controls() {
    if (locale !== getLang()) {
      locale = getLang();
      format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
      for (const id of ['timeIn', 'timeOut', 'heightIn', 'heightOut', 'stratReset']) {
        $(id).setAttribute('aria-label', t('zoom.' + (id === 'stratReset' ? 'reset' : id)));
      }
    }
    for (const key of axes) {
      const { max, min, size } = view[key];
      $(key + 'In').disabled = size === min;
      $(key + 'Out').disabled = size === max;
      const label = '×' + format.format(max / size);
      if ($(key + 'Zoom').value !== label) $(key + 'Zoom').value = label;
    }
    $('stratReset').disabled = axes.every(key => view[key].size === view[key].max);
  }

  function refresh() {
    frame = null;
    controls();
    redraw();
  }
  function apply(next, continuous = false) {
    if (axes.every(k => view[k].start === next[k].start && view[k].size === next[k].size)) return;
    view = next;
    // Deux doigts en mouvement peuvent produire plusieurs événements par image.
    if (frame == null) {
      if (continuous) frame = requestAnimationFrame(refresh);
      else refresh();
    }
  }
  function change(factor, axis) {
    const focus = selection(), next = { ...view };
    for (const key of axes) {
      if (axis && axis !== key) continue;
      const pos = fraction(view[key], focus[key]);
      next[key] = zoomAxis(view[key], factor, pos >= 0 && pos <= 1 ? pos : .5);
    }
    apply(next);
  }
  for (const key of axes) {
    $(key + 'In').onclick = () => change(2, key);
    $(key + 'Out').onclick = () => change(.5, key);
  }
  $('stratReset').onclick = () => change(0);

  // Un changement de sélection hors cadre doit rester visible, sans annuler le zoom.
  function reveal() {
    const focus = selection();
    let changed = false;
    for (const key of axes) {
      const a = view[key], pos = fraction(a, focus[key]);
      if (pos < 0 || pos > 1) {
        view[key] = zoomAxis(a, 1, pos, .5);
        changed = true;
      }
    }
    return changed;
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect(), g = getGeometry();
    return { x: event.clientX - rect.left - g.L, y: g.T + g.ph - (event.clientY - rect.top) };
  }
  function center() {
    const [a, b = a] = pointers.values(), g = getGeometry();
    return { time: (a.x + b.x) / (2 * g.pw), height: (a.y + b.y) / (2 * g.ph),
      distance: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
  canvas.addEventListener('wheel', e => {
    if (!view || gesture || !e.deltaY || e.metaKey) return;
    const g = getGeometry(), { x, y } = point(e);
    const factor = Math.exp(clamp(-e.deltaY * (e.deltaMode ? .06 : .0025), -.7, .7));
    const time = zoomAxis(view.time, factor, clamp(x / g.pw, 0, 1));
    const height = zoomAxis(view.height, factor, clamp(y / g.ph, 0, 1));
    if (time.size === view.time.size && height.size === view.height.size && !e.ctrlKey) return;
    e.preventDefault();
    apply({ time, height }, true);
  }, { passive: false });

  return {
    get view() { return view; },
    snapshot() {
      if (!view || axes.every(k => view[k].max === view[k].size)) return;
      return Object.fromEntries(axes.map(k => {
        const { start, size, max } = view[k];
        return [k, { start: start / max, size: size / max }];
      }));
    },
    restore(saved) {
      if (!saved) return;
      const next = {};
      for (const k of axes) {
        const { min, max } = view[k];
        const size = clamp(saved[k].size * max, min, max);
        next[k] = { min, max, size, start: clamp(saved[k].start * max, 0, max - size) };
      }
      apply(next);
    },
    update(sim, moved) {
      const first = sim.snaps[0];
      if (source !== first || length !== first.length) {
        source = first; length = first.length;
        let max = .5;
        for (const series of sim.snaps) for (const snap of series) max = Math.max(max, snap.HS);
        view = { time: full(sim.recs.length, 6), height: full(max * 1.05, .05) };
      } else if (moved) reveal();
      controls();
    },
    reveal,
    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !['+', '=', '-', '0'].includes(e.key)) return false;
      change(e.key === '0' ? 0 : e.key === '-' ? .5 : 2);
      return true;
    },
    down(e) {
      if (e.button !== 0 && e.button !== 1) return false;
      pointers.set(e.pointerId, point(e));
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 2 || (pointers.size === 1 && (e.shiftKey || e.button === 1))) {
        gesture = { view, origin: center(), count: pointers.size };
        canvas.classList.add('panning');
        e.preventDefault();
      }
      return !!gesture;
    },
    move(e) {
      if (!pointers.has(e.pointerId)) return false;
      pointers.set(e.pointerId, point(e));
      if (!gesture) return false;
      // Après un pincement, attendre le retrait du dernier doigt avant toute sélection.
      if (gesture.count !== pointers.size) return true;
      const { view: initial, origin } = gesture, now = center();
      const factor = now.distance / origin.distance;
      apply({
        time: zoomAxis(initial.time, factor, origin.time, now.time),
        height: zoomAxis(initial.height, factor, origin.height, now.height),
      }, true);
      return true;
    },
    up(e) {
      const used = !!gesture;
      pointers.delete(e.pointerId);
      if (!pointers.size) {
        gesture = null;
        canvas.classList.remove('panning');
      }
      return used;
    },
  };
}
