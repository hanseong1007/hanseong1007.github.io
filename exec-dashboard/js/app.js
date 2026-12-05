/* ============================================================
   exec-dashboard — app.js
   시작: 포털 로그인 확인 → 암호화 장부 열기 → ai-capture 불러오기 → 화면
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, D = global.KDExecData, UI = global.KDExecUI;
  var App = { store: null, sync: null };

  async function boot() {
    if (!KD.guard('exec')) return;

    var store = KD.store({
      app: 'exec-dashboard',
      empty: D.empty,
      normalize: D.normalize,
      onSave: function () { if (App.sync) App.sync.auto(); }
    });
    await store.init();
    App.store = store;
    UI.U.store = store;

    var sync = KD.sync({
      store: store,
      doc: 'exec-dashboard',
      merge: D.merge,
      onStatus: function () { try { UI.renderSync(); } catch (e) {} }
    });
    App.sync = sync;
    UI.U.sync = sync;

    UI.bind();
    var v = (location.hash || '').replace('#', '');
    if (['summary', 'rec', 'ai', 'rep', 'set'].indexOf(v) < 0) v = 'summary';
    UI.go(v);

    /* AI 발주 인식 문서를 조용히 읽어 미수금·발주에 반영 */
    try { await UI.importCapture(true); } catch (e) {}
    UI.renderAll();

    if (sync.isOn()) {
      setTimeout(function () {
        sync.now('auto').then(function () {
          UI.renderAll();
          return UI.importCapture(true);
        }).then(function () { UI.renderAll(); }).catch(function () {});
      }, 1500);
    }
  }

  global.KDExecApp = App;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
