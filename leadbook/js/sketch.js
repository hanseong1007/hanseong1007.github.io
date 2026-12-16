/* ============================================================
   리드북(LeadBook) — sketch.js
   펜슬/터치 손글씨 스케치 모드
   · 악보 위에 손으로 그리면 바로 인식해 악보에 반영
     - 동그라미 = 4분음표 · 동그라미+기둥 = 2분음표 · 기둥+깃발 = 8분음표
     - 지그재그 = 쉼표 · 오선 위에 A~G 글씨 = 코드(간단한 모양 판별)
   · 지우개 · 되돌리기
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory, M = LB.Model, R = LB.Render;

  var GW = 72, GH = 40;          /* 코드 글씨 비교 격자 */
  var CHORD_CANDS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Am', 'Dm', 'Em', 'Fm', 'Gm', 'Bm',
    'A7', 'B7', 'C7', 'D7', 'E7', 'F7', 'G7', 'Am7', 'Dm7', 'Em7', 'Fmaj7', 'Gmaj7',
    'Asus4', 'Dsus4', 'Esus4', 'Gsus4', 'Cadd9', 'Gadd9', 'F/A', 'C/E', 'G/B', 'D/F#', 'A/C#'];

  var cv = null, cx = null, dpr = 1, W = 0, H = 0;
  var on = false, tool = 'pen', drawing = false, cur = null;
  var strokes = [], chordStrokes = [], chordTimer = null, lastChord = null;
  var handlers = {};   /* {onMsg, onCands, getSong, pushUndo, commit, getView} */
  var tpl = null;      /* 코드 글씨 템플릿(거리 변환까지) */
  var lastRes = null;

  function setMsg(t) { if (handlers.onMsg) handlers.onMsg(t); }

  /* ─────────── 코드 글씨 템플릿 만들기 ─────────── */
  function textGrid(text) {
    var c = document.createElement('canvas');
    c.width = 360; c.height = 140;
    var g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 360, 140);
    g.fillStyle = '#000';
    g.font = '700 92px "Noto Sans KR","Malgun Gothic",Arial,"DejaVu Sans",sans-serif';
    g.textBaseline = 'middle';
    g.fillText(text, 18, 72);
    var d = g.getImageData(0, 0, 360, 140).data;
    var minx = 1e9, miny = 1e9, maxx = -1, maxy = -1;
    for (var y = 0; y < 140; y++) for (var x = 0; x < 360; x++) {
      if (d[(y * 360 + x) * 4] < 128) {
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      }
    }
    if (maxx < 0) return null;
    var bw = maxx - minx + 1, bh = maxy - miny + 1;
    var sc = Math.min((GW - 10) / bw, (GH - 6) / bh);
    var ox = (GW - bw * sc) / 2, oy = (GH - bh * sc) / 2;
    var grid = new Uint8Array(GW * GH);
    for (var yy = 0; yy < GH; yy++) for (var xx = 0; xx < GW; xx++) {
      var sx = Math.round(minx + (xx - ox) / sc), sy = Math.round(miny + (yy - oy) / sc);
      if (sx < 0 || sy < 0 || sx >= 360 || sy >= 140) continue;
      if (d[(sy * 360 + sx) * 4] < 128) grid[yy * GW + xx] = 1;
    }
    return grid;
  }

  /* 거리 변환 (chamfer 3-4) */
  function distTransform(grid) {
    var INF = 1e6, D = new Float32Array(GW * GH);
    for (var i = 0; i < D.length; i++) D[i] = grid[i] ? 0 : INF;
    for (var y = 0; y < GH; y++) for (var x = 0; x < GW; x++) {
      var idx = y * GW + x, v = D[idx];
      if (x > 0) v = Math.min(v, D[idx - 1] + 3);
      if (y > 0) v = Math.min(v, D[idx - GW] + 3);
      if (x > 0 && y > 0) v = Math.min(v, D[idx - GW - 1] + 4);
      if (x < GW - 1 && y > 0) v = Math.min(v, D[idx - GW + 1] + 4);
      D[idx] = v;
    }
    for (var y2 = GH - 1; y2 >= 0; y2--) for (var x2 = GW - 1; x2 >= 0; x2--) {
      var i2 = y2 * GW + x2, v2 = D[i2];
      if (x2 < GW - 1) v2 = Math.min(v2, D[i2 + 1] + 3);
      if (y2 < GH - 1) v2 = Math.min(v2, D[i2 + GW] + 3);
      if (x2 < GW - 1 && y2 < GH - 1) v2 = Math.min(v2, D[i2 + GW + 1] + 4);
      if (x2 > 0 && y2 < GH - 1) v2 = Math.min(v2, D[i2 + GW - 1] + 4);
      D[i2] = v2;
    }
    return D;
  }
  function ensureTpl() {
    if (tpl) return tpl;
    tpl = [];
    CHORD_CANDS.forEach(function (sym) {
      var g = textGrid(sym);
      if (g) tpl.push({ sym: sym, grid: g, dt: distTransform(g) });
    });
    return tpl;
  }

  /* 손으로 그린 획들 → 같은 격자 크기로 정규화 */
  function strokesToGrid(list) {
    var minx = 1e9, miny = 1e9, maxx = -1, maxy = -1, n = 0;
    list.forEach(function (st) {
      st.pts.forEach(function (p) {
        if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x;
        if (p.y < miny) miny = p.y; if (p.y > maxy) maxy = p.y;
        n++;
      });
    });
    if (n < 3) return null;
    var bw = Math.max(2, maxx - minx), bh = Math.max(2, maxy - miny);
    if (bh * 6 < bw && bw < 12) return null;
    var sc = Math.min((GW - 10) / bw, (GH - 6) / bh);
    var ox = (GW - bw * sc) / 2, oy = (GH - bh * sc) / 2;
    var grid = new Uint8Array(GW * GH);
    function mark(gx, gy) {
      gx = Math.round(gx); gy = Math.round(gy);
      if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return;
      grid[gy * GW + gx] = 1;
      /* 살짝 두껍게 */
      if (gx + 1 < GW) grid[gy * GW + gx + 1] = 1;
      if (gy + 1 < GH) grid[(gy + 1) * GW + gx] = 1;
    }
    list.forEach(function (st) {
      for (var i = 0; i < st.pts.length; i++) {
        var p = st.pts[i];
        var gx = ox + (p.x - minx) * sc, gy = oy + (p.y - miny) * sc;
        if (i > 0) {
          var q = st.pts[i - 1];
          var px = ox + (q.x - minx) * sc, py = oy + (q.y - miny) * sc;
          var steps = Math.max(1, Math.ceil(Math.hypot(gx - px, gy - py)));
          for (var k = 0; k <= steps; k++) mark(px + (gx - px) * k / steps, py + (gy - py) * k / steps);
        } else mark(gx, gy);
      }
    });
    return grid;
  }

  function matchChord(list) {
    var t = ensureTpl();
    var g = strokesToGrid(list);
    if (!g) return null;
    var dt = distTransform(g);
    var out = [];
    t.forEach(function (c) {
      var s1 = 0, n1 = 0, s2 = 0, n2 = 0;
      for (var i = 0; i < g.length; i++) {
        if (g[i]) { s1 += c.dt[i]; n1++; }
        if (c.grid[i]) { s2 += dt[i]; n2++; }
      }
      var score = (s1 / (n1 || 1) + s2 / (n2 || 1)) / 2;
      out.push({ sym: c.sym, score: Math.round(score * 100) / 100 });
    });
    out.sort(function (a, b) { return a.score - b.score; });
    return out;
  }

  /* ─────────── 모양 판별: 음표 / 쉼표 ─────────── */
  function features(pts) {
    var minx = 1e9, miny = 1e9, maxx = -1, maxy = -1;
    pts.forEach(function (p) { if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x; if (p.y < miny) miny = p.y; if (p.y > maxy) maxy = p.y; });
    var w = maxx - minx, h = maxy - miny;
    var a = pts[0], b = pts[pts.length - 1];
    var close = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, Math.max(w, h));
    /* x 방향으로 방향이 바뀌는 횟수 → 지그재그(쉼표) */
    var turns = 0, dir = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x;
      if (Math.abs(dx) < 1.2) continue;
      var s = dx > 0 ? 1 : -1;
      if (dir && s !== dir) turns++;
      dir = s;
    }
    /* 위쪽 25% 구간의 가로 폭 → 깃발 */
    var topBand = pts.filter(function (p) { return p.y <= miny + Math.max(4, h * 0.25); });
    var tx0 = 1e9, tx1 = -1;
    topBand.forEach(function (p) { if (p.x < tx0) tx0 = p.x; if (p.x > tx1) tx1 = p.x; });
    var topW = topBand.length ? tx1 - tx0 : 0;
    /* 꼬리(기둥)가 위로 뻗었는지: 가장 위 점과 아래쪽 무게중심 비교 */
    var maxDx = 0, topX = pts[0].x;
    topBand.forEach(function (p) { topX = p.x; });
    pts.forEach(function (p) { maxDx = Math.max(maxDx, Math.abs(p.x - topX)); });
    return { w: w, h: h, aspect: h / Math.max(1, w), close: close, turns: turns, topW: topW, maxDxFromTop: maxDx, minx: minx, maxx: maxx, miny: miny, maxy: maxy, cx: (minx + maxx) / 2, cy: (miny + maxy) / 2 };
  }

  function recognizeNote(pts, sp) {
    var f = features(pts);
    if (f.w < 0.5 * sp && f.h < 0.5 * sp) return null;
    /* 지그재그 → 쉼표 */
    if (f.turns >= 3 && f.aspect >= 1.1 && f.w <= 2.6 * sp) {
      var d = f.turns <= 3 ? 1 : (f.turns <= 5 ? 0.5 : 0.25);
      return { rest: true, d: d, dot: false, shape: '쉼표' };
    }
    /* 음표 */
    var pitchY = f.cy;
    if (f.aspect > 3.0 && f.w < 1.5 * sp) {
      if (f.topW > 0.65 * sp) return { rest: false, d: 0.5, dot: false, shape: '8분음표', pitchY: f.miny + f.h * 0.5 };
      return { rest: false, d: 2, dot: false, shape: '2분음표', pitchY: f.cy };
    }
    if (f.aspect > 1.8) {
      var isEighth = f.topW > Math.max(0.65 * sp, f.w * 0.55) && f.w > 0.95 * sp;
      if (isEighth) return { rest: false, d: 0.5, dot: false, shape: '8분음표', pitchY: f.maxy - Math.min(f.w, f.h) * 0.4 };
      return { rest: false, d: 2, dot: false, shape: '2분음표', pitchY: f.maxy - Math.min(f.w, f.h * 0.5) * 0.5 };
    }
    if (f.w > 1.95 * sp && f.aspect < 0.72) return { rest: false, d: 4, dot: false, shape: '온음표', pitchY: f.cy };
    return { rest: false, d: 1, dot: false, shape: '4분음표', pitchY: f.cy };
  }

  /* ─────────── 캔버스 ─────────── */
  function attach(canvas, h) {
    cv = canvas; cx = cv.getContext('2d'); handlers = h || {};
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('pointerleave', function (e) { if (drawing && e.buttons === 0) onUp(e); });
  }
  function resize() {
    if (!cv) return;
    var host = cv.parentElement;
    if (!host) return;
    W = host.clientWidth; H = host.clientHeight;
    dpr = Math.min(2, global.devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    redraw();
  }
  function pos(e) {
    var r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function onDown(e) {
    if (!on) return;
    e.preventDefault();
    if (chordTimer) { clearTimeout(chordTimer); chordTimer = null; }
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    drawing = true; cur = [pos(e)];
    if (tool === 'eraser') eraseAt(cur[0]);
  }
  function onMove(e) {
    if (!drawing) return;
    e.preventDefault();
    var p = pos(e), last = cur[cur.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 1.2) return;
    cur.push(p);
    if (tool === 'eraser') eraseAt(p);
    else redraw();
  }
  function onUp(e) {
    if (!drawing) return;
    drawing = false;
    var pts = cur; cur = null;
    if (tool === 'eraser') { redraw(); return; }
    if (pts.length < 2) { redraw(); return; }
    strokes.push({ pts: pts });
    redraw();
    handleStroke({ pts: pts });
  }
  function eraseAt(p) {
    var before = strokes.length + chordStrokes.length;
    strokes = strokes.filter(function (s) { return !hitStroke(s, p, 16); });
    chordStrokes = chordStrokes.filter(function (s) { return !hitStroke(s, p, 16); });
    redraw();
    if (strokes.length + chordStrokes.length !== before) setMsg('지웠어요');
  }
  function hitStroke(s, p, r) {
    for (var i = 0; i < s.pts.length; i++) if (Math.hypot(s.pts[i].x - p.x, s.pts[i].y - p.y) < r) return true;
    return false;
  }

  function redraw() {
    if (!cx) return;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, W, H);
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.strokeStyle = '#1d4ed8'; cx.lineWidth = 2.6;
    function drawStroke(s, col) {
      cx.strokeStyle = col;
      cx.beginPath();
      s.pts.forEach(function (p, i) { if (i === 0) cx.moveTo(p.x, p.y); else cx.lineTo(p.x, p.y); });
      cx.stroke();
    }
    strokes.forEach(function (s) { drawStroke(s, '#1d4ed8'); });
    chordStrokes.forEach(function (s) { drawStroke(s, '#b45309'); });
    if (cur) drawStroke({ pts: cur }, tool === 'eraser' ? '#9aa5b1' : '#1d4ed8');
  }

  /* ─────────── 인식해서 악보에 반영 ─────────── */
  function layout() { return R.lastLayout || null; }
  function handleStroke(st) {
    var L = layout(); if (!L) return;
    var sys = R.systemAt(L, st.pts[0].y);
    if (!sys) { strokes.pop(); redraw(); return; }
    var sp = L.sp;
    var staffTopAbs = sys.absY + sys.staffTopRel;
    var f = features(st.pts);
    /* 오선 위(코드 줄)에 쓴 글씨 → 코드 글씨 모아서 인식 */
    if (f.cy < staffTopAbs - 0.15 * sp) {
      /* 이전 코드 획은 strokes 에서 빼고 chordStrokes 로 옮긴다 */
      strokes.pop();
      chordStrokes.push(st);
      redraw();
      clearTimeout(chordTimer);
      chordTimer = setTimeout(recognizeChord, 1000);
      return;
    }
    /* 코드 글씨를 쓰다가 오선 위에 음표를 그렸으면, 모아 둔 코드 글씨부터 먼저 인식한다 */
    if (chordStrokes.length) {
      clearTimeout(chordTimer); recognizeChord();
      L = layout(); sys = R.systemAt(L, st.pts[0].y);
      if (!sys) { strokes.pop(); redraw(); return; }
      staffTopAbs = sys.absY + sys.staffTopRel;
    }
    var rec = recognizeNote(st.pts, sp);
    if (!rec) { redraw(); setMsg('모양을 알아보지 못했어요 — 지우개로 지우거나 다시 그려 주세요'); return; }
    var song = handlers.getSong && handlers.getSong();
    if (!song) return;
    var mg = R.measureAtX(sys, f.cx);
    if (!mg) { strokes.pop(); redraw(); return; }
    var mi = mg.mi;
    var note = { rest: !!rec.rest, d: rec.d, dot: false, p: 60 };
    var pitchName = '쉼표';
    if (!rec.rest) {
      var clef = R.CLEF[song.clef];
      var d = Math.round((sys.absY + sys.staffBottomRel - rec.pitchY) / (sp / 2)) + clef.bottom;
      d = LB.clamp(d, clef.bottom - 5, clef.top + 6);
      var letter = ((d % 7) + 7) % 7, oct = Math.floor(d / 7);
      var sig = T.sigAlt(song.key);
      var midi = (oct + 1) * 12 + T.NAT[letter] + sig[letter];
      note.p = midi;
      pitchName = T.midiInfo(midi, song.key).name;
    }
    if (handlers.pushUndo) handlers.pushUndo();
    var r = M.insertNoteAt(song, mi, note, null);
    if (handlers.selectNote) handlers.selectNote({ m: mi, i: r.idx });
    if (handlers.commit) handlers.commit();
    strokes = []; chordStrokes = []; redraw();
    setMsg('✏️ ' + rec.shape + (rec.rest ? '' : ' ' + pitchName) + ' → ' + (mi + 1) + '마디에 넣었어요');
  }

  function recognizeChord() {
    if (!chordStrokes.length) return;
    var L = layout(); if (!L) return;
    var list = chordStrokes.slice();
    var first = list[0].pts[0];
    var sys = R.systemAt(L, first.y);
    var fs = features([].concat.apply([], list.map(function (s) { return s.pts; })));
    var mg = R.measureAtX(sys, fs.cx) || sys.measures[sys.measures.length - 1];
    var res = matchChord(list);
    chordStrokes = []; redraw();
    lastRes = res;
    if (!res || !res.length) { setMsg('코드 글씨를 알아보지 못했어요 — 다시 써 주세요'); return; }
    /* 지금 조(키)의 코드면 살짝 우선 — 손글씨가 G/B 처럼 비슷하게 보일 때 도움이 된다 */
    var song0 = handlers.getSong && handlers.getSong();
    if (song0) {
      var inKey = {};
      T.diatonicChords(song0.key).forEach(function (c) {
        inKey[c] = 1;
        if (!/7$/.test(c)) inKey[c + '7'] = 1;
        inKey[c + 'add9'] = 1;
        inKey[c.replace(/m$/, '') + 'sus4'] = 1;
      });
      res = res.map(function (r) {
        return { sym: r.sym, score: r.score, adj: r.score - (inKey[r.sym] ? 0.35 : 0) };
      }).sort(function (a, b) { return a.adj - b.adj || a.score - b.score; });
    }
    var top = res[0];
    var cands = res.slice(0, 3).map(function (r) { return r.sym; });
    if (top.score > 9.5) {
      setMsg('코드 글씨를 잘 못 알아보겠어요. 아래 후보를 눌러 주세요');
      var pfrac = LB.clamp((fs.cx - mg.cX) / Math.max(1, mg.iW), 0, 1);
      lastChord = { mi: mg.mi, beat: Math.round(pfrac * mg.cap), ci: -1, pending: true };
      if (handlers.onCands) handlers.onCands({ mi: mg.mi, beat: lastChord.beat, cands: cands, placed: null, score: top.score });
      return;
    }
    var frac = LB.clamp((fs.cx - mg.cX) / Math.max(1, mg.iW), 0, 1);
    var beat = Math.round(frac * mg.cap);
    if (handlers.pushUndo) handlers.pushUndo();
    var song = handlers.getSong && handlers.getSong();
    if (!song) return;
    var ci = M.setChord(song, mg.mi, beat, top.sym);
    lastChord = { mi: mg.mi, beat: beat, ci: ci, pending: false };
    if (handlers.commit) handlers.commit();
    setMsg('✏️ 코드 ' + top.sym + ' → ' + (mg.mi + 1) + '마디 ' + (beat + 1) + '박 (맞나요? 아니면 아래를 눌러 주세요)');
    if (handlers.onCands) handlers.onCands({ mi: mg.mi, beat: beat, cands: cands, placed: top.sym, score: top.score });
  }

  function applyCandidate(sym) {
    if (!lastChord) return;
    var song = handlers.getSong && handlers.getSong();
    if (!song) return;
    if (!lastChord.pending && handlers.pushUndo) handlers.pushUndo();
    else if (lastChord.pending && handlers.pushUndo) handlers.pushUndo();
    var ci = M.setChord(song, lastChord.mi, lastChord.beat, sym);
    lastChord.pending = false; lastChord.ci = ci;
    if (handlers.commit) handlers.commit();
    setMsg('✏️ 코드 ' + sym + '(으)로 넣었어요');
  }

  function undoStroke() {
    if (chordStrokes.length) { chordStrokes.pop(); redraw(); setMsg('코드 글씨 획을 지웠어요'); return; }
    if (strokes.length) { strokes.pop(); redraw(); setMsg('획을 하나 지웠어요'); return; }
    setMsg('되돌릴 그림이 없어요');
  }
  function clearAll() { strokes = []; chordStrokes = []; redraw(); setMsg('그림을 모두 지웠어요'); }
  function enable(v) {
    on = !!v;
    if (!cv) return;
    cv.hidden = !on;
    cv.style.display = on ? 'block' : 'none';
    if (on) { resize(); setMsg('손가락이나 펜으로 악보 위에 그려 보세요'); }
  }
  function setTool(t) { tool = t === 'eraser' ? 'eraser' : 'pen'; }
  function clearStrokes() { strokes = []; chordStrokes = []; if (cx) redraw(); }

  LB.Sketch = {
    attach: attach, enable: enable, resize: resize, isOn: function () { return on; }, setTool: setTool,
    undoStroke: undoStroke, clearAll: clearAll, clearStrokes: clearStrokes, redraw: redraw,
    applyCandidate: applyCandidate, matchChord: matchChord, recognizeNote: recognizeNote, features: features,
    count: function () { return strokes.length + chordStrokes.length; },
    lastRes: function () { return lastRes; },
    CHORD_CANDS: CHORD_CANDS, _textGrid: textGrid, _strokesToGrid: strokesToGrid
  };
})(window);
