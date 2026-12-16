/* AI PPT 스튜디오 — service worker
   · 앱 껍데기는 네트워크 우선, 인터넷이 없을 때만 저장본을 쓴다
   · 구글 시트 동기화(script.google.com)·AI API·폰트는 저장하지 않는다(늘 새로) */
var CACHE = 'ai-ppt-v1';
var SHELL = [
  './', './index.html', './app.css',
  './js/core.js', './js/themes.js', './js/engine.js', './js/render.js', './js/pptx-io.js', './js/sync.js', './js/ui.js', './js/app.js',
  './vendor/jszip.min.js', './vendor/pptxgen.bundle.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;  /* 시트·AI·폰트는 서비스워커가 가로채지 않는다 */
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {}); }
      return res;
    }).catch(function () { return caches.match(req).then(function (r) { return r || caches.match('./index.html'); }); })
  );
});
