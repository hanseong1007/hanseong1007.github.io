/* ============================================================
   제품영양성분 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 제품·영양성분이 평문으로 남지 않는다
   · 동기화 암호는 기기 밖으로 나가지 않는다(시트에는 암호문만)
   · 자동 동기화는 조용히 (토스트·알림 없음, 상단 상태 점만)
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data, LS = C.LS;

  /* 처음부터 채워 두는 동기화 주소 — 사용자는 암호만 정하면 된다 */
  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbyBB_4aKBC2Hhb1Wip0K8_13hQBZOm95J9vqUUe-I6ZGjXl9dg4z8PnDmvHRbK4PT0G/exec';
  /* 아무 것도 정하지 않았을 때 바로 연결되는 기본 암호 (설정에서 바꿀 수 있음) */
  var DEFAULT_PW = '영양성분2026';

  function info() {
    var o = C.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true, doc: 'nutrition' };
    if (!o.url) o.url = DEFAULT_URL;
    return o;
  }
  function saveInfo(o) { C.writeJSON(LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  async function derive(pw, url) {
    var salt = await C.sha256(C.enc.encode('nutrition-label|' + normUrl(url)));
    return await C.pbkdf2(String(pw), salt, 150000);
  }

  function suggestPassword() {
    var words = ['영양', '라벨', '건어물', '김', '멸치', '오징어', '바다', '푸른', '싱싱', '소금'];
    return words[Math.floor(Math.random() * words.length)] + String(1000 + Math.floor(Math.random() * 9000));
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping' });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0), at: Date.now(), key: C.toB64(raw), auto: cur.auto !== false, doc: 'nutrition' });
    return true;
  }

  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false, doc: 'nutrition' });
  }

  /** 첫 실행에서 기본 암호로 한 번 연결해 둔다(사용자가 바꾸면 그때부터는 그 암호) */
  async function ensure() {
    var inf = info();
    if (!inf.url || inf.key) return false;
    if (inf.skipAuto) return false;
    try { await connect(inf.url, DEFAULT_PW); return true; } catch (e) { return false; }
  }

  function payload(state) {
    return JSON.stringify({ products: state.products, tomb: state.tomb, updatedAt: state.updatedAt || Date.now() });
  }

  function applyPayload(json) {
    var j = JSON.parse(json);
    var local = C.Store.state;
    var merged = D.mergeStates(local, D.normalizeState(j));
    local.products = merged.products; local.tomb = merged.tomb; local.updatedAt = merged.updatedAt;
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
    var r = await post(url, { action: 'get', doc: 'nutrition' });
    if (!r.ok) throw new Error(r.error === 'no_doc' ? '서버에 아직 자료가 없습니다' : ('서버 오류: ' + (r.error || '알 수 없음')));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await C.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호로 열지 못했습니다. 다른 기기에서 쓴 암호와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: D.normalizeState(JSON.parse(json)) };
  }

  var busy = null;
  async function syncNow() {
    /* 앞선 동기화가 아직 돌고 있으면 끝날 때까지 기다린 뒤 새로 한다 —
       오래된 상태로 늦게 올라가 다른 기기의 변경을 덮어쓰지 않게 */
    if (busy) { try { await busy; } catch (e) {} }
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await C.aesKey(C.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var stt = C.Store.state;
      var hasLocal = stt.products.length > 0;
      if (remote.empty && !hasLocal) {
        var cur0 = info(); cur0.rev = remote.rev; cur0.at = Date.now(); saveInfo(cur0);
        return { rev: remote.rev, products: 0, at: cur0.at, skipped: true };
      }
      var merged = remote.empty ? stt : D.mergeStates(stt, remote.state);
      var ivct = await C.aesEnc(key, payload(merged));
      var res = await post(inf.url, {
        action: 'put', doc: 'nutrition', baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: merged.products.length, at: Date.now(), by: 'nutrition-label'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : D.mergeStates(merged, again.state);
        ivct = await C.aesEnc(key, payload(merged));
        res = await post(inf.url, { action: 'put', doc: 'nutrition', baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.products.length, at: Date.now(), by: 'nutrition-label' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      C._fromSync = true;
      try {
        applyPayload(JSON.stringify(merged));
        await C.Store.saveNow();
      } finally { C._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      if (global.NL.UI && NL.UI.onSynced) { try { NL.UI.onSynced(); } catch (e) {} }
      return { rev: now.rev, products: merged.products.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  function cancel() {
    clearTimeout(autoTimer);
  }

  /* 자료가 바뀌면 조용히 한 번 더 — 화면에는 작은 상태 점만 */
  var autoTimer = null;
  function schedule(delayMs) {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    if (C._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      setDot('wait');
      syncNow().then(function (r) {
        setDot('ok', r.at);
        if (global.NL.UI && NL.UI.onSynced) { try { NL.UI.onSynced(); } catch (e) {} }
      }).catch(function () { setDot('off'); });
    }, delayMs || 20000);
  }

  function setDot(state, at) {
    var el = document.getElementById('syncDot');
    if (!el) return;
    el.className = 'sync-dot ' + (state || '');
    el.title = state === 'ok' ? ('구글 시트에 저장됨 ' + new Date(at || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
      : state === 'wait' ? '동기화 중…' : state === 'off' ? '동기화 못 함(인터넷 확인)' : (isOn() ? '동기화 연결됨' : '동기화 꺼짐');
  }

  async function loadScript() {
    var res = await fetch('apps-script/nutrition-label-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  global.NL.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, loadScript: loadScript, pullRaw: pullRaw, derive: derive, ensure: ensure,
    payload: payload, applyPayload: applyPayload, suggestPassword: suggestPassword, setDot: setDot, cancel: cancel,
    defaultUrl: function () { return DEFAULT_URL; }, defaultPw: function () { return DEFAULT_PW; }
  };
})(window);
