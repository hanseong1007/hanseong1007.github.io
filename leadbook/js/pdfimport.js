/* ============================================================
   리드북(LeadBook) — pdfimport.js
   PDF 악보 불러오기 (PDF.js)
   · 디지털 PDF: 글자 층에서 코드 기호를 찾아 리드시트(코드 악보)로 변환
   · 스캔/사진 PDF: 글자가 없으므로 '배경 악보'로 열어 코드·메모·조옮김 표시를 얹는다
   · 정직 안내: PDF 오선 위의 음표 '그림' 자동 인식은 하지 않는다
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory, M = LB.Model;

  var libPromise = null;
  function loadLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/pdf.min.js';
      s.onload = function () {
        if (!window.pdfjsLib) { reject(new Error('PDF 기능을 불러오지 못했어요')); return; }
        try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; } catch (e) {}
        resolve(window.pdfjsLib);
      };
      s.onerror = function () { reject(new Error('PDF 기능을 불러오지 못했어요')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }

  var CHORD_RE = /^[A-G][#b♯♭]?(?:maj7|maj9|maj|min|dim7|dim|aug|sus4|sus2|add9|m7b5|m7|m9|m6|m|7sus4|7|9|6|11|13)?(?:\/[A-G][#b♯♭]?)?$/;

  function isChordToken(tok) {
    var t = String(tok || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    if (!t || t.length > 8 || !CHORD_RE.test(t)) return false;
    if (t === 'A' && false) return false;
    /* 대문자 알파벳 한 글자(A~G)는 코드로 본다 */
    return true;
  }

  function stripExt(name) { return String(name || '가져온 PDF').replace(/\.[^.]+$/, ''); }

  function renderPageToDataUrl(page, maxW, quality) {
    return page.getViewport({ scale: 1 }).pipe ? null : (function () {
      var base = page.getViewport({ scale: 1 });
      var scale = Math.min(2.2, (maxW || 960) / base.width);
      var vp = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      var g = canvas.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, canvas.width, canvas.height);
      return page.render({ canvasContext: g, viewport: vp, background: '#ffffff' }).promise.then(function () {
        return { dataUrl: canvas.toDataURL('image/jpeg', quality || 0.74), w: canvas.width, h: canvas.height };
      });
    })();
  }

  /* PDF 분석 — 먼저 1쪽을 읽어 글자가 있는지(디지털) 없는지(스캔) 본다 */
  async function analyze(file, opts) {
    opts = opts || {};
    var lib = await loadLib();
    var buf = await file.arrayBuffer();
    var doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise;
    var pageCount = doc.numPages;
    var textPages = Math.min(pageCount, 4);
    var chords = [], textLen = 0, lines = [], sample = [];
    for (var p = 1; p <= textPages; p++) {
      var page = await doc.getPage(p);
      var tc = await page.getTextContent();
      var rows = {};
      (tc.items || []).forEach(function (it) {
        var str = String(it.str || '').trim();
        if (!str) return;
        textLen += str.length;
        if (sample.length < 60) sample.push(str);
        var y = Math.round((it.transform ? it.transform[5] : 0) / 3);
        (rows[y] = rows[y] || []).push({ s: str, x: it.transform ? it.transform[4] : 0 });
      });
      var ys = Object.keys(rows).map(Number).sort(function (a, b) { return b - a; });
      ys.forEach(function (y) {
        var items = rows[y].sort(function (a, b) { return a.x - b.x; });
        var line = items.map(function (o) { return o.s; }).join(' ').trim();
        if (line) lines.push(line);
        items.forEach(function (o) {
          var toks = o.s.split(/\s+/).filter(Boolean);
          toks.forEach(function (tk) {
            if (isChordToken(tk)) chords.push({ page: p, sym: T.cleanChord(tk) || tk, line: line });
          });
        });
      });
      page.cleanup();
    }
    /* 배경용 이미지 — 스캔 PDF일 때 필요하므로 첫 1쪽은 미리 렌더 */
    var firstThumb = null;
    if (pageCount >= 1) {
      var p1 = await doc.getPage(1);
      firstThumb = await renderPageToDataUrl(p1, 760, 0.7);
      p1.cleanup();
    }
    var digital = chords.length >= 2;
    return {
      name: file.name || '가져온 PDF', title: stripExt(file.name || '가져온 PDF'),
      pageCount: pageCount, chords: chords, lines: lines, textLen: textLen, sample: sample,
      digital: digital, thumb: firstThumb && firstThumb.dataUrl, buf: new Uint8Array(buf.slice(0)), lib: lib, doc: doc
    };
  }

  /* 디지털 PDF → 코드 리드시트 곡으로 변환 */
  function songFromChords(info) {
    var chords = info.chords.slice(0, 400);
    var measures = [], cur = null;
    var perMeasure = 4;
    chords.forEach(function (c, i) {
      if (i % perMeasure === 0 || !cur) { cur = { chords: [], notes: [] }; measures.push(cur); }
      cur.chords.push({ beat: cur.chords.length, sym: c.sym });
    });
    if (!measures.length) measures.push({ chords: [], notes: [] });
    var first = chords[0] ? T.parseChord(chords[0].sym) : null;
    var key = first ? T.keyNameFromPc(T.nameToPc(first.root)) : 'C';
    var now = Date.now();
    var song = M.newSong((info.title || 'PDF 악보') + ' (PDF 코드)', {
      key: key, timeSig: '4/4', bpm: 84, measures: measures
    });
    song.id = LB.uid('s'); song.created = now; song.updatedAt = now;
    return song;
  }

  /* 스캔/사진 PDF → 배경 악보 모드 곡 */
  async function bgSong(info, maxPages) {
    var n = Math.min(info.pageCount, maxPages || 4);
    var pages = [], ratio = 1.414;
    for (var p = 1; p <= n; p++) {
      if (p === 1 && info.thumb) {
        /* 이미 그린 1쪽 */
        pages.push(info.thumb);
        ratio = 1.414;
        continue;
      }
      var page = await info.lib.getDocument ? null : null;
      var pg = await info.doc.getPage(p);
      var r = await renderPageToDataUrl(pg, 900, 0.7);
      pages.push(r.dataUrl);
      ratio = r.h / r.w;
      pg.cleanup();
    }
    var song = M.newSong(info.title || 'PDF 배경 악보', { key: 'C', timeSig: '4/4', bpm: 84 });
    song.id = LB.uid('s');
    song.artist = 'PDF 배경 악보';
    song.measures = [{ chords: [], notes: [] }];
    song.bg = { pages: pages, ratio: ratio, name: info.name, pagesCount: info.pageCount };
    song.overlays = [];
    song.updatedAt = Date.now();
    return song;
  }

  LB.PdfImport = { loadLib: loadLib, analyze: analyze, songFromChords: songFromChords, bgSong: bgSong, isChordToken: isChordToken, chordCandidatesFromLines: function (lines) { return lines; } };
})(window);
