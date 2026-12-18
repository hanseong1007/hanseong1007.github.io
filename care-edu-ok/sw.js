/* 교육원 출결OK 서비스워커 — 앱 껍데기만 저장한다.
 * 출결·교육생·강사 자료는 localStorage 에 있고, 구글 시트 동기화 요청은 건드리지 않는다.
 */
const VERSION = 'ceo-v1';
const CACHE = 'care-edu-ok-' + VERSION;
const BASE = new URL('./', self.location.href);
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/qr.js', 'js/core.js', 'js/home.js', 'js/attend.js', 'js/students.js', 'js/teachers.js',
  'js/docs.js', 'js/checkin.js', 'js/settings.js', 'js/seed.js', 'sync.js', 'Code.gs',
  'vendor/xlsx.full.min.js', 'vendor/zxing.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png'
];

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
        if (k !== CACHE && k.indexOf('care-edu-ok-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;          /* 시트 동기화 응답은 그대로 */
  if (url.pathname.indexOf(BASE.pathname) !== 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) cachePut(req, res.clone());
        return res;
      }).catch(function () {
        return caches.match(new URL('index.html', BASE).href).then(function (hit) { return hit || caches.match(BASE.href); });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      const fresh = fetch(req).then(function (res) {
        if (res && res.ok) cachePut(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || fresh;
    })
  );
});

function cachePut(req, res) {
  try { caches.open(CACHE).then(function (c) { c.put(req, res); }); } catch (e) { }
}
