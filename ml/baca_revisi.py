"""Salin isian kolom 'Tingkat baru' di revisi_tingkat.xlsx ke kolom tingkat_cek di label_kerusakan.csv."""
import csv
import os

from openpyxl import load_workbook

BASE = os.path.dirname(os.path.abspath(__file__))
XLSX = os.path.join(BASE, "revisi_tingkat.xlsx")
CSV = os.path.join(BASE, "label_kerusakan.csv")
T = {"Ringan", "Sedang", "Parah"}

if not os.path.exists(XLSX):
    raise SystemExit("revisi_tingkat.xlsx tidak ada - dilewati.")

ws = load_workbook(XLSX, data_only=True).active
baru = {}
for r in ws.iter_rows(min_row=2, values_only=True):
    if r[2] and r[5]:
        v = str(r[5]).strip().capitalize()
        if v not in T:
            print(f"  [lewati] {r[2]}: '{r[5]}' bukan Ringan/Sedang/Parah")
            continue
        baru[str(r[2])] = v

rows = list(csv.DictReader(open(CSV, encoding="utf-8-sig")))
ubah = []
for r in rows:
    if r["file"] in baru:
        lama = r["tingkat_cek"].strip() or r["tingkat"]
        if baru[r["file"]] != lama:
            r["tingkat_cek"] = "" if baru[r["file"]] == r["tingkat"] else baru[r["file"]]
            ubah.append(f"{r['file']} ({r['folder_baru']}): {lama} -> {baru[r['file']]}")
with open(CSV, "w", newline="", encoding="utf-8-sig") as fh:
    w = csv.DictWriter(fh, fieldnames=rows[0].keys()); w.writeheader(); w.writerows(rows)

print(f"{len(ubah)} label tingkat diubah:")
for u in ubah:
    print("  " + u)
