/* 마이뮤직 스코어 서비스워커
 * - 앱 껍데기(HTML·CSS·JS·아이콘)만 저장해서 인터넷이 끊겨도 열리게 한다.
 * - 악보·필기는 IndexedDB 에 있고, 여기서는 건드리지 않는다.
 * - 화면(HTML)은 네트워크 우선 → 새로 올리면 다음 접속에 바로 반영.
 */
const VERSION = 'ms-v2';
const CACHE = 'music-score-' + VERSION;
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/core.js', 'js/samples.js', 'js/pdf.js', 'js/scan.js', 'js/annotate.js',
  'js/viewer.js', 'js/library.js', 'js/setlist.js', 'js/tools.js', 'js/practice.js', 'js/app.js',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (p) {
        return c.add(new Request(new URL(p, self.location.href).href, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf('music-score-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf(self.registration.scope.replace(location.origin, '')) !== 0) return;

  if (req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0) {
    e.respondWith(
      fetch(req).then(function (res) {
        const copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (r) {
          return r || caches.match('index.html', { ignoreSearch: true });
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      const net = fetch(req).then(function (res) {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit || Response.error(); });
      return hit || net;   /* 빠르게 캐시로 열고, 새 파일은 뒤에서 받아 둔다 */
    })
  );
});
