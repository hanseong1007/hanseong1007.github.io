/* 케어허브 서비스워커 — 앱 껍데기만 저장한다.
 * 수급자·일지·바이탈 자료는 localStorage 에 있고, 구글 시트 동기화 요청은 건드리지 않는다.
 */
const VERSION = 'ch-v1';
const CACHE = 'care-hub-' + VERSION;
const BASE = new URL('./', self.location.href);
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/core.js', 'js/ai.js', 'js/home.js', 'js/journal.js', 'js/vitals.js',
  'js/people.js', 'js/eval.js', 'js/settings.js', 'js/seed.js', 'sync.js', 'Code.gs',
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
        if (k !== CACHE && k.indexOf('care-hub-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;          /* 시트 동기화·Gemini 는 그대로 */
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
