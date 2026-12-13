/* BrokenRoad: map3d.js
 * Tampilan 3D fasilitas publik. MapLibre GL menggambar peta yang bisa dimiringkan dan diputar,
 * three.js menggambar satu model bangunan per fasilitas sesuai kelompok_bangunan (kolom kelompok_bangunan di Fasilitas_Publik.geojson),
 * ditambah model lampu lalu lintas dari Elemen_Jaringan dan zona 50 m fasilitas serta lampu lalu lintas.
 * Model dibuat dari bentuk dasar (balok, silinder, kubah), jadi tidak ada file model terpisah.
 * Kedua library baru diunduh saat tampilan 3D pertama kali dibuka.
 * Exposes window.BRMap3D untuk app.js.
 */
(function () {
  // Beberapa CDN dicoba berurutan: jaringan tertentu kadang tidak bisa menjangkau salah satunya (mis. jsDelivr)
  const MAPLIBRE = ['https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl', 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl'];
  const THREE_JS = ['https://unpkg.com/three@0.169.0/build/three.module.min.js',
    'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.min.js',
    'https://esm.sh/three@0.169.0/build/three.module.min.js'];
  const STYLE = 'https://tiles.openfreemap.org/styles/dark';   // vektor OSM, tanpa API key
  const TINGKAT = { Berat: '#DC2626', Sedang: '#EA580C', Ringan: '#CA8A04' };
  const FOCUS_ZOOM = 18.2;
  const esc = (v) => String(v ?? '–').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let THREE, maplibregl, map, ready, opts, data;
  let scene, camera, renderer, sceneTransform, raycaster, winTex;
  let selRing, hoverRing, pin, tip;
  let selectedId = null, hoverId = null;
  const items = [];               // satu per fasilitas: { p, kelompok, lngLat, group, radius, top, bearing }
  const byId = {};
  const nextOf = {};              // kelompok → indeks fasilitas berikutnya saat tombol legenda diklik
  let titik = [];
  const titikById = {};
  let popup = null;               // popup titik kerusakan (isi sama dengan popup di peta 2D)
  const lamps = [];               // lampu lalu lintas dari Elemen_Jaringan: { p, lngLat, group }
  let lampGroup = null;
  const ZONA_LAYERS = ['br-zona-fas-fill', 'br-zona-fas-line', 'br-zona-lampu-fill', 'br-zona-lampu-line'];
  const EMPTY = { type: 'FeatureCollection', features: [] };

  // ---------- library ----------
  const loadScript = (src) => new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); fail(new Error(`Gagal memuat ${src}`)); };
    document.head.append(s);
  });
  // Coba tiap sumber sampai ada yang berhasil; kalau semua gagal, laporkan galat terakhir
  async function firstOk(urls, load) {
    let last;
    for (const u of urls) {
      try { return await load(u); } catch (err) { last = err; }
    }
    throw last;
  }
  async function loadLibs() {
    const [base, three] = await Promise.all([
      firstOk(MAPLIBRE, async (b) => { await loadScript(`${b}.js`); return b; }),
      firstOk(THREE_JS, (u) => import(u)),
    ]);
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = `${base}.css`;   // CSS dari CDN yang sama dengan JS-nya
    document.head.append(css);
    THREE = three;
    maplibregl = window.maplibregl;
  }

  // ---------- bentuk dasar (satuan meter, alas di y = 0, depan bangunan menghadap +z) ----------
  const mats = {};
  function mat(color, { tex = false, opacity = 1 } = {}) {
    const key = `${color}|${tex}|${opacity}`;
    return (mats[key] ||= new THREE.MeshLambertMaterial({ color, map: tex ? (winTex ||= windowTexture()) : null, transparent: opacity < 1, opacity }));
  }
  // Pola jendela: satu sel = 3,5 m lebar × 3,5 m tinggi (satu lantai)
  function windowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#2B3A4F'; g.fillRect(12, 16, 40, 30);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function box(w, h, d, color, { x = 0, y = 0, z = 0, tex = false, opacity = 1 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    let m = mat(color, { opacity });
    if (tex) {
      // UV dikali ukuran sisi agar jendela berukuran tetap, tidak melar mengikuti lebar gedung
      const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, (uv.getX(i) * dims[f][0]) / 3.5, (uv.getY(i) * dims[f][1]) / 3.5); }
      const w1 = mat(color, { tex: true });
      m = [w1, w1, m, m, w1, w1];            // jendela di empat sisi, atap dan alas polos
    }
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y + h / 2, z);
    return mesh;
  }
  function cyl(rt, rb, h, color, { x = 0, y = 0, z = 0, seg = 16 } = {}) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
    mesh.position.set(x, y + h / 2, z);
    return mesh;
  }
  function dome(r, color, { x = 0, y = 0, z = 0 } = {}) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(color));
    mesh.position.set(x, y, z);
    return mesh;
  }
  function hipRoof(w, d, h, color, { x = 0, y = 0, z = 0 } = {}) {   // atap limas
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
    g.rotateY(Math.PI / 4);
    const mesh = new THREE.Mesh(g, mat(color));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y + h / 2, z);
    return mesh;
  }
  function gableRoof(w, d, h, color, { x = 0, y = 0, z = 0 } = {}) { // atap pelana, bubungan sejajar jalan
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    g.translate(0, 0, -w / 2);
    g.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(g, mat(color));
    mesh.position.set(x, y, z);
    return mesh;
  }
  function tree(x, z, k = 1) {
    const g = new THREE.Group();
    g.add(cyl(0.3 * k, 0.4 * k, 3 * k, '#78350F', { x, z, seg: 6 }));
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6 * k, 0), mat('#15803D'));
    crown.position.set(x, 4.6 * k, z);
    g.add(crown);
    return g;
  }
  function flagpole(x, z, h = 14) {
    const g = new THREE.Group();
    g.add(cyl(0.15, 0.15, h, '#E5E7EB', { x, z, seg: 6 }));
    g.add(box(3, 1, 0.08, '#DC2626', { x: x + 1.6, y: h - 1.1, z }));
    g.add(box(3, 1, 0.08, '#F8FAFC', { x: x + 1.6, y: h - 2.1, z }));
    return g;
  }
  const add = (g, ...parts) => { parts.forEach((p) => g.add(p)); return g; };
  // Lampu lalu lintas: tiang di tepi jalan, lengan menjulur ke arah jalan (+z), kotak lampu merah-kuning-hijau.
  // Diperbesar 1,6× saat dipasang supaya tetap terlihat di antara gedung saat peta diperkecil.
  function trafficLight() {
    const g = new THREE.Group(), lamp = (color, y) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 16), new THREE.MeshBasicMaterial({ color }));
      m.rotation.x = Math.PI / 2;
      m.position.set(0, y, 6.05);
      return m;
    };
    add(g, cyl(0.28, 0.34, 9, '#64748B', { seg: 10 }),
      box(0.3, 0.3, 6, '#64748B', { y: 8.4, z: 3 }),
      box(1.3, 3.2, 0.9, '#0F172A', { y: 4.9, z: 5.6 }),
      lamp('#EF4444', 7.4), lamp('#F59E0B', 6.5), lamp('#22C55E', 5.6));
    return g;
  }

  // ---------- model per kelompok_bangunan. build(p) → [group, lebar (sejajar jalan), dalam] ----------
  const BRAND = [[/mandiri/i, '#FBBF24'], [/bni/i, '#F97316'], [/syariah/i, '#0D9488'], [/indonesia$/i, '#1E3A8A'], [/bca/i, '#1D4ED8'], [/bri/i, '#2563EB']];
  const MODELS = {
    Masjid(p) {
      const g = new THREE.Group();
      const small = /musholla/i.test(p.nama), k = small ? 0.7 : /raya|besar/i.test(p.nama) ? 1.4 : 1;
      add(g, box(20 * k, 7 * k, 20 * k, '#EFE6D2', { tex: true }),
        cyl(5 * k, 5 * k, 2 * k, '#F8FAFC', { y: 7 * k }),
        dome(5.5 * k, '#15803D', { y: 9 * k }),
        cyl(0.2, 0.2, 2.5 * k, '#D4A017', { y: 14.3 * k, seg: 6 }));
      if (!small) {
        add(g, cyl(1.1 * k, 1.3 * k, 24 * k, '#F8FAFC', { x: -12.5 * k, z: 8 * k }),
          cyl(1.9 * k, 1.9 * k, 0.6 * k, '#F8FAFC', { x: -12.5 * k, y: 18 * k, z: 8 * k }));
        const top = new THREE.Mesh(new THREE.ConeGeometry(1.5 * k, 4 * k, 12), mat('#15803D'));
        top.position.set(-12.5 * k, 26 * k, 8 * k);
        g.add(top);
      }
      return [g, (small ? 20 : 27) * k, 20 * k];
    },
    Klenteng() {
      const g = add(new THREE.Group(),
        box(14, 5, 10, '#B91C1C'), hipRoof(18, 14, 2.6, '#7F1D1D', { y: 5 }),
        box(8, 2.6, 6, '#B91C1C', { y: 7.2 }), hipRoof(11, 9, 2.4, '#7F1D1D', { y: 9.8 }),
        cyl(0.5, 0.5, 1, '#D4A017', { y: 12.1, seg: 8 }));
      return [g, 18, 14];
    },
    Bank(p) {
      const sign = (BRAND.find(([rx]) => rx.test(p.nama)) || [0, '#0EA5E9'])[1];
      const g = add(new THREE.Group(),
        box(16, 12, 14, '#CBD5E1', { tex: true }),
        box(11, 8, 0.4, '#1E3A8A', { y: 1, z: 7.1 }),
        box(10, 0.5, 4, '#F8FAFC', { y: 4, z: 9 }),
        cyl(0.25, 0.25, 4, '#E2E8F0', { x: -4.5, z: 10.6, seg: 8 }), cyl(0.25, 0.25, 4, '#E2E8F0', { x: 4.5, z: 10.6, seg: 8 }),
        box(10, 1.6, 0.4, sign, { y: 12.2, z: 6.6 }));
      return [g, 16, 18];
    },
    'Kantor Pemerintah'(p) {
      const roof = /pos/i.test(p.nama) ? '#EA580C' : '#9A3412';
      const g = add(new THREE.Group(),
        box(28, 8, 14, '#F8FAFC', { tex: true }), hipRoof(31, 17, 4.5, roof, { y: 8 }),
        box(11, 0.8, 4, '#F8FAFC', { y: 7.2, z: 9 }));
      [-4.5, -1.5, 1.5, 4.5].forEach((x) => g.add(cyl(0.45, 0.45, 7.2, '#F8FAFC', { x, z: 10.5, seg: 10 })));
      return [g, 31, 19];
    },
    'Polisi dan Militer'(p) {
      const korem = /korem/i.test(p.nama), accent = korem ? '#4D7C0F' : '#1E3A8A', k = korem ? 1.3 : 1;
      const g = add(new THREE.Group(),
        box(22 * k, 9, 13 * k, '#CBD5E1', { tex: true }),
        box(22.6 * k, 0.8, 13.6 * k, accent, { y: 9 }),
        box(6, 3.5, 3, accent, { z: 6.5 * k + 1.5 }),
        flagpole(8 * k, 6.5 * k + 6));
      return [g, 22 * k, 13 * k + 7];
    },
    Utilitas(p) {
      const g = add(new THREE.Group(), box(16, 7, 12, '#E2E8F0', { tex: true }), box(16.4, 0.6, 12.4, '#0F766E', { y: 7 }));
      if (/air/i.test(p.nama)) {                     // PDAM: menara air
        add(g, cyl(0.7, 0.9, 15, '#64748B', { x: 12, z: -2, seg: 8 }), cyl(3.2, 3.2, 4.5, '#0EA5E9', { x: 12, y: 15, z: -2 }));
      } else {                                       // PLN: tiang transmisi
        add(g, cyl(0.25, 1.8, 22, '#94A3B8', { x: 12, z: -2, seg: 4 }),
          box(7, 0.4, 0.4, '#94A3B8', { x: 12, y: 17, z: -2 }), box(5, 0.4, 0.4, '#94A3B8', { x: 12, y: 20, z: -2 }));
      }
      return [g, 27, 14];
    },
    Minimarket(p) {
      const k = /hero/i.test(p.nama) ? 1.6 : 1;
      const sign = /indomaret/i.test(p.nama) ? '#FACC15' : /alfamart/i.test(p.nama) ? '#DC2626' : '#16A34A';
      const g = add(new THREE.Group(),
        box(14 * k, 5, 12 * k, '#F8FAFC'),
        box(14.2 * k, 1.3, 0.4, sign, { y: 3.6, z: 6 * k + 0.1 }),
        box(14.2 * k, 0.35, 0.42, '#1D4ED8', { y: 3.3, z: 6 * k + 0.1 }),
        box(10 * k, 2.8, 0.2, '#60A5FA', { y: 0.3, z: 6 * k + 0.05 }));
      return [g, 14 * k, 12 * k];
    },
    Hotel(p) {
      const h = /royal|international|galaxy/i.test(p.nama) ? 44 : /zuri|fave/i.test(p.nama) ? 26 : 34;
      const g = add(new THREE.Group(),
        box(24, 6, 20, '#94A3B8', { tex: true }),
        box(16, h, 13, '#CBD5E1', { y: 6, z: -2, tex: true }),
        box(9, 2.2, 7, '#1E293B', { y: 6 + h, z: -2 }),
        box(12, 0.5, 4, '#F8FAFC', { y: 4, z: 12 }));
      return [g, 24, 24];
    },
    Mall() {
      const g = add(new THREE.Group(),
        box(64, 16, 40, '#E5E7EB', { tex: true }),
        box(20, 14, 3, '#38BDF8', { z: 21.5, opacity: 0.85 }),
        box(26, 3, 1, '#F59E0B', { y: 16, z: 19.6 }));
      return [g, 64, 43];
    },
    Pasar() {
      const g = add(new THREE.Group(),
        box(40, 3.5, 20, '#D6D3D1'),
        gableRoof(42, 22, 5, '#78716C', { y: 3.5 }));
      return [g, 42, 22];
    },
    'Toko dan Ruko'(p) {
      const g = new THREE.Group();
      if (/yamaha|suzuki/i.test(p.nama)) {           // dealer: ruang pamer berkaca
        add(g, box(20, 7, 14, '#E2E8F0'), box(18, 5, 0.3, '#60A5FA', { z: 7.1, opacity: 0.85 }),
          box(20.2, 1.6, 0.4, /yamaha/i.test(p.nama) ? '#1D4ED8' : '#DC2626', { y: 5.6, z: 7.2 }));
        return [g, 20, 14];
      }
      ['#FDE68A', '#E5E7EB', '#BFDBFE'].forEach((c, i) => add(g,
        box(5.6, 10, 12, c, { x: (i - 1) * 5.8, tex: true }),
        box(5.4, 0.3, 1.8, '#F59E0B', { x: (i - 1) * 5.8, y: 3.4, z: 6.9 })));
      return [g, 17.4, 14];
    },
    SPBU() {
      const g = add(new THREE.Group(),
        box(22, 0.9, 12, '#F8FAFC', { y: 5.6 }),
        box(22.2, 0.5, 12.2, '#DC2626', { y: 5.3 }),
        box(10, 4, 6, '#E5E7EB', { z: -10 }),
        cyl(0.3, 0.3, 9, '#94A3B8', { x: 13, z: 6, seg: 8 }),
        box(3, 3.2, 0.4, '#DC2626', { x: 13, y: 9, z: 6 }));
      [[-7, -3.5], [7, -3.5], [-7, 3.5], [7, 3.5]].forEach(([x, z]) => g.add(cyl(0.35, 0.35, 5.6, '#E2E8F0', { x, z, seg: 8 })));
      [-3.5, 3.5].forEach((x) => g.add(box(1.2, 1.7, 0.8, '#DC2626', { x })));
      return [g, 28, 23];
    },
    Halte() {
      const inner = add(new THREE.Group(),
        cyl(0.12, 0.12, 2.8, '#CBD5E1', { x: -2.6, seg: 6 }), cyl(0.12, 0.12, 2.8, '#CBD5E1', { x: 2.6, seg: 6 }),
        box(6.5, 0.25, 2.6, '#0EA5E9', { y: 2.8 }),
        box(5, 0.45, 0.6, '#94A3B8', { y: 0.45, z: -0.6 }),
        box(6, 1.6, 0.08, '#93C5FD', { y: 0.9, z: -1.1, opacity: 0.5 }));
      inner.scale.setScalar(1.6);                    // halte kecil sekali; dibesarkan agar terlihat
      return [add(new THREE.Group(), inner), 10.4, 4.2];
    },
    Kesehatan(p) {
      const rs = /rs\.|rumah sakit/i.test(p.nama), apotek = /apotek/i.test(p.nama);
      const [w, h, d] = rs ? [30, 14, 16] : apotek ? [10, 5, 10] : [18, 6, 12];
      const cross = rs ? '#DC2626' : '#16A34A', s = rs ? 1 : 0.6;
      const g = add(new THREE.Group(),
        box(w, h, d, '#F8FAFC', { tex: !apotek }),
        box(4 * s, 1.2 * s, 0.3, cross, { y: h - 3 * s, z: d / 2 + 0.15 }),
        box(1.2 * s, 4 * s, 0.3, cross, { y: h - 4.4 * s, z: d / 2 + 0.15 }));
      if (rs) g.add(box(10, 0.5, 4, '#F8FAFC', { y: 4, z: d / 2 + 2 }));
      return [g, w, d + (rs ? 4 : 0)];
    },
    Pendidikan(p) {
      const kampus = /universitas|politeknik/i.test(p.nama), h = kampus ? 10.5 : 7;
      const g = add(new THREE.Group(),
        box(36, h, 12, '#FEF3C7', { tex: true }), hipRoof(38, 14, 3.5, '#B45309', { y: h }),
        flagpole(0, 12, 12));
      if (kampus) add(g, box(12, h, 22, '#FEF3C7', { x: -12, z: -16, tex: true }), hipRoof(14, 24, 3.5, '#B45309', { x: -12, y: h, z: -16 }));
      return [g, 38, kampus ? 40 : 18];
    },
    'Taman dan Lapangan'(p) {
      const g = new THREE.Group();
      if (/lapangan/i.test(p.nama)) {                // lapangan tenis berpagar
        add(g, box(20, 0.2, 34, '#15803D'), box(11, 0.22, 24, '#1D4ED8'),
          box(11, 0.24, 0.15, '#F8FAFC'), box(0.15, 0.24, 24, '#F8FAFC'),
          box(20, 3, 0.1, '#94A3B8', { z: 17, opacity: 0.35 }), box(20, 3, 0.1, '#94A3B8', { z: -17, opacity: 0.35 }),
          box(0.1, 3, 34, '#94A3B8', { x: 10, opacity: 0.35 }), box(0.1, 3, 34, '#94A3B8', { x: -10, opacity: 0.35 }));
        return [g, 20, 34];
      }
      add(g, box(32, 0.2, 24, '#166534'), box(2.4, 0.22, 24, '#A8A29E'));
      [[-11, -7], [-6, 6], [-12, 8], [7, -8], [11, 3], [5, 8], [12, -4]].forEach(([x, z]) => g.add(tree(x, z)));
      return [g, 32, 24];
    },
  };

  // ---------- penempatan: menghadap jalan, tidak berdiri di badan jalan, tidak saling menumpuk ----------
  // Segmen Jl. A. Yani dalam derajat; jarak dihitung dalam meter (e = timur, n = utara) relatif terhadap titik yang dicari
  let road = null;
  function nearestRoad(lon, lat) {
    if (!road) {
      const lat0 = data.fasilitas.features[0].geometry.coordinates[1];
      road = { kx: 111320 * Math.cos((lat0 * Math.PI) / 180), ky: 110540, segs: [] };
      data.jalan.features.forEach((f) => {
        const lines = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
        lines.forEach((l) => { for (let i = 1; i < l.length; i++) road.segs.push([l[i - 1], l[i]]); });
      });
    }
    const { kx, ky } = road;
    let best = { dist: Infinity };
    road.segs.forEach(([a, b]) => {
      const ax = (a[0] - lon) * kx, ay = (a[1] - lat) * ky, bx = (b[0] - lon) * kx, by = (b[1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
      const qe = ax + t * dx, qn = ay + t * dy, dist = Math.hypot(qe, qn);
      if (dist < best.dist) best = { dist, qe, qn, se: dx, sn: dy };
    });
    // arah hadap (fe, fn): dari titik ke jalan; kalau titiknya tepat di jalan, tegak lurus terhadap ruas
    if (best.dist > 0.5) { best.fe = best.qe / best.dist; best.fn = best.qn / best.dist; }
    else { const L = Math.hypot(best.se, best.sn); best.fe = -best.sn / L; best.fn = best.se / L; }
    return best;
  }

  function placeItems() {
    nearestRoad(0, 0);
    const { kx, ky } = road;
    data.fasilitas.features.forEach((f) => {
      const p = f.properties, [lon, lat] = f.geometry.coordinates;
      const kelompok = data.kelompok[p.id_fasilitas] || 'Kantor Pemerintah';
      const [group, w, d] = MODELS[kelompok](p);
      const best = nearestRoad(lon, lat);
      const { fe, fn } = best;                       // arah hadap: dari bangunan ke jalan
      // mundurkan bangunan dari sumbu jalan bila titiknya terlalu dekat (lebar jalan ±2 × 7 m)
      const setback = d / 2 + 10, push = best.dist < setback ? setback - best.dist : 0;
      const e = -fe * push, n = -fn * push;
      group.rotation.y = Math.atan2(fe, -fn);        // depan model (+z) diputar menghadap (fe, -fn) di ruang three
      items.push({ p, kelompok, group, w, d, e, n, lngLat: [lon + e / kx, lat + n / ky],
        bearing: (Math.atan2(-fe, -fn) * 180) / Math.PI });
    });
    // fasilitas yang berdempetan (deretan bank, minimarket) diperkecil agar modelnya tidak saling tembus
    const pos = items.map((it) => [(it.lngLat[0] - items[0].lngLat[0]) * kx, (it.lngLat[1] - items[0].lngLat[1]) * ky]);
    items.forEach((it, i) => {
      let nn = Infinity;
      pos.forEach((q, j) => { if (j !== i) nn = Math.min(nn, Math.hypot(q[0] - pos[i][0], q[1] - pos[i][1])); });
      const r = Math.hypot(it.w, it.d) / 2;
      it.scale = Math.max(0.4, Math.min(1, (nn * 0.55) / r));
      it.radius = r * it.scale;
    });
    // lampu lalu lintas: tiangnya digeser ke tepi jalan (±9 m dari sumbu) dan lengannya menghadap jalan
    (data.elemen?.features || []).filter((f) => f.properties.jenis === 'lampu_lalu_lintas').forEach((f) => {
      const [lon, lat] = f.geometry.coordinates, best = nearestRoad(lon, lat);
      const off = best.dist - 9, e = best.fe * off, n = best.fn * off;
      const group = trafficLight();
      group.rotation.y = Math.atan2(best.fe, -best.fn);
      group.scale.setScalar(1.6);
      lamps.push({ p: f.properties, group, lngLat: [lon + e / kx, lat + n / ky] });
    });
  }

  function buildScene() {
    scene = new THREE.Scene();
    camera = new THREE.Camera();
    raycaster = new THREE.Raycaster();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.6, 1, 0.4);
    scene.add(sun);

    const center = items.reduce((a, it) => [a[0] + it.lngLat[0] / items.length, a[1] + it.lngLat[1] / items.length], [0, 0]);
    const origin = maplibregl.MercatorCoordinate.fromLngLat(center, 0);
    const unit = origin.meterInMercatorCoordinateUnits();
    // three (x timur, y atas, z selatan; meter) → koordinat Mercator MapLibre
    sceneTransform = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z)
      .scale(new THREE.Vector3(unit, -unit, unit))
      .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2));

    const shadow = mat('#020617', { opacity: 0.45 });
    items.forEach((it) => {
      const mc = maplibregl.MercatorCoordinate.fromLngLat(it.lngLat, 0);
      const holder = new THREE.Group();
      holder.position.set((mc.x - origin.x) / unit, 0, (mc.y - origin.y) / unit);
      // diperkecil mendatar agar tidak tembus tetangga; tinggi dikurangi lebih sedikit supaya hotel tetap menjulang
      holder.scale.set(it.scale, Math.sqrt(it.scale), it.scale);
      const base = new THREE.Mesh(new THREE.PlaneGeometry(it.w + 3, it.d + 3), shadow);
      base.rotation.x = -Math.PI / 2;
      base.position.y = 0.05;
      it.group.add(base);                            // bayangan ikut berputar bersama model
      holder.add(it.group);
      holder.userData.id = it.p.id_fasilitas;
      scene.add(holder);
      it.holder = holder;
      it.top = new THREE.Box3().setFromObject(holder).max.y;
      byId[it.p.id_fasilitas] = it;
    });

    lampGroup = new THREE.Group();
    lamps.forEach((l) => {
      const mc = maplibregl.MercatorCoordinate.fromLngLat(l.lngLat, 0);
      l.group.position.set((mc.x - origin.x) / unit, 0, (mc.y - origin.y) / unit);
      l.group.userData.lampu = l;
      lampGroup.add(l.group);
    });
    scene.add(lampGroup);

    const ringGeo = new THREE.RingGeometry(0.9, 1, 64);
    ringGeo.rotateX(-Math.PI / 2);
    selRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xF59E0B, transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
    hoverRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    const pinGeo = new THREE.ConeGeometry(2.4, 6, 4);
    pinGeo.rotateX(Math.PI);                         // ujung kerucut menunjuk ke bawah
    pin = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ color: 0xF59E0B }));
    [selRing, hoverRing, pin].forEach((m) => { m.visible = false; scene.add(m); });
  }

  function placeMarker(ring, it) {
    ring.visible = !!it;
    if (!it) return;
    ring.position.copy(it.holder.position).setY(0.3);
    ring.scale.setScalar(it.radius + 4);
  }

  const modelLayer = () => ({
    id: 'br-fasilitas-3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
    },
    render(gl, matrix) {
      if (pin.visible) {                             // penanda tetap terlihat saat peta diperkecil
        const it = byId[selectedId], k = Math.max(1, 2 ** (17 - map.getZoom()));
        pin.scale.setScalar(k);
        pin.position.copy(it.holder.position).setY(it.top + 2 + 3 * k);
      }
      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(sceneTransform);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  });

  // ---------- interaksi ----------
  function aim(point) {
    const c = map.getCanvas();
    const x = (point.x / c.clientWidth) * 2 - 1, y = -(point.y / c.clientHeight) * 2 + 1;
    const inv = camera.projectionMatrix.clone().invert();
    const near = new THREE.Vector3(x, y, -1).applyMatrix4(inv), far = new THREE.Vector3(x, y, 1).applyMatrix4(inv);
    raycaster.set(near, far.sub(near).normalize());
  }
  function pickLamp(point) {
    if (!lampGroup?.visible) return null;
    aim(point);
    let o = raycaster.intersectObjects(lampGroup.children, true)[0]?.object;
    while (o && !o.userData.lampu) o = o.parent;
    return o?.userData.lampu || null;
  }
  function pick(point) {
    aim(point);
    const hit = raycaster.intersectObjects(items.map((it) => it.holder), true)[0];
    let o = hit?.object;
    while (o && !o.userData.id) o = o.parent;
    return o ? byId[o.userData.id] : null;
  }

  function bindPointer() {
    const canvas = map.getCanvas();
    let raf = 0;
    map.on('mousemove', (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const it = pick(e.point);
        const lamp = !it && pickLamp(e.point);
        const overTitik = !it && !lamp && map.queryRenderedFeatures(e.point, { layers: ['br-titik'] }).length > 0;
        canvas.style.cursor = it || lamp || overTitik ? 'pointer' : '';
        if ((it?.p.id_fasilitas ?? null) !== hoverId) {
          hoverId = it?.p.id_fasilitas ?? null;
          placeMarker(hoverRing, it && hoverId !== selectedId ? it : null);
          map.triggerRepaint();
        }
        if (it) {
          tip.innerHTML = `<b>${esc(it.p.nama)}</b><br>${esc(it.kelompok)} · ${esc(it.p.jml_rusak_50m)} titik rusak ≤ 50 m`;
          tip.style.transform = `translate(${e.point.x + 14}px, ${e.point.y + 14}px)`;
        } else if (lamp) {
          tip.innerHTML = `<b>Lampu lalu lintas</b><br>${esc(lamp.p.id_elemen)} · ${esc(lamp.p.n_kerusakan_50m)} titik rusak ≤ 50 m`;
          tip.style.transform = `translate(${e.point.x + 14}px, ${e.point.y + 14}px)`;
        }
        tip.hidden = !it && !lamp;
      });
    });
    map.on('mouseout', () => { tip.hidden = true; placeMarker(hoverRing, null); hoverId = null; map.triggerRepaint(); });
    map.on('click', (e) => {
      if (e.originalEvent.target.closest?.('.maplibregl-popup')) return;   // klik di dalam popup bukan klik peta
      const it = pick(e.point);
      if (it) { closePopup(); select(it.p.id_fasilitas); opts.onSelect('fasilitas', it.p); return; }
      const lamp = pickLamp(e.point);
      if (lamp) { closePopup(); opts.onSelect('elemen', lamp.p); return; }
      const f = map.queryRenderedFeatures(e.point, { layers: ['br-titik'] })[0];
      if (f) showTitik(f.properties.id_kerusakan, { fly: false });
      else closePopup();
    });
    bindPopupControls();
  }

  // ---------- popup titik kerusakan ----------
  function showTitik(id, { fly = true, notify = true } = {}) {
    const f = titikById[id];
    if (!f || !scene) return;                       // peta 3D belum selesai dimuat
    popup?.off('close', onPopupClose).remove();
    select(null);
    popup = new maplibregl.Popup({ className: 'pop3d', maxWidth: '260px', offset: 14, closeOnClick: false, focusAfterOpen: false })
      .setLngLat(f.geometry.coordinates).setHTML(BRMap.popupHTML(f.properties)).addTo(map);
    popup.on('close', onPopupClose);
    const img = popup.getElement().querySelector('.pop__img');
    img?.addEventListener('error', () => {
      img.src = BRMap.PLACEHOLDER;
      img.classList.remove('zoomable'); ['tabindex', 'role', 'title'].forEach((a) => img.removeAttribute(a));
    }, { once: true });
    map.setFilter('br-titik-sel', ['==', ['get', 'id_kerusakan'], id]);
    if (fly) map.easeTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 17.5), padding: opts.padding(), duration: 700 });
    if (notify) opts.onSelect('titik', f.properties);
  }
  function onPopupClose() { popup = null; map.setFilter('br-titik-sel', ['==', ['get', 'id_kerusakan'], '']); }
  function closePopup() { popup?.remove(); }

  // Satu listener untuk tombol panah dan foto di semua popup (isi popup berganti setiap pindah titik)
  function bindPopupControls() {
    const el = opts.container;
    el.addEventListener('click', (ev) => {
      const pop = ev.target.closest('.pop');
      if (!pop) return;
      const btn = ev.target.closest('[data-step]');
      if (btn) {
        ev.stopPropagation();
        const dir = Number(btn.dataset.step), id = !btn.disabled && BRMap.neighbor(pop.dataset.id, dir);
        if (!id) return;
        showTitik(id);
        const box = popup.getElement();
        (box.querySelector(`[data-step="${dir}"]:not([disabled])`) || box.querySelector('[data-step]:not([disabled])'))?.focus();
        return;
      }
      const img = ev.target.closest('.pop__img.zoomable');
      if (img) opts.onZoom(img.currentSrc || img.src, img.alt, img.dataset.caption);
    });
    el.addEventListener('keydown', (ev) => {
      const img = ev.target.closest('.pop .pop__img.zoomable');
      if (!img || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      opts.onZoom(img.currentSrc || img.src, img.alt, img.dataset.caption);
    });
  }

  function select(id) {
    selectedId = id;
    const it = byId[id];
    placeMarker(selRing, it);
    pin.visible = !!it;
    if (hoverId === id) placeMarker(hoverRing, null);
    map.triggerRepaint();
  }

  // ---------- panel di atas peta 3D ----------
  function buildOverlay() {
    const el = opts.container;
    const bar = document.createElement('div');
    bar.className = 'm3d-bar';
    bar.innerHTML = `<button type="button" class="reset-btn m3d-back">← Kembali ke peta 2D</button>
      <span class="m3d-hint">Klik kanan + geser untuk memutar · klik bangunan untuk detail</span>`;
    bar.querySelector('.m3d-back').addEventListener('click', () => opts.onExit());

    const counts = {};
    items.forEach((it) => { counts[it.kelompok] = (counts[it.kelompok] || 0) + 1; });
    const legend = document.createElement('div');
    legend.className = 'legend m3d-legend';
    legend.innerHTML = `<h4>Kelompok bangunan</h4><p class="m3d-legend__note">Klik untuk melompat ke bangunan berikutnya</p>
      <div class="m3d-legend__list">${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) =>
        `<button type="button" data-kelompok="${esc(k)}">${esc(k)} <span class="mono">${n}</span></button>`).join('')}</div>
      <div class="m3d-legend__layers">
        <label><input type="checkbox" data-m3d="zona" checked><i class="m3d-sw m3d-sw--zona"></i>Zona 50 m</label>
        <label><input type="checkbox" data-m3d="lampu" checked><i class="m3d-sw m3d-sw--lampu"></i>Lampu lalu lintas <span class="mono">${lamps.length}</span></label>
      </div>`;
    legend.addEventListener('change', (e) => {
      const name = e.target.dataset.m3d, on = e.target.checked;
      if (name === 'zona') ZONA_LAYERS.forEach((id) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
      if (name === 'lampu') { lampGroup.visible = on; map.setLayoutProperty('br-zona-lampu-fill', 'visibility', on && zonaOn() ? 'visible' : 'none'); map.setLayoutProperty('br-zona-lampu-line', 'visibility', on && zonaOn() ? 'visible' : 'none'); }
      if (name === 'zona' && !lampGroup.visible) ['br-zona-lampu-fill', 'br-zona-lampu-line'].forEach((id) => map.setLayoutProperty(id, 'visibility', 'none'));
      map.triggerRepaint();
    });
    legend.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kelompok]');
      if (!b) return;
      const list = items.filter((it) => it.kelompok === b.dataset.kelompok);
      const it = list[(nextOf[b.dataset.kelompok] = ((nextOf[b.dataset.kelompok] ?? -1) + 1) % list.length)];
      focus(it.p.id_fasilitas);
      opts.onSelect('fasilitas', it.p);
    });

    tip = document.createElement('div');
    tip.className = 'm3d-tip';
    tip.hidden = true;
    el.append(bar, legend, tip);
  }

  // ---------- peta ----------
  function createMap(center, zoom) {
    return new Promise((resolve, reject) => {
      map = new maplibregl.Map({ container: opts.container, style: STYLE, center, zoom, pitch: 60, bearing: -20, maxPitch: 75,
        antialias: true, attributionControl: { compact: true } });
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      const fail = (e) => reject(e.error || new Error('Peta dasar 3D gagal dimuat'));
      map.once('error', fail);
      map.once('load', () => {
        map.off('error', fail);
        const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
        if (map.getLayer('building')) map.setPaintProperty('building', 'fill-color', '#1E293B');
        map.addSource('br-jalan', { type: 'geojson', data: data.jalan });
        map.addLayer({ id: 'br-jalan', type: 'line', source: 'br-jalan', paint: {
          'line-color': '#94A3B8', 'line-opacity': 0.5,
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 2, 16, 8, 19, 60] } }, firstLabel);
        // zona 50 m: fasilitas publik (ungu) dan lampu lalu lintas (amber), di bawah titik kerusakan; datanya dimuat menyusul
        [['fas', '#A78BFA'], ['lampu', '#F59E0B']].forEach(([k, color]) => {
          map.addSource(`br-zona-${k}`, { type: 'geojson', data: EMPTY });
          map.addLayer({ id: `br-zona-${k}-fill`, type: 'fill', source: `br-zona-${k}`, paint: { 'fill-color': color, 'fill-opacity': 0.12 } }, firstLabel);
          map.addLayer({ id: `br-zona-${k}-line`, type: 'line', source: `br-zona-${k}`, paint: {
            'line-color': color, 'line-opacity': 0.8, 'line-width': 1.5, 'line-dasharray': [2, 2] } }, firstLabel);
        });
        loadZones();
        map.addSource('br-titik', { type: 'geojson', data: { type: 'FeatureCollection', features: titik } });
        map.addLayer({ id: 'br-titik', type: 'circle', source: 'br-titik', paint: {
          'circle-color': ['match', ['get', 'tingkat_kerusakan'], 'Berat', TINGKAT.Berat, 'Sedang', TINGKAT.Sedang, TINGKAT.Ringan],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2, 16, 5, 19, 11],
          'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
        map.addLayer({ id: 'br-titik-sel', type: 'circle', source: 'br-titik', filter: ['==', ['get', 'id_kerusakan'], ''], paint: {
          'circle-color': 'rgba(0,0,0,0)', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 10, 19, 18],
          'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } });
        placeItems();
        buildScene();
        map.addLayer(modelLayer());
        buildOverlay();
        bindPointer();
        resolve();
      });
    });
  }

  const zonaOn = () => map.getLayoutProperty('br-zona-fas-fill', 'visibility') !== 'none';
  // berkas zona yang sama dengan layer zona di peta 2D (diunduh sekali, dipakai berdua)
  function loadZones() {
    opts.getLayer('zonaFasilitas').then((fc) => map.getSource('br-zona-fas').setData(fc)).catch((err) => console.error('Zona fasilitas gagal dimuat', err));
    opts.getLayer('zonaElemen').then((fc) => map.getSource('br-zona-lampu').setData({ type: 'FeatureCollection',
      features: fc.features.filter((f) => f.properties.jenis_label === 'Lampu lalu lintas') })).catch((err) => console.error('Zona lampu gagal dimuat', err));
  }

  function nearest([lon, lat]) {
    return items.reduce((a, it) => (Math.hypot(it.lngLat[0] - lon, it.lngLat[1] - lat) < Math.hypot(a.lngLat[0] - lon, a.lngLat[1] - lat) ? it : a));
  }

  // ---------- API ----------
  function init(o) { opts = o; }
  function setData(d) { data = d; }

  async function open({ center, zoom, focusId }) {
    if (!ready) ready = loadLibs().then(() => createMap(center, Math.max(zoom, 15)));
    try { await ready; } catch (err) { ready = null; map?.remove(); map = null; throw err; }
    map.resize();
    const it = (focusId && byId[focusId]) || nearest(center);
    focus(it.p.id_fasilitas, false);
    return it.p;
  }

  function focus(id, animate = true) {
    const it = byId[id];
    if (!it || !map) return;
    closePopup();
    select(id);
    const cam = { center: it.lngLat, zoom: FOCUS_ZOOM, pitch: 60, bearing: it.bearing, padding: opts.padding() };
    if (animate) map.flyTo({ ...cam, duration: 1600 }); else map.jumpTo(cam);
  }

  function flyTo(lngLat) {
    if (!map) return;
    select(null);
    map.flyTo({ center: lngLat, zoom: Math.max(map.getZoom(), 17), padding: opts.padding(), duration: 1200 });
  }

  function setTitik(features) {
    titik = features;
    Object.keys(titikById).forEach((k) => delete titikById[k]);
    features.forEach((f) => { titikById[f.properties.id_kerusakan] = f; });
    map?.getSource('br-titik')?.setData({ type: 'FeatureCollection', features });
    // titik yang sedang dibuka tersaring keluar: popup-nya ditutup; kalau masih ada, isinya diperbarui (urutan n / total berubah)
    const id = popup?.getElement().querySelector('.pop')?.dataset.id;
    if (id && !titikById[id]) closePopup();
    else if (id) showTitik(id, { fly: false, notify: false });
  }

  function view() {
    const c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom() };
  }

  window.BRMap3D = { init, setData, open, focus, flyTo, showTitik, setTitik, view };
})();
