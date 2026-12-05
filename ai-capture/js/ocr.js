/* ============================================================
   ai-capture — ocr.js
   브라우저 안에서만 도는 무료 OCR (tesseract.js · 한국어+영어)
   사진은 어디로도 보내지 않는다. 서버·인터넷 없이 이 기기에서 글자만 뽑는다.
   ============================================================ */
(function (global) {
  'use strict';

  var worker = null, loading = null, loadedScript = null;

  function loadScript(src) {
    if (loadedScript) return loadedScript;
    loadedScript = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('OCR 프로그램을 불러오지 못했습니다')); };
      document.head.appendChild(s);
    });
    return loadedScript;
  }

  async function getWorker(onProgress) {
    if (!global.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
    if (worker) return worker;
    worker = await global.Tesseract.createWorker('kor+eng', 1, {
      workerPath: 'vendor/tesseract/worker.min.js',
      corePath: 'vendor/tesseract/',
      langPath: 'vendor/tesseract/lang',
      gzip: true,
      logger: function (m) {
        if (!onProgress || !m) return;
        if (/recognizing|loading language|initializing|loading tesseract/i.test(m.status || '')) {
          onProgress(m.status, Number(m.progress) || 0);
        }
      }
    });
    try { await worker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' }); } catch (e) {}
    return worker;
  }

  /* 사진을 OCR 하기 좋게: 키우고, 회색조 + 대비, 표의 긴 줄(칸 구분선)을 지운다 */
  function prepImage(file, maxSide) {
    return new Promise(function (res, rej) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          var scale = 1;
          var target = maxSide || 2000;
          if (Math.max(w, h) < 1200) scale = Math.min(2.6, 2400 / Math.max(w, h));
          else if (Math.max(w, h) > target) scale = target / Math.max(w, h);
          var cw = Math.round(w * scale), ch = Math.round(h * scale);
          var cv = document.createElement('canvas');
          cv.width = cw; cv.height = ch;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          URL.revokeObjectURL(url);
          try { cleanCanvas(ctx, cw, ch); } catch (e) { /* 손대지 못해도 원본으로 계속 */ }
          res(cv);
        } catch (e) { URL.revokeObjectURL(url); rej(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('사진을 열지 못했습니다')); };
      img.src = url;
    });
  }

  /* 회색조 · 대비 · 표의 긴 가로/세로 줄 지우기 (표 안 글자가 잘 읽히도록) */
  function cleanCanvas(ctx, w, h) {
    var data = ctx.getImageData(0, 0, w, h);
    var d = data.data, i, x, y, n = d.length;
    var gray = new Uint8Array(w * h);
    var min = 255, max = 0;
    for (i = 0; i < n; i += 4) {
      var g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      gray[i >> 2] = g;
      if (g < min) min = g;
      if (g > max) max = g;
    }
    var span = Math.max(1, max - min);
    var stretch = span < 210;
    /* 이진화 (대비 늘린 뒤 165 기준) */
    var bin = new Uint8Array(w * h);
    for (i = 0; i < w * h; i++) {
      var v = stretch ? (gray[i] - min) * 255 / span : gray[i];
      bin[i] = v < 172 ? 1 : 0;
    }
    /* 긴 가로줄 지우기: 폭의 22% 넘게 이어진 검은 픽셀 */
    var minH = Math.max(40, Math.round(w * 0.22));
    for (y = 0; y < h; y++) {
      var run = 0;
      for (x = 0; x <= w; x++) {
        var on = x < w && bin[y * w + x];
        if (on) run++;
        else {
          if (run >= minH) for (var k = x - run; k < x; k++) bin[y * w + k] = 0;
          run = 0;
        }
      }
    }
    /* 긴 세로줄 지우기: 높이의 10% 넘게 이어진 검은 픽셀 */
    var minV = Math.max(30, Math.round(h * 0.10));
    for (x = 0; x < w; x++) {
      var rv = 0;
      for (y = 0; y <= h; y++) {
        var onv = y < h && bin[y * w + x];
        if (onv) rv++;
        else {
          if (rv >= minV) for (var k2 = y - rv; k2 < y; k2++) bin[k2 * w + x] = 0;
          rv = 0;
        }
      }
    }
    /* 다시 그리기 */
    for (i = 0; i < w * h; i++) {
      var val = bin[i] ? 0 : 255;
      var p = i * 4;
      d[p] = d[p + 1] = d[p + 2] = val;
      d[p + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  }

  async function recognize(file, onProgress) {
    if (onProgress) onProgress('준비 중', 0.02);
    var cv = await prepImage(file);
    var w = await getWorker(onProgress);
    if (onProgress) onProgress('글자 읽는 중', 0.25);
    try { await w.setParameters({ tessedit_pageseg_mode: '6' }); } catch (e) {}
    var r = await w.recognize(cv);
    var text = (r && r.data && r.data.text) || '';
    /* 0.3 초과 신뢰도 줄만 남기면 오히려 표가 깨져서 그대로 쓴다 */
    if (onProgress) onProgress('다 읽었습니다', 1);
    return text;
  }

  async function terminate() {
    if (worker) { try { await worker.terminate(); } catch (e) {} worker = null; }
  }

  global.KDOCR = { recognize: recognize, terminate: terminate, prepImage: prepImage };
})(window);
