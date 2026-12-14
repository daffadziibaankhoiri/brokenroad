<p align="center">
  <img src="assets/readme-banner.svg" alt="BrokenRoad" width="760">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Leaflet-1.9.4-199900?logo=leaflet&logoColor=white" alt="Leaflet">
  <img src="https://img.shields.io/badge/JavaScript-ES2020-F7DF1E?logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white" alt="HTML5">
  <img src="https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white" alt="CSS3">
  <img src="https://img.shields.io/badge/MapLibre_GL-4.7-396CB2?logo=maplibre&logoColor=white" alt="MapLibre GL">
  <img src="https://img.shields.io/badge/three.js-r169-000000?logo=threedotjs&logoColor=white" alt="three.js">
  <img src="https://img.shields.io/badge/GSAP-3.12-88CE02?logo=greensock&logoColor=black" alt="GSAP">
  <img src="https://img.shields.io/badge/QGIS-3.x-589632?logo=qgis&logoColor=white" alt="QGIS">
  <img src="https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/PyTorch-EfficientNet--B0-EE4C2C?logo=pytorch&logoColor=white" alt="PyTorch">
</p>

WebGIS untuk memetakan kerusakan jalan di koridor **Jl. A. Yani, Banjarmasin–Banjarbaru (Km 0–24)**, arah pergi dan pulang. Jenis dan tingkat kerusakan diklasifikasikan dengan model *machine learning*.

