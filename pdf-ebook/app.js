/* ==========================================================================
   PDF 디지털 이북 — 앱 화면 동작 (app.js)
   · PDF / 사진 → 이북 변환 (PDF.js 로컬 번들, 서버 전송 없음)
   · IndexedDB 보관함
   · 단일 HTML 이북 내보내기 · 카톡 공유 · 인쇄
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var DEFAULT_SHELVES = ['업무·카탈로그', '교회·주보', '문서·엑셀', '개인'];

  /* 화면 스크롤 잠금을 확실히 푼다 — 이북·문서를 닫았는데 홈이 안 내려가는 일 방지 */
  function unlockScroll() {
    document.body.classList.remove('fb-lock');
    if (!document.querySelector('.dv')) document.body.classList.remove('dv-open');
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.documentElement.style.overflow = '';
  }

  var state = {
    quality: (localStorage.getItem('pdfebook.quality') || 'high'),
    books: [],
    current: null,
    fb: null,
    shelves: readShelves(),
    shelfTab: '전체',
    search: '',
    sort: (localStorage.getItem('pdfebook.sort') || 'recent')
  };

  function readShelves() {
    try {
      var raw = localStorage.getItem('pdfebook.shelves');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) return arr.filter(function (s) { return typeof s === 'string' && s.trim(); });
      }
    } catch (e) {}
    return DEFAULT_SHELVES.slice();
  }
  function saveShelves() {
    try { localStorage.setItem('pdfebook.shelves', JSON.stringify(state.shelves)); } catch (e) {}
  }

  /* ── 작은 도구들 ────────────────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = 0;
  function toast(msg, ms) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, ms || 2400);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function safeName(s) {
    return String(s || '이북').replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '이북';
  }
  function uid() {
    return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function busy(on, title, sub) {
    var el = $('#busy');
    if (on) {
      $('#busy-title').textContent = title || '이북으로 만드는 중…';
      $('#busy-sub').textContent = sub || '잠시만 기다려 주세요.';
      $('#busy-bar').style.width = '0%';
      $('#busy-pc').textContent = '';
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }
  function busyProgress(done, total, label) {
    var pct = total ? Math.round(done / total * 100) : 0;
    $('#busy-bar').style.width = pct + '%';
    $('#busy-pc').textContent = (label || '') + ' ' + done + ' / ' + total + ' 쪽 (' + pct + '%)';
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
  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var d = String(fr.result || '');
        res(d.slice(d.indexOf(',') + 1));
      };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var t = document.createElement('textarea');
      t.value = text;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      document.body.removeChild(t);
      return true;
    } catch (e) { return false; }
  }

  /* ── 대화상자 ──────────────────────────────────────────────────── */
  function dialog(opts) {
    var mask = document.createElement('div');
    mask.className = 'mask';
    var fields = (opts.fields || []).map(function (f, i) {
      return '<div class="fld"><label>' + esc(f.label) + '</label>' +
        '<input data-f="' + i + '" type="' + (f.type || 'text') + '" value="' + esc(f.value || '') +
        '" placeholder="' + esc(f.ph || '') + '"' + (f.inputmode ? ' inputmode="' + f.inputmode + '"' : '') + '></div>';
    }).join('');
    mask.innerHTML = '<div class="dlg"><h3>' + esc(opts.title) + '</h3>' +
      (opts.text ? '<p>' + opts.text + '</p>' : '') + fields +
      '<div class="row"><button class="btn ghost" data-r="no">' + esc(opts.cancel || '취소') + '</button>' +
      '<button class="btn primary" data-r="ok">' + esc(opts.ok || '확인') + '</button></div></div>';
    document.body.appendChild(mask);
    var first = mask.querySelector('input');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 50);
    return new Promise(function (resolve) {
      mask.addEventListener('click', function (e) {
        var b = e.target.closest('[data-r]');
        if (b) {
          var ok = b.getAttribute('data-r') === 'ok';
          var vals = {};
          if (ok) {
            $$('input[data-f]', mask).forEach(function (inp) {
              vals[opts.fields[Number(inp.getAttribute('data-f'))].key] = inp.value.trim();
            });
          }
          mask.parentNode.removeChild(mask);
          resolve(ok ? vals : null);
        } else if (e.target === mask) {
          mask.parentNode.removeChild(mask);
          resolve(null);
        }
      });
      mask.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          mask.querySelector('[data-r="ok"]').click();
        }
        if (e.key === 'Escape') { mask.parentNode.removeChild(mask); resolve(null); }
      });
    });
  }
  function confirmBox(title, text, okLabel) {
    return dialog({ title: title, text: text, ok: okLabel || '확인' }).then(function (v) { return !!v; });
  }
  function sheet(title, items) {
    var mask = document.createElement('div');
    mask.className = 'sheet-mask';
    mask.innerHTML = '<div class="sheet"><div class="hd"><b>' + esc(title) + '</b>' +
      '<button class="btn ghost" data-r="no" style="padding:7px 10px">닫기</button></div>' +
      items.map(function (it, i) {
        return '<button class="it' + (it.danger ? ' danger' : '') + '" data-i="' + i + '">' +
          '<span class="em">' + (it.em || '') + '</span><span>' + esc(it.label) + '</span></button>';
      }).join('') + '</div>';
    document.body.appendChild(mask);
    return new Promise(function (resolve) {
      mask.addEventListener('click', function (e) {
        var b = e.target.closest('[data-i]');
        if (b) {
          var it = items[Number(b.getAttribute('data-i'))];
          mask.parentNode.removeChild(mask);
          resolve(it);
          return;
        }
        if (e.target.closest('[data-r]') || e.target === mask) {
          mask.parentNode.removeChild(mask);
          resolve(null);
        }
      });
    });
  }

  /* ── IndexedDB 보관함 ─────────────────────────────────────────── */
  var DB_NAME = 'pdf-ebook';
  var DB_VER = 2;
  var dbPromise = null;
  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('이 브라우저에서는 보관함을 쓸 수 없습니다')); return; }
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('books')) d.createObjectStore('books', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('pages')) d.createObjectStore('pages', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'id' });
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('보관함을 열 수 없습니다')); };
    });
    return dbPromise;
  }
  function tx(store, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(store, mode);
        var s = t.objectStore(store);
        var out = fn(s);
        t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error); };
      });
    });
  }
  function listBooks() {
    return tx('books', 'readonly', function (s) { return s.getAll(); })
      .then(function (rows) {
        return (rows || []).sort(function (a, b) { return (b.created || 0) - (a.created || 0); });
      });
  }
  function getBook(id) {
    return tx('books', 'readonly', function (s) { return s.get(id); });
  }
  function getPages(id) {
    return tx('pages', 'readonly', function (s) { return s.get(id); })
      .then(function (row) { return row ? row.list : []; });
  }
  function saveBook(meta, pages) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(['books', 'pages'], 'readwrite');
        t.objectStore('books').put(meta);
        t.objectStore('pages').put({ id: meta.id, list: pages });
        t.oncomplete = function () { res(true); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error); };
      });
    });
  }
  function patchBook(id, patch) {
    return tx('books', 'readwrite', function (s) {
      var req = s.get(id);
      req.onsuccess = function () {
        var row = req.result;
        if (!row) return;
        Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
        s.put(row);
      };
    });
  }
  function deleteBook(id) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(['books', 'pages', 'notes'], 'readwrite');
        t.objectStore('books').delete(id);
        t.objectStore('pages').delete(id);
        t.objectStore('notes').delete(id);
        t.oncomplete = function () { res(true); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  /* ── 필기 보관 ─────────────────── */
  function getNotes(id) {
    return tx('notes', 'readonly', function (s) { return s.get(id); })
      .then(function (row) { return (row && row.data) ? row.data : {}; })
      .catch(function () { return {}; });
  }
  function saveNotes(id, notes) {
    return tx('notes', 'readwrite', function (s) { return s.put({ id: id, data: notes, saved: Date.now() }); })
      .catch(function () { return false; });
  }
  function notesPageCount(notes) {
    var c = 0;
    Object.keys(notes || {}).forEach(function (k) {
      var it = notes[k];
      if (it && ((it.strokes && it.strokes.length) || (it.texts && it.texts.length))) c++;
    });
    return c;
  }

  /* ── 변환: PDF ────────────────────────────────────────────────── */
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  }
  var PDF_MISSING = 'PDF를 읽는 부품을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    return c;
  }

  function renderPdfPageToJpeg(page, targetW, aspect) {
    var vp1 = page.getViewport({ scale: 1 });
    var targetH = Math.round(targetW / aspect);
    var scale = Math.min(targetW / vp1.width, targetH / vp1.height);
    var vp = page.getViewport({ scale: scale });
    var c = makeCanvas(targetW, targetH);
    var ctx = c.getContext('2d');
    var dx = (targetW - vp.width) / 2;
    var dy = (targetH - vp.height) / 2;
    return page.render({
      canvasContext: ctx,
      viewport: vp,
      background: '#ffffff',
      transform: (dx || dy) ? [1, 0, 0, 1, dx, dy] : null
    }).promise.then(function () {
      var out = c.toDataURL('image/jpeg', 0.87);
      c.width = c.height = 1;
      return out;
    });
  }

  function outlineFor(doc) {
    if (!doc.getOutline) return Promise.resolve([]);
    return doc.getOutline().then(function (items) {
      if (!items || !items.length) return [];
      var flat = [];
      var walk = function (list, depth) {
        list.forEach(function (it) {
          if (flat.length >= 60) return;
          flat.push({ title: it.title || '제목 없음', dest: it.dest, depth: depth });
          if (it.items && it.items.length) walk(it.items, depth + 1);
        });
      };
      walk(items, 0);
      return Promise.all(flat.map(function (o) {
        return Promise.resolve().then(function () {
          var d = o.dest;
          if (typeof d === 'string') return doc.getDestination(d);
          return d;
        }).then(function (arr) {
          if (!arr || !arr.length) return null;
          var ref = arr[0];
          if (typeof ref === 'number') return { title: o.title, page: Math.max(0, ref) };
          return doc.getPageIndex(ref).then(function (idx) {
            return { title: o.title, page: idx };
          });
        }).catch(function () { return null; });
      })).then(function (rows) {
        return rows.filter(Boolean).filter(function (r) {
          return r.page >= 0 && r.page < doc.numPages;
        });
      });
    }).catch(function () { return []; });
  }

  function importPdfs(files) {
    if (!window.pdfjsLib) { toast(PDF_MISSING, 4000); return Promise.reject(new Error(PDF_MISSING)); }
    var targetW = state.quality === 'high' ? 1600 : 1100;
    var sorted = files.slice().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'ko'); });
    var loaded = [];
    var totalPages = 0;
    var aspect = null;
    var outline = [];
    var bad = [];
    busy(true, 'PDF를 읽는 중…', sorted[0].name);
    return sorted.reduce(function (p, file) {
      return p.then(function () {
        if (file.size > 120 * 1024 * 1024) { bad.push(file.name + ' (너무 큼)'); return; }
        return file.arrayBuffer().then(function (buf) {
          return window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
        }).then(function (doc) {
          if (!doc || !doc.numPages) { bad.push(file.name + ' (빈 PDF)'); return; }
          totalPages += doc.numPages;
          if (aspect == null) {
            return doc.getPage(1).then(function (pg) {
              var vp = pg.getViewport({ scale: 1 });
              aspect = vp.width / vp.height;
              loaded.push({ doc: doc, file: file });
            });
          }
          loaded.push({ doc: doc, file: file });
        }).catch(function () {
          /* 깨졌거나 암호가 걸린 PDF 한 개 때문에 전부 못 열지 않게 건너뛴다 */
          bad.push(file.name);
        });
      });
    }, Promise.resolve()).then(function () {
      if (!loaded.length) {
        throw new Error(bad.length ? ('PDF를 열 수 없습니다: ' + bad.slice(0, 3).join(', ') + (bad.length > 3 ? ' 외 ' + (bad.length - 3) + '개' : '') + ' — 암호가 걸렸거나 파일이 깨졌을 수 있어요.') : 'PDF를 열 수 없습니다');
      }
      if (bad.length) toast(bad.length + '개 PDF는 열지 못해 건너뛰었습니다: ' + bad.slice(0, 2).join(', '), 4600);
      var pages = [];
      var done = 0;
      busy(true, '이북으로 만드는 중…', 'PDF ' + totalPages + '쪽');
      busyProgress(0, totalPages, '변환');
      return loaded.reduce(function (p, item) {
        return p.then(function () {
          return outlineFor(item.doc).then(function (o) {
            if (!outline.length && o.length) outline = o;
          }).then(function () {
            var seq = [];
            for (var i = 1; i <= item.doc.numPages; i++) seq.push(i);
            return seq.reduce(function (q, i) {
              return q.then(function () {
                return item.doc.getPage(i)
                  .then(function (pg) { return renderPdfPageToJpeg(pg, targetW, aspect); })
                  .then(function (src) {
                    pages.push(src);
                    done++;
                    busyProgress(done, totalPages, '변환');
                  })
                  .catch(function () {
                    /* 한 쪽이 그려지지 않아도 나머지 쪽은 살린다 */
                    done++;
                    busyProgress(done, totalPages, '변환');
                  });
              });
            }, Promise.resolve());
          });
        });
      }, Promise.resolve()).then(function () {
        if (!pages.length) throw new Error('PDF 쪽을 그림으로 만들지 못했습니다. 다른 PDF로 해 보세요.');
        var first = String(loaded[0].file.name || 'PDF').replace(/\.pdf$/i, '');
        return {
          title: sorted.length > 1 ? (first + ' 외 ' + (sorted.length - 1) + '개') : first,
          subtitle: '',
          pages: pages,
          aspect: aspect,
          outline: outline,
          bookmarks: [],
          date: todayStr(),
          contact: {}
        };
      });
    }).catch(function (err) {
      busy(false);
      throw err;
    });
  }

  /* ── 변환: 사진 ───────────────────────────────────────────────── */
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () { res({ img: im, url: url }); };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error(file.name + ' 사진을 열 수 없습니다')); };
      im.src = url;
    });
  }

  function importImages(files) {
    var targetW = state.quality === 'high' ? 1600 : 1100;
    var list = files.slice();
    busy(true, '사진을 이북으로 만드는 중…', list.length + '장');
    busyProgress(0, list.length, '변환');
    var aspect = null;
    var pages = [];
    var skipped = [];
    return list.reduce(function (p, file) {
      return p.then(function () {
        if (file.size > 40 * 1024 * 1024) { skipped.push(file.name); return; }
        return loadImage(file).then(function (o) {
          if (aspect == null) aspect = o.img.naturalWidth / o.img.naturalHeight;
          var targetH = Math.round(targetW / aspect);
          var scale = Math.min(targetW / o.img.naturalWidth, targetH / o.img.naturalHeight);
          var w = Math.round(o.img.naturalWidth * scale);
          var h = Math.round(o.img.naturalHeight * scale);
          var c = makeCanvas(targetW, targetH);
          var ctx = c.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(o.img, Math.round((targetW - w) / 2), Math.round((targetH - h) / 2), w, h);
          pages.push(c.toDataURL('image/jpeg', 0.87));
          c.width = c.height = 1;
          URL.revokeObjectURL(o.url);
          busyProgress(pages.length, list.length, '변환');
        }).catch(function () { skipped.push(file.name); });
      });
    }, Promise.resolve()).then(function () {
      if (!pages.length) throw new Error('사진을 열지 못했습니다. JPG·PNG 파일인지 확인해 주세요.');
      if (skipped.length) toast(skipped.length + '장은 열지 못해 건너뛰었습니다', 3600);
      var base = String(list[0].name || '사진').replace(/\.[a-z0-9]+$/i, '');
      return {
        title: base || '사진 이북',
        subtitle: list.length + '장',
        pages: pages,
        aspect: aspect,
        outline: [],
        bookmarks: [],
        date: todayStr(),
        contact: {}
      };
    }).catch(function (err) {
      busy(false);
      throw err;
    });
  }

  /* ── 샘플 이북 (경덕농수산 카탈로그 4쪽) ─────────────────────── */
  function sampleBook() {
    var W = 1240, H = 1754;
    var pages = [];
    var FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';

    function page(draw) {
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      draw(g);
      pages.push(c.toDataURL('image/jpeg', 0.9));
    }
    function text(g, s, x, y, size, color, weight, align) {
      g.fillStyle = color || '#16211c';
      g.font = (weight || 600) + ' ' + size + 'px ' + FONT;
      g.textAlign = align || 'left';
      g.textBaseline = 'alphabetic';
      g.fillText(s, x, y);
    }
    function round(g, x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }
    function badge(g) {
      g.fillStyle = 'rgba(255,255,255,.16)';
      round(g, W - 190, 60, 130, 44, 22);
      g.fill();
      text(g, 'SAMPLE', W - 125, 89, 20, '#d8f0e2', 800, 'center');
    }

    /* 1쪽 · 표지 */
    page(function (g) {
      var grd = g.createLinearGradient(0, 0, W, H);
      grd.addColorStop(0, '#1d8a52');
      grd.addColorStop(.55, '#14663c');
      grd.addColorStop(1, '#0b3d23');
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);
      /* 물결 */
      g.strokeStyle = 'rgba(255,255,255,.10)';
      g.lineWidth = 3;
      for (var i = 0; i < 6; i++) {
        g.beginPath();
        var y0 = H - 300 + i * 46;
        for (var x = 0; x <= W; x += 12) {
          g.lineTo(x, y0 + Math.sin((x / W) * Math.PI * 2 + i) * 16);
        }
        g.stroke();
      }
      badge(g);
      g.fillStyle = 'rgba(255,255,255,.10)';
      round(g, 96, 250, 132, 132, 34);
      g.fill();
      text(g, '경', 162, 342, 74, '#eafff2', 800, 'center');
      text(g, '(주)경덕농수산', 96, 470, 30, '#b9e6ca', 700);
      text(g, '상품', 96, 640, 92, '#ffffff', 800);
      text(g, '카탈로그', 96, 742, 92, '#ffffff', 800);
      g.fillStyle = '#7fd7a4';
      g.fillRect(96, 790, 120, 8);
      text(g, '건어물 · 원물 도매 유통', 96, 860, 34, '#d5f2e0', 600);
      text(g, '2026', 96, H - 150, 40, 'rgba(255,255,255,.6)', 800);
      text(g, '이 화면은 이북 기능을 보여 주는 샘플입니다', 96, H - 96, 24, 'rgba(255,255,255,.5)', 500);
    });

    /* 2쪽 · 회사 소개 */
    page(function (g) {
      g.fillStyle = '#14663c';
      g.fillRect(0, 0, W, 14);
      text(g, '회사 소개', 96, 190, 30, '#1d8a52', 800);
      text(g, '바다의 신선함을', 96, 290, 62, '#16211c', 800);
      text(g, '그대로 전합니다', 96, 370, 62, '#16211c', 800);
      g.strokeStyle = '#dfe7e2';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(96, 430); g.lineTo(W - 96, 430); g.stroke();
      var lines = [
        '경덕농수산은 전라남도 순천에서 건어물과 원물을',
        '도매로 유통하는 회사입니다.',
        '',
        '산지에서 들여온 원물을 손질하고 규격에 맞춰',
        '보내 드리며, 거래처 발주와 출고를 한 흐름으로',
        '관리합니다.'
      ];
      lines.forEach(function (ln, i) {
        text(g, ln, 96, 510 + i * 52, 30, '#3d5147', 500);
      });
      var box = [
        { t: '건어물·원물 도매', s: '멸치 · 미역 · 다시마 등' },
        { t: '순천 해룡면', s: '산지 직송 · 전국 배송' },
        { t: '거래처 발주', s: '주문부터 출고까지' }
      ];
      box.forEach(function (b, i) {
        var y = 940 + i * 170;
        g.fillStyle = '#f2f8f4';
        round(g, 96, y, W - 192, 140, 24);
        g.fill();
        g.fillStyle = '#7fd7a4';
        g.fillRect(96, y, 8, 140);
        text(g, b.t, 140, y + 62, 34, '#14663c', 800);
        text(g, b.s, 140, y + 108, 26, '#5b6b62', 500);
      });
      text(g, '2', W / 2, H - 60, 24, '#9fb3a8', 600, 'center');
    });

    /* 3쪽 · 대표 상품 */
    page(function (g) {
      g.fillStyle = '#14663c';
      g.fillRect(0, 0, W, 14);
      text(g, '대표 상품', 96, 190, 30, '#1d8a52', 800);
      text(g, '자주 찾는 품목', 96, 280, 58, '#16211c', 800);
      text(g, '규격과 포장 단위는 거래처와 상의해 정합니다.', 96, 340, 27, '#6c7d74', 500);
      var items = [
        { n: '멸치', d: '국물용 · 마른찜', c: '#e8f4ec' },
        { n: '미역', d: '완도산 · 건미역', c: '#e6f0ea' },
        { n: '다시마', d: '국물용 · 두께 선택', c: '#e9f2ee' },
        { n: '오징어', d: '건오징어 · 원물', c: '#eef3ef' },
        { n: '건새우', d: '국물용 · 크기별', c: '#e8f4ec' },
        { n: '김', d: '구이김 · 조미김', c: '#e9f2ee' }
      ];
      items.forEach(function (it, i) {
        var col = i % 2, row = Math.floor(i / 2);
        var x = 96 + col * ((W - 192 - 40) / 2 + 40);
        var y = 420 + row * 380;
        var w = (W - 192 - 40) / 2;
        g.fillStyle = it.c;
        round(g, x, y, w, 330, 26);
        g.fill();
        g.fillStyle = '#cfe6d8';
        round(g, x + 30, y + 30, w - 60, 170, 18);
        g.fill();
        text(g, it.n.slice(0, 1), x + w / 2, y + 148, 66, '#8fc4a6', 800, 'center');
        text(g, it.n, x + 30, y + 258, 38, '#14663c', 800);
        text(g, it.d, x + 30, y + 300, 24, '#5b6b62', 500);
      });
      text(g, '3', W / 2, H - 60, 24, '#9fb3a8', 600, 'center');
    });

    /* 4쪽 · 거래 안내 */
    page(function (g) {
      g.fillStyle = '#0e4d2d';
      g.fillRect(0, 0, W, H);
      badge(g);
      text(g, '거래 안내', 96, 300, 30, '#7fd7a4', 800);
      text(g, '주문과 문의는', 96, 400, 60, '#ffffff', 800);
      text(g, '아래로 연락 주세요', 96, 478, 60, '#ffffff', 800);
      var rows = [
        ['영업 문의', '경덕농수산 영업팀'],
        ['위치', '전라남도 순천시 해룡면'],
        ['발주·출고', '업무일지 · 택배 송장 연동']
      ];
      rows.forEach(function (r, i) {
        var y = 620 + i * 140;
        g.fillStyle = 'rgba(255,255,255,.07)';
        round(g, 96, y, W - 192, 110, 20);
        g.fill();
        text(g, r[0], 130, y + 68, 26, '#9fd8b6', 700);
        text(g, r[1], 380, y + 68, 30, '#ffffff', 600);
      });
      text(g, '이북에는 전화·카톡·홈페이지 버튼을 넣을 수 있습니다.', 96, H - 220, 24, '#bfe8cd', 500);
      text(g, '‘더 보기 → 이북 정보’에서 바꿔 보세요.', 96, H - 176, 24, '#bfe8cd', 500);
      text(g, '4', W / 2, H - 70, 24, 'rgba(255,255,255,.4)', 600, 'center');
    });

    return {
      title: '경덕농수산 카탈로그 (샘플)',
      subtitle: '이북 기능을 보여 주는 4쪽 샘플',
      pages: pages,
      aspect: W / H,
      outline: [
        { title: '표지', page: 0 },
        { title: '회사 소개', page: 1 },
        { title: '대표 상품', page: 2 },
        { title: '거래 안내', page: 3 }
      ],
      bookmarks: [],
      date: todayStr(),
      contact: {},
      sample: true
    };
  }

  /* ── 이북 열기 ────────────────────────────────────────────────── */
  function closeViewer() {
    var v = $('#viewer');
    if (state.fb) {
      var cur = state.current;
      try {
        var pg = state.fb.page ? state.fb.page() : 0;
        if (cur && cur.id) {
          patchBook(cur.id, { lastPage: pg, lastRead: Date.now() }).catch(function () {});
          state.books.forEach(function (b) {
            if (b.id === cur.id) { b.lastPage = pg; b.lastRead = Date.now(); }
          });
        }
      } catch (e) {}
      try { state.fb.destroy(); } catch (e) {}
      state.fb = null;
    }
    v.innerHTML = '';
    v.hidden = true;
    unlockScroll();
    if (window.DocViewer && document.querySelector('.dv')) document.body.classList.add('dv-open');
    state.current = null;
    refreshLibrary();
  }

  function openBook(book) {
    var v = $('#viewer');
    state.current = book;
    v.hidden = false;
    unlockScroll();
    var menu = [];
    if (book.aiText && window.AIDoc) {
      menu.push({
        em: '✨', label: 'AI로 요약 · 다듬기',
        run: function () {
          window.AIDoc.open({
            title: book.title,
            getText: function () { return book.aiText || ''; }
          });
        }
      });
    }
    if (!book.sample) {
      menu.push({ em: '⬇️', label: '단일 HTML 이북으로 저장', run: function () { exportHtml(book, false); } });
    }
    menu.push({ em: '💬', label: '카톡 · 앱으로 공유', run: function () { shareBook(book); } });
    if (book.url) {
      menu.push({
        em: '🔗', label: '이북 주소 복사',
        run: function () {
          copyText(book.url).then(function (ok) {
            toast(ok ? '주소를 복사했습니다' : '주소를 복사하지 못했습니다');
          });
        }
      });
    }
    if (book.id) {
      menu.push({ em: '✏️', label: '제목 · 연락처 고치기', run: function () { editInfo(book); } });
      menu.push({
        em: '🗑️', label: '보관함에서 지우기',
        run: function () {
          confirmBox('이북을 지울까요?', '‘' + esc(book.title) + '’을(를) 이 기기 보관함에서 지웁니다. 되돌릴 수 없습니다.', '지우기')
            .then(function (ok) {
              if (!ok) return;
              deleteBook(book.id).then(function () {
                closeViewer();
                refreshLibrary();
                toast('보관함에서 지웠습니다');
              }).catch(function () { toast('지우지 못했습니다'); });
            });
        }
      });
    }
    state.fb = window.FlipBook.mount(v, book, {
      menu: menu,
      notes: book.notes || {},
      startPage: book.startPage || 0,
      onClose: closeViewer,
      onBookmark: function (marks) {
        if (!book.id) return;
        patchBook(book.id, { bookmarks: marks }).catch(function () {});
        state.books.forEach(function (b) { if (b.id === book.id) b.bookmarks = marks; });
      },
      onNotesChange: function (notes, pages) {
        book.notes = notes;
        if (!book.id) return;
        saveNotes(book.id, notes);
        patchBook(book.id, {
          notePages: pages, hasNotes: pages > 0, lastRead: Date.now(), lastPage: state.fb && state.fb.page ? state.fb.page() : 0
        }).catch(function () {});
        state.books.forEach(function (b) {
          if (b.id === book.id) { b.notePages = pages; b.hasNotes = pages > 0; }
        });
      }
    });
  }

  /* ── 단일 HTML 이북 ───────────────────────────────────────────── */
  var exportCache = {};
  function readAsset(path) {
    if (exportCache[path]) return Promise.resolve(exportCache[path]);
    return fetch(path, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' 불러오기 실패');
      return r.text();
    }).then(function (t) { exportCache[path] = t; return t; });
  }

  function buildExportHtml(book) {
    return Promise.all([readAsset('book.css'), readAsset('book.js')]).then(function (a) {
      var css = a[0], js = a[1];
      var data = {
        title: book.title || '나의 이북',
        subtitle: book.subtitle || '',
        pages: book.pages,
        aspect: book.aspect || 0.7071,
        contact: book.contact || {},
        outline: book.outline || [],
        bookmarks: book.bookmarks || [],
        notes: book.notes || {},
        date: book.date || ''
      };
      var json = JSON.stringify(data)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
      var title = esc(book.title || '나의 이북');
      return '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n' +
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
        '<meta name="theme-color" content="#121917">\n' +
        '<title>' + title + '</title>\n' +
        '<style>html,body{margin:0;height:100%;background:#121917;overflow:hidden}' +
        '.fb-note{position:fixed;left:0;right:0;bottom:0;padding:6px 10px;text-align:center;' +
        'font:11px/1.4 -apple-system,"Malgun Gothic",sans-serif;color:#6f8579;background:#0e1512;' +
        'z-index:59}</style>\n' +
        '<style>' + css + '</style>\n' +
        '</head>\n<body>\n<div id="book"></div>\n' +
        '<script>window.__BOOK__=' + json + ';<\/script>\n' +
        '<script>' + js + '<\/script>\n' +
        '<script>' +
          '(function(){var B=window.__BOOK__;var key="fbnotes:"+(B.title||"");' +
          'try{var raw=localStorage.getItem(key);if(raw){var st=JSON.parse(raw);' +
          'if(st&&typeof st==="object"&&(!B.notes||!Object.keys(B.notes).length))B.notes=st;}}catch(e){}' +
          'try{FlipBook.mount(document.getElementById("book"),B,{standalone:true,notes:B.notes,' +
          'onNotesChange:function(n){try{localStorage.setItem(key,JSON.stringify(n));}catch(e){}}});}' +
          'catch(e){document.getElementById("book").innerHTML=' +
          '"<p style=\\"color:#fff;font:14px sans-serif;padding:24px\\">이북을 열지 못했습니다.</p>";}})();' +
        '<\/script>\n' +
        '</body>\n</html>';
    });
  }

  function exportHtml(book, shareMode) {
    busy(true, '단일 HTML 이북 만드는 중…', '쪽 그림을 파일 하나에 담고 있어요');
    return buildExportHtml(book).then(function (html) {
      var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      busy(false);
      var name = safeName(book.title) + '-이북.html';
      if (shareMode) return { blob: blob, name: name };
      downloadBlob(blob, name);
      toast('‘' + name + '’ 저장을 시작했습니다', 3200);
      return { blob: blob, name: name };
    }).catch(function (err) {
      busy(false);
      toast('이북 파일을 만들지 못했습니다: ' + (err && err.message ? err.message : '알 수 없는 오류'), 4000);
      throw err;
    });
  }

  /* ── 공유 ─────────────────────────────────────────────────────── */
  function shareBook(book) {
    var title = book.title || '나의 이북';
    var text = title + (book.subtitle ? '\n' + book.subtitle : '') + '\n— PDF 디지털 이북';
    var apk = window.KdwApp && typeof window.KdwApp.shareFile === 'function';
    var fileShare = !!(navigator.canShare && navigator.canShare({
      files: [new File(['<b>x</b>'], 'x.html', { type: 'text/html' })]
    }));
    if (!apk && !fileShare) {
      if (navigator.share) {
        navigator.share({ title: title, text: text + (book.url ? '\n' + book.url : '') })
          .catch(function () {});
      } else {
        copyText(text + (book.url ? '\n' + book.url : '')).then(function (ok) {
          toast(ok ? '공유 문구를 복사했습니다 — 카톡에 붙여넣으세요' : '공유할 수 없는 화면입니다');
        });
      }
      return;
    }
    busy(true, '공유할 이북 파일 만드는 중…', '카톡으로 보낼 파일 하나를 준비합니다');
    exportHtml(book, true).then(function (out) {
      var text2 = title + ' — PDF 디지털 이북';
      if (apk) {
        /* 아주 큰 이북은 웹뷰 다리로 넘기면 무거우니 파일로 저장해 두고 안내한다 */
        if (out.blob.size > 8 * 1024 * 1024) {
          downloadBlob(out.blob, out.name);
          toast('이북이 커서 파일로 저장했습니다. 다운로드 폴더의 파일을 카톡으로 보내 주세요', 5000);
          return;
        }
        return blobToBase64(out.blob).then(function (b64) {
          window.KdwApp.shareFile(out.name, 'text/html', b64, text2);
        });
      }
      var file = new File([out.blob], out.name, { type: 'text/html' });
      return navigator.share({ files: [file], title: title, text: text2 }).catch(function () {
        downloadBlob(out.blob, out.name);
        toast('공유를 취소했습니다. 파일로 저장했어요');
      });
    }).catch(function (err) {
      toast('공유 파일을 만들지 못했습니다: ' + (err && err.message ? err.message : ''), 4000);
    }).then(function () {
      busy(false);
    });
  }

  /* ── 이북 정보 고치기 ─────────────────────────────────────────── */
  function editInfo(book) {
    var c = book.contact || {};
    dialog({
      title: '이북 정보',
      text: '제목과 연락처는 이북 위쪽·정보 화면에 표시됩니다.',
      ok: '저장',
      fields: [
        { key: 'title', label: '제목', value: book.title || '' },
        { key: 'subtitle', label: '부제 (선택)', value: book.subtitle || '', ph: '예: 2026 상품 안내' },
        { key: 'phone', label: '전화 (선택)', value: c.phone || '', ph: '010-0000-0000', inputmode: 'tel' },
        { key: 'kakao', label: '카카오톡 링크 (선택)', value: c.kakao || '', ph: 'https://pf.kakao.com/...' },
        { key: 'home', label: '홈페이지 (선택)', value: c.home || '', ph: 'https://...' }
      ]
    }).then(function (v) {
      if (!v) return;
      var patch = {
        title: v.title || book.title,
        subtitle: v.subtitle,
        contact: { phone: v.phone, kakao: v.kakao, home: v.home }
      };
      book.title = patch.title;
      book.subtitle = patch.subtitle;
      book.contact = patch.contact;
      if (book.id) patchBook(book.id, patch).catch(function () {});
      openBook(book);   /* 새 정보로 다시 그린다 */
      refreshLibrary();
      toast('이북 정보를 저장했습니다');
    });
  }

  /* ── 보관함 화면 ──────────────────────────────────────────────── */
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  function bookShelf(b) {
    return (b.shelf && state.shelves.indexOf(b.shelf) >= 0) ? b.shelf : (b.shelf && b.shelf !== '' ? b.shelf : '개인');
  }

  function sortBooks(list) {
    var arr = list.slice();
    if (state.sort === 'name') {
      arr.sort(function (a, b) { return String(a.title || '').localeCompare(String(b.title || ''), 'ko'); });
    } else if (state.sort === 'created') {
      arr.sort(function (a, b) { return (b.created || 0) - (a.created || 0); });
    } else {
      arr.sort(function (a, b) { return (b.lastRead || b.created || 0) - (a.lastRead || a.created || 0); });
    }
    return arr;
  }

  function cardHtml(b) {
    var total = b.n || 1;
    var pct = b.lastRead ? Math.round((((b.lastPage || 0) + 1) / total) * 100) : 0;
    if (pct > 100) pct = 100;
    return '<button class="bcard" data-id="' + esc(b.id) + '">' +
      '<div class="cov">' + (b.cover ? '<img alt="" src="' + b.cover + '">' : '') +
      '<span class="n">' + (b.n || 0) + '쪽</span>' +
      (b.notePages ? '<span class="inkb" title="필기 ' + b.notePages + '쪽">✏️ ' + b.notePages + '</span>' : '') +
      '<span class="more" data-menu="' + esc(b.id) + '" role="button" aria-label="이북 메뉴">⋯</span>' +
      (pct > 0 ? '<span class="prog"><i style="width:' + pct + '%"></i></span>' : '') +
      '</div>' +
      '<div class="meta"><b>' + esc(b.title) + '</b>' +
      '<span>' + (b.subtitle ? esc(b.subtitle) + ' · ' : '') + fmtDate(b.created) + '</span></div>' +
      '</button>';
  }

  function renderLibrary() {
    var lib = $('#lib');
    var empty = $('#lib-empty');
    var books = state.books;
    $('#lib-count').textContent = books.length ? books.length + '권' : '';

    var tabs = ['전체'].concat(state.shelves);
    if (tabs.indexOf(state.shelfTab) < 0) state.shelfTab = '전체';
    $('#lib-tabs').innerHTML = tabs.map(function (t) {
      return '<button class="stab' + (t === state.shelfTab ? ' on' : '') + '" data-shelf-tab="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');

    if (!books.length) {
      lib.hidden = true;
      lib.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    lib.hidden = false;

    var q = String(state.search || '').trim().toLowerCase();
    var list = books.filter(function (b) {
      if (!q) return true;
      return String(b.title || '').toLowerCase().indexOf(q) >= 0 ||
             String(b.subtitle || '').toLowerCase().indexOf(q) >= 0;
    });
    if (state.shelfTab !== '전체') list = list.filter(function (b) { return bookShelf(b) === state.shelfTab; });
    list = sortBooks(list);

    if (!list.length) {
      lib.innerHTML = '<div class="empty"><b>맞는 책이 없어요</b>다른 책장을 고르거나 검색어를 지워 보세요.</div>';
      return;
    }

    var groups = [];
    if (state.shelfTab === '전체') {
      state.shelves.forEach(function (name) {
        var g = list.filter(function (b) { return bookShelf(b) === name; });
        if (g.length) groups.push({ name: name, items: g });
      });
      var rest = list.filter(function (b) { return state.shelves.indexOf(bookShelf(b)) < 0; });
      if (rest.length) groups.push({ name: '기타', items: rest });
    } else {
      groups.push({ name: state.shelfTab, items: list });
    }

    lib.innerHTML = groups.map(function (g) {
      return '<div class="shelfblk">' +
        '<div class="shelfhd"><b>' + esc(g.name) + '</b><small>' + g.items.length + '권</small></div>' +
        '<div class="shelfrow">' + g.items.map(cardHtml).join('') + '</div>' +
        '<div class="shelfplate"></div>' +
        '</div>';
    }).join('');
  }

  function refreshLibrary() {
    return listBooks().then(function (rows) {
      state.books = rows;
      renderLibrary();
    }).catch(function () {
      $('#lib-empty').innerHTML = '<b>보관함을 열 수 없어요</b>브라우저의 저장 공간(시크릿 모드 아님)을 확인해 주세요.';
    });
  }

  function openSaved(id) {
    var cached = state.books.filter(function (b) { return b.id === id; })[0];
    if (!cached) return;
    busy(true, '이북을 여는 중…', cached.title);
    Promise.all([getBook(id), getPages(id), getNotes(id)]).then(function (rows) {
      var meta = rows[0] || cached;
      var pages = rows[1];
      var notes = rows[2] || {};
      busy(false);
      patchBook(id, { lastRead: Date.now() }).catch(function () {});
      openBook({
        id: meta.id,
        title: meta.title,
        subtitle: meta.subtitle,
        pages: pages,
        aspect: meta.aspect,
        outline: meta.outline || [],
        bookmarks: meta.bookmarks || [],
        contact: meta.contact || {},
        date: meta.date || fmtDate(meta.created),
        notes: notes,
        aiText: meta.aiText || '',
        startPage: meta.lastPage || 0
      });
    }).catch(function () {
      busy(false);
      toast('이북을 열지 못했습니다');
    });
  }

  function bookMenu(id) {
    var meta = state.books.filter(function (b) { return b.id === id; })[0];
    if (!meta) return;
    sheet(meta.title, [
      { em: '📖', label: '이북 열기' },
      { em: '✏️', label: '이름 바꾸기' },
      { em: '🗂️', label: '책장 옮기기' },
      { em: '⬇️', label: '단일 HTML 이북으로 저장' },
      { em: '🗑️', label: '지우기', danger: true }
    ]).then(function (picked) {
      if (!picked) return;
      if (picked.label === '이북 열기') return openSaved(id);
      if (picked.label === '책장 옮기기') {
        return sheet('어느 책장으로 옮길까요?', state.shelves.map(function (s) {
          return { em: s === bookShelf(meta) ? '✅' : '📚', label: s };
        }).concat([{ em: '➕', label: '새 책장 만들기' }])).then(function (p) {
          if (!p) return;
          if (p.label === '새 책장 만들기') return addShelf(meta);
          patchBook(id, { shelf: p.label }).then(refreshLibrary);
          toast('‘' + p.label + '’ 책장으로 옮겼습니다');
        });
      }
      if (picked.label === '이름 바꾸기') {
        return dialog({
          title: '이름 바꾸기', ok: '저장',
          fields: [{ key: 'title', label: '제목', value: meta.title }]
        }).then(function (v) {
          if (!v || !v.title) return;
          patchBook(id, { title: v.title }).then(refreshLibrary);
          toast('이름을 바꿨습니다');
        });
      }
      if (picked.label.indexOf('단일 HTML') === 0) {
        busy(true, '이북을 여는 중…', meta.title);
        return Promise.all([getPages(id), getNotes(id)]).then(function (rows) {
          busy(false);
          exportHtml({
            title: meta.title, subtitle: meta.subtitle, pages: rows[0], aspect: meta.aspect,
            outline: meta.outline || [], bookmarks: meta.bookmarks || [], contact: meta.contact || {},
            date: meta.date || '', notes: rows[1] || {}
          });
        });
      }
      if (picked.label === '지우기') {
        return confirmBox('이북을 지울까요?', '‘' + esc(meta.title) + '’을(를) 이 기기 보관함에서 지웁니다.', '지우기')
          .then(function (ok) {
            if (!ok) return;
            deleteBook(id).then(function () {
              refreshLibrary();
              toast('지웠습니다');
            });
          });
      }
    });
  }

  function addShelf(meta) {
    dialog({
      title: '새 책장 만들기',
      text: '책을 나눠 꽂을 책장(폴더) 이름을 적어 주세요.',
      ok: '만들기',
      fields: [{ key: 'name', label: '책장 이름', value: '', ph: '예: 2027년 자료' }]
    }).then(function (v) {
      if (!v || !v.name || !v.name.trim()) return;
      var name = v.name.trim().slice(0, 20);
      if (state.shelves.indexOf(name) < 0) { state.shelves.push(name); saveShelves(); }
      if (meta && meta.id) {
        return patchBook(meta.id, { shelf: name }).then(function () {
          state.shelfTab = name;
          refreshLibrary().then(function () { toast('‘' + name + '’ 책장으로 옮겼습니다'); });
        });
      }
      state.shelfTab = name;
      renderLibrary();
      toast('‘' + name + '’ 책장을 만들었습니다');
    });
  }

  /* ── 새 이북 저장 + 열기 ─────────────────────────────────────── */
  function finishNew(book, opts) {
    opts = opts || {};
    var defShelf = (book.source && book.source.kind) ? '문서·엑셀'
      : (state.shelves.indexOf('개인') >= 0 ? '개인' : state.shelves[0]);
    var meta = {
      id: uid(),
      title: book.title,
      subtitle: book.subtitle || '',
      n: book.pages.length,
      aspect: book.aspect,
      cover: book.pages[0],
      created: Date.now(),
      date: book.date,
      contact: book.contact || {},
      outline: book.outline || [],
      bookmarks: [],
      shelf: (state.shelves.indexOf(opts.shelf || book.shelf) >= 0 ? (opts.shelf || book.shelf) : defShelf),
      source: book.source || null,
      aiText: book.aiText || '',
      lastPage: 0,
      notePages: 0
    };
    if (opts.save === false) {
      busy(false);
      book.sample = true;
      openBook(book);
      return Promise.resolve();
    }
    return saveBook(meta, book.pages).then(function () {
      busy(false);
      refreshLibrary();
      book.id = meta.id;
      openBook(book);
      toast(book.pages.length + '쪽 이북을 만들었습니다');
    }).catch(function (err) {
      busy(false);
      openBook(book);
      toast('이북은 열었지만 보관함에 저장하지 못했습니다(저장 공간 부족일 수 있어요)', 4200);
      throw err;
    });
  }

  /* ── 파일 받기 ────────────────────────────────────────────────── */
  var DOC_EXT = /^(xlsx|xls|csv|hwpx|pptx|docx|doc|docm|md|markdown|txt|epub|hwp)$/i;
  function isDocFile(f) {
    var m = /\.([a-z0-9]+)$/i.exec(f.name || '');
    return !!(m && DOC_EXT.test(m[1]));
  }

  function openDocFile(file) {
    if (!window.DocViewer) { toast('문서를 읽는 부품을 불러오지 못했습니다. 새로고침해 주세요', 4200); return; }
    busy(true, '문서를 여는 중…', file.name);
    window.DocViewer.open(file, {
      onBook: function (book) {
        busy(false);
        finishNew(book, { shelf: '문서·엑셀' }).then(function () {
          toast('책꽂이 ‘문서·엑셀’에 꽃았습니다 — 펜으로 필기해 보세요', 4000);
        }).catch(function () {});
      }
    }).then(function (view) {
      busy(false);
      if (!view) toast('문서를 열지 못했습니다', 4000);
    }).catch(function (err) {
      busy(false);
      toast((err && err.message) || '문서를 열지 못했습니다', 5000);
    });
  }

  function handleFiles(files) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return;
    var pdfs = arr.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
    var imgs = arr.filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(f.name); });
    var docs = arr.filter(isDocFile);
    if (docs.length) {
      if (docs.length > 1) toast(docs.length + '개 문서 중 첫 파일부터 엽니다');
      openDocFile(docs[0]);
      return;
    }
    if (pdfs.length) {
      importPdfs(pdfs).then(function (book) { return finishNew(book); }).catch(function (err) {
        toast((err && err.message) || 'PDF를 이북으로 만들지 못했습니다', 4200);
      });
      if (imgs.length) toast('PDF를 먼저 이북으로 만들고 있어요. 사진은 따로 골라 주세요');
      return;
    }
    if (imgs.length) {
      importImages(imgs).then(function (book) { return finishNew(book); }).catch(function (err) {
        toast((err && err.message) || '사진을 이북으로 만들지 못했습니다', 4200);
      });
      return;
    }
    toast('PDF · 사진 · 워드(docx) · 한글(hwpx·hwp) · 엑셀 · 파워포인트 · 마크다운 · 전자책(epub) 파일을 골라 주세요', 4600);
  }

  function openUrlFlow() {
    dialog({
      title: 'PDF 주소로 열기',
      text: 'PDF 파일의 공개 주소를 붙여넣으세요.<br>예: 회사 홈페이지에 올린 카탈로그 주소',
      ok: '열기',
      fields: [{ key: 'url', label: 'PDF 주소', value: '', ph: 'https://…/catalog.pdf', type: 'url' }]
    }).then(function (v) {
      if (!v || !v.url) return;
      loadFromUrl(v.url).catch(function (err) {
        toast(err.message || '주소를 열지 못했습니다', 5000);
      });
    });
  }

  function loadFromUrl(url) {
    if (!/^https?:\/\//i.test(url)) return Promise.reject(new Error('http:// 또는 https:// 주소만 됩니다'));
    busy(true, 'PDF를 내려받는 중…', url.slice(0, 60));
    return fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('주소에서 PDF를 받지 못했습니다 (HTTP ' + r.status + ')');
      return r.blob();
    }).then(function (blob) {
      if (blob.size < 100) throw new Error('PDF 파일이 비어 있습니다');
      var raw = (url.split('?')[0].split('#')[0].split('/').pop() || 'pdf');
      var name = raw;
      try { name = decodeURIComponent(raw); } catch (e) { name = raw; }
      if (!/\.pdf$/i.test(name)) name += '.pdf';
      var file = new File([blob], name, { type: 'application/pdf' });
      return importPdfs([file]);
    }).then(function (book) {
      book.url = url;
      return finishNew(book);
    }).catch(function (err) {
      busy(false);
      if (err && /Failed to fetch|NetworkError|Load failed/i.test(String(err.message))) {
        throw new Error('그 주소는 이북 앱에서 바로 열 수 없습니다. 누구나 열 수 있는 공개 주소인지 확인해 주세요.');
      }
      throw err;
    });
  }

  /* ── 새 문서(마크다운) 쓰기 ─────────────────────────────────────── */
  function newDocFlow() {
    if (!window.OfficeDocs || !window.DocViewer) {
      toast('문서 편집기를 불러오지 못했습니다. 새로고침해 주세요', 4200);
      return;
    }
    busy(true, '새 문서를 준비하는 중…', '마크다운');
    Promise.resolve().then(function () {
      return window.OfficeDocs.newMarkdown();
    }).then(function (view) {
      busy(false);
      if (view) toast('새 문서입니다 — 쓰고 💾 를 누르면 .md로 저장됩니다', 3600);
    }).catch(function (err) {
      busy(false);
      toast((err && err.message) || '새 문서를 열지 못했습니다', 4200);
    });
  }

  /* ── 안내 ─────────────────────────────────────────────────────── */
  function helpSheet() {
    dialog({
      title: '이렇게 쓰세요',
      ok: '알겠습니다',
      cancel: '닫기',
      text:
        '<b>1. 만들기</b> — ‘PDF 파일 열기’ 또는 ‘사진으로 만들기’를 누르고 파일을 고르세요.<br>' +
        '<b>2. 문서 고치기</b> — ‘문서 열기·편집’으로 워드(docx)·한글(hwpx)·엑셀·파워포인트·마크다운·전자책(epub)·옛 한글(hwp)을 열어 글자를 고칩니다. 마크다운은 왼쪽에 쓰면 오른쪽에 바로 보입니다.<br>' +
        '<b>3. 보기</b> — 좌우로 밀거나 화살표로 책장을 넘깁니다. 아래 막대로 원하는 쪽으로 바로 갈 수 있어요.<br>' +
        '<b>4. AI</b> — 문서 화면의 <b>✨ AI</b>를 누르면 요약·다듬기·맞춤법·번역·표 정리를 합니다(키 없이도 요약 가능).<br>' +
        '<b>5. PDF 도구</b> — 여러 PDF를 합치거나 ‘1-3, 5’처럼 원하는 쪽만 뽑아 새 PDF로 저장합니다.<br>' +
        '<b>6. 보내기</b> — ‘더 보기 → 단일 HTML 이북으로 저장’ 후 그 파일을 카톡·문자로 보내면, 받는 사람은 앱 없이 브라우저에서 바로 봅니다.<br>' +
        '<b>7. 보관</b> — 만든 이북은 이 기기 보관함에 남아 다시 열 수 있습니다.<br>' +
        '<b>8. 기본 문서 앱</b> — 안드로이드 앱(APK)에서 한글·워드·엑셀·PPT·PDF를 눌렀을 때 이 앱으로 바로 열리게 등록합니다.<br><br>' +
        '<span style="color:#6c7d74">PDF 주소로 열기는 공개 주소만 됩니다. 로그인이 필요한 링크는 파일로 내려받아 올려 주세요.</span>'
    });
  }

  /* ── 기본 문서 앱 등록 ──────────────────────────────────────────── */
  function apkBridge() {
    return (window.KdwApp && typeof window.KdwApp.defaultDocAppInfo === 'function') ? window.KdwApp : null;
  }

  function refreshDefaultApp() {
    var tx = $('#defapp-state');
    var bridge = apkBridge();
    if (!bridge) {
      if (tx) tx.textContent = '브라우저에서 쓰는 중입니다. 안드로이드 앱(APK)을 설치하면 한글·워드·엑셀·PPT·PDF를 눌렀을 때 이 앱으로 바로 열리게 등록할 수 있어요.';
      return;
    }
    try {
      var info = JSON.parse(bridge.defaultDocAppInfo() || '{}');
      if (tx) {
        tx.textContent = info.isDefault
          ? '이 앱이 한글·워드·엑셀·PPT·PDF의 기본 문서 앱으로 등록되어 있습니다. 다른 앱으로 바꾸려면 눌러서 설정을 열 수 있어요.'
          : '아직 기본 문서 앱이 아닙니다. ‘등록 · 확인’을 누르면 안드로이드 설정에서 이 앱을 기본으로 고를 수 있어요.';
      }
    } catch (e) {}
  }

  function defaultAppFlow() {
    var bridge = apkBridge();
    if (!bridge) {
      dialog({
        title: '📎 기본 문서 앱 등록',
        ok: '알겠습니다',
        cancel: '닫기',
        text: '지금은 브라우저에서 실행 중이라 기본 문서 앱으로 등록할 수 없습니다.<br><br>' +
          '<b>안드로이드 앱(APK)</b>을 설치하면 앱을 열자마자 <b>“한글·파워포인트·엑셀·워드·PDF를 이 앱으로 열까요?”</b> 하고 물어보고, ' +
          '앱 안의 <b>📎 기본 문서 앱</b> 버튼으로 언제든 등록·해제할 수 있습니다.<br><br>' +
          '<span style="color:#6c7d74">APK 파일: 다운로드 폴더의 <b>PDF디지털이북.apk</b> · 폰에서 한 번 설치하면 웹앱이 바뀌어도 그대로 최신 화면이 열립니다.</span>'
      });
      return;
    }
    try {
      bridge.openDefaultAppSettings();
      setTimeout(refreshDefaultApp, 700);
    } catch (e) {
      toast('설정 화면을 열지 못했습니다');
    }
  }

  /* ── 시작 ─────────────────────────────────────────────────────── */
  function wire() {
    $$('.act').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-act');
        if (a === 'pdf') $('#file-pdf').click();
        else if (a === 'images') $('#file-img').click();
        else if (a === 'doc') { if ($('#file-doc')) $('#file-doc').click(); }
        else if (a === 'newdoc') newDocFlow();
        else if (a === 'pdftools') { if (window.PdfTools) window.PdfTools.open(); else toast('PDF 도구를 불러오지 못했습니다'); }
        else if (a === 'defapp') defaultAppFlow();
        else if (a === 'sample') openBook(sampleBook());
        else if (a === 'url') openUrlFlow();
        else if (a === 'help') helpSheet();
      });
    });
    var defBtn = $('#btn-default-app');
    if (defBtn) defBtn.addEventListener('click', defaultAppFlow);
    var defCard = document.querySelector('[data-act="defapp"]');
    if (defCard) defCard.addEventListener('click', function (e) { e.preventDefault(); });
    refreshDefaultApp();

    $('#file-pdf').addEventListener('change', function (e) {
      var files = e.target.files;
      handleFiles(files);
      e.target.value = '';
    });
    $('#file-img').addEventListener('change', function (e) {
      var files = e.target.files;
      handleFiles(files);
      e.target.value = '';
    });
    var docInput = $('#file-doc');
    if (docInput) {
      docInput.addEventListener('change', function (e) {
        var files = e.target.files;
        handleFiles(files);
        e.target.value = '';
      });
    }

    var libTabs = $('#lib-tabs');
    if (libTabs) {
      libTabs.addEventListener('click', function (e) {
        var b = e.target.closest('[data-shelf-tab]');
        if (!b) return;
        state.shelfTab = b.getAttribute('data-shelf-tab');
        renderLibrary();
      });
    }
    var search = $('#lib-search');
    if (search) {
      var st = 0;
      search.addEventListener('input', function () {
        clearTimeout(st);
        st = setTimeout(function () {
          state.search = search.value;
          renderLibrary();
        }, 160);
      });
    }
    var sortEl = $('#lib-sort');
    if (sortEl) {
      sortEl.value = state.sort;
      sortEl.addEventListener('change', function () {
        state.sort = sortEl.value;
        localStorage.setItem('pdfebook.sort', state.sort);
        renderLibrary();
      });
    }
    var addBtn = $('#lib-add');
    if (addBtn) addBtn.addEventListener('click', function () { addShelf(null); });

    $$('.qual .chip').forEach(function (c) {
      c.classList.toggle('on', c.getAttribute('data-q') === state.quality);
      c.addEventListener('click', function () {
        state.quality = c.getAttribute('data-q');
        localStorage.setItem('pdfebook.quality', state.quality);
        $$('.qual .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
        toast(state.quality === 'high' ? '고화질로 만듭니다 (파일이 조금 커요)' : '표준 화질로 만듭니다 (가볍게)');
      });
    });

    $('#lib').addEventListener('click', function (e) {
      var m = e.target.closest('[data-menu]');
      if (m) {
        e.stopPropagation();
        e.preventDefault();
        bookMenu(m.getAttribute('data-menu'));
        return;
      }
      var card = e.target.closest('.bcard');
      if (card) openSaved(card.getAttribute('data-id'));
    });

    /* 끌어다 놓기 */
    var dragDepth = 0;
    var drop = $('#drop');
    window.addEventListener('dragenter', function (e) {
      if (!e.dataTransfer) return;
      dragDepth++;
      drop.hidden = false;
    });
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('dragleave', function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) drop.hidden = true;
    });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      dragDepth = 0;
      drop.hidden = true;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleFiles(e.dataTransfer.files);
      }
    });
  }

  function boot() {
    unlockScroll();
    wire();
    refreshLibrary();
    /* ?pdf=주소 로 바로 이북 열기 */
    var q = null;
    try { q = new URLSearchParams(location.search).get('pdf'); } catch (e) {}
    if (q) {
      loadFromUrl(q).catch(function (err) {
        toast(err.message || '주소의 PDF를 열지 못했습니다', 5200);
      });
    }
    /* 앱이 다른 앱에서 넘겨준 파일을 열 때 */
    if (window.KdwApp && typeof window.KdwApp.takeExternalFile === 'function' && !window.__pendingExternal) {
      try {
        var json = window.KdwApp.takeExternalFile();
        if (json) openExternalFile(json);
      } catch (e) {}
    }
  }

  /* ── 외부에서 넘어온 파일 열기 ─────────────────────────────────────
     APK 가 카톡·내 파일·메일에서 넘겨준 문서를 base64 로 건네준다.
     window.__openExternalFile({ name, mime, base64 }) 또는 { name, mime, parts:[...] } */
  var pendingExternal = null;

  function b64ToBlob(b64, mime) {
    var bin = atob(b64);
    var len = bin.length;
    var u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i) & 0xff;
    return new Blob([u8], { type: mime || 'application/octet-stream' });
  }

  function openExternalFile(opt) {
    if (typeof opt === 'string') {
      try { opt = JSON.parse(opt); } catch (e) { opt = null; }
    }
    if (!opt) return;
    /* 아직 페이지가 준비되지 않았으면 잠시 보관했다가 시작할 때 처리 */
    if (document.readyState === 'loading') { pendingExternal = opt; return; }
    try {
      var b64 = opt.base64;
      if (!b64 && opt.parts && opt.parts.length) b64 = opt.parts.join('');
      if (!b64) { toast('빈 파일이라 열지 못했습니다'); return; }
      if (b64.length > 48 * 1024 * 1024) {
        toast('파일이 너무 커서 앱에서 바로 열 수 없습니다(약 ' + Math.round(b64.length * 0.75 / 1048576) + 'MB). 내 파일에서 열어 주세요', 5200);
        return;
      }
      var blob = b64ToBlob(b64, opt.mime);
      var name = opt.name || '문서';
      /* 이름·형식이 비어 있으면 MIME 으로 확장자를 붙인다 */
      if (!/\.[a-z0-9]+$/i.test(name)) {
        var m = String(opt.mime || '');
        var ext = m.indexOf('pdf') >= 0 ? '.pdf' : m.indexOf('word') >= 0 ? '.docx' :
          m.indexOf('presentation') >= 0 ? '.pptx' : m.indexOf('spreadsheet') >= 0 ? '.xlsx' :
          m.indexOf('epub') >= 0 ? '.epub' :
          m.indexOf('hwp+zip') >= 0 ? '.hwpx' :            /* 한글 2014+ (hwpx) */
          m.indexOf('hwp') >= 0 ? '.hwp' :                 /* 옛 한글 (HWP5) */
          m.indexOf('markdown') >= 0 ? '.md' :
          /^image\//.test(m) ? '.' + m.split('/')[1] : '';
        name += ext;
      }
      var file = new File([blob], name, { type: opt.mime || blob.type || '' });
      toast('‘' + name + '’ 을(를) 여는 중…', 2600);
      handleFiles([file]);
    } catch (e) {
      toast('넘어온 파일을 읽지 못했습니다: ' + (e && e.message ? e.message : '형식 오류'), 4200);
    }
  }
  window.__openExternalFile = openExternalFile;
  window.__extChunks = null;

  window.addEventListener('pageshow', unlockScroll);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !document.querySelector('.fb') && !document.querySelector('.dv')) unlockScroll();
  });

  window.__ebook = {
    state: state,
    openSample: function () { openBook(sampleBook()); },
    sampleBook: sampleBook,
    handleFiles: handleFiles,
    loadFromUrl: loadFromUrl,
    exportHtml: exportHtml,
    buildExportHtml: buildExportHtml,
    refreshLibrary: refreshLibrary,
    books: function () { return state.books.slice(); },
    openSaved: openSaved,
    openExternalFile: openExternalFile,
    toast: toast,
    unlockScroll: unlockScroll,
    newDocFlow: newDocFlow,
    defaultAppFlow: defaultAppFlow
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () {
    boot();
    if (pendingExternal) { var o = pendingExternal; pendingExternal = null; setTimeout(function () { openExternalFile(o); }, 400); }
  });
  else boot();
})();
