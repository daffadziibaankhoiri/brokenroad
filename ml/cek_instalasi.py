"""Cek apakah PyTorch + EfficientNet-B0 jalan di laptop ini.

Mengunduh bobot pretrained ImageNet (+-20 MB) sekali, lalu mencoba
memproses satu foto dari folder Dataset.
"""
import glob
import os
import time

import torch
import torchvision
from PIL import Image
from torchvision.models import EfficientNet_B0_Weights, efficientnet_b0

print(f"PyTorch     : {torch.__version__}")
print(f"torchvision : {torchvision.__version__}")
device = "cuda" if torch.cuda.is_available() else "cpu"
if device == "cuda":
    print(f"GPU         : {torch.cuda.get_device_name(0)}")
else:
    print("GPU         : tidak ada (pakai CPU -> training lebih lambat, tapi masih bisa)")

weights = EfficientNet_B0_Weights.IMAGENET1K_V1
model = efficientnet_b0(weights=weights).to(device).eval()
print("EfficientNet-B0 pretrained: OK")

base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Dataset")
foto = sorted(glob.glob(os.path.join(base, "**", "Crop foto", "**", "*.jpg"), recursive=True))
print(f"Foto crop ditemukan: {len(foto)}")

if foto:
    img = Image.open(foto[0]).convert("RGB")
    x = weights.transforms()(img).unsqueeze(0).to(device)
    t = time.time()
    with torch.no_grad():
        out = model(x)
    print(f"Tes inferensi '{os.path.basename(foto[0])}': OK ({time.time() - t:.2f} detik, output {tuple(out.shape)})")

print("\nSemua siap. (Model ini belum dilatih untuk kerusakan jalan - itu langkah setelah labeling.)")
