/* ============================================================
   병원 통합그룹웨어 — sync.js
   여러 사람·여러 기기가 같은 자료를 쓰도록 구글 시트(Apps Script)와 주고받는다.
   · 서버에는 AES-256-GCM 으로 잠근 {iv, ct} 만 올라간다 (직원 이름·급여·민원 평문 없음)
   · 열쇠는 앱을 쓰는 기기 안에만 있고, 시트에는 없다
   · rev 기반 충돌 처리 + 기기별 합치기(삭제는 tombstone)
   · 자동 동기화는 조용히(알림 없이) 20초 디바운스
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, LS = HH.LS;
  var DOC = 'hospital';
  var DEBOUNCE = 20000;

  function info() { return HH.Store.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true }; }
  function saveInfo(o) { HH.Store.writeJSON(LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  async function derive(pw, url) {
    var salt = await HH.Crypto.sha256(HH.Crypto.enc.encode('hospital-hub|' + normUrl(url)));
    return await HH.Crypto.pbkdf2(String(pw), salt, 150000);
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping' });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({
      url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0),
      at: Date.now(), key: HH.Crypto.toB64(raw), auto: cur.auto !== false
    });
    return true;
  }
  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    var copy = JSON.parse(JSON.stringify(state));
    copy.updatedAt = state.updatedAt || Date.now();
    return JSON.stringify(copy);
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

  async function pullRaw(tag) {
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await HH.Crypto.aesKey(HH.Crypto.fromB64(inf.key));
    var r = await post(inf.url, { action: 'get', doc: DOC });
    if (!r.ok) throw new Error('서버 오류: ' + (r.error || '알 수 없음'));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0, state: null };
    var json;
    try { json = await HH.Crypto.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호로 열지 못했습니다. 다른 기기에서 쓴 동기화 암호와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: HH.Data.normalize(JSON.parse(json)) };
  }

  var busy = null;
  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await HH.Crypto.aesKey(HH.Crypto.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw();
      var merged = remote.empty ? HH.Data.normalize(HH.Store.state) : HH.Data.mergeStates(HH.Store.state, remote.state);
      var ivct = await HH.Crypto.aesEnc(key, payload(merged));
      var res = await post(inf.url, {
        action: 'put', doc: DOC, baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: merged.users.length, at: Date.now(), by: 'hospital-hub'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw();
        merged = again.empty ? merged : HH.Data.mergeStates(merged, again.state);
        ivct = await HH.Crypto.aesEnc(key, payload(merged));
        res = await post(inf.url, {
          action: 'put', doc: DOC, baseRev: again.rev, iv: ivct.iv, ct: ivct.ct,
          n: merged.users.length, at: Date.now(), by: 'hospital-hub'
        });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      HH.Store.fromSync = true;
      try {
        HH.Store.state = HH.Data.normalize(merged);
        if (HH.Auth.current) {
          var me = HH.Data.user(HH.Store.state, HH.Auth.current.id);
          if (me) HH.Auth.current = me; else { HH.Auth.logout('계정이 없어져 로그아웃'); HH.UI.afterLogout('관리자에 의해 계정이 사용 중지되었습니다.'); return; }
        }
        await HH.Store.saveNow();
      } finally { HH.Store.fromSync = false; }
      var now = info(); now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, users: merged.users.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  var timer = null;
  function schedule() {
    if (HH.Store.fromSync) return;
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      syncNow().then(function () {
        if (HH.UI && HH.UI.refreshSyncHint) HH.UI.refreshSyncHint();
      }).catch(function () {
        if (HH.UI && HH.UI.refreshSyncHint) HH.UI.refreshSyncHint();
      });
    }, DEBOUNCE);
  }

  /* 앱을 열 때 한 번 — 다른 기기가 올린 자료를 받아 온다 */
  async function pullOnBoot() {
    if (!isOn()) return null;
    try { return await syncNow(); } catch (e) { return null; }
  }

  async function loadScript() {
    var res = await fetch('apps-script/hospital-hub-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  /* 이미 쓰는 병원에 이 기기를 붙인다 — 시트의 자료를 받아 이 기기의 자료로 삼는다 */
  async function join(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호를 넣어 주세요(6자 이상).');
    var r = await post(url, { action: 'get', doc: DOC });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    if (!r.ct) throw new Error('시트에 아직 병원 자료가 없습니다. 먼저 관리자 기기에서 동기화를 켜 주세요.');
    var raw = await derive(pw, url);
    var key = await HH.Crypto.aesKey(raw);
    var json;
    try { json = await HH.Crypto.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('동기화 암호가 맞지 않습니다. 관리자에게 다시 확인해 주세요.'); }
    var st = HH.Data.normalize(JSON.parse(json));
    HH.Store.state = st;
    await HH.Store.saveNow();
    saveInfo({ url: url, rev: Number(r.rev) || 0, at: Date.now(), key: HH.Crypto.toB64(raw), auto: true });
    return st;
  }

  /* 시트를 지금 기기 자료로 다시 맞춘다 — 옛 암호로 잠긴 자료는 사라진다 */
  async function resetRemote() {
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 동기화를 연결해 주세요.');
    var key = await HH.Crypto.aesKey(HH.Crypto.fromB64(inf.key));
    var ivct = await HH.Crypto.aesEnc(key, payload(HH.Data.normalize(HH.Store.state)));
    var res = await post(inf.url, {
      action: 'put', doc: DOC, baseRev: null, iv: ivct.iv, ct: ivct.ct,
      n: HH.Store.state.users.length, at: Date.now(), by: 'hospital-hub'
    });
    if (!res.ok) throw new Error('시트를 다시 맞추지 못했습니다: ' + (res.error || '알 수 없음'));
    inf.rev = Number(res.rev) || 0; inf.at = Date.now();
    saveInfo(inf);
    return inf.rev;
  }

  HH.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow, join: join,
    resetRemote: resetRemote,
    schedule: schedule, pullOnBoot: pullOnBoot, pullRaw: pullRaw, derive: derive,
    loadScript: loadScript, payload: payload, saveInfo: saveInfo
  };
})(window);
