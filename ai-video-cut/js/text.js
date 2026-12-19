/* ============================================================
   ✂️ AI 영상편집기 — text.js
   · SRT · 대본 붙여넣기 파싱
   · 넷플릭스 한국어 자막처럼 '한 줄씩' 자동 분할
   · 비슷한 문장 반복(말실수) 감지 — 앞부분을 자르고 뒷부분만 남기기
   · 자막 .srt 만들기 (컷 반영한 편집 후 시간으로)
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AVC;

  /* ---------- 시간 글자 ---------- */
  function parseStamp(s) {
    s = String(s || '').trim().replace(',', '.');
    var m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
    if (m) return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
    m = s.match(/^(\d+(?:\.\d+)?)$/);
    if (m) return Number(m[1]);
    return null;
  }
  function srtTime(t) {
    t = Math.max(0, Number(t) || 0);
    var ms = Math.round(t * 1000);
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    function p3(n) { return (n < 10 ? '00' : n < 100 ? '0' : '') + n; }
    return p2(h) + ':' + p2(m) + ':' + p2(s) + ',' + p3(ms);
  }

  /* ---------- SRT 파싱 ---------- */
  function parseSRT(text) {
    var out = [];
    var norm = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    var re = /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})[^\n]*\n?([\s\S]*?)(?=\n\s*\n\s*(?:\d+\s*\n)?\s*\d{1,2}:\d{2}[:.,]|\s*$)/g;
    var m, found = false;
    while ((m = re.exec(norm)) !== null) {
      found = true;
      var s = parseStamp(m[1]), e = parseStamp(m[2]);
      var body = String(m[3] || '').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l && !/^\d+$/.test(l); }).join(' ').replace(/\s+/g, ' ').trim();
      if (s == null || e == null || !body) continue;
      out.push({ s: s, e: Math.max(e, s + 0.1), text: body });
    }
    if (!found) {
      /* --> 만 있고 시간 형식이 조금 다른 경우 — 줄 단위로 느슨하게 */
      var lines = norm.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var mm = lines[i].match(/(\d{1,2}:\d{2}(?::\d{2})?(?:[,.]\d{1,3})?)\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[,.]\d{1,3})?)/);
        if (!mm) continue;
        var ss = parseStamp(mm[1]), ee = parseStamp(mm[2]);
        var buf = [];
        for (var j = i + 1; j < lines.length; j++) {
          if (lines[j].indexOf('-->') >= 0) break;
          if (lines[j].trim()) buf.push(lines[j].trim());
        }
        var tx = buf.filter(function (l) { return !/^\d+$/.test(l); }).join(' ');
        if (ss != null && ee != null && tx) out.push({ s: ss, e: Math.max(ee, ss + 0.1), text: tx });
      }
    }
    out.sort(function (a, b) { return a.s - b.s; });
    return out;
  }

  /* ---------- 대본 파싱 ----------
     돌려주는 값: { timed: true|false, lines: [{s,e,text}] }
     · SRT( --> 있음)              → timed true
     · "00:05 텍스트" / "[00:05] 텍스트" → timed true (시작 시각, 끝은 다음 줄 시작)
     · 그냥 줄글 대본               → timed false (앱이 영상 길이에 맞춰 고르게 배치) */
  function parseScript(text) {
    var raw = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim();
    if (!raw) return { timed: false, lines: [] };
    if (/-->/.test(raw)) {
      var arr = parseSRT(raw);
      return { timed: true, lines: arr.map(function (c) { return { s: c.s, e: c.e, text: c.text }; }) };
    }
    var rows = raw.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var timed = rows.some(function (l) { return /^\[?\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?\]?[\s)]+\S/.test(l); });
    var lines = [];
    if (timed) {
      var curStart = null, curText = '';
      var flush = function (end) {
        if (curStart != null && curText.trim()) lines.push({ s: curStart, e: end, text: curText.trim() });
      };
      rows.forEach(function (l, idx) {
        var m = l.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?[\s)]+(.*)$/);
        if (m) {
          if (curStart != null) flush(parseStamp(m[1]));
          curStart = parseStamp(m[1]) || 0; curText = m[2];
        } else {
          curText += ' ' + l.replace(/^[-•*]\s*/, '');
        }
      });
      if (curStart != null) flush(null);
      /* 끝 시각이 없는 마지막 줄은 뒤에서 채운다 */
      return { timed: true, lines: lines.map(function (c, i) {
        var e = c.e;
        if (e == null) e = (i + 1 < lines.length ? lines[i + 1].s : null);
        return { s: c.s, e: e, text: c.text };
      }), openEnd: true };
    }
    rows.forEach(function (l) {
      var t = l.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '').replace(/\s+/g, ' ').trim();
      if (t) lines.push({ s: null, e: null, text: t });
    });
    return { timed: false, lines: lines };
  }

  /* ---------- 한 줄 나누기 ---------- */
  /* 넷플릭스 한국어 자막처럼 한 줄에 maxChars 이하로 자른다(문장부호 → 띄어쓰기 순으로 끊기) */
  function splitOneLine(text, maxChars) {
    maxChars = Math.max(6, Math.round(Number(maxChars) || 16));
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    if (t.length <= maxChars) return [t];

    /* 문장 단위로 먼저 나눈다 (. ? ! … 그리고 "다." 처럼 끝나는 경우) */
    var sentences = t.match(/[^.!?…]+(?:[.!?…]+["')\]」』”’]?|$)/g) || [t];
    sentences = sentences.map(function (s) { return s.trim(); }).filter(Boolean);
    if (!sentences.length) sentences = [t];

    var out = [];
    sentences.forEach(function (sen) {
      if (sen.length <= maxChars) { out.push(sen); return; }
      var words = sen.split(' ');
      var cur = '';
      words.forEach(function (w) {
        if (!w) return;
        if (!cur) {
          if (w.length <= maxChars) { cur = w; return; }
          /* 너무 긴 낱말은 maxChars 씩 강제로 자른다 */
          var rest = w;
          while (rest.length > maxChars) { out.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
          cur = rest;
          return;
        }
        if ((cur + ' ' + w).length <= maxChars) { cur += ' ' + w; return; }
        /* 조사·어미가 앞말에 붙는 한국어 특성: 낱말 하나가 다음 줄로 넘어가면 그만큼 자연스럽다 */
        out.push(cur); cur = '';
        if (w.length <= maxChars) { cur = w; return; }
        var rest2 = w;
        while (rest2.length > maxChars) { out.push(rest2.slice(0, maxChars)); rest2 = rest2.slice(maxChars); }
        cur = rest2;
      });
      if (cur) out.push(cur);
    });

    /* 아주 짧은 꼬리(1~2글자)는 앞 줄과 합친다(가능하면) */
    for (var i = out.length - 1; i > 0; i--) {
      if (out[i].length <= 2 && (out[i - 1].length + 1 + out[i].length) <= maxChars) {
        out[i - 1] = out[i - 1] + ' ' + out[i];
        out.splice(i, 1);
      }
    }
    return out;
  }

  /* ---------- 시간 배분해서 자막 목록 만들기 ----------
     lines: [{s,e,text}] (s/e 가 null 이면 duration 에 맞춰 글자 수 비례로 배치)
     반환: [{s,e,text}] — 한 줄씩 나눈 자막 */
  function buildCues(lines, opts) {
    opts = opts || {};
    var maxChars = opts.maxChars || 16;
    var duration = Number(opts.duration) || 0;
    var out = [];
    var list = (lines || []).filter(function (l) { return l && String(l.text || '').trim(); });
    if (!list.length) return out;

    /* 시간이 없는 줄이 섞이면: 전체 duration 을 글자 수 비례로 나눠 준다 */
    if (list.every(function (l) { return l.s == null; })) {
      var totalChars = list.reduce(function (a, l) { return a + Math.max(1, String(l.text).trim().length); }, 0);
      var dur = duration > 0 ? duration : Math.max(3, list.length * 3);
      var t = 0;
      list.forEach(function (l) {
        var len = Math.max(1, String(l.text).trim().length);
        var d = dur * len / totalChars;
        l._s = t; l._e = t + d; t += d;
      });
    } else {
      list.forEach(function (l, i) {
        if (l.s != null && l.e != null && l.e > l.s) { l._s = l.s; l._e = l.e; return; }
        if (l.s != null) {
          l._s = l.s;
          var next = null;
          for (var j = i + 1; j < list.length; j++) if (list[j].s != null) { next = list[j].s; break; }
          l._e = next != null ? Math.max(l.s + 0.3, next) : Math.max(l.s + 3, duration || (l.s + 3));
          return;
        }
        /* 일부만 시간이 있는 경우 — 앞 줄 끝 ~ 다음 시간 줄 시작 사이에 배치 */
        l._s = 0; l._e = duration || 3;
      });
      /* s 가 null 이지만 일부 시간이 있는 줄들: 이전 줄 끝에서 시작하도록 고친다 */
      var prevEnd = 0;
      list.forEach(function (l, i) {
        if (l.s == null) {
          l._s = prevEnd;
          var nxt = null;
          for (var j = i + 1; j < list.length; j++) if (list[j].s != null) { nxt = list[j].s; break; }
          l._e = nxt != null ? nxt : (duration || prevEnd + 3);
        }
        prevEnd = Math.max(prevEnd, l._e);
      });
    }

    list.forEach(function (l) {
      var s = l._s, e = Math.max(l._e, l._s + 0.2);
      if (duration > 0) { s = Math.min(s, duration); e = Math.min(e, duration); }
      if (e - s < 0.04) return;
      var parts = splitOneLine(l.text, maxChars);
      if (!parts.length) return;
      var total = parts.reduce(function (a, p) { return a + p.length; }, 0);
      var cur = s;
      parts.forEach(function (p, idx) {
        var d = (e - s) * (p.length / total);
        var ce = idx === parts.length - 1 ? e : cur + d;
        out.push({ s: cur, e: ce, text: p });
        cur = ce;
      });
    });

    out.sort(function (a, b) { return a.s - b.s; });
    /* 겹치면 앞 자막 끝을 다음 자막 시작으로 */
    for (var i = 1; i < out.length; i++) {
      if (out[i].s < out[i - 1].e) out[i - 1].e = Math.max(out[i - 1].s + 0.05, out[i].s);
    }
    return out;
  }

  /* ---------- 비슷한 문장(반복) 찾기 ---------- */
  function normText(t) {
    return String(t || '').toLowerCase().replace(/[\s.,!?…~"'“”‘’()\[\]\-·:;]+/g, '');
  }
  function bigrams(x) {
    var out = {};
    for (var i = 0; i < x.length - 1; i++) { var g = x.slice(i, i + 2); out[g] = (out[g] || 0) + 1; }
    return out;
  }
  function similarity(a, b) {
    var x = normText(a), y = normText(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    var short = x.length <= y.length ? x : y, long = x.length <= y.length ? y : x;
    var contain = long.indexOf(short) >= 0 ? (0.55 + 0.42 * short.length / long.length) : 0;
    if (x.length < 2 || y.length < 2) return contain;
    var bx = bigrams(x), by = bigrams(y), inter = 0, total = 0;
    Object.keys(bx).forEach(function (g) { total += bx[g]; if (by[g]) inter += Math.min(bx[g], by[g]); });
    Object.keys(by).forEach(function (g) { total += by[g]; });
    var dice = total ? (2 * inter / total) : 0;
    return Math.max(dice, contain);
  }

  /* 앞말이 겹치는 재시작(말실수) 점수 — "오늘은 오늘" → "오늘은 날씨가 좋네요" 처럼
     짧게 끊고 다시 시작한 경우. 앞 문장이 아주 짧고 바로 뒤에서 다시 말할 때만 인정한다 */
  function prefixScore(a, b, gap) {
    var x = normText(a), y = normText(b);
    var short = x.length <= y.length ? x : y, long = x.length <= y.length ? y : x;
    if (short.length < 3 || short.length > 12) return 0;
    if (short.length > long.length * 0.75) return 0;
    if (gap != null && gap > 2.5) return 0;
    var n = 0;
    while (n < short.length && short[n] === long[n]) n++;
    if (n < 3 || n < short.length * 0.55) return 0;
    return 0.55 + 0.4 * (n / long.length);
  }

  /* 반복 목록: [{ i, j, score, a, b }] — i(앞)가 말실수(자를 곳), j(뒤)가 남길 곳 */
  function findRepeats(cues) {
    var out = [];
    if (!Array.isArray(cues)) return out;
    /* 원래 순서(시간) 기준 */
    var arr = cues.slice().sort(function (a, b) { return a.s - b.s; });
    for (var i = 0; i < arr.length; i++) {
      var a = arr[i];
      if (a.repCut) continue;
      var na = normText(a.text);
      if (na.length < 2) continue;
      var best = null;
      for (var j = i + 1; j < arr.length && j <= i + 4; j++) {
        var b = arr[j];
        if (b.repCut) continue;
        var gap = b.s - a.e;
        if (gap > 6) break;                 /* 너무 멀면 반복으로 보지 않는다 */
        var nb = normText(b.text);
        if (nb.length < 2) continue;
        var sc = Math.max(similarity(a.text, b.text), prefixScore(a.text, b.text, gap));
        if (sc < 0.55) continue;
        /* 앞 문장이 뒤 문장보다 짧거나(다시 시작한 말머리) 거의 같은 문장일 때만 앞을 '말실수'로 본다 */
        if (!(na.length <= nb.length || sc >= 0.85)) continue;
        if (!best || sc > best.score) best = { j: j, score: sc };
      }
      if (best) out.push({ i: i, j: best.j, score: best.score, a: a, b: arr[best.j] });
    }
    return out;
  }

  /* ---------- .srt 만들기 (컷을 뺀 편집 후 시간 기준) ---------- */
  function buildSrt(project) {
    var cues = (project.cues || []).slice().sort(function (a, b) { return a.s - b.s; });
    var ks = A.keepSegs(project);
    var blocks = [];
    cues.forEach(function (c) {
      if (c.repCut) return;
      if (!c.text || !c.text.trim()) return;
      ks.forEach(function (k) {
        var s = Math.max(c.s, k.s), e = Math.min(c.e, k.e);
        if (e - s < 0.08) return;
        var os = k.off + (s - k.s), oe = k.off + (e - k.s);
        blocks.push({ s: os, e: oe, text: c.text.trim() });
      });
    });
    blocks.sort(function (a, b) { return a.s - b.s; });
    for (var i = 1; i < blocks.length; i++) {
      if (blocks[i].s < blocks[i - 1].e) blocks[i - 1].e = Math.max(blocks[i - 1].s + 0.05, blocks[i].s);
    }
    return blocks.map(function (b, i) {
      return (i + 1) + '\n' + srtTime(b.s) + ' --> ' + srtTime(b.e) + '\n' + b.text.replace(/\n+/g, ' ') + '\n';
    }).join('\n');
  }

  /* 받아쓰기 segments → 대본 줄 [{s,e,text}] */
  function segmentsToLines(segments, offset) {
    return (segments || []).map(function (g) {
      return { s: (Number(g.start) || 0) + (offset || 0), e: (Number(g.end) || 0) + (offset || 0), text: String(g.text || '').trim() };
    }).filter(function (l) { return l.text && l.e > l.s; });
  }

  global.AVC.Text = {
    parseStamp: parseStamp, srtTime: srtTime, parseSRT: parseSRT, parseScript: parseScript,
    splitOneLine: splitOneLine, buildCues: buildCues, similarity: similarity, normText: normText,
    prefixScore: prefixScore, findRepeats: findRepeats, buildSrt: buildSrt, segmentsToLines: segmentsToLines
  };
})(window);
