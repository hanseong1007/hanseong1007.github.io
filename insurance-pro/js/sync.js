/* ============================================================
   설계사 보험 워크스페이스 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 고객 이름·병력·금액이 평문으로 남지 않는다
   · 암호키는 기기 안에만 있고 서버·시트에 없다
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP, D = IP.Data, LS = IP.LS;
  var DOC = 'insurance-pro';

  function info() { return IP.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true }; }
  function saveInfo(o) { IP.writeJSON(LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  async function derive(pw, url) {
    var salt = await IP.sha256(IP.enc.encode('insurance-pro|' + normUrl(url)));
    return await IP.pbkdf2(String(pw), salt, 150000);
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호키는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping', doc: DOC });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0), at: Date.now(), key: IP.toB64(raw), auto: cur.auto !== false });
    return true;
  }

  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    return JSON.stringify({ designer: state.designer, customers: state.customers, tomb: state.tomb, updatedAt: state.updatedAt || Date.now() });
  }

  function applyPayload(json) {
    var j = JSON.parse(json);
    var local = IP.Store.state;
    var next = D.normalizeState({ v: 1, designer: j.designer, customers: j.customers, tomb: j.tomb, updatedAt: j.updatedAt, active: local.active });
    local.designer = next.designer;
    local.customers = next.customers;
    local.tomb = next.tomb;
    local.updatedAt = next.updatedAt;
    if (!local.customers.some(function (c) { return c.id === local.active; })) local.active = local.customers[0] ? local.customers[0].id : '';
  }

  /* 고객 단위 병합: 같은 id 는 upd 가 큰 쪽, tomb 은 삭제로 */
  function mergeStates(a, b) {
    var map = {}, tomb = Object.assign({}, a.tomb || {}, b.tomb || {});
    var push = function (c) {
      if (!c || !c.id || tomb[c.id]) return;
      var cur = map[c.id];
      if (!cur || (Number(c.upd) || 0) >= (Number(cur.upd) || 0)) map[c.id] = c;
    };
    (a.customers || []).forEach(push);
    (b.customers || []).forEach(push);
    var out = D.normalizeState({
      v: 1,
      designer: (Number(b.updatedAt) || 0) > (Number(a.updatedAt) || 0) ? b.designer : a.designer,
      customers: Object.keys(map).map(function (k) { return map[k]; }),
      tomb: tomb,
      active: a.active || b.active,
      updatedAt: Math.max(Number(a.updatedAt) || 0, Number(b.updatedAt) || 0)
    });
    return out;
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
    if (!r.ok) throw new Error(r.error === 'no_doc' ? '서버에 아직 자료가 없습니다' : ('서버 오류: ' + (r.error || '알 수 없음')));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await IP.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호키로 열지 못했습니다. 다른 기기에서 쓴 암호키와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: JSON.parse(json) };
  }

  var busy = null;
  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await IP.aesKey(IP.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var merged = remote.empty ? IP.Store.state : mergeStates(IP.Store.state, remote.state);
      var ivct = await IP.aesEnc(key, payload(merged));
      var res = await post(inf.url, { action: 'put', doc: DOC, baseRev: remote.rev, iv: ivct.iv, ct: ivct.ct, n: merged.customers.length, at: Date.now(), by: 'insurance-pro' });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : mergeStates(merged, again.state);
        ivct = await IP.aesEnc(key, payload(merged));
        res = await post(inf.url, { action: 'put', doc: DOC, baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.customers.length, at: Date.now(), by: 'insurance-pro' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      IP._fromSync = true;
      try {
        applyPayload(JSON.stringify(merged));
        await IP.Store.saveNow();
      } finally { IP._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, customers: merged.customers.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  var autoTimer = null;
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    if (IP._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      syncNow().then(function () {
        if (IP.UI && IP.UI.onSynced) IP.UI.onSynced();
      }).catch(function () { if (IP.UI && IP.UI.syncBadge) IP.UI.syncBadge('☁️ 동기화 대기'); });
    }, 25000);
  }

  async function loadScript() {
    var res = await fetch('apps-script/insurance-pro-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  IP.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, loadScript: loadScript, pullRaw: pullRaw, derive: derive,
    payload: payload, applyPayload: applyPayload, mergeStates: mergeStates
  };
})(window);
