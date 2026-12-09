/* ==========================================================================
   PDF 디지털 이북 — 문서 열기 · 편집 · 이북 변환 (doc.js)

   · 📊 엑셀 (.xlsx/.xls/.csv) — 시트 탭, 표 보기, 셀 편집, 행 추가/삭제, 저장
   · 📝 한글 (.hwpx)         — 문단·표 보기, 글자 편집, 원본 ZIP 구조 그대로 저장
   · 📽️ 파워포인트 (.pptx)  — 슬라이드 미리보기, 글상자 편집, 저장
   · 각 문서를 ‘📖 이북으로 보기’ → 책장 넘기는 이북(쪽 그림)으로 변환

   모든 처리는 브라우저 안에서만 합니다(파일을 서버로 보내지 않음).
   필요한 부품: vendor/xlsx.full.min.js (SheetJS), vendor/jszip.min.js
   ========================================================================== */
(function (global) {
  'use strict';

  var HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
  var A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  var P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  var HWPX_MIME = 'application/hwp+zip';


  /* 안드로이드 WebView 에는 window.confirm 이 없어 직접 확인 창을 띄웁니다 */
  function askConfirm(root, message, okLabel) {
    var box = h('div', 'dv-confirm');
    box.innerHTML = '<div class="dv-confirm-card"><b>' + esc(message) + '</b>' +
      '<div class="dv-confirm-row"><button class="dv-mini" data-c="no">취소</button>' +
      '<button class="dv-mini danger" data-c="yes">' + esc(okLabel || '확인') + '</button></div></div>';
    root.appendChild(box);
    return new Promise(function (res) {
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-c]');
        if (!b) { if (e.target === box) { box.parentNode.removeChild(box); res(false); } return; }
        var yes = b.getAttribute('data-c') === 'yes';
        box.parentNode.removeChild(box);
        res(yes);
      });
    });
  }

  /* ── 작은 도구들 ─────────────────────────────────────────────────── */
  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function extOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }
  function baseName(name) {
    return String(name || '문서').replace(/\.[a-z0-9]+$/i, '');
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }, 400);
  }
  function canvas(w, hh) {
    var c = document.createElement('canvas');
    c.width = w; c.height = hh;
    var g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, hh);
    return c;
  }
  var FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Segoe UI",sans-serif';
  function font(size, weight) { return (weight || 400) + ' ' + size + 'px ' + FONT; }
  function fitText(g, s, maxW) {
    s = String(s == null ? '' : s);
    if (g.measureText(s).width <= maxW) return s;
    var lo = 0, hi = s.length;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (g.measureText(s.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1;
    }
    return lo > 0 ? s.slice(0, lo) + '…' : '';
  }
  function wrapLines(g, text, maxW) {
    var out = [];
    String(text == null ? '' : text).split('\n').forEach(function (para) {
      if (!para) { out.push(''); return; }
      var line = '';
      for (var i = 0; i < para.length; i++) {
        var ch = para[i];
        var test = line + ch;
        if (g.measureText(test).width > maxW && line) {
          out.push(line);
          line = ch;
        } else line = test;
      }
      out.push(line);
    });
    return out;
  }
  function hexColor(el) {
    if (!el) return null;
    var c = el.getElementsByTagNameNS(A, 'srgbClr')[0];
    if (c) return '#' + c.getAttribute('val');
    return null;
  }

  /* ── 화면 틀 ─────────────────────────────────────────────────────── */
  var current = null;

  function closeViewer() {
    if (!current) return;
    try { current.destroy(); } catch (e) {}
    current = null;
    document.body.classList.remove('dv-open');
  }

  function shell(file, meta) {
    closeViewer();
    var dv = h('div', 'dv');
    dv.innerHTML =
      '<div class="dv-head">' +
        '<button class="dv-btn" data-a="close" aria-label="닫기">✕</button>' +
        '<div class="dv-title"><b>' + esc(file.name) + '</b><span>' + esc(meta.sub || '') + '</span></div>' +
        '<button class="dv-btn" data-a="ai" title="AI 도우미">✨ <i>AI</i></button>' +
        '<button class="dv-btn" data-a="save" title="이 기기에 저장">💾 <i>저장</i></button>' +
        '<button class="dv-btn primary" data-a="ebook" title="책장 넘기는 이북으로">📖 <i>이북으로</i></button>' +
      '</div>' +
      '<div class="dv-tabs" data-tabs hidden></div>' +
      '<div class="dv-body" data-body></div>' +
      '<div class="dv-foot" data-foot hidden></div>' +
      '<div class="dv-busy" hidden><div class="dv-busy-in"><b>문서를 읽는 중…</b><span>잠시만 기다려 주세요.</span></div></div>' +
      '<div class="dv-toast"></div>';
    document.body.appendChild(dv);
    document.body.classList.add('dv-open');

    var api = {
      el: dv,
      file: file,
      meta: meta,
      dirty: false,
      tabs: dv.querySelector('[data-tabs]'),
      body: dv.querySelector('[data-body]'),
      foot: dv.querySelector('[data-foot]'),
      busy: function (on, text) {
        var b = dv.querySelector('.dv-busy');
        b.hidden = !on;
        if (on && text) b.querySelector('b').textContent = text;
      },
      toast: function (msg, ms) {
        var t = dv.querySelector('.dv-toast');
        t.textContent = msg;
        t.classList.add('on');
        clearTimeout(api._tt);
        api._tt = setTimeout(function () { t.classList.remove('on'); }, ms || 2600);
      },
      destroy: function () {
        if (dv.parentNode) dv.parentNode.removeChild(dv);
      }
    };
    dv.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]');
      if (!b) return;
      var a = b.getAttribute('data-a');
      if (a === 'close') {
        if (!api.dirty) { closeViewer(); return; }
        askConfirm(dv, '편집한 내용을 저장하지 않고 닫을까요?', '닫기').then(function (ok) {
          if (ok) closeViewer();
        });
        return;
      }
      if (a === 'save') { if (api.onSave) api.onSave(); return; }
      if (a === 'ebook') { if (api.onEbook) api.onEbook(); return; }
      if (a === 'ai') {
        if (!global.AIDoc) { api.toast('AI 도우미를 불러오지 못했습니다. 새로고침해 주세요'); return; }
        var getText = api.getText || function () { return ''; };
        global.AIDoc.open({
          title: file.name,
          getText: getText,
          applyText: api.applyAiText || null,
          undo: api.undoAiText || null
        });
        return;
      }
    });
    /* 문서를 닫으면 스크롤 잠금을 반드시 풉니다 */
    var origDestroy = api.destroy;
    api.destroy = function () {
      if (global.AIDoc) global.AIDoc.close();
      document.body.classList.remove('dv-open');
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      origDestroy();
    };
    current = api;
    return api;
  }

  /* ==========================================================================
     엑셀 / CSV
     ========================================================================== */
  function readWorkbook(file, buf) {
    var XLSX = global.XLSX;
    if (!XLSX) throw new Error('엑셀을 읽는 부품을 불러오지 못했습니다. 새로고침해 주세요.');
    var isCsv = /\.csv$/i.test(file.name);
    var wb;
    if (isCsv) {
      var text = new TextDecoder('utf-8').decode(new Uint8Array(buf));
      wb = XLSX.read(text, { type: 'string', raw: false });
    } else {
      wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellStyles: false, cellDates: true });
    }
    return wb;
  }

  function cellText(v) {
    if (v == null) return '';
    if (v instanceof Date) {
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate());
    }
    return String(v);
  }

  function isEmptyCell(v) { return v == null || String(v).trim() === ''; }

  function sheetToAoa(ws, XLSX, formatted) {
    /* 숫자는 숫자로, 날짜는 날짜로 그대로 둔다 — 저장할 때 엑셀 수식·합계가 깨지지 않게.
       formatted=true 이면 엑셀 화면에 보이는 글자(쉼표·통화·날짜 서식)로 읽는다. */
    var aoa;
    try {
      aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: !formatted, defval: '', blankrows: true });
    } catch (e) { return [['']]; }
    var rows = aoa.map(function (r) { return r.slice(); });
    while (rows.length && rows[rows.length - 1].every(isEmptyCell)) rows.pop();
    rows.forEach(function (r) {
      while (r.length && isEmptyCell(r[r.length - 1])) r.pop();
    });
    if (!rows.length) rows.push(['']);
    return rows;
  }

  /* ── 엑셀 원본 서식(열 너비·행 높이·병합·셀 스타일) 읽기 ──────────────
     SheetJS 무료판은 셀 스타일을 읽지 못합니다. 같은 파일(ZIP) 안의
     xl/styles.xml · xl/worksheets/sheetN.xml 을 직접 읽어 원본 모양을 살립니다.
     읽지 못해도 표는 지금처럼 값 중심으로 정상 표시됩니다. */
  var XL_INDEXED = ['#000000', '#FFFFFF', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF',
    '#000000', '#FFFFFF', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF',
    '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#C0C0C0', '#808080',
    '#9999FF', '#993366', '#FFFFCC', '#CCFFFF', '#660066', '#FF8080', '#0066CC', '#CCCCFF',
    '#000080', '#FF00FF', '#FFFF00', '#00FFFF', '#800080', '#800000', '#008080', '#0000FF',
    '#00CCFF', '#CCFFFF', '#CCFFCC', '#FFFF99', '#99CCFF', '#FF99CC', '#CC99FF', '#FFCC99',
    '#3366FF', '#33CCCC', '#99CC00', '#FFCC00', '#FF9900', '#FF6600', '#666699', '#969696',
    '#003366', '#339966', '#003300', '#333300', '#993300', '#993366', '#333399', '#333333'];

  var XL_BUILTIN_FMT = {
    0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%',
    11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yy', 15: 'd-mmm-yy', 16: 'd-mmm',
    17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss',
    22: 'm/d/yy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)',
    39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 48: '##0.0E+0', 49: '@'
  };

  function firstTag(node, name) {
    if (!node) return null;
    var list = node.getElementsByTagNameNS('*', name);
    return list.length ? list[0] : null;
  }
  function childTags(node, name) {
    var out = [];
    if (!node || !node.children) return out;
    for (var i = 0; i < node.children.length; i++) {
      if (node.children[i].localName === name) out.push(node.children[i]);
    }
    return out;
  }
  function xlColIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }
  function xlCellRef(ref) {
    var m = /^([A-Z]+)(\d+)$/.exec(String(ref || '').toUpperCase());
    if (!m) return null;
    return { r: Number(m[2]) - 1, c: xlColIndex(m[1]) };
  }
  function xlTint(hex, tint) {
    if (!tint || !hex || hex.charAt(0) !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    var ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      var x = v / 255;
      x = tint < 0 ? x * (1 + tint) : x + (1 - x) * tint;
      var q = Math.round(Math.max(0, Math.min(1, x)) * 255);
      return (q < 16 ? '0' : '') + q.toString(16);
    });
    return ('#' + ch.join('')).toUpperCase();
  }
  function xlColor(el, theme, fallback) {
    if (!el) return fallback || null;
    var rgb = el.getAttribute('rgb');
    if (rgb && rgb.length >= 6) return '#' + rgb.slice(-6).toUpperCase();
    var idx = el.getAttribute('indexed');
    if (idx != null && idx !== '') {
      var n = Number(idx);
      if (n === 64) return '#000000';
      if (n === 65) return '#FFFFFF';
      if (XL_INDEXED[n]) return XL_INDEXED[n];
    }
    var th = el.getAttribute('theme');
    if (th != null && th !== '') {
      var c = (theme && theme[Number(th)]) || fallback;
      return xlTint(c, Number(el.getAttribute('tint') || 0));
    }
    return fallback || null;
  }
  function xlThemeColors(xml) {
    var def = ['#FFFFFF', '#000000', '#E7E6E6', '#44546A', '#4472C4', '#ED7D31',
      '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#0563C1', '#954F72'];
    if (!xml) return def;
    try {
      var doc = new DOMParser().parseFromString(xml, 'application/xml');
      var scheme = firstTag(doc, 'clrScheme');
      if (!scheme) return def;
      var map = {};
      for (var i = 0; i < scheme.children.length; i++) {
        var key = scheme.children[i].localName;
        var c = scheme.children[i].children[0];
        if (!c) continue;
        var v = c.getAttribute('val') || c.getAttribute('lastClr');
        if (v) map[key] = '#' + v.slice(-6).toUpperCase();
      }
      var order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3',
        'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
      return order.map(function (k, i) { return map[k] || def[i]; });
    } catch (e) { return def; }
  }
  function xlBorderSide(el) {
    if (!el) return null;
    var t = (el.getAttribute('style') || 'none').toLowerCase();
    if (!t || t === 'none') return null;
    var w = /medium/.test(t) ? 2 : /thick|double/.test(t) ? 3 : 1;
    return { w: w, color: xlColor(firstTag(el, 'color'), [], '#7f7f7f'), style: t };
  }
  function xlParseStyles(xml, theme) {
    var out = { numFmt: {}, fonts: [], fills: [], borders: [], xfs: [] };
    if (!xml) return out;
    var doc;
    try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (e) { return out; }
    var nfs = firstTag(doc, 'numFmts');
    if (nfs) childTags(nfs, 'numFmt').forEach(function (el) {
      out.numFmt[el.getAttribute('numFmtId')] = el.getAttribute('formatCode') || '';
    });
    var fonts = firstTag(doc, 'fonts');
    if (fonts) childTags(fonts, 'font').forEach(function (f) {
      var sz = firstTag(f, 'sz');
      var b = firstTag(f, 'b');
      var it = firstTag(f, 'i');
      var u = firstTag(f, 'u');
      var nm = firstTag(f, 'name');
      out.fonts.push({
        bold: !!b && b.getAttribute('val') !== '0',
        italic: !!it && it.getAttribute('val') !== '0',
        under: !!u && (u.getAttribute('val') || 'single') !== 'none',
        size: sz ? Number(sz.getAttribute('val')) || 0 : 0,
        color: xlColor(firstTag(f, 'color'), theme, null),
        name: nm ? nm.getAttribute('val') : ''
      });
    });
    var fills = firstTag(doc, 'fills');
    if (fills) childTags(fills, 'fill').forEach(function (fill) {
      var pf = firstTag(fill, 'patternFill');
      var bg = null;
      if (pf) {
        var type = (pf.getAttribute('patternType') || '').toLowerCase();
        if (type === 'solid') bg = xlColor(firstTag(pf, 'fgColor'), theme, null) || xlColor(firstTag(pf, 'bgColor'), theme, null);
      }
      out.fills.push(bg);
    });
    var bds = firstTag(doc, 'borders');
    if (bds) childTags(bds, 'border').forEach(function (bd) {
      out.borders.push({
        left: xlBorderSide(firstTag(bd, 'left')),
        right: xlBorderSide(firstTag(bd, 'right')),
        top: xlBorderSide(firstTag(bd, 'top')),
        bottom: xlBorderSide(firstTag(bd, 'bottom'))
      });
    });
    var xfs = firstTag(doc, 'cellXfs');
    if (xfs) childTags(xfs, 'xf').forEach(function (xf) {
      var al = firstTag(xf, 'alignment');
      out.xfs.push({
        numFmtId: xf.getAttribute('numFmtId') || '0',
        fontId: Number(xf.getAttribute('fontId') || 0),
        fillId: Number(xf.getAttribute('fillId') || 0),
        borderId: Number(xf.getAttribute('borderId') || 0),
        applyFont: xf.getAttribute('applyFont') !== '0',
        applyFill: xf.getAttribute('applyFill') !== '0',
        applyBorder: xf.getAttribute('applyBorder') !== '0',
        h: al ? (al.getAttribute('horizontal') || '') : '',
        wrap: al ? al.getAttribute('wrapText') === '1' : false
      });
    });
    return out;
  }
  function xlSheetLayout(xml) {
    var out = { cols: [], rows: [], merges: [], xf: {} };
    if (!xml) return out;
    var doc;
    try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (e) { return out; }
    if (firstTag(doc, 'parsererror')) return out;
    var colsEl = firstTag(doc, 'cols');
    if (colsEl) childTags(colsEl, 'col').forEach(function (col) {
      var min = Number(col.getAttribute('min') || 1);
      var max = Number(col.getAttribute('max') || min);
      var w = col.getAttribute('width');
      var px = w != null && w !== '' ? Math.round(Number(w) * 7) + 5 : null;
      for (var c = min - 1; c <= max - 1 && c < 80; c++) {
        out.cols[c] = { px: px && px > 0 ? px : null, hidden: col.getAttribute('hidden') === '1' };
      }
    });
    var data = firstTag(doc, 'sheetData');
    if (data) childTags(data, 'row').forEach(function (row) {
      var ri = Number(row.getAttribute('r') || 0) - 1;
      if (!(ri >= 0)) return;
      var ht = row.getAttribute('ht');
      out.rows[ri] = {
        px: ht != null && ht !== '' ? Math.round(Number(ht) * 4 / 3) : null,
        hidden: row.getAttribute('hidden') === '1'
      };
      childTags(row, 'c').forEach(function (c) {
        var ref = xlCellRef(c.getAttribute('r'));
        var s = c.getAttribute('s');
        if (ref && s != null) out.xf[ref.r + ':' + ref.c] = Number(s);
      });
    });
    var mc = firstTag(doc, 'mergeCells');
    if (mc) childTags(mc, 'mergeCell').forEach(function (m) {
      var parts = String(m.getAttribute('ref') || '').split(':');
      var a = xlCellRef(parts[0]);
      var b = xlCellRef(parts[1] || parts[0]);
      if (!a || !b) return;
      out.merges.push({
        r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c),
        r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c)
      });
    });
    return out;
  }
  function xlSheetPaths(workbookXml, relsXml, count) {
    var out = [];
    try {
      if (workbookXml && relsXml) {
        var wdoc = new DOMParser().parseFromString(workbookXml, 'application/xml');
        var rdoc = new DOMParser().parseFromString(relsXml, 'application/xml');
        var rels = {};
        var list = rdoc.getElementsByTagNameNS('*', 'Relationship');
        for (var i = 0; i < list.length; i++) rels[list[i].getAttribute('Id')] = list[i].getAttribute('Target');
        var sheets = wdoc.getElementsByTagNameNS('*', 'sheet');
        for (var j = 0; j < sheets.length; j++) {
          var rid = sheets[j].getAttribute('r:id') || sheets[j].getAttributeNS(R, 'id');
          var target = rels[rid];
          if (target) out.push(resolvePath('xl', target));
        }
      }
    } catch (e) {}
    while (out.length < count) out.push('xl/worksheets/sheet' + (out.length + 1) + '.xml');
    return out;
  }
  function xlReadLayouts(zip, wb) {
    var names = (wb && wb.SheetNames) || [];
    var jobs = ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels']
      .map(function (p) {
        var f = zip.file(p);
        return f ? f.async('string').catch(function () { return ''; }) : Promise.resolve('');
      });
    return Promise.all(jobs).then(function (res) {
      var theme = xlThemeColors(res[1]);
      var styles = xlParseStyles(res[0], theme);
      var paths = xlSheetPaths(res[2], res[3], names.length);
      return Promise.all(names.map(function (name, i) {
        var f = zip.file(paths[i] || '');
        if (!f) return Promise.resolve(null);
        return f.async('string').then(function (xml) { return xlSheetLayout(xml); })
          .catch(function () { return null; });
      })).then(function (list) {
        return { styles: styles, theme: theme, sheets: list, paths: paths };
      });
    });
  }

  /* 셀 스타일 인덱스 → 화면 모양 */
  function xlCssFor(styles, idx) {
    var xf = styles && styles.xfs ? styles.xfs[idx] : null;
    if (!xf) return null;
    var out = {};
    var f = styles.fonts[xf.fontId];
    if (f && xf.applyFont) {
      if (f.bold) out.fw = 700;
      if (f.italic) out.fst = 'italic';
      if (f.under) out.tdl = 'underline';
      if (f.color) out.color = f.color;
      if (f.size) out.size = Math.max(9, Math.min(22, Math.round(f.size * 4 / 3 * 10) / 10));
    }
    var bg = styles.fills[xf.fillId];
    if (bg && xf.applyFill) out.bg = bg;
    var bd = styles.borders[xf.borderId];
    if (bd && xf.applyBorder) out.bd = bd;
    if (xf.h && xf.h !== 'general') out.align = xf.h === 'centerContinuous' ? 'center' : xf.h;
    if (xf.wrap) out.wrap = true;
    if (!Object.keys(out).length) return null;
    return out;
  }
  function xlCssText(c) {
    var s = '';
    if (c.fw) s += 'font-weight:' + c.fw + ';';
    if (c.fst) s += 'font-style:' + c.fst + ';';
    if (c.tdl) s += 'text-decoration:' + c.tdl + ';';
    if (c.color) s += 'color:' + c.color + ';';
    if (c.size) s += 'font-size:' + c.size + 'px;line-height:1.25;';
    if (c.bg) s += 'background:' + c.bg + ';';
    if (c.align) s += 'text-align:' + c.align + ';';
    if (c.wrap) s += 'white-space:pre-wrap;';
    if (c.bd) {
      if (c.bd.right) s += 'border-right:' + c.bd.right.w + 'px solid ' + c.bd.right.color + ';';
      if (c.bd.bottom) s += 'border-bottom:' + c.bd.bottom.w + 'px solid ' + c.bd.bottom.color + ';';
    }
    return s;
  }
  function xlCellFmt(s, styles, r, c) {
    var lay = s.layout || {};
    var xi = lay.xf ? lay.xf[r + ':' + c] : undefined;
    var xf = xi != null && styles && styles.xfs ? styles.xfs[xi] : null;
    if (!xf) return null;
    var id = String(xf.numFmtId);
    if (id === '0') return null;
    if (styles.numFmt && styles.numFmt[id]) return styles.numFmt[id];
    return XL_BUILTIN_FMT[Number(id)] || null;
  }
  function xlFormatValue(s, styles, r, c, v) {
    if (typeof v !== 'number') return cellText(v);
    var fmt = xlCellFmt(s, styles, r, c);
    if (fmt && global.XLSX && global.XLSX.SSF) {
      try {
        var out = global.XLSX.SSF.format(fmt, v);
        if (out != null && out !== '') return String(out);
      } catch (e) {}
    }
    return String(v);
  }
  function xlDisplay(s, r, c) {
    var d = s.disp && s.disp[r];
    if (d && d[c] != null && String(d[c]) !== '') return String(d[c]);
    var a = s.aoa[r];
    var v = a ? a[c] : '';
    return v === '' || v == null ? '' : cellText(v);
  }
  function xlWidths(s, cols, rowCount) {
    var lay = s.layout || {};
    var out = [];
    for (var c = 0; c < cols; c++) {
      var col = lay.cols ? lay.cols[c] : null;
      var px = col && col.px ? col.px : null;
      if (px == null) {
        var mx = 5;
        var lim = Math.min(rowCount, 80);
        for (var r = 0; r < lim; r++) {
          var t = xlDisplay(s, r, c);
          var n = 0;
          for (var i = 0; i < t.length && i < 30; i++) n += (t.charCodeAt(i) > 0x2e80 ? 2 : 1);
          if (n > mx) mx = n;
        }
        px = Math.round(mx * 7) + 14;
      }
      px = Math.max(36, Math.min(320, px));
      if (col && col.hidden) px = 26;
      out.push(px);
    }
    return out;
  }
  /* 저장할 때도 원본 열 너비·행 높이·숫자 표시 형식을 실어 준다 */
  function xlApplyLayout(ns, s, XLSX, styles) {
    var lay = s.layout;
    if (!lay || !ns) return;
    if (lay.cols) {
      var cols2 = [], anyC = false;
      lay.cols.forEach(function (c, i) {
        if (c && c.px) { cols2[i] = { wpx: c.px }; anyC = true; }
      });
      if (anyC) ns['!cols'] = cols2;
    }
    if (lay.rows) {
      var rows2 = [], anyR = false;
      lay.rows.forEach(function (r, i) {
        if (r && r.px) { rows2[i] = { hpx: r.px }; anyR = true; }
      });
      if (anyR) ns['!rows'] = rows2;
    }
    if (lay.xf && styles && XLSX.utils) {
      Object.keys(lay.xf).forEach(function (k) {
        var pr = k.split(':');
        var addr = XLSX.utils.encode_cell({ r: Number(pr[0]), c: Number(pr[1]) });
        var cell = ns[addr];
        if (!cell) return;
        var fmt = xlCellFmt(s, styles, Number(pr[0]), Number(pr[1]));
        if (fmt && fmt !== 'General') cell.z = fmt;
      });
    }
  }

  /* ── 저장: 원본 ZIP 안에서 고친 칸의 값만 바꾼다 ─────────────────────
     이렇게 하면 글꼴·배경색·테두리·그림·차트까지 원본 그대로 남는다.
     뭔가 어긋나면(구조가 바뀌었거나 XML 을 못 찾으면) 값 중심 저장으로 넘어간다. */
  function xlXmlEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function xlCellXml(addr, keepAttrs, value) {
    var sAttr = /\ss="(\d+)"/.exec(keepAttrs || '');
    var base = '<c r="' + addr + '"' + (sAttr ? ' s="' + sAttr[1] + '"' : '');
    if (value === '' || value == null) return base + '/>';
    if (typeof value === 'number' && isFinite(value)) {
      return base + ' t="n"><v>' + value + '</v></c>';
    }
    return base + ' t="inlineStr"><is><t xml:space="preserve">' + xlXmlEsc(value) + '</t></is></c>';
  }
  function xlPatchSheetXml(xml, dirty, aoa) {
    var out = xml;
    Object.keys(dirty).forEach(function (key) {
      var pr = key.split(':');
      var ri = Number(pr[0]), ci = Number(pr[1]);
      var addr = colName(ci) + (ri + 1);
      var val = aoa[ri] ? aoa[ri][ci] : '';
      var re = new RegExp('<c r="' + addr + '"(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</c>)');
      var m = re.exec(out);
      if (m) {
        var attrs = m[0].slice(0, m[0].indexOf('>') + 1);
        out = out.replace(m[0], xlCellXml(addr, attrs, val));
        return;
      }
      /* 칸이 없으면 줄에 끼워 넣는다 */
      var rowRe = new RegExp('<row r="' + (ri + 1) + '"(?:\\s[^>]*)?>');
      var rm = rowRe.exec(out);
      var frag = xlCellXml(addr, '', val);
      var closeIdx = rm ? out.indexOf('</row>', rm.index) : -1;
      if (rm && closeIdx > -1) {
        out = out.slice(0, closeIdx) + frag + out.slice(closeIdx);
      } else if (/<sheetData\s*\/>/.test(out)) {
        out = out.replace(/<sheetData\s*\/>/, '<sheetData><row r="' + (ri + 1) + '">' + frag + '</row></sheetData>');
      } else {
        out = out.replace('</sheetData>', '<row r="' + (ri + 1) + '">' + frag + '</row></sheetData>');
      }
    });
    return out;
  }

  /* 병합·덮인 칸 표시 */
  function xlMergeInfo(lay, nRows, cols) {
    var span = {}, cover = {};
    (lay && lay.merges ? lay.merges : []).forEach(function (m) {
      var r2 = Math.min(m.r2, nRows - 1), c2 = Math.min(m.c2, cols - 1);
      if (m.r1 > r2 || m.c1 > c2) return;
      span[m.r1 + ':' + m.c1] = { rs: r2 - m.r1 + 1, cs: c2 - m.c1 + 1 };
      for (var r = m.r1; r <= r2; r++) for (var c = m.c1; c <= c2; c++) {
        if (r !== m.r1 || c !== m.c1) cover[r + ':' + c] = 1;
      }
    });
    return { span: span, cover: cover };
  }

  function openSheet(file, buf) {
    var XLSX = global.XLSX;
    var wb = readWorkbook(file, buf);
    var isCsv = /\.csv$/i.test(file.name);
    var sheetNames = (wb && wb.SheetNames) || [];
    if (!sheetNames.length) throw new Error('이 엑셀 파일에는 읽을 수 있는 시트가 없습니다. 다른 파일인지 확인해 주세요.');
    var sheets = sheetNames.map(function (name) {
      var ws = wb.Sheets ? wb.Sheets[name] : null;
      var aoa, disp;
      try { aoa = ws ? sheetToAoa(ws, XLSX, false) : [['']]; }
      catch (e) { aoa = [['']]; }   /* 깨진 시트 하나 때문에 문서 전체를 못 열지 않게 */
      /* 큰 파일은 두 번 읽지 않는다(표시 서식은 값에서 다시 계산) */
      try { disp = ws && !(buf && buf.byteLength > 6 * 1024 * 1024) ? sheetToAoa(ws, XLSX, true) : null; }
      catch (e) { disp = null; }
      return {
        name: name, aoa: aoa && aoa.length ? aoa : [['']], disp: disp || null,
        dirty: {}, structural: false, layout: null
      };
    });
    if (!sheets.length) sheets = [{ name: 'Sheet1', aoa: [['']], disp: null, dirty: {}, structural: false, layout: null }];

    var view = shell(file, {
      sub: (isCsv ? 'CSV' : '엑셀') + ' · 시트 ' + sheets.length + '장 · 셀을 눌러 고치세요 (엑셀 서식 그대로 보여 줍니다)'
    });
    var st = { sheets: sheets, active: 0, wb: wb, isCsv: isCsv, styles: null };
    view.state = st;
    view.getText = function () {
      return st.sheets.map(function (s) {
        return '[' + s.name + ']\n' + s.aoa.map(function (r) {
          return r.map(function (c) { return cellText(c); }).join(' | ');
        }).join('\n');
      }).join('\n\n');
    };

    /* 탭 */
    view.tabs.hidden = sheets.length < 2;
    view.tabs.innerHTML = sheets.map(function (s, i) {
      return '<button class="dv-tab' + (i === 0 ? ' on' : '') + '" data-sheet="' + i + '">' +
        esc(s.name) + '</button>';
    }).join('');
    view.tabs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sheet]');
      if (!b) return;
      st.active = Number(b.getAttribute('data-sheet'));
      Array.prototype.forEach.call(view.tabs.children, function (c) {
        c.classList.toggle('on', c === b);
      });
      renderGrid();
    });

    /* 아래 도구 */
    view.foot.hidden = false;
    view.foot.innerHTML =
      '<button class="dv-mini" data-g="addrow">＋ 행 추가</button>' +
      '<button class="dv-mini" data-g="addcol">＋ 열 추가</button>' +
      '<button class="dv-mini" data-g="delrow">－ 마지막 행 삭제</button>' +
      '<span class="dv-hint" data-hint></span>';

    var MAX_ROWS = 300, MAX_COLS = 40;

    function gridInfo(s) {
      var lay = s.layout || {};
      var cols = 0;
      s.aoa.forEach(function (r) { cols = Math.max(cols, r.length); });
      (lay.merges || []).forEach(function (m) { cols = Math.max(cols, m.c2 + 1); });
      if (lay.cols) cols = Math.max(cols, lay.cols.length);
      cols = Math.max(1, Math.min(cols, MAX_COLS));
      var rowCount = s.aoa.length;
      (lay.merges || []).forEach(function (m) { rowCount = Math.max(rowCount, m.r2 + 1); });
      rowCount = Math.min(Math.max(rowCount, 1), MAX_ROWS);
      return { cols: cols, rows: rowCount };
    }

    function renderGrid() {
      var s = st.sheets[st.active];
      var lay = s.layout || {};
      var info = gridInfo(s);
      var cols = info.cols, nRows = info.rows;
      var widths = xlWidths(s, cols, nRows);
      var mi = xlMergeInfo(lay, nRows, cols);

      /* 셀 모양 클래스 (스타일 인덱스별로 한 번만 만든다) */
      var cssMap = {};
      if (lay.xf) Object.keys(lay.xf).forEach(function (k) {
        var xi = lay.xf[k];
        if (cssMap[xi] === undefined) cssMap[xi] = xlCssFor(st.styles, xi);
      });
      var cssRules = '';
      Object.keys(cssMap).forEach(function (xi) {
        if (cssMap[xi]) cssRules += '.dv-grid .xc' + xi + '{' + xlCssText(cssMap[xi]) + '}';
      });

      var total = 38;
      widths.forEach(function (w) { total += w; });
      var html = '<div class="dv-gridwrap"><style>' + cssRules + '</style>' +
        '<table class="dv-grid" style="table-layout:fixed;width:' + total + 'px">' +
        '<colgroup><col style="width:38px">';
      widths.forEach(function (w) { html += '<col style="width:' + w + 'px">'; });
      html += '</colgroup><thead><tr><th class="cnr"></th>';
      for (var c = 0; c < cols; c++) html += '<th>' + colName(c) + '</th>';
      html += '</tr></thead><tbody>';

      for (var r = 0; r < nRows; r++) {
        var rh = lay.rows && lay.rows[r] && lay.rows[r].px ? lay.rows[r].px : 0;
        html += '<tr' + (rh ? ' style="height:' + Math.max(18, rh) + 'px"' : '') + '><th class="rh">' + (r + 1) + '</th>';
        for (var ci = 0; ci < cols; ci++) {
          var key = r + ':' + ci;
          if (mi.cover[key]) continue;
          var sp = mi.span[key] || { rs: 1, cs: 1 };
          var txt = xlDisplay(s, r, ci);
          var xi = lay.xf ? lay.xf[key] : undefined;
          var css = xi != null ? cssMap[xi] : null;
          var cls = '';
          if (xi != null && css) cls += ' xc' + xi;
          if (css && css.wrap) cls += ' wrap';
          var aoaV = s.aoa[r] ? s.aoa[r][ci] : '';
          if (typeof aoaV === 'number' && !(css && css.align)) cls += ' num';
          if (sp.cs > 1) cls += ' mgl';
          if (sp.rs > 1) cls += ' mgt';
          html += '<td class="' + cls.trim() + '" contenteditable="true" data-r="' + r + '" data-c="' + ci + '"' +
            (sp.cs > 1 ? ' colspan="' + sp.cs + '"' : '') +
            (sp.rs > 1 ? ' rowspan="' + sp.rs + '"' : '') +
            ' title="' + esc(txt) + '">' +
            (txt === '' ? '<br>' : esc(txt).replace(/\n/g, '<br>')) + '</td>';
        }
        html += '</tr>';
      }
      html += '</tbody></table></div>';
      if (s.aoa.length > MAX_ROWS) {
        html += '<div class="dv-more">앞 ' + MAX_ROWS + '줄만 보여 줍니다 (전체 ' + s.aoa.length + '줄). 저장할 때는 전체가 저장됩니다.</div>';
      }
      view.body.innerHTML = html;
      view.foot.querySelector('[data-hint]').textContent = s.aoa.length + '줄 × ' + cols + '칸';

      var table = view.body.querySelector('.dv-grid');
      table.addEventListener('focusin', function (e) {
        var td = e.target.closest('td[data-r]');
        if (!td) return;
        var ri = Number(td.getAttribute('data-r'));
        var ci = Number(td.getAttribute('data-c'));
        var v = s.aoa[ri] ? s.aoa[ri][ci] : '';
        td.classList.add('editing');
        td.textContent = v == null ? '' : cellText(v);
        if (!td.textContent) td.innerHTML = '<br>';
      });
      table.addEventListener('input', function (e) {
        var td = e.target.closest('td[data-r]');
        if (!td) return;
        var ri = Number(td.getAttribute('data-r'));
        var ci = Number(td.getAttribute('data-c'));
        var txt = td.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
        while (s.aoa.length <= ri) s.aoa.push([]);
        while (s.aoa[ri].length <= ci) s.aoa[ri].push('');
        /* 숫자만 적은 칸은 숫자로 저장해야 합계·수식이 살아 있습니다 */
        var val = /^-?\d+(\.\d+)?$/.test(txt.trim()) ? Number(txt.trim()) : txt;
        s.aoa[ri][ci] = val;
        s.dirty[ri + ':' + ci] = true;
        view.dirty = true;
      });
      table.addEventListener('focusout', function (e) {
        var td = e.target.closest('td[data-r]');
        if (!td) return;
        var ri = Number(td.getAttribute('data-r'));
        var ci = Number(td.getAttribute('data-c'));
        var v = s.aoa[ri] ? s.aoa[ri][ci] : '';
        var text = xlFormatValue(s, st.styles, ri, ci, v);
        td.classList.remove('editing');
        td.title = text;
        if (text === '') td.innerHTML = '<br>';
        else td.textContent = text;
      });
      table.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          var td = e.target.closest('td[data-r]');
          if (!td) return;
          var nr = Number(td.getAttribute('data-r')) + 1;
          var nc = Number(td.getAttribute('data-c'));
          var next = table.querySelector('td[data-r="' + nr + '"][data-c="' + nc + '"]');
          if (next) next.focus();
          else { s.aoa.push([]); s.structural = true; view.dirty = true; renderGrid(); }
        }
      });
    }

    view.foot.addEventListener('click', function (e) {
      var b = e.target.closest('[data-g]');
      if (!b) return;
      var s = st.sheets[st.active];
      var g = b.getAttribute('data-g');
      var cols = 1;
      s.aoa.forEach(function (r) { cols = Math.max(cols, r.length); });
      view.dirty = true;
      if (g === 'addrow') { s.aoa.push(new Array(cols).fill('')); s.structural = true; }
      if (g === 'addcol') { s.aoa.forEach(function (r) { while (r.length < cols + 1) r.push(''); }); s.structural = true; }
      if (g === 'delrow') {
        if (s.aoa.length <= 1) { view.toast('마지막 한 줄은 지울 수 없어요'); return; }
        s.aoa.pop();
        s.structural = true;
      }
      renderGrid();
    });

    renderGrid();

    /* 원본 서식(열 너비·행 높이·병합·글자 모양)은 파일을 한 번 더 열어 읽는다.
       늦게 도착해도 표는 이미 보이고, 읽히면 그 모양으로 다시 그린다. */
    if (!isCsv && global.JSZip) {
      global.JSZip.loadAsync(buf).then(function (zip) {
        st.zip = zip;
        return xlReadLayouts(zip, wb);
      }).then(function (res) {
        st.styles = res.styles;
        st.paths = res.paths;
        res.sheets.forEach(function (lay, i) {
          if (st.sheets[i]) st.sheets[i].layout = lay;
        });
        renderGrid();
      }).catch(function () { /* 서식을 못 읽어도 값 중심 표는 그대로 */ });
    }

    /* 저장 */
    view.onSave = function () {
      var XLSX2 = global.XLSX;
      try {
        if (st.isCsv) {
          var csv = st.sheets[0].aoa.map(function (r) {
            return r.map(function (c) {
              var v = String(c == null ? '' : c);
              return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
            }).join(',');
          }).join('\r\n');
          download(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }),
            baseName(file.name) + '.csv');
          view.dirty = false;
          view.toast('CSV로 저장했습니다');
          return;
        }
        /* ① 원본 ZIP 안의 고친 칸 값만 바꿔 저장 — 글꼴·배경색·그림·차트까지 원본 그대로 */
        var hasStructural = st.sheets.some(function (x) { return x.structural; });
        if (st.zip && st.paths && !hasStructural) {
          var jobs = [], changed = {};
          st.sheets.forEach(function (x, i) {
            if (!x.dirtyAll) x.dirtyAll = {};
            Object.keys(x.dirty).forEach(function (k) { x.dirtyAll[k] = true; });
            if (!Object.keys(x.dirtyAll).length || !st.paths[i]) return;
            var f = st.zip.file(st.paths[i]);
            if (!f) return;
            jobs.push(f.async('string').then(function (xml) {
              changed[st.paths[i]] = xlPatchSheetXml(xml, x.dirtyAll, x.aoa);
            }));
          });
          if (jobs.length) {
            Promise.all(jobs).then(function () {
              return rebuildZip(st.zip, changed, XLSX_MIME);
            }).then(function (blob) {
              return blob.arrayBuffer().then(function (ab) {
                /* 저장한 파일을 다시 읽어 확인 — 이상하면 아래 값 중심 저장으로 */
                var chk = XLSX2.read(new Uint8Array(ab), { type: 'array' });
                if (!chk || !chk.SheetNames || !chk.SheetNames.length) throw new Error('저장 확인 실패');
                download(blob, baseName(file.name) + '.xlsx');
                st.sheets.forEach(function (x) { x.dirty = {}; });
                view.dirty = false;
                view.toast('엑셀(.xlsx)로 저장했습니다 — 원본 서식 그대로입니다');
              });
            }).catch(function () { saveViaXlsx(); });
            return;
          }
        }
        saveViaXlsx();

        function saveViaXlsx() {
        var wb2 = st.wb;
        wb2.SheetNames.forEach(function (name, i) {
          var s = st.sheets[i];
          if (!s) return;
          /* 고친 칸만 바꾸면 원래 서식·수식·그림이 그대로 살아 있습니다 */
          if (s.structural) {
            var ns = XLSX2.utils.aoa_to_sheet(s.aoa.length ? s.aoa : [['']]);
            var lay0 = s.layout;
            if (lay0 && lay0.merges && lay0.merges.length) {
              ns['!merges'] = lay0.merges.filter(function (m) {
                return m.r2 < s.aoa.length;
              }).map(function (m) {
                return { s: { r: m.r1, c: m.c1 }, e: { r: m.r2, c: m.c2 } };
              });
            }
            xlApplyLayout(ns, s, XLSX2, st.styles);
            wb2.Sheets[name] = ns;
            return;
          }
          var ws = wb2.Sheets[name] || (wb2.Sheets[name] = {});
          Object.keys(s.dirty).forEach(function (key) {
            var pr = key.split(':');
            var ri = Number(pr[0]), ci = Number(pr[1]);
            var addr = XLSX2.utils.encode_cell({ r: ri, c: ci });
            var v = s.aoa[ri] ? s.aoa[ri][ci] : '';
            var old = ws[addr] || {};
            if (v === '' || v == null) delete ws[addr];
            else if (typeof v === 'number') ws[addr] = { t: 'n', v: v, z: old.z };
            else ws[addr] = { t: 's', v: String(v), z: old.z };
          });
          xlApplyLayout(ws, s, XLSX2, st.styles);
          var range = ws['!ref'] ? XLSX2.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
          var maxc = 1;
          s.aoa.forEach(function (r) { maxc = Math.max(maxc, r.length); });
          range.e.r = Math.max(range.e.r, s.aoa.length - 1);
          range.e.c = Math.max(range.e.c, maxc - 1);
          ws['!ref'] = XLSX2.utils.encode_range(range);
        });
        var out = XLSX2.write(wb2, { bookType: 'xlsx', type: 'array' });
        download(new Blob([out], { type: XLSX_MIME }), baseName(file.name) + '.xlsx');
        view.dirty = false;
        view.toast('엑셀(.xlsx)로 저장했습니다');
        }
      } catch (err) {
        view.toast('저장하지 못했습니다: ' + (err && err.message ? err.message : '알 수 없는 오류'), 4000);
      }
    };

    /* 이북 */
    view.onEbook = function () {
      view.busy(true, '이북으로 만드는 중…');
      setTimeout(function () {
        try {
          var pages = [], outline = [];
          st.sheets.forEach(function (s) {
            var model = sheetModel(s, st.styles);
            var chunks = paginateSheet(model.rows, 24);
            chunks.forEach(function (rows, i) {
              outline.push({
                title: s.name + (chunks.length > 1 ? ' ' + (i + 1) + '/' + chunks.length : ''),
                page: pages.length
              });
              pages.push(renderSheetPage(rows, model.widths, s.name, i + 1, chunks.length));
            });
          });
          view.busy(false);
          var book = {
            title: baseName(file.name),
            subtitle: '엑셀 · ' + st.sheets.length + '시트 · ' + pages.length + '쪽',
            pages: pages, aspect: W_SHEET / H_SHEET, outline: outline, bookmarks: [],
            date: today(), contact: {}, source: { kind: 'xlsx', name: file.name },
            aiText: view.getText ? view.getText().slice(0, 20000) : ''
          };
          if (view.onBook) view.onBook(book);
        } catch (err) {
          view.busy(false);
          view.toast('이북으로 만들지 못했습니다: ' + (err && err.message), 4000);
        }
      }, 30);
    };
    return view;
  }

  /* 이북 쪽에 쓸 시트 모형: 열 너비 · 병합 · 칸 글자/모양 */
  function sheetModel(s, styles) {
    var lay = s.layout || {};
    var cols = 0, nRows = s.aoa.length;
    s.aoa.forEach(function (r) { cols = Math.max(cols, r.length); });
    (lay.merges || []).forEach(function (m) {
      cols = Math.max(cols, m.c2 + 1);
      nRows = Math.max(nRows, m.r2 + 1);
    });
    if (lay.cols) cols = Math.max(cols, lay.cols.length);
    cols = Math.max(1, Math.min(cols, 40));
    nRows = Math.max(1, Math.min(nRows, 400));
    var widths = xlWidths(s, cols, nRows);
    var mi = xlMergeInfo(lay, nRows, cols);
    var rows = [];
    for (var r = 0; r < nRows; r++) {
      var row = { h: (lay.rows && lay.rows[r] && lay.rows[r].px) || 22, cells: [] };
      for (var c = 0; c < cols; c++) {
        if (mi.cover[r + ':' + c]) { row.cells.push(null); continue; }
        var key = r + ':' + c;
        var sp = mi.span[key] || { rs: 1, cs: 1 };
        var xi = lay.xf ? lay.xf[key] : undefined;
        var css = xi != null ? xlCssFor(styles, xi) : null;
        var aoaV = s.aoa[r] ? s.aoa[r][c] : '';
        row.cells.push({
          text: xlDisplay(s, r, c),
          cs: sp.cs, rs: sp.rs,
          align: (css && css.align) || (typeof aoaV === 'number' ? 'right' : 'left'),
          bold: !!(css && css.fw),
          bg: css && css.bg ? css.bg : null,
          color: css && css.color ? css.color : null,
          size: css && css.size ? css.size : 14,
          border: css && css.bd ? css.bd : null
        });
      }
      rows.push(row);
    }
    return { widths: widths, rows: rows, cols: cols };
  }


  var W_SHEET = 1100, H_SHEET = 1556;

  function colName(i) {
    var s = '';
    i = i + 0;
    do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
    return s;
  }

  function paginateSheet(rows, per) {
    if (!rows || !rows.length) return [[]];
    var pages = [], i = 0;
    while (i < rows.length) {
      var end = Math.min(i + per, rows.length);
      /* 아래 줄로 이어지는 병합이 페이지 경계에 걸리면 경계를 넓힌다 */
      var changed = true;
      while (changed) {
        changed = false;
        for (var r = i; r < end && r < rows.length; r++) {
          var cells = rows[r].cells || [];
          for (var k = 0; k < cells.length; k++) {
            var cell = cells[k];
            if (!cell || !(cell.rs > 1)) continue;
            if (r + cell.rs > end && r + cell.rs <= rows.length) {
              end = r + cell.rs;
              changed = true;
            }
          }
        }
      }
      if (end <= i) end = i + 1;
      pages.push(rows.slice(i, end));
      i = end;
    }
    return pages;
  }

  function renderSheetPage(rows, widths, sheetName, pageNo, pageTotal) {
    /* 휴대폰에서도 글씨가 크게 보이도록 엑셀 쪽은 A4 세로(0.707)로 그립니다 */
    var W = W_SHEET, H = H_SHEET;
    var c = canvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#14663c';
    g.fillRect(0, 0, W, 10);
    g.fillStyle = '#16211c';
    g.font = font(27, 800);
    g.fillText(fitText(g, sheetName, W - 360), 42, 64);
    g.font = font(17, 500);
    g.fillStyle = '#7a8a80';
    g.textAlign = 'right';
    g.fillText('엑셀 · ' + (pageTotal > 1 ? pageNo + ' / ' + pageTotal + ' 쪽' : '1쪽'), W - 42, 62);
    g.textAlign = 'left';

    var areaX = 42, areaY = 96, areaW = W - 84, areaH = H - areaY - 40;
    rows = rows || [];
    var totalW = 0, totalH = 0;
    (widths || []).forEach(function (w) { totalW += w; });
    rows.forEach(function (r) { totalH += Math.max(18, r.h || 22); });
    if (totalW <= 0) totalW = areaW;

    /* 원본 비율을 지키며 한 쪽에 맞춘다 */
    var s = Math.min(1.2, areaW / totalW, areaH / Math.max(1, totalH));
    s = Math.max(0.35, s);
    var xs = [areaX];
    (widths || []).forEach(function (w) { xs.push(xs[xs.length - 1] + w * s); });

    g.textBaseline = 'middle';
    var y = areaY;
    rows.forEach(function (row, ri) {
      var rh = Math.max(18, row.h || 22) * s;
      (row.cells || []).forEach(function (cell, ci) {
        if (!cell) return;
        var cs = Math.min(cell.cs || 1, xs.length - 1 - ci);
        var rs = Math.min(cell.rs || 1, rows.length - ri);
        if (cs < 1) return;
        var x0 = xs[ci], x1 = xs[ci + cs];
        var h0 = y, h1 = y;
        for (var k = 0; k < rs; k++) h1 += Math.max(18, rows[ri + k].h || 22) * s;
        if (cell.bg) {
          g.fillStyle = cell.bg;
          g.fillRect(x0, h0, x1 - x0, h1 - h0);
        }
        var bd = cell.border;
        g.strokeStyle = bd && bd.bottom && bd.bottom.color ? bd.bottom.color : '#d3ddd7';
        g.lineWidth = 1;
        g.strokeRect(Math.round(x0) + .5, Math.round(h0) + .5, (x1 - x0), (h1 - h0));
        var txt = cell.text || '';
        if (!txt) return;
        var pad = Math.max(3, 6 * s);
        var fs = Math.max(9, Math.min(22, (cell.size || 14) * s));
        g.font = font(fs, cell.bold ? 700 : 500);
        /* 숫자는 절대 쪼개지 않도록 칸 안에서 글자를 줄여 한 줄에 넣는다 */
        var maxW = Math.max(10, x1 - x0 - pad * 2);
        while (g.measureText(txt).width > maxW && fs > 8) {
          fs -= 0.5;
          g.font = font(fs, cell.bold ? 700 : 500);
        }
        if (g.measureText(txt).width > maxW) txt = fitText(g, txt, maxW);
        g.fillStyle = cell.color || '#202b25';
        g.textAlign = cell.align === 'right' ? 'right' : cell.align === 'center' ? 'center' : 'left';
        var tx = cell.align === 'right' ? x1 - pad : cell.align === 'center' ? (x0 + x1) / 2 : x0 + pad;
        g.fillText(txt, tx, h0 + (h1 - h0) / 2);
        g.textAlign = 'left';
      });
      y += rh;
    });
    if (pageTotal > 1) {
      g.fillStyle = '#9aa8a1';
      g.font = font(16, 500);
      g.textAlign = 'center';
      g.fillText(pageNo + ' / ' + pageTotal, W / 2, H - 18);
      g.textAlign = 'left';
    }
    return c.toDataURL('image/jpeg', 0.92);
  }

  /* ==========================================================================
     한글 (.hwpx)
     ========================================================================== */
  function parseHwpxSection(doc, styles) {
    var root = doc.documentElement;
    var blocks = [];
    var kids = root.children;
    for (var i = 0; i < kids.length; i++) {
      var p = kids[i];
      if (p.localName !== 'p') continue;
      /* 문단 안의 표 — 표 안의 표는 그 표가 따로 그린다 */
      var tables = [];
      var walk = function (node) {
        for (var k = 0; k < node.children.length; k++) {
          var n = node.children[k];
          if (n.localName === 'tbl') tables.push(n);
          else if (n.localName === 'run' || n.localName === 'ctrl' || n.localName === 'p') walk(n);
        }
      };
      walk(p);
      var text = hwpxText(p);
      /* 구역 정의만 있는 빈 문단은 화면에 빈 줄을 만들지 않는다 */
      if (!text && !tables.length && p.getElementsByTagNameNS('*', 'secPr').length) continue;
      if (tables.length) {
        if (text) blocks.push({ type: 'p', el: p, text: text, style: hwpxParaStyle(p, styles) });
        for (var t = 0; t < tables.length; t++) blocks.push(tableBlock(tables[t], styles));
        continue;
      }
      blocks.push({ type: 'p', el: p, text: text, style: hwpxParaStyle(p, styles) });
    }
    return blocks;
  }

  function hwpxText(pEl) {
    var out = [];
    var walk = function (node) {
      for (var i = 0; i < node.children.length; i++) {
        var n = node.children[i];
        if (n.localName === 'tbl') continue;
        if (n.localName === 't') out.push(n.textContent || '');
        else if (n.localName === 'lineBreak') out.push(' ');
        else walk(n);
      }
    };
    walk(pEl);
    return out.join('').replace(/\s+/g, ' ').trim();
  }

  function firstTextOf(parent) {
    var ts = parent.getElementsByTagNameNS(HP, 't');
    return ts.length ? ts[0] : null;
  }

  /* ── 한글 원본 서식 읽기 (header.xml: 문단 정렬 · 글자 모양 · 칸 배경/테두리) ── */
  function hwpxStyles(headDoc) {
    var out = { para: {}, ch: {}, bf: {} };
    if (!headDoc) return out;
    try {
      var paras = headDoc.getElementsByTagNameNS('*', 'paraPr');
      for (var i = 0; i < paras.length; i++) {
        var id = paras[i].getAttribute('id');
        if (id == null) continue;
        var al = firstTag(paras[i], 'align');
        out.para[id] = { align: al ? (al.getAttribute('horizontal') || '') : '' };
      }
      var chars = headDoc.getElementsByTagNameNS('*', 'charPr');
      for (i = 0; i < chars.length; i++) {
        var cid = chars[i].getAttribute('id');
        if (cid == null) continue;
        var b = firstTag(chars[i], 'bold');
        var u = firstTag(chars[i], 'underline');
        out.ch[cid] = {
          size: Number(chars[i].getAttribute('height') || 0),
          color: chars[i].getAttribute('textColor') || '',
          bold: !!b && b.getAttribute('val') !== '0',
          under: !!u && (u.getAttribute('type') || 'NONE') !== 'NONE'
        };
      }
      var bfs = headDoc.getElementsByTagNameNS('*', 'borderFill');
      for (i = 0; i < bfs.length; i++) {
        var bid = bfs[i].getAttribute('id');
        if (bid == null) continue;
        var sides = {};
        ['left', 'right', 'top', 'bottom'].forEach(function (s) {
          var el = null;
          for (var k = 0; k < bfs[i].children.length; k++) {
            if (bfs[i].children[k].localName === s + 'Border') { el = bfs[i].children[k]; break; }
          }
          if (el && (el.getAttribute('type') || 'NONE') !== 'NONE') {
            sides[s] = { w: 1, color: el.getAttribute('color') || '#000000' };
          }
        });
        var brush = firstTag(bfs[i], 'winBrush');
        var face = brush ? (brush.getAttribute('faceColor') || '') : '';
        out.bf[bid] = { sides: sides, bg: face && face.toLowerCase() !== 'none' ? face : '' };
      }
    } catch (e) { /* 서식을 못 읽어도 표는 그대로 보여 준다 */ }
    return out;
  }

  function hwpxParaStyle(p, styles) {
    var out = { align: 'left', size: 0, bold: false, color: '' };
    styles = styles || {};
    var pr = styles.para ? styles.para[p.getAttribute('paraPrIDRef')] : null;
    if (pr && pr.align) out.align = pr.align;
    var run = null;
    for (var i = 0; i < p.children.length; i++) {
      if (p.children[i].localName === 'run') { run = p.children[i]; break; }
    }
    var cid = run ? run.getAttribute('charPrIDRef') : p.getAttribute('charPrIDRef');
    var ch = styles.ch ? styles.ch[cid] : null;
    if (ch) {
      if (ch.size) out.size = Math.round(ch.size / 100 * 4 / 3 * 10) / 10;
      out.bold = !!ch.bold;
      if (ch.color && ch.color !== 'none') out.color = ch.color;
    }
    return out;
  }

  function hwpxCellText(tc) {
    var sub = null;
    for (var i = 0; i < tc.children.length; i++) {
      if (tc.children[i].localName === 'subList') { sub = tc.children[i]; break; }
    }
    var out = [];
    if (sub) {
      for (var j = 0; j < sub.children.length; j++) {
        if (sub.children[j].localName !== 'p') continue;
        out.push(hwpxText(sub.children[j]));
      }
    } else {
      var t = firstTextOf(tc);
      if (t) out.push(t.textContent || '');
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  }

  /* 글자가 없는 빈 문단·칸이면 <hp:run><hp:t> 를 만들어 준다 */
  function ensureHwpxText(parent) {
    var t = firstTextOf(parent);
    if (t) return t;
    var doc = parent.ownerDocument;
    var run = doc.createElementNS(HP, 'hp:run');
    /* 같은 문단의 다른 run 이 쓰는 글자 모양(charPrIDRef)을 빌려 온다 */
    var runs = parent.getElementsByTagNameNS(HP, 'run');
    if (runs.length) {
      var cp = runs[0].getAttribute('charPrIDRef');
      if (cp) run.setAttribute('charPrIDRef', cp);
    }
    t = doc.createElementNS(HP, 'hp:t');
    run.appendChild(t);
    parent.appendChild(run);
    return t;
  }

  function ensureHwpxCellText(tc) {
    var t = firstTextOf(tc);
    if (t) return t;
    var doc = tc.ownerDocument;
    var sub = tc.getElementsByTagNameNS(HP, 'subList')[0];
    var p = sub ? sub.getElementsByTagNameNS(HP, 'p')[0] : null;
    if (!p) {
      p = doc.createElementNS(HP, 'p');
      if (sub) sub.appendChild(p); else tc.appendChild(p);
    }
    return ensureHwpxText(p);
  }

  function tableBlock(tbl, styles) {
    styles = styles || {};
    var rec = { type: 'table', el: tbl, rows: [], cols: 0, colW: [], width: 0 };
    var sz = null;
    for (var si = 0; si < tbl.children.length; si++) {
      if (tbl.children[si].localName === 'sz') { sz = tbl.children[si]; break; }
    }
    if (sz) rec.width = Number(sz.getAttribute('width') || 0);
    var colCnt = Number(tbl.getAttribute('colCnt') || 0);
    var trs = [];
    for (var i = 0; i < tbl.children.length; i++) {
      if (tbl.children[i].localName === 'tr') trs.push(tbl.children[i]);
    }
    var occupied = {}, widths = [], heights = [], grid = [], maxRow = 0;
    trs.forEach(function (tr, ti) {
      for (var j = 0; j < tr.children.length; j++) {
        var tc = tr.children[j];
        if (tc.localName !== 'tc') continue;
        var addr = firstTag(tc, 'cellAddr');
        var span = firstTag(tc, 'cellSpan');
        var csz = firstTag(tc, 'cellSz');
        var marg = firstTag(tc, 'cellMargin');
        var col = addr ? Number(addr.getAttribute('colAddr') || 0) : j;
        var row = addr ? Number(addr.getAttribute('rowAddr') || ti) : ti;
        var cs = span ? Math.max(1, Number(span.getAttribute('colSpan') || 1)) : 1;
        var rs = span ? Math.max(1, Number(span.getAttribute('rowSpan') || 1)) : 1;
        if (occupied[row + ':' + col]) {
          if (addr) continue;          /* 위 칸이 덮은 자리 — 그리지 않는다 */
          while (occupied[row + ':' + col]) col++;
        }
        var w = csz ? Number(csz.getAttribute('width') || 0) : 0;
        var hh = csz ? Number(csz.getAttribute('height') || 0) : 0;
        var cell = {
          el: tc, t: null, text: hwpxCellText(tc),
          col: col, row: row, colSpan: cs, rowSpan: rs,
          w: w, h: hh, margin: null,
          bfID: tc.getAttribute('borderFillIDRef'),
          align: '', size: 0, bold: false, color: '', bg: '', border: null
        };
        if (marg) {
          cell.margin = {
            left: Number(marg.getAttribute('left') || 0),
            right: Number(marg.getAttribute('right') || 0),
            top: Number(marg.getAttribute('top') || 0),
            bottom: Number(marg.getAttribute('bottom') || 0)
          };
        }
        cell.t = firstTextOf(tc);
        /* 칸 안 첫 문단의 정렬·글자 모양 */
        var p0 = null;
        for (var k2 = 0; k2 < tc.children.length && !p0; k2++) {
          if (tc.children[k2].localName !== 'subList') continue;
          for (var p2 = 0; p2 < tc.children[k2].children.length; p2++) {
            if (tc.children[k2].children[p2].localName === 'p') { p0 = tc.children[k2].children[p2]; break; }
          }
        }
        if (p0) {
          var r0 = null;
          for (var r2 = 0; r2 < p0.children.length; r2++) {
            if (p0.children[r2].localName === 'run') { r0 = p0.children[r2]; break; }
          }
          var pr = styles.para ? styles.para[p0.getAttribute('paraPrIDRef')] : null;
          var cid = r0 ? r0.getAttribute('charPrIDRef') : p0.getAttribute('charPrIDRef');
          var ch = styles.ch ? styles.ch[cid] : null;
          if (pr && pr.align) cell.align = pr.align === 'JUSTIFY' ? '' : pr.align;
          if (ch) {
            if (ch.size) cell.size = Math.round(ch.size / 100 * 4 / 3 * 10) / 10;
            cell.bold = !!ch.bold;
            if (ch.color && ch.color !== 'none') cell.color = ch.color;
          }
        }
        var bf = styles.bf ? styles.bf[cell.bfID] : null;
        if (bf) { cell.bg = bf.bg; cell.border = bf.sides; }
        var body = String(cell.text == null ? '' : cell.text).trim();
        var isNum = /^[+-]?[\d,]+(\.\d+)?$/.test(body);
        if (!cell.align) cell.align = isNum ? 'RIGHT' : 'LEFT';
        cell.num = isNum;

        for (var rr = row; rr < row + rs; rr++) {
          for (var cc = col; cc < col + cs; cc++) occupied[rr + ':' + cc] = 1;
        }
        if (cs === 1) widths[col] = Math.max(widths[col] || 0, w);
        else for (var q = 0; q < cs; q++) widths[col + q] = Math.max(widths[col + q] || 0, Math.round(w / cs));
        if (rs === 1) heights[row] = Math.max(heights[row] || 0, hh);
        else for (q = 0; q < rs; q++) heights[row + q] = Math.max(heights[row + q] || 0, Math.round(hh / rs));
        if (!grid[row]) grid[row] = [];
        grid[row].push(cell);
        if (row > maxRow) maxRow = row;
      }
    });
    rec.cols = Math.max(colCnt || 0, widths.length);
    for (var c2 = 0; c2 < rec.cols; c2++) rec.colW.push(widths[c2] || 0);
    for (var r3 = 0; r3 <= maxRow; r3++) {
      var rowCells = (grid[r3] || []).slice().sort(function (a, b) { return a.col - b.col; });
      rec.rows.push({ h: heights[r3] || 0, cells: rowCells });
    }
    return rec;
  }

  function setHwpxText(textEl, text) {
    if (!textEl) return;
    var holder = textEl.parentNode;
    var ts = holder.getElementsByTagNameNS(HP, 't');
    textEl.textContent = String(text == null ? '' : text).replace(/\n+/g, ' ');
    for (var i = 0; i < ts.length; i++) if (ts[i] !== textEl) ts[i].textContent = '';
  }

  /* 칸 글자를 문단 수만큼 나눠 넣는다 (구조 속성은 건드리지 않는다) */
  function hwpxWriteCell(cell, text) {
    var sub = null;
    for (var i = 0; i < cell.el.children.length; i++) {
      if (cell.el.children[i].localName === 'subList') { sub = cell.el.children[i]; break; }
    }
    var ps = sub ? sub.getElementsByTagNameNS(HP, 'p') : [];
    var lines = String(text == null ? '' : text).split('\n');
    if (!ps.length) {
      cell.t = ensureHwpxCellText(cell.el);
      setHwpxText(cell.t, lines.join(' '));
      return;
    }
    for (var k = 0; k < ps.length; k++) {
      var tt = ensureHwpxText(ps[k]);
      var value = lines[k] != null ? lines[k] : '';
      if (k === ps.length - 1 && lines.length > ps.length) value = lines.slice(k).join(' ');
      setHwpxText(tt, value);
    }
    cell.t = firstTextOf(ps[0]);
  }

  function openHwpx(file, buf) {
    return global.JSZip.loadAsync(buf).catch(function () {
      throw new Error('한글 파일을 열지 못했습니다. 파일이 깨졌거나 .hwpx 형식이 아닐 수 있어요. (한글에서 다시 저장해 보세요)');
    }).then(function (zip) {
      var names = Object.keys(zip.files).filter(function (f) {
        return /^Contents\/section\d+\.xml$/i.test(f);
      }).sort();
      if (!names.length) throw new Error('한글 파일의 본문(Contents/section0.xml)을 찾지 못했습니다');
      var headJob = zip.file('Contents/header.xml')
        ? zip.file('Contents/header.xml').async('string').catch(function () { return ''; })
        : Promise.resolve('');
      return Promise.all([headJob, Promise.all(names.map(function (n) { return zip.file(n).async('string'); }))])
        .then(function (res) {
          var styles = null;
          try {
            var hdoc = res[0] ? new DOMParser().parseFromString(res[0], 'application/xml') : null;
            styles = hwpxStyles(hdoc);
          } catch (e) { styles = { para: {}, ch: {}, bf: {} }; }
          var sections = res[1].map(function (xml, i) {
            var doc = new DOMParser().parseFromString(xml, 'application/xml');
            var err = doc.getElementsByTagName('parsererror');
            if (err && err.length) throw new Error('한글 파일의 본문을 해석하지 못했습니다');
            return { name: names[i], doc: doc, blocks: parseHwpxSection(doc, styles) };
          });
          return showHwpx(file, zip, sections, styles);
        });
    });
  }

  function hwpxAspect(sections) {
    try {
      var pr = sections[0].doc.getElementsByTagNameNS(HP, 'pagePr')[0];
      if (pr) {
        var w = Number(pr.getAttribute('width') || 59528);
        var hh = Number(pr.getAttribute('height') || 84189);
        if (w > 0 && hh > 0) return w / hh;
      }
    } catch (e) {}
    return 59528 / 84189;
  }

  /* 원본 칸 너비(1/7200인치) → 화면 px. 표가 화면보다 넓으면 비율을 지켜 줄이고, 그래도 넘치면 가로 스크롤 */
  function hwpxTableHtml(b, si, bi) {
    var cols = Math.max(1, b.cols || 1);
    var raw = [], sum = 0;
    for (var c = 0; c < cols; c++) { var v = b.colW[c] || 0; raw.push(v); sum += v; }
    if (!sum) { for (c = 0; c < cols; c++) raw[c] = 1000; sum = 1000 * cols; }
    var total = sum / 75;
    var html = '<div class="dv-hwrap"><table class="dv-ptable" data-tw="' + Math.round(total) + '"' +
      ' style="width:' + total.toFixed(1) + 'px;table-layout:fixed;font-size:11px">' +
      '<colgroup>';
    for (c = 0; c < cols; c++) html += '<col style="width:' + ((raw[c] || sum / cols) / sum * 100).toFixed(3) + '%">';
    html += '</colgroup><tbody>';
    b.rows.forEach(function (row) {
      var hp = row.h ? row.h / 75 : 0;
      html += '<tr' + (hp ? ' style="height:max(' + (hp / 11).toFixed(2) + 'em,' + Math.max(22, Math.round(hp)) + 'px)"' : '') + '>';
      row.cells.forEach(function (cell) {
        var st = [];
        st.push('font-size:max(10px,' + ((cell.size || 11) / 11).toFixed(2) + 'em)');
        if (cell.bold) st.push('font-weight:700');
        if (cell.color && cell.color !== 'none') st.push('color:' + cell.color);
        if (cell.bg) st.push('background:' + cell.bg);
        st.push('text-align:' + (cell.align === 'RIGHT' ? 'right' : cell.align === 'CENTER' ? 'center' : 'left'));
        if (cell.margin) {
          st.push('padding:' + (cell.margin.top / 75 / 11).toFixed(2) + 'em ' +
            (cell.margin.right / 75 / 11).toFixed(2) + 'em ' +
            (cell.margin.bottom / 75 / 11).toFixed(2) + 'em ' +
            (cell.margin.left / 75 / 11).toFixed(2) + 'em');
        }
        if (cell.border) {
          ['left', 'right', 'top', 'bottom'].forEach(function (side) {
            var bd = cell.border[side];
            if (bd) st.push('border-' + side + ':' + bd.w + 'px solid ' + bd.color);
          });
        }
        html += '<td contenteditable="true" data-s="' + si + '" data-b="' + bi +
          '" data-cell="' + cell.row + ':' + cell.col + '"' +
          (cell.colSpan > 1 ? ' colspan="' + Math.min(cell.colSpan, 40) + '"' : '') +
          (cell.rowSpan > 1 ? ' rowspan="' + Math.min(cell.rowSpan, 60) + '"' : '') +
          (cell.num ? ' class="num"' : '') +
          ' style="' + st.join(';') + '">' +
          (cell.text === '' ? '<br>' : esc(cell.text).replace(/\n/g, '<br>')) + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    return html;
  }

  /* 화면 폭에 맞춰 표를 비율대로 줄인다 (글자·여백도 함께) */
  function fitHwpxTables(root) {
    var wraps = root.querySelectorAll('.dv-hwrap');
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      var table = wrap.querySelector('table');
      if (!table) continue;
      var tw = Number(table.getAttribute('data-tw') || 0);
      if (!tw) continue;
      var avail = wrap.clientWidth || (wrap.parentNode ? wrap.parentNode.clientWidth : 0) || 360;
      var s = Math.min(1, avail / tw);
      /* 원본처럼 표 전체가 한눈에 들어오게 비율대로 줄인다.
         아주 넓은 표는 글씨가 너무 작아지므로 이 아래로는 줄이지 않고 가로 스크롤에 맡긴다 */
      s = Math.max(0.55, s);
      table.style.width = Math.round(tw * s) + 'px';
      table.style.fontSize = (11 * s).toFixed(2) + 'px';
    }
  }

  function showHwpx(file, zip, sections, styles) {
    var paras = 0, tables = 0;
    sections.forEach(function (s) {
      s.blocks.forEach(function (b) { if (b.type === 'table') tables++; else paras++; });
    });
    var view = shell(file, { sub: '한글(HWPX) · 글 ' + paras + '문단 · 표 ' + tables + '개 · 글자를 눌러 고칠 수 있어요' });
    view.state = { sections: sections, zip: zip, styles: styles };
    view.getText = function () {
      var out = [];
      sections.forEach(function (s) {
        s.blocks.forEach(function (b) {
          if (b.type === 'p') { if (b.text) out.push(b.text); }
          else {
            b.rows.forEach(function (row) {
              out.push(row.cells.map(function (c) { return c.text || ''; }).join(' | '));
            });
          }
        });
      });
      return out.join('\n');
    };
    var aiAdded = [];
    view.applyAiText = function (text) {
      var first = sections[0];
      if (!first) return;
      var docEl = first.doc;
      var root = docEl.documentElement;
      var si = 0;
      var lines = String(text == null ? '' : text).split(/\n/);
      lines.forEach(function (ln) {
        if (!ln.trim()) return;
        var p = docEl.createElementNS(HP, 'hp:p');
        p.setAttribute('id', '0');
        p.setAttribute('paraPrIDRef', '0');
        p.setAttribute('styleIDRef', '0');
        var run = docEl.createElementNS(HP, 'hp:run');
        run.setAttribute('charPrIDRef', '0');
        var t = docEl.createElementNS(HP, 'hp:t');
        t.textContent = ln;
        run.appendChild(t);
        p.appendChild(run);
        root.appendChild(p);
        var bi = first.blocks.length;
        first.blocks.push({ type: 'p', el: p, text: ln });
        var div = h('div', 'dv-p', esc(ln));
        div.setAttribute('contenteditable', 'true');
        div.setAttribute('data-s', String(si));
        div.setAttribute('data-b', String(bi));
        view.body.appendChild(div);
        aiAdded.push({ p: p, div: div });
      });
      view.dirty = true;
      fitHwpxTables(view.body);
    };
    view.undoAiText = function () {
      aiAdded.reverse().forEach(function (item) {
        if (item.p.parentNode) item.p.parentNode.removeChild(item.p);
        if (item.div.parentNode) item.div.parentNode.removeChild(item.div);
      });
      aiAdded = [];
      view.dirty = true;
    };

    var html = '';
    sections.forEach(function (s, si) {
      if (sections.length > 1) html += '<div class="dv-sec">' + (si + 1) + '번째 구역</div>';
      s.blocks.forEach(function (b, bi) {
        if (b.type === 'p') {
          var st = [];
          if (b.style) {
            if (b.style.size) st.push('font-size:' + b.style.size + 'px');
            if (b.style.bold) st.push('font-weight:700');
            if (b.style.color && b.style.color !== 'none') st.push('color:' + b.style.color);
            if (b.style.align) {
              st.push('text-align:' + (b.style.align === 'CENTER' ? 'center'
                : b.style.align === 'RIGHT' ? 'right' : b.style.align === 'JUSTIFY' ? 'justify' : 'left'));
            }
          }
          var styleAttr = st.length ? ' style="' + st.join(';') + '"' : '';
          if (!b.text) {
            html += '<div class="dv-p dv-p-empty" contenteditable="true" data-s="' + si + '" data-b="' + bi + '"' +
              styleAttr + '><br></div>';
            return;
          }
          html += '<div class="dv-p" contenteditable="true" data-s="' + si + '" data-b="' + bi + '"' +
            styleAttr + '>' + esc(b.text) + '</div>';
        } else {
          html += hwpxTableHtml(b, si, bi);
        }
      });
    });
    view.body.innerHTML = html;
    fitHwpxTables(view.body);

    view.body.addEventListener('input', function (e) {
      var t = e.target.closest('[contenteditable]');
      if (!t) return;
      var si = Number(t.getAttribute('data-s'));
      var bi = Number(t.getAttribute('data-b'));
      var block = sections[si].blocks[bi];
      var text = t.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
      view.dirty = true;
      if (block.type === 'p') {
        block.text = text;
        setHwpxText(ensureHwpxText(block.el), text);
      } else {
        var key = t.getAttribute('data-cell');
        block.rows.forEach(function (row) {
          row.cells.forEach(function (cell) {
            if (cell.row + ':' + cell.col !== key) return;
            cell.text = text;
            hwpxWriteCell(cell, text);
          });
        });
      }
    });
    view.body.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) e.preventDefault();
    });

    view.onSave = function () {
      try {
        var ser = new XMLSerializer();
        var changed = {};
        sections.forEach(function (s) {
          var xml = ser.serializeToString(s.doc);
          if (!/^<\?xml/.test(xml)) xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' + xml;
          changed[s.name] = xml;
        });
        rebuildZip(zip, changed).then(function (blob) {
          download(blob, baseName(file.name) + '.hwpx');
          view.dirty = false;
          view.toast('한글(.hwpx)로 저장했습니다 — 원본 서식 그대로입니다');
        });
      } catch (err) {
        view.toast('저장하지 못했습니다: ' + (err && err.message), 4200);
      }
    };

    view.onEbook = function () {
      view.busy(true, '이북으로 만드는 중…');
      setTimeout(function () {
        try {
          var pages = [], outline = [];
          var aspect = hwpxAspect(sections);
          sections.forEach(function (s, si) {
            var made = renderHwpxPages(s.blocks, aspect, W_HWPX(aspect));
            made.forEach(function (pg, i) {
              outline.push({ title: (sections.length > 1 ? (si + 1) + '구역 ' : '') + (i + 1) + '쪽', page: pages.length });
              pages.push(pg);
            });
          });
          view.busy(false);
          view.onBook({
            title: baseName(file.name),
            subtitle: '한글 · ' + pages.length + '쪽',
            pages: pages, aspect: aspect, outline: outline, bookmarks: [],
            date: today(), contact: {}, source: { kind: 'hwpx', name: file.name },
            aiText: view.getText ? view.getText().slice(0, 20000) : ''
          });
        } catch (err) {
          view.busy(false);
          view.toast('이북으로 만들지 못했습니다: ' + (err && err.message), 4200);
        }
      }, 30);
    };
    return view;
  }

  /* 이북 쪽 크기: A4 비율에 맞춰 긴 변 1500 */
  function W_HWPX(aspect) {
    if (aspect >= 1) return { w: 1500, h: Math.round(1500 / aspect) };
    return { w: Math.round(1500 * aspect), h: 1500 };
  }

  function rebuildZip(zip, changed, mimeType) {
    var out = new global.JSZip();
    var names = Object.keys(zip.files);
    var tasks = [];
    names.forEach(function (name) {
      var f = zip.files[name];
      if (f.dir) { out.folder(name); return; }
      tasks.push(f.async('arraybuffer').then(function (data) {
        var opts = { binary: true, date: f.date };
        if (name === 'mimetype') return out.file(name, data, { binary: true, compression: 'STORE', date: f.date });
        if (changed[name] != null) {
          return out.file(name, changed[name], { date: f.date });
        }
        return out.file(name, data, opts);
      }));
    });
    return Promise.all(tasks).then(function () {
      return out.generateAsync({ type: 'blob', mimeType: mimeType || 'application/hwp+zip', compression: 'DEFLATE' });
    });
  }

  function renderHwpxPages(blocks, aspect, size) {
    var W = size.w, H = size.h;
    var M = Math.round(W * 0.09);
    var usableW = W - M * 2;
    var pages = [];
    var c = null, g = null, y = 0;
    var base = Math.max(14, Math.round(W / 60));
    var lh = Math.round(base * 1.55);
    /* A4 폭 794px(96dpi)을 쪽 폭에 맞춘 배율 — 글자·표를 원본 비율로 그린다 */
    var pgScale = W / 794;

    function newPage() {
      c = canvas(W, H);
      g = c.getContext('2d');
      g.fillStyle = '#14663c';
      g.fillRect(0, 0, W, Math.max(4, Math.round(H * 0.008)));
      y = M + base;
    }
    function push() {
      pages.push(c.toDataURL('image/jpeg', 0.9));
    }
    function ensure(need) {
      if (y + need > H - M) { push(); newPage(); }
    }
    newPage();
    blocks.forEach(function (b) {
      if (b.type === 'p') {
        var fz = b.style && b.style.size ? Math.max(11, Math.round(b.style.size * pgScale)) : base;
        var bold = b.style && b.style.bold;
        g.font = font(fz, bold ? 700 : 500);
        var lines = wrapLines(g, b.text || '', usableW);
        if (!b.text) lines = [''];
        var align = b.style && b.style.align === 'CENTER' ? 'center' : b.style && b.style.align === 'RIGHT' ? 'right' : 'left';
        var px = b.style && b.style.color && b.style.color !== 'none' ? b.style.color : '#1d2a23';
        lines.forEach(function (ln) {
          ensure(Math.round(fz * 1.55));
          g.fillStyle = px;
          g.font = font(fz, bold ? 700 : 500);
          g.textBaseline = 'alphabetic';
          if (align === 'center') { g.textAlign = 'center'; g.fillText(fitText(g, ln, usableW), M + usableW / 2, y + fz); }
          else if (align === 'right') { g.textAlign = 'right'; g.fillText(fitText(g, ln, usableW), M + usableW, y + fz); }
          else { g.textAlign = 'left'; g.fillText(fitText(g, ln, usableW), M, y + fz); }
          g.textAlign = 'left';
          y += Math.round(fz * 1.55);
        });
        y += Math.round(lh * 0.24);
      } else {
        var cols = Math.max(1, b.cols || 1);
        var rawW = [], sumW = 0;
        for (var q = 0; q < cols; q++) { var v = b.colW[q] || 0; rawW.push(v); sumW += v; }
        if (!sumW) { for (q = 0; q < cols; q++) rawW[q] = 1000; sumW = 1000 * cols; }
        var fit = Math.min(1, usableW / ((sumW / 75) * pgScale));
        var sc = pgScale * fit;
        var xs = [M];
        for (q = 0; q < cols; q++) xs.push(xs[q] + (rawW[q] / 75) * sc);
        var cellFont = Math.max(11, Math.round(base * 0.82));
        var rowHeights = b.rows.map(function (row) {
          var hp = row.h ? (row.h / 75) * sc : 0;
          return Math.max(cellFont * 1.6 + 10, hp);
        });
        var spanRows = {};
        b.rows.forEach(function (row, ri) {
          row.cells.forEach(function (cell) {
            if (cell.rowSpan > 1) spanRows[ri] = Math.max(spanRows[ri] || 0, cell.rowSpan);
          });
        });
        b.rows.forEach(function (row, ri) {
          var rh = rowHeights[ri] || cellFont * 1.9;
          /* 이 줄에서 시작하는 병합이 다음 쪽으로 잘리지 않게 함께 넘긴다 */
          var blockH = rh;
          for (var k3 = 1; k3 < (spanRows[ri] || 1) && ri + k3 < rowHeights.length; k3++) blockH += rowHeights[ri + k3];
          ensure(blockH);
          var rowY = y;
          row.cells.forEach(function (cell) {
            var c0 = Math.min(cell.col, cols - 1);
            var cs2 = Math.min(cell.colSpan || 1, cols - c0);
            var x0 = xs[c0], x1 = xs[c0 + cs2];
            var rs2 = Math.min(cell.rowSpan || 1, rowHeights.length - ri);
            var h2 = 0;
            for (var t = 0; t < rs2; t++) h2 += rowHeights[ri + t] || rh;
            if (cell.bg) {
              g.fillStyle = cell.bg;
              g.fillRect(x0, rowY, x1 - x0, h2);
            }
            g.strokeStyle = cell.border && cell.border.left ? cell.border.left.color : '#c8d5cd';
            g.lineWidth = 1;
            g.strokeRect(Math.round(x0) + .5, Math.round(rowY) + .5, x1 - x0, h2);
            if (!cell.text) return;
            var fz2 = cell.size ? Math.max(9, Math.round(cell.size * sc)) : cellFont;
            var pad = Math.max(3, Math.round(6 * sc));
            g.font = font(fz2, cell.bold ? 700 : 500);
            var isNum = cell.num;
            var lines2 = isNum ? [cell.text] : wrapLines(g, cell.text, x1 - x0 - pad * 2);
            if (isNum) {
              while (g.measureText(cell.text).width > x1 - x0 - pad * 2 && fz2 > 8) {
                fz2 -= 0.5;
                g.font = font(fz2, cell.bold ? 700 : 500);
              }
            }
            var lhx = Math.round(fz2 * 1.42);
            var startY = rowY + (h2 - lines2.length * lhx) / 2 + fz2;
            lines2.forEach(function (ln, li) {
              var tx = cell.align === 'RIGHT' ? x1 - pad : cell.align === 'CENTER' ? (x0 + x1) / 2 : x0 + pad;
              g.textAlign = cell.align === 'RIGHT' ? 'right' : cell.align === 'CENTER' ? 'center' : 'left';
              g.fillStyle = cell.color || '#22302a';
              g.font = font(fz2, cell.bold ? 700 : 500);
              g.fillText(fitText(g, ln, x1 - x0 - pad * 2), tx, startY + li * lhx);
            });
            g.textAlign = 'left';
          });
          y += rh;
        });
        y += Math.round(lh * 0.5);
      }
    });
    push();
    return pages;
  }

  /* ==========================================================================
     파워포인트 (.pptx)
     ========================================================================== */
  function relsMap(xml) {
    var map = {};
    if (!xml) return map;
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    var rels = doc.getElementsByTagName('Relationship');
    for (var i = 0; i < rels.length; i++) {
      map[rels[i].getAttribute('Id')] = rels[i].getAttribute('Target');
    }
    return map;
  }
  function resolvePath(baseDir, target) {
    if (!target) return '';
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = (baseDir + '/' + target).split('/');
    var out = [];
    parts.forEach(function (p) {
      if (p === '..') out.pop();
      else if (p !== '.' && p !== '') out.push(p);
    });
    return out.join('/');
  }

  function openPptx(file, buf) {
    return global.JSZip.loadAsync(buf).catch(function () {
      throw new Error('파워포인트 파일을 열지 못했습니다. 파일이 깨졌거나 .pptx 형식이 아닐 수 있어요.');
    }).then(function (zip) {
      return Promise.all([
        zip.file('ppt/presentation.xml').async('string'),
        zip.file('ppt/_rels/presentation.xml.rels').async('string').catch(function () { return ''; })
      ]).then(function (res) {
        var presDoc = new DOMParser().parseFromString(res[0], 'application/xml');
        var rels = relsMap(res[1]);
        var sz = presDoc.getElementsByTagNameNS(P, 'sldSz')[0];
        var cx = sz ? Number(sz.getAttribute('cx') || 12192000) : 12192000;
        var cy = sz ? Number(sz.getAttribute('cy') || 6858000) : 6858000;
        var ids = presDoc.getElementsByTagNameNS(P, 'sldId');
        var names = [];
        for (var i = 0; i < ids.length; i++) {
          var rid = ids[i].getAttributeNS(R, 'id') || ids[i].getAttribute('r:id');
          var target = rels[rid];
          if (target) names.push(resolvePath('ppt', target));
        }
        if (!names.length) {
          names = Object.keys(zip.files).filter(function (f) {
            return /^ppt\/slides\/slide\d+\.xml$/.test(f);
          }).sort(function (a, b) {
            return Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]);
          });
        }
        return Promise.all(names.map(function (n) {
          var relName = n.replace(/slides\//, 'slides/_rels/') + '.rels';
          return Promise.all([
            zip.file(n).async('string'),
            zip.file(relName).async('string').catch(function () { return ''; })
          ]);
        })).then(function (rows) {
          var slides = rows.map(function (r, i) {
            var doc = new DOMParser().parseFromString(r[0], 'application/xml');
            return { name: names[i], doc: doc, rels: relsMap(r[1]) };
          });
          return showPptx(file, zip, slides, cx, cy);
        });
      });
    });
  }

  function pptxShapes(slideDoc) {
    var shapes = [];
    var tree = slideDoc.getElementsByTagNameNS(P, 'spTree')[0];
    if (!tree) return shapes;
    var walk = function (node, depth) {
      for (var i = 0; i < node.children.length; i++) {
        var el = node.children[i];
        var ln = el.localName;
        if (ln === 'sp' || ln === 'pic' || ln === 'graphicFrame') shapes.push(el);
        else if (ln === 'grpSp') walk(el, depth + 1);
        else if (ln === 'spTree') walk(el, depth + 1);
      }
    };
    walk(tree, 0);
    return shapes;
  }

  function shapeBox(el) {
    var xfrm = el.getElementsByTagNameNS(A, 'xfrm')[0];
    if (!xfrm) {
      var spPr = el.getElementsByTagNameNS(P, 'spPr')[0];
      if (spPr) xfrm = spPr.getElementsByTagNameNS(A, 'xfrm')[0];
    }
    if (!xfrm) return null;
    var off = xfrm.getElementsByTagNameNS(A, 'off')[0];
    var ext = xfrm.getElementsByTagNameNS(A, 'ext')[0];
    if (!off || !ext) return null;
    return {
      x: Number(off.getAttribute('x') || 0), y: Number(off.getAttribute('y') || 0),
      cx: Number(ext.getAttribute('cx') || 0), cy: Number(ext.getAttribute('cy') || 0)
    };
  }

  function slideBgColor(doc) {
    var bg = doc.getElementsByTagNameNS(P, 'bg')[0];
    if (!bg) return null;
    return hexColor(bg);
  }

  function shapeTextEl(el) {
    var txBody = el.getElementsByTagNameNS(P, 'txBody')[0];
    return txBody || null;
  }

  function textInfo(el) {
    var txBody = shapeTextEl(el);
    if (!txBody) return null;
    var paras = txBody.getElementsByTagNameNS(A, 'p');
    var lines = [];
    var runs = [];
    for (var i = 0; i < paras.length; i++) {
      var pEl = paras[i];
      var t = '';
      var kids = pEl.children;
      for (var j = 0; j < kids.length; j++) {
        var k = kids[j];
        if (k.localName === 'r') {
          var tEl = k.getElementsByTagNameNS(A, 't')[0];
          if (tEl) { t += tEl.textContent; runs.push({ el: tEl, rPr: k.getElementsByTagNameNS(A, 'rPr')[0] }); }
        } else if (k.localName === 'br') t += '\n';
        else if (k.localName === 'fld') {
          var fEl = k.getElementsByTagNameNS(A, 't')[0];
          if (fEl) { t += fEl.textContent; runs.push({ el: fEl, rPr: k.getElementsByTagNameNS(A, 'rPr')[0] }); }
        }
      }
      lines.push({ el: pEl, text: t });
    }
    var full = lines.map(function (l) { return l.text; }).join('\n').replace(/\n$/, '');
    var firstRun = runs[0];
    var sz = 1800, bold = false, color = '#1a1a1a', align = 'l';
    if (firstRun && firstRun.rPr) {
      sz = Number(firstRun.rPr.getAttribute('sz') || 1800);
      bold = firstRun.rPr.getAttribute('b') === '1';
      color = hexColor(firstRun.rPr) || color;
    }
    var pPr = paras[0] ? paras[0].getElementsByTagNameNS(A, 'pPr')[0] : null;
    if (pPr) {
      var al = pPr.getAttribute('algn');
      if (al === 'ctr') align = 'center';
      else if (al === 'r') align = 'right';
    }
    return { text: full, lines: lines, runs: runs, sz: sz, bold: bold, color: color, align: align };
  }

  function setShapeText(info, text) {
    if (!info || !info.runs.length) return;
    var lines = String(text == null ? '' : text).split('\n');
    var li = 0;
    info.lines.forEach(function (ln, i) {
      var t = lines[i] != null ? lines[i] : (i === info.lines.length - 1 ? lines.slice(li).join(' ') : '');
      var owner = null;
      var kids = ln.el.children;
      for (var j = 0; j < kids.length; j++) {
        if (kids[j].localName === 'r') {
          var tEl = kids[j].getElementsByTagNameNS(A, 't')[0];
          if (tEl) {
            if (owner == null) { tEl.textContent = t; owner = tEl; }
            else tEl.textContent = '';
          }
        }
      }
      if (owner == null && ln.el.childNodes.length) {
        ln.text = t;
      }
    });
  }

  function slideImages(slide, zip) {
    var pics = slide.doc.getElementsByTagNameNS(P, 'pic');
    var out = [];
    var jobs = [];
    for (var i = 0; i < pics.length; i++) {
      var pic = pics[i];
      var blip = pic.getElementsByTagNameNS(A, 'blip')[0];
      if (!blip) continue;
      var embed = blip.getAttributeNS(R, 'embed') || blip.getAttribute('r:embed');
      var target = slide.rels[embed];
      if (!target) continue;
      var path = resolvePath('ppt/slides', target);
      var box = shapeBox(pic);
      var item = { box: box, src: '' };
      out.push(item);
      (function (item, path) {
        var f = zip.file(path);
        if (!f) return;
        jobs.push(f.async('base64').then(function (b64) {
          var ext = extOf(path);
          var mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : 'image/jpeg';
          item.src = 'data:' + mime + ';base64,' + b64;
        }).catch(function () {}));
      })(item, path);
    }
    return Promise.all(jobs).then(function () { return out; });
  }

  function loadImg(src) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }

  function renderSlide(slideCanvas, slide, images, textBoxes, cx, cy) {
    var g = slideCanvas.getContext('2d');
    var S = slideCanvas.width / cx;
    g.fillStyle = slideBgColor(slide.doc) || '#ffffff';
    g.fillRect(0, 0, slideCanvas.width, slideCanvas.height);

    images.forEach(function (item) {
      if (!item.img || !item.box) return;
      g.drawImage(item.img, item.box.x * S, item.box.y * S, item.box.cx * S, item.box.cy * S);
    });

    textBoxes.forEach(function (tb) {
      if (!tb.box) return;
      var box = tb.box;
      var pt = tb.sz / 100;
      var fp = Math.max(6, pt * 12700 * S);
      var pad = Math.round(fp * 0.25);
      g.save();
      g.beginPath();
      g.rect(box.x * S, box.y * S, box.cx * S, box.cy * S);
      g.clip();
      g.fillStyle = tb.color || '#1a1a1a';
      g.font = font(fp, tb.bold ? 700 : 400);
      g.textBaseline = 'top';
      var lines = [];
      tb.text.split('\n').forEach(function (para) {
        wrapLines(g, para, box.cx * S - pad).forEach(function (l) { lines.push(l); });
      });
      var lh = fp * 1.25;
      var maxLines = Math.max(1, Math.floor((box.cy * S - pad) / lh));
      lines.slice(0, maxLines).forEach(function (ln, i) {
        var x = box.x * S + pad;
        if (tb.align === 'center') { g.textAlign = 'center'; x = box.x * S + box.cx * S / 2; }
        else if (tb.align === 'right') { g.textAlign = 'right'; x = box.x * S + box.cx * S - pad; }
        else g.textAlign = 'left';
        g.fillText(ln, x, box.y * S + pad + i * lh);
      });
      g.restore();
    });
  }

  function showPptx(file, zip, slides, cx, cy) {
    var view = shell(file, { sub: '파워포인트 · 슬라이드 ' + slides.length + '장 · 글상자를 고칠 수 있어요' });
    var st = { slides: [], active: 0, cx: cx, cy: cy };
    view.state = st;
    view.busy(true, '슬라이드를 그리는 중…');

    Promise.all(slides.map(function (s) {
      return slideImages(s, zip).then(function (imgs) {
        return Promise.all(imgs.map(function (it) {
          return loadImg(it.src).then(function (im) { it.img = im; });
        })).then(function () {
          var boxes = [];
          pptxShapes(s.doc).forEach(function (el) {
            if (el.localName === 'sp') {
              var info = textInfo(el);
              if (info && info.text.trim()) {
                info.box = shapeBox(el);
                info.el = el;
                boxes.push(info);
              }
            }
          });
          return { slide: s, images: imgs, boxes: boxes };
        });
      });
    })).then(function (list) {
      st.slides = list;
      view.busy(false);
      view.tabs.hidden = false;
      view.tabs.innerHTML = slides.map(function (s, i) {
        return '<button class="dv-tab' + (i === 0 ? ' on' : '') + '" data-slide="' + i + '">' + (i + 1) + '</button>';
      }).join('');
      view.tabs.addEventListener('click', function (e) {
        var b = e.target.closest('[data-slide]');
        if (!b) return;
        st.active = Number(b.getAttribute('data-slide'));
        Array.prototype.forEach.call(view.tabs.children, function (c) { c.classList.toggle('on', c === b); });
        renderPane();
      });
      renderPane();
    }).catch(function (err) {
      view.busy(false);
      view.toast('슬라이드를 열지 못했습니다: ' + (err && err.message), 4200);
    });

    function paneW() {
      var w = view.body.clientWidth || 360;
      return Math.max(240, Math.min(w - 24, 900));
    }

    function renderPane() {
      var item = st.slides[st.active];
      var pw = paneW();
      var ph = Math.round(pw * (st.cy / st.cx));
      var cv = canvas(Math.round(pw * 2), Math.round(ph * 2));
      renderSlide(cv, item.slide, item.images, item.boxes, st.cx, st.cy);
      var html = '<div class="dv-slide"><img alt="' + (st.active + 1) + '번 슬라이드" src="' + cv.toDataURL('image/jpeg', 0.9) + '"></div>';
      html += '<div class="dv-note">' + (st.active + 1) + ' / ' + st.slides.length + ' 슬라이드 — 아래 글상자를 고치면 위 미리보기에 바로 반영됩니다.</div>';
      html += '<div class="dv-boxes">';
      item.boxes.forEach(function (b, i) {
        html += '<label class="dv-box"><span>글상자 ' + (i + 1) + '</span>' +
          '<textarea data-box="' + i + '" rows="' + Math.min(5, Math.max(2, b.text.split('\n').length + 1)) + '">' +
          esc(b.text) + '</textarea></label>';
      });
      if (!item.boxes.length) html += '<div class="dv-note">이 슬라이드에는 고칠 수 있는 글상자가 없습니다(그림만 있는 슬라이드).</div>';
      html += '</div>';
      view.body.innerHTML = html;

      view.body.querySelectorAll('textarea[data-box]').forEach(function (ta) {
        ta.addEventListener('input', function () {
          var i = Number(ta.getAttribute('data-box'));
          var b = item.boxes[i];
          b.text = ta.value;
          view.dirty = true;
          setShapeText(b, ta.value);
          var cv2 = canvas(Math.round(pw * 2), Math.round(ph * 2));
          renderSlide(cv2, item.slide, item.images, item.boxes, st.cx, st.cy);
          var img = view.body.querySelector('.dv-slide img');
          if (img) img.src = cv2.toDataURL('image/jpeg', 0.9);
        });
      });
    }

    view.onSave = function () {
      try {
        var ser = new XMLSerializer();
        var changed = {};
        st.slides.forEach(function (item) {
          var xml = ser.serializeToString(item.slide.doc);
          if (!/^<\?xml/.test(xml)) xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' + xml;
          changed[item.slide.name] = xml;
        });
        rebuildZip(zip, changed).then(function (blob) {
          download(new Blob([blob], { type: PPTX_MIME }), baseName(file.name) + '.pptx');
          view.dirty = false;
          view.toast('파워포인트(.pptx)로 저장했습니다');
        });
      } catch (err) {
        view.toast('저장하지 못했습니다: ' + (err && err.message), 4200);
      }
    };

    view.onEbook = function () {
      view.busy(true, '이북으로 만드는 중…');
      setTimeout(function () {
        try {
          var pages = [], outline = [];
          var aspect = st.cx / st.cy;
          var W = aspect >= 1 ? 1600 : Math.round(1600 * aspect);
          var H = Math.round(W / aspect);
          st.slides.forEach(function (item, i) {
            var cv = canvas(W, H);
            renderSlide(cv, item.slide, item.images, item.boxes, st.cx, st.cy);
            pages.push(cv.toDataURL('image/jpeg', 0.9));
            outline.push({ title: '슬라이드 ' + (i + 1), page: i });
          });
          view.busy(false);
          view.onBook({
            title: baseName(file.name),
            subtitle: '파워포인트 · ' + pages.length + '장',
            pages: pages, aspect: aspect, outline: outline, bookmarks: [],
            date: today(), contact: {}, source: { kind: 'pptx', name: file.name },
            aiText: (function () {
              try {
                return st.slides.map(function (it) {
                  return it.boxes.map(function (bb) { return bb.text; }).join('\n');
                }).join('\n').slice(0, 20000);
              } catch (e) { return ''; }
            })()
          });
        } catch (err) {
          view.busy(false);
          view.toast('이북으로 만들지 못했습니다: ' + (err && err.message), 4200);
        }
      }, 30);
    };
    return view;
  }

  function today() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ==========================================================================
     열기
     ========================================================================== */
  function open(file, opts) {
    opts = opts || {};
    var ext = extOf(file.name);
    var kind = /^(xlsx|xls|csv)$/.test(ext) ? 'xlsx'
      : ext === 'hwpx' ? 'hwpx'
      : ext === 'pptx' ? 'pptx' : '';
    if (!kind) {
      /* 워드·마크다운·전자책·옛 한글은 office.js 가 맡는다 */
      if (global.OfficeDocs && global.OfficeDocs.kinds().indexOf(ext) >= 0) {
        return global.OfficeDocs.open(file, opts).then(function (view) {
          if (view) view.onBook = opts.onBook || null;
          return view;
        });
      }
      return Promise.reject(new Error('엑셀·한글(hwpx·hwp)·워드(docx)·파워포인트(pptx)·마크다운(md)·전자책(epub) 파일만 열 수 있습니다'));
    }
    if (!global.JSZip) return Promise.reject(new Error('문서를 읽는 부품(JSZip)을 불러오지 못했습니다. 새로고침해 주세요.'));
    if (!file.size) return Promise.reject(new Error('파일이 비어 있습니다(0바이트). 다른 파일을 골라 주세요.'));
    if (kind === 'xlsx' && !global.XLSX) return Promise.reject(new Error('엑셀을 읽는 부품(SheetJS)을 불러오지 못했습니다. 새로고침해 주세요.'));

    if (file.size > 60 * 1024 * 1024) {
      return Promise.reject(new Error('파일이 너무 큽니다(' + Math.round(file.size / 1048576) + 'MB). 60MB 이하 문서를 열어 주세요.'));
    }

    return file.arrayBuffer().then(function (buf) {
      var p;
      if (kind === 'xlsx') {
        p = Promise.resolve().then(function () { return openSheet(file, buf); });
      } else if (kind === 'hwpx') p = openHwpx(file, buf);
      else p = openPptx(file, buf);
      return p.then(function (view) {
        if (!view) throw new Error('문서 화면을 만들지 못했습니다');
        view.kind = kind;
        view.onBook = opts.onBook || null;
        return view;
      });
    }).catch(function (err) {
      closeViewer();
      throw err;
    });
  }

  global.DocViewer = {
    open: open,
    close: closeViewer,
    kinds: { xlsx: '엑셀', hwpx: '한글', pptx: '파워포인트', docx: '워드', md: '마크다운', epub: '전자책', hwp: '한글' },
    /* office.js 가 같은 화면 틀과 그리기 도구를 쓰도록 열어 둔다 */
    ui: {
      shell: shell,
      close: closeViewer,
      h: h, esc: esc, extOf: extOf, baseName: baseName, download: download,
      canvas: canvas, font: font, fitText: fitText, wrapLines: wrapLines,
      today: today, rebuildZip: rebuildZip, askConfirm: askConfirm
    },
    /* 시험용 */
    _renderSheetPage: renderSheetPage,
    _parseHwpxSection: parseHwpxSection
  };
})(window);
