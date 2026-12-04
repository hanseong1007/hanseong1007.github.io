/* ============================================================
   우리 가족 보험 보장분석 — app.js
   앱 시작
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI;

  async function boot() {
    await MI.Store.init();
    MI.Store.state = MI.Data.normalizeState(MI.Store.state);
    if (!MI.Store.state.active) MI.Store.state.active = MI.Store.state.members[0].id;

    MI.UI.bindLock();

    if (MI.Store.locked) {
      MI.UI.showLock();
      return;
    }
    document.getElementById('app').hidden = false;

    /* 탭 */
    document.getElementById('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-go]');
      if (b) MI.UI.go(b.dataset.go);
    });
    /* 설정 · 잠그기 */
    document.getElementById('btnSet').onclick = function () { MI.UI.settingsSheet(); };
    document.getElementById('btnLockNow').onclick = function () {
      if (MI.Store.lockRec) { MI.Store.locked = true; MI.UI.showLock(); }
      else { MI.UI.toast('설정에서 PIN을 먼저 정해 주세요'); MI.UI.settingsSheet(); }
    };
    document.getElementById('btnSync').onclick = function () {
      MI.UI.settingsSheet();
    };

    /* 처음 한 번만 — 가족 이름을 '본인'으로 */
    var m = MI.Data.activeMember();
    if (m && m.name === '본인' && !m.policies.length) {
      /* 그대로 둔다: 사용자가 이름을 바꿀 수 있게 */
    }

    MI.Data.recompute(m);
    MI.UI.renderAll();

    /* 동기화가 켜져 있으면 조용히 한 번 맞춘다 */
    if (MI.Sync.isOn()) {
      setTimeout(function () {
        MI.Sync.syncNow().then(function () { MI.UI.renderAll(); }).catch(function () {
          MI.UI.syncBadge('☁️ 동기화 대기 · 눌러서 설정');
        });
      }, 900);
    }

    /* 앱을 다시 열면 최신으로 */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && MI.Sync.isOn()) {
        MI.Sync.syncNow().then(function () { MI.UI.renderAll(); }).catch(function () {});
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
