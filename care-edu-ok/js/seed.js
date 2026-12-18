/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 예시 자료 (화면을 먼저 둘러보기 위한 샘플)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;

  /* 재현 가능한 난수 (같은 날이면 같은 예시) */
  let seedN = 20261218;
  function rnd() { seedN = (seedN * 1103515245 + 12345) & 0x7fffffff; return seedN / 0x7fffffff; }

  function weekdaysBack(n, endDate) {
    const out = []; let d = new Date(endDate + 'T00:00:00');
    while (out.length < n) {
      const w = d.getDay();
      if (w >= 1 && w <= 5) out.unshift(E.ymd(d));
      d.setDate(d.getDate() - 1);
    }
    return out;
  }
  function monthWeekdays(ym, maxDate) {
    const days = E.daysInMonth(ym); const out = [];
    for (let d = 1; d <= days; d++) {
      const date = ym + '-' + E.pad2(d);
      if (maxDate && date > maxDate) break;
      const w = E.dowNo(date); if (w >= 1 && w <= 5) out.push(date);
    }
    return out;
  }

  function doFill() {
    const s = E.state; const today = E.today();
    seedN = 20261218;
    if (!s.org.name) s.org.name = '순천요양보호사교육원';
    if (!s.org.chief) s.org.chief = '김원장';
    if (!s.org.phone) s.org.phone = '061-720-0000';
    if (!s.org.address) s.org.address = '전남 순천시 조례동';
    if (!s.org.licenseNo) s.org.licenseNo = '제2026-01호';

    /* ── 강사 ── */
    const mk = (p) => p + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
    const t1 = { id: mk('tch'), name: '김정희', phone: '01011112222', subjects: '이론 · 요양보호개론 / 기본요양보호기술', classIds: [], memo: '', upd: Date.now() };
    const t2 = { id: mk('tch'), name: '박성민', phone: '01022223333', subjects: '실기연습 · 현장실습 지도', classIds: [], memo: '', upd: Date.now() };
    const t3 = { id: mk('tch'), name: '이수연', phone: '01033334444', subjects: '대면 보수교육 (4개 필수영역)', classIds: [], memo: '', upd: Date.now() };
    s.teachers.push(t1, t2, t3);

    /* ── 반 코드 ── */
    const usedCodes = {}; s.classes.forEach(c => { usedCodes[c.code] = 1; });
    const codeA = usedCodes['A1B2'] ? E.classCodeGen() : 'A1B2';
    const codeB = usedCodes['B3C4'] && codeA !== 'B3C4' ? 'B3C4' : E.classCodeGen();

    /* ── 반 A: 양성교육 ── */
    const dates = weekdaysBack(45, today);
    const startA = dates[0];
    const endA = E.ymd(new Date(new Date(startA + 'T00:00:00').getTime() + 75 * 86400000));
    const subjT = ['요양보호개론', '노인의 이해와 건강', '기본요양보호기술', '의사소통과 정서지원'];
    const subjP = ['식사·배설 돕기 실습', '개인위생 돕기 실습', '체위변경·이동 돕기 실습', '안전·감염 관리 실습'];
    const tplA = [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({
      no: i + 1, subject: i < 4 ? subjT[i] : subjP[i - 4], area: '', kind: i < 4 ? '이론' : '실기',
      teacherId: i < 4 ? t1.id : t2.id, start: E.LESSON_TIMES[i][0], end: E.LESSON_TIMES[i][1]
    }));
    const clsA = { id: mk('cls'), name: '2026년 양성교육 ' + (new Date().getMonth() + 1) + '기 (평일반)', courseType: '일반', license: '', code: codeA, startDate: startA, endDate: endA, room: '201호', capacity: 40, teacherIds: [t1.id, t2.id], template: tplA, memo: '', upd: Date.now() };
    s.classes.push(clsA);
    t1.classIds.push(clsA.id); t2.classIds.push(clsA.id);

    /* ── 반 B: 대면 보수교육 (오늘) ── */
    const retAreaSubj = ['장기요양 급여제공기준과 절차의 이해', '노인이 되면 생기는 변화와 증상', '요양대상자의 식사지원', '치매노인과의 의사소통 기술'];
    const tplB = [0, 0, 1, 1, 2, 2, 3, 3].map((ai, i) => ({
      no: i + 1, subject: retAreaSubj[ai], area: E.AREA_NAMES[ai], kind: '보수', teacherId: t3.id,
      start: E.LESSON_TIMES[i][0], end: E.LESSON_TIMES[i][1]
    }));
    const clsB = { id: mk('cls'), name: '2026년 대면 보수교육 ' + (new Date().getMonth() + 1) + '월 1차', courseType: '보수교육', license: '', code: codeB, startDate: today, endDate: today, room: '301호', capacity: 30, teacherIds: [t3.id], template: tplB, memo: '', upd: Date.now() };
    s.classes.push(clsB);
    t3.classIds.push(clsB.id);

    /* ── 교육생 A ── */
    const namesA = [
      ['1001', '김은지', '01012340001', '1990-03-14', '일반', '', 40, 80],
      ['1002', '박서준', '01012340002', '1985-07-22', '일반', '', 40, 80],
      ['1003', '이하늘', '01012340003', '1992-11-05', '일반', '', 34, 66],
      ['1004', '최민수', '01012340004', '1978-01-30', '일반', '', 28, 48],
      ['1005', '정유진', '01012340005', '1995-06-18', '일반', '', 22, 32],
      ['1006', '한지민', '01012340006', '1988-09-09', '일반', '', 18, 24],
      ['1007', '오세훈', '01012340007', '1983-04-27', '자격증소지자', '간호사', 8, 8],
      ['1008', '윤서아', '01012340008', '1993-12-02', '일반', '', 30, 78]
    ];
    const stuA = [];
    namesA.forEach(([no, name, phone, birth, ctype, lic, days, fieldH]) => {
      const pin = String(Math.floor(1000 + rnd() * 9000));
      const st = { id: mk('stu'), no: no, name: name, phone: phone, birth: birth, courseType: ctype, license: lic, classId: clsA.id, regDate: startA, status: '수강중', pin: pin, memo: '', qr: E.qrToken(), upd: Date.now() };
      s.students.push(st); stuA.push({ st: st, days: days, fieldH: fieldH });
    });

    /* ── 반 A 수업일 + 출석부 ── */
    const attendedPlan = {};
    stuA.forEach(x => { attendedPlan[x.st.id] = x.days; });
    dates.forEach((date, di) => {
      s.sessions.push({ id: 'ses_' + clsA.id + '_' + date, classId: clsA.id, date: date, lessons: JSON.parse(JSON.stringify(tplA)), memo: '', upd: Date.now() });
      stuA.forEach(x => {
        const N = attendedPlan[x.st.id];
        const last = dates.length - 1;
        let present = di >= dates.length - N;
        if (di === last && (x.st.name === '한지민' || x.st.name === '정유진')) present = false;
        if (!present) return;
        const marks = {}; for (let l = 1; l <= 8; l++) marks[l] = '출석';
        let note = '';
        if (rnd() < 0.16) marks[1] = '지각';
        if (rnd() < 0.08) { marks[3] = '외출'; marks[4] = '외출'; }
        if (rnd() < 0.04) { marks[7] = '조퇴'; }
        const late = marks[1] === '지각';
        const a = {
          id: 'att_' + clsA.id + '_' + date + '_' + x.st.id, classId: clsA.id, date: date, studentId: x.st.id,
          inAt: late ? '09:14' : '08:54', outAt: di === dates.length - 1 ? '' : '17:32',          outs: marks[3] === '외출' ? [{ start: '10:55', end: '11:50' }] : [],
          marks: marks, note: note, upd: Date.now()
        };
        s.att.push(a);
      });
    });

    /* ── 반 A 실습일지 ── */
    const places = ['순천행복요양원', '조례재가노인복지센터', '순천노인전문요양원'];
    const contents = ['통합실습 I — 식사·배설 돕기, 이동 돕기 관찰 및 보조', '통합실습 II — 개인위생 돕기, 치매 대상자 의사소통', '현장실습 — 낙상 예방과 안전한 환경 관리', '통합실습 — 여가활동 돕기와 기록 작성'];
    stuA.forEach(x => {
      let left = x.fieldH; let k = 0;
      while (left > 0.01) {
        const h = Math.min(left, k % 3 === 2 ? 10 : 8); left = Math.round((left - h) * 10) / 10;
        const date = dates[Math.min(dates.length - 1, 26 + (k % 14))];
        s.practice.push({ id: mk('pr'), studentId: x.st.id, classId: clsA.id, date: date, hours: h, place: places[k % places.length], content: contents[k % contents.length], supervisor: k % 2 ? '박성민' : '이수연', upd: Date.now() });
        k++;
      }
    });

    /* ── 반 B: 대면 보수교육 (오늘) ── */
    s.sessions.push({ id: 'ses_' + clsB.id + '_' + today, classId: clsB.id, date: today, lessons: JSON.parse(JSON.stringify(tplB)), memo: '', upd: Date.now() });
    const namesB = ['2001 강명숙 1968-05-12', '2002 김도윤 1972-08-30', '2003 박순자 1965-02-19', '2004 이영희 1970-10-08', '2005 정호석 1975-01-25', '2006 조현우 1979-11-17'];
    const plansB = [
      { marks: '11111111', inAt: '08:52', outAt: '17:35', outs: [] },
      { marks: '11111111', inAt: '08:58', outAt: '17:30', outs: [{ start: '12:50', end: '13:35' }] },
      { marks: '11111110', inAt: '09:00', outAt: '', outs: [] },
      { marks: '11111111', inAt: '08:49', outAt: '', outs: [] },
      { marks: '11110000', inAt: '09:05', outAt: '', outs: [] },
      { marks: '00000000', inAt: '', outAt: '', outs: [] }
    ];
    const stuB = [];
    namesB.forEach((line, i) => {
      const [no, name, birth] = line.split(' ');
      const st = { id: mk('stu'), no: no, name: name, phone: '010' + (2000 + i) + '0000', birth: birth, courseType: '보수교육', license: '', classId: clsB.id, regDate: E.shiftDate(today, -5), status: '수강중', pin: String(Math.floor(1000 + rnd() * 9000)), memo: '', qr: E.qrToken(), upd: Date.now() };
      s.students.push(st); stuB.push(st);
      const p = plansB[i];
      if (p.marks === '00000000' && !p.inAt) return;
      const marks = {};
      for (let l = 1; l <= 8; l++) { const c = p.marks[l - 1]; if (c === '1') marks[l] = '출석'; else if (c === '0' && i === 4 && l <= 6) marks[l] = '결석'; }
      s.att.push({ id: 'att_' + clsB.id + '_' + today + '_' + st.id, classId: clsB.id, date: today, studentId: st.id, inAt: p.inAt, outAt: p.outAt, outs: p.outs, marks: marks, note: '', upd: Date.now() });
    });

    /* ── 강사 근무 (이번 달) ── */
    const mw = monthWeekdays(E.thisMonth(), today);
    mw.forEach((date, i) => {
      s.work.push({ id: mk('wk'), teacherId: t1.id, date: date, inAt: '08:50', outAt: '18:05', breakMin: 60, memo: '', upd: Date.now() });
      s.work.push({ id: mk('wk'), teacherId: t2.id, date: date, inAt: '08:55', outAt: '17:50', breakMin: 60, memo: '', upd: Date.now() });
    });
    mw.filter((d, i) => i % 4 === 1 || d === today).slice(-5).forEach(date => {
      s.work.push({ id: mk('wk'), teacherId: t3.id, date: date, inAt: '09:00', outAt: date === today ? '' : '17:40', breakMin: date === today ? 0 : 40, memo: date === today ? '대면 보수교육 1차' : '', upd: Date.now() });
    });

    /* ── 발급대장 (수료증명서 2건, 보수교육 이수증 1건) ── */
    const y = today.slice(0, 4);
    const certH = (sid) => { const c = E.completion(sid); return c; };
    const c1 = certH(stuA[0].st.id);
    stuA[0].st.status = '수료';
    s.certs.push({ id: mk('cert'), kind: '수료증명서', no: '제' + y + '-0001호', studentId: stuA[0].st.id, classId: clsA.id, studentName: stuA[0].st.name, className: clsA.name, period: startA + ' ~ ' + endA, hours: { theory: c1.hours.theory, practice: c1.hours.practice, field: c1.hours.field, total: c1.totalGot, need: c1.totalNeed }, issuedAt: E.shiftDate(today, -1), issuer: s.org.chief, upd: Date.now() });
    const c2 = certH(stuA[1].st.id);
    stuA[1].st.status = '수료';
    s.certs.push({ id: mk('cert'), kind: '수료증명서', no: '제' + y + '-0002호', studentId: stuA[1].st.id, classId: clsA.id, studentName: stuA[1].st.name, className: clsA.name, period: startA + ' ~ ' + endA, hours: { theory: c2.hours.theory, practice: c2.hours.practice, field: c2.hours.field, total: c2.totalGot, need: c2.totalNeed }, issuedAt: E.today(), issuer: s.org.chief, upd: Date.now() });
    const c3 = certH(stuB[0].id);
    if (c3.pass) {
      stuB[0].status = '수료';
      s.certs.push({ id: mk('cert'), kind: '보수교육이수증', no: '제' + y + '-0001호', studentId: stuB[0].id, classId: clsB.id, studentName: stuB[0].name, className: clsB.name, period: today, hours: { theory: 0, practice: 0, field: c3.hours.retrain, total: c3.totalGot, need: c3.totalNeed }, issuedAt: today, issuer: s.org.chief, upd: Date.now() });
    }

    s.savedAt = Date.now();
    E.save();
    E.setUi('att.tab', '양성'); E.setUi('att.class', clsA.id); E.setUi('att.date', today);
    E.render();
    E.toast('예시 자료를 넣었습니다 — 양성교육 1개 반(8명), 대면 보수교육 1개 과정(6명)', 'ok');
  }

  window.EduSeed = {
    fill: function (ask) {
      if (ask && E.state.students.length) {
        E.confirmBox('이미 등록된 자료가 있습니다.<br>예시 자료를 <b>더 넣을까요?</b>', '예시 자료 넣기', () => { E.closeModal(); doFill(); });
        return;
      }
      doFill();
    }
  };
})();
