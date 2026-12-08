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

  function sheetToAoa(ws, XLSX) {
    /* 숫자는 숫자로, 날짜는 날짜로 그대로 둔다 — 저장할 때 엑셀 수식·합계가 깨지지 않게 */
    var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
    var rows = aoa.map(function (r) { return r.slice(); });
    while (rows.length && rows[rows.length - 1].every(isEmptyCell)) rows.pop();
    rows.forEach(function (r) {
      while (r.length && isEmptyCell(r[r.length - 1])) r.pop();
    });
    if (!rows.length) rows.push(['']);
    return rows;
  }

  function openSheet(file, buf) {
    var XLSX = global.XLSX;
    var wb = readWorkbook(file, buf);
    var isCsv = /\.csv$/i.test(file.name);
    var sheetNames = (wb && wb.SheetNames) || [];
    if (!sheetNames.length) throw new Error('이 엑셀 파일에는 읽을 수 있는 시트가 없습니다. 다른 파일인지 확인해 주세요.');
    var sheets = sheetNames.map(function (name) {
      var ws = wb.Sheets ? wb.Sheets[name] : null;
      var aoa;
      try { aoa = ws ? sheetToAoa(ws, XLSX) : [['']]; }
      catch (e) { aoa = [['']]; }   /* 깨진 시트 하나 때문에 문서 전체를 못 열지 않게 */
      return { name: name, aoa: aoa && aoa.length ? aoa : [['']], dirty: {}, structural: false };
    });
    if (!sheets.length) sheets = [{ name: 'Sheet1', aoa: [['']] }];

    var view = shell(file, {
      sub: (isCsv ? 'CSV' : '엑셀') + ' · 시트 ' + sheets.length + '장 · 셀을 눌러 고치세요 (저장은 값 중심으로 다시 씀)'
    });
    var st = { sheets: sheets, active: 0, wb: wb, isCsv: isCsv };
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

    function renderGrid() {
      var s = st.sheets[st.active];
      var rows = s.aoa;
      var cols = 0;
      rows.forEach(function (r) { if (r.length > cols) cols = r.length; });
      cols = Math.max(1, Math.min(cols, MAX_COLS));
      var showRows = rows.slice(0, MAX_ROWS);

      var html = '<div class="dv-gridwrap"><table class="dv-grid"><thead><tr><th class="cnr"></th>';
      for (var c = 0; c < cols; c++) html += '<th>' + colName(c) + '</th>';
      html += '</tr></thead><tbody>';
      showRows.forEach(function (r, ri) {
        html += '<tr><th class="rh">' + (ri + 1) + '</th>';
        for (var ci = 0; ci < cols; ci++) {
          var v = cellText(r[ci]);
          html += '<td contenteditable="true" data-r="' + ri + '" data-c="' + ci + '">' +
            (v === '' ? '<br>' : esc(v).replace(/\n/g, '<br>')) + '</td>';
        }
        html += '</tr>';
      });
      html += '</tbody></table></div>';
      if (rows.length > MAX_ROWS) {
        html += '<div class="dv-more">앞 ' + MAX_ROWS + '줄만 보여 줍니다 (전체 ' + rows.length + '줄). 저장할 때는 전체가 저장됩니다.</div>';
      }
      view.body.innerHTML = html;
      view.body.querySelector('[data-hint]');
      view.foot.querySelector('[data-hint]').textContent = rows.length + '줄 × ' + cols + '칸';

      var table = view.body.querySelector('.dv-grid');
      table.addEventListener('input', function (e) {
        var td = e.target.closest('td[data-r]');
        if (!td) return;
        var ri = Number(td.getAttribute('data-r'));
        var ci = Number(td.getAttribute('data-c'));
        var txt = td.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
        while (s.aoa[ri].length <= ci) s.aoa[ri].push('');
        /* 숫자만 적은 칸은 숫자로 저장해야 합계·수식이 살아 있습니다 */
        var val = /^-?\d+(\.\d+)?$/.test(txt) ? Number(txt) : txt;
        s.aoa[ri][ci] = val;
        s.dirty[ri + ':' + ci] = true;
        view.dirty = true;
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
          else { s.aoa.push([]); renderGrid(); }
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
        var wb2 = st.wb;
        wb2.SheetNames.forEach(function (name, i) {
          var s = st.sheets[i];
          if (!s) return;
          /* 고친 칸만 바꾸면 원래 서식·수식·그림이 그대로 살아 있습니다 */
          if (s.structural) {
            wb2.Sheets[name] = XLSX2.utils.aoa_to_sheet(s.aoa.length ? s.aoa : [['']]);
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
            var chunks = paginate(s.aoa, 22);
            chunks.forEach(function (rows, i) {
              outline.push({
                title: s.name + (chunks.length > 1 ? ' ' + (i + 1) + '/' + chunks.length : ''),
                page: pages.length
              });
              pages.push(renderSheetPage(rows, s.name, i + 1, chunks.length));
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

  var W_SHEET = 1100, H_SHEET = 1556;

  function colName(i) {
    var s = '';
    i = i + 0;
    do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
    return s;
  }

  function paginate(aoa, per) {
    var rows = aoa.filter(function (r) {
      return r.some(function (c) { return !isEmptyCell(c); });
    });
    if (!rows.length) return [[]];
    var out = [];
    for (var i = 0; i < rows.length; i += per) out.push(rows.slice(i, i + per));
    return out;
  }

  function renderSheetPage(rows, sheetName, pageNo, pageTotal) {
    /* 휴대폰에서도 글씨가 크게 보이도록 엑셀 쪽은 A4 세로(0.707)로 그립니다 */
    var W = W_SHEET, H = H_SHEET;
    var c = canvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#14663c';
    g.fillRect(0, 0, W, 10);
    g.fillStyle = '#16211c';
    g.font = font(28, 800);
    g.fillText(fitText(g, sheetName, W - 340), 48, 68);
    g.font = font(18, 500);
    g.fillStyle = '#7a8a80';
    g.textAlign = 'right';
    g.fillText('엑셀 · ' + (pageTotal > 1 ? pageNo + ' / ' + pageTotal + ' 쪽' : '1쪽'), W - 48, 66);
    g.textAlign = 'left';

    var cols = 1;
    rows.forEach(function (r) { cols = Math.max(cols, r.length); });
    var areaX = 48, areaY = 100, areaW = W - 96, areaH = H - areaY - 44;

    /* 칸 너비: 글자 길이에 따라 */
    g.font = font(19, 500);
    var want = [];
    for (var i = 0; i < cols; i++) {
      var mx = 46;
      rows.forEach(function (r) {
        var t = String(r[i] == null ? '' : r[i]);
        var w = g.measureText(t.length > 26 ? t.slice(0, 26) : t).width;
        if (w > mx) mx = w;
      });
      want.push(Math.min(mx + 26, areaW / Math.max(1, cols) * 1.6));
    }
    var sum = want.reduce(function (a, b) { return a + b; }, 0);
    var scale = sum > areaW ? areaW / sum : 1;
    var widths = want.map(function (w) { return w * scale; });
    if (sum < areaW && cols > 0) {
      var extra = (areaW - sum * scale) / cols;
      widths = widths.map(function (w) { return w + extra; });
    }

    var rowH = Math.min(84, Math.max(30, (areaH - 46) / (rows.length + 1)));
    var fontSize = Math.max(12, Math.min(22, rowH * 0.42));

    /* 머리줄 */
    var y = areaY;
    g.fillStyle = '#e8f4ec';
    g.fillRect(areaX, y, areaW, rowH);
    g.font = font(fontSize, 800);
    g.fillStyle = '#14663c';
    var x = areaX;
    for (var ci = 0; ci < cols; ci++) {
      var head = rows.length && rows[0][ci] != null && String(rows[0][ci]) !== '' ? String(rows[0][ci]) : colName(ci);
      g.fillText(fitText(g, head, widths[ci] - 14), x + 7, y + rowH / 2 + fontSize / 2 - 1);
      x += widths[ci];
    }
    y += rowH;

    /* 본문 */
    g.font = font(fontSize, 500);
    for (var r = 1; r < rows.length; r++) {
      if (y + rowH > areaY + areaH) break;
      if (r % 2 === 1) {
        g.fillStyle = '#f6f9f7';
        g.fillRect(areaX, y, areaW, rowH);
      }
      g.fillStyle = '#2c3a33';
      x = areaX;
      for (var cj = 0; cj < cols; cj++) {
        var v = String(rows[r][cj] == null ? '' : rows[r][cj]);
        if (v) g.fillText(fitText(g, v, widths[cj] - 14), x + 7, y + rowH / 2 + fontSize / 2 - 1);
        x += widths[cj];
      }
      y += rowH;
    }

    /* 줄 */
    g.strokeStyle = '#d8e2dc';
    g.lineWidth = 1;
    x = areaX;
    for (var k = 0; k <= cols; k++) {
      g.beginPath();
      g.moveTo(Math.round(x) + .5, areaY);
      g.lineTo(Math.round(x) + .5, y);
      g.stroke();
      if (k < cols) x += widths[k];
    }
    for (var yy = areaY; yy <= y + .5; yy += rowH) {
      g.beginPath();
      g.moveTo(areaX, Math.round(yy) + .5);
      g.lineTo(areaX + areaW, Math.round(yy) + .5);
      g.stroke();
    }
    if (rows.length > 1 && (areaY + areaH) < y) { /* 넘친 줄 안내 */ }
    return c.toDataURL('image/jpeg', 0.9);
  }

  /* ==========================================================================
     한글 (.hwpx)
     ========================================================================== */
  function parseHwpxSection(doc) {
    var root = doc.documentElement;
    var blocks = [];
    var kids = root.children;
    for (var i = 0; i < kids.length; i++) {
      var p = kids[i];
      if (p.localName !== 'p') continue;
      var tables = p.getElementsByTagNameNS(HP, 'tbl');
      if (tables.length) {
        /* 표 앞뒤의 글 (보통 없음) */
        for (var t = 0; t < tables.length; t++) blocks.push(tableBlock(tables[t]));
        continue;
      }
      blocks.push({ type: 'p', el: p, text: hwpxText(p) });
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

  function tableBlock(tbl) {
    var rows = [];
    var trs = tbl.getElementsByTagNameNS(HP, 'tr');
    for (var i = 0; i < trs.length; i++) {
      var cells = [];
      var tr = trs[i];
      for (var j = 0; j < tr.children.length; j++) {
        var tc = tr.children[j];
        if (tc.localName !== 'tc') continue;
        var span = tc.getElementsByTagNameNS(HP, 'cellSpan')[0];
        var addr = tc.getElementsByTagNameNS(HP, 'cellAddr')[0];
        cells.push({
          el: tc,
          t: firstTextOf(tc),
          text: hwpxText(tc),
          col: addr ? Number(addr.getAttribute('colAddr') || 0) : j,
          row: addr ? Number(addr.getAttribute('rowAddr') || 0) : i,
          colSpan: span ? Math.max(1, Number(span.getAttribute('colSpan') || 1)) : 1,
          rowSpan: span ? Math.max(1, Number(span.getAttribute('rowSpan') || 1)) : 1
        });
      }
      rows.push(cells);
    }
    return { type: 'table', el: tbl, rows: rows };
  }

  function setHwpxText(textEl, text) {
    if (!textEl) return;
    var holder = textEl.parentNode;
    var ts = holder.getElementsByTagNameNS(HP, 't');
    textEl.textContent = String(text == null ? '' : text).replace(/\n+/g, ' ');
    for (var i = 0; i < ts.length; i++) if (ts[i] !== textEl) ts[i].textContent = '';
  }

  function openHwpx(file, buf) {
    return global.JSZip.loadAsync(buf).catch(function () {
      throw new Error('한글 파일을 열지 못했습니다. 파일이 깨졌거나 .hwpx 형식이 아닐 수 있어요. (한글에서 다시 저장해 보세요)');
    }).then(function (zip) {
      var names = Object.keys(zip.files).filter(function (f) {
        return /^Contents\/section\d+\.xml$/i.test(f);
      }).sort();
      if (!names.length) throw new Error('한글 파일의 본문(Contents/section0.xml)을 찾지 못했습니다');
      return Promise.all(names.map(function (n) { return zip.file(n).async('string'); }))
        .then(function (xmls) {
          var sections = xmls.map(function (xml, i) {
            var doc = new DOMParser().parseFromString(xml, 'application/xml');
            var err = doc.getElementsByTagName('parsererror');
            if (err && err.length) throw new Error('한글 파일의 본문을 해석하지 못했습니다');
            return { name: names[i], doc: doc, blocks: parseHwpxSection(doc) };
          });
          return showHwpx(file, zip, sections);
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

  function showHwpx(file, zip, sections) {
    var paras = 0, tables = 0;
    sections.forEach(function (s) {
      s.blocks.forEach(function (b) { if (b.type === 'table') tables++; else paras++; });
    });
    var view = shell(file, { sub: '한글(HWPX) · 글 ' + paras + '문단 · 표 ' + tables + '개 · 글자를 눌러 고칠 수 있어요' });
    view.state = { sections: sections, zip: zip };
    view.getText = function () {
      var out = [];
      sections.forEach(function (s) {
        s.blocks.forEach(function (b) {
          if (b.type === 'p') { if (b.text) out.push(b.text); }
          else {
            b.rows.forEach(function (row) {
              out.push(row.map(function (c) { return c.text || ''; }).join(' | '));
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
          if (!b.text) { html += '<div class="dv-p dv-p-empty" contenteditable="true" data-s="' + si + '" data-b="' + bi + '"><br></div>'; return; }
          html += '<div class="dv-p" contenteditable="true" data-s="' + si + '" data-b="' + bi + '">' +
            esc(b.text) + '</div>';
        } else {
          html += '<table class="dv-ptable"><tbody>';
          b.rows.forEach(function (row) {
            html += '<tr>';
            row.forEach(function (cell) {
              html += '<td contenteditable="true" data-s="' + si + '" data-b="' + bi + '" data-cell="' + cell.row + ':' + cell.col + '"' +
                (cell.colSpan > 1 ? ' colspan="' + Math.min(cell.colSpan, 12) + '"' : '') +
                (cell.rowSpan > 1 ? ' rowspan="' + Math.min(cell.rowSpan, 30) + '"' : '') + '>' +
                esc(cell.text) + '</td>';
            });
            html += '</tr>';
          });
          html += '</tbody></table>';
        }
      });
    });
    view.body.innerHTML = html;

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
          row.forEach(function (cell) {
            if (cell.row + ':' + cell.col !== key) return;
            cell.text = text;
            cell.t = ensureHwpxCellText(cell.el);
            setHwpxText(cell.t, text);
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

  function rebuildZip(zip, changed) {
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
      return out.generateAsync({ type: 'blob', mimeType: 'application/hwp+zip', compression: 'DEFLATE' });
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
        g.font = font(base, 500);
        var lines = wrapLines(g, b.text || '', usableW);
        if (!b.text) lines = [''];
        lines.forEach(function (ln) {
          ensure(lh);
          g.fillStyle = '#1d2a23';
          g.font = font(base, 500);
          g.textBaseline = 'alphabetic';
          g.fillText(ln, M, y + base);
          y += lh;
        });
        y += Math.round(lh * 0.28);
      } else {
        var cols = 1;
        b.rows.forEach(function (r) { r.forEach(function (cel) { cols = Math.max(cols, cel.col + 1); }); });
        var colW = usableW / Math.max(1, cols);
        var cellFont = Math.max(11, Math.round(base * 0.86));
        b.rows.forEach(function (row) {
          var cellLines = row.map(function (cel) {
            g.font = font(cellFont, 500);
            return wrapLines(g, cel.text || '', colW - 14);
          });
          var maxLines = 1;
          cellLines.forEach(function (ls) { maxLines = Math.max(maxLines, ls.length); });
          var rh = maxLines * Math.round(cellFont * 1.45) + 12;
          ensure(rh);
          var x = M;
          row.forEach(function (cel, i) {
            var span = Math.min(cols - (cel.col || 0), Math.max(1, cel.colSpan || 1));
            var w = colW * span;
            g.strokeStyle = '#c8d5cd';
            g.lineWidth = 1;
            g.strokeRect(x + .5, y + .5, w, rh);
            g.fillStyle = '#22302a';
            g.font = font(cellFont, 500);
            cellLines[i].forEach(function (ln, li) {
              g.fillText(fitText(g, ln, w - 12), x + 6, y + 8 + cellFont + li * Math.round(cellFont * 1.45));
            });
            x += w;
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
