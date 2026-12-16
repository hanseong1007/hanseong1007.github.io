/* 리드북 — app.js: 시작 */
(function () {
  'use strict';
  function boot() {
    if (window.LB && LB.UI) {
      LB.UI.init().catch(function (e) { console.error('리드북 시작 오류', e); });
    }
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
