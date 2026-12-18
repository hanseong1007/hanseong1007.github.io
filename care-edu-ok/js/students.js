/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 교육생 명부 · 이수시간(이론·실기·실습) · 실습일지 · 수료 판정
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc, num, digits } = E;

  let q = '';
  function fClass() { return E.getUi('stu.class', ''); }
  function fStatus() { return E.getUi('stu.status', '수강중'); }

  function filtered() {
    const kw = q.trim().toLowerCase(); const kd = digits(kw);
    const fc = fClass(), fs = fStatus();
    return E.state.students.filter(s => {
      if (fs !== '전체' && (s.status || '수강중') !== fs) return false;
      if (fc && s.classId !== fc) return false;
      if (!kw) return true;
      const cls = E.classOf(s.classId);
      const hay = [s.name, s.no, s.phone, s.license, s.courseType, cls ? cls.name : ''].join(' ').toLowerCase();
      return hay.indexOf(kw) >= 0 || (kd.length >= 3 && digits(s.phone).indexOf(kd) >= 0);
    }).sort((a, b) => String(a.no || '').localeCompare(String(b.no || '')) || String(a.name).localeCompare(String(b.name), 'ko'));
  }

  function stuCard(s) {
    const cls = E.classOf(s.classId);
    const c = E.completion(s.id);
    const pass = c.pass;
    const rt = pass ? '수료 가능' : '부족 ' + E.fmtH(c.remaining) + 'h';
    return '<div class="stu" data-act="student.open" data-s="' + esc(s.id) + '" role="button" tabindex="0">'
      + '<div class="av">' + esc(E.initial(s.name)) + '</div>'
      + '<div class="mid">'
      + '<div class="nm">' + esc(s.name) + ' <span class="no">' + esc(s.no || '') + '</span>'
      + '<span class="badge ' + (s.courseType === '보수교육' ? 'purple' : (s.courseType === '자격증소지자' ? 'acc' : 'sky')) + '">' + esc(s.courseType || '일반') + '</span>'
      + (s.status === '중도포기' ? '<span class="badge gray">중도포기</span>' : (s.status === '수료' ? '<span class="badge ok">수료</span>' : ''))
      + '</div>'
      + '<div class="meta">' + esc(cls ? cls.name : '반 없음') + (s.phone ? ' · ' + esc(E.phoneDash(s.phone)) : '') + ' · ' + esc(s.regDate || '') + ' 등록</div>'
      + '</div>'
      + '<div class="rt"><b>' + c.ratio + '%</b><span>' + rt + '</span>'
      + '<div class="mini"><i style="width:' + Math.max(2, Math.min(100, c.ratio)) + '%; background:' + (pass ? 'var(--ok)' : 'var(--brand)') + '"></i></div></div>'
      + '</div>';
  }

  function listHtml() {
    const list = filtered();
    if (!E.state.students.length) {
      return '<div class="card"><div class="empty"><span class="big">🎓</span>아직 등록된 교육생이 없어요.<br>교육생을 등록하면 이수시간과 수료 여부가 자동으로 계산됩니다.</div>'
        + '<div class="btn-row"><button class="btn primary" type="button" data-act="student.new">＋ 첫 교육생 등록</button>'
        + '<button class="btn line" type="button" data-act="seed.fill">예시 자료 넣기</button></div></div>';
    }
    if (!list.length) return '<div class="card"><div class="empty">조건에 맞는 교육생이 없습니다.<br>검색어나 필터를 바꿔 보세요.</div></div>';
    return list.map(stuCard).join('');
  }

  E.views['/students'] = function () {
    const all = E.state.students;
    const active = all.filter(s => s.status !== '중도포기').length;
    const cls = fClass(); const st = fStatus();
    let h = '<div class="page-head"><h2>교육생 관리</h2><div class="sub">' + active + '명 수강 · 전체 ' + all.length + '명</div></div>';
    h += '<div class="searchbar"><input id="stuQ" type="search" data-inp="stu.q" value="' + esc(q) + '" placeholder="이름 · 번호 · 전화번호로 찾기" autocomplete="off">'
      + '<button class="btn primary" type="button" data-act="student.new">＋ 등록</button></div>';
    h += '<div class="chips"><button class="chip ' + (st === '수강중' ? 'on' : '') + '" type="button" data-act="stu.status" data-v="수강중">수강중</button>'
      + '<button class="chip ' + (st === '수료' ? 'on' : '') + '" type="button" data-act="stu.status" data-v="수료">수료</button>'
      + '<button class="chip ' + (st === '중도포기' ? 'on' : '') + '" type="button" data-act="stu.status" data-v="중도포기">중도포기</button>'
      + '<button class="chip ' + (st === '전체' ? 'on' : '') + '" type="button" data-act="stu.status" data-v="전체">전체</button>'
      + '</div>';
    h += '<div class="chips"><button class="chip ' + (cls ? '' : 'on') + '" type="button" data-act="stu.class" data-v="">반 전체</button>'
      + E.state.classes.map(c => '<button class="chip ' + (cls === c.id ? 'on' : '') + '" type="button" data-act="stu.class" data-v="' + esc(c.id) + '">' + esc(c.name) + '</button>').join('')
      + '</div>';
    h += '<div id="stuList">' + listHtml() + '</div>';
    return h;
  };

  E.regInput('stu.q', (el) => { q = el.value; const host = E.$('#stuList'); if (host) host.innerHTML = listHtml(); });
  E.acts['stu.status'] = (el) => { E.setUi('stu.status', el.getAttribute('data-v')); E.render(); };
  E.acts['stu.class'] = (el) => { E.setUi('stu.class', el.getAttribute('data-v')); E.render(); };

  /* ───────── 교육생 등록·수정 ───────── */
  E.acts['student.new'] = (el) => { if (!E.need('manageStudents')) return; openStudentModal(null, el && el.getAttribute ? (el.getAttribute('data-c') || fClass()) : ''); };
  E.acts['student.edit'] = (el) => { if (!E.need('manageStudents')) return; openStudentModal(E.studentOf(el.getAttribute('data-s')), ''); };

  function openStudentModal(st, presetClass) {
    const isNew = !st;
    const classes = E.state.classes;
    if (!classes.length) { E.toast('먼저 반(기수)을 만들어 주세요', 'err'); return; }
    const cid = (st && st.classId) || presetClass || (classes.find(c => c.id === E.getUi('att.class', '')) || classes[0]).id;
    const cls0 = E.classOf(cid) || classes[0];
    const s = st || { name: '', no: E.nextStudentNo(), phone: '', birth: '', courseType: cls0.courseType, license: '', classId: cls0.id, regDate: E.today(), status: '수강중', pin: '', memo: '', qr: '' };
    const body = ''
      + '<div class="row2">'
      + '<label class="field"><span>이름</span><input id="stName" type="text" value="' + esc(s.name) + '" placeholder="홍길동"></label>'
      + '<label class="field"><span>교육생 번호 (4자리)</span><input id="stNo" type="text" inputmode="numeric" maxlength="6" value="' + esc(s.no || '') + '"></label>'
      + '</div>'
      + '<div class="row2">'
      + '<label class="field"><span>연락처</span><input id="stPhone" type="tel" inputmode="tel" value="' + esc(s.phone || '') + '" placeholder="010-0000-0000"></label>'
      + '<label class="field"><span>생년월일</span><input id="stBirth" type="date" value="' + esc(s.birth || '') + '"></label>'
      + '</div>'
      + '<div class="row2">'
      + '<label class="field"><span>과정 구분</span><select id="stType">' + E.COURSE_TYPES.map(t => '<option value="' + t + '"' + (s.courseType === t ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>'
      + '<label class="field" id="stLicWrap"' + (s.courseType === '자격증소지자' ? '' : ' hidden') + '><span>자격·면허</span><select id="stLicense">' + E.LICENSES.map(l => '<option value="' + esc(l) + '"' + (s.license === l ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>'
      + '</div>'
      + '<div class="row2">'
      + '<label class="field"><span>반(기수)</span><select id="stClass">' + classes.map(c => '<option value="' + esc(c.id) + '"' + (s.classId === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>등록일</span><input id="stReg" type="date" value="' + esc(s.regDate || E.today()) + '"></label>'
      + '</div>'
      + '<div class="row2">'
      + '<label class="field"><span>수강 상태</span><select id="stStatus">' + E.STUDENT_STATES.map(x => '<option value="' + x + '"' + ((s.status || '수강중') === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>현장 체크 PIN 4자리</span><input id="stPin" type="text" inputmode="numeric" maxlength="4" value="' + esc(s.pin || '') + '" placeholder="비우면 자동으로 정해집니다"></label>'
      + '</div>'
      + '<label class="field"><span>메모</span><input id="stMemo" type="text" value="' + esc(s.memo || '') + '"></label>'
      + '<p class="tiny" style="line-height:1.6">현장 체크 화면에서 교육생은 <b>번호 + PIN</b> 또는 <b>QR 카드</b>로 입실·외출·복귀·퇴실을 기록합니다.</p>';
    E.openModal({
      title: isNew ? '교육생 등록' : '교육생 정보',
      body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: isNew ? '등록' : '저장', cls: 'primary', run: () => saveStudent(st, isNew) }
      ],
      onOpen: (host) => {
        const sel = E.$('#stType', host);
        if (sel) sel.addEventListener('change', () => { const w = E.$('#stLicWrap', host); if (w) w.hidden = sel.value !== '자격증소지자'; });
      }
    });
  }
  function saveStudent(st, isNew) {
    const name = ((E.$('#stName') || {}).value || '').trim();
    const no = digits((E.$('#stNo') || {}).value || '');
    const cid = (E.$('#stClass') || {}).value || '';
    const ctype = (E.$('#stType') || {}).value || '일반';
    if (!name) { E.toast('이름을 넣어 주세요', 'err'); return; }
    if (!cid) { E.toast('반을 골라 주세요', 'err'); return; }
    if (!/^\d{3,4}$/.test(no)) { E.toast('교육생 번호는 숫자 3~4자리로 넣어 주세요', 'err'); return; }
    if (E.state.students.some(x => x.no === no && (!st || x.id !== st.id))) { E.toast('이미 쓰고 있는 번호입니다', 'err'); return; }
    let pin = digits((E.$('#stPin') || {}).value || '');
    if (pin && !/^\d{4}$/.test(pin)) { E.toast('PIN은 숫자 4자리입니다', 'err'); return; }
    if (!pin) pin = String(Math.floor(1000 + Math.random() * 9000));
    const target = st || { id: E.uid('stu'), qr: E.qrToken(), upd: 0 };
    target.name = name; target.no = no; target.phone = E.digits((E.$('#stPhone') || {}).value || '');
    target.birth = (E.$('#stBirth') || {}).value || '';
    target.courseType = ctype;
    target.license = ctype === '자격증소지자' ? ((E.$('#stLicense') || {}).value || E.LICENSES[0]) : '';
    target.classId = cid;
    target.regDate = (E.$('#stReg') || {}).value || E.today();
    target.status = (E.$('#stStatus') || {}).value || '수강중';
    target.pin = pin;
    target.memo = ((E.$('#stMemo') || {}).value || '').trim();
    target.upd = Date.now();
    if (isNew) E.state.students.push(target);
    E.save(); E.closeModal();
    E.toast(isNew ? '교육생을 등록했습니다 (번호 ' + no + ' · PIN ' + pin + ')' : '교육생 정보를 저장했습니다', 'ok');
    E.render();
  }

  E.acts['student.del'] = (el) => {
    if (!E.need('manageStudents')) return;
    const st = E.studentOf(el.getAttribute('data-s')); if (!st) return;
    E.confirmBox('<b>' + esc(st.name) + '</b> 교육생과 출결·실습·증명서 기록을 함께 삭제할까요?', '삭제', () => {
      E.state.students = E.state.students.filter(x => x.id !== st.id); E.tomb('student', st.id);
      E.state.att.filter(a => a.studentId === st.id).forEach(a => E.tomb('att', a.id)); E.state.att = E.state.att.filter(a => a.studentId !== st.id);
      E.state.practice.filter(p => p.studentId === st.id).forEach(p => E.tomb('practice', p.id)); E.state.practice = E.state.practice.filter(p => p.studentId !== st.id);
      E.state.certs.filter(c => c.studentId === st.id).forEach(c => E.tomb('cert', c.id)); E.state.certs = E.state.certs.filter(c => c.studentId !== st.id);
      E.save(); E.closeModal(); E.toast('교육생을 삭제했습니다'); E.render();
    }, true);
  };
  E.acts['student.pin'] = (el) => {
    if (!E.need('manageStudents')) return;
    const st = E.studentOf(el.getAttribute('data-s')); if (!st) return;
    st.pin = String(Math.floor(1000 + Math.random() * 9000)); st.upd = Date.now(); E.save();
    E.toast(st.name + ' 님의 새 PIN은 ' + st.pin + ' 입니다', 'ok');
    openDetail(st.id);
  };
  E.acts['student.qr'] = (el) => { if (window.EduDocs) window.EduDocs.quick('qrcard', { studentId: el.getAttribute('data-s') }); };

  /* ───────── 교육생 상세 (이수시간 · 실습일지 · 증명서) ───────── */
  let detailId = '';
  E.acts['student.open'] = (el) => openDetail(el.getAttribute('data-s'));
  function openDetail(sid) {
    const st = E.studentOf(sid); if (!st) return;
    detailId = sid;
    const cls = E.classOf(st.classId);
    const c = E.completion(sid);
    const isRet = c.isRet;
    let h = '<div style="display:flex; align-items:center; gap:10px; margin-bottom:10px">'
      + '<div class="av" style="width:44px;height:44px;border-radius:14px;background:var(--brand-l);color:var(--brand-d);display:grid;place-items:center;font-weight:800;font-size:17px;flex:0 0 44px">' + esc(E.initial(st.name)) + '</div>'
      + '<div style="min-width:0"><div style="font-size:16px;font-weight:800">' + esc(st.name) + ' <span class="tiny">' + esc(st.no || '') + '</span></div>'
      + '<div class="tiny" style="margin-top:2px">' + esc(cls ? cls.name : '반 없음') + ' · ' + esc(st.courseType || '일반') + (st.license ? ' (' + esc(st.license) + ')' : '') + ' · ' + esc(st.status || '수강중') + '</div></div>'
      + '<span class="badge ' + (c.pass ? 'ok' : 'warn') + '" style="margin-left:auto">' + (c.pass ? '수료 가능' : '기준 미달') + '</span>'
      + '</div>';

    h += '<div class="card flat" style="padding:12px; margin-bottom:9px">'
      + '<div class="card-head" style="margin-bottom:4px"><h3>⏱ 이수시간</h3><span class="tiny">' + esc(c.rule.label) + ' · 기준 ' + E.fmtH(c.totalNeed) + '시간 · 출석률 ' + c.minRatio + '%</span></div>';
    if (isRet) {
      h += '<div class="hrow"><span class="lb">대면</span><span class="pbar ' + (c.pass ? 'ok' : 'warn') + '"><i style="width:' + Math.max(2, Math.min(100, c.parts[0].pct)) + '%"></i></span><span class="vl">' + E.fmtH(c.parts[0].got) + ' / ' + E.fmtH(c.parts[0].need) + 'h</span></div>';
      h += '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:8px">' + (c.areas || []).map(a => '<span class="badge ' + (a.ok ? 'ok' : 'gray') + '">' + (a.ok ? '✓ ' : '· ') + esc(a.name) + ' ' + E.fmtH(a.got) + '/' + E.fmtH(a.need) + 'h</span>').join('') + '</div>';
    } else {
      c.parts.forEach(p => {
        h += '<div class="hrow"><span class="lb">' + p.label + '</span><span class="pbar ' + (p.ok ? 'ok' : 'warn') + '"><i style="width:' + Math.max(2, Math.min(100, p.pct)) + '%"></i></span><span class="vl">' + E.fmtH(p.got) + ' / ' + E.fmtH(p.need) + 'h</span></div>';
      });
    }
    h += '<div class="tiny" style="margin-top:8px;line-height:1.6">달성률 <b>' + c.ratio + '%</b> · 부족 시간 <b>' + E.fmtH(c.remaining) + '시간</b> · '
      + (c.pass ? '수료 기준을 채웠습니다' : (isRet ? '대면 8시간과 4개 영역 각 2시간 이상이 필요합니다' : '이론·실기·실습 모두 기준 출석률 이상이어야 합니다')) + '</div>'
      + '<div class="tiny" style="margin-top:4px">출석 ' + (c.hours.counts['출석'] || 0) + '교시 · 지각 ' + (c.hours.counts['지각'] || 0) + ' · 외출 ' + (c.hours.counts['외출'] || 0) + ' · 조퇴 ' + (c.hours.counts['조퇴'] || 0) + ' · 결석 ' + (c.hours.counts['결석'] || 0) + '교시' + (c.hours.practiceHours ? ' · 실습일지 ' + E.fmtH(c.hours.practiceHours) + '시간' : '') + '</div>'
      + '</div>';

    h += '<div class="tiny" style="line-height:1.8; margin-bottom:9px">'
      + '연락처 ' + esc(E.phoneDash(st.phone) || '—') + (st.birth ? ' · 생년월일 ' + esc(st.birth) : '') + ' · 등록일 ' + esc(st.regDate || '—') + '<br>'
      + '현장 체크 <b>번호 ' + esc(st.no) + ' · PIN ' + esc(st.pin || '—') + '</b>' + (st.memo ? ' · ' + esc(st.memo) : '') + '</div>';

    h += '<div class="btn-row" style="margin-bottom:10px">'
      + '<button class="btn sm primary" type="button" data-act="student.edit" data-s="' + esc(sid) + '">수정</button>'
      + '<button class="btn sm line" type="button" data-act="student.qr" data-s="' + esc(sid) + '">🪪 QR 카드</button>'
      + (isRet ? '' : '<button class="btn sm line" type="button" data-act="student.practice" data-s="' + esc(sid) + '">＋ 실습일지</button>')
      + '<button class="btn sm line" type="button" data-act="student.cert" data-s="' + esc(sid) + '">' + (isRet ? '🎓 이수증' : '🎓 수료증명서') + '</button>'
      + '<button class="btn sm ghost" type="button" data-act="student.pin" data-s="' + esc(sid) + '">PIN 새로</button>'
      + '<button class="btn sm danger" type="button" data-act="student.del" data-s="' + esc(sid) + '">삭제</button>'
      + '</div>';

    if (!isRet) {
      const logs = E.state.practice.filter(p => p.studentId === sid).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      h += '<div class="card flat" style="padding:12px; margin-bottom:0"><div class="card-head" style="margin-bottom:4px"><h3>📝 실습일지</h3><span class="tiny">' + logs.length + '건 · 합계 ' + E.fmtH(logs.reduce((a, b) => a + num(b.hours), 0)) + '시간</span></div>';
      if (!logs.length) h += '<div class="tiny">실습일지를 더하면 실습 이수시간에 합산됩니다.</div>';
      logs.forEach(p => {
        h += '<div style="display:flex; gap:8px; align-items:flex-start; padding:7px 0; border-top:1px dashed var(--line); font-size:12px">'
          + '<div style="flex:1; min-width:0"><b>' + esc(p.date || '') + '</b> · ' + esc(p.place || '') + ' · <b>' + E.fmtH(p.hours) + '시간</b>'
          + '<div class="tiny" style="margin-top:2px">' + esc(p.content || '') + (p.supervisor ? ' · 지도 ' + esc(p.supervisor) : '') + '</div></div>'
          + '<button class="btn xs ghost" type="button" data-act="practice.del" data-id="' + esc(p.id) + '">삭제</button></div>';
      });
      h += '</div>';
    }

    E.openModal({
      title: '교육생 상세', body: h, wide: true,
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  }

  /* 실습일지 추가 */
  E.acts['student.practice'] = (el) => {
    if (!E.need('writePractice')) return;
    const sid = el.getAttribute('data-s'); const st = E.studentOf(sid); if (!st) return;
    const body = '<div class="alert info" style="margin-bottom:9px"><b>' + esc(st.name) + '</b> 님의 현장실습 기록 — 시간이 실습 이수시간에 더해집니다.</div>'
      + '<div class="row2"><label class="field"><span>실습일</span><input id="prDate" type="date" value="' + E.today() + '"></label>'
      + '<label class="field"><span>실습 시간</span><input id="prHours" type="number" inputmode="decimal" step="0.5" min="0" value="8"></label></div>'
      + '<label class="field"><span>실습 기관(장소)</span><input id="prPlace" type="text" placeholder="예) 순천행복요양원"></label>'
      + '<label class="field"><span>실습 내용</span><textarea id="prContent" placeholder="예) 통합실습 I — 식사·배설·이동 돕기, 치매 대상자 의사소통"></textarea></label>'
      + '<label class="field"><span>지도자(실습 담당자)</span><input id="prSup" type="text" placeholder="예) 박성민"></label>';
    E.openModal({
      title: '실습일지 추가', body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '저장', cls: 'primary', run: () => {
          const hours = num((E.$('#prHours') || {}).value);
          if (!(hours > 0)) { E.toast('실습 시간을 넣어 주세요', 'err'); return; }
          const p = { id: E.uid('pr'), studentId: sid, classId: st.classId, date: (E.$('#prDate') || {}).value || E.today(), hours: hours, place: ((E.$('#prPlace') || {}).value || '').trim(), content: ((E.$('#prContent') || {}).value || '').trim(), supervisor: ((E.$('#prSup') || {}).value || '').trim(), upd: Date.now() };
          E.state.practice.push(p); E.save(); E.closeModal(); E.toast('실습일지를 저장했습니다', 'ok'); openDetail(sid);
        } }
      ]
    });
  };
  E.acts['practice.del'] = (el) => {
    if (!E.need('writePractice')) return;
    const id = el.getAttribute('data-id');
    const p = E.state.practice.find(x => x.id === id); if (!p) return;
    const sid = p.studentId;
    E.state.practice = E.state.practice.filter(x => x.id !== id); E.tomb('practice', id);
    E.save(); openDetail(sid);
  };

  /* 수료증명서 · 이수증 */
  E.acts['student.cert'] = (el) => {
    if (!E.need('issueCert')) return;
    const sid = el.getAttribute('data-s');
    if (window.EduDocs) window.EduDocs.quick('cert', { studentId: sid });
  };
  E.regInput('stu.q', (el) => { q = el.value; const host = E.$('#stuList'); if (host) host.innerHTML = listHtml(); });
})();
