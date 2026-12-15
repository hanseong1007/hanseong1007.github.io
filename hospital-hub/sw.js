/* 병원 통합그룹웨어 서비스워커
 * 앱 껍데기와 화면 파일을 저장해 인터넷이 약해도 열린다.
 * 업무 자료는 기기 안(암호문)에 있으므로 캐시와 무관하다. */
var VERSION = 'hh-v1';
var CACHE = 'hospital-hub-' + VERSION;
var BASE = new URL('./', self.location.href);
var SHELL = ['./', 'index.html', 'app.css',
  'js/core.js', 'js/data.js', 'js/auth.js', 'js/sync-default.js', 'js/sync.js', 'js/ui.js', 'js/hr.js', 'js/appr.js',
  'js/notice.js', 'js/office.js', 'js/comp.js', 'js/comm.js', 'js/biz.js', 'js/admin.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (p) {
        return c.add(new Request(new URL(p, BASE).href, { cache: 'reload' })).catch(function () { });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf('hospital-hub-') === 0) return caches.delete(k);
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
