/* ============================================================
   사장님 세무·절세 계산기 — app.js
   시작하기 · 탭 이동 · 버튼 연결
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.TC, S = C.Sync, UI = C.UI;
  var $ = C.$, $$ = C.$$;

  async function boot() {
    try { await C.Store.init(); } catch (e) { console.error(e); }
    $('#app').hidden = false;
    bindStatic();

    var ui = C.readJSON(C.LS.ui, null) || {};
    if (ui.cat && global.TaxCalcEngine.CATS.indexOf(ui.cat) >= 0) UI.cur.cat = ui.cat;
    if (ui.view === 'saves' || ui.view === 'set') UI.go(ui.view);
    else UI.go('home');
    UI.renderHome();

    S.setDot(S.isOn() ? 'ok' : '');
    if (S.isOn()) {
      S.syncNow().then(function (r) { UI.renderAll(); S.setDot('ok', r.at); }).catch(function () { S.setDot('off'); });
    }

    /* 5분마다 조용히 — 알림 없이 (화면에는 작은 상태 점만) */
    setInterval(function () {
      if (document.hidden || !S.isOn()) return;
      S.syncNow().then(function (r) { S.setDot('ok', r.at); UI.onSynced(); }).catch(function () { S.setDot('off'); });
    }, 5 * 60 * 1000);

    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) {}
    }
  }

  function bindStatic() {
    $$('#tabs button').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.go); });
    });
    $('#btnBack').addEventListener('click', function () { UI.go('home'); });
    $('#btnSave').addEventListener('click', function () { UI.saveCurrent(); });
    $('#btnPrintCalc').addEventListener('click', function () { UI.doPrint('calc'); });
    $('#btnCompare').addEventListener('click', function () { UI.showCompare(); });
    $('#btnPrintSaves').addEventListener('click', function () { UI.doPrint('saves'); });

    var form = $('#calcForm');
    form.addEventListener('input', function (e) { UI.onFormInput(e); });
    form.addEventListener('change', function (e) { UI.onFormChange(e); });
    form.addEventListener('click', function (e) { UI.onFormClick(e); });

    document.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      if (el.tagName === 'INPUT' && el.type === 'checkbox') return; /* change 에서 처리 */
      UI.act(el, e);
    });
    document.addEventListener('change', function (e) {
      var el = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      if (el.tagName === 'INPUT' && el.type === 'checkbox') UI.act(el, e);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
