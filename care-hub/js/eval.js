/* ══════════════════════════════════════════════════════════════════
   케어허브 — 📋 기관평가 자가점검 · 회의록
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const esc = C.esc, $ = C.$;

  let etab = 'eval';

  function catOf(key) { return C.EVAL_CATS.find(c => c.key === key) || { name: key }; }

  C.views.eval = function (arg, query) {
    if (query && query.tab) etab = query.tab;
    const tabs = [['eval', '📋 기관평가 점검'], ['meet', '🤝 회의록']];
    let html = '<div class="page-head"><h2>📋 기관평가 · 회의록</h2><span class="sub">자가점검으로 기관평가를 준비하세요</span></div>'
      + '<div class="subtab" role="tablist">' + tabs.map(t => '<button type="button" class="' + (etab === t[0] ? 'on' : '') + '" data-act="eval.tab" data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
    if (etab === 'eval') html += viewEval();
    else html += viewMeet();
    return html;
  };
  C.acts['eval.tab'] = function (el) { etab = el.getAttribute('data-tab'); C.render(); };

  /* ══════════════ 기관평가 자가점검 ══════════════ */
  function viewEval() {
    const ev = C.state.eval;
    const items = ev.items || [];
    const done = items.filter(i => i.checked).length;
    const pct = items.length ? Math.round(done / items.length * 100) : 0;
    const canEdit = C.can('manageEval');

    let html = '<div class="card">'
      + '<div class="card-head"><h2>기관평가 자가점검</h2><span class="more">' + done + ' / ' + items.length + ' 항목</span></div>'
      + '<div class="bar"><i style="width:' + pct + '%"></i></div>'
      + '<div style="display:flex; align-items:center; gap:8px; margin-top:6px"><b style="font-size:20px">' + pct + '%</b><span class="tiny">' + (pct === 100 ? '모든 항목을 점검했어요! 🎉' : pct >= 60 ? '잘 준비되고 있어요' : '항목을 하나씩 점검해 보세요') + '</span></div>'
      + '<div class="form-grid" style="margin-top:10px"><label class="field"><span>자가점검일</span><input id="evDate" type="date" value="' + esc(ev.date || '') + '"' + (canEdit ? ' data-change="eval.date"' : ' disabled') + '></label>'
      + '<div class="field"><span>빠른 실행</span><div class="btn-row">'
      + (canEdit ? '<button class="btn sm line" type="button" data-act="eval.reset">전체 해제</button>' : '')
      + '<button class="btn sm accent" type="button" data-act="eval.print">🖨️ 보고서 인쇄</button></div></div></div>'
      + '</div>';

    C.EVAL_CATS.forEach(cat => {
      const list = items.filter(i => i.cat === cat.key);
      if (!list.length) return;
      const cd = list.filter(i => i.checked).length;
      html += '<div class="card ev-cat"><div class="ech"><span>' + esc(cat.name) + '</span><span class="count">' + cd + '/' + list.length + '</span></div>';
      list.forEach(it => {
        html += '<div class="ev-item' + (it.checked ? ' checked' : '') + '">'
          + '<input type="checkbox" data-change="eval.toggle" data-id="' + esc(it.id) + '"' + (it.checked ? ' checked' : '') + (canEdit ? '' : ' disabled') + ' aria-label="' + esc(it.text) + '">'
          + '<div class="tx">' + esc(it.text) + (it.custom ? ' <span class="badge gray">직접 추가</span>' : '')
          + '<input class="note" type="text" placeholder="비고 · 보완 계획 (선택)" value="' + esc(it.note || '') + '"' + (canEdit ? ' data-change="eval.note" data-id="' + esc(it.id) + '"' : ' disabled') + '>'
          + '</div></div>';
      });
      if (canEdit) html += '<button class="btn xs ghost" type="button" data-act="eval.add" data-cat="' + esc(cat.key) + '">＋ 항목 추가</button>';
      html += '</div>';
    });
    return html;
  }

  C.acts['eval.toggle'] = function (el) {
    if (!C.need('manageEval')) { C.render(); return; }
    const it = C.state.eval.items.find(x => x.id === el.getAttribute('data-id'));
    if (!it) return;
    it.checked = !!el.checked; it.upd = Date.now();
    if (it.checked && !C.state.eval.date) C.state.eval.date = C.today();
    C.save(); C.render();
  };
  C.acts['eval.note'] = function (el) {
    if (!C.need('manageEval')) return;
    const it = C.state.eval.items.find(x => x.id === el.getAttribute('data-id'));
    if (!it) return;
    it.note = el.value.trim(); it.upd = Date.now();
    C.save();
  };
  C.acts['eval.date'] = function (el) { if (!C.need('manageEval')) return; C.state.eval.date = el.value; C.save(); };
  C.acts['eval.reset'] = function () {
    if (!C.need('manageEval')) return;
    C.confirmBox('모든 항목의 점검 표시를 해제할까요? (비고는 남습니다)', '전체 해제', () => {
      C.state.eval.items.forEach(it => { it.checked = false; it.upd = Date.now(); });
      C.save(); C.render(); C.toast('점검 표시를 해제했습니다');
    }, true);
  };
  C.acts['eval.add'] = function (el) {
    if (!C.need('manageEval')) return;
    const cat = el.getAttribute('data-cat');
    C.openModal({
      title: '📋 점검 항목 추가 — ' + catOf(cat).name,
      body: '<label class="field"><span>점검 항목 내용</span><textarea id="evNewText" placeholder="예) 수급자별 낙상 예방 환경 점검을 월 1회 실시하였다."></textarea></label>',
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '추가', cls: 'primary', run: () => {
          const t = (($('#evNewText') || {}).value || '').trim();
          if (!t) { C.toast('내용을 입력해 주세요', 'err'); return; }
          C.state.eval.items.push({ id: 'ev_c_' + Date.now().toString(36), cat: cat, text: t, checked: false, note: '', custom: true, upd: Date.now() });
          C.save(); C.closeModal(); C.render(); C.toast('항목을 추가했습니다', 'ok');
        } }
      ]
    });
  };

  function printEvalReport() {
    const ev = C.state.eval;
    const items = ev.items || [];
    const done = items.filter(i => i.checked).length;
    const pct = items.length ? Math.round(done / items.length * 100) : 0;
    const org = C.state.org;
    let inner = C.printHead('장기요양기관 자가점검표', '자가점검일 ' + (ev.date ? C.dotDate(ev.date) : '미기재') + ' · ' + done + '/' + items.length + ' 항목 완료 (' + pct + '%)', org.name)
      + '<div class="p-sec"><table class="p-table"><tr><th>기관명</th><td>' + esc(org.name || '') + '</td><th>기관기호</th><td>' + esc(org.code || '—') + '</td><th>대표자</th><td>' + esc(org.owner || '—') + '</td></tr></table></div>';
    C.EVAL_CATS.forEach(cat => {
      const list = items.filter(i => i.cat === cat.key);
      if (!list.length) return;
      inner += '<div class="p-sec p-keep"><h4>' + esc(cat.name) + ' (' + list.filter(i => i.checked).length + '/' + list.length + ')</h4>'
        + '<table class="p-table"><tr><th style="width:14mm">결과</th><th>점검 항목</th><th style="width:40mm">비고·보완계획</th></tr>'
        + list.map(it => '<tr><td>' + (it.checked ? '☑ 완료' : '☐ 미점검') + '</td><td class="left">' + esc(it.text) + '</td><td class="left">' + esc(it.note || '') + '</td></tr>').join('')
        + '</table></div>';
    });
    inner += C.signBoxes('작성자', '시설장 확인') + C.printFoot('기관평가 자가점검표 · 1/1');
    C.printDoc(C.sheet(inner));
  }
  C.acts['eval.print'] = function () { printEvalReport(); };

  /* ══════════════ 회의록 ══════════════ */
  function meetingTemplate() {
    const s = C.state;
    const act = C.activeResidents();
    const items = s.eval.items || [];
    const done = items.filter(i => i.checked).length;
    const m = C.thisMonth();
    const logs = s.logs.filter(l => String(l.date || '').slice(0, 7) === m).length;
    const risks = s.risks.filter(r => String(r.date || '').slice(0, 7) === m).length;
    const content = '○ 장기요양기관 운영 현황 보고\n'
      + ' - 이용 수급자: ' + act.length + '명\n'
      + ' - 이번 달 업무수행일지: ' + logs + '건 · 위험도 평가: ' + risks + '건\n\n'
      + '○ 급여 제공 및 안전 관리 점검\n'
      + ' - 급여제공계획서·급여제공기록지 작성 현황 확인\n'
      + ' - 낙상·욕창 예방 및 감염 관리 철저히 진행\n'
      + ' - 식사량·수분 섭취 및 배변 상태 관찰 강화\n\n'
      + '○ 기관평가 대비 자가점검 결과\n'
      + ' - 점검 항목 ' + done + '/' + items.length + ' 완료 (' + (items.length ? Math.round(done / items.length * 100) : 0) + '%)\n'
      + ' - 미점검 항목은 담당자별로 나누어 보완\n\n'
      + '○ 종사자 교육 및 의견\n'
      + ' - 수급자 인권 보호 및 개인정보 보호 교육 안내\n'
      + ' - 현장 애로사항 청취 및 개선 방안 논의';
    return { content: content, decisions: '1. 위 점검 사항을 급여제공계획에 반영한다.\n2. 미비 서류 및 미점검 항목은 다음 달 넷째 주까지 보완한다.' };
  }

  function viewMeet() {
    const ms = C.state.meetings.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    let html = '<div class="card"><div class="card-head"><h2>회의록</h2><span class="more">' + ms.length + '건</span></div>';
    if (C.can('manageMeeting')) html += '<div class="btn-row" style="margin-bottom:9px"><button class="btn primary sm" type="button" data-act="meet.new">＋ 회의록 작성</button></div>';
    if (!ms.length) html += '<div class="empty"><span class="big">🤝</span>작성된 회의록이 아직 없어요.<br>운영회의·직원회의 내용을 서식으로 정리해 보세요.</div>';
    else html += '<div class="list">' + ms.map(mt => '<div class="rowcard click" data-act="meet.open" data-id="' + esc(mt.id) + '" style="flex-wrap:wrap">'
      + '<div class="avatar warm">🤝</div><div class="main-info"><div class="nm">' + esc(mt.title || '회의록') + ' <span class="tiny">' + esc(C.dotDate(mt.date)) + '</span></div>'
      + '<div class="sub">' + esc((mt.attendees || []).join(', ') || '참석자 없음') + ' · 작성 ' + esc(mt.authorName || C.staffName(mt.authorId)) + '</div></div>'
      + '<div class="btn-row" style="width:100%; margin-top:5px"><button class="btn xs line" type="button" data-act="meet.edit" data-id="' + esc(mt.id) + '">수정</button><button class="btn xs line" type="button" data-act="meet.printSaved" data-id="' + esc(mt.id) + '">🖨️ 인쇄</button>'
      + (C.can('manageMeeting') ? '<button class="btn xs ghost" type="button" data-act="meet.del" data-id="' + esc(mt.id) + '">삭제</button>' : '') + '</div></div>').join('') + '</div>';
    html += '</div>';
    return html;
  }

  function openMeetingModal(mt) {
    const isNew = !mt;
    const tpl = meetingTemplate();
    const x = mt || { date: C.today(), title: C.thisMonth().slice(5).replace('-', '') + '월 정기 운영회의', place: '기관 회의실', attendees: C.activeStaff().map(s => s.name), agenda: '1. 운영 현황 보고\n2. 급여 제공 및 안전 관리 점검\n3. 기관평가 자가점검 결과\n4. 종사자 교육 및 건의사항', content: tpl.content, decisions: tpl.decisions, next: '' };
    const ss = C.activeStaff();
    const body = '<input type="hidden" id="mtId" value="' + esc(mt ? mt.id : '') + '">'
      + '<div class="form-grid"><label class="field"><span>회의일</span><input id="mtDate" type="date" value="' + esc(x.date) + '"></label>'
      + '<label class="field"><span>장소</span><input id="mtPlace" type="text" value="' + esc(x.place || '') + '"></label></div>'
      + '<label class="field"><span>회의 제목</span><input id="mtTitle" type="text" value="' + esc(x.title || '') + '"></label>'
      + '<div class="field"><span>참석자</span><div class="tags">' + ss.map(s => {
        const on = (x.attendees || []).indexOf(s.name) >= 0;
        return '<button type="button" class="tag' + (on ? ' on' : '') + '" data-act="meet.att" data-name="' + esc(s.name) + '">' + esc(s.name) + '</button>';
      }).join('') + '</div><input id="mtAttExtra" type="text" placeholder="외부 참석자 (쉼표로 구분)" value="' + esc((x.attendees || []).filter(n => !ss.some(s => s.name === n)).join(', ')) + '" style="margin-top:6px"></div>'
      + '<label class="field"><span>안건</span><textarea id="mtAgenda" style="min-height:64px">' + esc(x.agenda || '') + '</textarea></label>'
      + '<label class="field"><span>회의 내용</span><textarea id="mtContent" style="min-height:150px">' + esc(x.content || '') + '</textarea></label>'
      + '<label class="field"><span>결정 사항</span><textarea id="mtDecisions" style="min-height:60px">' + esc(x.decisions || '') + '</textarea></label>'
      + '<label class="field"><span>다음 회의 · 일정</span><input id="mtNext" type="text" value="' + esc(x.next || '') + '"></label>'
      + '<button class="btn xs line" type="button" data-act="meet.tpl">📋 표준 서식으로 내용 채우기</button>';
    const actions = [{ label: '취소', cls: 'ghost' }];
    if (!isNew) actions.push({ label: '삭제', cls: 'danger', run: () => C.acts['meet.del']() });
    actions.push({ label: isNew ? '저장' : '저장', cls: 'primary', run: () => C.acts['meet.save']() });
    C.openModal({ title: isNew ? '🤝 회의록 작성' : '🤝 회의록 수정', body: body, actions: actions });
  }
  let attSplit = false;
  C.acts['meet.att'] = function (el) {
    attSplit = true;
    el.classList.toggle('on');
  };
  C.acts['meet.tpl'] = function () {
    const tpl = meetingTemplate();
    const c = $('#mtContent'), d = $('#mtDecisions');
    if (c) c.value = tpl.content; if (d) d.value = tpl.decisions;
    C.toast('표준 서식으로 내용을 채웠어요');
  };
  C.acts['meet.new'] = function () { if (!C.need('manageMeeting')) return; attSplit = false; openMeetingModal(null); };
  C.acts['meet.edit'] = function (el) { if (!C.need('manageMeeting')) return; const mt = C.state.meetings.find(x => x.id === el.getAttribute('data-id')); if (mt) { attSplit = false; openMeetingModal(mt); } };
  C.acts['meet.save'] = function () {
    if (!C.need('manageMeeting')) return;
    const g = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const id = g('mtId');
    const title = g('mtTitle') || '회의록';
    let attendees = [];
    if (attSplit) {
      document.querySelectorAll('.modal .tag.on').forEach(t => { const n = t.getAttribute('data-name'); if (n && attendees.indexOf(n) < 0) attendees.push(n); });
    } else {
      // 수정으로 열었을 때는 기존 참석자 이름 기준(버튼 .on 상태가 이미 반영됨)
      document.querySelectorAll('.modal .tag.on').forEach(t => { const n = t.getAttribute('data-name'); if (n && attendees.indexOf(n) < 0) attendees.push(n); });
    }
    g('mtAttExtra').split(',').map(s => s.trim()).filter(Boolean).forEach(n => { if (attendees.indexOf(n) < 0) attendees.push(n); });
    if (!attendees.length) attendees = C.activeStaff().map(s => s.name);
    const data = { date: g('mtDate') || C.today(), title: title, place: g('mtPlace'), attendees: attendees, agenda: g('mtAgenda'), content: g('mtContent'), decisions: g('mtDecisions'), next: g('mtNext'), authorId: C.currentUser().id, authorName: C.currentUser().name, upd: Date.now() };
    if (id) { const ex = C.state.meetings.find(x => x.id === id); if (ex) Object.assign(ex, data); }
    else { data.id = C.uid('mt'); data.createdAt = Date.now(); data.demo = false; C.state.meetings.push(data); }
    C.save(); C.closeModal(); C.render(); C.toast('💾 회의록을 저장했습니다', 'ok');
  };
  C.acts['meet.open'] = function (el) {
    const mt = C.state.meetings.find(x => x.id === el.getAttribute('data-id')); if (!mt) return;
    C.openModal({
      title: '🤝 ' + (mt.title || '회의록'),
      body: '<div class="doc-kv" style="grid-template-columns:auto 1fr auto 1fr"><span class="k">회의일</span><span class="v">' + esc(C.dateLong(mt.date)) + '</span><span class="k">장소</span><span class="v">' + esc(mt.place || '—') + '</span>'
        + '<span class="k">작성자</span><span class="v">' + esc(mt.authorName || C.staffName(mt.authorId)) + '</span><span class="k">참석자</span><span class="v">' + esc((mt.attendees || []).join(', ') || '—') + '</span></div>'
        + '<div class="sec-title">안건</div><div class="p-note" style="font-size:13px; white-space:pre-wrap">' + esc(mt.agenda || '—') + '</div>'
        + '<div class="sec-title">회의 내용</div><div class="p-note" style="font-size:13px; white-space:pre-wrap">' + esc(mt.content || '—') + '</div>'
        + '<div class="sec-title">결정 사항</div><div class="p-note" style="font-size:13px; white-space:pre-wrap">' + esc(mt.decisions || '—') + '</div>'
        + (mt.next ? '<div class="sec-title">다음 회의</div><div class="p-note" style="font-size:13px; white-space:pre-wrap">' + esc(mt.next) + '</div>' : '')
        + '<div class="btn-row" style="margin-top:12px"><button class="btn sm line" type="button" data-act="meet.printSaved" data-id="' + esc(mt.id) + '">🖨️ A4 인쇄</button></div>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };
  C.acts['meet.del'] = function (el) {
    if (!C.need('manageMeeting')) return;
    const id = el.getAttribute('data-id') || ($('#mtId') || {}).value || '';
    if (!id) return;
    C.closeModal();
    C.confirmBox('이 회의록을 삭제할까요?', '삭제', () => {
      C.state.meetings = C.state.meetings.filter(x => x.id !== id); C.tomb('meeting', id);
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  function printMeeting(mt) {
    const org = C.state.org;
    const inner = C.printHead('회의록', C.dateLong(mt.date) + ' · ' + (mt.place || ''), org.name)
      + '<div class="p-sec"><table class="p-table">'
      + '<tr><th>회의 제목</th><td colspan="3" class="left"><b>' + esc(mt.title || '') + '</b></td></tr>'
      + '<tr><th>일시</th><td>' + esc(C.dateLong(mt.date)) + '</td><th>장소</th><td>' + esc(mt.place || '—') + '</td></tr>'
      + '<tr><th>참석자</th><td colspan="3" class="left">' + esc((mt.attendees || []).join(', ') || '—') + '</td></tr>'
      + '<tr><th>작성자</th><td>' + esc(mt.authorName || C.staffName(mt.authorId)) + '</td><th>기관</th><td>' + esc(org.name || '') + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>1. 안건</h4><div class="p-note">' + esc(mt.agenda || '—') + '</div></div>'
      + '<div class="p-sec"><h4>2. 회의 내용</h4><div class="p-note">' + esc(mt.content || '—') + '</div></div>'
      + '<div class="p-sec"><h4>3. 결정 사항</h4><div class="p-note">' + esc(mt.decisions || '—') + '</div></div>'
      + (mt.next ? '<div class="p-sec"><h4>4. 다음 회의 · 일정</h4><div class="p-note">' + esc(mt.next) + '</div></div>' : '')
      + C.signBoxes('작성자', '시설장 확인')
      + C.printFoot('회의록 · 1/1');
    C.printDoc(C.sheet(inner));
  }
  C.acts['meet.printSaved'] = function (el) { const mt = C.state.meetings.find(x => x.id === el.getAttribute('data-id')); if (mt) printMeeting(mt); };

  C.evalmod = { printEvalReport, printMeeting, meetingTemplate };
})();
