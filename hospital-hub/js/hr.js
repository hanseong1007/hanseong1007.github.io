/* ============================================================
   병원 통합그룹웨어 — hr.js
   🗓️ 근무·연차 — 3교대 근무표(부서장 편집) · 출퇴근 · 연차 신청
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function month() { return UI.month || (UI.month = U.thisMonth()); }
  function sub() { return UI.sub.shift || 'mine'; }

  /* ---------------- 출퇴근 ---------------- */
  async function clockIn() {
    var s = st(), u = me(), today = U.todayStr();
    var rec = D.attOf(s, u.id, today);
    if (rec && rec.in) throw new Error('이미 출근했습니다 (' + rec.in + ')');
    var now = U.nowHM();
    if (!rec) {
      rec = { id: U.uid('a'), userId: u.id, date: today, in: now, out: '', note: '', updatedAt: Date.now() };
      s.attendance.push(rec);
    } else { rec.in = now; rec.updatedAt = Date.now(); }
    var code = D.shiftOf(s, u.id, today);
    var sh = D.shiftTime(s, code);
    var late = '';
    if (sh && sh.from) {
      var diff = U.timeToMin(now) - U.timeToMin(sh.from);
      if (diff > 10) late = ' (지각 ' + diff + '분)';
    }
    HH.Auth.log('출근', { text: now + late });
    HH.Store.touch();
    await HH.Store.saveNow();
    HH.toast('출근 ' + now + late, late ? 'bad' : 'ok');
    return rec;
  }
  async function clockOut() {
    var s = st(), u = me(), today = U.todayStr();
    var rec = D.attOf(s, u.id, today);
    if (!rec || !rec.in) throw new Error('출근 기록이 없습니다. 먼저 출근을 눌러 주세요.');
    if (rec.out) throw new Error('이미 퇴근했습니다 (' + rec.out + ')');
    var now = U.nowHM();
    rec.out = now;
    rec.updatedAt = Date.now();
    var mins = D.workedMinutes(rec);
    var code = D.shiftOf(s, u.id, today);
    var sh = D.shiftTime(s, code);
    var over = 0;
    if (sh && sh.from && sh.to) {
      var std = U.timeToMin(sh.to) - U.timeToMin(sh.from);
      if (std < 0) std += 1440;
      over = mins - std;
    }
    if (over > 60) {
      rec.note = ((rec.note ? rec.note + ' / ' : '') + '초과근무 ' + Math.round(over / 60 * 10) / 10 + '시간');
    }
    var wk = D.weekMinutes(s, u.id, today);
    var limit = Number(s.settings.weeklyLimit || 52) * 60;
    HH.Auth.log('퇴근', { text: now + ' · ' + Math.round(mins / 6) / 10 + '시간' });
    HH.Store.touch();
    await HH.Store.saveNow();
    if (wk > limit) HH.toast('퇴근 ' + now + ' · 이번 주 ' + (Math.round(wk / 6) / 10) + '시간 — 주 ' + s.settings.weeklyLimit + '시간을 넘었습니다', 'bad');
    else if (rec.note) HH.toast('퇴근 ' + now + ' · ' + rec.note, 'ok');
    else HH.toast('퇴근 ' + now, 'ok');
    return rec;
  }

  /* ---------------- 연차 신청 ---------------- */
  function leaveRequest(kindDefault) {
    var s = st(), u = me();
    var left = D.leaveLeft(s, u);
    HH.form({
      title: '연차 신청',
      intro: '남은 연차 <b>' + left + '일</b> · 부서장 → 원장 순서로 결재합니다.',
      fields: [
        { k: 'kind', label: '종류', type: 'select', options: ['연차', '반차', '병가', '공가', '특별휴가'], value: kindDefault || '연차' },
        { k: 'from', label: '시작일', type: 'date', value: U.addDays(U.todayStr(), 1), required: true, half: true },
        { k: 'to', label: '끝나는 날', type: 'date', value: U.addDays(U.todayStr(), 1), required: true, half: true },
        { k: 'reason', label: '사유', type: 'textarea', rows: 2, required: true, ph: '예) 병원 진료, 가족 행사' }
      ],
      submitLabel: '신청하기',
      onSubmit: async function (v) {
        if (U.dayDiff(v.from, v.to) < 0) return '끝나는 날이 시작일보다 빠릅니다.';
        var days = U.dayDiff(v.from, v.to) + 1;
        if (v.kind === '반차') days = 0.5;
        if ((v.kind === '연차' || v.kind === '반차') && days > D.leaveLeft(st(), u)) return '남은 연차(' + D.leaveLeft(st(), u) + '일)보다 많이 신청했습니다.';
        var leave = {
          id: U.uid('l'), userId: u.id, kind: v.kind, from: v.from, to: v.to, days: days,
          reason: v.reason, status: '진행', createdAt: Date.now(), updatedAt: Date.now()
        };
        st().leaves.push(leave);
        var ap = await HH.Appr.create({
          kind: 'leave', title: u.name + ' ' + v.kind + ' 신청 (' + days + '일)',
          body: v.reason + ' · ' + v.from + (v.to !== v.from ? ' ~ ' + v.to : ''),
          amount: 0, leaveId: leave.id
        });
        leave.approvalId = ap ? ap.id : null;
        if (ap && ap.status === '승인') { leave.status = '승인'; }
        await HH.Store.saveNow();
        HH.toast('연차를 신청했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  async function cancelLeave(l) {
    if (!(await HH.confirm('이 연차 신청을 취소할까요?', '취소하기'))) return;
    l.status = '취소';
    l.updatedAt = Date.now();
    if (l.approvalId) {
      var ap = st().approvals.filter(function (a) { return a.id === l.approvalId; })[0];
      if (ap && ap.status === '진행') { ap.status = '취소'; ap.updatedAt = Date.now(); }
    }
    HH.Store.touch();
    await HH.Store.saveNow();
    UI.rerender();
    HH.toast('취소했습니다');
  }

  /* ---------------- 근무표 편집 ---------------- */
  var CYCLE = ['', 'D', 'E', 'N', 'O'];
  async function cycleShift(userId, date) {
    var s = st();
    var cur = D.shiftOf(s, userId, date);
    var next = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
    var rec = s.shifts.filter(function (x) { return x.userId === userId && x.date === date; })[0];
    if (!next) {
      if (rec) { rec.deleted = true; rec.updatedAt = Date.now(); D.tombstone(s, 'shifts', rec); }
      s.shifts = s.shifts.filter(function (x) { return !(x.userId === userId && x.date === date); });
    } else if (rec) {
      rec.code = next; rec.updatedAt = Date.now();
    } else {
      s.shifts.push({
        id: U.uid('s'), userId: userId, dept: (D.user(s, userId) || {}).dept, date: date,
        code: next, month: U.monthOf(date), updatedAt: Date.now()
      });
    }
    HH.Store.touch();
    await HH.Store.saveNow();
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.shift = {};

  V.render = function () {
    var s = st(), u = me();
    var tabs = [['mine', '내 근무'], ['table', '근무표'], ['att', '출퇴근'], ['leave', '연차']];
    var h = '<div class="page-head"><div><h2>🗓️ 근무·연차</h2><div class="sub">3교대 근무표 · 출퇴근 · 연차 신청과 결재</div></div></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    if (sub() === 'mine') h += viewMine();
    else if (sub() === 'table') h += viewTable();
    else if (sub() === 'att') h += viewAtt();
    else h += viewLeave();
    return h;
  };

  function monthBar() {
    return '<div class="cal-head" style="border:0;background:#fff;padding:0 0 10px">' +
      '<button class="btn sm ghost" data-month="-1">‹</button>' +
      '<div class="m">' + U.monthLabel(month()) + '</div>' +
      '<button class="btn sm ghost" data-month="1">›</button>' +
      '<button class="btn sm soft" data-month="0">이번 달</button></div>';
  }

  function miniShiftGrid(userId) {
    var s = st(), m = month(), dim = U.daysInMonth(m);
    var first = U.parseYmd(m + '-01');
    var pad = first.getDay();
    var cells = [];
    for (var i = 0; i < pad; i++) cells.push('<div class="cal-cell out"></div>');
    for (var d = 1; d <= dim; d++) {
      var date = m + '-' + U.pad(d);
      var code = D.shiftOf(s, userId, date);
      var w = U.weekOf(date);
      var todayCls = date === U.todayStr() ? ' today' : '';
      var sunCls = w === '일' ? ' sun' : '';
      var sh = D.shiftTime(s, code);
      cells.push('<div class="cal-cell' + todayCls + sunCls + '"><div class="d">' + d + '</div>' +
        (code ? '<span class="chip ' + (code === 'O' ? 'gray' : 'brand') + '" style="font-size:9.5px;padding:1px 5px">' + code + (code !== 'O' && sh ? ' ' + sh.from : '') + '</span>' : '') + '</div>');
    }
    return '<div class="cal"><div class="cal-grid">' +
      U.WEEKS.map(function (w, i) { return '<div class="wd' + (i === 0 ? ' sun' : '') + '">' + w + '</div>'; }).join('') +
      cells.join('') + '</div></div>';
  }

  function viewMine() {
    var s = st(), u = me();
    var today = U.todayStr();
    var code = D.shiftOf(s, u.id, today);
    var sh = D.shiftTime(s, code);
    var monthShifts = s.shifts.filter(function (x) { return x.userId === u.id && U.monthOf(x.date) === month(); });
    var counted = {};
    monthShifts.forEach(function (x) { counted[x.code] = (counted[x.code] || 0) + 1; });
    var next7 = [];
    for (var i = 0; i < 7; i++) {
      var d = U.addDays(today, i);
      next7.push({ date: d, code: D.shiftOf(s, u.id, d) });
    }
    var h = monthBar();
    h += '<div class="card"><div class="card-h"><h3>오늘 근무</h3><span class="spacer"></span>' +
      (sh ? '<span class="chip brand">' + code + ' ' + esc(sh.label) + (sh.from ? ' ' + sh.from + '~' + sh.to : '') + '</span>' : '<span class="chip gray">근무표 없음</span>') +
      '</div><div class="row" style="border:0;padding:0">' +
      '<div class="grow tiny muted">이번 달 ' +
      ['D', 'E', 'N', 'O'].map(function (k) { return k + ' ' + (counted[k] || 0); }).join(' · ') + '</div>' +
      '</div></div>';
    h += '<div class="card"><div class="card-h"><h3>' + U.monthLabel(month()) + ' 내 근무표</h3></div>' + miniShiftGrid(u.id) +
      '<div class="shift-legend"><span><i style="background:#e3f1fb"></i>D 데이 07-19</span><span><i style="background:#f3ecfb"></i>E 이브닝 15-23</span><span><i style="background:#e6e9f5"></i>N 나이트 23-07</span><span><i style="background:#f2f5f7"></i>O 휴무</span></div></div>';
    h += '<div class="card"><div class="card-h"><h3>앞으로 7일</h3></div><div class="list">' + next7.map(function (x) {
      var st2 = D.shiftTime(s, x.code);
      return '<div class="row"><div class="grow"><div class="t">' + U.dayLabel(x.date) + (x.date === today ? ' · 오늘' : '') + '</div>' +
        '<div class="s">' + (st2 ? esc(st2.label) + (st2.from ? ' ' + st2.from + '~' + st2.to : '') : '근무표 없음') + '</div></div>' +
        '<div class="aside">' + (x.code ? '<span class="chip ' + (x.code === 'O' ? 'gray' : 'brand') + '">' + x.code + '</span>' : '') + '</div></div>';
    }).join('') + '</div></div>';
    return h;
  }

  function viewTable() {
    var s = st(), u = me();
    var canEdit = D.isManager(u);
    var deptSel = UI.sub.shiftDept || (D.isBoss(u) ? '전체' : u.dept);
    if (!D.isBoss(u)) deptSel = u.dept;
    var users = D.activeUsers(s).filter(function (x) { return deptSel === '전체' ? true : x.dept === deptSel; })
      .sort(function (a, b) { return (D.ROLES[a.role].order) - (D.ROLES[b.role].order); });
    var m = month(), dim = U.daysInMonth(m);
    var h = monthBar();
    h += '<div class="card tight">';
    h += '<div class="btnrow" style="margin-bottom:10px">' +
      (D.isBoss(u) ? '<select id="shiftDept" style="padding:8px 10px;border:1px solid var(--line);border-radius:10px">' +
        ['전체'].concat(D.depts(s)).map(function (d) { return '<option' + (d === deptSel ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') + '</select>' : '<span class="chip brand">' + esc(u.dept) + '</span>') +
      (canEdit ? '<button class="btn soft sm" id="shiftCopy">지난달 근무표 복사</button>' : '<span class="chip gray">보기 전용</span>') +
      '</div>';
    h += '<div class="shift-grid"><table><thead><tr><th class="me">이름</th>' +
      Array.apply(null, Array(dim)).map(function (_, i) {
        var date = m + '-' + U.pad(i + 1);
        var w = U.weekOf(date);
        return '<th class="' + (w === '일' || w === '토' ? 'wk' : '') + '">' + (i + 1) + '<br><span style="font-size:9px">' + w + '</span></th>';
      }).join('') + '</tr></thead><tbody>';
    users.forEach(function (x) {
      h += '<tr><td class="me">' + esc(x.name) + '<br><span class="tiny muted">' + esc(x.dept) + '</span></td>';
      for (var d = 1; d <= dim; d++) {
        var date2 = m + '-' + U.pad(d);
        var code = D.shiftOf(s, x.id, date2);
        h += '<td><button class="sft ' + (code || '') + (date2 === U.todayStr() ? ' today' : '') + '" ' +
          (canEdit ? 'data-shift="' + x.id + '|' + date2 + '"' : 'disabled') + '>' + (code || '·') + '</button></td>';
      }
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<p class="tiny muted" style="margin:8px 0 0">' + (canEdit ? '칸을 누르면 D → E → N → O → 지움 순서로 바뀝니다. 바로 저장됩니다.' : '부서장·관리자만 고칠 수 있습니다.') + '</p>';
    h += '</div>';
    return h;
  }

  function viewAtt() {
    var s = st(), u = me(), today = U.todayStr();
    var rec = D.attOf(s, u.id, today);
    var wk = D.weekMinutes(s, u.id, today);
    var limit = Number(s.settings.weeklyLimit || 52) * 60;
    var pct = Math.min(100, Math.round(wk / limit * 100));
    var m = month();
    var mine = s.attendance.filter(function (a) { return a.userId === u.id && U.monthOf(a.date) === m; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
    var h = '<div class="card"><div class="card-h"><h3>오늘 출퇴근</h3><span class="spacer"></span>' +
      (rec && rec.in ? '<span class="chip ok">출근 ' + esc(rec.in) + '</span>' : '') +
      (rec && rec.out ? '<span class="chip gray">퇴근 ' + esc(rec.out) + '</span>' : '') + '</div>';
    h += '<div class="btnrow">' +
      '<button class="btn ok big" data-clock="in"' + (rec && rec.in ? ' disabled' : '') + ' style="flex:1">🟢 출근</button>' +
      '<button class="btn primary big" data-clock="out"' + (!rec || !rec.in || rec.out ? ' disabled' : '') + ' style="flex:1">🔵 퇴근</button>' +
      '</div>';
    if (rec && rec.out) h += '<p class="small muted" style="margin:8px 0 0">오늘 근무 ' + (Math.round(D.workedMinutes(rec) / 6) / 10) + '시간' + (rec.note ? ' · ' + esc(rec.note) : '') + '</p>';
    h += '<div style="margin-top:12px"><div class="card-h" style="margin-bottom:6px"><h3 style="font-size:13px">이번 주 근무</h3><span class="spacer"></span><span class="small ' + (wk > limit ? 'strong' : 'muted') + '">' + (Math.round(wk / 6) / 10) + ' / ' + s.settings.weeklyLimit + '시간</span></div>' +
      '<div class="bar ' + (wk > limit ? 'bad' : pct > 85 ? 'warn' : 'ok') + '"><i style="width:' + Math.min(100, pct) + '%"></i></div>' +
      (wk > limit ? '<p class="tiny" style="color:var(--bad);margin:6px 0 0">주 ' + s.settings.weeklyLimit + '시간을 넘었습니다. 근무표를 조정해 주세요.</p>' : '') + '</div>';
    h += '</div>';
    h += '<div class="card"><div class="card-h"><h3>' + U.monthLabel(m) + ' 출퇴근 기록</h3><span class="spacer"></span>' +
      '<button class="btn sm ghost" id="attCsv">CSV</button></div>';
    h += HH.table({
      cols: [
        { k: 'date', label: '날짜', fmt: function (r) { return U.dayLabel(r.date); } },
        { k: 'code', label: '근무', fmt: function (r) { return D.shiftOf(s, u.id, r.date) || '-'; } },
        { k: 'in', label: '출근' },
        { k: 'out', label: '퇴근' },
        { k: 'h', label: '근무시간', cls: 'num', fmt: function (r) { var mm = D.workedMinutes(r); return mm ? (Math.round(mm / 6) / 10) + 'h' : '-'; } },
        { k: 'note', label: '비고', fmt: function (r) { return r.note || ''; } }
      ],
      rows: mine, empty: '이번 달 출퇴근 기록이 없습니다', emptyIcon: '🕐',
      emptyHint: '출근 버튼을 누르면 기록이 쌓입니다.'
    });
    h += '</div>';
    if (D.isManager(u)) {
      var deptUsers = D.activeUsers(s).filter(function (x) { return D.inScope(u, x.dept); });
      var rows = [];
      deptUsers.forEach(function (x) {
        var recs = s.attendance.filter(function (a) { return a.userId === x.id && U.monthOf(a.date) === m; });
        var mins = U.sum(recs, function (a) { return D.workedMinutes(a); });
        var late = recs.filter(function (a) {
          var sh = D.shiftTime(s, D.shiftOf(s, x.id, a.date));
          return sh && sh.from && a.in && (U.timeToMin(a.in) - U.timeToMin(sh.from)) > 10;
        }).length;
        rows.push({ name: x.name, dept: x.dept, days: recs.length, hours: Math.round(mins / 6) / 10, late: late, left: D.leaveLeft(s, x) });
      });
      h += '<div class="card"><div class="card-h"><h3>부서 출퇴근 요약</h3><span class="spacer"></span><button class="btn sm ghost" id="attAllCsv">CSV</button></div>' +
        HH.table({
          cols: [
            { k: 'name', label: '이름' }, { k: 'dept', label: '부서' },
            { k: 'days', label: '출근일', cls: 'num' }, { k: 'hours', label: '시간', cls: 'num' },
            { k: 'late', label: '지각', cls: 'num', fmt: function (r) { return r.late ? '<span class="chip bad">' + r.late + '</span>' : '0'; }, raw: true },
            { k: 'left', label: '연차 잔여', cls: 'num' }
          ], rows: rows, empty: '자료가 없습니다'
        }) + '</div>';
    }
    return h;
  }

  function viewLeave() {
    var s = st(), u = me();
    var left = D.leaveLeft(s, u);
    var grant = D.leaveGrant(s, u);
    var used = D.leaveUsed(s, u.id);
    var rows = s.leaves.filter(function (l) { return l.userId === u.id || D.isManager(u) && D.inScope(u, (D.user(s, l.userId) || {}).dept); })
      .sort(function (a, b) { return String(b.from).localeCompare(String(a.from)); });
    var h = '<div class="card"><div class="card-h"><h3>내 연차</h3><span class="spacer"></span>' +
      '<button class="btn primary sm" id="btnLeaveReq">+ 연차 신청</button></div>' +
      '<div class="grid three" style="gap:8px">' +
      '<div class="tile"><span class="t-l">부여</span><span class="t-n">' + grant + '</span><span class="t-l">일</span></div>' +
      '<div class="tile"><span class="t-l">사용</span><span class="t-n">' + used + '</span><span class="t-l">일</span></div>' +
      '<div class="tile"><span class="t-l">남음</span><span class="t-n" style="color:var(--brand)">' + left + '</span><span class="t-l">일</span></div>' +
      '</div></div>';
    h += '<div class="card"><div class="card-h"><h3>연차 기록</h3></div>' +
      HH.table({
        cols: [
          { k: 'name', label: '이름', fmt: function (r) { return D.userName(s, r.userId); }, w: '64px' },
          { k: 'kind', label: '종류' },
          { k: 'from', label: '기간', fmt: function (r) { return r.from + (r.to !== r.from ? ' ~ ' + r.to.slice(5) : ''); } },
          { k: 'days', label: '일', cls: 'num' },
          { k: 'status', label: '상태', fmt: function (r) { return statusChip(r.status); } },
          { k: 'act', label: '', fmt: function (r) {
            return r.userId === u.id && r.status === '진행' ? '<button class="btn sm ghost" data-cancel="' + r.id + '">취소</button>' : '';
          }, raw: true }
        ],
        rows: rows, empty: '연차 기록이 없습니다', emptyIcon: '🌴', emptyHint: '+ 연차 신청으로 시작해 보세요.'
      }) + '</div>';
    return h;
  }

  function statusChip(s2) {
    var map = { '승인': 'ok', '진행': 'warn', '반려': 'bad', '취소': 'gray' };
    return '<span class="chip ' + (map[s2] || 'gray') + '">' + esc(s2) + '</span>';
  }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.shift = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    $$('[data-month]', el).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-month');
        UI.month = k === '0' ? U.thisMonth() : U.addMonths(month(), Number(k));
        UI._keepScroll = true; UI.rerender();
      };
    });
    $$('[data-clock]', el).forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try { if (b.getAttribute('data-clock') === 'in') await clockIn(); else await clockOut(); UI.rerender(); }
        catch (e) { HH.toast(e.message || '기록하지 못했습니다', 'bad'); b.disabled = false; }
      };
    });
    $$('[data-shift]', el).forEach(function (b) {
      b.onclick = async function () {
        var p = b.getAttribute('data-shift').split('|');
        await cycleShift(p[0], p[1]);
        b.blur();
        UI._keepScroll = true; UI.rerender();
      };
    });
    var sd = $('#shiftDept', el);
    if (sd) sd.onchange = function () { UI.sub.shiftDept = sd.value; UI._keepScroll = true; UI.rerender(); };
    var cp = $('#shiftCopy', el);
    if (cp) cp.onclick = async function () {
      if (!(await HH.confirm('지난달 근무표를 이번 달에 그대로 복사할까요? (같은 날짜 숫자로 옮깁니다)', '복사'))) return;
      var s = st(), prev = U.addMonths(month(), -1), dim = U.daysInMonth(month());
      var deptSel = D.isBoss(me()) ? (UI.sub.shiftDept || '전체') : me().dept;
      var users = D.activeUsers(s).filter(function (x) { return deptSel === '전체' || x.dept === deptSel; });
      var n = 0;
      users.forEach(function (x) {
        for (var d = 1; d <= dim; d++) {
          var code = D.shiftOf(st(), x.id, prev + '-' + U.pad(d));
          if (!code) continue;
          var date = month() + '-' + U.pad(d);
          var rec = s.shifts.filter(function (y) { return y.userId === x.id && y.date === date; })[0];
          if (rec) { rec.code = code; rec.updatedAt = Date.now(); }
          else s.shifts.push({ id: U.uid('s'), userId: x.id, dept: x.dept, date: date, code: code, month: month(), updatedAt: Date.now() });
          n++;
        }
      });
      HH.Store.touch(); await HH.Store.saveNow();
      HH.toast(n + '칸을 복사했습니다', 'ok');
      UI.rerender();
    };
    var bt = $('#btnLeaveReq', el);
    if (bt) bt.onclick = function () { leaveRequest(); };
    $$('[data-cancel]', el).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var l = st().leaves.filter(function (x) { return x.id === b.getAttribute('data-cancel'); })[0];
        if (l) cancelLeave(l);
      };
    });
    var csv1 = $('#attCsv', el);
    if (csv1) csv1.onclick = function () {
      var s2 = st(), u2 = me(), m2 = month();
      var rows = s2.attendance.filter(function (a) { return a.userId === u2.id && U.monthOf(a.date) === m2; });
      HH.csv('출퇴근기록', [{ k: 'date', label: '날짜' }, { k: 'in', label: '출근' }, { k: 'out', label: '퇴근' }, { k: 'note', label: '비고' }], rows);
    };
    var csv2 = $('#attAllCsv', el);
    if (csv2) csv2.onclick = function () {
      var s3 = st(), u3 = me(), m3 = month();
      var out = [];
      D.activeUsers(s3).filter(function (x) { return D.inScope(u3, x.dept); }).forEach(function (x) {
        s3.attendance.filter(function (a) { return a.userId === x.id && U.monthOf(a.date) === m3; }).forEach(function (a) {
          out.push({ name: x.name, dept: x.dept, date: a.date, in: a.in, out: a.out, note: a.note });
        });
      });
      HH.csv('부서출퇴근', [{ k: 'name', label: '이름' }, { k: 'dept', label: '부서' }, { k: 'date', label: '날짜' }, { k: 'in', label: '출근' }, { k: 'out', label: '퇴근' }, { k: 'note', label: '비고' }], out);
    };
  };

  HH.HR = {
    clockIn: clockIn, clockOut: clockOut, leaveRequest: leaveRequest, cycleShift: cycleShift,
    month: month, statusChip: statusChip
  };
})(window);
