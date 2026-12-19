// Choix du site sur une carte (Leaflet + OpenTopoMap) avec recherche de lieu et altitude automatique.
// Services utilisés (gratuits, sans clé) :
//  - fonds : OpenTopoMap (relief), OpenStreetMap ;
//  - altitude : API Open-Meteo Elevation (MNT Copernicus 90 m) ;
//  - recherche : API Open-Meteo Geocoding (GeoNames).
import { t } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let preview;
export function showSiteMap(el, { latitude, longitude }, edit) {
  const L = window.L;
  if (!L) return;
  el.classList.remove('hidden');
  if (!preview) {
    preview = L.map(el, { dragging: false, touchZoom: false, keyboard: false, doubleClickZoom: false,
      zoomControl: false, scrollWheelZoom: false, boxZoom: false });
    preview.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(preview);
    preview.on('click', edit);
  }
  preview.invalidateSize();
  preview.setView([latitude, longitude], 10, { animate: false });
}

export async function fetchElevation(lat, lon, signal) {
  const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}`, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const z = j.elevation?.[0];
  if (!Number.isFinite(z)) throw new Error('elevation');
  return z;
}

export async function searchPlaces(name, lang) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=8&language=${lang}&format=json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  return j.results || [];
}

// onPick({lat, lon, altitude|null, label}) est appelé à chaque nouveau choix.
export function createMapPicker({ el, lat, lon, onPick, getLang }) {
  const L = window.L;
  if (!L) { el.textContent = 'Leaflet indisponible (connexion requise pour la carte).'; return null; }
  const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  });
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  const map = L.map(el, { layers: [topo], zoomControl: true }).setView([lat, lon], 10);
  L.control.layers({ OpenTopoMap: topo, OpenStreetMap: osm }, null, { position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  const marker = L.marker([lat, lon], { draggable: true }).addTo(map);

  let seq = 0, request;
  function cancel() {
    seq++;
    request?.abort();
  }
  const pick = async (la, lo, label = '') => {
    marker.setLatLng([la, lo]);
    cancel();
    const my = seq;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    onPick({ lat: la, lon: lo, altitude: null, label, pending: true });
    let altitude = null;
    try { altitude = await fetchElevation(la, lo, controller.signal); } catch { altitude = null; }
    finally { clearTimeout(timeout); }
    if (my === seq) onPick({ lat: la, lon: lo, altitude, label, pending: false });
  };
  map.on('click', (e) => pick(e.latlng.lat, e.latlng.lng));
  marker.on('click', () => { const p = marker.getLatLng(); pick(p.lat, p.lng); });
  marker.on('dragend', () => { const p = marker.getLatLng(); pick(p.lat, p.lng); });

  return {
    map,
    pick,
    setView(la, lo, zoom) { cancel(); marker.setLatLng([la, lo]); map.setView([la, lo], zoom ?? map.getZoom()); },
    cancel,
    refresh() { map.invalidateSize(); },
    getLang,
  };
}

// Champ de recherche avec liste de résultats.
export function bindPlaceSearch({ input, list, picker, getLang }) {
  let timer = null;
  const hide = () => list.classList.add('hidden');
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { hide(); return; }
    timer = setTimeout(async () => {
      try {
        const res = await searchPlaces(q, getLang());
        list.innerHTML = res.length
          ? res.map((r, i) => `<li data-i="${i}"><b>${esc(r.name)}</b> <span>${esc([r.admin1, r.country].filter(Boolean).join(', '))}${Number.isFinite(r.elevation) ? ` · ${Math.round(r.elevation)} m` : ''}</span></li>`).join('')
          : `<li class="empty">${esc(t('noPlace'))}</li>`;
        list.classList.remove('hidden');
        list.querySelectorAll('li[data-i]').forEach((li) => {
          li.onclick = () => {
            const r = res[+li.dataset.i];
            hide(); input.value = r.name;
            picker.map.setView([r.latitude, r.longitude], 12);
            picker.pick(r.latitude, r.longitude, r.name);
          };
        });
      } catch (e) {
        list.innerHTML = `<li class="empty">${esc(e.message)}</li>`; list.classList.remove('hidden');
      }
    }, 300);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('click', (e) => { if (!list.contains(e.target) && e.target !== input) hide(); });
}
