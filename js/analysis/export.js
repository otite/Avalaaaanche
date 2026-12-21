export function simulationCSV(sim, ci) {
  const head = 'time,HS_m,SWE_mm,TA_C,PSUM_mm,VW_ms,TSS_C,Sn38,SK38,SK,rc_m,lemons,RTA,LWCindex,Punstable,problems,snow_mm,rain_mm,wind_in_mm,wind_out_mm,fresh_cm,settling_cm,deltaHS_cm,melt_mm,sublimation_mm,load6,load12,load24,load72,net24,fall24_cm,drainage_mm,net6,net12,net72,fall6_cm,fall12_cm,fall72_cm,wind_deposit_cm';
  const wind = ',wind_snow_mm,wind_in24_mm,wind_snow24_mm,wind24_mm,VWt_ms,DWt_deg,VWmax_ms,wind_stock_mm,wind_threshold_ms,gust_only,terrain_factor,wind_cross24_mm';
  const rows = sim.snaps[ci].map((s, i) => {
    const m = sim.metLog[i];
    return [new Date(s.t).toISOString(), s.HS.toFixed(3), s.SWE.toFixed(1), m.TA.toFixed(2), m.PSUM.toFixed(2), m.VW.toFixed(1), s.Ts.toFixed(2),
      s.sum.Sn38.toFixed(2), s.sum.SK38.toFixed(2), s.sum.SK.toFixed(2), s.sum.rc.toFixed(2), s.sum.lemons, s.sum.rta.toFixed(2), s.sum.lwcIdx.toFixed(2), s.sum.pUnst.toFixed(2), s.problems.join('|'),
      s.snowfall, s.rain, s.windIn, s.windOut, s.fresh * 100, s.settled * 100, s.deltaHS * 100, s.eb.melt,
      s.subl, s.load6, s.load12, s.load24, s.load72, s.net24, s.fall24 * 100, s.drainage, s.net6, s.net12,
      s.net72, s.fall6 * 100, s.fall12 * 100, s.fall72 * 100, s.deposited * 100,
      s.windSnow, s.windIn24, s.windSnow24, s.wind24, m.VWt, m.DWt, m.VWmax,
      s.windStock, s.windThreshold, s.gustOnly == null ? '' : +s.gustOnly, m.terrainFactor, s.windCross24].join(',');
  });
  const note = [
    '# Avalaaaanche - simulation pedagogique d\'une pente ideale (inclinaison fixee, masque solaire facultatif) / educational simulation of an idealised slope',
    '# Punstable : score indicatif 0-1 propre a l\'outil, non calibre / tool-specific indicative score, not a calibrated probability',
    '# Ne remplace ni le bulletin avalanche ni l\'observation de terrain / does not replace the avalanche bulletin or field observation',
  ];
  return [...note, head + wind, ...rows].join('\n');
}
