/* ============================================================
   병원 통합그룹웨어 — data.js
   · 자료 모양(스키마) · 정규화 · 시연용 샘플 · 기기 간 합치기(merge)
   · 근무코드·연차잔여·감가상각·결재선 같은 계산
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U;

  var ROLES = {
    admin: { label: '관리자', order: 0, color: 'admin' },
    director: { label: '원장', order: 1, color: 'director' },
    manager: { label: '부서장', order: 2, color: 'manager' },
    staff: { label: '직원', order: 3, color: 'staff' }
  };
  var SHIFT = {
    D: { label: '데이', from: '07:00', to: '19:00', color: 'd' },
    E: { label: '이브닝', from: '15:00', to: '23:00', color: 'e' },
    N: { label: '나이트', from: '23:00', to: '07:00', color: 'n' },
    O: { label: '휴무', from: '', to: '', color: 'o' }
  };
  var DEFAULT_DEPTS = ['간호부', '원무팀', '물리치료실', '영양실', '시설팀'];
  var KINDS = {
    leave: '연차', purchase: '구매', expense: '경비', general: '일반'
  };

  function emptyState(org) {
    org = org || {};
    return {
      v: 1,
      org: {
        name: org.name || '우리 병원',
        logo: org.logo || '🏥',
        depts: (org.depts && org.depts.length ? org.depts : DEFAULT_DEPTS.slice()),
        addr: org.addr || '',
        tel: org.tel || ''
      },
      users: [], joins: [],
      shifts: [], attendance: [], leaves: [], approvals: [],
      notices: [], noticeReads: [], events: [],
      rooms: [], meetings: [], surveys: [], surveyVotes: [], voc: [],
      assets: [], expenses: [], vehicles: [], trips: [], inventory: [], moves: [],
      certs: [], training: [], equipment: [], beds: [],
      logs: [],
      settings: {
        leaveBase: 15,
        weeklyLimit: 52,
        expenseThreshold: 500000,
        workFrom: '09:00', workTo: '18:00',
        hourlyWage: 12000,
        demo: false,
        inviteCode: '',
        seqDoc: 0
      },
      tomb: {},
      updatedAt: Date.now()
    };
  }
  var ARRAYS = ['users', 'joins', 'shifts', 'attendance', 'leaves', 'approvals', 'notices', 'noticeReads', 'events',
    'rooms', 'meetings', 'surveys', 'surveyVotes', 'voc', 'assets', 'expenses', 'vehicles', 'trips',
    'inventory', 'moves', 'certs', 'training', 'equipment', 'beds', 'logs'];

  function normalize(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var o = Object.assign(base, s);
    o.org = Object.assign(base.org, s.org || {});
    if (!Array.isArray(o.org.depts) || !o.org.depts.length) o.org.depts = DEFAULT_DEPTS.slice();
    o.settings = Object.assign(base.settings, s.settings || {});
    ARRAYS.forEach(function (k) { if (!Array.isArray(o[k])) o[k] = []; });
    if (!o.tomb || typeof o.tomb !== 'object') o.tomb = {};
    o.v = 1;
    return o;
  }

  /* ---------------- 계산 도우미 ---------------- */
  function user(state, id) { return state.users.filter(function (u) { return u.id === id; })[0] || null; }
  function userName(state, id) { var u = user(state, id); return u ? u.name : '(없음)'; }
  function activeUsers(state) { return state.users.filter(function (u) { return u.active !== false; }); }
  function depts(state) { return state.org.depts.slice(); }
  function shiftOf(state, userId, date) {
    var s = state.shifts.filter(function (x) { return x.userId === userId && x.date === date; })[0];
    return s ? s.code : '';
  }
  function shiftTime(state, code) { return SHIFT[code] || null; }

  /* 연차 부여일 — 기본 + 근속 가산(1년마다 1일, 최대 5일) */
  function leaveGrant(state, u) {
    var base = u.leaveDays != null ? Number(u.leaveDays) : Number(state.settings.leaveBase || 15);
    var years = u.hireDate ? Math.floor(U.dayDiff(u.hireDate, U.todayStr()) / 365) : 0;
    return base + Math.max(0, Math.min(5, years));
  }
  function leaveUsed(state, userId, year) {
    year = year || new Date().getFullYear();
    return U.sum(state.leaves.filter(function (l) {
      return l.userId === userId && l.status === '승인' && String(l.from || '').slice(0, 4) === String(year);
    }), function (l) { return l.days || 1; });
  }
  function leavePending(state, userId) {
    return U.sum(state.leaves.filter(function (l) { return l.userId === userId && l.status === '진행'; }), function (l) { return l.days || 1; });
  }
  function leaveLeft(state, u) { return leaveGrant(state, u) - leaveUsed(state, u.id) - leavePending(state, u.id); }

  /* 근무 시간(분) — 자정을 넘는 나이트 근무도 계산 */
  function workedMinutes(rec, code) {
    if (!rec || !rec.in || !rec.out) return 0;
    var a = U.timeToMin(rec.in), b = U.timeToMin(rec.out);
    if (a == null || b == null) return 0;
    var d = b - a;
    if (d < 0) d += 1440;
    return d;
  }
  /* 주 52시간 — 그 주(월~일) 합계 */
  function weekMinutes(state, userId, date) {
    var d = U.parseYmd(date) || new Date();
    var dow = (d.getDay() + 6) % 7; /* 월=0 */
    var monday = U.addDays(U.ymd(d), -dow);
    var days = [];
    for (var i = 0; i < 7; i++) days.push(U.addDays(monday, i));
    return U.sum(state.attendance.filter(function (a) { return a.userId === userId && days.indexOf(a.date) >= 0; }), function (a) { return workedMinutes(a); });
  }
  function attOf(state, userId, date) {
    return state.attendance.filter(function (a) { return a.userId === userId && a.date === date; })[0] || null;
  }

  /* 감가상각(정액법) */
  function depreciation(a, onDate) {
    var cost = Number(a.cost) || 0;
    var salvage = Number(a.salvage) || 0;
    var life = Number(a.life) || 0;
    var start = a.acquireDate || U.todayStr();
    var years = Math.max(0, U.dayDiff(start, onDate || U.todayStr()) / 365.25);
    if (!life || cost <= salvage) return { annual: 0, months: Math.round(years * 12), acc: 0, book: cost };
    var annual = (cost - salvage) / life;
    var acc = Math.min(cost - salvage, annual * years);
    return { annual: annual, months: Math.round(years * 12), acc: acc, book: cost - acc };
  }

  /* 결재선 — 부서장 → 원장/관리자. 금액이 크면 원장 결재 필수 */
  function approvalLine(state, actor, amount) {
    var out = [];
    var mgr = state.users.filter(function (u) { return u.active !== false && u.role === 'manager' && u.dept === actor.dept && u.id !== actor.id; })[0];
    var dir = state.users.filter(function (u) { return u.active !== false && u.role === 'director'; })[0];
    var adm = state.users.filter(function (u) { return u.active !== false && u.role === 'admin'; })[0];
    function push(u) { if (u && !out.some(function (x) { return x.id === u.id; })) out.push(u); }
    if (actor.role === 'staff') { push(mgr); push(dir); if (!dir) push(adm); }
    else if (actor.role === 'manager') { push(dir); if (!dir) push(adm); }
    else if (actor.role === 'director') { push(adm); }
    else if (actor.role === 'admin') { /* 관리자는 스스로 최종 — 결재선 없음 */ }
    if (amount && Number(amount) >= Number(state.settings.expenseThreshold || 500000)) push(dir);
    return out.map(function (u) {
      return { userId: u.id, name: u.name, role: u.role, status: '대기', at: null, comment: '' };
    });
  }
  function currentStep(ap) {
    for (var i = 0; i < ap.line.length; i++) if (ap.line[i].status === '대기') return i;
    return -1;
  }
  function canApprove(state, ap, actor) {
    if (!actor || ap.status !== '진행') return false;
    var i = currentStep(ap);
    if (i < 0) return false;
    if (ap.line[i].userId === actor.id) return true;
    return actor.role === 'admin';
  }
  function pendingFor(state, actor) {
    return state.approvals.filter(function (a) {
      if (a.status !== '진행') return false;
      var i = currentStep(a);
      if (i < 0) return false;
      if (a.line[i].userId === actor.id) return true;
      return actor.role === 'admin';
    });
  }

  /* 권한 — 매니저는 자기 부서만, 원장·관리자는 전체 */
  function scopeDept(actor) {
    if (!actor) return null;
    if (actor.role === 'admin' || actor.role === 'director') return null;
    return actor.dept;
  }
  function inScope(actor, dept) {
    var s = scopeDept(actor);
    return s == null || s === dept;
  }
  function isManager(actor) { return actor && (actor.role === 'admin' || actor.role === 'director' || actor.role === 'manager'); }
  function isBoss(actor) { return actor && (actor.role === 'admin' || actor.role === 'director'); }

  /* 사진·만료 임박 모으기 */
  function expiring(state, actor, days) {
    days = days || 30;
    var out = [];
    var mine = actor ? actor.id : null;
    state.certs.forEach(function (c) {
      if (!c.exp) return;
      var d = U.dayDiff(U.todayStr(), c.exp);
      if (d <= days) out.push({ kind: '면허', name: c.name + ' · ' + userName(state, c.userId), date: c.exp, d: d, who: c.userId });
    });
    state.equipment.forEach(function (e) {
      if (!e.exp) return;
      var d = U.dayDiff(U.todayStr(), e.exp);
      if (d <= days) out.push({ kind: e.kind || '장비', name: e.name, date: e.exp, d: d });
    });
    state.vehicles.forEach(function (v) {
      [['보험', v.insExp], ['검사', v.inspectExp]].forEach(function (p) {
        if (!p[1]) return;
        var d = U.dayDiff(U.todayStr(), p[1]);
        if (d <= days) out.push({ kind: '차량' + p[0], name: v.name + ' (' + v.plate + ')', date: p[1], d: d });
      });
    });
    (state.training || []).forEach(function (t) {
      if (!t.exp) return;
      var d = U.dayDiff(U.todayStr(), t.exp);
      if (d <= days) out.push({ kind: '교육', name: t.name + ' · ' + userName(state, t.userId), date: t.exp, d: d, who: t.userId });
    });
    return out.filter(function (x) { return !mine || !x.who || x.who === mine || isManager(actor); })
      .sort(function (a, b) { return a.d - b.d; });
  }

  /* ---------------- 기기 간 합치기 ---------------- */
  function keyOf(k, o) {
    if (k === 'noticeReads') return o.noticeId + '|' + o.userId;
    if (k === 'surveyVotes') return o.surveyId + '|' + (o.userId || o.anonId);
    if (k === 'attendance') return o.userId + '|' + o.date;
    if (k === 'shifts') return o.userId + '|' + o.date;
    if (k === 'moves') return o.id;
    return o.id;
  }
  function stamp(o) { return Number(o.updatedAt || o.createdAt || 0) || 0; }
  function mergeList(a, b, k, tomb) {
    var map = new Map();
    (a || []).forEach(function (o) { if (o) map.set(keyOf(k, o), o); });
    (b || []).forEach(function (o) {
      if (!o) return;
      var key = keyOf(k, o);
      var prev = map.get(key);
      if (!prev) { map.set(key, o); return; }
      if (stamp(o) > stamp(prev)) map.set(key, o);
    });
    var out = [];
    map.forEach(function (o, key) {
      if (tomb[key] && Number(tomb[key]) >= stamp(o)) return;
      out.push(o);
    });
    return out;
  }
  function mergeStates(local, remote) {
    if (!remote) return normalize(local);
    local = normalize(local); remote = normalize(remote);
    var tomb = Object.assign({}, local.tomb, remote.tomb);
    var out = normalize({});
    out.org = Object.assign({}, remote.org, local.org);
    /* 부서는 합집합 */
    out.org.depts = U.uniq((remote.org.depts || []).concat(local.org.depts || []));
    out.settings = Object.assign({}, remote.settings, local.settings);
    out.settings.seqDoc = Math.max(Number(local.settings.seqDoc) || 0, Number(remote.settings.seqDoc) || 0);
    ARRAYS.forEach(function (k) {
      out[k] = mergeList(local[k], remote[k], k, tomb);
    });
    out.tomb = tomb;
    out.updatedAt = Date.now();
    return out;
  }
  function tombstone(state, k, obj) {
    var key = keyOf(k, obj);
    state.tomb[key] = Date.now();
  }

  /* ---------------- 시연용 샘플 자료 ----------------
     가상의 병원·가상 인물입니다. 실제 환자 정보는 넣지 않습니다. */
  function demoState(orgName) {
    var st = emptyState({ name: orgName || '한빛재활병원', logo: '🏥' });
    st.settings.demo = true;
    var today = U.todayStr(), month = U.thisMonth();
    function mk(name, dept, position, role, hire, phone) {
      return {
        id: U.uid('u'), name: name, dept: dept, position: position, role: role,
        pin: null, tempPin: true, active: true, phone: phone || '',
        hireDate: hire, empType: '정규직', no: '', leaveDays: null,
        createdAt: Date.now()
      };
    }
    st.users = [
      mk('김지원', '원무팀', '팀장', 'admin', '2019-03-04', '010-0000-0001'),
      mk('박정민', '원무팀', '원장', 'director', '2015-01-02', '010-0000-0002'),
      mk('이수진', '간호부', '간호부장', 'manager', '2017-05-15', '010-0000-0003'),
      mk('최미영', '간호부', '간호사', 'staff', '2021-09-01', '010-0000-0004'),
      mk('정하늘', '물리치료실', '물리치료사', 'staff', '2022-02-14', '010-0000-0005'),
      mk('한소영', '영양실', '영양사', 'staff', '2020-11-09', '010-0000-0006'),
      mk('오세훈', '시설팀', '시설기사', 'staff', '2018-07-02', '010-0000-0007')
    ];
    var by = function (n) { return st.users.filter(function (u) { return u.name === n; })[0]; };
    var admin = by('김지원'), dir = by('박정민'), mgr = by('이수진');
    var n1 = by('최미영'), n2 = by('정하늘'), n3 = by('한소영'), n4 = by('오세훈');

    st.rooms = [
      { id: U.uid('r'), name: '대회의실', place: '본관 3층', capacity: 20, active: true },
      { id: U.uid('r'), name: '소회의실', place: '본관 2층', capacity: 8, active: true },
      { id: U.uid('r'), name: '교육실', place: '별관 1층', capacity: 12, active: true }
    ];

    /* 이번 달 근무표 — 3교대 */
    var codes = ['D', 'D', 'E', 'N', 'O', 'O', 'D'];
    var dim = U.daysInMonth(month);
    [n1, n2, mgr].forEach(function (u, ui) {
      for (var d = 1; d <= dim; d++) {
        var date = month + '-' + U.pad(d);
        var w2 = U.weekOf(date);
        var code = (w2 === '토' || w2 === '일') ? 'O' : codes[(d + ui * 2) % codes.length];
        st.shifts.push({ id: U.uid('s'), userId: u.id, dept: u.dept, date: date, code: code, month: month, updatedAt: Date.now() });
      }
    });
    /* 원무팀(관리자·원장·사무)은 평일 데이 근무 */
    [admin, dir, n3, n4].forEach(function (u) {
      for (var d2 = 1; d2 <= dim; d2++) {
        var date2 = month + '-' + U.pad(d2);
        var w3 = U.weekOf(date2);
        st.shifts.push({ id: U.uid('s'), userId: u.id, dept: u.dept, date: date2, code: (w3 === '토' || w3 === '일') ? 'O' : 'D', month: month, updatedAt: Date.now() });
      }
    });
    /* 최근 출퇴근 — 이번 달 평일 몇일 */
    var days = 0;
    for (var i = 1; i <= 12 && days < 6; i++) {
      var date2 = month + '-' + U.pad(i);
      var w = U.weekOf(date2);
      if (w === '일' || w === '토') continue;
      days++;
      [[n1, '07:58', '19:06'], [n2, '09:02', '18:01'], [n3, '08:55', '18:12'], [mgr, '07:45', '19:20'], [n4, '08:58', '17:50']].forEach(function (p) {
        st.attendance.push({
          id: U.uid('a'), userId: p[0].id, date: date2, in: p[1], out: p[2],
          note: '', updatedAt: Date.now()
        });
      });
    }
    var todayAtt = attOf(st, n1.id, today);
    if (!todayAtt && n1) st.attendance.push({ id: U.uid('a'), userId: n1.id, date: today, in: '07:55', out: '', note: '', updatedAt: Date.now() });

    /* 연차 */
    st.leaves = [
      { id: U.uid('l'), userId: n2.id, kind: '연차', from: U.addDays(today, 3), to: U.addDays(today, 3), days: 1, reason: '병원 진료', status: '승인', createdAt: Date.now() - 86400000 * 5, updatedAt: Date.now() - 86400000 * 4 },
      { id: U.uid('l'), userId: n1.id, kind: '연차', from: U.addDays(today, 1), to: U.addDays(today, 2), days: 2, reason: '가족 행사', status: '진행', createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000 }
    ];
    st.settings.seqDoc = 3;
    st.approvals = [
      {
        id: U.uid('ap'), docNo: '결재-2026-0001', kind: 'leave', title: n1.name + ' 연차 신청 (2일)',
        body: '가족 행사 참석', amount: 0, userId: n1.id, dept: n1.dept, leaveId: st.leaves[1].id,
        line: [{ userId: mgr.id, name: mgr.name, role: 'manager', status: '대기', at: null, comment: '' },
        { userId: dir.id, name: dir.name, role: 'director', status: '대기', at: null, comment: '' }],
        status: '진행', createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000
      },
      {
        id: U.uid('ap'), docNo: '결재-2026-0002', kind: 'purchase', title: '거즈·소독약 구매',
        body: '간호부 월 소모품 보충', amount: 186000, userId: n1.id, dept: n1.dept,
        line: [{ userId: mgr.id, name: mgr.name, role: 'manager', status: '승인', at: Date.now() - 86400000 * 2, comment: '확인' },
        { userId: dir.id, name: dir.name, role: 'director', status: '승인', at: Date.now() - 86400000, comment: '승인' }],
        status: '승인', createdAt: Date.now() - 86400000 * 3, updatedAt: Date.now() - 86400000
      },
      {
        id: U.uid('ap'), docNo: '결재-2026-0003', kind: 'expense', title: '2층 화장실 배관 수리',
        body: '누수 보수 공사', amount: 620000, userId: n4.id, dept: n4.dept,
        line: [{ userId: dir.id, name: dir.name, role: 'director', status: '대기', at: null, comment: '' }],
        status: '진행', createdAt: Date.now() - 3600000 * 5, updatedAt: Date.now() - 3600000 * 5
      }
    ];
    st.leaves[1].approvalId = st.approvals[0].id;

    st.notices = [
      { id: U.uid('n'), title: '[필독] 12월 화재대피 훈련 안내', body: '12월 18일(목) 오후 2시 전 직원 화재대피 훈련이 있습니다. 각 부서는 대피 반장을 지정해 주세요.', userId: admin.id, target: '전체', pin: true, publishAt: U.addDays(today, -2), createdAt: Date.now() - 86400000 * 2, updatedAt: Date.now() - 86400000 * 2 },
      { id: U.uid('n'), title: '연말정산 서류 제출', body: '12월 20일까지 원무팀으로 제출해 주세요.', userId: admin.id, target: '전체', pin: false, publishAt: U.addDays(today, -5), createdAt: Date.now() - 86400000 * 5, updatedAt: Date.now() - 86400000 * 5 },
      { id: U.uid('n'), title: '간호부 인수인계 시간 변경', body: '이번 주부터 인수인계는 오전 7시 30분에 시작합니다.', userId: mgr.id, target: '간호부', pin: true, publishAt: U.addDays(today, -1), createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000 }
    ];
    st.noticeReads = [{ id: U.uid('nr'), noticeId: st.notices[1].id, userId: n2.id, at: Date.now() - 3600000, updatedAt: Date.now() }];

    st.events = [
      { id: U.uid('e'), title: '월례 직원회의', date: U.addDays(today, 2), from: '16:00', to: '17:00', kind: '회의', dept: '전체', place: '대회의실', userId: admin.id, createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('e'), title: '소방 점검', date: U.addDays(today, 6), from: '10:00', to: '12:00', kind: '일정', dept: '전체', place: '본관', userId: n4.id, createdAt: Date.now(), updatedAt: Date.now() }
    ];

    st.meetings = [{
      id: U.uid('m'), roomId: st.rooms[0].id, title: '12월 간호부 회의', date: U.addDays(today, -3), from: '15:00', to: '16:00',
      userId: mgr.id, attendees: [mgr.id, n1.id], createdAt: Date.now(),
      minutes: {
        agenda: '1. 3교대 근무표 조정\n2. 신규 입원환자 간호계획',
        decision: '나이트 근무 인원을 2명으로 유지한다.',
        actions: [{ text: '근무표 수정본 게시', owner: mgr.id, due: U.addDays(today, 1) }]
      }
    }];
    st.surveys = [{
      id: U.uid('sv'), title: '직원 식당 만족도 조사', desc: '더 나은 식사를 위해 의견을 모읍니다.', userId: admin.id, anon: true, open: true, dept: '전체',
      questions: [
        { q: '전반적인 만족도', type: 'scale', options: ['1', '2', '3', '4', '5'] },
        { q: '개선이 필요한 점', type: 'multi', options: ['간이 부족', '메뉴 다양성', '위생', '배식 속도'] }
      ],
      createdAt: Date.now() - 86400000 * 4, updatedAt: Date.now() - 86400000 * 4
    }];
    var sv = st.surveys[0];
    [[4, ['메뉴 다양성']], [5, ['위생']], [3, ['간이 부족', '배식 속도']], [4, ['메뉴 다양성']]].forEach(function (v) {
      st.surveyVotes.push({ id: U.uid('vv'), surveyId: sv.id, userId: null, anonId: U.uid('an'), answers: [{ q: 0, v: String(v[0]) }, { q: 1, v: v[1] }], at: Date.now(), updatedAt: Date.now() });
    });

    st.voc = [
      { id: U.uid('v'), kind: '제안', title: '야간 근무 탕비실 간식 보충', body: '나이트 근무 때 먹을 간식이 자주 떨어집니다.', anon: true, userId: null, dept: '간호부', status: '접수', handler: '', replies: [], createdAt: Date.now() - 86400000 * 2, updatedAt: Date.now() - 86400000 * 2 },
      { id: U.uid('v'), kind: '민원', title: '엘리베이터 대기 시간', body: '오전 9시 무렵 엘리베이터 대기가 깁니다.', anon: false, userId: n2.id, dept: '물리치료실', status: '처리중', handler: n4.id, replies: [{ text: '점검 후 운행 속도를 조정하겠습니다.', userId: admin.id, at: Date.now() }], createdAt: Date.now() - 86400000 * 4, updatedAt: Date.now() - 86400000 * 2 }
    ];

    st.assets = [
      { id: U.uid('as'), name: '디지털 X-ray 촬영기', cat: '의료장비', dept: '원무팀', acquireDate: '2021-04-01', cost: 88000000, life: 8, salvage: 8000000, note: '본관 1층', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('as'), name: '전동식 병상(10개)', cat: '병동비품', dept: '간호부', acquireDate: '2022-09-15', cost: 12000000, life: 7, salvage: 1000000, note: '3층 병동', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('as'), name: '사무용 복합기', cat: '사무기기', dept: '원무팀', acquireDate: '2023-06-01', cost: 3200000, life: 5, salvage: 200000, note: '', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.expenses = [
      { id: U.uid('ex'), userId: n1.id, date: U.addDays(today, -3), item: '거즈·소독약', cat: '소모품', amount: 186000, dept: '간호부', memo: '월 보충', status: '승인', approvalId: st.approvals[1].id, createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('ex'), userId: n4.id, date: U.addDays(today, -1), item: '배관 수리비', cat: '수선비', amount: 620000, dept: '시설팀', memo: '누수 보수', status: '진행', approvalId: st.approvals[2].id, createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('ex'), userId: n3.id, date: U.addDays(today, -6), item: '식자재', cat: '식자재', amount: 780000, dept: '영양실', memo: '주간 식단', status: '승인', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.vehicles = [
      { id: U.uid('v1'), name: '스타렉스', plate: '82머 1234', kind: '구급·이송', insExp: U.addDays(today, 12), taxExp: '2027-01-31', inspectExp: U.addDays(today, 40), note: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('v2'), name: '포터', plate: '82사 5678', kind: '업무용', insExp: U.addDays(today, 120), taxExp: '2026-12-31', inspectExp: U.addDays(today, -5), note: '정기점검 필요', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.trips = [
      { id: U.uid('t'), vehicleId: st.vehicles[0].id, userId: n4.id, date: U.addDays(today, -2), purpose: '환자 이송', from: '한빛재활병원', to: '순천성가롤로병원', km: 24, cost: 6000, note: '', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.inventory = [
      { id: U.uid('i'), name: '일회용 장갑(M)', unit: '상자', cat: '소모품', qty: 3, minQty: 5, price: 12000, place: '물품창고', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('i'), name: '소독제(4L)', unit: '통', cat: '소독', qty: 8, minQty: 4, price: 18000, place: '물품창고', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('i'), name: '환자용 기저귀', unit: '포', cat: '소모품', qty: 120, minQty: 60, price: 800, place: '3층 병동', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.moves = [{ id: U.uid('mv'), itemId: st.inventory[0].id, type: '출고', qty: 2, date: U.addDays(today, -1), userId: n1.id, note: '병동 지급', createdAt: Date.now(), updatedAt: Date.now() }];

    /* 면허·자격 · 법정교육 · 장비 */
    st.certs = [
      { id: U.uid('c'), userId: n1.id, kind: '면허', name: '간호사 면허', no: '제000000호', issue: '2016-02-11', exp: U.addDays(today, 25), createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('c'), userId: n2.id, kind: '자격', name: '물리치료사 자격', no: '제000000호', issue: '2019-03-02', exp: U.addDays(today, 5), createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('c'), userId: n3.id, kind: '면허', name: '영양사 면허', no: '제000000호', issue: '2015-08-20', exp: U.addDays(today, -3), createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('c'), userId: mgr.id, kind: '면허', name: '간호사 면허', no: '제000000호', issue: '2012-02-11', exp: '2028-02-10', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    var names = ['개인정보보호 교육', '요양급여 부정수급 예방', '감염관리 교육', '성희롱 예방 교육'];
    st.training = [];
    [n1, n2, n3, n4, mgr].forEach(function (u) {
      names.forEach(function (nm, i) {
        var done = (u.id.charCodeAt(u.id.length - 1) + i) % 4 !== 0;
        st.training.push({
          id: U.uid('tr'), userId: u.id, name: nm, year: new Date().getFullYear(),
          doneAt: done ? '2026-' + U.pad(((i * 3) % 11) + 1) + '-15' : '', hours: done ? 2 : 0,
          exp: done ? '2027-' + U.pad(((i * 3) % 11) + 1) + '-15' : U.addDays(today, 20),
          createdAt: Date.now(), updatedAt: Date.now()
        });
      });
    });
    st.equipment = [
      { id: U.uid('eq'), name: '자동심장충격기(AED) 본관 1층', dept: '원무팀', kind: '점검', lastAt: '2026-06-10', cycleMonths: 12, exp: U.addDays(today, 18), createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('eq'), name: '체온계 교정 (10개)', dept: '간호부', kind: '교정', lastAt: '2025-12-20', cycleMonths: 12, exp: U.addDays(today, 4), createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('eq'), name: '휠체어 안전점검', dept: '물리치료실', kind: '점검', lastAt: '2026-09-01', cycleMonths: 6, exp: U.addDays(today, 60), createdAt: Date.now(), updatedAt: Date.now() }
    ];
    st.beds = [
      { id: U.uid('b'), no: '301', room: '3인실', state: '입원', initials: '김O수', note: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('b'), no: '302', room: '3인실', state: '빈 병상', initials: '', note: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('b'), no: '303', room: '2인실', state: '입원', initials: '이O희', note: '재활치료', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('b'), no: '304', room: '2인실', state: '격리', initials: '박O민', note: '접촉주의', createdAt: Date.now(), updatedAt: Date.now() },
      { id: U.uid('b'), no: '305', room: '1인실', state: '빈 병상', initials: '', note: '', createdAt: Date.now(), updatedAt: Date.now() }
    ];
    return normalize(st);
  }

  HH.Data = {
    ROLES: ROLES, SHIFT: SHIFT, KINDS: KINDS, DEFAULT_DEPTS: DEFAULT_DEPTS, ARRAYS: ARRAYS,
    emptyState: emptyState, normalize: normalize, demoState: demoState,
    user: user, userName: userName, activeUsers: activeUsers, depts: depts,
    shiftOf: shiftOf, shiftTime: shiftTime,
    leaveGrant: leaveGrant, leaveUsed: leaveUsed, leavePending: leavePending, leaveLeft: leaveLeft,
    workedMinutes: workedMinutes, weekMinutes: weekMinutes, attOf: attOf,
    depreciation: depreciation, approvalLine: approvalLine, currentStep: currentStep,
    canApprove: canApprove, pendingFor: pendingFor,
    scopeDept: scopeDept, inScope: inScope, isManager: isManager, isBoss: isBoss,
    expiring: expiring, mergeStates: mergeStates, tombstone: tombstone, keyOf: keyOf
  };
})(window);
