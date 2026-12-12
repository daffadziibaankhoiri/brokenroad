"""Buat dataset_tingkat2 (Tidak_Parah / Parah) dari dataset_tingkat.
Jalankan lagi setiap kali dataset_tingkat berubah:  python susun_tingkat2.py
"""
import os
import shutil

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, "dataset_tingkat")
OUT = os.path.join(BASE, "dataset_tingkat2")
PETA = {"Ringan": "Tidak_Parah", "Sedang": "Tidak_Parah", "Parah": "Parah"}

if os.path.exists(OUT):
    shutil.rmtree(OUT)
for k in set(PETA.values()):
    os.makedirs(os.path.join(OUT, k))
hitung = {}
for asal, tujuan in PETA.items():
    for f in os.listdir(os.path.join(SRC, asal)):
        shutil.copy2(os.path.join(SRC, asal, f), os.path.join(OUT, tujuan, f))
        hitung[tujuan] = hitung.get(tujuan, 0) + 1
print("Jumlah:", hitung)
