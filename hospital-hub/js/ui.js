/* ============================================================
   병원 통합그룹웨어 — ui.js
   앱 틀(탭·머리말) · 로그인 화면 · 첫 실행 · 홈 화면
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  var TABS = [
    { k: 'home', ic: '🏠', label: '홈' },
    { k: 'shift', ic: '🗓️', label: '근무·연차' },
    { k: 'appr', ic: '✅', label: '전자결재' },
    { k: 'notice', ic: '📢', label: '공지·캘린더' },
    { k: 'office', ic: '🏢', label: '총무' },
    { k: 'comp', ic: '🛡️', label: '컴플라이언스' },
    { k: 'comm', ic: '💬', label: '소통' },
    { k: 'biz', ic: '📊', label: '경영' },
    { k: 'admin', ic: '👥', label: '관리자' }
  ];
  var MAIN = ['home', 'shift', 'appr', 'notice'];

  var UI = HH.UI = {
    tabs: TABS, current: 'home', sub: {}, query: {}, open: {},
    View: {}
  };
  HH.Views = UI.View; /* 각 화면 파일이 여기에 붙인다 */

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function roleLabel(u) { return (D.ROLES[(u || {}).role] || { label: '직원' }).label; }
  function roleChip(u) {
    var r = D.ROLES[(u || {}).role] || { label: '직원', color: 'staff' };
    var map = { admin: 'brand', director: 'ok', manager: 'warn', staff: 'gray' };
    return '<span class="chip ' + (map[r.color] || 'gray') + '">' + r.label + '</span>';
  }

  /* ---------- 탭 이동 ---------- */
  UI.go = function (k, opts) {
    if (!TABS.some(function (t) { return t.k === k; })) k = 'home';
    if (k === 'admin' && !D.isManager(me()) && me().role !== 'staff') k = 'home';
    UI.current = k;
    HH.Store.writeJSON(HH.LS.ui, { tab: k, userId: (me() || {}).id });
    render();
    if (!opts || !opts.keepScroll) { try { window.scrollTo(0, 0); } catch (e) { } }
  };
  UI.rerender = render;

  function buildNav() {
    var meU = me();
    var tabbar = $('#tabbar');
    tabbar.innerHTML = MAIN.map(function (k) {
      var t = TABS.filter(function (x) { return x.k === k; })[0];
      var on = UI.current === k ? ' on' : '';
      return '<button type="button" data-tab="' + k + '" class="' + on.trim() + '"><span class="ic">' + t.ic + '</span>' + esc(t.label) + '</button>';
    }).join('') +
      '<button type="button" data-tab="all" class="' + (MAIN.indexOf(UI.current) < 0 ? 'on' : '') + '"><span class="ic">☰</span>전체</button>';
    $$('button[data-tab]', tabbar).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-tab');
        if (k === 'all') allMenu(); else UI.go(k);
      };
    });

    var side = $('#sideNav');
    side.innerHTML = '<div class="side-brand"><span class="lg">' + esc(st().org.logo || '🏥') + '</span>' +
      '<span>' + esc(st().org.name) + '</span></div>' +
      TABS.map(function (t) {
        if (t.k === 'admin' && meU.role === 'staff') {
          return '<button type="button" data-side="admin"><span class="ic">' + t.ic + '</span>' + esc(t.label) + ' <span class="chip gray" style="margin-left:auto">내 정보</span></button>';
        }
        return '<button type="button" data-side="' + t.k + '" class="' + (UI.current === t.k ? 'on' : '') + '">' +
          '<span class="ic">' + t.ic + '</span>' + esc(t.label) + '</button>';
      }).join('') +
      '<div class="side-foot">' + esc(meU.name) + ' · ' + esc(meU.dept) + ' · ' + roleLabel(meU) +
      '<br><button type="button" class="link" id="sideLock" style="padding-left:0">잠그기</button></div>';
    $$('button[data-side]', side).forEach(function (b) {
      b.onclick = function () { UI.go(b.getAttribute('data-side')); };
    });
    var sl = $('#sideLock'); if (sl) sl.onclick = lockNow;
  }

  function allMenu() {
    HH.modal({
      title: '전체 화면',
      html: '<div class="grid two" style="gap:9px">' + TABS.map(function (t) {
        return '<button type="button" class="tile" data-all="' + t.k + '">' +
          '<span class="t-ic">' + t.ic + '</span><span class="t-l" style="font-size:13px;color:var(--ink)">' + esc(t.label) + '</span></button>';
      }).join('') + '</div>',
      buttons: [],
      after: function (wrap, close) {
        $$('[data-all]', wrap).forEach(function (b) {
          b.onclick = function () { close(); UI.go(b.getAttribute('data-all')); };
        });
      }
    });
  }

  function render() {
    var meU = me();
    if (!meU) return;
    var s = st();
    $('#orgLogo').textContent = s.org.logo || '🏥';
    $('#orgName').textContent = s.org.name;
    $('#meLine').textContent = meU.name + ' · ' + meU.dept + ' · ' + roleLabel(meU) + (s.settings.demo ? ' · 시연용' : '');
    buildNav();
    var v = UI.View[UI.current] || UI.View.home;
    var el = $('#view');
    var y = window.pageYOffset;
    el.innerHTML = (v.render ? v.render() : '') || '';
    if (v.after) { try { v.after(el); } catch (e) { console.error(e); } }
    if (UI._keepScroll) { window.scrollTo(0, y); UI._keepScroll = false; }
    refreshSyncHint();
  }
  UI.refresh = function () { render(); };

  function refreshSyncHint() {
    var b = $('#btnSync');
    if (!b) return;
    var on = HH.Sync.isOn();
    var info = HH.Sync.info();
    b.textContent = on ? '☁️' : '☁️';
    b.style.opacity = on ? '1' : '.55';
    var when = info.at ? new Date(info.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
    b.title = on ? ('구글 시트 동기화 켜짐' + (when ? ' · 마지막 ' + when : '')) : '구글 시트 동기화 꺼짐 (관리자 → 동기화)';
  }
  UI.refreshSyncHint = refreshSyncHint;

  function lockNow() {
    HH.Auth.logout('직접 잠금');
    showLogin('잠갔습니다. PIN을 넣어 주세요.');
  }

  /* ---------- 로그인 화면 ---------- */
  var pinBuf = '';
  function showLogin(msg) {
    $('#app').hidden = true;
    $('#setupScreen').hidden = true;
    $('#loginScreen').hidden = false;
    $('#boot').hidden = true;
    var s = st();
    $('#loginLogo').textContent = (s && s.org.logo) || '🏥';
    $('#loginHospital').textContent = (s && s.org.name) || '병원 통합그룹웨어';
    var sel = $('#loginUser');
    var users = s ? D.activeUsers(s) : [];
    sel.innerHTML = users.length ? users.map(function (u) {
      return '<option value="' + u.id + '">' + esc(u.dept) + ' · ' + esc(u.name) + ' (' + roleLabel(u) + ')</option>';
    }).join('') : '<option value="">직원이 없습니다</option>';
    var last = HH.Store.readJSON(HH.LS.auth, null);
    if (last && last.userId && users.some(function (u) { return u.id === last.userId; })) sel.value = last.userId;
    pinBuf = '';
    drawDots();
    $('#loginErr').textContent = msg || '';
    $('#loginErr').style.color = msg && /잠갔|자동/.test(msg) ? 'var(--brand)' : 'var(--bad)';
    $('#boot').hidden = true;
  }
  UI.showLogin = showLogin;
  UI.afterLogout = function (msg) { showLogin(msg || ''); };

  function drawDots() {
    var n = Math.max(4, pinBuf.length);
    var html = '';
    for (var i = 0; i < n; i++) html += '<i class="' + (i < pinBuf.length ? 'on' : '') + '"></i>';
    $('#pinDots').innerHTML = html;
  }
  async function tryLogin() {
    var sel = $('#loginUser');
    if (!sel.value) { $('#loginErr').textContent = '직원을 먼저 골라 주세요.'; return; }
    var btn = $('#loginErr');
    try {
      var u = await HH.Auth.login(sel.value, pinBuf);
      pinBuf = ''; drawDots();
      await enterApp(u);
    } catch (e) {
      btn.textContent = e.message || '로그인하지 못했습니다.';
      pinBuf = ''; drawDots();
    }
  }

  async function enterApp(u) {
    $('#loginScreen').hidden = true;
    $('#setupScreen').hidden = true;
    $('#app').hidden = false;
    $('#boot').hidden = true;
    HH.Auth.startWatch();
    /* 다른 기기가 올린 자료 받아 오기 — 조용히 */
    HH.Sync.pullOnBoot().then(function () {
      if (HH.Sync.isOn() && HH.Auth.current) { UI._keepScroll = true; render(); }
    });
    var saved = HH.Store.readJSON(HH.LS.ui, {});
    var same = saved && saved.userId === u.id;
    UI.current = (same && saved.tab && TABS.some(function (t) { return t.k === saved.tab; })) ? saved.tab : 'home';
    render();
    if (u.tempPin) setTimeout(function () { forcePinChange(u); }, 400);
  }
  UI.enterApp = enterApp;

  function forcePinChange(u) {
    HH.modal({
      title: '내 PIN 정하기',
      dismiss: false,
      html: '<p class="intro">임시 PIN으로 들어왔습니다. <b>내 PIN(숫자 4~6자리)</b>을 새로 정해 주세요.</p>',
      buttons: [],
      after: function (wrap) {
        wrap.querySelector('.sheet-body').innerHTML = HH.formHTML([
          { k: 'p1', label: '새 PIN', type: 'password', inputmode: 'numeric', required: true, attrs: ' pattern="[0-9]*" maxlength="6"' },
          { k: 'p2', label: '한 번 더', type: 'password', inputmode: 'numeric', required: true, attrs: ' pattern="[0-9]*" maxlength="6"' }
        ]) + '<div class="form-err" id="pcErr"></div>';
        var foot = document.createElement('div');
        foot.className = 'sheet-foot';
        foot.innerHTML = '<button type="button" class="btn primary" id="pcSave">정하기</button>';
        wrap.appendChild(foot);
        $('#pcSave', wrap).onclick = async function () {
          var v = HH.readForm(wrap);
          var err = $('#pcErr', wrap);
          if (!/^\d{4,6}$/.test(v.p1)) { err.textContent = 'PIN은 숫자 4~6자리로 정해 주세요.'; return; }
          if (v.p1 !== v.p2) { err.textContent = '두 번 넣은 PIN이 다릅니다.'; return; }
          await HH.Auth.setPin(u.id, v.p1);
          var nu = D.user(st(), u.id);
          HH.Auth.current = nu;
          wrap.remove();
          HH.toast('PIN을 정했습니다', 'ok');
          render();
        };
      }
    });
  }

  /* 가입 신청(초대 코드) */
  function joinRequest() {
    HH.form({
      title: '가입 신청',
      intro: '관리자가 승인하면 임시 PIN을 알려 줍니다. 초대 코드는 관리자에게 받으세요.',
      fields: [
        { k: 'code', label: '초대 코드', required: true, ph: 'HB-0000' },
        { k: 'name', label: '이름', required: true, ph: '홍길동' },
        { k: 'dept', label: '부서', type: 'select', options: D.depts(st()) || D.DEFAULT_DEPTS },
        { k: 'phone', label: '연락처(선택)', type: 'tel', ph: '010-0000-0000' },
        { k: 'memo', label: '하고 싶은 말(선택)', type: 'textarea', rows: 2 }
      ],
      submitLabel: '신청하기',
      onSubmit: async function (v) {
        var stt = st();
        if (!stt.settings.inviteCode || v.code.trim().toUpperCase() !== String(stt.settings.inviteCode).toUpperCase()) {
          return '초대 코드가 맞지 않습니다. 관리자에게 확인해 주세요.';
        }
        if (stt.users.some(function (u) { return u.name === v.name.trim(); })) return '같은 이름이 이미 있습니다. 관리자에게 문의해 주세요.';
        stt.joins.push({
          id: U.uid('j'), name: v.name.trim(), dept: v.dept, phone: v.phone, memo: v.memo,
          status: '대기', at: Date.now(), updatedAt: Date.now()
        });
        await HH.Store.saveNow();
        HH.toast('가입 신청을 보냈습니다. 관리자 승인을 기다려 주세요.', 'ok');
      }
    });
  }

  function pinHelp() {
    HH.modal({
      title: 'PIN을 잊었을 때',
      html: '<p class="intro">PIN은 암호로만 저장되어 앱이 알려 줄 수 없습니다.<br>병원 <b>관리자</b>가 관리자 화면에서 <b>임시 PIN</b>을 새로 만들어 줄 수 있습니다.<br>관리자는 관리자 화면에 들어갈 수 없을 때, 이 기기의 자료를 지우고 새로 시작해야 합니다(자료가 지워집니다).</p>',
      buttons: [{ label: '알겠습니다', kind: 'primary' }]
    });
  }

  /* ---------- 첫 실행 ---------- */
  function showSetup() {
    $('#boot').hidden = true;
    $('#loginScreen').hidden = true;
    $('#app').hidden = true;
    $('#setupScreen').hidden = false;
  }
  UI.showSetup = showSetup;

  /* 이미 쓰는 병원에 이 기기를 붙이기(동기화로 자료 받기) */
  function joinExisting() {
    HH.form({
      title: '이미 쓰는 병원에 연결',
      intro: '병원 관리자에게 <b>/exec 주소</b>와 <b>동기화 암호</b>를 받아 넣어 주세요. 이 기기로 그 병원 자료를 내려받고, 내 PIN으로 로그인합니다.',
      fields: [
        { k: 'url', label: 'Apps Script 웹앱 주소 (/exec)', required: true, value: HH.SYNC_DEFAULT_URL || '', ph: 'https://script.google.com/macros/s/…/exec' },
        { k: 'pw', label: '동기화 암호', type: 'password', required: true }
      ],
      submitLabel: '연결',
      onSubmit: async function (v) {
        HH.toast('병원 자료를 받는 중…');
        try {
          await HH.Sync.join(v.url, v.pw);
        } catch (e) { return e.message; }
        HH.toast('병원 자료를 받았습니다. 내 PIN으로 로그인해 주세요.', 'ok');
        showLogin('');
      }
    });
  }

  async function submitSetup(e) {
    e.preventDefault();
    var err = $('#setupErr');
    var hospital = $('#suHospital').value.trim();
    var name = $('#suName').value.trim();
    var pin = $('#suPin').value.trim();
    var pin2 = $('#suPin2').value.trim();
    var depts = $('#suDepts').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!hospital) { err.textContent = '병원 이름을 넣어 주세요.'; return; }
    if (!name) { err.textContent = '관리자 이름을 넣어 주세요.'; return; }
    if (!/^\d{4,6}$/.test(pin)) { err.textContent = 'PIN은 숫자 4~6자리로 정해 주세요.'; return; }
    if (pin !== pin2) { err.textContent = '두 번 넣은 PIN이 다릅니다.'; return; }
    if (!depts.length) { err.textContent = '부서를 하나 이상 넣어 주세요.'; return; }
    var btn = $('#setupBtn'); btn.disabled = true;
    try {
      var demo = $('#suDemo').checked;
      if (demo) {
        /* 시연 자료에는 관리자(김지원)가 이미 있으니, 그 계정을 지금 정한 관리자로 바꿔 쓴다 */
        var dem = D.demoState(hospital);
        dem.org.depts = U.uniq(depts.concat(dem.org.depts));
        var adminU = dem.users.filter(function (x) { return x.role === 'admin'; })[0];
        adminU.name = name;
        adminU.dept = depts[0] || adminU.dept;
        adminU.position = '관리자';
        adminU.pin = await HH.Crypto.hashPin(pin);
        adminU.tempPin = false;
        adminU.updatedAt = Date.now();
        dem.settings.inviteCode = 'HB-' + HH.Crypto.randomPin(4);
        HH.Store.state = dem;
        HH.Auth.current = adminU;
        HH.Auth.saveSession();
        HH.Auth.log('관리자 계정 만들기', { text: name + ' · ' + dem.org.name });
        /* 시연 직원에게 임시 PIN 을 만들어 준다(화면에 한 번만 보여 줌) */
        var pins = {};
        var list = dem.users.filter(function (x) { return x.id !== adminU.id && !x.pin; });
        for (var i = 0; i < list.length; i++) {
          var p = HH.Crypto.randomPin(4);
          list[i].pin = await HH.Crypto.hashPin(p);
          list[i].tempPin = true;
          pins[list[i].name + ' (' + list[i].dept + ')'] = p;
        }
        await HH.Store.saveNow();
        await enterApp(adminU);
        demoPinsModal(pins);
      } else {
        HH.Store.state = D.emptyState({ name: hospital, depts: depts });
        var u2 = await HH.Auth.createAdmin({ hospital: hospital, name: name, pin: pin, depts: depts });
        HH.Store.state.settings.demo = false;
        await HH.Store.saveNow();
        await enterApp(u2);
        HH.toast('관리자 계정을 만들었습니다', 'ok');
      }
    } catch (ex) {
      err.textContent = (ex && ex.message) || '계정을 만들지 못했습니다.';
    } finally { btn.disabled = false; }
  }

  function demoPinsModal(pins) {
    var rows = Object.keys(pins).map(function (k) { return [k, pins[k]]; });
    HH.modal({
      title: '시연용 계정 (한 번만 보여 줍니다)',
      wide: true,
      html: '<p class="intro">아래 이름과 PIN으로 로그인해 시험해 보세요. 실제 직원에게는 관리자 화면에서 새 PIN을 만들어 주세요.<br>이 창을 닫으면 PIN은 다시 볼 수 없습니다(관리자에서 재발급 가능).</p>' +
        '<div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>이름 (부서)</th><th>임시 PIN</th></tr></thead><tbody>' +
        rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td class="strong">' + esc(r[1]) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' +
        '<p class="tiny muted">가상의 인물·자료입니다. 실제 환자 정보는 넣지 않습니다.</p>',
      buttons: [{ label: '확인했습니다', kind: 'primary' }]
    });
  }

  /* ---------- 홈 ---------- */
  var home = UI.View.home = {};
  home.render = function () {
    var s = st(), u = me(), today = U.todayStr();
    var role = u.role;
    var apprPending = D.pendingFor(s, u);
    var myDocs = s.approvals.filter(function (a) { return a.userId === u.id && a.status === '진행'; });
    var notices = s.notices.filter(function (n) {
      if (n.publishAt && n.publishAt > today) return false;
      return n.target === '전체' || n.target === u.dept || D.isBoss(u);
    }).sort(function (a, b) { return String(b.publishAt).localeCompare(String(a.publishAt)); });
    var readSet = {};
    s.noticeReads.forEach(function (r) { if (r.userId === u.id) readSet[r.noticeId] = 1; });
    var pinNotices = notices.filter(function (n) { return n.pin && !readSet[n.id]; });
    var exp = D.expiring(s, u, 30);
    var shift = D.shiftOf(s, u.id, today);
    var sh = D.shiftTime(s, shift);
    var att = D.attOf(s, u.id, today);
    var deptNotices = notices.filter(function (n) { return n.target !== '전체'; }).slice(0, 4);

    var h = '';
    h += '<div class="page-head"><div><h2>' + esc(u.name) + '님, 안녕하세요</h2>' +
      '<div class="sub">' + U.monthLabel(U.thisMonth()) + ' ' + U.dayLabel(today) + ' · ' + esc(u.dept) + ' ' + roleChip(u) + '</div></div></div>';

    /* 오늘 근무 */
    h += '<div class="card">' +
      '<div class="card-h"><h3>오늘 내 근무</h3><span class="spacer"></span>' +
      '<button class="more" data-go="shift">근무표 보기 ›</button></div>' +
      '<div class="row" style="border:0;padding-top:0">' +
      '<div class="grow"><div class="t" style="font-size:17px">' +
      (sh ? '<span class="chip ' + (shift === 'O' ? 'gray' : 'brand') + '">' + shift + '</span> ' + esc(sh.label) + (sh.from ? ' · ' + sh.from + '~' + sh.to : '') : '오늘 근무표가 없습니다') +
      '</div><div class="s">' + (att ? (att.in ? '출근 ' + att.in + (att.out ? ' · 퇴근 ' + att.out : ' · 근무 중') : '아직 출근하지 않았습니다') : '출퇴근 기록 없음') + '</div></div>' +
      '<div class="aside">' + (att && att.out
        ? '<span class="chip ok">퇴근 완료</span>'
        : (att && att.in
          ? '<button class="btn primary" data-clock="out">퇴근</button>'
          : '<button class="btn ok" data-clock="in">출근</button>')) +
      '</div></div></div>';

    /* 요약 타일 */
    h += '<div class="grid four" style="margin-bottom:12px">' +
      '<button class="tile' + (apprPending.length ? ' hot' : '') + '" data-go="appr"><span class="t-ic">✅</span>' +
      '<span class="t-n">' + apprPending.length + '</span><span class="t-l">내 결재 대기</span></button>' +
      '<button class="tile" data-go="appr"><span class="t-ic">📝</span><span class="t-n">' + myDocs.length + '</span><span class="t-l">내 기안 진행</span></button>' +
      '<button class="tile' + (pinNotices.length ? ' hot' : '') + '" data-go="notice"><span class="t-ic">📢</span>' +
      '<span class="t-n">' + pinNotices.length + '</span><span class="t-l">필독 공지</span></button>' +
      '<button class="tile' + (exp.filter(function (x) { return x.d <= 7; }).length ? ' hot' : '') + '" data-go="comp"><span class="t-ic">🛡️</span>' +
      '<span class="t-n">' + exp.length + '</span><span class="t-l">만료 임박 30일</span></button>' +
      '</div>';

    var left = '', right = '';
    /* 필독 공지 */
    left += '<div class="card"><div class="card-h"><h3>필독 공지</h3><span class="spacer"></span><button class="more" data-go="notice">전체 ›</button></div>';
    left += pinNotices.length ? '<div class="list">' + pinNotices.slice(0, 4).map(function (n) {
      return '<div class="row"><div class="grow"><div class="t">' + esc(n.title) + '</div>' +
        '<div class="s">' + esc(n.publishAt || '') + ' · ' + esc(D.userName(s, n.userId)) + '</div></div>' +
        '<div class="aside"><button class="btn soft sm" data-read="' + n.id + '">확인</button></div></div>';
    }).join('') + '</div>' : '<div class="empty" style="padding:16px 8px"><div class="empty-ic">✅</div><div class="empty-t">확인할 필독 공지가 없습니다</div></div>';
    left += '</div>';

    /* 만료 임박 */
    left += '<div class="card"><div class="card-h"><h3>만료 임박 (30일)</h3><span class="spacer"></span><button class="more" data-go="comp">컴플라이언스 ›</button></div>';
    left += exp.length ? '<div class="list">' + exp.slice(0, 6).map(function (x) {
      var cls = x.d < 0 ? 'bad' : (x.d <= 7 ? 'bad' : (x.d <= 30 ? 'warn' : 'gray'));
      var txt = x.d < 0 ? '만료 ' + Math.abs(x.d) + '일 지남' : 'D-' + x.d;
      return '<div class="row"><div class="grow"><div class="t">' + esc(x.name) + '</div><div class="s">' + esc(x.kind) + ' · ' + esc(x.date) + '</div></div>' +
        '<div class="aside"><span class="chip ' + cls + '">' + txt + '</span></div></div>';
    }).join('') + '</div>' : '<div class="empty" style="padding:16px 8px"><div class="empty-ic">🛡️</div><div class="empty-t">30일 안에 만료되는 것이 없습니다</div></div>';
    left += '</div>';

    /* 부서 공지 */
    right += '<div class="card"><div class="card-h"><h3>부서 공지</h3><span class="spacer"></span><button class="more" data-go="notice">전체 ›</button></div>';
    right += deptNotices.length ? '<div class="list">' + deptNotices.map(function (n) {
      return '<div class="row"><div class="grow"><div class="t">' + esc(n.title) + '</div>' +
        '<div class="s">' + esc(n.target) + ' · ' + esc(n.publishAt || '') + '</div></div></div>';
    }).join('') + '</div>' : '<div class="empty" style="padding:14px 8px"><div class="empty-t">부서 공지가 없습니다</div></div>';
    right += '</div>';

    /* 병상 현황 */
    var beds = s.beds;
    var byState = U.groupBy(beds, function (b) { return b.state; });
    right += '<div class="card"><div class="card-h"><h3>병상 현황</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="more" data-bed="add">+ 병상</button>' : '') + '</div>';
    if (!beds.length) {
      right += '<div class="empty" style="padding:14px 8px"><div class="empty-t">병상 자료가 없습니다</div>' +
        (D.isManager(u) ? '<div class="empty-h">병상 번호와 상태만 적어 두면 됩니다(환자 이름 대신 이니셜).</div>' : '') + '</div>';
    } else {
      right += '<div class="row" style="border:0;padding-top:0;gap:6px;flex-wrap:wrap">' +
        ['입원', '빈 병상', '격리', '퇴원준비'].map(function (k) {
          return '<span class="chip ' + (k === '입원' ? 'brand' : k === '격리' ? 'bad' : k === '퇴원준비' ? 'warn' : 'ok') + '">' + k + ' ' + ((byState[k] || []).length) + '</span>';
        }).join('') + '</div>' +
        '<div class="beds" style="margin-top:8px">' + beds.slice(0, 12).map(function (b) {
          return '<button class="bed ' + esc(b.state) + '" data-bedid="' + b.id + '"><div class="no">' + esc(b.no) + '</div>' +
            '<div class="st">' + esc(b.state) + '</div><div class="ini">' + esc(b.initials || '') + '</div></button>';
        }).join('') + '</div>';
      if (beds.length > 12) right += '<div class="tiny muted" style="margin-top:6px">외 ' + (beds.length - 12) + '개 병상</div>';
    }
    right += '</div>';

    /* 빠른 실행 */
    var quick = [
      ['appr', '✍️', '기안 작성', 'newdoc'],
      ['shift', '🕐', '출퇴근', ''],
      ['shift', '🌴', '연차 신청', 'leave'],
      ['comm', '🚪', '회의실 예약', 'room'],
      ['office', '🧾', '경비 정산', 'expense'],
      ['notice', '📅', '일정 추가', 'event']
    ];
    right += '<div class="card"><div class="card-h"><h3>빠른 실행</h3></div><div class="grid two" style="gap:8px">' +
      quick.map(function (q) {
        return '<button class="btn ghost" style="justify-content:flex-start" data-quick="' + q[0] + '|' + q[3] + '">' + q[1] + ' ' + esc(q[2]) + '</button>';
      }).join('') + '</div></div>';

    h += '<div class="home-2col">' + left + right + '</div>';

    return h;
  };
  home.after = function (el) {
    $$('[data-go]', el).forEach(function (b) { b.onclick = function () { UI.go(b.getAttribute('data-go')); }; });
    $$('[data-clock]', el).forEach(function (b) {
      b.onclick = async function () {
        var k = b.getAttribute('data-clock');
        b.disabled = true;
        try { if (k === 'in') await HH.HR.clockIn(); else await HH.HR.clockOut(); render(); }
        catch (e) { HH.toast(e.message || '기록하지 못했습니다', 'bad'); }
        finally { b.disabled = false; }
      };
    });
    $$('[data-read]', el).forEach(function (b) {
      b.onclick = async function () {
        var id = b.getAttribute('data-read');
        await HH.Notice.markRead(id);
        render();
      };
    });
    $$('[data-quick]', el).forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute('data-quick').split('|');
        UI.go(p[0]);
        setTimeout(function () { if (p[1] && HH.UI.open[p[1]]) HH.UI.open[p[1]](); }, 80);
      };
    });
    $$('[data-bed]', el).forEach(function (b) { b.onclick = function () { HH.Office && HH.Office.bedAdd && HH.Office.bedAdd(); }; });
    $$('[data-bedid]', el).forEach(function (b) {
      b.onclick = function () { if (D.isManager(me())) HH.Office.bedEdit(b.getAttribute('data-bedid')); };
    });
  };

  /* ---------- 앱 시작 ---------- */
  HH.UI.init = async function () {
    var s = await HH.Store.load();
    HH.Store.state = s ? D.normalize(s) : null;
    if (!HH.Store.state || HH.Auth.isFirstRun()) { showSetup(); return; }
    var u = HH.Auth.restore();
    if (u) { HH.Auth.current = u; await enterApp(u); }
    else showLogin('');
  };

  document.addEventListener('DOMContentLoaded', function () {
    $('#setupForm').addEventListener('submit', submitSetup);
    $('#pinPad').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-k]');
      if (!b) return;
      var k = b.getAttribute('data-k');
      if (k === 'del') { pinBuf = pinBuf.slice(0, -1); drawDots(); return; }
      if (k === 'ok') { tryLogin(); return; }
      if (pinBuf.length >= 6) return;
      pinBuf += k; drawDots();
      if (pinBuf.length === 4) {
        /* 4자리 PIN 이면 자동 시도 */
        var sel = $('#loginUser');
        var u = sel.value ? D.user(st(), sel.value) : null;
        if (u && u.pin) {
          HH.Crypto.hashPin(pinBuf, u.pin.salt).then(function (h) {
            if (h.hash === u.pin.hash) tryLogin();
          });
        }
      }
    });
    $('#btnJoin').onclick = joinRequest;
    var sj = $('#setupJoin'); if (sj) sj.onclick = joinExisting;
    $('#btnHelpPin').onclick = pinHelp;
    $('#btnLockNow').onclick = lockNow;
    $('#btnSync').onclick = function () {
      HH.Sync.syncNow().then(function (r) {
        HH.toast('동기화했습니다' + (r && r.rev ? ' (rev ' + r.rev + ')' : ''), 'ok');
        render();
      }).catch(function (e) { HH.toast(e.message || '동기화하지 못했습니다', 'bad'); });
    };
    HH.UI.init();
  });
})(window);
