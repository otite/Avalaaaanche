import { layerData } from './history.js';
import { horizonAt } from './horizon.js';
import { ASPECTS, GRAIN } from '../core/constants.js';
import { pressureAt, HOUR } from '../core/util.js';
import { Column } from '../physics/model.js';
import { snowFraction } from '../physics/newsnow.js';
import { freeWindAt } from '../forcing/importers.js';
import { siteWindRelief, ridgeSpeedFactor, depositionWeights } from './windRelief.js';
import { sunPosition, clearSkyGHI, cloudyGHI, cloudFromGHI, slopeSW, incomingLW } from '../physics/radiation.js';
import { thresholdWind, transportSurface, erodibleMass, erode, deposit, erosionMass, exposure } from '../physics/wind.js';
import { stabilityProfile, avalancheProblem, criticalNewSnow } from '../mechanics/stability.js';
import { handHardness } from '../mechanics/strength.js';
import { checkNaturalRelease } from './release.js';
import { buildPath, runVoellmy } from './flow.js';

export const LAYER_FIELDS = ['h', 'rho', 'T', 'lwc', 'gs', 'type', 'hh', 'born', 'SK', 'rc', 'Sn', 'd', 's', 'rta', 'cycles', 'water', 'age', 'windSlab', 'windFraction'];
export const NF = LAYER_FIELDS.length;

// Simulation d'ensemble : une colonne de référence à plat + 8 expositions sur la pente choisie.
export class Simulation {
  constructor(forcing, params, { flatOnly = false } = {}) {
    this.p = { ...params };
    this.relief = siteWindRelief(this.p);
    this.forcing = forcing;
    this.recs = forcing.records;
    this.t0 = this.recs[0].t;
    this.dataAlt = forcing.meta?.altitude ?? this.p.altitude;
    // correction optionnelle des précipitations Open-Meteo (jamais sur une précipitation mesurée)
    this.omFactor = this.p.omPrecipCorrection && /^open-meteo/.test(forcing.meta?.source || '') ? this.p.omPrecipFactor : 1;
    this.cols = [new Column('FLAT', 0, 0, this.p), ...(flatOnly ? [] : ASPECTS).map((a) => new Column(a.id, a.az, this.p.slope, this.p))];
    this.snaps = this.cols.map(() => []);
    this.metLog = [];
    this.events = [];
    this.i = 0;
    this.lastCC = 0.5;
    this.hist = this.cols.map(() => []);
    this.fallHist = []; // 72 h : vent de crête, température et chute de neige (règle de neige fraîche)
    this.done = false;
  }

  get progress() { return this.i / this.recs.length; }

  // Vent de transport : vent libre à l'altitude des crêtes qui dominent la pente (site + ridgeHeight),
  // × ridgeWindFactor ; sinon le vent à 10 m.
  transportWind(r) {
    const p = this.p;
    const lv = r.PL;
    const ridge = (speed, DWt) => {
      const terrainFactor = this.relief ? ridgeSpeedFactor(this.relief, DWt) : null;
      return { VWt: p.ridgeWindFactor * speed * (terrainFactor ?? 1), DWt, terrainFactor };
    };
    if (p.ridgeWind && lv && lv.z7 > lv.z8 && [lv.v8, lv.d8, lv.z8, lv.v7, lv.d7, lv.z7].every(Number.isFinite)) {
      const w = freeWindAt(p.altitude + p.ridgeHeight, lv);
      return ridge(w.V, w.D);
    }
    if (p.ridgeWind && Number.isFinite(r.VWfree) && Number.isFinite(r.DWfree))
      return ridge(r.VWfree, r.DWfree);
    return { VWt: r.VW ?? 2, DWt: r.DW ?? 270 };
  }

