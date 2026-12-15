/* ============================================================
   병원 통합그룹웨어 — app.js
   · 서비스 워커(오프라인) · 화면 준비 뒤 손질
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH;

  /* 화면이 100dvh 를 못 쓰는 옛 브라우저 보정 */
  function fixVh() {
    var vh = window.innerHeight * 0.01;
    document.documentElement.style.setProperty('--vh', vh + 'px');
  }
  fixVh();
  window.addEventListener('resize', fixVh);

  /* 오프라인에서도 열리게 서비스 워커 등록 */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    });
  }

  /* 뒤로가기: 모달이 열려 있으면 닫기, 아니면 홈으로 */
  window.addEventListener('popstate', function () {
    if (HH.closeTop()) return;
    if (HH.UI.current !== 'home') HH.UI.go('home');
  });

  /* 디버그용(개발 확인) — 화면에서 쓰지는 않습니다 */
  global.HHDEBUG = {
    state: function () { return HH.Store.state; },
    me: function () { return HH.Auth.current; }
  };
})(window);
