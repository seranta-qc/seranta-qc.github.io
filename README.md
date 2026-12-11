# Seranta Web

Survey QC Seranta langsung di browser (Chrome/Edge) — tanpa instal aplikasi.

**Buka:** https://seranta-qc.github.io/ (alamat lama jetstimo.github.io/seranta-web/ dialihkan otomatis)

* Berkas survei dan data referensi diproses di laptop pemakai dan **tidak diunggah** ke server mana pun. Data
  referensi disimpan di penyimpanan browser sampai dihapus.
* Mesin pemeriksa sama dengan plugin QGIS Seranta resmi (diambil dari zip rilis bertanda tangan); versi tercantum di
  `versi.json`. Python berjalan di browser lewat [Pyodide](https://pyodide.org).
* Masukan: satu folder cluster, folder berisi banyak cluster, atau arsip `.zip` / `.rar` / `.7z` (boleh berisi banyak
  folder, boleh arsip di dalam folder). Arsip RAR/7z dibuka di browser dengan
  [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT, folder `libarchive/`).
* Internet hanya dipakai untuk memuat aplikasi (Pyodide dari cdn.jsdelivr.net), paket data jalan, dan data jalan
  OpenStreetMap (Overpass API), sama seperti di QGIS.
* `data-jalan/` adalah cermin paket data jalan rilis `jetstimo/seranta` (`data-jalan`), karena unduhan rilis GitHub
  tidak bisa diambil langsung dari halaman web. Isinya sama persis (sha256 diperiksa).
  Data © OpenStreetMap contributors, lisensi ODbL — https://www.openstreetmap.org/copyright
* Belum didukung: RAR terpecah (`.part1.rar`, `.part2.rar`, …), arsip berkata sandi, dan Excel lama `.xls`
  (ekstrak manual / simpan ulang sebagai `.xlsx`).

Huruf DejaVu di dalam `mesin.zip` memakai lisensi DejaVu Fonts (bebas), `defusedxml` memakai lisensi PSF.
