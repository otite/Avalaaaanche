import { PHYS } from '../core/constants.js';
import { eSat, specHum, clamp } from '../core/util.js';

// Flux turbulents par la méthode des coefficients d'échange (bulk),
// avec correction de stabilité par le nombre de Richardson (type Louis 1979).
// Convention : flux positif = vers la neige.
export function turbulentFluxes(Ts, met, p) {
  const Ta = met.TA;
  const U = Math.max(0.5, met.VW);
  const P = met.P;
  const TaK = Ta + PHYS.Tf;
  const rhoA = P / (PHYS.Rd * TaK);
  const lnU = Math.log(p.zWind / p.z0);
  const lnT = Math.log(p.zRef / (p.z0 / 10));
  const Ch0 = (PHYS.karman ** 2) / (lnU * lnT);
  let f = 1;
  if (p.stabilityCorrection) {
    const Ri = (PHYS.g * p.zRef * (Ta - Ts)) / (TaK * U * U);
    f = Ri >= 0 ? Math.max(0.05, 1 / (1 + 10 * Ri) ** 2) : Math.min(2.5, Math.sqrt(1 - 16 * Ri));
  }
  const Ex = rhoA * PHYS.cpAir * Ch0 * U * f + p.windlessExchange;
  const H = Ex * (Ta - Ts);

  const L = Ts < 0 ? PHYS.Ls : PHYS.Lv;
  const ea = (eSat(Ta, Ta < 0) * clamp(met.RH, 1, 100)) / 100;
  const qa = specHum(ea, P);
  const es = eSat(Math.min(Ts, 0), true);
  const qs = specHum(es, P);
  const ExE = rhoA * Ch0 * U * f + p.windlessExchange / PHYS.cpAir;
  const LE = L * ExE * (qa - qs);
  // dérivée de qs par rapport à Ts (Magnus sur glace)
  const dqs = Ts < 0 ? qs * (22.46 * 272.62) / (272.62 + Ts) ** 2 : 0;
  return { H, LE, dH: -Ex, dLE: -L * ExE * dqs, massFlux: LE / L, Ex };
}

// Bilan d'énergie de surface F(Ts) et sa dérivée (pour le schéma implicite linéarisé).
// swSurf : SW absorbé en surface (bande non pénétrante), lwIn : LW incident.
export function surfaceBalance(Ts, met, swSurf, lwIn, p) {
  const TsK = Ts + PHYS.Tf;
  const lwOut = PHYS.epsSnow * PHYS.sigmaSB * TsK ** 4;
  const turb = turbulentFluxes(Ts, met, p);
  // chaleur advectée par la pluie (R en kg m-2 s-1)
  const R = met.rain || 0;
  const Train = Math.max(met.TA, 0);
  const Qr = R * PHYS.cpWater * (Train - Ts);
  const F = swSurf + PHYS.epsSnow * lwIn - lwOut + turb.H + turb.LE + Qr;
  const dF = -4 * PHYS.epsSnow * PHYS.sigmaSB * TsK ** 3 + turb.dH + turb.dLE - R * PHYS.cpWater;
  return { F, dF, lwOut, ...turb, Qr };
}
