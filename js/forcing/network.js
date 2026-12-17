import { mergeStation } from './importers.js';

// Les observations de neige restent indépendantes du forçage. La station choisie
// est le témoin. Les autres stations interviennent dans les variables météo.
const qualityField = { TA: 'T', RH: 'U', VW: 'FF', DW: 'DD', PSUM: 'RR1', ISWR: 'GLO', P: 'PSTAT', ILWR: 'INFRAR' };

export function mergeNetwork(base, stations, lapseRate = -0.0065) {
  const merged = mergeStation(base, stations[0], lapseRate);
  const series = stations.map(s => ({ ...s, map: new Map(s.records.map(r => [r.t, r])) }));
  const counts = {};
  const records = base.records.map(om => {
    const row = { ...om, provenance: {}, quality: {} };
    const obs = series.map(s => ({ s, r: s.map.get(om.t), dz: base.meta.altitude - s.alt }))
      .filter(o => o.r && Number.isFinite(o.dz));
    const valid = k => obs.filter(o => o.r[k] != null && (k !== 'P' || Math.abs(o.dz) < 50))
      .map(o => ({ ...o, w: (o.r.quality?.[qualityField[k]] === 9 ? 0.5 : 1) /
        (1 + (o.s.dist / 10) ** 2 + (o.dz / (k === 'VW' || k === 'DW' ? 250 : 600)) ** 2) }));
    const mean = (a, f) => a.reduce((s, o) => s + o.w * f(o), 0) / a.reduce((s,o) => s + o.w, 0);
    for (const k of Object.keys(qualityField)) {
      let a = valid(k);
      if (k === 'VW' || k === 'DW') a = a.filter(o => Math.abs(o.dz) < 500 && o.r.DW != null && o.r.VW != null);
      if (!a.length) continue;
      if (k === 'TA') {
        const z = mean(a, o => o.dz), t = mean(a, o => o.r.TA);
        const variance = mean(a, o => (o.dz - z) ** 2);
        // Régression locale bornée, retour au gradient standard si relief insuffisant.
        const gradient = variance < 100 ** 2 ? lapseRate :
          Math.max(-0.012, Math.min(0.01, -mean(a, o => (o.dz - z) * (o.r.TA - t)) / variance));
        row.lapseRate = gradient;
        row.TA = t + z * gradient;
      } else if (k === 'DW') {
        const component = f => mean(a, o => o.r.VW * f(o.r.DW * Math.PI / 180));
        row.DW = (Math.atan2(component(Math.sin), component(Math.cos)) * 180 / Math.PI + 360) % 360;
      } else row[k] = mean(a, o => o.r[k]);
      if (k === 'PSUM') row.PSUMobs = true;
      if (k === 'ISWR') {
        row.DIF = a.every(o => o.r.DIF != null) ? mean(a, o => o.r.DIF) : null;
        row.solarOffset = -0.5;
      }
      counts[k] = (counts[k] ?? 0) + 1;
      row.provenance[k] = a.map(o => o.s.id).join('+');
      row.quality[k] = a.map(o => o.r.quality?.[qualityField[k]] ?? null);
    }
    return row;
  });
  merged.meta.station.used = Object.fromEntries(Object.entries(counts).map(([k,n]) => [k, n / records.length]));
  merged.meta.network = stations.map(({ id, nom, alt, dist }) => ({ id, nom, alt, dist }));
  return { ...merged, records };
}
