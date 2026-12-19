/* ============================================================
   ✂️ AI 영상편집기 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
     — 프로젝트·자막·컷 구간·자막 설정·Groq 키 모두 암호문 안에만 있다
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'avc.data.v1',   /* 프로젝트·자막·설정·키 (암호문) */
    dev: 'avc.dev.v1',     /* 이 기기 열쇠 */
    sync: 'avc.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'avc.ui.v1'        /* 화면 기억(마지막 탭·프로젝트) — 개인 자료 아님 */
  };

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  /* ---------- 작은 도구 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }
  function clamp(v, a, b) { v = Number(v); if (!isFinite(v)) v = a; return v < a ? a : v > b ? b : v; }
  /* 00:03.2 (소수점 한 자리) */
  function fmtTime(t) {
    t = Math.max(0, Number(t) || 0);
    var m = Math.floor(t / 60), s = t - m * 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  /* 00:03 (정수 초) */
  function fmtClock(t) {
    t = Math.max(0, Math.round(Number(t) || 0));
    var m = Math.floor(t / 60), s = t - m * 60;
    return (m < 10 ? '0' : '') + m + ':' + pad(s);
  }
  function fmtDurWords(sec) {
    sec = Math.max(0, Number(sec) || 0);
    if (sec < 60) return sec.toFixed(1) + '초';
    var m = Math.floor(sec / 60), s = Math.round(sec - m * 60);
    return m + '분 ' + s + '초';
  }
  function uid(prefix) { return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function debounce(fn, ms) {
    var t = null;
    function d() { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 300); }
    d.flush = function () { clearTimeout(t); };
    return d;
  }
  function readJSON(k, dv) {
    try { var raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : (dv === undefined ? null : dv); } catch (e) { return dv === undefined ? null : dv; }
  }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function removeKey(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------- 암호 ---------- */
  function toB64(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(String(s || ''));
    var b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function aesKey(raw, usage) { return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usage || ['encrypt', 'decrypt']); }
  async function aesEnc(key, text) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(String(text)));
    return { iv: toB64(iv), ct: toB64(ct) };
  }
  async function aesDec(key, ivB64, ctB64) {
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64));
    return dec.decode(pt);
  }
  async function pbkdf2(pass, salt, iter) {
    var base = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter || 150000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b)); }

  /* ---------- 자막 스타일 · 프리셋 ---------- */
  /* size: 영상 가로폭에 대한 글자 크기 %, box: 배경 박스, boxOpacity: 박스 진하기,
     pos: top|middle|bottom, color: 글자색, weight: 굵기 */
  function defaultStyle() {
    return { size: 5.8, box: true, boxOpacity: 0.55, pos: 'bottom', color: '#ffffff', weight: 800 };
  }
  var BUILTIN_PRESETS = [
    { id: 'netflix', name: '넷플릭스 박스', style: { size: 5.8, box: true, boxOpacity: 0.55, pos: 'bottom', color: '#ffffff', weight: 800 } },
    { id: 'youtube', name: '유튜브 옐로우', style: { size: 6.4, box: false, boxOpacity: 0.5, pos: 'bottom', color: '#ffe14d', weight: 900 } },
    { id: 'clean', name: '심플 화이트', style: { size: 5.4, box: false, boxOpacity: 0.45, pos: 'bottom', color: '#ffffff', weight: 800 } },
    { id: 'top', name: '상단 안내', style: { size: 5.4, box: true, boxOpacity: 0.62, pos: 'top', color: '#ffffff', weight: 800 } }
  ];
  var COLORS = [
    { id: '#ffffff', name: '흰색' }, { id: '#ffe14d', name: '노랑' }, { id: '#7ff5e6', name: '민트' }, { id: '#101418', name: '검정' }
  ];

  function normalizeStyle(s) {
    var d = defaultStyle();
    if (!s || typeof s !== 'object') return d;
    var pos = ['top', 'middle', 'bottom'].indexOf(s.pos) >= 0 ? s.pos : d.pos;
    var color = /^#[0-9a-fA-F]{3,8}$/.test(String(s.color || '')) ? String(s.color) : d.color;
    return {
      size: clamp(s.size == null ? d.size : s.size, 3, 11),
      box: s.box == null ? d.box : !!s.box,
      boxOpacity: clamp(s.boxOpacity == null ? d.boxOpacity : s.boxOpacity, 0.1, 0.95),
      pos: pos,
      color: color,
      weight: clamp(s.weight == null ? d.weight : s.weight, 400, 900)
    };
  }

  /* ---------- 기본 설정 ---------- */
  function defaultAnalyze() { return { threshold: -38, minSil: 0.45, pad: 0.08 }; }

  function defaultSettings() {
    return {
      groqKey: '',
      model: 'whisper-large-v3-turbo',
      maxChars: 16,
      style: defaultStyle(),
      preset: 'netflix',
      presets: [],                 /* 사용자가 저장한 프리셋 [{id,name,style}] */
      analyze: defaultAnalyze(),
      quality: '1280',             /* 내보내기 화질: orig | 1280 | 854 */
      upd: 0
    };
  }

  function normalizeSettings(s) {
    var d = defaultSettings();
    if (!s || typeof s !== 'object') return d;
    var out = defaultSettings();
    out.groqKey = String(s.groqKey == null ? '' : s.groqKey).trim().slice(0, 400);
    out.model = ['whisper-large-v3-turbo', 'whisper-large-v3'].indexOf(s.model) >= 0 ? s.model : d.model;
    out.maxChars = Math.round(clamp(s.maxChars == null ? d.maxChars : s.maxChars, 8, 30));
    out.style = normalizeStyle(s.style);
    out.preset = String(s.preset || 'netflix').slice(0, 30);
    out.presets = (Array.isArray(s.presets) ? s.presets : []).map(function (p) {
      if (!p || !p.id) return null;
      return { id: String(p.id), name: String(p.name || '내 프리셋').slice(0, 24), style: normalizeStyle(p.style) };
    }).filter(Boolean).slice(0, 20);
    var a = s.analyze && typeof s.analyze === 'object' ? s.analyze : {};
    out.analyze = {
      threshold: clamp(a.threshold == null ? d.analyze.threshold : a.threshold, -60, -15),
      minSil: clamp(a.minSil == null ? d.analyze.minSil : a.minSil, 0.15, 2),
      pad: clamp(a.pad == null ? d.analyze.pad : a.pad, 0, 0.4)
    };
    out.quality = ['orig', '1280', '854'].indexOf(s.quality) >= 0 ? s.quality : d.quality;
    out.upd = Number(s.upd) || 0;
    return out;
  }

  /* ---------- 프로젝트 ---------- */
  function emptyProject(name) {
    var now = Date.now();
    return {
      id: uid('p'),
      name: (String(name || '').trim() || '새 프로젝트').slice(0, 60),
      file: { name: '', duration: 0, width: 0, height: 0, size: 0 },
      seg: [],                 /* 영상 전체를 나눈 구간 [{id,s,e,cut,kind}] — cut:true 면 잘라낼 구간 */
      analyzed: false,
      analysis: defaultAnalyze(),
      cues: [],                /* 한 줄 자막 [{id,s,e,text,repCut?}] — 원본 영상 시간 기준 */
      style: defaultStyle(),
      preset: 'netflix',
      transcriptFrom: '',
      createdAt: now,
      updatedAt: now
    };
  }

  function segId() { return uid('g'); }
  function cueId() { return uid('c'); }

  function normalizeSeg(g, dur) {
    if (!g) return null;
    var s = clamp(g.s, 0, dur), e = clamp(g.e, 0, dur);
    if (!(e > s)) return null;
    var kind = ['quiet', 'voice', 'repeat', 'manual'].indexOf(g.kind) >= 0 ? g.kind : (g.cut ? 'quiet' : 'voice');
    return { id: String(g.id || segId()), s: s, e: e, cut: !!g.cut, kind: kind };
  }

  function normalizeCue(c, dur) {
    if (!c) return null;
    var text = String(c.text == null ? '' : c.text).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) return null;
    var s = clamp(c.s, 0, dur);
    var e = clamp(c.e, 0, dur);
    if (e - s < 0.05) e = Math.min(dur, s + 0.3);
    return { id: String(c.id || cueId()), s: s, e: Math.max(e, s + 0.05), text: text, repCut: !!c.repCut };
  }

  function normalizeProject(p, settings) {
    if (!p || !p.id) return null;
    var d = settings || defaultSettings();
    var f = p.file && typeof p.file === 'object' ? p.file : {};
    var dur = Math.max(0, Number(f.duration) || 0);
    var out = {
      id: String(p.id),
      name: String(p.name || '새 프로젝트').trim().slice(0, 60) || '새 프로젝트',
      file: {
        name: String(f.name || '').slice(0, 200),
        duration: dur,
        width: Math.max(0, Math.round(Number(f.width) || 0)),
        height: Math.max(0, Math.round(Number(f.height) || 0)),
        size: Math.max(0, Number(f.size) || 0)
      },
      analyzed: !!p.analyzed,
      analysis: {
        threshold: clamp(p.analysis && p.analysis.threshold != null ? p.analysis.threshold : d.analyze.threshold, -60, -15),
        minSil: clamp(p.analysis && p.analysis.minSil != null ? p.analysis.minSil : d.analyze.minSil, 0.15, 2),
        pad: clamp(p.analysis && p.analysis.pad != null ? p.analysis.pad : d.analyze.pad, 0, 0.4)
      },
      style: normalizeStyle(p.style || d.style),
      preset: String(p.preset || 'netflix').slice(0, 30),
      transcriptFrom: String(p.transcriptFrom || '').slice(0, 40),
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Date.now()
    };
    out.seg = (Array.isArray(p.seg) ? p.seg : []).map(function (g) { return normalizeSeg(g, dur); }).filter(Boolean);
    out.seg.sort(function (a, b) { return a.s - b.s; });
    /* 구간이 영상 전체를 빈틈없이 덮도록(끝이 잘린 자료도 안전하게) */
    if (dur > 0 && out.seg.length) out.seg = fillGaps(out.seg, dur);
    out.cues = (Array.isArray(p.cues) ? p.cues : []).map(function (c) { return normalizeCue(c, dur); }).filter(Boolean);
    out.cues.sort(function (a, b) { return a.s - b.s || a.e - b.e; });
    if (out.cues.length > 3000) out.cues = out.cues.slice(0, 3000);
    return out;
  }

  /* 빈틈을 '유지' 구간으로 메운다 */
  function fillGaps(seg, dur) {
    var out = [];
    var cur = 0;
    seg.forEach(function (g) {
      if (g.s > cur + 0.001) out.push({ id: segId(), s: cur, e: g.s, cut: false, kind: 'voice' });
      g.s = Math.max(g.s, cur);
      if (g.e <= g.s) return;
      out.push(g);
      cur = g.e;
    });
    if (cur < dur - 0.001) out.push({ id: segId(), s: cur, e: dur, cut: false, kind: 'voice' });
    return out;
  }

  function emptyState() {
    return { v: 1, settings: defaultSettings(), projects: [], activeId: '', tomb: {}, updatedAt: 0 };
  }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = { v: 1 };
    out.settings = normalizeSettings(s.settings);
    out.projects = (Array.isArray(s.projects) ? s.projects : []).map(function (p) { return normalizeProject(p, out.settings); }).filter(Boolean);
    var seen = {};
    out.projects = out.projects.filter(function (p) { if (seen[p.id]) return false; seen[p.id] = 1; return true; });
    out.activeId = String(s.activeId || '');
    out.tomb = {};
    if (s.tomb && typeof s.tomb === 'object') {
      Object.keys(s.tomb).forEach(function (k) { var v = Number(s.tomb[k]) || 0; if (v) out.tomb[k] = v; });
    }
    out.updatedAt = Number(s.updatedAt) || 0;
    return out;
  }

  /* ---------- 두 기기 상태 합치기 ---------- */
  function mergeSettings(a, b) {
    a = normalizeSettings(a); b = normalizeSettings(b);
    var base = (b.upd || 0) > (a.upd || 0) ? b : a;
    var other = base === a ? b : a;
    var out = JSON.parse(JSON.stringify(base));
    /* 키는 시각이 같거나 비어 있으면 키가 있는 쪽을 남긴다(빈 키로 덮이지 않게) */
    if (!out.groqKey && other.groqKey) out.groqKey = other.groqKey;
    return normalizeSettings(out);
  }

  function mergeStates(a, b) {
    a = normalizeState(a); b = normalizeState(b);
    var tomb = {};
    [a.tomb, b.tomb].forEach(function (t) { Object.keys(t).forEach(function (k) { tomb[k] = Math.max(tomb[k] || 0, t[k] || 0); }); });

    var map = {};
    a.projects.concat(b.projects).forEach(function (p) {
      var cur = map[p.id];
      if (!cur) { map[p.id] = p; return; }
      if ((p.updatedAt || 0) > (cur.updatedAt || 0)) map[p.id] = p;
      else if ((p.updatedAt || 0) === (cur.updatedAt || 0)) {
        /* 시각이 같으면 내용이 더 많은 쪽 */
        var score = function (x) { return x.cues.length + x.seg.length; };
        if (score(p) > score(cur)) map[p.id] = p;
      }
    });
    var projects = Object.keys(map).map(function (k) { return map[k]; }).filter(function (p) {
      return !(tomb[p.id] && tomb[p.id] >= (p.updatedAt || 0));
    });
    projects.sort(function (x, y) { return (y.updatedAt || 0) - (x.updatedAt || 0); });

    var settings = mergeSettings(a.settings, b.settings);
    var activeId = a.activeId || b.activeId || '';
    return { v: 1, settings: settings, projects: projects, activeId: activeId, tomb: tomb, updatedAt: Date.now() };
  }

  /* ---------- 기기 저장소 ---------- */
  var Store = {
    key: null,
    rawKeyB64: '',
    state: null,
    fresh: false,
    _saveTimer: null,

    async init() {
      var dev = readJSON(LS.dev, null);
      if (!dev || !dev.k) {
        this.rawKeyB64 = toB64(crypto.getRandomValues(new Uint8Array(32)));
        writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
        this.fresh = true;
      } else {
        this.rawKeyB64 = String(dev.k);
      }
      this.key = await aesKey(fromB64(this.rawKeyB64));
      await this.loadState();
    },

    async loadState() {
      var blob = readJSON(LS.data, null);
      if (!blob || !blob.ct) { this.state = emptyState(); this.fresh = true; return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = normalizeState(JSON.parse(json));
      } catch (e) {
        console.warn('자료를 읽지 못했습니다', e);
        this.state = emptyState();
        this.fresh = true;
      }
    },

    async persist() {
      if (!this.key || !this.state) return;
      this.state.updatedAt = Date.now();
      var blob = await aesEnc(this.key, JSON.stringify(this.state));
      writeJSON(LS.data, { v: 1, iv: blob.iv, ct: blob.ct, at: Date.now() });
    },

    save() {
      var self = this;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(function () { self.persist(); }, 120);
    },

    async saveNow() {
      clearTimeout(this._saveTimer);
      await this.persist();
    }
  };

  /* 합쳐진 상태를 이 기기 상태에 반영 (동기화 뒤) */
  function applyMerged(merged) {
    var s = Store.state;
    var m = normalizeState(merged);
    s.settings = m.settings; s.projects = m.projects; s.tomb = m.tomb; s.updatedAt = m.updatedAt;
    if (!s.projects.some(function (p) { return p.id === s.activeId; })) {
      s.activeId = s.projects.length ? s.projects[0].id : '';
    }
  }

  /* ---------- 지금 쓰는 프로젝트 ---------- */
  function current(state) {
    state = state || Store.state;
    if (!state) return null;
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === state.activeId) return state.projects[i];
    return null;
  }
  function touch(p) { if (p) p.updatedAt = Date.now(); }

  /* ---------- 구간 도우미 ---------- */
  /* 잘라낼 구간(병합) */
  function cutRanges(p) {
    if (!p) return [];
    var arr = p.seg.filter(function (g) { return g.cut; }).map(function (g) { return [g.s, g.e]; });
    arr.sort(function (a, b) { return a[0] - b[0]; });
    var out = [];
    arr.forEach(function (r) {
      if (out.length && r[0] <= out[out.length - 1][1] + 0.001) out[out.length - 1][1] = Math.max(out[out.length - 1][1], r[1]);
      else out.push([r[0], r[1]]);
    });
    return out;
  }
  /* 남길 구간 [{s,e}] + 누적 오프셋 */
  function keepSegs(p) {
    var dur = p && p.file ? p.file.duration : 0;
    if (!(dur > 0)) return [];
    var cuts = cutRanges(p);
    var out = [], cur = 0;
    cuts.forEach(function (c) {
      if (c[0] > cur + 0.002) out.push({ s: cur, e: Math.min(c[0], dur) });
      cur = Math.max(cur, c[1]);
    });
    if (cur < dur - 0.002) out.push({ s: cur, e: dur });
    var off = 0;
    out.forEach(function (k) { k.off = off; k.len = k.e - k.s; off += k.len; });
    return out;
  }
  function keptDuration(p) { return keepSegs(p).reduce(function (a, k) { return a + k.len; }, 0); }

  /* 영상 전체를 다시 나누면서 [s,e] 구간만 cut=true 로 바꾼다 (반복 정리·직접 컷) */
  function addCutRange(p, s, e, kind) {
    var dur = p.file.duration;
    s = clamp(s, 0, dur); e = clamp(e, 0, dur);
    if (!(e - s > 0.05)) return 0;
    if (!p.seg.length) p.seg = [{ id: segId(), s: 0, e: dur, cut: false, kind: 'voice' }];
    var out = [], changed = 0;
    p.seg.forEach(function (g) {
      if (g.e <= s + 0.001 || g.s >= e - 0.001) { out.push(g); return; }
      /* 앞 조각(구간 밖) */
      if (g.s < s - 0.001) out.push({ id: segId(), s: g.s, e: s, cut: g.cut, kind: g.kind });
      /* 겹치는 조각 */
      var os = Math.max(g.s, s), oe = Math.min(g.e, e);
      out.push({ id: segId(), s: os, e: oe, cut: true, kind: kind || 'manual' });
      changed++;
      /* 뒤 조각(구간 밖) */
      if (g.e > e + 0.001) out.push({ id: segId(), s: e, e: g.e, cut: g.cut, kind: g.kind });
    });
    out.sort(function (a, b) { return a.s - b.s; });
    p.seg = fillGaps(out.filter(function (g) { return g.e - g.s > 0.001; }), dur);
    return changed;
  }

  /* kind==='repeat' 인 컷 모두 되돌리기 */
  function undoRepeatCuts(p) {
    var out = [], n = 0;
    p.seg.forEach(function (g) {
      if (g.kind === 'repeat' && g.cut) { n++; g.cut = false; g.kind = 'voice'; }
      out.push(g);
    });
    p.seg = out;
    p.cues.forEach(function (c) { c.repCut = false; });
    return n;
  }

  /* 특정 시각이 속한 구간 */
  function segAt(p, t) {
    if (!p) return null;
    for (var i = 0; i < p.seg.length; i++) if (t >= p.seg[i].s && t < p.seg[i].e) return p.seg[i];
    return p.seg.length ? p.seg[p.seg.length - 1] : null;
  }
  function cueAt(p, t) {
    if (!p) return null;
    for (var i = 0; i < p.cues.length; i++) if (t >= p.cues[i].s && t < p.cues[i].e) return p.cues[i];
    return null;
  }
  /* 원본 시각 → 편집 후 시각 (-1 이면 잘려 나가는 부분) */
  function toOutputTime(p, t) {
    var ks = keepSegs(p);
    for (var i = 0; i < ks.length; i++) {
      if (t >= ks[i].s && t < ks[i].e) return ks[i].off + (t - ks[i].s);
    }
    return -1;
  }

  /* ---------- 예시 프로젝트 (처음 실행 시 대본 체험용) ---------- */
  function demoScript() {
    return {
      name: '예시 — 대본으로 체험',
      cues: [
        '안녕하세요 오늘은 영상 편집을 아주 쉽게 해볼게요',
        '오늘은 오늘',
        '오늘은 날씨가 정말 좋네요',
        '다음 문장도 차례대로 테스트해 봅니다'
      ]
    };
  }

  global.AVC = global.AVC || {};
  Object.assign(global.AVC, {
    _applyMerged: applyMerged,
    LS: LS, Store: Store, enc: enc,
    defaultStyle: defaultStyle, normalizeStyle: normalizeStyle, BUILTIN_PRESETS: BUILTIN_PRESETS, COLORS: COLORS,
    defaultAnalyze: defaultAnalyze, defaultSettings: defaultSettings, normalizeSettings: normalizeSettings,
    emptyProject: emptyProject, normalizeProject: normalizeProject, normalizeState: normalizeState,
    mergeStates: mergeStates, emptyState: emptyState, fillGaps: fillGaps, segId: segId, cueId: cueId,
    current: current, touch: touch, cutRanges: cutRanges, keepSegs: keepSegs, keptDuration: keptDuration,
    addCutRange: addCutRange, undoRepeatCuts: undoRepeatCuts, segAt: segAt, cueAt: cueAt, toOutputTime: toOutputTime,
    demoScript: demoScript,
    $: $, $$: $$, esc: esc, pad: pad, clamp: clamp, fmtTime: fmtTime, fmtClock: fmtClock, fmtDurWords: fmtDurWords,
    uid: uid, debounce: debounce, readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec, pbkdf2: pbkdf2, sha256: sha256
  });
})(window);
