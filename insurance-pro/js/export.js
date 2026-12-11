/* ============================================================
   설계사 보험 워크스페이스 — export.js
   · A4 인쇄 / PDF 저장(브라우저 인쇄)
   · 리포트 PNG 저장(html2canvas, 이 폴더 안)
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP;
  var loading = null;

  function ensureH2C() {
    if (global.html2canvas) return Promise.resolve();
    if (!loading) {
      loading = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = 'vendor/html2canvas/html2canvas.min.js';
        s.onload = res;
        s.onerror = function () { rej(new Error('이미지 저장 도구를 불러오지 못했습니다')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  async function toPng(el, name) {
    await ensureH2C();
    var canvas = await global.html2canvas(el, {
      backgroundColor: '#ffffff',
      scale: Math.min(3, Math.max(2, global.devicePixelRatio || 2)),
      useCORS: true,
      logging: false,
      windowWidth: el.scrollWidth,
      windowHeight: el.scrollHeight
    });
    return await new Promise(function (res, rej) {
      canvas.toBlob(function (blob) {
        if (!blob) return rej(new Error('이미지를 만들지 못했습니다'));
        var a = document.createElement('a');
        var url = URL.createObjectURL(blob);
        a.href = url;
        a.download = (name || '보장분석') + '.png';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
        res({ size: blob.size, name: a.download });
      }, 'image/png');
    });
  }

  var printing = false, last = 0;
  function print() {
    var now = Date.now();
    if (printing || now - last < 1200) return;
    printing = true; last = now;
    setTimeout(function () { try { global.print(); } finally { setTimeout(function () { printing = false; }, 800); } }, 80);
  }

  /* 클립보드용 텍스트 */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  IP.Export = { toPng: toPng, print: print, copy: copy };
})(window);
