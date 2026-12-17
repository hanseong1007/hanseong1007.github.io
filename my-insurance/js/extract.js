/* ============================================================
   우리 가족 보험 보장분석 — extract.js
   · PDF 글자 뽑기(pdfjs, 이 폴더 안에 들어 있음)
   · 사진·스캔본은 브라우저 안 OCR(tesseract.js)로 글자 뽑기
   · 파일은 어디로도 올라가지 않는다
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI;

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('파일을 불러오지 못했습니다: ' + src)); };
      document.head.appendChild(s);
    });
  }

  var pdfReady = null;
  function ensurePdf() {
    if (global.pdfjsLib) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      return Promise.resolve();
    }
    if (!pdfReady) {
      pdfReady = loadScript('vendor/pdfjs/pdf.min.js').then(function () {
        if (!global.pdfjsLib) throw new Error('PDF 엔진을 읽지 못했습니다');
        global.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      });
    }
    return pdfReady;
  }

  /* PDF 한 쪽의 글자를 줄 단위로 정리 */
  function pageToText(page) {
    return page.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false }).then(function (tc) {
      var items = (tc.items || []).filter(function (it) { return it.str && it.str.trim(); });
      if (!items.length) return '';
      var rows = [];
      items.forEach(function (it) {
        var y = Math.round(it.transform[5]);
        var x = it.transform[4];
        var row = null;
        for (var i = 0; i < rows.length; i++) {
          if (Math.abs(rows[i].y - y) <= 3) { row = rows[i]; break; }
        }
        if (!row) { row = { y: y, cells: [] }; rows.push(row); }
        row.cells.push({ x: x, w: it.width || 0, s: it.str });
      });
      rows.sort(function (a, b) { return b.y - a.y; });
      return rows.map(function (r) {
        r.cells.sort(function (a, b) { return a.x - b.x; });
        var out = '';
        var prevEnd = null;
        r.cells.forEach(function (c) {
          if (prevEnd != null) {
            var gap = c.x - prevEnd;
            out += gap > 14 ? '   ' : (gap > 2 ? ' ' : '');
          }
          out += c.s;
          prevEnd = c.x + c.w;
        });
        return out.replace(/\s+$/, '');
      }).join('\n');
    });
  }

  async function pdfToText(data, opts) {
    opts = opts || {};
    await ensurePdf();
    var doc;
    try {
      doc = await global.pdfjsLib.getDocument({ data: data, password: opts.password || undefined, isEvalSupported: false, useSystemFonts: true }).promise;
    } catch (e) {
      if (e && (e.name === 'PasswordException' || e.code === 1 || e.code === 2)) {
        var perr = new Error('암호가 걸린 PDF예요. 증권에 적힌 암호(생년월일 6자리 등)를 넣어 주세요.');
        perr.code = 'need_password';
        throw perr;
      }
      throw e;
    }
    var pages = [];
    var n = Math.min(doc.numPages, 12);
    for (var i = 1; i <= n; i++) {
      var page = await doc.getPage(i);
      var t = await pageToText(page);
      pages.push(t);
      page.cleanup();
    }
    var text = pages.join('\n');
    return { text: text, numPages: doc.numPages, pageCount: n, hasText: text.replace(/\s/g, '').length > 40 };
  }

  /* 스캔 PDF 쪽을 그림으로 그려 OCR */
  async function pdfPagesToImages(data, max) {
    await ensurePdf();
    var doc = await global.pdfjsLib.getDocument({ data: data, isEvalSupported: false }).promise;
    var out = [];
    var n = Math.min(doc.numPages, max || 2);
    for (var i = 1; i <= n; i++) {
      var page = await doc.getPage(i);
      var vp = page.getViewport({ scale: 2.2 });
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      out.push(canvas.toDataURL('image/png'));
      page.cleanup();
    }
    return out;
  }

  /* ---------- OCR ---------- */
  var tessReady = null;
  function ensureTesseract() {
    if (global.Tesseract) return Promise.resolve();
    if (!tessReady) tessReady = loadScript('vendor/tesseract/tesseract.min.js');
    return tessReady;
  }

  var worker = null;
  async function getWorker(onProgress) {
    await ensureTesseract();
    if (worker) return worker;
    worker = await global.Tesseract.createWorker('kor+eng', 1, {
      workerPath: 'vendor/tesseract/worker.min.js',
      corePath: 'vendor/tesseract/',
      langPath: 'vendor/tesseract/lang',
      gzip: true,
      logger: function (m) {
        if (onProgress && m && /recognizing|loading language|initializing/.test(m.status)) {
          onProgress(m.status, Number(m.progress) || 0);
        }
      }
    });
    return worker;
  }

  async function ocrImage(source, onProgress) {
    var w = await getWorker(onProgress);
    var r = await w.recognize(source);
    return (r && r.data && r.data.text) || '';
  }

  async function terminate() {
    if (worker) { try { await worker.terminate(); } catch (e) {} worker = null; }
  }

  /* ---------- 파일 하나 처리 ---------- */
  async function readFile(file, opts) {
    opts = opts || {};
    var name = String(file.name || '');
    var type = String(file.type || '');
    var out = { name: name, kind: '', text: '', pages: 0, note: '' };
    if (/\.pdf$/i.test(name) || type === 'application/pdf') {
      out.kind = 'pdf';
      var buf = await file.arrayBuffer();
      var r = await pdfToText(buf, opts);
      out.pages = r.numPages;
      out.text = r.text;
      if (!r.hasText) {
        out.note = '글자가 없는 스캔 PDF라 사진으로 읽어 볼게요.';
        if (opts.ocr !== false) {
          var imgs = await pdfPagesToImages(buf, 2);
          var acc = [];
          for (var i = 0; i < imgs.length; i++) {
            if (opts.onProgress) opts.onProgress('스캔본 글자 읽는 중 ' + (i + 1) + '/' + imgs.length, (i / imgs.length));
            acc.push(await ocrImage(imgs[i], opts.onProgress));
          }
          out.text = acc.join('\n');
          out.kind = 'scan';
        }
      }
      return out;
    }
    if (/^image\//.test(type) || /\.(png|jpe?g|webp|bmp)$/i.test(name)) {
      out.kind = 'image';
      if (opts.ocr === false) return out;
      out.text = await ocrImage(file, opts.onProgress);
      return out;
    }
    if (/\.txt$/i.test(name) || /text\/plain/.test(type)) {
      out.kind = 'text';
      out.text = await file.text();
      return out;
    }
    throw new Error('PDF·사진·텍스트 파일만 읽을 수 있어요.');
  }

  MI.Extract = { readFile: readFile, pdfToText: pdfToText, ocrImage: ocrImage, ensurePdf: ensurePdf, ensureTesseract: ensureTesseract, terminate: terminate };
})(window);
