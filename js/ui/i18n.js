import fr from '../../locales/fr.js';
import en from '../../locales/en.js';
import { setDateLang } from '../core/util.js';

const DICTS = { fr, en };
let lang = localStorage.getItem('ava.lang') || (navigator.language?.startsWith('fr') ? 'fr' : 'en');

export const getLang = () => lang;
export function referenceAltitude(altitude, siteAltitude) {
  const delta = altitude - siteAltitude;
  const level = altitude.toLocaleString(lang) + ' m';
  return delta ? level + ' (' + (delta < 0 ? '−' : '+') + Math.abs(delta).toLocaleString(lang) + ' m)' : level;
}
export function setLang(l) { lang = l; setDateLang(l); localStorage.setItem('ava.lang', l); document.documentElement.lang = l; apply(); }

// t('kinds.slab') : accès par chemin pointé, repli sur le français puis sur la clé
export function t(key) {
  const get = (d) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), d);
  return get(DICTS[lang]) ?? get(DICTS.fr) ?? key;
}

export function apply(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  // bouton d'aide « ? » d'un panneau : <span data-hint="cle" data-hint-pos="down right">
  root.querySelectorAll('[data-hint]').forEach((el) => {
    el.innerHTML = hint(t(el.dataset.hint), el.dataset.hintPos || 'down'); // conteneur conservé : retraduit au changement de langue
  });
}

const escHTML = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Petit bouton « ? » qui révèle une explication au survol ou au focus clavier.
// pos : 'down' (sous le bouton), 'up', et éventuellement 'right' (aligné à droite).
export function hint(text, pos = 'down', title = '') {
  const cls = pos.split(' ').map((p) => `tip-${p}`).join(' ');
  const head = title ? `<b>${escHTML(title)}</b>` : '';
  return `<span class="tip qmark ${cls}" tabindex="0" role="button" aria-label="${escHTML(title || text)}">?<span class="tipbox" role="tooltip">${head}${escHTML(text)}</span></span>`;
}
