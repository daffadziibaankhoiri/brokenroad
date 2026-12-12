"""Susun folder dataset_tingkat (Ringan / Sedang / Parah) dari label_kerusakan.csv.

Cara pakai setelah kamu cek label tingkat:
  1. Buka label_kerusakan.csv, isi kolom `tingkat_cek` kalau label tingkatku salah
     (isi: Ringan / Sedang / Parah). Kosongkan kalau sudah benar.
  2. Jalankan:  python susun_tingkat.py
Foto disalin dari dataset_klasifikasi (jenis) ke dataset_tingkat/<tingkat>.
"""
import csv
import os
import shutil

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, "dataset_klasifikasi")
OUT = os.path.join(BASE, "dataset_tingkat")
TINGKAT = ["Ringan", "Sedang", "Parah"]
for t in TINGKAT:
    os.makedirs(os.path.join(OUT, t), exist_ok=True)

with open(os.path.join(BASE, "label_kerusakan.csv"), newline="", encoding="utf-8-sig") as fh:
    rows = list(csv.DictReader(fh))

lokasi = {}
for jenis in os.listdir(SRC):
    d = os.path.join(SRC, jenis)
    if os.path.isdir(d):
        for f in os.listdir(d):
            lokasi[f] = os.path.join(d, f)

hitung = {}
for r in rows:
    t = (r.get("tingkat_cek") or "").strip().capitalize() or (r.get("tingkat") or "").strip()
    nama = r["file"] + ".jpg"
    if t not in TINGKAT or nama not in lokasi:
        continue
    tujuan = os.path.join(OUT, t, nama)
    sekarang = [os.path.join(OUT, x, nama) for x in TINGKAT if os.path.exists(os.path.join(OUT, x, nama))]
    if tujuan in sekarang:
        pass
    elif sekarang:
        shutil.move(sekarang[0], tujuan)
    else:
        shutil.copy2(lokasi[nama], tujuan)
    hitung[t] = hitung.get(t, 0) + 1

print("Jumlah per tingkat:", hitung)
