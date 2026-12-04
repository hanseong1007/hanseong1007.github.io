/* ============================================================
   우리 가족 보험 보장분석 — core.js
   · 기기 안 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 잠금: PIN 은 SHA-256 해시로만 저장하고, PIN 으로 기기 열쇠를 감싼다
   · 동기화 열쇠: 구글 시트 주소 + 암호키에서 PBKDF2 로 만든 AES 열쇠
   · 바깥 서버 없이 브라우저 안에서만 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'mi.data.v1',
    dev: 'mi.dev.v1',
    lock: 'mi.lock.v1',
    sync: 'mi.sync.v1',
    ui: 'mi.ui.v1',
    fail: 'mi.fail.v1'
  };

  var enc = new TextEncoder();
  var dec = new TextDecoder();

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
  function fmtNum(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function won(n) { return fmtNum(Math.round(Number(n) || 0)) + '원'; }

  /* 보험금액을 사람이 읽는 형태로: 1억 2,000만원 / 3,000만원 / 30만원 */
  function money(n) {
    n = Math.round(Number(n) || 0);
    if (!n) return '0원';
    if (n >= 100000000) {
      var eok = Math.floor(n / 100000000);
      var rest = n % 100000000;
      return eok + '억' + (rest ? ' ' + fmtNum(Math.round(rest / 10000)) + '만' : '') + '원';
    }
    if (n >= 10000) {
      var man = n / 10000;
      return (Number.isInteger(man) ? fmtNum(man) : man.toFixed(1)) + '만원';
    }
    return fmtNum(n) + '원';
  }

  function uid(prefix) {
    var r = Math.random().toString(36).slice(2, 8);
    return (prefix || 'x') + Date.now().toString(36) + r;
  }
  function debounce(fn, ms) {
    var t = null;
    function d() { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 300); }
    d.flush = function () { clearTimeout(t); };
    return d;
  }
  function readJSON(k, dv) {
    try { var raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : (dv === undefined ? null : dv); } catch (e) { return dv === undefined ? null : dv; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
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
  function aesKey(raw, usage) {
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usage || ['encrypt', 'decrypt']);
  }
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
  async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
  function concat(a, b) {
    var out = new Uint8Array(a.length + b.length);
    out.set(a, 0); out.set(b, a.length);
    return out;
  }
  function hex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }

  /* ---------- 기기 저장소 ---------- */
  var Store = {
    key: null,
    rawKeyB64: '',
    state: null,
    locked: false,
    lockRec: null,
    isNew: false,
    _saveTimer: null,

    async init() {
      this.lockRec = readJSON(LS.lock, null);
      if (this.lockRec && this.lockRec.v === 1) { this.locked = true; return; }
      this.lockRec = null;
      this.locked = false;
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
      this.isNew = !blob;
      if (!blob || !blob.ct) { this.state = MI.Data.emptyState(); return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = MI.Data.normalizeState(JSON.parse(json));
      } catch (e) {
        console.warn('자료를 읽지 못했습니다', e);
        this.state = MI.Data.emptyState();
        this.isNew = true;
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
      this._saveTimer = setTimeout(function () { self.persist(); }, 250);
    },
    async saveNow() {
      clearTimeout(this._saveTimer);
      await this.persist();
    },

    async checkPin(pin) {
      var rec = this.lockRec;
      if (!rec) return true;
      var salt = fromB64(rec.salt);
      var v = await sha256(concat(salt, enc.encode(String(pin))));
      return hex(v) === rec.verifier;
    },

    failInfo() { return readJSON(LS.fail, { n: 0, until: 0 }); },
    failBump() {
      var f = this.failInfo();
      f.n = (Number(f.n) || 0) + 1;
      if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; }
      writeJSON(LS.fail, f);
      return f;
    },
    failClear() { removeKey(LS.fail); },

    async unlock(pin) {
      var f = this.failInfo();
      if (f.until && Number(f.until) > Date.now()) {
        throw new Error('PIN 을 여러 번 틀렸습니다. ' + Math.ceil((Number(f.until) - Date.now()) / 1000) + '초 뒤에 다시 해 보세요.');
      }
      var ok = await this.checkPin(pin);
      if (!ok) {
        var after = this.failBump();
        throw new Error(after.until ? 'PIN 이 맞지 않습니다. 1분 뒤에 다시 해 보세요.' : 'PIN 이 맞지 않습니다.');
      }
      var rec = this.lockRec;
      var wk = await pbkdf2(pin, fromB64(rec.salt), rec.iter);
      var rawB64;
      try {
        rawB64 = await aesDec(await aesKey(wk), rec.iv, rec.ct);
      } catch (e) {
        throw new Error('잠금을 풀지 못했습니다. PIN 을 확인해 주세요.');
      }
      this.rawKeyB64 = rawB64;
      this.key = await aesKey(fromB64(rawB64));
      await this.loadState();
      this.locked = false;
      this.failClear();
    },

    async setLock(pin) {
      pin = String(pin || '');
      if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN 은 숫자 4~8자리로 정해 주세요.');
      var salt = crypto.getRandomValues(new Uint8Array(16));
      var iter = 200000;
      var verifier = hex(await sha256(concat(salt, enc.encode(pin))));
      var wk = await pbkdf2(pin, salt, iter);
      var wrapped = await aesEnc(await aesKey(wk), this.rawKeyB64);
      var rec = { v: 1, salt: toB64(salt), iter: iter, verifier: verifier, iv: wrapped.iv, ct: wrapped.ct, at: Date.now() };
      writeJSON(LS.lock, rec);
      removeKey(LS.dev);
      this.lockRec = rec;
      this.locked = false;
    },

    async clearLock(pin) {
      if (this.lockRec) {
        var ok = await this.checkPin(pin);
        if (!ok) throw new Error('PIN 이 맞지 않습니다.');
      }
      removeKey(LS.lock);
      writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
      this.lockRec = null;
      this.locked = false;
    },

    async changePin(oldPin, newPin) {
      var ok = await this.checkPin(oldPin);
      if (!ok) throw new Error('지금 PIN 이 맞지 않습니다.');
      await this.setLock(newPin);
    },

    async resetLockedData() {
      removeKey(LS.lock);
      removeKey(LS.data);
      removeKey(LS.dev);
      this.lockRec = null;
      this.rawKeyB64 = toB64(crypto.getRandomValues(new Uint8Array(32)));
      writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
      this.key = await aesKey(fromB64(this.rawKeyB64));
      this.state = MI.Data.emptyState();
      this.locked = false;
      this.isNew = true;
      await this.saveNow();
    },

    wipe() {
      this.state = MI.Data.emptyState();
      return this.saveNow();
    }
  };

  global.MI = global.MI || {};
  Object.assign(global.MI, {
    LS: LS, Store: Store,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr,
    fmtNum: fmtNum, won: won, money: money, uid: uid, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc, dec: dec
  });
})(window);
