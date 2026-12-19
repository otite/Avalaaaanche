import { GRAIN_BY_CODE, grainColor } from '../core/constants.js';
import { STRUCTURE, MIN_SIGNS, MIN_RTA } from '../mechanics/stability.js';
import { skierChecks, skierTestSnapshot } from '../terrain/release.js';
import { layerDepths } from './snowProbe.js';

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);

const formats = new Map();
function numberFormat(lang) {
  if (!formats.has(lang)) formats.set(lang, new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format);
  return formats.get(lang);
}

export function criticalReason(s, lay, w, lang) {
  const layer = lay[s.weak], above = lay[s.weak + 1], fmt = numberFormat(lang);
  const has = key => !!(s.signs & STRUCTURE[key]);
  const values = { count: s.lemons, rta: fmt(s.rta), candidates: s.candidates.length, sk: fmt(s.SK) };
  const reasons = [];
  if (s.slabAge != null) {
    reasons.push(fill(w.recent, { slab: fmt(Math.round(s.slabAge * 10) / 10), layer: fmt(layer.age) }));
  }
  if (s.lemons >= MIN_SIGNS) reasons.push(fill(w.multiple, values));
  else if (s.rta >= MIN_RTA) reasons.push(fill(w.relative, values));
  if (s.lemons >= MIN_SIGNS || s.rta >= MIN_RTA) {
    if (has('persistent')) reasons.push(w.persistent);
    if (has('hardnessGap')) reasons.push(above.hh > layer.hh ? w.harder : w.softer);
    else if (has('soft')) reasons.push(w.soft);
    else if (has('sizeGap')) reasons.push(w.contrast);
  }
  reasons.push(fill(s.candidates.length === 1 ? w.only : w.ranked, values));
  return reasons.join(' ');
}

// La couche inspectée peut changer sans que l'interface critique change.
export function explainCriticalLayer(snap, lay, column, params, t, lang) {
  const s = snap.sum, j = s.weak, layer = lay[j], above = lay[j + 1];
  if (!layer || !above) return null;
  const w = t('why'), code = GRAIN_BY_CODE[layer.type];
  const fmt = numberFormat(lang);
  const depth = i => fmt(Math.round(layerDepths(lay, i)[0] * 1000) / 10) + ' cm';
  const has = key => !!(s.signs & STRUCTURE[key]);
  const values = {
    grain: code + ' · ' + t('grains.' + code + '.n'), depth: depth(j),
    gs: fmt(layer.gs), upGs: fmt(above.gs), hh: fmt(layer.hh), upHh: fmt(above.hh),
    count: s.lemons, min: MIN_SIGNS, rta: fmt(s.rta), minRta: fmt(MIN_RTA),
  };
  const signs = Object.keys(STRUCTURE).filter(has).map(key => fill(w.signs[key], values));
  if (s.slabAge != null) signs.push(w.recentRule);
  const checks = [];
  let test = w.flat;
  if (column.slope >= 1) {
    const { triggered, checks: rules } = skierChecks(lay, j, column.slope, params);
    for (const [key, { value, op, limit, pass }] of Object.entries(rules)) {
      const cm = key === 'depth' || key === 'crack';
      const unit = cm ? ' cm' : key === 'slope' ? '°' : key === 'density' ? ' kg/m³' : '';
      const show = v => fmt(cm ? 100 * v : v) + unit;
      // Éviter d'afficher par exemple « ✓ 1 » pour SK = 0,999 avec un seuil strict de 1.
      const nearLimit = value !== limit && show(value) === show(limit);
      const prefix = nearLimit ? (value < limit ? '< ' : '> ') : '';
      checks.push({ label: w.labels[key] + ' (' + op + ' ' + show(limit) + ')',
        value: prefix + show(value), pass, status: pass ? w.met : w.unmet });
    }
    if (triggered) test = w.release;
    else {
      const failed = Object.keys(rules).find(key => !rules[key].pass);
      test = w.noRelease + ' ' + w.failure[failed];
      const result = skierTestSnapshot(snap, lay, column.slope, column.id, params);
      if (result.triggered) test += ' ' + fill(w.other, { depth: depth(result.event.weakIndex) });
    }
  }
  const ev = snap.natural;
  let natural = '';
  if (ev?.flow) {
    if (ev.removed) natural = w.after;
    else if (ev.weakIndex === j) natural = w.same;
    else if (lay[ev.weakIndex]) natural = fill(w.elsewhere, { depth: depth(ev.weakIndex) });
  }
  return {
    title: fill(w.layer, values), color: grainColor(layer.type), reason: criticalReason(s, lay, w, lang),
    structure: fill(w.rule, values), signs, test, checks, natural,
  };
}

export function createCriticalExplanation() {
  const $ = id => document.getElementById(id);
  const box = $('criticalExplanation');
  let lastSnap, lastLang;
  return {
    update(snap, lay, selected, column, params, t, lang) {
      $('whySelect').hidden = selected === snap.sum.weak;
      if (snap === lastSnap && lang === lastLang) return;
      lastSnap = snap; lastLang = lang;
      const info = explainCriticalLayer(snap, lay, column, params, t, lang);
      box.hidden = !info;
      if (!info) return;
      $('whyLayer').textContent = info.title;
      $('whyLayer').style.setProperty('--grain', info.color);
      $('whyReason').textContent = info.reason;
      $('whyTest').textContent = info.test;
      $('whyNatural').hidden = !info.natural;
      $('whyNatural').textContent = info.natural;
      $('whyStructure').textContent = info.structure;
      $('whySigns').replaceChildren(...info.signs.map(text => {
        const li = document.createElement('li');
        li.textContent = text;
        return li;
      }));
      $('whySkier').hidden = !info.checks.length;
      $('whyChecks').replaceChildren(...info.checks.map(check => {
        const li = document.createElement('li'), value = document.createElement('strong');
        value.classList.toggle('met', check.pass);
        value.textContent = (check.pass ? '✓ ' : '✗ ') + check.value;
        value.title = check.status;
        value.setAttribute('aria-label', check.status + ' · ' + check.value);
        li.append(check.label, value);
        return li;
      }));
    },
    reveal() {
      $('whyDetails').open = true;
      box.scrollIntoView({ block: 'nearest' });
    },
  };
}
