/* ============================================================
   경덕 포털 공통 앱 도구 (KD AppKit)
   ────────────────────────────────────────────────────────────
   AI 발주·명세서 인식(ai-capture) 과 경영 대시보드(exec-dashboard) 가 함께 쓴다.

   · 저장: 기기 안에는 AES-256-GCM 암호문만 남긴다. 열쇠는 이 기기에만.
   · 로그인: 포털(sec.js) 이 발급한 서버 토큰이 없으면 포털 로그인으로 돌려보낸다.
   · 동기화(선택): 구글 시트(Apps Script)에 암호문만 올리고 내린다.
   · 화면 도구: 토스트 · 시트(모달) · 인쇄 · CSV/엑셀 내려받기
   ============================================================ */
(function (global) {
  'use strict';

  var KD = {};
  var enc = new TextEncoder();
  var dec = new TextDecoder();

  /* ══════════ 1. 작은 도구 ══════════ */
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
  function monthOf(s) { return String(s || '').slice(0, 7); }
  function thisMonth() { return todayStr().slice(0, 7); }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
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
  function dayDiff(a, b) {   /* b - a (일) */
    var x = parseYmd(a), y = parseYmd(b);
    if (!x || !y) return 0;
    return Math.round((y.getTime() - x.getTime()) / 86400000);
  }
  function monthLabel(month) {
    var p = String(month || '').split('-');
    if (p.length < 2) return String(month || '');
    return Number(p[0]) + '년 ' + Number(p[1]) + '월';
  }
  function dayLabel(dateStr) {
    var d = parseYmd(dateStr);
    if (!d) return String(dateStr || '');
    var w = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + w + ')';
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
  function pct(n, digits) {
    if (n == null || isNaN(n)) return '-';
    return (Math.round(n * Math.pow(10, digits == null ? 1 : digits)) / Math.pow(10, digits == null ? 1 : digits)) + '%';
  }
  function uid(p) {
    return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function debounce(fn, ms) {
    var t = null;
    function d() { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 300); }
    d.flush = function () { clearTimeout(t); };
    return d;
  }
  function lsGet(k, dv) {
    try { var raw = localStorage.getItem(k); return raw == null ? (dv === undefined ? null : dv) : JSON.parse(raw); }
    catch (e) { return dv === undefined ? null : dv; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function clone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return {}; } }

  /* ══════════ 2. 암호 ══════════ */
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
  function importAes(raw) { return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }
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
  async function sha256hex(str) {
    var b = await crypto.subtle.digest('SHA-256', enc.encode(String(str)));
    return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function randomB64(n) { return toB64(crypto.getRandomValues(new Uint8Array(n || 32))); }
  function simpleHash(str) {   /* 암호 열쇠가 아닌 중복 확인용 지문 (동기) */
    var h1 = 0x811c9dc5, h2 = 0x1000193;
    var s = String(str || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = (h1 ^ c) >>> 0; h1 = (h1 * 16777619) >>> 0;
      h2 = ((h2 << 5) - h2 + c) >>> 0;
    }
    return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
  }

  /* ══════════ 3. 포털 로그인(sec.js) ══════════ */
  function sec() { return global.KDWSEC || null; }
  function user() { var S = sec(); return S ? S.user() : null; }
  function isAdmin() { var S = sec(); return S ? S.isAdmin() : false; }
  function token() { var S = sec(); return S ? S.token() : ''; }
  /* menu: 'capture' | 'exec' — 포털 토큰·권한 확인. false 면 이미 포털로 이동했다. */
  function guard(menu) {
    var S = sec();
    if (!S) return true;            /* 보안 모듈이 없으면(개발용) 그대로 연다 */
    return S.guard(menu);
  }
  function portalHome() { return '../?stay=1'; }

  /* ══════════ 4. 기기 저장소 (암호문만) ══════════ */
  function createStore(cfg) {
    var K_DATA = 'kd.' + cfg.app + '.data.v1';
    var K_KEY = 'kd.' + cfg.app + '.key.v1';
    var S = { key: null, rawKey: '', state: null, ready: false, timer: null, app: cfg.app };

    S.init = async function () {
      var dev = lsGet(K_KEY, null);
      if (!dev || !dev.k) {
        S.rawKey = randomB64(32);
        lsSet(K_KEY, { k: S.rawKey, at: Date.now(), v: 1 });
      } else {
        S.rawKey = String(dev.k);
      }
      S.key = await importAes(fromB64(S.rawKey));
      var blob = lsGet(K_DATA, null);
      if (!blob || !blob.ct) {
        S.state = cfg.normalize(cfg.empty());
      } else {
        try {
          var json = await aesDec(S.key, blob.iv, blob.ct);
          S.state = cfg.normalize(JSON.parse(json));
        } catch (e) {
          /* 열쇠가 맞지 않으면(다른 기기에서 만든 열쇠 등) 원본은 지우지 않고 빈 상태로 시작 */
          S.state = cfg.normalize(cfg.empty());
          S.loadError = true;
        }
      }
      S.ready = true;
      return S.state;
    };

    S.get = function () { return S.state || cfg.normalize(cfg.empty()); };
    S.set = function (next) { S.state = cfg.normalize(next); return S.state; };
    S.persist = async function () {
      if (!S.key || !S.state) return;
      S.state.updatedAt = Date.now();
      try {
        var blob = await aesEnc(S.key, JSON.stringify(S.state));
        lsSet(K_DATA, { v: 1, iv: blob.iv, ct: blob.ct, at: Date.now() });
      } catch (e) { /* 저장 실패는 조용히 */ }
    };
    S.save = function () {
      clearTimeout(S.timer);
      S.timer = setTimeout(function () { S.persist(); if (cfg.onSave) { try { cfg.onSave(); } catch (e) {} } }, 220);
    };
    S.saveNow = async function () { clearTimeout(S.timer); await S.persist(); if (cfg.onSave) { try { cfg.onSave(); } catch (e) {} } };
    S.reset = function () {
      lsDel(K_DATA);
      S.state = cfg.normalize(cfg.empty());
      S.saveNow();
    };
    S.exportBlob = function () { return lsGet(K_DATA, null); };
    return S;
  }

  /* 다른 앱의 암호문을 같은 출처에서 읽는다 (경영 대시보드 ← ai-capture) */
  async function readSibling(app) {
    var dev = lsGet('kd.' + app + '.key.v1', null);
    var blob = lsGet('kd.' + app + '.data.v1', null);
    if (!dev || !dev.k || !blob || !blob.ct) return null;
    try {
      var key = await importAes(fromB64(dev.k));
      var json = await aesDec(key, blob.iv, blob.ct);
      return JSON.parse(json);
    } catch (e) { return null; }
  }

  /* ══════════ 5. 구글 시트 암호화 동기화 ══════════ */
  function createSync(cfg) {
    /* cfg: {store, doc, merge(local, remote), onStatus} */
    var ST = { state: 'off', msg: '', at: 0, busy: null, timer: null };
    function info() {
      var st = cfg.store.get();
      var s = (st.settings && st.settings.sync) || {};
      return { url: s.url || '', key: s.key || '', rev: Number(s.rev) || 0, auto: s.auto !== false };
    }
    function setInfo(patch) {
      var st = cfg.store.get();
      st.settings = st.settings || {};
      st.settings.sync = Object.assign({ url: '', key: '', rev: 0, auto: true }, st.settings.sync || {}, patch || {});
      cfg.store.set(st);
      cfg.store.save();
    }
    function normUrl(u) {
      u = String(u || '').trim();
      if (!u) return '';
      if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
      return u.replace(/\/+$/, '');
    }
    async function deriveKey(pw, url) {
      var salt = await sha256hex('kd-appkit|' + cfg.doc + '|' + normUrl(url));
      return await pbkdf2(String(pw), enc.encode(salt), 150000);
    }
    function post(url, body) {
      var out = {};
      for (var k in body) out[k] = body[k];
      try { if (global.KDWSEC && KDWSEC.token()) out.token = KDWSEC.token(); } catch (e) {}
      out.ua = (navigator.userAgent || '').slice(0, 90);
      return fetch(url, {
        method: 'POST', cache: 'no-store', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(out)
      }).then(function (r) {
        return r.text().then(function (t) {
          if (!r.ok) throw new Error('동기화 서버 응답 ' + r.status);
          var j;
          try { j = JSON.parse(t); } catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다 · 주소를 확인해 주세요.'); }
          if (j && j.needLogin) throw new Error('로그인이 만료되었습니다 · 새로고침 후 다시 해 주세요.');
          return j;
        });
      }, function () { throw new Error('동기화 서버에 연결하지 못했습니다 · 인터넷을 확인해 주세요.'); });
    }
    function payloadOf(st) {
      var out = clone(st);
      if (out.settings) {
        out.settings = clone(out.settings);
        delete out.settings.sync;      /* 동기화 열쇠 자체는 올리지 않는다 */
        if ('geminiKey' in out.settings) out.settings.geminiKey = '';
      }
      return JSON.stringify(out);
    }
    function paint(state, msg) {
      ST.state = state; ST.msg = msg || ''; ST.at = Date.now();
      if (cfg.onStatus) { try { cfg.onStatus(ST); } catch (e) {} }
    }
    async function now(reason) {
      if (ST.busy) return ST.busy;
      var inf = info();
      if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
      paint('busy', reason === 'auto' ? '자동 동기화 중…' : '동기화 중…');
      ST.busy = (async function () {
        var key = await importAes(fromB64(inf.key));
        /* 1) 받기 */
        var r = await post(inf.url, { action: 'get', doc: cfg.doc });
        if (!r.ok) throw new Error(r.error === 'no_doc' ? '서버에 아직 자료가 없습니다' : ('서버 오류: ' + (r.error || '알 수 없음')));
        var remote = null, rev = Number(r.rev) || 0;
        if (r.ct && r.iv) {
          var json;
          try { json = await aesDec(key, r.iv, r.ct); }
          catch (e) { throw new Error('시트의 자료를 이 암호키로 열지 못했습니다 · 다른 기기와 같은 암호키인지 확인해 주세요.'); }
          remote = JSON.parse(json);
        }
        /* 2) 합치기 */
        var merged = remote ? cfg.merge(cfg.store.get(), remote) : cfg.store.get();
        /* 3) 올리기 */
        var blob = await aesEnc(key, payloadOf(merged));
        var res = await post(inf.url, {
          action: 'put', doc: cfg.doc, baseRev: rev, iv: blob.iv, ct: blob.ct,
          n: merged.updatedAt || Date.now(), at: Date.now(), by: cfg.doc
        });
        if (!res.ok && res.error === 'conflict') {
          var again = await post(inf.url, { action: 'get', doc: cfg.doc });
          var r2 = null, rev2 = Number(again.rev) || 0;
          if (again.ct && again.iv) r2 = JSON.parse(await aesDec(key, again.iv, again.ct));
          merged = r2 ? cfg.merge(merged, r2) : merged;
          blob = await aesEnc(key, payloadOf(merged));
          res = await post(inf.url, { action: 'put', doc: cfg.doc, baseRev: rev2, iv: blob.iv, ct: blob.ct, n: merged.updatedAt || Date.now(), at: Date.now(), by: cfg.doc });
          if (!res.ok) throw new Error('동기화가 겹쳤습니다 · 잠시 뒤 다시 해 주세요.');
        } else if (!res.ok) {
          throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
        }
        /* 4) 이 기기에 반영 */
        var local = cfg.store.get();
        var keep = (local.settings && local.settings.sync) || {};
        cfg.store.set(merged);
        var st2 = cfg.store.get();
        st2.settings = st2.settings || {};
        st2.settings.sync = Object.assign({}, st2.settings.sync || {}, keep, { rev: Number(res.rev) || 0 });
        await cfg.store.saveNow();
        paint('ok', '동기화됨');
        return { rev: Number(res.rev) || 0, at: Date.now() };
      })();
      try { return await ST.busy; }
      catch (e) { paint('err', String((e && e.message) || e)); throw e; }
      finally { ST.busy = null; }
    }
    async function connect(url, pw) {
      url = normUrl(url);
      pw = String(pw || '').trim();
      if (pw.length < 6) throw new Error('동기화 암호키는 6자 이상으로 정해 주세요.');
      var raw = await deriveKey(pw, url);
      var ping = await post(url, { action: 'ping', doc: cfg.doc });
      if (!ping || !ping.ok) throw new Error('서버에 연결하지 못했습니다 · 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
      setInfo({ url: url, key: toB64(raw), rev: Number(ping.rev) || 0 });
      paint('ok', ping.rev ? '연결됨 (시트에 자료 있음)' : '연결됨 (새 시트)');
      return true;
    }
    function disconnect() { setInfo({ url: '', key: '', rev: 0 }); paint('off', ''); }
    function isOn() { var i = info(); return !!(i.url && i.key); }
    function auto() {
      var i = info();
      if (!i.url || !i.key || i.auto === false) return;
      clearTimeout(ST.timer);
      ST.timer = setTimeout(function () {
        now('auto').catch(function () {});
      }, 20000);
    }
    return { info: info, isOn: isOn, connect: connect, disconnect: disconnect, now: now, auto: auto, status: function () { return ST; }, setAuto: function (on) { setInfo({ auto: !!on }); } };
  }

  /* 시트 한 줄씩 합치기 (id + upd 기준, tomb 는 삭제 표시) */
  function mergeList(localList, remoteList, tombl, tombr) {
    var map = {}, out = [];
    function put(x) {
      if (!x || !x.id) return;
      var t = Math.max(Number(tombl && tombl[x.id]) || 0, Number(tombr && tombr[x.id]) || 0);
      if (t && t >= (Number(x.upd) || 0)) return;      /* 지운 것으로 친다 */
      var prev = map[x.id];
      if (!prev || (Number(x.upd) || 0) >= (Number(prev.upd) || 0)) map[x.id] = x;
    }
    (remoteList || []).forEach(put);
    (localList || []).forEach(put);
    for (var k in map) out.push(map[k]);
    return out;
  }

  /* ══════════ 6. 화면 도구 ══════════ */
  var toastTimer = null;
  function toast(msg, isErr) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, isErr ? 4200 : 2600);
  }
  function sheet(opts) {
    var root = document.getElementById('modalRoot');
    if (!root) return null;
    var wrap = document.createElement('div');
    wrap.className = 'backdrop';
    wrap.innerHTML =
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(opts.title || '') + '">' +
      '<div class="sheet-head"><b>' + esc(opts.title || '') + '</b><button class="x" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body">' + (opts.body || '') + '</div>' +
      '<div class="sheet-foot">' + (opts.foot || '<button class="btn" type="button" data-x="1">닫기</button>') + '</div>' +
      '</div>';
    root.appendChild(wrap);
    function close() { try { wrap.remove(); } catch (e) {} }
    wrap.querySelector('.x').onclick = close;
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) close();
      var x = e.target.getAttribute && e.target.getAttribute('data-x');
      if (x) close();
    });
    return { el: wrap, close: close, $: function (s) { return wrap.querySelector(s); }, $$: function (s) { return $$(s, wrap); } };
  }
  function copyText(t) {
    var s = String(t == null ? '' : t);
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = s;
        ta.setAttribute('readonly', 'readonly');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e) { return false; }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }
  function download(name, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 1500);
  }
  function csvText(rows) {
    return '\uFEFF' + rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? '' : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  }
  function xlsxDownload(sheets, filename) {
    if (!global.XLSX) return false;
    var wb = XLSX.utils.book_new();
    sheets.forEach(function (sh) {
      var ws = XLSX.utils.aoa_to_sheet(sh.rows);
      /* 열 너비 자동 */
      var widths = [];
      sh.rows.forEach(function (r) {
        r.forEach(function (c, i) {
          var len = String(c == null ? '' : c).length;
          widths[i] = Math.max(widths[i] || 8, Math.min(38, len * 1.6 + 2));
        });
      });
      ws['!cols'] = widths.map(function (w) { return { wch: w }; });
      XLSX.utils.book_append_sheet(wb, ws, String(sh.name || '자료').slice(0, 28));
    });
    XLSX.writeFile(wb, filename);
    return true;
  }
  function printHTML(html) {
    var area = document.getElementById('printArea');
    if (!area) {
      area = document.createElement('div');
      area.id = 'printArea';
      document.body.appendChild(area);
    }
    area.innerHTML = html;
    document.body.classList.add('printing');
    var after = function () {
      document.body.classList.remove('printing');
      window.removeEventListener('afterprint', after);
    };
    window.addEventListener('afterprint', after);
    setTimeout(function () { window.print(); }, 60);
  }
  function stamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function maskKey(k) {
    k = String(k || '');
    if (!k) return '';
    return k.length <= 10 ? k.slice(0, 3) + '…' : k.slice(0, 6) + '…' + k.slice(-4);
  }
  /* 한글 유사도 (0~1) — 품목명 매칭에 쓴다 */
  function similar(a, b) {
    a = String(a || '').replace(/\s+/g, '');
    b = String(b || '').replace(/\s+/g, '');
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return 0.9;
    var la = a.length, lb = b.length;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      for (j = 1; j <= lb; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      for (j = 0; j <= lb; j++) prev[j] = cur[j];
    }
    return Math.max(0, 1 - prev[lb] / Math.max(la, lb));
  }

  KD.$ = $; KD.$$ = $$; KD.esc = esc; KD.pad = pad; KD.ymd = ymd; KD.todayStr = todayStr;
  KD.monthOf = monthOf; KD.thisMonth = thisMonth; KD.parseYmd = parseYmd; KD.addMonths = addMonths;
  KD.addDays = addDays; KD.dayDiff = dayDiff; KD.monthLabel = monthLabel; KD.dayLabel = dayLabel;
  KD.int = int; KD.num = num; KD.fmt = fmt; KD.won = won; KD.pct = pct; KD.uid = uid; KD.clamp = clamp;
  KD.debounce = debounce; KD.lsGet = lsGet; KD.lsSet = lsSet; KD.lsDel = lsDel; KD.clone = clone;
  KD.toB64 = toB64; KD.fromB64 = fromB64; KD.aesEnc = aesEnc; KD.aesDec = aesDec; KD.pbkdf2 = pbkdf2;
  KD.sha256hex = sha256hex; KD.randomB64 = randomB64; KD.simpleHash = simpleHash; KD.importAes = importAes;
  KD.user = user; KD.isAdmin = isAdmin; KD.token = token; KD.guard = guard; KD.portalHome = portalHome;
  KD.store = createStore; KD.readSibling = readSibling; KD.sync = createSync; KD.mergeList = mergeList;
  KD.toast = toast; KD.sheet = sheet; KD.copyText = copyText; KD.download = download; KD.csvText = csvText;
  KD.xlsxDownload = xlsxDownload; KD.printHTML = printHTML; KD.stamp = stamp; KD.maskKey = maskKey; KD.similar = similar;
  global.KD = KD;
})(window);
