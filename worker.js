/* Seranta Web - pekerja latar (Web Worker).
   Menjalankan Python (Pyodide/WebAssembly) + mesin Seranta resmi di browser. Semua berkas hanya ada di memori
   browser ini dan di penyimpanan browser (IndexedDB) untuk data referensi; tidak ada yang dikirim ke server.
   Satu-satunya akses internet: unduh Pyodide & paket Python (sekali, lalu dari cache browser) dan kueri data jalan
   OpenStreetMap (Overpass) yang juga dilakukan plugin QGIS. Pembaca screenshot Salesforce (Tesseract, 3.15.50) dimuat dari
   situs ini sendiri, hanya bila ada gambar yang perlu dibaca. */
"use strict";
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
importScripts(PYODIDE + "pyodide.js");

let py = null;
let ocr = null;                 // { mod, api } Tesseract 5 (tesseract.js-core 7, SIMD + LSTM), dimuat sekali bila perlu
const EXT_GAMBAR = /\.(png|jpe?g|webp|bmp)$/i;

// 3.15.50: pembaca screenshot Salesforce. Pengaturan sama dengan komponen ocr Simpul (desktop): data 'eng'
// tessdata_fast, OEM LSTM_ONLY, PSM 11 (teks tersebar), gambar dibaca Leptonica dari berkas aslinya, keluaran TSV.
async function siapOcr() {
  if (ocr) return ocr;
  kirim({ t: "tahap", teks: "Loading the screenshot reader (first time only)…" });
  importScripts("ocr/tesseract-core-simd-lstm.js");
  const mod = await TesseractCore({ locateFile: (f) => "ocr/" + f });
  let data = null;
  const lok = "/data/ocr/eng_fast_4.1.0.traineddata";
  if (py.FS.analyzePath(lok).exists) data = py.FS.readFile(lok);
  else {
    const r = await fetch("ocr/eng.traineddata");
    if (!r.ok) throw new Error("screenshot reader data could not be downloaded (HTTP " + r.status + ")");
    data = new Uint8Array(await r.arrayBuffer());
    py.FS.mkdirTree("/data/ocr");
    py.FS.writeFile(lok, data);
    await syncfs(false);
  }
  mod.FS.writeFile("/eng.traineddata", data);
  const api = new mod.TessBaseAPI();
  if (api.Init(null, "eng", 1) !== 0) throw new Error("screenshot reader could not start");
  api.SetVariable("tessedit_pageseg_mode", "11");
  ocr = { mod, api };
  return ocr;
}

// dipanggil SINKRON dari Python (seranta/sf_gambar.py -> web_jalan._ocr_web)
self.serantaOcr = (jsonPaths) => {
  const out = {};
  for (const p of JSON.parse(jsonPaths)) {
    if (!ocr) { out[p] = { galat: "screenshot reader not loaded in this browser" }; continue; }
    try {
      ocr.mod.FS.writeFile("/input", py.FS.readFile(p));
      ocr.api.SetImageFile(1, 0);
      ocr.api.Recognize(null);
      out[p] = { tsv: ocr.api.GetTSVText() };
      ocr.api.Clear();
    } catch (e) {
      out[p] = { galat: "OCR failed: " + String((e && e.message) || e).slice(0, 160) };
    }
  }
  return JSON.stringify(out);
};

function adaGambar(akar) {
  if (!py.FS.analyzePath(akar).exists) return false;
  for (const x of py.FS.readdir(akar)) {
    if (x === "." || x === ".." || x === ".arsip") continue;
    const q = akar + "/" + x;
    if (py.FS.isDir(py.FS.stat(q).mode) ? adaGambar(q) : EXT_GAMBAR.test(x)) return true;
  }
  return false;
}

async function ocrBilaPerlu(m) {
  const perlu = m.arsip || (m.berkas || []).some((b) => EXT_GAMBAR.test(b.path)) ||
    (m.arsipWeb || []).some((a) => (a.files || []).some((b) => EXT_GAMBAR.test(b.path))) ||
    adaGambar("/data/sf") || adaGambar("/data/ref");
  if (!perlu) return;
  try { await siapOcr(); } catch (e) {
    log("warn", "Screenshot reader not available: " + String((e && e.message) || e).slice(0, 160) +
        " (Salesforce screenshots are not read; pasted task pages and report exports still are)");
  }
}

