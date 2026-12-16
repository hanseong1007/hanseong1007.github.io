/* AI PPT 스튜디오 — app.js (시작) */
(function () {
  'use strict';
  function start() {
    AP.Store.init().then(function () {
      AP.UI.init();
    }).catch(function (err) {
      console.error('시작 실패', err);
      var boot = document.getElementById('boot');
      if (boot) boot.textContent = '앱을 준비하지 못했어요. 새로고침해 주세요.';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  /* PWA 서비스워커 */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
