# BrokenRoad — Peta Kerusakan Jalan A. Yani Km 0–24

WebGIS dan model *machine learning* untuk memetakan kerusakan jalan di koridor **Jl. A. Yani, Banjarmasin – Banjarbaru (Km 0–24)**, arah pergi dan pulang.

Project ini dikerjakan untuk tugas akhir mata kuliah **Geoinformatika**, Program Studi S1 Teknologi Informasi, Fakultas Teknik, Universitas Lambung Mangkurat (2026).

| Nama | NIM |
|---|---|
| Daffa Dziiba'an Khoiri | 2510817210005 |
| Madzharul Ilmi | 2510817210024 |

---

## Daftar isi

1. [Ringkasan](#ringkasan)
2. [Struktur repository](#struktur-repository)
3. [Status data (penting)](#status-data-penting)
4. [Menjalankan WebGIS](#menjalankan-webgis)
5. [Membuat ulang data GeoJSON](#membuat-ulang-data-geojson)
6. [Machine learning](#machine-learning)
7. [Hasil](#hasil)
8. [Keterbatasan](#keterbatasan)
9. [Konfigurasi, credential, dan database](#konfigurasi-credential-dan-database)
10. [Sumber dan referensi](#sumber-dan-referensi)

---

## Ringkasan

- **Survei lapangan:** 502 foto kerusakan jalan bergeotag (3840×1440 px), dibagi ke 3 segmen (Km 0–6, Km 6–17, Km 17–24) dan 2 arah.
- **Klasifikasi jenis kerusakan:** Lubang / Retak / Tambalan, memakai EfficientNet-B0 dengan *incremental fine-tuning*.
- **Klasifikasi tingkat kerusakan:** Ringan / Sedang / Berat, dengan rubrik visual yang diadaptasi dari PCI (ASTM D6433).
- **WebGIS:** peta interaktif berbasis Leaflet. Titik kerusakan dan ruas ±500 m bisa difilter per arah, tingkat, dan wilayah. Ada daftar prioritas ruas memakai metode SAW (*Simple Additive Weighting*) dan foto di setiap titik.

> **Istilah tingkat:** WebGIS memakai **Ringan / Sedang / Berat**. Pada kode ML dan file hasil ML, kelas tertinggi bernama **Parah**. Keduanya berarti tingkat yang sama.

---

## Struktur repository

```
brokenroad/
├── index.html              Halaman peta (WebGIS)
├── about.html              Metodologi, tim, catatan data
├── css/style.css
├── js/
│   ├── app.js              Memuat GeoJSON, filter, daftar prioritas, panel detail
│   ├── map.js              Layer Leaflet, simbol, legenda, peta dasar
│   └── anim.js             Animasi halaman
├── assets/
│   └── foto/               502 foto survei (WebP, versi kecil) untuk popup
├── data/                   GeoJSON yang dibaca WebGIS
│   ├── titik_kerusakan.geojson     502 titik (label manual + prediksi model)
│   ├── prioritas_segmen.geojson    Ruas ±500 m + skor SAW
│   ├── jalur_alternatif.geojson
│   ├── fasilitas_publik.geojson
│   └── elemen_jaringan.geojson
├── tools/                  Pengolahan data untuk WebGIS
│   ├── xlsx-to-json.py     Data_Geotag_*.xlsx → geotag.json
│   ├── generate-data.js    Membuat 5 GeoJSON di data/
│   ├── centerline-osm.json Garis tengah Jl. A. Yani (OpenStreetMap)
│   ├── geotag.json
│   └── ml-kerusakan.geojson  Hasil prediksi model ML (input generate-data.js)
└── requirements.txt        Dependensi Python untuk tools/
```

**Tidak disimpan di repository:**
- dataset lengkap (±750 MB, foto asli + `Data_Geotag_*.xlsx`): [link Google Drive — isi di sini]. Sebagai *sample dataset*, repository sudah memuat 502 foto versi kecil di `assets/foto/` dan data geotag hasil olahan di `tools/geotag.json`.

---

## Status data (penting)

Tidak semua atribut di `data/` berasal dari pengukuran. Rinciannya:

| Atribut | Sumber | Status |
|---|---|---|
| Koordinat, foto, arah, kecamatan, tanggal survei | Survei lapangan (GPS Map Camera) | **Asli** |
| `jenis_kerusakan`, `tingkat_kerusakan` | Penilaian manual dari foto (rubrik visual berbasis PCI) | **Asli** |
| `prediksi_*`, `peluang_parah` | Model ML (EfficientNet-B0) | **Asli** (keluaran model) |
| Nama dan Km elemen jaringan serta fasilitas publik | Diketik manual di `generate-data.js` | Perkiraan |
| Posisi fasilitas publik | Digeser acak 60–150 m dari jalan | **Simulasi** |
| `kemacetan` | Dipilih acak (*seeded*) | **Simulasi** |
| Jalur alternatif dan `tambahan_jarak_m` | Dibuat acak | **Simulasi** |
| `skor_saw`, `kelas_prioritas` | Dihitung dari kriteria di atas | **Ilustratif**, karena K3–K5 masih simulasi |

Karena itu, peringkat prioritas ruas di WebGIS **belum bisa dipakai sebagai hasil analisis**. Peta titik kerusakan (jenis dan tingkat) memakai data asli.

> Ganti tabel ini kalau data kemacetan, fasilitas, dan jalur alternatif sudah diganti dengan hasil analisis QGIS yang sebenarnya.

---

## Menjalankan WebGIS

WebGIS berupa halaman statis, jadi tidak butuh *build*. File GeoJSON dimuat dengan `fetch()`, sehingga halaman **harus dibuka lewat server lokal**. Membuka `index.html` langsung dengan klik dua kali (`file://`) akan diblokir browser.

Pilih salah satu cara:

```bash
# Python
python -m http.server 8000

# atau Node.js
npx serve .
```

Lalu buka `http://localhost:8000`. Pengguna VS Code juga bisa memakai ekstensi **Live Server**.

Dibutuhkan koneksi internet, karena Leaflet, GSAP, dan peta dasar (OpenStreetMap, Esri) dimuat dari CDN.

---

## Membuat ulang data GeoJSON

Langkah ini hanya perlu kalau data diubah. File di `data/` sudah siap pakai.

Dibutuhkan Python 3 dan Node.js 18 atau lebih baru. Tidak ada dependensi npm.

```bash
pip install -r requirements.txt

# 1. Gabungkan data geotag survei (folder Dataset ada di luar repo)
#    Bisa dilewati: tools/geotag.json sudah tersedia
python tools/xlsx-to-json.py path/ke/Dataset

# 2. Buat 5 GeoJSON di data/
node tools/generate-data.js
```

### Metode prioritas (SAW)

Setiap ruas ±500 m dinilai dengan 5 kriteria berskala 1–3:

| Kode | Kriteria | Bobot |
|---|---|---|
| K1 | Tingkat kerusakan terparah di ruas | 0,35 |
| K2 | Jumlah titik kerusakan (≤3 / 4–8 / >8) | 0,15 |
| K3 | Tingkat kemacetan (Lancar / Padat / Macet) | 0,20 |
| K4 | Jumlah fasilitas publik dalam radius 200 m | 0,15 |
| K5 | Tambahan jarak jalur alternatif (<1 km / 1–3 km / >3 km) | 0,15 |

Skor = Σ (bobot × nilai). Kelas prioritas: **Tinggi** jika skor ≥ 2,3, **Sedang** jika skor ≥ 1,7, selain itu **Rendah**.

---

## Machine learning

Model dilatih terpisah dari WebGIS. Repository ini hanya memuat **hasil prediksinya** (`tools/ml-kerusakan.geojson`), yang lalu digabung ke `data/titik_kerusakan.geojson`. Kode training tidak perlu dijalankan untuk membuka WebGIS.

- **Model:** EfficientNet-B0, bobot pretrained ImageNet (PyTorch/torchvision).
- **Input:** 192×512 px, mendekati rasio foto asli. Ukuran 224×224 dipakai sebagai pembanding.
- **Pembagian data:** 64% train, 16% val, 20% test, dengan `StratifiedGroupKFold`. Foto berurutan dikelompokkan per 8 foto supaya foto yang hampir sama tidak masuk ke train dan test sekaligus.
- **Incremental fine-tuning:** 3 tahap, yaitu classifier saja (8 epoch, lr 1e-3), lalu 3 blok terakhir (12 epoch, lr 1e-4), lalu seluruh jaringan (12 epoch, lr 2e-5).
- **Pemilihan model:** epoch dengan F1 macro tertinggi di data validasi. Tiap konfigurasi diulang dengan 3 seed (42, 1, 2).

---

## Hasil

### Distribusi label

| Jenis | Ringan | Sedang | Parah | Total |
|---|---|---|---|---|
| Lubang | 52 | 59 | 42 | 153 |
| Retak | 176 | 52 | 2 | 230 |
| Tambalan | 64 | 47 | 8 | 119 |
| **Total** | **292** | **158** | **52** | **502** |

### Kinerja model (data test, rata-rata ± std dari 3 seed)

| Model | Input | Akurasi | F1 macro |
|---|---|---|---|
| **Jenis kerusakan** | 192×512 | **0,765 ± 0,035** | 0,749 ± 0,029 |
| Jenis kerusakan (pembanding) | 224×224 | 0,755 ± 0,059 | 0,735 ± 0,069 |
| **Tingkat kerusakan** | 192×512 | **0,716 ± 0,023** | 0,700 ± 0,055 |

Kelas Parah pada model tingkat: **recall 0,63 ± 0,15**, **precision 0,82 ± 0,07**.

### Konsistensi label tingkat

50 foto acak dinilai ulang secara buta. Hasilnya dibandingkan dengan label awal:

| Ukuran | Nilai |
|---|---|
| Persentase sama | 64% |
| Cohen's kappa (3 kelas) | 0,35 (lemah) |
| Cohen's kappa (Ringan+Sedang vs Parah) | 0,64 (baik) |

Hampir semua perbedaan penilaian terjadi antara **Ringan dan Sedang**. Kesalahan model juga paling banyak terjadi di sana.

### Ringkasan per segmen (label manual)

| Segmen | Titik | Ringan | Sedang | Parah | % Parah |
|---|---|---|---|---|---|
| Km 0–6 | 167 | 88 | 63 | 16 | 10% |
| Km 6–17 | 214 | 157 | 39 | 18 | 8% |
| Km 17–24 | 121 | 47 | 56 | 18 | 15% |

### Pembahasan singkat

- Akurasi berada di bawah jurnal acuan (97,10%). Ada tiga penyebab:
  - Data berupa foto lapangan dengan bayangan, genangan, dan beberapa kerusakan dalam satu foto.
  - Pembagian data dibuat anti-bocor.
  - Batas antar kelas tingkat memang ambigu, terlihat dari kappa 0,35.
- **Tambalan** adalah kelas jenis paling lemah, karena sering tertukar dengan Lubang.
- Input 192×512 tidak terbukti lebih akurat daripada 224×224, tetapi hasilnya lebih stabil antar seed.

---

## Keterbatasan

- Kedalaman lubang dan tinggi tambalan tidak bisa diukur dari satu foto. Rubrik tingkat kerusakan hanya bersifat visual.
- Label awal dibuat dengan bantuan AI (Claude), lalu diperiksa dan direvisi manual oleh penulis (51 label tingkat direvisi). Kappa di atas diukur antara label awal tersebut dan penilaian buta penulis, **bukan antara dua penilai manusia**.
- Beberapa tutup manhole ikut diberi label Tambalan.
- Jumlah foto tingkat Parah sedikit (52 foto) dan didominasi Lubang (42 dari 52; Retak Parah hanya 2 foto), sehingga recall Parah sangat bervariasi antar seed.
- Model belum diuji pada jalan lain.
- Sebagian atribut WebGIS masih simulasi. Lihat [Status data](#status-data-penting).
- Prediksi pada foto yang ikut dipakai training (kolom `dipakai_training = true`) cenderung lebih akurat daripada kenyataan. Angka kinerja yang valid hanya yang berasal dari data test.

---

## Konfigurasi, credential, dan database

- **Credential:** tidak ada API key atau password. Semua peta dasar dan library dipakai tanpa kunci, jadi `.env` dan `.env.example` tidak diperlukan.
- **Database:** tidak dipakai. Semua data disimpan sebagai file GeoJSON dan CSV.
- **Konfigurasi:**
  - Path data WebGIS ada di `js/app.js`, objek `DATA`.
  - Bobot SAW dan batas kelas ada di `tools/generate-data.js`.
- **Dependensi:**
  - Python 3: `requirements.txt` (hanya `openpyxl`, untuk `tools/xlsx-to-json.py`).
  - Node.js 18 atau lebih baru, tanpa paket npm.
  - Browser modern dengan koneksi internet.

---

## Sumber dan referensi

- Winanjaya, R., Damanik, I. S., & Kamil, M. *Application of EfficientNet Transfer Learning with Incremental Fine-Tuning for Road Damage Detection.* Applied Information System and Management (AISM), UIN Syarif Hidayatullah Jakarta. DOI: [10.15408/aism.v9i1.50124](https://doi.org/10.15408/aism.v9i1.50124)
- ASTM D6433: *Standard Practice for Roads and Parking Lots Pavement Condition Index Surveys.*
- Tan, M., & Le, Q. V. (2019). *EfficientNet: Rethinking Model Scaling for Convolutional Neural Networks.* ICML.
- Peta dasar © OpenStreetMap contributors; citra © Esri. Library: Leaflet, GSAP, PyTorch, torchvision, scikit-learn.
