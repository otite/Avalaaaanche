import { getLang, t } from './i18n.js';

const $ = selector => document.querySelector(selector);
const titles = {
  snow: 'viewSnow', slope: 'viewSlope', weather: 'weatherStep', summary: 'mobile.summary',
  more: 'more', details: 'viewDetails', analysis: 'analysis', bra: 'viewBra',
};
const mobileOnly = ['summary', 'weather', 'more'];

// Les commandes sont déplacées, jamais dupliquées. Le lecteur, les préférences
// et les panneaux utilisent les mêmes éléments et les mêmes données sur ordinateur.
export function createMobileNavigation({ navigate, changeAspect, shiftHour, redraw, stop }) {
  const media = window.matchMedia?.('(max-width: 760px), (max-width: 960px) and (max-height: 510px) and (pointer: coarse)');
  const main = $('.main'), dialog = $('#aspectDialog'), rose = $('.rosePanel');
  const actions = $('.topbar .actions'), clock = $('.timebar'), bra = $('.bra-block');
  const tabs = [...document.querySelectorAll('#mobileNav button')];
  const sections = [...document.querySelectorAll('.mobile-sections button')];
  const list = $('#mobileAspectList');
  const explanation = $('#criticalExplanation');
  function placeExplanation() {
    if (active && main.dataset.section === 'profile') $('#layerReadout').after(explanation);
    else $('#stratLegend').before(explanation);
  }
  const strat = $('#cvStrat'), fullHeight = Number(strat.getAttribute('height'));
  const labels = [[$('.menu summary'), 'more', 'mobile.options'],
    ...['meteoHelp', 'stratHelp', 'profileHelp'].map(key => [$('#' + key), key, 'mobile.' + key])];
  let active = false, previousSim, locale;

  function restoreRose() {
    if (rose.parentElement === dialog) $('.hero').append(rose);
  }
  function closeRose() {
    if (dialog.open) dialog.close();
    restoreRose();
  }
  function layout(results, screen) {
    const next = !!media?.matches && results;
    if (active !== next) {
      active = next;
      placeExplanation();
      closeRose();
      $('.menu').open = false;
      for (const [el, desktopKey, mobileKey] of labels) {
        el.dataset.i18n = active ? mobileKey : desktopKey;
        el.textContent = t(el.dataset.i18n);
      }
      if (active) {
        $('#mobileDock').prepend(clock);
        $('#mobileActions').append(actions);
        $('.mobile-head').append($('#shareResult'));
        $('#mobilePeriod').append($('#resultWindow'));
      } else {
        $('#meteoPanel').append(clock);
        $('.topbar').append(actions);
        $('#saveResult').after($('#shareResult'));
        $('#mobilePeriod').after($('#resultWindow'));
      }
    }
    const height = active ? Math.min(fullHeight, Math.max(210, Math.round(window.innerHeight * .29))) : fullHeight;
    strat.style.height = height + 'px';
    if (active && screen !== 'more') $('.menu').open = false;
    const compare = active && screen === 'bra';
    if (compare && bra.parentElement !== $('#mobileBra')) $('#mobileBra').append(bra);
    if (!compare && bra.parentElement === $('#mobileBra')) $('.verdict-note').before(bra);
    main.dataset.screen = screen;
    const owner = tabs.some(b => b.dataset.screen === screen) ? screen : 'more';
    $('#mobileBack').hidden = owner !== 'more' || screen === 'more';
    for (const tab of tabs) {
      if (tab.dataset.screen === owner) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
  }

  function section(name) {
    main.dataset.section = name;
    placeExplanation();
    for (const b of sections) b.setAttribute('aria-pressed', String(b.dataset.section === name));
  }
  function update(sim, ci, index, first, last) {
    if (!active) return;
    if (sim !== previousSim || getLang() !== locale) {
      if (sim !== previousSim) {
        section('strat');
        $('#mobilePeriod').open = false;
      }
      previousSim = sim; locale = getLang();
      const fallback = sim.session.src === 'scenario' ? t('presets.' + sim.session.preset)
        : sim.session.src === 'api' ? sim.p.latitude.toFixed(3) + '°, ' + sim.p.longitude.toFixed(3) + '°' : t('project');
      $('#mobileName').textContent = sim.session.place || $('#projectName').value.trim() || fallback;
      list.replaceChildren(...sim.cols.map((c,i) => new Option(i ? c.id + ' · ' + c.slope + '°' : t('FLAT'), i)));
      $('#prevHour').setAttribute('aria-label', t('mobile.previous'));
      $('#nextHour').setAttribute('aria-label', t('mobile.next'));
      $('#mobileNav').setAttribute('aria-label', t('mobile.navigation'));
    }
    const col = sim.cols[ci], name = ci ? col.id : t('FLAT');
    $('#mobileTerrain').textContent = sim.p.altitude + ' m · ' + (ci ? t('slopeShort') + ' ' + col.slope + '°' : name);
    $('#mobileAspect strong').textContent = name;
    $('#mobileAspect').setAttribute('aria-label', t('aspect') + ' · ' + name);
    list.value = String(ci);
    $('#mobileTitle').textContent = t(titles[main.dataset.screen]);
    const badge = $('#verdictBadge'), summary = $('#mobileVerdict');
    summary.textContent = badge.textContent;
    summary.className = badge.className.replace('verdict-badge', 'vchip');
    summary.setAttribute('aria-label', t('mobile.summary') + ' · ' + badge.textContent);
    $('#prevHour').disabled = index <= first;
    $('#nextHour').disabled = index >= Math.min(last, sim.metLog.length - 1);
  }

  for (const button of main.querySelectorAll('button[data-screen]')) {
    button.onclick = () => {
      navigate(button.dataset.screen);
      window.scrollTo(0,0);
    };
  }
  for (const b of sections) b.onclick = () => { section(b.dataset.section); redraw(); };
  $('#mobileGuide').onclick = () => {
    section('strat');
    navigate('snow');
    $('#grainPreview').click();
  };
  $('#prevHour').onclick = () => shiftHour(-1);
  $('#nextHour').onclick = () => shiftHour(1);
  $('#mobileAspect').onclick = () => {
    stop();
    dialog.prepend(rose);
    dialog.showModal();
    redraw();
  };
  $('#closeAspect').onclick = closeRose;
  dialog.onclose = () => { if (!dialog.open) restoreRose(); };
  dialog.onclick = event => {
    if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) closeRose();
  };
  list.onchange = () => { closeRose(); changeAspect(Number(list.value)); };
  return {
    layout, update, closeRose, section,
    get active() { return active; },
    normalize(screen) { return !media?.matches && mobileOnly.includes(screen) ? 'snow' : screen; },
  };
}
