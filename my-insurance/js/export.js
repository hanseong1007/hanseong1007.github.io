/* ============================================================
   우리 가족 보험 보장분석 — export.js
   · 리포트 PNG 저장(html2canvas, 이 폴더 안)
   · A4 인쇄 / PDF 저장(브라우저 인쇄)
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI;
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

  var printing = false;
  var lastPrint = 0;
  function print() {
    var now = Date.now();
    if (printing || now - lastPrint < 1200) return;
    printing = true;
    lastPrint = now;
    setTimeout(function () { try { global.print(); } finally { setTimeout(function () { printing = false; }, 800); } }, 60);
  }

  MI.Export = { toPng: toPng, print: print };
})(window);
