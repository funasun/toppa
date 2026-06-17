/* Kiosk Service Worker
   役割: アプリ本体（HTML/CSS/JS）を端末に保存し、オフライン・低速Wi-Fiでも動かす。
   方針: 自分のサイト(same-origin)だけ扱う。Pyodide等の外部CDNには手を出さない。
   バージョンを上げると古いキャッシュを自動で掃除します。 */

const VERSION = "kiosk-v1";
const SHELL = [
  "./",
  "./index.html",
  "./assets/styles.css",
  "./assets/app.js",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // 自分のサイト以外（CDN等）はそのまま通す
  if (url.origin !== self.location.origin) return;

  // HTMLナビゲーション: ネット優先→失敗時はキャッシュ（オフラインでも開ける）
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => { cachePut(req, res.clone()); return res; })
        .catch(() => caches.match(req).then((m) => m || caches.match("./index.html")))
    );
    return;
  }

  // それ以外の同一オリジン資源: キャッシュ優先→なければ取得して保存
  event.respondWith(
    caches.match(req).then((cached) =>
      cached || fetch(req).then((res) => { cachePut(req, res.clone()); return res; })
        .catch(() => cached)
    )
  );
});

function cachePut(req, res){
  if (!res || res.status !== 200 || res.type === "opaque") return;
  caches.open(VERSION).then((cache) => cache.put(req, res)).catch(() => {});
}
