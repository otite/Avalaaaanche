// Bulletins d'estimation du risque d'avalanche (BERA / BRA) de Météo-France, format XML.
// Archive publique : https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/AAAA/MM/JJ/xml/
// Un fichier par massif et par jour de rédaction (nom : « Massif_AAAAMMJJhhmmss.xml »),
// mis en ligne avec environ un jour de décalage. Le bulletin rédigé le jour J vaut pour J+1.

const BASE = 'https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/';
const pad = (n) => String(n).padStart(2, '0');
const dayPath = (iso) => iso.slice(0, 10).replaceAll('-', '/');
const addDays = (iso, n) => { const d = new Date(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') + n * 86400e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const int = (v) => (v == null || v === '' ? null : Number.isFinite(+v) ? +v : null);
export const ASPECT_KEYS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// Lecture sans DOM (identique dans le navigateur et sous Node) : le format est simple et
// porte l'essentiel dans des attributs.
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const attrs = (tagSrc) => Object.fromEntries([...tagSrc.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
const tags = (src, name) => [...src.matchAll(new RegExp(`<${name}(\\s[^>]*?)?\\s*(/>|>([\\s\\S]*?)</${name}>)`, 'g'))]
  .map((m) => ({ a: attrs(m[1] || ''), body: m[3] || '' }));
const first = (src, name) => tags(src, name)[0] || { a: {}, body: '' };
const textOf = (src, name) => decode(first(src, name).body.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// Texte long en gardant les retours à la ligne (blocs « Titre : », puces « * »).
const longText = (src, name) => decode(first(src, name).body.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ''))
  .replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

export function parseBRA(xml) {
  const rootM = xml.match(/<BULLETINS_NEIGE_AVALANCHE(\s[^>]*)>/);
  if (!rootM) throw new Error('braFormat');
  const root = attrs(rootM[1]);
  const bsh = first(xml, 'BSH').body;
  const main = xml.replace(/<BSH[\s\S]*?<\/BSH>/, ''); // bulletin du jour, sans l'historique
  const cart = first(main, 'CARTOUCHERISQUE').body;
  const r = first(cart, 'RISQUE').a, p = first(cart, 'PENTE').a;
  const snow = (t) => ({
    date: (t.a.DATE || '').slice(0, 10),
    limitN: int(t.a.LimiteNord), limitS: int(t.a.LimiteSud),
    levels: tags(t.body, 'NIVEAU').map((n) => ({ alt: int(n.a.ALTI), N: int(n.a.N), S: int(n.a.S) })).filter((n) => n.alt != null),
  });
  const nf = tags(main, 'NEIGEFRAICHE')[0];
  const meteo = first(main, 'METEO');
  const stab = first(main, 'STABILITE').body;
  // Avant décembre 2023, STABILITE n'a pas de TITRE. Dès 2020 environ, son TEXTE commence par un titre
  // en majuscules (« PLAQUES EN NORD, NEIGE HUMIDE EN SUD »), repris ici et retiré du texte.
  const texte = longText(stab, 'TEXTE'), line = texte.split('\n')[0].trim();
  const head = !textOf(stab, 'TITRE') && line.length <= 150 && /\p{Lu}/u.test(line) && !/\p{Ll}/u.test(line) ? line : '';
  return {
    massif: root.MASSIF || '',
    issued: root.DATEBULLETIN || '',
    valid: (root.DATEVALIDITE || '').slice(0, 10),
    risk: {
      r1: int(r.RISQUE1), loc1: r.LOC1 || '', r2: int(r.RISQUE2), loc2: r.LOC2 || '',
      alt: int(r.ALTITUDE), max: int(r.RISQUEMAXI), j2: int(r.RISQUEMAXIJ2), comment: r.COMMENTAIRE || '',
    },
    aspects: Object.fromEntries(ASPECT_KEYS.map((k) => [k, p[k] === 'true'])),
    title: textOf(stab, 'TITRE') || head,
    natural: textOf(cart, 'NATUREL'),
    accidental: textOf(cart, 'ACCIDENTEL'),
    summary: longText(cart, 'RESUME'),
    stability: longText(stab, 'TEXTESANSTITRE') || (head ? texte.split('\n').slice(1).join('\n').trim() : texte),
    quality: longText(first(main, 'QUALITE').body, 'TEXTE'),
    weather: {
      comment: longText(meteo.body, 'COMMENTAIRE'), alt1: int(meteo.a.ALTITUDEVENT1), alt2: int(meteo.a.ALTITUDEVENT2),
      steps: tags(meteo.body, 'ECHEANCE').map((e) => ({
        date: e.a.DATE || '', ff1: int(e.a.FF1), dd1: e.a.DD1 || '', ff2: int(e.a.FF2), dd2: e.a.DD2 || '', iso0: int(e.a.ISO0),
      })),
    },
    hs: [...tags(bsh, 'ENNEIGEMENT'), ...tags(main, 'ENNEIGEMENT')].map(snow),
    newSnow: nf ? { alt: int(nf.a.ALTITUDESS), days: tags(nf.body, 'NEIGE24H').map((n) => ({
      date: (n.a.DATE || '').slice(0, 10), min: int(n.a.SS24Min), max: int(n.a.SS24Max), rr: int(n.a.RR24),
    })) } : null,
  };
}

// Indice de risque à une altitude donnée (RISQUE1 sous ALTITUDE, RISQUE2 au-dessus s'il existe).
export function riskAt(b, alt) {
  const { r1, r2, alt: a } = b.risk;
  if (r2 == null || a == null) return r1 ?? b.risk.max;
  return alt < a ? r1 : r2;
}

// Hauteur de neige du bulletin (cm) interpolée à une altitude, versant 'N' ou 'S'.
export function hsAt(levels, alt, side) {
  const v = levels.filter((l) => l[side] != null).sort((a, b) => a.alt - b.alt);
  if (!v.length) return null;
  if (alt <= v[0].alt) return v[0][side]; // sous le plus bas niveau publié : valeur de ce niveau
  for (let i = 1; i < v.length; i++) {
    if (alt <= v[i].alt) return v[i - 1][side] + ((v[i][side] - v[i - 1][side]) * (alt - v[i - 1].alt)) / (v[i].alt - v[i - 1].alt);
  }
  return null; // au-dessus du plus haut niveau publié : pas d'extrapolation
}

// Texte d'une URL avec délai maximal (réponse et lecture du corps) et une nouvelle tentative :
// le serveur laisse parfois une requête sans réponse. Un fichier non publié (404) est distinct d’un échec de téléchargement.
async function fetchText(url, signal, ms = 15000, tries = 2) {
  for (let k = 1; ; k++) {
    signal?.throwIfAborted();
    const ctl = new AbortController(), abort = () => ctl.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) {
      if (signal?.aborted || k >= tries) throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
}

// Liste des fichiers XML d'un jour (index de répertoire HTML).
async function listDay(iso, signal) {
  const html = await fetchText(`${BASE}${dayPath(iso)}/xml/`, signal);
  if (!html) return [];
  return [...html.matchAll(/href="([^"]+\.xml)"/g)].map((m) => decodeURIComponent(m[1].split('/').pop()));
}

// Clé d'un massif dans les noms de fichiers. Les noms ont changé en décembre 2023 : ARAVIS → Aravis,
// ASPE-OSSAU → Aspe Ossau, ANDORRE → Andorre (massif), HAUT-VAR_HAUT-VERDON → Haut-Var Haut-Verdon,
// ORLU__ST_BARTHELEMY → Orlu St-Barthelemy. Sans clé commune, aucun bulletin antérieur n'était trouvé.
// Majuscules sans accents, séparateurs unifiés : vérifié par l'attribut ID sur les 36 massifs, de 2017
// à 2026. Seul le massif 20 demande un alias : il est aussi publié sous « Embrunnais Parpaillon ».
const MASSIF_ALIAS = { 'EMBRUNNAIS-PARPAILLON': 'EMBRUNAIS-PARPAILLON' };
export function massifKey(name) {
  const k = String(name).normalize('NFD').replace(/\p{M}/gu, '').replace(/\s*\(massif\)\s*$/i, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  return MASSIF_ALIAS[k] ?? k;
}
const fileMassif = (f) => f.replace(/_\d{14}\.xml$/, '');
const fileStamp = (f) => f.match(/_(\d{14})\.xml$/)?.[1] ?? '';

// Massifs disponibles (d'après le dernier jour publié parmi les 5 derniers), un nom par massif.
export async function listMassifs(today = new Date().toISOString().slice(0, 10)) {
  for (let k = 0; k < 6; k++) {
    const files = await listDay(addDays(today, -k));
    if (files.length) return [...new Map(files.map((f) => [massifKey(fileMassif(f)), fileMassif(f)])).values()].sort((a, b) => a.localeCompare(b, 'fr'));
  }
  return [];
}

const cache = new Map();
// Bulletin d'un massif rédigé le jour iso (le dernier publié ce jour-là, s'il y en a plusieurs).
export async function fetchBulletin(massif, iso, signal) {
  const key = massifKey(massif), k = `${key}|${iso}`;
  if (cache.has(k)) return cache.get(k);
  const files = (await listDay(iso, signal)).filter((f) => massifKey(fileMassif(f)) === key)
    .sort((a, b) => fileStamp(a).localeCompare(fileStamp(b)));
  let b = null;
  if (files.length) {
    const name = files[files.length - 1];
    const url = `${BASE}${dayPath(iso)}/xml/${encodeURIComponent(name)}`;
    const xml = await fetchText(url, signal);
    if (xml) { b = parseBRA(xml); b.url = url; }
  }
  // Réessayer les journées manquantes quand les archives sont mises à jour.
  if (b) cache.set(k, b);
  return b;
}

// Bulletin valable le jour iso (rédigé la veille).
export const fetchBulletinFor = (massif, iso, signal) => fetchBulletin(massif, addDays(iso, -1), signal);

// Bulletins valables sur la période [start, end] : rédigés de start−1 à end−1.
// 4 requêtes en parallèle au plus ; un jour en échec est simplement absent (failed le compte).
export async function fetchBulletins(massif, start, end, onProgress = () => {}, signal) {
  const days = [];
  for (let d = addDays(start, -1); d <= addDays(end, -1); d = addDays(d, 1)) days.push(d);
  days.reverse(); // Les bulletins récents couvrent aussi les hauteurs des jours précédents.
  const out = [];
  let next = 0, done = 0, failed = 0;
  const worker = async () => {
    while (next < days.length) {
      signal?.throwIfAborted();
      const d = days[next++];
      try {
        const b = await fetchBulletin(massif, d, signal);
        if (b) out.push(b);
      } catch {
        signal?.throwIfAborted();
        failed++;
      }
      signal?.throwIfAborted();
      onProgress(++done, days.length, out);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, days.length) }, worker));
  out.failed = failed;
  return out.sort((a, b) => a.valid.localeCompare(b.valid));
}

// ---------- confrontation avec la simulation ----------
// Indices de risque compatibles avec chaque niveau du verdict simulé (échelle européenne 1–5).
// Une simulation non évaluable ne donne pas un niveau à comparer au bulletin.
const BAND = { low: [1, 2], mid: [2, 3], high: [3, 5], release: [3, 5] };
// 'agree' : le risque du BERA est dans la fourchette du verdict ; 'more' : l'outil est plus alarmiste ;
// 'less' : l'outil est plus rassurant.
export function compareLevel(level, risk) {
  const b = BAND[level];
  if (!b || risk == null) return null;
  if (risk < b[0]) return 'more';
  if (risk > b[1]) return 'less';
  return 'agree';
}
// Versant du BERA (N ou S) correspondant à une orientation ; null pour E, W et le terrain plat.
export const braSide = (aspect) => (/^N/.test(aspect) && aspect !== 'FLAT' ? 'N' : /^S/.test(aspect) ? 'S' : null);
// Hauteur de neige du BERA pour une orientation : versant N ou S, sinon moyenne des deux.
export function braHsFor(levels, alt, aspect) {
  const side = braSide(aspect);
  if (side) return hsAt(levels, alt, side);
  const n = hsAt(levels, alt, 'N'), s = hsAt(levels, alt, 'S');
  return n == null || s == null ? null : (n + s) / 2;
}

// Hauteur de comparaison uniquement. Pour la moyenne nord/sud, les deux
// versants doivent pouvoir être évalués à une même altitude, sans extrapoler.
export function snowReference(levels, siteAlt, aspect) {
  const side = braSide(aspect);
  let low = -Infinity, high = Infinity;
  for (const key of side ? [side] : ['N', 'S']) {
    const alts = levels.filter(l => Number.isFinite(l[key]) && Number.isFinite(l.alt)).map(l => l.alt);
    if (!alts.length) return null;
    low = Math.max(low, Math.min(...alts));
    high = Math.min(high, Math.max(...alts));
  }
  if (low > high) return null;
  const altitude = Math.max(low, Math.min(high, siteAlt));
  const cm = braHsFor(levels, altitude, aspect);
  return cm == null ? null : { altitude, cm };
}
// Date civile à Paris (aaaa-mm-jj) d'un instant : c'est la journée couverte par le bulletin.
export const parisDay = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

// Hauteurs de neige observées, toutes dates confondues (bulletin du jour + historique BSH), sans doublon.
export function snowSeries(bulletins) {
  const m = new Map();
  for (const b of bulletins) for (const h of b.hs) if (h.date && h.levels.length) m.set(h.date, h);
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Le bulletin rédigé le dernier jour apporte sa hauteur du matin, même si
// son risque est valable le lendemain. Séparer ces deux calendriers.
export async function bulletinPeriod(massif, start, end, onProgress, signal) {
  const today = parisDay(Date.now());
  const last = addDays(end < today ? end : today, 1);
  const all = await fetchBulletins(massif, start, last, onProgress, signal);
  const bulletins = all.filter(b => b.valid >= start && b.valid <= end);
  const snow = snowSeries(all).filter(h => h.date >= start && h.date <= end);
  return { bulletins, snow, failed: all.failed };
}

export function bulletinPoints(snow, altitude, aspect) {
  const points = [];
  for (const h of snow) {
    const ref = snowReference(h.levels, altitude, aspect);
    if (ref) points.push({ t: Date.parse(h.date + 'T06:00:00Z'), HS: ref.cm / 100, altitude: ref.altitude });
  }
  return points;
}
const parisHour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });
export function parisNoon(date) {
  const utc = Date.parse(date + 'T12:00:00Z');
  const hour = parisHour.formatToParts(utc).find(x => x.type === 'hour').value;
  return utc + (12 - Number(hour)) * 3600000;
}