async function sfAksi(m) {
  const wj = py.pyimport("web_jalan");
  let a = m.teks || m.path || "", b = "";
  if (m.aksi === "gambar") {
    await siapOcr();
    b = m.ext || ".png";
    a = "/tmp/sf_tempel" + b;
    py.FS.writeFile(a, new Uint8Array(m.data));
  }
  const r = JSON.parse(String(wj.sf_aksi(m.aksi, a, b)));
  await syncfs(false);
  kirim({ t: "sf", aksi: m.aksi, hasil: r.hasil, daftar: r.daftar });
}
const kirim = (m, tr) => postMessage(m, tr || []);
const log = (jenis, teks) => kirim({ t: "log", jenis, teks });

function syncfs(isi) {
  return new Promise((ok, gagal) => py.FS.syncfs(isi, (e) => (e ? gagal(e) : ok())));
}

function hapusPohon(p) {
  if (!py.FS.analyzePath(p).exists) return;
  for (const n of py.FS.readdir(p)) {
    if (n === "." || n === "..") continue;
    const q = p + "/" + n;
    if (py.FS.isDir(py.FS.stat(q).mode)) hapusPohon(q);
    else py.FS.unlink(q);
  }
  py.FS.rmdir(p);
}

function tulis(akar, berkas) {
  let n = 0;
  for (const b of berkas) {
    const p = akar + "/" + b.path;
    py.FS.mkdirTree(p.substring(0, p.lastIndexOf("/")));
    py.FS.writeFile(p, new Uint8Array(b.data));
    n++;
  }
  return n;
}

function hitung(akar) {
  let n = 0, ukuran = 0;
  const jalan = (p) => {
    for (const x of py.FS.readdir(p)) {
      if (x === "." || x === "..") continue;
      const q = p + "/" + x, st = py.FS.stat(q);
      if (q === "/data/ref/ARSIP_DESAIN") continue;      // 3.15.66: arsip desain ditampilkan terpisah
      if (py.FS.isDir(st.mode)) jalan(q); else { n++; ukuran += st.size; }
    }
  };
  if (py.FS.analyzePath(akar).exists) jalan(akar);
  return { n, ukuran };
}

async function mulai() {
  kirim({ t: "tahap", teks: "Loading Python in the browser (first time only; cached afterwards)…" });
  py = await loadPyodide({ indexURL: PYODIDE });
  kirim({ t: "tahap", teks: "Loading geometry libraries…" });
  await py.loadPackage(["numpy", "shapely", "pyproj", "pillow", "sqlite3"], { messageCallback: () => {} });
  py.FS.mkdirTree("/data");
  py.FS.mount(py.FS.filesystems.IDBFS, {}, "/data");
  await syncfs(true);
  py.FS.mkdirTree("/data/ref");
  py.FS.mkdirTree("/data/cache");
  py.FS.mkdirTree("/data/sf");
  kirim({ t: "tahap", teks: "Loading the Seranta engine…" });
  const r = await fetch("mesin.zip", { cache: "no-cache" });
  if (!r.ok) throw new Error("mesin.zip could not be downloaded (HTTP " + r.status + ")");
  py.unpackArchive(await r.arrayBuffer(), "zip", { extractDir: "/mesin" });
  py.runPython("import sys\nfor p in ('/mesin/py', '/mesin'):\n    sys.path.insert(0, p)");
  const info = py.runPython("import web_jalan\nweb_jalan.siapkan('/mesin', '/data/cache')['versi']");
  kirim({ t: "siap", versi: String(info), ref: hitung("/data/ref"), arsip: daftarArsip(), drive: statusDrive() });
  try { await sfAksi({ aksi: "daftar" }); } catch (e) { log("warn", "Salesforce list: " + String((e && e.message) || e).slice(0, 160)); }
  await panaskan();
}