  prepMet(r) {
    const p = this.p;
    // Ne pas associer une rafale Open-Meteo au vent d'une autre station.
    const sameWind = r.provenance?.VWmax === r.provenance?.VW && r.provenance?.VWmax === r.provenance?.DW;
    const VWmax = sameWind && Number.isFinite(r.VWmax) && r.VWmax >= 0 ? r.VWmax : null;
    const TA = r.TA + p.lapseRate * (p.altitude - this.dataAlt);
    const sun = sunPosition(r.t + (r.solarOffset ?? 0.5) * HOUR, p.latitude, p.longitude);
    const ghiCs = clearSkyGHI(sun.cosZ, p.altitude);
    let CC = r.CC;
    if (CC == null && r.ISWR != null) { const c = cloudFromGHI(r.ISWR, ghiCs); CC = c ?? this.lastCC; }
    if (CC == null) CC = this.lastCC;
    this.lastCC = CC;
    const ISWR = r.ISWR != null ? r.ISWR : cloudyGHI(ghiCs, CC);
    return {
      TW: r.TW, DIF: r.DIF, t: r.t, TA, RH: r.RH ?? 80, VW: r.VW ?? 2, DW: r.DW ?? 270, P: r.P ?? pressureAt(p.altitude),
      CC, ISWR, ILWR: r.ILWR, VWmax,
      // vent de crête pour le transport de la neige (0.6 × vent libre, calé sur les stations Nivôse)
      ...this.transportWind(r),
      PSUM: Math.max(0, r.PSUM ?? 0) * (r.PSUMobs ? 1 : this.omFactor), sun, ghiCs,
    };
  }

