/* AI 보이스 스튜디오 서비스워커
 * - 앱 껍데기(HTML·CSS·JS·아이콘)만 저장해 인터넷이 끊겨도 열린다.
 * - 녹음·프로젝트는 IndexedDB 에 있고 여기서는 건드리지 않는다.
 * - 화면(HTML)은 네트워크 우선 → 새로 올리면 다음 접속에 바로 반영.
 * - /api/ 요청은 절대 캐시하지 않는다(성우 음성은 매번 새로 만든다).
 */
const VERSION = 'vs-v1';
const CACHE = 'voice-studio-' + VERSION;
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/core.js', 'js/audio.js', 'js/bgm.js', 'js/tts.js', 'js/rec.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(SHELL.map((p) =>
      c.add(new Request(new URL(p, self.location.href).href, { cache: 'reload' })).catch(() => {})
    ))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => {
      if (k !== CACHE && k.indexOf('voice-studio-') === 0) return caches.delete(k);
      return null;
    }))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;          // API·외부는 그대로
  if (url.pathname.indexOf('/api/') >= 0) return;

  const isDoc = req.mode === 'navigate' || /\.html?$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isDoc) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('index.html')))
  );
});
