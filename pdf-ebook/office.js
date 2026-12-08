/* ==========================================================================
   PDF 디지털 이북 — 이음오피스형 문서 (office.js)

   · 📝 워드(.docx)      — 문단·제목·표 보기, 글자 편집, .docx 그대로 저장
   · 📄 마크다운(.md/.txt) — 쓰면서 바로 미리보기, .md/.html 저장
   · 📚 전자책(.epub)    — 장을 넘기며 읽기, 이북 변환
   · 🗂️ 옛 한글(.hwp)   — 글자(본문·표 글) 읽기, .txt 저장
   · 모두 ‘📖 이북으로’ → 책장 넘기는 이북(쪽 그림)

   모든 처리는 브라우저 안에서만 합니다(파일을 서버로 보내지 않음).
   필요한 부품: vendor/jszip.min.js, vendor/pako.min.js, doc.js 의 화면 틀
   ========================================================================== */
(function (global) {
  'use strict';

  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  function ui() { return global.DocViewer.ui; }
  function h(tag, cls, html) { return ui().h(tag, cls, html); }
  function esc(s) { return ui().esc(s); }

  function kinds() { return ['docx', 'doc', 'docm', 'md', 'markdown', 'txt', 'epub', 'hwp', 'hwpx']; }

  function todayStr() { return ui().today(); }

  /* ════════════════════════════════════════════════════════════════════
     공통: 글 묶음(블록) → 이북 쪽 그림
     ════════════════════════════════════════════════════════════════════ */
  var PB_W = 1100, PB_H = 1556;

  function renderBlocksPages(blocks, title) {
    var U = ui();
    var M = Math.round(PB_W * 0.075);
    var usableW = PB_W - M * 2;
    var pages = [], c = null, g = null, y = 0, pageNo = 0;
    var base = 26;

    function newPage() {
      c = U.canvas(PB_W, PB_H);
      g = c.getContext('2d');
      g.fillStyle = '#14663c';
      g.fillRect(0, 0, PB_W, 8);
      g.font = U.font(17, 600);
      g.fillStyle = '#93a89c';
      g.fillText(U.fitText(g, String(title || ''), usableW - 80), M, 44);
      pageNo++;
      g.textAlign = 'right';
      g.fillText(String(pageNo), PB_W - M, 44);
      g.textAlign = 'left';
      y = M + 26;
    }
    function push() {
      if (!c) return;
      pages.push(c.toDataURL('image/jpeg', 0.9));
      c.width = c.height = 1;
    }
    function ensure(need) {
      if (y + need > PB_H - M + 10) { push(); newPage(); }
    }

    /* 표를 현재 쪽에 그린다(쪽을 넘기면 새 쪽에서 이어 그린다) */
    function drawTable(rows) {
      if (!rows || !rows.length) return;
      var cols = 1;
      rows.forEach(function (r) { cols = Math.max(cols, r.length); });
      cols = Math.min(cols, 8);
      var colW = usableW / cols;
      var cellFont = 20;
      rows.forEach(function (r) {
        var cells = [];
        for (var i = 0; i < cols; i++) {
          g.font = U.font(cellFont, 400);
          cells.push(U.wrapLines(g, String(r[i] == null ? '' : r[i]), colW - 14));
        }
        var maxLines = 1;
        cells.forEach(function (ls) { maxLines = Math.max(maxLines, ls.length); });
        var rh = maxLines * Math.round(cellFont * 1.4) + 12;
        if (y + rh > PB_H - M + 10) { push(); newPage(); }
        var x = M;
        for (var ci = 0; ci < cols; ci++) {
          g.strokeStyle = '#c8d5cd';
          g.lineWidth = 1;
          g.strokeRect(x + .5, y + .5, colW, rh);
          g.fillStyle = '#22302a';
          g.font = U.font(cellFont, 400);
          cells[ci].forEach(function (ln, li) {
            g.fillText(U.fitText(g, ln, colW - 12), x + 6, y + 8 + cellFont + li * Math.round(cellFont * 1.4));
          });
          x += colW;
        }
        y += rh;
      });
    }

    newPage();
    blocks.forEach(function (b) {
      if (b.type === 'table') {
        drawTable(b.rows || []);
        y += 14;
        return;
      }
      var text = String(b.text == null ? '' : b.text);
      if (!text.trim()) { y += Math.round(base * 0.6); return; }
      var size = base, weight = 400, color = '#1d2a23', indent = 0, lh;
      if (b.type === 'h1') { size = 42; weight = 800; color = '#14663c'; y += 12; }
      else if (b.type === 'h2') { size = 34; weight = 800; color = '#1b4f34'; y += 10; }
      else if (b.type === 'h3') { size = 29; weight = 700; color = '#23402f'; y += 8; }
      else if (b.type === 'quote') { size = 24; color = '#4b5f55'; indent = 22; }
      else if (b.type === 'code') { size = 21; color = '#2c3a33'; indent = 14; }
      else if (b.type === 'li') { size = 25; indent = 18; }
      else if (b.type === 'small') { size = 21; color = '#5b6b62'; }
      lh = Math.round(size * (b.type === 'code' ? 1.5 : 1.62));
      g.font = U.font(size, weight);
      var lines = U.wrapLines(g, (b.type === 'li' ? '· ' : '') + text, usableW - indent);
      lines.forEach(function (ln) {
        ensure(lh);
        g.fillStyle = color;
        g.font = U.font(size, weight);
        g.fillText(ln, M + indent, y + size);
        y += lh;
      });
      y += Math.round(lh * (b.type === 'h1' || b.type === 'h2' ? 0.35 : 0.22));
    });
    push();
    return pages;
  }

  function bookFromBlocks(file, blocks, sub, kind) {
    var pages = renderBlocksPages(blocks, file.name.replace(/\.[a-z0-9]+$/i, ''));
    return {
      title: ui().baseName(file.name),
      subtitle: sub + ' · ' + pages.length + '쪽',
      pages: pages,
      aspect: PB_W / PB_H,
      outline: [],
      bookmarks: [],
      date: todayStr(),
      contact: {},
      source: { kind: kind, name: file.name },
      aiText: blocks.map(function (b) {
        if (b.type === 'table') return (b.rows || []).map(function (r) { return r.join(' | '); }).join('\n');
        return String(b.text == null ? '' : b.text);
      }).join('\n').slice(0, 20000)
    };
  }

  function makeEbook(view, file, kind, sub, getBlocks) {
    view.onEbook = function () {
      view.busy(true, '이북으로 만드는 중…');
      setTimeout(function () {
        try {
          var blocks = getBlocks();
          if (!blocks || !blocks.length) throw new Error('이북으로 만들 글이 없습니다');
          var book = bookFromBlocks(file, blocks, sub, kind);
          view.busy(false);
          if (view.onBook) view.onBook(book);
          else view.toast('이북을 열 화면이 없습니다');
        } catch (err) {
          view.busy(false);
          view.toast('이북으로 만들지 못했습니다: ' + (err && err.message ? err.message : '알 수 없는 오류'), 4200);
        }
      }, 30);
    };
  }

  /* ════════════════════════════════════════════════════════════════════
     워드 (.docx)
     ════════════════════════════════════════════════════════════════════ */
  function docxText(pEl) {
    var out = [];
    var ts = pEl.getElementsByTagNameNS(W_NS, 't');
    for (var i = 0; i < ts.length; i++) out.push(ts[i].textContent || '');
    var tabs = pEl.getElementsByTagNameNS(W_NS, 'tab');
    if (!out.length && tabs.length) return '\t';
    return out.join('');
  }

  function docxStyle(pEl) {
    var pPr = pEl.getElementsByTagNameNS(W_NS, 'pPr')[0];
    if (!pPr) return '';
    var st = pPr.getElementsByTagNameNS(W_NS, 'pStyle')[0];
    if (!st) return '';
    return String(st.getAttributeNS(W_NS, 'val') || st.getAttribute('w:val') || '');
  }

  function headingLevel(style) {
    if (!style) return 0;
    var s = String(style).toLowerCase();
    if (s === 'title') return 1;
    var m = /^heading(\d)$/.exec(s);
    if (m) return Math.min(3, Number(m[1]));
    return 0;
  }

  function parseDocxBody(body, doc) {
    var blocks = [];
    var kids = body.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el.localName === 'p') {
        blocks.push({ type: 'p', el: el, text: docxText(el), style: docxStyle(el) });
      } else if (el.localName === 'tbl') {
        blocks.push({ type: 'table', el: el, rows: docxTable(el) });
      } else if (el.localName === 'sdt') {
        var inner = el.getElementsByTagNameNS(W_NS, 'p');
        for (var k = 0; k < inner.length; k++) {
          var p = inner[k];
          var inTable = false;
          var up = p.parentNode;
          while (up && up !== el) {
            if (up.localName === 'tbl') { inTable = true; break; }
            up = up.parentNode;
          }
          if (inTable) continue;
          blocks.push({ type: 'p', el: p, text: docxText(p), style: docxStyle(p) });
        }
      }
    }
    return blocks;
  }

  function docxTable(tbl) {
    var rows = [];
    var trs = tbl.getElementsByTagNameNS(W_NS, 'tr');
    for (var i = 0; i < trs.length; i++) {
      var cells = [];
      var tcs = trs[i].children;
      for (var j = 0; j < tcs.length; j++) {
        var tc = tcs[j];
        if (tc.localName !== 'tc') continue;
        var ps = tc.getElementsByTagNameNS(W_NS, 'p');
        var texts = [];
        for (var k = 0; k < ps.length; k++) texts.push(docxText(ps[k]));
        cells.push({ el: tc, p: ps[0] || null, text: texts.join('\n').trim() });
      }
      rows.push(cells);
    }
    return rows;
  }

  /* 문단의 첫 w:t 에 글을 넣고 나머지는 비운다(원본 서식 유지) */
  function setDocxText(pEl, text) {
    var doc = pEl.ownerDocument;
    var ts = pEl.getElementsByTagNameNS(W_NS, 't');
    var lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    if (!ts.length) {
      if (!lines[0]) return;
      var r = doc.createElementNS(W_NS, 'w:r');
      var t = doc.createElementNS(W_NS, 'w:t');
      t.setAttribute('xml:space', 'preserve');
      t.textContent = lines.join(' ');
      r.appendChild(t);
      pEl.appendChild(r);
      ts = pEl.getElementsByTagNameNS(W_NS, 't');
      if (!ts.length) return;
    }
    ts[0].setAttribute('xml:space', 'preserve');
    ts[0].textContent = lines.join(' ');
    for (var i = 1; i < ts.length; i++) ts[i].textContent = '';
  }

  function docxBlockEl(block, si, bi) {
    if (block.type === 'table') {
      var html = '<table class="dv-ptable"><tbody>';
      block.rows.forEach(function (row, ri) {
        html += '<tr>';
        row.forEach(function (cell, ci) {
          html += '<td contenteditable="true" data-s="' + si + '" data-b="' + bi + '" data-r="' + ri + '" data-c="' + ci + '">' +
            esc(cell.text).replace(/\n/g, '<br>') + '</td>';
        });
        html += '</tr>';
      });
      return html + '</tbody></table>';
    }
    var lv = headingLevel(block.style);
    var cls = lv ? 'dv-p dv-h' + lv : 'dv-p';
    if (!block.text) {
      return '<div class="' + cls + ' dv-p-empty" contenteditable="true" data-s="' + si + '" data-b="' + bi + '"><br></div>';
    }
    return '<div class="' + cls + '" contenteditable="true" data-s="' + si + '" data-b="' + bi + '">' +
      esc(block.text) + '</div>';
  }

  function openDocx(file, buf) {
    var U = ui();
    var ext = U.extOf(file.name);
    if (ext === 'doc' || ext === 'docm') {
      return Promise.reject(new Error('옛 워드(.doc) 파일은 열 수 없습니다. 워드에서 ‘다른 이름으로 저장 → .docx’로 저장한 뒤 열어 주세요.'));
    }
    if (!global.JSZip) return Promise.reject(new Error('문서를 읽는 부품(JSZip)을 불러오지 못했습니다. 새로고침해 주세요.'));
    if (file.size > 60 * 1024 * 1024) {
      return Promise.reject(new Error('파일이 너무 큽니다(' + Math.round(file.size / 1048576) + 'MB). 60MB 이하 문서를 열어 주세요.'));
    }
    return global.JSZip.loadAsync(buf).catch(function () {
      throw new Error('워드 파일을 열지 못했습니다. 파일이 깨졌거나 .docx 형식이 아닐 수 있어요. (워드에서 다시 저장해 보세요)');
    }).then(function (zip) {
      var f = zip.file('word/document.xml');
      if (!f) throw new Error('워드 본문(word/document.xml)을 찾지 못했습니다. .docx 파일인지 확인해 주세요.');
      return f.async('string').then(function (xml) {
        var doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) {
          throw new Error('워드 파일의 본문을 해석하지 못했습니다(파일이 깨졌을 수 있어요).');
        }
        var body = doc.getElementsByTagNameNS(W_NS, 'body')[0] || doc.documentElement;
        var blocks = parseDocxBody(body, doc);
        return showDocx(file, zip, doc, blocks);
      });
    });
  }

  function showDocx(file, zip, doc, blocks) {
    var U = ui();
    var paras = 0, tables = 0, chars = 0;
    blocks.forEach(function (b) {
      if (b.type === 'table') {
        tables++;
        b.rows.forEach(function (r) { r.forEach(function (c) { chars += c.text.length; }); });
      } else { paras++; chars += b.text.length; }
    });
    var view = U.shell(file, { sub: '워드(DOCX) · 문단 ' + paras + ' · 표 ' + tables + ' · 글자 ' + chars.toLocaleString() + ' · 글자를 눌러 고치세요' });
    view.state = { doc: doc, zip: zip, blocks: blocks };

    view.body.innerHTML = blocks.map(function (b, i) { return docxBlockEl(b, 0, i); }).join('');

    view.body.addEventListener('input', function (e) {
      var t = e.target.closest('[contenteditable]');
      if (!t) return;
      var bi = Number(t.getAttribute('data-b'));
      var block = blocks[bi];
      if (!block) return;
      var text = t.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
      view.dirty = true;
      if (block.type === 'table') {
        var ri = Number(t.getAttribute('data-r'));
        var ci = Number(t.getAttribute('data-c'));
        var cell = block.rows[ri] && block.rows[ri][ci];
        if (cell) {
          cell.text = text;
          if (cell.p) setDocxText(cell.p, text);
        }
      } else {
        block.text = text;
        setDocxText(block.el, text);
      }
    });
    view.body.addEventListener('keydown', function (e) {
      /* 원본 문단 구조를 지키려고 Enter 로 문단을 쪼개지 않는다(Shift+Enter 로 줄바꿈) */
      if (e.key === 'Enter' && !e.shiftKey) e.preventDefault();
    });

    view.getText = function () {
      var out = [];
      blocks.forEach(function (b) {
        if (b.type === 'table') b.rows.forEach(function (r) { out.push(r.map(function (c) { return c.text; }).join(' | ')); });
        else if (b.text.trim()) out.push(b.text);
      });
      return out.join('\n');
    };

    var aiAdded = [];
    view.applyAiText = function (text) {
      var body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
      if (!body) return;
      String(text == null ? '' : text).split(/\n/).forEach(function (ln) {
        if (!ln.trim()) return;
        var p = doc.createElementNS(W_NS, 'w:p');
        var r = doc.createElementNS(W_NS, 'w:r');
        var t = doc.createElementNS(W_NS, 'w:t');
        t.setAttribute('xml:space', 'preserve');
        t.textContent = ln;
        r.appendChild(t);
        p.appendChild(r);
        body.appendChild(p);
        var bi = blocks.length;
        blocks.push({ type: 'p', el: p, text: ln, style: '' });
        var el = h('div', 'dv-p', esc(ln));
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('data-s', '0');
        el.setAttribute('data-b', String(bi));
        view.body.appendChild(el);
        aiAdded.push({ p: p, el: el });
      });
      view.dirty = true;
    };
    view.undoAiText = function () {
      aiAdded.reverse().forEach(function (it) {
        if (it.p.parentNode) it.p.parentNode.removeChild(it.p);
        if (it.el.parentNode) it.el.parentNode.removeChild(it.el);
      });
      aiAdded = [];
      view.dirty = true;
    };

    view.onSave = function () {
      try {
        var xml = new XMLSerializer().serializeToString(doc);
        if (!/^<\?xml/.test(xml)) xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + xml;
        U.rebuildZip(zip, { 'word/document.xml': xml }).then(function (blob) {
          U.download(new Blob([blob], { type: DOCX_MIME }), U.baseName(file.name) + '.docx');
          view.dirty = false;
          view.toast('워드(.docx)로 저장했습니다 — 원본 서식 그대로입니다');
        }).catch(function (err) {
          view.toast('저장하지 못했습니다: ' + (err && err.message ? err.message : ''), 4000);
        });
      } catch (err) {
        view.toast('저장하지 못했습니다: ' + (err && err.message ? err.message : ''), 4200);
      }
    };

    makeEbook(view, file, 'docx', '워드', function () {
      return blocks.map(function (b) {
        if (b.type === 'table') {
          return { type: 'table', rows: b.rows.map(function (r) { return r.map(function (c) { return c.text; }); }) };
        }
        var lv = headingLevel(b.style);
        return { type: lv ? 'h' + lv : 'p', text: b.text };
      });
    });

    return view;
  }

  /* ════════════════════════════════════════════════════════════════════
     마크다운 (.md / .txt)
     ════════════════════════════════════════════════════════════════════ */
  function decodeText(buf) {
    var u8 = new Uint8Array(buf);
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) u8 = u8.subarray(3);
    var text = '';
    try { text = new TextDecoder('utf-8', { fatal: false }).decode(u8); } catch (e) { text = ''; }
    /* 한글 옛 문서(.txt)는 EUC-KR 인 경우가 많다 — 깨진 글자가 많으면 다시 읽는다 */
    var bad = (text.match(/\uFFFD/g) || []).length;
    if (bad > 0 && bad > text.length * 0.01) {
      try {
        var alt = new TextDecoder('euc-kr').decode(u8);
        if ((alt.match(/\uFFFD/g) || []).length < bad) text = alt;
      } catch (e) {}
    }
    return text.replace(/\r\n?/g, '\n');
  }

  function inlineMd(s) {
    var out = esc(s);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, t, u) {
      if (!/^(https?:|mailto:|#)/i.test(u)) return t;
      return '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>';
    });
    return out;
  }

  function mdToBlocks(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var blocks = [];
    var i = 0;
    var para = [];
    function flush() {
      if (!para.length) return;
      blocks.push({ type: 'p', text: para.join(' ') });
      para = [];
    }
    while (i < lines.length) {
      var ln = lines[i];
      var t = ln.trim();
      if (/^```/.test(t)) {
        flush();
        var code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) { code.push(lines[i]); i++; }
        i++;
        blocks.push({ type: 'code', text: code.join('\n') });
        continue;
      }
      if (!t) { flush(); i++; continue; }
      var hm = /^(#{1,6})\s+(.*)$/.exec(t);
      if (hm) {
        flush();
        blocks.push({ type: 'h' + Math.min(3, hm[1].length), text: hm[2].trim() });
        i++; continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); blocks.push({ type: 'hr', text: '' }); i++; continue; }
      if (/^>\s?/.test(t)) {
        flush();
        var q = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
        blocks.push({ type: 'quote', text: q.join(' ') });
        continue;
      }
      if (/^([-*+]|\d+[.)])\s+/.test(t)) {
        flush();
        while (i < lines.length && /^([-*+]|\d+[.)])\s+/.test(lines[i].trim())) {
          var item = lines[i].trim().replace(/^([-*+]|\d+[.)])\s+/, '');
          blocks.push({ type: 'li', text: item });
          i++;
        }
        continue;
      }
      if (/^\|.*\|$/.test(t) && i + 1 < lines.length && /^\|?[\s:-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
        flush();
        var rows = [];
        rows.push(t.replace(/^\||\|$/g, '').split('|').map(function (s) { return s.trim(); }));
        i += 2;
        while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) {
          rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map(function (s) { return s.trim(); }));
          i++;
        }
        blocks.push({ type: 'table', rows: rows });
        continue;
      }
      para.push(t);
      i++;
    }
    flush();
    return blocks;
  }

  function blocksToHtml(blocks) {
    var html = '';
    var listOpen = false;
    function closeList() { if (listOpen) { html += '</ul>'; listOpen = false; } }
    blocks.forEach(function (b) {
      if (b.type !== 'li') closeList();
      if (b.type === 'h1') html += '<h1>' + inlineMd(b.text) + '</h1>';
      else if (b.type === 'h2') html += '<h2>' + inlineMd(b.text) + '</h2>';
      else if (b.type === 'h3') html += '<h3>' + inlineMd(b.text) + '</h3>';
      else if (b.type === 'quote') html += '<blockquote>' + inlineMd(b.text) + '</blockquote>';
      else if (b.type === 'code') html += '<pre><code>' + esc(b.text) + '</code></pre>';
      else if (b.type === 'hr') html += '<hr>';
      else if (b.type === 'li') {
        if (!listOpen) { html += '<ul>'; listOpen = true; }
        html += '<li>' + inlineMd(b.text) + '</li>';
      } else if (b.type === 'table') {
        var rows = b.rows || [];
        html += '<table>';
        rows.forEach(function (r, idx) {
          html += '<tr>' + r.map(function (c) {
            return idx === 0 ? '<th>' + inlineMd(c) + '</th>' : '<td>' + inlineMd(c) + '</td>';
          }).join('') + '</tr>';
        });
        html += '</table>';
      } else html += '<p>' + inlineMd(b.text) + '</p>';
    });
    closeList();
    return html || '<p style="color:#6c7d74">아직 쓴 글이 없습니다. 왼쪽에 적으면 여기에 바로 보입니다.</p>';
  }

  function openMd(file, buf, initialText) {
    var U = ui();
    var text;
    if (typeof initialText === 'string') text = initialText;
    else {
      try { text = decodeText(buf); }
      catch (e) { throw new Error('텍스트 파일을 읽지 못했습니다. UTF-8 파일인지 확인해 주세요.'); }
    }
    if (text.length > 3 * 1024 * 1024) {
      throw new Error('글이 너무 깁니다(약 ' + Math.round(text.length / 1024) + 'KB). 3MB 이하 파일을 열어 주세요.');
    }
    var isTxt = /\.txt$/i.test(file.name);

    var view = U.shell(file, { sub: (isTxt ? '텍스트' : '마크다운') + ' · ' + text.length.toLocaleString() + '자 · 왼쪽에서 쓰면 오른쪽에 바로 보여요' });
    view.body.innerHTML =
      '<div class="md-wrap">' +
        '<div class="md-pane"><div class="lb">✍️ 쓰기</div>' +
          '<textarea class="md-edit" spellcheck="false" aria-label="마크다운 편집"></textarea></div>' +
        '<div class="md-pane"><div class="lb">👀 미리보기</div>' +
          '<div class="md-view"></div></div>' +
      '</div>';
    var area = view.body.querySelector('.md-edit');
    var preview = view.body.querySelector('.md-view');
    area.value = text;

    var timer = 0;
    function renderPreview() {
      preview.innerHTML = blocksToHtml(mdToBlocks(area.value));
    }
    area.addEventListener('input', function () {
      view.dirty = true;
      clearTimeout(timer);
      timer = setTimeout(renderPreview, 160);
      var span = view.el.querySelector('.dv-title span');
      if (span) span.textContent = (isTxt ? '텍스트' : '마크다운') + ' · ' + area.value.length.toLocaleString() + '자 · 왼쪽에서 쓰면 오른쪽에 바로 보여요';
    });
    renderPreview();

    view.foot.hidden = false;
    view.foot.innerHTML =
      '<button class="dv-mini" data-m="html">🌐 .html 저장</button>' +
      '<button class="dv-mini" data-m="txt">📄 .txt 저장</button>' +
      '<button class="dv-mini" data-m="sample">📋 예시 넣기</button>' +
      '<span class="dv-hint"># 제목 · **굵게** · - 목록 · | 표 |</span>';
    view.foot.addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      var m = b.getAttribute('data-m');
      if (m === 'html') {
        var html = '<!doctype html>\n<html lang="ko"><head><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width, initial-scale=1">' +
          '<title>' + esc(U.baseName(file.name)) + '</title>' +
          '<style>body{max-width:760px;margin:0 auto;padding:24px 16px 60px;font:15px/1.8 -apple-system,"Malgun Gothic","Noto Sans KR",sans-serif;color:#22302a}' +
          'h1,h2,h3{color:#14663c;line-height:1.4}code{background:#eef3ef;padding:1px 5px;border-radius:5px}' +
          'pre{background:#eef3ef;padding:12px;border-radius:10px;overflow-x:auto}blockquote{border-left:3px solid #9ccdb3;margin:8px 0;padding:6px 12px;color:#4b5f55;background:#f3f8f4}' +
          'table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8e2dc;padding:6px 8px;text-align:left}th{background:#e8f4ec}img{max-width:100%}</style>' +
          '</head><body>' + blocksToHtml(mdToBlocks(area.value)) + '</body></html>';
        U.download(new Blob([html], { type: 'text/html;charset=utf-8' }), U.baseName(file.name) + '.html');
        view.toast('HTML 파일로 저장했습니다');
        return;
      }
      if (m === 'txt') {
        U.download(new Blob([area.value], { type: 'text/plain;charset=utf-8' }), U.baseName(file.name) + '.txt');
        view.toast('텍스트(.txt)로 저장했습니다');
        return;
      }
      if (m === 'sample') {
        area.value += (area.value ? '\n\n' : '') +
          '# 제목\n\n첫 문단입니다. **굵게**와 *기울임*, `코드`를 쓸 수 있습니다.\n\n## 할 일\n- 첫째\n- 둘째\n\n> 인용문은 이렇게 적습니다.\n\n| 항목 | 수량 |\n|---|---|\n| 멸치 | 10 |\n';
        renderPreview();
        view.dirty = true;
      }
    });

    view.getText = function () { return area.value; };
    view.applyAiText = function (t) {
      area.value = String(t == null ? '' : t);
      renderPreview();
      view.dirty = true;
      area.scrollTop = 0;
    };

    view.onSave = function () {
      U.download(new Blob([area.value], { type: 'text/markdown;charset=utf-8' }),
        U.baseName(file.name) + (isTxt ? '.txt' : '.md'));
      view.dirty = false;
      view.toast((isTxt ? '.txt' : '.md') + '로 저장했습니다');
    };

    makeEbook(view, file, 'md', isTxt ? '텍스트' : '마크다운', function () {
      return mdToBlocks(area.value).filter(function (b) { return b.type !== 'hr'; });
    });

    return view;
  }

  function newMarkdown() {
    var file = new File([''], '새 문서.md', { type: 'text/markdown' });
    return openMd(file, null, '');
  }

  /* ════════════════════════════════════════════════════════════════════
     전자책 (.epub)
     ════════════════════════════════════════════════════════════════════ */
  var EPUB_OK = { p: 1, div: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1, br: 1, hr: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, span: 1, small: 1, sub: 1, sup: 1, blockquote: 1, code: 1, pre: 1, table: 1, thead: 1, tbody: 1, tr: 1, td: 1, th: 1, img: 1, a: 1, figure: 1, figcaption: 1, section: 1, article: 1, header: 1, footer: 1, nav: 1, dl: 1, dt: 1, dd: 1 };

  function sanitizeNode(node, out, basePath, zip, imageJobs) {
    var kids = node.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var n = kids[i];
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      var tag = (n.localName || n.nodeName || '').toLowerCase();
      if (!EPUB_OK[tag]) continue;      /* script·style·iframe 등은 통째로 버린다 */
      if (tag === 'img') {
        var src = n.getAttribute('src') || '';
        if (!src) continue;
        if (/^data:/i.test(src)) {
          var im0 = document.createElement('img');
          im0.setAttribute('src', src);
          out.appendChild(im0);
          continue;
        }
        var path = resolveZipPath(basePath, src);
        var f = zip.file(path) || zip.file(decodeURIComponent(path));
        if (!f) continue;
        var holder = document.createElement('img');
        holder.setAttribute('alt', n.getAttribute('alt') || '');
        out.appendChild(holder);
        (function (holder, f, path) {
          imageJobs.push(f.async('base64').then(function (b64) {
            var ext = (/\.[a-z0-9]+$/i.exec(path) || [''])[0].toLowerCase();
            var mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' :
              ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
            holder.setAttribute('src', 'data:' + mime + ';base64,' + b64);
          }).catch(function () { if (holder.parentNode) holder.parentNode.removeChild(holder); }));
        })(holder, f, path);
        continue;
      }
      var el = document.createElement(tag);
      if (tag === 'a') {
        var href = n.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) {
          el.setAttribute('href', href);
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener');
        }
      }
      sanitizeNode(n, el, basePath, zip, imageJobs);
      out.appendChild(el);
    }
  }

  function resolveZipPath(baseDir, target) {
    var t = String(target || '').split('#')[0].split('?')[0];
    if (!t) return '';
    var parts;
    if (t.charAt(0) === '/') parts = t.slice(1).split('/');
    else parts = (baseDir + '/' + t).split('/');
    var out = [];
    parts.forEach(function (p) {
      if (p === '..') out.pop();
      else if (p !== '.' && p !== '') out.push(p);
    });
    return out.join('/');
  }

  function parseEpubOpf(zip, opfPath) {
    return zip.file(opfPath).async('string').then(function (opfXml) {
      var doc = new DOMParser().parseFromString(opfXml, 'application/xml');
      var title = '';
      var tEl = doc.getElementsByTagName('dc:title')[0] ||
        doc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0];
      if (tEl) title = tEl.textContent.trim();
      var baseDir = opfPath.indexOf('/') >= 0 ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
      var manifest = {};
      var items = doc.getElementsByTagName('item');
      for (var i = 0; i < items.length; i++) {
        var id = items[i].getAttribute('id');
        var href = items[i].getAttribute('href');
        if (id && href) manifest[id] = { href: href, type: items[i].getAttribute('media-type') || '' };
      }
      var spine = [];
      var refs = doc.getElementsByTagName('itemref');
      for (var j = 0; j < refs.length; j++) {
        var rid = refs[j].getAttribute('idref');
        if (manifest[rid] && /x?html|xml/.test(manifest[rid].type || 'xhtml')) {
          spine.push({ path: resolveZipPath(baseDir, manifest[rid].href), id: rid });
        }
      }
      if (!spine.length) {
        spine = Object.keys(zip.files).filter(function (f) { return /\.x?html?$/i.test(f); })
          .sort().map(function (p) { return { path: p, id: p }; });
      }
      return { title: title, spine: spine };
    });
  }

  function openEpub(file, buf) {
    var U = ui();
    if (!global.JSZip) return Promise.reject(new Error('전자책을 읽는 부품(JSZip)을 불러오지 못했습니다. 새로고침해 주세요.'));
    if (file.size > 80 * 1024 * 1024) return Promise.reject(new Error('전자책이 너무 큽니다(' + Math.round(file.size / 1048576) + 'MB). 80MB 이하 파일을 열어 주세요.'));
    return global.JSZip.loadAsync(buf).catch(function () {
      throw new Error('전자책(EPUB) 파일을 열지 못했습니다. 파일이 깨졌거나 EPUB 형식이 아닐 수 있어요.');
    }).then(function (zip) {
      var cont = zip.file('META-INF/container.xml');
      var opfPathP = cont ? cont.async('string').then(function (x) {
        var d = new DOMParser().parseFromString(x, 'application/xml');
        var rf = d.getElementsByTagName('rootfile')[0];
        return rf ? rf.getAttribute('full-path') : '';
      }).catch(function () { return ''; }) : Promise.resolve('');
      return opfPathP.then(function (opfPath) {
        if (!opfPath || !zip.file(opfPath)) {
          opfPath = Object.keys(zip.files).filter(function (f) { return /\.opf$/i.test(f); })[0] || '';
        }
        if (!opfPath) throw new Error('전자책의 정보 파일(OPF)을 찾지 못했습니다. 정상적인 EPUB 파일인지 확인해 주세요.');
        return parseEpubOpf(zip, opfPath).then(function (info) {
          if (!info.spine.length) throw new Error('전자책에서 읽을 장을 찾지 못했습니다.');
          return showEpub(file, zip, info);
        });
      });
    });
  }

  function showEpub(file, zip, info) {
    var U = ui();
    var chapters = [];
    var view = U.shell(file, { sub: '전자책(EPUB) · ' + info.spine.length + '장 · ◀ ▶ 로 장을 넘기세요' });
    view.state = { chapters: chapters, active: -1, zip: zip };
    view.busy(true, '전자책을 펼치는 중…');

    function loadChapter(i) {
      if (i < 0 || i >= info.spine.length) return Promise.resolve(null);
      if (chapters[i]) return Promise.resolve(chapters[i]);
      var path = info.spine[i].path;
      var f = zip.file(path);
      if (!f) {
        chapters[i] = { title: '장 ' + (i + 1), holder: h('div', '', '<p>이 장의 본문 파일이 없습니다.</p>') };
        return Promise.resolve(chapters[i]);
      }
      return f.async('string').then(function (xhtml) {
        var doc = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
        if (doc.getElementsByTagName('parsererror').length) {
          doc = new DOMParser().parseFromString(xhtml, 'text/html');
        }
        var bodyEl = doc.getElementsByTagName('body')[0] || doc.documentElement;
        var holder = document.createElement('div');
        var jobs = [];
        var baseDir = path.indexOf('/') >= 0 ? path.slice(0, path.lastIndexOf('/')) : '';
        sanitizeNode(bodyEl, holder, baseDir, zip, jobs);
        var heading = holder.querySelector('h1,h2,h3');
        chapters[i] = {
          title: (heading && heading.textContent.trim()) || ('장 ' + (i + 1)),
          holder: holder,
          jobs: jobs
        };
        return Promise.all(jobs).then(function () { return chapters[i]; });
      }).catch(function (err) {
        chapters[i] = {
          title: '장 ' + (i + 1),
          holder: h('div', '', '<p>이 장을 읽지 못했습니다. (' + esc(err && err.message ? err.message : '') + ')</p>')
        };
        return chapters[i];
      });
    }

    function paint(i) {
      var ch = chapters[i];
      view.state.active = i;
      view.body.innerHTML =
        '<div class="ep-nav">' +
          '<button class="dv-mini" data-ep="prev"' + (i === 0 ? ' disabled' : '') + '>◀ 이전 장</button>' +
          '<span class="ep-t">' + esc((i + 1) + ' / ' + info.spine.length + ' · ' + ch.title) + '</span>' +
          '<button class="dv-mini" data-ep="next"' + (i === info.spine.length - 1 ? ' disabled' : '') + '>다음 장 ▶</button>' +
        '</div><div class="ep-body"></div>';
      var body = view.body.querySelector('.ep-body');
      body.appendChild(ch.holder.cloneNode(true));
      view.body.scrollTop = 0;
      view.busy(false);
      loadChapter(i + 1);
    }

    loadChapter(0).then(function () { paint(0); }).catch(function (err) {
      view.busy(false);
      view.toast('전자책을 열지 못했습니다: ' + (err && err.message ? err.message : ''), 4200);
    });

    view.body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ep]');
      if (!b) return;
      var i = view.state.active + (b.getAttribute('data-ep') === 'next' ? 1 : -1);
      if (i < 0 || i >= info.spine.length) return;
      view.busy(true, '장을 넘기는 중…');
      loadChapter(i).then(function (ch) { if (ch) paint(i); }).catch(function () {
        view.busy(false);
        view.toast('이 장을 읽지 못했습니다');
      });
    });

    view.getText = function () {
      var out = [];
      Object.keys(chapters).forEach(function (k) {
        if (chapters[k] && chapters[k].holder) {
          out.push(chapters[k].holder.textContent.replace(/\s+\n/g, '\n').trim());
        }
      });
      return out.join('\n\n');
    };

    view.onSave = function () {
      var t = view.getText();
      if (!t) { view.toast('저장할 글이 아직 없습니다. 장을 한 번 넘겨 보세요'); return; }
      U.download(new Blob([t], { type: 'text/plain;charset=utf-8' }), U.baseName(file.name) + '.txt');
      view.toast('전자책 글을 .txt로 저장했습니다');
    };

    makeEbook(view, file, 'epub', '전자책', function () {
      var blocks = [];
      var all = Object.keys(chapters).sort(function (a, b) { return a - b; });
      all.forEach(function (k) {
        var ch = chapters[k];
        if (!ch || !ch.holder) return;
        var kids = ch.holder.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre,tr');
        for (var i = 0; i < kids.length; i++) {
          var el = kids[i];
          if (el.tagName === 'TR') {
            var cells = [];
            for (var c = 0; c < el.children.length; c++) cells.push(el.children[c].textContent.trim());
            if (cells.join('').trim()) blocks.push({ type: 'small', text: cells.join(' | ') });
            continue;
          }
          var txt = el.textContent.replace(/\s+/g, ' ').trim();
          if (!txt) continue;
          var tg = el.tagName.toLowerCase();
          if (tg === 'h1') blocks.push({ type: 'h1', text: txt });
          else if (tg === 'h2') blocks.push({ type: 'h2', text: txt });
          else if (tg === 'h3' || tg === 'h4') blocks.push({ type: 'h3', text: txt });
          else if (tg === 'li') blocks.push({ type: 'li', text: txt });
          else if (tg === 'blockquote') blocks.push({ type: 'quote', text: txt });
          else if (tg === 'pre') blocks.push({ type: 'code', text: el.textContent });
          else blocks.push({ type: 'p', text: txt });
        }
      });
      return blocks;
    });

    return view;
  }

  /* ════════════════════════════════════════════════════════════════════
     옛 한글 (.hwp, HWP5 바이너리)
     ════════════════════════════════════════════════════════════════════ */
  var CFB_SIG = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

  function readCfb(u8) {
    if (!u8 || u8.length < 512) throw new Error('한글 파일이 너무 작거나 손상되었습니다.');
    for (var i = 0; i < 8; i++) {
      if (u8[i] !== CFB_SIG[i]) {
        throw new Error('옛 한글(.hwp) 파일 형식이 아닙니다. 한글(hwpx) 파일이면 .hwpx 로 열어 주세요.');
      }
    }
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var secShift = dv.getUint16(30, true) || 9;
    var miniShift = dv.getUint16(32, true) || 6;
    var secSize = 1 << secShift;
    var miniSize = 1 << miniShift;
    var dirStart = dv.getUint32(48, true);
    var miniCutoff = dv.getUint32(56, true) || 4096;
    var miniFatStart = dv.getUint32(60, true);
    var difatStart = dv.getUint32(68, true);
    var numDifat = dv.getUint32(72, true);
    var FAT_END = 0xFFFFFFFA;

    function secOff(id) { return 512 + id * secSize; }

    /* DIFAT → FAT */
    var fatSectors = [];
    for (var s = 0; s < 109; s++) {
      var v = dv.getUint32(76 + s * 4, true);
      if (v < FAT_END) fatSectors.push(v);
    }
    var d = difatStart;
    var guard = 0;
    var perSec = secSize / 4 - 1;
    while (d < FAT_END && guard++ < numDifat + 8) {
      var off = secOff(d);
      if (off + secSize > u8.length) break;
      for (var k = 0; k < perSec; k++) {
        var fv = dv.getUint32(off + k * 4, true);
        if (fv < FAT_END) fatSectors.push(fv);
      }
      d = dv.getUint32(off + perSec * 4, true);
    }
    var fat = [];
    fatSectors.forEach(function (sid) {
      var o = secOff(sid);
      if (o + secSize > u8.length) return;
      for (var j = 0; j < secSize / 4; j++) fat.push(dv.getUint32(o + j * 4, true));
    });

    function chain(start, table) {
      var out = [];
      var id = start;
      var n = 0;
      while (id < FAT_END && n++ < 200000) {
        out.push(id);
        id = table[id];
        if (id === undefined) break;
      }
      return out;
    }
    function readSectors(start) {
      var ids = chain(start, fat);
      var buf = new Uint8Array(ids.length * secSize);
      ids.forEach(function (id, idx) {
        var o = secOff(id);
        if (o >= u8.length) return;
        buf.set(u8.subarray(o, Math.min(o + secSize, u8.length)), idx * secSize);
      });
      return buf;
    }

    /* 디렉터리 */
    var dirBytes = readSectors(dirStart);
    var entries = [];
    for (var p = 0; p + 128 <= dirBytes.length; p += 128) {
      var nameLen = new DataView(dirBytes.buffer, dirBytes.byteOffset + p, 128).getUint16(64, true);
      if (!nameLen || nameLen > 64) { entries.push(null); continue; }
      var name = '';
      for (var c = 0; c < nameLen - 2; c += 2) {
        name += String.fromCharCode(dirBytes[p + c] | (dirBytes[p + c + 1] << 8));
      }
      var edv = new DataView(dirBytes.buffer, dirBytes.byteOffset + p, 128);
      var s32 = function (o2) {
        var vv = edv.getUint32(o2, true);
        return vv === 0xFFFFFFFF ? -1 : vv;
      };
      entries.push({
        name: name,
        type: dirBytes[p + 66],
        left: s32(68),
        right: s32(72),
        child: s32(76),
        start: edv.getUint32(116, true),
        size: edv.getUint32(120, true)
      });
    }
    var root = entries[0];
    var miniStream = null;
    var miniFat = null;

    function getMiniFat() {
      if (miniFat) return miniFat;
      miniFat = [];
      if (miniFatStart >= FAT_END) return miniFat;
      var mb = readSectors(miniFatStart);
      var mdv = new DataView(mb.buffer, mb.byteOffset, mb.byteLength);
      for (var i2 = 0; i2 + 4 <= mb.length; i2 += 4) miniFat.push(mdv.getUint32(i2, true));
      return miniFat;
    }
    function getMiniStream() {
      if (miniStream) return miniStream;
      miniStream = root ? readSectors(root.start) : new Uint8Array(0);
      return miniStream;
    }

    function readStream(entry) {
      if (!entry) return null;
      if (entry.size === 0) return new Uint8Array(0);
      if (entry.size < miniCutoff) {
        var mf = getMiniFat();
        var ms = getMiniStream();
        var ids = chain(entry.start, mf);
        var out = new Uint8Array(Math.min(entry.size, ids.length * miniSize));
        ids.forEach(function (id, idx) {
          var o = id * miniSize;
          if (o >= ms.length) return;
          out.set(ms.subarray(o, Math.min(o + miniSize, ms.length)), idx * miniSize);
        });
        return out.subarray(0, entry.size);
      }
      var bytes = readSectors(entry.start);
      return bytes.subarray(0, Math.min(entry.size, bytes.length));
    }

    var byName = {};
    /* 디렉터리 나무를 따라가며 'BodyText/Section0' 같은 전체 경로를 만든다
       (CFB 는 왼쪽·오른쪽 형제가 있는 이진 트리라 왼쪽도 따라가야 한다) */
    var seenIds = {};
    function walkDir(id, prefix, depth) {
      if (id < 0 || id >= entries.length || depth > 12 || seenIds[id]) return;
      var e = entries[id];
      if (!e) return;
      seenIds[id] = 1;
      walkDir(e.left, prefix, depth);
      if (e.name) {
        e.path = prefix ? (prefix + '/' + e.name) : e.name;
        byName[e.path] = e;
        if (!byName[e.name]) byName[e.name] = e;
        if (e.child >= 0) walkDir(e.child, e.path, depth + 1);
      }
      walkDir(e.right, prefix, depth);
    }
    if (entries[0] && entries[0].child >= 0) walkDir(entries[0].child, '', 0);

    return {
      has: function (n) { return !!byName[n]; },
      names: function () { return Object.keys(byName); },
      read: function (n) { return readStream(byName[n]); }
    };
  }

  function inflateHwp(u8, compressed) {
    if (!compressed) return Promise.resolve(new Uint8Array(u8));
    if (global.pako) {
      try {
        var out = global.pako.inflateRaw(u8);
        if (out && out.length) return Promise.resolve(out);
      } catch (e) {}
      try {
        var out2 = global.pako.inflate(u8);
        if (out2 && out2.length) return Promise.resolve(out2);
      } catch (e2) {}
    }
    if (global.DecompressionStream) {
      var tryStream = function (fmt) {
        try {
          var ds = new global.DecompressionStream(fmt);
          var writer = ds.writable.getWriter();
          writer.write(u8);
          writer.close();
          return new Response(ds.readable).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
        } catch (e) { return Promise.reject(e); }
      };
      return tryStream('deflate-raw').catch(function () { return tryStream('deflate'); });
    }
    return Promise.reject(new Error('압축을 푸는 부품(pako)을 불러오지 못했습니다. 새로고침해 주세요.'));
  }

  function hwpRecords(u8) {
    var recs = [];
    var pos = 0;
    var n = u8.length;
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    while (pos + 4 <= n) {
      var hd = dv.getUint32(pos, true);
      var tag = hd & 0x3FF;
      var level = (hd >>> 10) & 0x3FF;
      var size = (hd >>> 20) & 0xFFF;
      pos += 4;
      if (size === 0xFFF) {
        if (pos + 4 > n) break;
        size = dv.getUint32(pos, true);
        pos += 4;
      }
      if (size < 0 || pos + size > n) size = n - pos;
      recs.push({ tag: tag, level: level, data: u8.subarray(pos, pos + size) });
      pos += size;
      if (recs.length > 200000) break;
    }
    return recs;
  }

  /* HWPTAG_PARA_TEXT(0x43) 한 레코드 → 글자 */
  function hwpParaText(data) {
    var dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    var s = '';
    for (var i = 0; i + 1 < data.length; i += 2) {
      var c = dv.getUint16(i, true);
      if (c === 0) continue;
      if (c < 32) {
        if (c === 10 || c === 13) s += '\n';
        else if (c === 9) s += '\t';
        else if ((c >= 1 && c <= 8) || c === 11 || c === 12 || (c >= 14 && c <= 23)) {
          i += 16;                          /* 컨트롤 문자 뒤의 8워드(16바이트) 건너뜀 */
        }
        continue;
      }
      s += String.fromCharCode(c);
    }
    return s.replace(/\u00a0/g, ' ');
  }

  function openHwp(file, buf) {
    var U = ui();
    if (file.size > 80 * 1024 * 1024) return Promise.reject(new Error('한글 파일이 너무 큽니다(' + Math.round(file.size / 1048576) + 'MB). 80MB 이하 파일을 열어 주세요.'));
    var u8 = new Uint8Array(buf);
    var cfb;
    try { cfb = readCfb(u8); }
    catch (e) {
      throw new Error(e && e.message ? e.message : '한글 파일을 읽지 못했습니다. 한글에서 .hwpx로 저장해 열어 보세요.');
    }
    var compressed = true;
    try {
      var fh = cfb.read('FileHeader');
      if (fh && fh.length >= 40) {
        var dv = new DataView(fh.buffer, fh.byteOffset, fh.byteLength);
        compressed = !!(dv.getUint32(36, true) & 1);
      }
    } catch (e) {}

    var sectionNames = cfb.names().filter(function (n) { return /^BodyText\/Section\d+$/i.test(n); })
      .sort(function (a, b) { return Number(/(\d+)$/.exec(a)[1]) - Number(/(\d+)$/.exec(b)[1]); });

    if (!sectionNames.length) {
      return Promise.reject(new Error('한글 파일에서 본문(BodyText)을 찾지 못했습니다. 암호가 걸린 한글 파일은 열 수 없습니다.'));
    }

    var paragraphs = [];
    var jobs = sectionNames.map(function (name) {
      return inflateHwp(cfb.read(name), compressed).then(function (raw) {
        var recs = hwpRecords(raw);
        recs.forEach(function (r) {
          if (r.tag !== 0x43) return;
          var t = hwpParaText(r.data);
          if (t == null) return;
          t.split('\n').forEach(function (line) {
            var clean = line.replace(/\s+$/, '');
            if (!clean.trim()) return;
            /* 컨트롤 문자 자리에 남은 1~2글자 쓰레기(한글·숫자·영문 없음)는 버린다 */
            if (clean.trim().length <= 3 && !/[가-힣0-9A-Za-z]/.test(clean)) return;
            paragraphs.push(clean);
          });
        });
      }).catch(function () { /* 구역 하나가 깨져도 나머지는 보여 준다 */ });
    });

    return Promise.all(jobs).then(function () {
      if (!paragraphs.length) {
        throw new Error('한글 파일에서 글자를 찾지 못했습니다. 그림만 있는 문서이거나 암호가 걸린 파일일 수 있습니다.');
      }
      return showHwp(file, paragraphs);
    });
  }

  function showHwp(file, paragraphs) {
    var U = ui();
    var chars = paragraphs.join('').length;
    var view = U.shell(file, { sub: '한글(HWP) · 글 ' + paragraphs.length + '줄 · ' + chars.toLocaleString() + '자 · 읽기 전용' });
    var html = '<div class="hwp-note">📌 옛 한글(.hwp)은 <b>글자만 읽어 옵니다</b>. 표의 칸 글은 줄 단위로 나옵니다. ' +
      '고쳐서 저장하려면 한글에서 <b>.hwpx</b>로 저장한 뒤 여기서 열어 주세요. 지금은 <b>💾 저장</b>을 누르면 글을 .txt로 저장합니다.</div>';
    html += paragraphs.map(function (p) { return '<div class="hwp-p">' + esc(p) + '</div>'; }).join('');
    view.body.innerHTML = html;
    view.getText = function () { return paragraphs.join('\n'); };
    view.onSave = function () {
      U.download(new Blob([paragraphs.join('\n')], { type: 'text/plain;charset=utf-8' }),
        U.baseName(file.name) + '.txt');
      view.toast('글을 .txt로 저장했습니다 (한글 원본 형식 저장은 지원하지 않습니다)');
    };
    makeEbook(view, file, 'hwp', '한글', function () {
      return paragraphs.map(function (p) { return { type: 'p', text: p }; });
    });
    return view;
  }

  /* ════════════════════════════════════════════════════════════════════
     열기
     ════════════════════════════════════════════════════════════════════ */
  function open(file, opts) {
    var ext = ui().extOf(file.name);
    if (ext === 'hwpx') {
      /* hwpx 는 doc.js 의 한글 편집기가 맡는다 */
      return global.DocViewer.open(file, opts || {});
    }
    if (ext === 'docx' || ext === 'doc' || ext === 'docm') {
      return Promise.resolve().then(function () {
        return file.arrayBuffer();
      }).then(function (buf) {
        return openDocx(file, buf);
      }).catch(function (err) {
        ui().close();
        throw err;
      });
    }
    if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
      return Promise.resolve().then(function () {
        return file.arrayBuffer();
      }).then(function (buf) {
        return openMd(file, buf);
      }).catch(function (err) {
        ui().close();
        throw err;
      });
    }
    if (ext === 'epub') {
      return Promise.resolve().then(function () {
        return file.arrayBuffer();
      }).then(function (buf) {
        return openEpub(file, buf);
      }).catch(function (err) {
        ui().close();
        throw err;
      });
    }
    if (ext === 'hwp') {
      return Promise.resolve().then(function () {
        return file.arrayBuffer();
      }).then(function (buf) {
        return openHwp(file, buf);
      }).catch(function (err) {
        ui().close();
        throw err;
      });
    }
    return Promise.reject(new Error('이 형식은 열 수 없습니다: ' + (ext || file.name)));
  }

  global.OfficeDocs = {
    kinds: kinds,
    open: open,
    newMarkdown: newMarkdown,
    /* 시험용 */
    _mdToBlocks: mdToBlocks,
    _readCfb: readCfb,
    _hwpParaText: hwpParaText,
    _hwpRecords: hwpRecords,
    _decodeText: decodeText
  };
})(window);
