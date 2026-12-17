/* ============================================================
   제품영양성분 — app.js
   시작하기
   ============================================================ */
(function (global) {
  'use strict';
  function start() {
    global.NL.boot().catch(function (e) {
      console.error(e);
      var t = document.getElementById('toast');
      if (t) { t.textContent = '앱을 시작하지 못했어요. 새로고침해 주세요.'; t.classList.add('on'); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
