/* ============================================================
   병원 통합그룹웨어 — core.js
   · 작은 도구(날짜·숫자·문자) · 암호(AES-256-GCM, PBKDF2) · 기기 저장
   · 로그인(PIN) · 권한 · 토스트/모달/입력폼/표/CSV/인쇄
   바깥 라이브러리 없이 동작합니다.
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH = global.HH || {};

  /* ---------- 저장 키 ---------- */
  var LS = HH.LS = {
    data: 'hh.data.v1',   /* 업무 자료 — 기기에는 암호문만 */
    dev: 'hh.dev.v1',     /* 이 기기의 자료 열쇠 */
    auth: 'hh.auth.v1',   /* 로그인한 사람(세션) */
    sync: 'hh.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'hh.ui.v1',       /* 마지막 탭·월 — 개인 자료 아님 */
    fail: 'hh.fail.v1'    /* PIN 실패 횟수 */
  };

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  /* ---------- 작은 도구 ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(dateStr, n) {
    var d = parseYmd(dateStr) || new Date();
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function dayDiff(a, b) { /* b - a (일) */
    var x = parseYmd(a), y = parseYmd(b);
    if (!x || !y) return 0;
    return Math.round((y.getTime() - x.getTime()) / 86400000);
  }
  function dday(dateStr) { return dayDiff(todayStr(), dateStr); }
  function monthOf(s) { return String(s || '').slice(0, 7); }
  function thisMonth() { return todayStr().slice(0, 7); }
  function addMonths(month, n) {
    var p = String(month).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1 + n, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function daysInMonth(month) {
    var p = String(month).split('-');
    return new Date(Number(p[0]), Number(p[1]), 0).getDate();
  }
  function monthLabel(month) {
    var p = String(month || '').split('-');
    if (p.length < 2) return String(month || '');
    return Number(p[0]) + '년 ' + Number(p[1]) + '월';
  }
  var WEEKS = ['일', '월', '화', '수', '목', '금', '토'];
  function weekOf(dateStr) {
    var d = parseYmd(dateStr);
    return d ? WEEKS[d.getDay()] : '';
  }
  function dayLabel(dateStr) {
    var d = parseYmd(dateStr);
    if (!d) return String(dateStr || '');
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WEEKS[d.getDay()] + ')';
  }
  function timeToMin(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function int(v) {
    if (v == null || v === '') return 0;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? 0 : Math.round(n);
  }
  function num(v) {
    if (v == null || v === '') return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }
  function fmt(n) {
    if (n == null || n === '' || isNaN(n)) return '-';
    return Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function won(n) { return fmt(n) + '원'; }
  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function debounce(fn, ms) {
    var t = null;
    function d() { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 300); }
    d.flush = function () { clearTimeout(t); };
    return d;
  }
  function sortBy(arr, key, dir) {
    return arr.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      if (x == null) x = ''; if (y == null) y = '';
      if (typeof x === 'number' && typeof y === 'number') return dir === 'desc' ? y - x : x - y;
      return dir === 'desc' ? String(y).localeCompare(String(x), 'ko') : String(x).localeCompare(String(y), 'ko');
    });
  }
  function sum(arr, f) { return arr.reduce(function (s, x) { return s + (Number(f ? f(x) : x) || 0); }, 0); }
  function groupBy(arr, f) {
    var o = {};
    arr.forEach(function (x) { var k = f(x); (o[k] = o[k] || []).push(x); });
    return o;
  }
  function uniq(arr) { var s = {}, o = []; arr.forEach(function (x) { if (!s[x]) { s[x] = 1; o.push(x); } }); return o; }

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
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter || 150000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
  function randomPin(len) {
    var s = '';
    var a = crypto.getRandomValues(new Uint8Array(len || 4));
    for (var i = 0; i < a.length; i++) s += String(a[i] % 10);
    return s;
  }
  /* PIN 은 PBKDF2(솔트) 해시로만 남긴다 — 평문 저장 없음 */
  async function hashPin(pin, saltB64) {
    var salt = saltB64 ? fromB64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
    var h = await pbkdf2(String(pin), salt, 120000);
    return { salt: toB64(salt), hash: toB64(h) };
  }

  /* ---------- 기기 저장(암호문) ---------- */
  function devRaw() {
    var k = null;
    try { k = localStorage.getItem(LS.dev); } catch (e) { }
    if (!k) {
      k = toB64(crypto.getRandomValues(new Uint8Array(32)));
      try { localStorage.setItem(LS.dev, k); } catch (e) { }
    }
    return fromB64(k);
  }
  async function loadState() {
    var raw = null;
    try { raw = localStorage.getItem(LS.data); } catch (e) { }
    if (!raw) return null;
    try {
      var o = JSON.parse(raw);
      var key = await aesKey(devRaw(), ['decrypt']);
      return JSON.parse(await aesDec(key, o.iv, o.ct));
    } catch (e) { return null; }
  }
  var saving = null, pending = null;
  async function saveState(s) {
    pending = s;
    if (saving) return saving;
    saving = (async function () {
      try {
        while (pending) {
          var cur = pending; pending = null;
          var key = await aesKey(devRaw(), ['encrypt']);
          var o = await aesEnc(key, JSON.stringify(cur));
          try { localStorage.setItem(LS.data, JSON.stringify(o)); } catch (e) { }
        }
      } finally { saving = null; }
    })();
    return saving;
  }
  function readJSON(k, dv) {
    try { var raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : (dv === undefined ? null : dv); } catch (e) { return dv === undefined ? null : dv; }
  }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ---------- 토스트 ---------- */
  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2200);
  }

  /* ---------- 모달 ---------- */
  var modalStack = [];
  function modal(opt) {
    var root = $('#modalRoot');
    var wrap = document.createElement('div');
    wrap.className = 'backdrop';
    var btns = (opt.buttons || []).map(function (b, i) {
      return '<button type="button" class="btn ' + (b.kind || 'ghost') + '" data-mb="' + i + '">' + esc(b.label) + '</button>';
    }).join('');
    wrap.innerHTML =
      '<div class="sheet ' + (opt.wide ? 'wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><h3>' + esc(opt.title || '') + '</h3>' +
      '<button type="button" class="icon-btn" data-mb="close" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body">' + (opt.html || '') + '</div>' +
      (btns ? '<div class="sheet-foot">' + btns + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    modalStack.push(wrap);
    function close() {
      var i = modalStack.indexOf(wrap);
      if (i >= 0) modalStack.splice(i, 1);
      wrap.remove();
      if (opt.onClose) opt.onClose();
    }
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mb]');
      if (b) {
        var k = b.getAttribute('data-mb');
        if (k === 'close') { close(); return; }
        var spec = opt.buttons[Number(k)];
        if (!spec) return;
        var keep = spec.onClick ? spec.onClick(wrap, close) : null;
        if (keep !== false && spec.keep !== true) close();
        return;
      }
      if (e.target === wrap && opt.dismiss !== false) close();
    });
    if (opt.after) setTimeout(function () { opt.after(wrap, close); }, 0);
    if (opt.focus !== false) {
      setTimeout(function () {
        var f = wrap.querySelector('input:not([type=hidden]),select,textarea');
        if (f) { try { f.focus(); } catch (e) { } }
      }, 60);
    }
    return { el: wrap, close: close };
  }
  function closeTop() {
    var w = modalStack[modalStack.length - 1];
    if (w) { var b = w.querySelector('[data-mb="close"]'); if (b) b.click(); return true; }
    return false;
  }
  function confirmBox(msg, okLabel, kind) {
    return new Promise(function (res) {
      modal({
        title: '확인',
        html: '<p class="confirm-msg">' + esc(msg) + '</p>',
        buttons: [
          { label: '취소', kind: 'ghost', onClick: function () { res(false); } },
          { label: okLabel || '확인', kind: kind || 'primary', onClick: function () { res(true); } }
        ],
        onClose: function () { res(false); }
      });
    });
  }

  /* ---------- 입력 폼 ----------
     fields: {k,label,type,value,options,hint,required,attrs,cols}
     type: text, number, date, time, month, select, textarea, check, color, tel, email, file, static
  */
  function fieldHTML(f, cols) {
    var id = 'f-' + f.k;
    var v = f.value == null ? '' : f.value;
    var req = f.required ? ' required' : '';
    var ph = f.ph ? ' placeholder="' + esc(f.ph) + '"' : '';
    var h = '';
    if (f.type === 'static') {
      h = '<div class="f-static">' + (f.html || esc(v)) + '</div>';
    } else if (f.type === 'select') {
      h = '<select id="' + id + '" data-fk="' + esc(f.k) + '"' + req + '>' +
        (f.options || []).map(function (o) {
          var ov = o.value != null ? o.value : o;
          var ol = o.label != null ? o.label : o;
          return '<option value="' + esc(ov) + '"' + (String(ov) === String(v) ? ' selected' : '') + '>' + esc(ol) + '</option>';
        }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      h = '<textarea id="' + id + '" data-fk="' + esc(f.k) + '" rows="' + (f.rows || 3) + '"' + ph + req + '>' + esc(v) + '</textarea>';
    } else if (f.type === 'check') {
      h = '<label class="chk"><input type="checkbox" id="' + id + '" data-fk="' + esc(f.k) + '"' + (v ? ' checked' : '') + '><span>' + esc(f.text || f.label) + '</span></label>';
      req = '';
    } else if (f.type === 'file') {
      h = '<input type="file" id="' + id + '" data-fk="' + esc(f.k) + '" accept="' + esc(f.accept || 'image/*') + '">' +
        '<div class="f-hint">사진은 자동으로 줄여서 저장합니다(최대 900px).</div>';
    } else {
      h = '<input type="' + (f.type || 'text') + '" id="' + id + '" data-fk="' + esc(f.k) + '" value="' + esc(v) + '"' + ph + req +
        (f.min != null ? ' min="' + esc(f.min) + '"' : '') + (f.max != null ? ' max="' + esc(f.max) + '"' : '') +
        (f.step ? ' step="' + esc(f.step) + '"' : '') + (f.inputmode ? ' inputmode="' + esc(f.inputmode) + '"' : '') +
        (f.attrs || '') + '>';
    }
    return '<div class="fld' + (cols === 2 ? ' half' : '') + '" data-fld="' + esc(f.k) + '">' +
      (f.type === 'check' ? '' : '<label for="' + id + '">' + esc(f.label) + (f.required ? ' <b>*</b>' : '') + '</label>') +
      h + (f.hint ? '<div class="f-hint">' + f.hint + '</div>' : '') + '</div>';
  }
  function formHTML(fields) {
    var out = '';
    var i = 0;
    while (i < fields.length) {
      var f = fields[i];
      if (f.type === 'check') { out += fieldHTML(f, 1); i++; continue; }
      if (f.half && fields[i + 1] && fields[i + 1].half) {
        out += '<div class="frow">' + fieldHTML(f, 2) + fieldHTML(fields[i + 1], 2) + '</div>';
        i += 2;
      } else { out += fieldHTML(f, 1); i++; }
    }
    return '<form class="form" onsubmit="return false">' + out + '</form>';
  }
  function readForm(root) {
    var o = {};
    $$('[data-fk]', root).forEach(function (el) {
      var k = el.getAttribute('data-fk');
      if (el.type === 'checkbox') o[k] = el.checked;
      else if (el.type === 'number') o[k] = el.value === '' ? null : Number(el.value);
      else if (el.type === 'file') o[k] = el.files && el.files[0] ? el.files[0] : null;
      else o[k] = el.value.trim();
    });
    return o;
  }
  /* 폼 모달: onSubmit(values, api) 가 문자열을 돌려주면 오류로 보여준다 */
  function form(opt) {
    var m = modal({
      title: opt.title,
      wide: opt.wide,
      html: (opt.intro ? '<p class="intro">' + opt.intro + '</p>' : '') + formHTML(opt.fields) +
        '<div class="form-err" id="formErr"></div>',
      buttons: [
        { label: opt.cancelLabel || '취소', kind: 'ghost' },
        {
          label: opt.submitLabel || '저장', kind: 'primary', keep: true, onClick: function (wrap) {
            var vals = readForm(wrap);
            var miss = (opt.fields || []).filter(function (f) { return f.required && f.type !== 'check' && !String(vals[f.k] == null ? '' : vals[f.k]).trim(); });
            if (miss.length) {
              var e1 = $('#formErr', wrap);
              if (e1) e1.textContent = miss[0].label + '을(를) 넣어 주세요.';
              return false;
            }
            Promise.resolve(opt.onSubmit(vals)).then(function (err) {
              if (typeof err === 'string' && err) {
                var e2 = $('#formErr', wrap);
                if (e2) e2.textContent = err;
                return;
              }
              m.close();
            }).catch(function (e) {
              var e3 = $('#formErr', wrap);
              if (e3) e3.textContent = (e && e.message) || '저장하지 못했습니다.';
            });
            return false;
          }
        }
      ]
    });
    return m;
  }

  /* ---------- 표 ---------- */
  var TBL = {}, TBLSEQ = 0, TBLSTATE = {};
  function tblState(key) {
    if (!TBLSTATE[key]) TBLSTATE[key] = { q: '', sort: null, dir: 1 };
    return TBLSTATE[key];
  }
  function table(opt) {
    var cols = opt.cols;
    var rows = (opt.rows || []).slice();
    var key = opt.key || null;
    var stt = key ? tblState(key) : null;
    if (stt && opt.search && stt.q) {
      var q = stt.q.toLowerCase();
      rows = rows.filter(function (r) {
        return cols.some(function (c) {
          var v = c.fmt ? c.fmt(r) : r[c.k];
          var tmp = document.createElement('div'); tmp.innerHTML = String(v == null ? '' : v);
          return tmp.textContent.toLowerCase().indexOf(q) >= 0;
        });
      });
    }
    if (stt && stt.sort) {
      var col = cols.filter(function (c) { return (c.k || c.label) === stt.sort; })[0];
      if (col) {
        rows.sort(function (a, b) {
          var x = a[col.k], y = b[col.k];
          if (col.sortVal) { x = col.sortVal(a); y = col.sortVal(b); }
          if (typeof x === 'number' && typeof y === 'number') return (x - y) * stt.dir;
          return String(x == null ? '' : x).localeCompare(String(y == null ? '' : y), 'ko') * stt.dir;
        });
      }
    }
    var body;
    if (!rows.length) {
      body = '<div class="empty"><div class="empty-ic">' + (opt.emptyIcon || '📄') + '</div>' +
        '<div class="empty-t">' + (stt && stt.q ? '「' + esc(stt.q) + '」에 해당하는 자료가 없습니다' : esc(opt.empty || '아직 자료가 없습니다')) + '</div>' +
        (opt.emptyHint ? '<div class="empty-h">' + esc(opt.emptyHint) + '</div>' : '') + '</div>';
    } else {
      var tid = 'tbl' + (++TBLSEQ);
      TBL[tid] = { rows: rows, onRow: opt.onRow };
      var head = cols.map(function (c) {
        var k = c.k || c.label;
        var arrow = stt && stt.sort === k ? (stt.dir > 0 ? ' ▲' : ' ▼') : '';
        var sortable = stt && opt.sortable !== false && c.noSort !== true;
        return '<th' + (c.cls ? ' class="' + c.cls + '"' : '') + (c.w ? ' style="min-width:' + c.w + '"' : '') +
          (sortable ? ' data-sort="' + esc(k) + '" style="cursor:pointer"' : '') + '>' + esc(c.label) + arrow + '</th>';
      }).join('');
      var bodyRows = rows.map(function (r, i) {
        var tds = cols.map(function (c) {
          var v = c.fmt ? c.fmt(r, i) : (r[c.k] == null ? '' : r[c.k]);
          return '<td' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + (c.raw ? v : esc(v)) + '</td>';
        }).join('');
        return '<tr' + (opt.onRow ? ' class="clickable" data-row="' + i + '"' : '') + '>' + tds + '</tr>';
      }).join('');
      body = '<div class="tbl-wrap"><table class="tbl"' + (opt.onRow ? ' data-tbl="' + tid + '"' : '') + '><thead><tr>' + head + '</tr></thead><tbody>' + bodyRows + '</tbody></table></div>';
    }
    if (!key) return body;
    return '<div data-tblbox="' + esc(key) + '">' +
      (opt.search ? '<div class="tbl-search"><input type="search" data-tblq="' + esc(key) + '" placeholder="' +
        esc(opt.searchPlace || '검색') + '" value="' + esc(stt.q) + '" aria-label="' + esc(opt.searchPlace || '검색') + '"></div>' : '') +
      body + '</div>';
  }
  /* 줄을 누르면 상세 열기 — 표를 다시 그려도 그대로 동작하게 문서에서 한 번만 받는다 */
  document.addEventListener('click', function (e) {
    var th = e.target && e.target.closest ? e.target.closest('th[data-sort]') : null;
    if (th) {
      var box = th.closest('[data-tblbox]');
      if (!box) return;
      var key = box.getAttribute('data-tblbox');
      var s = tblState(key), k = th.getAttribute('data-sort');
      if (s.sort === k) s.dir = -s.dir; else { s.sort = k; s.dir = 1; }
      redrawBox(key);
      return;
    }
    var tr = e.target && e.target.closest ? e.target.closest('tr[data-row]') : null;
    if (!tr) return;
    var tbl = tr.closest('[data-tbl]');
    if (!tbl) return;
    var spec = TBL[tbl.getAttribute('data-tbl')];
    if (!spec) return;
    var row = spec.rows[Number(tr.getAttribute('data-row'))];
    if (row) spec.onRow(row);
  });
  document.addEventListener('input', function (e) {
    var inp = e.target;
    if (!inp || !inp.getAttribute || !inp.getAttribute('data-tblq')) return;
    var key = inp.getAttribute('data-tblq');
    var s = tblState(key);
    s.q = inp.value;
    redrawBox(key, inp.value);
  });
  function redrawBox(key, keepValue) {
    var box = document.querySelector('[data-tblbox="' + key + '"]');
    var fn = HH._tblRender[key];
    if (!box || !fn) return;
    var html = fn();
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var nb = tmp.querySelector('[data-tblbox]');
    if (!nb) return;
    box.innerHTML = nb.innerHTML;
    if (keepValue != null) {
      var inp = box.querySelector('[data-tblq]');
      if (inp) { inp.value = keepValue; try { inp.focus(); inp.setSelectionRange(keepValue.length, keepValue.length); } catch (err) { } }
    }
  }
  HH._tblRender = {};
  function bindTables() { /* 표는 _tblRender 로 스스로 다시 그립니다 */ }
  function tableKeyed(opt) {
    if (opt.key) HH._tblRender[opt.key] = function () { return table(opt); };
    return table(opt);
  }
  function bindRows(root, opt) {
    if (!opt.onRow) return;
    $$('tr[data-row]', root).forEach(function (tr) {
      tr.addEventListener('click', function () { opt.onRow(opt.rows[Number(tr.getAttribute('data-row'))]); });
    });
  }

  /* ---------- CSV ---------- */
  function csvDownload(name, cols, rows) {
    var head = cols.map(function (c) { return csvCell(c.label); }).join(',');
    var body = rows.map(function (r) {
      return cols.map(function (c) {
        var v = c.csv ? c.csv(r) : (c.fmt ? c.fmt(r) : r[c.k]);
        var tmp = document.createElement('div'); tmp.innerHTML = String(v == null ? '' : v);
        return csvCell(tmp.textContent);
      }).join(',');
    }).join('\r\n');
    var text = '\uFEFF' + head + '\r\n' + body;
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name + '-' + todayStr() + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('CSV 파일을 내려받았습니다');
  }
  function csvCell(s) { s = String(s == null ? '' : s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function parseTSV(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    return lines.map(function (l) {
      var sep = l.indexOf('\t') >= 0 ? '\t' : ',';
      return l.split(sep).map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
    });
  }

  /* ---------- 인쇄 ---------- */
  function printDoc(title, bodyHTML) {
    var root = $('#printRoot');
    if (!root) { root = document.createElement('div'); root.id = 'printRoot'; document.body.appendChild(root); }
    root.innerHTML = '<div class="print-page"><h1 class="print-title">' + esc(title) + '</h1>' +
      '<div class="print-meta">' + esc((HH.Store.state.org && HH.Store.state.org.name) || '') + ' · ' + todayStr() + ' 출력</div>' +
      bodyHTML + '</div>';
    setTimeout(function () {
      try { window.print(); }
      catch (e) { toast('인쇄 화면을 열지 못했습니다'); }
    }, 120);
  }

  /* ---------- 기타 ---------- */
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function readFileText(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result || '')); };
      fr.onerror = function () { rej(new Error('파일을 읽지 못했습니다')); };
      fr.readAsText(file, 'utf-8');
    });
  }
  /* 사진 줄여서 dataURL 로 — 영수증 첨부용 */
  function readImage(file, max) {
    max = max || 900;
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height, s = Math.min(1, max / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.round(w * s); c.height = Math.round(h * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.72));
        };
        img.onerror = function () { rej(new Error('사진을 읽지 못했습니다')); };
        img.src = String(fr.result);
      };
      fr.onerror = function () { rej(new Error('사진을 읽지 못했습니다')); };
      fr.readAsDataURL(file);
    });
  }

  HH.U = {
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, todayStr: todayStr, nowHM: nowHM, parseYmd: parseYmd,
    addDays: addDays, dayDiff: dayDiff, dday: dday, monthOf: monthOf, thisMonth: thisMonth, addMonths: addMonths,
    daysInMonth: daysInMonth, monthLabel: monthLabel, WEEKS: WEEKS, weekOf: weekOf, dayLabel: dayLabel,
    timeToMin: timeToMin, int: int, num: num, fmt: fmt, won: won, uid: uid, debounce: debounce,
    sortBy: sortBy, sum: sum, groupBy: groupBy, uniq: uniq
  };
  HH.Crypto = {
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec, pbkdf2: pbkdf2,
    sha256: sha256, hashPin: hashPin, randomPin: randomPin, enc: enc, dec: dec
  };
  HH.Store = {
    load: loadState, save: saveState, readJSON: readJSON, writeJSON: writeJSON,
    state: null, fromSync: false,
    async saveNow() { if (this.state) await saveState(this.state); },
    touch() { if (this.state) { this.state.updatedAt = Date.now(); } this.saveNow(); if (HH.Sync && HH.Sync.schedule) HH.Sync.schedule(); }
  };
  HH.toast = toast;
  HH.modal = modal;
  HH.confirm = confirmBox;
  HH.closeTop = closeTop;
  HH.form = form;
  HH.formHTML = formHTML;
  HH.readForm = readForm;
  HH.table = tableKeyed;
  HH.bindRows = bindRows;
  HH.csv = csvDownload;
  HH.parseTSV = parseTSV;
  HH.print = printDoc;
  HH.download = download;
  HH.readFileText = readFileText;
  HH.readImage = readImage;
})(window);
