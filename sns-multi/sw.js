/* SNS 원소스 멀티유즈 서비스워커
 * 앱 껍데기를 저장해 두어 지하주차장·비행기에서도 열린다.
 * 문구·사진·일정은 모두 기기 안(localStorage)에만 있어 네트워크가 없어도 그대로 동작한다. */
var VERSION = 'sns-multi-v3';
var CACHE = 'sns-multi-' + VERSION;
var BASE = new URL('./', self.location.href);
var SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/writer.js', 'js/photo.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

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
        if (k !== CACHE && k.indexOf('sns-multi-') === 0) return caches.delete(k);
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
