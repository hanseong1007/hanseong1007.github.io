/* ============================================================
   병원 통합그룹웨어 — auth.js
   · 첫 실행: 병원 관리자 계정 만들기(기본 비밀번호 없음)
   · 로그인: 이름 + PIN (PIN 은 PBKDF2 해시로만 저장)
   · 5회 실패 → 1분 잠금 · 30분 무동작 자동 로그아웃 · 보안 기록
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, LS = HH.LS;

  var MAX_FAIL = 5, LOCK_MS = 60000, IDLE_MS = 30 * 60 * 1000;

  function state() { return HH.Store.state; }
  function failMap() { return HH.Store.readJSON(LS.fail, {}) || {}; }
  function saveFail(o) { HH.Store.writeJSON(LS.fail, o); }

  function log(act, detail) {
    var st = state();
    if (!st) return;
    var who = HH.Auth.current;
    st.logs.unshift({
      id: U.uid('lg'), at: Date.now(), userId: who ? who.id : null,
      name: who ? who.name : (detail && detail.name ? detail.name : ''),
      act: act, detail: detail && detail.text ? detail.text : ''
    });
    if (st.logs.length > 400) st.logs.length = 400;
  }

  function isFirstRun() { return !state() || !(state().users || []).some(function (u) { return u.role === 'admin' && u.active !== false; }); }

  function saveSession() {
    var c = HH.Auth.current;
    if (!c) { HH.Store.writeJSON(LS.auth, null); return; }
    HH.Store.writeJSON(LS.auth, { userId: c.id, at: Date.now() });
  }
  function restore() {
    var s = HH.Store.readJSON(LS.auth, null);
    if (!s || !s.userId) return null;
    if (Date.now() - (s.at || 0) > IDLE_MS) return null;
    var u = HH.Data.user(state(), s.userId);
    if (!u || u.active === false) return null;
    return u;
  }

  async function createAdmin(opt) {
    var st = state() || HH.Data.emptyState({ name: opt.hospital });
    st.org.name = opt.hospital || st.org.name;
    if (opt.depts && opt.depts.length) st.org.depts = opt.depts;
    var h = await HH.Crypto.hashPin(opt.pin);
    var u = {
      id: U.uid('u'), name: opt.name, dept: (st.org.depts[0] || '원무팀'), position: opt.position || '관리자',
      role: 'admin', pin: h, tempPin: false, active: true, phone: opt.phone || '',
      hireDate: U.todayStr(), empType: '정규직', leaveDays: null, createdAt: Date.now(), updatedAt: Date.now()
    };
    st.users.push(u);
    st.settings.inviteCode = st.settings.inviteCode || ('HB-' + HH.Crypto.randomPin(4));
    HH.Store.state = st;
    HH.Auth.current = u;
    saveSession();
    log('관리자 계정 만들기', { text: opt.name + ' · ' + st.org.name });
    await HH.Store.saveNow();
    return u;
  }

  function lockedUntil(userId) {
    var f = failMap()[userId];
    return f && f.until && f.until > Date.now() ? f.until : 0;
  }
  function failCount(userId) {
    var f = failMap()[userId];
    return f ? f.n || 0 : 0;
  }

  async function login(userId, pin) {
    var st = state();
    var u = HH.Data.user(st, userId);
    if (!u) throw new Error('직원을 찾지 못했습니다.');
    if (u.active === false) throw new Error('사용 중지된 계정입니다. 관리자에게 문의해 주세요.');
    var until = lockedUntil(userId);
    if (until) {
      var sec = Math.ceil((until - Date.now()) / 1000);
      throw new Error('PIN을 ' + MAX_FAIL + '번 틀렸습니다. ' + sec + '초 뒤에 다시 해 주세요.');
    }
    var ok = false;
    if (u.pin && u.pin.hash) {
      var h = await HH.Crypto.hashPin(String(pin), u.pin.salt);
      ok = h.hash === u.pin.hash;
    }
    if (!ok) {
      var f = failMap();
      var n = (f[userId] && f[userId].n ? f[userId].n : 0) + 1;
      f[userId] = { n: n, until: n >= MAX_FAIL ? Date.now() + LOCK_MS : 0 };
      if (n >= MAX_FAIL) f[userId].n = 0;
      saveFail(f);
      log('로그인 실패', { text: u.name + ' · ' + n + '번째' });
      await HH.Store.saveNow();
      throw new Error('PIN이 맞지 않습니다. (' + (MAX_FAIL - (n >= MAX_FAIL ? 0 : n)) + '번 남음)');
    }
    var f2 = failMap(); delete f2[userId]; saveFail(f2);
    HH.Auth.current = u;
    saveSession();
    log('로그인', { text: u.name + ' · ' + u.dept });
    await HH.Store.saveNow();
    return u;
  }

  function logout(reason) {
    var u = HH.Auth.current;
    if (u) { log('로그아웃', { text: reason || '' }); HH.Store.saveNow(); }
    HH.Auth.current = null;
    HH.Store.writeJSON(LS.auth, null);
  }

  async function setPin(userId, pin, clearTemp) {
    var st = state();
    var u = HH.Data.user(st, userId);
    if (!u) throw new Error('직원을 찾지 못했습니다.');
    if (!/^\d{4,6}$/.test(String(pin))) throw new Error('PIN은 숫자 4~6자리로 정해 주세요.');
    u.pin = await HH.Crypto.hashPin(String(pin));
    if (clearTemp !== false) u.tempPin = false;
    u.updatedAt = Date.now();
    log('PIN 변경', { text: u.name });
    await HH.Store.saveNow();
  }

  /* 새 직원 추가 — 임시 PIN 을 한 번만 보여 준다 */
  async function addUser(opt) {
    var st = state();
    var pin = opt.pin || HH.Crypto.randomPin(6);
    var h = await HH.Crypto.hashPin(pin);
    var u = {
      id: U.uid('u'), name: opt.name, dept: opt.dept, position: opt.position || '직원',
      role: opt.role || 'staff', pin: h, tempPin: true, active: true, phone: opt.phone || '',
      hireDate: opt.hireDate || U.todayStr(), empType: opt.empType || '정규직',
      leaveDays: opt.leaveDays != null ? opt.leaveDays : null, createdAt: Date.now(), updatedAt: Date.now()
    };
    st.users.push(u);
    log('직원 추가', { text: u.name + ' · ' + u.dept + ' · ' + (HH.Data.ROLES[u.role] || {}).label });
    await HH.Store.saveNow();
    return { user: u, pin: pin };
  }

  /* 화면 조작이 없으면 30분 뒤 자동 로그아웃 */
  var idleTimer = null;
  function touch() {
    if (!HH.Auth.current) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (!HH.Auth.current) return;
      logout('30분 무동작 자동 로그아웃');
      if (HH.UI && HH.UI.afterLogout) HH.UI.afterLogout('30분 동안 사용이 없어 자동으로 잠갔습니다.');
    }, IDLE_MS);
  }
  function startWatch() {
    ['click', 'keydown', 'pointerdown', 'focus'].forEach(function (ev) {
      document.addEventListener(ev, touch, true);
    });
    touch();
  }

  HH.Auth = {
    MAX_FAIL: MAX_FAIL, IDLE_MS: IDLE_MS,
    current: null,
    isFirstRun: isFirstRun, createAdmin: createAdmin, login: login, logout: logout,
    setPin: setPin, addUser: addUser, log: log, restore: restore, saveSession: saveSession,
    failCount: failCount, lockedUntil: lockedUntil, startWatch: startWatch, touch: touch
  };
})(window);
