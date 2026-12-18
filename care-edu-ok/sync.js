/* ══════════════════════════════════════════════════════════════════
   교육원 출결OK — 모든 기기 암호화 동기화 (구글 시트)

   · 반·교육생·수업일·출석·실습일지·강사·근무·발급대장·계정을
     한 덩어리로 AES-GCM(PBKDF2) 암호화해 구글 시트에 올립니다.
   · 시트에는 `enc1:` 로 시작하는 암호문만 남습니다. 시트를 열어도 내용은 안 보입니다.
   · 기본은 '합치기(병합)' — 기기끼리 자료가 사라지지 않습니다.
   · 자동 동기화는 조용히(토스트·알림 없이) — 상단 상태 점만 바꿉니다.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const E = window.Edu;
  if (!E) { console.warn('Edu 없음 — sync.js 를 건너뜁니다'); return; }

  const LS = 'careedu.sync.v1';
  const POLL_MS = 60000;
  const SALT = 'care-edu-ok-sync-v1';

  /* 배포한 교육원 출결OK 전용 동기화 웹앱 (구글 시트 '교육원출결OK 동기화') */
  const DEFAULT_SYNC_URL = 'https://script.google.com/macros/s/AKfycbwwIJuSCNI5fTgL_k4X0a5esjK47U-Ld9LEPGi0x7vvmmyzulfqBGYnJRN1jeRS7UKS/exec';
  const DEFAULT_SYNC_KEY = '교육원출결2026';

  const COLS = ['classes', 'students', 'sessions', 'att', 'practice', 'teachers', 'work', 'certs', 'accounts'];
  const TOMB = { classes: 'class', students: 'student', sessions: 'session', att: 'att', practice: 'practice', teachers: 'teacher', work: 'work', certs: 'cert', accounts: 'account' };

  let cfg = load();
  let busy = false, timer = null, keyCache = null, keyCacheFor = '';
  let status = 'idle';   // idle | connecting | syncing | ok | err | offline

  function load() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { o = {}; }
    const url = o.url !== undefined ? o.url : DEFAULT_SYNC_URL;
    const key = o.key !== undefined ? o.key : DEFAULT_SYNC_KEY;
    return {
      url: url || '',
      key: key || '',
      auto: o.auto === undefined ? true : !!o.auto,
      rev: Number(o.rev || 0),
      lastAt: Number(o.lastAt || 0),
      pushedAt: Number(o.pushedAt || 0)
    };
  }
  function saveCfg() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { } }
  function configured() { return !!(cfg.url && cfg.key); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ─────────── 암호화 (AES-GCM · PBKDF2) ─────────── */
  function b64(buf) {
    const bytes = new Uint8Array(buf); let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function unb64(str) { const s = atob(str), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  const utf8 = s => new TextEncoder().encode(String(s));
  function haveCrypto() { return !!(window.crypto && window.crypto.subtle); }

  function deriveKey(pass) {
    if (keyCache && keyCacheFor === pass) return Promise.resolve(keyCache);
    return window.crypto.subtle.importKey('raw', utf8(pass), 'PBKDF2', false, ['deriveKey'])
      .then(k => window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: utf8(SALT), iterations: 150000, hash: 'SHA-256' },
        k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']))
      .then(key => { keyCache = key; keyCacheFor = pass; return key; });
  }
  function encrypt(text, pass) {
    return deriveKey(pass).then(key => {
      const iv = new Uint8Array(12);
      window.crypto.getRandomValues(iv);
      return window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(text))
        .then(ct => { const out = new Uint8Array(iv.length + ct.byteLength); out.set(iv, 0); out.set(new Uint8Array(ct), iv.length); return 'enc1:' + b64(out.buffer); });
    });
  }
  function decrypt(text, pass) {
    const raw = String(text || '');
    if (raw.indexOf('enc1:') !== 0) throw new Error('암호문 형식이 아닙니다');
    return deriveKey(pass).then(key => {
      const all = unb64(raw.slice(5));
      const iv = all.slice(0, 12), ct = all.slice(12);
      return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct).then(buf => new TextDecoder().decode(buf));
    });
  }

  /* ─────────── 올릴 자료 ─────────── */
  function snapshot() {
    const s = E.state;
    const out = {
      v: 1, app: 'care-edu-ok', org: clone(s.org), settings: clone(s.settings), trash: clone(s.trash || {}),
      savedAt: s.savedAt || 0, at: Date.now()
    };
    COLS.forEach(k => { out[k] = clone(s[k] || []); });
    return out;
  }

  /* ─────────── 받은 자료 합치기 ─────────── */
  function mergeCollection(local, remote, pill) {
    const out = (local || []).slice();
    const byId = {};
    out.forEach(r => { byId[r.id] = r; });
    let changed = false;
    (remote || []).forEach(r => {
      if (!r || r.id == null) return;
      const dead = pill ? Number(pill[r.id] || 0) : 0;
      const rt = Number(r.upd || r.createdAt || r.at || 0);
      if (dead && dead > rt) return;
      const l = byId[r.id];
      if (!l) { out.push(clone(r)); byId[r.id] = clone(r); changed = true; return; }
      if (rt > Number(l.upd || l.createdAt || l.at || 0)) { Object.assign(l, clone(r)); changed = true; }
    });
    const filtered = out.filter(r => !(pill && Number(pill[r.id] || 0) > Number(r.upd || r.createdAt || r.at || 0)));
    if (filtered.length !== out.length) changed = true;
    return { list: filtered, changed: changed };
  }

  function mergeState(local, remote) {
    if (!remote || typeof remote !== 'object') return { state: local, changed: false };
    const out = clone(local);
    let changed = false;
    out.trash = out.trash || {};

    Object.keys(TOMB).forEach(k => {
      const tk = TOMB[k];
      out.trash[tk] = out.trash[tk] || {};
      const r = (remote.trash && remote.trash[tk]) || {};
      Object.keys(r).forEach(id => {
        if (Number(r[id] || 0) > Number(out.trash[tk][id] || 0)) { out.trash[tk][id] = Number(r[id]); changed = true; }
      });
    });

    COLS.forEach(k => {
      const r = mergeCollection(out[k] || [], remote[k] || [], out.trash[TOMB[k]]);
      if (r.changed) { out[k] = r.list; changed = true; }
    });

    /* 기관 정보 — 비어 있는 쪽을 채운다 */
    const o = out.org, ro = remote.org || {};
    ['name', 'chief', 'licenseNo', 'phone', 'address'].forEach(f => {
      if (!o[f] && ro[f]) { o[f] = ro[f]; changed = true; }
    });
    /* 설정(수료 기준·가중치) — 더 최근에 바꾼 쪽을 쓴다 */
    if (remote.settings && typeof remote.settings === 'object') {
      const ru = Number(remote.settings.updatedAt || 0), lu = Number((out.settings && out.settings.updatedAt) || 0);
      if (ru > lu) { out.settings = clone(remote.settings); changed = true; }
    }
    return { state: out, changed: changed };
  }

  /* ─────────── 서버와 주고받기 ─────────── */
  function fetchJson(url, body, ms) {
    const ctrl = ('AbortController' in window) ? new AbortController() : null;
    const t = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 25000);
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), redirect: 'follow', signal: ctrl ? ctrl.signal : undefined
    }).then(r => r.text()).then(txt => { clearTimeout(t); try { return JSON.parse(txt); } catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다'); } })
      .catch(e => { clearTimeout(t); throw e; });
  }

  function getRemote() {
    return fetchJson(cfg.url, { action: 'get', key: cfg.key }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '동기화 서버 오류');
      return res;   /* cfg.rev 는 부르는 쪽에서 지금 값과 비교한 뒤에 바꿉니다 */
    });
  }

  function pushRemote(force) {
    return encrypt(JSON.stringify(snapshot()), cfg.key).then(data => {
      const body = { action: 'push', key: cfg.key, data: data, rev: Number(cfg.rev || 0) };
      if (force) body.force = true;
      return fetchJson(cfg.url, body);
    });
  }

  /* ─────────── 상태 표시 (상단 상태 점) ─────────── */
  function setStatus(kind) {
    status = kind;
    const chip = E.$('#btnSyncChip');
    if (chip) {
      chip.classList.toggle('live', kind === 'ok');
      chip.classList.toggle('syncing', kind === 'syncing' || kind === 'connecting');
      chip.classList.toggle('err', kind === 'err' || kind === 'offline');
      chip.setAttribute('title', '구글 시트 동기화' + (kind === 'ok' ? ' · 연결됨' : (kind === 'err' || kind === 'offline' ? ' · 연결 문제' : (kind === 'syncing' ? ' · 동기화 중' : ''))));
    }
  }

  function applyRemote(res, mode, quiet) {
    if (!res || !res.data) { if (!quiet) E.toast('시트에 올린 자료가 없습니다', 'err'); return Promise.resolve(false); }
    return decrypt(res.data, cfg.key).then(txt => {
      const remote = JSON.parse(txt);
      if (mode === 'overwrite') {
        const st = clone(remote); delete st.at; delete st.v; delete st.app;
        E.replaceState(st);
        cfg.lastAt = Number(res.updatedAt || Date.now()); saveCfg(); setStatus('ok');
        if (!quiet) E.toast('시트 자료로 덮어썼습니다', 'ok');
        return true;
      }
      const r = mergeState(E.state, remote);
      if (r.changed) E.replaceState(r.state);
      cfg.lastAt = Number(res.updatedAt || Date.now()); saveCfg(); setStatus('ok');
      if (!quiet) E.toast(r.changed ? '시트 자료를 합쳤습니다' : '이미 같은 자료입니다', r.changed ? 'ok' : undefined);
      return r.changed;
    }).catch(e => {
      if (!quiet) E.toast('자료를 풀지 못했습니다 — 동기화 암호가 같은지 확인해 주세요', 'err');
      setStatus('err'); throw e;
    });
  }

  function push(mode, quiet) {
    if (!configured()) { if (!quiet) E.toast('설정에서 동기화 주소와 암호를 먼저 넣어 주세요', 'err'); return Promise.resolve(); }
    if (!haveCrypto()) { if (!quiet) E.toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { if (!quiet) E.toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    const force = mode === 'overwrite';
    return pushRemote(force).then(res => {
      if (res && res.ok) {
        cfg.rev = Number(res.rev || cfg.rev + 1); cfg.lastAt = Date.now(); cfg.pushedAt = E.state.savedAt || Date.now();
        saveCfg(); setStatus('ok');
        if (!quiet) E.toast('☁️ 구글 시트에 올렸습니다', 'ok');
        return;
      }
      if (res && res.conflict && res.data) {
        return decrypt(res.data, cfg.key).then(txt => {
          const remote = JSON.parse(txt);
          const r = mergeState(E.state, remote);
          if (r.changed) E.replaceState(r.state);
          cfg.rev = Number(res.rev || 0); saveCfg(); busy = false;
          return push('merge', quiet);
        });
      }
      throw new Error((res && res.message) || '올리지 못했습니다');
    }).catch(e => {
      setStatus('err');
      if (!quiet) E.toast('동기화하지 못했습니다: ' + (e.message || e), 'err');
    }).then(() => { busy = false; if (status !== 'err') setStatus('ok'); });
  }

  function pull(mode) {
    if (!configured()) { E.toast('설정에서 동기화 주소와 암호를 먼저 넣어 주세요', 'err'); return Promise.resolve(); }
    if (!haveCrypto()) { E.toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { E.toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    return getRemote().then(res => { cfg.rev = Number(res.rev || 0); saveCfg(); return applyRemote(res, mode, false); })
      .catch(e => { setStatus('offline'); E.toast('내려받지 못했습니다: ' + (e.message || e), 'err'); }).then(() => { busy = false; });
  }

  /* ─────────── 자동 동기화 (조용히) ─────────── */
  function dirty() { return (E.state.savedAt || 0) > (cfg.pushedAt || 0); }

  function autoTick() {
    if (!configured() || !cfg.auto || busy) return;
    if (!haveCrypto()) return;
    busy = true; setStatus('syncing');
    let hadErr = false;
    getRemote().then(res => {
      const remoteRev = Number((res && res.rev) || 0);
      /* 다른 기기가 먼저 올렸으면(판이 다르면) 먼저 내려받아 합친다 — 그냥 올리면 그 기기 자료가 지워진다 */
      if (res && res.data && remoteRev !== Number(cfg.rev || 0)) {
        cfg.rev = remoteRev; saveCfg();
        return applyRemote(res, 'merge', true);
      }
      cfg.rev = remoteRev; saveCfg();
      return false;
    }).catch(() => { hadErr = true; }).then(() => {
      busy = false;
      if (!dirty()) { setStatus(hadErr ? 'err' : 'ok'); return; }
      push('merge', true).then(() => { });
    });
  }

  function startTimer() { stopTimer(); if (cfg.auto && configured()) timer = setInterval(autoTick, POLL_MS); }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  /* ─────────── 설정 값 저장 / 시험 / Code.gs ─────────── */
  function saveSetup(url, key, auto) {
    cfg.url = url; cfg.key = key; cfg.auto = !!auto;
    keyCache = null; keyCacheFor = '';
    saveCfg(); startTimer(); setStatus(configured() ? 'ok' : 'idle');
    if (cfg.auto && configured()) setTimeout(autoTick, 400);
  }
  function test() {
    return fetchJson(cfg.url, { action: 'get', key: cfg.key }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '서버 응답 오류');
      setStatus('ok');
      return res;
    });
  }
  function openCode() {
    fetch('Code.gs', { cache: 'no-store' }).then(r => r.text()).then(showCode)
      .catch(() => E.toast('Apps Script 코드를 불러오지 못했습니다 — 인터넷 연결을 확인해 주세요', 'err'));
  }
  function showCode(text) {
    const code = String(text || '').trim();
    if (!code) { E.toast('Apps Script 코드를 불러오지 못했습니다', 'err'); return; }
    E.openModal({
      title: 'Apps Script 코드 (Code.gs)',
      body: '<p class="tiny" style="line-height:1.7">구글 시트 → 확장 프로그램 → <b>Apps Script</b> 를 열고 기본 코드를 지운 뒤 아래 코드를 붙여 넣고 저장하세요.</p>'
        + '<textarea id="gsCode" class="codeBox" readonly>' + E.esc(code) + '</textarea>',
      actions: [
        { label: '닫기', cls: 'ghost' },
        { label: '전체 복사', cls: 'primary', run: () => { const ta = E.$('#gsCode'); if (ta && navigator.clipboard) navigator.clipboard.writeText(ta.value).then(() => E.toast('코드를 복사했습니다', 'ok')); } }
      ]
    });
  }

  /* ─────────── 이벤트 연결 ─────────── */
  const chip = E.$('#btnSyncChip');
  if (chip) chip.addEventListener('click', () => E.go('/settings'));
  document.addEventListener('edu:rendered', () => {
    if (!configured()) { setStatus('idle'); return; }
    setStatus(status === 'idle' || status === 'syncing' ? 'ok' : status);
  });

  function init() {
    setStatus(configured() ? 'ok' : 'idle');
    if (E.currentUser() && configured()) {
      startTimer();
      if (cfg.auto) setTimeout(autoTick, 1500);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && E.currentUser() && cfg.auto && configured()) autoTick(); });
    window.addEventListener('online', () => { if (E.currentUser() && cfg.auto && configured()) autoTick(); });
  }
  function onLogin() {
    setStatus(configured() ? 'ok' : 'idle');
    if (cfg.auto && configured()) { startTimer(); setTimeout(autoTick, 1200); } else stopTimer();
  }
  function onLogout() { stopTimer(); }
  function onLocalSave() {
    if (cfg.auto && configured() && !busy && E.currentUser()) {
      clearTimeout(onLocalSave._t);
      onLocalSave._t = setTimeout(() => { if (dirty()) autoTick(); }, 2500);
    }
  }

  window.EduSync = {
    init, setStatus, openCode, push, pull, autoTick, saveSetup, test,
    encrypt, decrypt, mergeState, snapshot,
    get cfg() { return cfg; },
    onLogin, onLogout, onLocalSave
  };
  init();
})();