// 3.15.49: cache Funnel / Design Lite disiapkan di latar (sekali per versi berkas), seperti plugin QGIS dan Simpul.
// Pemeriksaan yang diminta selama ini berjalan setelahnya dan langsung memakai cache (tidak mengurai dua kali).
// 16 Des 2026: dulu cache dibangun di pekerja ini juga, jadi tempelan Salesforce (dan Remove) menunggu sampai selesai
// (Funnel 81 MB: beberapa menit di browser). Kini berkas referensi yang cachenya belum ada dikirim ke pekerja KEDUA
// (salinan worker.js, memori saja, tanpa IndexedDB); hasil cache (fungsi mesin yang sama, letak & isi sama) ditulis
// kembali ke sini. Pemeriksaan yang diminta selama itu menunggu hasilnya (tidak membangun dua kali).
let panas = null;          // Promise selama cache disiapkan di pekerja kedua
let panasBatal = null;     // fungsi untuk menghentikannya (data referensi diganti/dihapus)
async function panaskan() {
  let perlu = null;
  try { perlu = JSON.parse(String(py.pyimport("web_jalan").panas_perlu("/data/ref"))); } catch (e) {
    log("warn", "Reference cache check: " + String((e && e.message) || e).slice(0, 160));
  }
  if (perlu && !perlu.length) return;
  if (!perlu || typeof Worker === "undefined") { await panaskanDiSini(); return; }
  panas = (async () => {
    let ok = false, batal = false;
    try { ok = await panasLatar(perlu); } catch (e) {
      batal = e && e.batal;
      if (!batal) log("warn", "Reference cache could not be prepared in the background (" +
                      String((e && e.message) || e).slice(0, 160) + "); preparing it here");
    }
    if (!ok && !batal) await panaskanDiSini();
    panas = null;
  })();
}

function panasLatar(perlu) {
  return new Promise((ok, gagal) => {
    const w = new Worker("worker.js");
    const t0 = Date.now();
    panasBatal = () => { w.terminate(); panasBatal = null; const e = new Error("cancelled"); e.batal = true; gagal(e); };
    const files = perlu.map((p) => ({ path: p, data: py.FS.readFile(p).buffer, mtime: py.FS.stat(p).mtime.getTime() }));
    w.onmessage = async (e) => {
      const m = e.data;
      if (m.t === "panas_hasil") {
        w.terminate(); panasBatal = null;
        try {
          for (const f of m.files) {
            py.FS.mkdirTree(f.path.substring(0, f.path.lastIndexOf("/")));
            py.FS.writeFile(f.path, new Uint8Array(f.data));
          }
          await syncfs(false);
          const sisa = JSON.parse(String(py.pyimport("web_jalan").panas_perlu("/data/ref")));
          if (m.ringkas) log("info", m.ringkas + " (in the background, " + Math.round((Date.now() - t0) / 1000) + " s in all)");
          ok(sisa.length === 0);
        } catch (x) { gagal(x); }
      } else if (m.t === "galat") { w.terminate(); panasBatal = null; gagal(new Error(m.teks)); }
    };
    w.onerror = (e) => { w.terminate(); panasBatal = null; gagal(new Error((e && e.message) || "background worker failed")); };
    w.postMessage({ t: "panas", files }, files.map((f) => f.data));
  });
}

// pekerja kedua: mesin yang sama, sistem berkas memori saja (tidak menyentuh IndexedDB pekerja utama)
async function panasJalan(m) {
  py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(["numpy", "shapely", "pyproj", "pillow", "sqlite3"], { messageCallback: () => {} });
  for (const d of ["/data/ref", "/data/cache", "/data/sf"]) py.FS.mkdirTree(d);
  const r = await fetch("mesin.zip", { cache: "no-cache" });
  if (!r.ok) throw new Error("mesin.zip could not be downloaded (HTTP " + r.status + ")");
  py.unpackArchive(await r.arrayBuffer(), "zip", { extractDir: "/mesin" });
  py.runPython("import sys\nfor p in ('/mesin/py', '/mesin'):\n    sys.path.insert(0, p)");
  py.runPython("import web_jalan\nweb_jalan.siapkan('/mesin', '/data/cache')");
  for (const f of m.files) {
    py.FS.mkdirTree(f.path.substring(0, f.path.lastIndexOf("/")));
    py.FS.writeFile(f.path, new Uint8Array(f.data));
    py.FS.utime(f.path, f.mtime, f.mtime);       // tanggal berkas sama -> letak cache (kunci) sama dengan pekerja utama
  }
  const sebelum = new Set(py.FS.readdir("/data/cache"));
  const ringkas = String(py.pyimport("web_jalan").panaskan("/data/ref"));
  const files = [];
  const kumpul = (p) => {
    for (const x of py.FS.readdir(p)) {
      if (x === "." || x === "..") continue;
      const q = p + "/" + x;
      if (py.FS.isDir(py.FS.stat(q).mode)) kumpul(q); else files.push({ path: q, data: py.FS.readFile(q).buffer });
    }
  };
  for (const x of py.FS.readdir("/data/cache")) {      // hanya folder cache yang baru dibangun
    if (x === "." || x === ".." || sebelum.has(x)) continue;
    const q = "/data/cache/" + x;
    if (py.FS.isDir(py.FS.stat(q).mode)) kumpul(q);
  }
  kirim({ t: "panas_hasil", files, ringkas }, files.map((f) => f.data));
}

