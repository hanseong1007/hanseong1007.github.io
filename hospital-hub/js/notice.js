/* ============================================================
   병원 통합그룹웨어 — notice.js
   📢 공지·캘린더 — 필독 공지·열람 확인·예약 게시·부서 타깃 / 통합 월간 캘린더
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.notice || 'list'; }
  function month() { return UI.month || (UI.month = U.thisMonth()); }

  function visible() {
    var s = st(), u = me(), today = U.todayStr();
    return s.notices.filter(function (n) {
      if (n.publishAt && n.publishAt > today) return false;
      if (n.target === '전체') return true;
      if (n.target === u.dept) return true;
      return D.isBoss(u);
    }).sort(function (a, b) { return String(b.publishAt || '').localeCompare(String(a.publishAt || '')); });
  }

  async function markRead(id) {
    var s = st(), u = me();
    if (s.noticeReads.some(function (r) { return r.noticeId === id && r.userId === u.id; })) return;
    s.noticeReads.push({ id: U.uid('nr'), noticeId: id, userId: u.id, at: Date.now(), updatedAt: Date.now() });
    HH.Store.touch();
    await HH.Store.saveNow();
    HH.toast('확인했습니다', 'ok');
  }

  function noticeForm(edit) {
    var s = st(), u = me();
    HH.form({
      title: edit ? '공지 수정' : '공지 쓰기',
      fields: [
        { k: 'title', label: '제목', required: true, value: edit ? edit.title : '', ph: '[필독] 12월 화재대피 훈련 안내' },
        { k: 'body', label: '내용', type: 'textarea', rows: 6, required: true, value: edit ? edit.body : '' },
        { k: 'target', label: '보는 사람', type: 'select', value: edit ? edit.target : '전체', options: ['전체'].concat(D.depts(s)), half: true },
        { k: 'publishAt', label: '게시일(예약)', type: 'date', value: edit ? edit.publishAt : U.todayStr(), half: true },
        { k: 'pin', label: '필독', type: 'check', text: '필독 공지로 (읽음 확인을 받습니다)', value: edit ? !!edit.pin : true }
      ],
      submitLabel: edit ? '수정 저장' : '올리기',
      onSubmit: async function (v) {
        if (edit) {
          edit.title = v.title; edit.body = v.body; edit.target = v.target;
          edit.publishAt = v.publishAt; edit.pin = v.pin; edit.updatedAt = Date.now();
        } else {
          st().notices.push({
            id: U.uid('n'), title: v.title, body: v.body, userId: u.id, target: v.target,
            pin: v.pin, publishAt: v.publishAt, createdAt: Date.now(), updatedAt: Date.now()
          });
        }
        HH.Auth.log(edit ? '공지 수정' : '공지 작성', { text: v.title });
        HH.Store.touch();
        await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  function noticeDetail(n) {
    var s = st(), u = me();
    var reads = s.noticeReads.filter(function (r) { return r.noticeId === n.id; });
    var readNames = reads.map(function (r) { return D.userName(s, r.userId); });
    var total = D.activeUsers(s).filter(function (x) { return n.target === '전체' || x.dept === n.target; });
    var myRead = reads.some(function (r) { return r.userId === u.id; });
    var canEdit = D.isManager(u) && (D.isBoss(u) || n.userId === u.id || n.dept === u.dept);
    var html = '<div class="tiny muted">' + esc(n.publishAt || '') + ' · ' + esc(D.userName(s, n.userId)) + ' · ' + esc(n.target) +
      (n.pin ? ' · <span class="chip bad">필독</span>' : '') + '</div>' +
      '<h3 style="margin:8px 0 10px;font-size:17px">' + esc(n.title) + '</h3>' +
      '<div style="white-space:pre-wrap;font-size:14.5px">' + esc(n.body) + '</div>';
    if (n.pin) {
      html += '<div style="margin-top:16px;border-top:1px solid var(--line-2);padding-top:10px">' +
        '<div class="small"><b>읽음 확인</b> ' + reads.length + ' / ' + total.length + '명</div>' +
        '<div class="tiny muted" style="margin-top:4px">' + (readNames.length ? esc(readNames.join(', ')) : '아직 아무도 확인하지 않았습니다') + '</div>' +
        '<div class="tiny muted" style="margin-top:4px">확인하지 않은 사람: ' +
        esc(total.filter(function (x) { return !reads.some(function (r) { return r.userId === x.id; }); }).map(function (x) { return x.name; }).join(', ') || '없음') + '</div></div>';
    }
    HH.modal({
      title: '공지',
      wide: true,
      html: html,
      buttons: canEdit ? [
        { label: '수정', kind: 'ghost', keep: true, onClick: function (w, close) { close(); noticeForm(n); } },
        { label: myRead ? '확인함' : '확인했습니다', kind: 'primary', onClick: function () { markRead(n.id); UI.rerender(); } }
      ] : [{ label: myRead ? '확인함' : '확인했습니다', kind: 'primary', onClick: function () { markRead(n.id); UI.rerender(); } }]
    });
  }

  /* ---------------- 일정 추가 ---------------- */
  function eventForm(dateDefault) {
    var s = st(), u = me();
    HH.form({
      title: '일정 추가',
      fields: [
        { k: 'title', label: '일정 이름', required: true, ph: '예) 월례 직원회의' },
        { k: 'date', label: '날짜', type: 'date', value: dateDefault || U.todayStr(), required: true, half: true },
        { k: 'kind', label: '종류', type: 'select', options: ['일정', '회의', '교육', '행사'], half: true },
        { k: 'from', label: '시작', type: 'time', value: '10:00', half: true },
        { k: 'to', label: '끝', type: 'time', value: '11:00', half: true },
        { k: 'place', label: '장소', ph: '예) 대회의실' },
        { k: 'dept', label: '대상', type: 'select', options: ['전체'].concat(D.depts(s)) }
      ],
      submitLabel: '추가',
      onSubmit: async function (v) {
        st().events.push({
          id: U.uid('e'), title: v.title, date: v.date, from: v.from, to: v.to, kind: v.kind,
          dept: v.dept, place: v.place, userId: u.id, createdAt: Date.now(), updatedAt: Date.now()
        });
        HH.Store.touch();
        await HH.Store.saveNow();
        HH.toast('일정을 추가했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  /* ---------------- 캘린더 ---------------- */
  function eventsOn(date) {
    var s = st(), u = me(), out = [];
    s.events.forEach(function (e) {
      if (e.date === date && (e.dept === '전체' || e.dept === u.dept || D.isBoss(u))) out.push({ kind: e.kind || '일정', title: e.title, time: e.from });
    });
    s.notices.forEach(function (n) {
      if (n.publishAt === date && (n.target === '전체' || n.target === u.dept)) out.push({ kind: '공지', title: n.title, time: '' });
    });
    s.leaves.forEach(function (l) {
      if (l.status !== '승인') return;
      if (date < l.from || date > l.to) return;
      var owner = D.user(s, l.userId);
      if (!owner) return;
      if (l.userId !== u.id && !D.inScope(u, owner.dept)) return;
      out.push({ kind: '휴가', title: owner.name + ' ' + l.kind, time: '' });
    });
    s.meetings.forEach(function (m) {
      if (m.date === date) out.push({ kind: '회의', title: m.title + ' (' + m.from + ')', time: m.from });
    });
    var code = D.shiftOf(s, u.id, date);
    if (code && code !== 'O') {
      var sh = D.shiftTime(s, code);
      out.push({ kind: '근무', title: '내 근무 ' + code + (sh && sh.from ? ' ' + sh.from + '~' + sh.to : ''), time: sh ? sh.from : '' });
    }
    return out;
  }

  function calendar() {
    var m = month(), dim = U.daysInMonth(m);
    var first = U.parseYmd(m + '-01'), pad = first.getDay();
    var today = U.todayStr();
    var h = '<div class="cal"><div class="cal-head">' +
      '<button class="btn sm ghost" data-month="-1">‹</button>' +
      '<div class="m">' + U.monthLabel(m) + '</div>' +
      '<button class="btn sm ghost" data-month="1">›</button>' +
      '<button class="btn sm soft" data-month="0">이번 달</button>' +
      '<button class="btn sm primary" id="btnAddEvent">+ 일정</button></div>' +
      '<div class="cal-grid">' + U.WEEKS.map(function (w, i) {
        return '<div class="wd' + (i === 0 ? ' sun' : '') + '">' + w + '</div>';
      }).join('') + '</div><div class="cal-grid">';
    for (var i = 0; i < pad; i++) h += '<div class="cal-cell out"></div>';
    for (var d = 1; d <= dim; d++) {
      var date = m + '-' + U.pad(d);
      var evs = eventsOn(date);
      var w = U.weekOf(date);
      h += '<button class="cal-cell' + (date === today ? ' today' : '') + (w === '일' ? ' sun' : '') + '" data-day="' + date + '">' +
        '<span class="d">' + d + '</span>' +
        evs.slice(0, 3).map(function (e) {
          return '<span class="ev k-' + esck(e.kind) + '" title="' + esc(e.title) + '">' + esc(e.title) + '</span>';
        }).join('') +
        (evs.length > 3 ? '<span class="ev k-일정">+' + (evs.length - 3) + '</span>' : '') +
        '</button>';
    }
    h += '</div></div>';
    return h;
  }
  function esck(k) { return String(k || '').replace(/[^\w가-힣]/g, ''); }

  function daySheet(date) {
    var evs = eventsOn(date);
    var html = evs.length ? '<div class="list">' + evs.map(function (e) {
      return '<div class="row"><div class="grow"><div class="t">' + esc(e.title) + '</div>' +
        '<div class="s">' + esc(e.kind) + (e.time ? ' · ' + esc(e.time) : '') + '</div></div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">📅</div><div class="empty-t">이 날 일정이 없습니다</div></div>';
    HH.modal({
      title: U.dayLabel(date),
      html: html,
      buttons: [
        { label: '일정 추가', kind: 'ghost', keep: true, onClick: function (w, close) { close(); eventForm(date); } },
        { label: '닫기', kind: 'primary' }
      ]
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.notice = {};
  V.render = function () {
    var s = st(), u = me();
    var h = '<div class="page-head"><div><h2>📢 공지·캘린더</h2><div class="sub">필독 공지와 병원 일정을 한 곳에서</div></div>' +
      '<div class="spacer"></div>' +
      (D.isManager(u) ? '<button class="btn primary" id="btnNewNotice">공지 쓰기</button>' : '') + '</div>';
    h += '<div class="seg"><button data-sub="list" class="' + (sub() === 'list' ? 'on' : '') + '">공지</button>' +
      '<button data-sub="cal" class="' + (sub() === 'cal' ? 'on' : '') + '">캘린더</button></div>';
    if (sub() === 'cal') { h += calendar(); return h; }
    var rows = visible();
    var readSet = {};
    s.noticeReads.forEach(function (r) { if (r.userId === u.id) readSet[r.noticeId] = 1; });
    h += '<div class="card tight">' + (rows.length ? '<div class="list">' + rows.map(function (n) {
      var notRead = n.pin && !readSet[n.id];
      return '<div class="row clickable" data-notice="' + n.id + '">' +
        '<div class="grow"><div class="t">' + (n.pin ? '<span class="chip bad">필독</span> ' : '') + esc(n.title) + '</div>' +
        '<div class="s">' + esc(n.publishAt || '') + ' · ' + esc(D.userName(s, n.userId)) + ' · ' + esc(n.target) +
        (n.pin ? ' · 읽음 ' + s.noticeReads.filter(function (r) { return r.noticeId === n.id; }).length + '명' : '') + '</div></div>' +
        '<div class="aside">' + (notRead ? '<span class="chip warn">확인 전</span>' : (n.pin ? '<span class="chip ok">확인</span>' : '')) + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">📢</div><div class="empty-t">공지가 없습니다</div></div>') + '</div>';
    return h;
  };

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.notice = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    $$('[data-notice]', el).forEach(function (b) {
      b.onclick = function () {
        var n = st().notices.filter(function (x) { return x.id === b.getAttribute('data-notice'); })[0];
        if (n) noticeDetail(n);
      };
    });
    var bn = $('#btnNewNotice', el);
    if (bn) bn.onclick = function () { noticeForm(); };
    var ba = $('#btnAddEvent', el);
    if (ba) ba.onclick = function () { eventForm(); };
    $$('[data-month]', el).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-month');
        UI.month = k === '0' ? U.thisMonth() : U.addMonths(month(), Number(k));
        UI._keepScroll = true; UI.rerender();
      };
    });
    $$('[data-day]', el).forEach(function (b) {
      b.onclick = function () { daySheet(b.getAttribute('data-day')); };
    });
  };

  HH.Notice = { markRead: markRead, eventForm: eventForm, eventsOn: eventsOn, noticeForm: noticeForm };
  UI.open.event = function () { eventForm(); };
})(window);
