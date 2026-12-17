import fr from '../../locales/fr.js';
import en from '../../locales/en.js';
import { setDateLang } from '../core/util.js';

const DICTS = { fr, en };
let lang = localStorage.getItem('ava.lang') || (navigator.language?.startsWith('fr') ? 'fr' : 'en');

export const getLang = () => lang;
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
}
