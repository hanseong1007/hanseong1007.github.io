/* ============================================================
   리드북(LeadBook) — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 곡 제목·음표·코드가 평문으로 남지 않는다
   · 동기화 암호는 기기 밖으로 나가지 않는다(시트에는 암호문만)
   · 자동 동기화는 조용히 (토스트·알림 없이 작은 상태 점만)
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, LS = LB.LS, M = LB.Model;

  /* 처음부터 채워 두는 동기화 주소 — 사용자는 암호만 정하면 된다 */
  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbx4yRr5ruZ4rRhGhG57VB6o6_FYm60H9Ovvts7PLh6-8NB_k9dBeWHBSUUDx1Zi58kf6w/exec';

  function info() {
    var o = LB.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true };
    if (!o.url) o.url = DEFAULT_URL;
    return o;
  }
  function saveInfo(o) { LB.writeJSON(LS.sync, o); }
  function isPlaceholder(u) { return !u || /PLACEHOLDER/i.test(String(u)); }
  function isOn() { var i = info(); return !!(i.url && i.key && !isPlaceholder(i.url)); }
  function isConnected() { return isOn(); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }
  async function derive(pw, url) {
    var salt = await LB.sha256(LB.enc.encode('leadbook|' + normUrl(url)));
    return await LB.pbkdf2(String(pw), salt, 150000);
  }
  function suggestPassword() {
    var words = ['리드북', '찬양', '건반', '은혜', '소리', '악보', '멜로디', '화음', '새노래', '기도'];
    var w = words[Math.floor(Math.random() * words.length)];
    return w + String(1000 + Math.floor(Math.random() * 9000));
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping', doc: 'leadbook' });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: Number(r.rev) || 0, at: Date.now(), key: LB.toB64(raw), auto: cur.auto !== false });
    return true;
  }
  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    return JSON.stringify({ songs: state.songs || [], tomb: state.tomb || {}, updatedAt: state.updatedAt || Date.now() });
  }
  function applyPayload(json) {
    var j = JSON.parse(json);
    var st = LB.Store.state;
    var merged = M.mergePayloads({ songs: st.songs || [], tomb: st.tomb || {} }, { songs: j.songs || [], tomb: j.tomb || {} });
    st.songs = merged.songs; st.tomb = merged.tomb;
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
    var r = await post(url, { action: 'get', doc: 'leadbook' });
    if (!r.ok) throw new Error('서버 오류: ' + (r.error || '알 수 없음'));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await LB.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호로 열지 못했습니다. 다른 기기에서 쓴 암호와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, payload: JSON.parse(json) };
  }

  var busy = null;
  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await LB.aesKey(LB.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var st = LB.Store.state;
      var hasLocal = (st.songs || []).length > 0;
      if (remote.empty && !hasLocal) {
        var cur0 = info(); cur0.rev = remote.rev; cur0.at = Date.now(); saveInfo(cur0);
        return { rev: remote.rev, songs: 0, at: cur0.at, skipped: true };
      }
      var merged = remote.empty ? { songs: st.songs || [], tomb: st.tomb || {} }
        : M.mergePayloads({ songs: st.songs || [], tomb: st.tomb || {} }, remote.payload);
      var ivct = await LB.aesEnc(key, JSON.stringify(Object.assign({ updatedAt: Date.now() }, merged)));
      var res = await post(inf.url, {
        action: 'put', doc: 'leadbook', baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: merged.songs.length, at: Date.now(), by: 'leadbook'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : M.mergePayloads(merged, again.payload);
        ivct = await LB.aesEnc(key, JSON.stringify(Object.assign({ updatedAt: Date.now() }, merged)));
        res = await post(inf.url, { action: 'put', doc: 'leadbook', baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.songs.length, at: Date.now(), by: 'leadbook' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      LB._fromSync = true;
      try {
        st.songs = merged.songs; st.tomb = merged.tomb;
        await LB.Store.saveNow();
        if (LB.UI && LB.UI.onSynced) { try { LB.UI.onSynced(); } catch (e) {} }
      } finally { LB._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, songs: merged.songs.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  /* 자료가 바뀌면 조용히 한 번 더 — 화면에는 작은 상태 점만 */
  var autoTimer = null;
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false || isPlaceholder(inf.url)) return;
    if (LB._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      setDot('wait');
      syncNow().then(function (r) { setDot('ok', r.at); }).catch(function () { setDot('off'); });
    }, 15000);
  }

  function setDot(state, at) {
    var el = document.getElementById('syncDot');
    if (!el) return;
    el.className = 'sync-dot ' + (state || '');
    el.title = state === 'ok' ? ('구글 시트에 저장됨 ' + new Date(at || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
      : state === 'wait' ? '동기화 중…' : state === 'off' ? '동기화 못 함(인터넷 확인)' : (isConnected() ? '동기화 연결됨' : '동기화 안 함');
  }

  LB.Sync = {
    info: info, isOn: isOn, isConnected: isConnected, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, pullRaw: pullRaw, derive: derive, suggestPassword: suggestPassword, setDot: setDot,
    DEFAULT_URL: DEFAULT_URL, payload: payload, applyPayload: applyPayload
  };
})(window);
