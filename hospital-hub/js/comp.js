/* ============================================================
   병원 통합그룹웨어 — comp.js
   🛡️ 컴플라이언스 — 면허·자격 · 법정의무교육 · 장비 점검/교정 (A4 인쇄)
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.comp || 'cert'; }
  function year() { return UI.compYear || (UI.compYear = new Date().getFullYear()); }

  function dcls(d, ok) {
    if (d == null) return 'cell-gray';
    if (d < 0) return 'cell-bad';
    if (d <= 7) return 'cell-bad';
    if (d <= 30) return 'cell-warn';
    return ok ? 'cell-ok' : 'cell-gray';
  }
  function dtext(d) {
    if (d == null) return '-';
    return d < 0 ? '만료 ' + Math.abs(d) + '일' : 'D-' + d;
  }

  function certForm(c) {
    var s = st();
    HH.form({
      title: c ? '면허·자격 수정' : '면허·자격 등록',
      fields: [
        { k: 'userId', label: '직원', type: 'select', value: c ? c.userId : me().id, options: D.activeUsers(s).map(function (u) { return { value: u.id, label: u.dept + ' · ' + u.name }; }) },
        { k: 'kind', label: '종류', type: 'select', value: c ? c.kind : '면허', options: ['면허', '자격', '보수교육', '기타'], half: true },
        { k: 'name', label: '명칭', required: true, value: c ? c.name : '', ph: '예) 간호사 면허', half: true },
        { k: 'no', label: '번호', value: c ? c.no : '', half: true },
        { k: 'issue', label: '취득일', type: 'date', value: c ? c.issue : '', half: true },
        { k: 'exp', label: '만료일(갱신일)', type: 'date', value: c ? c.exp : '', required: true }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (c) Object.assign(c, v, { updatedAt: Date.now() });
        else st().certs.push(Object.assign({ id: U.uid('c'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  function trainingForm(t) {
    var s = st();
    var names = U.uniq(s.training.map(function (x) { return x.name; }));
    if (!names.length) names = ['개인정보보호 교육', '요양급여 부정수급 예방', '감염관리 교육', '성희롱 예방 교육', '심폐소생술(CPR)'];
    HH.form({
      title: t ? '교육 이수 수정' : '법정의무교육 기록',
      fields: [
        { k: 'userId', label: '직원', type: 'select', value: t ? t.userId : me().id, options: D.activeUsers(s).map(function (u) { return { value: u.id, label: u.dept + ' · ' + u.name }; }) },
        { k: 'name', label: '교육 이름', required: true, value: t ? t.name : '', ph: names[0], half: true },
        { k: 'year', label: '연도', type: 'number', value: t ? t.year : year(), half: true },
        { k: 'doneAt', label: '이수일', type: 'date', value: t ? t.doneAt : '', half: true },
        { k: 'hours', label: '이수 시간', type: 'number', value: t ? t.hours : 2, half: true },
        { k: 'exp', label: '다음 이수 기한', type: 'date', value: t ? t.exp : '' }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (t) Object.assign(t, v, { updatedAt: Date.now() });
        else st().training.push(Object.assign({ id: U.uid('tr'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  function equipForm(e) {
    var s = st();
    HH.form({
      title: e ? '장비 점검 수정' : '장비 점검·교정 등록',
      fields: [
        { k: 'name', label: '장비·대상', required: true, value: e ? e.name : '', ph: '예) 자동심장충격기(AED) 1층' },
        { k: 'dept', label: '관리 부서', type: 'select', value: e ? e.dept : me().dept, options: D.depts(s), half: true },
        { k: 'kind', label: '구분', type: 'select', value: e ? e.kind : '점검', options: ['점검', '교정', '소독', '검사'], half: true },
        { k: 'lastAt', label: '마지막 점검일', type: 'date', value: e ? e.lastAt : '', half: true },
        { k: 'cycleMonths', label: '주기(개월)', type: 'number', value: e ? e.cycleMonths : 12, half: true },
        { k: 'exp', label: '다음 점검일', type: 'date', value: e ? e.exp : '', required: true }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (e) Object.assign(e, v, { updatedAt: Date.now() });
        else st().equipment.push(Object.assign({ id: U.uid('eq'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.comp = {};
  V.render = function () {
    var s = st(), u = me();
    var tabs = [['cert', '면허·자격'], ['train', '법정교육'], ['equip', '장비 점검']];
    var h = '<div class="page-head"><div><h2>🛡️ 컴플라이언스</h2><div class="sub">면허·교육·장비 만료를 놓치지 않게</div></div>' +
      '<div class="spacer"></div><button class="btn ghost" id="compPrint">🖨️ A4 인쇄</button></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    if (sub() === 'cert') return h + viewCert();
    if (sub() === 'train') return h + viewTrain();
    return h + viewEquip();
  };

  function viewCert() {
    var s = st(), u = me();
    var certs = s.certs.filter(function (c) {
      var o = D.user(s, c.userId);
      return o && D.inScope(u, o.dept);
    });
    var names = U.uniq(certs.map(function (c) { return c.name; }));
    var users = D.activeUsers(s).filter(function (x) { return D.inScope(u, x.dept); });
    var h = '<div class="grid three">' +
      '<div class="tile' + (certs.filter(function (c) { return U.dayDiff(U.todayStr(), c.exp || '2999-01-01') < 0; }).length ? ' hot' : '') + '"><span class="t-l">만료됨</span><span class="t-n">' +
      certs.filter(function (c) { return U.dayDiff(U.todayStr(), c.exp || '2999-01-01') < 0; }).length + '</span></div>' +
      '<div class="tile"><span class="t-l">30일 안 만료</span><span class="t-n">' +
      certs.filter(function (c) { var d = U.dayDiff(U.todayStr(), c.exp || '2999-01-01'); return d >= 0 && d <= 30; }).length + '</span></div>' +
      '<div class="tile"><span class="t-l">전체</span><span class="t-n">' + certs.length + '</span></div></div>';

    h += '<div class="card"><div class="card-h"><h3>면허·자격 만료 매트릭스</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm primary" id="certAdd">+ 등록</button>' : '') + '</div>';
    if (!certs.length) {
      h += '<div class="empty"><div class="empty-ic">🛡️</div><div class="empty-t">등록된 면허·자격이 없습니다</div><div class="empty-h">직원별 면허와 갱신일을 적어 두면 만료를 미리 알려 드립니다.</div></div>';
    } else {
      h += '<div class="tbl-wrap"><table class="tbl mtx compact"><thead><tr><th>직원</th>' +
        names.map(function (n) { return '<th>' + esc(n) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        users.map(function (x) {
          var mine = certs.filter(function (c) { return c.userId === x.id; });
          if (!mine.length) return '';
          return '<tr><td><b>' + esc(x.name) + '</b><div class="tiny muted">' + esc(x.dept) + '</div></td>' +
            names.map(function (n) {
              var c = mine.filter(function (y) { return y.name === n; })[0];
              if (!c) return '<td class="cell-gray">-</td>';
              var d = c.exp ? U.dayDiff(U.todayStr(), c.exp) : null;
              return '<td class="' + dcls(d, true) + '">' + esc(c.exp || '-') + '<div class="tiny">' + dtext(d) + '</div></td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
      h += '<p class="tiny muted" style="margin:8px 0 0">초록 30일 이상 · 노랑 30일 이내 · 빨강 7일 이내 또는 만료. 칸을 누르면 수정합니다.</p>';
      var rowClick = function (c) { if (D.isManager(me())) certForm(c); };
      /* 클릭 연결을 위해 표를 다시 그린다(데이터 속성) */
      h = h.replace(/<td class="(cell-[a-z]+)">([^<]*)<div class="tiny">([^<]*)<\/div><\/td>/g, function (m, cls, date, dd) {
        return '<td class="' + cls + '" data-cert="' + date + '">' + date + '<div class="tiny">' + dd + '</div></td>';
      });
    }
    h += '</div>';
    var soon = certs.filter(function (c) { var d = U.dayDiff(U.todayStr(), c.exp || '2999-01-01'); return d <= 30; })
      .sort(function (a, b) { return String(a.exp).localeCompare(String(b.exp)); });
    if (soon.length) {
      h += '<div class="card"><div class="card-h"><h3>곧 만료되는 면허·자격</h3></div><div class="list">' + soon.map(function (c) {
        var d = U.dayDiff(U.todayStr(), c.exp);
        return '<div class="row"><div class="grow"><div class="t">' + esc(D.userName(s, c.userId)) + ' · ' + esc(c.name) + '</div>' +
          '<div class="s">' + esc(c.exp) + '</div></div><div class="aside"><span class="chip ' + (d < 0 ? 'bad' : d <= 7 ? 'bad' : 'warn') + '">' + dtext(d) + '</span></div></div>';
      }).join('') + '</div></div>';
    }
    return h;
  }

  function viewTrain() {
    var s = st(), u = me();
    var tr = s.training.filter(function (t) {
      var o = D.user(s, t.userId);
      return o && D.inScope(u, o.dept);
    });
    var names = U.uniq(tr.map(function (t) { return t.name; }));
    var users = D.activeUsers(s).filter(function (x) { return D.inScope(u, x.dept); });
    var yrs = U.uniq(tr.map(function (t) { return t.year; }).concat([year()])).sort().reverse();
    var h = '<div class="card"><div class="card-h"><h3>법정의무교육 이수 매트릭스</h3><span class="spacer"></span>' +
      '<select id="trainYear" style="padding:7px 9px;border:1px solid var(--line);border-radius:9px">' +
      yrs.map(function (y) { return '<option' + (Number(y) === Number(year()) ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select>' +
      (D.isManager(u) ? '<button class="btn sm primary" id="trainAdd">+ 기록</button>' : '') + '</div>';
    if (!tr.length) {
      h += '<div class="empty"><div class="empty-ic">📚</div><div class="empty-t">교육 기록이 없습니다</div><div class="empty-h">직원별 이수 여부를 표로 봅니다.</div></div>';
    } else {
      h += '<div class="tbl-wrap"><table class="tbl mtx compact"><thead><tr><th>직원</th>' +
        names.map(function (n) { return '<th>' + esc(n) + '</th>'; }).join('') + '<th>이수율</th></tr></thead><tbody>' +
        users.map(function (x) {
          var mine = tr.filter(function (t) { return t.userId === x.id && Number(t.year) === Number(year()); });
          if (!mine.length) return '';
          var done = mine.filter(function (t) { return t.doneAt; }).length;
          return '<tr><td><b>' + esc(x.name) + '</b><div class="tiny muted">' + esc(x.dept) + '</div></td>' +
            names.map(function (n) {
              var t = mine.filter(function (y) { return y.name === n; })[0];
              if (!t) return '<td class="cell-gray">-</td>';
              return t.doneAt ? '<td class="cell-ok">✓<div class="tiny">' + esc(t.doneAt.slice(5)) + '</div></td>'
                : '<td class="cell-bad">미이수<div class="tiny">' + (t.exp ? dtext(U.dayDiff(U.todayStr(), t.exp)) : '') + '</div></td>';
            }).join('') +
            '<td class="cell-ok">' + Math.round(done / Math.max(1, mine.length) * 100) + '%</td></tr>';
        }).join('') + '</tbody></table></div>';
      h += '<p class="tiny muted" style="margin:8px 0 0">연도를 바꾸면 그 해 이수 현황을 봅니다. 칸을 눌러 이수일을 적을 수 있습니다.</p>';
    }
    h += '</div>';
    return h;
  }

  function viewEquip() {
    var s = st(), u = me();
    var rows = s.equipment.filter(function (e) { return D.inScope(u, e.dept); }).map(function (e) {
      return Object.assign({}, e, { d: U.dayDiff(U.todayStr(), e.exp || '2999-01-01') });
    }).sort(function (a, b) { return a.d - b.d; });
    var h = '<div class="card"><div class="card-h"><h3>장비 점검·교정</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm primary" id="eqAdd">+ 등록</button>' : '') +
      '<button class="btn sm ghost" id="eqCsv">CSV</button></div>' +
      HH.table({
        cols: [
          { k: 'name', label: '장비', fmt: function (r) { return '<div class="strong">' + esc(r.name) + '</div><div class="tiny muted">' + esc(r.dept) + '</div>'; }, raw: true },
          { k: 'kind', label: '구분', fmt: function (r) { return '<span class="chip gray">' + esc(r.kind || '점검') + '</span>'; }, raw: true },
          { k: 'lastAt', label: '마지막', fmt: function (r) { return '<span class="tiny">' + esc(r.lastAt || '-') + '</span>'; }, raw: true },
          { k: 'exp', label: '다음', fmt: function (r) { return '<span class="tiny">' + esc(r.exp || '-') + '</span>'; }, raw: true },
          { k: 'd', label: '남은 날', fmt: function (r) { return '<span class="chip ' + (r.d < 0 ? 'bad' : r.d <= 7 ? 'bad' : r.d <= 30 ? 'warn' : 'ok') + '">' + dtext(r.d) + '</span>'; }, raw: true }
        ],
        rows: rows, onRow: D.isManager(u) ? function (r) { equipForm(s.equipment.filter(function (x) { return x.id === r.id; })[0]); } : null,
        key: 'equip', search: true, searchPlace: '장비·부서 검색',
        empty: '등록된 장비가 없습니다', emptyIcon: '🔧'
      }) + '</div>';
    return h;
  }

  /* ---------------- 인쇄 ---------------- */
  function printComp() {
    var s = st(), u = me();
    var today = U.todayStr();
    var body = '';
    if (sub() === 'cert' || sub() === 'train') {
      var list = sub() === 'cert' ? s.certs : s.training;
      var users = D.activeUsers(s).filter(function (x) { return D.inScope(u, x.dept); });
      var names = U.uniq(list.map(function (c) { return c.name; }));
      body += '<table><thead><tr><th>직원</th><th>부서</th>' + names.map(function (n) { return '<th>' + esc(n) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        users.map(function (x) {
          var mine = list.filter(function (c) { return c.userId === x.id; });
          if (!mine.length) return '';
          return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.dept) + '</td>' +
            names.map(function (n) {
              var c = mine.filter(function (y) { return y.name === n; })[0];
              if (!c) return '<td>-</td>';
              if (sub() === 'cert') {
                var d = c.exp ? U.dayDiff(today, c.exp) : null;
                return '<td>' + esc(c.exp || '-') + (d != null ? ' (' + dtext(d) + ')' : '') + '</td>';
              }
              return '<td>' + (c.doneAt ? esc(c.doneAt) : '미이수') + '</td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table>';
    } else {
      var rows = s.equipment.filter(function (e) { return D.inScope(u, e.dept); });
      body += '<table><thead><tr><th>장비</th><th>부서</th><th>구분</th><th>마지막 점검</th><th>다음 점검</th><th>남은 날</th></tr></thead><tbody>' +
        rows.map(function (e) {
          var d = e.exp ? U.dayDiff(today, e.exp) : null;
          return '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.dept) + '</td><td>' + esc(e.kind || '점검') + '</td><td>' + esc(e.lastAt || '-') + '</td><td>' + esc(e.exp || '-') + '</td><td>' + dtext(d) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    body += '<div class="sig"><div>확인자: ____________________ (인)</div><div>' + esc(s.org.name) + '장</div></div>';
    HH.print((s.org.name || '') + ' 컴플라이언스 점검표', body);
  }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.comp = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    var p = $('#compPrint', el); if (p) p.onclick = printComp;
    var ca = $('#certAdd', el); if (ca) ca.onclick = function () { certForm(); };
    var ta = $('#trainAdd', el); if (ta) ta.onclick = function () { trainingForm(); };
    var ea = $('#eqAdd', el); if (ea) ea.onclick = function () { equipForm(); };
    var ty = $('#trainYear', el); if (ty) ty.onchange = function () { UI.compYear = Number(ty.value); UI._keepScroll = true; UI.rerender(); };
    var ec = $('#eqCsv', el); if (ec) ec.onclick = function () { HH.csv('장비점검', [{ k: 'name', label: '장비' }, { k: 'dept', label: '부서' }, { k: 'kind', label: '구분' }, { k: 'lastAt', label: '마지막점검' }, { k: 'exp', label: '다음점검' }], st().equipment); };
    $$('td[data-cert]', el).forEach(function (td) {
      td.style.cursor = 'pointer';
      td.onclick = function () {
        if (!D.isManager(me())) return;
        var name = td.closest('tr').querySelector('td b').textContent;
        var cname = td.closest('table').querySelectorAll('thead th')[td.cellIndex].textContent;
        var s2 = st();
        var c = s2.certs.filter(function (x) { return D.userName(s2, x.userId) === name && x.name === cname; })[0];
        if (c) certForm(c);
      };
    });
  };

  HH.Comp = { certForm: certForm, trainingForm: trainingForm, equipForm: equipForm, print: printComp };
})(window);
