/* ============================================================
   AI PPT 스튜디오 — pptx-io.js
   · 실제 .pptx 내보내기 (PptxGenJS 3.12 번들)
   · 기존 .pptx 불러오기 (JSZip — 슬라이드별 텍스트 추출)
   ============================================================ */
(function (global) {
  'use strict';
  var AP = global.AP;
  var E = AP.Engine;

  function hx(c) { return String(c || '#000000').replace('#', '').toUpperCase().slice(0, 6); }
  function fitSize(text, base, maxLen, min) {
    var l = String(text || '').length;
    if (!l) return base;
    if (l <= maxLen) return base;
    return Math.max(min, Math.round((base * maxLen / l) * 10) / 10);
  }
  function solidPanel(th) { return th.dark ? AP.mix(th.bg, '#FFFFFF', 0.075) : AP.mix(th.bg, '#FFFFFF', 0.72); }
  function solidPanel2(th) { return AP.mix(th.bg, th.accent, th.dark ? 0.2 : 0.16); }
  function solidLine(th) { return th.dark ? AP.mix(th.bg, '#FFFFFF', 0.22) : AP.mix(th.bg, th.ink, 0.22); }

  /* ---------- .pptx 만들기 ---------- */
  async function exportPptx(deck) {
    var PptxGenJS = global.PptxGenJS;
    if (!PptxGenJS) throw new Error('PPTX 라이브러리를 불러오지 못했습니다');
    var pptx = new PptxGenJS();
    var ratio43 = deck.meta.ratio === '4:3';
    var W = ratio43 ? 10 : 13.333, H = 7.5;
    pptx.defineLayout({ name: 'APPT', width: W, height: H });
    pptx.layout = 'APPT';
    pptx.title = deck.title || deck.meta.topic || '발표';
    pptx.subject = deck.meta.topic || '';
    pptx.author = 'AI PPT 스튜디오';
    pptx.company = deck.meta.brandName || '';
    pptx.lang = 'ko-KR';

    var sx = W / 1280, sy = H / 720;
    function X(px) { return +(px * sx).toFixed(3); }
    function Y(px) { return +(px * sy).toFixed(3); }
    function PT(px) { return +(px * sx * 72).toFixed(1); }
    var th = AP.resolveTheme(deck);
    var BG = hx(th.bg), INK = hx(th.ink), MUT = hx(th.muted), ACC = hx(th.accent), ACC2 = hx(th.accent2), ON = hx(th.on);
    var PANEL = hx(solidPanel(th)), PANEL2 = hx(solidPanel2(th)), LINE = hx(solidLine(th));
    var BASE = { INK: INK, MUT: MUT, ACC: ACC, ACC2: ACC2, ON: ON, PANEL: PANEL, PANEL2: PANEL2, LINE: LINE, BG: BG };
    var FF = th.pptxFont, FFD = th.pptxDisplayFont;
    var total = deck.slides.length;
    var brand = (deck.meta.brandName || deck.title || '').slice(0, 40);

    function shape(s, type, x, y, w, h, o) { s.addShape(type, Object.assign({ x: X(x), y: Y(y), w: X(w), h: Y(h) }, o || {})); }
    function fill(c, transparency) { return transparency == null ? { color: c } : { color: c, transparency: transparency }; }
    function T(s, text, x, y, w, h, o) {
      o = o || {};
      s.addText(String(text == null ? '' : text), {
        x: X(x), y: Y(y), w: X(w), h: Y(h), fontFace: o.font || FF, fontSize: PT(o.size || 16),
        color: o.color || INK, bold: !!o.bold, align: o.align || 'left', valign: o.valign || 'top',
        margin: 0, charSpacing: o.charSpacing || 0, lineSpacingMultiple: o.ls || 1.14, isTextBox: true
      });
    }

    deck.slides.forEach(function (sd, idx) {
      INK = BASE.INK; MUT = BASE.MUT; ACC = BASE.ACC; ACC2 = BASE.ACC2; ON = BASE.ON; PANEL = BASE.PANEL; PANEL2 = BASE.PANEL2; LINE = BASE.LINE; BG = BASE.BG;
      var s = pptx.addSlide();
      s.background = { color: BG };
      /* 배경 장식 */
      if (sd.variant !== 'inv' && sd.variant !== 'mono') {
        shape(s, pptx.ShapeType.ellipse, 1000, -150, 520, 520, { fill: fill(ACC, 84) });
        shape(s, pptx.ShapeType.ellipse, -180, 540, 420, 420, { fill: fill(ACC2, 90) });
      }
      if (sd.variant === 'inv') {
        shape(s, pptx.ShapeType.rect, 0, 0, 1280, 720, { fill: fill(ACC) });
        INK = ON; MUT = ON; ACC = ON; ACC2 = ON; BG = BASE.ACC;
        PANEL = hx(AP.mix(th.accent, th.on, 0.12)); PANEL2 = hx(AP.mix(th.accent, th.on, 0.2)); LINE = hx(AP.mix(th.accent, th.on, 0.36));
      }
      if (sd.variant === 'band') shape(s, pptx.ShapeType.rect, 0, 0, 22, 720, { fill: fill(ACC) });
      if (sd.variant === 'frame') {
        shape(s, pptx.ShapeType.rect, 18, 18, 1244, 684, { fill: { color: BG, transparency: 100 }, line: { color: ACC, width: 2.2 } });
      }
      var l = sd.layout;
      var padL = 66 + (sd.variant === 'band' ? 18 : 0);

      /* 공통 머리 (내용 장) */
      function header(title, subtitle, kicker) {
        shape(s, pptx.ShapeType.rect, padL, 70, 7, 54, { fill: fill(ACC) });
        T(s, kicker || '', padL + 22, 54, 700, 22, { size: 11, bold: true, color: ACC, charSpacing: 2 });
        var ts = fitSize(title, 40, 26, 26);
        var dFont = (th.display === 'serif' || th.display === 'display') ? FFD : FFD;
        T(s, title, padL + 22, 76, 1280 - padL - 110, 58, { size: ts * 0.86, bold: true, color: INK, font: dFont, valign: 'middle', ls: 1.02 });
        if (subtitle) T(s, subtitle, padL + 22, 136, 1280 - padL - 130, 30, { size: 14.5, color: MUT });
        return subtitle ? 178 : 158;
      }
      function footer() {
        if (!brand && !total) return;
        T(s, brand, padL, 680, 700, 20, { size: 9, color: MUT });
        T(s, (idx + 1) + ' / ' + total, 1280 - 150, 680, 84, 20, { size: 9, color: MUT, align: 'right' });
      }

      if (l === 'cover') {
        var covTitle = sd.title || deck.meta.topic || '';
        T(s, sd.eyebrow || '', 66, 128, 900, 26, { size: 13, bold: true, color: ACC, charSpacing: 2 });
        var cs = fitSize(covTitle, 62, 16, 34);
        T(s, covTitle, 66, 170, 1050, 240, { size: cs, bold: true, color: INK, font: FFD, valign: 'bottom', ls: 1.04 });
        shape(s, pptx.ShapeType.rect, 66, 438, 58, 6, { fill: fill(ACC) });
        var ss = fitSize(sd.subtitle, 22, 44, 15);
        T(s, sd.subtitle || '', 66, 464, 1000, 70, { size: ss, color: MUT, ls: 1.2 });
        T(s, sd.footer || '', 66, 640, 900, 26, { size: 12, bold: true, color: MUT });
        return;
      }
      if (l === 'closing') {
        T(s, sd.eyebrow || '', 340, 196, 600, 26, { size: 12, bold: true, color: ACC, align: 'center', charSpacing: 3 });
        var cls = fitSize(sd.title, 52, 18, 30);
        T(s, sd.title, 140, 232, 1000, 130, { size: cls, bold: true, color: INK, font: FFD, align: 'center', valign: 'middle', ls: 1.05 });
        shape(s, pptx.ShapeType.rect, 612, 396, 56, 5, { fill: fill(ACC) });
        T(s, sd.subtitle || '', 240, 420, 800, 60, { size: 19, color: MUT, align: 'center', ls: 1.2 });
        if (sd.points && sd.points.length) T(s, sd.points.join('   ·   '), 190, 512, 900, 60, { size: 13.5, color: INK, align: 'center', ls: 1.3 });
        return;
      }

      var y0 = header(sd.title, sd.subtitle, ({
        toc: 'CONTENTS', summary: 'KEY SUMMARY', compare: 'COMPARE', cards: 'KEY POINTS', table: 'DATA & PLAN', timeline: 'ROADMAP', bullets: 'KEY POINTS'
      })[l] || '');
      var yEnd = 650, colL = padL, colW = 1280 - padL - 66;

      if (l === 'toc') {
        var pts = sd.points || [];
        var cols = pts.length <= 4 ? 1 : 2;
        var rows = Math.ceil(pts.length / cols);
        var rowH = Math.min(84, (yEnd - y0) / Math.max(1, rows));
        var startY = y0 + Math.max(0, ((yEnd - y0) - rows * rowH) / 2);
        var wCol = cols === 1 ? Math.min(880, colW) : (colW - 40) / 2;
        pts.forEach(function (p, i) {
          var c = Math.floor(i / rows), r = i % rows;
          var ix = colL + c * (wCol + 40), iy = startY + r * rowH;
          T(s, AP.pad(i + 1), ix, iy, 52, rowH, { size: Math.min(22, rowH * 0.34), bold: true, color: ACC, valign: 'middle' });
          var fs2 = fitSize(p, Math.min(22, rowH * 0.34), 22, 13);
          T(s, p, ix + 58, iy, wCol - 58, rowH, { size: fs2, bold: true, color: INK, valign: 'middle' });
          shape(s, pptx.ShapeType.rect, ix + 58, iy + rowH - 1, wCol - 58, 1.2, { fill: fill(LINE) });
        });
        footer(); return;
      }
      if (l === 'summary' || l === 'bullets') {
        var list = (sd.points || []).slice(0, 6);
        var n = Math.max(1, list.length);
        var gap = l === 'summary' ? 11 : 6;
        var itemH = Math.min(l === 'summary' ? 92 : 88, (yEnd - y0 - gap * (n - 1)) / n);
        var sy = y0 + Math.max(0, ((yEnd - y0) - (itemH * n + gap * (n - 1))) / 2);
        list.forEach(function (p, i) {
          var iy = sy + i * (itemH + gap);
          var parts = E.pointParts(p);
          var hTxt = parts.b ? parts.h : p, bTxt = parts.b || '';
          var hSize = Math.min(21, Math.max(14, itemH * (bTxt ? 0.27 : 0.3)));
          if (l === 'summary') {
            shape(s, pptx.ShapeType.roundRect, colL, iy, colW, itemH, { fill: fill(PANEL), line: { color: LINE, width: 1 }, rectRadius: 0.1 });
            T(s, AP.pad(i + 1), colL + 24, iy, 56, itemH, { size: Math.min(24, itemH * 0.32), bold: true, color: ACC, valign: 'middle' });
            var tx = colL + 84, tw = colW - 110;
            if (bTxt) {
              T(s, [{ text: hTxt, options: { bold: true, fontSize: PT(Math.min(22, hSize)), color: INK, breakLine: true } }, { text: bTxt, options: { fontSize: PT(Math.min(15, hSize * 0.74)), color: MUT } }], tx, iy + 6, tw, itemH - 12, { valign: 'middle', margin: 0, ls: 1.12 });
            } else {
              T(s, hTxt, tx, iy, tw, itemH, { size: Math.min(22, hSize), bold: true, color: INK, valign: 'middle' });
            }
          } else {
            shape(s, pptx.ShapeType.rect, colL + 4, iy + itemH / 2 - 4, 8, 8, { fill: fill(i % 2 ? ACC2 : ACC) });
            var tx2 = colL + 28, tw2 = colW - 28;
            if (bTxt) {
              T(s, [{ text: hTxt, options: { bold: true, fontSize: PT(Math.min(22, hSize)), color: INK, breakLine: true } }, { text: bTxt, options: { fontSize: PT(Math.min(15.5, hSize * 0.72)), color: MUT } }], tx2, iy + 4, tw2, itemH - 8, { valign: 'middle', margin: 0, ls: 1.12 });
            } else {
              T(s, hTxt, tx2, iy, tw2, itemH, { size: Math.min(22, hSize), bold: true, color: INK, valign: 'middle' });
            }
          }
        });
        footer(); return;
      }
      if (l === 'compare') {
        var cmp = sd.compare || { li: [], ri: [] };
        var cpW = (colW - 64) / 2, cpY = y0, cpH = yEnd - y0;
        [[colL, PANEL, LINE, cmp.lt, cmp.li, INK], [colL + cpW + 64, PANEL2, ACC, cmp.rt, cmp.ri, ACC]].forEach(function (c, ci) {
          var cx = c[0];
          shape(s, pptx.ShapeType.roundRect, cx, cpY, cpW, cpH, { fill: fill(c[1]), line: { color: c[2], width: 1.2 }, rectRadius: 0.12 });
          T(s, c[3] || (ci ? '제안' : '현재'), cx + 26, cpY + 18, cpW - 52, 40, { size: fitSize(c[3], 20, 18, 14), bold: true, color: c[5], valign: 'middle' });
          shape(s, pptx.ShapeType.rect, cx + 26, cpY + 64, cpW - 52, 1.6, { fill: fill(c[2]) });
          var items = (c[4] || []).slice(0, 5);
          if (items.length) {
            var fs3 = fitSize(items.join(''), items.length >= 4 ? 14 : 16, 130, 10.5);
            var runs = items.map(function (t, i) { return { text: t, options: { bullet: { code: '2022' }, breakLine: true, paraSpaceAfter: 8, fontSize: PT(fs3), color: INK } }; });
            s.addText(runs, { x: X(cx + 26), y: Y(cpY + 82), w: X(cpW - 50), h: Y(cpH - 100), fontFace: FF, valign: 'middle', margin: 0, lineSpacingMultiple: 1.15 });
          }
        });
        shape(s, pptx.ShapeType.ellipse, 640 - 24, cpY + cpH / 2 - 24, 48, 48, { fill: fill(ACC), line: { color: BG, width: 3 } });
        T(s, 'VS', 640 - 24, cpY + cpH / 2 - 24, 48, 48, { size: 12, bold: true, color: ON, align: 'center', valign: 'middle' });
        footer(); return;
      }
      if (l === 'cards') {
        var cards = (sd.cards || []).slice(0, 4);
        var cn = Math.max(1, cards.length);
        var cols = cn === 1 ? 1 : cn === 2 ? 2 : cn === 3 ? 3 : 2;
        var rows = cn === 4 ? 2 : 1;
        var gapX = 16, gapY = 14;
        var cw = cols === 1 ? Math.min(520, colW) : (colW - gapX * (cols - 1)) / cols;
        var chh = (yEnd - y0 - gapY * (rows - 1)) / rows;
        if (cn <= 3) chh = Math.min(chh, 470);
        var startX = colL, startY = y0 + (cn === 4 ? 0 : 0);
        cards.forEach(function (c, i) {
          var r = Math.floor(i / cols), k = i % cols;
          var cx = startX + k * (cw + gapX), cy = startY + r * (chh + gapY);
          shape(s, pptx.ShapeType.roundRect, cx, cy, cw, chh, { fill: fill(PANEL), line: { color: LINE, width: 1 }, rectRadius: 0.1 });
          shape(s, pptx.ShapeType.rect, cx, cy, cw, 5, { fill: fill(i % 2 ? ACC2 : ACC) });
          var small = cn === 4 || chh < 240;
          T(s, AP.pad(i + 1), cx + 22, cy + (small ? 14 : 22), cw - 44, small ? 26 : 34, { size: small ? 17 : 24, bold: true, color: ACC });
          T(s, c.h || '', cx + 22, cy + (small ? 44 : 68), cw - 44, small ? 46 : 70, { size: fitSize(c.h, small ? 16 : 19, 18, 12), bold: true, color: INK, ls: 1.12 });
          T(s, c.b || '', cx + 22, cy + (small ? 90 : 142), cw - 44, chh - (small ? 100 : 160), { size: fitSize(c.b, small ? 11.5 : 13, 64, 9.5), color: MUT, ls: 1.28 });
        });
        footer(); return;
      }
      if (l === 'table') {
        var tb = sd.table || { head: [], rows: [] };
        var heads = tb.head.length ? tb.head : ['구분', '내용'];
        var rowsD = (tb.rows || []).slice(0, 6);
        var colsN = heads.length;
        var tableRows = [];
        tableRows.push(heads.map(function (h) { return { text: h, options: { bold: true, color: ON, fill: { color: ACC }, fontSize: PT(14), align: 'left', valign: 'middle' } }; }));
        rowsD.forEach(function (r, ri) {
          var row = [];
          for (var ci = 0; ci < colsN; ci++) {
            row.push({ text: (r[ci] == null ? '' : String(r[ci])), options: { color: INK, bold: ci === 0, fill: { color: ri % 2 ? PANEL2 : PANEL }, fontSize: PT(rowsD.length >= 5 ? 11.5 : 13), align: 'left', valign: 'middle' } });
          }
          tableRows.push(row);
        });
        var firstW = colsN >= 3 ? 0.28 : 0.36;
        var colWts = [firstW];
        for (var k2 = 1; k2 < colsN; k2++) colWts.push((1 - firstW) / (colsN - 1));
        var totalIn = X(colW);
        s.addTable(tableRows, {
          x: X(colL), y: Y(y0), w: totalIn, colW: colWts.map(function (p) { return +(totalIn * p).toFixed(3); }),
          rowH: Y(rowsD.length >= 5 ? 46 : 58), fontFace: FF, border: { type: 'solid', pt: 1, color: LINE },
          margin: 8, valign: 'middle', autoPage: false
        });
        footer(); return;
      }
      if (l === 'timeline') {
        var steps = (sd.steps || []).slice(0, 5);
        var sn = Math.max(1, steps.length);
        var sw2 = colW / sn;
        var midY = y0 + Math.min(200, (yEnd - y0) * 0.42);
        shape(s, pptx.ShapeType.rect, colL + sw2 * 0.5, midY - 2, colW - sw2, 3.5, { fill: fill(ACC, 35) });
        steps.forEach(function (st, i) {
          var cx = colL + i * sw2;
          shape(s, pptx.ShapeType.ellipse, cx + 14, midY - 22, 44, 44, { fill: fill(i % 2 ? ACC2 : ACC) });
          T(s, AP.pad(i + 1), cx + 14, midY - 22, 44, 44, { size: 12, bold: true, color: ON, align: 'center', valign: 'middle' });
          T(s, st.k || '', cx + 14, midY + 40, sw2 - 34, 22, { size: 11.5, bold: true, color: ACC, charSpacing: 1 });
          T(s, st.h || '', cx + 14, midY + 62, sw2 - 34, 52, { size: fitSize(st.h, sn >= 5 ? 14.5 : 16.5, 14, 11), bold: true, color: INK, ls: 1.14 });
          T(s, st.b || '', cx + 14, midY + 116, sw2 - 34, 150, { size: fitSize(st.b, sn >= 5 ? 10.5 : 12, 40, 8.5), color: MUT, ls: 1.26 });
        });
        footer(); return;
      }
      footer();
    });

    /* 발표자 메모 */
    deck.slides.forEach(function (sd, i) {
      if (sd.notes) { try { pptx.slides[i].addNotes(sd.notes); } catch (e) {} }
    });

    var fileName = AP.sanitizeFile(deck.title || deck.meta.topic) + '.pptx';
    await pptx.writeFile({ fileName: fileName });
    return fileName;
  }

  /* ---------- .pptx 불러오기 ---------- */
  var NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  var NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';

  function slideTexts(doc) {
    var out = [];
    function push(text, size) { text = String(text || '').replace(/\s+/g, ' ').trim(); if (text) out.push({ text: text, size: size || 0 }); }
    function paraSize(p) {
      var best = 0;
      var els = [];
      var rp = p.getElementsByTagNameNS(NS_A, 'rPr');
      for (var a = 0; a < rp.length; a++) els.push(rp[a]);
      var ep = p.getElementsByTagNameNS(NS_A, 'endParaRPr');
      for (var b = 0; b < ep.length; b++) els.push(ep[b]);
      els.forEach(function (el) { var sz = Number(el.getAttribute('sz')) || 0; if (sz > best) best = sz; });
      return best;
    }
    var sps = doc.getElementsByTagNameNS(NS_P, 'sp');
    for (var i = 0; i < sps.length; i++) {
      var paras = sps[i].getElementsByTagNameNS(NS_A, 'p');
      for (var j = 0; j < paras.length; j++) {
        var ts = paras[j].getElementsByTagNameNS(NS_A, 't');
        var s = '';
        for (var k = 0; k < ts.length; k++) s += (ts[k].textContent || '');
        push(s, paraSize(paras[j]));
      }
    }
    var frames = doc.getElementsByTagNameNS(NS_P, 'graphicFrame');
    for (var f = 0; f < frames.length; f++) {
      var trs = frames[f].getElementsByTagNameNS(NS_A, 'tr');
      for (var r = 0; r < trs.length; r++) {
        var cells = trs[r].getElementsByTagNameNS(NS_A, 'tc');
        var row = [];
        for (var c = 0; c < cells.length; c++) row.push((cells[c].textContent || '').replace(/\s+/g, ' ').trim());
        if (row.join('').trim()) push(row.join(' | '), 0);
      }
    }
    return out;
  }

  async function importPptx(arrayBuffer) {
    if (!global.JSZip) throw new Error('ZIP 라이브러리를 불러오지 못했습니다');
    var zip = await global.JSZip.loadAsync(arrayBuffer);
    var ratio = '16:9';
    var pres = zip.file('ppt/presentation.xml');
    if (pres) {
      try {
        var px = new DOMParser().parseFromString(await pres.async('string'), 'application/xml');
        var sz = px.getElementsByTagNameNS(NS_P, 'sldSz')[0];
        if (sz) {
          var cx = Number(sz.getAttribute('cx')) || 0, cy = Number(sz.getAttribute('cy')) || 0;
          if (cx && cy && cx / cy < 1.52) ratio = '4:3';
        }
      } catch (e) {}
    }
    var names = Object.keys(zip.files).filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); });
    names.sort(function (a, b) { var na = Number((/slide(\d+)\.xml/.exec(a) || [])[1]) || 0, nb = Number((/slide(\d+)\.xml/.exec(b) || [])[1]) || 0; return na - nb; });
    var items = [];
    for (var i = 0; i < names.length; i++) {
      var xml = await zip.file(names[i]).async('string');
      var doc = new DOMParser().parseFromString(xml, 'application/xml');
      var raw = slideTexts(doc);
      if (!raw.length) continue;
      /* 제목 = 글자가 가장 큰 문단, 나머지 = 핵심 포인트 */
      var ti = 0;
      for (var q = 1; q < raw.length; q++) if (raw[q].size > raw[ti].size) ti = q;
      var title = raw[ti].text;
      var pts = [];
      raw.forEach(function (p, idx) {
        if (idx === ti) return;
        if (p.text === title || /^\d+\s*\/\s*\d+$/.test(p.text)) return;
        pts.push(p.text);
      });
      items.push({ title: title.slice(0, 80), points: pts.slice(0, 10).map(function (p) { return p.slice(0, 120); }) });
    }
    return { ratio: ratio, items: items };
  }

  function deckFromImport(data, fileName) {
    var items = data.items || [];
    var now = Date.now();
    var title = AP.str(fileName || '').replace(/\.pptx$/i, '').trim() || items[0].title || '가져온 발표';
    var slides = items.map(function (it, i) {
      if (i === 0) {
        var sub = '';
        (it.points || []).forEach(function (p) { if (p.length > sub.length && !/^\d+\s*\/\s*\d+$/.test(p) && p.length >= 6) sub = p; });
        return AP.normalizeSlide({ id: AP.uid('sl'), layout: 'cover', eyebrow: '불러온 PPT', title: it.title || title, subtitle: sub, points: [] });
      }
      var pts = it.points && it.points.length ? it.points.slice() : ['내용을 입력해 주세요'];
      var isClosing = /감사|마무리|thank|끝|Q\s*&\s*A|질문/i.test(it.title) && pts.length <= 3;
      if (isClosing) return AP.normalizeSlide({ id: AP.uid('sl'), layout: 'closing', eyebrow: 'THANK YOU', title: it.title, subtitle: pts[0] || '', points: pts.slice(1) });
      return AP.normalizeSlide({ id: AP.uid('sl'), layout: 'bullets', title: it.title, points: pts, _painted: false });
    });
    if (!slides.length) throw new Error('슬라이드에서 글자를 찾지 못했습니다');
    var style = 'report';
    var count = AP.clamp(slides.length, 5, 15);
    var deck = AP.normalizeDeck({
      id: AP.uid('dk'), title: title, createdAt: now, updatedAt: now, theme: 'navy', custom: { brand: '', bg: '', font: '' },
      meta: { topic: title, audience: '', style: style, count: count, ratio: data.ratio || '16:9', notes: '', brandName: '' },
      slides: slides, step: 2
    });
    return deck;
  }

  global.AP.Pptx = { exportPptx: exportPptx, importPptx: importPptx, deckFromImport: deckFromImport };
})(window);
