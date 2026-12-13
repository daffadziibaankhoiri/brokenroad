/**
 * Halaman Tentang Kami: lightbox untuk peta cetak (layout A3 dari QGIS).
 * Thumbnail memakai WebP 640/1200 px; lightbox memuat versi 2600 px saat diklik.
 */
(() => {
  const box = document.getElementById('lightbox');
  if (!box) return;
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-cap');
  const full = document.getElementById('lightbox-full');

  document.querySelectorAll('.map-print__btn[data-full]').forEach((btn) => {
    btn.addEventListener('click', () => {
      img.src = btn.dataset.full;
      img.alt = btn.querySelector('img')?.alt || '';
      cap.textContent = btn.dataset.caption || '';
      full.href = btn.dataset.full;
      box.showModal();
    });
  });

  document.getElementById('lightbox-close').addEventListener('click', () => box.close());
  // dialog memenuhi layar; klik di luar gambar (target = dialog itu sendiri) menutup
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
})();
