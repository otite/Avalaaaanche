import { fetchHorizon } from '../terrain/horizon.js';
import { hasWindRelief } from '../terrain/windRelief.js';

// Un seul calcul pour le point courant. Une réponse tardive ne doit pas
// modifier le nouveau terrain, ni un projet rouvert ou restauré par Annuler.
export function createSiteHorizon(state, changed, timeout = 8000) {
  let pending;

  function reset(status = 'idle') {
    pending?.controller.abort();
    pending = null;
    delete state.p.horizon;
    state.horizonStatus = status;
  }

  function ensure() {
    if (pending) return pending.promise;
    if (state.horizonStatus !== 'idle' || !Number.isFinite(state.p.altitude)) return;
    const request = pending = { controller: new AbortController() };
    const { latitude, longitude } = state.p;
    state.horizonStatus = 'loading';
    const timer = setTimeout(() => request.controller.abort(), timeout);
    request.promise = fetchHorizon(latitude, longitude, request.controller.signal)
      .then(profile => {
        if (request === pending && !request.controller.signal.aborted) state.p.horizon = profile;
      }, () => { /* En cas d'échec, la simulation conserve le facteur de ciel manuel. */ })
      .finally(() => {
        clearTimeout(timer);
        if (request !== pending) return;
        pending = null;
        state.horizonStatus = state.p.horizon ? 'ready' : 'failed';
        changed();
      });
    changed();
    return request.promise;
  }

  // Anciens projets, uniquement sur activation explicite. Garder l'ancien
  // masque solaire jusqu'à réception du nouveau, y compris en cas d'échec.
  function upgrade() {
    if (state.horizonStatus === 'off' || hasWindRelief(state.p) || pending) return;
    state.horizonStatus = 'idle';
    return ensure();
  }

  return { reset, ensure, upgrade, get pending() { return pending?.promise; } };
}
