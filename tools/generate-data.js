// Generator data sampel BrokenRoad (dummy, deterministik). Jalankan: node tools/generate-data.js
// Menghasilkan 5 GeoJSON di data/ dengan atribut setara hasil analisis QGIS (buffer, SAW).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

// Seeded PRNG agar data stabil setiap generate
let seed = 20260502;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + rnd() * (b - a);
const r2 = (x) => Math.round(x * 100) / 100;

// Garis tengah Jl. A. Yani dari OpenStreetMap (way "Jalan Jenderal Achmad Yani", dirata-rata per 250 m) [lat, lon]
const WAYPOINTS = require('./centerline-osm.json');
let KM_TOTAL = 1; // patok km nominal seluruh geometri OSM; dikalibrasi di bawah agar Bundaran Landasan Ulin = Km 24
const KM_AKHIR = 24; // batas survei: KM 24–36 tidak sempat diambil
const BUNDARAN_LANDASAN_ULIN = [-3.44122, 114.74243]; // titik geotag terakhir survei

const CUM = [0];
for (let i = 1; i < WAYPOINTS.length; i++) CUM.push(CUM[i - 1] + Math.hypot(WAYPOINTS[i][0] - WAYPOINTS[i - 1][0], WAYPOINTS[i][1] - WAYPOINTS[i - 1][1]));

