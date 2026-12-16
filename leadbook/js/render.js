/* ============================================================
   리드북(LeadBook) — render.js
   · SVG 오선보(리드시트) 레이아웃 + 그리기
   · 마디 맞추기(줄당 마디 수) · 마디 간격(박자 비례/균등/촘촘)
   · 음자리표 · 조표 · 박자표 · 임시표 · 코드 기호 · 가사없는 멜로디
   · A4 인쇄용 쪽 나눔 · PNG 내보내기용 SVG 문자열
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory, M = LB.Model;

  /* Bravura(SMuFL, SIL OFL) 글리프 — font unit 1000 = 4 staff spaces */
  var CLEF = {
    treble: { cp: 0xE050, bb: [0, -658, 671, 1098], bottom: 30, top: 38, line: 'g' },
    bass: { cp: 0xE062, bb: [-5, -635, 684, 262], bottom: 18, top: 26, line: 'f' }
  };
  var SHARP_POS = { treble: [38, 35, 39, 36, 33, 37, 34], bass: [24, 21, 25, 22, 19, 23, 20] };
  var FLAT_POS = { treble: [34, 37, 33, 36, 32, 35, 31], bass: [20, 23, 19, 22, 18, 21, 17] };
  var G = {
    noteWhole: { cp: 0xE0A2, bb: [0, -125, 422, 125] },
    noteHalf: { cp: 0xE0A3, bb: [0, -125, 295, 125] },
    noteBlack: { cp: 0xE0A4, bb: [0, -125, 295, 125] },
    restWhole: { cp: 0xE4E3, bb: [0, -135, 282, 9] },
    restHalf: { cp: 0xE4E4, bb: [0, -2, 282, 142] },
    restQ: { cp: 0xE4E5, bb: [1, -375, 270, 373] },
    rest8: { cp: 0xE4E6, bb: [0, -251, 247, 174] },
    rest16: { cp: 0xE4E7, bb: [0, -500, 320, 179] },
    flat: { cp: 0xE260, bb: [0, -175, 226, 439] },
    natural: { cp: 0xE261, bb: [0, -335, 168, 341] },
    sharp: { cp: 0xE262, bb: [0, -348, 249, 350] },
    flag8up: { cp: 0xE240, bb: [0, -810, 264, 9] },
    flag8dn: { cp: 0xE241, bb: [0, -14, 306, 808] },
    flag16up: { cp: 0xE242, bb: [0, -813, 279, 2] },
    flag16dn: { cp: 0xE243, bb: [0, -9, 291, 812] },
    dot: { cp: 0xE1E7, bb: [0, -50, 100, 50] }
  };
  var TIME_DIGIT = { '0': 0xE080, '1': 0xE081, '2': 0xE082, '3': 0xE083, '4': 0xE084, '5': 0xE085, '6': 0xE086, '7': 0xE087, '8': 0xE088, '9': 0xE089 };

  function f2(n) { return Math.round(n * 100) / 100; }
  function tx(cp, x, y, sp, cls) {
    return '<text class="mg' + (cls ? ' ' + cls : '') + '" x="' + f2(x) + '" y="' + f2(y) + '" font-size="' + f2(sp * 4) + '">&#x' + cp.toString(16).toUpperCase() + ';</text>';
  }
  /* 글리프 중심을 (cx, cy)에 오게 */
  function gc(g, cx, cy, sp, cls) {
    var sc = sp / 250;
    var mx = (g.bb[0] + g.bb[2]) / 2, my = (g.bb[1] + g.bb[3]) / 2;
    return tx(g.cp, cx - mx * sc, cy + my * sc, sp, cls);
  }
  /* 글리프의 기준점(origin)을 (x, y)에 */
  function go(g, x, y, sp, cls) { return tx(g.cp, x, y, sp, cls); }

  function headerMetrics(song, sp) {
    var clefW = (song.clef === 'bass' ? 684 : 671) / 250 * sp;
    var fifths = T.keyInfo(song.key).fifths;
    var accCount = Math.abs(fifths);
    return { clefW: clefW, accCount: accCount, fifths: fifths, keyW: accCount ? (accCount * 0.84 * sp + 0.3 * sp) : 0, timeW: 2.05 * sp };
  }
  function measureWeight(m) {
    var n = (m.notes || []).length, c = (m.chords || []).length;
    return Math.max(2.0, n * 1.0 + 0.35, c * 0.85 + 0.35);
  }
  function distribute(weights, avail, minW) {
    var n = weights.length, w = weights.slice(), fixed = [];
    for (var i = 0; i < n; i++) fixed.push(false);
    for (var it = 0; it < n + 1; it++) {
      var sum = 0, remain = avail;
      for (i = 0; i < n; i++) { if (fixed[i]) remain -= w[i]; else sum += weights[i]; }
      var changed = false;
      for (i = 0; i < n; i++) {
        if (fixed[i]) continue;
        w[i] = remain * weights[i] / (sum || 1);
        if (w[i] < minW) { w[i] = minW; fixed[i] = true; changed = true; }
      }
      if (!changed) break;
    }
    var tot = w.reduce(function (a, b) { return a + b; }, 0);
    if (tot > 0 && Math.abs(tot - avail) > 0.5) { var k = avail / tot; w = w.map(function (v) { return v * k; }); }
    return w;
  }

  /* ─────────── 레이아웃 ─────────── */
  function computeLayout(song, pageW, opts) {
    opts = opts || {};
    var mobile = pageW < 520;
    var sp = opts.sp || (mobile ? 7.6 : (pageW >= 780 ? 12.5 : 10.4));
    var sc = sp / 250;
    var margin = opts.margin != null ? opts.margin : (mobile ? 7 : 16);
    var cap = T.beatCapacity(song.timeSig);
    var clef = CLEF[song.clef];
    var hm = headerMetrics(song, sp);
    var usable = pageW - margin * 2;
    var per = (song.perLine === 2 || song.perLine === 3 || song.perLine === 4) ? song.perLine : LB.clamp(Math.floor(usable / (sp * 17)), 2, 4);
    per = Math.max(1, Math.min(per, 6));
    var sysTopPad = 4.1 * sp, staffH = 4 * sp, sysBotPad = 1.8 * sp;
    var sysH = sysTopPad + staffH + sysBotPad;
    var titleH = opts.title ? (mobile ? 6.6 * sp : 7.3 * sp) : 0;
    var staffTopRel = sysTopPad, staffBottomRel = sysTopPad + staffH;
    var bottomStep = clef.bottom;
    var fifths = hm.fifths;

    var systems = [], idx = 0, si = 0, total = song.measures.length;
    while (idx < total) {
      var grp = [];
      for (var k = 0; k < per && idx + k < total; k++) grp.push(idx + k);
      var first = si === 0;
      var hdrW = hm.clefW + hm.keyW + (first ? hm.timeW : 0) + 1.4 * sp;
      var avail = Math.max(40, usable - hdrW);
      var ws = distribute(grp.map(function (i) { return measureWeight(song.measures[i]); }), avail, Math.min(5.0 * sp, avail / grp.length));
      var areaX0 = margin + hdrW;
      var sys = {
        index: si, first: first, x0: margin, x1: pageW - margin,
        clefX: margin, keyX: margin + hm.clefW + 0.35 * sp,
        timeX: margin + hm.clefW + hm.keyW + 0.95 * sp,
        staffTopRel: staffTopRel, staffBottomRel: staffBottomRel,
        measures: []
      };
      var xcur = areaX0;
      for (var j = 0; j < grp.length; j++) {
        var mi = grp[j], m = song.measures[mi], w = ws[j];
        var padL = 1.05 * sp, padR = 1.35 * sp;
        var cX = xcur + padL, iW = Math.max(4, w - padL - padR);
        var notes = m.notes || [];
        /* 시작 박자 누적 */
        var starts = [], acc = 0;
        for (var a = 0; a < notes.length; a++) { starts.push(acc); acc += M.noteLen(notes[a]); }
        /* 임시표 상태 — 조표가 바탕, 마디 안에서 바뀐 것 기억 */
        var sig = T.sigAlt(song.key), state = {};
        var noteGeom = [];
        for (var b = 0; b < notes.length; b++) {
          var n = notes[b];
          var info = n.rest ? null : T.midiInfo(n.p, song.key);
          var nx;
          if (song.spacing === 'even') nx = cX + (b + 0.5) * iW / notes.length;
          else if (song.spacing === 'packed') {
            var spc = Math.min(2.6 * sp, (iW - 1.2 * sp) / Math.max(1, notes.length));
            nx = cX + 0.35 * sp + b * spc;
          } else nx = cX + (starts[b] / cap) * iW;
          var accCp = 0;
          var y;
          if (n.rest) y = staffTopRel + 2 * sp;
          else {
            var st = (info.letter) + ':' + info.octave;
            var cur = (st in state) ? state[st] : sig[info.letter];
            if (info.alt !== cur) {
              accCp = info.alt === 1 ? 0xE262 : info.alt === -1 ? 0xE260 : 0xE261;
              state[st] = info.alt;
            }
            y = staffBottomRel - (info.d - bottomStep) * sp / 2;
          }
          noteGeom.push({ i: b, x: nx, y: y, rest: !!n.rest, d: n.d, dot: !!n.dot, p: n.p, info: info, accCp: accCp, start: starts[b], len: M.noteLen(n) });
        }
        var chordGeom = (m.chords || []).map(function (c, ci) {
          var bx = cX + (Math.min(c.beat, cap) / cap) * iW;
          return { ci: ci, x: bx, beat: c.beat, sym: c.sym };
        });
        /* 마디 안 나머지(마지막 음표 뒤 여백) */
        sys.measures.push({
          mi: mi, x: xcur, w: w, cX: cX, iW: iW,
          notes: noteGeom, chords: chordGeom, used: acc, cap: cap,
          last: (mi === total - 1), sysLast: (j === grp.length - 1)
        });
        xcur += w;
      }
      sys.absY = titleH + si * sysH;
      systems.push(sys);
      idx += grp.length; si++;
    }
    var height = titleH + systems.length * sysH + (opts.title ? 8 : 4);
    return {
      song: song, pageW: pageW, sp: sp, sc: sc, margin: margin, cap: cap, clef: song.clef, hm: hm,
      sysH: sysH, sysTopPad: sysTopPad, staffH: staffH, staffTopRel: staffTopRel, staffBottomRel: staffBottomRel,
      titleH: titleH, systems: systems, height: height, perLine: per, mobile: mobile, opts: opts
    };
  }

  /* ─────────── 그리기 ─────────── */
  function drawTitle(song, L) {
    var sp = L.sp, W = L.pageW, out = [];
    var fs = L.mobile ? 2.1 * sp : 2.35 * sp;
    var y = fs * 1.25 + 4;
    out.push('<text class="ttl" x="' + f2(L.margin) + '" y="' + f2(y) + '" font-size="' + f2(fs) + '">' + LB.esc(song.title) + '</text>');
    var meta = [];
    meta.push('조 ' + song.key);
    if (song.origKey && song.origKey !== song.key) meta.push('원곡 ' + song.origKey + ' → ' + song.key);
    meta.push(song.timeSig + ' 박자');
    meta.push((song.clef === 'bass' ? '낮은음자리표' : '높은음자리표'));
    meta.push('♩ = ' + song.bpm);
    if (song.bg) meta.push('PDF 배경 악보');
    out.push('<text class="mtx" x="' + f2(L.margin) + '" y="' + f2(y + 1.45 * sp) + '" font-size="' + f2(1.1 * sp) + '">' + LB.esc(meta.join('  ·  ')) + '</text>');
    return out.join('');
  }

  function drawClefKeyTime(song, sys, L) {
    var sp = L.sp, out = [], clef = CLEF[song.clef], hm = L.hm;
    var staffTop = sys.staffTopRel, staffBottom = sys.staffBottomRel;
    /* 음자리표 — gClef 는 G줄(아래에서 2번째), fClef 는 F줄(위에서 2번째)이 기준 */
    var cy = song.clef === 'bass' ? (staffTop + sp) : (staffBottom - sp);
    out.push(go(clef, sys.clefX + 0.08 * sp, cy, sp, 'clef'));
    /* 조표 */
    if (hm.accCount) {
      var pos = hm.fifths > 0 ? SHARP_POS[song.clef] : FLAT_POS[song.clef];
      var g = hm.fifths > 0 ? G.sharp : G.flat;
      for (var i = 0; i < hm.accCount; i++) {
        var d = pos[i];
        var y = staffBottom - (d - clef.bottom) * sp / 2;
        out.push(gc(g, sys.keyX + (i + 0.5) * 0.84 * sp, y, sp, 'ksig'));
      }
    }
    /* 박자표 — 첫 줄만 */
    if (sys.first) {
      var cx = sys.timeX + 0.6 * sp;
      var t = String(song.timeSig).split('/');
      var top = TIME_DIGIT[t[0].charAt(0)] || TIME_DIGIT['4'];
      var bot = TIME_DIGIT[t[1].charAt(0)] || TIME_DIGIT['4'];
      var numG = { cp: top, bb: [20, -250, 450, 251] }, denG = { cp: bot, bb: [20, -250, 450, 251] };
      out.push(gc(numG, cx, staffTop + sp, sp, 'tsig'));
      out.push(gc(denG, cx, staffTop + 3 * sp, sp, 'tsig'));
    }
    return out.join('');
  }

  function drawSystem(song, sys, L, sel) {
    var sp = L.sp, sc = L.sc, out = [];
    var staffTop = sys.staffTopRel, staffBottom = sys.staffBottomRel;
    var clef = CLEF[song.clef];
    /* 오선 5줄 */
    for (var k = 0; k < 5; k++) {
      var y = staffTop + k * sp;
      out.push('<line class="stl" x1="' + f2(sys.x0) + '" y1="' + f2(y) + '" x2="' + f2(sys.x1) + '" y2="' + f2(y) + '" stroke-width="' + f2(0.11 * sp) + '"/>');
    }
    out.push(drawClefKeyTime(song, sys, L));

    sys.measures.forEach(function (mg) {
      var mi = mg.mi;
      var curCls = (sel && sel.cur && sel.cur.m === mi) ? ' mcur' : '';
      var playCls = (sel && sel.play && sel.play.m === mi) ? ' mplay' : '';
      out.push('<rect class="mhit' + curCls + playCls + '" data-m="' + mi + '" x="' + f2(mg.x) + '" y="' + f2(staffTop - 3.85 * sp) + '" width="' + f2(mg.w) + '" height="' + f2(4 * sp + 5.6 * sp) + '" rx="' + f2(0.5 * sp) + '"/>');
      /* 마디번호 — 마디 오른쪽 위에 작게 */
      out.push('<text class="mnum" x="' + f2(mg.x + mg.w - 0.3 * sp) + '" y="' + f2(staffTop - 2.85 * sp) + '" font-size="' + f2(0.95 * sp) + '" text-anchor="end">' + (mi + 1) + '</text>');
      /* 코드 기호 */
      mg.chords.forEach(function (cg) {
        var isSel = sel && sel.chord && sel.chord.m === mi && sel.chord.ci === cg.ci;
        out.push('<text class="chd' + (isSel ? ' sel' : '') + '" data-m="' + mi + '" data-c="' + cg.ci + '" x="' + f2(cg.x + 0.05 * sp) + '" y="' + f2(staffTop - 1.25 * sp) + '" font-size="' + f2(1.72 * sp) + '">' + LB.esc(cg.sym) + '</text>');
      });
      /* 음표 */
      mg.notes.forEach(function (ng) {
        var isSel = sel && sel.note && sel.note.m === mi && sel.note.i === ng.i;
        out.push('<g class="nt' + (isSel ? ' sel' : '') + '" data-m="' + mi + '" data-i="' + ng.i + '">');
        out.push('<circle class="nhit" cx="' + f2(ng.x) + '" cy="' + f2(ng.rest ? staffTop + 2 * sp : ng.y) + '" r="' + f2(1.45 * sp) + '"/>');
        if (isSel) out.push('<circle class="selh" cx="' + f2(ng.x) + '" cy="' + f2(ng.y) + '" r="' + f2(1.15 * sp) + '"/>');
        if (ng.rest) {
          var rg = ng.d === 4 ? G.restWhole : ng.d === 2 ? G.restHalf : ng.d === 1 ? G.restQ : ng.d === 0.5 ? G.rest8 : G.rest16;
          var ry;
          if (ng.d === 4) ry = staffTop + sp;               /* 온쉼표 — 위에서 2번째 줄에 매달림 */
          else if (ng.d === 2) ry = staffTop + 2 * sp;      /* 2분쉼표 — 가운데 줄 위에 */
          else ry = staffTop + 2 * sp;
          if (ng.d === 4 || ng.d === 2) out.push(go(rg, ng.x - 0.55 * sp, ry, sp, 'rest'));
          else out.push(gc(rg, ng.x, ry, sp, 'rest'));
          if (ng.dot) out.push(gc(G.dot, ng.x + (ng.d >= 1 ? 0.95 : 0.72) * sp, ry - sp / 2, sp, 'dot'));
        } else {
          var info = ng.info, d = info.d;
          /* 덧줄 */
          for (var s = clef.bottom - 2; s >= d; s -= 2) out.push('<line class="led" x1="' + f2(ng.x - 0.95 * sp) + '" y1="' + f2(staffBottom - (s - clef.bottom) * sp / 2) + '" x2="' + f2(ng.x + 0.95 * sp) + '" y2="' + f2(staffBottom - (s - clef.bottom) * sp / 2) + '" stroke-width="' + f2(0.12 * sp) + '"/>');
          for (var s2 = clef.top + 2; s2 <= d; s2 += 2) out.push('<line class="led" x1="' + f2(ng.x - 0.95 * sp) + '" y1="' + f2(staffBottom - (s2 - clef.bottom) * sp / 2) + '" x2="' + f2(ng.x + 0.95 * sp) + '" y2="' + f2(staffBottom - (s2 - clef.bottom) * sp / 2) + '" stroke-width="' + f2(0.12 * sp) + '"/>');
          /* 임시표 */
          if (ng.accCp) {
            var ag = ng.accCp === 0xE262 ? G.sharp : ng.accCp === 0xE260 ? G.flat : G.natural;
            out.push(gc(ag, ng.x - 1.35 * sp, ng.y, sp, 'acc'));
          }
          var onLine = ((d - clef.bottom) % 2) === 0;
          var up = d < clef.bottom + 4;                   /* 가운데 줄 아래는 기둥 위로 */
          var hw = 147.5 * sc;                            /* 검은 음표 머리 반폭 */
          if (ng.d === 4) {
            out.push(gc(G.noteWhole, ng.x, ng.y, sp, 'nh'));
          } else if (ng.d === 2) {
            out.push(gc(G.noteHalf, ng.x, ng.y, sp, 'nh'));
            out.push(stem(ng.x, ng.y, up, sp, sc, 0));
          } else {
            out.push(gc(G.noteBlack, ng.x, ng.y, sp, 'nh'));
            out.push(stem(ng.x, ng.y, up, sp, sc, ng.d === 0.5 ? 1 : ng.d === 0.25 ? 2 : 0));
          }
          if (ng.dot) out.push(gc(G.dot, ng.x + (ng.d === 4 ? 1.05 : 0.9) * sp, ng.y - (onLine ? sp / 2 : 0), sp, 'dot'));
        }
        out.push('</g>');
      });
      /* 마디선 */
      var bx = mg.x + mg.w;
      if (mg.last) {
        out.push('<line class="bar" x1="' + f2(bx - 0.42 * sp) + '" y1="' + f2(staffTop) + '" x2="' + f2(bx - 0.42 * sp) + '" y2="' + f2(staffBottom) + '" stroke-width="' + f2(0.12 * sp) + '"/>');
        out.push('<line class="bar" x1="' + f2(bx - 0.08 * sp) + '" y1="' + f2(staffTop) + '" x2="' + f2(bx - 0.08 * sp) + '" y2="' + f2(staffBottom) + '" stroke-width="' + f2(0.34 * sp) + '"/>');
      } else {
        out.push('<line class="bar" x1="' + f2(bx) + '" y1="' + f2(staffTop) + '" x2="' + f2(bx) + '" y2="' + f2(staffBottom) + '" stroke-width="' + f2(0.14 * sp) + '"/>');
      }
      /* 현재 입력 박자 표시(점선) */
      if (sel && sel.cur && sel.cur.m === mi && sel.cur.beat != null) {
        var cx2 = mg.cX + (Math.min(sel.cur.beat, mg.cap) / mg.cap) * mg.iW;
        out.push('<line class="cbeat" x1="' + f2(cx2) + '" y1="' + f2(staffTop - 0.6 * sp) + '" x2="' + f2(cx2) + '" y2="' + f2(staffBottom + 0.8 * sp) + '" stroke-width="' + f2(0.16 * sp) + '" stroke-dasharray="' + f2(0.5 * sp) + ' ' + f2(0.4 * sp) + '"/>');
      }
    });
    return out.join('');
  }

  /* 기둥 + 깃발 — flags: 0 없음, 1(8분), 2(16분) */
  function stem(nx, ny, up, sp, sc, flags) {
    var hw = 147.5 * sc;
    var len = 3.5 * sp;
    var sw = 0.13 * sp;
    var x = up ? nx + hw - sw / 2 : nx - hw + sw / 2;
    var y1 = up ? ny - 0.05 * sp : ny + 0.05 * sp;
    var y2 = up ? ny - len : ny + len;
    var out = '<line class="stem" x1="' + f2(x) + '" y1="' + f2(y1) + '" x2="' + f2(x) + '" y2="' + f2(y2) + '" stroke-width="' + f2(sw) + '"/>';
    if (flags >= 1) {
      var fg = up ? G.flag8up : G.flag8dn;
      out += go(fg, up ? x : x + sw, y2, sp, 'flag');
    }
    if (flags >= 2) {
      var fg2 = up ? G.flag16up : G.flag16dn;
      out += go(fg2, up ? x : x + sw, up ? y2 + 0.62 * sp : y2 - 0.62 * sp, sp, 'flag');
    }
    return out;
  }

  /* 화면/인쇄용 SVG 한 장 (모든 줄) */
  function buildSvg(song, L, sel, opts) {
    opts = opts || {};
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" class="score-svg" viewBox="0 0 ' + f2(L.pageW) + ' ' + f2(L.height) + '" width="' + f2(L.pageW) + '" height="' + f2(L.height) + '" role="img" aria-label="' + LB.esc(song.title) + ' 악보">');
    if (opts.title) out.push(drawTitle(song, L));
    L.systems.forEach(function (sys) {
      out.push('<g class="sys" transform="translate(0,' + f2(sys.absY) + ')">' + drawSystem(song, sys, L, sel) + '</g>');
    });
    out.push('</svg>');
    return out.join('');
  }

  /* A4 인쇄용: 쪽 나눔 */
  function buildPrintPages(song, sel) {
    var pageW = 720, sp = 9.4, margin = 44;
    var L = computeLayout(song, pageW, { sp: sp, margin: margin, title: true });
    var pageH = 1018, usableTop = 20, usableBottom = pageH - 26;
    var pages = [], cur = null;
    function newPage(first) {
      cur = { first: first, items: [], y: first ? L.titleH : usableTop };
      pages.push(cur);
    }
    newPage(true);
    L.systems.forEach(function (sys, i) {
      if (cur.y + L.sysH > usableBottom) newPage(false);
      cur.items.push({ sys: sys, y: cur.y });
      cur.y += L.sysH;
    });
    return pages.map(function (p) {
      var h = Math.max(p.y + 8, p.first ? L.titleH + L.sysH : 400);
      var s = '<svg xmlns="http://www.w3.org/2000/svg" class="psvg" viewBox="0 0 ' + pageW + ' ' + f2(h) + '" style="width:100%;height:auto">';
      if (p.first) s += drawTitle(song, L);
      p.items.forEach(function (it) {
        s += '<g class="sys" transform="translate(0,' + f2(it.y) + ')">' + drawSystem(song, it.sys, L, sel) + '</g>';
      });
      s += '</svg>';
      return s;
    });
  }

  /* 스킷치/탭 위치 → 마디 찾기 등에 쓰는 도우미 */
  function systemAt(L, y) {
    for (var i = 0; i < L.systems.length; i++) {
      var s = L.systems[i];
      if (y >= s.absY && y < s.absY + L.sysH) return s;
    }
    return L.systems[L.systems.length - 1] || null;
  }
  function measureAtX(sys, x) {
    if (!sys) return null;
    for (var i = 0; i < sys.measures.length; i++) {
      var m = sys.measures[i];
      if (x >= m.x && x < m.x + m.w) return m;
    }
    return null;
  }

  function fontDataUrl() {
    if (fontDataUrl._p) return fontDataUrl._p;
    fontDataUrl._p = new Promise(function (resolve, reject) {
      fetch('assets/bravura.otf').then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
        var b = new Uint8Array(buf), s = '';
        for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        resolve('data:font/otf;base64,' + btoa(s));
      }).catch(reject);
    });
    return fontDataUrl._p;
  }
  function svgStyle(fontUrl) {
    return '<style>@font-face{font-family:LeadBookMusic;src:url(' + fontUrl + ') format("opentype");}' +
      'text{font-family:"Noto Sans KR","Malgun Gothic",Arial,sans-serif;fill:#13233a}' +
      'text.mg,text.chd{font-family:LeadBookMusic,sans-serif}' +
      'text.mg{fill:#13233a}text.chd{font-family:"Noto Sans KR","Malgun Gothic",Arial,sans-serif;font-weight:700;fill:#0b4a8f}' +
      'text.ttl{font-weight:800;fill:#0e2038}text.mtx,text.mnum{fill:#6c7a8c}' +
      '.stl,.led,.bar,.stem{stroke:#25303f;fill:none}.led{stroke-width:1.2px}.stem{stroke-width:1.6px}' +
      '.selh{fill:rgba(245,166,35,.28);stroke:#e08e00;stroke-width:1.5px}' +
      '.chd.sel{fill:#c2410c}.cbeat{stroke:#e08e00}.mplay{fill:rgba(45,140,240,.12)}.mcur{fill:rgba(245,166,35,.10)}' +
      '</style>';
  }
  /* PNG 저장용 — 글꼴을 품은 독립 SVG */
  async function standaloneSvg(song) {
    var pageW = 860;
    var L = computeLayout(song, pageW, { sp: 11, margin: 26, title: true });
    var inner = buildSvg(song, L, null, { title: true });
    var fontUrl = await fontDataUrl();
    return inner.replace('<svg ', '<svg style="background:#ffffff" ').replace(/(<svg[^>]*>)/, '$1' + svgStyle(fontUrl) + '<rect width="100%" height="100%" fill="#ffffff"/>');
  }

  LB.Render = {
    CLEF: CLEF, G: G, computeLayout: computeLayout, buildSvg: buildSvg, buildPrintPages: buildPrintPages,
    drawSystem: drawSystem, drawTitle: drawTitle, headerMetrics: headerMetrics,
    systemAt: systemAt, measureAtX: measureAtX, standaloneSvg: standaloneSvg, svgStyle: svgStyle, fontDataUrl: fontDataUrl
  };
})(window);
