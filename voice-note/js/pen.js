/* ============================================================================
   pen.js — 손글씨 필기 (쪽 추가 · 상하 이동 · 되돌리기)
   ----------------------------------------------------------------------------
   · 글·받아쓰기 노트에 손글씨 쪽을 더합니다. 쪽 그림은 노트(note.pages)에
     점 목록으로 저장되어, 글과 함께 이 기기(IndexedDB)에 남습니다.
   · 손가락 두 개로 밀면 쪽이 넘어가고, [✋ 이동]을 켜면 한 손가락으로도
     넘깁니다. 툴바 ▲▼·쪽 아래 [＋ 새 페이지 추가]로도 쓸 수 있습니다.
   · 받아쓴 글은 쪽 위 '📝 받아쓴 글' 칸에 그대로 보입니다(접기/펼치기).
   ========================================================================== */
(function (g) {
  'use strict';

  var ASPECT = 1.32;          /* 쪽 높이 / 너비 */
  var PEN_W = 0.0065;         /* 붓 두께(쪽 너비에 대한 비율) */
  var ERASE_R = 0.055;        /* 지우개 반지름 */

  var st = {
    bound: false, note: null, opts: null,
    page: 0, tool: 'pen', pan: false,
    undo: [], cv: [], cur: null, erasing: null,
    drag: null, two: null
  };

  function $(s, r) { return U.$(s, r); }
  function $$(s, r) { return U.$$(s, r); }

  /* ── 쪽 자료 ─────────────────────────────────────────────────────────── */
  function pages() {
    if (!st.note) return [];
    if (!Array.isArray(st.note.pages) || !st.note.pages.length) {
      st.note.pages = [{ s: [] }];
    }
    st.note.pages.forEach(function (p, i) {
      if (!p || typeof p !== 'object') st.note.pages[i] = p = {};
      if (!Array.isArray(p.s)) p.s = [];
    });
    return st.note.pages;
  }
  function pageCount() { return st.note ? pages().length : 0; }
  function strokes() {
    var n = 0;
    pages().forEach(function (p) { n += (p.s || []).length; });
    return n;
  }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return []; } }

  function save() {
    if (st.opts && st.opts.onSave) st.opts.onSave();
    paintFoot();
  }

  /* ── 그리기 ──────────────────────────────────────────────────────────── */
  function paintStroke(ctx, s, w, h) {
    var p = s.p || [];
    if (!p.length) return;
    var lw = Math.max(1.2, (s.w || PEN_W) * w);
    ctx.strokeStyle = '#1b1f3b';
    ctx.fillStyle = '#1b1f3b';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (p.length === 1) {
      ctx.beginPath();
      ctx.arc(p[0][0] * w, p[0][1] * h, lw / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(p[0][0] * w, p[0][1] * h);
    for (var i = 1; i < p.length; i++) ctx.lineTo(p[i][0] * w, p[i][1] * h);
    ctx.stroke();
  }

  function drawPage(cv, pg) {
    if (!cv || !pg) return;
    var rect = cv.getBoundingClientRect();
    var w = Math.max(180, Math.round(rect.width || (cv.parentNode && cv.parentNode.clientWidth) || 320));
    var h = Math.round(w * ASPECT);
    var dpr = Math.min(3, g.devicePixelRatio || 1);
    if (Math.abs((cv._w || 0) - w) > 0.5 || Math.abs((cv._h || 0) - h) > 0.5 || cv._dpr !== dpr) {
      cv.style.height = h + 'px';
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv._w = w; cv._h = h; cv._dpr = dpr;
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(cv._dpr, 0, 0, cv._dpr, 0, 0);
    ctx.clearRect(0, 0, cv._w, cv._h);
    (pg.s || []).forEach(function (s) { paintStroke(ctx, s, cv._w, cv._h); });
  }

  function redraw(i) {
    var arr = pages();
    if (st.cv[i]) drawPage(st.cv[i], arr[i]);
  }
  function redrawAll() {
    var arr = pages();
    for (var i = 0; i < arr.length; i++) redraw(i);
  }

  function pos(e, cv) {
    var r = cv.getBoundingClientRect();
    return [
      Math.round(U.clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * 1000) / 1000,
      Math.round(U.clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1) * 1000) / 1000
    ];
  }

  /* ── 되돌리기 ────────────────────────────────────────────────────────── */
  function pushUndo(item) {
    st.undo.push(item);
    if (st.undo.length > 25) st.undo.shift();
    var b = $('#penUndo');
    if (b) b.disabled = false;
  }
  function undo() {
    var arr = pages();
    var u = st.undo.pop();
    if (!u) { U.toast('되돌릴 내용이 없습니다'); return; }
    if (u.t === 'add') {
      var pg = arr[u.page];
      if (pg && pg.s.length) pg.s.pop();
    } else if (u.t === 'snap') {
      if (arr[u.page]) arr[u.page].s = u.before;
    }
    redraw(u.page);
    save();
    var b = $('#penUndo');
    if (b) b.disabled = !st.undo.length;
    U.toast('↶ 되돌렸습니다');
  }

  /* ── 지우개 ──────────────────────────────────────────────────────────── */
  function eraseAt(i, pt) {
    var arr = pages();
    var pg = arr[i];
    if (!pg) return false;
    var out = [], changed = false;
    (pg.s || []).forEach(function (stroke) {
      var seg = [], segs = [];
      (stroke.p || []).forEach(function (p) {
        var dx = p[0] - pt[0];
        var dy = (p[1] - pt[1]) * ASPECT;
        if (dx * dx + dy * dy <= ERASE_R * ERASE_R) {
          if (seg.length > 1) segs.push(seg);
          seg = []; changed = true;
        } else seg.push(p);
      });
      if (seg.length > 1) segs.push(seg);
      segs.forEach(function (sg) { out.push({ w: stroke.w || PEN_W, p: sg }); });
    });
    if (changed) pg.s = out;
    return changed;
  }

  /* ── 입력 ────────────────────────────────────────────────────────────── */
  function onDown(e, i) {
    if (!st.note) return;
    var arr = pages();
    var cv = st.cv[i];
    if (!cv) return;
    if (e.pointerType === 'mouse' && e.button > 0) return;
    /* ✋ 이동 켜짐 — 한 손가락은 쪽 넘기기 */
    if (st.pan) {
      st.drag = { y: e.clientY };
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
      return;
    }
    if (st.two) return;
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    st.page = i;
    paintFoot();
    var pt = pos(e, cv);
    if (st.tool === 'erase') {
      pushUndo({ t: 'snap', page: i, before: clone(arr[i].s) });
      st.erasing = i;
      if (eraseAt(i, pt)) redraw(i);
      return;
    }
    var s = { p: [pt], w: PEN_W };
    arr[i].s.push(s);
    st.cur = s;
    redraw(i);
  }

  function onMove(e, i) {
    if (st.drag) {
      var box = $('#penPages');
      if (box) box.scrollTop -= (e.clientY - st.drag.y);
      st.drag.y = e.clientY;
      return;
    }
    if (st.two) return;
    var cv = st.cv[i];
    if (!cv) return;
    var arr = pages();
    var pt = pos(e, cv);
    if (st.erasing === i) {
      if (eraseAt(i, pt)) redraw(i);
      return;
    }
    var s = st.cur;
    if (!s || !arr[i]) return;
    var last = s.p[s.p.length - 1];
    if (Math.abs(pt[0] - last[0]) * (cv._w || 320) < 0.6 &&
        Math.abs(pt[1] - last[1]) * (cv._h || 420) < 0.6) return;
    s.p.push(pt);
    /* 그리는 동안에는 새 선분만 그려 가볍게 */
    var ctx = cv.getContext('2d');
    ctx.strokeStyle = '#1b1f3b';
    ctx.lineWidth = Math.max(1.2, s.w * cv._w);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last[0] * cv._w, last[1] * cv._h);
    ctx.lineTo(pt[0] * cv._w, pt[1] * cv._h);
    ctx.stroke();
  }

  function onUp(e, i) {
    if (st.drag) { st.drag = null; return; }
    if (st.erasing !== null) {
      var done = st.erasing;
      st.erasing = null;
      redraw(done);
      save();
      return;
    }
    if (!st.cur) return;
    st.cur = null;
    pushUndo({ t: 'add', page: i });
    save();
  }

  /* 두 손가락 = 쪽 넘기기 (그리던 획은 취소) */
  function onTouch(e) {
    if (e.touches && e.touches.length >= 2) {
      e.preventDefault();
      cancelStroke();
      var y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (!st.two) { st.two = { y: y }; return; }
      var box = $('#penPages');
      if (box) box.scrollTop -= (y - st.two.y);
      st.two.y = y;
      return;
    }
    if (st.two && (!e.touches || e.touches.length < 2)) st.two = null;
  }
  function cancelStroke() {
    if (!st.cur) return;
    var arr = pages();
    var i = st.page;
    if (arr[i] && arr[i].s.length) arr[i].s.pop();
    st.cur = null;
    redraw(i);
  }

  function wireCanvas(cv, i) {
    cv.addEventListener('pointerdown', function (e) { onDown(e, i); });
    cv.addEventListener('pointermove', function (e) { onMove(e, i); });
    cv.addEventListener('pointerup', function (e) { onUp(e, i); });
    cv.addEventListener('pointercancel', function (e) { onUp(e, i); });
    cv.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && st.cur) onUp(e, i); });
    cv.addEventListener('touchstart', onTouch, { passive: false });
    cv.addEventListener('touchmove', onTouch, { passive: false });
    cv.addEventListener('touchend', onTouch, { passive: false });
  }

  /* ── 화면 ────────────────────────────────────────────────────────────── */
  function render() {
    var box = $('#penPages');
    if (!box || !st.note) return;
    var arr = pages();
    st.page = U.clamp(st.page, 0, arr.length - 1);
    box.innerHTML = arr.map(function (p, i) {
      return '<div class="pen-page" data-i="' + i + '">' +
        '<div class="pen-num">' + (i + 1) + ' 쪽</div>' +
        '<canvas class="pen-cv" data-i="' + i + '" aria-label="' + (i + 1) + '쪽 손글씨"></canvas>' +
        '</div>';
    }).join('');
    st.cv = [];
    $$('.pen-cv', box).forEach(function (cv, i) {
      st.cv[i] = cv;
      wireCanvas(cv, i);
      drawPage(cv, arr[i]);
    });
    var u = $('#penUndo');
    if (u) u.disabled = !st.undo.length;
    paintFoot();
    paintText();
    markCurrent();
  }

  function paintFoot() {
    var n = pageCount();
    var now = $('#penPageNow');
    if (now) now.textContent = (st.page + 1) + ' / ' + n;
    var lab = $('#penPageLabel');
    if (lab) lab.textContent = n + '쪽 · 손글씨 ' + strokes() + '획';
    var prev = $('#penPrev'), next = $('#penNext');
    if (prev) prev.disabled = st.page <= 0;
    if (next) next.disabled = st.page >= n - 1;
  }
  function markCurrent() {
    var box = $('#penPages');
    if (!box) return;
    $$('.pen-page', box).forEach(function (el, i) {
      el.classList.toggle('cur', i === st.page);
    });
  }

  function scrollToPage(i, smooth) {
    var box = $('#penPages');
    if (!box) return;
    var el = $$('.pen-page', box)[i];
    if (!el) return;
    box.scrollTo({ top: Math.max(0, el.offsetTop - box.offsetTop - 2), behavior: smooth === false ? 'auto' : 'smooth' });
    st.page = i;
    paintFoot();
    markCurrent();
  }

  function addPage() {
    var arr = pages();
    arr.push({ s: [] });
    st.page = arr.length - 1;
    render();
    scrollToPage(st.page);
    save();
    U.toast('📄 새 페이지를 더했습니다 (' + arr.length + '쪽)');
  }

  function move(dir) {
    var box = $('#penPages');
    if (!box) return;
    box.scrollBy({ top: dir * Math.max(120, Math.round(box.clientHeight * 0.85)), behavior: 'smooth' });
  }

  /* 쪽 위 '📝 받아쓴 글' 칸 */
  function paintText() {
    var b = $('#penTxtBody');
    if (!b) return;
    var t = String((st.note && st.note.text) || '');
    var c = $('#penTxtCount');
    if (c) c.textContent = t.trim().length.toLocaleString('ko-KR') + '자';
    if (!t.trim()) {
      b.innerHTML = '<span class="muted">아직 받아쓴 글이 없습니다. 위 [📝 받아쓰기만]으로 말하면 이 칸과 노트에 함께 쌓입니다.</span>';
    } else {
      var lines = t.trim().split('\n');
      var rest = lines.length > 6 ? lines.length - 6 : 0;
      var show = rest ? lines.slice(-6) : lines;
      b.innerHTML = (rest ? '<span class="muted">… 위에 ' + rest + '줄 더</span><br>' : '') +
        U.esc(show.join('\n')).replace(/\n/g, '<br>');
    }
    var card = $('#penTxtNote');
    if (card) card.classList.toggle('empty', !t.trim());
  }

  /* 스크롤 위치로 '지금 쪽'을 따라간다 */
  function watchScroll() {
    var box = $('#penPages');
    if (!box) return;
    box.addEventListener('scroll', U.debounce(function () {
      var els = $$('.pen-page', box);
      var mid = box.scrollTop + box.clientHeight / 2;
      var best = 0, dist = Infinity;
      els.forEach(function (el, i) {
        var c = el.offsetTop - box.offsetTop + el.offsetHeight / 2;
        var d = Math.abs(c - mid);
        if (d < dist) { dist = d; best = i; }
      });
      if (best !== st.page) { st.page = best; paintFoot(); markCurrent(); }
    }, 120), { passive: true });
  }

  /* ── 연결 ────────────────────────────────────────────────────────────── */
  function wireTools() {
    var pen = $('#penPen'), er = $('#penErase'), un = $('#penUndo');
    var up = $('#penUp'), dn = $('#penDown'), pan = $('#penPan');
    var prev = $('#penPrev'), next = $('#penNext'), add = $('#penAddPage');
    var fold = $('#penTxtFold'), go = $('#penTxtGo');
    if (pen) pen.onclick = function () { setTool('pen'); };
    if (er) er.onclick = function () { setTool('erase'); };
    if (un) un.onclick = undo;
    if (up) up.onclick = function () { move(-1); };
    if (dn) dn.onclick = function () { move(1); };
    if (pan) pan.onclick = function () {
      st.pan = !st.pan;
      pan.classList.toggle('on', st.pan);
      var box = $('#penPages');
      if (box) box.classList.toggle('panning', st.pan);
      U.toast(st.pan ? '✋ 한 손가락으로 위아래 넘깁니다 (다시 누르면 펜)' : '🖊 펜으로 씁니다');
    };
    if (prev) prev.onclick = function () { if (st.page > 0) scrollToPage(st.page - 1); };
    if (next) next.onclick = function () { if (st.page < pageCount() - 1) scrollToPage(st.page + 1); };
    if (add) add.onclick = addPage;
    if (fold) fold.onclick = function () {
      var card = $('#penTxtNote');
      if (!card) return;
      card.classList.toggle('folded');
      fold.textContent = card.classList.contains('folded') ? '펼치기' : '접기';
    };
    if (go) go.onclick = function () {
      var card = $('#nCard');
      if (card) {
        card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        card.classList.remove('flash');
        void card.offsetWidth;
        card.classList.add('flash');
      }
    };
    watchScroll();
  }

  function setTool(t) {
    st.tool = t;
    var pen = $('#penPen'), er = $('#penErase');
    if (pen) pen.classList.toggle('on', t === 'pen');
    if (er) er.classList.toggle('on', t === 'erase');
    var box = $('#penPages');
    if (box) box.classList.toggle('erasing', t === 'erase');
  }

  function bind(note, opts) {
    unstash(note);
    st.note = note;
    st.opts = opts || {};
    st.bound = true;
    st.page = 0;
    st.undo = [];
    st.cur = null;
    st.erasing = null;
    st.two = null;
    st.drag = null;
    st.pan = false;
    setTool('pen');
    var pan = $('#penPan');
    if (pan) pan.classList.remove('on');
    var box = $('#penPages');
    if (box) box.classList.remove('panning');
    render();
    wireTools();
  }

  /* 이전 화면에서 쓰던 임시 값 정리 */
  function unstash(note) {
    if (st.note && st.note !== note) { st.note = null; }
    st.cv = [];
  }

  function unbind() {
    st.bound = false;
    st.note = null;
    st.opts = null;
    st.cur = null;
    st.erasing = null;
    st.cv = [];
    st.undo = [];
  }

  function relayout() { if (st.bound) redrawAll(); }

  g.Pen = {
    bind: bind, unbind: unbind, relayout: relayout,
    addPage: addPage, refreshText: paintText,
    pageCount: pageCount, strokes: strokes,
    hasInk: function () { return strokes() > 0; }
  };
})(window);
