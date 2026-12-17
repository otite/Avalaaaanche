import { Simulation, decodeSnapshot } from '../terrain/simulation.js';
import { rng } from '../core/util.js';

// Biais constants sur chaque trajectoire pour conserver les corrélations temporelles.
// Les membres + et − sont appariés. Aucune interprétation probabiliste.
export function perturb(sim, offsets) {
  const [temp, precip, wind, density, settling, strength] = offsets;
  const speed = 1 + 0.2 * wind;
  const records = sim.recs.map(r => ({
    ...r, TA: r.TA + temp, TW: r.TW == null ? null : r.TW + temp, VW: (r.VW ?? 2) * speed,
    PSUM: (r.PSUM ?? 0) * (1 + precip * 0.2), VWfree: r.VWfree == null ? null : r.VWfree * speed,
    PL: r.PL && { ...r.PL, v8: r.PL.v8 * speed, v7: r.PL.v7 * speed }
  }));
  return new Simulation({ ...sim.forcing, records }, { ...sim.p, densityFactor: 1 + 0.15 * density,
    settlingFactor: 1 + 0.15 * settling, strengthFactor: 1 + 0.15 * strength });
}

export function indicators(s) {
  const layers = decodeSnapshot(s);
  const hoar = layers.reverse().find(l => l.type === 5 && s.HS - l.z1 > 0.001);
  return { HS: s.HS * 100, SWE: s.SWE, depthSH: hoar ? (s.HS - hoar.z1) * 100 : null,
    drift: layers.reduce((a,l) => a + (l.windSlab ? l.h * 100 : 0), 0), wet: s.sum.lwcSurf >= 2/3 ? 1 : 0,
    SK: s.sum.weak >= 0 ? s.sum.SK : null };
}

export async function sensitivity(sim, ci, end, signal, progress, pairs = 6) {
  const random = rng(42), results = [];
  for (let k = 0; k < pairs; k++) {
    const draw = Array.from({ length: 6 }, () => 2 * random() - 1);
    for (const sign of [1,-1]) {
      const member = perturb(sim, draw.map(x => sign * x));
      let onset = null, last;
      if (end < 0 || end >= member.recs.length) throw RangeError('time');
      while (member.i <= end) {
        signal.throwIfAborted();
        member.run(Math.min(96, end + 1 - member.i));
        for (const s of member.snaps[ci]) {
          if (s.sum.lwcSurf >= 2/3 && onset == null) onset = s.t;
          last = s;
        }
        // Un seul instantané par membre est nécessaire.
        member.snaps.forEach(a => { a.length = 0; });
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      results.push({ ...indicators(last), onset });
      progress(results.length, pairs * 2);
    }
  }
  return results;
}
