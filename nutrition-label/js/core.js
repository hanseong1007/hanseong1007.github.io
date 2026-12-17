/* ============================================================
   제품영양성분 — core.js
   · 이 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'nl.data.v1',   /* 제품 목록 (암호문) */
    dev: 'nl.dev.v1',     /* 이 기기 열쇠 */
    sync: 'nl.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'nl.ui.v1'        /* 화면 기억(탭·선택 제품·모드) — 개인 자료 아님 */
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
  function num(v) {
    if (v == null || v === '') return 0;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  /** 0.5 / 12 / 1,200 같은 표기 — 10 미만은 소수 한 자리, 그 이상은 반올림 */
  function fmtNum(v, unit) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    var s;
    if (Math.abs(n) === 0) s = '0';
    else if (Math.abs(n) < 10) {
      s = (Math.round(n * 10) / 10).toString();
      if (s.indexOf('.') > 0) s = s.replace(/\.0$/, '');
    } else {
      s = String(Math.round(n));
    }
    if (s.indexOf('.') < 0 && Math.abs(n) >= 1000) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return unit ? s + ' ' + unit : s;
  }
  function fmt1(v) { var n = Number(v) || 0; return (Math.round(n * 10) / 10).toString().replace(/\.0$/, ''); }
  function fmtInt(v) { return String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function uid(prefix) { return (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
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

  /* ---------- 기본 상태 ---------- */
  function emptyState() {
    return { v: 1, products: [], tomb: {}, updatedAt: 0 };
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
        this.state = global.NL.Data.normalizeState(JSON.parse(json));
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

  global.NL = global.NL || {};
  Object.assign(global.NL, {
    LS: LS, Store: Store, emptyState: emptyState,
    $: $, $$: $$, esc: esc, num: num, fmtNum: fmtNum, fmt1: fmt1, fmtInt: fmtInt,
    uid: uid, debounce: debounce, readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, enc: enc
  });
})(window);
