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
    <td colspan="2"><img src="screenshots/map3d.png" alt="Peta 3D bangunan fasilitas publik dengan model hotel bertingkat di Jl. A. Yani" width="860"></td>
  </tr>
</table>

## Fitur

- 502 titik kerusakan dari survei lapangan bergeotag, lengkap dengan foto yang bisa diperbesar.
- Jenis kerusakan (Lubang, Retak, Tambalan) dan tingkat kerusakan (Ringan, Sedang, Berat).
- Filter per arah, tingkat, wilayah, dan pencarian ID, jenis, atau alamat.
- 110 elemen jaringan dari OSM (simpang, lampu lalu lintas, U-turn, bundaran) dan 106 fasilitas publik, masing-masing dengan zona 100 m.
- Garis hubungan antara setiap titik kerusakan dan elemen atau fasilitas dalam radius 100 m.
- Tombol **lokasi saya**: menampilkan posisi pengguna di peta dan daftar kerusakan dalam radius 200 m, 500 m, atau 1 km, diurutkan dari yang terdekat. Lokasi hanya diproses di browser dan tidak dikirim ke server.
- Tampilan 3D fasilitas publik: saat layer fasilitas menyala, tombol **Lihat bangunan 3D** membuka peta miring berisi model bangunan sesuai kelompoknya (masjid berkubah, SPBU berkanopi, hotel bertingkat, dan seterusnya). Bangunan menghadap jalan dan bisa diklik untuk melihat detail. Titik kerusakan di peta 3D memakai popup yang sama dengan peta 2D (foto bisa diperbesar, panah sebelumnya/berikutnya per arah).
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
├── js/                      app.js (data, filter, daftar, detail), map.js (layer Leaflet), map3d.js (peta 3D), anim.js
├── assets/foto/             502 foto survei (WebP) sebagai sample dataset
├── data/                    GeoJSON hasil ekspor QGIS, satu file per layer
├── ml/                      Script pengolahan data foto (machine learning) dan label_kerusakan.csv
└── screenshots/             Tangkapan layar untuk README
```

Dataset lengkap (±750 MB, foto asli dan `Data_Geotag_*.xlsx`) dan file model `.pt` tidak disimpan di repository: [isi link Google Drive].

## Data

Semua layer di `data/` diolah dan diekspor dari QGIS 3.x (WGS 84). Daftar kolom tiap layer ada di `data/daftar_layer.json`.

| File | Isi | Fitur |
|---|---|---|
| `Titik_Kerusakan.geojson` | Titik survei: jenis, tingkat, foto, alamat, prediksi ML, elemen terdekat | 502 |
| `Jalan_AYani_OSM.geojson` | Ruas Jl. A. Yani Km 0–24 dari OSM | 58 |
| `Elemen_Jaringan.geojson` | Simpang, lampu lalu lintas, U-turn, bundaran (OSM) | 110 |
| `Fasilitas_Publik.geojson` | Fasilitas umum di sepanjang koridor | 106 |
| `Zona_Elemen_100m.geojson`, `Zona_Fasilitas_100m.geojson` | Buffer 100 m | 110, 106 |
| `Hubungan_Kerusakan_Elemen.geojson`, `Hubungan_Kerusakan_Fasilitas.geojson` | Garis titik ke elemen/fasilitas ≤ 100 m | 275, 423 |
| `kelompok_fasilitas.csv` | Kelompok bangunan tiap fasilitas (16 kelompok) untuk model 3D. Bukan dari QGIS; dicocokkan lewat `id_fasilitas` | 106 |
| `rute_survei.geojson` | Rute survei, dipakai untuk mengurutkan tombol sebelumnya/berikutnya di popup (tidak digambar) | 1 |

Untuk memperbarui peta, cukup ganti file di `data/` dengan ekspor QGIS yang baru, dengan nama file dan kolom yang sama. Fasilitas baru perlu ditambahkan juga ke `kelompok_fasilitas.csv`; tanpa baris di sana, model 3D-nya memakai bentuk kantor.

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
- **Konfigurasi:** daftar file data ada di `js/app.js` (objek `FILES`, dan `LAZY` untuk zona 100 m yang baru dimuat saat layernya dinyalakan). Hyperparameter ML berupa argumen `ml/train.py`.
- **Dependensi:** tidak ada instalasi. Leaflet 1.9.4 dan GSAP 3.12 dimuat dari CDN, begitu juga MapLibre GL 4.7 dan three.js r169 yang baru diunduh saat tampilan 3D dibuka, jadi cukup browser modern dan Python (atau server statis lain) untuk menjalankan server lokal. Dependensi script ML ada di `ml/requirements.txt`, ditambah PyTorch.

## Referensi

- Winanjaya, R., Damanik, I. S., & Kamil, M. *Application of EfficientNet Transfer Learning with Incremental Fine-Tuning for Road Damage Detection.* AISM, UIN Syarif Hidayatullah Jakarta. DOI: [10.15408/aism.v9i1.50124](https://doi.org/10.15408/aism.v9i1.50124)
- ASTM D6433, *Standard Practice for Roads and Parking Lots Pavement Condition Index Surveys.*
- Tan, M., & Le, Q. V. (2019). *EfficientNet: Rethinking Model Scaling for Convolutional Neural Networks.* ICML.
- Peta dasar © OpenStreetMap contributors, citra © Esri, peta vektor 3D © OpenFreeMap dan OpenMapTiles.
