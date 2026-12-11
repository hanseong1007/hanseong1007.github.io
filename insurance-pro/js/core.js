/* ============================================================
   설계사 보험 워크스페이스 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 고객정보 저장 없음)
   · 잠금: PIN 은 SHA-256 검증값으로만 저장, PIN 으로 기기 열쇠를 감싼다
   · 동기화 열쇠: 구글 시트 주소 + 암호키에서 PBKDF2 로 만든 AES 열쇠
   · 모든 처리는 브라우저 안에서만. 서버로 고객정보를 보내지 않는다.
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'ip.data.v1',
    dev: 'ip.dev.v1',
    lock: 'ip.lock.v1',
    sync: 'ip.sync.v1',
    ui: 'ip.ui.v1',
    fail: 'ip.fail.v1',
    idle: 'ip.idle.v1'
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

  /* 금액을 사람이 읽는 형태로: 1억 2,000만원 / 3,000만원 / 30만원 */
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

  /* ---------- 날짜 ---------- */
  function ymdToDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').slice(0, 10));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function addMonths(d, n) {
    var y = d.getFullYear(), m = d.getMonth() + n, day = d.getDate();
    var nd = new Date(y, m, 1);            /* 연·월이 자동으로 정리된다 */
    var last = new Date(nd.getFullYear(), nd.getMonth() + 1, 0).getDate();
    nd.setDate(Math.min(day, last));
    return nd;
  }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function daysBetween(a, b) { return Math.round((b.getTime() - a.getTime()) / 86400000); }
  function monthsAgo(n, from) { return addMonths(from || new Date(), -n); }
  function kdate(s) {
    var d = typeof s === 'string' ? ymdToDate(s) : s;
    if (!d) return '';
    return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
  }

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
    _saving: null,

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
      if (!blob || !blob.ct) { this.state = IP.Data.emptyState(); return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = IP.Data.normalizeState(JSON.parse(json));
      } catch (e) {
        console.warn('자료를 읽지 못했습니다', e);
        this.state = IP.Data.emptyState();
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
      this._saveTimer = setTimeout(function () { self.persist(); }, 180);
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
      this.state = IP.Data.emptyState();
      this.locked = false;
      this.isNew = true;
      await this.saveNow();
    },

    /* 고객 자료만 즉시 비운다 — 설계사 본인 정보는 남긴다.
       tomb=true 이면 동기화 시트에서도 지운 것으로 표시한다(백업까지 비움). */
    async clearCustomers(tomb) {
      var st = this.state;
      if (tomb) {
        st.tomb = st.tomb || {};
        st.customers.forEach(function (c) { if (c && c.id) st.tomb[c.id] = Date.now(); });
      }
      st.customers = [];
      st.active = '';
      st.updatedAt = Date.now();
      await this.saveNow();
    }
  };

  /* ---------- 2시간 무입력 자동 잠금 ---------- */
  var Idle = {
    LIMIT: 2 * 60 * 60 * 1000,
    timer: null,
    warned: false,
    touch() {
      writeJSON(LS.idle, { at: Date.now() });
      this.warned = false;
      if (this.timer) clearTimeout(this.timer);
      var self = this;
      this.timer = setTimeout(function () { self.check(); }, 60 * 1000);
    },
    last() { var v = readJSON(LS.idle, null); return v && v.at ? Number(v.at) : Date.now(); },
    idleMs() { return Date.now() - this.last(); },
    check() {
      var st = IP.Store.state;
      if (!st || !st.customers || !st.customers.length) { this.touch(); return; }
      var ms = this.idleMs();
      if (ms >= this.LIMIT) { if (global.IP.UI && IP.UI.autoLock) IP.UI.autoLock(); return; }
      if (ms >= this.LIMIT - 10 * 60 * 1000 && !this.warned) {
        this.warned = true;
        if (global.IP.UI && IP.UI.toast) IP.UI.toast('2시간 무입력이면 자동으로 잠깁니다. 작업 중이면 화면을 한 번 눌러 주세요.');
      }
      var self = this;
      this.timer = setTimeout(function () { self.check(); }, 60 * 1000);
    }
  };

  global.IP = global.IP || {};
  Object.assign(global.IP, {
    LS: LS, Store: Store, Idle: Idle,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr,
    fmtNum: fmtNum, won: won, money: money, uid: uid, debounce: debounce,
    readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, hex: hex, enc: enc, dec: dec,
    ymdToDate: ymdToDate, addMonths: addMonths, addDays: addDays, daysBetween: daysBetween,
    monthsAgo: monthsAgo, kdate: kdate
  });
})(window);
