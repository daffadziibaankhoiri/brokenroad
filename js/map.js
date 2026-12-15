/* BrokenRoad: map.js
 * Leaflet setup, GeoJSON layer styles, tooltips, highlighting and flyTo.
 * Exposes window.BRMap for app.js to use.
 */
(function () {
  const COLOR = {
    Berat: '#DC2626', Sedang: '#EA580C', Ringan: '#CA8A04',      // tingkat kerusakan
    jalan: '#94A3B8', elemen: '#E2E8F0', fasilitas: '#7C3AED',
    hubElemen: '#FBBF24', hubFasilitas: '#A78BFA',
    alternatif: '#22D3EE', batas: '#CBD5E1',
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

  let map, base, corridorBounds, onSelect, onZoom, ring, padOf;
  let wilayahDipilih = '', altDipilih = null;
  const perWilayah = {};        // wilayah → { titik, berat, fasilitas, elemen }, dihitung dari kolom wilayah
  let me = null;                // penanda lokasi pengguna: { dot, acc, area }
  const layers = {};
  const index = { titik: {}, elemen: {}, fasilitas: {} };
  let selected = null;          // titik layer yang sedang disorot
  // Navigasi popup: urutan titik per arah (hanya titik yang lolos filter) dan posisinya
  const kmOf = {};              // id_kerusakan → jarak (m) dari Km 0 di sepanjang rute survei
  let seq = {}, seqPos = {};

  // Di layar ponsel seluruh koridor 24 km tampil dalam ±350 px, jadi titik diperkecil agar tidak menumpuk jadi satu garis tebal
  const SMALL = matchMedia('(max-width: 760px)');
  const titikStyle = (f) => ({ radius: RADIUS[f.properties.tingkat_kerusakan] * (SMALL.matches ? 0.7 : 1), color: '#fff',
    weight: SMALL.matches ? 1 : 1.5, fillColor: COLOR[f.properties.tingkat_kerusakan], fillOpacity: 0.9 });

  function init(selectCb, zoomCb, padCb) {
    onSelect = selectCb;
    onZoom = zoomCb;
    padOf = padCb || (() => ({ top: 40, right: 40, bottom: 40, left: 40 }));
    map = L.map('map', { zoomControl: true, preferCanvas: false }).setView([-3.39, 114.67], 12);
    setBasemap('dark');

    map.createPane('batasPane').style.zIndex = 402;
    map.createPane('zonePane').style.zIndex = 405;
    map.createPane('roadPane').style.zIndex = 410;
    map.createPane('linkPane').style.zIndex = 420;
    map.createPane('titikPane').style.zIndex = 430;
    map.createPane('mePane').style.zIndex = 440;   // lokasi pengguna di atas titik kerusakan

    layers.jalan = L.geoJSON(null, { pane: 'roadPane', interactive: false,
      style: { color: COLOR.jalan, weight: 6, opacity: 0.85, lineCap: 'round' } }).addTo(map);
    layers.zonaElemen = L.geoJSON(null, { pane: 'zonePane', interactive: false,
      style: { color: COLOR.elemen, weight: 1, dashArray: '3, 4', fillOpacity: 0.06 } });
    layers.zonaFasilitas = L.geoJSON(null, { pane: 'zonePane', interactive: false,
      style: { color: COLOR.fasilitas, weight: 1, fillOpacity: 0.08 } });
    layers.hubungan = L.layerGroup();
    // Batas wilayah: garis putus-putus tipis; wilayah yang sedang difilter ditebalkan (markWilayah)
    layers.batas = L.geoJSON(null, { pane: 'batasPane', style: batasStyle,
      onEachFeature: (f, l) => l.bindTooltip(() => batasTip(f.properties.wilayah), { className: 'tip', sticky: true }) });
    // Ekspor QGIS memuat satu garis tanpa atribut (id_tutup kosong); garis itu tidak digambar
    layers.alternatif = L.geoJSON(null, { pane: 'roadPane', style: altStyle, onEachFeature: bindAlt,
      filter: (f) => f.properties?.id_tutup != null });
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
    addLocateButton();
    bindPopupControls(map.getContainer());

    // Layar diputar atau jendela diubah ukurannya melewati batas ponsel: ukuran titik dan legenda ikut menyesuaikan
    SMALL.addEventListener('change', () => {
      layers.titik.setStyle(titikStyle);
      if (selected) { const s = selected; selected = null; highlight(s); }
      const box = map.getContainer().querySelector('.legend__box');
      if (box) box.open = !SMALL.matches;
    });
  }

  function setBasemap(key) {
    if (base) map.removeLayer(base);
    const [url, attribution, maxNativeZoom] = BASEMAPS[key];
    base = L.tileLayer(url, { attribution, maxZoom: 19, maxNativeZoom }).addTo(map);
  }

  // ---------- batas wilayah & jalan alternatif ----------
  function batasStyle(f) {
    const on = f.properties.wilayah === wilayahDipilih;
    return { color: on ? '#F59E0B' : COLOR.batas, weight: on ? 2.5 : 1.2, opacity: on ? 0.95 : 0.6, dashArray: on ? null : '6, 5',
      fillColor: on ? '#F59E0B' : COLOR.batas, fillOpacity: on ? 0.08 : 0.02 };
  }
  function batasTip(w) {
    const n = perWilayah[w] || { titik: 0, berat: 0, fasilitas: 0, elemen: 0 };
    return `<b>${esc(w)}</b><br>${n.titik} titik rusak (berat ${n.berat}) · ${n.fasilitas} fasilitas · ${n.elemen} elemen`;
  }
  function markWilayah(w) {
    wilayahDipilih = w || '';
    layers.batas.setStyle(batasStyle);
  }

  const altStyle = (f) => ({ color: COLOR.alternatif, weight: f === altDipilih?.feature ? 7 : 4, opacity: f === altDipilih?.feature ? 1 : 0.8,
    lineCap: 'round', lineJoin: 'round' });
  function bindAlt(f, layer) {
    const p = f.properties;
    const km = (x) => (x < 1000 ? `${Math.round(x)} m` : `${(x / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`);
    layer.bindTooltip(`<b>Jalan alternatif ${esc(p.id_tutup)}</b> · ${esc(p.arah)}<br>${km(p.panjang_alt_m)} (ruas asli ${km(p.panjang_asli_m)}, +${km(p.tambahan_m)})`,
      { className: 'tip', sticky: true });
    layer.on('click', () => {
      const prev = altDipilih;
      altDipilih = layer;
      if (prev) layers.alternatif.resetStyle(prev);
      layers.alternatif.resetStyle(layer);
      layer.bringToFront();
      onSelect('alternatif', p);
    });
  }

  // ---------- binding per feature ----------
  function bindTitik(f, layer) {
    const p = f.properties;
    index.titik[p.id_kerusakan] = layer;
    layer.bindTooltip(`<b>${esc(p.id_kerusakan)}</b> · ${esc(p.jenis_kerusakan)} (${esc(p.tingkat_kerusakan)})`, { className: 'tip', direction: 'top' });
    // Konten dibuat saat popup dibuka, bukan untuk 502 titik sekaligus
    // Ponsel: peta hanya ±356 px, jadi jarak aman kiri/atas dibuat selebar tombol zoom agar popup tidak tertimpa kontrol
    layer.bindPopup(() => titikPopup(p), { className: 'pop-wrap', minWidth: 240, maxWidth: 240,
      ...(SMALL.matches ? { autoPanPaddingTopLeft: [64, 64], autoPanPaddingBottomRight: [12, 48] } : { autoPanPadding: [40, 40] }) });
    layer.on('popupopen', (e) => {
      layer.closeTooltip();   // tooltip dan popup sama-sama muncul di atas titik dan saling menutupi
      const img = e.popup.getElement().querySelector('.pop__img');
      img?.addEventListener('error', () => {
        img.src = PLACEHOLDER;
        img.classList.remove('zoomable'); img.removeAttribute('tabindex'); img.removeAttribute('role'); img.removeAttribute('title');
      }, { once: true });
    });
    layer.on('click', () => { highlight(layer); onSelect('titik', p); });
  }

  const ARROW = { '-1': 'M15 5l-7 7 7 7', 1: 'M9 5l7 7-7 7' };
  function navButton(p, dir, off) {
    const label = `${dir < 0 ? 'Titik sebelumnya' : 'Titik berikutnya'} (arah ${p.arah})`;
    return `<button type="button" class="pop__step" data-step="${dir}" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="${ARROW[dir]}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  }

  function titikPopup(p) {
    const ids = seq[p.arah] || [], i = seqPos[p.id_kerusakan] ?? 0;
    const caption = `${p.id_kerusakan} · ${p.jenis_kerusakan} ${p.tingkat_kerusakan} · ${p.segmen_km} · ${p.arah}`;
    return `<div class="pop" data-id="${esc(p.id_kerusakan)}">
      <img class="pop__img zoomable" src="${esc(fotoUrl(p))}" width="240" height="90" tabindex="0" role="button" title="Klik untuk memperbesar"
        alt="Foto kerusakan ${esc(p.id_kerusakan)}" data-caption="${esc(caption)}">
      <div class="pop__km">${esc(p.segmen_km)} <span>· ${esc(p.arah)}</span></div>
      <dl class="pop__attr">
        <div><dt>Jenis</dt><dd>${esc(p.jenis_kerusakan)}</dd></div>
        <div><dt>Tingkat</dt><dd><span class="badge badge--${TINGKAT_CLS[p.tingkat_kerusakan]}">${esc(p.tingkat_kerusakan)}</span></dd></div>
      </dl>
      <div class="pop__nav">
        ${navButton(p, -1, i <= 0)}
        <span class="pop__pos mono">${esc(p.id_kerusakan)} · ${i + 1} / ${ids.length}</span>
        ${navButton(p, 1, i >= ids.length - 1)}
      </div>
    </div>`;
  }

  // Satu listener untuk semua popup. Isi popup bisa digambar ulang (mis. dibuka lagi saat animasi tutup
  // belum selesai), jadi listener yang dipasang per elemen bisa hilang; delegasi tidak.
  function bindPopupControls(container) {
    container.addEventListener('click', (ev) => {
      const pop = ev.target.closest('.pop');
      if (!pop) return;
      const btn = ev.target.closest('[data-step]');
      if (btn) { L.DomEvent.stop(ev); if (!btn.disabled) step(pop.dataset.id, Number(btn.dataset.step)); return; }
      const img = ev.target.closest('.pop__img.zoomable');
      if (img) onZoom(img.currentSrc || img.src, img.alt, img.dataset.caption);
    });
    container.addEventListener('keydown', (ev) => {
      const img = ev.target.closest('.pop .pop__img.zoomable');
      if (!img || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      onZoom(img.currentSrc || img.src, img.alt, img.dataset.caption);
    });
  }

  // Pindah ke titik sebelum/berikutnya pada arah yang sama; arah Pergi dan Pulang tidak saling menyambung
  // id titik sebelum (dir -1) atau sesudah (dir 1) pada arah yang sama; dipakai juga oleh peta 3D
  function neighbor(fromId, dir) {
    const from = index.titik[fromId]?.feature.properties;
    return (from && (seq[from.arah] || [])[seqPos[fromId] + dir]) || null;
  }

  function step(fromId, dir) {
    const id = neighbor(fromId, dir);
    const layer = id && index.titik[id];
    if (!layer) return;
    highlight(layer);
    // autoPan dimatikan sementara: animasinya bisa masih berjalan saat panToVisible melompat jauh,
    // lalu menimpa posisi akhir peta
    const pop = layer.getPopup();
    pop.options.autoPan = false;
    layer.openPopup();
    pop.options.autoPan = true;
    onSelect('titik', layer.feature.properties);
    panToVisible(layer);
    // Fokus keyboard pindah ke tombol yang sama di popup baru (atau tombol lain bila sudah di ujung)
    const el = layer.getPopup().getElement();
    (el.querySelector(`[data-step="${dir}"]:not([disabled])`) || el.querySelector('[data-step]:not([disabled])'))?.focus({ preventScroll: true });
  }

  // Geser peta agar titik dan popup-nya berada di area yang tidak tertutup panel, dengan zoom tetap.
  // autoPan bawaan popup hanya menjaga popup di dalam kotak peta; panel lapisan (kiri) dan panel detail
  // (kanan) melayang di atas peta, sehingga saat zoom dekat titik berikutnya bisa berakhir di balik panel.
  function panToVisible(layer) {
    const size = map.getSize(), p = padOf();
    const popH = layer.getPopup()?.getElement()?.offsetHeight || 0;
    const left = p.left, right = size.x - p.right, top = p.top, bottom = size.y - p.bottom;
    // Popup muncul di atas titik: titik diletakkan cukup rendah agar popup tidak terpotong di atas
    const x = (left + right) / 2;
    const y = Math.min(Math.max((top + bottom) / 2, top + popH + 24), bottom - 24);
    const now = map.latLngToContainerPoint(layer.getLatLng());
    const d = now.subtract([x, y]);
    if (Math.abs(d.x) < 2 && Math.abs(d.y) < 2) return;
    // Lompatan jauh tidak dianimasikan: menggeser ribuan piksel hanya menampilkan petak kosong
    const far = Math.abs(d.x) > size.x * 1.5 || Math.abs(d.y) > size.y * 1.5;
    map.panBy(d, { animate: !far, duration: 0.5 });
  }

  // Posisi tiap titik di sepanjang rute survei (chainage): titik diproyeksikan ke ruas rute terdekat,
  // lalu jarak kumulatif sampai titik proyeksi itu. Memakai titik sudut terdekat saja tidak cukup:
  // sudut rute berjarak ±20 m, sehingga titik yang berdekatan mendapat Km yang sama dan urutannya acak.
  // Nomor foto Pulang diberi per segmen, jadi juga tidak bisa dipakai sebagai urutan di sepanjang jalan.
  function hitungKm(rute, titik) {
    const kx = 111320 * Math.cos((3.4 * Math.PI) / 180), ky = 110540;
    const P = rute.features[0].geometry.coordinates.map(([lon, lat]) => [lon * kx, lat * ky]);
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    titik.features.forEach((f) => {
      const qx = f.geometry.coordinates[0] * kx, qy = f.geometry.coordinates[1] * ky;
      let best = Infinity, km = 0;
      for (let i = 1; i < P.length; i++) {
        const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((qx - ax) * dx + (qy - ay) * dy) / L2));
        const d = Math.hypot(ax + t * dx - qx, ay + t * dy - qy);
        if (d < best) { best = d; km = cum[i - 1] + t * Math.sqrt(L2); }
      }
      kmOf[f.properties.id_kerusakan] = km;
    });
  }

  function iconMarker(f, cls, code) {
    const [lon, lat] = f.geometry.coordinates;
    const size = code.length > 1 ? 22 : 18;
    return L.marker([lat, lon], { icon: L.divIcon({ className: '', html: `<div class="${cls}" style="width:${size}px;height:${size}px">${code}</div>`, iconSize: [size, size] }) });
  }

  // ---------- data ----------
  function setData(d) {
    hitungKm(d.rute, d.titik);
    layers.jalan.addData(d.jalan);
    const link = (fc, color) => L.geoJSON(fc, { pane: 'linkPane', interactive: false,
      style: { color, weight: 1.5, opacity: 0.8, dashArray: '2, 4' } }).addTo(layers.hubungan);
    link(d.hubElemen, COLOR.hubElemen);
    link(d.hubFasilitas, COLOR.hubFasilitas);

    d.elemen.features.forEach((f) => {
      const p = f.properties;
      const m = iconMarker(f, 'ej-icon', EJ_CODE[p.jenis_label] || '•')
        .bindTooltip(`<b>${esc(p.nama || p.jenis_label)}</b><br>${esc(p.jenis_label)} · ${esc(p.n_kerusakan_50m)} titik rusak ≤ 50 m`, { className: 'tip', direction: 'top' })
        .on('click', () => { mark(m); onSelect('elemen', p); })
        .addTo(layers.elemen);
      index.elemen[p.id_elemen] = m;
    });
    d.fasilitas.features.forEach((f) => {
      const p = f.properties;
      const m = iconMarker(f, 'fp-icon', FP_CODE[p.kategori] || '•')
        .bindTooltip(`<b>${esc(p.nama)}</b><br>${esc(p.kategori)} · ${esc(p.jml_rusak_50m)} titik rusak ≤ 50 m`, { className: 'tip', direction: 'top' })
        .on('click', () => { mark(m); onSelect('fasilitas', p); })
        .addTo(layers.fasilitas);
      index.fasilitas[p.id_fasilitas] = m;
    });

    const add = (w, key, n = 1) => { (perWilayah[w] ||= { titik: 0, berat: 0, fasilitas: 0, elemen: 0 })[key] += n; };
    d.titik.features.forEach(({ properties: p }) => { add(p.wilayah, 'titik'); if (p.tingkat_kerusakan === 'Berat') add(p.wilayah, 'berat'); });
    d.fasilitas.features.forEach(({ properties: p }) => add(p.wilayah, 'fasilitas'));
    d.elemen.features.forEach(({ properties: p }) => add(p.wilayah, 'elemen'));

    corridorBounds = layers.jalan.getBounds().pad(0.03);
    reset();
  }

  // Data layer yang dimuat belakangan (zona 50 m, batas wilayah, jalan alternatif), lihat loadLazy di app.js
  function addLayerData(name, fc) {
    layers[name].addData(fc);
    if (name === 'batas') markWilayah(wilayahDipilih);
  }

  // Redraws titik from the filtered features
  function setFiltered(titikFeatures) {
    index.titik = {};
    selected = null;
    // Kedua lajur diurutkan dari Km 0 ke Km 24, jadi panah › selalu bergerak ke kanan/bawah di peta (ke arah Banjarbaru).
    // Lajur Pergi dan Pulang tetap punya urutan masing-masing dan tidak saling menyambung.
    seq = { Pergi: [], Pulang: [] }; seqPos = {};
    titikFeatures.map((f) => f.properties).sort((a, b) => kmOf[a.id_kerusakan] - kmOf[b.id_kerusakan])
      .forEach((p) => (seq[p.arah] ||= []).push(p.id_kerusakan));
    Object.values(seq).forEach((ids) => ids.forEach((id, i) => { seqPos[id] = i; }));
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

  // popup: buka popup titik setelah peta selesai terbang (dipakai di tata letak ponsel, saat panel detail ada di bawah peta)
  function focus(group, id, { popup = false } = {}) {
    const layer = index[group][id];
    if (!layer) return false;
    if (group === 'titik') highlight(layer); else mark(layer);
    map.closePopup();
    map.flyTo(layer.getLatLng(), 17, { duration: 0.8 });
    if (popup && group === 'titik') map.once('moveend', () => { if (selected === layer) layer.openPopup(); });
    return true;
  }

  function toggle(name, on) {
    const l = layers[name];
    if (on) l.addTo(map); else map.removeLayer(l);
    if (!on && name === 'alternatif' && altDipilih) { const a = altDipilih; altDipilih = null; layers.alternatif.resetStyle(a); }
  }

  function reset() { if (corridorBounds) map.flyToBounds(corridorBounds, { duration: 0.8 }); }

  // Pusat dan zoom peta, untuk berpindah ke/dari tampilan 3D. Koordinat [lon, lat] seperti GeoJSON.
  function view() { const c = map.getCenter(); return { center: [c.lng, c.lat], zoom: map.getZoom() }; }
  function setView([lon, lat], zoom) { map.setView([lat, lon], Math.round(zoom), { animate: false }); }

  // ---------- controls ----------
  function addLegend() {
    const c = L.control({ position: 'bottomleft' });
    c.onAdd = () => {
      const el = L.DomUtil.create('div', 'legend');
      const dot = (col, r) => `<i class="c" style="width:${r * 2}px;height:${r * 2}px;background:${col}"></i>`;
      const line = (col, h = 4) => `<i class="l" style="background:${col};height:${h}px"></i>`;
      const dash = (col) => `<i class="d" style="border-color:${col}"></i>`;
      // <details>: di ponsel legenda dilipat (hanya judulnya yang tampil) supaya tidak menutupi sepertiga peta
      el.innerHTML = `<details class="legend__box"${SMALL.matches ? '' : ' open'}>
        <summary class="legend__title">Legenda</summary>
        <h4>Titik Kerusakan</h4>
        <div class="row">${dot(COLOR.Berat, 6)} Berat</div>
        <div class="row">${dot(COLOR.Sedang, 4.5)} Sedang</div>
        <div class="row">${dot(COLOR.Ringan, 3)} Ringan</div>
        <h4>Garis</h4>
        <div class="row">${line(COLOR.jalan, 6)} Jl. A. Yani (OSM)</div>
        <div class="row">${dash(COLOR.hubElemen)} Hubungan ke elemen</div>
        <div class="row">${dash(COLOR.hubFasilitas)} Hubungan ke fasilitas</div>
        <div class="row">${line(COLOR.alternatif)} Jalan alternatif</div>
        <div class="row">${dash(COLOR.batas)} Batas wilayah</div>
      </details>`;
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
      // Di ponsel teksnya disembunyikan (CSS) dan tombol jadi ikon saja agar tidak menimpa popup
      btn.innerHTML = '<span aria-hidden="true">⤢</span> <span class="reset-btn__txt">Reset Tampilan Koridor</span>';
      btn.setAttribute('aria-label', 'Reset tampilan koridor');
      btn.title = 'Reset tampilan koridor';
      L.DomEvent.disableClickPropagation(btn);
      btn.addEventListener('click', reset);
      return btn;
    };
    c.addTo(map);
  }

  // ---------- lokasi pengguna ----------
  let onLocate = () => {};
  function addLocateButton() {
    const c = L.control({ position: 'topleft' });
    c.onAdd = () => {
      const box = L.DomUtil.create('div', 'leaflet-bar locate');
      box.innerHTML = `<button type="button" class="locate__btn" aria-pressed="false" aria-label="Tampilkan lokasi saya dan kerusakan di sekitar" title="Lokasi saya">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>`;
      L.DomEvent.disableClickPropagation(box);
      box.firstElementChild.addEventListener('click', () => onLocate());
      return box;
    };
    c.addTo(map);
  }
  function setLocateHandler(fn) { onLocate = fn; }
  function setLocateState(state) {               // 'off' | 'loading' | 'on'
    const b = map.getContainer().querySelector('.locate__btn');
    b.dataset.state = state;
    b.setAttribute('aria-pressed', state === 'on');
    b.setAttribute('aria-busy', state === 'loading');
  }

  // Titik biru + lingkaran akurasi GPS + lingkaran radius pencarian kerusakan
  function showMe([lon, lat], accuracy, radius, { fit = false, pad } = {}) {
    const ll = [lat, lon];
    if (!me) {
      me = {
        acc: L.circle(ll, { pane: 'mePane', radius: accuracy, color: '#3B82F6', weight: 1, fillColor: '#3B82F6', fillOpacity: 0.12, interactive: false }),
        area: L.circle(ll, { pane: 'zonePane', radius, color: '#F59E0B', weight: 1.5, dashArray: '6, 6', fill: false, interactive: false }),
        dot: L.marker(ll, { pane: 'mePane', keyboard: false, interactive: false,
          icon: L.divIcon({ className: '', html: '<span class="me-dot"></span>', iconSize: [18, 18] }) }),
      };
      Object.values(me).forEach((l) => l.addTo(map));
    }
    me.dot.setLatLng(ll);
    me.acc.setLatLng(ll).setRadius(accuracy);
    me.area.setLatLng(ll).setRadius(radius);
    // pad: ruang yang tertutup panel di atas peta, agar lingkaran radius tampil utuh di area yang terlihat
    const p = pad || { top: 40, right: 40, bottom: 40, left: 40 };
    if (fit) map.flyToBounds(me.area.getBounds(), { paddingTopLeft: [p.left, p.top], paddingBottomRight: [p.right, p.bottom], duration: 0.8, maxZoom: 17 });
  }
  function clearMe() {
    if (!me) return;
    Object.values(me).forEach((l) => map.removeLayer(l));
    me = null;
  }

  window.BRMap = { init, setData, setFiltered, focus, toggle, setBasemap, reset, view, setView, fotoUrl, COLOR,
    popupHTML: titikPopup, neighbor, addLayerData, markWilayah, PLACEHOLDER,
    setLocateHandler, setLocateState, showMe, clearMe };
})();
