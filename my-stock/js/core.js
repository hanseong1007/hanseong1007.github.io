/* ============================================================
   내 주식 관리 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호키'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'ms.data.v1',   /* 종목·거래·원칙·복기 (암호문) */
    dev: 'ms.dev.v1',     /* 이 기기 열쇠 */
    sync: 'ms.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'ms.ui.v1'        /* 화면 기억(탭) — 개인 자료 아님 */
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
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function dayLabel(s) {
    var d = parseYmd(s);
    if (!d) return String(s || '');
    var w = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + w + ')';
  }
  /* 숫자만 뽑아내기 — '1,234원' '172,000' 모두 */
  function num(v) {
    if (v == null || v === '') return 0;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  function intv(v) { return Math.round(num(v)); }
  function fmt(n) {
    if (n == null || n === '' || isNaN(n)) return '-';
    return Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function won(n) { return fmt(n) + '원'; }
  function pct(n, d) {
    if (n == null || isNaN(n)) return '-';
    var p = Math.pow(10, d == null ? 2 : d);
    return (Math.round(n * p) / p).toFixed(d == null ? 2 : d) + '%';
  }
  function signed(n) { var v = Number(n) || 0; return (v > 0 ? '+' : '') + v; }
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
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter || 200000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b)); }
  function hex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }

  /* ---------- 호가 단위(틱) — 한국 주식 ---------- */
  function tickSize(p) {
    p = Math.abs(Number(p) || 0);
    if (p < 2000) return 1;
    if (p < 5000) return 5;
    if (p < 20000) return 10;
    if (p < 50000) return 50;
    if (p < 200000) return 100;
    if (p < 500000) return 500;
    return 1000;
  }
  function roundTick(p) {
    var t = tickSize(p);
    var v = Math.round((Number(p) || 0) / t) * t;
    return v < t ? t : v;
  }

  /* ---------- 기본 상태 ---------- */
  function emptyState() {
    return {
      v: 1,
      stocks: [],       /* {id, code, name, qty, avg, targetPct, targetPrice, stopPct, stopPrice, reason, price, priceAt, priceSrc, upd} */
      watch: [],        /* {id, code, name, price, priceAt, memo, upd} */
      trades: [],       /* {id, date, code, name, side, qty, price, fee, realized, memo, upd} */
      principles: defaultPrinciples(),
      reviews: [],      /* {id, date, code, name, title, good, bad, lesson, upd} */
      settings: { autoQuote: true, toneFilter: 'all' },
      tomb: {},
      updatedAt: 0
    };
  }

  function defaultPrinciples() {
    var now = Date.now();
    return [
      '매수 전에 "왜 사는지" 한 줄로 적었다',
      '손절선(-%)과 목표가(+%)를 정하고 샀다',
      '한 종목에 내 돈의 30% 넘게 넣지 않는다',
      '물타기는 계획한 금액·횟수 안에서만 한다',
      '오르는 것만 보고 따라 사지 않는다',
      '손실이 나면 원인을 복기 노트에 적는다'
    ].map(function (t, i) { return { id: 'p' + (i + 1) + now.toString(36), text: t, upd: now }; });
  }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.stocks = (Array.isArray(s.stocks) ? s.stocks : []).filter(function (x) { return x && (x.code || x.name); }).map(function (x) {
      return {
        id: x.id || uid('s'), code: String(x.code || '').trim(), name: String(x.name || '').trim(),
        qty: Number(x.qty) || 0, avg: Number(x.avg) || 0,
        targetPct: x.targetPct == null || x.targetPct === '' ? null : Number(x.targetPct),
        targetPrice: x.targetPrice == null || x.targetPrice === '' ? null : Number(x.targetPrice),
        stopPct: x.stopPct == null || x.stopPct === '' ? null : Number(x.stopPct),
        stopPrice: x.stopPrice == null || x.stopPrice === '' ? null : Number(x.stopPrice),
        reason: String(x.reason || ''), memo: String(x.memo || ''),
        price: x.price == null || x.price === '' ? null : Number(x.price),
        priceAt: Number(x.priceAt) || 0, priceSrc: String(x.priceSrc || ''),
        upd: Number(x.upd) || Date.now()
      };
    });
    out.watch = (Array.isArray(s.watch) ? s.watch : []).filter(function (x) { return x && (x.code || x.name); }).map(function (x) {
      return {
        id: x.id || uid('w'), code: String(x.code || '').trim(), name: String(x.name || '').trim(),
        price: x.price == null || x.price === '' ? null : Number(x.price),
        priceAt: Number(x.priceAt) || 0, memo: String(x.memo || ''), upd: Number(x.upd) || Date.now()
      };
    });
    out.trades = (Array.isArray(s.trades) ? s.trades : []).filter(function (t) { return t && t.date; }).map(function (t) {
      return {
        id: t.id || uid('t'), date: String(t.date).slice(0, 10), code: String(t.code || ''), name: String(t.name || ''),
        side: t.side === 'sell' ? 'sell' : 'buy', qty: Number(t.qty) || 0, price: Number(t.price) || 0,
        fee: Number(t.fee) || 0, realized: Number(t.realized) || 0, memo: String(t.memo || ''),
        upd: Number(t.upd) || Date.now()
      };
    }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.upd - a.upd); });
    out.principles = (Array.isArray(s.principles) ? s.principles : base.principles).map(function (p) {
      return { id: p.id || uid('p'), text: String(p.text || ''), upd: Number(p.upd) || Date.now() };
    });
    out.reviews = (Array.isArray(s.reviews) ? s.reviews : []).map(function (r) {
      return {
        id: r.id || uid('r'), date: String(r.date || todayStr()).slice(0, 10), code: String(r.code || ''), name: String(r.name || ''),
        title: String(r.title || ''), good: String(r.good || ''), bad: String(r.bad || ''), lesson: String(r.lesson || ''),
        upd: Number(r.upd) || Date.now()
      };
    }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    out.settings = Object.assign({ autoQuote: true, toneFilter: 'all' }, s.settings || {});
    out.tomb = s.tomb && typeof s.tomb === 'object' ? s.tomb : {};
    return out;
  }

  /* ---------- 기기 저장소 ---------- */
  var Store = {
    key: null,
    rawKeyB64: '',
    state: null,
    _saveTimer: null,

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
        console.warn('자료를 읽지 못했습니다', e);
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
      this._saveTimer = setTimeout(function () { self.persist(); }, 120);
    },

    async saveNow() {
      clearTimeout(this._saveTimer);
      await this.persist();
    },

    wipe() {
      this.state = emptyState();
      return this.saveNow();
    }
  };

  global.MS = global.MS || {};
  Object.assign(global.MS, {
    LS: LS, Store: Store, emptyState: emptyState, normalizeState: normalizeState, defaultPrinciples: defaultPrinciples,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr, parseYmd: parseYmd, dayLabel: dayLabel,
    num: num, intv: intv, fmt: fmt, won: won, pct: pct, signed: signed, uid: uid, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc, tickSize: tickSize, roundTick: roundTick
  });
})(window);
