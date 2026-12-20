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
    if (wind.state === 'skier') key = 'vWindSlab';
    values.depth = Math.round(ev.depth * 100);
  } else if (key === 'vMid' || key === 'vHighNat') {
    values.depth = vars.depth;
  }
  return t(key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
}