async function tungguPanas() {
  if (!panas) return;
  log("step", "Waiting for the reference data (Funnel / Design Lite) to finish preparing: one time after it changes");
  await panas;
}

async function hentikanPanas() {
  if (panasBatal) panasBatal();
  if (panas) await panas;
}

async function panaskanDiSini() {
  try {
    const r = String(py.pyimport("web_jalan").panaskan("/data/ref"));
    if (r) { await syncfs(false); log("info", r); }
  } catch (e) {
    log("warn", "Reference cache not prepared in advance (the check will build it): " + String((e && e.message) || e).slice(0, 160));
  }
}

// 3.15.66: arsip desain tim = zip hasil "Download" folder kota di Google Drive, disimpan di /data/ref/ARSIP_DESAIN
// (mesin membacanya seperti QGIS/Simpul: hanya desain <= 2 km dari cluster). Tetap ada saat data referensi diganti.
const ARSIP = "/data/ref/ARSIP_DESAIN";
function daftarArsip() {
  if (!py.FS.analyzePath(ARSIP).exists) return [];
  return py.FS.readdir(ARSIP).filter((x) => /\.zip$/i.test(x)).sort()
    .map((x) => ({ nama: x, ukuran: py.FS.stat(ARSIP + "/" + x).size }));
}
function grupArsip(nama) { return nama.replace(/-\d{8}T\d{6}Z-\d{3}\.zip$/i, "").replace(/\.zip$/i, "").toUpperCase(); }

