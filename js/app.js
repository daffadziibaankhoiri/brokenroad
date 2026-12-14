/* BrokenRoad: app.js
 * UI logic: data loading, filters, KPIs, damage list, detail panel, and syncing with the map.
 * All data comes from the QGIS export in data/ (one file per layer).
 */
(function () {
  const FILES = {
    titik: 'data/Titik_Kerusakan.geojson',
    jalan: 'data/Jalan_AYani_OSM.geojson',
    elemen: 'data/Elemen_Jaringan.geojson',
    fasilitas: 'data/Fasilitas_Publik.geojson',
    hubElemen: 'data/Hubungan_Kerusakan_Elemen.geojson',
    hubFasilitas: 'data/Hubungan_Kerusakan_Fasilitas.geojson',
    rute: 'data/rute_survei.geojson',          // hanya untuk mengurutkan titik di sepanjang jalan
  };
  // Layer yang mati secara default (zona 50 m saja ±680 KB), jadi baru diunduh saat checkbox-nya pertama kali dicentang
  const LAZY = {
    zonaElemen: 'data/Zona_Elemen_50m.geojson',
    zonaFasilitas: 'data/Zona_Fasilitas_50m.geojson',
    batas: 'data/Batas_Wilayah.geojson',
    alternatif: 'data/Jalan_Alternatif.geojson',
  };
  const lazyLoad = {};
  // Satu unduhan per berkas, dipakai bersama oleh peta 2D dan 3D; kalau gagal boleh dicoba lagi
  const lazyJson = {};
  const getLazy = (name) => (lazyJson[name] ||= fetch(LAZY[name])
    .then((res) => { if (!res.ok) throw new Error(`${LAZY[name]} (${res.status})`); return res.json(); })
    .catch((err) => { delete lazyJson[name]; throw err; }));
  const PLACEHOLDER = 'assets/placeholder-road.svg';
  const TINGKAT_CLS = { Berat: 'berat', Sedang: 'sedang', Ringan: 'ringan' };
  const RANK = { Berat: 0, Sedang: 1, Ringan: 2 };
  // Model ML menamai kelas tertinggi "Parah"; di WebGIS disebut "Berat"
  const tingkatLabel = (t) => (t === 'Parah' ? 'Berat' : t);

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  // GeoJSON can come from outside (a QGIS export), so escape it before writing into innerHTML
  const esc = (v) => String(v ?? '–').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (x) => `${Math.round(Number(x) * 100)}%`;
  const m = (x) => `${Number(x).toLocaleString('id-ID', { maximumFractionDigits: 1 })} m`;
  const arahLabel = (a) => `${esc(a)} (${a === 'Pergi' ? 'BJM → BJB' : 'BJB → BJM'})`;

  const state = { arah: '', tingkat: '', wilayah: '', q: '' };
  let D, current = null, shownFasilitas = null, is3d = false;
  let filtered = [];                                    // titik yang lolos filter saat ini
  // Lokasi pengguna: hanya disimpan di memori halaman ini, tidak dikirim ke server mana pun
  const geo = { watch: null, pos: null, acc: 0, radius: 500 };
  const byId = { titik: {}, elemen: {}, fasilitas: {} };
  const coordOf = {};                                   // id_kerusakan → [lon, lat]
  const fasByTitik = {}, titikByFas = {}, titikByElemen = {};

  // ---------- load ----------
  async function load() {
    BRMap.init(showDetail, openLightbox, padding3d);
    BRMap3D.init({ container: $('#map3d'), onSelect: (kind, p) => showDetail(kind, byId[kind][kind === 'titik' ? p.id_kerusakan : p.id_fasilitas] || p), onExit: exit3d, onZoom: openLightbox, padding: padding3d, getLayer: getLazy });
    try {
      const entries = await Promise.all(Object.entries(FILES).map(async ([k, url]) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url} (${res.status})`);
        return [k, await res.json()];
      }));
      D = Object.fromEntries(entries);
    } catch (err) {
      $('#map-loading').hidden = true;
      $('#tab-list').innerHTML = '<p class="empty" role="alert">Daftar kerusakan tidak bisa ditampilkan karena data gagal dimuat.</p>';
      const box = $('#map-error');
      box.hidden = false;
      box.innerHTML = `<div><h3>Data GeoJSON gagal dimuat</h3><p>${esc(err.message)}</p>
        <p>Browser memblokir <code>fetch()</code> dari <code>file://</code>. Jalankan lewat server lokal, misalnya<br>
        <code>python -m http.server 8000</code> lalu buka <code>http://localhost:8000</code>, atau pakai ekstensi Live Server di VS Code.</p></div>`;
      return;
    }
    D.titik.features.forEach((f) => { byId.titik[f.properties.id_kerusakan] = f.properties; coordOf[f.properties.id_kerusakan] = f.geometry.coordinates; });
    D.elemen.features.forEach((f) => { byId.elemen[f.properties.id_elemen] = f.properties; });
    D.fasilitas.features.forEach((f) => { byId.fasilitas[f.properties.id_fasilitas] = f.properties; });
    const push = (obj, key, val) => (obj[key] ||= []).push(val);
    D.hubFasilitas.features.forEach(({ properties: h }) => {
      push(fasByTitik, h.id_kerusakan, h);
      push(titikByFas, h.id_fasilitas, h);
    });
    D.hubElemen.features.forEach(({ properties: h }) => push(titikByElemen, h.id_elemen, h));
    [fasByTitik, titikByFas, titikByElemen].forEach((o) => Object.values(o).forEach((a) => a.sort((x, y) => x.jarak_m - y.jarak_m)));

    $('#map-loading').hidden = true;
    BRMap.setData(D);
    BRMap.setLocateHandler(toggleLocate);
    // kelompok_bangunan menentukan model 3D tiap fasilitas
    const kelompok = Object.fromEntries(D.fasilitas.features.map(({ properties: p }) => [p.id_fasilitas, p.kelompok_bangunan]));
    BRMap3D.setData({ fasilitas: D.fasilitas, jalan: D.jalan, elemen: D.elemen, kelompok });
    renderHeroMap();
    bindUI();
    apply();
    window.BRAnim?.dataReady();
  }

  // ---------- peta mini di hero (SVG dari data yang sama) ----------
  function renderHeroMap() {
    const svg = $('#hero-map');
    const lines = D.jalan.features.flatMap((f) => (f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates]));
    const all = lines.flat();
    const lons = all.map((c) => c[0]), lats = all.map((c) => c[1]);
    const x0 = Math.min(...lons), x1 = Math.max(...lons), y0 = Math.min(...lats), y1 = Math.max(...lats);
    // shortcut: equirectangular projection without a cos(lat) correction; at ~3°S the distortion is <0.2%
    const W = 420, k = W / (x1 - x0), P = 34, H = (y1 - y0) * k;
    const xy = ([lon, lat]) => [((lon - x0) * k + P).toFixed(1), ((y1 - lat) * k + P).toFixed(1)];
    const pts = (cs) => cs.map((c) => xy(c).join(',')).join(' ');
    // Km 0 = ujung paling utara (Banjarmasin), Km 24 = ujung paling timur (Bundaran Landasan Ulin)
    const [sx, sy] = xy(all.reduce((a, b) => (b[1] > a[1] ? b : a)));
    const [ex, ey] = xy(all.reduce((a, b) => (b[0] > a[0] ? b : a)));
    const corner = D.elemen.features.find((f) => /Liang Anggang/.test(f.properties.nama || ''));
    const [cx, cy] = corner ? xy(corner.geometry.coordinates) : [0, 0];
    const kmLen = (5000 / 111320) * k; // panjang 5 km dalam satuan SVG
    const road = lines.map((l) => `<polyline points="${pts(l)}"/>`).join('');
    const dots = D.titik.features.slice().sort((a, b) => RANK[b.properties.tingkat_kerusakan] - RANK[a.properties.tingkat_kerusakan]) // Berat digambar paling atas
      .map((f) => {
        const p = f.properties, [x, y] = xy(f.geometry.coordinates);
        return `<circle class="dot" data-titik="${esc(p.id_kerusakan)}" cx="${x}" cy="${y}" r="${p.tingkat_kerusakan === 'Berat' ? 4 : 2.6}" fill="${BRMap.COLOR[p.tingkat_kerusakan]}"><title>${esc(p.id_kerusakan)} · ${esc(p.jenis_kerusakan)} ${esc(p.tingkat_kerusakan)}</title></circle>`;
      }).join('');
    svg.setAttribute('viewBox', `0 0 ${W + 2 * P} ${(H + 2 * P).toFixed(0)}`);
    svg.innerHTML = `
      <g stroke="#334155" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none">${road}</g>
      <g stroke="#F1F5F9" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="5 6" fill="none">${road}</g>
      ${dots}
      <g font-family="JetBrains Mono, monospace" font-size="11" fill="#F1F5F9">
        <circle cx="${sx}" cy="${sy}" r="6" fill="#0B1120" stroke="#F1F5F9" stroke-width="2"/>
        <text x="${+sx + 12}" y="${+sy + 4}">Banjarmasin · Km 0</text>
        <circle cx="${ex}" cy="${ey}" r="6" fill="#F59E0B" stroke="#F1F5F9" stroke-width="2"/>
        <text x="${ex}" y="${+ey - 14}" text-anchor="end">Bundaran Landasan Ulin · Km 24</text>
        ${corner ? `<text x="${+cx + 6}" y="${+cy + 24}" fill="#94A3B8" font-size="10">Liang Anggang</text>` : ''}
      </g>
      <g transform="translate(${W + P - 6} ${P + 4})" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="10" text-anchor="middle">
        <path d="M0 -14 L6 4 L0 0 L-6 4 Z" fill="#F1F5F9"/><text y="18">U</text>
      </g>
      <g transform="translate(${P} ${(H + 2 * P - 12).toFixed(0)})" font-family="JetBrains Mono, monospace" font-size="10" fill="#94A3B8">
        <path d="M0 0 H${kmLen.toFixed(1)} M0 -4 V4 M${kmLen.toFixed(1)} -4 V4" stroke="#94A3B8" stroke-width="1.5"/>
        <text x="${(kmLen + 6).toFixed(1)}" y="4">5 km</text>
      </g>`;

    // Kartu "Paling terdampak": fasilitas publik dengan titik rusak terbanyak dalam radius 50 m
    const top = D.fasilitas.features.reduce((a, b) => (b.properties.jml_rusak_50m > a.properties.jml_rusak_50m ? b : a)).properties;
    const tc = D.fasilitas.features.find((f) => f.properties.id_fasilitas === top.id_fasilitas).geometry.coordinates;
    const [mx, my] = xy(tc);
    svg.insertAdjacentHTML('beforeend', `<g class="pulse" transform="translate(${mx} ${my})" pointer-events="none">
      <circle r="9" fill="none" stroke="${BRMap.COLOR.fasilitas}" stroke-width="2"/><circle r="4" fill="${BRMap.COLOR.fasilitas}"/></g>`);
    $('#hero-top').dataset.fasilitas = top.id_fasilitas;
    $('#hero-top-ruas').textContent = top.nama;
    $('#hero-top-meta').textContent = `${top.kategori} · titik rusak ≤ 50 m`;
    $('#hero-top-score').textContent = top.jml_rusak_50m;
    $('#hero-top').hidden = false;

    // Kartu sebaran: proporsi titik Berat / Sedang / Ringan
    const cnt = { Berat: 0, Sedang: 0, Ringan: 0 };
    D.titik.features.forEach((f) => { if (f.properties.tingkat_kerusakan in cnt) cnt[f.properties.tingkat_kerusakan]++; });
    const total = D.titik.features.length || 1;
    $('#hero-mix-bar').innerHTML = Object.entries(cnt).map(([key, n]) =>
      `<i class="sw--${TINGKAT_CLS[key]}" style="flex:${n}" title="${key}: ${n}"></i>`).join('');
    $('#hero-mix-legend').innerHTML = Object.entries(cnt).map(([key, n]) =>
      `<span><i class="sw sw--${TINGKAT_CLS[key]}"></i>${key} ${Math.round((n / total) * 100)}%</span>`).join('');
    $('#hero-mix').hidden = false;
  }

  // ---------- filter ----------
  function matchTitik(p) {
    if (state.arah && p.arah !== state.arah) return false;
    if (state.tingkat && p.tingkat_kerusakan !== state.tingkat) return false;
    if (state.wilayah && p.wilayah !== state.wilayah) return false;
    if (state.q) {
      const hay = `${p.id_kerusakan} ${p.jenis_kerusakan} ${p.segmen_km} ${p.wilayah} ${p.alamat}`.toLowerCase();
      if (!hay.includes(state.q)) return false;
    }
    return true;
  }

  function apply() {
    const titik = D.titik.features.filter((f) => matchTitik(f.properties));
    filtered = titik;
    BRMap.setFiltered(titik);
    BRMap3D.setTitik(titik);
    BRMap.markWilayah(state.wilayah);
    $('#kpi-titik').textContent = titik.length;
    $('#kpi-berat').textContent = titik.filter((f) => f.properties.tingkat_kerusakan === 'Berat').length;
    renderList(titik.map((f) => f.properties));
    if (nearbyShown()) showNearby({ quiet: true });   // daftar sekitar ikut filter
    markFilters();
  }

  // Tandai filter yang sedang aktif (selain "Semua") supaya jelas data sedang disaring
  function markFilters() {
    $$('.filter-group[data-filter]').forEach((g) => g.classList.toggle('is-set', !!state[g.dataset.filter]));
    $$('.filter-select').forEach((s) => s.classList.toggle('is-set', !!s.value));
    $('#f-wilayah').classList.toggle('is-set', !!state.wilayah);
    $('#f-wilayah').closest('.filter-group').classList.toggle('is-set', !!state.wilayah);
    $('#f-search').classList.toggle('is-set', !!state.q);
    const any = Object.values(state).some(Boolean);
    $('.filter-bar').classList.toggle('is-filtered', any);
    $('#filter-reset').hidden = !any;
  }

  // ---------- list ----------
  function renderList(items) {
    // Berat dulu; dalam tingkat yang sama, yang paling banyak fasilitas umum di dekatnya lebih atas
    const nFas = (p) => (fasByTitik[p.id_kerusakan] || []).length;
    items.sort((a, b) => RANK[a.tingkat_kerusakan] - RANK[b.tingkat_kerusakan] || nFas(b) - nFas(a) || a.no_survei - b.no_survei);
    $('#list-count').textContent = items.length;
    $('#tab-list').innerHTML = items.length ? items.map((p, i) => {
      const cls = TINGKAT_CLS[p.tingkat_kerusakan], n = nFas(p);
      return `<button class="seg-card" data-titik="${esc(p.id_kerusakan)}" style="--c:var(--${cls});--cbg:var(--${cls}-bg)">
        <span class="seg-card__rank">${String(i + 1).padStart(2, '0')}</span>
        <span class="seg-card__body">
          <span class="seg-card__id">${esc(p.id_kerusakan)} · ${p.arah === 'Pergi' ? 'BJM → BJB' : 'BJB → BJM'}</span>
          <span class="seg-card__ruas">${esc(p.jenis_kerusakan)} · ${esc(p.segmen_km)}</span>
          <span class="seg-card__meta">${esc(p.wilayah)}${n ? ` · ${n} fasilitas ≤ 50 m` : ''}</span>
        </span>
        <span class="seg-card__score seg-card__score--word">${esc(p.tingkat_kerusakan)}</span>
      </button>`;
    }).join('') : '<p class="empty">Tidak ada titik kerusakan yang cocok dengan filter.</p>';
    markSelected();
    window.BRAnim?.list();
  }

  function markSelected() {
    $$('.seg-card').forEach((c) => c.classList.toggle('selected', !!current && c.dataset.titik === current.id_kerusakan));
  }

  // ---------- detail ----------
  function showDetail(kind, p) {
    current = kind === 'titik' ? p : null;
    shownFasilitas = kind === 'fasilitas' ? p.id_fasilitas : null;
    const back = geo.pos ? '<button type="button" class="btn-link near-back" data-near>← Kerusakan di sekitar kamu</button>' : '';
    $('#tab-detail').dataset.view = kind;
    $('#tab-detail').innerHTML = back + { titik: titikHTML, elemen: elemenHTML, fasilitas: fasilitasHTML, alternatif: alternatifHTML }[kind](p);
    switchTab('detail');
    markSelected();
    window.BRAnim?.detail();
    const img = $('#tab-detail .photo');
    if (!img) return;
    img.addEventListener('error', () => { img.src = PLACEHOLDER; makeUnzoomable(img); }, { once: true });
    if (img.getAttribute('src') !== PLACEHOLDER) {
      img.classList.add('zoomable');
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.title = 'Klik untuk memperbesar';
    }
  }

  function makeUnzoomable(img) {
    img.classList.remove('zoomable');
    img.removeAttribute('tabindex');
    img.removeAttribute('role');
    img.removeAttribute('title');
  }

  // ---------- lightbox foto ----------
  // Dipakai panel detail dan popup peta (lewat BRMap.init)
  function openLightbox(src, alt, caption) {
    $('#lightbox-img').src = src;
    $('#lightbox-img').alt = alt;
    $('#lightbox-cap').textContent = caption || '';
    $('#lightbox').showModal();
  }

  function bindLightbox() {
    const box = $('#lightbox');
    $('#lightbox-close').addEventListener('click', () => box.close());
    // dialog memenuhi layar; klik di luar foto (target = dialog itu sendiri) menutup
    box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
    const trigger = (e) => {
      const img = e.target.closest('.photo.zoomable');
      if (!img) return;
      if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
      const caption = [$('#tab-detail .detail-title')?.textContent, $('#tab-detail .photo-cap')?.textContent].filter(Boolean).join(' · ');
      openLightbox(img.currentSrc || img.src, img.alt, caption);
    };
    $('#tab-detail').addEventListener('click', trigger);
    $('#tab-detail').addEventListener('keydown', trigger);
  }

  const rows = (pairs) => `<table class="attr"><tbody>${pairs.filter(Boolean).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>`;
  const goto = (kind, id, label) => `<button class="btn-link" data-goto="${kind}" data-id="${esc(id)}">${label}</button>`;
  const coordRow = (id) => { const [lon, lat] = coordOf[id]; return `<span class="mono">${lat.toFixed(6)}, ${lon.toFixed(6)}</span>`; };

  // Daftar titik kerusakan yang terhubung (≤ 50 m) ke sebuah elemen/fasilitas
  function titikList(links) {
    if (!links?.length) return '<p class="empty">Tidak ada titik kerusakan dalam 50 m.</p>';
    return `<ul class="mini-list">${links.map((h) => {
      const t = byId.titik[h.id_kerusakan];
      return `<li><i class="sw sw--${TINGKAT_CLS[t.tingkat_kerusakan]}"></i>
        ${goto('titik', t.id_kerusakan, `<span class="mono">${esc(t.id_kerusakan)}</span>`)} ${esc(t.jenis_kerusakan)} · ${esc(t.tingkat_kerusakan)} · <span class="mono">${m(h.jarak_m)}</span></li>`;
    }).join('')}</ul>`;
  }

  function titikHTML(p) {
    const fas = fasByTitik[p.id_kerusakan] || [];
    const ml = p.jenis_pred
      ? `${esc(p.jenis_pred)} <span class="mono">${pct(p.jenis_conf)}</span> · ${esc(tingkatLabel(p.tingkat_pred))} <span class="mono">${pct(p.tingkat_conf)}</span>`
      : 'Belum ada';
    return `
      <img class="photo" src="${esc(BRMap.fotoUrl(p))}" width="960" height="360" alt="Foto dokumentasi survei ${esc(p.id_kerusakan)}">
      <p class="photo-cap">${p.foto ? `Dokumentasi survei · ${esc(p.waktu_survei)}` : 'Foto dokumentasi belum tersedia'}</p>
      <div class="detail-head"><span class="badge badge--${TINGKAT_CLS[p.tingkat_kerusakan]}">Rusak ${esc(p.tingkat_kerusakan)}</span></div>
      <h3 class="detail-title">${esc(p.jenis_kerusakan)} · ${esc(p.segmen_km)}</h3>
      ${rows([
        ['ID Kerusakan', `<span class="mono">${esc(p.id_kerusakan)}</span>`],
        ['Arah Lintasan', arahLabel(p.arah)],
        ['Wilayah', esc(p.wilayah)],
        ['Alamat', esc(p.alamat)],
        ['Jenis Kerusakan', `${esc(p.jenis_kerusakan)} <span class="mono">(label manual)</span>`],
        ['Prediksi Model', ml],
        ['Kesesuaian Model', `Jenis ${esc(p.ml_sesuai_jenis)} · Tingkat ${esc(p.ml_sesuai_tingkat)}`],
        ['Peluang Parah (model)', `<span class="mono">${pct(p.p_parah)}</span>`],
        ['Elemen Terdekat', p.id_elemen_terdekat
          ? `${goto('elemen', p.id_elemen_terdekat, esc(p.jenis_elemen_terdekat))} <span class="mono">${m(p.jarak_elemen_m)}</span>`
          : 'Tidak ada'],
        ['Elemen ≤ 50 m', esc(p.elemen_50m || 'Tidak ada')],
        ['Fasilitas ≤ 50 m', fas.length
          ? fas.map((h) => `${goto('fasilitas', h.id_fasilitas, esc(byId.fasilitas[h.id_fasilitas]?.nama || h.id_fasilitas))} <span class="mono">${m(h.jarak_m)}</span>`).join('<br>')
          : 'Tidak ada'],
        ['Koordinat (lat, lon)', coordRow(p.id_kerusakan)],
        ['Waktu Survei', `<span class="mono">${esc(p.waktu_survei)}</span>`],
        p.catatan && ['Catatan', esc(p.catatan)],
      ])}`;
  }

  function elemenHTML(p) {
    return `
      <div class="detail-head"><span class="badge badge--alt">${esc(p.jenis_label)}</span></div>
      <h3 class="detail-title">${esc(p.nama || p.jenis_label)}</h3>
      ${rows([
        ['ID Elemen', `<span class="mono">${esc(p.id_elemen)}</span>`],
        ['Jenis', esc(p.jenis_label)],
        p.kelas && ['Kelas Jalan', esc(p.kelas)],
        ['Wilayah', esc(p.wilayah)],
        ['Kerusakan ≤ 50 m', `<span class="mono">${esc(p.n_kerusakan_50m)}</span> titik (pergi ${esc(p.n_pergi)}, pulang ${esc(p.n_pulang)})`],
        ['Sumber', `<span class="mono">${esc(p.sumber)}</span>`],
        ['Koordinat (lat, lon)', `<span class="mono">${esc(p.lat)}, ${esc(p.lon)}</span>`],
      ])}
      <p class="panel__title" style="margin-top:14px">Titik Kerusakan ≤ 50 m (${(titikByElemen[p.id_elemen] || []).length})</p>
      ${titikList(titikByElemen[p.id_elemen])}`;
  }

  function fasilitasHTML(p) {
    const dekat = p.jml_rusak_50m > 0;
    const maps = /^https:\/\//.test(p.link_maps || '') ? `<a href="${esc(p.link_maps)}" target="_blank" rel="noopener">Buka di Google Maps</a>` : null;
    return `
      <div class="detail-head"><span class="badge badge--${p.jml_berat_50m ? 'berat' : dekat ? 'sedang' : 'ringan'}">${esc(p.status_50m)}</span></div>
      <h3 class="detail-title">${esc(p.nama)}</h3>
      ${rows([
        ['ID Fasilitas', `<span class="mono">${esc(p.id_fasilitas)}</span>`],
        ['Kategori', esc(p.kategori)],
        ['Kelompok Bangunan', esc(p.kelompok_bangunan)],
        ['Sisi Jalan', arahLabel(p.arah)],
        ['Wilayah', esc(p.wilayah)],
        ['Alamat', esc(p.alamat)],
        ['Kerusakan ≤ 50 m', `<span class="mono">${esc(p.jml_rusak_50m)}</span> titik (berat ${esc(p.jml_berat_50m)}, sedang ${esc(p.jml_sedang)}, ringan ${esc(p.jml_ringan)})`],
        ['Di Sisi yang Sama', `<span class="mono">${esc(p.jml_rusak_sama_arah)}</span> titik`],
        ['Kerusakan Terdekat', p.id_rusak_terdekat
          ? `${goto('titik', p.id_rusak_terdekat, `<span class="mono">${esc(p.id_rusak_terdekat)}</span>`)} <span class="mono">${m(p.jarak_terdekat_m)}</span>`
          : 'Tidak ada'],
        p.jarak_berat_terdekat_m != null && ['Kerusakan Berat Terdekat', `<span class="mono">${m(p.jarak_berat_terdekat_m)}</span>`],
        maps && ['Lokasi', maps],
        p.catatan && ['Catatan', esc(p.catatan)],
      ])}
      <p class="panel__title" style="margin-top:14px">Titik Kerusakan ≤ 50 m (${(titikByFas[p.id_fasilitas] || []).length})</p>
      ${titikList(titikByFas[p.id_fasilitas])}`;
  }

  // Rute pengganti bila satu ruas Jl. A. Yani ditutup (id_tutup = ruas yang ditutup)
  function alternatifHTML(p) {
    const km = (x) => fmtDist(Number(x));
    const jalan = String(p.nama_jalan || '').split(';').map((s) => s.trim()).filter((s) => s && !/^\(tanpa nama/.test(s));
    return `
      <div class="detail-head"><span class="badge badge--alt">Jalan Alternatif</span></div>
      <h3 class="detail-title">Rute pengganti ${esc(p.id_tutup)}</h3>
      ${rows([
        ['Ruas Ditutup', `<span class="mono">${esc(p.id_tutup)}</span>`],
        ['Arah', arahLabel(p.arah)],
        ['Panjang Ruas Asli', `<span class="mono">${km(p.panjang_asli_m)}</span>`],
        ['Panjang Rute Alternatif', `<span class="mono">${km(p.panjang_alt_m)}</span>`],
        ['Tambahan Jarak', `<span class="mono">+${km(p.tambahan_m)}</span> (${Math.round(p.tambahan_persen).toLocaleString('id-ID')}% lebih jauh)`],
        ['Jarak Pendekatan', `<span class="mono">${km(p.pendekatan_m)}</span> sebelum dan sesudah ruas`],
        ['Melewati', jalan.length ? [...new Set(jalan)].map(esc).join(', ') : 'Jalan tanpa nama'],
      ])}`;
  }


  // Selecting from the list or a link: focus on the map, then open the detail.
  // A titik hidden by a filter resets the filters first; elemen/fasilitas turn their layer on.
  // reveal: pilihan datang dari daftar, panel detail, atau hero. Di tata letak bertumpuk (tablet/ponsel) peta ada
  // di atas daftar dan sering sudah di luar layar, jadi halaman digulir ke peta dan popup titik dibuka di sana.
  function select(kind, id, { reveal = false } = {}) {
    const p = byId[kind][id];
    if (!p) return;
    const stacked = reveal && getComputedStyle($('.panel--side')).position !== 'absolute';
    if (stacked) {
      $('.map-wrap').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }
    const opt = { popup: stacked && !is3d };
    if (kind === 'titik') {
      if (!BRMap.focus('titik', id, opt)) { resetFilters(); BRMap.focus('titik', id, opt); }
    } else {
      setLayer(kind, true);
      BRMap.focus(kind, id);
    }
    if (is3d) {
      if (kind === 'fasilitas') BRMap3D.focus(id);
      else if (kind === 'titik') BRMap3D.showTitik(id, { notify: false });   // popup yang sama seperti di peta 2D
      else BRMap3D.flyTo([p.lon, p.lat]);
    }
    showDetail(kind, p);
  }

  function switchTab(name) {
    $$('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
    $('#tab-list').hidden = name !== 'list';
    $('#tab-detail').hidden = name !== 'detail';
  }

  function setPill(b, on) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }

  function resetFilters() {
    Object.assign(state, { arah: '', tingkat: '', wilayah: '', q: '' });
    $$('.filter-group[data-filter] .pill').forEach((b) => setPill(b, b.dataset.value === ''));
    $$('.filter-select').forEach((s) => { s.value = ''; });
    $('#f-wilayah').value = '';
    $('#f-search').value = '';
    apply();
  }

  // Checkbox layer: sub-layer (data-parent) ikut menyalakan induknya; induk dimatikan, sub-layernya ikut mati
  function setLayer(name, on) {
    const cb = $(`[data-layer="${name}"]`);
    if (cb) cb.checked = on;
    BRMap.toggle(name, on);
    if (on && LAZY[name]) loadLazy(name, cb);
    if (on && cb?.dataset.parent) setLayer(cb.dataset.parent, true);
    if (!on) $$(`[data-parent="${name}"]`).forEach((sub) => { sub.checked = false; BRMap.toggle(sub.dataset.layer, false); });
    // Tampilan 3D hanya ditawarkan selama layer fasilitas publik menyala
    if (name === 'fasilitas') { $('#btn-3d').hidden = !on; if (!on && is3d) exit3d(); }
  }

  // Layer sudah ada di peta (kosong); datanya diisi begitu unduhan selesai. Kalau gagal, checkbox dikembalikan.
  function loadLazy(name, cb) {
    lazyLoad[name] ||= getLazy(name)
      .then((fc) => { BRMap.addLayerData(name, fc); cb?.removeAttribute('title'); })
      .catch((err) => {
        delete lazyLoad[name];                        // boleh dicoba lagi
        console.error('Gagal memuat layer', err);
        if (cb) { cb.checked = false; cb.title = 'Gagal dimuat, centang lagi untuk mencoba ulang'; }
        BRMap.toggle(name, false);
      });
  }

  // ---------- lokasi saya ----------
  // watchPosition terus memperbarui posisi (berguna saat berjalan/berkendara); tombol yang sama mematikannya
  function toggleLocate() {
    if (geo.watch !== null) { stopLocate(); return; }
    hideLocateHint();
    if (!window.isSecureContext || !navigator.geolocation) {
      geoMessage('Fitur lokasi butuh koneksi HTTPS dan browser yang mendukung geolokasi.');
      return;
    }
    BRMap.setLocateState('loading');
    let first = true;
    geo.watch = navigator.geolocation.watchPosition((p) => {
      const pos = [p.coords.longitude, p.coords.latitude];
      const moved = !geo.pos || distance(pos, geo.pos) > 15;
      geo.pos = pos;
      geo.acc = Math.round(p.coords.accuracy);
      BRMap.setLocateState('on');
      // Pengguna yang jauh dari koridor (misalnya di kota lain) tidak dibawa keluar dari peta A. Yani
      const dekat = first && D.titik.features.some((f) => distance(pos, f.geometry.coordinates) < 20000);
      BRMap.showMe(pos, geo.acc, geo.radius, { fit: dekat, pad: padding3d() });
      if (first) { first = false; showNearby(); }
      else if (moved && nearbyShown()) showNearby({ quiet: true });
    }, (err) => {
      stopLocate();
      geoMessage({
        1: 'Izin lokasi ditolak. Izinkan akses lokasi untuk situs ini lewat ikon gembok di samping alamat web, lalu tekan tombol lokasi lagi.',
        2: 'Lokasi tidak bisa ditentukan. Pastikan GPS atau layanan lokasi di perangkatmu menyala.',
        3: 'Mencari lokasi terlalu lama. Coba lagi, sebaiknya di tempat terbuka.',
      }[err.code] || 'Lokasi tidak bisa ditentukan.');
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }

  const startLocate = () => { if (geo.watch === null) toggleLocate(); else if (geo.pos) showNearby(); };

  // Ajakan memakai lokasi: muncul sekali saat peta pertama terlihat. Browser baru menampilkan permintaan
  // izinnya setelah pengguna menekan "Izinkan lokasi", jadi pengguna tahu dulu untuk apa lokasinya dipakai.
  function setupLocateHint() {
    const hint = $('#locate-hint');
    let skip = false;
    try { skip = sessionStorage.getItem('br-locate-hint') === 'off'; } catch {}
    if (skip || !navigator.geolocation || !window.isSecureContext) return;
    const show = async () => {
      if (geo.watch !== null) return;
      try { if ((await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'denied') return; } catch {}
      hint.hidden = false;
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(show, 800); }
    }, { threshold: 0.35 });
    io.observe($('.workspace'));
    hint.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hint]');
      if (!b) return;
      hideLocateHint();
      if (b.dataset.hint === 'allow') startLocate();
    });
  }
  function hideLocateHint() {
    $('#locate-hint').hidden = true;
    try { sessionStorage.setItem('br-locate-hint', 'off'); } catch {}
  }

  function stopLocate() {
    if (geo.watch !== null) navigator.geolocation.clearWatch(geo.watch);
    geo.watch = null;
    geo.pos = null;
    BRMap.clearMe();
    BRMap.setLocateState('off');
    if (nearbyShown()) switchTab('list');
  }

  function geoMessage(text) {
    $('#tab-detail').dataset.view = 'pesan';
    $('#tab-detail').innerHTML = `<h3 class="detail-title">Lokasi saya</h3><p class="empty" role="alert">${esc(text)}</p>`;
    switchTab('detail');
  }

  // Jarak dalam meter; proyeksi datar cukup teliti untuk jarak beberapa kilometer
  function distance([lon1, lat1], [lon2, lat2]) {
    const kx = 111320 * Math.cos((lat1 * Math.PI) / 180);
    return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 110540);
  }
  const fmtDist = (d) => (d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`);
  const nearbyShown = () => !$('#tab-detail').hidden && $('#tab-detail').dataset.view === 'sekitar';

  function showNearby({ quiet = false } = {}) {
    if (!geo.pos) return;
    current = null;
    shownFasilitas = null;
    $('#tab-detail').dataset.view = 'sekitar';
    $('#tab-detail').innerHTML = nearbyHTML();
    switchTab('detail');
    markSelected();
    if (!quiet) window.BRAnim?.detail();
  }

  function nearbyHTML() {
    const all = filtered.map((f) => ({ p: f.properties, d: distance(geo.pos, f.geometry.coordinates) })).sort((a, b) => a.d - b.d);
    const near = all.filter((x) => x.d <= geo.radius);
    const cnt = { Berat: 0, Sedang: 0, Ringan: 0 };
    near.forEach((x) => { cnt[x.p.tingkat_kerusakan]++; });
    const pills = [200, 500, 1000].map((r) => `<button type="button" class="pill${r === geo.radius ? ' active' : ''}" data-radius="${r}" aria-pressed="${r === geo.radius}">${fmtDist(r)}</button>`).join('');
    const item = ({ p, d }) => `<li><i class="sw sw--${TINGKAT_CLS[p.tingkat_kerusakan]}"></i>
      ${goto('titik', p.id_kerusakan, `<span class="mono">${esc(p.id_kerusakan)}</span>`)} ${esc(p.jenis_kerusakan)} · ${esc(p.tingkat_kerusakan)}
      <span class="near-dist mono">${fmtDist(d)}</span></li>`;
    const LIMIT = 30;
    let body;
    if (near.length) {
      body = `<p class="near-sum"><b>${near.length}</b> titik rusak dalam ${fmtDist(geo.radius)}: berat ${cnt.Berat}, sedang ${cnt.Sedang}, ringan ${cnt.Ringan}</p>
        <ul class="mini-list near-list">${near.slice(0, LIMIT).map(item).join('')}</ul>
        ${near.length > LIMIT ? `<p class="near-meta">dan ${near.length - LIMIT} titik lain yang lebih jauh. Perkecil radius untuk melihat yang terdekat.</p>` : ''}`;
    } else if (all.length) {
      const far = all[0].d > 2000 ? `<p class="near-meta">Kamu sekitar ${fmtDist(all[0].d)} dari titik kerusakan terdekat di koridor Jl. A. Yani.</p>` : '';
      body = `<p class="empty">Tidak ada titik kerusakan dalam ${fmtDist(geo.radius)}.</p>${far}
        <ul class="mini-list near-list">${item(all[0])}</ul>`;
    } else {
      body = '<p class="empty">Tidak ada titik kerusakan yang cocok dengan filter.</p>';
    }
    const filterOn = Object.values(state).some(Boolean);
    return `
      <div class="detail-head"><span class="badge badge--alt">Lokasi kamu</span></div>
      <h3 class="detail-title">Kerusakan di sekitar kamu</h3>
      <p class="near-meta">Akurasi GPS ±${fmtDist(geo.acc)}. Lokasimu hanya dipakai di browser ini dan tidak dikirim ke server.</p>
      <div class="near-radius" role="group" aria-label="Radius pencarian">${pills}</div>
      ${body}
      ${filterOn ? '<p class="near-meta">Daftar ini mengikuti filter yang sedang aktif.</p>' : ''}`;
  }

  // ---------- tampilan 3D fasilitas ----------
  async function enter3d() {
    const btn = $('#btn-3d'), box = $('#map3d'), loading = $('#map-loading');
    is3d = true;
    btn.setAttribute('aria-pressed', 'true');
    $('.workspace').classList.add('is-3d');
    box.hidden = false;
    loading.textContent = 'Memuat peta 3D...';
    loading.hidden = false;
    try {
      const p = await BRMap3D.open({ ...BRMap.view(), focusId: shownFasilitas });
      if (!is3d) return;                              // sudah ditutup lagi sebelum selesai dimuat
      showDetail('fasilitas', p);
    } catch (err) {
      exit3d();
      const e = $('#map-error');
      e.hidden = false;
      e.innerHTML = `<div><h3>Peta 3D gagal dimuat</h3><p>${esc(err.message)}</p><p>Periksa koneksi internet, lalu coba lagi.</p>
        <button type="button" class="reset-btn" id="map-error-close">Tutup</button></div>`;
      $('#map-error-close').addEventListener('click', () => { e.hidden = true; });
    } finally {
      loading.hidden = true;
    }
  }

  function exit3d() {
    if (!is3d) return;
    is3d = false;
    $('#btn-3d').setAttribute('aria-pressed', 'false');
    $('.workspace').classList.remove('is-3d');
    $('#map3d').hidden = true;
    try { const v = BRMap3D.view(); BRMap.setView(v.center, v.zoom + 1); } catch { /* peta 3D belum sempat dibuat */ }
    $('#btn-3d').focus();
  }

  // Panel di atas peta menutupi sebagian kanvas; fokus peta 3D dan lingkaran "lokasi saya" digeser ke area yang terlihat
  function padding3d() {
    const pad = { top: 60, bottom: 40, left: 40, right: 40 };
    const side = $('.panel--side'), layers = $('.panel--layers');
    if (getComputedStyle(side).position === 'absolute') pad.right = side.offsetWidth + 32;
    if (getComputedStyle(layers).position === 'absolute') pad.left = layers.offsetWidth + 32;
    return pad;
  }

  // ---------- events ----------
  function bindUI() {
    // Pill (desktop) dan dropdown (ponsel) mengendalikan filter yang sama; keduanya selalu disamakan
    $$('.filter-group[data-filter]').forEach((g) => {
      const sel = g.querySelector('.filter-select');
      const set = (value) => {
        g.querySelectorAll('.pill').forEach((x) => setPill(x, x.dataset.value === value));
        if (sel) sel.value = value;
        state[g.dataset.filter] = value;
        apply();
      };
      g.addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) set(b.dataset.value); });
      sel?.addEventListener('change', () => set(sel.value));
    });
    $('#f-wilayah').addEventListener('change', (e) => { state.wilayah = e.target.value; apply(); });
    $('#filter-reset').addEventListener('click', resetFilters);
    $('#hero-locate').addEventListener('click', () => {
      $('#peta').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      startLocate();
    });
    setupLocateHint();
    let t;
    $('#f-search').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); apply(); }, 200);
    });

    $$('[data-layer]').forEach((cb) => cb.addEventListener('change', () => setLayer(cb.dataset.layer, cb.checked)));
    // Ponsel: panel lapisan tampil sebagai lembar dari bawah layar (CSS), dibuka lewat tombol "Lapisan" di peta.
    // Lembar tetap terbuka saat lapisan diganti supaya beberapa lapisan bisa diatur sekaligus.
    const ws = $('.workspace'), fab = $('#layers-fab');
    const setSheet = (open, { focus = true } = {}) => {
      ws.classList.toggle('layers-open', open);
      fab.setAttribute('aria-expanded', open);
      $('#sheet-backdrop').hidden = !open;
      if (focus) (open ? $('#layers-close') : fab).focus({ preventScroll: true });
    };
    fab.addEventListener('click', () => setSheet(!ws.classList.contains('layers-open')));
    $('#layers-close').addEventListener('click', () => setSheet(false));
    $('#sheet-backdrop').addEventListener('click', () => setSheet(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ws.classList.contains('layers-open')) setSheet(false); });
    $('#btn-3d').addEventListener('click', () => { if (ws.classList.contains('layers-open')) setSheet(false, { focus: false }); });
    $('#btn-3d').addEventListener('click', () => (is3d ? exit3d() : enter3d()));
    $$('input[name="basemap"]').forEach((r) => r.addEventListener('change', () => BRMap.setBasemap(r.value)));

    $('#tab-list').addEventListener('click', (e) => {
      const c = e.target.closest('.seg-card');
      if (c) select('titik', c.dataset.titik, { reveal: true });
    });
    // Klik titik di peta mini atau kartu fasilitas di hero: gulir ke peta utama lalu buka detailnya
    $('.hero__stage').addEventListener('click', (e) => {
      const el = e.target.closest('[data-titik], [data-fasilitas]');
      if (!el) return;
      $('#peta').scrollIntoView();
      if (el.dataset.titik) select('titik', el.dataset.titik, { reveal: true });
      else select('fasilitas', el.dataset.fasilitas, { reveal: true });
    });
    $('#tab-detail').addEventListener('click', (e) => {
      const el = e.target.closest('[data-goto]');
      if (el) { select(el.dataset.goto, el.dataset.id, { reveal: true }); return; }
      if (e.target.closest('[data-near]')) { showNearby(); return; }
      const r = e.target.closest('[data-radius]');
      if (r && geo.pos) {
        geo.radius = Number(r.dataset.radius);
        BRMap.showMe(geo.pos, geo.acc, geo.radius, { fit: true, pad: padding3d() });
        showNearby({ quiet: true });
      }
    });
  }

  // Tab tidak bergantung pada data, jadi dipasang sebelum fetch dan tetap berfungsi pada keadaan error
  function bindTabs() {
    $$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));
    // Pola tab WAI-ARIA: panah kiri/kanan, Home, End memindah tab sekaligus fokusnya
    $('.tabs').addEventListener('keydown', (e) => {
      const tabs = [...$$('.tab')], i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      switchTab(tabs[to].dataset.tab);
      tabs[to].focus();
    });
  }

  document.addEventListener('DOMContentLoaded', () => { bindTabs(); bindLightbox(); load(); });
})();
