/* ============================================================
   💬 AI 단톡방 — app.js (시작)
   ============================================================ */
(function () {
  'use strict';
  var A = window.AT, Sync = A.Sync, UI = A.UI;

  async function boot() {
    await A.Store.init();
    UI.mount();

    if (Sync.isOn()) {
      /* 켜져 있으면 조용히 한 번 맞춘다 — 화면에는 작은 점만 */
      Sync.setDot('wait');
      Sync.syncNow().then(function (r) {
        Sync.setDot('ok', r.at);
        UI.onSynced();
      }).catch(function () { Sync.setDot('off'); });
    } else {
      Sync.setDot('');
    }

    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) {}
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
