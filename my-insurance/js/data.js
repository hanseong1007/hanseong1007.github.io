/* ============================================================
   우리 가족 보험 보장분석 — data.js
   · 25개 보장 기둥, 실비 세대, 운전자보험 변천사, 예시 자료
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI;

  /* ---------- 색/묶음 ---------- */
  var GROUPS = {
    cancer:  { name: '암',        color: '#ff6b5b', soft: '#ffece9', icon: '🎗️' },
    brain:   { name: '뇌혈관',    color: '#7c5cff', soft: '#f0ecff', icon: '🧠' },
    heart:   { name: '심장',      color: '#e0479e', soft: '#ffe9f5', icon: '❤️' },
    surgery: { name: '수술',      color: '#0ea5a4', soft: '#e2f8f7', icon: '🔪' },
    admit:   { name: '입원·간병', color: '#2f80ed', soft: '#e8f1fe', icon: '🏥' },
    injury:  { name: '상해',      color: '#f5a524', soft: '#fff5e2', icon: '🩹' },
    loss:    { name: '장해·사망', color: '#64748b', soft: '#eef1f6', icon: '🕊️' },
    liab:    { name: '배상책임',  color: '#16a34a', soft: '#e8f7ed', icon: '⚖️' },
    silbi:   { name: '실손',      color: '#0b7285', soft: '#e3f4f7', icon: '💊' },
    drive:   { name: '운전자',    color: '#b45309', soft: '#fdf0e3', icon: '🚗' }
  };

  /* ---------- 25개 기둥 ----------
     rec  : 권장 보장액(원). 0 이면 금액 권장 없음(가입 여부만)
     keys : 증권 글자에서 찾을 정규식 (앞에서부터 먼저 맞는 것)
  */
  var PILLARS = [
    { key: 'cancer',       name: '일반암 진단비',          short: '암',      group: 'cancer',  rec: 30000000, unit: '진단비',
      tip: '가족력이 있으면 5,000만원 이상도 고려해요.', kw: [/일반암/, /(^|[^유사고액])암\s*(진단|보장)/] },
    { key: 'sim_cancer',   name: '유사암 진단비',          short: '유사암',  group: 'cancer',  rec: 10000000, unit: '진단비',
      tip: '갑상선암·제자리암·경계성종양은 일반암의 10~20%만 나와요.', kw: [/유사암|소액암|갑상선암|제자리암|경계성/] },
    { key: 'high_cancer',  name: '고액암 진단비',          short: '고액암',  group: 'cancer',  rec: 30000000, unit: '진단비',
      tip: '3대·5대 특정암(폐·간·위·대장·유방 등)은 치료비가 커요.', kw: [/고액암|3대\s*암|5대\s*암|특정암/] },

    { key: 'brain',        name: '뇌혈관질환 진단비',      short: '뇌혈관',  group: 'brain',   rec: 20000000, unit: '진단비',
      tip: '뇌졸중·뇌출혈을 아우르는 넓은 담보예요.', kw: [/뇌혈관/] },
    { key: 'stroke',       name: '뇌졸중 진단비',          short: '뇌졸중',  group: 'brain',   rec: 20000000, unit: '진단비',
      tip: '뇌혈관 담보와 별도로 준비하면 좋아요.', kw: [/뇌졸중|뇌경색/] },
    { key: 'hemorrhage',   name: '뇌출혈 진단비',          short: '뇌출혈',  group: 'brain',   rec: 20000000, unit: '진단비',
      tip: '수술·재활 비용이 큰 담보예요.', kw: [/뇌출혈|지주막하|경막하/] },

    { key: 'heart',        name: '허혈성심장질환 진단비',  short: '허혈성',  group: 'heart',   rec: 20000000, unit: '진단비',
      tip: '협심증·심근경색을 포함하는 넓은 담보예요.', kw: [/허혈성\s*심장|허혈성심장|협심증/] },
    { key: 'ami',          name: '급성심근경색 진단비',    short: '심근경색', group: 'heart',  rec: 30000000, unit: '진단비',
      tip: '돌연사 위험이 큰 질환이에요. 별도 담보로 확인하세요.', kw: [/급성심근경색|심근경색/] },

    { key: 'surg_disease', name: '질병 수술비',            short: '질병수술', group: 'surgery', rec: 2000000, unit: '수술 1회당',
      tip: '질병으로 수술할 때마다 나오는 담보예요.', kw: [/질병\s*수술|질병수술/] },
    { key: 'surg_injury',  name: '상해 수술비',            short: '상해수술', group: 'surgery', rec: 2000000, unit: '수술 1회당',
      tip: '사고로 다쳐 수술할 때 나와요.', kw: [/상해\s*수술|상해수술|재해\s*수술/] },
    { key: 'surg_1to5',    name: '1~5종 수술비',           short: '1~5종',   group: 'surgery', rec: 3000000, unit: '수술 1회당',
      tip: '수술 등급(1~5종)에 따라 금액이 달라요.', kw: [/1\s*[~\-–]\s*5\s*종|1\s*~\s*5종|1-5종/] },
    { key: 'surg_ntype',   name: 'N대 수술비',             short: 'N대',     group: 'surgery', rec: 10000000, unit: '수술 1회당',
      tip: '백내장·대장용종 등 자주 하는 수술을 넓게 담아요.', kw: [/N\s*대\s*수술|N대수술|엔대수술/] },

    { key: 'hosp_disease', name: '질병 입원일당',          short: '질병입원', group: 'admit',  rec: 30000, unit: '1일당',
      tip: '입원 하루에 얼마가 나오는지 확인하세요.', kw: [/질병\s*입원|질병입원/] },
    { key: 'hosp_injury',  name: '상해 입원일당',          short: '상해입원', group: 'admit',  rec: 30000, unit: '1일당',
      tip: '사고로 입원했을 때 생활비를 메워 줘요.', kw: [/상해\s*입원|상해입원|재해\s*입원/] },
    { key: 'care',         name: '간병비·간호간병통합',    short: '간병',    group: 'admit',   rec: 100000, unit: '1일당',
      tip: '간병인 사용료는 하루 10만원을 넘어요.', kw: [/간병|간호간병|간호·간병/] },

    { key: 'fracture',     name: '골절 진단비',            short: '골절',    group: 'injury',  rec: 500000, unit: '진단비',
      tip: '아이·어르신은 골절 위험이 커요.', kw: [/골절/] },
    { key: 'fracture5',    name: '5대골절 진단비',         short: '5대골절', group: 'injury',  rec: 3000000, unit: '진단비',
      tip: '척추·골반·대퇴골 등 큰 골절은 따로 챙겨요.', kw: [/5대\s*골절|5대골절/] },
    { key: 'burn',         name: '화상 진단비',            short: '화상',    group: 'injury',  rec: 1000000, unit: '진단비',
      tip: '화상은 치료 기간이 길어요.', kw: [/화상/] },

    { key: 'disability',   name: '질병 후유장해 (3~100%)', short: '질병장해', group: 'loss',   rec: 50000000, unit: '최대 지급액',
      tip: '병으로 남는 장해를 보상해요. 3%부터 나와요.', kw: [/질병\s*후유장해|질병후유장해/, /후유장해|장해\s*3\s*[~\-–]\s*100/] },
    { key: 'disability_i', name: '상해 후유장해 (3~100%)', short: '상해장해', group: 'loss',   rec: 50000000, unit: '최대 지급액',
      tip: '사고로 남는 장해를 보상해요. 질병 장해와 따로 챙겨요.', kw: [/상해\s*후유장해|상해후유장해|재해\s*후유장해/, /상해\s*\d*\s*%?\s*이상\s*후유장해/] },
    { key: 'death_disease',name: '질병 사망',              short: '질병사망', group: 'loss',   rec: 50000000, unit: '사망보험금',
      tip: '유족의 생활비를 생각해 정해요.', kw: [/질병\s*사망|질병사망/] },
    { key: 'death_injury', name: '상해 사망',              short: '상해사망', group: 'loss',   rec: 100000000, unit: '사망보험금',
      tip: '사고로 인한 사망은 따로 담보해요.', kw: [/상해\s*사망|상해사망|재해\s*사망/, /상해\s*사망\s*후유장해|상해사망후유장해/] },

    { key: 'liability',    name: '가족일상생활배상책임',   short: '배상책임', group: 'liab',   rec: 100000000, unit: '보상 한도',
      tip: '아이·반려견이 남에게 피해를 줬을 때 도와줘요.', kw: [/일상생활\s*배상|가족일상생활|가족\s*배상/] },

    { key: 'silbi',        name: '실손의료비 (실비)',      short: '실비',    group: 'silbi',   rec: 0, unit: '자기부담률로 확인',
      tip: '병원비를 실제로 낸 만큼 돌려받는 핵심 담보예요.', kw: [/실손|실비|실손의료비/, /신?종합\s*입원\s*의료비|입원\s*의료비|종합\s*외래\s*의료비|종합\s*약제\s*의료비/] },

    { key: 'drive',        name: '운전자 비용담보',        short: '운전자',  group: 'drive',   rec: 0, unit: '3개 담보 묶음', summary: true,
      tip: '교통사고처리지원금·변호사선임비용·자동차사고벌금을 묶어 봐요.', kw: [/교통사고처리|변호사선임|자동차사고\s*벌금/] }
  ];

  /* 운전자보험 필수 담보 3개 — 25번째 기둥의 속살 */
  var DRIVE_COVERS = [
    { key: 'drive_agreement', name: '교통사고처리지원금', rec: 100000000, unit: '1사고당',
      desc: '형사합의금·공탁금. 중상해는 별도 한도로 준비해요.', kw: [/교통사고처리|교통사고\s*처리|형사합의금/] },
    { key: 'drive_lawyer',    name: '변호사선임비용',     rec: 50000000, unit: '1사고당',
      desc: '경찰조사 단계부터 보장되는지가 핵심이에요.', kw: [/변호사\s*선임|변호사선임/] },
    { key: 'drive_fine',      name: '자동차사고벌금',     rec: 30000000, unit: '대인/대물',
      desc: '대인·대물 벌금을 각각 확인하세요(3,000만원 수준).', kw: [/자동차\s*사고\s*벌금|자동차사고벌금|교통사고\s*벌금/] }
  ];

  var PILLAR_MAP = {};
  PILLARS.forEach(function (p) { PILLAR_MAP[p.key] = p; });
  DRIVE_COVERS.forEach(function (p) { PILLAR_MAP[p.key] = p; });

  /* ---------- 실비 세대 ---------- */
  var SILBI_GENS = [
    {
      gen: 1, name: '1세대 (구실손)', when: '2009년 9월 이전 가입',
      self: '손해보험사 0% / 생명보험사 20% (상품마다 달라요)',
      point: '급여·비급여를 가리지 않고 가장 넓게 보장해요. 지금은 판매하지 않아요.',
      good: ['자기부담금이 거의 없어 병원비 부담이 가장 적어요', '비급여 치료도 폭넓게 보장돼요'],
      bad: ['보험료가 4세대의 3배 안팎으로 비싸요', '재가입 주기가 없어 회사가 계약을 유지·조정해요'],
      tip: '보험료 부담이 크지 않다면 함부로 해지하지 마세요. 대신 5세대 전환 할인(2026년 11월 시행)을 비교해 보세요.'
    },
    {
      gen: 2, name: '2세대 (표준화 실손)', when: '2009년 10월 ~ 2017년 3월 가입',
      self: '급여 10~20% / 비급여 20%',
      point: '상해·질병 입원·통원 구조로 표준화된 세대예요.',
      good: ['보장 범위가 넓고 자기부담이 낮은 편이에요', '1세대보다 보험료가 저렴해요'],
      bad: ['4세대보다 보험료가 2배 안팎 비싸요', '비급여 과잉진료에 따른 인상 부담이 있어요'],
      tip: '병원을 자주 가지 않는다면 4·5세대 전환으로 보험료를 크게 줄일 수 있어요.'
    },
    {
      gen: 3, name: '3세대 (착한 실손)', when: '2017년 4월 ~ 2021년 6월 가입',
      self: '급여 10% 또는 20% / 비급여 20% (특약 30%)',
      point: '도수·증식·체외충격파, 비급여 주사, 비급여 MRI를 특약으로 떼어 낸 세대예요.',
      good: ['4세대보다 비급여 보장이 넓어요', '보험료는 2세대보다 저렴해요'],
      bad: ['선택형Ⅱ는 급여 자기부담이 20%예요', '비급여 특약 보험료가 따로 올라요'],
      tip: '여성·출산 예정이라면 급여 보장이 넓은 지금 세대를 유지하는 편이 나을 수 있어요.'
    },
    {
      gen: 4, name: '4세대 (급여/비급여 분리)', when: '2021년 7월 ~ 2026년 5월 5일 가입',
      self: '급여 20% / 비급여 30%',
      point: '주계약(급여)과 비급여 특약을 나누고, 비급여 이용량에 따라 보험료를 할인·할증해요.',
      good: ['보험료가 가장 저렴한 축이에요', '비급여를 적게 쓰면 보험료가 내려가요'],
      bad: ['비급여 자기부담이 30%로 커요', '재가입 주기가 5년으로 짧아요'],
      tip: '2026년 5월 6일부터 5세대가 나와, 새로 가입할 때는 5세대와 비교해 보세요.'
    },
    {
      gen: 5, name: '5세대 (2026년 5월 6일~)', when: '2026년 5월 6일 이후 가입',
      self: '급여 입원 20% / 급여 통원은 건강보험 본인부담률 연동 / 비급여 중증 30% · 비중증 50%',
      point: '중증 질환 비급여는 두텁게, 가벼운 비급여는 1,000만원 한도·자기부담 50%로 줄였어요.',
      good: ['4세대보다 보험료가 약 30% 저렴해요', '중증 입원은 연간 자기부담 500만원 상한이 생겼어요', '임신·출산·발달장애 급여 의료비가 새로 보장돼요'],
      bad: ['도수치료·체외충격파·비급여 주사는 보장에서 빠져요', '비중증 비급여 한도가 1,000만원으로 줄었어요'],
      tip: '기존 1~4세대는 무심사로 전환할 수 있어요. 전환 후 6개월 안에 보험금을 받지 않았다면 되돌릴 수 있어요.'
    }
  ];

  function silbiGen(dateStr) {
    var s = String(dateStr || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    if (s < '2009-10-01') return 1;
    if (s < '2017-04-01') return 2;
    if (s < '2021-07-01') return 3;
    if (s <= '2026-05-05') return 4;
    return 5;
  }
  function silbiInfo(gen) {
    for (var i = 0; i < SILBI_GENS.length; i++) if (SILBI_GENS[i].gen === gen) return SILBI_GENS[i];
    return null;
  }

  /* ---------- 운전자보험 변천사 ---------- */
  var DRIVE_HISTORY = [
    { when: '2009.10', title: '담보 이름 정비', body: '형사합의금 → 교통사고처리지원금, 방어비용 → 변호사선임비용으로 이름이 바뀌었어요.', tag: '이름' },
    { when: '2009.11', title: '중상해 담보 신설', body: '부상 정도가 큰 사고를 따로 보장하는 중상해 교통사고처리지원금이 생겼어요.', tag: '중상해' },
    { when: '2011.06', title: '선지급 도입', body: '합의 전에 보험금을 먼저 받을 수 있는 선지급 제도가 시작됐어요.', tag: '선지급' },
    { when: '2017.04', title: '한도 3,000만 / 500만', body: '교통사고처리지원금 3,000만원, 변호사선임비 500만원이 기준이었어요.', tag: '한도' },
    { when: '2018.09', title: '대물벌금 담보 신설', body: '대인 벌금만 있던 것이 대물 벌금까지 넓어졌어요.', tag: '벌금' },
    { when: '2019.04', title: '7,000만 / 2,000만', body: '교통사고처리지원금 7,000만원, 변호사선임비 2,000만원으로 한도가 올라갔어요.', tag: '한도' },
    { when: '2020.04', title: '민식이법 · 1억 / 3,000만', body: '어린이보호구역 처벌이 세지며 교통사고처리지원금 1억원, 벌금 3,000만원이 자리 잡았어요.', tag: '민식이법' },
    { when: '2021.04', title: '6주 미만 · 벌금 선지급', body: '부상 6주 미만도 교통사고처리지원금이 나오고, 벌금도 먼저 지급되기 시작했어요.', tag: '6주 미만' },
    { when: '2021.08', title: '1.3억 / 약식기소 포함', body: '교통사고처리지원금 1억 3,000만원, 변호사선임비 3,000만원(약식기소 포함)으로 확대됐어요.', tag: '확대' },
    { when: '2021.12', title: '1.5억 / 경찰조사 포함', body: '변호사선임비 5,000만원에 경찰조사 단계까지 보장이 넓어졌어요.', tag: '경찰조사' },
    { when: '2022.04', title: '2억 · 도로교통법 개정', body: '교통사고처리지원금 2억원까지 오르고, 어린이보호구역·우회전 규정이 강화됐어요.', tag: '2억' },
    { when: '2022.10', title: '공탁금 50% 선지급', body: '공탁금의 절반을 먼저 지급하는 약관이 생기고, 변호사선임비 5,000만원이 이어졌어요.', tag: '공탁금' },
    { when: '2023~2024', title: '공탁금 직접지급 · 불송치', body: '공탁금 직접지급, 불기소·불송치 보장, 비탑승 중 사고 보장이 잇따라 추가됐어요.', tag: '직접지급' },
    { when: '2025~2026', title: '한도는 5,000만 / 3,000만 중심', body: '변호사선임비 5,000만원, 자동차사고벌금 3,000만원 수준이 일반적이에요. 1사고·심급별 한도와 자기부담금을 꼭 확인하세요.', tag: '지금' }
  ];

  var DRIVE_CHECKS = [
    { key: 'mid', text: '교통사고처리지원금에 중상해(6주 미만 포함) 한도가 따로 있는가' },
    { key: 'police', text: '변호사선임비용이 경찰조사 단계부터 나오는가' },
    { key: 'fine', text: '자동차사고벌금이 대인·대물 모두 3,000만원 수준인가' },
    { key: 'bail', text: '공탁금 직접지급(또는 선지급) 조건이 있는가' },
    { key: 'nontrip', text: '운전하지 않을 때(보행·탑승) 사고도 보장되는가' },
    { key: 'deduct', text: '특약마다 자기부담금이 얼마인지 확인했는가' }
  ];

  /* ---------- 빈 상태 / 정규화 ---------- */
  function emptyState() {
    return {
      v: 1,
      members: [newMember('본인', '본인')],
      active: '',
      settings: { geminiKey: '', aiModel: '' },
      tomb: {},
      updatedAt: 0
    };
  }
  function newMember(name, role) {
    var m = {
      id: MI.uid('m'),
      name: name || '가족',
      role: role || '가족',
      birth: '',
      sex: '',
      memo: '',
      pillars: {},
      policies: [],
      driveChecks: {},
      upd: Date.now()
    };
    return m;
  }
  function emptyPolicy() {
    return {
      id: MI.uid('p'),
      insurer: '',
      product: '',
      monthly: 0,
      startDate: '',
      policyNo: '',
      covers: {},
      etc: [],              /* 25개 기둥에 없는 담보(암수술비·이식수술비 등)를 그대로 담아 둔다 */
      notes: '',
      source: 'manual',
      raw: '',
      upd: Date.now()
    };
  }

  /* 기타 담보 한 줄 정리: {name, amount, unit, memo} */
  function normalizeEtc(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (it) {
      if (!it) return null;
      if (typeof it === 'string') return { name: it.slice(0, 60), amount: 0, unit: '', memo: '' };
      var name = String(it.name || it.담보 || '').trim().slice(0, 60);
      if (!name) return null;
      return {
        name: name,
        amount: Math.max(0, Math.round(Number(it.amount != null ? it.amount : it.금액) || 0)),
        unit: String(it.unit || '').slice(0, 12),
        memo: String(it.memo || '').slice(0, 60)
      };
    }).filter(Boolean);
  }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') { base.members[0] = newMember('본인', '본인'); base.active = base.members[0].id; return base; }
    var out = { v: 1, members: [], active: '', settings: Object.assign({ geminiKey: '', aiModel: '' }, s.settings || {}), tomb: s.tomb && typeof s.tomb === 'object' ? s.tomb : {}, updatedAt: Number(s.updatedAt) || 0 };
    (Array.isArray(s.members) ? s.members : []).forEach(function (m) {
      if (!m || !m.id) return;
      var nm = Object.assign(newMember(m.name, m.role), m);
      nm.pillars = m.pillars && typeof m.pillars === 'object' ? m.pillars : {};
      nm.policies = (Array.isArray(m.policies) ? m.policies : []).filter(function (p) { return p && p.id; }).map(function (p) {
        var np = Object.assign(emptyPolicy(), p);
        np.covers = p.covers && typeof p.covers === 'object' ? p.covers : {};
        np.etc = normalizeEtc(p.etc);
        np.monthly = Number(p.monthly) || 0;
        return np;
      });
      nm.driveChecks = m.driveChecks && typeof m.driveChecks === 'object' ? m.driveChecks : {};
      nm.upd = Number(m.upd) || 0;
      out.members.push(nm);
    });
    if (!out.members.length) out.members.push(newMember('본인', '본인'));
    out.active = out.members.some(function (m) { return m.id === s.active; }) ? s.active : out.members[0].id;
    return out;
  }

  /* ---------- 계산 ---------- */
  function activeMember(state) {
    var st = state || MI.Store.state;
    for (var i = 0; i < st.members.length; i++) if (st.members[i].id === st.active) return st.members[i];
    return st.members[0];
  }
  function memberById(state, id) {
    for (var i = 0; i < state.members.length; i++) if (state.members[i].id === id) return state.members[i];
    return null;
  }

  /* 증권에 담긴 담보를 모아 기둥별 금액을 다시 계산한다 */
  function recompute(m) {
    var sum = {}, count = {};
    m.policies.forEach(function (p) {
      Object.keys(p.covers || {}).forEach(function (k) {
        var amt = Number(p.covers[k] && p.covers[k].amount != null ? p.covers[k].amount : p.covers[k]) || 0;
        if (amt > 0) { sum[k] = (sum[k] || 0) + amt; count[k] = (count[k] || 0) + 1; }
      });
    });
    var all = {};
    PILLARS.forEach(function (p) { all[p.key] = p; });
    DRIVE_COVERS.forEach(function (p) { all[p.key] = p; });
    Object.keys(all).forEach(function (k) {
      var cur = m.pillars[k] || {};
      if (cur.manual) return;                       /* 손으로 정한 값은 그대로 둔다 */
      m.pillars[k] = { amount: sum[k] || 0, memo: cur.memo || '', manual: false, from: count[k] || 0 };
    });
    /* 운전자 묶음 요약 */
    var drive = 0, dn = 0;
    DRIVE_COVERS.forEach(function (c) {
      var a = Number((m.pillars[c.key] || {}).amount) || 0;
      drive += a; if (a > 0) dn++;
    });
    m.pillars.drive = { amount: drive, memo: (m.pillars.drive || {}).memo || '', summary: true, count: dn };
    return m;
  }

  function memberStats(m) {
    var premium = 0;
    m.policies.forEach(function (p) { premium += Number(p.monthly) || 0; });
    var ok = 0, low = 0, none = 0, dup = 0, total = 0;
    PILLARS.forEach(function (p) {
      var row = m.pillars[p.key] || {};
      var amt = Number(row.amount) || 0;
      if (p.key === 'silbi') { if (amt > 0) ok++; else none++; return; }
      if (p.key === 'drive') { if ((row.count || 0) >= 3) ok++; else if ((row.count || 0) > 0) low++; else none++; return; }
      total += amt;
      if (!amt) { none++; return; }
      if (p.rec && amt < p.rec) low++; else ok++;
      if ((row.from || 0) >= 2) dup++;
    });
    return { premium: premium, ok: ok, low: low, none: none, dup: dup, total: total, policies: m.policies.length, covered: ok + low };
  }

  function statusOf(m, p) {
    var row = m.pillars[p.key] || {};
    var amt = Number(row.amount) || 0;
    if (p.key === 'silbi') return amt > 0 ? { k: 'ok', label: '가입' } : { k: 'none', label: '미가입' };
    if (p.key === 'drive') {
      var n = row.count || 0;
      if (n >= 3) return { k: 'ok', label: '3개 모두' };
      if (n > 0) return { k: 'low', label: n + '/3 가입' };
      return { k: 'none', label: '미가입' };
    }
    if (!amt) return { k: 'none', label: '미가입' };
    if ((row.from || 0) >= 2) return { k: 'dup', label: '중복' };
    if (p.rec && amt < p.rec) return { k: 'low', label: '부족' };
    return { k: 'ok', label: '충분' };
  }

  /* 증권에서 실비 세대 찾기 */
  function silbiOf(m) {
    var out = [];
    m.policies.forEach(function (p) {
      var amt = Number((p.covers.silbi || {}).amount || 0);
      var txt = (p.product || '') + ' ' + (p.notes || '');
      if (amt > 0 || /실손|실비/.test(txt)) {
        var g = silbiGen(p.startDate);
        if (!g) {
          var mm = /(\d)\s*세대/.exec((p.product || '') + ' ' + (p.notes || ''));
          if (mm) g = Number(mm[1]);
        }
        out.push({ policy: p, gen: g, covered: amt > 0 || /실손|실비/.test(txt) });
      }
    });
    return out;
  }

  /* ---------- 가족 합산 ---------- */
  function familyStats(state) {
    var t = { premium: 0, policies: 0, ok: 0, low: 0, none: 0, dup: 0, total: 0, covered: 0 };
    state.members.forEach(function (m) {
      var s = memberStats(m);
      t.premium += s.premium; t.policies += s.policies;
      t.ok += s.ok; t.low += s.low; t.none += s.none; t.dup += s.dup; t.total += s.total;
      t.covered += s.covered;
    });
    return t;
  }

  /* ---------- 기기 간 합치기 ---------- */
  function mergeStates(a, b) {
    if (!a) return normalizeState(b);
    if (!b) return normalizeState(a);
    a = normalizeState(a); b = normalizeState(b);
    var tomb = Object.assign({}, a.tomb || {}, b.tomb || {});
    var byId = {};
    a.members.concat(b.members).forEach(function (m) {
      if (tomb[m.id]) return;
      var cur = byId[m.id];
      if (!cur) { byId[m.id] = m; return; }
      /* 더 최근에 고친 쪽을 기준으로 하고 증권은 합친다 */
      var base = (Number(m.upd) || 0) >= (Number(cur.upd) || 0) ? m : cur;
      var other = base === m ? cur : m;
      var merged = Object.assign({}, other, base);
      var pol = {};
      other.policies.concat(base.policies).forEach(function (p) {
        if (!p || !p.id || tomb[p.id]) return;
        var seen = pol[p.id];
        pol[p.id] = !seen || (Number(p.upd) || 0) >= (Number(seen.upd) || 0) ? p : seen;
      });
      merged.policies = Object.keys(pol).map(function (k) { return pol[k]; });
      var pil = Object.assign({}, other.pillars || {}, base.pillars || {});
      merged.pillars = pil;
      merged.upd = Math.max(Number(m.upd) || 0, Number(cur.upd) || 0);
      byId[m.id] = merged;
    });
    var members = Object.keys(byId).map(function (k) { return byId[k]; });
    if (!members.length) members = [newMember('본인', '본인')];
    members.forEach(recompute);
    return {
      v: 1, members: members,
      active: members.some(function (m) { return m.id === a.active; }) ? a.active : members[0].id,
      settings: a.settings, tomb: tomb,
      updatedAt: Math.max(Number(a.updatedAt) || 0, Number(b.updatedAt) || 0)
    };
  }

  /* ---------- 예시 자료 ---------- */
  function cover(amount, memo) { return { amount: amount, memo: memo || '' }; }

  function sampleState() {
    var me = newMember('박한성', '본인'); me.birth = '1977-04-13'; me.sex = '남'; me.upd = Date.now();
    var wife = newMember('배우자', '배우자'); wife.birth = '1979-08-22'; wife.sex = '여'; wife.upd = Date.now();
    var d1 = newMember('박은서', '딸'); d1.birth = '2005-10-07'; d1.sex = '여'; d1.upd = Date.now();
    var s1 = newMember('박준하', '아들'); s1.birth = '2016-03-16'; s1.sex = '남'; s1.upd = Date.now();

    me.policies = [
      { id: MI.uid('p'), insurer: 'DB손해보험', product: '무배당 프로미라이프 참좋은 종합보험', monthly: 68000, startDate: '2019-08-20', policyNo: '2019-0820-6612', source: 'sample', notes: '', upd: Date.now(), covers: {
        cancer: cover(30000000), sim_cancer: cover(10000000), brain: cover(20000000), stroke: cover(20000000), hemorrhage: cover(20000000),
        heart: cover(20000000), ami: cover(30000000), surg_disease: cover(3000000), surg_injury: cover(3000000), surg_1to5: cover(5000000),
        hosp_disease: cover(30000), hosp_injury: cover(30000), disability: cover(50000000), death_disease: cover(50000000), death_injury: cover(100000000),
        liability: cover(100000000)
      } },
      { id: MI.uid('p'), insurer: '삼성화재', product: '무배당 삼성화재 다이렉트 착한실손의료비보험', monthly: 12800, startDate: '2023-05-10', policyNo: '2023-0510-1188', source: 'sample', notes: '4세대 · 급여 20% / 비급여 30%', upd: Date.now(), covers: {
        silbi: cover(50000000)
      } },
      { id: MI.uid('p'), insurer: '메리츠화재', product: '무배당 메리츠 운전자보험', monthly: 9900, startDate: '2022-03-02', policyNo: '2022-0302-7741', source: 'sample', notes: '', upd: Date.now(), covers: {
        drive_agreement: cover(150000000), drive_lawyer: cover(50000000), drive_fine: cover(30000000)
      } }
    ];

    wife.policies = [
      { id: MI.uid('p'), insurer: '한화생명', product: '무배당 한화생명 종합보장보험', monthly: 52000, startDate: '2015-06-01', policyNo: '2015-0601-2244', source: 'sample', notes: '', upd: Date.now(), covers: {
        cancer: cover(20000000), sim_cancer: cover(5000000), brain: cover(10000000), stroke: cover(10000000), hemorrhage: cover(10000000),
        heart: cover(10000000), surg_disease: cover(2000000), surg_injury: cover(2000000), hosp_disease: cover(20000), hosp_injury: cover(20000),
        disability: cover(30000000), disability_i: cover(30000000), death_disease: cover(30000000), death_injury: cover(50000000)
      } },
      { id: MI.uid('p'), insurer: '현대해상', product: '무배당 현대해상 하이콜 실손의료비보험', monthly: 18400, startDate: '2018-11-15', policyNo: '2018-1115-9032', source: 'sample', notes: '3세대 · 급여 20% / 비급여 20%', upd: Date.now(), covers: { silbi: cover(50000000) } }
    ];

    d1.policies = [
      { id: MI.uid('p'), insurer: '교보생명', product: '무배당 교보생명 실손의료비보험', monthly: 21000, startDate: '2008-12-01', policyNo: '2008-1201-3388', source: 'sample', notes: '1세대 · 자기부담 거의 없음', upd: Date.now(), covers: { silbi: cover(50000000) } },
      { id: MI.uid('p'), insurer: '삼성생명', product: '무배당 삼성생명 어린이 종합보험', monthly: 32000, startDate: '2006-09-05', policyNo: '2006-0905-1002', source: 'sample', notes: '', upd: Date.now(), covers: {
        cancer: cover(10000000), sim_cancer: cover(5000000), surg_disease: cover(1000000), surg_injury: cover(1000000),
        hosp_injury: cover(10000), death_injury: cover(30000000), fracture: cover(300000), fracture5: cover(1000000), burn: cover(500000)
      } }
    ];

    s1.policies = [
      { id: MI.uid('p'), insurer: 'KB손해보험', product: '무배당 KB 어린이 실손의료비보험', monthly: 8900, startDate: '2016-04-01', policyNo: '2016-0401-5510', source: 'sample', notes: '2세대 · 급여 20% / 비급여 20%', upd: Date.now(), covers: { silbi: cover(50000000) } },
      { id: MI.uid('p'), insurer: '현대해상', product: '무배당 굿앤굿 어린이 종합보험', monthly: 28000, startDate: '2016-04-01', policyNo: '2016-0401-8821', source: 'sample', notes: '', upd: Date.now(), covers: {
        cancer: cover(10000000), sim_cancer: cover(5000000), surg_disease: cover(1000000), surg_injury: cover(1000000),
        hosp_disease: cover(10000), hosp_injury: cover(10000), fracture: cover(300000), burn: cover(300000), liability: cover(50000000)
      } }
    ];

    [me, wife, d1, s1].forEach(recompute);
    return { v: 1, members: [me, wife, d1, s1], active: me.id, settings: { geminiKey: '', aiModel: '' }, tomb: {}, updatedAt: Date.now() };
  }

  Object.assign(MI, {
    GROUPS: GROUPS, PILLARS: PILLARS, PILLAR_MAP: PILLAR_MAP, DRIVE_COVERS: DRIVE_COVERS,
    SILBI_GENS: SILBI_GENS, silbiGen: silbiGen, silbiInfo: silbiInfo,
    DRIVE_HISTORY: DRIVE_HISTORY, DRIVE_CHECKS: DRIVE_CHECKS,
    Data: {
      emptyState: emptyState, normalizeState: normalizeState, newMember: newMember, emptyPolicy: emptyPolicy, normalizeEtc: normalizeEtc,
      activeMember: activeMember, memberById: memberById, recompute: recompute, memberStats: memberStats,
      familyStats: familyStats, statusOf: statusOf, silbiOf: silbiOf, mergeStates: mergeStates, sampleState: sampleState
    }
  });
})(window);
