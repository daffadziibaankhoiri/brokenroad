"""Ringkas semua run di folder hasil/: rata-rata +- std per jenis model."""
import glob
import json
import os
import statistics as st

BASE = os.path.dirname(os.path.abspath(__file__))
grup = {}
for c in sorted(glob.glob(os.path.join(BASE, "hasil", "*", "config.json"))):
    j = json.load(open(c))
    nama = os.path.basename(os.path.dirname(c))
    jenis = nama.split("b0_")[0].rstrip("_") or "jenis"
    key = f"{jenis:9s} {j['size']}"
    grup.setdefault(key, []).append((j.get("seed"), j["test_acc"], j["test_f1_macro"], nama))

def ms(x):
    return f"{st.mean(x):.3f} +- {st.stdev(x):.3f}" if len(x) > 1 else f"{x[0]:.3f}"

print(f"{'model':20s} {'n':>2s}  {'akurasi':>16s}  {'F1 macro':>16s}")
for k, v in grup.items():
    print(f"{k:20s} {len(v):2d}  {ms([a for _, a, _, _ in v]):>16s}  {ms([f for _, _, f, _ in v]):>16s}")
print("\nCatatan: kalau seed yang sama di-run dua kali (mis. sebelum & sesudah revisi label),"
      " hapus/pindahkan folder run lama dari hasil/ supaya tidak ikut dihitung.")
