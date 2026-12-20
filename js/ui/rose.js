import { verdictLevel } from '../mechanics/verdict.js';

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
    if (mode === 'windSlab') {
      if (sim.p.windTransport === false) return { ...sector, color: null, label: '—', detail: t('windSignal.off'), off: true };
      const { state, fraction } = verdict.wind;
      const info = [t('windSignal.' + state)];
      if (fraction != null) info.push(t('slabWindShare') + ' ' + Math.round(fraction * 100) + ' %');
      if (snap.wind24 != null) info.push(t('rose.wind24') + ' · ' + snap.wind24.toFixed(1));
      return { ...sector, color: windColors[state], label: t('windSignal.short.' + state), detail: info.join('\n') };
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
    const partial = scale.hours && idx + 1 < scale.hours ? ' · ' + t('partial') + ' (' + (idx + 1) + ' h)' : '';
    return { ...sector, label, color: color(scale, value / scale.max),
      detail: t('rose.' + mode) + ' · ' + label + partial };
  });
}

export function roseLegend(mode, sectors, t) {
  const chip = (fill, label) => `<span><i style="background:${fill ?? 'var(--c-empty)'}"></i>${label}</span>`;
  let html;
  if (mode === 'windSlab') {
    html = sectors.some(s => s?.off) ? chip(null, t('windSignal.off')) :
      Object.entries(windColors).map(([k, fill]) => chip(fill, t('windSignal.' + k))).join('') +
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
  const s = snap.sum, v = verdict.vars;
  let reason;
  switch (verdict.key) {
    case 'vHigh':
      reason = `SK ${verdict.ev.SK.toFixed(2)} · rc ${Math.round(verdict.ev.rc * 100)} cm`; break;
    case 'vOngoing':
      if (verdict.ev.kind === 'slab') reason = 'Sn ' + verdict.ev.Sn.toFixed(2);
      break;
    case 'vMid':
      reason = `SK ${v.SK.toFixed(2)} · rc ${Math.round(v.rc * 100)} cm`; break;
    case 'vHighNat':
      reason = `Sn ${s.Sn.toFixed(2)} · +${snap.load72.toFixed(1)} kg/m² / 72 h`; break;
    case 'vWet':
      reason = `${t('rose.water')} · 50 cm · ${(s.lwcIdx * 3).toFixed(1)} %`; break;
    case 'vNewSnow':
      reason = `${t('rose.critical')} · ${v.crit} cm / 72 h`; break;
  }
  const title = `${id} · ${name} · ${Math.round(snap.HS * 100)} cm`;
  return [title, detail, msg, reason, recent && verdict.level !== 'release' && t('rose.recent')].filter(Boolean).join('\n');
}
