import { rng, HOUR, DAY, clamp } from '../core/util.js';
import { newSnowDensity } from '../physics/newsnow.js';

// Types de séquences météo. Chaque séquence a des paramètres par défaut modifiables.
// TA : température moyenne (°C), amp : amplitude diurne, RH (%), VW (m/s), DW (° d'où vient le vent),
// CC : nébulosité 0..1, HN : neige fraîche totale (cm), RR : pluie totale (mm).
export const SEGMENT_TYPES = {
  clear:    { days: 3, TA: -8, amp: 8, RH: 70, VW: 2, DW: 0, CC: 0.05 },
  cold:     { days: 4, TA: -16, amp: 6, RH: 65, VW: 2, DW: 20, CC: 0.0 },
  cloudy:   { days: 2, TA: -3, amp: 2, RH: 85, VW: 3, DW: 250, CC: 0.9 },
  snowfall: { days: 2, TA: -5, amp: 2, RH: 95, VW: 4, DW: 300, CC: 1, HN: 40 },
  storm:    { days: 2, TA: -7, amp: 1, RH: 95, VW: 13, DW: 300, CC: 1, HN: 35 },
  windy:    { days: 2, TA: -8, amp: 3, RH: 60, VW: 14, DW: 320, CC: 0.3 },
  foehn:    { days: 2, TA: 2, amp: 4, RH: 40, VW: 13, DW: 180, CC: 0.4 },
  warm:     { days: 4, TA: 3, amp: 9, RH: 55, VW: 2, DW: 180, CC: 0.1 },
  rain:     { days: 1, TA: 3, amp: 1, RH: 98, VW: 5, DW: 240, CC: 1, RR: 30 },
};

export const PRESETS = {
  season: {
    start: '2025-12-01',
    segments: [
      ['snowfall', { HN: 35 }], ['clear', { days: 5 }], ['cold', { days: 6 }],
      ['snowfall', { HN: 30, days: 2 }], ['clear', { days: 3, RH: 85 }], ['storm', { HN: 40, DW: 300 }],
      ['clear', { days: 5 }], ['windy', { DW: 330 }], ['cloudy', { days: 3 }], ['snowfall', { HN: 50, days: 3 }],
      ['cold', { days: 5 }], ['clear', { days: 6 }], ['foehn', {}], ['snowfall', { HN: 30 }], ['clear', { days: 8 }],
      ['warm', { days: 5, TA: 1 }], ['rain', { RR: 20 }], ['clear', { days: 4 }], ['warm', { days: 6 }],
    ],
  },
  buriedHoar: {
    start: '2026-01-05',
    segments: [
      ['snowfall', { HN: 50, days: 2 }], ['cloudy', { days: 2 }],
      ['clear', { days: 4, TA: -9, RH: 88, VW: 1 }],
      ['storm', { HN: 45, days: 2, VW: 9, DW: 300 }], ['clear', { days: 3 }],
    ],
  },
  windSlab: {
    start: '2026-02-01',
    segments: [
      ['snowfall', { HN: 60, days: 3 }], ['clear', { days: 3 }], ['cold', { days: 3 }],
      ['snowfall', { HN: 30, days: 1, VW: 6 }],
      ['windy', { days: 2, VW: 16, DW: 200 }], ['clear', { days: 3 }],
    ],
  },
  earlyFacets: {
    start: '2025-11-10',
    segments: [
      ['snowfall', { HN: 30, days: 2 }], ['cold', { days: 10, TA: -14 }], ['clear', { days: 10, TA: -10 }],
      ['snowfall', { HN: 60, days: 3 }], ['clear', { days: 4 }],
    ],
  },
  springMelt: {
    start: '2026-03-10',
    segments: [
      ['snowfall', { HN: 60, days: 3, TA: -6 }], ['cold', { days: 4, TA: -10 }], ['snowfall', { HN: 50, days: 2 }],
      ['clear', { days: 3, TA: -4 }], ['warm', { days: 5, TA: 4 }], ['rain', { RR: 25, TA: 4 }], ['warm', { days: 5, TA: 6 }],
    ],
  },
};

// Génère des enregistrements horaires depuis une liste de séquences [{type, ...params}].
export function generateScenario(start, segments, seed = 42, p = {}) {
  const rand = rng(seed);
  const noise = (a) => (rand() - 0.5) * 2 * a;
  const recs = [];
  let t = Date.parse(start + 'T00:00:00Z');
  let prev = null;
  for (const seg of segments) {
    const s = { ...SEGMENT_TYPES[seg.type], ...seg };
    const nh = Math.max(1, Math.round(s.days * 24));
    // précipitation : masse totale et répartition en cloche
    const rhoN = newSnowDensity(s.TA, s.VW, { newSnowLaw: p.newSnowLaw || 'pahaut', newSnowFixedRho: 100 });
    const totSnow = s.HN ? (s.HN / 100) * rhoN : 0; // kg m-2 = mm
    const totRain = s.RR || 0;
    const shape = [];
    let ssum = 0;
    for (let k = 0; k < nh; k++) { const v = Math.max(0.05, Math.sin((Math.PI * (k + 0.5)) / nh) + noise(0.3)); shape.push(v); ssum += v; }
    for (let k = 0; k < nh; k++) {
      const hour = new Date(t).getUTCHours();
      const diurnal = Math.sin((2 * Math.PI * (hour - 9)) / 24); // max vers 15 h
      let TA = s.TA + (s.amp / 2) * diurnal + noise(0.6);
      let RH = clamp(s.RH - 12 * diurnal * (s.CC < 0.5 ? 1 : 0.3) + noise(3), 15, 100);
      let VW = Math.max(0, s.VW * (1 + noise(0.3)));
      let DW = (s.DW + noise(20) + 360) % 360;
      let CC = clamp(s.CC + noise(0.08), 0, 1);
      // transition douce depuis la séquence précédente (6 h)
      if (prev && k < 6) {
        const w = (k + 1) / 7;
        TA = prev.TA * (1 - w) + TA * w; RH = prev.RH * (1 - w) + RH * w;
        VW = prev.VW * (1 - w) + VW * w; CC = prev.CC * (1 - w) + CC * w;
      }
      const precip = ((totSnow + totRain) * shape[k]) / ssum;
      recs.push({ t, TA, RH, VW, DW, CC, PSUM: precip, ISWR: null, ILWR: null, VWmax: VW * 1.5 });
      t += HOUR;
    }
    prev = recs[recs.length - 1];
  }
  return { records: recs, meta: { source: 'scenario', altitude: null } };
}

export function presetSegments(name) {
  const pr = PRESETS[name];
  return { start: pr.start, segments: pr.segments.map(([type, o]) => ({ type, ...SEGMENT_TYPES[type], ...o })) };
}

export { DAY };
