import { PHYS } from '../core/constants.js';
import { makeSoil } from './layer.js';
import { makeNewSnow } from './newsnow.js';
import { heatStep } from './heat.js';
import { compact } from './compaction.js';
import { temperatureGradients, metamorphose, classify, surfaceHoar } from './metamorphism.js';
import { relayer, mergeLayers } from './layering.js';
import { windPackFactor, DRIFT_WINDOW } from './wind.js';

// Une colonne de neige 1D (une exposition et une pente).
export class Column {
  constructor(id, aspectAz, slope, p) {
    this.id = id;
    this.az = aspectAz;
    this.slope = slope;
    this.layers = [];
    this.soil = makeSoil(p.soilT0).reverse(); // profond -> surface
    this.Ts = p.soilT0;
    this.runoff = 0;
    this.lastRelease = -Infinity;
    this.activeRelease = null; // signature du départ en cours (mode diagnostic, sans retrait de neige)
    this.releaseSeen = -Infinity; // dernière heure où ses conditions étaient réunies
    this.G = new Float64Array(0);
    this.diag = {};
    this.windIn = 0; this.windOut = 0;
    this.sublTot = 0; this.depoTot = 0; this.blownTot = 0; // kg par m² horizontal, cumulés (blown : givre emporté par le vent)
  }
  get HS() { let h = 0; for (const l of this.layers) h += l.h; return h; }
  get SWE() { let m = 0; for (const l of this.layers) m += l.swe; return m; }

  // Un pas de temps. met : forçage déjà préparé ; inputs : précipitations propres à la colonne.
  step(met, t, dt, inputs, p) {
    const L = this.layers;
    // 1. Précipitations
    this.fresh = 0;
    if (inputs.snow > 0) {
      const top = L[L.length - 1];
      const nl = makeNewSnow(inputs.snow, met.TA, met.VW, t, p);
      this.fresh = nl.h;
      // Sous le vent, la neige qui tombe rejoint la plaque en formation (moyenne pondérée par la
      // masse des grains et de l'âge, chaleur conservée). Sinon chaque heure de chute ventée
      // ajoutait deux couches, pellicule soufflée puis neige tombée, que la protection des
      // interfaces de plaque empêchait ensuite de fusionner.
      if (top && top.windSlab && t - top.born < DRIFT_WINDOW) L[L.length - 1] = mergeLayers(top, nl);
      else if (top && top.type === 'PP' && t - top.born < 3 * 3600e3 && !top.sh) {
        top.M += nl.M; top.h += nl.h;
      } else L.push(nl);
    }
    // 2. Énergie (conduction + surface)
    const m = { ...met, rainMass: inputs.rain, rain: inputs.rain * Math.cos(this.slope * Math.PI / 180) / dt };
    this.diag = heatStep(this, m, inputs.sw, inputs.lw, p, dt);
    this.sublTot += this.diag.subl; this.depoTot += this.diag.depo;
    // 3. Givre de surface
    surfaceHoar(this, this.diag.depo, met, t);
    // 4. Percolation et regel traités à chaque sous-pas thermique.
    if (!L.length) this.diag.drainage = inputs.rain;
    // 5. Tassement
    const before = this.HS;
    compact(L, dt, p, windPackFactor(met.VW), this.slope);
    this.settled = before - this.HS;
    // 6. Métamorphose
    const Tsoil = this.soil[this.soil.length - 1].T;
    this.G = temperatureGradients(L, this.Ts, Math.min(Tsoil, 0), this.slope);
    metamorphose(L, this.G, dt);
    // 7. Couches
    this.diag.drainage += relayer(L, p);
    this.runoff += this.diag.drainage;
    this.G = temperatureGradients(L, this.Ts, Math.min(Tsoil, 0), this.slope);
    for (let j = 0; j < L.length; j++) L[j].type = classify(L[j], this.G[j]);
    // pas de neige : la surface suit le sol
    if (!L.length) this.Ts = this.soil[this.soil.length - 1].T;
  }

  // Retire les couches au-dessus de l'indice j (départ d'avalanche).
  truncateAbove(j) {
    const removed = this.layers.splice(j + 1);
    if (this.layers.length) { const w = this.layers[this.layers.length - 1]; if (w.sh) w.h *= 0.5, w.M *= 0.5; }
    return removed;
  }
}

export { PHYS };