  // Avance de n pas horaires.
  run(n = 24) {
    const p = this.p;
    const dt = 3600;
    for (let k = 0; k < n && this.i < this.recs.length; k++, this.i++) {
      const r = this.recs[this.i];
      const met = this.prepMet(r);
      const fs = r.solidFraction ?? snowFraction(met.TA, p, r.RH, met.TW);
      const snowTot = met.PSUM * fs, rainTot = met.PSUM * (1 - fs);

      // --- Transport par le vent entre expositions ---
      const exps = this.cols.map((c, i) => i ? exposure(c.az, met.DWt) : 0);
      const weights = this.relief && (met.terrainFactor != null || Number.isFinite(r.DW))
        ? depositionWeights(this.relief, met.DWt, this.cols, exps) : null;
      // La chute en cours est transportable même sur une ancienne croûte.
      const windFactor = p.windTransport && snowTot > 0 ? Math.max(0, Math.min(1, (met.VWt - 5) / 10)) : 0;
      const initial = this.cols.map(c => c.HS);
      const eroded = this.cols.map((c, ci) => {
        if (!p.windTransport || !ci) {
          c.windStock = c.windThreshold = c.gustOnly = null;
          return 0;
        }
        // Stock avant l'érosion et avant les chutes du pas courant.
        c.windStock = erodibleMass(c.layers);
        const Ut = thresholdWind(transportSurface(c.layers), met.TA);
        c.windThreshold = c.windStock > 0 && Number.isFinite(Ut) ? Ut : null;
        const mass = erosionMass(c.layers, c.windStock, met.VWt, met.TA, exps[ci], p);
        // Un maximum horaire ne donne ni durée ni direction instantanée.
        // Diagnostic seul, en supposant la direction locale de l'heure.
        c.gustOnly = met.VWmax == null || !Number.isFinite(r.VW) || !Number.isFinite(r.DW) ? null :
          mass === 0 && c.windThreshold != null && met.VW <= Ut && met.VWmax > Ut && exposure(c.az, met.DW) > 0.3;
        return erode(c.layers, mass);
      });
      const pool = eroded.reduce((a, b) => a + b, 0) * 0.8; // ~20 % perdus par sublimation
      const leeW = weights?.drift ?? exps.map((e, ci) => (ci === 0 ? 0 : Math.max(0, -e - 0.3)));
      const leeSum = leeW.reduce((a, b) => a + b, 0);

      this.fallHist.push({ snow: snowTot, VWt: met.VWt, TA: met.TA });
      if (this.fallHist.length > 72) this.fallHist.shift();
      const falls = this.fallHist.filter((h) => h.snow > 0.1);
      const fw = falls.length ? falls : this.fallHist;
      const ns = criticalNewSnow(fw.reduce((a, h) => a + h.VWt, 0) / fw.length, fw.reduce((a, h) => a + h.TA, 0) / fw.length);
      this.metLog.push({ fs, t: met.t, TA: met.TA, RH: met.RH, VW: met.VW, DW: met.DW, VWmax: met.VWmax, VWt: met.VWt, DWt: met.DWt,
        terrainFactor: met.terrainFactor, PSUM: met.PSUM, snow: snowTot, ISWR: met.ISWR, CC: met.CC });

      this.cols.forEach((c, ci) => {
        const sky = p.horizon?.sky ?? (ci ? p.skyView : 1);
        const svf = sky * (1 + Math.cos(c.slope * Math.PI / 180)) / 2;
        const sw = slopeSW(met.ISWR, met.sun, c.slope, c.az, sky, p.surroundAlbedo,
          horizonAt(p.horizon, met.sun.az), met.DIF).total;
        const lw = met.ILWR != null ? met.ILWR : incomingLW(met.TA, met.RH, met.CC, svf);
        // la neige qui tombe par vent fort est elle aussi redistribuée
        const balance = weights ? Math.max(0, exps[ci]) - weights.fall[ci] : exps[ci];
        const fSnow = ci === 0 ? 1 : Math.max(0.2, 1 - 0.6 * windFactor * balance);
        // Le surplus sous le vent est déjà compris dans la chute locale.
        const snowfall = snowTot * fSnow, windSnow = Math.max(0, snowfall - snowTot);
        const depo = leeSum > 0 ? (pool * leeW[ci]) / leeSum : 0;
        if (depo > 0) deposit(c.layers, depo, met.TA, met.t, p.windSlabRho);
        c.windIn = depo; c.windOut = eroded[ci];
        const deposited = depo / p.windSlabRho;
        c.step(met, met.t, dt, { snow: snowfall, windSnow, rain: rainTot, sw, lw }, p);
        const H = this.hist[ci];
        const cross = weights?.lateral[ci] ? depo + windSnow * weights.lateral[ci] : 0;
        H.push({ fall: c.fresh, hn: c.fresh + deposited, windIn: depo, windSnow, cross, load: snowfall + depo, net: snowfall + depo - eroded[ci] });
        if (H.length > 72) H.shift();
        c.flux = { fresh: c.fresh, snowfall, windSnow, deposited, settled: c.settled,
          subl: c.diag.subl, rain: rainTot, drainage: c.diag.drainage };
        // Une seule lecture de chaque fenêtre, y compris au début de la série.
        let hn24 = 0, hn72 = 0, windIn24 = 0, windSnow24 = 0, windCross24 = 0;
        for (const n of [1, 3, 6, 12, 24, 72]) {
          let load = 0, net = 0, fall = 0;
          for (let j = Math.max(0, H.length - n); j < H.length; j++) {
            const h = H[j];
            load += h.load; net += h.net; fall += h.fall;
            if (n === 24) { hn24 += h.hn; windIn24 += h.windIn; windSnow24 += h.windSnow; windCross24 += h.cross; }
            if (n === 72) hn72 += h.hn;
          }
          c.flux['load' + n] = load;
          c.flux['net' + n] = net;
          c.flux['fall' + n] = fall;
        }
        // Apports bruts, avant les pertes ultérieures. Le surplus est déjà dans snowfall.
        c.flux.windIn24 = windIn24;
        c.flux.windSnow24 = windSnow24;
        c.flux.wind24 = windIn24 + windSnow24;
        c.flux.windCross24 = windCross24;
        let stab = stabilityProfile(c.layers, c.slope, p);
        let natural = null;
        if (ci > 0) {
          const ev = checkNaturalRelease(c, stab, met.t, p, c.flux.fall24, c.flux.load24);
          // Conserver aussi les heures où les critères restent réunis sans nouveau départ au journal.
          natural = ev;
          // Mode diagnostic (par défaut) : un épisode est journalisé une fois, quand les conditions
          // apparaissent, et le manteau reste en place. L'épisode se termine quand les conditions
          // manquent pendant au moins releaseCooldownH heures : la nuit entre deux après-midi de fonte,
          // pas une heure de répit. Une plaque est identifiée par sa couche fragile : une autre couche
          // qui cède est un autre départ. Un départ humide ou sans cohésion ne l'est que par son type :
          // le front d'humidité change de couche d'heure en heure au sein du même épisode.
          const sig = ev ? (ev.kind === 'slab' ? `slab:${ev.weakBorn}` : ev.kind) : null;
          const resumed = (met.t - c.releaseSeen) / 3600e3 > p.releaseCooldownH;
          const isNew = ev && (p.releaseRemovesSnow || sig !== c.activeRelease || resumed);
          if (ev && !p.releaseRemovesSnow) { c.activeRelease = sig; c.releaseSeen = met.t; }
          if (isNew) {
            const path = buildPath(p, c.slope);
            ev.flow = runVoellmy(path, ev.depth, p, ev.size);
            ev.preHS = c.HS;
            ev.removed = !!p.releaseRemovesSnow;
            if (ev.removed) {
              // La couche sollicitée et la neige détachée ne seront plus lisibles dans le
              // profil après retrait. Conserver les données de coupe à cette heure exacte.
              const { lay, n, HS, sum } = this.snapshot(c, met.t, stab, [], hn24, hn72, ns);
              ev.before = { lay, n, HS, sum, t: met.t };
              c.truncateAbove(ev.weakIndex);
              c.lastRelease = met.t;
            }
            ev.postHS = c.HS;
            this.events.push(ev);
            if (ev.removed) stab = stabilityProfile(c.layers, c.slope, p);
          }
        }
        c.flux.deltaHS = c.HS - initial[ci];
        const problems = avalancheProblem(c.layers, stab.summary, c.flux.fall72, c.flux.wind24);
        const snapshot = this.snapshot(c, met.t, stab, problems, hn24, hn72, ns);
        if (natural) snapshot.natural = natural;
        this.snaps[ci].push(snapshot);
      });
    }
    if (this.i >= this.recs.length) this.done = true;
    return this.done;
  }

