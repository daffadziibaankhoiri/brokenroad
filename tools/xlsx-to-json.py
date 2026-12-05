# Gabung Data_Geotag_*.xlsx dari folder Dataset ke tools/geotag.json (dipakai generate-data.js).
# Jalankan: python tools/xlsx-to-json.py [folder_dataset]   (default: ../Dataset di sebelah proyek)
import glob, json, os, sys
import openpyxl

here = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', '..', 'Dataset')
rows = []
for f in sorted(glob.glob(os.path.join(src, '**', 'Data_Geotag_*.xlsx'), recursive=True)):
    ws = openpyxl.load_workbook(f, data_only=True).active
    for r in ws.iter_rows(min_row=2, values_only=True):
        no, arah, foto, _, lat, lon, tgl, _jam, kec, _alamat, cat = r
        if lat is None or lon is None:
            continue
        if cat and 'salah geocode' in cat and rows:
            kec = rows[-1]['kecamatan']  # catatan survei: kecamatan dari aplikasi keliru, pakai titik sebelumnya
        rows.append({'no': no, 'arah': arah, 'foto': foto, 'lat': float(lat), 'lon': float(lon),
                     'tanggal': tgl.strftime('%Y-%m-%d') if tgl else None, 'kecamatan': kec})
assert rows, f'Tidak ada data di {src}'
json.dump(rows, open(os.path.join(here, 'geotag.json'), 'w'), indent=0)
print(f'{len(rows)} titik -> tools/geotag.json')
