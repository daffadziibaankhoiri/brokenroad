<p align="center">
  <img src="assets/readme-banner.svg" alt="BrokenRoad" width="760">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Leaflet-1.9.4-199900?logo=leaflet&logoColor=white" alt="Leaflet">
  <img src="https://img.shields.io/badge/JavaScript-ES2020-F7DF1E?logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white" alt="HTML5">
  <img src="https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white" alt="CSS3">
  <img src="https://img.shields.io/badge/GSAP-3.12-88CE02?logo=greensock&logoColor=black" alt="GSAP">
  <img src="https://img.shields.io/badge/QGIS-3.x-589632?logo=qgis&logoColor=white" alt="QGIS">
  <img src="https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/Node.js-18%2B-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/PyTorch-EfficientNet--B0-EE4C2C?logo=pytorch&logoColor=white" alt="PyTorch">
</p>

WebGIS untuk memetakan kerusakan jalan di koridor **Jl. A. Yani, Banjarmasin–Banjarbaru (Km 0–24)**, arah pergi dan pulang. Jenis dan tingkat kerusakan diklasifikasikan dengan model *machine learning*.

Tugas akhir mata kuliah **Geoinformatika**, S1 Teknologi Informasi, Fakultas Teknik, Universitas Lambung Mangkurat (2026).

| Nama | NIM |
|---|---|
| Daffa Dziiba'an Khoiri | 2510817210005 |
| Madzharul Ilmi | 2510817210024 |

## Tampilan

<table>
  <tr>
    <th>Peta interaktif (<code>index.html</code>)</th>
    <th>Tentang (<code>about.html</code>)</th>
  </tr>
  <tr>
    <td><img src="screenshots/index-full.png" alt="Halaman peta interaktif BrokenRoad" width="420"></td>
    <td><img src="screenshots/about-full.png" alt="Halaman tentang BrokenRoad" width="420"></td>
  </tr>
</table>

## Fitur

- 502 titik kerusakan dari survei lapangan bergeotag, lengkap dengan foto yang bisa diperbesar.
- Jenis kerusakan (Lubang, Retak, Tambalan) dan tingkat kerusakan (Ringan, Sedang, Berat).
- Filter per arah, tingkat, wilayah, dan pencarian ruas.
- Daftar prioritas ruas ±500 m dengan metode SAW (*Simple Additive Weighting*).
- Layer elemen jaringan, fasilitas publik, buffer, jalur alternatif, dan 3 pilihan peta dasar.

## Menjalankan WebGIS

Halaman ini statis dan tidak perlu *build*. GeoJSON dimuat dengan `fetch()`, jadi halaman harus dibuka lewat server lokal, bukan dengan klik dua kali `index.html`.

```bash
python -m http.server 8000
```

Lalu buka `http://localhost:8000`. Bisa juga memakai `npx serve .` atau ekstensi **Live Server** di VS Code. Dibutuhkan koneksi internet untuk Leaflet, GSAP, dan peta dasar.

### Membuat ulang GeoJSON (opsional)

File di `data/` sudah siap pakai. Langkah ini hanya perlu kalau data diubah.

```bash
pip install -r requirements.txt
python tools/xlsx-to-json.py path/ke/Dataset   # bisa dilewati, tools/geotag.json sudah ada
node tools/generate-data.js                     # menulis 5 GeoJSON ke data/
```

## Struktur repository

```
brokenroad/
├── index.html, about.html   Halaman WebGIS
├── css/style.css
├── js/                      app.js (data, filter, prioritas), map.js (layer Leaflet), anim.js
├── assets/foto/             502 foto survei (WebP) sebagai sample dataset
├── data/                    5 GeoJSON yang dibaca WebGIS
├── tools/                   Script pengolahan data (xlsx-to-json.py, generate-data.js) dan input-nya
├── screenshots/             Tangkapan layar untuk README
└── requirements.txt         Dependensi Python
```

