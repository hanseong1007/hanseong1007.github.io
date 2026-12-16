/* 사장님 세무·절세 계산기 — service worker
   · 앱 껍데기는 새로 받고(네트워크 우선), 인터넷이 없을 때만 저장본을 쓴다
   · Apps Script 동기화 요청(script.google.com)은 절대 저장하지 않는다(늘 새로) */
var CACHE = 'tax-calc-v1';
var SHELL = ['./', './index.html', './app.css', './js/core.js', './js/tax.js', './js/data.js', './js/sync.js', './js/ui.js', './js/app.js'];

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
  if (url.pathname.indexOf('/api/') >= 0 || url.hostname.indexOf('script.google.com') >= 0) return;  /* 항상 새로 */
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && url.origin === location.origin) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () { return caches.match(req).then(function (r) { return r || caches.match('./index.html'); }); })
  );
});
