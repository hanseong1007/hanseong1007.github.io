/* 그랜터 비즈 서비스워커 — 앱 껍데기만 저장한다.
 * 거래·증빙 자료는 localStorage 에 암호문으로 있고, 구글 시트·Gemini 요청은 건드리지 않는다.
 */
const VERSION = 'bf-v5';   /* 앱을 고쳐 올릴 때 이 값을 올리면 기존 폰도 새 화면을 받는다 */
const CACHE = 'biz-finance-' + VERSION;
const BASE = new URL('./', self.location.href);
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/core.js', 'js/data.js', 'js/import.js', 'js/sync.js', 'js/ai.js', 'js/ui.js', 'js/app.js',
  'vendor/xlsx.full.min.js', 'icons/icon-192.png', 'icons/icon-512.png'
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
        if (k !== CACHE && k.indexOf('biz-finance-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;          /* 시트·Gemini 는 그대로 */
  if (url.pathname.indexOf(BASE.pathname) !== 0) return;
  if (url.pathname.indexOf('/apps-script/') >= 0) return;    /* 서버 코드는 늘 새로 받는다 */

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
  if (!res || res.status !== 200 || res.type === 'opaque') return;
  caches.open(CACHE).then(function (c) { c.put(req, res).catch(function () {}); });
}