  snapshot(c, t, stab, problems, hn24, hn72 = 0, ns = null) {
    const L = c.layers;
    const arr = new Float32Array(L.length * NF);
    for (let j = 0; j < L.length; j++) {
      const l = L[j], r = stab.layers[j] || {};
      const o = j * NF;
      arr[o] = l.h; arr[o + 1] = l.rhoDry; arr[o + 2] = l.T; arr[o + 3] = l.lwc; arr[o + 4] = l.gs;
      arr[o + 5] = GRAIN[l.type]?.code ?? 2; arr[o + 6] = r.hh ?? handHardness(l);
      arr[o + 7] = (l.born - this.t0) / 86400e3; arr[o + 8] = r.SK ?? 9; arr[o + 9] = r.rc ?? 9;
      arr[o + 14] = l.cycles; arr[o + 15] = l.W; arr[o + 16] = l.age; arr[o + 17] = +l.windSlab;
      arr[o + 18] = l.windFraction;
      arr[o + 10] = r.Sn ?? 9; arr[o + 11] = l.d; arr[o + 12] = l.s; arr[o + 13] = r.rta ?? 0;
    }
    const d = c.diag;
    return {
      ...c.flux, t, HS: c.HS, SWE: c.SWE, Ts: c.Ts, runoff: c.runoff, hn24, hn72, ns, problems,
      sum: stab.summary,
      eb: { swNet: d.swNet ?? 0, lwIn: d.lwIn ?? 0, lwOut: d.lwOut ?? 0, H: d.H ?? 0, LE: d.LE ?? 0, G: d.G ?? 0, albedo: d.albedo ?? 0, melt: d.melt ?? 0 },
      windIn: c.windIn, windOut: c.windOut,
      windStock: c.windStock, windThreshold: c.windThreshold, gustOnly: c.gustOnly,
      lay: arr, n: L.length,
    };
  }
}

// Reconstitue des objets couche lisibles depuis un instantané.
export function decodeSnapshot(snap) {
  const out = [], a = layerData(snap);
  let z = 0;
  for (let j = 0; j < snap.n; j++) {
    const o = j * NF;
    const rec = { z0: z };
    LAYER_FIELDS.forEach((f, k) => { rec[f] = a[o + k]; });
    z += rec.h; rec.z1 = z;
    out.push(rec);
  }
  return out;
}
