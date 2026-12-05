/* 경덕농수산 인사·근태·급여 — A4 문서 PDF 저장
   ─────────────────────────────────────────────────────────────
   · 안드로이드 앱(WebView)에서는 window.print() 가 빈 종이로 나오는 경우가 많다.
     그래서 인쇄 대신 '화면에 그린 문서를 그림으로 떠서 A4 PDF 파일로 저장'하는 길을 둔다.
   · 문서를 화면 밖(#stage)에 A4 폭(96dpi)으로 세워 두고 html2canvas 로 그림을 뜬 뒤,
     JPEG 로 묶어 PDF 한 장씩 담는다. 글꼴을 PDF 에 넣지 않아도 되므로 한글이 깨지지 않는다.
   · 파일 내려받기는 <a download> + blob. 경덕 앱(Android)은 blob 내려받기를 가로채
     다운로드/경덕농수산 폴더에 저장하고, 브라우저는 다운로드 폴더에 저장한다.
   · html2canvas(vendor/html2canvas.min.js)는 PDF 저장을 처음 누를 때 한 번만 불러온다.
*/
(function (global) {
  'use strict';

  var MM = 96 / 25.4;                  /* 1mm ≈ 3.7795px */
  var A4 = { w: 210 * MM, h: 297 * MM };  /* 793.7 × 1122.5px */
  var PT = 72 / 25.4;                  /* 1mm ≈ 2.8346pt */
  var PAGE = { w: 210 * PT, h: 297 * PT };/* 595.3 × 841.9pt */
  var H2C_SRC = 'vendor/html2canvas.min.js';
  var loading = null;

  function ensureHtml2Canvas() {
    if (global.html2canvas) return Promise.resolve();
    if (!loading) {
      loading = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = H2C_SRC;
        s.async = true;
        s.onload = function () { res(); };
        s.onerror = function () { loading = null; rej(new Error('PDF 저장 도구를 불러오지 못했습니다')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  function fontsReady() {
    if (global.document && document.fonts && document.fonts.ready) {
      return document.fonts.ready.then(function () { return null; }, function () { return null; });
    }
    return Promise.resolve(null);
  }

  /* ── 문서를 화면 밖 A4 지면에 세운다 ── */
  function makeStage(html, landscape, pad) {
    var pageW = landscape ? A4.h : A4.w;
    var stage = document.createElement('div');
    stage.className = 'kdw-export-stage' + (pad ? ' is-pad' : '');
    stage.style.width = Math.round(pageW) + 'px';
    stage.innerHTML = html;
    document.body.appendChild(stage);
    return stage;
  }

  /* ── 그림으로 뜨기 ── */
  function render(html, opts) {
    opts = opts || {};
    var landscape = !!opts.landscape;
    var pad = true;   /* 지면 여백 — .pdoc 자체 여백이 .paper-preview 안에서만 잡혀 있어 바깥에서는 지면이 직접 준다 */
    var stage = makeStage(html, landscape, pad);
    var scale = Math.min(3, Math.max(2, global.devicePixelRatio || 2));
    return fontsReady().then(ensureHtml2Canvas).then(function () {
      return global.html2canvas(stage, {
        backgroundColor: '#ffffff',
        scale: scale,
        useCORS: true,
        logging: false,
        /* PC 화면 기준으로 그린다 — 폰에서 눌러도 A4 지면 그대로 나오게 */
        windowWidth: 1400,
        windowHeight: Math.max(stage.scrollHeight + 80, 1200)
      });
    }).then(function (canvas) {
      stage.remove();
      return canvas;
    }, function (err) {
      stage.remove();
      throw err;
    });
  }

  /* ── 긴 문서는 A4 높이만큼 잘라 여러 장으로 ── */
  function slicePages(canvas, landscape) {
    var pageW = landscape ? PAGE.h : PAGE.w;
    var pageH = landscape ? PAGE.w : PAGE.h;
    var scale = pageW / canvas.width;          /* pt per px */
    var totalH = canvas.height * scale;
    var out = [];
    if (totalH <= pageH + 0.5) {
      out.push({ canvas: canvas, dw: pageW, dh: totalH, dy: pageH - totalH });
      return out;
    }
    var pageHpx = Math.floor(pageH / scale);
    var n = Math.ceil(canvas.height / pageHpx);
    for (var i = 0; i < n; i++) {
      var top = i * pageHpx;
      var h = Math.min(pageHpx, canvas.height - top);
      var slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = h;
      var ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h);
      out.push({ canvas: slice, dw: pageW, dh: h * scale, dy: pageH - h * scale });
    }
    return out;
  }

  /* ── JPEG 바이트 ── */
  function jpegBytes(canvas, quality) {
    var url = canvas.toDataURL('image/jpeg', quality || 0.92);
    var b64 = url.slice(url.indexOf(',') + 1);
    var bin = global.atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  /* ── 아주 작은 PDF 만들기 (그림 한 장씩) ── */
  function buildPdf(pages, landscape) {
    var pw = landscape ? PAGE.h : PAGE.w;
    var ph = landscape ? PAGE.w : PAGE.h;
    var chunks = [], len = 0, offsets = [];
    function push(u8) { chunks.push(u8); len += u8.length; }
    function str(s) {
      var u = new TextEncoder().encode(s);
      push(u);
      return u.length;
    }
    function obj(n, body) { offsets[n] = len; str(n + ' 0 obj\n' + body + '\nendobj\n'); }
    function stream(n, dict, bytes) {
      offsets[n] = len;
      str(n + ' 0 obj\n' + dict + '\nstream\n');
      push(bytes);
      str('\nendstream\nendobj\n');
    }
    /* PDF 파일 머리글 — 이게 없으면 일부 뷰어(어도비·아이폰 미리보기)가 열지 못한다 */
    push(new TextEncoder().encode('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'));

    var pageIds = [], contentIds = [], imageIds = [], id = 3;
    pages.forEach(function () { pageIds.push(id++); contentIds.push(id++); imageIds.push(id++); });
    var total = id - 1;

    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + pageIds.map(function (n) { return n + ' 0 R'; }).join(' ') +
      '] /Count ' + pages.length + ' >>');

    pages.forEach(function (p, i) {
      var img = jpegBytes(p.canvas);
      obj(pageIds[i], '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n2(pw) + ' ' + n2(ph) + '] ' +
        '/Resources << /XObject << /Im0 ' + imageIds[i] + ' 0 R >> /ProcSet [/PDF /ImageC] >> ' +
        '/Contents ' + contentIds[i] + ' 0 R >>');
      var cm = 'q\n' + n2(p.dw) + ' 0 0 ' + n2(p.dh) + ' 0 ' + n2(p.dy) + ' cm\n/Im0 Do\nQ\n';
      stream(contentIds[i], '<< /Length ' + cm.length + ' >>', new TextEncoder().encode(cm));
      stream(imageIds[i], '<< /Type /XObject /Subtype /Image /Width ' + p.canvas.width +
        ' /Height ' + p.canvas.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 ' +
        '/Filter /DCTDecode /Length ' + img.length + ' >>', img);
    });

    var xref = len;
    var x = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
    for (var i = 1; i <= total; i++) {
      x += ('0000000000' + (offsets[i] || 0)).slice(-10) + ' 00000 n \n';
    }
    x += 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    str(x);

    var out = new Uint8Array(len), at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  function n2(v) { return (Math.round(v * 100) / 100).toString(); }

  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 5000);
  }

  /* ── 바깥에 내놓는 것 ── */
  function save(html, opts) {
    opts = opts || {};
    if (!html) return Promise.reject(new Error('문서 내용이 없습니다'));
    return render(html, opts).then(function (canvas) {
      var pages = slicePages(canvas, !!opts.landscape);
      var bytes = buildPdf(pages, !!opts.landscape);
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var name = (opts.name || '문서') + '.pdf';
      downloadBlob(blob, name);
      return { name: name, bytes: blob.size, pages: pages.length };
    });
  }

  global.KDWPDF = { save: save, render: render };
})(window);