**Demo:** [brokenroad.daffalx.my.id](https://brokenroad.daffalx.my.id)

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
  <tr>
    <th colspan="2">Tampilan 3D fasilitas publik</th>
  </tr>
  <tr>
    <td colspan="2"><img src="screenshots/map3d.png" alt="Peta 3D Masjid Nurul Huda dengan zona 50 m dan lampu lalu lintas di simpang Jl. A. Yani" width="860"></td>
  </tr>
  <tr>
    <th colspan="2">Peta cetak dari QGIS (layout A3)</th>
  </tr>
  <tr>
    <td colspan="2"><img src="assets/layout/peta-utama-1200.webp" alt="Layout A3 peta kerusakan Jalan A. Yani Km 0-24 dengan legenda dan tabel sumber data" width="860"></td>
  </tr>
</table>

## Fitur

- 502 titik kerusakan dari survei lapangan bergeotag, lengkap dengan foto yang bisa diperbesar.
- Jenis kerusakan (Lubang, Retak, Tambalan) dan tingkat kerusakan (Ringan, Sedang, Berat).
- Panel **Lapisan Peta** untuk menyalakan layer dan memilih peta dasar, serta kotak **Legenda** di kiri bawah peta.
- Filter per arah, tingkat, wilayah, dan pencarian ID, jenis, atau alamat.
- 172 elemen jaringan dari OSM (102 simpang, 18 lampu lalu lintas, 49 U-turn, 3 bundaran) dan 45 fasilitas publik, masing-masing dengan zona 50 m.
- Garis hubungan antara setiap titik kerusakan dan elemen atau fasilitas dalam radius 50 m.
- 18 rute jalan alternatif bila satu ruas Jl. A. Yani ditutup, lengkap dengan panjang rute dan tambahan jaraknya.
- Batas 7 wilayah kecamatan; wilayah yang dipilih di filter ikut disorot di peta.
- Tombol **lokasi saya**: menampilkan posisi pengguna di peta dan daftar kerusakan dalam radius 200 m, 500 m, atau 1 km, diurutkan dari yang terdekat. Lokasi hanya diproses di browser dan tidak dikirim ke server.
- Tampilan 3D fasilitas publik: saat layer fasilitas menyala, tombol **Lihat bangunan 3D** membuka peta miring berisi model bangunan sesuai kelompoknya (masjid berkubah, halte, rumah sakit, kantor pemerintah, dan seterusnya). Bangunan menghadap jalan dan bisa diklik untuk melihat detail. Peta 3D juga menampilkan zona 50 m tiap fasilitas dan 18 lampu lalu lintas beserta zonanya; keduanya bisa dimatikan dari legenda 3D. Titik kerusakan di peta 3D memakai popup yang sama dengan peta 2D.
- Popup titik kerusakan: foto bisa diperbesar, dan panah sebelumnya/berikutnya menyusuri titik per arah. Peta ikut bergeser agar titik berikutnya tetap terlihat, juga saat peta sedang di-zoom.
- Halaman **Tentang Kami** memuat lima peta cetak hasil layout QGIS (A3): satu peta lengkap dan empat peta tematik (kerusakan jalan, elemen jaringan, fasilitas publik, jalan alternatif). Gambar memakai WebP 640/1200/2600 px yang dipilih sesuai lebar layar, dan bisa diklik untuk dilihat ukuran penuh.
- Perbandingan label manual dengan prediksi model *machine learning* di setiap titik.

## Menjalankan WebGIS

Halaman ini statis dan tidak perlu *build*. GeoJSON dimuat dengan `fetch()`, jadi halaman harus dibuka lewat server lokal, bukan dengan klik dua kali `index.html`.

```bash
python -m http.server 8000
```

Lalu buka `http://localhost:8000`. Fitur lokasi hanya berjalan di `localhost` atau lewat HTTPS, sesuai aturan browser untuk geolokasi. Bisa juga memakai `npx serve .` atau ekstensi **Live Server** di VS Code. Dibutuhkan koneksi internet untuk Leaflet, GSAP, MapLibre, three.js, dan peta dasar.

## Struktur repository

```
brokenroad/
├── index.html, about.html   Halaman WebGIS
├── css/style.css
├── js/                      app.js (data, filter, daftar, detail), map.js (layer Leaflet), map3d.js (peta 3D), about.js (lightbox peta cetak), anim.js
├── assets/foto/             502 foto survei (WebP) sebagai sample dataset
├── assets/layout/           5 peta cetak QGIS (WebP 640, 1200, dan 2600 px) untuk halaman Tentang Kami
├── data/                    GeoJSON hasil ekspor QGIS, satu file per layer
├── ml/                      Script pengolahan data foto (machine learning) dan label_kerusakan.csv
└── screenshots/             Tangkapan layar untuk README
```

Foto di `assets/foto/` sudah dikompresi ke WebP. Dataset tanpa kompresi (502 foto JPG, ±750 MB, dipisah ke folder `Pergi` dan `Pulang`) ada di Google Drive: [Dataset Kerusakan Jalan](https://drive.google.com/drive/folders/1DXhAAcJW2Bm8kaJGKSvWQQJgCyT0Y_8q?usp=sharing). File model `.pt` tidak disimpan di repository.

## Data

Semua layer di `data/` diolah dan diekspor dari QGIS 3.x (WGS 84). Daftar kolom tiap layer ada di `data/daftar_layer.json`.

| File | Isi | Fitur |
|---|---|---|
| `Titik_Kerusakan.geojson` | Titik survei: jenis, tingkat, foto, alamat, prediksi ML, elemen terdekat | 502 |
| `Jalan_AYani_OSM.geojson` | Ruas Jl. A. Yani Km 0–24 dari OSM | 60 |
| `Elemen_Jaringan.geojson` | Simpang, lampu lalu lintas, U-turn, bundaran (OSM); lampu lalu lintas juga digambar di peta 3D | 172 |
| `Fasilitas_Publik.geojson` | Fasilitas publik di sepanjang koridor; kolom `kelompok_bangunan` menentukan model 3D | 45 |
| `Zona_Elemen_50m.geojson`, `Zona_Fasilitas_50m.geojson` | Buffer 50 m | 172, 45 |
| `Hubungan_Kerusakan_Elemen.geojson`, `Hubungan_Kerusakan_Fasilitas.geojson` | Garis titik ke elemen/fasilitas ≤ 50 m | 266, 25 |
| `Jalan_Alternatif.geojson` | Rute pengganti untuk tiap ruas yang ditutup (`id_tutup`); satu garis tanpa atribut tidak digambar | 19 (18 digambar) |
| `Batas_Wilayah.geojson` | Batas kecamatan yang dilalui koridor | 7 |
| `rute_survei.geojson` | Rute survei, dipakai untuk mengurutkan tombol sebelumnya/berikutnya di popup (tidak digambar) | 1 |

Untuk memperbarui peta, cukup ganti file di `data/` dengan ekspor QGIS yang baru, dengan nama file dan kolom yang sama. Fasilitas tanpa `kelompok_bangunan` memakai model kantor di tampilan 3D.

Peta cetak di `assets/layout/` dibuat dari PDF layout QGIS. Kalau layout diekspor ulang, render ulang PDF-nya menjadi WebP dengan lebar 640, 1200, dan 2600 px dan nama file yang sama.

## Machine learning

Script ada di folder `ml/`: penyusunan dataset dari `label_kerusakan.csv`, training (`train.py`), dan prediksi semua foto (`buat_peta.py`). Hasil prediksinya sudah digabung ke `Titik_Kerusakan.geojson` (kolom `jenis_pred`, `tingkat_pred`, `p_parah`), jadi WebGIS tidak perlu menjalankan model.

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
- Ukuran kerusakan (`panjang_m`, `lebar_m`, `kedalaman_cm`) belum diisi.

## Konfigurasi dan dependensi

- **Credential:** tidak memakai API key atau password, jadi `.env` tidak diperlukan. Peta dasar 3D dari OpenFreeMap juga tanpa key.
- **Database:** tidak dipakai. Semua data berupa file GeoJSON.
- **Konfigurasi:** daftar file data ada di `js/app.js` (objek `FILES`, dan `LAZY` untuk zona 50 m, batas wilayah, dan jalan alternatif yang baru dimuat saat layernya dinyalakan). Hyperparameter ML berupa argumen `ml/train.py`.
- **Dependensi:** tidak ada instalasi. Leaflet 1.9.4 dan GSAP 3.12 dimuat dari CDN, begitu juga MapLibre GL 4.7 dan three.js r169 yang baru diunduh saat tampilan 3D dibuka, jadi cukup browser modern dan Python (atau server statis lain) untuk menjalankan server lokal. Dependensi script ML ada di `ml/requirements.txt`, ditambah PyTorch.

## Referensi

- Winanjaya, R., Damanik, I. S., & Kamil, M. *Application of EfficientNet Transfer Learning with Incremental Fine-Tuning for Road Damage Detection.* AISM, UIN Syarif Hidayatullah Jakarta. DOI: [10.15408/aism.v9i1.50124](https://doi.org/10.15408/aism.v9i1.50124)
- ASTM D6433, *Standard Practice for Roads and Parking Lots Pavement Condition Index Surveys.*
- Tan, M., & Le, Q. V. (2019). *EfficientNet: Rethinking Model Scaling for Convolutional Neural Networks.* ICML.
- Peta dasar © OpenStreetMap contributors, citra © Esri, peta vektor 3D © OpenFreeMap dan OpenMapTiles.
