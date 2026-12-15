/* ============================================================
   병원 통합그룹웨어 — biz.js
   📊 경영 — 인건비 추정 · 경비 · 부서별 근태 요약 · A4 경영보고서
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function month() { return UI.month || (UI.month = U.thisMonth()); }

  function laborRows(m) {
    var s = st();
    var wage = Number(s.settings.hourlyWage || 12000);
    return D.activeUsers(s).map(function (u) {
      var recs = s.attendance.filter(function (a) { return a.userId === u.id && U.monthOf(a.date) === m; });
      var mins = U.sum(recs, function (a) { return D.workedMinutes(a); });
      var shiftDays = s.shifts.filter(function (x) { return x.userId === u.id && U.monthOf(x.date) === m && x.code && x.code !== 'O'; }).length;
      var estHours = mins ? mins / 60 : shiftDays * 11;
      var late = recs.filter(function (a) {
        var sh = D.shiftTime(s, D.shiftOf(s, u.id, a.date));
        return sh && sh.from && a.in && (U.timeToMin(a.in) - U.timeToMin(sh.from)) > 10;
      }).length;
      return {
        id: u.id, name: u.name, dept: u.dept, role: u.role,
        days: recs.length, hours: Math.round(estHours * 10) / 10, late: late,
        cost: Math.round(estHours * wage), basis: mins ? '출퇴근' : (shiftDays ? '근무표' : '자료없음')
      };
    });
  }

  function expenseByCat(m) {
    var s = st();
    var rows = s.expenses.filter(function (e) { return U.monthOf(e.date) === m && e.status !== '반려'; });
    var g = U.groupBy(rows, function (r) { return r.cat || '기타'; });
    return Object.keys(g).map(function (k) { return { cat: k, amount: U.sum(g[k], function (r) { return r.amount; }), n: g[k].length }; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }

  var V = UI.View.biz = {};
  V.render = function () {
    var s = st(), u = me(), m = month();
    if (!D.isBoss(u)) {
      return '<div class="page-head"><div><h2>📊 경영</h2></div></div>' +
        '<div class="card"><div class="empty"><div class="empty-ic">🔒</div><div class="empty-t">원장·관리자만 볼 수 있는 화면입니다</div>' +
        '<div class="empty-h">인건비·경비 요약은 병원 전체 자료를 봐야 해서 열람을 제한했습니다.</div></div></div>';
    }
    var labor = laborRows(m);
    var totalWage = U.sum(labor, function (r) { return r.cost; });
    var totalHours = U.sum(labor, function (r) { return r.hours; });
    var exps = expenseByCat(m);
    var totalExp = U.sum(exps, function (r) { return r.amount; });
    var byDept = U.groupBy(labor, function (r) { return r.dept; });
    var deptRows = Object.keys(byDept).map(function (d) {
      var list = byDept[d];
      return {
        dept: d, people: list.length, hours: Math.round(U.sum(list, function (r) { return r.hours; }) * 10) / 10,
        cost: U.sum(list, function (r) { return r.cost; }), late: U.sum(list, function (r) { return r.late; }),
        exp: U.sum(st().expenses.filter(function (e) { return e.dept === d && U.monthOf(e.date) === m && e.status !== '반려'; }), function (e) { return e.amount; })
      };
    }).sort(function (a, b) { return b.cost - a.cost; });

    var h = '<div class="page-head"><div><h2>📊 경영</h2><div class="sub">' + U.monthLabel(m) + ' · 인건비와 경비 요약</div></div>' +
      '<div class="spacer"></div><button class="btn ghost" id="bizPrint">🖨️ A4 보고서</button></div>';
    h += '<div class="cal-head" style="border:0;background:#fff;padding:0 0 10px">' +
      '<button class="btn sm ghost" data-month="-1">‹</button><div class="m">' + U.monthLabel(m) + '</div>' +
      '<button class="btn sm ghost" data-month="1">›</button><button class="btn sm soft" data-month="0">이번 달</button></div>';

    h += '<div class="grid three">' +
      '<div class="tile"><span class="t-l">인건비 추정</span><span class="t-n" style="font-size:17px">' + U.won(totalWage) + '</span><span class="t-l">' + Math.round(totalHours) + '시간</span></div>' +
      '<div class="tile"><span class="t-l">경비</span><span class="t-n" style="font-size:17px">' + U.won(totalExp) + '</span><span class="t-l">' + exps.length + '개 항목</span></div>' +
      '<div class="tile"><span class="t-l">사람</span><span class="t-n">' + labor.length + '</span><span class="t-l">명</span></div>' +
      '</div>';

    /* 부서별 인건비 막대 */
    h += '<div class="card"><div class="card-h"><h3>부서별 인건비</h3><span class="spacer"></span><span class="tiny muted">시급 ' + U.won(s.settings.hourlyWage) + ' 기준</span></div>';
    var maxCost = Math.max.apply(null, deptRows.map(function (r) { return r.cost; }).concat([1]));
    h += deptRows.length ? '<div class="bars">' + deptRows.map(function (r) {
      return '<div class="b-row"><div class="bl">' + esc(r.dept) + '</div><div class="bar"><i style="width:' + Math.round(r.cost / maxCost * 100) + '%"></i></div>' +
        '<div class="right small">' + U.fmt(r.cost) + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-t">자료가 없습니다</div></div>';
    h += '</div>';

    /* 경비 항목 */
    h += '<div class="card"><div class="card-h"><h3>경비 항목</h3></div>';
    var maxExp = Math.max.apply(null, exps.map(function (r) { return r.amount; }).concat([1]));
    h += exps.length ? '<div class="bars">' + exps.map(function (r) {
      return '<div class="b-row"><div class="bl">' + esc(r.cat) + '</div><div class="bar warn"><i style="width:' + Math.round(r.amount / maxExp * 100) + '%"></i></div>' +
        '<div class="right small">' + U.fmt(r.amount) + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-t">이번 달 경비가 없습니다</div></div>';
    h += '</div>';

    /* 최근 6개월 경비 추이 */
    h += '<div class="card"><div class="card-h"><h3>최근 6개월 경비</h3></div><div class="vbar">';
    var months = [];
    for (var i = 5; i >= 0; i--) months.push(U.addMonths(m, -i));
    var max6 = 1;
    var series = months.map(function (mm) {
      var v = U.sum(st().expenses.filter(function (e) { return U.monthOf(e.date) === mm && e.status !== '반려'; }), function (e) { return e.amount; });
      if (v > max6) max6 = v;
      return { m: mm, v: v };
    });
    series.forEach(function (x) {
      h += '<div title="' + U.monthLabel(x.m) + ' ' + U.won(x.v) + '"><span class="tiny">' + (x.v ? Math.round(x.v / 10000) + '만' : '') + '</span>' +
        '<div class="vb" style="height:' + Math.max(3, Math.round(x.v / max6 * 92)) + '%"></div><span class="vl">' + Number(x.m.slice(5)) + '월</span></div>';
    });
    h += '</div></div>';

    /* 부서별 근태·경비 표 */
    h += '<div class="card"><div class="card-h"><h3>부서별 요약</h3><span class="spacer"></span><button class="btn sm ghost" id="bizCsv">CSV</button></div>' +
      HH.table({
        cols: [
          { k: 'dept', label: '부서' },
          { k: 'people', label: '인원', cls: 'num' },
          { k: 'hours', label: '근무시간', cls: 'num' },
          { k: 'cost', label: '인건비 추정', cls: 'num', fmt: function (r) { return U.fmt(r.cost); } },
          { k: 'late', label: '지각', cls: 'num' },
          { k: 'exp', label: '경비', cls: 'num', fmt: function (r) { return U.fmt(r.exp); } }
        ],
        rows: deptRows, empty: '자료가 없습니다'
      }) + '</div>';

    /* 개인별 */
    h += '<div class="card"><div class="card-h"><h3>직원별 인건비 추정</h3></div>' +
      HH.table({
        cols: [
          { k: 'name', label: '이름', fmt: function (r) { return '<b>' + esc(r.name) + '</b><div class="tiny muted">' + esc(r.dept) + '</div>'; }, raw: true },
          { k: 'days', label: '출근', cls: 'num' },
          { k: 'hours', label: '시간', cls: 'num' },
          { k: 'basis', label: '근거', fmt: function (r) { return '<span class="chip gray">' + esc(r.basis) + '</span>'; }, raw: true },
          { k: 'cost', label: '인건비', cls: 'num', fmt: function (r) { return U.fmt(r.cost); } }
        ],
        rows: labor, empty: '자료가 없습니다'
      }) + '<p class="tiny muted" style="margin:8px 0 0">출퇴근 기록이 있으면 실제 시간, 없으면 근무표로 추정합니다. 관리자 → 병원 설정에서 시급을 바꿀 수 있습니다.</p></div>';
    return h;
  };

  function printReport() {
    var s = st(), m = month();
    var labor = laborRows(m);
    var totalWage = U.sum(labor, function (r) { return r.cost; });
    var totalHours = U.sum(labor, function (r) { return r.hours; });
    var exps = expenseByCat(m);
    var totalExp = U.sum(exps, function (r) { return r.amount; });
    var byDept = U.groupBy(labor, function (r) { return r.dept; });
    var deptRows = Object.keys(byDept).map(function (d) {
      var list = byDept[d];
      return {
        dept: d, people: list.length, hours: Math.round(U.sum(list, function (r) { return r.hours; }) * 10) / 10,
        cost: U.sum(list, function (r) { return r.cost; }), late: U.sum(list, function (r) { return r.late; })
      };
    });
    var body = '<h2>1. 요약</h2><table><tbody>' +
      '<tr><th>기간</th><td>' + U.monthLabel(m) + '</td><th>직원 수</th><td>' + labor.length + '명</td></tr>' +
      '<tr><th>총 근무시간</th><td>' + Math.round(totalHours) + '시간</td><th>인건비 추정</th><td class="num">' + U.won(totalWage) + '</td></tr>' +
      '<tr><th>경비 합계</th><td class="num">' + U.won(totalExp) + '</td><th>합계</th><td class="num">' + U.won(totalWage + totalExp) + '</td></tr>' +
      '</tbody></table>';
    body += '<h2>2. 부서별</h2><table><thead><tr><th>부서</th><th>인원</th><th>근무시간</th><th>인건비 추정</th><th>지각</th></tr></thead><tbody>' +
      deptRows.map(function (r) {
        return '<tr><td>' + esc(r.dept) + '</td><td class="num">' + r.people + '</td><td class="num">' + r.hours + '</td><td class="num">' + U.won(r.cost) + '</td><td class="num">' + r.late + '</td></tr>';
      }).join('') + '</tbody></table>';
    body += '<h2>3. 경비 항목</h2><table><thead><tr><th>항목</th><th>건수</th><th>금액</th></tr></thead><tbody>' +
      (exps.length ? exps.map(function (r) {
        return '<tr><td>' + esc(r.cat) + '</td><td class="num">' + r.n + '</td><td class="num">' + U.won(r.amount) + '</td></tr>';
      }).join('') : '<tr><td colspan="3">이번 달 경비가 없습니다.</td></tr>') + '</tbody></table>';
    body += '<h2>4. 직원별</h2><table><thead><tr><th>이름</th><th>부서</th><th>출근일</th><th>시간</th><th>인건비 추정</th></tr></thead><tbody>' +
      labor.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.dept) + '</td><td class="num">' + r.days + '</td><td class="num">' + r.hours + '</td><td class="num">' + U.won(r.cost) + '</td></tr>';
      }).join('') + '</tbody></table>';
    body += '<div class="sig"><div>작성자: ' + esc(me().name) + '</div><div>' + esc(s.org.name) + '장</div></div>';
    HH.print((s.org.name || '') + ' 경영보고서 (' + U.monthLabel(m) + ')', body);
  }

  V.after = function (el) {
    $$('[data-month]', el).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-month');
        UI.month = k === '0' ? U.thisMonth() : U.addMonths(month(), Number(k));
        UI._keepScroll = true; UI.rerender();
      };
    });
    var p = $('#bizPrint', el); if (p) p.onclick = printReport;
    var c = $('#bizCsv', el); if (c) c.onclick = function () {
      var rows = laborRows(month());
      HH.csv('인건비추정', [{ k: 'name', label: '이름' }, { k: 'dept', label: '부서' }, { k: 'days', label: '출근일' }, { k: 'hours', label: '시간' }, { k: 'cost', label: '인건비추정' }, { k: 'basis', label: '근거' }], rows);
    };
  };

  HH.Biz = { printReport: printReport, laborRows: laborRows };
})(window);
