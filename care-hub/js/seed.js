/* ══════════════════════════════════════════════════════════════════
   케어허브 — 🌱 샘플(데모) 데이터
   · 모든 샘플 기록에는 demo:true 가 붙어, '데모 데이터만 지우기' 로 깔끔히 지워집니다.
   · 날짜는 오늘을 기준으로 만들어 늘 '오늘 일정'이 보입니다.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const AI = window.CareAI;

  const TAGS_ROTATE = [
    ['meal_down', 'walk_unstable', 'pain'],
    ['bp_up', 'med', 'sleep_bad'],
    ['bath', 'toilet', 'mood_low'],
    ['cog_join', 'meal_good', 'walk_out'],
    ['fall_risk', 'position', 'skin'],
    ['cough', 'bp_ok', 'water'],
    ['meal_good', 'bp_ok', 'consult']
  ];

  function fill() {
    if (!C.currentUser() || !C.can('settings')) { C.toast('샘플 데이터는 관리자만 넣을 수 있어요', 'err'); return; }
    removeDemo(true);

    const s = C.state, today = C.today(), now = Date.now();
    const modeSvc = C.mode().services[0];
    const D = n => C.shiftDate(today, n);

    /* 수급자 8명 */
    const resDefs = [
      ['김순자', '1942-03-12', '여', '3', 15, 'L7234567890', '김민수', '010-5234-1101', '순천시 조례동 1234-5', '치매 초기, 낙상 주의'],
      ['박정호', '1940-08-22', '남', '4', 9, 'L2234567890', '박지영', '010-5234-1102', '순천시 조례동 2345-6', '고혈압 약 복용'],
      ['이옥분', '1938-11-05', '여', '2', 6, 'L3234567890', '이정호', '010-5234-1103', '순천시 연향동 111-2', '당뇨, 혈압 관찰'],
      ['최영자', '1945-06-18', '여', '5', 15, 'L4234567890', '최수진', '010-5234-1104', '순천시 조례동 345-8', ''],
      ['정말순', '1941-01-30', '여', '3', 15, 'L5234567890', '정우성', '010-5234-1105', '순천시 해룡면 789-1', '무릎 통증'],
      ['한복동', '1944-09-09', '남', '4', 0, 'L6234567890', '한지민', '010-5234-1106', '순천시 조례동 567-3', '기초생활수급자'],
      ['오금순', '1946-12-01', '여', 'cognitive', 15, 'L8234567890', '오세훈', '010-5234-1107', '순천시 조례동 891-4', '치매 진단'],
      ['윤태식', '1939-04-17', '남', '1', 9, 'L9234567890', '윤미래', '010-5234-1108', '순천시 왕지동 210-9', '와상, 욕창 주의']
    ];
    const residents = resDefs.map((x, i) => ({
      id: C.uid('res'), name: x[0], birth: x[1], gender: x[2], grade: x[3], copay: x[4], certNo: x[5],
      guardian: x[6], guardianPhone: x[7], address: x[8], service: modeSvc, admissionDate: D(-120 + i * 7),
      status: '이용중', memo: x[9], demo: true, createdAt: now - (20 - i) * 1000, upd: now - (20 - i) * 1000
    }));
    s.residents = s.residents.concat(residents);

    /* 직원 (샘플) */
    const staffDefs = [
      ['이복지', '사회복지사', 'social', '요양보호사 1급 · 사회복지사 2급', '010-2234-1001'],
      ['박돌봄', '요양보호사', 'caregiver', '요양보호사 1급', '010-2234-1002'],
      ['최요양', '요양보호사', 'caregiver', '요양보호사 1급', '010-2234-1003'],
      ['정간호', '간호사', 'caregiver', '간호사 면허', '010-2234-1004']
    ];
    const staff = staffDefs.map((x, i) => ({
      id: C.uid('st'), name: x[0], title: x[1], role: x[2], cert: x[3], phone: x[4], active: true, pinHash: '',
      demo: true, createdAt: now - (10 - i) * 1000, upd: now - (10 - i) * 1000
    }));
    s.staff = s.staff.concat(staff);

    /* 일정 — 지난 4일(완료) + 오늘(완료 2 · 예정 3) + 내일(예정 3) */
    const schedules = [];
    let seq = 0;
    function addSch(date, start, end, rIdx, stIdx, status) {
      schedules.push({
        id: C.uid('sch'), date: date, start: start, end: end,
        residentId: residents[rIdx].id, staffId: staff[stIdx].id, service: modeSvc, status: status, memo: '',
        demo: true, createdAt: now - (seq++) * 100, upd: now - (seq) * 100
      });
    }
    const times = [['09:00', '10:00'], ['10:30', '11:30'], ['13:00', '14:00'], ['14:30', '15:30'], ['16:00', '17:00']];
    for (let d = -4; d <= -1; d++) {
      for (let k = 0; k < 4; k++) addSch(D(d), times[k][0], times[k][1], (k + Math.abs(d)) % residents.length, k % staff.length, k === 3 && d === -2 ? '결석' : '완료');
    }
    addSch(today, '09:00', '10:00', 0, 1, '완료');
    addSch(today, '10:30', '11:30', 1, 2, '완료');
    addSch(today, '13:00', '14:00', 2, 3, '예정');
    addSch(today, '14:30', '15:30', 3, 1, '예정');
    addSch(today, '16:00', '17:00', 4, 2, '예정');
    addSch(D(1), '09:00', '10:00', 0, 1, '예정');
    addSch(D(1), '10:30', '11:30', 2, 3, '예정');
    addSch(D(1), '13:00', '14:00', 5, 2, '예정');
    s.schedules = s.schedules.concat(schedules);

    /* 일지 — 지난 완료 일정 + 오늘 첫 완료 1건 (오늘 두 번째는 '누락 알림' 예시로 비워 둠) */
    const logs = [];
    let li = 0;
    schedules.forEach(sc => {
      if (sc.status !== '완료') return;
      if (sc.date === today && sc.residentId !== residents[0].id) return;
      const r = residents.find(x => x.id === sc.residentId);
      const st = staff.find(x => x.id === sc.staffId) || { id: '', name: '요양보호사' };
      const tags = TAGS_ROTATE[li % TAGS_ROTATE.length];
      const j = AI.generateJournal({
        residentId: r.id, residentName: r.name, date: sc.date, time: sc.start, staffId: st.id, staffName: st.name,
        serviceType: sc.service, tags: tags, memo: li % 3 === 0 ? '이동 시 곁에서 부축이 필요하다고 보호자께 안내함.' : ''
      });
      j.id = C.uid('log'); j.demo = true; j.createdAt = now - (li + 1) * 700; j.upd = now - (li + 1) * 700;
      logs.push(j);
      li++;
    });
    s.logs = s.logs.concat(logs);

    /* 급여제공기록지 2건 */
    const records = [];
    logs.slice(0, 2).forEach((lg, i) => {
      const rc = AI.generateCareRecord({ residentId: lg.residentId, date: lg.date, staffId: lg.staffId, staffName: lg.staffName, serviceType: lg.serviceType, log: lg });
      rc.id = C.uid('rec'); rc.demo = true; rc.createdAt = now - (i + 1) * 800; rc.upd = now - (i + 1) * 800;
      records.push(rc);
    });
    s.records = s.records.concat(records);

    /* 바이탈 — 지난 6일~오늘 */
    const vitals = [];
    const vDefs = [
      [0, -5, '09:20', 128, 82, 74, 36.5, null, null, null, '2/3', '정상', 7, ''],
      [0, -3, '09:15', 132, 84, 76, 36.6, null, null, null, '1/2', '정상', 6, '식사량 약간 감소'],
      [0, 0, '09:25', 136, 86, 78, 36.7, 112, 97, 57.8, '2/3', '정상', 7, '기침 없음, 컨디션 양호'],
      [1, -4, '10:40', 142, 90, 82, 36.8, 128, 96, 68.5, '전량', '정상', 6, ''],
      [1, -1, '10:35', 146, 92, 84, 37.1, 130, 96, 68.2, '2/3', '변비', 5, '혈압 약간 높음 — 재측정'],
      [2, -5, '13:10', 152, 94, 80, 36.6, 145, 97, 61.0, '1/2', '정상', 6, '아침 혈압 높음'],
      [2, -2, '13:05', 148, 90, 78, 36.7, 138, 97, 61.2, '2/3', '정상', 7, ''],
      [2, 0, '13:20', 154, 96, 82, 36.8, 149, 96, 61.1, '1/2', '정상', 6, '두통 호소 없음. 재측정 필요'],
      [3, -3, '14:40', 124, 78, 70, 36.4, null, null, 52.4, '전량', '정상', 8, ''],
      [4, -2, '16:10', 134, 84, 88, 37.6, null, 95, 55.6, '1/3', '변비', 4, '기침 · 미열 있어 보호자께 안내'],
      [5, -1, '13:30', 126, 80, 72, 36.5, 105, 98, 63.0, '전량', '정상', 8, '산책 20분 동행'],
      [7, -6, '09:30', 118, 76, 68, 36.6, null, null, 49.3, '1/2', '기저귀', 9, '2시간마다 체위변경 시행']
    ];
    vDefs.forEach((x, i) => {
      vitals.push({
        id: C.uid('vit'), residentId: residents[x[0]].id, date: D(x[1]), time: x[2],
        bpS: x[3], bpD: x[4], pulse: x[5], temp: x[6], glucose: x[7], spo2: x[8], weight: x[9],
        meal: x[10], bowel: x[11], sleep: x[12], memo: x[13],
        staffId: staff[i % staff.length].id, staffName: staff[i % staff.length].name,
        demo: true, createdAt: now - (i + 1) * 600, upd: now - (i + 1) * 600
      });
    });
    s.vitals = s.vitals.concat(vitals);

    /* 위험도 평가 3건 */
    const risks = [];
    [[0, -10], [1, -6], [2, -30]].forEach((x, i) => {
      const r = residents[x[0]];
      const k = AI.generateRiskDraft(r, logs.filter(l => l.residentId === r.id), vitals.filter(v => v.residentId === r.id).sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time))));
      k.id = C.uid('risk'); k.date = D(x[1]); k.demo = true; k.createdAt = now - (i + 1) * 500; k.upd = now - (i + 1) * 500;
      risks.push(k);
    });
    s.risks = s.risks.concat(risks);

    /* 급여제공계획서 2건 */
    const plans = [];
    [0, 1].forEach((ri, i) => {
      const r = residents[ri];
      const p = AI.generatePlanDraft(r, { logs: logs.filter(l => l.residentId === r.id), risks: risks.filter(k => k.residentId === r.id), date: D(-20) });
      p.id = C.uid('plan'); p.demo = true; p.createdAt = now - (i + 1) * 400; p.upd = now - (i + 1) * 400;
      if (p.eval) p.eval.date = D(-2);
      plans.push(p);
    });
    s.plans = s.plans.concat(plans);

    /* 회의록 2건 (이번 달 1건 포함) */
    const mFirst = today.slice(0, 7) + '-03';
    const meetings = [
      {
        id: C.uid('mt'), date: mFirst, title: C.thisMonth().slice(5).replace('-', '') + '월 정기 운영회의', place: '기관 회의실',
        attendees: ['이복지', '박돌봄', '최요양', '정간호'],
        agenda: '1. 운영 현황 보고\n2. 급여 제공 및 안전 관리 점검\n3. 기관평가 자가점검 결과\n4. 종사자 교육 및 건의사항',
        content: '○ 장기요양기관 운영 현황 보고\n - 이용 수급자: 8명\n - 이번 달 업무수행일지 및 바이탈 기록 현황 확인\n\n○ 급여 제공 및 안전 관리 점검\n - 낙상·욕창 위험도 평가 갱신 현황 확인\n - 겨울철 난방 및 환기, 감염 예방 관리 철저\n\n○ 기관평가 대비 자가점검 결과\n - 미점검 항목은 담당자별로 나누어 보완하기로 함\n\n○ 종사자 교육\n - 수급자 인권 보호 및 개인정보 보호 교육 안내',
        decisions: '1. 위 점검 사항을 급여제공계획에 반영한다.\n2. 미비 서류 및 미점검 항목은 다음 달 넷째 주까지 보완한다.',
        next: '다음 달 첫째 주 화요일 10:00', authorId: staff[0].id, authorName: staff[0].name, demo: true, createdAt: now - 3000, upd: now - 3000
      },
      {
        id: C.uid('mt'), date: D(-28), title: '11월 정기 운영회의', place: '기관 회의실',
        attendees: ['이복지', '박돌봄', '최요양'],
        agenda: '1. 11월 운영 현황\n2. 수급자 특이사항 공유\n3. 12월 계획',
        content: '○ 11월 운영 현황 공유\n - 신규 수급자 1명 등록\n - 방문 일정 조정 완료\n\n○ 수급자 특이사항\n - 김순자 어르신 식사량 감소 관찰 → 식사 보조 강화\n - 박정호 어르신 혈압 상승 → 재측정 및 보호자 안내',
        decisions: '1. 식사량 감소 수급자에 대해 식단 조정을 요청한다.\n2. 12월 기관평가 자가점검을 실시한다.',
        next: '', authorId: staff[0].id, authorName: staff[0].name, demo: true, createdAt: now - 4000, upd: now - 4000
      }
    ];
    s.meetings = s.meetings.concat(meetings);

    /* 기관평가 체크 일부 (데모) */
    s.eval.items.forEach((it, i) => { it.checked = i % 3 !== 2; it.upd = now; });
    s.eval.items[2].note = '예산 집행 내역 정리 중';
    s.eval.items[13].note = '식사량 기록 강화';
    s.eval.date = D(-2);
    s.eval.demo = true;

    s.settings.demo = true;
    C.save();
    C.render();
    C.toast('🌱 샘플 데이터를 채웠습니다 — 자유롭게 둘러보세요', 'ok');
  }

  function removeDemo(silent) {
    const s = C.state; const today = C.today();
    const arrMap = { residents: 'resident', staff: 'staff', schedules: 'schedule', logs: 'log', records: 'record', vitals: 'vital', plans: 'plan', risks: 'risk', meetings: 'meeting' };
    let removed = 0;
    // 샘플 수급자를 지우면 그 수급자에게 남아 있던 기록도 함께 지운다(이름이 '(삭제됨)'으로 뜨는 것을 막음)
    const goneRes = {};
    (s.residents || []).filter(x => x.demo).forEach(x => { goneRes[x.id] = true; });
    if (Object.keys(goneRes).length) {
      ['schedules', 'logs', 'records', 'vitals', 'plans', 'risks'].forEach(k => {
        (s[k] || []).filter(x => goneRes[x.residentId] && !x.demo).forEach(x => { C.state.trash[arrMap[k]][x.id] = Date.now(); removed++; });
        s[k] = (s[k] || []).filter(x => !(goneRes[x.residentId] && !x.demo));
      });
    }
    Object.keys(arrMap).forEach(k => {
      const dels = (s[k] || []).filter(x => x.demo);
      if (dels.length) { dels.forEach(x => { if (x.id) C.state.trash[arrMap[k]][x.id] = Date.now(); }); s[k] = s[k].filter(x => !x.demo); removed += dels.length; }
    });
    if (s.eval && s.eval.demo) {
      s.eval.items.forEach(it => { it.checked = false; it.note = ''; });
      s.eval.date = ''; s.eval.demo = false;
    }
    s.settings.demo = false;
    if (silent) { return removed; }
    C.save(); C.render();
    C.toast(removed ? '🧹 샘플 데이터 ' + removed + '건을 지웠습니다 (직접 입력한 자료는 그대로)' : '지울 샘플 데이터가 없습니다');
  }

  C.acts['demo.clear'] = function () {
    if (!C.need('settings')) return;
    C.confirmBox('샘플(데모) 데이터만 지웁니다. 직접 등록·작성한 수급자·일지·바이탈은 그대로 남습니다. 계속할까요?', '데모만 지우기', () => removeDemo(false), true);
  };

  window.CareSeed = { fill: fill, clear: removeDemo };
})();
