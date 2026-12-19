// Exécuté hors du navigateur. Les archives sont indépendantes du code de l'application.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { deptFiles, FIELDS, MEASURES, makeMFParser, readMFStream } from '../js/forcing/meteofrance.js';

export async function buildDepartment(root, dep, start, end, files) {
  const stations = new Map();
  function onRow(r, cells, idx) {
    if (!/^\d{8}$/.test(r.id) || !/^\d{10}$/.test(r.d)) throw Error('Station ou date invalide');
    const { id, nom, lat, lon, alt } = r;
    if (!stations.has(id)) stations.set(id, { id, nom, lat, lon, alt, months: {} });
    const month = r.d.slice(0, 6), day = +r.d.slice(6, 8) - 1;
    const part = stations.get(id).months[month] ??= { lines: [], counts: {} };
    // Conserver aussi les valeurs brutes rejetées et leurs indicateurs Q.
    part.lines.push(FIELDS.map(f => cells[idx[f]] ?? '').join(';'));
    for (const f of MEASURES) if (r[f] != null) {
      const days = part.counts[f] ??= new Uint8Array(31);
      if (++days[day] > 24) throw Error(`Doublon ${id} ${r.d}`);
    }
  }
  if (!files.length) throw Error('Pas de fichier pour ' + dep);
  for (const file of files) {
    const response = await fetch(file.url, { signal: AbortSignal.timeout(600000) });
    if (!response.ok) throw Error(`${file.url} · HTTP ${response.status}`);
    await readMFStream(response.body, makeMFParser(start, end, { onRow }));
  }
  if (!stations.size) throw Error('Aucune observation pour ' + dep);
  const dir = join(root, dep);
  let bytes = 0, chunks = 0;
  for (const { id, months } of stations.values()) {
    await mkdir(join(dir, id), { recursive: true });
    for (const [month, part] of Object.entries(months)) {
      const csv = FIELDS.join(';') + '\n' + part.lines.join('\n') + '\n';
      const gz = gzipSync(csv);
      const hash = createHash('sha256').update(gz).digest('hex').slice(0, 16);
      await writeFile(join(dir, id, `${month}.${hash}.csv.gz`), gz);
      bytes += gz.length;
      chunks++;
      // Un chiffre base 36 par jour et par grandeur, de 0 à 24 heures valides.
      for (const [f, days] of Object.entries(part.counts)) {
        part.counts[f] = Array.from(days, n => n.toString(36)).join('');
      }
      months[month] = { hash, counts: part.counts, rows: part.lines.length };
    }
  }
  const index = { format: 1, start, end, updated: new Date().toISOString(),
    source: 'Météo-France · Licence Ouverte 2.0', urls: files.map(f => f.url), stations: [...stations.values()] };
  const path = join(dir, 'index.json.gz');
  await writeFile(path + '.tmp', gzipSync(JSON.stringify(index)));
  await rename(path + '.tmp', path);
  console.log(`${dep} · ${stations.size} stations · ${chunks} mois-stations · ${(bytes / 1e6).toFixed(1)} Mo`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(process.env.MF_DIR || 'data/mf');
  const end = new Date().toISOString().slice(0, 10);
  const start = process.env.MF_START || (+end.slice(0, 4) - 1) + '-01-01';
  const deps = process.argv.slice(2);
  for (const dep of deps.length ? deps : ['74','73','38','05','04','06','26','01','83','84']) {
    if (!/^\d{2,3}$/.test(dep)) throw Error('Département invalide');
    for (let attempt = 1; ; attempt++) {
      try {
        await buildDepartment(root, dep, start, end, await deptFiles(dep, start, end));
        break;
      } catch (e) {
        if (attempt === 3) throw e;
        console.warn(dep, e.message, 'Nouvel essai…');
        await new Promise(resolve => setTimeout(resolve, 3000 * attempt));
      }
    }
  }
}
