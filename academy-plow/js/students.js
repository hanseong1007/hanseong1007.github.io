/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 학생·상담 (명단 · 카드 · 엑셀 일괄 등록)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money, comma, num } = P;

  let q = '';
  let filterClass = '';
  let filterStatus = '재원';

  function nextNo() {
    let n = 1001;
    P.state.students.forEach(s => { const v = num(s.no); if (v >= n) n = v + 1; });
    return String(n);
  }

  function tagsOf(s) { return Array.isArray(s.tags) ? s.tags : []; }

  /* ─────────────────────────── 명단 ─────────────────────────── */
  P.views.students = function () {
    const all = P.state.students;
    let h = '';
    h += '<div class="page-head"><h2>학생·상담</h2><div class="sub">' + all.filter(s => s.status !== '퇴원').length + '명 재원</div></div>';

    h += '<div class="searchbar"><input id="stuSearch" type="search" inputmode="search" placeholder="이름 · 전화번호로 찾기" value="' + esc(q) + '" autocomplete="off">'
      + '<button class="btn primary" type="button" data-act="student.new">＋ 등록</button></div>';

    h += '<div class="chips">'
      + ['재원', '퇴원', '전체'].map(v => '<button class="chip ' + (filterStatus === v ? 'on' : '') + '" type="button" data-act="student.status" data-v="' + v + '">' + v + '</button>').join('')
      + '<span style="width:1px;background:var(--line);margin:0 3px"></span>'
      + '<button class="chip ' + (filterClass ? '' : 'on') + '" type="button" data-act="student.fclass" data-c="">반 전체</button>'
      + P.state.classes.map(c => '<button class="chip ' + (filterClass === c.id ? 'on' : '') + '" type="button" data-act="student.fclass" data-c="' + esc(c.id) + '">' + esc(c.name) + '</button>').join('')
      + '</div>';

    h += '<div id="stuList">' + studentListHtml() + '</div>';
    return h;
  };

  function studentListHtml() {
    const all = P.state.students;
    const kw = q.trim();
    let list = all.filter(s => {
      if (filterStatus === '재원' && s.status === '퇴원') return false;
      if (filterStatus === '퇴원' && s.status !== '퇴원') return false;
      if (filterClass && (s.classIds || []).indexOf(filterClass) < 0) return false;
      if (!kw) return true;
      const hay = [s.name, s.school, s.grade, s.parent, s.phone, s.parentPhone, P.digits(s.phone), P.digits(s.parentPhone), (s.tags || []).join(' ')].join(' ').toLowerCase();
      const kd = P.digits(kw);
      return hay.indexOf(kw.toLowerCase()) >= 0 || (kd.length >= 3 && (P.digits(s.phone) + P.digits(s.parentPhone)).indexOf(kd) >= 0);
    });
    list = list.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));

    let h = '';
    if (!all.length) {
      return '<div class="card"><div class="empty"><span class="big">👩‍🎓</span>학생을 등록하면 명단·출결·청구가 모두 이어집니다.</div>'
        + '<div class="grid2"><button class="btn line" type="button" data-act="student.upload">엑셀 일괄 등록</button>'
        + '<button class="btn primary" type="button" data-act="student.new">첫 학생 등록</button></div></div>';
    }
    if (!list.length) {
      return '<div class="card"><div class="empty">조건에 맞는 학생이 없습니다.<br><span class="tiny">이름·전화번호 뒤 4자리로도 찾을 수 있습니다.</span></div></div>';
    }

    h += '<div class="row" style="margin:2px 2px 8px"><span class="tiny">' + list.length + '명</span><div class="spacer"></div>'
      + '<button class="btn xs ghost" type="button" data-act="student.upload">📥 엑셀 일괄 등록</button></div>';

    const byClass = {};
    list.forEach(s => {
      const key = P.studentClassNames(s).join(' · ') || '반 미지정';
      (byClass[key] = byClass[key] || []).push(s);
    });

    Object.keys(byClass).sort((a, b) => a.localeCompare(b, 'ko')).forEach(key => {
      h += '<div class="tiny" style="margin:8px 3px 5px;font-weight:800;color:var(--sub)">' + esc(key) + ' · ' + byClass[key].length + '명</div>';
      byClass[key].forEach(s => {
        const today = P.attOf(s.id, P.today());
        const unpaid = P.billsInMonth(P.thisMonth()).filter(b => b.studentId === s.id && P.billLeft(b) > 0 && b.status !== '취소');
        h += '<button class="person" type="button" data-act="student.open" data-s="' + esc(s.id) + '">'
          + '<div class="ava">' + esc(P.initial(s.name)) + '</div>'
          + '<div class="body"><div class="n">' + esc(s.name) + (s.status === '퇴원' ? ' <span class="tiny">(퇴원)</span>' : '')
          + (tagsOf(s).length ? ' ' + tagsOf(s).slice(0, 2).map(t => '<span class="tagdot">' + esc(t) + '</span>').join('') : '') + '</div>'
          + '<div class="m">' + esc([s.school, s.grade].filter(Boolean).join(' ') || '학교 미입력') + ' · '
          + esc(P.phoneDash(s.parentPhone || s.phone) || '연락처 없음') + '</div></div>'
          + '<div class="right">' + (unpaid.length ? '<span class="b no">미납</span> ' : '')
          + (today ? '<span class="b ' + (today.status === 'O' ? 'ok' : today.status === 'L' ? 'late' : 'no') + '">' + P.attendStatusText(today.status) + '</span>'
            : '<span class="b mute">미등원</span>') + '</div></button>';
      });
    });
    return h;
  }

  /* 빠른 검색 — 목록만 다시 그려 입력 중 포커스를 잃지 않습니다 */
  let searchTimer = null;
  document.addEventListener('input', ev => {
    const el = ev.target.closest && ev.target.closest('#stuSearch');
    if (!el) return;
    q = el.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const box = P.$('#stuList');
      if (box) box.innerHTML = studentListHtml();
    }, 120);
  });

  P.acts['student.status'] = (el) => { filterStatus = el.getAttribute('data-v'); P.render(); };
  P.acts['student.fclass'] = (el) => { filterClass = el.getAttribute('data-c') || ''; P.render(); };
  P.acts['student.open'] = (el) => P.go('/student/' + el.getAttribute('data-s'));

  /* ─────────────────────── 학생 카드(상세) ─────────────────────── */
  P.views.student = function (id) {
    const s = P.student(id);
    if (!s) return '<div class="card"><div class="empty">학생을 찾지 못했습니다.</div><button class="btn primary block" data-act="students.back">명단으로</button></div>';

    const m = P.thisMonth();
    const att = P.state.attendance.filter(a => a.studentId === s.id && String(a.date || '').slice(0, 7) === m);
    const o = att.filter(a => a.status === 'O').length, l = att.filter(a => a.status === 'L').length, x = att.filter(a => a.status === 'X').length;
    const bills = P.state.bills.filter(b => b.studentId === s.id).sort((a, b) => b.month.localeCompare(a.month));
    const tests = P.state.tests.filter(t => t.studentId === s.id).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);
    const consults = P.state.consults.filter(c => c.studentId === s.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const msgs = P.state.messages.filter(x2 => x2.studentId === s.id).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 4);
    const lessons = P.state.lessons.filter(ls => (s.classIds || []).indexOf(ls.classId) >= 0).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 3);
    const today = P.attOf(s.id, P.today());

    let h = '';
    h += '<div class="page-head"><button class="btn xs ghost" type="button" data-act="students.back">‹ 명단</button>'
      + '<div class="spacer"></div><button class="btn xs line" type="button" data-act="student.edit" data-s="' + esc(s.id) + '">✏️ 수정</button></div>';

    h += '<div class="card" style="padding:16px">'
      + '<div class="row" style="align-items:flex-start">'
      + '<div class="ava" style="width:52px;height:52px;border-radius:16px;background:var(--brand-l);color:var(--brand);display:grid;place-items:center;font-size:20px;font-weight:800">' + esc(P.initial(s.name)) + '</div>'
      + '<div style="min-width:0;flex:1"><div style="font-size:19px;font-weight:800;letter-spacing:-.4px">' + esc(s.name) + '</div>'
      + '<div class="tiny" style="margin-top:2px">' + esc([s.school, s.grade].filter(Boolean).join(' ') || '학교 미입력') + ' · 키패드 ' + esc(s.no || '—') + '</div>'
      + '<div style="margin-top:5px">' + (s.classIds || []).map(cid => '<span class="b info" style="margin-right:4px">' + esc(P.className(cid)) + '</span>').join('') + '</div></div>'
      + '<div style="text-align:right"><span class="b ' + (s.status === '퇴원' ? 'mute' : 'ok') + '">' + esc(s.status || '재원') + '</span></div></div>'
      + '<div class="grid3" style="margin-top:12px">'
      + (s.parentPhone || s.phone ? '<a class="btn sm line" href="tel:' + esc(P.digits(s.parentPhone || s.phone)) + '">📞 전화</a>' : '<button class="btn sm line" type="button" disabled>📞 전화</button>')
      + (s.parentPhone || s.phone ? '<a class="btn sm line" href="sms:' + esc(P.digits(s.parentPhone || s.phone)) + '">💬 문자</a>' : '<button class="btn sm line" type="button" disabled>💬 문자</button>')
      + '<button class="btn sm ' + (today ? 'line' : 'primary') + '" type="button" data-act="student.checkin" data-s="' + esc(s.id) + '">' + (today ? '✅ ' + esc(P.hm(today.at || Date.now())) + ' 등원' : '⌨️ 출석') + '</button>'
      + '</div>'
      + '<div class="list-line" style="margin-top:8px"><span class="lb">학부모</span><span class="vl">' + esc(s.parent || '—') + ' ' + esc(P.phoneDash(s.parentPhone) || '') + '</span></div>'
      + (s.memo ? '<div class="list-line"><span class="lb">메모</span><span class="vl">' + esc(s.memo) + '</span></div>' : '')
      + '</div>';

    h += '<div class="card"><div class="card-head"><h2>이번 달 출결</h2><span class="tiny">' + esc(P.monthLabel(m)) + '</span></div>'
      + '<div class="att-sum"><div class="o"><div class="k">출석</div><div class="v">' + o + '</div></div>'
      + '<div class="l"><div class="k">지각</div><div class="v">' + l + '</div></div>'
      + '<div class="x"><div class="k">결석</div><div class="v">' + x + '</div></div></div>'
      + '<div class="row" style="margin-top:10px"><button class="btn sm line" type="button" data-act="attend.go">출석부 열기 ›</button></div></div>';

    /* 수강 + 학습 */
    h += '<div class="card"><div class="card-head"><h2>수강·학습</h2><button class="more" type="button" data-act="student.report" data-s="' + esc(s.id) + '">리포트 ›</button></div>';
    h += '<div class="list-line"><span class="lb">수강료</span><span class="vl">' + money(P.studentFee(s)) + (num(s.sibling) ? ' <span class="tiny">(형제할인 −' + comma(s.sibling) + '원)</span>' : '') + '</span></div>';
    if (!tests.length) h += '<div class="empty" style="padding:12px 4px">아직 테스트 기록이 없습니다.</div>';
    else {
      h += '<div style="margin-top:4px">';
      tests.forEach(t => {
        h += '<div class="list-line"><span class="lb">' + esc(t.date.slice(5)) + '</span><span class="vl">' + esc(t.name || t.subject || '테스트')
          + ' <b>' + esc(t.score != null ? t.score + (t.max ? '/' + t.max : '') : '') + '</b>'
          + (t.grade ? ' <span class="b info">' + esc(t.grade) + '</span>' : '') + '</span></div>';
      });
      h += '</div>';
    }
    if (lessons.length) {
      h += '<div class="tiny" style="margin-top:8px;font-weight:800;color:var(--sub)">최근 수업일지</div>';
      lessons.forEach(ls => {
        h += '<div class="list-line"><span class="lb">' + esc(ls.date.slice(5)) + '</span><span class="vl" style="font-weight:500;font-size:12.5px">' + esc((ls.progress || '').slice(0, 60)) + '</span></div>';
      });
    }
    h += '<div class="row" style="margin-top:10px"><button class="btn sm line" type="button" data-act="student.score" data-s="' + esc(s.id) + '">＋ 점수·등급</button>'
      + '<button class="btn sm line" type="button" data-act="student.report" data-s="' + esc(s.id) + '">📝 리포트</button></div></div>';

    /* 청구 */
    h += '<div class="card"><div class="card-head"><h2>청구·납입</h2><button class="more" type="button" data-act="student.bill" data-s="' + esc(s.id) + '">＋ 청구</button></div>';
    if (!bills.length) h += '<div class="empty" style="padding:12px 4px">청구 내역이 없습니다.</div>';
    else bills.slice(0, 6).forEach(b => {
      h += '<div class="bill-row"><div class="body"><div class="n">' + esc(P.monthLabel(b.month)) + '</div>'
        + '<div class="m">' + esc(b.method || '') + (b.paidAt ? ' · ' + esc(b.paidAt) : '') + '</div></div>'
        + '<div class="am">' + money(b.amount) + '<small>' + (P.billLeft(b) > 0 ? '<span style="color:var(--no)">미납 ' + comma(P.billLeft(b)) + '</span>' : '완납') + '</small></div></div>';
    });
    h += '</div>';

    /* 상담 */
    h += '<div class="card"><div class="card-head"><h2>상담 기록 ' + consults.length + '</h2><button class="more" type="button" data-act="student.consult" data-s="' + esc(s.id) + '">＋ 상담</button></div>';
    if (!consults.length) h += '<div class="empty" style="padding:12px 4px">상담 기록을 남겨 보세요.</div>';
    else {
      h += '<div class="timeline">';
      consults.slice(0, 5).forEach(c => {
        h += '<div class="tl-item"><div class="d">' + esc(c.date) + ' · ' + esc(c.kind || '상담') + (c.who ? ' (' + esc(c.who) + ')' : '') + '</div>'
          + '<div class="t">' + esc(c.text || '') + (c.next ? '\n→ 다음: ' + esc(c.next) : '') + '</div></div>';
      });
      h += '</div>';
    }
    h += '</div>';

    /* 메시지 이력 */
    h += '<div class="card"><div class="card-head"><h2>메시지 이력</h2><button class="more" type="button" data-act="student.message" data-s="' + esc(s.id) + '">＋ 보내기</button></div>';
    if (!msgs.length) h += '<div class="empty" style="padding:12px 4px">보낸 메시지가 없습니다.</div>';
    else msgs.forEach(mg => {
      h += '<div class="list-line" style="align-items:flex-start"><span class="lb">' + esc(P.relDay(mg.at)) + '</span>'
        + '<span class="vl" style="font-weight:500;font-size:12.5px;white-space:pre-wrap">' + esc((mg.text || '').slice(0, 90)) + '</span></div>';
    });
    h += '</div>';

    h += '<div class="row" style="margin:4px 0 20px"><button class="btn sm ghost" type="button" data-act="student.archive" data-s="' + esc(s.id) + '">' + (s.status === '퇴원' ? '재원으로 되돌리기' : '퇴원 처리') + '</button>'
      + '<div class="spacer"></div><button class="btn sm danger" type="button" data-act="student.remove" data-s="' + esc(s.id) + '">삭제</button></div>';

    return h;
  };

  P.acts['students.back'] = () => P.go('/students');
  P.acts['attend.go'] = () => P.go('/attend');

  P.acts['student.checkin'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    const t = P.today();
    let rec = P.attOf(s.id, t);
    if (rec) { P.toast('오늘 이미 기록이 있습니다 (' + P.attendStatusText(rec.status) + ')'); return; }
    P.state.attendance.push({ id: s.id + '_' + t, studentId: s.id, date: t, status: 'O', at: Date.now(), method: 'detail', note: '', upd: Date.now() });
    P.save(); P.render(); P.toast(s.name + ' 출석 처리했습니다', 'ok');
  };

  P.acts['student.archive'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    s.status = s.status === '퇴원' ? '재원' : '퇴원';
    s.upd = Date.now();
    P.save(); P.render();
    P.toast(s.name + ' → ' + s.status, 'ok');
  };

  P.acts['student.remove'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    P.confirmBox('<b>' + esc(s.name) + '</b> 학생을 완전히 지울까요?<br>출결·청구·상담 기록도 함께 사라집니다.', '삭제', () => {
      const now = Date.now();
      ['students', 'attendance', 'bills', 'consults', 'tests', 'reports', 'messages'].forEach(k => {
        P.state[k] = P.state[k].filter(r => (r.studentId || r.id) !== s.id);
      });
      P.state.trash.student[s.id] = now;
      P.save();
      P.go('/students');
      P.toast('삭제했습니다');
    }, true);
  };

  /* ─────────────────────── 등록·수정 ─────────────────────── */
  function studentForm(s) {
    s = s || {};
    const cls = P.state.classes;
    return '<div class="form-grid">'
      + '<label class="field"><span>이름 *</span><input id="f_name" value="' + esc(s.name || '') + '" placeholder="홍길동"></label>'
      + '<label class="field"><span>키패드 번호 (4자리)</span><input id="f_no" inputmode="numeric" maxlength="6" value="' + esc(s.no || '') + '" placeholder="' + nextNo() + '"></label>'
      + '<label class="field"><span>학교</span><input id="f_school" value="' + esc(s.school || '') + '" placeholder="순천중"></label>'
      + '<label class="field"><span>학년</span><input id="f_grade" value="' + esc(s.grade || '') + '" placeholder="중2"></label>'
      + '<label class="field"><span>학생 연락처</span><input id="f_phone" type="tel" inputmode="tel" value="' + esc(s.phone || '') + '" placeholder="010-0000-0000"></label>'
      + '<label class="field"><span>학부모 이름</span><input id="f_parent" value="' + esc(s.parent || '') + '" placeholder="학부모"></label>'
      + '<label class="field"><span>학부모 연락처 *</span><input id="f_parentPhone" type="tel" inputmode="tel" value="' + esc(s.parentPhone || '') + '" placeholder="010-0000-0000"></label>'
      + '<label class="field"><span>수강료 (원)</span><input id="f_fee" inputmode="numeric" value="' + esc(s.fee || '') + '" placeholder="비우면 반 수강료 합계"></label>'
      + '<label class="field"><span>형제할인 (원)</span><input id="f_sibling" inputmode="numeric" value="' + esc(s.sibling || '') + '"></label>'
      + '<label class="field"><span>재원 상태</span><select id="f_status"><option value="재원"' + ((s.status || '재원') === '재원' ? ' selected' : '') + '>재원</option><option value="퇴원"' + (s.status === '퇴원' ? ' selected' : '') + '>퇴원</option></select></label>'
      + '<div class="field full"><span>수강반 (여러 개 선택)</span><div class="row wrap" style="gap:6px">'
      + (cls.length ? cls.map(c => '<label class="chkline" style="border:1px solid var(--line);border-radius:10px;padding:6px 9px;font-size:12.5px"><input type="checkbox" class="f_cls" value="' + esc(c.id) + '"' + ((s.classIds || []).indexOf(c.id) >= 0 ? ' checked' : '') + '>' + esc(c.name) + '</label>').join('')
        : '<span class="tiny">반이 아직 없습니다 — 수업 탭에서 반을 먼저 만들어도 됩니다.</span>')
      + '</div></div>'
      + '<label class="field full"><span>태그 (쉼표로 구분)</span><input id="f_tags" value="' + esc((s.tags || []).join(', ')) + '" placeholder="형제, 셔틀, 우수"></label>'
      + '<label class="field full"><span>메모</span><textarea id="f_memo" placeholder="알레르기·결석 사유·요청사항">' + esc(s.memo || '') + '</textarea></label>'
      + '</div>';
  }

  P.acts['student.new'] = () => openStudent(null);
  P.acts['student.edit'] = (el) => openStudent(el.getAttribute('data-s'));

  function openStudent(id) {
    const s = id ? P.student(id) : null;
    P.openModal({
      title: s ? '학생 수정' : '새 학생 등록',
      body: studentForm(s),
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: s ? '저장' : '등록', cls: 'primary', run: () => saveStudent(s) }
      ]
    });
  }

  function saveStudent(s) {
    const name = P.$('#f_name').value.trim();
    if (!name) { P.toast('이름을 넣어 주세요', 'err'); return; }
    const classIds = P.$$('.f_cls').filter(c => c.checked).map(c => c.value);
    const data = {
      name,
      no: P.digits(P.$('#f_no').value) || (s && s.no) || nextNo(),
      school: P.$('#f_school').value.trim(),
      grade: P.$('#f_grade').value.trim(),
      phone: P.$('#f_phone').value.trim(),
      parent: P.$('#f_parent').value.trim(),
      parentPhone: P.$('#f_parentPhone').value.trim(),
      fee: num(P.$('#f_fee').value),
      sibling: num(P.$('#f_sibling').value),
      status: P.$('#f_status').value,
      classIds,
      tags: P.$('#f_tags').value.split(',').map(x => x.trim()).filter(Boolean),
      memo: P.$('#f_memo').value.trim(),
      upd: Date.now()
    };
    if (s) {
      Object.assign(s, data);
    } else {
      P.state.students.push(Object.assign({ id: P.uid('s'), joined: P.today() }, data));
    }
    P.save();
    P.closeModal();
    P.render();
    P.toast(s ? '저장했습니다' : name + ' 학생을 등록했습니다', 'ok');
    if (!s) P.go('/students');
  }

  /* ─────────────────────── 엑셀 일괄 등록 ─────────────────────── */
  const HEADER_MAP = [
    { key: 'name', re: /이름|성명|학생명|name/i },
    { key: 'no', re: /키패드|번호|no/i },
    { key: 'school', re: /학교|school/i },
    { key: 'grade', re: /학년|grade/i },
    { key: 'phone', re: /학생.*(연락|전화|휴대)|학생번호|student.*phone/i },
    { key: 'parent', re: /학부모(?!.*(연락|전화|휴대))|보호자(?!.*(연락|전화|휴대))|parent$/i },
    { key: 'parentPhone', re: /학부모.*(연락|전화|휴대)|보호자.*(연락|전화|휴대)|parent.*phone/i },
    { key: 'fee', re: /수강료|수업료|fee/i },
    { key: 'sibling', re: /형제|할인/i },
    { key: 'classes', re: /반|수업|class/i },
    { key: 'tags', re: /태그|분류|tag/i },
    { key: 'memo', re: /메모|비고|note|memo/i }
  ];

  P.acts['student.upload'] = () => {
    P.openModal({
      title: '학생 명단 일괄 등록',
      body: '<p class="muted" style="font-size:13px;line-height:1.7">엑셀(.xlsx)이나 CSV 파일을 고르면 이름·학교·학년·연락처·반·태그를 읽어 한 번에 등록합니다.</p>'
        + '<div class="card" style="box-shadow:none;background:var(--surface2);margin:10px 0">'
        + '<div class="tiny" style="line-height:1.9">첫 줄을 제목으로 읽습니다.<br>예: <b>이름 / 학교 / 학년 / 학생연락처 / 학부모연락처 / 반 / 수강료 / 태그</b></div></div>'
        + '<div class="row wrap"><button class="btn line" type="button" data-act="student.sample">⬇ 샘플 양식 내려받기</button>'
        + '<button class="btn primary" type="button" data-act="student.pickfile">📥 파일 고르기</button></div>'
        + '<p class="tiny" style="margin-top:10px">반 이름이 아직 없으면 그 반을 새로 만들어 학생을 넣습니다.<br>같은 이름·연락처의 학생이 있으면 새로 만들지 않고 채웁니다.</p>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };

  P.acts['student.sample'] = () => {
    if (!window.XLSX) { P.toast('엑셀 도구를 불러오지 못했습니다', 'err'); return; }
    const aoa = [
      ['이름', '학교', '학년', '학생연락처', '학부모연락처', '반', '수강료', '태그', '비고'],
      ['김하늘', '순천중', '중2', '010-1234-5678', '010-2345-6789', '중등 수학 A', 280000, '형제', ''],
      ['이서준', '순천여중', '중1', '010-3456-7890', '010-4567-8901', '중등 수학 A', 280000, '', '셔틀 이용']
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '학생명단');
    XLSX.writeFile(wb, '학생명단_양식.xlsx');
    P.toast('샘플 양식을 내려받았습니다', 'ok');
  };

  P.acts['student.pickfile'] = () => {
    const host = P.$('#fileInputHost');
    host.innerHTML = '<input type="file" id="stuFile" accept=".xlsx,.xls,.csv" hidden>';
    const inp = P.$('#stuFile');
    inp.addEventListener('change', ev => {
      const f = ev.target.files && ev.target.files[0];
      if (f) readStudentFile(f);
      host.innerHTML = '';
    });
    inp.click();
  };

  function decodeText(buf) {
    /* 엑셀에서 저장한 CSV 는 CP949(EUC-KR) 인 경우가 많습니다. 깨지면 다시 풀어 봅니다. */
    let txt = new TextDecoder('utf-8').decode(buf);
    if (txt.indexOf('\uFFFD') >= 0) {
      try { txt = new TextDecoder('euc-kr').decode(buf); } catch (e) { }
    }
    return txt.replace(/^\uFEFF/, '');
  }

  function readStudentFile(file) {
    if (!window.XLSX) { P.toast('엑셀 도구를 불러오지 못했습니다', 'err'); return; }
    const isCsv = /\.csv$/i.test(file.name || '') || /text\/csv/i.test(file.type || '');
    const fr = new FileReader();
    fr.onload = () => {
      try {
        let wb;
        if (isCsv) {
          const text = decodeText(new Uint8Array(fr.result));
          wb = XLSX.read(text, { type: 'string', raw: false });
        } else {
          wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', cellDates: true });
        }
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
        if (!rows.length) { P.toast('파일이 비어 있습니다', 'err'); return; }
        const head = rows[0].map(c => String(c || '').trim());
        const cols = {};
        HEADER_MAP.forEach(m => {
          const idx = head.findIndex(h => m.re.test(h));
          if (idx >= 0) cols[m.key] = idx;
        });
        if (cols.name == null) { P.toast('"이름" 열을 찾지 못했습니다 — 첫 줄 제목을 확인해 주세요', 'err'); return; }
        previewImport(rows.slice(1), cols);
      } catch (e) {
        console.error(e);
        P.toast('파일을 읽지 못했습니다: ' + (e.message || e), 'err');
      }
    };
    fr.readAsArrayBuffer(file);
  }

  function previewImport(rows, cols) {
    const items = [];
    rows.forEach(r => {
      const name = String(r[cols.name] || '').trim();
      if (!name) return;
      const clsName = cols.classes != null ? String(r[cols.classes] || '').split(/[,\/·]/).map(x => x.trim()).filter(Boolean) : [];
      items.push({
        name,
        no: cols.no != null ? P.digits(r[cols.no]) : '',
        school: cols.school != null ? String(r[cols.school] || '').trim() : '',
        grade: cols.grade != null ? String(r[cols.grade] || '').trim() : '',
        phone: cols.phone != null ? String(r[cols.phone] || '').trim() : '',
        parent: cols.parent != null ? String(r[cols.parent] || '').trim() : '',
        parentPhone: cols.parentPhone != null ? String(r[cols.parentPhone] || '').trim() : '',
        fee: cols.fee != null ? num(r[cols.fee]) : 0,
        sibling: cols.sibling != null ? num(r[cols.sibling]) : 0,
        classes: clsName,
        tags: cols.tags != null ? String(r[cols.tags] || '').split(/[,\/]/).map(x => x.trim()).filter(Boolean) : [],
        memo: cols.memo != null ? String(r[cols.memo] || '').trim() : ''
      });
    });
    if (!items.length) { P.toast('등록할 학생이 없습니다', 'err'); return; }

    const body = '<p class="muted" style="font-size:13px">' + items.length + '명을 읽었습니다.</p>'
      + '<div class="card" style="box-shadow:none;border:1px solid var(--line);padding:8px 10px;max-height:210px;overflow:auto">'
      + items.map(i => '<div class="list-line" style="padding:6px 0"><span class="vl"><b>' + esc(i.name) + '</b> <span class="tiny">'
        + esc([i.school, i.grade, i.parentPhone, i.classes.join('/')].filter(Boolean).join(' · ')) + '</span></span></div>').join('')
      + '</div>'
      + '<p class="tiny" style="margin-top:8px">같은 이름이 이미 있으면 건너뜁니다.</p>';

    P.openModal({
      title: '이렇게 등록할까요?',
      body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: items.length + '명 등록', cls: 'primary', run: () => { doImport(items); } }
      ]
    });
  }

  function doImport(items) {
    let added = 0, skipped = 0;
    items.forEach(i => {
      if (P.state.students.some(s => s.name === i.name)) { skipped++; return; }
      const ids = [];
      i.classes.forEach(cn => {
        let c = P.state.classes.find(x => x.name === cn);
        if (!c) {
          c = { id: P.uid('c'), name: cn, teacherId: '', days: [], time: '', room: '', fee: i.fee || 0, subject: '', note: '', upd: Date.now() };
          P.state.classes.push(c);
        }
        ids.push(c.id);
      });
      P.state.students.push({
        id: P.uid('s'), no: i.no || nextNo(), name: i.name, school: i.school, grade: i.grade,
        phone: i.phone, parent: i.parent, parentPhone: i.parentPhone, fee: i.fee, sibling: i.sibling,
        status: '재원', classIds: ids, tags: i.tags, memo: i.memo, joined: P.today(), upd: Date.now()
      });
      added++;
    });
    P.save(); P.closeModal(); P.render();
    P.toast(added + '명 등록' + (skipped ? ' · ' + skipped + '명 건너뜀' : ''), 'ok');
  }

  /* 상담·점수·청구·메시지 → 다른 파일의 동작을 부른다 */
  P.acts['student.consult'] = (el) => {
    const id = el.getAttribute('data-s');
    P.openModal({
      title: '상담 기록 추가',
      body: '<div class="form-grid">'
        + '<label class="field"><span>날짜</span><input id="c_date" type="date" value="' + P.today() + '"></label>'
        + '<label class="field"><span>종류</span><select id="c_kind"><option>전화상담</option><option>대면상담</option><option>문자상담</option><option>학습상담</option><option>기타</option></select></label>'
        + '<label class="field full"><span>상담 내용</span><textarea id="c_text" placeholder="학부모 요청·학습 상황·약속한 것"></textarea></label>'
        + '<label class="field full"><span>다음 할 일</span><input id="c_next" placeholder="예: 다음 주 보강 안내"></label>'
        + '</div>',
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '저장', cls: 'primary', run: () => {
            const text = P.$('#c_text').value.trim();
            if (!text) { P.toast('상담 내용을 적어 주세요', 'err'); return; }
            P.state.consults.push({
              id: P.uid('cs'), studentId: id, date: P.$('#c_date').value || P.today(),
              kind: P.$('#c_kind').value, who: '학부모', text, next: P.$('#c_next').value.trim(), upd: Date.now()
            });
            P.save(); P.closeModal(); P.render(); P.toast('상담을 저장했습니다', 'ok');
          }
        }
      ]
    });
  };

  P.acts['student.score'] = (el) => {
    const id = el.getAttribute('data-s');
    const s = P.student(id);
    P.openModal({
      title: '점수·과제 등급',
      body: '<div class="form-grid">'
        + '<label class="field"><span>날짜</span><input id="t_date" type="date" value="' + P.today() + '"></label>'
        + '<label class="field"><span>반</span><select id="t_class">' + (s.classIds || []).map(cid => '<option value="' + esc(cid) + '">' + esc(P.className(cid)) + '</option>').join('') + '</select></label>'
        + '<label class="field"><span>테스트 이름</span><input id="t_name" placeholder="단원평가"></label>'
        + '<label class="field"><span>과목</span><input id="t_subject" placeholder="수학"></label>'
        + '<label class="field"><span>점수</span><input id="t_score" inputmode="numeric" placeholder="85"></label>'
        + '<label class="field"><span>만점</span><input id="t_max" inputmode="numeric" placeholder="100"></label>'
        + '<label class="field"><span>과제 등급</span><select id="t_grade"><option value="">—</option><option>S</option><option>A</option><option>B</option><option>C</option></select></label>'
        + '<label class="field full"><span>특이사항</span><input id="t_note" placeholder="계산 실수·서술형 약함"></label>'
        + '</div>',
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '저장', cls: 'primary', run: () => {
            P.state.tests.push({
              id: P.uid('t'), studentId: id, classId: P.$('#t_class').value || '',
              date: P.$('#t_date').value || P.today(), name: P.$('#t_name').value.trim(),
              subject: P.$('#t_subject').value.trim(), score: num(P.$('#t_score').value),
              max: num(P.$('#t_max').value) || 100, grade: P.$('#t_grade').value,
              note: P.$('#t_note').value.trim(), upd: Date.now()
            });
            P.save(); P.closeModal(); P.render(); P.toast('점수를 저장했습니다', 'ok');
          }
        }
      ]
    });
  };

  P.acts['student.bill'] = (el) => {
    if (P.acts['billing.new']) P.acts['billing.new'](el);
  };
  P.acts['student.message'] = (el) => {
    if (P.acts['messages.forStudent']) P.acts['messages.forStudent'](el);
  };
  P.acts['student.report'] = (el) => {
    const id = el.getAttribute('data-s');
    if (window.PlowReports) window.PlowReports.open(id);
    else P.toast('리포트를 불러오지 못했습니다', 'err');
  };
})();
