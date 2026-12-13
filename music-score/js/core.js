/* ===== 공통: 저장소 · 설정 · UI 도우미 ===== */
(function () {
  'use strict';

  var MS = window.MS = window.MS || {};

  var $ = MS.$ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = MS.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  MS.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  MS.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
  MS.clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  /* ---------- 시간 ---------- */
  MS.secText = function (sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (h) return h + '시간 ' + (m ? m + '분' : '');
    if (m) return m + '분';
    return sec ? Math.round(sec) + '초' : '0분';
  };
  MS.minText = function (sec) {
    var m = Math.round((sec || 0) / 60);
    return m + '분';
  };
  MS.dayKey = function (d) {
    d = d || new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  MS.dateLabel = function (d) {
    var w = ['일', '월', '화', '수', '목', '금', '토'];
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + w[d.getDay()] + ')';
  };
  MS.ago = function (ts) {
    if (!ts) return '';
    var d = Math.floor((Date.now() - ts) / 60000);
    if (d < 1) return '방금';
    if (d < 60) return d + '분 전';
    var h = Math.floor(d / 60);
    if (h < 24) return h + '시간 전';
    var dd = Math.floor(h / 24);
    if (dd < 7) return dd + '일 전';
    var dt = new Date(ts);
    return (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일';
  };

  /* ---------- IndexedDB ---------- */
  var DB_NAME = 'music-score';
  var DB_VER = 1;
  var dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('이 브라우저는 저장소(IndexedDB)를 지원하지 않아요')); return; }
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('scores')) db.createObjectStore('scores', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'k' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('저장소를 열 수 없어요')); };
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(store, mode);
        var s = t.objectStore(store);
        var out;
        try { out = fn(s); } catch (e) { reject(e); return; }
        t.oncomplete = function () {
          if (out && typeof out === 'object' && 'result' in out) resolve(out.result);
          else resolve(out);
        };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('저장이 취소됐어요')); };
      });
    });
  }

  var store = MS.store = {
    get: function (name, key) {
      return tx(name, 'readonly', function (s) { return s.get(key); });
    },
    all: function (name) {
      return tx(name, 'readonly', function (s) { return s.getAll(); });
    },
    put: function (name, val) {
      return tx(name, 'readwrite', function (s) { return s.put(val); });
    },
    del: function (name, key) {
      return tx(name, 'readwrite', function (s) { s.delete(key); });
    },
    clear: function (name) {
      return tx(name, 'readwrite', function (s) { s.clear(); });
    }
  };

  /* ---------- 설정 (localStorage) ---------- */
  var SKEY = 'ms.settings.v1';
  var DEFAULT_SETTINGS = {
    viewMode: 'fit',
    autoMode: 'off',
    micSensitivity: 5,
    micBeats: 16,
    bpm: 84,
    beatsPerBar: 4,
    barsPerPage: 4,
    scrollSpeed: 1,
    wakeLock: true,
    goalMin: 30,
    invert: false,
    metro: { bpm: 84, sig: '4/4', accent: true },
    installedTip: 0
  };
  var settings = null;
  function readSettings() {
    if (settings) return settings;
    var s = {};
    try { s = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) { s = {}; }
    settings = Object.assign({}, DEFAULT_SETTINGS, s);
    settings.metro = Object.assign({}, DEFAULT_SETTINGS.metro, s.metro || {});
    return settings;
  }
  MS.settings = function () { return readSettings(); };
  MS.saveSettings = function (patch) {
    var s = readSettings();
    if (patch) {
      Object.keys(patch).forEach(function (k) {
        if (k === 'metro' && patch.metro) s.metro = Object.assign({}, s.metro, patch.metro);
        else s[k] = patch[k];
      });
    }
    try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch (e) {}
    return s;
  };

  /* ---------- 알림 ---------- */
  var toastEl, toastTimer;
  MS.toast = function (msg, ms) {
    toastEl = toastEl || $('#toast');
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, ms || 1900);
  };

  /* ---------- 시트(모달) ---------- */
  var sheetBack, sheetBody, sheetTitle, sheetMount = null, sheetCloseFn = null;
  MS.ui = {};
  MS.ui.onSheetClose = function (fn) { sheetCloseFn = fn || null; };
  MS.ui.openSheet = function (title, html, onMount) {
    if (sheetCloseFn) { try { sheetCloseFn(); } catch (e) {} sheetCloseFn = null; }
    sheetBack = sheetBack || $('#sheetBack');
    sheetBody = sheetBody || $('#sheetBody');
    sheetTitle = sheetTitle || $('#sheetTitle');
    sheetTitle.textContent = title || '';
    sheetBody.innerHTML = html || '</p>';
    sheetBody.scrollTop = 0;
    sheetBack.hidden = false;
    sheetMount = onMount || null;
    if (sheetMount) { try { sheetMount(sheetBody); } catch (e) { console.warn(e); } }
  };
  MS.ui.closeSheet = function () {
    if (sheetCloseFn) { try { sheetCloseFn(); } catch (e) {} sheetCloseFn = null; }
    if (sheetBack) sheetBack.hidden = true;
    if (sheetBody) sheetBody.innerHTML = '';
    sheetMount = null;
  };
  MS.ui.sheetOpen = function () { return sheetBack && !sheetBack.hidden; };

  /* ---------- 확인 · 입력 ---------- */
  var dlgBack, dlgMsg, dlgInput, dlgOk, dlgCancel, dlgResolve = null;
  function dlgOpen(opts) {
    dlgBack = dlgBack || $('#dlgBack');
    dlgMsg = dlgMsg || $('#dlgMsg');
    dlgInput = dlgInput || $('#dlgInput');
    dlgOk = dlgOk || $('#dlgOk');
    dlgCancel = dlgCancel || $('#dlgCancel');
    dlgMsg.textContent = opts.msg || '';
    var isPrompt = Object.prototype.hasOwnProperty.call(opts, 'value');
    dlgInput.hidden = !isPrompt;
    dlgInput.value = isPrompt ? String(opts.value == null ? '' : opts.value) : '';
    dlgOk.textContent = opts.ok || '확인';
    dlgCancel.textContent = opts.cancel || '취소';
    dlgOk.classList.toggle('danger', !!opts.danger);
    dlgBack.hidden = false;
    if (isPrompt) setTimeout(function () { dlgInput.focus(); dlgInput.select(); }, 40);
    return new Promise(function (resolve) { dlgResolve = resolve; });
  }
  function dlgClose(val) {
    if (dlgBack) dlgBack.hidden = true;
    var r = dlgResolve; dlgResolve = null;
    if (r) r(val);
  }
  MS.ui.confirm = function (msg, opts) {
    opts = opts || {};
    return dlgOpen({ msg: msg, ok: opts.ok || '확인', cancel: opts.cancel || '취소', danger: opts.danger });
  };
  MS.ui.prompt = function (msg, value, opts) {
    opts = opts || {};
    return dlgOpen({ msg: msg, value: value == null ? '' : value, ok: opts.ok || '저장', cancel: '취소' }).then(function (v) {
      return v === null || v === undefined ? null : String(v).trim();
    });
  };

  document.addEventListener('DOMContentLoaded', function () {
    var sb = $('#sheetBack'), sd = $('#sheetClose');
    if (sd) sd.addEventListener('click', function () { MS.ui.closeSheet(); });
    if (sb) sb.addEventListener('click', function (e) { if (e.target === sb) MS.ui.closeSheet(); });

    var ok = $('#dlgOk'), cancel = $('#dlgCancel');
    if (ok) ok.addEventListener('click', function () {
      var inp = $('#dlgInput');
      var isPrompt = inp && !inp.hidden;
      dlgClose(isPrompt ? inp.value : true);
    });
    if (cancel) cancel.addEventListener('click', function () { dlgClose(null); });
    var db = $('#dlgBack');
    if (db) db.addEventListener('click', function (e) { if (e.target === db) dlgClose(null); });
    var inp = $('#dlgInput');
    if (inp) inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); dlgClose(inp.value); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (dlgBack && !dlgBack.hidden) dlgClose(null);
        else if (sheetBack && !sheetBack.hidden) MS.ui.closeSheet();
      }
    });
  });

  /* ---------- 마이크 공용 관리 ---------- */
  var mic = MS.mic = {
    stream: null,
    ctx: null,
    sources: [],
    _wait: null,
    available: function () {
      return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));
    },
    ctxObj: function () {
      if (!mic.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        mic.ctx = new AC();
      }
      if (mic.ctx.state === 'suspended') mic.ctx.resume().catch(function () {});
      return mic.ctx;
    },
    open: function () {
      if (mic.stream) return Promise.resolve(mic.stream);
      if (mic._wait) return mic._wait;
      if (!mic.available()) return Promise.reject(new Error('이 브라우저에서는 마이크를 쓸 수 없어요'));
      mic._wait = navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
      }).then(function (st) {
        mic.stream = st;
        mic._wait = null;
        return st;
      }).catch(function (err) {
        mic._wait = null;
        var e = new Error(err && err.name === 'NotAllowedError' ? '마이크 권한이 꺼져 있어요. 브라우저 주소창의 자물쇠에서 마이크를 허용해 주세요.' : '마이크를 열 수 없어요');
        e.raw = err;
        throw e;
      });
      return mic._wait;
    },
    /** 새 분석 노드를 만든다. 반환값은 {analyser, stop()} */
    tap: function () {
      return mic.open().then(function (st) {
        var ctx = mic.ctxObj();
        var src = ctx.createMediaStreamSource(st);
        var an = ctx.createAnalyser();
        an.fftSize = 2048;
        an.smoothingTimeConstant = 0.55;
        src.connect(an);
        mic.sources.push(src);
        return {
          analyser: an,
          ctx: ctx,
          stop: function () {
            try { src.disconnect(); } catch (e) {}
            var i = mic.sources.indexOf(src);
            if (i >= 0) mic.sources.splice(i, 1);
          }
        };
      });
    },
    release: function () {
      mic.sources.forEach(function (s) { try { s.disconnect(); } catch (e) {} });
      mic.sources = [];
      if (mic.stream) {
        mic.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
        mic.stream = null;
      }
    }
  };

  /* ---------- 파일 → dataURL / Blob ---------- */
  MS.blobToDataURL = function (blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  };
  MS.dataURLToBlob = function (dataUrl) {
    var parts = String(dataUrl).split(',');
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || 'application/octet-stream';
    var bin = atob(parts[1] || '');
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  };
  MS.download = function (name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
  };

  /* ---------- 악보 목록 도우미 ---------- */
  MS.CATEGORIES = ['찬양·CCM', '반주', '클래식', '연습곡', '기타'];
  MS.allScores = function () {
    return store.all('scores').then(function (list) {
      list = list || [];
      list.sort(function (a, b) { return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0); });
      return list;
    });
  };
  MS.getScore = function (id) { return store.get('scores', id); };
  MS.saveScore = function (score) {
    score.updatedAt = Date.now();
    return store.put('scores', score);
  };
  MS.formatPageCount = function (n) { return n + '쪽'; };

  /* 마지막으로 보던 쪽 — 악보 덩어리(사진·PDF)를 매번 다시 쓰지 않도록 따로 보관 */
  MS.pos = {
    _cache: null,
    all: function () {
      var self = this;
      if (self._cache) return Promise.resolve(self._cache);
      return store.get('kv', 'pos').then(function (r) {
        self._cache = (r && r.v) || {};
        return self._cache;
      }).catch(function () { self._cache = {}; return self._cache; });
    },
    set: function (id, page) {
      var self = this;
      return self.all().then(function (m) {
        m[id] = { p: page, at: Date.now() };
        return store.put('kv', { k: 'pos', v: m });
      }).catch(function () {});
    }
  };
})();
