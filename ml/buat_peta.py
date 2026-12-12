"""Prediksi semua foto + buat peta sebaran kerusakan jalan.

Memakai 2 model terbaik (dipilih otomatis dari val F1 tertinggi di folder hasil/):
  - jenis      : Lubang / Retak / Tambalan
  - tingkat    : Ringan / Sedang / Parah

Cara pakai (env `jalan`):
  python buat_peta.py

Hasil di ML/peta/:
  hasil_prediksi.csv     tabel lengkap (label manual + prediksi + koordinat)
  kerusakan.geojson      untuk QGIS / ArcGIS
  peta_kerusakan.html    peta interaktif, buka langsung di browser
  ringkasan_segmen.csv            jumlah kerusakan per segmen KM (label manual -> untuk laporan)
  ringkasan_segmen_prediksi.csv   sama, tapi dari prediksi model
"""
import csv
import glob
import html
import json
import os
from collections import Counter, defaultdict

import torch
import torch.nn as nn
from PIL import Image
from torchvision import transforms
from torchvision.models import efficientnet_b0

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
OUT = os.path.join(BASE, "peta")
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]


def pilih_model(prefix, size="192x512"):
    """Run dengan val F1 terbaik. prefix '' = model jenis."""
    kandidat = []
    for c in glob.glob(os.path.join(BASE, "hasil", "*", "config.json")):
        nama = os.path.basename(os.path.dirname(c))
        pre = nama.split("b0_")[0]
        j = json.load(open(c))
        if pre == prefix and j["size"] == size:
            kandidat.append((j["best_val_f1"], nama))
    if not kandidat:
        raise SystemExit(f"Tidak ada run '{prefix}b0_{size}' di folder hasil/. Training dulu.")
    f1, nama = max(kandidat)
    print(f"  {prefix or 'jenis_':10s} -> {nama} (val F1 {f1:.3f})")
    return os.path.join(BASE, "hasil", nama, "model_terbaik.pt"), nama


def muat(path, device):
    ck = torch.load(path, map_location=device)
    m = efficientnet_b0(weights=None)
    m.classifier = nn.Sequential(nn.Dropout(0.3), nn.Linear(m.classifier[1].in_features, len(ck["kelas"])))
    m.load_state_dict(ck["state_dict"])
    tf = transforms.Compose([transforms.Resize(tuple(ck["size"])), transforms.ToTensor(), transforms.Normalize(MEAN, STD)])
    return m.to(device).eval(), ck["kelas"], tf


def buka(path, lebar=768):
    # sama dengan preprocessing saat training (cache 768px)
    im = Image.open(path)
    im.draft("RGB", (lebar, lebar))
    im = im.convert("RGB")
    im.thumbnail((lebar, lebar))
    return im


