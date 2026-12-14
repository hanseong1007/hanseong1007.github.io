/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 수업(반·선생님) · 수업일지 · 테스트 · 학습리포트
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money, comma, num } = P;

  /* ───────────────────────── 반 목록 ───────────────────────── */
  P.views.classes = function () {
    const classes = P.state.classes.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    let h = '';
    h += '<div class="page-head"><h2>수업·과제·리포트</h2><div class="sub">' + classes.length + '개 반</div></div>';

    h += '<div class="row wrap" style="margin-bottom:10px">'
      + '<button class="btn primary sm" type="button" data-act="classes.new">＋ 반 개설</button>'
      + '<button class="btn line sm" type="button" data-act="classes.teachers">👩‍🏫 선생님 관리</button>'
      + '<div class="spacer"></div>'
      + '<button class="btn line sm" type="button" data-act="reports.class">📄 반별 리포트</button></div>';

    if (!classes.length) {
      h += '<div class="card"><div class="empty"><span class="big">📚</span>반을 개설하면 요일·시간·수강료가 정해지고<br>출결·청구·수업일지가 이 반을 기준으로 움직입니다.</div>'
        + '<button class="btn primary block" type="button" data-act="classes.new">첫 반 개설</button></div>';
      return h;
    }

    const wd = ['일', '월', '화', '수', '목', '금', '토'];
    classes.forEach(c => {
      const t = P.teacher(c.teacherId);
      const cnt = P.classStudents(c.id).length;
      const days = (c.days || []).sort().map(d => wd[d]).join('·') || '요일 미정';
      h += '<div class="card" style="padding:14px">'
        + '<div class="row" style="align-items:flex-start"><div style="min-width:0;flex:1">'
        + '<div style="font-size:15.5px;font-weight:800;letter-spacing:-.3px">' + esc(c.name) + '</div>'
        + '<div class="tiny" style="margin-top:2px">' + esc((t && t.name ? t.name + ' 선생님 · ' : '') + (c.subject || '') + ' · ' + days + ' ' + (c.time || '')) + '</div>'
        + '<div class="tiny" style="margin-top:3px">학생 ' + cnt + '명 · 수강료 ' + money(c.fee) + (c.room ? ' · ' + esc(c.room) : '') + '</div>'
        + '</div><button class="iconmini" type="button" data-act="classes.edit" data-c="' + esc(c.id) + '" aria-label="반 수정">✏️</button></div>'
        + '<div class="grid3" style="margin-top:10px">'
        + '<button class="btn sm line" type="button" data-act="lesson.open" data-c="' + esc(c.id) + '" data-d="' + P.today() + '">수업일지</button>'
        + '<button class="btn sm line" type="button" data-act="students.ofclass" data-c="' + esc(c.id) + '">학생 ' + cnt + '</button>'
        + '<button class="btn sm line" type="button" data-act="reports.classOne" data-c="' + esc(c.id) + '">리포트</button>'
        + '</div></div>';
    });
    return h;
  };

  P.acts['students.ofclass'] = (el) => {
    const cid = el.getAttribute('data-c');
    const list = P.classStudents(cid);
    P.openModal({
      title: P.className(cid) + ' 학생 ' + list.length + '명',
      body: list.length ? list.map(s => '<button class="person" type="button" data-act="student.open" data-s="' + esc(s.id) + '">'
        + '<div class="ava">' + esc(P.initial(s.name)) + '</div><div class="body"><div class="n">' + esc(s.name) + '</div>'
        + '<div class="m">' + esc([s.school, s.grade].filter(Boolean).join(' ')) + '</div></div></button>').join('')
        : '<div class="empty">이 반에 학생이 없습니다.</div>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };

  /* 반 개설·수정 */
  P.acts['classes.new'] = () => openClass(null);
  P.acts['classes.edit'] = (el) => openClass(el.getAttribute('data-c'));

  function openClass(id) {
    const c = id ? P.klass(id) : null;
    const wd = ['일', '월', '화', '수', '목', '금', '토'];
    const body = '<div class="form-grid">'
      + '<label class="field full"><span>반 이름 *</span><input id="cl_name" value="' + esc(c ? c.name : '') + '" placeholder="중등 수학 A"></label>'
      + '<label class="field"><span>과목</span><input id="cl_subject" value="' + esc(c ? c.subject : '') + '" placeholder="수학"></label>'
      + '<label class="field"><span>담당 선생님</span><select id="cl_teacher"><option value="">—</option>'
      + P.state.teachers.map(t => '<option value="' + esc(t.id) + '"' + (c && c.teacherId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('')
      + '</select></label>'
      + '<label class="field"><span>수업 시간</span><input id="cl_time" type="time" value="' + esc(c ? c.time : '') + '"></label>'
      + '<label class="field"><span>강의실</span><input id="cl_room" value="' + esc(c ? c.room : '') + '" placeholder="A교실"></label>'
      + '<label class="field"><span>월 수강료 (원)</span><input id="cl_fee" inputmode="numeric" value="' + esc(c ? c.fee : '') + '" placeholder="280000"></label>'
      + '<div class="field full"><span>수업 요일</span><div class="row wrap" style="gap:6px">'
      + wd.map((n, i) => '<label class="chkline" style="border:1px solid var(--line);border-radius:10px;padding:6px 10px;font-size:12.5px"><input type="checkbox" class="cl_day" value="' + i + '"' + (c && (c.days || []).indexOf(i) >= 0 ? ' checked' : '') + '>' + n + '</label>').join('')
      + '</div></div>'
      + '<label class="field full"><span>메모</span><input id="cl_note" value="' + esc(c ? c.note : '') + '" placeholder="교재·진도 계획"></label>'
      + '</div>'
      + (c ? '<div style="margin-top:12px"><button class="btn sm danger" type="button" data-act="classes.remove" data-c="' + esc(c.id) + '">이 반 삭제</button></div>' : '');

    P.openModal({
      title: c ? '반 수정' : '반 개설',
      body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '저장', cls: 'primary', run: () => saveClass(c) }
      ]
    });
  }

  function saveClass(c) {
    const name = P.$('#cl_name').value.trim();
    if (!name) { P.toast('반 이름을 넣어 주세요', 'err'); return; }
    const data = {
      name,
      subject: P.$('#cl_subject').value.trim(),
      teacherId: P.$('#cl_teacher').value,
      time: P.$('#cl_time').value,
      room: P.$('#cl_room').value.trim(),
      fee: num(P.$('#cl_fee').value),
      days: P.$$('.cl_day').filter(x => x.checked).map(x => Number(x.value)),
      note: P.$('#cl_note').value.trim(),
      upd: Date.now()
    };
    if (c) Object.assign(c, data);
    else P.state.classes.push(Object.assign({ id: P.uid('c') }, data));
    P.save(); P.closeModal(); P.render();
    P.toast(c ? '반을 저장했습니다' : name + ' 반을 만들었습니다', 'ok');
  }

  P.acts['classes.remove'] = (el) => {
    const c = P.klass(el.getAttribute('data-c'));
    if (!c) return;
    const names = P.classStudents(c.id).map(s => s.name).join(', ');
    P.confirmBox('<b>' + esc(c.name) + '</b> 반을 삭제할까요?' + (names ? '<br><span class="tiny">이 반 학생: ' + esc(names) + ' (학생은 지워지지 않고 반만 빠집니다)</span>' : ''), '삭제', () => {
      P.state.classes = P.state.classes.filter(x => x !== c);
      P.state.students.forEach(s => { s.classIds = (s.classIds || []).filter(id => id !== c.id); });
      P.state.trash.class[c.id] = Date.now();
      P.save(); P.closeModal(); P.render(); P.toast('삭제했습니다');
    }, true);
  };

  /* 선생님 관리 */
  P.acts['classes.teachers'] = () => {
    const list = P.state.teachers;
    P.openModal({
      title: '선생님 관리',
      body: (list.length ? list.map(t => '<div class="list-line"><span class="vl"><b>' + esc(t.name) + '</b> <span class="tiny">' + esc(t.subject || '') + ' ' + esc(P.phoneDash(t.phone) || '') + '</span></span>'
        + '<button class="btn xs line" type="button" data-act="classes.teacherEdit" data-t="' + esc(t.id) + '">수정</button></div>').join('')
        : '<div class="empty" style="padding:12px 4px">등록된 선생님이 없습니다.</div>')
        + '<button class="btn primary block" type="button" data-act="classes.teacherNew" style="margin-top:10px">＋ 선생님 추가</button>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };
  P.acts['classes.teacherNew'] = () => teacherForm(null);
  P.acts['classes.teacherEdit'] = (el) => teacherForm(el.getAttribute('data-t'));
  function teacherForm(id) {
    const t = id ? P.teacher(id) : null;
    P.openModal({
      title: t ? '선생님 수정' : '선생님 추가',
      body: '<div class="form-grid">'
        + '<label class="field"><span>이름 *</span><input id="tc_name" value="' + esc(t ? t.name : '') + '"></label>'
        + '<label class="field"><span>과목</span><input id="tc_subject" value="' + esc(t ? t.subject : '') + '" placeholder="수학"></label>'
        + '<label class="field full"><span>연락처</span><input id="tc_phone" type="tel" value="' + esc(t ? t.phone : '') + '"></label></div>'
        + (t ? '<button class="btn sm danger" type="button" data-act="classes.teacherRemove" data-t="' + esc(t.id) + '" style="margin-top:12px">삭제</button>' : ''),
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '저장', cls: 'primary', run: () => {
            const name = P.$('#tc_name').value.trim();
            if (!name) { P.toast('이름을 넣어 주세요', 'err'); return; }
            const data = { name, subject: P.$('#tc_subject').value.trim(), phone: P.$('#tc_phone').value.trim(), upd: Date.now() };
            if (t) Object.assign(t, data);
            else P.state.teachers.push(Object.assign({ id: P.uid('tc') }, data));
            P.save(); P.closeModal(); P.render(); P.toast('저장했습니다', 'ok');
          }
        }
      ]
    });
  }
  P.acts['classes.teacherRemove'] = (el) => {
    const id = el.getAttribute('data-t');
    P.state.teachers = P.state.teachers.filter(t => t.id !== id);
    P.state.classes.forEach(c => { if (c.teacherId === id) c.teacherId = ''; });
    P.save(); P.closeModal(); P.render(); P.toast('선생님을 삭제했습니다');
  };

  /* ─────────────────────── 수업일지 ─────────────────────── */
  P.views.lesson = function (classId, query) {
    const c = P.klass(classId);
    if (!c) return '<div class="card"><div class="empty">반을 찾지 못했습니다.</div><button class="btn primary block" data-act="classes.go">수업으로</button></div>';
    const date = (query && query.d) || P.today();
    const rec = lessonOf(c.id, date) || { classId: c.id, date, progress: '', homework: '', links: '', qna: '', note: '' };
    const students = P.classStudents(c.id);
    const att = P.attByDate(date);
    const t = P.teacher(c.teacherId);

    let h = '';
    h += '<div class="page-head"><button class="btn xs ghost" type="button" data-act="classes.go">‹ 수업</button>'
      + '<div class="spacer"></div><button class="btn xs line" type="button" data-act="lesson.print" data-c="' + esc(c.id) + '" data-d="' + date + '">🖨 A4</button></div>';

    h += '<div class="card" style="padding:14px">'
      + '<div style="font-size:17px;font-weight:800;letter-spacing:-.4px">' + esc(c.name) + '</div>'
      + '<div class="tiny" style="margin-top:2px">' + esc((t && t.name ? t.name + ' 선생님 · ' : '') + (c.subject || '') + ' · 학생 ' + students.length + '명') + '</div>'
      + '<div class="row" style="margin-top:10px"><button class="iconmini" type="button" data-act="lesson.move" data-c="' + esc(c.id) + '" data-d="' + date + '" data-delta="-1">‹</button>'
      + '<div style="flex:1;text-align:center;font-weight:800;font-size:14px">' + esc(P.dateLabel(date)) + '</div>'
      + '<button class="iconmini" type="button" data-act="lesson.move" data-c="' + esc(c.id) + '" data-d="' + date + '" data-delta="1">›</button>'
      + '<button class="btn xs line" type="button" data-act="lesson.move" data-c="' + esc(c.id) + '" data-d="' + date + '" data-delta="0">오늘</button></div></div>';

    h += '<div class="card"><div class="card-head"><h2>오늘 수업일지</h2><span class="tiny" id="lessonSaved">' + (rec.id ? '저장됨 · ' + esc(P.relDay(rec.upd)) : '자동 저장') + '</span></div>'
      + '<label class="field"><span>진도</span><textarea data-lf="progress" data-c="' + esc(c.id) + '" data-d="' + date + '" placeholder="오늘 나간 진도">' + esc(rec.progress || '') + '</textarea></label>'
      + '<label class="field" style="margin-top:9px"><span>과제</span><textarea data-lf="homework" data-c="' + esc(c.id) + '" data-d="' + date + '" placeholder="과제와 제출 여부" style="min-height:64px">' + esc(rec.homework || '') + '</textarea></label>'
      + '<label class="field" style="margin-top:9px"><span>강의영상·자료 링크</span><input data-lf="links" data-c="' + esc(c.id) + '" data-d="' + date + '" value="' + esc(rec.links || '') + '" placeholder="https://... (여러 개는 줄바꿈)"></label>'
      + '<label class="field" style="margin-top:9px"><span>질의응답 메모</span><textarea data-lf="qna" data-c="' + esc(c.id) + '" data-d="' + date + '" placeholder="학생이 물어본 것·다음 시간에 다룰 것" style="min-height:64px">' + esc(rec.qna || '') + '</textarea></label>'
      + '</div>';

    h += '<div class="card"><div class="card-head"><h2>학생 ' + students.length + '명</h2><button class="more" type="button" data-act="lesson.allPresent" data-c="' + esc(c.id) + '" data-d="' + date + '">전원 출석</button></div>';
    if (!students.length) h += '<div class="empty" style="padding:12px 4px">이 반에 학생이 없습니다.<br><span class="tiny">학생 탭에서 학생을 반에 넣어 주세요.</span></div>';
    else students.forEach(s => {
      const a = att[s.id];
      const st = a ? a.status : '';
      h += '<div class="list-line" style="padding:8px 0">'
        + '<div style="width:30px;height:30px;border-radius:10px;background:var(--brand-l);color:var(--brand);display:grid;place-items:center;font-weight:800;font-size:12.5px">' + esc(P.initial(s.name)) + '</div>'
        + '<div class="vl" data-act="student.open" data-s="' + esc(s.id) + '" style="cursor:pointer">' + esc(s.name) + '</div>'
        + '<div class="seg" style="padding:2px;flex:0 0 auto">'
        + '<button type="button" class="' + (st === 'O' ? 'on' : '') + '" data-act="lesson.att" data-s="' + esc(s.id) + '" data-d="' + date + '" data-v="O" style="height:26px;padding:0 8px;font-size:11px">출석</button>'
        + '<button type="button" class="' + (st === 'L' ? 'on' : '') + '" data-act="lesson.att" data-s="' + esc(s.id) + '" data-d="' + date + '" data-v="L" style="height:26px;padding:0 8px;font-size:11px">지각</button>'
        + '<button type="button" class="' + (st === 'X' ? 'on' : '') + '" data-act="lesson.att" data-s="' + esc(s.id) + '" data-d="' + date + '" data-v="X" style="height:26px;padding:0 8px;font-size:11px">결석</button>'
        + '</div>'
        + '<button class="iconmini" type="button" data-act="student.score" data-s="' + esc(s.id) + '" aria-label="점수">＋</button></div>';
    });
    h += '</div>';

    return h;
  };

  function lessonOf(classId, date) {
    return P.state.lessons.find(l => l.classId === classId && l.date === date) || null;
  }

  function ensureLesson(classId, date) {
    let l = lessonOf(classId, date);
    if (!l) {
      l = { id: P.uid('l'), classId, date, progress: '', homework: '', links: '', qna: '', note: '', teacherId: (P.klass(classId) || {}).teacherId || '', upd: Date.now() };
      P.state.lessons.push(l);
    }
    return l;
  }

  P.acts['classes.go'] = () => P.go('/classes');
  P.acts['lesson.open'] = (el) => P.go('/lesson/' + el.getAttribute('data-c') + '?d=' + (el.getAttribute('data-d') || P.today()));
  P.acts['lesson.move'] = (el) => {
    const c = el.getAttribute('data-c'), d = el.getAttribute('data-d');
    const delta = Number(el.getAttribute('data-delta'));
    const nd = delta === 0 ? P.today() : P.shiftDate(d, delta);
    P.go('/lesson/' + c + '?d=' + nd);
  };
  P.acts['lesson.att'] = (el) => {
    const sid = el.getAttribute('data-s'), date = el.getAttribute('data-d'), v = el.getAttribute('data-v');
    let rec = P.attOf(sid, date);
    if (rec && rec.status === v) {
      P.state.attendance = P.state.attendance.filter(a => a !== rec);
      P.state.trash.attendance[rec.id] = Date.now();
    } else if (rec) {
      rec.status = v; rec.upd = Date.now();
    } else {
      P.state.attendance.push({ id: sid + '_' + date, studentId: sid, date, status: v, at: Date.now(), method: 'lesson', note: '', upd: Date.now() });
    }
    P.save(); P.render();
  };
  P.acts['lesson.allPresent'] = (el) => {
    const cid = el.getAttribute('data-c'), date = el.getAttribute('data-d');
    P.classStudents(cid).forEach(s => {
      let rec = P.attOf(s.id, date);
      if (rec) { rec.status = 'O'; rec.upd = Date.now(); }
      else P.state.attendance.push({ id: s.id + '_' + date, studentId: s.id, date, status: 'O', at: Date.now(), method: 'lesson', note: '', upd: Date.now() });
    });
    P.save(); P.render(); P.toast('전원 출석으로 기록했습니다', 'ok');
  };

  /* 수업일지 자동 저장 */
  let saveT = null;
  document.addEventListener('input', ev => {
    const el = ev.target.closest && ev.target.closest('[data-lf]');
    if (!el) return;
    const cid = el.getAttribute('data-c'), date = el.getAttribute('data-d'), key = el.getAttribute('data-lf');
    const rec = ensureLesson(cid, date);
    rec[key] = el.value;
    rec.upd = Date.now();
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      P.save();
      const el2 = P.$('#lessonSaved');
      if (el2) el2.textContent = '저장됨 · ' + P.hm(Date.now());
    }, 250);
  });

  P.acts['lesson.print'] = (el) => {
    const c = P.klass(el.getAttribute('data-c'));
    const date = el.getAttribute('data-d');
    const rec = lessonOf(c.id, date) || { progress: '', homework: '', links: '', qna: '' };
    const students = P.classStudents(c.id);
    const att = P.attByDate(date);
    const t = P.teacher(c.teacherId);
    const rows = students.map(s => {
      const a = att[s.id];
      return '<tr><td class="left">' + esc(s.name) + '</td><td class="left" style="font-size:8pt">' + esc([s.school, s.grade].filter(Boolean).join(' ')) + '</td><td>'
        + (a ? P.attendStatusText(a.status) : '') + '</td><td>' + (a && a.at ? esc(P.hm(a.at)) : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="4">학생 없음</td></tr>';
    const html = P.sheet(P.printHead('수업일지', P.dateLabel(date) + ' · ' + c.name + (t && t.name ? ' · ' + t.name + ' 선생님' : ''))
      + '<div class="p-sec"><h4>진도</h4><div class="p-note">' + esc(rec.progress || '—') + '</div></div>'
      + '<div class="p-sec"><h4>과제</h4><div class="p-note">' + esc(rec.homework || '—') + '</div></div>'
      + (rec.links ? '<div class="p-sec"><h4>자료 링크</h4><div class="p-note" style="word-break:break-all">' + esc(rec.links) + '</div></div>' : '')
      + (rec.qna ? '<div class="p-sec"><h4>질의응답 메모</h4><div class="p-note">' + esc(rec.qna) + '</div></div>' : '')
      + '<div class="p-sec"><h4>출결</h4><table class="p-table"><thead><tr><th class="left">학생</th><th class="left">학교·학년</th><th>출결</th><th>등원</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + P.signBoxes('확인') + P.printFoot(P.dateLabel(date)));
    P.printDoc(html);
  };

  /* ─────────────────────── 학습 리포트 ─────────────────────── */
  let lastReport = null;

  function statsFor(studentId, from, to) {
    const list = P.state.attendance.filter(a => a.studentId === studentId && a.date >= from && a.date <= to);
    const o = list.filter(a => a.status === 'O').length;
    const l = list.filter(a => a.status === 'L').length;
    const x = list.filter(a => a.status === 'X').length;
    const tests = P.state.tests.filter(t => t.studentId === studentId && t.date >= from && t.date <= to)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return { o, l, x, total: o + l + x, tests };
  }

  function buildReport(s, kind, from, to) {
    const st = statsFor(s.id, from, to);
    const tests = st.tests;
    const lessons = P.state.lessons.filter(l => (s.classIds || []).indexOf(l.classId) >= 0 && l.date >= from && l.date <= to)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const grades = tests.map(t => t.grade).filter(Boolean);
    const avg = tests.filter(t => num(t.max)).length
      ? Math.round(tests.reduce((sum, t) => sum + (num(t.score) / (num(t.max) || 100) * 100), 0) / tests.filter(t => num(t.max)).length) : null;

    const lines = [];
    lines.push('[' + (kind === 'daily' ? P.dateLabel(from) : P.monthLabel(from.slice(0, 7))) + ' 학습 리포트]');
    lines.push('');
    lines.push('■ 출결: 출석 ' + st.o + '회 · 지각 ' + st.l + '회 · 결석 ' + st.x + '회');
    if (tests.length) {
      lines.push('■ 평가: ' + tests.slice(-4).map(t => (t.name || t.subject || '테스트') + ' ' + (t.score != null ? t.score + (t.max ? '/' + t.max : '') : '')).join(', ')
        + (avg != null ? ' (평균 ' + avg + '점)' : ''));
    } else {
      lines.push('■ 평가: 이 기간 테스트 기록 없음');
    }
    if (grades.length) lines.push('■ 과제 태도: ' + grades.slice(-1)[0] + ' 등급');
    if (lessons.length) {
      const last = lessons[lessons.length - 1];
      lines.push('■ 수업 내용: ' + (last.progress || '').replace(/\n/g, ' ').slice(0, 140));
      const hw = lessons.map(l => l.homework).filter(Boolean).slice(-1)[0];
      if (hw) lines.push('■ 과제: ' + hw.replace(/\n/g, ' ').slice(0, 100));
    }
    const bad = tests.filter(t => num(t.note)).map(t => t.note).filter(Boolean);
    lines.push('');
    lines.push('■ 선생님 한마디');
    lines.push(bad.length ? ('· ' + bad.slice(-2).join('\n· ')) : '· ' + (st.o >= 8 ? '출석과 수업 태도가 안정적입니다. 지금 흐름을 이어가면 좋겠습니다.' : '조금 더 규칙적으로 참여하면 좋겠습니다. 함께 방법을 찾아보겠습니다.'));
    lines.push('');
    lines.push('- ' + (P.state.academy.name || '학원'));
    return lines.join('\n');
  }

  window.PlowReports = {
    open(studentId) {
      const s = P.student(studentId);
      if (!s) { P.toast('학생을 찾지 못했습니다', 'err'); return; }
      const m = P.thisMonth();
      const body = '<div class="form-grid">'
        + '<label class="field"><span>기간</span><select id="rp_kind">'
        + '<option value="monthly">이번 달 (' + esc(P.monthLabel(m)) + ')</option>'
        + '<option value="daily">오늘 (' + esc(P.dateLabel(P.today())) + ')</option>'
        + '</select></label>'
        + '<label class="field"><span>학생</span><input value="' + esc(s.name) + '" disabled></label>'
        + '</div>'
        + '<button class="btn line sm" type="button" data-act="reports.rebuild" data-s="' + esc(s.id) + '" style="margin-top:9px">🔄 내용 다시 만들기</button>'
        + '<label class="field" style="margin-top:9px"><span>리포트 내용 (고쳐서 보내도 됩니다)</span><textarea id="rp_text" style="min-height:240px;font-size:13px"></textarea></label>'
        + '<div class="row wrap" style="margin-top:9px">'
        + '<button class="btn sm line" type="button" data-act="reports.copy" data-s="' + esc(s.id) + '">📋 복사</button>'
        + '<button class="btn sm line" type="button" data-act="reports.sms" data-s="' + esc(s.id) + '">💬 문자</button>'
        + '<button class="btn sm line" type="button" data-act="reports.save" data-s="' + esc(s.id) + '">💾 저장</button>'
        + '<button class="btn sm primary" type="button" data-act="reports.print" data-s="' + esc(s.id) + '">🖨 A4 인쇄</button>'
        + '</div>';
      P.openModal({
        title: '학습 리포트', body,
        actions: [{ label: '닫기', cls: 'ghost' }],
        onOpen: () => { rebuildReport(s.id); }
      });
    }
  };

  function currentRange() {
    const kind = (P.$('#rp_kind') || {}).value || 'monthly';
    const m = P.thisMonth();
    if (kind === 'daily') return { kind, from: P.today(), to: P.today() };
    return { kind, from: m + '-01', to: m + '-' + P.pad2(P.daysInMonth(m)) };
  }

  function rebuildReport(studentId) {
    const s = P.student(studentId);
    const r = currentRange();
    const txt = buildReport(s, r.kind, r.from, r.to);
    const ta = P.$('#rp_text');
    if (ta) ta.value = txt;
    lastReport = { studentId, kind: r.kind, from: r.from, to: r.to, text: txt };
  }
  P.acts['reports.rebuild'] = (el) => rebuildReport(el.getAttribute('data-s'));

  P.acts['reports.copy'] = (el) => {
    const txt = (P.$('#rp_text') || {}).value || '';
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => P.toast('리포트를 복사했습니다', 'ok'));
    else P.toast('길게 눌러 복사해 주세요');
  };
  P.acts['reports.sms'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    const txt = (P.$('#rp_text') || {}).value || '';
    const to = P.digits(s && (s.parentPhone || s.phone));
    if (!to) { P.toast('학부모 번호가 없습니다', 'err'); return; }
    location.href = 'sms:' + to + '?body=' + encodeURIComponent(txt);
  };
  P.acts['reports.save'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    const txt = (P.$('#rp_text') || {}).value || '';
    const r = currentRange();
    P.state.reports.push({ id: P.uid('r'), studentId: s.id, kind: r.kind, from: r.from, to: r.to, text: txt, at: Date.now(), upd: Date.now() });
    P.save();
    if (P.state.messages) {
      /* 보낸 것으로 기록해 두면 카드에서 이력이 보입니다 (실제 발송은 문자 앱) */
    }
    P.toast('리포트를 저장했습니다', 'ok');
  };
  P.acts['reports.print'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    const txt = (P.$('#rp_text') || {}).value || '';
    const r = currentRange();
    const st = statsFor(s.id, r.from, r.to);
    const testRows = st.tests.length ? st.tests.map(t => '<tr><td class="left">' + esc(t.date) + '</td><td class="left">' + esc(t.name || t.subject || '테스트') +
      '</td><td>' + esc(t.score != null ? t.score : '') + '</td><td>' + esc(t.max || '') + '</td><td>' + esc(t.grade || '') + '</td></tr>').join('')
      : '<tr><td colspan="5">테스트 기록 없음</td></tr>';
    const html = P.sheet(P.printHead('학습 리포트', (r.kind === 'daily' ? P.dateLabel(r.from) : P.monthLabel(r.from.slice(0, 7))) + ' · ' + s.name)
      + '<div class="p-sec"><div class="p-kv"><span class="k">학생</span><span class="v">' + esc(s.name) + ' (' + esc([s.school, s.grade].filter(Boolean).join(' ')) + ')</span>'
      + '<span class="k">수강반</span><span class="v">' + esc(P.studentClassNames(s).join(', ') || '—') + '</span>'
      + '<span class="k">출결</span><span class="v">출석 ' + st.o + ' · 지각 ' + st.l + ' · 결석 ' + st.x + '</span></div></div>'
      + '<div class="p-sec"><h4>평가</h4><table class="p-table"><thead><tr><th>날짜</th><th class="left">평가</th><th>점수</th><th>만점</th><th>등급</th></tr></thead><tbody>' + testRows + '</tbody></table></div>'
      + '<div class="p-sec"><h4>리포트 내용</h4><div class="p-note">' + esc(reportBody(txt)) + '</div></div>'
      + P.signBoxes('확인') + P.printFoot(P.dateLabel(P.today()) + ' 작성'));
    P.printDoc(html);
  };

  /* 인쇄에는 위 요약(출결·평가)이 이미 표로 들어가므로 본문에서 겹치는 줄을 덜어 냅니다 */
  function reportBody(txt) {
    return String(txt || '').split('\n').filter(l => {
      const t = l.trim();
      if (/^\[.*리포트\]$/.test(t)) return false;
      if (/^■\s*(출결|평가|과제 태도)/.test(t)) return false;
      return true;
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* 반별 리포트 — 학생별 한 장 */
  P.acts['reports.class'] = () => {
    P.openModal({
      title: '반별 리포트',
      body: (P.state.classes.length ? P.state.classes.map(c => '<button class="person" type="button" data-act="reports.classOne" data-c="' + esc(c.id) + '">'
        + '<div class="ava g2">' + esc(P.initial(c.name)) + '</div><div class="body"><div class="n">' + esc(c.name) + '</div>'
        + '<div class="m">학생 ' + P.classStudents(c.id).length + '명</div></div></button>').join('')
        : '<div class="empty">반이 없습니다.</div>'),
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };

  P.acts['reports.classOne'] = (el) => {
    const cid = el.getAttribute('data-c');
    const c = P.klass(cid);
    const list = P.classStudents(cid);
    if (!list.length) { P.toast('이 반에 학생이 없습니다', 'err'); return; }
    const m = P.thisMonth();
    const from = m + '-01', to = m + '-' + P.pad2(P.daysInMonth(m));
    const sheets = list.map(s => {
      const st = statsFor(s.id, from, to);
      const txt = buildReport(s, 'monthly', from, to);
      return P.sheet(P.printHead('월간 학습 리포트', P.monthLabel(m) + ' · ' + c.name + ' · ' + s.name)
        + '<div class="p-sec"><div class="p-kv"><span class="k">출결</span><span class="v">출석 ' + st.o + '회 · 지각 ' + st.l + '회 · 결석 ' + st.x + '회</span>'
        + '<span class="k">수강반</span><span class="v">' + esc(P.studentClassNames(s).join(', ')) + '</span></div></div>'
        + '<div class="p-sec"><h4>이번 달 이야기</h4><div class="p-note">' + esc(reportBody(txt)) + '</div></div>'
        + P.signBoxes('확인') + P.printFoot(P.monthLabel(m)));
    }).join('');
    P.closeModal();
    P.printDoc(sheets);
  };
})();
