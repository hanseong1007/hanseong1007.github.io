/* ============================================================
   내 주식 관리 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 종목·수량·금액이 평문으로 남지 않는다
   · 동기화 암호는 기기 밖으로 나가지 않는다(시트에는 암호문만)
   · 자동 동기화는 조용히 (화면에 토스트·알림을 띄우지 않는다)
   ============================================================ */
(function (global) {
  'use strict';
  var M = global.MS, D = M.Data, LS = M.LS;

  /* 처음부터 채워 두는 동기화 주소 — 사용자는 암호만 정하면 된다 */
  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbzwsVJBxssG9KDNlgpZOV0mKHmaW24wUe1yubclL7uHmGl2HR8y7PhXanwQe4WCRBeT5w/exec';

  function info() {
    var o = M.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true };
    if (!o.url) o.url = DEFAULT_URL;
    return o;
  }
  function saveInfo(o) { M.writeJSON(LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  async function derive(pw, url) {
    var salt = await M.sha256(M.enc.encode('my-stock|' + normUrl(url)));
    return await M.pbkdf2(String(pw), salt, 150000);
  }

  /* 처음 연결할 때 쓸 암호 만들어 주기 — 외우기 쉬운 네 글자 말 + 숫자 4자리 */
  function suggestPassword() {
    var words = ['주식', '거북이', '느티나무', '한강', '보리', '솔잎', '대나무', '참새', '단풍', '구름'];
    var w = words[Math.floor(Math.random() * words.length)];
    var d = String(1000 + Math.floor(Math.random() * 9000));
    return w + d;
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping' });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0), at: Date.now(), key: M.toB64(raw), auto: cur.auto !== false });
    return true;
  }

  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    return JSON.stringify({
      stocks: state.stocks, watch: state.watch, trades: state.trades,
      principles: state.principles, reviews: state.reviews,
      tomb: state.tomb, updatedAt: state.updatedAt || Date.now()
    });
  }

  function applyPayload(json) {
    var j = JSON.parse(json);
    var local = M.Store.state;
    var next = M.normalizeState({
      v: 1, stocks: j.stocks, watch: j.watch, trades: j.trades,
      principles: j.principles, reviews: j.reviews, tomb: j.tomb, updatedAt: j.updatedAt,
      settings: local.settings            /* 화면 설정은 기기마다 */
    });
    ['stocks', 'watch', 'trades', 'principles', 'reviews', 'tomb', 'updatedAt'].forEach(function (k) { local[k] = next[k]; });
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
    var r = await post(url, { action: 'get', doc: 'stock' });
    if (!r.ok) throw new Error(r.error === 'no_doc' ? '서버에 아직 자료가 없습니다' : ('서버 오류: ' + (r.error || '알 수 없음')));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await M.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호로 열지 못했습니다. 다른 기기에서 쓴 암호와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: M.normalizeState(JSON.parse(json)) };
  }

  var busy = null;
  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await M.aesKey(M.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var st = M.Store.state;
      var hasLocal = st.stocks.length + st.watch.length + st.trades.length + st.reviews.length > 0;
      if (remote.empty && !hasLocal) {
        /* 시트도 비어 있고 이 기기도 비었으면 굳이 빈 자료를 올리지 않는다 */
        var cur0 = info(); cur0.rev = remote.rev; cur0.at = Date.now(); saveInfo(cur0);
        return { rev: remote.rev, stocks: 0, at: cur0.at, skipped: true };
      }
      var merged = remote.empty ? M.Store.state : D.mergeStates(M.Store.state, remote.state);
      var ivct = await M.aesEnc(key, payload(merged));
      var res = await post(inf.url, {
        action: 'put', doc: 'stock', baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: merged.stocks.length, at: Date.now(), by: 'my-stock'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : D.mergeStates(merged, again.state);
        ivct = await M.aesEnc(key, payload(merged));
        res = await post(inf.url, { action: 'put', doc: 'stock', baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.stocks.length, at: Date.now(), by: 'my-stock' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      M._fromSync = true;
      try {
        applyPayload(JSON.stringify(merged));
        await M.Store.saveNow();
      } finally { M._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, stocks: merged.stocks.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  /* 자료가 바뀌면 조용히 한 번 더 — 화면에는 작은 상태 점만 */
  var autoTimer = null;
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    if (M._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      setDot('wait');
      syncNow().then(function (r) {
        setDot('ok', r.at);
        if (global.MS.UI && MS.UI.onSynced) { try { MS.UI.onSynced(); } catch (e) {} }
      }).catch(function () { setDot('off'); });
    }, 20000);
  }

  function setDot(state, at) {
    var el = document.getElementById('syncDot');
    if (!el) return;
    el.className = 'sync-dot ' + (state || '');
    el.title = state === 'ok' ? ('구글 시트에 저장됨 ' + new Date(at || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
      : state === 'wait' ? '동기화 중…' : state === 'off' ? '동기화 못 함(인터넷 확인)' : '동기화 연결됨';
  }

  async function loadScript() {
    var res = await fetch('apps-script/my-stock-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  global.MS.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, loadScript: loadScript, pullRaw: pullRaw, derive: derive,
    payload: payload, applyPayload: applyPayload, suggestPassword: suggestPassword, setDot: setDot
  };
})(window);
