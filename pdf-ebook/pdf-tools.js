/* ==========================================================================
   PDF 디지털 이북 — PDF 도구 (pdf-tools.js)

   · 여러 PDF 합치기 (순서 바꾸기)
   · 원하는 쪽만 뽑기 (예: 1-3, 5) · 뽑으면서 90° 회전
   모두 이 기기 안에서 pdf-lib 로 처리합니다(파일을 서버로 보내지 않음).
   ========================================================================== */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtSize(n) {
    if (n < 1024) return n + 'B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + 'KB';
    return (n / 1048576).toFixed(1) + 'MB';
  }
  function downloadBlob(blob, name) {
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
  function lib() {
    if (!global.PDFLib) return null;
    return global.PDFLib;
  }

  /* 페이지 범위 문자열 → 0부터 시작하는 쪽 번호 배열 */
  function parseRanges(text, total) {
    var out = [];
    var seen = {};
    String(text || '').split(',').forEach(function (part) {
      var p = part.trim().replace(/\s+/g, '');
      if (!p) return;
      var m = /^(\d+)\s*-\s*(\d+)$/.exec(p);
      if (m) {
        var a = Number(m[1]), b = Number(m[2]);
        if (a > b) { var t = a; a = b; b = t; }
        for (var i = a; i <= b; i++) {
          if (i >= 1 && i <= total && !seen[i]) { seen[i] = 1; out.push(i - 1); }
        }
        return;
      }
      var n = Number(p);
      if (n >= 1 && n <= total && !seen[n]) { seen[n] = 1; out.push(n - 1); }
    });
    return out;
  }

  function modal() {
    var mask = document.createElement('div');
    mask.className = 'mask';
    mask.innerHTML =
      '<div class="dlg pt-dlg">' +
        '<h3>🧩 PDF 도구</h3>' +
        '<p>PDF를 합치거나 원하는 쪽만 뽑아 새 PDF로 저장합니다. 파일은 이 기기 안에서만 처리됩니다.</p>' +
        '<div class="pt-tabs">' +
          '<button class="chip on" data-tab="merge" type="button">➕ 합치기</button>' +
          '<button class="chip" data-tab="split" type="button">✂️ 쪽 뽑기</button>' +
        '</div>' +
        '<div class="pt-body" data-body></div>' +
        '<div class="row"><button class="btn ghost" data-x="close" type="button">닫기</button></div>' +
      '</div>';
    document.body.appendChild(mask);
    return mask;
  }

  function open() {
    if (!lib()) {
      if (global.__ebook && global.__ebook.toast) global.__ebook.toast('PDF 도구 부품을 불러오지 못했습니다. 새로고침해 주세요', 4000);
      return;
    }
    var mask = modal();
    var body = mask.querySelector('[data-body]');
    var tab = 'merge';

    function close() {
      if (mask.parentNode) mask.parentNode.removeChild(mask);
    }
    mask.addEventListener('click', function (e) {
      if (e.target === mask || e.target.closest('[data-x="close"]')) close();
    });
    mask.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (!b) return;
      tab = b.getAttribute('data-tab');
      Array.prototype.forEach.call(mask.querySelectorAll('[data-tab]'), function (c) {
        c.classList.toggle('on', c === b);
      });
      render();
    });

    /* ── 합치기 ── */
    var mergeFiles = [];
    var splitFile = null, splitPages = 0;

    function renderMerge() {
      body.innerHTML =
        '<div class="pt-list" data-list>' +
          (mergeFiles.length ? mergeFiles.map(function (f, i) {
            return '<div class="pt-row"><span class="nm">' + (i + 1) + '. ' + esc(f.name) + '</span>' +
              '<span class="sz">' + fmtSize(f.size) + '</span>' +
              '<button class="mv" data-up="' + i + '" type="button" aria-label="위로">▲</button>' +
              '<button class="mv" data-down="' + i + '" type="button" aria-label="아래로">▼</button>' +
              '<button class="rm" data-del="' + i + '" type="button" aria-label="빼기">✕</button></div>';
          }).join('') : '<div class="pt-hint">아직 고른 PDF가 없습니다. 아래 <b>PDF 고르기</b>를 누르세요.</div>') +
        '</div>' +
        '<div class="row" style="justify-content:flex-start;margin-top:6px">' +
          '<button class="btn" data-act="add" type="button">📄 PDF 고르기</button>' +
          '<button class="btn primary" data-act="runmerge" type="button"' + (mergeFiles.length < 1 ? ' disabled' : '') + '>합치기</button>' +
        '</div>' +
        '<div class="pt-hint" style="margin-top:8px">여러 개를 고르면 고른 차례대로 합칩니다. ▲▼로 순서를 바꿀 수 있어요. (3개 이상 권장 아님 · 20개까지)</div>' +
        '<input type="file" accept="application/pdf,.pdf" multiple hidden data-addinput>';
      var inp = body.querySelector('[data-addinput]');
      inp.addEventListener('change', function () {
        var files = Array.prototype.slice.call(inp.files || []);
        files.forEach(function (f) {
          if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return;
          if (mergeFiles.length >= 20) return;
          mergeFiles.push(f);
        });
        if (!files.length) return;
        render();
      });
    }

    function renderSplit() {
      body.innerHTML =
        '<div class="pt-list">' +
          '<div class="pt-row"><span class="nm">' + (splitFile ? esc(splitFile.name) : '아직 고른 PDF가 없습니다') + '</span>' +
            '<span class="sz">' + (splitFile ? fmtSize(splitFile.size) + (splitPages ? ' · ' + splitPages + '쪽' : '') : '') + '</span></div>' +
        '</div>' +
        '<div class="row" style="justify-content:flex-start;margin:6px 0 10px">' +
          '<button class="btn" data-act="pick1" type="button">📄 PDF 고르기</button>' +
        '</div>' +
        '<div class="pt-fld"><label>뽑을 쪽 (예: 1-3, 5)</label>' +
          '<input data-range placeholder="1-3, 5" ' + (splitPages ? '' : 'disabled') + '></div>' +
        '<label class="pt-hint" style="display:flex;gap:7px;align-items:center;margin:0 0 10px">' +
          '<input type="checkbox" data-rot style="width:18px;height:18px"> 뽑으면서 90° 회전(가로로 눕힌 스캔 PDF)</label>' +
        '<div class="pt-fld"><label>저장할 이름</label>' +
          '<input data-name value="' + esc(splitFile ? splitFile.name.replace(/\.pdf$/i, '') + '-뽑은쪽' : '뽑은쪽') + '"></div>' +
        '<div class="row" style="justify-content:flex-start">' +
          '<button class="btn primary" data-act="runsplit" type="button"' + (splitPages ? '' : ' disabled') + '>뽑아서 저장</button>' +
        '</div>' +
        '<div class="pt-hint" style="margin-top:8px">쪽 번호는 1부터입니다. 전체 쪽 수보다 큰 번호는 건너뜁니다.</div>' +
        '<input type="file" accept="application/pdf,.pdf" hidden data-pick1>';
      var inp = body.querySelector('[data-pick1]');
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        splitFile = f;
        splitPages = 0;
        render();
        countPages(f).then(function (n) {
          splitPages = n;
          render();
        }).catch(function (err) {
          splitFile = null;
          splitPages = 0;
          render();
          say(err.message || 'PDF를 읽지 못했습니다');
        });
      });
    }

    function say(msg, ms) {
      var p = mask.querySelector('.dlg p');
      if (!p) return;
      var old = p.textContent;
      p.textContent = msg;
      setTimeout(function () { if (p) p.textContent = old; }, ms || 3600);
    }

    function countPages(file) {
      return file.arrayBuffer().then(function (buf) {
        return lib().PDFDocument.load(buf, { ignoreEncryption: false }).then(function (doc) {
          return doc.getPageCount();
        });
      }).catch(function (err) {
        if (/encrypt/i.test(String(err && err.message))) {
          throw new Error('암호가 걸린 PDF는 열 수 없습니다. 암호를 푼 뒤 다시 해 보세요.');
        }
        throw new Error('PDF를 읽지 못했습니다: ' + (err && err.message ? err.message : '파일이 깨졌을 수 있어요'));
      });
    }

    /* ── 실제 처리 ── */
    function doMerge() {
      if (!mergeFiles.length) return;
      say('합치는 중… (' + mergeFiles.length + '개)');
      var L = lib();
      L.PDFDocument.create().then(function (out) {
        return mergeFiles.reduce(function (p, f) {
          return p.then(function () {
            return f.arrayBuffer().then(function (buf) {
              return L.PDFDocument.load(buf, { ignoreEncryption: false }).then(function (src) {
                return out.copyPages(src, src.getPageIndices()).then(function (pages) {
                  pages.forEach(function (pg) { out.addPage(pg); });
                });
              });
            });
          });
        }, Promise.resolve()).then(function () {
          return out.save();
        });
      }).then(function (bytes) {
        var blob = new Blob([bytes], { type: 'application/pdf' });
        downloadBlob(blob, '합친 PDF.pdf');
        say('합친 PDF를 저장했습니다 (' + Math.round(bytes.length / 1024) + 'KB)');
      }).catch(function (err) {
        say(/encrypt/i.test(String(err && err.message))
          ? '암호가 걸린 PDF가 있어 합치지 못했습니다. 암호를 푼 뒤 다시 해 보세요.'
          : '합치지 못했습니다: ' + (err && err.message ? err.message : ''), 4200);
      });
    }

    function doSplit() {
      if (!splitFile || !splitPages) return;
      var rangeText = (body.querySelector('[data-range]') || {}).value || '';
      var pages = parseRanges(rangeText, splitPages);
      if (!pages.length) { say('쪽 번호를 확인해 주세요. 예: 1-3, 5 (전체 ' + splitPages + '쪽)'); return; }
      var rotate = !!(body.querySelector('[data-rot]') || {}).checked;
      var nameEl = body.querySelector('[data-name]');
      var name = (nameEl && nameEl.value.trim() ? nameEl.value.trim() : '뽑은쪽').replace(/[\\/:*?"<>|]/g, ' ') + '.pdf';
      say(pages.length + '쪽을 뽑는 중…');
      var L = lib();
      splitFile.arrayBuffer().then(function (buf) {
        return L.PDFDocument.load(buf, { ignoreEncryption: false });
      }).then(function (src) {
        return L.PDFDocument.create().then(function (out) {
          return out.copyPages(src, pages).then(function (copied) {
            copied.forEach(function (pg, i) {
              if (rotate) {
                var cur = pg.getRotation().angle || 0;
                pg.setRotation(L.degrees((cur + 90) % 360));
              }
              out.addPage(pg);
            });
            return out.save();
          });
        });
      }).then(function (bytes) {
        downloadBlob(new Blob([bytes], { type: 'application/pdf' }), name);
        say(pages.length + '쪽을 ' + name + ' 으로 저장했습니다');
      }).catch(function (err) {
        say(/encrypt/i.test(String(err && err.message))
          ? '암호가 걸린 PDF는 쪽을 뽑을 수 없습니다. 암호를 푼 뒤 다시 해 보세요.'
          : '뽑지 못했습니다: ' + (err && err.message ? err.message : ''), 4200);
      });
    }

    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act],[data-up],[data-down],[data-del]');
      if (!b) return;
      if (b.hasAttribute('data-up')) {
        var i = Number(b.getAttribute('data-up'));
        if (i > 0) { var t = mergeFiles[i - 1]; mergeFiles[i - 1] = mergeFiles[i]; mergeFiles[i] = t; render(); }
        return;
      }
      if (b.hasAttribute('data-down')) {
        var j = Number(b.getAttribute('data-down'));
        if (j < mergeFiles.length - 1) { var t2 = mergeFiles[j + 1]; mergeFiles[j + 1] = mergeFiles[j]; mergeFiles[j] = t2; render(); }
        return;
      }
      if (b.hasAttribute('data-del')) {
        mergeFiles.splice(Number(b.getAttribute('data-del')), 1);
        render();
        return;
      }
      var a = b.getAttribute('data-act');
      if (a === 'add') body.querySelector('[data-addinput]').click();
      else if (a === 'pick1') body.querySelector('[data-pick1]').click();
      else if (a === 'runmerge') doMerge();
      else if (a === 'runsplit') doSplit();
    });

    function render() {
      if (tab === 'merge') renderMerge(); else renderSplit();
    }
    render();
  }

  global.PdfTools = { open: open, parseRanges: parseRanges };
})(window);