// Posisi pada garis tengah untuk km tertentu (interpolasi linear menurut panjang kumulatif)
function atKm(km) {
  const s = (Math.min(Math.max(km, 0), KM_TOTAL) / KM_TOTAL) * CUM[CUM.length - 1];
  let i = CUM.findIndex((c) => c >= s) - 1;
  i = Math.min(Math.max(i, 0), WAYPOINTS.length - 2);
  const t = (s - CUM[i]) / (CUM[i + 1] - CUM[i] || 1);
  const [a, b] = [WAYPOINTS[i], WAYPOINTS[i + 1]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
// Km nominal dari titik waypoint terdekat (untuk objek yang posisinya diambil dari OSM)
function kmOf([lat, lon]) {
  let best = 0;
  WAYPOINTS.forEach((w, i) => { if (Math.hypot(w[0] - lat, w[1] - lon) < Math.hypot(WAYPOINTS[best][0] - lat, WAYPOINTS[best][1] - lon)) best = i; });
  return Math.round((CUM[best] / CUM[CUM.length - 1]) * KM_TOTAL * 10) / 10;
}
// Km nominal kontinu + jarak (derajat) dari proyeksi titik ke garis tengah terdekat
function project([lat, lon]) {
  let best = { d: Infinity, km: 0 };
  for (let i = 0; i < WAYPOINTS.length - 1; i++) {
    const [a, b] = [WAYPOINTS[i], WAYPOINTS[i + 1]], vy = b[0] - a[0], vx = b[1] - a[1], L = vy * vy + vx * vx || 1;
    const t = Math.min(Math.max(((lat - a[0]) * vy + (lon - a[1]) * vx) / L, 0), 1);
    const d = Math.hypot(lat - (a[0] + vy * t), lon - (a[1] + vx * t));
    if (d < best.d) best = { d, km: ((CUM[i] + t * (CUM[i + 1] - CUM[i])) / CUM[CUM.length - 1]) * KM_TOTAL };
  }
  return best;
}
KM_TOTAL = KM_AKHIR / project(BUNDARAN_LANDASAN_ULIN).km;

// Vektor normal (kiri arah BJM→BJB) satuan derajat
function normalAt(km) {
  const p = atKm(Math.max(km - 0.2, 0)), q = atKm(Math.min(km + 0.2, KM_TOTAL));
  const dx = q[1] - p[1], dy = q[0] - p[0], len = Math.hypot(dx, dy);
  return [dx / len, -dy / len]; // [dLat, dLon] tegak lurus
}
// Offset lajur: Pergi di sisi kiri (lalu lintas lajur kiri), Pulang di sisi kanan
function offsetPt(km, meters) {
  const [lat, lon] = atKm(km), [nLat, nLon] = normalAt(km), d = meters / 111320;
  return [lat + nLat * d, lon + nLon * d];
}
const LANE = { Pergi: 9, Pulang: -9 };
const toXY = ([lat, lon]) => [+lon.toFixed(6), +lat.toFixed(6)];

function haversine([lat1, lon1], [lat2, lon2]) {
  const R = 6371000, rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
const lineLength = (pts) => pts.slice(1).reduce((s, p, i) => s + haversine(pts[i], p), 0);

// ---------- Elemen jaringan (di garis tengah) ----------
const ELEMEN = [
  ['Simpang Jl. Pangeran Antasari', 'Simpang', 0.3], ['APILL Simpang Km 2', 'Lampu Lalu Lintas', 2.1],
  ['U-Turn Km 3,5', 'U-Turn', 3.5], ['APILL Simpang Km 4,5', 'Lampu Lalu Lintas', 4.5],
  ['Simpang Jl. Gubernur Syarkawi', 'Simpang', 6.8], ['U-Turn Km 8', 'U-Turn', 8.1],
  ['APILL Simpang Kertak Hanyar', 'Lampu Lalu Lintas', 9.7], ['U-Turn Km 12', 'U-Turn', 12.2],
  ['APILL Simpang Empat Gambut', 'Lampu Lalu Lintas', 14.0], ['Bundaran Kilometer 17', 'Bundaran', kmOf([-3.4260, 114.6845])],
  ['Bundaran Liang Anggang', 'Bundaran', kmOf([-3.4445, 114.7000])], ['Bundaran Landasan Ulin', 'Bundaran', KM_AKHIR],
];
const elemen = ELEMEN.map(([nama, jenis, km], i) => ({
  id: `EJ-${String(i + 1).padStart(2, '0')}`, nama, jenis, km, ll: atKm(km),
}));

// ---------- Fasilitas publik (±60–150 m dari jalan) ----------
const FASILITAS = [
  ['RSUD Ulin Banjarmasin', 'Rumah Sakit', 1.8, 1], ['Pusat Perbelanjaan Km 2', 'Pasar', 2.4, -1],
  ['RS Bhayangkara Banjarmasin', 'Rumah Sakit', 3.6, 1], ['SMA Negeri Km 5', 'Sekolah', 5.2, -1],
  ['Kantor Kecamatan Kertak Hanyar', 'Perkantoran', 8.5, 1], ['Pasar Kertak Hanyar', 'Pasar', 9.9, -1],
  ['SMP Negeri 1 Kertak Hanyar', 'Sekolah', 10.6, 1], ['Pasar Gambut', 'Pasar', 14.2, -1],
  ['Puskesmas Gambut', 'Rumah Sakit', 14.6, 1], ['SMA Negeri 1 Gambut', 'Sekolah', 15.8, -1],
  ['Kantor Kecamatan Gambut', 'Perkantoran', 16.4, 1], ['SD Negeri Liang Anggang', 'Sekolah', 22.0, -1],
];
const fasilitas = FASILITAS.map(([nama, jenis, km, side], i) => ({
  id: `FP-${String(i + 1).padStart(2, '0')}`, nama, jenis, km, ll: offsetPt(km, side * between(60, 150)),
}));

// ---------- Segmen ±500 m & titik kerusakan ----------
const TINGKAT = [['Ringan', 1], ['Sedang', 2], ['Berat', 3]];
const MACET = [['Lancar', 1], ['Padat', 2], ['Macet', 3]];
const K2_BATAS = [3, 8]; // ≤3 titik = 1, 4–8 = 2, >8 = 3
const W = { K1: 0.35, K2: 0.15, K3: 0.20, K4: 0.15, K5: 0.15 };
assert(Math.abs(Object.values(W).reduce((a, b) => a + b) - 1) < 1e-9, 'Bobot SAW harus berjumlah 1');

const kelas = (S) => (S >= 2.3 ? 'Tinggi' : S >= 1.7 ? 'Sedang' : 'Rendah');

// Titik kerusakan = hasil model ML (tools/ml-kerusakan.geojson, salinan ML/peta/kerusakan.geojson): nama foto, koordinat,
// label manual dan prediksi. Kecamatan dan tanggal survei diambil dari geotag.json lewat kecocokan koordinat.
// Nama foto di geotag.json bergeser satu urutan terhadap data ML (koordinat foto N di geotag = koordinat foto N-1 di ML),
// sedangkan data ML cocok 1:1 dengan file di Dataset/**/Crop foto, jadi data ML yang dipakai sebagai acuan.
const tingkatUI = (t) => (t === 'Parah' ? 'Berat' : t); // UI memakai istilah "Berat"
const geotagByXY = new Map(require('./geotag.json').map((g) => [`${g.lat.toFixed(6)},${g.lon.toFixed(6)}`, g]));
const GEOTAG = JSON.parse(fs.readFileSync(path.join(__dirname, 'ml-kerusakan.geojson'), 'utf8')).features.map((f) => {
  const [lon, lat] = f.geometry.coordinates, m = f.properties;
  const g = geotagByXY.get(`${lat.toFixed(6)},${lon.toFixed(6)}`);
  assert(g, `Koordinat ${m.file} tidak ada di geotag.json`);
  return { arah: m.arah, foto: `${m.file}.jpg`, lat, lon, kecamatan: g.kecamatan, tanggal: g.tanggal,
    jenis: m.jenis_manual, tingkat: tingkatUI(m.tingkat_manual),
    pred: { jenis: m.jenis_pred, jenis_conf: m.jenis_conf, tingkat: tingkatUI(m.tingkat_pred), tingkat_conf: m.tingkat_conf,
      peluang_parah: m.p_parah_2kelas, waspada_parah: m.waspada_parah, dipakai_training: m.dipakai_training } };
});
const bySeg = new Map(); // `${arah}|${i}` → titik survei
for (const g of GEOTAG) {
  const pr = project([g.lat, g.lon]);
  const i = Math.min(Math.floor(pr.km / 0.5), KM_AKHIR * 2 - 1);
  const key = `${g.arah}|${i}`;
  if (!bySeg.has(key)) bySeg.set(key, []);
  bySeg.get(key).push({ ...g, km: pr.km, offM: pr.d * 111320 });
}
const jauh = GEOTAG.length - [...bySeg.values()].flat().filter((g) => g.offM <= 150).length;
if (jauh) console.warn(`peringatan: ${jauh} titik geotag >150 m dari garis tengah`);

const segmen = [], titik = [], jalur = [];
let nTitik = 0, nAlt = 0;
for (const arah of ['Pergi', 'Pulang']) {
  for (let i = 0; i < KM_AKHIR * 2; i++) {
    const survei = bySeg.get(`${arah}|${i}`);
    if (!survei) continue; // hanya segmen dengan temuan kerusakan yang diekspor
    const kmA = i * 0.5, kmB = kmA + 0.5, kmMid = kmA + 0.25;
    const no = arah === 'Pergi' ? i + 1 : KM_AKHIR * 2 - i; // pulang dihitung dari Bundaran Landasan Ulin
    const id_segmen = `SEG-${arah === 'Pergi' ? 'PG' : 'PL'}-${String(no).padStart(3, '0')}`;
    const kc = {}; survei.forEach((g) => { kc[g.kecamatan] = (kc[g.kecamatan] || 0) + 1; });
    const kecamatan = Object.keys(kc).reduce((a, b) => (kc[b] > kc[a] ? b : a)); // kecamatan terbanyak di segmen
    const urban = kmMid < 11;
    const [kemacetan, k3] = urban ? pick([MACET[1], MACET[2], MACET[2], MACET[0]]) : pick([MACET[0], MACET[0], MACET[1], MACET[2]]);

    // titik kerusakan dalam segmen (posisi, arah, kecamatan, tanggal dari survei)
    const pts = survei.sort((a, b) => a.km - b.km).map((g) => {
      return { km: g.km, tingkat: g.tingkat, ll: [g.lat, g.lon], jenis: g.jenis, pred: g.pred,
        kecamatan: g.kecamatan, tanggal: g.tanggal, foto_asli: g.foto };
    });
    const n = pts.length;
    const k1 = Math.max(...pts.map((p) => TINGKAT.find((t) => t[0] === p.tingkat)[1]));
    const k2 = n <= K2_BATAS[0] ? 1 : n <= K2_BATAS[1] ? 2 : 3; // K2 = jumlah titik kerusakan per ruas 500 m

    const mid = offsetPt(kmMid, LANE[arah]);
    const fasDekat = fasilitas.filter((f) => haversine(mid, f.ll) <= 450); // dari tengah segmen (250 m) + 200 m
    const k4 = fasDekat.length === 0 ? 1 : fasDekat.length === 1 ? 2 : 3;

    // jalur alternatif: hanya bila ada jalan lingkungan (acak) & kerusakan ≥ sedang
    let tambahan_jarak_m = null, k5 = 3;
    if (k1 >= 2 && rnd() < 0.5) {
      const side = arah === 'Pergi' ? 1 : -1, off = between(250, 700);
      const a = Math.max(kmA - 0.3, 0), b = Math.min(kmB + 0.3, KM_AKHIR);
      const detour = [offsetPt(a, LANE[arah]), offsetPt(a + 0.05, side * off), offsetPt((a + b) / 2, side * (off + 60)),
        offsetPt(b - 0.05, side * off), offsetPt(b, LANE[arah])];
      if (arah === 'Pulang') detour.reverse();
      const direct = lineLength([offsetPt(a, LANE[arah]), offsetPt(b, LANE[arah])]);
      tambahan_jarak_m = Math.round(lineLength(detour) - direct);
      k5 = tambahan_jarak_m < 1000 ? 1 : tambahan_jarak_m < 3000 ? 2 : 3;
      nAlt++;
      jalur.push({
        type: 'Feature',
        properties: { id_jalur: `ALT-${String(nAlt).padStart(2, '0')}`, id_segmen, arah,
          nama: `Pengalihan via jalan lingkungan Km ${kmA.toFixed(1).replace('.', ',')}`,
          panjang_m: Math.round(lineLength(detour)), tambahan_jarak_m },
        geometry: { type: 'LineString', coordinates: detour.map(toXY) },
      });
    }
    // Tanpa alternatif = dampak penutupan maksimal (K5 = 3)

    const S = r2(W.K1 * k1 + W.K2 * k2 + W.K3 * k3 + W.K4 * k4 + W.K5 * k5);
    assert(S >= 1 && S <= 3, `Skor di luar rentang: ${S}`);
    const tingkatSeg = TINGKAT[k1 - 1][0];
    const ruas = `Jl. A. Yani Km ${kmA.toFixed(1).replace('.', ',')}–${kmB.toFixed(1).replace('.', ',')}`;

    const line = [offsetPt(kmA, LANE[arah]), offsetPt(kmMid, LANE[arah]), offsetPt(kmB, LANE[arah])];
    if (arah === 'Pulang') line.reverse();
    segmen.push({
      type: 'Feature',
      properties: { id_segmen, ruas, arah, kecamatan, km_awal: kmA, km_akhir: kmB, panjang_m: 500,
        jumlah_titik: n, tingkat_kerusakan: tingkatSeg, kemacetan,
        jumlah_fasilitas_200m: fasDekat.length, tambahan_jarak_m,
        k1, k2, k3, k4, k5, skor_saw: S, kelas_prioritas: kelas(S) },
      geometry: { type: 'LineString', coordinates: line.map(toXY) },
    });

    for (const p of pts) {
      nTitik++;
      const ej = elemen.map((e) => ({ e, d: haversine(p.ll, e.ll) })).sort((a, b) => a.d - b.d)[0];
      const fas = fasilitas.filter((f) => haversine(p.ll, f.ll) <= 200).map((f) => f.nama);
      titik.push({
        type: 'Feature',
        properties: { id_kerusakan: `KR-${String(nTitik).padStart(3, '0')}`, id_segmen, ruas, arah, kecamatan: p.kecamatan,
          km: r2(p.km), jenis_kerusakan: p.jenis, tingkat_kerusakan: p.tingkat,
          prediksi_jenis: p.pred.jenis, prediksi_jenis_conf: p.pred.jenis_conf,
          prediksi_tingkat: p.pred.tingkat, prediksi_tingkat_conf: p.pred.tingkat_conf,
          peluang_parah: p.pred.peluang_parah, waspada_parah: p.pred.waspada_parah, dipakai_training: p.pred.dipakai_training,
          kemacetan,
          elemen_terdekat: ej.d <= 100 ? `${ej.e.nama} (${Math.round(ej.d)} m)` : null,
          fasilitas_200m: fas.length ? fas.join('; ') : null,
          skor_saw: S, kelas_prioritas: kelas(S), foto: fotoPath(p.foto_asli), foto_asli: p.foto_asli, tanggal_survei: p.tanggal },
        geometry: { type: 'Point', coordinates: toXY(p.ll) },
      });
    }
  }
}

// Foto hasil konversi WebP (tanpa overlay geotag) ada di assets/foto. Tautkan hanya bila filenya ada, agar tidak ada gambar rusak.
function fotoPath(asli) {
  if (!asli) return null;
  const rel = `assets/foto/${asli.replace(/\.[^.]+$/, '')}.webp`;
  return fs.existsSync(path.join(__dirname, '..', rel)) ? rel : null;
}

const fc = (name, features) => ({ type: 'FeatureCollection', name,
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } }, features });
const pointFeat = (props, ll) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: toXY(ll) } });

const out = path.join(__dirname, '..', 'data');
fs.mkdirSync(out, { recursive: true });
const write = (file, obj) => fs.writeFileSync(path.join(out, file), JSON.stringify(obj, null, 1));
write('titik_kerusakan.geojson', fc('titik_kerusakan', titik));
write('prioritas_segmen.geojson', fc('prioritas_segmen', segmen));
write('jalur_alternatif.geojson', fc('jalur_alternatif', jalur));
write('elemen_jaringan.geojson', fc('elemen_jaringan', elemen.map((e) =>
  pointFeat({ id_elemen: e.id, nama: e.nama, jenis: e.jenis, km: e.km, buffer_m: 100 }, e.ll))));
write('fasilitas_publik.geojson', fc('fasilitas_publik', fasilitas.map((f) =>
  pointFeat({ id_fasilitas: f.id, nama: f.nama, jenis: f.jenis, km: f.km, buffer_m: 200 }, f.ll))));

assert(titik.length > 0 && segmen.length > 0 && jalur.length > 0);
const tinggi = segmen.filter((s) => s.properties.kelas_prioritas === 'Tinggi').length;
console.log(`titik=${titik.length} segmen=${segmen.length} (tinggi=${tinggi}) jalur_alt=${jalur.length}`);
