/* ══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 모든 기기 암호화 동기화 (구글 시트)

   · 학생·반·선생님·출결·수업일지·테스트·리포트·청구·상담·메시지·템플릿을
     한 덩어리로 AES-GCM(PBKDF2) 암호화해 구글 시트에 올립니다.
   · 시트에는 `enc1:` 로 시작하는 암호문만 남습니다. 시트를 열어도 내용은 안 보입니다.
   · 기본은 '합치기(병합)' — 기기끼리 자료가 사라지지 않습니다.
   · 자동 동기화는 조용히 (토스트 없이 구름 버튼 시간만 갱신).
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const P = window.Plow;
  if (!P) { console.warn('Plow 없음 — sync.js 를 건너뜁니다'); return; }

  const LS = 'academy.plow.sync.v1';
  const POLL_MS = 60000;
  const SALT = 'academy-plow-sync-v1';

  /* 배포한 동기화 웹앱 주소가 있으면 여기에 둡니다(없으면 앱에서 입력). */
  const DEFAULT_SYNC_URL = 'https://script.google.com/macros/s/AKfycbyRaqQ1-Sp03w2BZNiuPc8NzxXFadrqmDcn8ga1WQqRsQTiCnLQhSgxQ1xncOLwQRD9/exec';
  const DEFAULT_SYNC_KEY = '';   /* 공유 암호는 코드에 그대로 적지 않습니다 */

  const COLS = ['teachers', 'classes', 'students', 'attendance', 'lessons', 'tests', 'reports', 'bills', 'consults', 'messages', 'templates'];

  let cfg = load();
  let busy = false, timer = null, keyCache = null, keyCacheFor = '';
  let status = 'idle';   // idle | connecting | syncing | ok | err | offline

  function load() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { o = {}; }
    return {
      url: o.url || DEFAULT_SYNC_URL || '',
      key: o.key || DEFAULT_SYNC_KEY || '',
      auto: !!o.auto,
      rev: Number(o.rev || 0),
      lastAt: Number(o.lastAt || 0),
      pushedAt: Number(o.pushedAt || 0),
      modeUp: o.modeUp === 'overwrite' ? 'overwrite' : 'merge',
      modeDown: o.modeDown === 'overwrite' ? 'overwrite' : 'merge'
    };
  }
  function saveCfg() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { } }
  function configured() { return !!(cfg.url && cfg.key); }
  function okUrl(u) { return /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ─────────── 암호화 (AES-GCM · PBKDF2) ─────────── */
  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(str), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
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
        .then(ct => {
          const out = new Uint8Array(iv.length + ct.byteLength);
          out.set(iv, 0); out.set(new Uint8Array(ct), iv.length);
          return 'enc1:' + b64(out.buffer);
        });
    });
  }

  function decrypt(text, pass) {
    const raw = String(text || '');
    if (raw.indexOf('enc1:') !== 0) throw new Error('암호문 형식이 아닙니다');
    return deriveKey(pass).then(key => {
      const all = unb64(raw.slice(5));
      const iv = all.slice(0, 12), ct = all.slice(12);
      return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
        .then(buf => new TextDecoder().decode(buf));
    });
  }

  /* ─────────── 올릴 자료 ─────────── */
  function snapshot() {
    const s = P.state;
    const out = { v: 1, app: 'academy-plow', academy: clone(s.academy), settings: clone(s.settings), trash: clone(s.trash || {}), savedAt: s.savedAt || 0, at: Date.now() };
    COLS.forEach(k => { out[k] = clone(s[k] || []); });
    return out;
  }

  /* ─────────── 받은 자료 합치기 ─────────── */
  function mergeCollection(local, remote, key, idField, tomb) {
    const out = local.slice();
    const byId = {};
    out.forEach(r => { byId[r[idField]] = r; });
    let changed = false;
    (remote || []).forEach(r => {
      if (!r || r[idField] == null) return;
      const dead = Number((tomb || {})[r[idField]] || 0);
      const rt = Number(r.upd || r.at || 0);
      if (dead && dead > rt) return;
      const l = byId[r[idField]];
      if (!l) { out.push(clone(r)); byId[r[idField]] = r; changed = true; return; }
      if (rt > Number(l.upd || l.at || 0)) { Object.assign(l, r); changed = true; }
    });
    const filtered = out.filter(r => !(Number((tomb || {})[r[idField]] || 0) > Number(r.upd || r.at || 0)));
    if (filtered.length !== out.length) changed = true;
    return { list: filtered, changed };
  }

  function mergeState(local, remote) {
    if (!remote || typeof remote !== 'object') return { state: local, changed: false };
    const out = clone(local);
    let changed = false;
    out.trash = out.trash || {};

    const tombKeys = { teachers: 'teacher', classes: 'class', students: 'student', attendance: 'attendance', lessons: 'lesson', tests: 'test', reports: 'report', bills: 'bill', consults: 'consult', messages: 'message', templates: 'template' };
    Object.keys(tombKeys).forEach(k => {
      const tk = tombKeys[k];
      out.trash[tk] = out.trash[tk] || {};
      const r = (remote.trash && remote.trash[tk]) || {};
      Object.keys(r).forEach(id => {
        if (Number(r[id] || 0) > Number(out.trash[tk][id] || 0)) { out.trash[tk][id] = Number(r[id]); changed = true; }
      });
    });

    COLS.forEach(k => {
      const idField = k === 'attendance' ? 'id' : 'id';
      const r = mergeCollection(out[k] || [], remote[k] || [], k, idField, out.trash[tombKeys[k]]);
      if (r.changed) { out[k] = r.list; changed = true; }
    });

    /* 학원·설정 — 비어 있는 쪽을 채운다 */
    const a = out.academy, ra = remote.academy || {};
    ['name', 'owner', 'phone', 'account', 'address', 'memo'].forEach(f => {
      if ((!a[f] || (f === 'name' && a[f] === '플로우 학원')) && ra[f]) { a[f] = ra[f]; changed = true; }
    });
    if (remote.settings && typeof remote.settings === 'object') {
      Object.keys(remote.settings).forEach(f => {
        if (out.settings[f] === undefined || out.settings[f] === '' || out.settings[f] === null) { out.settings[f] = remote.settings[f]; changed = true; }
      });
    }
    return { state: out, changed };
  }

  /* ─────────── 서버와 주고받기 ─────────── */
  function fetchJson(url, body, ms) {
    const ctrl = ('AbortController' in window) ? new AbortController() : null;
    const t = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 25000);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined
    }).then(r => r.text()).then(txt => {
      clearTimeout(t);
      try { return JSON.parse(txt); }
      catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다'); }
    }).catch(e => { clearTimeout(t); throw e; });
  }

  function getRemote() {
    return fetchJson(cfg.url, { action: 'get', key: cfg.key }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '동기화 서버 오류');
      cfg.rev = Number(res.rev || 0);
      saveCfg();
      return res;
    });
  }

  function pushRemote(force) {
    const payload = snapshot();
    return encrypt(JSON.stringify(payload), cfg.key).then(data => {
      const body = { action: 'push', key: cfg.key, data, rev: Number(cfg.rev || 0) };
      if (force) body.force = true;
      return fetchJson(cfg.url, body);
    });
  }

  /* ─────────── 상태 표시 (구름 버튼) ─────────── */
  function chipText() {
    if (!configured()) return '동기화';
    if (status === 'syncing') return '동기화 중';
    if (status === 'err') return '오류';
    return cfg.lastAt ? P.relDay(cfg.lastAt) : '연결됨';
  }
  function setStatus(kind) {
    status = kind;
    const chip = P.$('#btnSyncChip');
    const txt = P.$('#syncChipText');
    if (chip) {
      chip.classList.toggle('live', kind === 'ok');
      chip.classList.toggle('err', kind === 'err' || kind === 'offline');
    }
    if (txt) txt.textContent = chipText();
  }

  function applyRemote(res, mode, quiet) {
    if (!res || !res.data) { if (!quiet) P.toast('시트에 올린 자료가 없습니다', 'err'); return Promise.resolve(false); }
    return decrypt(res.data, cfg.key).then(txt => {
      const remote = JSON.parse(txt);
      if (mode === 'overwrite') {
        const st = clone(remote);
        delete st.at; delete st.v; delete st.app;
        P.replaceState(st);
        cfg.lastAt = Number(res.updatedAt || Date.now());
        saveCfg(); setStatus('ok');
        if (!quiet) P.toast('시트 자료로 덮어썼습니다', 'ok');
        return true;
      }
      const r = mergeState(P.state, remote);
      if (r.changed) P.replaceState(r.state);
      cfg.lastAt = Number(res.updatedAt || Date.now());
      saveCfg(); setStatus('ok');
      if (!quiet) P.toast(r.changed ? '시트 자료를 합쳤습니다' : '이미 같은 자료입니다', r.changed ? 'ok' : undefined);
      return r.changed;
    }).catch(e => {
      if (!quiet) P.toast('자료를 풀지 못했습니다 — 동기화 암호가 같은지 확인해 주세요', 'err');
      setStatus('err');
      throw e;
    });
  }

  function ensureSetup() { if (configured()) return true; openSetup(); return false; }

  function push(mode, quiet) {
    if (!ensureSetup()) return Promise.resolve();
    if (!haveCrypto()) { if (!quiet) P.toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { if (!quiet) P.toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    const force = mode === 'overwrite';
    return pushRemote(force).then(res => {
      if (res && res.ok) {
        cfg.rev = Number(res.rev || cfg.rev + 1);
        cfg.lastAt = Date.now();
        cfg.pushedAt = P.state.savedAt || Date.now();
        saveCfg(); setStatus('ok');
        if (!quiet) P.toast('☁️ 올렸습니다', 'ok');
        return;
      }
      if (res && res.conflict && res.data) {
        return decrypt(res.data, cfg.key).then(txt => {
          const remote = JSON.parse(txt);
          const r = mergeState(P.state, remote);
          if (r.changed) P.replaceState(r.state);
          cfg.rev = Number(res.rev || 0);
          saveCfg();
          busy = false;
          return push('merge', quiet);
        });
      }
      throw new Error((res && res.message) || '올리지 못했습니다');
    }).catch(e => {
      setStatus('err');
      if (!quiet) P.toast('동기화하지 못했습니다: ' + (e.message || e), 'err');
    }).then(() => { busy = false; if (status !== 'err') setStatus('ok'); });
  }

  function pull(mode) {
    if (!ensureSetup()) return Promise.resolve();
    if (!haveCrypto()) { P.toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { P.toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    return getRemote().then(res => applyRemote(res, mode)).catch(e => {
      setStatus('offline');
      P.toast('내려받지 못했습니다: ' + (e.message || e), 'err');
    }).then(() => { busy = false; });
  }

  /* ─────────── 자동 동기화 (조용히) ─────────── */
  function dirty() { return (P.state.savedAt || 0) > (cfg.pushedAt || 0); }

  function autoTick() {
    if (!configured() || !cfg.auto || busy) return;
    if (!haveCrypto()) return;
    busy = true; setStatus('syncing');
    let hadErr = false;
    getRemote().then(res => {
      if (res && res.data && Number(res.rev || 0) !== Number(cfg.rev || -1)) {
        return applyRemote(res, cfg.modeDown || 'merge', true);
      }
      return false;
    }).catch(() => { hadErr = true; }).then(() => {
      busy = false;
      if (!dirty()) { setStatus(hadErr ? 'offline' : 'ok'); return; }
      push('merge', true).then(() => setStatus('ok'));
    });
  }

  function startTimer() {
    stopTimer();
    if (!cfg.auto || !configured()) return;
    timer = setInterval(autoTick, POLL_MS);
  }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  /* ─────────── 설정 창 ─────────── */
  function openCode() {
    fetch('Code.gs', { cache: 'no-store' }).then(r => r.text()).then(showCode)
      .catch(() => P.toast('Apps Script 코드를 불러오지 못했습니다 — 인터넷 연결을 확인해 주세요', 'err'));
  }

  function showCode(text) {
    const code = String(text || '').trim();
    if (!code) { P.toast('Apps Script 코드를 불러오지 못했습니다', 'err'); return; }
    P.openModal({
      title: 'Apps Script 코드 (Code.gs)',
      body: '<p class="tiny" style="line-height:1.7">구글 시트 → 확장 프로그램 → <b>Apps Script</b> 를 열고 기본 코드를 지운 뒤 아래 코드를 붙여 넣고 저장하세요.</p>'
        + '<textarea id="gsCode" class="codeBox" readonly style="width:100%;height:280px;font-family:ui-monospace,monospace;font-size:11px;border:1px solid var(--line);border-radius:10px;padding:8px">' + P.esc(code) + '</textarea>',
      actions: [
        { label: '닫기', cls: 'ghost' },
        {
          label: '전체 복사', cls: 'primary', run: () => {
            const ta = P.$('#gsCode');
            if (!ta) return;
            ta.focus(); ta.select();
            if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(() => P.toast('코드를 복사했습니다', 'ok'));
          }
        }
      ]
    });
  }

  function openSetup() {
    const steps = '<ul style="margin:8px 0 0 16px;padding:0;font-size:11.5px;line-height:1.8;color:var(--sub)">'
      + '<li><b>1.</b> 구글 드라이브에서 새 스프레드시트를 만들고 이름을 <b>학원관리 플로우 동기화</b>로 정합니다.</li>'
      + '<li><b>2.</b> 그 시트에서 <b>확장 프로그램 → Apps Script</b> 를 열고 <b>Code.gs 전문</b>을 붙여 넣고 저장합니다.</li>'
      + '<li><b>3.</b> 함수 목록에서 <b>setup</b> 을 한 번 실행하고 권한을 승인합니다. 실행 로그에 <b>동기화 암호</b>가 나옵니다.</li>'
      + '<li><b>4.</b> <b>배포 → 새 배포 → 웹 앱</b>, 실행은 <b>나</b>, 액세스는 <b>모든 사용자</b>로 배포하고 나온 <b>/exec 주소</b>를 복사합니다.</li>'
      + '<li><b>5.</b> 아래에 웹앱 주소와 위에서 나온 <b>동기화 암호</b>를 넣고 저장합니다. (폰·PC에 같은 암호)</li>'
      + '</ul>';
    P.openModal({
      title: '☁️ 동기화 설정',
      body: '<label class="field"><span>웹앱 주소 (/exec)</span>'
        + '<input id="syncUrl" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + P.esc(cfg.url) + '"></label>'
        + '<label class="field" style="margin-top:9px"><span>동기화 암호</span>'
        + '<input id="syncKey" type="text" autocomplete="off" placeholder="폰과 PC에 똑같이 넣을 암호" value="' + P.esc(cfg.key) + '"></label>'
        + '<label class="chkline" style="margin-top:10px"><input type="checkbox" id="syncAuto"' + (cfg.auto ? ' checked' : '') + '> 자동 동기화 (앱을 열 때·60초마다, 조용히)</label>'
        + '<div class="form-grid" style="margin-top:6px">'
        + '<label class="field"><span>올릴 때</span><select id="syncModeUp">'
        + '<option value="merge"' + (cfg.modeUp === 'merge' ? ' selected' : '') + '>합치기 (권장)</option>'
        + '<option value="overwrite"' + (cfg.modeUp === 'overwrite' ? ' selected' : '') + '>이 기기 것으로 덮어쓰기</option></select></label>'
        + '<label class="field"><span>내려받을 때</span><select id="syncModeDown">'
        + '<option value="merge"' + (cfg.modeDown === 'merge' ? ' selected' : '') + '>합치기 (권장)</option>'
        + '<option value="overwrite"' + (cfg.modeDown === 'overwrite' ? ' selected' : '') + '>시트 것으로 덮어쓰기</option></select></label>'
        + '</div>'
        + '<div class="tiny" style="margin-top:9px;line-height:1.7">자료는 <b>AES-GCM</b> 으로 암호화되어 시트에는 <b>enc1:…</b> 암호문만 남습니다. 암호를 잊으면 풀 수 없으니 꼭 기억해 두세요.</div>'
        + '<button class="btn sm line" type="button" data-act="sync.code" style="margin-top:9px">📄 Code.gs 전문 보기·복사</button>'
        + '<div class="tiny">' + steps + '</div>',
      actions: [
        { label: '닫기', cls: 'ghost' },
        { label: '연결 시험', cls: 'line', run: () => testConnection() },
        { label: '저장', cls: 'primary', run: () => saveSetup() }
      ]
    });
  }

  function testConnection() {
    const url = (P.$('#syncUrl') || {}).value;
    const key = (P.$('#syncKey') || {}).value;
    if (!url || !key) { P.toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    if (!okUrl(url.trim())) { P.toast('/exec 로 끝나는 https 주소를 넣어 주세요', 'err'); return; }
    P.toast('연결을 확인하는 중…');
    fetchJson(url.trim(), { action: 'get', key: key.trim() }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '서버 응답 오류');
      P.toast(res.data ? '연결됨 · 시트에 자료가 있습니다 (판 ' + (res.rev || 0) + ')' : '연결됨 · 시트가 비어 있습니다', 'ok');
    }).catch(e => P.toast('연결하지 못했습니다: ' + (e.message || e), 'err'));
  }

  function saveSetup() {
    const url = (P.$('#syncUrl') || {}).value.trim();
    const key = (P.$('#syncKey') || {}).value.trim();
    if (!url || !key) { P.toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    if (!okUrl(url)) { P.toast('/exec 로 끝나는 https 주소를 넣어 주세요', 'err'); return; }
    cfg.url = url; cfg.key = key;
    cfg.auto = !!P.$('#syncAuto').checked;
    cfg.modeUp = P.$('#syncModeUp').value === 'overwrite' ? 'overwrite' : 'merge';
    cfg.modeDown = P.$('#syncModeDown').value === 'overwrite' ? 'overwrite' : 'merge';
    keyCache = null; keyCacheFor = '';
    saveCfg(); startTimer(); setStatus('idle');
    P.closeModal();
    P.toast('동기화 설정을 저장했습니다', 'ok');
  }

  /* ─────────── 이벤트 연결 ─────────── */
  P.acts['sync.setup'] = () => openSetup();
  P.acts['sync.code'] = () => openCode();
  P.acts['sync.push'] = () => push(cfg.modeUp || 'merge');
  P.acts['sync.pull'] = () => pull(cfg.modeDown || 'merge');

  const chip = P.$('#btnSyncChip');
  if (chip) chip.addEventListener('click', () => openSetup());

  document.addEventListener('plow:rendered', () => setStatus(status === 'idle' && configured() ? 'ok' : status));

  function init() {
    setStatus(configured() ? 'ok' : 'idle');
    startTimer();
    if (cfg.auto && configured()) setTimeout(autoTick, 1400);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && cfg.auto && configured()) autoTick();
    });
    window.addEventListener('online', () => { if (cfg.auto && configured()) autoTick(); });
  }

  function onLocalSave() {
    if (cfg.auto && configured() && !busy) {
      clearTimeout(onLocalSave._t);
      onLocalSave._t = setTimeout(() => { if (dirty()) autoTick(); }, 2500);
    }
  }

  window.PlowSync = {
    init, setStatus, openSetup, openCode, push, pull, autoTick,
    encrypt, decrypt, mergeState, snapshot,
    get cfg() { return cfg; },
    onLocalSave
  };

  init();
})();
