/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 샘플 자료 (화면을 바로 둘러보기)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;

  function pick(seed) { return seed; }

  function build() {
    const now = Date.now();
    const m = P.thisMonth();
    const prev = P.addMonth(m, -1);
    const days = P.daysInMonth(m);
    const todayD = new Date().getDate();

    const teachers = [
      { id: 'tc_kim', name: '김지훈', subject: '수학', phone: '010-5551-2200', upd: now },
      { id: 'tc_lee', name: '이서연', subject: '영어', phone: '010-5552-3300', upd: now }
    ];
    const classes = [
      { id: 'c_math', name: '중등 수학 A', subject: '수학', teacherId: 'tc_kim', days: [1, 3, 5], time: '18:00', room: 'A교실', fee: 280000, note: '개념서 3단원부터', upd: now },
      { id: 'c_eng', name: '초등 영어 B', subject: '영어', teacherId: 'tc_lee', days: [2, 4], time: '16:00', room: 'B교실', fee: 220000, note: '파닉스 복습', upd: now }
    ];

    const students = [
      { id: 's_haneul', no: '1001', name: '김하늘', school: '순천중', grade: '중2', phone: '010-1234-5678', parent: '김미경', parentPhone: '010-2345-6789', classIds: ['c_math'], tags: ['형제'], fee: 0, sibling: 20000, status: '재원', joined: prev + '-03', memo: '도형 단원 어려워함', upd: now },
      { id: 's_seojun', no: '1002', name: '이서준', school: '순천중', grade: '중1', phone: '010-3456-7890', parent: '이정아', parentPhone: '010-4567-8901', classIds: ['c_math'], tags: [], fee: 0, sibling: 0, status: '재원', joined: prev + '-05', memo: '', upd: now },
      { id: 's_jiwoo', no: '2001', name: '박지우', school: '순천초', grade: '초5', phone: '', parent: '박선영', parentPhone: '010-5678-9012', classIds: ['c_eng'], tags: ['셔틀'], fee: 0, sibling: 0, status: '재원', joined: prev + '-02', memo: '셔틀 16:40', upd: now },
      { id: 's_yujin', no: '1003', name: '최유진', school: '순천여중', grade: '중3', phone: '010-6789-0123', parent: '최미라', parentPhone: '010-7890-1234', classIds: ['c_math'], tags: ['우수'], fee: 0, sibling: 0, status: '재원', joined: prev + '-01', memo: '고등 선행 진행', upd: now },
      { id: 's_minho', no: '2002', name: '정민호', school: '순천초', grade: '초6', phone: '', parent: '정현수', parentPhone: '010-8901-2345', classIds: ['c_eng'], tags: [], fee: 0, sibling: 0, status: '재원', joined: prev + '-10', memo: '', upd: now },
      { id: 's_seoyeon', no: '1004', name: '한서연', school: '순천여중', grade: '중2', phone: '010-9012-3456', parent: '한지영', parentPhone: '010-0123-4567', classIds: ['c_math'], tags: ['형제'], fee: 0, sibling: 0, status: '재원', joined: prev + '-12', memo: '', upd: now }
    ];

    const attendance = [];
    const consults = [];
    const lessons = [];
    const tests = [];
    const bills = [];
    const messages = [];

    const classById = {};
    classes.forEach(c => { classById[c.id] = c; });

    /* 지난달 + 이번 달 출결 */
    [prev, m].forEach(month => {
      const dn = P.daysInMonth(month);
      const limit = month === m ? Math.min(todayD, dn) : dn;
      for (let d = 1; d <= limit; d++) {
        const date = month + '-' + P.pad2(d);
        const wd = P.dowNo(date);
        students.forEach((s, si) => {
          const c = classById[s.classIds[0]];
          if (!c || c.days.indexOf(wd) < 0) return;
          let status = 'O';
          const r = (d * 7 + si * 3) % 17;
          if (r === 3) status = 'L';
          if (r === 9) status = 'X';
          if (month === m && d === todayD) status = si % 2 === 0 ? 'O' : status;
          attendance.push({
            id: s.id + '_' + date, studentId: s.id, date, status,
            at: new Date(date + 'T' + (c.time || '18:00') + ':00').getTime() - (status === 'L' ? -600000 : 0),
            method: 'sample', note: '', upd: now
          });
        });
      }
    });

    /* 상담 */
    consults.push({ id: 'cs1', studentId: 's_haneul', date: m + '-0' + Math.max(1, todayD - 6), kind: '전화상담', who: '학부모', text: '도형 단원에서 자주 틀린다고 하셔서 오답 노트를 같이 만들기로 했습니다.', next: '다음 주 오답 확인', upd: now });
    consults.push({ id: 'cs2', studentId: 's_jiwoo', date: m + '-0' + Math.max(1, todayD - 3), kind: '문자상담', who: '학부모', text: '셔틀 시간을 10분 늦춰 달라는 요청 — 다음 주부터 16:50으로 조정.', next: '셔틀 기사님께 전달', upd: now });
    consults.push({ id: 'cs3', studentId: 's_yujin', date: m + '-0' + Math.max(1, todayD - 10), kind: '대면상담', who: '학부모', text: '고등 선행 진도와 내신 대비 병행 상담. 주 1회 심화 보강 추가.', next: '심화 교재 주문', upd: now });

    /* 수업일지 */
    [4, 3, 1].forEach((back, i) => {
      const date = P.shiftDate(P.today(), -back);
      lessons.push({ id: 'l_math_' + i, classId: 'c_math', date, progress: ['이차방정식 활용 문제 풀이 (교재 p.58~64)', '도형의 닮음 — 닮음비와 넓이비', '이차함수 그래프의 평행이동'][i], homework: ['교재 p.65~68 / 오답 정리', '워크북 12쪽', '유형 문제 10문항'][i], links: '', qna: i === 0 ? '근의 공식 암기 확인, 다음 시간 재확인' : '', teacherId: 'tc_kim', upd: now });
      if (i !== 1) lessons.push({ id: 'l_eng_' + i, classId: 'c_eng', date, progress: ['Unit 5 읽기 — 장면 묘사 표현', '현재진행형 말하기 연습'][i % 2], homework: ['단어 20개 쓰기', '문장 5개 만들어 오기'][i % 2], links: '', qna: '', teacherId: 'tc_lee', upd: now });
    });

    /* 테스트 */
    tests.push({ id: 't1', studentId: 's_haneul', classId: 'c_math', date: m + '-0' + Math.max(1, todayD - 8), name: '단원평가 (이차방정식)', subject: '수학', score: 78, max: 100, grade: 'B', note: '계산 실수 2문제', upd: now });
    tests.push({ id: 't2', studentId: 's_yujin', classId: 'c_math', date: m + '-0' + Math.max(1, todayD - 8), name: '단원평가 (이차방정식)', subject: '수학', score: 96, max: 100, grade: 'S', note: '', upd: now });
    tests.push({ id: 't3', studentId: 's_seojun', classId: 'c_math', date: m + '-0' + Math.max(1, todayD - 8), name: '단원평가 (이차방정식)', subject: '수학', score: 62, max: 100, grade: 'C', note: '서술형 감점', upd: now });
    tests.push({ id: 't4', studentId: 's_jiwoo', classId: 'c_eng', date: m + '-0' + Math.max(1, todayD - 5), name: '단어 시험', subject: '영어', score: 18, max: 20, grade: 'A', note: '', upd: now });
    tests.push({ id: 't5', studentId: 's_minho', classId: 'c_eng', date: m + '-0' + Math.max(1, todayD - 5), name: '단어 시험', subject: '영어', score: 14, max: 20, grade: 'B', note: '철자 오류', upd: now });

    /* 청구 — 이번 달 */
    students.forEach((s, i) => {
      const c = classById[s.classIds[0]];
      const amount = c.fee - (s.sibling || 0);
      const paid = i < 4 ? amount : (i === 4 ? Math.round(amount / 2) : 0);
      bills.push({
        id: 'b_' + m + '_' + s.id, studentId: s.id, month: m, amount,
        items: [{ name: c.name + ' 수강료', amount: c.fee }].concat(s.sibling ? [{ name: '형제할인', amount: -s.sibling }] : []),
        discount: s.sibling || 0, paid,
        paidAt: paid ? m + '-0' + Math.min(days, 3 + i) : '',
        method: paid ? ['계좌이체', '카드', '계좌이체', '현금', '계좌이체'][i] || '' : '',
        status: paid >= amount ? '완납' : (paid > 0 ? '부분납' : '청구'),
        memo: '', upd: now
      });
      /* 지난달 — 모두 완납 */
      bills.push({
        id: 'b_' + prev + '_' + s.id, studentId: s.id, month: prev, amount,
        items: [{ name: c.name + ' 수강료', amount: c.fee }],
        discount: s.sibling || 0, paid: amount, paidAt: prev + '-05', method: '계좌이체', status: '완납', memo: '', upd: now
      });
    });

    /* 메시지 이력 */
    messages.push({ id: 'm1', studentId: 's_haneul', at: now - 86400000, channel: 'sms', text: '김하늘 학생이 18:02에 등원했습니다.\n오늘도 즐겁게 수업하겠습니다. - 플로우 학원', upd: now });
    messages.push({ id: 'm2', studentId: 's_jiwoo', at: now - 2 * 86400000, channel: 'share', text: '박지우 학생이 16:01에 등원했습니다.', upd: now });

    return {
      academy: { name: '플로우 학원', owner: '박한성', phone: '061-000-0000', account: '농협 000-0000-0000-00 (플로우 학원)', address: '전남 순천시 조례동', memo: '' },
      teachers, classes, students, attendance, lessons, tests,
      reports: [], bills, consults, messages,
      templates: P.defaultTemplates(),
      trash: {}, settings: { sign: true, sign1: '담당', sign2: '원장', showTeacher: true, lastBackup: 0 },
      savedAt: now
    };
  }

  window.PlowSeed = {
    build,
    fill() {
      const has = P.state.students.length || P.state.bills.length;
      const run = () => {
        const st = build();
        P.replaceState(st);
        P.go('/home');
        P.toast('샘플 자료를 채웠습니다 — 마음껏 눌러 보세요', 'ok');
      };
      if (has) {
        P.confirmBox('지금 기기의 자료를 <b>샘플 자료로 바꿉니다.</b><br>필요하면 먼저 설정에서 JSON 백업을 받아 두세요.', '샘플로 채우기', run, true);
      } else run();
    }
  };
})();
