"""Susun ulang folder dataset_klasifikasi berdasarkan label_kerusakan.csv.

Cara pakai setelah kamu cek label:
  1. Buka label_kerusakan.csv (Excel), isi kolom `label_cek` kalau labelku salah
     (isi: Lubang / Retak / Tambalan / Buang). Kosongkan kalau labelnya sudah benar.
  2. Jalankan:  python susun_folder.py
Foto akan dipindah ke folder kelas yang benar. Foto asli di folder Dataset tidak diubah.
"""
import csv
import os
import shutil

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)  # folder GeoInformatika
OUT = os.path.join(BASE, "dataset_klasifikasi")
FOLDER = {"Lubang": "Lubang", "Retak": "Retak", "Tambalan": "Tambalan",
          "Ragu": "_Ragu", "Buang": "_Buang"}

for f in FOLDER.values():
    os.makedirs(os.path.join(OUT, f), exist_ok=True)

with open(os.path.join(BASE, "label_kerusakan.csv"), newline="", encoding="utf-8-sig") as fh:
    rows = list(csv.DictReader(fh))

hitung = {}
for r in rows:
    label = (r.get("label_cek") or "").strip().capitalize() or r["label"]
    if label not in FOLDER:
        print(f"[LEWATI] {r['file']}: label '{label}' tidak dikenal")
        continue
    nama = r["file"] + ".jpg"
    tujuan = os.path.join(OUT, FOLDER[label], nama)
    sekarang = [os.path.join(OUT, d, nama) for d in FOLDER.values()
                if os.path.exists(os.path.join(OUT, d, nama))]
    if tujuan in sekarang:
        pass
    elif sekarang:
        shutil.move(sekarang[0], tujuan)
    else:
        shutil.copy2(os.path.join(ROOT, r["path_asli"]), tujuan)
    hitung[label] = hitung.get(label, 0) + 1

print("Jumlah per kelas:", hitung)
