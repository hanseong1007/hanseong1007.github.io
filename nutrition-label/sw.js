/* 제품영양성분 — 오프라인 캐시 (앱 화면만, 자료는 기기 저장소에 암호로) */
var VERSION = 'nl-v10';
var CORE = [
  './', './index.html', './app.css?v=7',
  './js/core.js?v=2', './js/data.js?v=5', './js/label.js?v=4', './js/export.js?v=1',
  './js/sync.js?v=4', './js/ui.js?v=11', './js/lookup.js?v=2', './js/parse-ai.js?v=1', './js/app.js?v=2',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }).catch(function () {}));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.hostname.indexOf('script.google.com') >= 0 || url.hostname.indexOf('script.googleusercontent.com') >= 0) return;
  if (url.pathname.indexOf('/api/') >= 0) return;   /* 인터넷 조회는 늘 새로 */
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) caches.open(VERSION).then(function (c) { c.put(req, res.clone()); });
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
