export function windLabel(wind, t) {
  return t((wind.origin === 'mixed' ? 'windSignal.mixed.' : 'windSignal.') + wind.state);
}

export function windBreakdown(snap, t) {
  if (snap.windIn24 == null || snap.windSnow24 == null) return '';
  return t('windSignal.redeposited') + ' ' + snap.windIn24.toFixed(1) + ' · ' +
    t('windSignal.duringFall') + ' ' + snap.windSnow24.toFixed(1) + ' kg/m²';
}

// Même lecture pour le versant sélectionné et les autres secteurs de la rose.
export function verdictMessage({ key, level, vars, ev, wind }, hours, t) {
  const values = {};
  if (key === 'vNewSnow') {
    if (level === 'high') key = 'vNewSnowHigh';
    values.hn = vars.hn;
    values.period = hours < 72 ? hours + ' h' : t('snowThreeDays');
  } else if (key === 'vRelease' || key === 'vOngoing') {
    key = 'naturalSnow.' + ev.kind;
    values.depth = Math.round(ev.depth * 100);
  } else if (key === 'vHigh') {
    if (wind.state === 'skier') key = wind.origin === 'mixed' ? 'vWindLoaded' : 'vWindSlab';
    values.depth = Math.round(ev.depth * 100);
  } else if (key === 'vMid' || key === 'vHighNat') {
    values.depth = vars.depth;
  }
  return t(key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
}
