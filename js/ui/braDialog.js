import { ASPECT_KEYS } from '../forcing/bra.js';

// Fenêtre « BERA du jour » : le bulletin Météo-France tel qu'il est publié (textes, risque,
// pentes dangereuses, météo, neige fraîche, enneigement). Tout le texte du bulletin est échappé.
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Texte du bulletin → blocs : intertitre « … : », puces « * », paragraphes.
function richText(txt) {
  if (!txt) return '';
  return txt.split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    let html = '';
    let list = [];
    const flush = () => { if (list.length) { html += `<ul>${list.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>`; list = []; } };
    lines.forEach((l, i) => {
      if (i === 0 && /:\s*$/.test(l) && l.length < 60) { html += `<h4>${esc(l.replace(/\s*:\s*$/, ''))}</h4>`; return; }
      if (/^[*•-]\s+/.test(l)) { list.push(l.replace(/^[*•-]\s+/, '')); return; }
      flush();
      html += `<p>${esc(l)}</p>`;
    });
    flush();
    return html;
  }).join('');
}

// Petite rose des pentes dangereuses (secteurs de 45°, nord en haut).
function aspectRose(aspects) {
  const r = 46, c = 50, rad = Math.PI / 180;
  const pt = (deg, rr) => [c + rr * Math.sin(deg * rad), c - rr * Math.cos(deg * rad)];
  const sectors = ASPECT_KEYS.map((k, i) => {
    const a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
    const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r);
    return `<path d="M${c},${c} L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z" class="${aspects[k] ? 'on' : 'off'}"><title>${k}</title></path>`;
  }).join('');
  const labels = ['N', 'E', 'S', 'W'].map((k, i) => { const [x, y] = pt(i * 90, 36); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}">${k}</text>`; }).join('');
  return `<svg viewBox="0 0 100 100" class="bra-rose" role="img" aria-label="${esc(ASPECT_KEYS.filter((k) => aspects[k]).join(', '))}">${sectors}${labels}</svg>`;
}

export function braDialogHTML(b, { t, fill, lang }) {
  // les dates du bulletin sont en heure locale sans fuseau : on lit le jour et l'heure tels quels
  const dateLong = (iso, opts) => new Date(iso.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { timeZone: 'UTC', ...opts });
  const hourOf = (iso) => (iso.length > 10 ? `${+iso.slice(11, 13)} h${iso.slice(14, 16) !== '00' ? iso.slice(14, 16) : ''}` : '');
  const r = b.risk;
  const riskBox = (v) => (v == null ? '—' : `<span class="risk r${v}">${v}</span>`);
  const riskLine = r.r2 != null && r.alt != null
    ? fill(t('braDlgRiskSplit'), { r1: riskBox(r.r1), r2: riskBox(r.r2), alt: r.alt })
    : fill(t('braDlgRiskOne'), { r: riskBox(r.r1 ?? r.max) });
  const asp = ASPECT_KEYS.filter((k) => b.aspects[k]);
  const sec = (title, body) => (body ? `<section><h3>${esc(title)}</h3>${body}</section>` : '');

  const w = b.weather || {};
  const weather = (w.steps || []).length ? `
    <table class="bra-table"><thead><tr><th>${esc(t('braDlgHour'))}</th><th>${esc(fill(t('braDlgWindAt'), { alt: w.alt1 ?? '' }))}</th><th>${esc(fill(t('braDlgWindAt'), { alt: w.alt2 ?? '' }))}</th><th>${esc(t('braDlgIso0'))}</th></tr></thead>
    <tbody>${w.steps.map((s) => `<tr><td>${esc(dateLong(s.date, { weekday: 'short' }))} ${esc(hourOf(s.date))}</td><td>${esc(s.dd1)} ${s.ff1 ?? '—'} km/h</td><td>${esc(s.dd2)} ${s.ff2 ?? '—'} km/h</td><td>${s.iso0 ?? '—'} m</td></tr>`).join('')}</tbody></table>` : '';

  const ns = b.newSnow;
  const newSnow = ns && ns.days.length ? `<p class="help">${esc(fill(t('braDlgNewSnowAt'), { alt: ns.alt ?? '' }))}</p>
    <table class="bra-table"><tbody>${ns.days.slice(-4).map((d) => `<tr><td>${esc(dateLong(d.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${d.min ?? 0}–${d.max ?? 0} cm</td></tr>`).join('')}</tbody></table>` : '';

  const today = (b.hs || []).filter((h) => h.levels.length).at(-1);
  const snow = today ? `<table class="bra-table"><thead><tr><th>${esc(t('braDlgAlt'))}</th><th>${esc(t('braDlgNorth'))}</th><th>${esc(t('braDlgSouth'))}</th></tr></thead>
    <tbody>${today.levels.map((l) => `<tr><td>${l.alt} m</td><td>${l.N ?? '—'} cm</td><td>${l.S ?? '—'} cm</td></tr>`).join('')}</tbody></table>
    ${today.limitN != null || today.limitS != null ? `<p class="help">${esc(fill(t('braDlgLimit'), { n: today.limitN ?? '—', s: today.limitS ?? '—' }))}</p>` : ''}` : '';

  return `
    <header class="bra-dlg-head">
      <div>
        <p class="eyebrow">${esc(fill(t('braDlgEyebrow'), { massif: b.massif }))}</p>
        <h2 id="braDlgTitle">${esc(cap(dateLong(b.valid, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })))}</h2>
        <p class="help">${esc(fill(t('braDlgIssued'), { when: `${dateLong(b.issued, { day: 'numeric', month: 'long' })} ${hourOf(b.issued)}` }))}</p>
      </div>
      <button type="button" class="ghost bra-dlg-close" id="braDlgClose" aria-label="${esc(t('braDlgClose'))}">×</button>
    </header>
    <div class="bra-dlg-risk">
      <div class="bra-dlg-max"><span class="risk r${r.max} big">${r.max ?? '—'}</span><span>${esc(t('braDlgMax'))}</span></div>
      <div>
        <p>${riskLine}</p>
        ${r.comment ? `<p class="help">${esc(r.comment)}</p>` : ''}
        ${r.j2 != null ? `<p class="help">${fill(esc(t('braDlgTomorrow')), { r: riskBox(r.j2) })}</p>` : ''}
      </div>
      <figure class="bra-dlg-aspects">${aspectRose(b.aspects)}<figcaption class="help">${esc(asp.length ? fill(t('braDlgAspects'), { list: asp.join(', ') }) : t('braDlgNoAspect'))}</figcaption></figure>
    </div>
    ${b.title ? `<p class="bra-dlg-title">${esc(b.title)}</p>` : ''}
    ${sec(t('braDlgSummary'), (b.natural || b.accidental) ? `<dl class="bra-dl"><dt>${esc(t('braDlgNatural'))}</dt><dd>${esc(b.natural || '—')}</dd><dt>${esc(t('braDlgSkier'))}</dt><dd>${esc(b.accidental || '—')}</dd></dl>` : '')}
    ${sec(t('braDlgStability'), richText(b.stability))}
    ${sec(t('braDlgQuality'), richText(b.quality))}
    ${sec(t('braDlgWeather'), (w.comment ? `<p>${esc(w.comment)}</p>` : '') + weather)}
    ${sec(t('braDlgNewSnow'), newSnow)}
    ${sec(t('braDlgSnow'), snow)}
    <footer class="bra-dlg-foot help">${t('braDlgSource')}${b.url ? ` · <a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(t('braDlgXml'))}</a>` : ''}</footer>`;
}
