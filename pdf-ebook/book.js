/* ==========================================================================
   PDF 디지털 이북 — 책장 넘기기 뷰어 엔진 (book.js)
   앱(/pdf-ebook/)과 "단일 HTML 이북" 파일 양쪽에서 똑같이 씁니다.

   사용법
     FlipBook.mount(document.getElementById('book'), book, opts)
   book = { title, subtitle, pages:[dataURL...], aspect:0.7071,
            contact:{phone,kakao,home}, outline:[{title,page}], bookmarks:[{page,name}] }
   opts = { standalone, onClose, onShare, menu:[{em,label,run}], onBookmark }
   ========================================================================== */
(function (global) {
  'use strict';

  var SVG = {
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5 8 12l7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    zoomIn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2M11 8.5v5M8.5 11h5"/></svg>',
    zoomOut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2M8.5 11h5"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>'
  };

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

  function mount(root, book, opts) {
    opts = opts || {};
    var pages = book.pages || [];
    var n = pages.length;
    if (!n) { if (opts.onClose) opts.onClose(); return null; }

    var aspect = book.aspect || 0.7071;
    var narrow = function () { return global.innerWidth < 760; };
    /* 가로로 넓은 쪽(엑셀·파워포인트)은 두 쪽을 나란히 두면 너무 작아져서 한 쪽으로 보여 줍니다 */
    var mode = opts.mode || ((narrow() || aspect > 1.05) ? 'single' : 'spread');
    if (n === 1) mode = 'single';

    var state = { spread: 0, page: 0, zoom: 1, panX: 0, panY: 0, busy: false };

    /* ── 뼈대 ─────────────────────────────────────────────────────── */
    var wrap = h('div', 'fb');
    wrap.innerHTML =
      '<div class="fb-head">' +
        '<button class="fb-btn" data-a="close" aria-label="닫기">' + SVG.close + '</button>' +
        '<div class="fb-title"><b></b><span></span></div>' +
        '<button class="fb-btn" data-a="mode" title="1쪽 / 2쪽 보기"><span class="lb">2쪽</span></button>' +
        '<button class="fb-btn" data-a="pen" title="필기"><span class="pem">✏️</span><span class="lb">필기</span></button>' +
        '<button class="fb-btn" data-a="toc" aria-label="목차">' + SVG.list + '</button>' +
        '<button class="fb-btn" data-a="thumbs" aria-label="쪽 미리보기">' + SVG.grid + '</button>' +
        '<button class="fb-btn only-pc" data-a="zoomOut" aria-label="축소">' + SVG.zoomOut + '</button>' +
        '<button class="fb-btn only-pc" data-a="zoomIn" aria-label="확대">' + SVG.zoomIn + '</button>' +
        '<button class="fb-btn" data-a="full" aria-label="전체 화면">' + SVG.expand + '</button>' +
        '<button class="fb-btn" data-a="more" aria-label="더 보기">' + SVG.more + '</button>' +
      '</div>' +
      '<div class="fb-tools" hidden>' +
        '<div class="fb-trow">' +
          '<button class="fb-tbtn on" data-t="pen">✏️ 펜</button>' +
          '<button class="fb-tbtn" data-t="hl">🖍 형광펜</button>' +
          '<button class="fb-tbtn" data-t="text">🅣 메모</button>' +
          '<button class="fb-tbtn" data-t="er">🧽 지우개</button>' +
          '<span class="fb-tsep"></span>' +
          '<button class="fb-tbtn sq" data-t="undo" title="실행 취소">↶</button>' +
          '<button class="fb-tbtn sq" data-t="redo" title="다시 실행">↷</button>' +
        '</div>' +
        '<div class="fb-trow">' +
          '<span class="fb-colors">' +
            '<button class="fb-col on" data-c="#1f2933" style="--c:#1f2933" aria-label="검정"></button>' +
            '<button class="fb-col" data-c="#e53935" style="--c:#e53935" aria-label="빨강"></button>' +
            '<button class="fb-col" data-c="#1e64d8" style="--c:#1e64d8" aria-label="파랑"></button>' +
            '<button class="fb-col" data-c="#159a4b" style="--c:#159a4b" aria-label="초록"></button>' +
            '<button class="fb-col" data-c="#ffd60a" style="--c:#ffd60a" aria-label="형광노랑"></button>' +
            '<button class="fb-col" data-c="#ff5fa2" style="--c:#ff5fa2" aria-label="형광분홍"></button>' +
          '</span>' +
          '<span class="fb-tsep"></span>' +
          '<button class="fb-tbtn" data-t="thin">얇게</button>' +
          '<button class="fb-tbtn on" data-t="mid">보통</button>' +
          '<button class="fb-tbtn" data-t="thick">굵게</button>' +
        '</div>' +
        '<div class="fb-trow">' +
          '<button class="fb-tbtn" data-t="save">💾 필기 저장</button>' +
          '<button class="fb-tbtn" data-t="exp">📤 내보내기</button>' +
          '<button class="fb-tbtn" data-t="imp">📥 불러오기</button>' +
          '<button class="fb-tbtn danger" data-t="clear">🗑 이 쪽 지우기</button>' +
        '</div>' +
      '</div>' +
      '<div class="fb-stage">' +
        '<button class="fb-arrow prev" data-a="prev" aria-label="이전 쪽">' + SVG.prev + '</button>' +
        '<div class="fb-book">' +
          '<div class="fb-page fb-left"></div>' +
          '<div class="fb-page fb-right"></div>' +
          '<div class="fb-spine"></div>' +
          '<div class="fb-leaf"><div class="fb-face front"></div><div class="fb-face back"></div></div>' +
          '<div class="fb-single"></div>' +
          '<canvas class="fb-ink left"></canvas>' +
          '<canvas class="fb-ink right"></canvas>' +
        '</div>' +
        '<button class="fb-arrow next" data-a="next" aria-label="다음 쪽">' + SVG.next + '</button>' +
        '<div class="fb-toast"></div>' +
      '</div>' +
      '<div class="fb-foot"><div class="fb-row">' +
        '<input class="fb-range" type="range" min="1" value="1" step="1" aria-label="쪽 이동">' +
        '<div class="fb-count"><b>1</b> / ' + n + '</div>' +
        '<input class="fb-jump" type="number" min="1" max="' + n + '" inputmode="numeric" aria-label="쪽 번호">' +
      '</div></div>' +
      '<div class="fb-drawer" data-dw="thumbs"><div class="fb-dw-head"><b>쪽 미리보기</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"><div class="fb-thumbs"></div></div></div>' +
      '<div class="fb-drawer" data-dw="toc"><div class="fb-dw-head"><b>목차 · 책갈피</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"></div></div>' +
      '<div class="fb-drawer" data-dw="more"><div class="fb-dw-head"><b>더 보기</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"><div class="fb-list"></div></div></div>' +
      '<div class="fb-drawer" data-dw="info"><div class="fb-dw-head"><b>이북 정보</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"></div></div>';

    root.innerHTML = '';
    root.appendChild(wrap);

    var $ = function (sel) { return wrap.querySelector(sel); };
    var stage = $('.fb-stage');
    var bookEl = $('.fb-book');
    var leftEl = $('.fb-left');
    var rightEl = $('.fb-right');
    var leaf = $('.fb-leaf');
    var singleEl = $('.fb-single');
    var range = $('.fb-range');
    var countEl = $('.fb-count');
    var jumpEl = $('.fb-jump');
    var toastEl = $('.fb-toast');
    var titleEl = $('.fb-title b');
    var subEl = $('.fb-title span');
    var inkLeft = $('.fb-ink.left');
    var inkRight = $('.fb-ink.right');

    /* ── 필기(잉크) 레이어 ─────────────────────────────────────────
       필기는 쪽마다 0~1 로 정규화한 좌표로 저장합니다. 그래서 화면 크기·
       확대·인쇄·단일 HTML 이북 어디에서든 같은 자리에 그려집니다. */
    var INK_FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
    var ink = {
      on: false,
      tool: 'pen',
      color: '#1f2933',
      width: 3.5,
      notes: (opts.notes && typeof opts.notes === 'object') ? opts.notes
             : (book.notes && typeof book.notes === 'object') ? book.notes : {},
      hist: {},
      hi: {},
      drawing: null,
      dragText: null,
      eraseOn: false,
      erasePage: 0,
      eraseBefore: null,
      saveTimer: 0
    };

    function inkOf(p) {
      var it = ink.notes[p];
      if (!it) { it = ink.notes[p] = { strokes: [], texts: [] }; }
      if (!it.strokes) it.strokes = [];
      if (!it.texts) it.texts = [];
      return it;
    }
    function inkHas(p) {
      var it = ink.notes[p];
      return !!(it && ((it.strokes && it.strokes.length) || (it.texts && it.texts.length)));
    }
    function inkPageCount() {
      var c = 0;
      Object.keys(ink.notes).forEach(function (k) { if (inkHas(Number(k))) c++; });
      return c;
    }
    function snapOf(p) { var it = inkOf(p); return JSON.stringify({ s: it.strokes, t: it.texts }); }
    function restoreSnap(p, json) {
      try {
        var o = JSON.parse(json);
        ink.notes[p] = { strokes: o.s || [], texts: o.t || [] };
      } catch (e) {}
    }
    function commitWith(p, before) {
      var arr = ink.hist[p];
      if (!arr) { arr = ink.hist[p] = [before]; ink.hi[p] = 0; }
      var i = ink.hi[p] == null ? arr.length - 1 : ink.hi[p];
      arr = arr.slice(0, i + 1);
      arr.push(snapOf(p));
      if (arr.length > 60) arr.shift();
      ink.hist[p] = arr;
      ink.hi[p] = arr.length - 1;
      scheduleSave();
    }
    function undoInk() {
      var p = state.page;
      var arr = ink.hist[p] || (ink.hist[p] = [snapOf(p)]);
      var i = ink.hi[p] == null ? arr.length - 1 : ink.hi[p];
      if (i <= 0) { toast('되돌릴 필기가 없습니다'); return; }
      ink.hi[p] = i - 1;
      restoreSnap(p, arr[i - 1]);
      redrawInk();
      scheduleSave();
    }
    function redoInk() {
      var p = state.page;
      var arr = ink.hist[p];
      if (!arr) { toast('다시 실행할 필기가 없습니다'); return; }
      var i = ink.hi[p] == null ? arr.length - 1 : ink.hi[p];
      if (i >= arr.length - 1) { toast('다시 실행할 필기가 없습니다'); return; }
      ink.hi[p] = i + 1;
      restoreSnap(p, arr[i + 1]);
      redrawInk();
      scheduleSave();
    }

    function scheduleSave() {
      clearTimeout(ink.saveTimer);
      ink.saveTimer = setTimeout(flushNotes, 600);
    }
    function flushNotes(quiet) {
      clearTimeout(ink.saveTimer);
      ink.saveTimer = 0;
      Object.keys(ink.notes).forEach(function (k) {
        if (!inkHas(Number(k))) delete ink.notes[k];
      });
      if (opts.onNotesChange) {
        try { opts.onNotesChange(ink.notes, inkPageCount()); } catch (e) {}
      }
      if (!quiet) return inkPageCount();
    }

    function fitCanvas(cv) {
      var r = cv.getBoundingClientRect();
      var dpr = Math.min(2, global.devicePixelRatio || 1);
      var w = Math.max(1, Math.round(r.width * dpr));
      var hh = Math.max(1, Math.round(r.height * dpr));
      if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    }

    function drawInkOn(g, page, W, H) {
      if (!inkHas(page)) return;
      var it = ink.notes[page];
      (it.strokes || []).forEach(function (s) {
        var pts = s.p || [];
        if (pts.length < 2) return;
        g.save();
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = s.c || '#1f2933';
        var lw = (s.w || 3) * W / 1000;
        if (s.t === 'hl') {
          g.globalAlpha = 0.34;
          g.lineWidth = Math.max(lw * 3.2, 10 * W / 1000);
          g.lineCap = 'butt';
        } else {
          g.globalAlpha = 1;
          g.lineWidth = Math.max(lw, 1.1);
        }
        g.beginPath();
        g.moveTo(pts[0] * W, pts[1] * H);
        for (var i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * W, pts[i + 1] * H);
        if (pts.length === 2) g.lineTo(pts[0] * W + 0.1, pts[1] * H + 0.1);
        g.stroke();
        g.restore();
      });
      (it.texts || []).forEach(function (t) {
        var fs = Math.max(9, (t.s || 0.032) * H);
        g.save();
        g.fillStyle = t.c || '#1f2933';
        g.font = '600 ' + fs + 'px ' + INK_FONT;
        g.textBaseline = 'top';
        String(t.text || '').split('\n').forEach(function (ln, i) {
          g.fillText(ln, t.x * W, t.y * H + i * fs * 1.25);
        });
        g.restore();
      });
    }

    function drawPage(cv, page) {
      fitCanvas(cv);
      var g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      if (page < 0 || page >= n) return;
      drawInkOn(g, page, cv.width, cv.height);
    }
    function redrawInk() {
      if (isSpread()) {
        drawPage(inkLeft, leftOf(state.spread));
        drawPage(inkRight, rightOf(state.spread));
        inkRight.style.display = '';
      } else {
        drawPage(inkLeft, state.page);
        inkRight.style.display = 'none';
      }
    }
    function drawIncremental(cv, stroke, from) {
      var g = cv.getContext('2d');
      var W = cv.width, H = cv.height;
      var pts = stroke.p;
      if (pts.length < 4) return;
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = stroke.c;
      var lw = (stroke.w || 3) * W / 1000;
      if (stroke.t === 'hl') { g.globalAlpha = 0.34; g.lineWidth = Math.max(lw * 3.2, 10 * W / 1000); g.lineCap = 'butt'; }
      else { g.lineWidth = Math.max(lw, 1.1); }
      g.beginPath();
      g.moveTo(pts[from] * W, pts[from + 1] * H);
      for (var i = from + 2; i < pts.length; i += 2) g.lineTo(pts[i] * W, pts[i + 1] * H);
      g.stroke();
      g.restore();
    }

    function inkPos(e, cv) {
      var r = cv.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))),
        y: Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)))
      };
    }
    function pageOfCanvas(cv) {
      if (!isSpread()) return state.page;
      return cv === inkRight ? rightOf(state.spread) : leftOf(state.spread);
    }
    function hitText(it, pos, cv) {
      for (var i = (it.texts || []).length - 1; i >= 0; i--) {
        var t = it.texts[i];
        var fs = (t.s || 0.032);
        var lines = String(t.text || '').split('\n');
        var hgt = lines.length * fs * 1.25;
        var wNorm = 0;
        for (var j = 0; j < lines.length; j++) {
          wNorm = Math.max(wNorm, (lines[j].length * fs * 0.62 * cv.height) / Math.max(1, cv.width));
        }
        if (pos.x >= t.x - 0.015 && pos.x <= t.x + wNorm + 0.015 &&
            pos.y >= t.y - 0.012 && pos.y <= t.y + hgt + 0.012) return t;
      }
      return null;
    }
    function eraseAt(it, pos, cv) {
      var changed = false;
      var rx = 14 / Math.max(1, cv.width), ry = 14 / Math.max(1, cv.height);
      for (var i = it.strokes.length - 1; i >= 0; i--) {
        var pts = it.strokes[i].p || [];
        for (var j = 0; j < pts.length; j += 2) {
          if (Math.abs(pts[j] - pos.x) < rx * 1.5 && Math.abs(pts[j + 1] - pos.y) < ry * 1.5) {
            it.strokes.splice(i, 1); changed = true; break;
          }
        }
      }
      for (var k = (it.texts || []).length - 1; k >= 0; k--) {
        var t = it.texts[k];
        if (Math.abs(t.x - pos.x) < 0.07 && Math.abs(t.y - pos.y) < 0.035) {
          it.texts.splice(k, 1); changed = true;
        }
      }
      return changed;
    }

    function bindInk(cv) {
      if (!cv) return;
      cv.addEventListener('pointerdown', function (e) {
        if (!ink.on) return;
        e.preventDefault();
        e.stopPropagation();
        var p = pageOfCanvas(cv);
        if (p < 0 || p >= n) return;
        try { cv.setPointerCapture(e.pointerId); } catch (err) {}
        var pos = inkPos(e, cv);
        var it = inkOf(p);
        if (ink.tool === 'text') {
          var hit = hitText(it, pos, cv);
          if (hit) {
            ink.dragText = { page: p, item: hit, dx: hit.x - pos.x, dy: hit.y - pos.y, moved: false, before: snapOf(p) };
            return;
          }
          askText('메모 입력', '', function (v) {
            if (v == null) return;
            var txt = String(v).trim();
            if (!txt) return;
            var before = snapOf(p);
            it.texts.push({
              x: +pos.x.toFixed(4), y: +pos.y.toFixed(4), text: txt,
              c: ink.color, s: +Math.max(0.02, ink.width * 0.011).toFixed(4)
            });
            commitWith(p, before);
            redrawInk();
            toast('메모를 넣었습니다 — ‘메모’ 도구로 끌어 옮길 수 있어요');
          });
          return;
        }
        if (ink.tool === 'er') {
          ink.eraseOn = true;
          ink.erasePage = p;
          ink.eraseBefore = snapOf(p);
          if (eraseAt(it, pos, cv)) redrawInk();
          return;
        }
        var before = snapOf(p);
        var stroke = {
          t: ink.tool === 'hl' ? 'hl' : 'pen',
          c: ink.color, w: ink.width,
          p: [+pos.x.toFixed(4), +pos.y.toFixed(4)]
        };
        it.strokes.push(stroke);
        ink.drawing = { page: p, stroke: stroke, cv: cv, before: before };
      });

      cv.addEventListener('pointermove', function (e) {
        if (!ink.on) return;
        var pos;
        if (ink.drawing) {
          e.preventDefault();
          pos = inkPos(e, cv);
          var pts = ink.drawing.stroke.p;
          var lx = pts[pts.length - 2], ly = pts[pts.length - 1];
          if (Math.abs(pos.x - lx) * cv.width < 1.2 && Math.abs(pos.y - ly) * cv.height < 1.2) return;
          var from = pts.length - 2;
          pts.push(+pos.x.toFixed(4), +pos.y.toFixed(4));
          drawIncremental(cv, ink.drawing.stroke, from);
          return;
        }
        if (ink.dragText) {
          e.preventDefault();
          pos = inkPos(e, cv);
          var d = ink.dragText;
          d.item.x = +Math.min(0.97, Math.max(0, pos.x + d.dx)).toFixed(4);
          d.item.y = +Math.min(0.97, Math.max(0, pos.y + d.dy)).toFixed(4);
          d.moved = true;
          redrawInk();
          return;
        }
        if (ink.eraseOn) {
          e.preventDefault();
          pos = inkPos(e, cv);
          if (eraseAt(inkOf(ink.erasePage), pos, cv)) redrawInk();
        }
      });

      var end = function (e) {
        if (!ink.on) return;
        if (ink.drawing) {
          var d = ink.drawing;
          ink.drawing = null;
          commitWith(d.page, d.before);
          redrawInk();
        }
        if (ink.dragText) {
          var t = ink.dragText;
          ink.dragText = null;
          if (t.moved) commitWith(t.page, t.before);
        }
        if (ink.eraseOn) {
          ink.eraseOn = false;
          commitWith(ink.erasePage, ink.eraseBefore);
        }
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
      cv.addEventListener('dblclick', function (e) {
        if (!ink.on || ink.tool !== 'text') return;
        var p = pageOfCanvas(cv);
        var it = inkOf(p);
        var hit = hitText(it, inkPos(e, cv), cv);
        if (!hit) return;
        var before = snapOf(p);
        askText('메모 고치기', hit.text, function (v) {
          if (v == null) return;
          hit.text = String(v).trim() || hit.text;
          commitWith(p, before);
          redrawInk();
        });
      });
    }
    bindInk(inkLeft);
    bindInk(inkRight);

    function toggleInk(force) {
      ink.on = force == null ? !ink.on : !!force;
      wrap.classList.toggle('inking', ink.on);
      var btn = wrap.querySelector('[data-a="pen"]');
      if (btn) btn.classList.toggle('on', ink.on);
      var tools = wrap.querySelector('.fb-tools');
      tools.hidden = !ink.on;
      if (ink.on) {
        closeDrawers();
        if (state.zoom > 1.01) setZoom(1);
        layout();
        redrawInk();
        toast('필기 모드 — 그리면 자동 저장됩니다. 손가락을 떼면 다음 쪽으로 넘길 수 있어요');
      } else {
        flushNotes();
        redrawInk();
      }
    }

    function setTool(t) {
      ink.tool = t;
      Array.prototype.forEach.call(
        wrap.querySelectorAll('[data-t="pen"],[data-t="hl"],[data-t="text"],[data-t="er"]'),
        function (b) { b.classList.toggle('on', b.getAttribute('data-t') === t); }
      );
    }
    function setWidth(w, btnLabel) {
      ink.width = w;
      Array.prototype.forEach.call(wrap.querySelectorAll('[data-t="thin"],[data-t="mid"],[data-t="thick"]'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-t') === btnLabel);
      });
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
      }, 300);
    }

    function exportNotes() {
      flushNotes(true);
      var data = {
        format: 'pdf-ebook-notes', version: 1,
        book: book.title || '', pages: n,
        exportedAt: new Date().toISOString(),
        notes: ink.notes
      };
      var name = String(book.title || '이북').replace(/[\\/:*?"<>|\n\r\t]/g, ' ').trim().slice(0, 40) || '이북';
      downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), name + '-필기.json');
      toast('필기 ' + inkPageCount() + '쪽을 파일로 내보냈습니다');
    }

    function importNotes() {
      var inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json';
      inp.style.display = 'none';
      document.body.appendChild(inp);
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) { document.body.removeChild(inp); return; }
        var fr = new FileReader();
        fr.onload = function () {
          document.body.removeChild(inp);
          var data = null;
          try { data = JSON.parse(String(fr.result || '')); } catch (e) {}
          var notes = data && data.notes;
          if (!notes || typeof notes !== 'object') { toast('이 앱에서 내보낸 필기 파일이 아닙니다'); return; }
          askChoice('필기를 불러옵니다', [
            { k: 'merge', label: '이어 붙이기', sub: '지금 필기 위에 더합니다' },
            { k: 'replace', label: '덮어쓰기', sub: '지금 필기를 모두 지우고 불러옵니다' }
          ], function (k) {
            if (!k) return;
            if (k === 'replace') ink.notes = {};
            Object.keys(notes).forEach(function (p) {
              var src = notes[p];
              if (!src) return;
              var dst = inkOf(Number(p));
              if (k === 'merge' && (dst.strokes.length || dst.texts.length)) {
                dst.strokes = dst.strokes.concat(src.strokes || []);
                dst.texts = dst.texts.concat(src.texts || []);
              } else {
                ink.notes[p] = { strokes: (src.strokes || []).slice(), texts: (src.texts || []).slice() };
              }
            });
            ink.hist = {};
            ink.hi = {};
            redrawInk();
            flushNotes();
            toast('필기 ' + inkPageCount() + '쪽을 불러왔습니다');
          });
        };
        fr.readAsText(f);
      });
      inp.click();
    }

    function clearPageInk() {
      var p = state.page;
      if (!inkHas(p)) { toast('이 쪽에 지울 필기가 없습니다'); return; }
      askChoice('이 쪽 필기를 지울까요?', [
        { k: 'yes', label: '지우기', sub: '이 쪽에 그린 펜·형광펜·메모를 모두 지웁니다' }
      ], function (k) {
        if (!k) return;
        var before = snapOf(p);
        ink.notes[p] = { strokes: [], texts: [] };
        commitWith(p, before);
        redrawInk();
        toast((p + 1) + '쪽 필기를 지웠습니다 (실행 취소로 되돌릴 수 있어요)');
      });
    }

    titleEl.textContent = book.title || '나의 이북';
    subEl.textContent = book.subtitle || (n + '쪽');
    if (opts.standalone) {
      var cb = $('[data-a="close"]');
      if (cb) cb.style.display = 'none';
    }

    /* ── 쪽 계산 ──────────────────────────────────────────────────── */
    function totalSpreads() { return 1 + Math.ceil((n - 1) / 2); }
    function leftOf(s) { return s === 0 ? -1 : 2 * s - 1; }
    function rightOf(s) { return 2 * s; }
    function srcOf(i) { return (i >= 0 && i < n) ? pages[i] : null; }
    function spreadOfPage(p) { return p <= 0 ? 0 : Math.ceil(p / 2); }

    /* ── 화면 배치 ────────────────────────────────────────────────── */
    function isSpread() { return mode === 'spread' && n > 1; }

    /* 잉크 캔버스 크기를 책 크기에 맞춘다 */
    function sizeInk() {
      [inkLeft, inkRight].forEach(function (cv) { if (cv) fitCanvas(cv); });
    }

    function layout() {
      var r = stage.getBoundingClientRect();
      var cols = isSpread() ? 2 : 1;
      var narrowPx = global.innerWidth < 760;
      var maxW = r.width - (narrowPx ? 20 : 96);
      var maxH = r.height - (narrowPx ? 12 : 24);
      if (maxW < 60 || maxH < 60) return;
      var pageW = Math.min(maxW / cols, maxH * aspect);
      var pageH = pageW / aspect;
      bookEl.style.width = Math.round(pageW * cols) + 'px';
      bookEl.style.height = Math.round(pageH) + 'px';
      bookEl.classList.toggle('single', !isSpread());
      inkRight.style.display = isSpread() ? '' : 'none';
      sizeInk();
      applyZoom();
      redrawInk();
    }

    function applyZoom() {
      bookEl.style.transform =
        'scale(' + state.zoom + ') translate(' + state.panX + 'px,' + state.panY + 'px)';
      bookEl.classList.toggle('zoomed', state.zoom > 1.01);
    }

    function setSide(which, src) {
      var el = which === 'left' ? leftEl : rightEl;
      var img = el.querySelector('img');
      if (!src) {
        el.style.visibility = isSpread() ? 'visible' : 'hidden';
        el.style.background = '#e9e2d4';
        if (img) img.style.display = 'none';
        return;
      }
      el.style.visibility = 'visible';
      el.style.background = '#fff';
      if (!img) { img = document.createElement('img'); img.alt = ''; el.appendChild(img); }
      img.style.display = 'block';
      if (img.getAttribute('src') !== src) img.src = src;
    }

    var aShot = null;
    function paintSingle(page) {
      aShot = h('div', 'shot');
      aShot.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1), opacity .34s';
      aShot.style.backgroundImage = 'url("' + pages[page] + '")';
      aShot.style.backgroundSize = 'contain';
      aShot.style.backgroundPosition = 'center';
      aShot.style.backgroundRepeat = 'no-repeat';
      aShot.style.backgroundColor = '#fff';
      singleEl.innerHTML = '';
      singleEl.appendChild(aShot);
    }

    function paint(page) {
      state.page = Math.max(0, Math.min(n - 1, page));
      if (isSpread()) {
        state.spread = spreadOfPage(state.page);
        setSide('left', srcOf(leftOf(state.spread)));
        setSide('right', srcOf(rightOf(state.spread)));
        leftEl.style.display = '';
        rightEl.style.display = '';
        leaf.classList.remove('on', 'moving');
      } else {
        if (!aShot) paintSingle(state.page);
        leftEl.style.display = 'none';
        rightEl.style.display = 'none';
      }
      range.value = String(state.page + 1);
      countEl.innerHTML = '<b>' + (state.page + 1) + '</b> / ' + n;
      jumpEl.value = '';
      jumpEl.placeholder = String(state.page + 1);
      var cur = wrap.querySelector('.fb-thumb.cur');
      if (cur) cur.classList.remove('cur');
      var th = wrap.querySelector('.fb-thumb[data-p="' + state.page + '"]');
      if (th) { th.classList.add('cur'); }
      wrap.querySelector('[data-a="prev"]').disabled = state.page <= 0;
      wrap.querySelector('[data-a="next"]').disabled = state.page >= n - 1;
      if (isSpread()) updateArrows();
      redrawInk();
    }

    function updateArrows() {
      var p = wrap.querySelector('[data-a="prev"]');
      var q = wrap.querySelector('[data-a="next"]');
      p.disabled = state.spread <= 0;
      q.disabled = state.spread >= totalSpreads() - 1;
    }

    /* ── 넘기기 ──────────────────────────────────────────────────── */
    function next() {
      if (state.busy) return;
      if (isSpread() && state.spread < totalSpreads() - 1) return flip(1);
      if (!isSpread() && state.page < n - 1) return slide(1);
      if (state.page < n - 1) { state.page = n - 1; paint(state.page); }
    }
    function prev() {
      if (state.busy) return;
      if (isSpread() && state.spread > 0) return flip(-1);
      if (!isSpread() && state.page > 0) return slide(-1);
      if (state.page > 0) { state.page = 0; paint(0); }
    }

    function flip(dir) {
      state.busy = true;
      var ns = state.spread + dir;
      var front = dir > 0 ? srcOf(rightOf(state.spread)) : srcOf(rightOf(ns));
      var back = dir > 0 ? srcOf(leftOf(ns)) : srcOf(leftOf(state.spread));
      var underLeft = dir > 0 ? srcOf(leftOf(state.spread)) : srcOf(leftOf(ns));
      var underRight = dir > 0 ? srcOf(rightOf(ns)) : srcOf(rightOf(state.spread));

      setSide('left', underLeft);
      setSide('right', underRight);
      var f = leaf.querySelector('.front');
      var b = leaf.querySelector('.back');
      f.innerHTML = front ? '<img alt="" src="' + front + '">' : '';
      b.innerHTML = back ? '<img alt="" src="' + back + '">' : '';
      f.style.background = front ? '#fff' : '#e9e2d4';
      b.style.background = back ? '#fff' : '#e9e2d4';

      leaf.classList.add('on', 'moving');
      leaf.style.transition = 'none';
      leaf.style.transform = 'rotateY(' + (dir > 0 ? '0deg' : '-180deg') + ')';
      void leaf.offsetWidth;
      leaf.style.transition = 'transform .68s cubic-bezier(.42,.05,.3,1)';
      leaf.style.transform = 'rotateY(' + (dir > 0 ? '-180deg' : '0deg') + ')';

      var done = function () {
        leaf.removeEventListener('transitionend', done);
        state.spread = ns;
        state.page = Math.min(n - 1, Math.max(0, dir > 0 ? rightOf(ns) : rightOf(ns)));
        setSide('left', srcOf(leftOf(ns)));
        setSide('right', srcOf(rightOf(ns)));
        leaf.classList.remove('on', 'moving');
        leaf.style.transition = 'none';
        leaf.style.transform = 'rotateY(0deg)';
        state.busy = false;
        paint(state.page);
      };
      leaf.addEventListener('transitionend', done);
      setTimeout(function () { if (state.busy) done(); }, 900);
    }

    function slide(dir) {
      state.busy = true;
      var to = state.page + dir;
      if (to < 0 || to >= n) { state.busy = false; return; }
      var cur = aShot;
      var nx = h('div', 'shot');
      nx.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1)';
      nx.style.backgroundImage = 'url("' + pages[to] + '")';
      nx.style.backgroundSize = 'contain';
      nx.style.backgroundPosition = 'center';
      nx.style.backgroundRepeat = 'no-repeat';
      nx.style.backgroundColor = '#fff';
      nx.style.transform = 'translateX(' + (dir > 0 ? '100%' : '-100%') + ')';
      singleEl.appendChild(nx);
      void nx.offsetWidth;
      if (cur) cur.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1)';
      if (cur) cur.style.transform = 'translateX(' + (dir > 0 ? '-100%' : '100%') + ')';
      nx.style.transform = 'translateX(0)';
      var done = function () {
        setTimeout(function () {
          state.page = to;
          singleEl.innerHTML = '';
          aShot = nx;
          nx.style.transition = 'none';
          nx.style.transform = 'none';
          singleEl.appendChild(nx);
          state.busy = false;
          paint(to);
        }, 20);
      };
      nx.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 500);
    }

    function jump(page) {
      if (state.busy) return;
      state.page = Math.max(0, Math.min(n - 1, page));
      if (isSpread()) {
        state.spread = spreadOfPage(state.page);
        setSide('left', srcOf(leftOf(state.spread)));
        setSide('right', srcOf(rightOf(state.spread)));
      } else {
        singleEl.innerHTML = '';
        aShot = null;
        paintSingle(state.page);
      }
      paint(state.page);
    }

    /* ── 확대 / 이동 ──────────────────────────────────────────────── */
    function setZoom(z) {
      state.zoom = Math.max(1, Math.min(3, Math.round(z * 100) / 100));
      if (state.zoom === 1) { state.panX = 0; state.panY = 0; }
      applyZoom();
    }

    /* ── 서랍 ────────────────────────────────────────────────────── */
    function closeDrawers() {
      Array.prototype.forEach.call(wrap.querySelectorAll('.fb-drawer'), function (d) {
        d.classList.remove('on');
      });
    }
    function openDrawer(name) {
      var d = wrap.querySelector('.fb-drawer[data-dw="' + name + '"]');
      if (!d) return;
      var on = d.classList.contains('on');
      closeDrawers();
      if (!on) d.classList.add('on');
    }

    function buildThumbs() {
      var box = wrap.querySelector('.fb-thumbs');
      if (box.getAttribute('data-built') === '1') return;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < n; i++) {
        var b = h('button', 'fb-thumb');
        b.setAttribute('data-p', String(i));
        b.innerHTML = '<img loading="lazy" alt="' + (i + 1) + '쪽" src="' + pages[i] + '"><i>' + (i + 1) + '</i>';
        frag.appendChild(b);
      }
      box.appendChild(frag);
      box.setAttribute('data-built', '1');
    }

    function buildToc() {
      var body = wrap.querySelector('.fb-drawer[data-dw="toc"] .fb-dw-body');
      var outline = book.outline || [];
      var marks = book.bookmarks || [];
      var html = '';
      if (outline.length) {
        html += '<div class="fb-sec">PDF 목차</div><div class="fb-list">';
        outline.forEach(function (o) {
          html += '<button class="fb-item" data-go="' + (o.page || 0) + '">' +
            '<span class="em">📄</span><span class="nm">' + esc(o.title) + '</span>' +
            '<small>p.' + ((o.page || 0) + 1) + '</small></button>';
        });
        html += '</div>';
      }
      html += '<div class="fb-sec">책갈피</div><div class="fb-list" data-marks>';
      if (!marks.length) {
        html += '<div class="fb-empty">아직 책갈피가 없습니다. ‘더 보기 → 책갈피’로 지금 보는 쪽을 저장해 두세요.</div>';
      } else {
        marks.slice().sort(function (a, b) { return a.page - b.page; }).forEach(function (m) {
          html += '<button class="fb-item" data-go="' + m.page + '">' +
            '<span class="em">🔖</span><span class="nm">' + esc(m.name) + '</span>' +
            '<small>p.' + (m.page + 1) + '</small></button>';
        });
      }
      html += '</div>';
      body.innerHTML = html;
    }

    function buildInfo() {
      var body = wrap.querySelector('.fb-drawer[data-dw="info"] .fb-dw-body');
      var c = book.contact || {};
      var html = '<div class="fb-kv"><span class="k">제목</span><span class="v">' + esc(book.title || '-') + '</span></div>';
      if (book.subtitle) html += '<div class="fb-kv"><span class="k">부제</span><span class="v">' + esc(book.subtitle) + '</span></div>';
      html += '<div class="fb-kv"><span class="k">쪽수</span><span class="v">' + n + '쪽</span></div>';
      if (book.date) html += '<div class="fb-kv"><span class="k">만든 날</span><span class="v">' + esc(book.date) + '</span></div>';
      if (c.phone) html += '<div class="fb-kv"><span class="k">전화</span><span class="v"><a href="tel:' + esc(String(c.phone).replace(/[^0-9+]/g, '')) + '">' + esc(c.phone) + '</a></span></div>';
      if (c.home) html += '<div class="fb-kv"><span class="k">홈페이지</span><span class="v"><a href="' + esc(c.home) + '" target="_blank" rel="noopener">' + esc(c.home) + '</a></span></div>';
      if (c.kakao) html += '<div class="fb-kv"><span class="k">카톡</span><span class="v"><a href="' + esc(c.kakao) + '" target="_blank" rel="noopener">' + esc(c.kakao) + '</a></span></div>';
      var btns = '';
      if (c.phone) btns += '<a href="tel:' + esc(String(c.phone).replace(/[^0-9+]/g, '')) + '">📞 전화 걸기</a>';
      if (c.kakao) btns += '<a href="' + esc(c.kakao) + '" target="_blank" rel="noopener">💬 카카오톡</a>';
      if (c.home) btns += '<a href="' + esc(c.home) + '" target="_blank" rel="noopener">🌐 홈페이지</a>';
      if (btns) html += '<div class="fb-contact">' + btns + '</div>';
      body.innerHTML = html;
    }

    function buildMore() {
      var box = wrap.querySelector('.fb-drawer[data-dw="more"] .fb-list');
      var items = [];
      items.push({
        em: '🔖', label: '이 쪽 책갈피',
        run: function () { toggleBookmark(); }
      });
      items.push({
        em: '📑', label: '목차 · 책갈피',
        run: function () { buildToc(); openDrawer('toc'); }
      });
      items.push({
        em: '🖨️', label: '인쇄 · PDF로 저장',
        run: function () { printBook(); }
      });
      items.push({
        em: '✏️', label: ink.on ? '필기 끄기' : '필기 켜기',
        run: function () { toggleInk(); }
      });
      items.push({
        em: '🖥️', label: '전체 화면',
        run: function () {
          try {
            if (!document.fullscreenElement) {
              var pr = wrap.requestFullscreen ? wrap.requestFullscreen() : null;
              if (pr && pr.catch) pr.catch(function () {});
            } else document.exitFullscreen();
          } catch (err) { toast('전체 화면을 켤 수 없는 화면입니다'); }
        }
      });
      (opts.menu || []).forEach(function (m) { items.push(m); });
      items.push({
        em: 'ℹ️', label: '이북 정보',
        run: function () { buildInfo(); openDrawer('info'); }
      });
      box.innerHTML = items.map(function (m, i) {
        return '<button class="fb-item" data-mi="' + i + '"><span class="em">' + m.em +
          '</span><span class="nm">' + esc(m.label) + '</span></button>';
      }).join('');
      box.onclick = function (e) {
        var b = e.target.closest('[data-mi]');
        if (!b) return;
        var m = items[Number(b.getAttribute('data-mi'))];
        closeDrawers();
        if (m && m.run) setTimeout(function () { m.run(); }, 60);
      };
    }

    function toggleBookmark() {
      book.bookmarks = book.bookmarks || [];
      var page = state.page;
      var body = wrap.querySelector('.fb-drawer[data-dw="toc"] .fb-dw-body');
      var idx = -1;
      book.bookmarks.forEach(function (m, i) { if (m.page === page) idx = i; });
      if (idx >= 0) {
        book.bookmarks.splice(idx, 1);
        if (opts.onBookmark) opts.onBookmark(book.bookmarks);
        buildToc();
        toast((page + 1) + '쪽 책갈피를 지웠습니다');
        return;
      }
      var def = (page + 1) + '쪽';
      askText('책갈피 이름', def, function (name) {
        if (name == null) return;
        name = String(name).trim() || def;
        book.bookmarks.push({ page: page, name: name });
        if (opts.onBookmark) opts.onBookmark(book.bookmarks);
        buildToc();
        toast('‘' + name + '’ 책갈피를 저장했습니다');
      });
    }

    /* 고르기 창 (필기 불러오기·쪽 지우기 확인) */
    function askChoice(title, options, cb) {
      var box = h('div', 'fb-ask');
      var html = '<div class="fb-ask-card"><b>' + esc(title) + '</b>';
      options.forEach(function (o, i) {
        html += '<button class="fb-opt" data-opt="' + i + '">' +
          '<span class="nm">' + esc(o.label) + '</span>' +
          (o.sub ? '<span class="sb">' + esc(o.sub) + '</span>' : '') + '</button>';
      });
      html += '<div class="fb-ask-row"><button class="fb-btn" data-opt="-1">취소</button></div></div>';
      box.innerHTML = html;
      wrap.appendChild(box);
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-opt]');
        if (!b) { if (e.target === box) { cleanup(); cb(null); } return; }
        var i = Number(b.getAttribute('data-opt'));
        cleanup();
        cb(i < 0 ? null : options[i].k);
      });
      function cleanup() { if (box.parentNode) box.parentNode.removeChild(box); }
    }

    /* 안드로이드 WebView에는 window.prompt 가 없어 직접 입력창을 띄웁니다 */
    function askText(title, value, cb) {
      var old = wrap.querySelector('.fb-ask');
      if (old) old.parentNode.removeChild(old);
      var box = h('div', 'fb-ask');
      box.innerHTML = '<div class="fb-ask-card"><b>' + esc(title) + '</b>' +
        '<input type="text" maxlength="40" value="' + esc(value) + '">' +
        '<div class="fb-ask-row"><button class="fb-btn" data-x="no">취소</button>' +
        '<button class="fb-btn on" data-x="ok">저장</button></div></div>';
      wrap.appendChild(box);
      var input = box.querySelector('input');
      setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 30);
      var close = function (ok) {
        var v = ok ? input.value : null;
        box.parentNode && box.parentNode.removeChild(box);
        cb(v);
      };
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-x]');
        if (b) close(b.getAttribute('data-x') === 'ok');
        else if (e.target === box) close(false);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); close(true); }
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
      });
    }

    /* 인쇄·PDF 저장 — 필기까지 종이 위에 함께 찍히도록 그림을 합칩니다 */
    function composedPage(i) {
      return new Promise(function (res) {
        var out = document.createElement('img');
        out.alt = (i + 1) + '쪽';
        if (!inkHas(i)) { out.src = pages[i]; res(out); return; }
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas');
          c.width = img.naturalWidth || 1000;
          c.height = img.naturalHeight || Math.round(1000 / aspect);
          var g = c.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, c.width, c.height);
          g.drawImage(img, 0, 0, c.width, c.height);
          drawInkOn(g, i, c.width, c.height);
          out.src = c.toDataURL('image/png');
          res(out);
        };
        img.onerror = function () { out.src = pages[i]; res(out); };
        img.src = pages[i];
      });
    }

    function printBook() {
      var old = document.getElementById('fb-print');
      if (old) old.parentNode.removeChild(old);
      flushNotes(true);
      var jobs = [];
      for (var i = 0; i < n; i++) jobs.push(composedPage(i));
      Promise.all(jobs).then(function (els) {
        var box = h('div', '');
        box.id = 'fb-print';
        els.forEach(function (el) {
          var p = h('div', 'pp');
          p.appendChild(el);
          box.appendChild(p);
        });
        document.body.appendChild(box);
        var clean = function () {
          var b = document.getElementById('fb-print');
          if (b) b.parentNode.removeChild(b);
        };
        global.addEventListener('afterprint', clean, { once: true });
        setTimeout(function () { global.print(); }, 200);
        setTimeout(clean, 60000);
      });
    }

    var toastTimer = 0;
    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 2200);
    }

    /* ── 버튼 연결 ────────────────────────────────────────────────── */
    wrap.addEventListener('click', function (e) {
      var tb = e.target.closest('[data-t]');
      if (tb && tb.classList.contains('fb-tbtn')) {
        var k = tb.getAttribute('data-t');
        if (k === 'pen' || k === 'hl' || k === 'text' || k === 'er') setTool(k);
        else if (k === 'undo') undoInk();
        else if (k === 'redo') redoInk();
        else if (k === 'thin') setWidth(2, 'thin');
        else if (k === 'mid') setWidth(3.5, 'mid');
        else if (k === 'thick') setWidth(6, 'thick');
        else if (k === 'save') {
          var cnt = flushNotes(true);
          toast(book.id ? ('필기 ' + cnt + '쪽을 저장했습니다')
            : ('필기 ' + cnt + '쪽 — 이 이북은 기기에 저장되지 않아요. 📤 내보내기로 백업하세요'), 3600);
        }
        else if (k === 'exp') exportNotes();
        else if (k === 'imp') importNotes();
        else if (k === 'clear') clearPageInk();
        return;
      }
      var col = e.target.closest('.fb-col');
      if (col) {
        ink.color = col.getAttribute('data-c');
        Array.prototype.forEach.call(wrap.querySelectorAll('.fb-col'), function (b) {
          b.classList.toggle('on', b === col);
        });
        return;
      }
      var t = e.target.closest('[data-a]');
      if (t) {
        var a = t.getAttribute('data-a');
        if (a === 'close') { if (opts.onClose) opts.onClose(); return; }
        if (a === 'pen') { toggleInk(); return; }
        if (a === 'next') { next(); return; }
        if (a === 'prev') { prev(); return; }
        if (a === 'mode') {
          mode = isSpread() ? 'single' : 'spread';
          t.querySelector('.lb').textContent = mode === 'spread' ? '2쪽' : '1쪽';
          t.classList.toggle('on', mode === 'single');
          if (mode === 'single') {
            singleEl.innerHTML = '';
            aShot = null;
          }
          layout();
          paint(state.page);
          return;
        }
        if (a === 'toc') { buildToc(); openDrawer('toc'); return; }
        if (a === 'thumbs') { buildThumbs(); openDrawer('thumbs'); return; }
        if (a === 'dwClose') { closeDrawers(); return; }
        if (a === 'more') { buildMore(); openDrawer('more'); return; }
        if (a === 'zoomIn') { setZoom(state.zoom + 0.25); return; }
        if (a === 'zoomOut') { setZoom(state.zoom - 0.25); return; }
        if (a === 'full') {
          try {
            if (!document.fullscreenElement) {
              var pr = wrap.requestFullscreen ? wrap.requestFullscreen() : null;
              if (pr && pr.catch) pr.catch(function () {});
            } else {
              document.exitFullscreen();
            }
          } catch (err) {
            toast('전체 화면을 켤 수 없는 화면입니다');
          }
          return;
        }
      }
      var th = e.target.closest('.fb-thumb');
      if (th) {
        closeDrawers();
        jump(Number(th.getAttribute('data-p')));
        return;
      }
      var go = e.target.closest('[data-go]');
      if (go) {
        closeDrawers();
        jump(Number(go.getAttribute('data-go')));
        return;
      }
      var dw = e.target.closest('.fb-drawer');
      if (dw) return;
      /* 무대 좌우 클릭으로 넘기기 (마우스가 있는 화면에서만 — 휴대폰은 밀어서 넘김) */
      var fine = global.matchMedia ? global.matchMedia('(pointer: fine)').matches : true;
      if (fine && !ink.on && e.target.closest('.fb-book') && state.zoom < 1.01) {
        var r = bookEl.getBoundingClientRect();
        var x = e.clientX - r.left;
        if (x > r.width * 0.62) next();
        else if (x < r.width * 0.38) prev();
      }
    });

    range.addEventListener('input', function () {
      countEl.innerHTML = '<b>' + range.value + '</b> / ' + n;
    });
    range.addEventListener('change', function () {
      jump(Number(range.value) - 1);
    });
    jumpEl.addEventListener('change', function () {
      var v = parseInt(jumpEl.value, 10);
      if (!isNaN(v)) jump(v - 1);
      jumpEl.value = '';
    });

    document.addEventListener('keydown', onKey);
    function onKey(e) {
      if (!wrap.isConnected) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
      else if (e.key === 'Home') { jump(0); }
      else if (e.key === 'End') { jump(n - 1); }
      else if (e.key === 'Escape') { if (opts.onClose) opts.onClose(); }
    }

    /* 터치·마우스 밀기 */
    var down = null;
    stage.addEventListener('pointerdown', function (e) {
      if (ink.on) return;
      if (e.target.closest('button')) return;
      down = { x: e.clientX, y: e.clientY, t: Date.now() };
      if (state.zoom > 1.01) {
        down.pan = true;
        down.px = state.panX; down.py = state.panY;
        bookEl.classList.add('zoomed');
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!down || !down.pan) return;
      state.panX = down.px + (e.clientX - down.x);
      state.panY = down.py + (e.clientY - down.y);
      applyZoom();
    });
    stage.addEventListener('pointerup', function (e) {
      if (!down) return;
      var dx = e.clientX - down.x;
      var dy = e.clientY - down.y;
      var dt = Date.now() - down.t;
      if (down.pan) { down = null; return; }
      down = null;
      if (state.busy) return;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 800) {
        if (dx < 0) next(); else prev();
      }
    });
    stage.addEventListener('pointercancel', function () { down = null; });

    /* 두 번 두드리면 확대/원래대로 */
    var lastTap = 0;
    stage.addEventListener('dblclick', function (e) {
      if (ink.on) return;
      if (e.target.closest('button')) return;
      setZoom(state.zoom > 1.01 ? 1 : 2);
    });
    stage.addEventListener('touchend', function (e) {
      if (ink.on) return;
      if (e.target.closest('button')) return;
      var now = Date.now();
      if (now - lastTap < 320) {
        setZoom(state.zoom > 1.01 ? 1 : 2);
        lastTap = 0;
      } else lastTap = now;
    }, { passive: true });

    var resizeTimer = 0;
    global.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        layout();
        if (isSpread()) paint(state.page);
      }, 120);
    });

    /* ── 시작 ────────────────────────────────────────────────────── */
    if (n === 1) $('[data-a="mode"]').style.display = 'none';
    $('[data-a="mode"] .lb').textContent = isSpread() ? '2쪽' : '1쪽';
    jumpEl.placeholder = '1';
    if (mode === 'single') paintSingle(0);
    layout();
    paint(opts.startPage ? Math.min(n - 1, Math.max(0, opts.startPage)) : 0);

    return {
      el: wrap,
      goToPage: jump,
      next: next,
      prev: prev,
      page: function () { return state.page; },
      notes: function () { return ink.notes; },
      notePages: inkPageCount,
      saveNotes: function () { return flushNotes(true); },
      setInk: toggleInk,
      destroy: function () {
        document.removeEventListener('keydown', onKey);
        flushNotes(true);
        wrap.parentNode && wrap.parentNode.removeChild(wrap);
      }
    };
  }

  global.FlipBook = { mount: mount };
})(window);
