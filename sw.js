/* Seranta Web - "folder maya" untuk berkas hasil pemeriksaan.
   Laporan HTML dibuka dari ./hasil/<id>/<path> seperti dari folder di laptop, sehingga tautan relatifnya (Word
   1 halaman, Word rincian, dll.), peta, salin koordinat, dan unduh CSV berjalan sama seperti di QGIS.
   Berkas disimpan halaman di Cache Storage browser (tetap di laptop ini); sw.js hanya menyajikannya.
   Permintaan lain (halaman, mesin, data jalan, CDN) tidak disentuh. */
const kunci = (u) => {           // samakan bentuk path: "a b,(c)&d" vs "a%20b%2C(c)%26d"
  const url = new URL(u);
  let p = url.pathname;
  try { p = decodeURIComponent(p); } catch (_) {}
  return url.origin + "/__hasil__/" + encodeURIComponent(p);
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  const dasar = new URL("./hasil/", self.registration.scope).pathname;
  if (!url.pathname.startsWith(dasar)) return;
  e.respondWith((async () => {
    const r = await caches.match(kunci(url.href));          // cache per pemeriksaan: seranta-hasil-<id>
    if (r) return r;
    return new Response("<!DOCTYPE html><meta charset='utf-8'><title>Berkas tidak tersedia</title>" +
      "<p style='font:16px Segoe UI,sans-serif;margin:2em'>Berkas hasil ini sudah tidak tersimpan di browser. " +
      "Buka kembali Seranta Web dan jalankan ulang pemeriksaan, atau buka dari ZIP hasil yang sudah diunduh.</p>",
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  })());
});
