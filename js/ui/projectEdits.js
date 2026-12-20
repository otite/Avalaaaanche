// Comparer uniquement les paramètres de l'analyse, jamais les séries horaires.
export function projectChanges(original, draft, t) {
  const { state: before, values: old } = original;
  const { state: after, values: next } = draft;
  const changes = [];
  if (before.p.horizon !== after.p.horizon || before.horizonStatus !== after.horizonStatus) changes.push(t('autoHorizon'));
  for (const key of new Set([...Object.keys(before.p), ...Object.keys(after.p)])) {
    const a = before.p[key], b = after.p[key];
    if (key === 'horizon' || a === b) continue;
    if (key === 'slope') changes.push(t('slopeChange') + ' · ' + a + '° → ' + b + '°');
    else if (key === 'altitude') changes.push(t('altitude') + ' · ' + a + ' → ' + (b ?? '—'));
    else changes.push(t(key));
  }
  if (old.projectName.trim() !== next.projectName.trim()) changes.push(t('projectName'));
  if (old.siteMassif !== next.siteMassif) changes.push(t('massifPicker'));
  if (before.src !== after.src) changes.push(t('weatherStep'));
  else if (after.src === 'api') {
    if (old.apiStart !== next.apiStart || old.apiEnd !== next.apiEnd) {
      const days = v => 1 + (Date.parse(v.apiEnd) - Date.parse(v.apiStart)) / 86400e3;
      const a = days(old), b = days(next);
      changes.push(a !== b && a > 0 && b > 0
        ? t('periodChange') + ' · ' + a + ' → ' + b + ' ' + t('days') : t('periodChange'));
    } else if (original.multi !== draft.multi || before.stationChoice !== after.stationChoice ||
      before.mfStationId !== after.mfStationId) changes.push(t('mfTitle'));
    else if (after.apiForcing && before.apiForcing !== after.apiForcing) changes.push(t('weatherStep'));
  } else if (after.src === 'file') {
    if (old.fileAlt !== next.fileAlt || before.fileForcing !== after.fileForcing) changes.push(t('srcFile'));
  } else if (old.scStart !== next.scStart || old.scSeed !== next.scSeed || before.preset !== after.preset ||
    JSON.stringify(before.segments) !== JSON.stringify(after.segments)) changes.push(t('srcScenario'));
  if (JSON.stringify(before.window) !== JSON.stringify(after.window)) changes.push(t('displayPeriod'));
  return changes;
}

// Les indices changent quand on raccourcit ou qu'on prolonge la période de calcul.
export function closestHour(records, time) {
  const next = records.findIndex(r => r.t >= time);
  if (next < 0) return records.length - 1;
  if (!next || records[next].t - time < time - records[next - 1].t) return next;
  return next - 1;
}
