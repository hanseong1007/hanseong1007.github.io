/* 순천 우리동네 병원·약국 서비스워커 — 앱 껍데기와 자료를 저장해 지하주차장에서도 열린다.
 * 자료는 하루에 한 번 바뀌므로 캐시를 먼저 주고 뒤에서 새 파일을 받아 둔다. */
var VERSION = 'mf-v4';
var CACHE = 'medi-find-' + VERSION;
var BASE = new URL('./', self.location.href);
var SHELL = ['./', 'index.html', 'app.css', 'js/data.js', 'js/app.js', 'manifest.webmanifest',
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
        if (k !== CACHE && k.indexOf('medi-find-') === 0) return caches.delete(k);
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
