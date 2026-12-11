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
 alert('Berkas ini sudah tidak tersimpan di browser. Jalankan ulang pemeriksaan di Seranta Web atau buka dari ZIP hasil.');});}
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

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  const dasar = new URL("./hasil/", self.registration.scope).pathname;
  if (!url.pathname.startsWith(dasar)) return;
  e.respondWith((async () => {
    const r = await caches.match(kunci(url.href));          // cache per pemeriksaan: seranta-hasil-<id>
    if (r) return sajikan(r);
    return new Response("<!DOCTYPE html><meta charset='utf-8'><title>Berkas tidak tersedia</title>" +
      "<p style='font:16px Segoe UI,sans-serif;margin:2em'>Berkas hasil ini sudah tidak tersimpan di browser. " +
      "Buka kembali Seranta Web dan jalankan ulang pemeriksaan, atau buka dari ZIP hasil yang sudah diunduh.</p>",
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  })());
});