Dataset lengkap (±750 MB, foto asli dan `Data_Geotag_*.xlsx`) tidak disimpan di repository: [isi link Google Drive].

## Status data

| Data | Status |
|---|---|
| Koordinat, foto, arah, kecamatan, tanggal | **Asli**, dari survei lapangan |
| Jenis dan tingkat kerusakan | **Asli**, penilaian manual dari foto (rubrik visual berbasis PCI) |
| `prediksi_*`, `peluang_parah` | **Asli**, keluaran model ML |
| Kemacetan, posisi fasilitas publik, jalur alternatif | **Simulasi** (dibuat acak) |
| `skor_saw`, `kelas_prioritas` | **Ilustratif**, karena memakai kriteria yang masih simulasi |

Peta titik kerusakan memakai data asli. Peringkat prioritas ruas belum bisa dipakai sebagai hasil analisis.

## Metode prioritas (SAW)

Setiap ruas ±500 m dinilai dengan 5 kriteria berskala 1–3.

| Kode | Kriteria | Bobot |
|---|---|---|
| K1 | Tingkat kerusakan terparah | 0,35 |
| K2 | Jumlah titik kerusakan | 0,15 |
| K3 | Tingkat kemacetan | 0,20 |
| K4 | Fasilitas publik dalam radius 200 m | 0,15 |
| K5 | Tambahan jarak jalur alternatif | 0,15 |

Skor = Σ (bobot × nilai). **Tinggi** jika skor ≥ 2,3, **Sedang** jika ≥ 1,7, selain itu **Rendah**.

## Machine learning

Model dilatih terpisah. Repository ini hanya memuat hasil prediksinya (`tools/ml-kerusakan.geojson`).

- **Model:** EfficientNet-B0 pretrained ImageNet, *incremental fine-tuning* 3 tahap, input 192×512 px.
- **Evaluasi:** data dibagi 64/16/20 (train/val/test) tanpa kebocoran antar foto berurutan, diulang dengan 3 seed.

| Model | Akurasi test | F1 macro |
|---|---|---|
| Jenis kerusakan | 0,765 ± 0,035 | 0,749 ± 0,029 |
| Tingkat kerusakan | 0,716 ± 0,023 | 0,700 ± 0,055 |

Kesalahan paling banyak terjadi antara tingkat **Ringan dan Sedang**, dan antara jenis **Tambalan dan Lubang**. Di WebGIS tingkat tertinggi disebut **Berat**, sedangkan di file hasil ML disebut **Parah**.

## Keterbatasan

- Rubrik tingkat kerusakan hanya visual. Kedalaman lubang tidak bisa diukur dari foto.
- Foto tingkat Parah sedikit (52 dari 502), sehingga hasil kelas ini bervariasi antar seed.
- Model belum diuji di ruas jalan lain.
- Sebagian atribut WebGIS masih simulasi (lihat [Status data](#status-data)).

## Konfigurasi dan dependensi

- **Credential:** tidak memakai API key atau password, jadi `.env` tidak diperlukan.
- **Database:** tidak dipakai. Semua data berupa GeoJSON dan JSON.
- **Konfigurasi:** path data di `js/app.js` (objek `DATA`), bobot SAW di `tools/generate-data.js`.
- **Dependensi:** Python 3 dengan `requirements.txt`, Node.js 18+ tanpa paket npm, dan browser modern.

## Referensi

- Winanjaya, R., Damanik, I. S., & Kamil, M. *Application of EfficientNet Transfer Learning with Incremental Fine-Tuning for Road Damage Detection.* AISM, UIN Syarif Hidayatullah Jakarta. DOI: [10.15408/aism.v9i1.50124](https://doi.org/10.15408/aism.v9i1.50124)
- ASTM D6433, *Standard Practice for Roads and Parking Lots Pavement Condition Index Surveys.*
- Tan, M., & Le, Q. V. (2019). *EfficientNet: Rethinking Model Scaling for Convolutional Neural Networks.* ICML.
- Peta dasar © OpenStreetMap contributors, citra © Esri.
