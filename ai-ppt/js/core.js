/* ============================================================
   AI PPT 스튜디오 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'ap.data.v1',      /* 발표자료 보관함 (암호문) */
    dev: 'ap.dev.v1',        /* 이 기기 열쇠 */
    sync: 'ap.sync.v1',      /* 동기화 주소·rev·열쇠 */
    settings: 'ap.settings.v1', /* AI 설정 (기기 전용) */
    ui: 'ap.ui.v1'
  };

  var LAYOUT_IDS = ['cover', 'toc', 'summary', 'compare', 'cards', 'table', 'timeline', 'bullets', 'closing'];
  var VARIANT_IDS = ['', 'inv', 'band', 'mono', 'frame'];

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
  function str(v) { return String(v == null ? '' : v); }
  function arrStr(a) { return (Array.isArray(a) ? a : []).map(function (x) { return str(x); }).filter(function (x, i, arr) { return true; }).slice(0, 40); }
  function uid(prefix) { return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clamp(n, a, b) { n = Number(n) || 0; return Math.max(a, Math.min(b, n)); }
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
  function pad(n) { n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }
  function todayLabel(d) { d = d || new Date(); return d.getFullYear() + '. ' + pad(d.getMonth() + 1) + '. ' + pad(d.getDate()) + '.'; }
  function timeAgo(ts) {
    ts = Number(ts) || 0; if (!ts) return '';
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return '방금';
    if (s < 3600) return Math.floor(s / 60) + '분 전';
    if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    if (s < 86400 * 7) return Math.floor(s / 86400) + '일 전';
    var d = new Date(ts);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function sanitizeFile(s) { return String(s || '발표').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').trim().slice(0, 44) || '발표'; }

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
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter || 200000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b)); }
  function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2); return s; }

  /* ---------- 자료 구조 ---------- */
  function emptyDeckMeta() {
    return { topic: '', audience: '', style: 'proposal', count: 8, ratio: '16:9', notes: '', brandName: '' };
  }
  function normalizeSlide(s, i) {
    s = s || {};
    var layout = LAYOUT_IDS.indexOf(s.layout) >= 0 ? s.layout : (i === 0 ? 'cover' : 'bullets');
    var cards = (Array.isArray(s.cards) ? s.cards : []).map(function (c) { return { h: str(c && c.h), b: str(c && c.b) }; });
    var cmp = s.compare || {};
    var tbl = s.table || {};
    var steps = (Array.isArray(s.steps) ? s.steps : []).map(function (st) { return { k: str(st && st.k), h: str(st && st.h), b: str(st && st.b) }; });
    var out = {
      id: str(s.id) || uid('sl'),
      layout: layout,
      variant: VARIANT_IDS.indexOf(s.variant) >= 0 ? s.variant : '',
      title: str(s.title),
      subtitle: str(s.subtitle),
      eyebrow: str(s.eyebrow),
      footer: str(s.footer),
      points: arrStr(s.points),
      cards: cards,
      compare: { lt: str(cmp.lt), li: arrStr(cmp.li), rt: str(cmp.rt), ri: arrStr(cmp.ri) },
      table: { head: arrStr(tbl.head), rows: (Array.isArray(tbl.rows) ? tbl.rows : []).map(arrStr) },
      steps: steps,
      notes: str(s.notes),
      _painted: s._painted === true,
      _tocAuto: s._tocAuto === true,
      _seed: Number(s._seed) || 0
    };
    return out;
  }
  function normalizeDeck(d) {
    d = d || {};
    var now = Date.now();
    var meta = emptyDeckMeta();
    var m = d.meta || {};
    meta.topic = str(m.topic); meta.audience = str(m.audience);
    meta.style = str(m.style) || 'proposal'; meta.count = clamp(m.count || 8, 5, 15);
    meta.ratio = m.ratio === '4:3' ? '4:3' : '16:9'; meta.notes = str(m.notes); meta.brandName = str(m.brandName);
    var c = d.custom || {};
    return {
      id: str(d.id) || uid('dk'),
      title: str(d.title) || str(meta.topic) || '제목 없는 발표',
      createdAt: Number(d.createdAt) || now,
      updatedAt: Number(d.updatedAt) || now,
      meta: meta,
      theme: str(d.theme) || 'navy',
      custom: { brand: str(c.brand), bg: str(c.bg), font: str(c.font) },
      slides: (Array.isArray(d.slides) ? d.slides : []).map(normalizeSlide).slice(0, 30),
      step: d.step === 3 ? 3 : 2
    };
  }
  function emptyState() { return { v: 1, decks: [], activeId: '', tomb: {}, updatedAt: 0 }; }
  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = base;
    out.decks = (Array.isArray(s.decks) ? s.decks : []).map(normalizeDeck).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    out.tomb = (s.tomb && typeof s.tomb === 'object') ? s.tomb : {};
    out.activeId = str(s.activeId);
    if (out.decks.length && !out.decks.some(function (d) { return d.id === out.activeId; })) out.activeId = out.decks[0].id;
    out.updatedAt = Number(s.updatedAt) || 0;
    return out;
  }

  /* 두 기기의 보관함 합치기 — 같은 덱은 더 최근 것을, 삭제는 tomb 이 최신일 때만 */
  function mergeStates(local, remote) {
    var A = normalizeState(local), B = normalizeState(remote);
    var tomb = {};
    Object.keys(A.tomb || {}).forEach(function (k) { tomb[k] = Number(A.tomb[k]) || 0; });
    Object.keys(B.tomb || {}).forEach(function (k) { tomb[k] = Math.max(tomb[k] || 0, Number(B.tomb[k]) || 0); });
    var map = {};
    A.decks.forEach(function (d) { map[d.id] = d; });
    B.decks.forEach(function (d) {
      var ex = map[d.id];
      if (!ex || (d.updatedAt || 0) > (ex.updatedAt || 0)) map[d.id] = d;
    });
    var decks = Object.keys(map).map(function (k) { return map[k]; }).filter(function (d) {
      return !tomb[d.id] || (d.updatedAt || 0) > tomb[d.id];
    }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    var activeId = A.activeId;
    if (decks.length && !decks.some(function (d) { return d.id === activeId; })) activeId = decks[0].id;
    if (!decks.length) activeId = '';
    return normalizeState({ v: 1, decks: decks, activeId: activeId, tomb: tomb, updatedAt: Math.max(A.updatedAt || 0, B.updatedAt || 0) });
  }

  /* ---------- 기기 저장소 ---------- */
  var Store = {
    key: null,
    rawKeyB64: '',
    state: null,
    _saveTimer: null,
    _fromSync: false,

    async init() {
      var dev = readJSON(LS.dev, null);
      if (!dev || !dev.k) {
        this.rawKeyB64 = toB64(crypto.getRandomValues(new Uint8Array(32)));
        writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
      } else {
        this.rawKeyB64 = String(dev.k);
      }
      this.key = await aesKey(fromB64(this.rawKeyB64));
      await this.loadState();
    },

    async loadState() {
      var blob = readJSON(LS.data, null);
      if (!blob || !blob.ct) { this.state = emptyState(); return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = normalizeState(JSON.parse(json));
      } catch (e) {
        console.warn('보관함을 읽지 못했습니다', e);
        this.state = emptyState();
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
      this._saveTimer = setTimeout(function () { self.persist(); }, 140);
    },

    async saveNow() {
      clearTimeout(this._saveTimer);
      await this.persist();
    },

    wipe() { this.state = emptyState(); return this.saveNow(); }
  };

  /* 보관함 다루기 (편집·삭제·복제) */
  var Lib = {
    all() { return Store.state ? Store.state.decks : []; },
    get(id) { return Lib.all().filter(function (d) { return d.id === id; })[0] || null; },
    active() { return Store.state ? Lib.get(Store.state.activeId) : null; },
    setActive(id) { Store.state.activeId = id; Store.save(); },
    add(deck) {
      deck = normalizeDeck(deck);
      Store.state.decks.unshift(deck);
      Store.state.activeId = deck.id;
      Store.state.updatedAt = Date.now();
      return deck;
    },
    touch(deck, quiet) {
      if (!deck) return;
      deck.updatedAt = Date.now();
      Store.state.updatedAt = Date.now();
      /* 목록은 최근 수정 순 */
      var arr = Store.state.decks;
      var idx = arr.indexOf(deck);
      if (idx > 0) { arr.splice(idx, 1); arr.unshift(deck); }
      if (quiet) Store.save(); else Store.save();
    },
    remove(id) {
      Store.state.decks = Store.state.decks.filter(function (d) { return d.id !== id; });
      Store.state.tomb[id] = Date.now();
      if (Store.state.activeId === id) Store.state.activeId = Store.state.decks[0] ? Store.state.decks[0].id : '';
      Store.state.updatedAt = Date.now();
      Store.save();
    },
    duplicate(id) {
      var src = Lib.get(id);
      if (!src) return null;
      var copy = JSON.parse(JSON.stringify(src));
      copy.id = uid('dk');
      copy.title = (src.title || '발표') + ' (복사)';
      copy.createdAt = Date.now(); copy.updatedAt = Date.now();
      copy.slides.forEach(function (s) { s.id = uid('sl'); });
      Store.state.decks.unshift(copy);
      Store.state.activeId = copy.id;
      Store.state.updatedAt = Date.now();
      Store.save();
      return copy;
    }
  };

  global.AP = global.AP || {};
  Object.assign(global.AP, {
    LS: LS, LAYOUT_IDS: LAYOUT_IDS, VARIANT_IDS: VARIANT_IDS,
    Store: Store, Lib: Lib,
    emptyState: emptyState, emptyDeckMeta: emptyDeckMeta, normalizeState: normalizeState, normalizeDeck: normalizeDeck, normalizeSlide: normalizeSlide,
    mergeStates: mergeStates,
    $: $, $$: $$, esc: esc, str: str, arrStr: arrStr, uid: uid, clamp: clamp, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey, pad: pad, todayLabel: todayLabel, timeAgo: timeAgo, sanitizeFile: sanitizeFile,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc, dec: dec
  });
})(window);
