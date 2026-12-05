/* ============================================================
   ai-capture — app.js
   시작: 포털 로그인 확인 → 암호화 저장소 열기 → 화면 · 동기화
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, D = global.KDCapData, UI = global.KDCapUI;
  var App = { store: null, sync: null };

  async function boot() {
    /* 1) 포털 로그인 확인 (로그인 화면에 기본 비밀번호 안내 없음 · 서버 토큰 필요) */
    if (!KD.guard('capture')) return;

    /* 2) 기기 저장소 — AES-256-GCM 암호문만 */
    var store = KD.store({
      app: 'ai-capture',
      empty: D.empty,
      normalize: D.normalize,
      onSave: function () { if (App.sync) App.sync.auto(); }
    });
    await store.init();
    App.store = store;
    UI.U.store = store;

    /* 3) 구글 시트 동기화(선택) */
    var sync = KD.sync({
      store: store,
      doc: 'ai-capture',
      merge: D.merge,
      onStatus: function () { try { UI.renderSync(); } catch (e) {} }
    });
    App.sync = sync;
    UI.U.sync = sync;

    UI.bind();
    var v = (location.hash || '').replace('#', '');
    if (['capture', 'review', 'docs', 'set'].indexOf(v) < 0) v = 'capture';

    /* 이미 검수 중이던 문서가 있으면 검수 화면으로 */
    if (v === 'capture' && store.get().draft && store.get().draft.items.length) v = 'review';
    UI.go(v);
    UI.renderAll();

    if (sync.isOn()) {
      setTimeout(function () {
        sync.now('auto').then(function () { UI.renderAll(); }).catch(function () { /* 조용히 */ });
      }, 1500);
    }
  }

  global.KDCapApp = App;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