async function simpanRef(berkas) {
  await hentikanPanas();
  const simpanArsip = py.FS.analyzePath(ARSIP).exists && !berkas.some((b) => /^ARSIP_DESAIN\//i.test(b.path));
  if (simpanArsip) py.FS.rename(ARSIP, "/data/_arsip_sementara");
  hapusPohon("/data/ref");
  py.FS.mkdirTree("/data/ref");
  if (simpanArsip) py.FS.rename("/data/_arsip_sementara", ARSIP);
  tulis("/data/ref", berkas);
  // 3.15.74: tanggal ubah asli, supaya berkas tanpa tanggal di namanya tetap diketahui umur dan versi terbarunya
  for (const b of berkas) if (b.ubah) py.FS.utime("/data/ref/" + b.path, b.ubah, b.ubah);
  await syncfs(false);
  kirim({ t: "ref", ref: hitung("/data/ref"), arsip: daftarArsip(), drive: statusDrive() });
  await panaskan();
}

async function hapusRef() {
  await hentikanPanas();
  hapusPohon("/data/ref");
  py.FS.mkdirTree("/data/ref");
  await syncfs(false);
  kirim({ t: "ref", ref: hitung("/data/ref"), arsip: daftarArsip(), drive: statusDrive() });
}

async function arsipTambah(berkas) {
  py.FS.mkdirTree(ARSIP);
  const baru = new Set(berkas.map((b) => grupArsip(b.nama)));
  for (const x of daftarArsip()) if (baru.has(grupArsip(x.nama))) py.FS.unlink(ARSIP + "/" + x.nama);   // unduhan lama kota yang sama
  for (const b of berkas) py.FS.writeFile(ARSIP + "/" + b.nama.replace(/[\/\\]/g, "_"), new Uint8Array(b.data));
  await syncfs(false);
  kirim({ t: "arsip", arsip: daftarArsip(), ref: hitung("/data/ref") });
}

// 3.15.69: arsip desain langsung dari link folder Drive (py/drive_web.py). Link + kunci API disimpan di browser ini, atau
// dibaca dari ARSIP_DESAIN.txt di data referensi tim (baris link dan baris KUNCI_API=...).
function statusDrive() {
  try { return JSON.parse(String(py.pyimport("drive_web").status("/data/ref"))); } catch (_) { return null; }
}
async function driveAksi(m) {
  const dw = py.pyimport("drive_web");
  const r = JSON.parse(String(m.aksi === "hapus" ? dw.hapus("/data/ref") : dw.simpan("/data/ref", m.link || "", m.kunci || "")));
  await syncfs(false);
  kirim({ t: "drive", ok: r.ok, pesan: r.pesan, drive: r.status });
}

async function arsipHapus() {
  hapusPohon(ARSIP);
  await syncfs(false);
  kirim({ t: "arsip", arsip: daftarArsip(), ref: hitung("/data/ref") });
}

async function jalan(m) {
  await tungguPanas();
  hapusPohon("/kerja");
  py.FS.mkdirTree("/kerja");
  const n = tulis("/kerja", m.berkas);
  log("step", n + (n === 1 ? " file" : " files") + " prepared in browser memory");
  // isi .rar/.7z yang sudah dibuka halaman (libarchive): /arsip_web/<sha1>/..., atau <sha1>.galat berisi alasannya
  hapusPohon("/arsip_web");
  py.FS.mkdirTree("/arsip_web");
  for (const a of m.arsipWeb || []) {
    if (a.galat) py.FS.writeFile("/arsip_web/" + a.kunci + ".galat", a.galat);
    else {
      py.FS.mkdirTree("/arsip_web/" + a.kunci);
      tulis("/arsip_web/" + a.kunci, a.files);
    }
  }
  if ((m.arsipWeb || []).length) log("info", (m.arsipWeb || []).length + " RAR/7z archive(s) opened in the browser");
  await ocrBilaPerlu(m);
  const outdir = "/kerja/" + m.akar;
  const arsip = m.arsip ? "/kerja/" + m.arsip : "";
  const wj = py.pyimport("web_jalan");
  const lapor = (j, t) => log(j, t);
  const kemajuan = (p) => kirim({ t: "kemajuan", p });
  const opsiPy = py.toPy(m.opsi || {});
  const hasilPy = wj.jalankan(outdir, "/data/ref", lapor, kemajuan, arsip, opsiPy);
  opsiPy.destroy();
  const hasil = hasilPy.toJs({ dict_converter: Object.fromEntries });
  hasilPy.destroy();
  await syncfs(false);                  // cache OpenStreetMap / catatan COLO disimpan
  // paket hasil (zip) + laporan HTML + Word/Excel
  const zipPy = py.runPython(`
import io, os, zipfile
def _paket(baru, akar):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for p in baru:
            if os.path.isfile(p):
                z.write(p, os.path.relpath(p, akar))
    return b.getvalue()
_paket`);
  const baru = hasil.berkas_baru || [];
  const dasar = arsip ? "/kerja" : outdir;
  const zipBytes = zipPy(py.toPy(baru), dasar).toJs();
  // semua berkas hasil: laporan HTML dibuka dari "folder maya" (sw.js) agar tautan relatifnya (Word, dll.) jalan
  const penting = [];
  for (const p of baru) {
    if (!p.startsWith(dasar + "/")) continue;
    let d;
    try { d = py.FS.readFile(p); } catch (_) { continue; }
    penting.push({ path: p.substring(dasar.length + 1), data: d.buffer });
  }
  const zb = zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength);
  const rel = (p) => (p.startsWith(dasar + "/") ? p.substring(dasar.length + 1) : p);
  const cluster = (hasil.cluster || []).map((c) => ({ cluster: c.cluster, status: c.status, remarks: c.remarks,
                                                      folder: rel(c.folder) }));
  // daftar temuan per cluster untuk panel Findings: dibaca dari <KODE>_QC_TEMUAN.shp tulisan mesin (kolom finding_id,
  // status, severity, jenis, keterangan, nilai, batas, dasar, lon, lat; ID sama dengan laporan HTML & Word)
  let temuan = [];
  try {
    const tPy = py.runPython(`
import json, os, re
def _temuan(baru, dasar):
    from pyogrio import _shp
    out = []
    for p in baru:
        if re.search(r"(^|_)QC_TEMUAN\\.dbf$", os.path.basename(p), re.I):
            names, _dt, cols, _g, _s = _shp.read(p)
            keep = ("finding_id", "status", "severity", "standar", "jenis", "keterangan", "nilai", "batas", "dasar",
                    "lon", "lat")
            rows = [{k: v for k, v in zip(names, vals) if k in keep} for vals in zip(*cols)]
            out.append({"path": os.path.relpath(p, dasar).replace(os.sep, "/"), "rows": rows})
    return json.dumps(out, default=str)
_temuan`);
    temuan = JSON.parse(tPy(py.toPy(baru), dasar));
    tPy.destroy();
  } catch (e) {
    log("warn", "Findings list not available: " + String((e && e.message) || e).slice(0, 200));
  }
  // lapisan peta panel Findings (tiang, kabel/jalur, boundary, HP, perangkat + garis temuan): data peta interaktif yang
  // sudah disematkan mesin di laporan HTML cluster yang sama (window.SERANTA_MAP = {L: objek, F: temuan})
  for (const t of temuan) {
    try {
      const dir = dasar + "/" + t.path.split("/").slice(0, -1).join("/");
      const html = baru.find((p) => p.startsWith(dir + "/") && !p.substring(dir.length + 1).includes("/") && /\.html?$/i.test(p));
      if (!html) continue;
      const teks = new TextDecoder().decode(py.FS.readFile(html));
      const a = teks.indexOf("window.SERANTA_MAP=");
      const b = a < 0 ? -1 : teks.indexOf(";</script>", a);
      if (b < 0) continue;
      const d = JSON.parse(teks.substring(a + 19, b));
      t.peta = { L: d.L || [], F: (d.F || []).map((f) => ({ id: f.id, s: f.s, ln: f.ln, ti: f.ti })) };
    } catch (e) {
      log("warn", "Map layers not available: " + String((e && e.message) || e).slice(0, 200));
    }
  }
  // 3.15.45 web: isi arsip yang sudah diekstrak (folder biasa). Berkas Google Earth (KMZ/KML) langsung dikirim; sisanya
  // diambil saat pengguna menekan "Save as folder" / "Extracted files (ZIP)" (tetap di memori browser sampai cek berikut)
  const bahan = (hasil.bahan || []).filter((p) => p.startsWith(dasar + "/"));
  bahanTerakhir = { dasar, berkas: bahan.concat(baru.filter((p) => p.startsWith(dasar + "/") && !bahan.includes(p))) };
  const kmz = [];
  for (const p of bahan) {
    if (!/\.km[lz]$/i.test(p)) continue;
    try { kmz.push({ path: p.substring(dasar.length + 1), data: py.FS.readFile(p).buffer }); } catch (_) { /* dilewati */ }
  }
  const ukuranBahan = bahan.reduce((s, p) => { try { return s + py.FS.stat(p).size; } catch (_) { return s; } }, 0);
  kirim({ t: "hasil", ok: hasil.ok, galat: hasil.galat, detik: hasil.detik, n: baru.length, zip: zb, penting, cluster, dasar,
          temuan, bahan: { n: bahan.length, ukuran: ukuranBahan, kmz } },
        [zb].concat(penting.map((x) => x.data), kmz.map((x) => x.data)));
}

