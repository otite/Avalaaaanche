import { PHYS } from '../core/constants.js';
import { rad, deg, lerp } from '../core/util.js';

// Profil de couloir : pente de départ, couloir, zone d'arrêt.
// Renvoie une polyligne (x horizontal, z altitude relative) échantillonnée tous les ds mètres le long de la pente.
export function buildPath(p, slopeDeg, ds = 2) {
  const L = p.pathLength;
  const Lr = p.releaseLength;
  const knots = [
    [0, slopeDeg], [Lr, slopeDeg],
    [Lr + 0.35 * (L - Lr), Math.max(slopeDeg - 6, 25)],
    [Lr + 0.6 * (L - Lr), (slopeDeg + p.runoutAngle) / 2],
    [Lr + 0.8 * (L - Lr), p.runoutAngle], [L, p.runoutAngle * 0.4],
  ];
  const angleAt = (s) => {
    for (let i = 0; i < knots.length - 1; i++) {
      const [s0, a0] = knots[i], [s1, a1] = knots[i + 1];
      if (s <= s1) return lerp(a0, a1, (s - s0) / Math.max(s1 - s0, 1e-6));
    }
    return knots[knots.length - 1][1];
  };
  const pts = [{ s: 0, x: 0, z: 0, a: slopeDeg }];
  for (let s = ds; s <= L; s += ds) {
    const a = angleAt(s);
    const prev = pts[pts.length - 1];
    pts.push({ s, x: prev.x + ds * Math.cos(rad(a)), z: prev.z - ds * Math.sin(rad(a)), a });
  }
  return { pts, ds, angleAt, Lr };
}

// Modèle de Voellmy-Salm pour le centre de masse (bloc glissant) :
// dv/dt = g sinθ − μ g cosθ − g v² / (ξ h)   (Salm 1993 ; frottements de RAMMS, Christen et al. 2010).
export function runVoellmy(path, slabDepth, p, size = 3, rhoFlow = 300) {
  const g = PHYS.g;
  // RAMMS recommande des frottements plus forts pour les petits volumes : μ augmente quand la taille diminue
  const mu = p.voellmyMu + 0.06 * Math.max(0, 3 - size);
  const h = Math.min(4, Math.max(0.5, slabDepth * 2));
  let s = path.Lr / 2, v = 0, t = 0;
  const dt = 0.1;
  const traj = [];
  let vmax = 0;
  for (let it = 0; it < 20000; it++) {
    const th = rad(path.angleAt(s));
    const a = g * Math.sin(th) - mu * g * Math.cos(th) - (g * v * v) / (p.voellmyXi * h);
    v = Math.max(0, v + a * dt);
    s += v * dt; t += dt;
    vmax = Math.max(vmax, v);
    if (it % 5 === 0) traj.push({ t, s, v });
    if ((v <= 0.05 && t > 2) || s >= path.pts[path.pts.length - 1].s) break;
  }
  // La fin du couloir borne le calcul, sans imposer un arrêt physique.
  const last = { t, s, v: s >= path.pts.at(-1).s ? v : 0 };
  if (traj.at(-1)?.t === t) traj[traj.length - 1] = last;
  else traj.push(last);
  const iStop = Math.min(path.pts.length - 1, Math.round(s / path.ds));
  const stop = path.pts[iStop];
  const alpha = deg(Math.atan2(-stop.z, stop.x));
  return { traj, vmax, runout: s, alpha, mu, pressure: (rhoFlow * vmax * vmax) / 1000, flowH: h, duration: t };
}
