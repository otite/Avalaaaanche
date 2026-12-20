import { getLang, referenceAltitude, t } from './i18n.js';
import { ASPECT_KEYS } from '../forcing/bra.js';

const label = key => t('braMobile.' + key);
const depth = cm => cm == null ? '—' : Math.round(cm) + ' cm';

// Une date de bulletin est un jour civil, indépendant du fuseau du téléphone.
export function renderMobileComparison(box, rows, counts, { aspect, altitude, selectDay, readDay }) {
  const date = new Intl.DateTimeFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const gaps = counts.more + counts.less, total = counts.agree + gaps;
  const overview = total ? `<div class="bra-counts">
    ${['agree', 'more', 'less'].map(key => `<div class="cmp-${key}"><strong>${counts[key]}</strong>
      <span>${label(key)}</span></div>`).join('')}
  </div>` : '';
  const coverage = label('days').replace('{n}', total).replace('{all}', rows.length);
  const filters = gaps ? `<div class="bra-filters">
    <button aria-pressed="true">${label('all')} · ${rows.length}</button>
    <button aria-pressed="false">${label('gaps')} · ${gaps}</button>
  </div>` : '';
  const days = [...rows].reverse();
  const cards = days.map(({ b, i, risk, level, cmp, ref, hsS }) => {
    const directions = ASPECT_KEYS.filter(k => b.aspects[k]);
    const signal = aspect && directions.length ? `<span class="bra-signal">${aspect} ${label(b.aspects[aspect] ? 'signal' : 'noSignal')}</span>` : '';
    const different = ref && ref.altitude !== altitude;
    return `<details class="bra-date" data-i="${i}" data-gap="${cmp === 'more' || cmp === 'less'}">
      <summary>
        <span class="bra-date-head"><time>${date.format(Date.parse(b.valid))}</time>
          <span class="cmp-${cmp || 'none'}">${cmp ? t('braCmpShort.' + cmp) : label('noGap')}</span>
        </span>
        <span class="bra-pair">
          <span>${t('braRisk')}</span><span>${t('braSim')}</span>
          <span class="bra-danger">${risk == null ? '—' : `<span class="risk r${risk}">${risk}</span><small>/ 5</small>`}${signal}</span>
          <strong class="vchip v-${level}">${t('vLevel.' + level)}</strong>
          <span>${label('snow')} <b>${depth(ref?.cm)}</b></span><span>${label('snow')} <b>${depth(hsS)}</b></span>
        </span>
        ${different ? `<span class="bra-altitude">${label('reference')} ${referenceAltitude(ref.altitude, altitude)}</span>` : ''}
      </summary>
      <div class="bra-date-detail">
        <p class="bra-title"></p>
        <p>${label('aspect')} · ${directions.join(', ') || label('noAspect')}</p>
        <p>${t('braMorning')}</p>
        <button class="ghost">${label('open')} →</button>
      </div>
    </details>`;
  });
  box.innerHTML = `<p class="bra-coverage">${aspect ? coverage : label('pickAspect')}</p>` + overview + filters + cards.join('');
  const buttons = box.querySelectorAll('.bra-filters button');
  buttons.forEach((button, index) => {
    button.onclick = () => {
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      box.classList.toggle('gaps-only', index === 1);
    };
  });
  box.querySelectorAll('.bra-date').forEach((card, j) => {
    const { b, i } = days[j];
    card.dataset.date = b.valid;
    card.querySelector('.bra-title').textContent = b.title;
    card.querySelector('summary').onclick = () => selectDay(i);
    card.ontoggle = () => {
      if (card.open) card.scrollIntoView({ block: 'nearest' });
    };
    card.querySelector('button').onclick = () => { selectDay(i); readDay(); };
  });
}
