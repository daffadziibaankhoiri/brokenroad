"""Hitung kesepakatan label tingkat: label awal vs label buta kamu.

1. Isi kolom "Tingkat kamu" di uji_ulang_tingkat.xlsx (atau .csv) TANPA melihat label_kerusakan.csv.
2. Jalankan:  python hitung_kesepakatan.py
"""
import csv
import os

from sklearn.metrics import cohen_kappa_score, confusion_matrix

BASE = os.path.dirname(os.path.abspath(__file__))
T = ["Ringan", "Sedang", "Parah"]
lab = {r["file"]: r for r in csv.DictReader(open(os.path.join(BASE, "label_kerusakan.csv"), encoding="utf-8-sig"))}
xlsx = os.path.join(BASE, "uji_ulang_tingkat.xlsx")
if os.path.exists(xlsx):
    from openpyxl import load_workbook
    ws = load_workbook(xlsx, data_only=True).active
    uji = [{"file": str(r[2]), "tingkat_kamu": str(r[4] or "")} for r in ws.iter_rows(min_row=2, values_only=True) if r[2]]
else:
    uji = list(csv.DictReader(open(os.path.join(BASE, "uji_ulang_tingkat.csv"), encoding="utf-8-sig")))
uji = [r for r in uji if r["tingkat_kamu"].strip()]
if not uji:
    raise SystemExit("Kolom 'Tingkat kamu' masih kosong.")

a = [lab[r["file"]]["tingkat"] for r in uji]          # label awal
b = [r["tingkat_kamu"].strip().capitalize() for r in uji]
print(f"Foto dibandingkan: {len(uji)}")
print(f"Persentase sama : {sum(x == y for x, y in zip(a, b)) / len(uji):.0%}")
print(f"Cohen's kappa   : {cohen_kappa_score(a, b, labels=T):.2f}   (>0.8 sangat baik, 0.6-0.8 baik, <0.6 lemah)")
print(f"Kappa berbobot  : {cohen_kappa_score(a, b, labels=T, weights='linear'):.2f}   (salah 1 tingkat dihukum lebih ringan)")
print("\nBaris = label awal, kolom = label kamu")
print("          " + " ".join(f"{t:>7s}" for t in T))
for t, row in zip(T, confusion_matrix(a, b, labels=T)):
    print(f"  {t:7s} " + " ".join(f"{v:7d}" for v in row))

aa = ["Ringan" if x == "Ringan" else "Sedang+Parah" for x in a]
bb = ["Ringan" if x == "Ringan" else "Sedang+Parah" for x in b]
print(f"\nKalau digabung 2 kelas (Ringan vs Sedang+Parah): kappa {cohen_kappa_score(aa, bb):.2f}")
