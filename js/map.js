/* BrokenRoad: map.js
 * Leaflet setup, GeoJSON layer styles, tooltips, highlighting and flyTo.
 * Exposes window.BRMap for app.js to use.
 */
(function () {
  const COLOR = {
    Berat: '#DC2626', Sedang: '#EA580C', Ringan: '#CA8A04',      // tingkat kerusakan
    jalan: '#94A3B8', elemen: '#E2E8F0', fasilitas: '#7C3AED',
    hubElemen: '#FBBF24', hubFasilitas: '#A78BFA',
  };
  const RADIUS = { Ringan: 6, Sedang: 9, Berat: 12 };
  const TINGKAT_CLS = { Berat: 'berat', Sedang: 'sedang', Ringan: 'ringan' };
  const PLACEHOLDER = 'assets/placeholder-road.svg';
  const esc = (v) => String(v ?? '–').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Kode ikon mengikuti isi kolom jenis_label / kategori pada ekspor QGIS
  const EJ_CODE = { 'Persimpangan': 'S', 'Lampu lalu lintas': 'L', 'Putaran balik (U-turn)': 'U', 'Bundaran': 'B' };
  const FP_CODE = { 'Layanan Publik': 'LP', 'Perdagangan': 'Dg', 'Transportasi': 'Tr', 'Ibadah': 'Ib',
    'Pendidikan': 'Pd', 'Ruang Terbuka': 'RT', 'Kesehatan': 'Ks' };
  const fotoUrl = (p) => (p.foto ? `assets/foto/${p.foto.replace(/\.\w+$/, '.webp')}` : PLACEHOLDER);

  // CARTO basemaps (light_all/dark_all) now require an API key and return a watermark tile without one,
  // so light/dark use Esri Canvas, which works without a key.
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/{v}/MapServer/tile/{z}/{y}/{x}';
  const ESRI_ATTR = 'Tiles © Esri · Esri, HERE, Garmin, © OpenStreetMap contributors';
  const BASEMAPS = {
    light: [ESRI.replace('{v}', 'World_Light_Gray_Base'), ESRI_ATTR, 16],
    osm: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap contributors', 19],
    dark: [ESRI.replace('{v}', 'World_Dark_Gray_Base'), ESRI_ATTR, 16],
  };

  let map, base, corridorBounds, onSelect, ring;
  const layers = {};
  const index = { titik: {}, elemen: {}, fasilitas: {} };
  let selected = null;          // titik layer yang sedang disorot

  const titikStyle = (f) => ({ radius: RADIUS[f.properties.tingkat_kerusakan], color: '#fff', weight: 1.5,
    fillColor: COLOR[f.properties.tingkat_kerusakan], fillOpacity: 0.9 });

  function init(selectCb) {
    onSelect = selectCb;
    map = L.map('map', { zoomControl: true, preferCanvas: false }).setView([-3.39, 114.67], 12);
    setBasemap('dark');

    map.createPane('zonePane').style.zIndex = 405;
    map.createPane('roadPane').style.zIndex = 410;
    map.createPane('linkPane').style.zIndex = 420;
    map.createPane('titikPane').style.zIndex = 430;

    layers.jalan = L.geoJSON(null, { pane: 'roadPane', interactive: false,
      style: { color: COLOR.jalan, weight: 3, opacity: 0.55, lineCap: 'round' } }).addTo(map);
    layers.zonaElemen = L.geoJSON(null, { pane: 'zonePane', interactive: false,
      style: { color: COLOR.elemen, weight: 1, dashArray: '3, 4', fillOpacity: 0.06 } });
    layers.zonaFasilitas = L.geoJSON(null, { pane: 'zonePane', interactive: false,
      style: { color: COLOR.fasilitas, weight: 1, fillOpacity: 0.08 } });
    layers.hubungan = L.layerGroup();
    layers.titik = L.geoJSON(null, {
      pane: 'titikPane', style: titikStyle,
      pointToLayer: (f, ll) => L.circleMarker(ll, { pane: 'titikPane' }),
      onEachFeature: bindTitik,
    }).addTo(map);
    layers.elemen = L.layerGroup();
    layers.fasilitas = L.layerGroup();
    // Cincin penanda untuk elemen/fasilitas yang dipilih (marker ikon tidak punya setStyle)
    ring = L.circleMarker([0, 0], { pane: 'titikPane', radius: 18, color: '#fff', weight: 3, fill: false, interactive: false });

    addLegend();
    addResetButton();
  }

  function setBasemap(key) {
    if (base) map.removeLayer(base);
    const [url, attribution, maxNativeZoom] = BASEMAPS[key];
    base = L.tileLayer(url, { attribution, maxZoom: 19, maxNativeZoom }).addTo(map);
  }

  // ---------- binding per feature ----------
  function bindTitik(f, layer) {
    const p = f.properties;
    index.titik[p.id_kerusakan] = layer;
    layer.bindTooltip(`<b>${esc(p.id_kerusakan)}</b> · ${esc(p.jenis_kerusakan)} (${esc(p.tingkat_kerusakan)})`, { className: 'tip', direction: 'top' });
    // Konten dibuat saat popup dibuka, bukan untuk 502 titik sekaligus
    layer.bindPopup(() => titikPopup(p), { className: 'pop-wrap', minWidth: 240, maxWidth: 240, autoPanPadding: [40, 40] });
    layer.on('popupopen', (e) => {
      layer.closeTooltip();   // tooltip dan popup sama-sama muncul di atas titik dan saling menutupi
      const img = e.popup.getElement().querySelector('.pop__img');
      img?.addEventListener('error', () => { img.src = PLACEHOLDER; }, { once: true });
    });
    layer.on('click', () => { highlight(layer); onSelect('titik', p); });
  }

  function titikPopup(p) {
    return `<div class="pop">
      <img class="pop__img" src="${esc(fotoUrl(p))}" width="240" height="90" alt="Foto kerusakan ${esc(p.id_kerusakan)}">
      <div class="pop__km">${esc(p.segmen_km)} <span>· ${esc(p.arah)}</span></div>
      <dl class="pop__attr">
        <div><dt>Jenis</dt><dd>${esc(p.jenis_kerusakan)}</dd></div>
        <div><dt>Tingkat</dt><dd><span class="badge badge--${TINGKAT_CLS[p.tingkat_kerusakan]}">${esc(p.tingkat_kerusakan)}</span></dd></div>
      </dl>
    </div>`;
  }

  function iconMarker(f, cls, code) {
    const [lon, lat] = f.geometry.coordinates;
    const size = code.length > 1 ? 22 : 18;
    return L.marker([lat, lon], { icon: L.divIcon({ className: '', html: `<div class="${cls}" style="width:${size}px;height:${size}px">${code}</div>`, iconSize: [size, size] }) });
  }

  // ---------- data ----------
  function setData(d) {
    layers.jalan.addData(d.jalan);
    layers.zonaElemen.addData(d.zonaElemen);
    layers.zonaFasilitas.addData(d.zonaFasilitas);
    const link = (fc, color) => L.geoJSON(fc, { pane: 'linkPane', interactive: false,
      style: { color, weight: 1.5, opacity: 0.8, dashArray: '2, 4' } }).addTo(layers.hubungan);
    link(d.hubElemen, COLOR.hubElemen);
    link(d.hubFasilitas, COLOR.hubFasilitas);

    d.elemen.features.forEach((f) => {
      const p = f.properties;
      const m = iconMarker(f, 'ej-icon', EJ_CODE[p.jenis_label] || '•')
        .bindTooltip(`<b>${esc(p.nama || p.jenis_label)}</b><br>${esc(p.jenis_label)} · ${esc(p.n_kerusakan_100m)} titik rusak ≤ 100 m`, { className: 'tip', direction: 'top' })
        .on('click', () => { mark(m); onSelect('elemen', p); })
        .addTo(layers.elemen);
      index.elemen[p.id_elemen] = m;
    });
    d.fasilitas.features.forEach((f) => {
      const p = f.properties;
      const m = iconMarker(f, 'fp-icon', FP_CODE[p.kategori] || '•')
        .bindTooltip(`<b>${esc(p.nama)}</b><br>${esc(p.kategori)} · ${esc(p.jml_rusak_100m)} titik rusak ≤ 100 m`, { className: 'tip', direction: 'top' })
        .on('click', () => { mark(m); onSelect('fasilitas', p); })
        .addTo(layers.fasilitas);
      index.fasilitas[p.id_fasilitas] = m;
    });

    corridorBounds = layers.jalan.getBounds().pad(0.03);
    reset();
  }

  // Redraws titik from the filtered features
  function setFiltered(titikFeatures) {
    index.titik = {};
    selected = null;
    layers.titik.clearLayers().addData(titikFeatures);
  }

  // ---------- interaction ----------
  function highlight(layer) {
    map.removeLayer(ring);
    if (selected && layers.titik.hasLayer(selected)) layers.titik.resetStyle(selected);
    selected = layer;
    layer.setStyle({ color: '#FFFFFF', weight: 3, radius: layer.getRadius() + 3 }).bringToFront();
  }

  function mark(marker) {
    if (selected && layers.titik.hasLayer(selected)) layers.titik.resetStyle(selected);
    selected = null;
    ring.setLatLng(marker.getLatLng()).addTo(map);
  }

  function focus(group, id) {
    const layer = index[group][id];
    if (!layer) return false;
    if (group === 'titik') highlight(layer); else mark(layer);
    map.flyTo(layer.getLatLng(), 17, { duration: 0.8 });
    return true;
  }

  function toggle(name, on) {
    const l = layers[name];
    if (on) l.addTo(map); else map.removeLayer(l);
  }

  function reset() { if (corridorBounds) map.flyToBounds(corridorBounds, { duration: 0.8 }); }

  // ---------- controls ----------
  function addLegend() {
    const c = L.control({ position: 'bottomleft' });
    c.onAdd = () => {
      const el = L.DomUtil.create('div', 'legend');
      const dot = (col, r) => `<i class="c" style="width:${r * 2}px;height:${r * 2}px;background:${col}"></i>`;
      const line = (col) => `<i class="l" style="background:${col}"></i>`;
      const dash = (col) => `<i class="d" style="border-color:${col}"></i>`;
      el.innerHTML = `
        <h4>Titik Kerusakan</h4>
        <div class="row">${dot(COLOR.Berat, 6)} Berat</div>
        <div class="row">${dot(COLOR.Sedang, 4.5)} Sedang</div>
        <div class="row">${dot(COLOR.Ringan, 3)} Ringan</div>
        <h4>Garis</h4>
        <div class="row">${line(COLOR.jalan)} Jl. A. Yani (OSM)</div>
        <div class="row">${dash(COLOR.hubElemen)} Hubungan ke elemen</div>
        <div class="row">${dash(COLOR.hubFasilitas)} Hubungan ke fasilitas</div>`;
      L.DomEvent.disableClickPropagation(el);
      return el;
    };
    c.addTo(map);
  }
  function addResetButton() {
    const c = L.control({ position: 'topright' });
    c.onAdd = () => {
      const btn = L.DomUtil.create('button', 'reset-btn');
      btn.type = 'button';
      btn.textContent = '⤢ Reset Tampilan Koridor';
      L.DomEvent.disableClickPropagation(btn);
      btn.addEventListener('click', reset);
      return btn;
    };
    c.addTo(map);
  }

  window.BRMap = { init, setData, setFiltered, focus, toggle, setBasemap, reset, fotoUrl, COLOR };
})();
