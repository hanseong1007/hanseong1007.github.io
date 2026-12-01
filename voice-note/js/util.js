/* ============================================================================
   util.js — 공통 도우미
   ========================================================================== */
(function (g) {
  'use strict';
  var U = {};

  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.$ = function (sel, root) { return (root || document).querySelector(sel); };
  U.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  U.debounce = function (fn, ms) {
    var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  };
  U.uid = function (pre) {
    return (pre || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };
  U.clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var toastT;
  U.toast = function (msg, ms) {
    var t = U.$('#toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, ms || 2000);
  };

  U.sheet = function (html, onOpen) {
    var w = U.$('#sheet'), b = U.$('#sheetBody');
    b.innerHTML = html;
    w.hidden = false;
    if (onOpen) onOpen(b);
    return b;
  };
  U.closeSheet = function () { var w = U.$('#sheet'); if (w) w.hidden = true; };

  var DAYS = ['일', '월', '화', '수', '목', '금', '토'];
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  U.pad = pad;
  U.today = function () {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  U.dayKey = function (iso) {
    if (!iso) return '';
    return String(iso).slice(0, 10);
  };
  U.fmtDay = function (key) {
    if (!key) return '';
    var t = U.today();
    if (key === t) return '오늘';
    var y = new Date(); y.setDate(y.getDate() - 1);
    var yKey = y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate());
    if (key === yKey) return '어제';
    var d = new Date(key + 'T00:00:00');
    if (isNaN(d)) return key;
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DAYS[d.getDay()] + ')';
  };
  U.fmtTime = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var ampm = d.getHours() < 12 ? '오전' : '오후';
    var h = d.getHours() % 12; if (!h) h = 12;
    return ampm + ' ' + h + ':' + pad(d.getMinutes());
  };
  U.fileNameSafe = function (s) {
    return String(s || '').replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim();
  };

  /* 파일 저장 (앱에서는 안드로이드 다리, 웹에서는 내려받기) */
  U.saveBlob = function (blob, name) {
    if (g.VoiceNoteApp && g.VoiceNoteApp.saveDataUrl) {
      var rd = new FileReader();
      rd.onload = function () { try { g.VoiceNoteApp.saveDataUrl(rd.result, name); } catch (e) {} };
      rd.readAsDataURL(blob);
      return true;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 4000);
    return true;
  };
  U.saveText = function (text, name) {
    var blob = new Blob(['\ufeff' + String(text == null ? '' : text)], { type: 'text/plain;charset=utf-8' });
    return U.saveBlob(blob, name);
  };

  /* 공유 (안드로이드 공유 창 / 웹 share) */
  U.share = function (opts) {
    opts = opts || {};
    if (g.VoiceNoteApp && g.VoiceNoteApp.share) {
      g.VoiceNoteApp.share(opts.text || opts.title || '');
      return Promise.resolve('app');
    }
    if (navigator.share) {
      return navigator.share(opts).then(function () { return 'ok'; }, function () { return 'cancel'; });
    }
    return Clova.copy(opts.text || '').then(function (ok) { return ok ? 'copy' : 'fail'; });
  };

  g.U = U;
})(window);
