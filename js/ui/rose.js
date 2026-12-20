import { verdictLevel } from '../mechanics/verdict.js';
import { windBreakdown, windLabel } from './verdict.js';

// Les bornes des dégradés servent uniquement au dessin. Les valeurs restent non bornées.
const scales = {
  SK:     { max: 1.5, digits: 2, unit: '', mechanical: true },
  Sn:     { max: 2, digits: 2, unit: '', mechanical: true },
  rc:     { max: 100, digits: 0, unit: 'cm', mechanical: true },
  wet:    { max: 6, digits: 1, unit: '%' },
  hn72:   { max: 80, digits: 1, unit: 'cm', hours: 72 },
  wind24: { max: 20, digits: 1, unit: 'kg/m²', hours: 24 },
};
const levels = { none: null, low: '#7bd5a5', mid: '#ffb65c', high: '#ff8484', release: '#c4a0ff' };
const windColors = { none: null, transport: '#89cdf3', slab: '#ffc066', skier: '#ff8780', natural: '#fa98cf', released: '#c4a0ff' };
const levelName = (level, t) => t((level === 'none' || level === 'release' ? 'rose.' : 'vLevel.') + level);

function color(scale, fraction) {
  const x = Math.min(1, Math.max(0, fraction));
  return scale.mechanical ? `hsl(${140 * x} 76% 68%)` : `hsl(${190 + x * 40} 85% ${94 - x * 24}%)`;
}

function measure(mode, snap) {
  const s = snap.sum;
  switch (mode) {
    case 'SK': return s.weak >= 0 ? s.SK : null;
    case 'Sn': return s.snWeak >= 0 ? s.Sn : null;
    case 'rc': return s.weak >= 0 ? s.rc * 100 : null;
    case 'wet': return snap.HS > 0 ? s.lwcSurf * 3 : null;
    case 'hn72': return snap.hn72 * 100;
    case 'wind24': return snap.wind24;
  }
}

// Le verdict reste disponible au survol, même si la grandeur choisie est absente.
export function roseSectors(sim, idx, mode, t) {
  if (!sim) return [];
  const scale = scales[mode];
  return sim.cols.map((col, ci) => {
    const snap = sim.snaps[ci][idx];
    if (!snap || ci === 0) return null;
    const verdict = verdictLevel(sim, ci, snap, sim.p);
    const { level } = verdict;
    const recent = sim.events.some(e => e.aspect === col.id && e.t <= snap.t && snap.t - e.t < 86400000);
    const sector = { verdict, recent, name: levelName(level, t), snap, id: col.id };
    if ((mode === 'windSlab' || mode === 'wind24') && sim.p.windTransport === false)
      return { ...sector, color: null, label: '—', detail: t('windSignal.off'), off: true };
    const hours = mode === 'windSlab' ? 24 : scale?.hours;
    const partial = hours && idx + 1 < hours ? ' · ' + t('partial') + ' (' + (idx + 1) + ' h)' : '';
    if (mode === 'windSlab') {
      const { state, fraction } = verdict.wind;
      const info = [windLabel(verdict.wind, t)];
      if (fraction != null) info.push(t('slabWindShare') + ' ' + Math.round(fraction * 100) + ' %');
      if (snap.wind24 != null) info.push(t('rose.wind24') + ' · ' + snap.wind24.toFixed(1) + partial, windBreakdown(snap, t));
      return { ...sector, color: windColors[state], label: t('windSignal.short.' + state), detail: info.filter(Boolean).join('\n') };
    }
    if (mode === 'overall') {
      const label = level === 'none' ? '—' : level === 'release' ? t('rose.shortRelease') : sector.name;
      return { ...sector, label, color: levels[level] };
    }
    const value = measure(mode, snap);
    if (!Number.isFinite(value)) {
      const key = !snap.HS ? 'none' : mode === 'SK' || mode === 'rc' ? 'noLayer' : 'noIndex';
      return { ...sector, label: '—', detail: t('rose.' + key), color: null };
    }
    const label = value.toFixed(scale.digits);
    const parts = mode === 'wind24' ? windBreakdown(snap, t) : '';
    return { ...sector, label, color: color(scale, value / scale.max),
      detail: t('rose.' + mode) + ' · ' + label + partial + (parts ? '\n' + parts : '') };
  });
}

export function roseLegend(mode, sectors, t) {
  const chip = (fill, label) => `<span><i style="background:${fill ?? 'var(--c-empty)'}"></i>${label}</span>`;
  let html;
  if (sectors.some(s => s?.off)) {
    html = chip(null, t('windSignal.off'));
  } else if (mode === 'windSlab') {
    html = Object.entries(windColors).map(([k, fill]) => chip(fill, t('windSignal.legend.' + k))).join('') +
      '<span class="legtitle">' + t('windSignal.thresholds') + '</span>';
  } else if (mode === 'overall') {
    html = Object.entries(levels).map(([k, fill]) => chip(fill, levelName(k, t))).join('');
  } else {
    const scale = scales[mode];
    const stops = Array.from({ length: 7 }, (_, i) => color(scale, i / 6)).join(',');
    html = `<span>0</span><span class="grad" style="background:linear-gradient(90deg,${stops})"></span><span>≥ ${scale.max} ${scale.unit}</span>`;
    if (scale.mechanical) {
      html += '<span class="legtitle">' + t(mode === 'rc' ? 'rose.shortRc' : 'rose.lowIndex') + '</span>';
      html += chip(null, t(mode === 'Sn' ? 'rose.noIndex' : 'rose.noLayer'));
    }
    if (mode === 'wet') html += chip(null, t('rose.none'));
  }
  if (sectors.some(s => s?.recent)) html += `<span>! · ${t('rose.recent')}</span>`;
  return html;
}

export function roseTip(sector, msg, t) {
  const { id, name, snap, verdict, detail, recent } = sector;
  const title = `${id} · ${name} · ${Math.round(snap.HS * 100)} cm`;
  return [title, detail, msg, recent && verdict.level !== 'release' && t('rose.recent')].filter(Boolean).join('\n');
}
