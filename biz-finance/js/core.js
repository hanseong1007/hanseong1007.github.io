/* ============================================================
   그랜터 비즈 — core.js
   · 기기 안 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
   · 잠금: PIN 은 SHA-256 해시로만 저장하고, PIN 으로 기기 열쇠를 감싼다
   · 동기화 열쇠: 구글 시트 주소 + 암호키에서 PBKDF2 로 만든 AES 열쇠
   · 바깥 라이브러리 없이 동작(엑셀 읽기·구글 시트 동기화만 선택)
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'bf.data.v1',      /* 거래·규칙·계좌·설정 (암호문) */
    dev: 'bf.dev.v1',        /* 이 기기 열쇠(잠금 꺼짐일 때만) */
    lock: 'bf.lock.v1',      /* 잠금 기록(PIN 해시 + 감싼 열쇠) */
    sync: 'bf.sync.v1',      /* 동기화 주소·rev·열쇠 */
    ui: 'bf.ui.v1',          /* 화면 기억(탭·달) — 개인 자료 아님 */
    fail: 'bf.fail.v1'       /* PIN 실패 횟수 */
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
  function monthOf(dateStr) { return String(dateStr || '').slice(0, 7); }
  function thisMonth() { return todayStr().slice(0, 7); }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function addMonths(month, n) {
    var p = String(month).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1 + n, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function addDays(dateStr, n) {
    var d = parseYmd(dateStr) || new Date();
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function daysInMonth(month) {
    var p = String(month).split('-');
    return new Date(Number(p[0]), Number(p[1]), 0).getDate();
  }
  function monthLabel(month) {
    var p = String(month).split('-');
    return Number(p[0]) + '년 ' + Number(p[1]) + '월';
  }
  function quarterOf(month) { return Math.floor((Number(String(month).slice(5, 7)) - 1) / 3) + 1; }
  function fmtNum(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function won(n) { return fmtNum(Math.round(Number(n) || 0)) + '원'; }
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

  /* ---------- 기본 상태 ---------- */
  function emptyState() {
    return {
      v: 1,
      company: { name: '', ceo: '', bizNo: '', addr: '', phone: '' },
      accounts: [
        { id: 'acct-main', name: '사업용 계좌', kind: '은행', balance: 0 },
        { id: 'acct-card', name: '사업용 카드', kind: '카드', balance: 0 }
      ],
      tx: [],            /* {id,date,flow,kind,amount,vat,vendor,cat,method,tag,memo,settled,evidence,matchId,status,catSource,basis,upd} */
      rules: [],         /* {id,keyword,cat,flow,upd} */
      fixed: [],         /* {id,name,amount,day,cat,memo,upd} */
      settings: { geminiKey: '', aiModel: '' },
      tomb: {},          /* 삭제 표시 {id: 시각} — 기기 간 합칠 때 쓴다 */
      updatedAt: 0
    };
  }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.company = Object.assign({ name: '', ceo: '', bizNo: '', addr: '', phone: '' }, s.company || {});
    out.accounts = Array.isArray(s.accounts) && s.accounts.length ? s.accounts : base.accounts;
    out.tx = Array.isArray(s.tx) ? s.tx.filter(function (t) { return t && t.date && t.amount != null; }) : [];
    out.rules = Array.isArray(s.rules) ? s.rules : [];
    out.fixed = Array.isArray(s.fixed) ? s.fixed : [];
    out.settings = Object.assign({ geminiKey: '', aiModel: '' }, s.settings || {});
    out.tomb = s.tomb && typeof s.tomb === 'object' ? s.tomb : {};
    return out;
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
      if (!blob || !blob.ct) { this.state = emptyState(); return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = normalizeState(JSON.parse(json));
      } catch (e) {
        /* 열쇠가 맞지 않으면(다른 기기 열쇠·깨진 자료) 빈 상태로 시작하되 원본은 지우지 않는다 */
        console.warn('자료를 읽지 못했습니다', e);
        this.state = emptyState();
        this.isNew = true;
      }
    },

    async persist() {
      if (!this.key || !this.state) return;
      this.state.updatedAt = Date.now();
      var json = JSON.stringify(this.state);
      var blob = await aesEnc(this.key, json);
      writeJSON(LS.data, { v: 1, iv: blob.iv, ct: blob.ct, at: Date.now() });
      if (typeof global.BF.onChange === 'function') { try { global.BF.onChange(); } catch (e) {} }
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

    /* PIN 확인 — 저장된 SHA-256 해시와 맞는지 */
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

    /* 잠긴 자료를 버리고 처음부터 (PIN 분실 시) */
    async resetLockedData() {
      removeKey(LS.lock);
      removeKey(LS.data);
      removeKey(LS.dev);
      this.lockRec = null;
      this.rawKeyB64 = toB64(crypto.getRandomValues(new Uint8Array(32)));
      writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
      this.key = await aesKey(fromB64(this.rawKeyB64));
      this.state = emptyState();
      this.locked = false;
      this.isNew = true;
      await this.saveNow();
    },

    wipe() {
      this.state = emptyState();
      return this.saveNow();
    }
  };

  global.BF = global.BF || {};
  Object.assign(global.BF, {
    LS: LS, Store: Store, emptyState: emptyState, normalizeState: normalizeState,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr, monthOf: monthOf,
    thisMonth: thisMonth, parseYmd: parseYmd, addMonths: addMonths, addDays: addDays,
    daysInMonth: daysInMonth, monthLabel: monthLabel, quarterOf: quarterOf,
    fmtNum: fmtNum, won: won, uid: uid, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc
  });
})(window);
