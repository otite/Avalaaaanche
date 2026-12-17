import { decodeSnapshot } from '../terrain/simulation.js';

// Verdict d'une orientation à un instant, sans texte : niveau + clé de message + éléments du message.
// Utilisé par l'interface (main.js), la confrontation au BERA et les tests.
// Niveaux : none, low, mid, high, release.
export function verdictLevel(sim, ci, snap, p) {
  const base = baseVerdict(sim, ci, snap, p);
  // Règle de neige fraîche (Munter) : plancher du verdict sur les pentes, indépendant de l'indice skieur,
  // qui ne voit pas une neige fraîche plus mince que la pénétration du ski.
  if (!p.newSnowRule || ci === 0 || !snap.ns || base.level === 'release' || snap.HS < 0.1) return base;
  const hn = snap.hn72 || 0, crit = snap.ns.crit;
  const nsLevel = hn >= 2 * crit ? 'high' : hn >= crit ? 'mid' : null;
  if (!nsLevel || RANK[nsLevel] <= RANK[base.level]) return base;
  return { level: nsLevel, key: 'vNewSnow', vars: { hn: Math.round(hn * 100), crit: Math.round(crit * 100), cls: snap.ns.cls } };
}
const RANK = { none: 0, low: 1, mid: 2, high: 3, release: 4 };

function baseVerdict(sim, ci, snap, p) {
  const col = sim.cols[ci];
  const s = snap.sum;
  const layers = decodeSnapshot(snap);
  const describe = (l) => (l ? { weakType: l.type, depth: Math.round((snap.HS - l.z1) * 100) } : { weakType: null, depth: 0 });
  const lay = s.weak >= 0 ? layers[s.weak] : null;             // couche critique pour le skieur
  const nat = (s.snWeak ?? -1) >= 0 ? layers[s.snWeak] : null; // couche la plus proche de céder seule
  const ev = sim.events.find((e) => e.aspect === col.id && e.t >= snap.t - 3600e3 && e.t <= snap.t + 3600e3);
  if (ev) return { level: 'release', key: 'vRelease', ev };
  if (snap.HS < 0.1) return { level: 'none', key: 'vNone' };
  if (ci === 0) return { level: s.SK38 < 1 ? 'mid' : 'low', key: 'vFlat' };
  if (s.lwcIdx >= p.lwcIndexThreshold) return { level: 'high', key: 'vWet' };
  if (nat && s.Sn < 1.2) return { level: 'high', key: 'vHighNat', vars: describe(nat) };
  if (lay && s.SK < 1 && s.rc < 0.6) return { level: 'high', key: 'vHigh', vars: describe(lay) };
  if (lay && s.SK < 1.3) return { level: 'mid', key: 'vMid', vars: describe(lay) };
  if (s.lwcIdx >= 0.6) return { level: 'mid', key: 'vWet' };
  return { level: 'low', key: 'vLow' };
}
