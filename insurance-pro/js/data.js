/* ============================================================
   설계사 보험 워크스페이스 — data.js
   · 25개 보장 기둥 / 보험사 목록 / 청구서류 / 심평원 분류 기준 / 상태 정규화
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP;

  /* ---------- 보장 묶음 ---------- */
  var GROUPS = {
    cancer:  { name: '암',        color: '#e2504a', soft: '#ffecea', icon: '🎗️' },
    brain:   { name: '뇌혈관',    color: '#6d54d6', soft: '#f0ecff', icon: '🧠' },
    heart:   { name: '심장',      color: '#cf3f8e', soft: '#ffe9f5', icon: '❤️' },
    surgery: { name: '수술',      color: '#0f8d8c', soft: '#e2f8f7', icon: '🔪' },
    admit:   { name: '입원·간병', color: '#2a72d4', soft: '#e8f1fe', icon: '🏥' },
    injury:  { name: '상해',      color: '#d4901c', soft: '#fff5e2', icon: '🩹' },
    loss:    { name: '장해·사망', color: '#5b6a80', soft: '#eef1f6', icon: '🕊️' },
    liab:    { name: '배상책임',  color: '#12864f', soft: '#e8f7ed', icon: '⚖️' },
    silbi:   { name: '실손',      color: '#0a6273', soft: '#e3f4f7', icon: '💊' },
    drive:   { name: '운전자',    color: '#9a5b12', soft: '#fdf0e3', icon: '🚗' }
  };

  /* ---------- 25개 기둥 (권장 보장액은 일반적인 설계 기준) ---------- */
  var PILLARS = [
    { key: 'cancer',        name: '일반암 진단비',        short: '암',        group: 'cancer',  rec: 30000000, unit: '진단비' },
    { key: 'sim_cancer',    name: '유사암 진단비',        short: '유사암',    group: 'cancer',  rec: 10000000, unit: '진단비' },
    { key: 'high_cancer',   name: '고액암 진단비',        short: '고액암',    group: 'cancer',  rec: 30000000, unit: '진단비' },
    { key: 'brain',         name: '뇌혈관질환 진단비',    short: '뇌혈관',    group: 'brain',   rec: 20000000, unit: '진단비' },
    { key: 'stroke',        name: '뇌졸중 진단비',        short: '뇌졸중',    group: 'brain',   rec: 20000000, unit: '진단비' },
    { key: 'hemorrhage',    name: '뇌출혈 진단비',        short: '뇌출혈',    group: 'brain',   rec: 20000000, unit: '진단비' },
    { key: 'heart',         name: '허혈성심장질환 진단비',short: '허혈성',    group: 'heart',   rec: 20000000, unit: '진단비' },
    { key: 'ami',           name: '급성심근경색 진단비',  short: '심근경색',  group: 'heart',   rec: 30000000, unit: '진단비' },
    { key: 'surg_disease',  name: '질병 수술비',          short: '질병수술',  group: 'surgery', rec: 2000000,  unit: '수술 1회당' },
    { key: 'surg_injury',   name: '상해 수술비',          short: '상해수술',  group: 'surgery', rec: 2000000,  unit: '수술 1회당' },
    { key: 'surg_1to5',     name: '1~5종 수술비',         short: '1~5종',     group: 'surgery', rec: 3000000,  unit: '수술 1회당' },
    { key: 'surg_ntype',    name: 'N대 수술비',           short: 'N대',       group: 'surgery', rec: 10000000, unit: '수술 1회당' },
    { key: 'hosp_disease',  name: '질병 입원일당',        short: '질병입원',  group: 'admit',   rec: 30000,    unit: '1일당' },
    { key: 'hosp_injury',   name: '상해 입원일당',        short: '상해입원',  group: 'admit',   rec: 30000,    unit: '1일당' },
    { key: 'care',          name: '간병비·간호간병',      short: '간병',      group: 'admit',   rec: 100000,   unit: '1일당' },
    { key: 'fracture',      name: '골절 진단비',          short: '골절',      group: 'injury',  rec: 500000,   unit: '진단비' },
    { key: 'fracture5',     name: '5대골절 진단비',       short: '5대골절',   group: 'injury',  rec: 3000000,  unit: '진단비' },
    { key: 'burn',          name: '화상 진단비',          short: '화상',      group: 'injury',  rec: 1000000,  unit: '진단비' },
    { key: 'disability',    name: '질병 후유장해(3~100%)',short: '질병장해',  group: 'loss',    rec: 50000000, unit: '최대 지급액' },
    { key: 'disability_i',  name: '상해 후유장해(3~100%)',short: '상해장해',  group: 'loss',    rec: 50000000, unit: '최대 지급액' },
    { key: 'death_disease', name: '질병 사망',            short: '질병사망',  group: 'loss',    rec: 50000000, unit: '사망보험금' },
    { key: 'death_injury',  name: '상해 사망',            short: '상해사망',  group: 'loss',    rec: 100000000,unit: '사망보험금' },
    { key: 'liability',     name: '가족일상생활배상책임', short: '배상책임',  group: 'liab',    rec: 100000000,unit: '보상 한도' },
    { key: 'silbi',         name: '실손의료비(실비)',     short: '실비',      group: 'silbi',   rec: 0,        unit: '자기부담률로 확인' },
    { key: 'drive',         name: '운전자 비용담보',      short: '운전자',    group: 'drive',   rec: 0,        unit: '3개 담보 묶음', summary: true }
  ];

  /* 운전자보험 3대 담보 — 증권에 있으면 함께 계산한다 */
  var DRIVE_COVERS = [
    { key: 'drive_agreement', name: '교통사고처리지원금', rec: 100000000, unit: '1사고당' },
    { key: 'drive_lawyer',    name: '변호사선임비용',     rec: 50000000,  unit: '1사고당' },
    { key: 'drive_fine',      name: '자동차사고벌금',     rec: 30000000,  unit: '대인/대물' }
  ];

  var PILLAR_MAP = {};
  PILLARS.forEach(function (p) { PILLAR_MAP[p.key] = p; });
  DRIVE_COVERS.forEach(function (p) { PILLAR_MAP[p.key] = p; });

  /* ---------- 보험사 (청구서 양식) ---------- */
  var INSURERS = [
    { id: 'samsung_fire', name: '삼성화재',      kind: '손해보험', tone: '#1428a0' },
    { id: 'hyundai',      name: '현대해상',      kind: '손해보험', tone: '#00a0e2' },
    { id: 'db',           name: 'DB손해보험',    kind: '손해보험', tone: '#00954e' },
    { id: 'kb',           name: 'KB손해보험',    kind: '손해보험', tone: '#f7b500' },
    { id: 'meritz',       name: '메리츠화재',    kind: '손해보험', tone: '#e60013' },
    { id: 'hanwha_fire',  name: '한화손해보험',  kind: '손해보험', tone: '#f37321' },
    { id: 'samsung_life', name: '삼성생명',      kind: '생명보험', tone: '#074f9c' },
    { id: 'hanwha_life',  name: '한화생명',      kind: '생명보험', tone: '#f37321' },
    { id: 'kyobo',        name: '교보생명',      kind: '생명보험', tone: '#1c6b3c' },
    { id: 'shinhan',      name: '신한라이프',    kind: '생명보험', tone: '#0046ff' },
    { id: 'post',         name: '우체국보험',    kind: '공제',     tone: '#e8541e' }
  ];
  var INSURER_MAP = {};
  INSURERS.forEach(function (x) { INSURER_MAP[x.id] = x; });

  /* ---------- 청구 종류별 필요 서류 ---------- */
  var CLAIM_TYPES = [
    { key: 'silbi',    name: '실손의료비',   docs: ['진료비 계산서·영수증', '진료비 세부내역서', '처방전 또는 약제비 영수증', '진단명이 적힌 서류(진료확인서 등)'] },
    { key: 'diagnosis',name: '진단비',       docs: ['진단서(질병분류코드 기재)', '진료기록지', '검사 결과지'] },
    { key: 'surgery',  name: '수술비',       docs: ['수술확인서', '진단서', '진료기록지', '수술기록지'] },
    { key: 'admit',    name: '입원일당',     docs: ['입퇴원확인서', '진단서', '진료비 영수증'] },
    { key: 'disability', name: '후유장해',   docs: ['후유장해진단서', '진료기록지', '영상자료(필요 시)'] },
    { key: 'death',    name: '사망보험금',   docs: ['사망진단서 또는 사체검안서', '기본증명서', '가족관계증명서', '청구인 신분증 사본'] }
  ];

  /* ---------- 심평원 분류 기준 ---------- */
  var HIRA = {
    /* 10대 질병(일반심사 5번 문항) */
    TEN: ['암', '백혈병', '고혈압', '협심증', '심근경색', '심장판막증', '간경화', '뇌졸중', '뇌출혈', '뇌경색', '당뇨', '에이즈', 'HIV'],
    /* 중대질병 키워드 — 고객 안내용으로 따로 표시 */
    CRITICAL: ['암', '악성신생물', '백혈병', '림프종', '뇌혈관', '뇌경색', '뇌출혈', '지주막하', '심근경색', '협심증', '심부전', '심장판막',
               '간경화', '간암', '신부전', '투석', '중증', '희귀', '난치', '장기이식', '이식', '마비', '편마비', '사지마비'],
    ADMIT: ['입원', '입원치료', '퇴원', '재원', '입원일수'],
    SURGERY: ['수술', '수술비', '절제', '절개', '복강경', '내시경적', '골절정복', '도수정복', '인공관절', '스텐트', '우회로', '이식'],
    RECHECK: ['재검사', '추가검사', '재검', '추적검사', '추적관찰', '정밀검사', '조직검사', '생검', '재촬영', '재내시경', '재조직'],
    MED: ['처방', '투약', '약품', '조제', '복약', '일수', '일분', '처방일수'],
    OUT: ['외래', '통원', '진찰', '진료', '검사']
  };

  /* ---------- 상태 ---------- */
  function emptyDesigner() {
    return { name: '', org: '', license: '', phone: '', email: '', addr: '', memo: '' };
  }
  function emptyState() {
    return { v: 1, designer: emptyDesigner(), customers: [], active: '', tomb: {}, updatedAt: 0 };
  }
  function newCustomer(name) {
    return {
      id: IP.uid('c'),
      name: name || '새 고객',
      birth: '', sex: '', phone: '', address: '', job: '', memo: '',
      policies: [], pillars: {},
      hira: { raw: '', source: '', records: [], answers: {}, at: 0 },
      claim: emptyClaim(),
      consent: emptyConsent(),
      upd: Date.now()
    };
  }
  function emptyClaim() {
    return {
      type: 'silbi', cause: '질병', accidentAt: '', hospital: '', hospitalType: '의원',
      dx: '', from: '', to: '', days: 1, amount: 0, paid: 0,
      insuredName: '', insuredBirth: '', beneficiary: '', relation: '',
      bank: '', account: '', holder: '', memo: '', insurers: [], signature: '',
      upd: Date.now()
    };
  }
  function emptyConsent() {
    return { purpose: '보험금 청구', hospital: '', scope: ['진료기록부', '검사기록지', '영상자료'], delegateName: '', delegateRel: '보험설계사', date: '', upd: Date.now() };
  }
  function emptyPolicy() {
    return { id: IP.uid('p'), insurer: '', product: '', policyNo: '', startDate: '', monthly: 0, covers: {}, notes: '', upd: Date.now() };
  }

  function normalizeState(s) {
    var out = emptyState();
    if (!s || typeof s !== 'object') return out;
    out.designer = Object.assign(emptyDesigner(), s.designer || {});
    out.tomb = s.tomb && typeof s.tomb === 'object' ? s.tomb : {};
    out.updatedAt = Number(s.updatedAt) || 0;
    (Array.isArray(s.customers) ? s.customers : []).forEach(function (c) {
      if (!c || !c.id) return;
      var n = Object.assign(newCustomer(c.name), c);
      n.pillars = c.pillars && typeof c.pillars === 'object' ? c.pillars : {};
      n.policies = (Array.isArray(c.policies) ? c.policies : []).filter(function (p) { return p && p.id; }).map(function (p) {
        var np = Object.assign(emptyPolicy(), p);
        np.covers = p.covers && typeof p.covers === 'object' ? p.covers : {};
        np.monthly = Number(p.monthly) || 0;
        return np;
      });
      n.hira = Object.assign({ raw: '', source: '', records: [], answers: {}, at: 0 }, c.hira || {});
      if (!Array.isArray(n.hira.records)) n.hira.records = [];
      n.claim = Object.assign(emptyClaim(), c.claim || {});
      if (!Array.isArray(n.claim.insurers)) n.claim.insurers = [];
      n.consent = Object.assign(emptyConsent(), c.consent || {});
      if (!Array.isArray(n.consent.scope)) n.consent.scope = ['진료기록부'];
      n.upd = Number(c.upd) || 0;
      out.customers.push(n);
    });
    out.active = out.customers.some(function (c) { return c.id === s.active; }) ? s.active : (out.customers[0] ? out.customers[0].id : '');
    return out;
  }

  /* ---------- 고객 계산 ---------- */
  function activeCustomer(state) {
    var st = state || IP.Store.state;
    for (var i = 0; i < st.customers.length; i++) if (st.customers[i].id === st.active) return st.customers[i];
    return st.customers[0] || null;
  }
  function customerById(state, id) {
    for (var i = 0; i < state.customers.length; i++) if (state.customers[i].id === id) return state.customers[i];
    return null;
  }
  function recomputePillars(c) {
    var sum = {}, count = {};
    c.policies.forEach(function (p) {
      Object.keys(p.covers || {}).forEach(function (k) {
        var val = p.covers[k];
        var amt = Number(val && val.amount != null ? val.amount : val) || 0;
        if (amt > 0) { sum[k] = (sum[k] || 0) + amt; count[k] = (count[k] || 0) + 1; }
      });
    });
    var all = {};
    PILLARS.forEach(function (p) { all[p.key] = p; });
    DRIVE_COVERS.forEach(function (p) { all[p.key] = p; });
    Object.keys(all).forEach(function (k) {
      var cur = c.pillars[k] || {};
      if (cur.manual) return;
      c.pillars[k] = { amount: sum[k] || 0, memo: cur.memo || '', manual: false, from: count[k] || 0 };
    });
    var drive = 0, dn = 0;
    DRIVE_COVERS.forEach(function (x) {
      var a = Number((c.pillars[x.key] || {}).amount) || 0;
      drive += a; if (a > 0) dn++;
    });
    c.pillars.drive = { amount: drive, memo: (c.pillars.drive || {}).memo || '', summary: true, count: dn };
    return c;
  }
  function premiumOf(c) {
    var sum = 0;
    c.policies.forEach(function (p) { sum += Number(p.monthly) || 0; });
    return sum;
  }
  function pillarStats(c) {
    var ok = 0, low = 0, none = 0, dup = 0, total = 0;
    PILLARS.forEach(function (p) {
      var row = c.pillars[p.key] || {};
      var amt = Number(row.amount) || 0;
      if (p.key === 'silbi') { if (amt > 0) ok++; else none++; return; }
      if (p.key === 'drive') { var n = row.count || 0; if (n >= 3) ok++; else if (n > 0) low++; else none++; return; }
      total += amt;
      if (!amt) { none++; return; }
      if (p.rec && amt < p.rec) low++; else ok++;
      if ((row.from || 0) >= 2) dup++;
    });
    return { ok: ok, low: low, none: none, dup: dup, total: total, premium: premiumOf(c), policies: c.policies.length };
  }
  function statusOf(c, p) {
    var row = c.pillars[p.key] || {};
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
    return { k: 'ok', label: '충족' };
  }

  /* 실손 세대 판별 */
  function silbiGen(dateStr) {
    var s = String(dateStr || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    if (s < '2009-10-01') return 1;
    if (s < '2017-04-01') return 2;
    if (s < '2021-07-01') return 3;
    if (s <= '2026-05-05') return 4;
    return 5;
  }

  /* 보험나이·상령일 */
  function insuranceAge(birth, on) {
    var b = IP.ymdToDate(birth);
    if (!b) return null;
    var at = on ? (typeof on === 'string' ? IP.ymdToDate(on) : on) : new Date();
    if (isNaN(at.getTime())) at = new Date();
    var age = at.getFullYear() - b.getFullYear();
    var hadBirthday = (at.getMonth() > b.getMonth()) || (at.getMonth() === b.getMonth() && at.getDate() >= b.getDate());
    if (!hadBirthday) age -= 1;
    /* 직전 생일 */
    var lastBday = new Date(at.getFullYear(), b.getMonth(), b.getDate());
    if (lastBday.getTime() > at.getTime()) lastBday = new Date(at.getFullYear() - 1, b.getMonth(), b.getDate());
    var nextBday = new Date(lastBday.getFullYear() + 1, b.getMonth(), b.getDate());
    var sangryeong = IP.addMonths(lastBday, 6);
    var nextSang = IP.addMonths(nextBday, 6);
    var added = at.getTime() >= sangryeong.getTime() ? 1 : 0;
    return {
      man: age,
      ins: age + added,
      lastBday: lastBday,
      sangryeong: sangryeong,
      nextSang: nextSang,
      daysToSang: IP.daysBetween(at, nextSang),
      added: added
    };
  }

  IP.Data = {
    GROUPS: GROUPS, PILLARS: PILLARS, PILLAR_MAP: PILLAR_MAP, DRIVE_COVERS: DRIVE_COVERS,
    INSURERS: INSURERS, INSURER_MAP: INSURER_MAP, CLAIM_TYPES: CLAIM_TYPES, HIRA: HIRA,
    emptyDesigner: emptyDesigner, emptyState: emptyState, emptyCustomer: newCustomer,
    emptyPolicy: emptyPolicy, emptyClaim: emptyClaim, emptyConsent: emptyConsent,
    normalizeState: normalizeState, activeCustomer: activeCustomer, customerById: customerById,
    recomputePillars: recomputePillars, pillarStats: pillarStats, statusOf: statusOf,
    premiumOf: premiumOf, silbiGen: silbiGen, insuranceAge: insuranceAge
  };
})(window);
