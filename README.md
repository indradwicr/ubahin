# ubahin — Photo ↔ PDF starter

Starter PWA untuk dua alur:
- Banyak foto → satu PDF (nama output dapat diatur).
- PDF → PNG per halaman, dikemas sebagai ZIP (nama output dapat diatur).

## Menjalankan di GitHub Codespaces

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Catatan teknis
- Pemrosesan dilakukan di browser; file tidak dikirim ke server aplikasi.
- Foto JPG/PNG ditanam langsung ke PDF. Format gambar lain dinormalisasi melalui `createImageBitmap` dan Canvas jika browser mendukungnya.
- PDF diekspor ke PNG per halaman, lalu dikemas menjadi ZIP.
- Service worker dasar baru didaftarkan pada production build. Untuk offline penuh, dependency/worker WASM dan asset perlu dimasukkan ke strategi cache dan diuji pada target browser.
- Ini adalah milestone awal, bukan implementasi seluruh kategori converter pada blueprint.
- Untuk file besar, penggunaan memori browser dapat tinggi. Uji ukuran maksimum pada perangkat target.
