/* ============================================================
   사장님 세무·절세 계산기 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'tc.data.v1',   /* 보관함·절세 점검표 (암호문) */
    dev: 'tc.dev.v1',     /* 이 기기 열쇠 */
    sync: 'tc.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'tc.ui.v1'        /* 화면 기억(탭·마지막 계산기) — 개인 자료 아님 */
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
  function hex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }

  /* ---------- 기본 상태 ---------- */
  function emptyState() {
    return { v: 1, saves: [], checklist: {}, settings: {}, tomb: {}, updatedAt: 0 };
  }
  function cleanInputs(inputs) {
    var out = {};
    if (!inputs || typeof inputs !== 'object') return out;
    Object.keys(inputs).forEach(function (k) {
      var v = inputs[k];
      if (typeof v === 'number') { if (isFinite(v)) out[k] = v; }
      else if (typeof v === 'string') out[k] = v.slice(0, 200);
      else if (typeof v === 'boolean') out[k] = v;
    });
    return out;
  }
  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = {};
    out.v = 1;
    out.saves = (Array.isArray(s.saves) ? s.saves : []).filter(function (x) { return x && x.calcId && x.id; }).map(function (x) {
      return {
        id: String(x.id), calcId: String(x.calcId), label: String(x.label || '').slice(0, 80),
        memo: String(x.memo || '').slice(0, 500), inputs: cleanInputs(x.inputs),
        upd: Number(x.upd) || Date.now()
      };
    });
    out.checklist = {};
    if (s.checklist && typeof s.checklist === 'object') {
      Object.keys(s.checklist).forEach(function (k) {
        var c = s.checklist[k];
        if (c && typeof c === 'object') out.checklist[k] = { on: !!c.on, upd: Number(c.upd) || 0 };
        else if (typeof c === 'boolean') out.checklist[k] = { on: c, upd: 0 };
      });
    }
    out.settings = (s.settings && typeof s.settings === 'object') ? s.settings : {};
    out.tomb = (s.tomb && typeof s.tomb === 'object') ? s.tomb : {};
    out.updatedAt = Number(s.updatedAt) || 0;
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

  global.TC = global.TC || {};
  Object.assign(global.TC, {
    LS: LS, Store: Store, emptyState: emptyState, normalizeState: normalizeState, cleanInputs: cleanInputs,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr, parseYmd: parseYmd, dayLabel: dayLabel,
    num: num, intv: intv, fmt: fmt, won: won, pct: pct, uid: uid, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc
  });
})(window);
