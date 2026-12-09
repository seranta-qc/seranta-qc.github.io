# Seranta Web

Survey QC Seranta langsung di browser (Chrome/Edge) — tanpa instal aplikasi.

**Buka:** https://jetstimo.github.io/seranta-web/

* Berkas survei dan data referensi diproses di laptop pemakai dan **tidak diunggah** ke server mana pun. Data
  referensi disimpan di penyimpanan browser sampai dihapus.
* Mesin pemeriksa sama dengan plugin QGIS Seranta resmi (diambil dari zip rilis bertanda tangan); versi tercantum di
  `versi.json`. Python berjalan di browser lewat [Pyodide](https://pyodide.org).
* Internet hanya dipakai untuk memuat aplikasi (Pyodide dari cdn.jsdelivr.net) dan data jalan OpenStreetMap
  (Overpass API), sama seperti di QGIS.
* Belum didukung: berkas `.rar` dan Excel lama `.xls` (ekstrak / simpan ulang sebagai `.xlsx`).

Huruf DejaVu di dalam `mesin.zip` memakai lisensi DejaVu Fonts (bebas), `defusedxml` memakai lisensi PSF.
