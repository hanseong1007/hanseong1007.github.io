/* ============================================================
   병원 통합그룹웨어 — comm.js
   💬 소통 — 회의실 예약(중복 방지) · 회의록 · 설문(익명 집계) · 제안·민원(VOC)
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.comm || 'room'; }

  /* ---------------- 회의실 ---------------- */
  function roomForm(r) {
    HH.form({
      title: r ? '회의실 수정' : '회의실 추가',
      fields: [
        { k: 'name', label: '회의실 이름', required: true, value: r ? r.name : '', ph: '예) 대회의실', half: true },
        { k: 'place', label: '위치', value: r ? r.place : '', ph: '본관 3층', half: true },
        { k: 'capacity', label: '수용 인원', type: 'number', value: r ? r.capacity : 10, half: true }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (r) Object.assign(r, v, { updatedAt: Date.now() });
        else st().rooms.push(Object.assign({ id: U.uid('r'), active: true, createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  function meetingForm(dateDefault, roomDefault) {
    var s = st();
    if (!s.rooms.length) { HH.toast('먼저 회의실을 추가해 주세요', 'bad'); return; }
    var userOpts = D.activeUsers(s).map(function (u) { return { value: u.id, label: u.dept + ' · ' + u.name }; });
    HH.form({
      title: '회의실 예약',
      fields: [
        { k: 'roomId', label: '회의실', type: 'select', value: roomDefault || s.rooms[0].id, options: s.rooms.map(function (r) { return { value: r.id, label: r.name + ' (' + r.place + ')' }; }) },
        { k: 'title', label: '회의 이름', required: true, ph: '예) 12월 간호부 회의' },
        { k: 'date', label: '날짜', type: 'date', value: dateDefault || U.todayStr(), required: true },
        { k: 'from', label: '시작', type: 'time', value: '15:00', required: true, half: true },
        { k: 'to', label: '끝', type: 'time', value: '16:00', required: true, half: true },
        { k: 'attendees', label: '참석자(한 명만 골라도 됩니다)', type: 'select', options: [{ value: '', label: '나만' }].concat(userOpts) }
      ],
      submitLabel: '예약',
      onSubmit: async function (v) {
        var a = U.timeToMin(v.from), b = U.timeToMin(v.to);
        if (a == null || b == null || b <= a) return '끝나는 시각이 시작보다 늦어야 합니다.';
        var clash = st().meetings.filter(function (m) { return m.roomId === v.roomId && m.date === v.date; }).some(function (m) {
          var x = U.timeToMin(m.from || '00:00'), y = U.timeToMin(m.to || '23:59');
          return a < y && x < b;
        });
        if (clash) return '그 시간에는 이미 예약이 있습니다. 다른 시간이나 회의실을 골라 주세요.';
        var att = [me().id];
        if (v.attendees && att.indexOf(v.attendees) < 0) att.push(v.attendees);
        st().meetings.push({
          id: U.uid('m'), roomId: v.roomId, title: v.title, date: v.date, from: v.from, to: v.to,
          userId: me().id, attendees: att, minutes: null, createdAt: Date.now(), updatedAt: Date.now()
        });
        st().events.push({
          id: U.uid('e'), title: v.title, date: v.date, from: v.from, to: v.to, kind: '회의',
          dept: '전체', place: (st().rooms.filter(function (r) { return r.id === v.roomId; })[0] || {}).name || '',
          userId: me().id, createdAt: Date.now(), updatedAt: Date.now()
        });
        HH.Auth.log('회의실 예약', { text: v.date + ' ' + v.from + '~' + v.to + ' ' + v.title });
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('예약했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  function minutesForm(m) {
    var s = st();
    m.minutes = m.minutes || { agenda: '', decision: '', actions: [] };
    var acts = m.minutes.actions || [];
    var actHtml = acts.map(function (a, i) {
      return '<div class="row" data-act="' + i + '"><div class="grow"><div class="t">' + esc(a.text) + '</div>' +
        '<div class="s">' + esc(D.userName(s, a.owner)) + ' · ' + esc(a.due || '') + '</div></div></div>';
    }).join('');
    HH.modal({
      title: '회의록 — ' + esc(m.title),
      wide: true,
      html: '<div class="form">' +
        '<div class="fld"><label>안건</label><textarea id="mtAgenda" rows="3">' + esc(m.minutes.agenda || '') + '</textarea></div>' +
        '<div class="fld"><label>결정한 것</label><textarea id="mtDecision" rows="3">' + esc(m.minutes.decision || '') + '</textarea></div>' +
        '<div class="fld"><label>할 일 (액션아이템)</label>' +
        '<div class="frow"><input id="mtAct" placeholder="예) 근무표 수정본 게시" style="flex:2">' +
        '<select id="mtOwner" style="flex:1">' + D.activeUsers(s).map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="frow"><input id="mtDue" type="date" value="' + U.addDays(U.todayStr(), 3) + '"><button type="button" class="btn soft" id="mtAdd">+ 할 일 추가</button></div>' +
        '<div id="mtList" class="list">' + actHtml + '</div>' +
        '<div class="f-hint">할 일을 추가하면 담당자 일정에 자동으로 들어갑니다.</div>' +
        '</div></div>',
      buttons: [
        { label: '닫기', kind: 'ghost' },
        { label: '저장', kind: 'primary', onClick: async function (wrap) {
          m.minutes.agenda = ($('#mtAgenda', wrap) || {}).value || '';
          m.minutes.decision = ($('#mtDecision', wrap) || {}).value || '';
          m.minutes.actions = acts;
          m.updatedAt = Date.now();
          HH.Store.touch(); await HH.Store.saveNow();
          HH.toast('회의록을 저장했습니다', 'ok');
          UI.rerender();
        } }
      ],
      after: function (wrap) {
        $('#mtAdd', wrap).onclick = async function () {
          var text = ($('#mtAct', wrap) || {}).value || '';
          if (!text.trim()) { HH.toast('할 일을 적어 주세요', 'bad'); return; }
          var owner = $('#mtOwner', wrap).value;
          var due = $('#mtDue', wrap).value || U.addDays(U.todayStr(), 3);
          acts.push({ text: text.trim(), owner: owner, due: due, done: false });
          st().events.push({
            id: U.uid('e'), title: '[할 일] ' + text.trim(), date: due, from: '09:00', to: '09:30',
            kind: '일정', dept: (D.user(st(), owner) || {}).dept || '전체', place: '', userId: me().id,
            assignee: owner, createdAt: Date.now(), updatedAt: Date.now()
          });
          await HH.Store.saveNow();
          $('#mtAct', wrap).value = '';
          $('#mtList', wrap).innerHTML = acts.map(function (a, i) {
            return '<div class="row"><div class="grow"><div class="t">' + esc(a.text) + '</div>' +
              '<div class="s">' + esc(D.userName(st(), a.owner)) + ' · ' + esc(a.due) + '</div></div></div>';
          }).join('');
          HH.toast('할 일을 담당자 일정에 넣었습니다', 'ok');
        };
      }
    });
  }

  /* ---------------- 설문 ---------------- */
  function surveyForm() {
    var s = st();
    var qs = [{ q: '', type: 'single', options: '' }];
    function qHtml() {
      return qs.map(function (q, i) {
        return '<div class="card tight" data-q="' + i + '" style="margin-bottom:8px;box-shadow:none">' +
          '<div class="frow"><input data-qk="q" placeholder="질문 ' + (i + 1) + '" value="' + esc(q.q) + '" style="flex:2">' +
          '<select data-qk="type" style="flex:1">' +
          [['single', '객관식'], ['multi', '복수 선택'], ['scale', '5점 척도'], ['text', '주관식']].map(function (t) {
            return '<option value="' + t[0] + '"' + (q.type === t[0] ? ' selected' : '') + '>' + t[1] + '</option>';
          }).join('') + '</select>' +
          (qs.length > 1 ? '<button type="button" class="btn sm ghost" data-qdel="' + i + '">✕</button>' : '') + '</div>' +
          (q.type === 'scale' || q.type === 'text' ? '' : '<input data-qk="options" placeholder="보기를 쉼표로: 찬성, 반대, 모름" value="' + esc(q.options) + '" style="margin-top:6px">') +
          '</div>';
      }).join('');
    }
    HH.modal({
      title: '설문 만들기',
      wide: true,
      html: '<div class="form">' +
        '<div class="fld"><label>설문 제목</label><input id="svTitle" placeholder="예) 직원 식당 만족도 조사" required></div>' +
        '<div class="fld"><label>설명(선택)</label><input id="svDesc" placeholder="왜 하는지 한 줄"></div>' +
        '<label class="chk"><input type="checkbox" id="svAnon" checked><span>익명으로 (누가 했는지 남기지 않습니다)</span></label>' +
        '<div class="fld"><label>질문</label><div id="svQs">' + qHtml() + '</div>' +
        '<button type="button" class="btn soft sm" id="svAddQ">+ 질문 추가</button></div>' +
        '</div>',
      buttons: [
        { label: '취소', kind: 'ghost' },
        { label: '만들기', kind: 'primary', onClick: async function (wrap) {
          var title = ($('#svTitle', wrap) || {}).value || '';
          if (!title.trim()) { HH.toast('제목을 넣어 주세요', 'bad'); return false; }
          var questions = [];
          $$('[data-q]', wrap).forEach(function (box, i) {
            var q = $('[data-qk="q"]', box).value.trim();
            if (!q) return;
            var type = $('[data-qk="type"]', box).value;
            var optEl = $('[data-qk="options"]', box);
            var options = type === 'scale' ? ['1', '2', '3', '4', '5'] : (optEl ? optEl.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : []);
            if (type !== 'text' && !options.length) options = ['예', '아니오'];
            questions.push({ q: q, type: type, options: options });
          });
          if (!questions.length) { HH.toast('질문을 하나 이상 넣어 주세요', 'bad'); return false; }
          st().surveys.push({
            id: U.uid('sv'), title: title.trim(), desc: ($('#svDesc', wrap) || {}).value || '',
            userId: me().id, anon: ($('#svAnon', wrap) || {}).checked, open: true, dept: '전체',
            questions: questions, createdAt: Date.now(), updatedAt: Date.now()
          });
          HH.Store.touch(); await HH.Store.saveNow();
          HH.toast('설문을 만들었습니다', 'ok');
          UI.rerender();
        } }
      ],
      after: function (wrap) {
        $('#svAddQ', wrap).onclick = function () {
          qs.push({ q: '', type: 'single', options: '' });
          $('#svQs', wrap).innerHTML = qHtml();
          bind();
        };
        function bind() {
          $$('[data-qdel]', wrap).forEach(function (b) {
            b.onclick = function () {
              var i = Number(b.getAttribute('data-qdel'));
              qs.splice(i, 1);
              $('#svQs', wrap).innerHTML = qHtml();
              bind();
            };
          });
          $$('[data-q]', wrap).forEach(function (box) {
            var i = Number(box.getAttribute('data-q'));
            $('[data-qk="q"]', box).oninput = function (e) { qs[i].q = e.target.value; };
            $('[data-qk="type"]', box).onchange = function (e) { qs[i].type = e.target.value; $('#svQs', wrap).innerHTML = qHtml(); bind(); };
            var op = $('[data-qk="options"]', box);
            if (op) op.oninput = function (e) { qs[i].options = e.target.value; };
          });
        }
        bind();
      }
    });
  }

  function vote(sv) {
    var s = st(), u = me();
    if (!sv.open) { HH.toast('마감된 설문입니다', 'bad'); return; }
    var voted = s.surveyVotes.some(function (v) { return v.surveyId === sv.id && v.userId === u.id; });
    if (!sv.anon && voted) { HH.toast('이미 참여했습니다', 'bad'); return; }
    if (sv.anon && HH.Store.readJSON('hh.voted.' + sv.id, false)) { HH.toast('이미 참여했습니다', 'bad'); return; }
    var html = sv.questions.map(function (q, i) {
      var body = '';
      if (q.type === 'single') {
        body = q.options.map(function (o, oi) {
          return '<label class="chk"><input type="radio" name="q' + i + '" data-q="' + i + '" value="' + esc(o) + '"><span>' + esc(o) + '</span></label>';
        }).join('');
      } else if (q.type === 'multi') {
        body = q.options.map(function (o) {
          return '<label class="chk"><input type="checkbox" data-q="' + i + '" value="' + esc(o) + '"><span>' + esc(o) + '</span></label>';
        }).join('');
      } else if (q.type === 'scale') {
        body = '<div class="btnrow">' + q.options.map(function (o) {
          return '<button type="button" class="btn ghost" data-scale="' + i + '" data-v="' + esc(o) + '">' + esc(o) + '</button>';
        }).join('') + '</div>';
      } else {
        body = '<textarea data-q="' + i + '" rows="2" placeholder="의견을 적어 주세요"></textarea>';
      }
      return '<div class="card tight" style="box-shadow:none;margin-bottom:8px"><div class="strong" style="margin-bottom:6px">' + (i + 1) + '. ' + esc(q.q) + '</div>' + body + '</div>';
    }).join('');
    HH.modal({
      title: sv.title,
      wide: true,
      html: (sv.desc ? '<p class="intro">' + esc(sv.desc) + '</p>' : '') + html + (sv.anon ? '<p class="tiny muted">익명 설문입니다. 누가 했는지 남지 않습니다.</p>' : ''),
      buttons: [
        { label: '닫기', kind: 'ghost' },
        { label: '보내기', kind: 'primary', onClick: async function (wrap) {
          var answers = [];
          sv.questions.forEach(function (q, i) {
            if (q.type === 'single') {
              var el = wrap.querySelector('input[name="q' + i + '"]:checked');
              if (el) answers.push({ q: i, v: el.value });
            } else if (q.type === 'multi') {
              var vals = $$('input[data-q="' + i + '"]:checked', wrap).map(function (x) { return x.value; });
              if (vals.length) answers.push({ q: i, v: vals });
            } else if (q.type === 'scale') {
              var sel = wrap.querySelector('[data-scale="' + i + '"].primary, [data-scale="' + i + '"].on');
              var val = wrap.getAttribute('data-scale-' + i) || (sel ? sel.getAttribute('data-v') : '');
              if (val) answers.push({ q: i, v: val });
            } else {
              var tx = wrap.querySelector('textarea[data-q="' + i + '"]');
              if (tx && tx.value.trim()) answers.push({ q: i, v: tx.value.trim() });
            }
          });
          if (!answers.length) { HH.toast('한 개 이상 답해 주세요', 'bad'); return false; }
          st().surveyVotes.push({
            id: U.uid('vv'), surveyId: sv.id, userId: sv.anon ? null : me().id, anonId: U.uid('an'),
            answers: answers, at: Date.now(), updatedAt: Date.now()
          });
          HH.Store.writeJSON('hh.voted.' + sv.id, true);
          HH.Store.touch(); await HH.Store.saveNow();
          HH.toast('참여했습니다. 고맙습니다!', 'ok');
          UI.rerender();
        } }
      ],
      after: function (wrap) {
        $$('[data-scale]', wrap).forEach(function (b) {
          b.onclick = function () {
            var i = b.getAttribute('data-scale');
            $$('[data-scale="' + i + '"]', wrap).forEach(function (x) { x.classList.remove('primary'); });
            b.classList.add('primary');
            wrap.setAttribute('data-scale-' + i, b.getAttribute('data-v'));
          };
        });
      }
    });
  }

  function surveyResult(sv) {
    var s = st();
    var votes = s.surveyVotes.filter(function (v) { return v.surveyId === sv.id; });
    var html = '<p class="intro">응답 <b>' + votes.length + '명</b>' + (sv.anon ? ' · 익명' : '') + '</p>';
    sv.questions.forEach(function (q, i) {
      html += '<div style="margin-bottom:14px"><div class="strong" style="margin-bottom:6px">' + (i + 1) + '. ' + esc(q.q) + '</div>';
      if (q.type === 'text') {
        var texts = votes.map(function (v) { var a = v.answers.filter(function (x) { return x.q === i; })[0]; return a ? a.v : ''; }).filter(Boolean);
        html += texts.length ? '<div class="list">' + texts.map(function (t) { return '<div class="row"><div class="grow">' + esc(t) + '</div></div>'; }).join('') + '</div>' : '<p class="small muted">답변이 없습니다.</p>';
      } else {
        var counts = {};
        q.options.forEach(function (o) { counts[o] = 0; });
        votes.forEach(function (v) {
          var a = v.answers.filter(function (x) { return x.q === i; })[0];
          if (!a) return;
          (Array.isArray(a.v) ? a.v : [a.v]).forEach(function (o) { counts[o] = (counts[o] || 0) + 1; });
        });
        var total = U.sum(Object.keys(counts).map(function (k) { return counts[k]; })) || 1;
        html += '<div class="bars">' + Object.keys(counts).map(function (o) {
          var c = counts[o], p = Math.round(c / total * 100);
          return '<div class="b-row"><div class="bl">' + esc(o) + '</div><div class="bar"><i style="width:' + p + '%"></i></div><div class="right small">' + c + '명 ' + p + '%</div></div>';
        }).join('') + '</div>';
      }
      html += '</div>';
    });
    HH.modal({
      title: '결과 — ' + sv.title, wide: true, html: html,
      buttons: [{ label: '닫기', kind: 'primary' }]
    });
  }

  /* ---------------- VOC ---------------- */
  function vocForm(v) {
    HH.form({
      title: v ? '제안·민원 수정' : '제안 · 민원 보내기',
      intro: '익명으로 보내면 작성자가 남지 않습니다. 처리 과정은 상태로 보입니다.',
      fields: [
        { k: 'kind', label: '종류', type: 'select', value: v ? v.kind : '제안', options: ['제안', '민원', '칭찬'], half: true },
        { k: 'dept', label: '관련 부서', type: 'select', value: v ? v.dept : me().dept, options: D.depts(st()), half: true },
        { k: 'title', label: '제목', required: true, value: v ? v.title : '' },
        { k: 'body', label: '내용', type: 'textarea', rows: 4, required: true, value: v ? v.body : '' },
        { k: 'anon', label: '익명', type: 'check', text: '익명으로 보내기(작성자 기록 안 함)', value: v ? !!v.anon : true }
      ],
      submitLabel: v ? '저장' : '보내기',
      onSubmit: async function (val) {
        if (v) { Object.assign(v, { kind: val.kind, dept: val.dept, title: val.title, body: val.body, anon: val.anon }, { updatedAt: Date.now() }); }
        else {
          st().voc.push({
            id: U.uid('v'), kind: val.kind, title: val.title, body: val.body, anon: val.anon,
            userId: val.anon ? null : me().id, dept: val.dept, status: '접수', handler: '', replies: [],
            createdAt: Date.now(), updatedAt: Date.now()
          });
        }
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('보냈습니다', 'ok');
        UI.rerender();
      }
    });
  }

  function vocDetail(v) {
    var s = st(), u = me();
    var canHandle = D.isManager(u);
    var person = v.anon ? '익명' : D.userName(s, v.userId);
    var html = '<div class="list"><div class="row"><div class="grow"><div class="s">' + esc(v.kind) + ' · ' + esc(v.dept) + '</div>' +
      '<div class="t">' + esc(v.title) + '</div></div><div class="aside"><span class="chip ' + (v.status === '완료' ? 'ok' : v.status === '처리중' ? 'warn' : 'gray') + '">' + esc(v.status) + '</span></div></div>' +
      '<div class="row" style="display:block"><div style="white-space:pre-wrap">' + esc(v.body) + '</div>' +
      '<div class="tiny muted" style="margin-top:6px">' + esc(person) + ' · ' + new Date(v.createdAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) +
      (v.handler ? ' · 담당 ' + esc(D.userName(s, v.handler)) : '') + '</div></div></div>';
    if ((v.replies || []).length) {
      html += '<h4 style="font-size:13px;margin:12px 0 4px">처리 내용</h4><div class="list">' + v.replies.map(function (r) {
        return '<div class="row"><div class="grow"><div style="white-space:pre-wrap">' + esc(r.text) + '</div>' +
          '<div class="tiny muted">' + esc(D.userName(s, r.userId || '')) + ' · ' + new Date(r.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</div></div></div>';
      }).join('') + '</div>';
    }
    if (canHandle) {
      html += '<div class="fld" style="margin-top:12px"><label for="vocReply">처리 내용 적기</label><textarea id="vocReply" rows="2" placeholder="예) 다음 주에 간식 보충하겠습니다."></textarea></div>' +
        '<div class="frow" style="margin-top:8px"><select id="vocStatus" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px">' +
        ['접수', '처리중', '완료', '보류'].map(function (x) { return '<option' + (v.status === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn primary" id="vocSave">저장</button></div>';
    }
    HH.modal({
      title: '제안·민원', wide: true, html: html,
      buttons: [{ label: '닫기', kind: 'primary' }],
      after: function (wrap) {
        var sv = $('#vocSave', wrap);
        if (sv) sv.onclick = async function () {
          var text = ($('#vocReply', wrap) || {}).value || '';
          v.status = $('#vocStatus', wrap).value;
          v.handler = me().id;
          if (text.trim()) (v.replies = v.replies || []).push({ text: text.trim(), userId: me().id, at: Date.now() });
          v.updatedAt = Date.now();
          HH.Store.touch(); await HH.Store.saveNow();
          HH.toast('저장했습니다', 'ok');
          UI.rerender();
          wrap.remove();
        };
      }
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.comm = {};
  V.render = function () {
    var s = st(), u = me();
    var tabs = [['room', '회의실'], ['min', '회의록'], ['survey', '설문'], ['voc', '제안·민원']];
    var h = '<div class="page-head"><div><h2>💬 소통</h2><div class="sub">회의실 · 회의록 · 설문 · 제안과 민원</div></div></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    if (sub() === 'room') return h + viewRoom();
    if (sub() === 'min') return h + viewMin();
    if (sub() === 'survey') return h + viewSurvey();
    return h + viewVoc();
  };

  function viewRoom() {
    var s = st(), u = me(), today = U.todayStr();
    var h = '<div class="card"><div class="card-h"><h3>회의실</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm ghost" id="roomAdd">+ 회의실</button>' : '') +
      '<button class="btn sm primary" id="meetAdd">+ 예약</button></div>';
    h += s.rooms.length ? '<div class="list">' + s.rooms.map(function (r) {
      var todayBook = s.meetings.filter(function (m) { return m.roomId === r.id && m.date === today; });
      return '<div class="row"><div class="grow"><div class="t">' + esc(r.name) + '</div>' +
        '<div class="s">' + esc(r.place) + ' · ' + (r.capacity || '-') + '명</div></div>' +
        '<div class="aside">' + (todayBook.length ? '<span class="chip warn">오늘 ' + todayBook.length + '건</span>' : '<span class="chip ok">오늘 비어 있음</span>') + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">🚪</div><div class="empty-t">회의실이 없습니다</div></div>';
    h += '</div>';
    var upcoming = s.meetings.filter(function (m) { return m.date >= today; }).sort(function (a, b) { return (a.date + a.from).localeCompare(b.date + b.from); });
    h += '<div class="card"><div class="card-h"><h3>예약 현황</h3></div>' +
      HH.table({
        cols: [
          { k: 'date', label: '날짜', fmt: function (r) { return '<span class="tiny">' + U.dayLabel(r.date) + '</span>'; }, raw: true },
          { k: 'title', label: '회의', fmt: function (r) {
            var room = s.rooms.filter(function (x) { return x.id === r.roomId; })[0];
            return '<div class="strong">' + esc(r.title) + '</div><div class="tiny muted">' + esc(room ? room.name : '') + ' · ' + esc(D.userName(s, r.userId)) + '</div>';
          }, raw: true },
          { k: 'time', label: '시간', fmt: function (r) { return r.from + '~' + r.to; } },
          { k: 'act', label: '', fmt: function (r) { return '<button class="btn sm soft" data-min="' + r.id + '">회의록</button>'; }, raw: true }
        ],
        rows: upcoming, key: 'meet', search: true, searchPlace: '회의·회의실 검색', empty: '예약이 없습니다', emptyIcon: '📅'
      }) + '</div>';
    return h;
  }

  function viewMin() {
    var s = st();
    var rows = s.meetings.filter(function (m) { return m.minutes; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var h = '<div class="card"><div class="card-h"><h3>회의록</h3><span class="spacer"></span><button class="btn sm primary" id="meetAdd2">+ 예약하고 회의록</button></div>';
    h += rows.length ? '<div class="list">' + rows.map(function (m) {
      var acts = (m.minutes.actions || []);
      return '<div class="row clickable" data-min="' + m.id + '"><div class="grow"><div class="t">' + esc(m.title) + '</div>' +
        '<div class="s">' + esc(m.date) + ' · 참석 ' + (m.attendees || []).length + '명 · 할 일 ' + acts.length + '개</div>' +
        '<div class="tiny muted" style="margin-top:2px">' + esc((m.minutes.decision || '').slice(0, 60)) + '</div></div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">📝</div><div class="empty-t">회의록이 없습니다</div><div class="empty-h">예약한 회의에서 [회의록]을 눌러 적을 수 있습니다.</div></div>';
    h += '</div>';
    return h;
  }

  function viewSurvey() {
    var s = st(), u = me();
    var rows = s.surveys.slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    var h = '<div class="card"><div class="card-h"><h3>설문·투표</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="svAdd">+ 설문 만들기</button></div>';
    h += rows.length ? '<div class="list">' + rows.map(function (sv) {
      var votes = s.surveyVotes.filter(function (v) { return v.surveyId === sv.id; }).length;
      var mine = s.surveyVotes.some(function (v) { return v.surveyId === sv.id && v.userId === u.id; }) || HH.Store.readJSON('hh.voted.' + sv.id, false);
      return '<div class="row"><div class="grow"><div class="t">' + esc(sv.title) + (sv.anon ? ' <span class="chip gray">익명</span>' : '') + '</div>' +
        '<div class="s">' + votes + '명 참여 · 질문 ' + sv.questions.length + '개 · ' + esc(D.userName(s, sv.userId)) + '</div></div>' +
        '<div class="aside"><button class="btn sm ' + (mine ? 'ghost' : 'primary') + '" data-vote="' + sv.id + '">' + (mine ? '결과' : '참여') + '</button></div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">📊</div><div class="empty-t">설문이 없습니다</div></div>';
    h += '</div>';
    return h;
  }

  function viewVoc() {
    var s = st(), u = me();
    var rows = s.voc.filter(function (v) { return D.isManager(u) || v.userId === u.id || v.anon; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; });
    var h = '<div class="card"><div class="card-h"><h3>제안 · 민원</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="vocAdd">+ 보내기</button></div>';
    h += rows.length ? '<div class="list">' + rows.map(function (v) {
      return '<div class="row clickable" data-voc="' + v.id + '"><div class="grow"><div class="t">' +
        '<span class="chip ' + (v.kind === '민원' ? 'warn' : v.kind === '칭찬' ? 'ok' : 'brand') + '">' + esc(v.kind) + '</span> ' + esc(v.title) + '</div>' +
        '<div class="s">' + esc(v.anon ? '익명' : D.userName(s, v.userId)) + ' · ' + esc(v.dept) + ' · ' + new Date(v.createdAt).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }) + '</div></div>' +
        '<div class="aside"><span class="chip ' + (v.status === '완료' ? 'ok' : v.status === '처리중' ? 'warn' : 'gray') + '">' + esc(v.status) + '</span></div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">💬</div><div class="empty-t">제안·민원이 없습니다</div></div>';
    h += '</div>';
    return h;
  }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.comm = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    var ra = $('#roomAdd', el); if (ra) ra.onclick = function () { roomForm(); };
    var ma = $('#meetAdd', el); if (ma) ma.onclick = function () { meetingForm(); };
    var ma2 = $('#meetAdd2', el); if (ma2) ma2.onclick = function () { meetingForm(); };
    $$('[data-min]', el).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var m = st().meetings.filter(function (x) { return x.id === b.getAttribute('data-min'); })[0];
        if (m) minutesForm(m);
      };
    });
    var sa = $('#svAdd', el); if (sa) sa.onclick = surveyForm;
    $$('[data-vote]', el).forEach(function (b) {
      b.onclick = function () {
        var sv = st().surveys.filter(function (x) { return x.id === b.getAttribute('data-vote'); })[0];
        if (!sv) return;
        var done = st().surveyVotes.some(function (v) { return v.surveyId === sv.id && v.userId === me().id; }) || HH.Store.readJSON('hh.voted.' + sv.id, false);
        if (done) surveyResult(sv); else vote(sv);
      };
    });
    var va = $('#vocAdd', el); if (va) va.onclick = function () { vocForm(); };
    $$('[data-voc]', el).forEach(function (b) {
      b.onclick = function () {
        var v = st().voc.filter(function (x) { return x.id === b.getAttribute('data-voc'); })[0];
        if (v) vocDetail(v);
      };
    });
  };

  HH.Comm = { meetingForm: meetingForm, minutesForm: minutesForm, surveyForm: surveyForm, vocForm: vocForm, roomForm: roomForm };
  UI.open.room = function () { meetingForm(); };
})(window);
