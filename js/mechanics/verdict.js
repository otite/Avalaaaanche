import { decodeSnapshot } from '../terrain/simulation.js';
import { naturalAt, skierTestSnapshot, windSlabSignal } from '../terrain/release.js';

// Verdict d'une orientation à un instant, sans texte : niveau + clé de message + éléments du message.
// Utilisé par l'interface (main.js), la confrontation au BERA et les tests.
// Niveaux : none, low, mid, high, release.
export function verdictLevel(sim, ci, snap, p = sim.p) {
  const col = sim.cols[ci];
  const natural = naturalAt(sim, ci, snap, p);
  // Après un retrait, le test skieur porte sur le manteau restant, comme dans la coupe.
  const layers = decodeSnapshot(snap);
  const skier = col.slope > 0 && layers.length ? skierTestSnapshot(snap, layers, col.slope, col.id, p) : null;
  const triggers = { natural, skier, wind: windSlabSignal(snap, layers, p, skier, natural.event) };
  if (natural.state === 'logged') return { ...triggers, level: 'release', key: 'vRelease', ev: natural.event };
  if (natural.event) return { ...triggers, level: 'high', key: 'vOngoing', ev: natural.event };
  if (skier?.triggered) return { ...triggers, level: 'high', key: 'vHigh', ev: skier.event };
  const base = wetSurfaceFloor(baseVerdict(ci, snap, p, layers), sim, ci, snap, p);
  return { ...triggers, ...freshSnowFloor(base, ci, snap, p) };
}

function freshSnowFloor(base, ci, snap, p) {
  // Règle de neige fraîche (Munter) : plancher du verdict sur les pentes, indépendant de l'indice skieur,
  // qui ne voit pas une neige fraîche plus mince que la pénétration du ski.
  if (!p.newSnowRule || ci === 0 || !snap.ns || snap.HS < 0.1) return base;
  const hn = snap.hn72 || 0, crit = snap.ns.crit;
  const nsLevel = hn >= 2 * crit ? 'high' : hn >= crit ? 'mid' : null;
  if (!nsLevel || RANK[nsLevel] <= RANK[base.level]) return base;
  return { level: nsLevel, key: 'vNewSnow', vars: { hn: Math.round(hn * 100), crit: Math.round(crit * 100), cls: snap.ns.cls } };
}
const RANK = { none: 0, low: 1, mid: 2, high: 3, release: 4 };

// Humidification de la neige de surface : l'indice de Mitterer moyenne l'eau sur 50 cm et dilue une
// neige récente mouillée posée sur une neige encore sèche (Aravis, 16/12/2026 : 17 cm à 3.6 % d'eau,
// 8.9 % à leur base, indice 0.47). Plancher sur les pentes ≥ 30° : « fragile » si les 20 cm supérieurs
// contiennent en moyenne au moins 2 % d'eau, « instable » si de l'eau s'accumule en plus à une interface
// dans les 30 cm supérieurs (≥ 6 % et au moins le double de la couche du dessous).
function wetSurfaceFloor(base, sim, ci, snap, p) {
  const s = snap.sum;
  if (!p.wetSurfaceRule || ci === 0 || sim.cols[ci].slope < 30 || snap.HS < 0.1) return base;
  if (!(s.lwcSurf >= 2 / 3)) return base; // 2 % d'eau sur 20 cm (calé sur le banc BERA des Aravis)
  const level = s.wetPond > 0 ? 'high' : 'mid';
  if (RANK[level] <= RANK[base.level]) return base;
  return { level, key: s.wetPond > 0 ? 'vWetPond' : 'vWetSurf', vars: { lwc: (s.lwcSurf * 3).toFixed(1), pond: Math.round(s.wetPond * 100) } };
}

function baseVerdict(ci, snap, p, layers) {
  const s = snap.sum;
  const describe = (l) => (l ? { weakType: l.type, depth: Math.round((snap.HS - l.z1) * 100), SK: l.SK, rc: l.rc } : { weakType: null, depth: 0 });
  const lay = s.weak >= 0 ? layers[s.weak] : null;             // couche critique pour le skieur
  const nat = (s.snWeak ?? -1) >= 0 ? layers[s.snWeak] : null; // couche la plus proche de céder seule
  if (snap.HS < 0.1) return { level: 'none', key: 'vNone' };
  if (ci === 0) return { level: s.SK38 < 1 ? 'mid' : 'low', key: 'vFlat' };
  if (s.lwcIdx >= p.lwcIndexThreshold) return { level: 'high', key: 'vWet' };
  // Alerte complémentaire de surcharge, indépendante du déclenchement simulé.
  if (nat && s.Sn < 1.2 && (snap.load72 ?? (snap.hn72 ?? 1) * 100) >= 5) return { level: 'high', key: 'vHighNat', vars: describe(nat) };
  if (lay && s.SK < 1.3) return { level: 'mid', key: 'vMid', vars: describe(lay) };
  if (s.lwcIdx >= 0.6) return { level: 'mid', key: 'vWet' };
  return { level: 'low', key: 'vLow' };
}
