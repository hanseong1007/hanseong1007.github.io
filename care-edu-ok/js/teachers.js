/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 강사 명부 · 일별 출근·퇴근 · 월간 누적 근무시간
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc, num } = E;

  function curMonth() { return E.getUi('tch.month', '') || E.thisMonth(); }

  function workHours(w) {
    const d = E.timeDiff(w.inAt, w.outAt);
    if (d == null || d <= 0) return 0;
    return Math.max(0, d - num(w.breakMin)) / 60;
  }
  function monthTotals(tid, month) {
    let h = 0, days = 0;
    E.state.work.forEach(w => {
      if (w.teacherId !== tid || String(w.date || '').slice(0, 7) !== month) return;
      days++;
      h += workHours(w);
    });
    return { hours: Math.round(h * 10) / 10, days: days };
  }

  E.views['/teachers'] = function () {
    const m = curMonth();
    const list = E.state.teachers;
    let totalH = 0, totalD = 0;
    list.forEach(t => { const mt = monthTotals(t.id, m); totalH += mt.hours; totalD += mt.days; });

    let h = '<div class="page-head"><h2>강사 근태</h2><div class="sub">' + list.length + '명 · 이번 달 ' + E.fmtH(totalH) + '시간</div></div>';
    h += '<div class="datenav">'
      + '<button class="nav" type="button" data-act="tch.month" data-d="-1" aria-label="이전 달">‹</button>'
      + '<div class="dtxt">' + esc(E.monthLabel(m)) + '<small>월간 누적 근무시간</small></div>'
      + '<button class="nav" type="button" data-act="tch.month" data-d="1" aria-label="다음 달">›</button>'
      + '<button class="btn sm line" type="button" data-act="tch.thismonth" style="flex:0 0 auto">이번 달</button>'
      + '</div>';
    h += '<div class="btn-row" style="margin-bottom:10px">'
      + '<button class="btn primary sm" type="button" data-act="tch.new">＋ 강사 등록</button>'
      + '</div>';

    if (!list.length) {
      h += '<div class="card"><div class="empty"><span class="big">🧑‍🏫</span>아직 등록된 강사가 없어요.<br>강사를 등록하면 담당 과목·반과 출근·퇴근 기록, 월간 누적 근무시간을 관리할 수 있습니다.</div>'
        + '<div class="btn-row"><button class="btn primary" type="button" data-act="tch.new">＋ 첫 강사 등록</button>'
        + '<button class="btn line" type="button" data-act="seed.fill">예시 자료 넣기</button></div></div>';
      return h;
    }

    list.forEach(t => {
      const mt = monthTotals(t.id, m);
      const recs = E.state.work.filter(w => w.teacherId === t.id && String(w.date || '').slice(0, 7) === m).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const clNames = (t.classIds || []).map(id => (E.classOf(id) || {}).name).filter(Boolean);
      const todayRec = E.state.work.find(w => w.teacherId === t.id && w.date === E.today());
      h += '<div class="tc" data-t="' + esc(t.id) + '">'
        + '<div class="tc-head"><div class="av">' + esc(E.initial(t.name)) + '</div>'
        + '<div style="min-width:0"><div class="nm">' + esc(t.name) + '</div>'
        + '<div class="meta">' + esc(t.subjects || '담당 과목 미입력') + (clNames.length ? ' · ' + esc(clNames.join(', ')) : '') + '</div></div>'
        + '<div class="sum"><b>' + E.fmtH(mt.hours) + 'h</b><span>출근 ' + mt.days + '일</span></div></div>';

      h += '<div class="btn-row" style="margin-top:8px">'
        + '<button class="btn xs primary" type="button" data-act="tch.today" data-t="' + esc(t.id) + '">' + (todayRec ? (todayRec.outAt ? '오늘 완료' : '퇴근 기록') : '오늘 출근') + '</button>'
        + '<button class="btn xs line" type="button" data-act="tch.rec" data-t="' + esc(t.id) + '">＋ 기록 추가</button>'
        + '<button class="btn xs ghost" type="button" data-act="tch.edit" data-t="' + esc(t.id) + '">정보</button>'
        + '</div>';

      if (!recs.length) {
        h += '<div class="tiny" style="margin-top:8px">' + esc(E.monthLabel(m)) + ' 근무 기록이 없습니다.</div>';
      } else {
        recs.forEach(w => {
          h += '<div class="wk">'
            + '<b>' + esc(String(w.date).slice(5).replace('-', '/')) + ' (' + E.dow(w.date) + ')</b>'
            + '<span>' + esc(w.inAt || '—') + ' ~ ' + esc(w.outAt || '—') + '</span>'
            + (num(w.breakMin) ? '<span class="tiny">휴게 ' + num(w.breakMin) + '분</span>' : '')
            + (w.memo ? '<span class="tiny" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:90px">' + esc(w.memo) + '</span>' : '')
            + '<span class="hrs">' + E.fmtH(workHours(w)) + 'h</span>'
            + '<button class="btn xs ghost" type="button" data-act="tch.rec" data-t="' + esc(t.id) + '" data-id="' + esc(w.id) + '">✏️</button>'
            + '</div>';
        });
      }
      h += '</div>';
    });
    return h;
  };

  E.acts['tch.month'] = (el) => { E.setUi('tch.month', E.addMonth(curMonth(), Number(el.getAttribute('data-d')) || 1)); E.render(); };
  E.acts['tch.thismonth'] = () => { E.setUi('tch.month', E.thisMonth()); E.render(); };

  /* 강사 등록·정보 */
  E.acts['tch.new'] = () => { if (!E.need('manageTeachers')) return; openTeacherModal(null); };
  E.acts['tch.edit'] = (el) => { if (!E.need('manageTeachers')) return; openTeacherModal(E.teacherOf(el.getAttribute('data-t'))); };
  function openTeacherModal(t) {
    const isNew = !t;
    const x = t || { name: '', phone: '', subjects: '', classIds: [], memo: '' };
    const classes = E.state.classes;
    let body = '<div class="row2">'
      + '<label class="field"><span>강사 이름</span><input id="tcName" type="text" value="' + esc(x.name) + '" placeholder="김강사"></label>'
      + '<label class="field"><span>연락처</span><input id="tcPhone" type="tel" inputmode="tel" value="' + esc(x.phone || '') + '" placeholder="010-0000-0000"></label>'
      + '</div>'
      + '<label class="field"><span>담당 과목</span><input id="tcSubjects" type="text" value="' + esc(x.subjects || '') + '" placeholder="예) 이론(요양보호개론) · 실기연습"></label>'
      + '<div class="field"><span>담당 반</span><div style="display:flex; flex-wrap:wrap; gap:4px 0">'
      + (classes.length ? classes.map(c => '<label class="check"><input type="checkbox" data-tcc value="' + esc(c.id) + '"' + ((x.classIds || []).indexOf(c.id) >= 0 ? ' checked' : '') + '>' + esc(c.name) + '</label>').join('') : '<span class="tiny">등록된 반이 없습니다</span>')
      + '</div></div>'
      + '<label class="field"><span>메모</span><input id="tcMemo" type="text" value="' + esc(x.memo || '') + '"></label>';
    E.openModal({
      title: isNew ? '강사 등록' : '강사 정보',
      body: body,
      actions: [
        (isNew ? null : { label: '강사 삭제', cls: 'danger', run: () => { E.closeModal(); E.confirmBox('<b>' + esc(t.name) + '</b> 강사와 근무 기록을 삭제할까요?', '삭제', () => {
          E.state.teachers = E.state.teachers.filter(y => y.id !== t.id); E.tomb('teacher', t.id);
          E.state.work.filter(w => w.teacherId === t.id).forEach(w => E.tomb('work', w.id)); E.state.work = E.state.work.filter(w => w.teacherId !== t.id);
          E.save(); E.closeModal(); E.toast('강사를 삭제했습니다'); E.render();
        }, true); } }),
        { label: '취소', cls: 'ghost' },
        { label: isNew ? '등록' : '저장', cls: 'primary', run: () => {
          const name = ((E.$('#tcName') || {}).value || '').trim();
          if (!name) { E.toast('강사 이름을 넣어 주세요', 'err'); return; }
          const target = t || { id: E.uid('tch'), upd: 0 };
          target.name = name; target.phone = E.digits((E.$('#tcPhone') || {}).value || '');
          target.subjects = ((E.$('#tcSubjects') || {}).value || '').trim();
          target.classIds = E.$$('#modalHost [data-tcc]:checked').map(y => y.value);
          target.memo = ((E.$('#tcMemo') || {}).value || '').trim();
          target.upd = Date.now();
          if (isNew) E.state.teachers.push(target);
          E.save(); E.closeModal(); E.toast(isNew ? '강사를 등록했습니다' : '강사 정보를 저장했습니다', 'ok'); E.render();
        } }
      ].filter(Boolean)
    });
  }

  /* 일별 근무 기록 */
  E.acts['tch.rec'] = (el) => {
    if (!E.need('writeWork')) return;
    const tid = el.getAttribute('data-t'); const id = el.getAttribute('data-id');
    const t = E.teacherOf(tid); if (!t) return;
    const isNew = !id;
    const w = isNew ? { date: E.today(), inAt: '09:00', outAt: '18:00', breakMin: 60, memo: '' } : (E.state.work.find(x => x.id === id) || {});
    const body = '<div class="alert info" style="margin-bottom:9px"><b>' + esc(t.name) + '</b> 강사 근무 기록</div>'
      + '<label class="field"><span>근무일</span><input id="wkDate" type="date" value="' + esc(w.date || E.today()) + '"></label>'
      + '<div class="row2"><label class="field"><span>출근 시각</span><input id="wkIn" type="time" value="' + esc(w.inAt || '') + '"></label>'
      + '<label class="field"><span>퇴근 시각</span><input id="wkOut" type="time" value="' + esc(w.outAt || '') + '"></label></div>'
      + '<div class="row2"><label class="field"><span>휴게 시간(분)</span><input id="wkBreak" type="number" inputmode="numeric" value="' + esc(w.breakMin == null ? 60 : w.breakMin) + '"></label>'
      + '<label class="field"><span>비고</span><input id="wkMemo" type="text" value="' + esc(w.memo || '') + '" placeholder="예) 보수교육 8시간"></label></div>'
      + '<p class="tiny">근무시간 = (퇴근 − 출근 − 휴게) 로 계산해 월간 누적에 더합니다.</p>';
    E.openModal({
      title: isNew ? '근무 기록 추가' : '근무 기록 수정', body: body,
      actions: [
        (isNew ? null : { label: '삭제', cls: 'danger', run: () => { E.state.work = E.state.work.filter(x => x.id !== id); E.tomb('work', id); E.save(); E.closeModal(); E.toast('근무 기록을 삭제했습니다'); E.render(); } }),
        { label: '취소', cls: 'ghost' },
        { label: '저장', cls: 'primary', run: () => {
          const date = (E.$('#wkDate') || {}).value || E.today();
          const inAt = ((E.$('#wkIn') || {}).value || '').slice(0, 5);
          const outAt = ((E.$('#wkOut') || {}).value || '').slice(0, 5);
          if (!inAt) { E.toast('출근 시각을 넣어 주세요', 'err'); return; }
          if (outAt && E.timeDiff(inAt, outAt) != null && E.timeDiff(inAt, outAt) < 0) { E.toast('퇴근 시각이 출근 시각보다 빠릅니다', 'err'); return; }
          let target = isNew ? null : E.state.work.find(x => x.id === id);
          if (!target) {
            target = E.state.work.find(x => x.teacherId === tid && x.date === date);
            if (target && isNew) { E.toast('그 날짜 기록이 이미 있어 수정으로 엽니다', 'err'); }
          }
          if (!target) { target = { id: E.uid('wk'), teacherId: tid, upd: 0 }; E.state.work.push(target); }
          target.date = date; target.inAt = inAt; target.outAt = outAt;
          target.breakMin = Math.max(0, num((E.$('#wkBreak') || {}).value));
          target.memo = ((E.$('#wkMemo') || {}).value || '').trim();
          target.upd = Date.now();
          E.save(); E.closeModal(); E.toast('근무 기록을 저장했습니다', 'ok'); E.render();
        } }
      ].filter(Boolean)
    });
  };
  E.acts['tch.today'] = (el) => {
    if (!E.need('writeWork')) return;
    const tid = el.getAttribute('data-t'); const t = E.teacherOf(tid); if (!t) return;
    const today = E.today();
    let w = E.state.work.find(x => x.teacherId === tid && x.date === today);
    if (!w) {
      w = { id: E.uid('wk'), teacherId: tid, date: today, inAt: E.nowHM(), outAt: '', breakMin: 60, memo: '', upd: Date.now() };
      E.state.work.push(w); E.save(); E.toast(t.name + ' 출근 ' + w.inAt + ' 기록', 'ok'); E.render();
      return;
    }
    if (!w.outAt) {
      w.outAt = E.nowHM(); w.upd = Date.now(); E.save();
      E.toast(t.name + ' 퇴근 ' + w.outAt + ' · ' + E.fmtH(workHours(w)) + '시간', 'ok'); E.render();
      return;
    }
    // 이미 완료된 날은 수정 창으로
    const btn = document.createElement('button'); btn.setAttribute('data-t', tid); btn.setAttribute('data-id', w.id);
    E.acts['tch.rec'](btn);
  };
})();
