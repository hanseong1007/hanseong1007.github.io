/* 보육교사 업무 — 서비스워커
   · 화면 파일은 네트워크 우선(항상 최신), 끊겼을 때만 저장본을 쓴다.
   · 구글 시트 동기화 요청(script.google.com)은 절대 가로채지 않는다. */
const CACHE = "childcare-v2";
const ASSETS = [
  "./", "index.html", "style.css", "app.js", "docs.js", "undo.js", "sync.js", "seed.js", "hwpx.js",
  "vendor/jszip.min.js", "vendor/xlsx.full.min.js", "manifest.webmanifest",
  "template/base.hwpx", "icons/icon-192.png", "icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname !== location.hostname) return;               /* 동기화 서버는 손대지 않음 */
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
  );
});
