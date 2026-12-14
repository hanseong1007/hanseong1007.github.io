/* ============================================================
   나만의 네컷 — sync.js
   구글 시트(Apps Script 웹앱)와 암호문만 주고받는 설정·프리셋 동기화
   · 서버(시트)에는 {iv, ct} 암호문만 올라간다 — 문구·프리셋·색이 평문으로 남지 않는다
   · 암호키는 이 기기 안에만 있고 서버에 없다
   · 사진은 동기화하지 않는다 (용량이 크고, 기기 밖으로 내보내지 않는 것이 기본)
   ============================================================ */
(function (global) {
  'use strict';

  var DOC = 'my-4cut';
  var LS = 'm4c.sync.v1';
  var MIN_LEN = 6;

  var hooks = null;      /* { getState, applyState, onStatus } */
  var auto = true;
  var busy = null;
  var autoTimer = null;

  /* ────────── 저장 ────────── */
  function info() {
    try {
      var o = JSON.parse(localStorage.getItem(LS) || 'null');
      if (o && typeof o === 'object') return o;
    } catch (e) {}
    return { url: '', rev: 0, at: 0, key: '', auto: true };
  }
  function saveInfo(o) {
    try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) {}
  }
  function isOn() { var i = info(); return !!(i.url && i.key); }
  function setAuto(v) {
    auto = !!v;
    var i = info(); i.auto = auto; saveInfo(i);
    if (auto) schedule();
  }
  function status(txt) { if (hooks && hooks.onStatus) { try { hooks.onStatus(txt); } catch (e) {} } }

  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) throw new Error('구글 Apps Script 웹앱 주소를 넣어 주세요.');
    if (!/^https:\/\/script\.google\.com\//.test(u)) throw new Error('https://script.google.com/… 로 시작하는 배포 주소를 넣어 주세요.');
    return u.replace(/\/+$/, '');
  }

  /* ────────── 암호 ────────── */
  var enc = new TextEncoder();
  function b64(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  }
  async function deriveRaw(pw, url) {
    var salt = await sha256(enc.encode(DOC + '|' + url));
    var base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 150000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function importKey(raw) {
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  async function aesEnc(key, text) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(text));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function aesDec(key, ivB64, ctB64) {
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(ivB64) }, key, unb64(ctB64));
    return new TextDecoder().decode(pt);
  }

  /* ────────── 서버 ────────── */
  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) throw new Error('동기화 서버 응답 ' + r.status);
        try { return JSON.parse(t); }
        catch (e) { throw new Error('동기화 서버 응답을 읽지 못했어요. 배포 주소를 확인해 주세요.'); }
      });
    }, function () {
      throw new Error('동기화 서버에 연결하지 못했어요. 인터넷과 배포 주소를 확인해 주세요.');
    });
  }

  /* ────────── 상태 합치기 ────────── */
  function newerTs(a, b) { return (Number(a) || 0) >= (Number(b) || 0); }
  function mergeState(local, remote) {
    var a = local || {}, b = remote || {};
    var out = {};
    out.settings = newerTs(a.settings && a.settings.updatedAt, b.settings && b.settings.updatedAt)
      ? (a.settings || b.settings) : (b.settings || a.settings);
    var map = {}, order = [];
    (a.presets || []).concat(b.presets || []).forEach(function (p) {
      if (!p || !p.id) return;
      var cur = map[p.id];
      if (!cur) { map[p.id] = p; order.push(p.id); }
      else if ((Number(p.at) || 0) > (Number(cur.at) || 0)) map[p.id] = p;
    });
    /* 다른 기기에서 같은 이름으로 저장한 것은 최신 것만 */
    var byName = {};
    order.forEach(function (id) {
      var p = map[id], cur = byName[p.name];
      if (!cur || (Number(p.at) || 0) > (Number(cur.at) || 0)) byName[p.name] = p;
    });
    out.presets = Object.keys(byName).map(function (k) { return byName[k]; });
    return out;
  }

  function payloadText(st) { return JSON.stringify({ settings: st.settings || {}, presets: st.presets || [] }); }

  /* ────────── 연결 ────────── */
  async function connect(url, pw) {
    url = normUrl(url);
    pw = String(pw || '').trim();
    if (!pw) throw new Error('동기화 암호키를 넣어 주세요.');
    if (pw.length < MIN_LEN) throw new Error('동기화 암호키는 ' + MIN_LEN + '자 이상으로 정해 주세요.');
    var raw = await deriveRaw(pw, url);
    var r = await post(url, { action: 'ping', doc: DOC });
    if (!r || !r.ok) throw new Error('서버에 연결하지 못했어요. 배포와 액세스 권한(모든 사용자)을 확인해 주세요.');
    var cur = info();
    saveInfo({
      url: url,
      rev: r.rev != null ? Number(r.rev) || 0 : (cur.url === url ? Number(cur.rev) || 0 : 0),
      at: Date.now(),
      key: b64(raw),
      auto: cur.auto !== false && auto !== false
    });
    status('연결됨');
    return true;
  }
  function disconnect() {
    var cur = info();
    saveInfo({ url: '', rev: 0, at: 0, key: '', auto: cur.auto !== false });
    status('연결을 끊었어요');
  }

  async function getRemote(url, key) {
    var r = await post(url, { action: 'get', doc: DOC });
    if (!r.ok) throw new Error('서버 오류: ' + (r.error || '알 수 없음'));
    if (!r.ct || !r.iv) return { empty: true, rev: Number(r.rev) || 0, state: null };
    var json;
    try { json = await aesDec(key, r.iv, r.ct); }
    catch (e) { throw new Error('시트의 자료를 이 암호키로 열지 못했어요. 다른 기기에서 쓴 암호키와 같은지 확인해 주세요.'); }
    var st = null;
    try { st = JSON.parse(json); } catch (e) { st = null; }
    return { empty: false, rev: Number(r.rev) || 0, state: st, raw: json };
  }

  async function syncNow() {
    if (busy) return busy;
    var inf = info();
    if (!inf.url || !inf.key) throw new Error('먼저 구글 시트 동기화를 연결해 주세요.');
    var key = await importKey(unb64(inf.key));
    var url = inf.url;

    busy = (async function () {
      var remote = await getRemote(url, key);
      var local = hooks && hooks.getState ? hooks.getState() : { settings: {}, presets: [] };
      var merged = remote.state ? mergeState(local, remote.state) : local;
      var text = payloadText(merged);
      var rev = remote.rev;

      if (!remote.empty && remote.raw === text) {
        /* 이미 같은 내용 — 올리지 않고 내려받기만 */
        apply(merged);
        var same = info(); same.at = Date.now(); saveInfo(same);
        return { rev: rev, at: Date.now(), pushed: false };
      }

      var ivct = await aesEnc(key, text);
      var res = await post(url, {
        action: 'put', doc: DOC, baseRev: rev,
        iv: ivct.iv, ct: ivct.ct, n: (merged.presets || []).length, at: Date.now(), by: 'my-4cut'
      });
      if (!res.ok && res.error === 'conflict') {
        var again = await getRemote(url, key);
        var merged2 = again.state ? mergeState(merged, again.state) : merged;
        var text2 = payloadText(merged2);
        ivct = await aesEnc(key, text2);
        res = await post(url, {
          action: 'put', doc: DOC, baseRev: again.rev,
          iv: ivct.iv, ct: ivct.ct, n: (merged2.presets || []).length, at: Date.now(), by: 'my-4cut'
        });
        if (!res.ok) throw new Error('동기화가 겹쳤어요. 잠시 뒤 다시 해 주세요.');
        merged = merged2;
      } else if (!res.ok) {
        throw new Error('저장하지 못했어요: ' + (res.error || '알 수 없음'));
      }
      apply(merged);
      var now = info();
      now.rev = Number(res.rev) || 0;
      now.at = Date.now();
      saveInfo(now);
      return { rev: now.rev, at: now.at, pushed: true };
    })();

    try { return await busy; } finally { busy = null; }
  }

  function apply(merged) {
    if (!hooks || !hooks.applyState) return;
    try { hooks.applyState(merged); } catch (e) {}
  }

  /* 자료가 바뀌면 조용히 한 번 더 (25초 뒤) */
  function schedule() {
    var inf = info();
    if (!inf.url || !inf.key) return;
    if (inf.auto === false || auto === false) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      syncNow().then(function () { status('☁️ 동기화됨 ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })); })
        .catch(function (e) { status('☁️ 동기화 대기 — ' + ((e && e.message) || '연결 확인')); });
    }, 25000);
  }

  async function loadScript() {
    var res = await fetch('apps-script/my-4cut-sync.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error('동기화 코드를 불러오지 못했어요');
    return await res.text();
  }

  function configure(h) {
    hooks = h || null;
    var inf = info();
    auto = inf.auto !== false;
  }

  global.M4CSync = {
    configure: configure, info: info, isOn: isOn, connect: connect, disconnect: disconnect,
    syncNow: syncNow, schedule: schedule, setAuto: setAuto, loadScript: loadScript,
    mergeState: mergeState
  };
})(window);
