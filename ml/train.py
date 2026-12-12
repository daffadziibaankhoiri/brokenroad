"""Training klasifikasi kerusakan jalan: EfficientNet-B0 + incremental fine-tuning.

Alur mengikuti jurnal Winanjaya dkk. (AISM, DOI 10.15408/aism.v9i1.50124):
  Tahap 1  backbone dibekukan, hanya classifier yang dilatih
  Tahap 2  blok-blok akhir EfficientNet dibuka
  Tahap 3  seluruh jaringan dibuka dengan learning rate kecil

Cara pakai (di Anaconda Prompt, env `jalan`):
  python train.py                      # baseline 224x224, sama seperti jurnal
  python train.py --size 192x512       # resolusi lebar, rasio mendekati foto asli
  python train.py --epochs 5 3 3       # percobaan cepat

Hasil disimpan di  ML/hasil/<nama-run>/
"""
import argparse
import csv
import json
import os
import random
import re
import time
from collections import Counter

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms
from torchvision.models import EfficientNet_B0_Weights, efficientnet_b0

BASE = os.path.dirname(os.path.abspath(__file__))
KELAS = ["Lubang", "Retak", "Tambalan"]
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]


# ----------------------------------------------------------------------------- data
def kumpulkan_data(root):
    items = []
    for i, k in enumerate(KELAS):
        for f in sorted(os.listdir(os.path.join(root, k))):
            if f.lower().endswith((".jpg", ".jpeg", ".png")):
                items.append((os.path.join(root, k, f), i))
    return items


def grup_lokasi(path, blok):
    """Foto berurutan lokasinya berdekatan -> dikelompokkan supaya tidak bocor
    antara train dan test (mis. Pergi_101..Pergi_108 satu grup)."""
    nama = os.path.basename(path)
    m = re.match(r"([A-Za-z]+)_(\d+)", nama)
    return f"{m.group(1)}_{int(m.group(2)) // blok}" if m else nama


def bagi_data(items, seed, blok):
    y = np.array([l for _, l in items])
    g = np.array([grup_lokasi(p, blok) for p, _ in items])
    idx = np.arange(len(items))
    sgkf = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    sisa, test = next(sgkf.split(idx, y, g))                       # 20% test
    sgkf2 = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed + 1)
    tr, va = next(sgkf2.split(sisa, y[sisa], g[sisa]))             # 16% val
    return sisa[tr], sisa[va], test


def siapkan_cache(items, cache_dir, lebar=768):
    """Foto asli 3840x1440 lambat di-decode tiap epoch -> simpan versi kecil sekali saja."""
    os.makedirs(cache_dir, exist_ok=True)
    hasil = []
    for p, l in items:
        tujuan = os.path.join(cache_dir, KELAS[l] + "__" + os.path.basename(p))
        if not os.path.exists(tujuan) or os.path.getmtime(tujuan) < os.path.getmtime(p):
            im = Image.open(p)
            im.draft("RGB", (lebar, lebar))
            im = im.convert("RGB")
            im.thumbnail((lebar, lebar))
            im.save(tujuan, quality=92)
        hasil.append((tujuan, l, p))
    return hasil


class JalanDataset(Dataset):
    def __init__(self, items, tf):
        self.items, self.tf = items, tf

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        p, l, _ = self.items[i]
        return self.tf(Image.open(p).convert("RGB")), l


