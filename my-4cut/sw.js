/* 나만의 네컷 서비스워커 — 앱 껍데기를 저장해 지하주차장·행사장에서도 열린다.
 * 사진과 설정은 브라우저 저장소(IndexedDB·localStorage)에 있고 여기서 다루지 않는다.
 * 동기화(Apps Script) 요청은 다른 오리진이라 캐시하지 않는다. */
var VERSION = 'm4c-v1';
var CACHE = 'my-4cut-' + VERSION;
var BASE = new URL('./', self.location.href);
var SHELL = ['./', 'index.html', 'style.css', 'app.js', 'sync.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (p) {
        return c.add(new Request(new URL(p, BASE).href, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf('my-4cut-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf(BASE.pathname) !== 0) return;

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        if (req.mode === 'navigate') return caches.match(new URL('index.html', BASE).href);
        return hit;
      });
      return hit || net;
    })
  );
});
