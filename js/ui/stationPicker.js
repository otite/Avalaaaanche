import { t } from './i18n.js';
import { coverage, recommend, sortStations } from './project.js';

let map, pins, current;
const $ = id => document.getElementById(id);

export function showStations(state, choice, select) {
  const { p, mfStations, mfStationId } = state;
  $('stationPicker').classList.toggle('hidden', !mfStations.length);
  if (!mfStations.length) return;
  const stations = sortStations(mfStations, p.altitude, $('stationSort').value);
  const best = recommend(stations, p.altitude);
  const menu = $('mfStation');
  menu.replaceChildren(new Option(t('mfNone'), ''), new Option(t('automatic') + ' · ' + best.nom, 'auto'));
  $('stationList').replaceChildren();
  const L = window.L;
  if (L && !map) {
    map = L.map('stationMap', { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    pins = L.layerGroup().addTo(map);
  }
  $('stationMap').classList.toggle('hidden', !map);
  const site = [p.latitude, p.longitude];
  if (map) {
    pins.clearLayers();
    L.marker(site).bindTooltip(t('terrain')).addTo(pins);
  }
  for (const [i, station] of stations.entries()) {
    const { id, nom, alt, dist, cover } = station;
    const selected = id === mfStationId;
    const dz = Math.round(alt - p.altitude);
    const vars = Object.entries(cover).filter(([, value]) => value > 0)
      .map(([key, value]) => (key === 'NEIGETOT' ? 'HS' : key) + ' ' + Math.round(100 * value) + '%');
    const label = nom + ' · ' + Math.round(alt) + ' m · ' + dist.toFixed(1) + ' km';
    menu.add(new Option(label + ' · ' + id, id));
    const button = document.createElement('button');
    button.setAttribute('aria-pressed', String(selected));
    button.dataset.station = id;
    const badge = document.createElement('b'), body = document.createElement('span'), info = document.createElement('small');
    badge.textContent = i + 1;
    body.textContent = nom + (best === station ? ' · ' + t('recommended') : '');
    info.textContent = Math.round(alt) + ' m · ' + dist.toFixed(1) + ' km · Δ ' + (dz > 0 ? '+' : '') + dz + ' m · ' + Math.round(coverage(station) * 100) + '%';
    const measures = document.createElement('small');
    measures.textContent = vars.join(' · ');
    body.append(info, measures);
    button.append(badge, body);
    button.onclick = () => select(id, true);
    $('stationList').append(button);
    if (map) {
      const icon = L.divIcon({ className: 'station-pin' + (selected ? ' active' : ''), html: String(i + 1), iconSize: [28, 28] });
      const tooltip = document.createElement('span');
      tooltip.textContent = label;
      L.marker([station.lat, station.lon], { icon, title: label, zIndexOffset: selected ? 1000 : 0 })
        .bindTooltip(tooltip).on('click', () => select(id)).addTo(pins);
    }
  }
  menu.value = choice;
  const chosen = $('stationList').querySelector('[aria-pressed="true"]');
  if (chosen) $('stationList').scrollTop = chosen.offsetTop - $('stationList').offsetTop;
  if (map) {
    map.invalidateSize();
    if (current !== mfStations[0]) {
      map.fitBounds([site, ...stations.map(s => [s.lat, s.lon])], { padding: [28, 28], maxZoom: 14 });
      current = mfStations[0];
    }
  }
}
