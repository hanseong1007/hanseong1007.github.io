/* ============================================================
   💬 AI 단톡방 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 방·대화·API 키가 평문으로 남지 않는다
   · 동기화 암호는 기기 밖으로 나가지 않는다(시트에는 암호문만)
   · 자동 동기화는 조용히 (화면에 토스트·알림을 띄우지 않고 작은 상태 점만)
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AT;

  /* 처음부터 채워 두는 동기화 주소 — 사용자는 암호만 정하면 된다 */
  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbzIo_6w2iXUXlJgiPdk04r4eG19koeCVBlPKPUU3oNThbi1fxULPedY6pwrlz-VB-E-/exec';
  var DOC = 'aitalk';

  function info() {
    var o = A.readJSON(A.LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true };
    if (!o.url && DEFAULT_URL && DEFAULT_URL.indexOf('%%') !== 0) o.url = DEFAULT_URL;
    return o;
  }
  function saveInfo(o) { A.writeJSON(A.LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  async function derive(pw, url) {
    var salt = await A.sha256(A.enc.encode('ai-talk|' + normUrl(url)));
    return await A.pbkdf2(String(pw), salt, 150000);
  }

  /* 처음 연결할 때 쓸 암호 만들어 주기 — 외우기 쉬운 말 + 숫자 4자리 */
  function suggestPassword() {
    var words = ['단톡방', '수다방', '회의방', '아이디어', '토론방', '기도방', '글방', '우리방'];
    var w = words[Math.floor(Math.random() * words.length)];
    var d = String(1000 + Math.floor(Math.random() * 9000));
    return w + d;
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping', doc: DOC });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0), at: Date.now(), key: A.toB64(raw), auto: cur.auto !== false });
    return true;
  }

  function disconnect() {
    var cur = info();
    saveInfo({ url: DEFAULT_URL && DEFAULT_URL.indexOf('%%') !== 0 ? DEFAULT_URL : '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    return JSON.stringify({
      ais: state.ais, rooms: state.rooms, usage: state.usage, settings: state.settings,
      tomb: state.tomb, seeded: state.seeded, updatedAt: state.updatedAt || Date.now()
    });
  }

  function applyPayload(json) {
    var j = JSON.parse(json);
    var local = A.Store.state;
    var merged = A.mergeStates(local, A.normalizeState({
      v: 1, ais: j.ais, rooms: j.rooms, usage: j.usage, settings: j.settings, tomb: j.tomb, seeded: j.seeded, updatedAt: j.updatedAt
    }));
    local.ais = merged.ais; local.rooms = merged.rooms; local.usage = merged.usage;
    local.settings = merged.settings; local.tomb = merged.tomb; local.seeded = merged.seeded; local.updatedAt = merged.updatedAt;
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST', cache: 'no-store', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) throw new Error('동기화 서버 응답 ' + r.status);
        try { return JSON.parse(t); } catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다. 배포 주소를 확인해 주세요.'); }
      });
    }, function () { throw new Error('동기화 서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.'); });
  }

  async function pullRaw(url, key) {
    var r = await post(url, { action: 'get', doc: DOC });
    if (!r.ok) throw new Error('서버 오류: ' + (r.error || '알 수 없음'));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await A.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호로 열지 못했습니다. 다른 기기에서 쓴 암호와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: A.normalizeState(JSON.parse(json)) };
  }

  var busy = null;
  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await A.aesKey(A.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var stt = A.Store.state;
      var merged = remote.empty ? stt : A.mergeStates(stt, remote.state);
      /* 올릴 것이 하나도 없으면 빈 시트를 건드리지 않는다 */
      var hasAny = merged.rooms.length > 0 || remote.empty === false;
      if (!hasAny) {
        var c0 = info(); c0.rev = remote.rev; c0.at = Date.now(); saveInfo(c0);
        return { rev: remote.rev, rooms: 0, at: c0.at, skipped: true };
      }
      var ivct = await A.aesEnc(key, payload(merged));
      var res = await post(inf.url, {
        action: 'put', doc: DOC, baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: merged.rooms.length, at: Date.now(), by: 'ai-talk'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : A.mergeStates(merged, again.state);
        ivct = await A.aesEnc(key, payload(merged));
        res = await post(inf.url, { action: 'put', doc: DOC, baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.rooms.length, at: Date.now(), by: 'ai-talk' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      A._fromSync = true;
      try {
        A._applyMerged(merged);
        await A.Store.saveNow();
      } finally { A._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, rooms: merged.rooms.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  /* 자료가 바뀌면 조용히 한 번 더 — 화면에는 작은 상태 점만 */
  var autoTimer = null;
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    if (A._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      setDot('wait');
      syncNow().then(function (r) {
        setDot('ok', r.at);
        if (global.AT.UI && AT.UI.onSynced) { try { AT.UI.onSynced(); } catch (e) {} }
      }).catch(function () { setDot('off'); });
    }, 15000);
  }

  function setDot(state, at) {
    var el = document.getElementById('syncDot');
    if (!el) return;
    el.className = 'sync-dot ' + (state || '');
    el.title = state === 'ok' ? ('구글 시트에 저장됨 ' + new Date(at || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
      : state === 'wait' ? '동기화 중…' : state === 'off' ? '동기화 못 함(인터넷 확인)' : '동기화 연결 전';
  }

  async function loadScript() {
    var res = await fetch('apps-script/ai-talk-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  global.AT.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, loadScript: loadScript, pullRaw: pullRaw, derive: derive,
    payload: payload, applyPayload: applyPayload, suggestPassword: suggestPassword, setDot: setDot,
    defaultUrl: function () { return (DEFAULT_URL && DEFAULT_URL.indexOf('%%') !== 0) ? DEFAULT_URL : ''; }
  };
})(window);
