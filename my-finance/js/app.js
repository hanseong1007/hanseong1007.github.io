/* ============================================================
   나의 가계부 — app.js
   시작 · 잠금 화면 · 탭 · 서비스워커
   ============================================================ */
(function (global) {
  'use strict';
  var MF = global.MF, Store = MF.Store;
  var pin = '';
  var lockMsgEl, dotsEl;

  function dots() {
    if (!dotsEl) return;
    var n = Math.max(4, pin.length);
    var h = '';
    for (var i = 0; i < n; i++) h += '<i class="' + (i < pin.length ? 'on' : '') + '"></i>';
    dotsEl.innerHTML = h;
  }

  function showLockScreen() {
    var lock = document.getElementById('lockScreen');
    var app = document.getElementById('app');
    app.hidden = true;
    lock.hidden = false;
    lockMsgEl = document.getElementById('lockMsg');
    dotsEl = document.getElementById('pinDots');
    pin = '';
    dots();
    if (lockMsgEl) lockMsgEl.textContent = '';
  }

  function start() {
    document.getElementById('lockScreen').hidden = true;
    document.getElementById('app').hidden = false;
    pin = '';
    try { MF.UI.init(); } catch (e) { console.error(e); showFatal(e); }
    registerSW();
    MF.onChange = function () {
      if (MF._fromSync) return;
      MF.Sync.schedule();
    };
  }

  function showFatal(e) {
    var t = document.getElementById('toast');
    if (t) { t.textContent = '화면을 그리지 못했습니다. 새로고침해 주세요.'; t.classList.add('show'); }
    console.error('fatal', e);
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function (e) { console.warn('SW', e); });
  }

  async function tryUnlock() {
    if (pin.length < 4) { lockMsgEl.textContent = 'PIN 을 4자리 이상 넣어 주세요'; return; }
    lockMsgEl.textContent = '확인 중…';
    try {
      await Store.unlock(pin);
      start();
      MF.UI.toast('열었어요');
      MF.UI.renderAll();
    } catch (e) {
      lockMsgEl.textContent = e.message || 'PIN 이 맞지 않습니다';
      pin = '';
      dots();
    }
  }

  function bindPin() {
    var pad = document.getElementById('pinPad');
    if (!pad) return;
    pad.addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (!b) return;
      var k = b.getAttribute('data-k');
      if (k === 'del') pin = pin.slice(0, -1);
      else if (k === 'ok') { tryUnlock(); return; }
      else if (/^\d$/.test(k) && pin.length < 8) pin += k;
      if (lockMsgEl && lockMsgEl.textContent === 'PIN 이 맞지 않습니다') lockMsgEl.textContent = '';
      dots();
      if (pin.length >= 4 && k !== 'del') {
        /* 4자리 PIN 이면 자동으로 열어 본다 (8자리 PIN 은 열기 버튼) */
        var rec = Store.lockRec;
        if (rec && /^\d{4}$/.test(pin)) { /* 그대로 두고 열기 버튼을 누르게 한다 */ }
      }
    });
    document.addEventListener('keydown', function (e) {
      if (document.getElementById('lockScreen').hidden) return;
      if (/^\d$/.test(e.key) && pin.length < 8) { pin += e.key; dots(); }
      else if (e.key === 'Backspace') { pin = pin.slice(0, -1); dots(); }
      else if (e.key === 'Enter') tryUnlock();
    });
    var reset = document.getElementById('lockReset');
    if (reset) reset.onclick = function () {
      if (!confirm('이 기기에 잠긴 자료를 모두 지우고 새로 시작할까요? 되돌릴 수 없습니다. (구글 시트에 백업이 있으면 새 기기에서 복원할 수 있어요)')) return;
      if (!confirm('정말 지울까요? 한 번 더 확인합니다.')) return;
      Store.resetLockedData().then(function () { start(); MF.UI.toast('새로 시작했어요'); });
    };
  }

  async function boot() {
    bindPin();
    try {
      await Store.init();
    } catch (e) {
      console.error('init', e);
      if (!window.crypto || !window.crypto.subtle) {
        document.body.innerHTML = '<div style="padding:24px;font-family:system-ui;line-height:1.8">이 브라우저에서는 암호화 기능을 쓸 수 없습니다.<br>크롬·삼성 인터넷의 최신 버전으로 열어 주세요.<br><small>' + MF.esc(e.message || '') + '</small></div>';
        return;
      }
    }
    if (Store.locked) { showLockScreen(); return; }
    start();
  }

  global.MF.showLock = showLockScreen;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
