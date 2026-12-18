import { GRAIN } from '../core/constants.js';
import { getLang, t } from './i18n.js';
import { grainSketch } from './grainSketch.js';

// La consultation d'une fiche ne change ni l'heure ni la couche de la simulation.
export function createGrainGuide() {
  const $ = id => document.getElementById(id);
  const guide = $('grainGuide'), legend = $('stratLegend'), pick = $('grainPick');
  const current = $('grainCurrent'), follow = $('grainFollow');
  const preview = $('grainPreview');
  const codes = Object.keys(GRAIN);
  let layer, manual, lang, mode, shown;

  function paint() {
    const code = manual ?? layer ?? codes[0];
    const entry = t('grains.' + code);
    current.hidden = !guide.open && !layer;
    current.textContent = code;
    current.style.setProperty('--grain', GRAIN[code].color);
    preview.hidden = !layer;
    if (layer && preview.dataset.code !== layer) {
      preview.dataset.code = layer;
      // L'image isole les identifiants de dégradés de ceux de la fiche ouverte.
      preview.querySelector('img').src = 'data:image/svg+xml,' + encodeURIComponent(grainSketch(layer));
    }
    if (layer) preview.setAttribute('aria-label', t('guide.title') + ' · ' + t('grains.' + layer + '.n'));
    for (const button of legend.querySelectorAll('[data-grain]')) {
      button.setAttribute('aria-pressed', String(guide.open && code === button.dataset.grain));
    }
    if (!guide.open) return;
    pick.value = code;
    if (shown !== code) {
      $('grainDrawing').innerHTML = grainSketch(code);
      $('grainCaption').textContent = entry.n;
      $('grainShape').textContent = entry.shape;
      $('grainOrigin').textContent = entry.origin;
      $('grainRole').textContent = entry.d;
      shown = code;
    }
    follow.hidden = !layer;
    follow.disabled = !manual;
    follow.textContent = layer ? t(manual ? 'guide.back' : 'guide.linked') + ' · ' + layer : '';
  }
  function browse(code) {
    manual = code;
    guide.open = true;
    paint();
  }
  function step(delta) {
    browse(codes[(codes.indexOf(pick.value) + delta + codes.length) % codes.length]);
  }
  legend.addEventListener('click', event => {
    const button = event.target.closest('[data-grain]');
    if (!button) return;
    browse(button.dataset.grain);
    guide.scrollIntoView({ block: 'nearest' });
  });
  guide.ontoggle = () => {
    if (!guide.open) manual = null;
    paint();
  };
  preview.onclick = () => {
    manual = null;
    guide.open = true;
    paint();
    guide.querySelector('summary').focus({ preventScroll: true });
    guide.scrollIntoView({ block: 'start' });
  };
  $('grainPrev').onclick = () => step(-1);
  $('grainNext').onclick = () => step(1);
  pick.onchange = () => browse(pick.value);
  follow.onclick = () => { manual = null; paint(); };
  guide.onkeydown = event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.stopPropagation();
    if (guide.open && event.target !== pick) {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  return {
    follow() { manual = null; shown = null; },
    update(code, colorMode) {
      if (lang === getLang() && layer === code && mode === colorMode && (!guide.open || shown)) return;
      layer = code;
      mode = colorMode;
      if (lang !== getLang()) {
        lang = getLang();
        shown = null;
        pick.replaceChildren(...codes.map(k => new Option(k + ' · ' + t('grains.' + k + '.n'), k)));
        pick.setAttribute('aria-label', t('guide.title'));
        $('grainPrev').setAttribute('aria-label', t('guide.previous'));
        $('grainNext').setAttribute('aria-label', t('guide.next'));
      }
      paint();
    },
  };
}