def main():
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device: {device}\nModel yang dipakai:")
    models = {}
    for key, pre in [("jenis", ""), ("tingkat", "tingkat_")]:
        p, nama = pilih_model(pre)
        models[key] = muat(p, device) + (nama,)

    # data test tiap model -> untuk menandai foto yang ikut dipakai training
    dipakai_latih = {}
    for key, (_, _, _, nama) in models.items():
        sp = os.path.join(BASE, "hasil", nama, "split.csv")
        dipakai_latih[key] = {r["file"][:-4] for r in csv.DictReader(open(sp)) if r["bagian"] != "test"}

    rows = list(csv.DictReader(open(os.path.join(BASE, "label_kerusakan.csv"), encoding="utf-8-sig")))
    os.makedirs(OUT, exist_ok=True)
    hasil = []
    with torch.no_grad():
        for i, r in enumerate(rows, 1):
            path = os.path.join(ROOT, r["path_asli"])
            if not os.path.exists(path):
                print("  [lewati, foto tidak ada]", r["path_asli"]); continue
            im = buka(path)
            out = {}
            for key, (m, kelas, tf, _) in models.items():
                p = torch.softmax(m(tf(im).unsqueeze(0).to(device)), 1)[0].cpu()
                out[key] = (kelas[int(p.argmax())], float(p.max()), {k: float(v) for k, v in zip(kelas, p)})
            jenis_manual = r.get("folder_baru") or r["label"]
            tingkat_manual = (r.get("tingkat_cek") or "").strip() or r.get("tingkat", "")
            try:
                lat, lon = float(r["Latitude"]), float(r["Longitude"])
            except (TypeError, ValueError):
                lat = lon = None
            hasil.append({
                "file": r["file"], "segmen": r["segmen"], "arah": r["arah"], "lat": lat, "lon": lon,
                "jenis_manual": jenis_manual, "tingkat_manual": tingkat_manual,
                "jenis_pred": out["jenis"][0], "jenis_conf": round(out["jenis"][1], 3),
                "tingkat_pred": out["tingkat"][0], "tingkat_conf": round(out["tingkat"][1], 3),
                "p_parah": round(out["tingkat"][2].get("Parah", 0.0), 3),
                "dipakai_training": r["file"] in dipakai_latih["jenis"] or r["file"] in dipakai_latih["tingkat"],
                "path_asli": r["path_asli"],
            })
            if i % 50 == 0:
                print(f"  {i}/{len(rows)} foto")

    # ---- CSV
    with open(os.path.join(OUT, "hasil_prediksi.csv"), "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=hasil[0].keys()); w.writeheader(); w.writerows(hasil)

    # ---- GeoJSON
    fitur = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [h["lon"], h["lat"]]},
              "properties": {k: v for k, v in h.items() if k not in ("lat", "lon")}}
             for h in hasil if h["lat"] is not None]
    with open(os.path.join(OUT, "kerusakan.geojson"), "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": fitur}, fh, ensure_ascii=False)

    # ---- ringkasan per segmen: versi label manual (untuk laporan) dan versi prediksi model
    kolom = ["segmen", "total"] + [f"{j}-{t}" for j in ["Lubang", "Retak", "Tambalan"]
                                   for t in ["Ringan", "Sedang", "Parah"]]
    for sumber, nama_file in [("manual", "ringkasan_segmen.csv"), ("pred", "ringkasan_segmen_prediksi.csv")]:
        seg = defaultdict(Counter)
        for h in hasil:
            seg[h["segmen"]][f"{h['jenis_' + sumber]}-{h['tingkat_' + sumber]}"] += 1
            seg[h["segmen"]]["total"] += 1
        with open(os.path.join(OUT, nama_file), "w", newline="", encoding="utf-8-sig") as fh:
            w = csv.writer(fh); w.writerow(kolom)
            for s in sorted(seg):
                w.writerow([s] + [seg[s][k] for k in kolom[1:]])

    # ---- kecocokan prediksi vs label manual (semua foto, termasuk data training -> optimis)
    cocok_j = sum(h["jenis_pred"] == h["jenis_manual"] for h in hasil) / len(hasil)
    cocok_t = sum(h["tingkat_pred"] == h["tingkat_manual"] for h in hasil) / len(hasil)
    print(f"\nKecocokan dengan label manual (SEMUA foto, termasuk data training - angka ini optimis,"
          f" pakai hasil test untuk laporan): jenis {cocok_j:.0%}, tingkat {cocok_t:.0%}")

    tulis_html(fitur, models)
    print(f"Selesai. {len(fitur)} titik dipetakan -> {OUT}")


def tulis_html(fitur, models):
    info = " | ".join(f"{k}: {v[3]}" for k, v in models.items())
    data = json.dumps({"type": "FeatureCollection", "features": fitur}, ensure_ascii=False)
    halaman = HTML.replace("__DATA__", data).replace("__INFO__", html.escape(info))
    with open(os.path.join(OUT, "peta_kerusakan.html"), "w", encoding="utf-8") as fh:
        fh.write(halaman)


