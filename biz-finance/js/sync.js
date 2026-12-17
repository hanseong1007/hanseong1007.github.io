/* ============================================================
   그랜터 비즈 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 백업·양방향 동기화
   · 서버에는 {iv, ct} 만 올라간다 — 거래처·금액·계정과목이 평문으로 남지 않는다
   · 암호키는 기기 안에만 있고 서버·시트에 없다
   ============================================================ */
(function (global) {
  'use strict';
  var BF = global.BF, D = BF.Data;
  var LS = BF.LS;

  /* 이미 배포해 둔 그랜터 비즈 동기화 웹앱 — 사용자는 암호만 정하면 된다 */
  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbw84ejbzal0kIny9LtbooSo5LDXL8NT138LTgkXYcsdYn7IW8CCk5ZXXuqGX9ZgXTA5ug/exec';

  function info() {
    var o = BF.readJSON(LS.sync, null) || { url: '', rev: 0, at: 0, key: '', auto: true };
    if (!o.url) o.url = DEFAULT_URL;   /* 주소는 미리 채워 두고, 사용자는 암호만 정한다 */
    return o;
  }
  function saveInfo(o) { BF.writeJSON(LS.sync, o); }
  function isOn() { var i = info(); return !!(i.url && i.key); }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('구글 Apps Script 웹앱 주소(https://script.google.com/…)를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  /* 주소마다 같은 열쇠가 나오도록 소금을 주소에서 만든다 */
  async function derive(pw, url) {
    var salt = await BF.sha256(BF.enc.encode('biz-finance|' + normUrl(url)));
    return await BF.pbkdf2(String(pw), salt, 150000);
  }

  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (pw.length < 6) throw new Error('동기화 암호키는 6자 이상으로 정해 주세요.');
    var raw = await derive(pw, url);
    var r = await post(url, { action: 'ping' });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했습니다. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({ url: url, rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0), at: Date.now(), key: BF.toB64(raw), auto: cur.auto !== false });
    return true;
  }

  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
  }

  function payload(state) {
    return JSON.stringify({
      tx: state.tx, rules: state.rules, fixed: state.fixed,
      company: state.company, accounts: state.accounts,
      tomb: state.tomb, updatedAt: state.updatedAt || Date.now()
    });
  }

  function applyPayload(json) {
    var j = JSON.parse(json);
    var local = BF.Store.state;
    var next = BF.normalizeState({
      v: 1, tx: j.tx, rules: j.rules, fixed: j.fixed,
      company: j.company, accounts: j.accounts,
      tomb: j.tomb, updatedAt: j.updatedAt,
      settings: local.settings            /* AI 키는 기기 안에만 둔다 */
    });
    ['tx', 'rules', 'fixed', 'company', 'accounts', 'tomb', 'settings', 'updatedAt'].forEach(function (k) { local[k] = next[k]; });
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

  async function pullRaw(url, key, doc) {
    var r = await post(url, { action: 'get', doc: doc || 'bizfin' });
    if (!r.ok) throw new Error(r.error === 'no_doc' ? '서버에 아직 자료가 없습니다' : ('서버 오류: ' + (r.error || '알 수 없음')));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0 };
    var json;
    try { json = await BF.aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호키로 열지 못했습니다. 다른 기기에서 쓴 암호키와 같은지 확인해 주세요.'); }
    return { empty: false, rev: Number(r.rev) || 0, state: BF.normalizeState(JSON.parse(json)) };
  }

  var busy = null;
  async function syncNow(reason) {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await BF.aesKey(BF.fromB64(inf.key));
    busy = (async function () {
      var remote = await pullRaw(inf.url, key);
      var merged = remote.empty ? BF.Store.state : D.mergeStates(BF.Store.state, remote.state);
      var ivct = await BF.aesEnc(key, payload(merged));
      var n = merged.tx.length;
      var res = await post(inf.url, {
        action: 'put', doc: 'bizfin', baseRev: remote.rev,
        iv: ivct.iv, ct: ivct.ct, n: n, at: Date.now(), by: 'biz-finance'
      });
      if (!res.ok && res.error === 'conflict') {
        /* 그사이 다른 기기가 올렸다 → 한 번 더 받아 합친다 */
        var again = await pullRaw(inf.url, key);
        merged = again.empty ? merged : D.mergeStates(merged, again.state);
        ivct = await BF.aesEnc(key, payload(merged));
        res = await post(inf.url, { action: 'put', doc: 'bizfin', baseRev: again.rev, iv: ivct.iv, ct: ivct.ct, n: merged.tx.length, at: Date.now(), by: 'biz-finance' });
        if (!res.ok) throw new Error('동기화가 겹쳤습니다. 잠시 뒤 다시 해 주세요.');
      } else if (!res.ok) {
        throw new Error('저장하지 못했습니다: ' + (res.error || '알 수 없음'));
      }
      BF._fromSync = true;
      try {
        applyPayload(JSON.stringify(merged));
        await BF.Store.saveNow();
      } finally { BF._fromSync = false; }
      var now = info();
      now.rev = Number(res.rev) || 0; now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, count: merged.tx.length, at: now.at };
    })();
    try { return await busy; } finally { busy = null; }
  }

  /* 자료가 바뀌면 조용히 한 번 더 (자동 동기화) */
  var autoTimer = null;
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key || inf.auto === false) return;
    if (BF._fromSync) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      syncNow('auto').then(function (r) {
        if (global.BF.UI && BF.UI.syncBadge) BF.UI.syncBadge('☁️ ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' 동기화');
        var modalOpen = document.querySelector('#modalRoot .backdrop');
        if (global.BF.UI && !modalOpen) { try { BF.UI.renderAll(); } catch (e) {} }
      }).catch(function () { if (global.BF.UI && BF.UI.syncBadge) BF.UI.syncBadge('☁️ 동기화 대기'); });
    }, 25000);
  }

  async function loadScript() {
    /* 서비스워커가 옛 코드를 돌려주지 않도록 주소에 시각을 붙인다 */
    var res = await fetch('apps-script/biz-finance-sync.gs?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했습니다');
    return await res.text();
  }

  /* 앱을 열면 조용히 한 번 받아와 합친다 (화면에 알리지 않는다) */
  function resume() {
    var inf = info();
    if (!inf.url || !inf.key) return Promise.resolve(null);
    return syncNow('open').catch(function () { return null; });
  }

  global.BF.Sync = {
    info: info, isOn: isOn, connect: connect, disconnect: disconnect, syncNow: syncNow,
    schedule: schedule, loadScript: loadScript, resume: resume, defaultUrl: function () { return DEFAULT_URL; },
    pullRaw: pullRaw, derive: derive, payload: payload, applyPayload: applyPayload
  };
})(window);
