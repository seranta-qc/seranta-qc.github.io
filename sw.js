/* Seranta Web - "folder maya" untuk berkas hasil pemeriksaan.
   Laporan HTML dibuka dari ./hasil/<id>/<path> seperti dari folder di laptop, sehingga tautan relatifnya (Word
   1 halaman, Word rincian, dll.), peta, salin koordinat, dan unduh CSV berjalan sama seperti di QGIS.
   Berkas disimpan halaman di Cache Storage browser (tetap di laptop ini); sw.js hanya menyajikannya.
   Permintaan lain (halaman, mesin, data jalan, CDN) tidak disentuh.

   PENTING: Chrome/Edge tidak melewatkan unduhan <a download> ke service worker (langsung ke server -> 404 di GitHub
   Pages). Karena itu tiap laporan HTML yang disajikan di sini diberi skrip kecil (UNDUH) yang mengambil berkas lewat
   fetch() (yang lewat service worker) lalu menyerahkannya ke browser sebagai unduhan blob. Juga untuk laporan di
   dalam tab (iframe) dan tombol "Buka di Google Earth" yang di PC menunjuk path file:///. */
const kunci = (u) => {           // samakan bentuk path: "a b,(c)&d" vs "a%20b%2C(c)%26d"
  const url = new URL(u);
  let p = url.pathname;
  try { p = decodeURIComponent(p); } catch (_) {}
  return url.origin + "/__hasil__/" + encodeURIComponent(p);
};

const UNDUH = `<script>/* Seranta Web: unduhan dari folder maya */(function(){
var M=location.pathname.match(/^(.*\\/hasil\\/[^\\/]+\\/)/);if(!M)return;var BASE=location.origin+M[1],peta=null;
fetch(BASE+'__peta.json').then(function(r){return r.ok?r.json():null;}).then(function(j){peta=j;},function(){});
function keMaya(h){if(!/^file:/i.test(h)||!peta||!peta.dasar)return null;var p;
 try{p=decodeURIComponent(h.replace(/^file:\\/*/i,'/'));}catch(e){return null;}
 var d=peta.dasar.replace(/\\/+$/,'');if(p.indexOf(d+'/')!==0)return null;
 return BASE+p.slice(d.length+1).split('/').map(encodeURIComponent).join('/');}
function simpan(doc,url,nama){fetch(url).then(function(r){if(!r.ok)throw new Error(r.status);return r.blob();}).then(function(b){
 var u=URL.createObjectURL(b),t=doc.createElement('a');t.href=u;t.download=nama;t.style.display='none';doc.body.appendChild(t);t.click();
 setTimeout(function(){URL.revokeObjectURL(u);t.remove();},5000);},function(){
 alert('This file is no longer stored in the browser. Run the check again in Seranta Web, or open it from the results ZIP.');});}
function pasang(doc){if(!doc||doc.__serantaUnduh)return;doc.__serantaUnduh=1;
 doc.addEventListener('click',function(e){if(e.defaultPrevented||e.button)return;var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;
  var h=a.getAttribute('href')||'',url=null;
  if(/^file:/i.test(h))url=keMaya(h);
  else if(a.hasAttribute('download')&&a.href.indexOf(BASE)===0)url=a.href;
  if(!url)return;e.preventDefault();
  var nama=a.getAttribute('download')||decodeURIComponent(url.split('?')[0].split('/').pop());simpan(doc,url,nama);},true);}
pasang(document);
document.addEventListener('load',function(e){var f=e.target;if(f&&f.tagName==='IFRAME'){try{pasang(f.contentDocument);}catch(x){}}},true);
})();</script>`;

async function sajikan(r) {
  const tipe = r.headers.get("Content-Type") || "";
  if (!/^text\/html/i.test(tipe)) return r;
  let t = await r.text();
  const i = t.lastIndexOf("</body>");
  t = i >= 0 ? t.slice(0, i) + UNDUH + t.slice(i) : t + UNDUH;
  return new Response(t, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

/* 3.15.69: beberapa permintaan arsip desain Drive sekaligus untuk pekerja Python (yang hanya bisa meminta satu per satu):
   d = isi berkas, l = daftar isi folder. Hanya id Drive yang diterima; jawaban = [4 byte panjang kepala][JSON panjang tiap berkas, -1 = gagal][isi].
   Kunci API pengguna ada di bagian '#' alamat, sehingga tidak pernah terkirim ke server situs ini. */
const API_DRIVE = "https://www.googleapis.com/drive/v3/files";
const BIDANG = "nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,size,md5Checksum,parents,shortcutDetails)";
const alamatDrive = (id, daftar) => (daftar
  ? API_DRIVE + "?pageSize=1000&includeItemsFromAllDrives=true&q=" + encodeURIComponent("'" + id + "' in parents and trashed = false") +
    "&fields=" + encodeURIComponent(BIDANG)
  : API_DRIVE + "/" + id + "?alt=media") + "&supportsAllDrives=true&key=";
async function ambilDrive(ids, kunciApi, daftar) {
  const isi = new Array(ids.length).fill(null);
  let urut = 0, gagal = 0;
  const satu = async (id) => {
    for (let i = 0; i < 2 && gagal < 4; i++) {              // Google membatasi: sisanya tidak dipaksakan
      try {
        const r = await fetch(alamatDrive(id, daftar) + kunciApi,
          { credentials: "omit", cache: "no-store" });
        if (r.ok) return new Uint8Array(await r.arrayBuffer());
        if (r.status < 500 && r.status !== 403 && r.status !== 429) return null;
      } catch (_) { /* dicoba lagi */ }
      gagal++;
      await new Promise((ok) => setTimeout(ok, 800 + Math.random() * 400));
    }
    return null;
  };
  await Promise.all(Array.from({ length: daftar ? 12 : 6 }, async () => {     // paling banyak 6 unduhan bersamaan
    while (urut < ids.length) { const n = urut++; isi[n] = await satu(ids[n]); }
  }));
  const kepala = new TextEncoder().encode(JSON.stringify(isi.map((x) => (x ? x.length : -1))));
  const n = new Uint8Array(4);
  new DataView(n.buffer).setUint32(0, kepala.length);
  return new Response(new Blob([n, kepala, ...isi.filter(Boolean)]), { headers: { "Content-Type": "application/octet-stream" } });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  if (url.pathname === new URL("./__ambil__", self.registration.scope).pathname) {
    const daftar = url.searchParams.has("l");
    const ids = url.searchParams.getAll(daftar ? "l" : "d").filter((x) => /^[\w-]{10,80}$/.test(x));
    const k = new URL(e.request.url).hash.slice(1);
    e.respondWith(!ids.length ? new Response("SERANTA-SW")
      : /^[\w-]{20,80}$/.test(k) ? ambilDrive(ids, k, daftar) : new Response("", { status: 400 }));
    return;
  }
  const dasar = new URL("./hasil/", self.registration.scope).pathname;
  if (!url.pathname.startsWith(dasar)) return;
  e.respondWith((async () => {
    const r = await caches.match(kunci(url.href));          // cache per pemeriksaan: seranta-hasil-<id>
    if (r) return sajikan(r);
    return new Response("<!DOCTYPE html><meta charset='utf-8'><title>File not available</title>" +
      "<p style='font:16px Segoe UI,sans-serif;margin:2em'>This result file is no longer stored in the browser. " +
      "Reopen Seranta Web and run the check again, or open it from the results ZIP you downloaded.</p>",
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  })());
});
