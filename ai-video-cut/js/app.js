/* ✂️ AI 영상편집기 — app.js (시작) */
(function (global) {
  'use strict';
  var A = global.AVC;

  async function boot() {
    try {
      await A.Store.init();
    } catch (e) {
      console.error('저장소를 열지 못했습니다', e);
      A.Store.state = A.emptyState();
    }
    A.UI.init();

    /* 서비스 워커 (오프라인 껍데기) — 실패해도 앱은 그대로 동작 */
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {}
    }

    /* 다른 탭에서 바꾼 내용이 있으면 다시 읽기 */
    global.addEventListener('storage', function (ev) {
      if (ev.key === A.LS.data) {
        A.Store.loadState().then(function () { A.UI.renderTab(); }).catch(function () {});
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