HTML = r"""<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Peta Kerusakan Jalan</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
 html,body,#map{height:100%;margin:0;font-family:system-ui,Segoe UI,sans-serif}
 .panel{position:absolute;top:10px;right:10px;z-index:1000;background:#fff;padding:12px 14px;border-radius:8px;
  box-shadow:0 2px 10px rgba(0,0,0,.25);font-size:13px;width:250px;max-height:92vh;overflow:auto}
 .panel h3{margin:0 0 6px;font-size:15px} .panel h4{margin:10px 0 4px;font-size:12px;color:#555;text-transform:uppercase}
 .panel label{display:block;margin:2px 0;cursor:pointer}
 .dot{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;vertical-align:-1px}
 .stat{font-size:12px;color:#333;margin-top:8px;line-height:1.5}
 .note{font-size:11px;color:#777;margin-top:8px}
 .pop img{width:300px;border-radius:4px;display:block;margin-bottom:6px}
 .pop td{padding:1px 6px 1px 0;font-size:12px}
</style></head><body>
<div id="map"></div>
<div class="panel">
 <h3>Kerusakan Jalan KM 0-24</h3>
 <h4>Sumber label</h4>
 <label><input type="radio" name="src" value="pred" checked> Prediksi model</label>
 <label><input type="radio" name="src" value="manual"> Label manual</label>
 <h4>Jenis</h4>
 <label><input type="checkbox" class="fj" value="Lubang" checked> Lubang (lingkaran)</label>
 <label><input type="checkbox" class="fj" value="Retak" checked> Retak (lingkaran kecil)</label>
 <label><input type="checkbox" class="fj" value="Tambalan" checked> Tambalan (lingkaran putus-putus)</label>
 <h4>Tingkat</h4>
 <label><input type="checkbox" class="ft" value="Ringan" checked><span class="dot" style="background:#2e9e44"></span>Ringan</label>
 <label><input type="checkbox" class="ft" value="Sedang" checked><span class="dot" style="background:#f0a020"></span>Sedang</label>
 <label><input type="checkbox" class="ft" value="Parah" checked><span class="dot" style="background:#d62728"></span>Parah</label>
 <div class="stat" id="stat"></div>
 <div class="note">Prediksi pada foto yang ikut dipakai training cenderung lebih akurat dari kenyataan; akurasi jujur ada di hasil test.<br>
 Model: __INFO__</div>
</div>
<script>
const DATA = __DATA__;
const WARNA = {Ringan:'#2e9e44', Sedang:'#f0a020', Parah:'#d62728'};
const map = L.map('map');
const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,attribution:'&copy; OpenStreetMap'}).addTo(map);
const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:20,attribution:'&copy; Esri'});
L.control.layers({'Peta jalan':osm,'Satelit':sat},null,{position:'topleft'}).addTo(map);
const layer = L.layerGroup().addTo(map);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function foto(p){ return '../../' + p.split('/').map(encodeURIComponent).join('/'); }
function gambar(){
  layer.clearLayers();
  const src = document.querySelector('input[name=src]:checked').value;
  const J = [...document.querySelectorAll('.fj:checked')].map(e=>e.value);
  const T = [...document.querySelectorAll('.ft:checked')].map(e=>e.value);
  const hit = {Ringan:0,Sedang:0,Parah:0}; let n=0;
  const pts=[];
  for (const f of DATA.features){
    const p=f.properties, [lon,lat]=f.geometry.coordinates;
    const j = src==='pred'?p.jenis_pred:p.jenis_manual, t = src==='pred'?p.tingkat_pred:p.tingkat_manual;
    if(!J.includes(j)||!T.includes(t)) continue;
    n++; hit[t]=(hit[t]||0)+1;
    pts.push([lat,lon]);
    const r = j==='Retak'?5:7;
    L.circleMarker([lat,lon],{radius:r,color:'#fff',weight:1,fillColor:WARNA[t]||'#888',fillOpacity:.9,
      dashArray:j==='Tambalan'?'2 2':null}).bindPopup(
      `<div class="pop"><img src="${foto(p.path_asli)}" onerror="this.style.display='none'">
       <b>${esc(p.file)}</b> &middot; ${esc(p.segmen)} &middot; ${esc(p.arah)}<table>
       <tr><td></td><td><b>Model</b></td><td><b>Manual</b></td></tr>
       <tr><td>Jenis</td><td>${esc(p.jenis_pred)} (${Math.round(p.jenis_conf*100)}%)</td><td>${esc(p.jenis_manual)}</td></tr>
       <tr><td>Tingkat</td><td>${esc(p.tingkat_pred)} (${Math.round(p.tingkat_conf*100)}%)</td><td>${esc(p.tingkat_manual)}</td></tr>
       </table>${p.dipakai_training?'<i style="font-size:11px;color:#888">foto ini ikut dipakai training</i>':''}</div>`,
      {maxWidth:320}).addTo(layer);
  }
  document.getElementById('stat').innerHTML =
    `<b>${n}</b> titik ditampilkan<br>Ringan ${hit.Ringan} &middot; Sedang ${hit.Sedang} &middot; Parah ${hit.Parah}`;
  return pts;
}
document.querySelectorAll('input').forEach(e=>e.addEventListener('change',gambar));
const awal = gambar();
if (awal.length) map.fitBounds(awal, {padding:[30,30]}); else map.setView([-3.3,114.6],12);
</script></body></html>
"""

if __name__ == "__main__":
    main()
