/* ============================================================
   차량 운행일지 — app.js
   앱 시작 · 탭 · 머리 버튼 · 자동 동기화 · 서비스워커
   ============================================================ */
(function (global) {
  'use strict';
  var CL = global.CL, D = CL.Data, UI = CL.UI;

  async function boot() {
    await CL.Store.init();
    CL.Store.state = D.normalizeState(CL.Store.state);

    UI.bindLock();

    if (CL.Store.locked) { UI.showLock(); return; }
    document.getElementById('app').hidden = false;

    /* 탭 */
    document.getElementById('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-go]');
      if (b) UI.go(b.dataset.go);
    });
    /* 머리 버튼 */
    document.getElementById('btnSet').onclick = function () { UI.settingsSheet(); };
    document.getElementById('btnSync').onclick = function () { UI.syncSheet(); };
    document.getElementById('btnLockNow').onclick = function () {
      if (CL.Store.lockRec) { CL.Store.locked = true; UI.showLock(); }
      else { UI.toast('설정에서 PIN을 먼저 정해 주세요'); UI.settingsSheet(); }
    };
    /* 달 이동 */
    document.getElementById('monthbar').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.m) UI.month(CL.addMonths(UI.month(), Number(b.dataset.m)));
      else if (b.id === 'mToday') UI.month(CL.thisMonth());
      UI.renderView();
    });
    /* + 버튼 */
    document.getElementById('fab').onclick = function () { UI.tripSheet(null); };

    /* 자료가 바뀌면 조용히 동기화 예약 */
    CL.onChange = function () { CL.Sync.schedule(); };

    /* 저장된 운행 중 기록이 있으면 이어서 */
    UI.resumeLive();

    UI.renderAll();

    /* 잠금 풀고 들어오면 최신으로 */
    if (CL.Sync.isOn()) {
      setTimeout(function () {
        CL.Sync.syncNow().then(function () { UI.renderAll(); }).catch(function () {
          UI.syncBadge('☁️ 동기화 대기 · 눌러서 설정');
        });
      }, 900);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && CL.Sync.isOn() && !CL.Store.locked) {
        CL.Sync.syncNow().then(function () { UI.renderAll(); }).catch(function () {});
      }
    });

    /* 서비스워커 — 앱 껍데기만 저장(자료는 localStorage 암호문) */
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