def buat_transform(h, w):
    train = transforms.Compose([
        transforms.RandomResizedCrop((h, w), scale=(0.6, 1.0), ratio=(w / h * 0.8, w / h * 1.25)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(8),
        transforms.ColorJitter(0.3, 0.3, 0.2, 0.02),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])
    evaluasi = transforms.Compose([
        transforms.Resize((h, w)),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])
    return train, evaluasi


# ----------------------------------------------------------------------------- model
def buat_model():
    m = efficientnet_b0(weights=EfficientNet_B0_Weights.IMAGENET1K_V1)
    m.classifier = nn.Sequential(nn.Dropout(0.3), nn.Linear(m.classifier[1].in_features, len(KELAS)))
    return m


def atur_trainable(model, tahap):
    for p in model.features.parameters():
        p.requires_grad = False
    if tahap == 2:      # buka 3 blok terakhir
        for blk in model.features[-3:]:
            for p in blk.parameters():
                p.requires_grad = True
    elif tahap == 3:    # buka semua
        for p in model.features.parameters():
            p.requires_grad = True
    for p in model.classifier.parameters():
        p.requires_grad = True
    return sum(p.numel() for p in model.parameters() if p.requires_grad)


def set_bn_eval(model):
    """Semua BatchNorm dikunci di mode eval (statistik ImageNet dipertahankan).
    Dengan batch kecil (16) dan data sedikit, statistik batch terlalu berisik:
    kalau BN ikut 'train', akurasi val langsung anjlok begitu backbone dibuka."""
    for mod in model.modules():
        if isinstance(mod, nn.BatchNorm2d):
            mod.eval()


@torch.no_grad()
def prediksi(model, loader, device):
    model.eval()
    ys, ps, probs = [], [], []
    for x, y in loader:
        out = torch.softmax(model(x.to(device)), 1).cpu()
        probs.append(out)
        ps += out.argmax(1).tolist()
        ys += y.tolist()
    return np.array(ys), np.array(ps), torch.cat(probs).numpy()


# ----------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(BASE, "dataset_klasifikasi"))
    ap.add_argument("--kelas", nargs="+", default=["Lubang", "Retak", "Tambalan"],
                    help="nama folder kelas; untuk tingkat: --data dataset_tingkat --kelas Ringan Sedang Parah")
    ap.add_argument("--size", default="224x224", help="TINGGIxLEBAR, mis. 224x224 atau 192x512")
    ap.add_argument("--epochs", nargs=3, type=int, default=[8, 12, 12], help="epoch tahap 1 2 3")
    ap.add_argument("--lr", nargs=3, type=float, default=[1e-3, 1e-4, 2e-5])
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--blok", type=int, default=8, help="ukuran grup foto berurutan untuk split")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--nama", default=None, help="nama folder hasil")
    args = ap.parse_args()
    global KELAS
    KELAS = list(args.kelas)
    if not os.path.isabs(args.data):
        args.data = os.path.join(BASE, args.data)

    random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)
    h, w = map(int, args.size.lower().split("x"))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tag = ("tingkat2_" if len(KELAS) == 2 else "tingkat_") if "Parah" in KELAS else ""
    nama = args.nama or f"{tag}b0_{h}x{w}_{time.strftime('%Y%m%d_%H%M')}"
    out = os.path.join(BASE, "hasil", nama)
    os.makedirs(out, exist_ok=True)
    print(f"Device: {device} | input {h}x{w} | hasil -> {out}")

    items = kumpulkan_data(args.data)
    items = siapkan_cache(items, os.path.join(BASE, "_cache_" + tag.rstrip("_") if tag else "_cache"))
    tr_i, va_i, te_i = bagi_data([(p, l) for p, l, _ in items], args.seed, args.blok)
    sub = lambda idx: [items[i] for i in idx]
    train, val, test = sub(tr_i), sub(va_i), sub(te_i)
    for n, s in [("train", train), ("val", val), ("test", test)]:
        c = Counter(l for _, l, _ in s)
        print(f"  {n:5s} {len(s):3d} foto | " + ", ".join(f"{KELAS[k]} {c[k]}" for k in range(len(KELAS))))
    with open(os.path.join(out, "split.csv"), "w", newline="") as fh:
        wr = csv.writer(fh); wr.writerow(["file", "kelas", "bagian"])
        for n, s in [("train", train), ("val", val), ("test", test)]:
            for _, l, p in s:
                wr.writerow([os.path.basename(p), KELAS[l], n])

    tf_tr, tf_ev = buat_transform(h, w)
    pin = device == "cuda"
    # Windows: tanpa persistent_workers, worker dibuat ulang tiap epoch (lambat sekali)
    kw = dict(num_workers=args.workers, pin_memory=pin, persistent_workers=args.workers > 0)
    dl_tr = DataLoader(JalanDataset(train, tf_tr), args.batch, shuffle=True, drop_last=True, **kw)
    dl_va = DataLoader(JalanDataset(val, tf_ev), args.batch, **kw)
    dl_te = DataLoader(JalanDataset(test, tf_ev), args.batch, **kw)

    # bobot kelas untuk menangani ketidakseimbangan (Retak paling banyak)
    cnt = Counter(l for _, l, _ in train)
    bobot = torch.tensor([len(train) / (len(KELAS) * cnt[k]) for k in range(len(KELAS))], dtype=torch.float)
    loss_fn = nn.CrossEntropyLoss(weight=bobot.to(device), label_smoothing=0.05)

    model = buat_model().to(device)
    riwayat, best_f1, ep_global = [], -1.0, 0
    best_path = os.path.join(out, "model_terbaik.pt")

    for tahap in (1, 2, 3):
        n_ep, lr = args.epochs[tahap - 1], args.lr[tahap - 1]
        if n_ep <= 0:
            continue
        n_param = atur_trainable(model, tahap)
        opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=lr, weight_decay=1e-4)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=n_ep)
        print(f"\n=== Tahap {tahap}: {n_ep} epoch, lr {lr}, {n_param:,} parameter dilatih ===")
        for ep in range(n_ep):
            ep_global += 1
            model.train(); set_bn_eval(model)
            t0, tot, benar, n = time.time(), 0.0, 0, 0
            for x, y in dl_tr:
                x, y = x.to(device), y.to(device)
                opt.zero_grad()
                logit = model(x)
                loss = loss_fn(logit, y)
                loss.backward()
                opt.step()
                tot += loss.item() * len(y); benar += (logit.argmax(1) == y).sum().item(); n += len(y)
            sched.step()
            yv, pv, _ = prediksi(model, dl_va, device)
            f1 = f1_score(yv, pv, average="macro")
            acc_v = (yv == pv).mean()
            riwayat.append(dict(epoch=ep_global, tahap=tahap, train_loss=tot / n, train_acc=benar / n,
                                val_acc=acc_v, val_f1=f1))
            tanda = ""
            if f1 > best_f1:
                best_f1 = f1
                torch.save({"state_dict": model.state_dict(), "kelas": KELAS, "size": [h, w]}, best_path)
                tanda = "  <- terbaik"
            print(f"  ep {ep_global:2d} | loss {tot / n:.3f} | train acc {benar / n:.3f} | "
                  f"val acc {acc_v:.3f} | val F1 {f1:.3f} | {time.time() - t0:.0f}s{tanda}")

    # ---- evaluasi akhir di test set (hanya sekali, pakai model terbaik di val)
    model.load_state_dict(torch.load(best_path, map_location=device)["state_dict"])
    yt, pt, prob = prediksi(model, dl_te, device)
    rep = classification_report(yt, pt, target_names=KELAS, digits=3, zero_division=0)
    cm = confusion_matrix(yt, pt, labels=range(len(KELAS)))
    print("\n=== HASIL TEST ===\n" + rep)
    print("Confusion matrix (baris = asli, kolom = prediksi):")
    print("            " + " ".join(f"{k:>9s}" for k in KELAS))
    for k, row in zip(KELAS, cm):
        print(f"  {k:9s} " + " ".join(f"{v:9d}" for v in row))

    with open(os.path.join(out, "laporan_test.txt"), "w", encoding="utf-8") as fh:
        fh.write(rep + "\n\nConfusion matrix (baris=asli, kolom=prediksi)\n" + str(cm))
    with open(os.path.join(out, "riwayat.csv"), "w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=riwayat[0].keys()); wr.writeheader(); wr.writerows(riwayat)
    with open(os.path.join(out, "prediksi_test.csv"), "w", newline="") as fh:
        wr = csv.writer(fh); wr.writerow(["file", "asli", "prediksi", "benar"] + [f"p_{k}" for k in KELAS])
        for (_, l, p), pr, pb in zip(test, pt, prob):
            wr.writerow([os.path.basename(p), KELAS[l], KELAS[pr], l == pr] + [f"{v:.3f}" for v in pb])
    with open(os.path.join(out, "config.json"), "w") as fh:
        json.dump(vars(args) | {"best_val_f1": best_f1, "test_acc": float((yt == pt).mean()),
                                "test_f1_macro": float(f1_score(yt, pt, average="macro"))}, fh, indent=2)

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(1, 2, figsize=(12, 4.5))
        e = [r["epoch"] for r in riwayat]
        ax[0].plot(e, [r["train_acc"] for r in riwayat], label="train acc")
        ax[0].plot(e, [r["val_acc"] for r in riwayat], label="val acc")
        ax[0].plot(e, [r["val_f1"] for r in riwayat], label="val F1 (macro)")
        for b in np.cumsum([x for x in args.epochs if x > 0])[:-1]:
            ax[0].axvline(b + 0.5, color="gray", ls="--", lw=0.8)
        ax[0].set_xlabel("epoch"); ax[0].set_ylim(0, 1.02); ax[0].legend(); ax[0].set_title("Kurva training")
        ax[1].imshow(cm, cmap="Blues")
        ax[1].set_xticks(range(len(KELAS)), KELAS); ax[1].set_yticks(range(len(KELAS)), KELAS)
        ax[1].set_xlabel("prediksi"); ax[1].set_ylabel("asli"); ax[1].set_title("Confusion matrix (test)")
        for i in range(len(KELAS)):
            for j in range(len(KELAS)):
                ax[1].text(j, i, cm[i, j], ha="center", va="center",
                           color="white" if cm[i, j] > cm.max() / 2 else "black")
        fig.tight_layout(); fig.savefig(os.path.join(out, "grafik.png"), dpi=130)
    except Exception as ex:  # grafik opsional
        print("Grafik gagal dibuat:", ex)

    print(f"\nSelesai. Semua hasil ada di: {out}")


if __name__ == "__main__":
    main()
