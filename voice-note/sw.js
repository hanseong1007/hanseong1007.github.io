/* AI 보이스노트 서비스 워커 — 앱 껍데기를 저장해 두고, 녹음·글은 기기(IndexedDB)에 둔다 */
var CACHE = 'voice-note-v4';
var FILES = [
  './', 'index.html', 'css/app.css?v=1.1.0', 'manifest.webmanifest',
  'js/util.js?v=1.1.0', 'js/db.js?v=1.1.0', 'js/clova.js?v=1.1.0',
  'js/rec.js?v=1.1.0', 'js/pen.js?v=1.1.0', 'js/app.js?v=1.1.0',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }))
      .catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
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
  if (url.origin !== location.origin) return;          /* AI 서버·CDN 은 그대로 */

  /* 화면(문서)은 새 것을 먼저 받아 온다 — 앱을 껐다 켜면 바로 최신 버전이 열린다 */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          if (hit) return hit;
          return caches.match('index.html').then(function (h2) { return h2 || caches.match('./'); });
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