let bahanTerakhir = null;
// berkas folder lengkap (isi arsip + hasil pemeriksaan): mode "berkas" = satu per satu (untuk ditulis ke folder pilihan),
// mode "zip" = satu ZIP (browser tanpa izin menulis folder)
function ambilBahan(mode) {
  if (!bahanTerakhir || !bahanTerakhir.berkas.length) throw new Error("no extracted files are available; run the check again");
  const { dasar, berkas } = bahanTerakhir;
  if (mode === "zip") {
    const zipPy = py.runPython(`
import io, os, zipfile
def _paket(baru, akar):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for p in baru:
            if os.path.isfile(p):
                z.write(p, os.path.relpath(p, akar))
    return b.getvalue()
_paket`);
    const z = zipPy(py.toPy(berkas), dasar).toJs();
    zipPy.destroy();
    const zb = z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength);
    kirim({ t: "bahan", mode, zip: zb }, [zb]);
    return;
  }
  const files = [];
  for (const p of berkas) {
    try { files.push({ path: p.substring(dasar.length + 1), data: py.FS.readFile(p).buffer }); } catch (_) { /* dilewati */ }
  }
  kirim({ t: "bahan", mode, files }, files.map((x) => x.data));
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === "mulai") await mulai();
    else if (m.t === "panas") await panasJalan(m);
    else if (m.t === "ref") await simpanRef(m.berkas);
    else if (m.t === "hapus_ref") await hapusRef();
    else if (m.t === "arsip_tambah") await arsipTambah(m.berkas);
    else if (m.t === "arsip_hapus") await arsipHapus();
    else if (m.t === "drive") await driveAksi(m);
    else if (m.t === "jalan") await jalan(m);
    else if (m.t === "ambil_bahan") ambilBahan(m.mode);
    else if (m.t === "sf") await sfAksi(m);
  } catch (err) {
    kirim({ t: "galat", teks: String((err && err.message) || err), saat: m.t });
  }
};
