/* 경덕농수산 인사·근태·급여 — 📄 AI 계약서
   ─────────────────────────────────────────────────────────────
   · 글로싸인 스타일: 왼쪽 실시간 계약서(클릭 편집) · 오른쪽 AI 도우미
   · 유료 API 없이 동작하는 내장 AI 엔진(자연어 수정·조항 점검) + 선택적 무료 Gemini 키
   · 계약서는 hr-payroll 기존 암호화 자료(kind:'contract')에 함께 저장·시트 동기화
   · 전자서명은 서명 그림만 암호화 blob 으로 따로 보관(본문 크기 유지)
   · A4 인쇄·PDF는 기존 #print-area / exportdoc.js 를 그대로 쓴다
*/
(function () {
  'use strict';

  var API = null;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return API ? API.esc(s) : String(s == null ? '' : s); }
  function toast(t, bad) { if (API) API.toast(t, bad); }

  var MIN_WAGE = 10320, MIN_MONTH = 2156880, MONTH_HOURS = 209;
  var LS_CUR = 'kdhr.ct.cur.v1', LS_TPL = 'kdhr.ct.tpl.v1';

  var curId = '';
  var chat = {};        /* 계약서별 대화 (화면에서만 보관) */
  var undoStack = {};   /* 계약서별 되돌리기 */
  var hl = { id: '', idx: [] };
  var sigCache = {};    /* 서명 그림 캐시 key → dataURL */
  var bound = false;

  /* ══════════ 작은 도구 ══════════ */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function today() { return API.today(); }
  function num(v) { return API.num(v); }
  function won(n) { return API.won(n); }
  function fmtDot(iso) { return String(iso || '').replace(/-/g, '.'); }
  function fmtKo(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    return p.length === 3 ? p[0] + '년 ' + (+p[1]) + '월 ' + (+p[2]) + '일' : iso;
  }
  function addMonths(iso, n) {
    var p = String(iso).split('-');
    var d = new Date(+p[0], +p[1] - 1 + n, +p[2]);
    if (d.getDate() !== +p[2]) d.setDate(0);
    return ymd(d);
  }
  function addYears(iso, n) { return addMonths(iso, n * 12); }
  function nowHM() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function nl(s) { return esc(String(s == null ? '' : s)).replace(/\n/g, '<br>'); }
  function uid(p) { return API.uid(p || 'ct'); }

  /* ══════════ 표준 서식 6종 ══════════ */
  var TPL = [
    { id: 'labor', name: '표준 근로계약서', ic: '👔' },
    { id: 'annual', name: '연봉계약서', ic: '💰' },
    { id: 'nda', name: '비밀유지서약서 (NDA)', ic: '🔐' },
    { id: 'supply', name: '물품공급·납품 거래계약서', ic: '🚚' },
    { id: 'parttime', name: '단시간·아르바이트 근로계약서', ic: '⏱' },
    { id: 'mou', name: '합의서·확약서', ic: '🤝' }
  ];
  var TPL_BY = {};
  TPL.forEach(function (t) { TPL_BY[t.id] = t; });

  function tplDef(id) {
    switch (id) {
      case 'annual': return {
        title: '연봉계약서',
        sub: '적용기간 {{계약시작}} ~ {{계약종료}}',
        labels: { gab: '갑(사용자)', eul: '을(근로자)' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 다음과 같이 연봉계약을 체결하고 성실히 이행할 것을 약정한다.',
        clauses: [
          { title: '적용기간', text: '이 계약의 적용기간은 {{계약시작}}부터 {{계약종료}}까지로 한다.' },
          { title: '연봉액', text: '을의 연봉은 금 {{연봉}}원으로 하며, 이를 12개월로 나누어 매월 기본급 {{기본급}}원, 식대 {{식대}}원, 자가운전보조금 {{자가운전보조금}}원으로 지급한다.' },
          { title: '지급일 및 지급방법', text: '임금은 매월 {{지급일}}일에 을 명의의 예금계좌로 지급한다. 중도 입사·퇴사 시에는 재직일수에 따라 일할 계산한다.' },
          { title: '연봉의 조정', text: '연봉은 매년 인사평가 결과와 회사 경영 상황을 반영하여 갑과 을이 협의하여 조정할 수 있다.' },
          { title: '성과급', text: '회사 목표 달성 시 별도 성과급을 지급할 수 있으며, 그 지급 기준과 시기는 갑이 정한다.' },
          { title: '근로조건', text: '근로시간·휴게·휴일·연차유급휴가 등 이 계약에 정하지 않은 근로조건은 근로기준법과 취업규칙에 따른다.' },
          { title: '비밀유지', text: '을은 재직 중은 물론 퇴직 후에도 업무상 알게 된 갑의 거래처 정보·가격·원가 등 영업비밀을 제3자에게 누설하거나 부당하게 사용하지 않는다.' },
          { title: '기타', text: '이 계약서에 정하지 않은 사항은 근로기준법 및 관계 법령에 따른다.' }
        ],
        outro: '위 계약을 증명하기 위하여 이 계약서 2부를 작성하고 갑과 을이 각각 서명·날인한 후 각 1부씩 보관한다.'
      };
      case 'nda': return {
        title: '비밀유지서약서',
        sub: 'NON-DISCLOSURE AGREEMENT',
        labels: { gab: '갑(정보 제공자)', eul: '을(수령자)' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 갑이 을에게 제공하는 비밀정보의 보호에 관하여 다음과 같이 합의한다.',
        clauses: [
          { title: '목적', text: '이 서약서는 갑이 을에게 업무상 제공하는 비밀정보를 을이 안전하게 보호하고 목적 외로 사용하지 않도록 하는 데 그 목적이 있다.' },
          { title: '비밀정보의 정의', text: '"비밀정보"란 갑이 서면·전자적 방법·구두 등 어떤 형태로든 을에게 제공한 거래처 정보, 상품 단가·원가, 발주·납품 내역, 영업계획, 제조·가공 방법, 그 밖에 비밀로 표시되었거나 성질상 비밀인 일체의 정보를 말한다.' },
          { title: '비밀유지 의무', text: '을은 비밀정보를 제3자에게 누설·공개하거나, 갑의 사전 서면 동의 없이 복제·배포·전송하지 않는다.' },
          { title: '사용 제한', text: '을은 비밀정보를 이 계약의 목적 범위 안에서만 사용하며, 그 밖의 목적으로 사용하지 않는다.' },
          { title: '예외', text: '다음 각 호의 정보는 비밀정보로 보지 않는다. ① 공개된 정보 ② 을이 갑으로부터 제공받기 전에 이미 정당하게 보유한 정보 ③ 법령 또는 법원의 명령에 따라 공개해야 하는 정보(사전에 갑에게 통지한 경우에 한함)' },
          { title: '반환 및 파기', text: '을은 갑의 요청이 있거나 이 계약이 종료되면 비밀정보와 그 사본을 지체 없이 반환하거나 파기하고, 그 결과를 갑에게 서면으로 통지한다.' },
          { title: '비밀유지 기간', text: '을의 비밀유지 의무는 이 서약서 체결일부터 퇴직 후 2년까지 존속한다. 다만 영업비밀에 해당하는 정보에는 기간의 제한을 두지 않는다.' },
          { title: '손해배상', text: '을이 이 서약서를 위반하여 갑에게 손해를 입힌 경우, 을은 그 손해를 배상할 책임이 있다.' },
          { title: '기타', text: '이 서약서에 정하지 않은 사항은 관계 법령과 신의성실의 원칙에 따른다.' }
        ],
        outro: '위와 같이 비밀유지를 서약하며 이 서약서 2부를 작성하여 갑과 을이 각각 1부씩 보관한다.'
      };
      case 'supply': return {
        title: '물품공급·납품 거래계약서',
        sub: '거래기간 {{계약시작}} ~ {{계약종료}}',
        labels: { gab: '갑(발주자)', eul: '을(공급자)' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 물품의 공급·납품 거래에 관하여 다음과 같이 계약을 체결한다.',
        clauses: [
          { title: '목적', text: '이 계약은 갑이 을에게 발주하는 상품(수산물·건어물·농수산물 및 가공품)의 공급·납품에 관한 기본 조건을 정함을 목적으로 한다.' },
          { title: '품목 및 단가', text: '품목·규격·단가는 갑이 을에게 발송하는 발주서와 별도 단가표에 따른다. 단가가 변경되는 경우 을은 사전에 서면으로 갑의 승인을 받는다.' },
          { title: '발주 및 납품', text: '갑은 발주서(문자·카카오톡·전자문서 포함)로 발주하고, 을은 발주서에 적힌 납기일과 납품장소에 맞추어 납품한다. 납기일을 지키지 못할 경우 을은 즉시 갑에게 알린다.' },
          { title: '검수', text: '갑은 납품받은 물품을 검수하여 수량·중량·상태·원산지 표시를 확인하며, 검수 결과 불량·수량 부족이 있는 경우 을에게 반품 또는 보충을 요청할 수 있다.' },
          { title: '대금 지급', text: '대금은 매월 말 마감 후 다음 달 {{지급일}}일에 정산하여 을 명의의 예금계좌로 지급한다. 세금계산서는 거래 사실과 일치하게 발행한다.' },
          { title: '반품 및 교환', text: '다음 각 호의 경우 갑은 반품 또는 교환을 요청할 수 있고, 그 비용은 을이 부담한다. ① 표시된 원산지·유통기한과 다른 경우 ② 변질·파손 등 품질에 문제가 있는 경우 ③ 발주 수량·규격과 다른 경우' },
          { title: '품질과 표시', text: '을은 식품위생법 등 관계 법령에 따라 원산지·유통기한·보관방법을 정확히 표시하고, 안전한 상태로 납품한다.' },
          { title: '손해배상', text: '당사자 일방이 이 계약을 위반하여 상대방에게 손해를 입힌 경우 그 손해를 배상한다. 다만 천재지변 등 불가항력으로 인한 경우는 예외로 한다.' },
          { title: '계약기간 및 갱신', text: '이 계약의 기간은 {{계약시작}}부터 {{계약종료}}까지로 하며, 기간 만료 1개월 전까지 통지가 없으면 같은 조건으로 1년씩 갱신된다.' },
          { title: '해지', text: '당사자 일방이 계약을 위반하거나 신용 상태가 현저히 악화되어 계약을 계속하기 어려운 사정이 있으면 상대방에게 서면으로 통지하고 이 계약을 해지할 수 있다.' },
          { title: '비밀유지', text: '양 당사자는 거래 과정에서 알게 된 상대방의 단가·거래처·영업정보를 제3자에게 누설하지 않는다.' },
          { title: '분쟁의 해결', text: '이 계약과 관련한 분쟁은 상호 협의하여 해결하고, 협의가 되지 않으면 갑의 소재지를 관할하는 법원을 제1심 법원으로 한다.' }
        ],
        outro: '위 계약을 증명하기 위하여 이 계약서 2부를 작성하고 갑과 을이 각각 서명·날인한 후 각 1부씩 보관한다.'
      };
      case 'parttime': return {
        title: '단시간 근로계약서',
        sub: '계약기간 {{계약시작}} ~ {{계약종료}}',
        labels: { gab: '갑(사용자)', eul: '을(근로자)' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 다음과 같이 단시간 근로계약을 체결한다.',
        clauses: [
          { title: '계약기간', text: '이 계약의 기간은 {{계약시작}}부터 {{계약종료}}까지로 한다.' },
          { title: '근무 장소', text: '{{근무장소}}' },
          { title: '업무의 내용', text: '{{업무내용}}' },
          { title: '근로일 및 근로시간', text: '1주 근무일은 {{근무요일}}이며, 1주 소정근로시간은 {{주시간}}시간으로 한다. 1일 근로시간은 {{근무시간}}이다.' },
          { title: '임금', text: '시급은 {{시급}}원으로 하며, 월 예상 임금은 {{월예상}}원이다. 임금은 매월 {{지급일}}일에 지급한다.' },
          { title: '휴게시간', text: '1일 근로시간이 4시간인 경우 30분 이상, 8시간인 경우 1시간 이상의 휴게시간을 근로시간 도중에 준다. 휴게시간은 {{휴게시간}}으로 한다.' },
          { title: '주휴 및 연차', text: '1주 소정근로일을 개근한 경우 주휴수당을 지급하며, 연차유급휴가는 근로기준법 제60조에 따라 부여한다.' },
          { title: '사회보험', text: '근로시간 등 법정 요건에 해당하는 경우 국민연금·건강보험·고용보험·산업재해보상보험에 가입한다.' },
          { title: '기타', text: '이 계약서에 정하지 않은 사항은 근로기준법 및 관계 법령에 따른다.' }
        ],
        outro: '위 계약을 증명하기 위하여 계약서 2부를 작성하고 갑과 을이 각각 서명한 후 1부씩 보관한다.'
      };
      case 'mou': return {
        title: '합의서',
        sub: '상호 합의에 따른 확약',
        labels: { gab: '갑', eul: '을' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 아래 사항에 대하여 다음과 같이 합의한다.',
        clauses: [
          { title: '합의 내용', text: '갑과 을은 그동안 논의한 사항에 대하여 상호 이해하고 아래와 같이 합의한다.\n1. \n2. \n3. ' },
          { title: '이행', text: '갑과 을은 이 합의서에 적힌 내용을 성실히 이행하며, 이행에 필요한 사항은 상호 협의하여 정한다.' },
          { title: '효력', text: '이 합의서는 갑과 을이 서명한 날부터 효력이 발생하며, 합의 내용의 변경은 양 당사자의 서면 동의로만 할 수 있다.' },
          { title: '기타', text: '이 합의서에 정하지 않은 사항은 관계 법령과 상관례에 따른다.' }
        ],
        outro: '위 합의를 증명하기 위하여 이 합의서 2부를 작성하고 갑과 을이 각각 서명한 후 1부씩 보관한다.'
      };
      default: return {
        title: '근로계약서',
        sub: '표준 근로계약서 · 기간의 정함이 없음',
        labels: { gab: '갑(사용자)', eul: '을(근로자)' },
        intro: '{{회사명}}(이하 "갑"이라 한다)과 {{성명}}(이하 "을"이라 한다)은 다음과 같이 근로계약을 체결하고 이를 성실히 이행할 것을 약정한다.',
        clauses: [
          { title: '목적', text: '이 계약은 갑이 을을 근로자로 고용하고 을이 이에 응함에 있어 필요한 근로조건을 정함을 목적으로 한다.' },
          { title: '근무 장소', text: '{{근무장소}}' },
          { title: '업무의 내용', text: '{{업무내용}}' },
          { title: '근로일 및 근로일별 근로시간', text: '1주 근무일은 {{근무요일}}이며, 근로시간은 {{근무시간}}이다. 휴게시간은 {{휴게시간}}으로 한다.' },
          { title: '임금', text: '을의 임금은 월 {{기본급}}원으로 하며, 식대 {{식대}}원과 자가운전보조금 {{자가운전보조금}}원은 매월 함께 지급한다. 임금은 매월 {{지급일}}일에 을 명의의 예금계좌로 지급한다. 연장·야간·휴일근로에 대한 수당은 근로기준법이 정한 바에 따라 별도로 지급한다.' },
          { title: '연차유급휴가', text: '을의 연차유급휴가는 근로기준법 제60조에 따라 부여하며, 사용 시기는 갑과 을이 협의하여 정한다.' },
          { title: '휴일', text: '주휴일은 매주 일요일로 하며, 근로자의 날 등 법정 공휴일은 근로기준법이 정한 바에 따른다.' },
          { title: '사회보험', text: '갑은 을을 국민연금·건강보험·고용보험·산업재해보상보험에 가입하고 법정 부담분을 부담한다.' },
          { title: '비밀유지', text: '을은 재직 중은 물론 퇴직 후에도 업무상 알게 된 갑의 거래처 정보·가격·원가 등 영업비밀을 제3자에게 누설하거나 부당하게 사용하지 않는다.' },
          { title: '계약의 해지', text: '갑과 을은 상대방이 계약을 위반하거나 근로관계를 계속하기 어려운 사정이 있을 때 서면으로 30일 전에 통지하고 이 계약을 해지할 수 있다. 해지의 사유와 절차는 근로기준법에 따른다.' },
          { title: '기타', text: '이 계약서에 정하지 않은 사항은 근로기준법, 취업규칙 및 관계 법령에 따른다.' }
        ],
        outro: '위 계약을 증명하기 위하여 이 계약서 2부를 작성하고 갑과 을이 각각 서명·날인한 후 각 1부씩 보관한다.'
      };
    }
  }

  /* ══════════ 자료 접근 ══════════ */
  function store() { return API ? API.getStore() : null; }
  function allC() {
    var s = store(); if (!s) return [];
    return s.list().filter(function (i) { return i && i.kind === 'contract'; });
  }
  function cById(id) { return allC().filter(function (c) { return c.id === id; })[0] || null; }
  function cur() { return cById(curId); }
  function isAdmin() { return !!(API && API.canViewAll()); }
  function myEmps() { return (API && API.myEmps()) || []; }
  function mineOK(c) {
    if (isAdmin()) return true;
    var nm = API.whoMe ? API.whoMe() : '';
    return myEmps().some(function (e) {
      return (c.empId && e.id === c.empId) || (e.name && (e.name === c.eulName || e.name === c.empName));
    }) || (!!nm && nm === c.eulName);
  }
  function visible() {
    return allC().filter(mineOK).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  }
  function statusOf(c) {
    var g = c.signs && c.signs.gab, e = c.signs && c.signs.eul;
    return (g && e) ? '서명완료' : '작성중';
  }

  function empOf(c) { return (c && c.empId) ? API.empById(c.empId) : null; }

  /* ══════════ 값 채우기 ══════════ */
  function tplTimes(emp) {
    if (!emp) return { in: '09:00', out: '18:00', breakMin: 60 };
    var t = API.tplOf ? API.tplOf(emp) : null;
    return t || { in: '09:00', out: '18:00', breakMin: 60 };
  }
  function hm2min(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function min2hm(m) { m = Math.max(0, Math.round(m)); return pad2(Math.floor(m / 60) % 24) + ':' + pad2(m % 60); }
  function breakText(inHM, outHM, breakMin) {
    var a = hm2min(inHM), b = hm2min(outHM);
    if (!breakMin) return '없음(근로시간 도중 별도 부여)';
    var st = (a != null ? a : 540) + 240;
    return min2hm(st) + '~' + min2hm(st + breakMin) + ' (' + (Math.round(breakMin / 6) / 10) + '시간)';
  }

  function fillOf(c) {
    var e = empOf(c);
    var co = (API.setting() && API.setting().company) || {};
    var base = e ? num(e.basePay) : 0, meal = e ? num(e.mealPay) : 0, car = e ? num(e.carPay) : 0;
    var tt = tplTimes(e);
    var hourly = Math.round(base / MONTH_HOURS / 10) * 10;
    var weekHours = 20;
    var f = {
      회사명: co.name || '(주)경덕농수산',
      대표: co.ceo || '고경덕',
      사업자번호: co.bizno || '________',
      회사주소: co.addr || '전남 순천시 해룡면',
      회사전화: co.tel || '',
      성명: e ? e.name : '',
      사번: e ? (e.no || '') : '',
      부서: e ? (e.dept || '') : '',
      직급: e ? (e.rank || '') : '',
      입사일: e && e.hire ? fmtDot(e.hire) : '',
      기본급: won(base), 식대: won(meal), 자가운전보조금: won(car),
      연봉: won((base + meal + car) * 12),
      시급: won(hourly), 월예상: won(Math.round(hourly * weekHours * 4.345)),
      주시간: String(weekHours),
      근무시간: tt.in + '~' + tt.out,
      근무요일: '월요일부터 금요일까지',
      휴게시간: breakText(tt.in, tt.out, tt.breakMin),
      근무장소: co.addr || '전남 순천시 해룡면 (경덕농수산 사업장)',
      업무내용: (e && /물류|출고|배송|영업/.test(String(e.dept || '')))
        ? '거래처 발주 확인, 상품 검수 및 출고·배송 관리'
        : '회사의 사업과 관련된 제반 업무',
      수습기간: '',
      계약시작: fmtDot(today()),
      계약종료: fmtDot(addYears(today(), 1)),
      지급일: String(((API.setting() || {}).pay || {}).payDay || 5),
      작성일: fmtKo(today())
    };
    var ov = c && c.fill ? c.fill : {};
    Object.keys(ov).forEach(function (k) {
      if (ov[k] !== '' && ov[k] != null) f[k] = ov[k];
    });
    return f;
  }

  function resolve(txt, f) {
    return String(txt == null ? '' : txt).replace(/\{\{\s*([^}]+?)\s*\}\}/g, function (m, k) {
      var v = f[k];
      return (v === undefined || v === null || v === '') ? '________' : String(v);
    });
  }
  function detok(val, c) {
    var f = fillOf(c);
    var out = String(val == null ? '' : val);
    Object.keys(f).map(function (k) { return { k: k, v: String(f[k] == null ? '' : f[k]) }; })
      .filter(function (p) { return p.v.length >= 2; })
      .sort(function (a, b) { return b.v.length - a.v.length; })
      .forEach(function (p) { out = out.split(p.v).join('{{' + p.k + '}}'); });
    return out;
  }
  function setF(c, key, val) {
    var before = fillOf(c)[key];
    c.fill = c.fill || {};
    c.fill[key] = val;
    var after = fillOf(c)[key];
    if (String(before) !== String(after) && String(before).length >= 2) replaceText(c, String(before), String(after));
    return { before: before, after: after };
  }
  function replaceText(c, a, b) {
    if (!a || a === b) return;
    function rep(s) { return String(s == null ? '' : s).split(a).join(b); }
    c.intro = rep(c.intro); c.outro = rep(c.outro);
    (c.clauses || []).forEach(function (x) { x.title = rep(x.title); x.text = rep(x.text); });
  }

  /* ══════════ 계약서 만들기 ══════════ */
  function makeFromTpl(tplId, empId) {
    var d = tplDef(tplId);
    var e = empId ? API.empById(empId) : null;
    return {
      id: uid('ct'), kind: 'contract',
      tplId: tplId, title: d.title, sub: d.sub || '',
      labels: d.labels || { gab: '갑', eul: '을' },
      intro: d.intro, outro: d.outro || '',
      clauses: JSON.parse(JSON.stringify(d.clauses)),
      empId: empId || '', empName: e ? e.name : '', eulName: e ? e.name : '',
      fill: {}, signs: {}, dateText: '{{작성일}}',
      source: 'template', createdAt: Date.now(), updatedAt: Date.now()
    };
  }

  function newContract(tplId, empId) {
    if (!isAdmin()) { toast('조회 전용입니다 · 새 계약서는 관리자만 만들 수 있습니다', true); return null; }
    var c = makeFromTpl(tplId || $('#ct-tpl').value || 'labor', empId == null ? ($('#ct-emp').value || '') : empId);
    save(c, 'new');
    openC(c.id);
    chat[c.id] = [];
    pushChat('sys', TPL_BY[c.tplId] ? TPL_BY[c.tplId].name : '계약서');
    pushChat('ai', '계약서를 만들었습니다. 오른쪽 위에서 직원을 고르면 성명·사번·급여가 자동으로 채워집니다.\n예) "수습기간 3개월 추가해줘", "연봉 4000만원으로 변경", "근무시간 09:00~18:00"');
    toast('계약서를 만들었습니다');
    return c;
  }

  function openC(id) {
    var want = id ? cById(id) : null;
    if (want && !mineOK(want)) {
      toast('본인 계약서만 볼 수 있습니다', true);
      return;
    }
    curId = id || '';
    try { localStorage.setItem(LS_CUR, curId); } catch (e) { }
    if (!chat[curId]) chat[curId] = [];
    var c = cur();
    if (c && curId) ensureSigs(c).then(function () { renderDoc(); });
    render();
  }

  function save(c, why) {
    if (!c) return;
    if (!isAdmin()) { toast('조회 전용입니다 · 수정은 관리자만 할 수 있습니다', true); return; }
    delete c._hl;
    c.updatedAt = Date.now();
    var s = store(); if (s) s.put(c);
    var el = $('#ct-savenote');
    if (el) {
      el.textContent = '✔ 저장됨 · ' + nowHM() + (why === 'new' ? ' (새 계약서)' : '');
      clearTimeout(save._t);
      save._t = setTimeout(function () { if (el) el.textContent = ''; }, 4000);
    }
    renderList(); renderCheck(); renderMeta();
  }

  /* ══════════ 문서 HTML ══════════ */
  function partyHtml(c, f, x) {
    var lb = c.labels || { gab: '갑', eul: '을' };
    var eulLine = [f.성명 || '________', f.사번 ? '사번 ' + f.사번 : '', f.부서 || '', f.직급 || '']
      .filter(Boolean).join(' · ');
    return '<div class="row2"><span class="rl">' + esc(lb.gab) + '</span><span class="rv">' + esc(f.회사명) +
      (f.대표 ? ' (대표 ' + esc(f.대표) + ')' : '') + '</span></div>' +
      '<div class="row2"><span class="rl">' + esc(lb.eul) + '</span><span class="rv">' + esc(eulLine) + '</span></div>';
  }

  function sigImg(c, who) {
    var s = c.signs && c.signs[who];
    if (!s) return '';
    var src = (s.key && sigCache[s.key]) || s.data || '';
    return src ? '<img src="' + esc(src) + '" alt="' + (who === 'gab' ? '갑' : '을') + ' 서명">' : '';
  }
  function signBox(c, who, f, x) {
    var s = (c.signs || {})[who];
    var lb = (c.labels || { gab: '갑', eul: '을' })[who];
    var nm = who === 'gab' ? (f.대표 || f.회사명) : (f.성명 || '');
    var img = sigImg(c, who);
    return '<div class="ct-sgbox">' +
      '<div class="who">' + esc(lb) + '</div>' +
      '<div class="nm">' + (who === 'gab' ? esc(f.회사명) : '') + (who === 'gab' ? '<br><span>' + esc(f.대표 ? '대표 ' + f.대표 : '') + '</span>' : '<u>' + esc(nm || '________') + '</u>') + '</div>' +
      '<div class="ct-sig">' + (img ? img : (x ? '<span class="blank">(서명)</span>' : '<span class="blank" data-sign="' + who + '">서명 칸</span>')) + '</div>' +
      (s && s.at ? '<div class="done" style="font-size:7.6pt;color:#0a5a48">서명일 ' + esc(fmtDot(ymd(new Date(s.at)))) + '</div>' : '') +
      '</div>';
  }

  function clauseHtml(c, x, f, i) {
    var y = c.clauses[i];
    var on = (!x && hl.id === c.id && hl.idx.indexOf(i) >= 0) ? ' hl' : '';
    var cl = x ? '' : ' ct-ed';
    var ed = x ? '' : ' data-ed="tx"';
    var eh = x ? '' : ' data-ed="ct"';
    return '<li class="ct-c' + on + '" data-ci="' + i + '">' +
      '<div class="ct-chd"><span class="ct-no">제' + (i + 1) + '조</span>' +
      (y.title ? '<span class="ct-ct' + cl + '"' + eh + '>' + esc(y.title) + '</span>' : '') + '</div>' +
      '<div class="ct-tx' + cl + '"' + ed + '>' + nl(resolve(y.text || '', f)) + '</div>' +
      '</li>';
  }

  function docHtml(c, forExport) {
    var x = !!forExport;
    var f = fillOf(c);
    var h = '<div class="pdoc ct-doc' + (x ? ' ct-export' : '') + '">';
    h += '<div class="ct-head">' +
      '<div class="ct-ttl' + (x ? '' : ' ct-ed') + '"' + (x ? '' : ' data-ed="title"') + '>' + esc(c.title || '계약서') + '</div>' +
      (c.sub ? '<div class="ct-sub">' + esc(resolve(c.sub, f)) + '</div>' : '') +
      '</div>';
    h += '<div class="ct-ppl">' + partyHtml(c, f, x) + '</div>';
    if (c.intro) h += '<p class="ct-intro' + (x ? '' : ' ct-ed') + '"' + (x ? '' : ' data-ed="intro"') + '>' + nl(resolve(c.intro, f)) + '</p>';
    h += '<ol class="ct-cl">';
    (c.clauses || []).forEach(function (_, i) { h += clauseHtml(c, x, f, i); });
    h += '</ol>';
    if (c.outro) h += '<p class="ct-outro' + (x ? '' : ' ct-ed') + '"' + (x ? '' : ' data-ed="outro"') + ' style="text-indent:1em">' + nl(resolve(c.outro, f)) + '</p>';
    h += '<div class="ct-dt">' + esc(resolve(c.dateText || '{{작성일}}', f)) + '</div>';
    h += '<div class="ct-sg">' + signBox(c, 'gab', f, x) + signBox(c, 'eul', f, x) + '</div>';
    h += '</div>';
    return h;
  }

  function plainDoc(c) {
    var f = fillOf(c);
    var lines = [c.title || '계약서'];
    lines.push(c.labels ? (c.labels.gab + ': ' + f.회사명 + ' / ' + c.labels.eul + ': ' + f.성명) : '');
    if (c.intro) lines.push(resolve(c.intro, f));
    (c.clauses || []).forEach(function (x, i) {
      lines.push('제' + (i + 1) + '조' + (x.title ? '(' + x.title + ')' : '') + ' ' + resolve(x.text || '', f));
    });
    if (c.outro) lines.push(resolve(c.outro, f));
    return lines.filter(Boolean).join('\n');
  }

  /* ══════════ 그리기 ══════════ */
  function render() {
    if (!API || !$('#view-contracts')) return;
    if (!curId || !cById(curId) || !mineOK(cById(curId))) {
      var v = visible();
      curId = v.length ? v[0].id : '';
      try { if (curId) localStorage.setItem(LS_CUR, curId); } catch (e) { }
      if (!chat[curId]) chat[curId] = [];
      if (curId) ensureSigs(cById(curId));
    }
    paintAdmin();
    renderTplSelect(); renderEmpSelect();
    if ($('#view-contracts').hidden) { renderList(); return; }
    renderList(); renderDoc(); renderChat(); renderChips(); renderCheck(); renderMeta();
  }

  function paintAdmin() {
    var a = isAdmin();
    ['#ct-new', '#ct-tpl-apply', '#ct-fill', '#ct-file', '#ct-paste-btn', '#ct-sign-gab'].forEach(function (s) {
      var el = $(s); if (el) el.hidden = !a;
    });
    var ff = $('#ct-tpl'); if (ff) ff.disabled = !a;
    var ef = $('#ct-emp'); if (ef) ef.disabled = !a;
    var ai = $('.ct-ai'); if (ai) ai.hidden = !a;
    var hint = $('#ct-edit-hint');
    if (hint) hint.textContent = a ? '본문을 눌러 바로 편집' : '조회 전용 · 서명·인쇄만 가능';
    var note = $('#ct-emp-note');
    if (note) note.textContent = a
      ? '직원을 고르면 성명·사번·부서·급여가 지금 열린 계약서에 바로 들어갑니다. 다른 직원 계약서는 [＋ 새 계약서]로 만드세요.'
      : '내 계약서만 보입니다. 서명과 인쇄는 그대로 쓸 수 있습니다.';
    var pk = $('#ct-pick-mode'); if (pk) pk.textContent = a ? '' : '조회 전용';
    $$('.ct-ed').forEach(function (el) { el.setAttribute('contenteditable', a ? 'true' : 'false'); });
  }

  function renderTplSelect() {
    var sel = $('#ct-tpl'); if (!sel) return;
    var keep = sel.value || (function () { try { return localStorage.getItem(LS_TPL); } catch (e) { return ''; } })() || 'labor';
    sel.innerHTML = TPL.map(function (t) {
      return '<option value="' + t.id + '">' + esc(t.ic + ' ' + t.name) + '</option>';
    }).join('');
    sel.value = TPL_BY[keep] ? keep : 'labor';
  }

  function renderEmpSelect() {
    var sel = $('#ct-emp'); if (!sel) return;
    var list = isAdmin() ? API.emps().slice().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); }) : myEmps();
    var c = cur();
    var v = c ? (c.empId || '') : sel.value || '';
    sel.innerHTML = '<option value="">— 직원 선택 (직접 입력) —</option>' + list.map(function (e) {
      return '<option value="' + esc(e.id) + '">' + esc((e.name || '?') + (e.no ? ' · ' + e.no : '') + (e.dept ? ' · ' + e.dept : '') + (e.status && e.status !== '재직' ? ' (' + e.status + ')' : '')) + '</option>';
    }).join('');
    if (v && list.some(function (e) { return e.id === v; })) sel.value = v; else sel.value = '';
  }

  function renderMeta() {
    var c = cur(); var el = $('#ct-meta'); if (!el) return;
    if (!c) { el.innerHTML = '표준 서식 6종으로 새 계약서를 만들거나, 기존 양식을 불러와 AI로 다듬을 수 있습니다.'; return; }
    var n = (c.clauses || []).length;
    var sg = [c.signs && c.signs.gab ? '갑 서명' : '', c.signs && c.signs.eul ? '을 서명' : ''].filter(Boolean).join(' · ');
    el.innerHTML = '<b>' + esc(c.title) + '</b> · ' + n + '개 조항 · ' + (statusOf(c) === '서명완료' ? '✅ 서명완료' : '✏️ 작성중') +
      (c.empName ? ' · ' + esc(c.empName) : '') + (sg ? ' (' + esc(sg) + ')' : '') +
      ' <span class="mini">저장 ' + esc(nowHM()) + ' 자동</span>';
  }

  function renderList() {
    var box = $('#ct-list'); if (!box) return;
    var list = visible();
    $('#ct-listcnt').textContent = String(list.length);
    $('#ct-listsub').textContent = isAdmin() ? '전체 ' + list.length + '건' : '내 계약서 ' + list.length + '건';
    box.innerHTML = list.map(function (c) {
      var ic = (TPL_BY[c.tplId] || { ic: '📄' }).ic;
      var st = statusOf(c);
      return '<div class="ct-row' + (c.id === curId ? ' on' : '') + '" data-open="' + esc(c.id) + '">' +
        '<div class="ic">' + ic + '</div>' +
        '<div class="tx"><b>' + esc(c.title || '계약서') + (c.empName ? ' · ' + esc(c.empName) : '') + '</b>' +
        '<span>' + esc((c.updatedAt ? new Date(c.updatedAt) : new Date()).toLocaleDateString('ko-KR')) + ' · ' + (c.clauses || []).length + '개 조항 · ' + st +
        (c.source === 'import' ? ' · 불러온 양식' : '') + '</span></div>' +
        '<span class="badge ' + (st === '서명완료' ? '' : 'gray') + '">' + st + '</span>' +
        (isAdmin() ? '<button class="x" type="button" data-del="' + esc(c.id) + '" aria-label="삭제">✕</button>' : '') +
        '</div>';
    }).join('');
    $('#ct-list-empty').hidden = list.length > 0;
    renderUndo();
  }

  function renderDoc() {
    var p = $('#ct-paper'); if (!p) return;
    /* 본문을 고치는 중이면 다시 그리지 않는다 — 커서·입력이 날아가지 않게 */
    var ae = document.activeElement;
    if (ae && ae !== document.body && ae.isContentEditable && p.contains(ae)) { renderMeta(); return; }
    var c = cur();
    if (!c) {
      p.innerHTML = '<div class="ct-none"><b>아직 열린 계약서가 없습니다</b>' +
        (isAdmin()
          ? '＋ 새 계약서를 누르면 표준 서식으로 바로 시작합니다.<br>서식은 근로·연봉·NDA·납품거래·아르바이트·합의서 6종입니다.'
          : '관리자가 만든 내 계약서가 아직 없습니다.<br>계약서가 오면 이곳에서 확인하고 서명할 수 있습니다.') +
        '</div>';
      renderMeta(); return;
    }
    if (!mineOK(c)) { p.innerHTML = '<div class="ct-none"><b>열람 권한이 없습니다</b>본인 계약서만 볼 수 있습니다.</div>'; return; }
    p.innerHTML = docHtml(c, false);
    paintAdmin();
    renderMeta();
    /* 서명 칸 누르면 서명 패드 */
    $$('[data-sign]', p).forEach(function (el) {
      el.addEventListener('click', function () { openSign(el.getAttribute('data-sign')); });
    });
    renderUndo();
  }

  function renderUndo() {
    var b = $('#ct-undo'); if (!b) return;
    var st = undoStack[curId] || [];
    b.hidden = !(st.length && isAdmin());
    b.textContent = '↩ 되돌리기' + (st.length > 1 ? ' (' + st.length + ')' : '');
  }

  /* ══════════ 직접 편집 ══════════ */
  var editSnap = null;
  function onEditFocus(e) {
    var el = e.target.closest ? e.target.closest('.ct-ed') : null;
    if (!el) { editSnap = null; return; }
    if (!isAdmin()) { el.blur(); return; }
    editSnap = { el: el, text: el.innerText };
    if (!editSnap) return;
    if (!(undoStack[curId] || []).length) pushUndo(cur());
  }
  function onEditBlur(e) {
    var el = e.target.closest ? e.target.closest('.ct-ed') : null;
    if (!el || !editSnap || editSnap.el !== el) { editSnap = null; return; }
    var before = String(editSnap.text || '').replace(/\u00a0/g, ' ').trim();
    var after = String(el.innerText || '').replace(/\u00a0/g, ' ').trim();
    editSnap = null;
    if (before === after) return;
    var c = cur(); if (!c) return;
    var kind = el.getAttribute('data-ed');
    if (kind === 'title') c.title = after || c.title;
    else if (kind === 'intro') c.intro = detok(after, c);
    else if (kind === 'outro') c.outro = detok(after, c);
    else {
      var li = el.closest('[data-ci]'); if (!li) return;
      var i = +li.getAttribute('data-ci');
      if (!c.clauses[i]) return;
      if (kind === 'ct') c.clauses[i].title = detok(after, c);
      else if (after) c.clauses[i].text = detok(after, c);
    }
    save(c, 'edit');
    renderMeta(); renderList(); renderCheck();
    pushChat('sys', '본문을 직접 고쳤습니다');
    renderChat();
  }

  function pushUndo(c) {
    if (!c) return;
    var snap = JSON.stringify({ title: c.title, sub: c.sub, intro: c.intro, outro: c.outro, clauses: c.clauses, fill: c.fill, dateText: c.dateText, labels: c.labels });
    var st = undoStack[c.id] || (undoStack[c.id] = []);
    if (st[st.length - 1] === snap) return;
    st.push(snap);
    if (st.length > 25) st.shift();
    renderUndo();
  }
  function doUndo() {
    var c = cur(); var st = undoStack[curId] || [];
    if (!c || !st.length) return;
    var snap = st.pop();
    try {
      var o = JSON.parse(snap);
      c.title = o.title; c.sub = o.sub; c.intro = o.intro; c.outro = o.outro;
      c.clauses = o.clauses; c.fill = o.fill || {}; c.dateText = o.dateText; c.labels = o.labels || c.labels;
      c.updatedAt = Date.now();
      var s = store(); if (s) s.put(c);
      toast('한 단계 되돌렸습니다');
      pushChat('sys', '↩ 직전 내용으로 되돌렸습니다');
    } catch (e) { toast('되돌리지 못했습니다', true); }
    renderDoc(); renderChat(); renderCheck(); renderList();
  }

  function allClausesText(c) {
    return ((c.clauses || []).map(function (x) { return (x.title || '') + ' ' + (x.text || ''); }).join('\n'));
  }
  function findClause(c, re) {
    for (var i = 0; i < (c.clauses || []).length; i++) {
      if (re.test((c.clauses[i].title || '') + ' ' + (c.clauses[i].text || ''))) return i;
    }
    return -1;
  }
  function addClause(c, title, text, at) {
    var i = (at == null) ? c.clauses.length : Math.max(0, Math.min(c.clauses.length, at));
    c.clauses.splice(i, 0, { title: title || '', text: text || '' });
    return i;
  }
  function delClause(c, i) {
    if (i < 0 || i >= c.clauses.length) return null;
    var x = c.clauses.splice(i, 1)[0];
    return x;
  }

  /* ══════════ AI — 공통 ══════════ */
  function pushChat(who, text) {
    if (!curId) curId = 'tmp';
    (chat[curId] = chat[curId] || []).push({ who: who, text: String(text == null ? '' : text) });
    if (chat[curId].length > 80) chat[curId].shift();
    renderChat();
  }
  function dropThink() {
    var log = chat[curId] || [];
    for (var i = log.length - 1; i >= 0; i--) if (log[i].who === 'think') { log.splice(i, 1); break; }
    renderChat();
  }
  function renderChat() {
    var box = $('#ct-chat'); if (!box) return;
    var log = chat[curId] || [];
    if (!log.length) {
      box.innerHTML = '<div class="ct-msg sys">AI 도우미에게 말로 시키면 계약서가 바로 바뀝니다.<br>예) "수습기간 3개월 추가해줘", "제3조 삭제해줘"</div>';
      return;
    }
    box.innerHTML = log.map(function (m) {
      return '<div class="ct-msg ' + m.who + '">' + esc(m.text) + '</div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }
  function renderChips() {
    var box = $('#ct-chips'); if (!box) return;
    var c = cur();
    var chips = c && c.tplId === 'parttime'
      ? ['시급 11,000원으로', '주 20시간으로', '계약기간 6개월', '휴게시간 1시간으로', '비밀유지 조항 추가']
      : ['수습기간 3개월 추가해줘', '연봉 4000만원으로 변경', '기본급 280만원 식대 20만원으로 수정', '근무시간 09:00~18:00', '계약기간 1년으로', '비밀유지 조항 추가', '최저임금 점검해줘', '위험한 조항 알려줘'];
    box.innerHTML = chips.map(function (t) { return '<button type="button" data-chip="' + esc(t) + '">' + esc(t) + '</button>'; }).join('');
  }

  function aiKey() {
    var s = API.setting() || {};
    return String((s.ai && s.ai.geminiKey) || '').replace(/\s+/g, '');
  }
  function setAiMode() {
    var el = $('#ct-ai-mode'); if (!el) return;
    el.textContent = aiKey() ? 'Gemini 연결됨' : '내장 AI (무료)';
    var n = $('#ct-ai-note');
    if (n) n.textContent = aiKey()
      ? 'Gemini가 문장을 다듬고, 연결이 안 되면 내장 AI로 자동 전환합니다.'
      : '말로 시키면 조항이 바뀌고, 바뀐 곳이 잠깐 표시됩니다. 키 없이도 동작합니다.';
  }

  function ask(text) {
    var c = cur();
    if (!c) { toast('먼저 계약서를 만들어 주세요', true); return; }
    if (!isAdmin()) { toast('조회 전용입니다 · 수정은 관리자만 할 수 있습니다', true); return; }
    text = String(text || '').trim();
    if (!text) return;
    pushChat('me', text);
    var key = aiKey();
    if (key) {
      pushChat('think', 'Gemini에게 물어보는 중…');
      geminiAsk(c, text).then(function (o) {
        dropThink();
        applyGemini(c, o, text);
      }).catch(function (err) {
        dropThink();
        pushChat('sys', 'Gemini 연결 실패 — 내장 AI로 처리했습니다' + (err && err.message ? ' (' + err.message + ')' : ''));
        localAsk(c, text);
      });
    } else {
      localAsk(c, text);
    }
  }

  function applyGemini(c, o, text) {
    if (o && o.answer && !(o.clauses && o.clauses.length)) {
      pushChat('ai', String(o.answer));
      return;
    }
    if (!o || !o.clauses || !o.clauses.length) { localAsk(c, text); return; }
    pushUndo(c);
    var old = (c.clauses || []).map(function (x) { return (x.title || '') + '|' + (x.text || ''); });
    var ch = [];
    c.clauses = o.clauses.map(function (x, i) {
      var t = String(x.title || '').trim(), tx = String(x.text || '').trim();
      if (old[i] !== t + '|' + tx) ch.push(i);
      return { title: t, text: tx };
    });
    if (o.title && String(o.title).trim()) c.title = String(o.title).trim();
    if (typeof o.intro === 'string' && o.intro.trim()) c.intro = o.intro.trim();
    if (typeof o.outro === 'string' && o.outro.trim()) c.outro = o.outro.trim();
    if (o.fill && typeof o.fill === 'object') {
      Object.keys(o.fill).forEach(function (k) { c.fill = c.fill || {}; c.fill[k] = o.fill[k]; });
    }
    save(c, 'ai');
    flash(c.id, ch);
    pushChat('ai', (o.summary ? String(o.summary) + '\n\n' : '') + (ch.length ? '바뀐 조항 ' + ch.map(function (i) { return '제' + (i + 1) + '조'; }).join(', ') + '을(를) 표시했습니다.' : '내용을 반영했습니다.'));
    renderDoc(); renderCheck(); renderChips();
  }

  function flash(id, idx) {
    hl = { id: id, idx: idx || [] };
    if (!idx || !idx.length) return;
    setTimeout(function () {
      if (hl.id !== id) return;
      var ae = document.activeElement;
      if (ae && ae.isContentEditable && ae.closest && ae.closest('#ct-paper')) return;
      hl = { id: '', idx: [] };
      if (curId === id) renderDoc();
    }, 2600);
  }

  function geminiAsk(c, text) {
    var key = aiKey();
    var doc = plainDoc(c);
    var prompt =
      '너는 대한민국 노무·계약 문서를 다루는 실무 도우미다. 아래 [계약서]를 [사용자 지시]에 따라 고친다.\n' +
      '규칙:\n' +
      '1) 조항 번호는 넣지 말고 조항 제목(title)과 본문(text)만 나눈다.\n' +
      '2) {{성명}}, {{기본급}} 처럼 중괄호 두 개로 된 자리표시자는 절대 바꾸지 말고 그대로 둔다.\n' +
      '3) 대한민국 근로기준법·상법 등에 어긋나는 내용은 법에 맞게 바로잡는다. 확인이 필요한 내용은 summary 에 적는다.\n' +
      '4) 서식·말투는 그대로 유지하고, 없는 내용을 지어내지 않는다.\n' +
      '5) 지시가 "수정"이 아니라 "질문"이면 clauses 를 비우고 answer 에 답한다.\n' +
      '6) 답은 아래 JSON 하나만. 코드블록 없이 JSON 만.\n' +
      '{"title":"계약서 제목","intro":"머리말","outro":"맺음말","clauses":[{"title":"조항 제목","text":"조항 본문"}],"summary":"무엇을 바꿨는지 한두 줄","answer":""}\n\n' +
      '[계약서]\n' + doc + '\n\n[사용자 지시]\n' + text;
    var body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.15, maxOutputTokens: 4096, responseMimeType: 'application/json' }
    };
    var models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
    function go(i, last) {
      if (i >= models.length) return Promise.reject(last || new Error('모델 응답 없음'));
      var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent';
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body)
      }).then(function (r) {
        return r.text().then(function (t) {
          if (!r.ok) {
            var msg = '';
            try { var j = JSON.parse(t); msg = (j.error && j.error.message) || ''; } catch (e) { }
            if (r.status === 429) throw new Error('무료 사용량을 다 썼습니다(429)');
            if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error(msg || 'API 키를 확인해 주세요');
            return go(i + 1, new Error(msg || ('요청 실패 ' + r.status)));
          }
          var j;
          try { j = JSON.parse(t); } catch (e) { throw new Error('응답을 읽지 못했습니다'); }
          var parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
          var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
          if (!out) throw new Error('응답이 비어 있습니다');
          var o = null;
          try { o = JSON.parse(out); } catch (e) { var m = out.match(/\{[\s\S]*\}/); if (m) { try { o = JSON.parse(m[0]); } catch (e2) { } } }
          if (!o) throw new Error('응답 형식이 다릅니다');
          return o;
        });
      }, function (e) { return go(i + 1, new Error('AI 서버에 연결하지 못했습니다')); });
    }
    return go(0, null);
  }

  /* ══════════ AI — 내장 엔진 ══════════ */
  function amountOf(str, unit) {
    var n = parseFloat(String(str || '').replace(/,/g, ''));
    if (!isFinite(n)) return 0;
    if (unit === '억') return Math.round(n * 100000000);
    if (unit === '천만') return Math.round(n * 10000000);
    if (unit === '만원' || unit === '만') return Math.round(n * 10000);
    return Math.round(n);
  }
  function floor10k(n) { return Math.max(0, Math.floor(n / 10000) * 10000); }
  function moneyRe(label) {
    return new RegExp('(?:' + label + ')[^0-9\\n]{0,8}([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(억|천만|만원|만|원)?');
  }

  var CLAUSE_LIB = {
    '비밀유지': ['비밀유지', '을은 재직 중은 물론 퇴직 후에도 업무상 알게 된 갑의 거래처 정보·단가·원가 등 영업비밀을 제3자에게 누설하거나 부당하게 사용하지 않는다.'],
    '기밀유지': ['비밀유지', '을은 재직 중은 물론 퇴직 후에도 업무상 알게 된 갑의 거래처 정보·단가·원가 등 영업비밀을 제3자에게 누설하거나 부당하게 사용하지 않는다.'],
    '경업금지': ['경업금지', '을은 재직 중 갑의 사전 승인 없이 갑과 같은 종류의 사업을 하거나 그 사업을 하는 자를 위해 일하지 아니한다. 퇴직 후의 경업금지는 1년 이내에서 별도 합의한 경우에만 효력이 있다.'],
    '손해배상': ['손해배상', '당사자 일방이 이 계약을 위반하여 상대방에게 손해를 입힌 경우 그 손해를 배상한다. 다만 불가항력에 의한 경우는 예외로 한다.'],
    '지식재산': ['지식재산권', '을이 업무상 작성·개발한 문서·프로그램·디자인 등 지식재산권은 갑에게 귀속되며, 을은 이에 필요한 서류 작성을 협조한다.'],
    '개인정보': ['개인정보 보호', '양 당사자는 계약 이행 중 알게 된 개인정보를 개인정보 보호법에 따라 안전하게 관리하고, 목적 외로 이용하거나 제3자에게 제공하지 않는다.'],
    '안전': ['안전보건', '갑과 을은 산업안전보건법에 따라 안전하고 건강한 작업환경을 유지하기 위해 서로 협조하며, 을은 안전수칙을 준수한다.'],
    '성희롱': ['성희롱 예방', '갑과 을은 직장 내 성희롱을 예방하기 위해 노력하며, 성희롱이 발생한 경우 즉시 상대방에게 알리고 재발 방지 조치를 취한다.'],
    '차량': ['차량 운행', '을이 업무용 차량을 운행하는 경우 유효한 운전면허를 보유하여야 하며, 교통법규를 준수한다. 차량의 관리·보험은 갑이 정한 기준에 따른다.'],
    '재택': ['재택근무', '갑이 재택근무를 허용하는 경우 을은 정한 근로시간을 준수하고, 업무 보고와 근태 기록을 성실히 한다.'],
    '반품': ['반품 및 교환', '갑은 납품 물품의 품질·수량·원산지 표시에 문제가 있는 경우 반품 또는 교환을 요청할 수 있으며, 그 비용은 을이 부담한다.'],
    '검수': ['검수', '갑은 납품받은 물품의 수량·중량·상태·원산지 표시를 확인하고, 이상이 있으면 을에게 보충 또는 교환을 요청할 수 있다.'],
    '대금': ['대금 지급', '대금은 매월 말 마감 후 다음 달 {{지급일}}일에 정산하여 을 명의의 예금계좌로 지급한다.'],
    '교육': ['교육 및 훈련', '갑은 을이 업무를 수행하는 데 필요한 교육을 제공할 수 있고, 을은 이에 성실히 참여한다.'],
    '퇴직': ['퇴직 및 인수인계', '을이 퇴직하는 경우 담당 업무의 진행 상황과 자료를 후임자 또는 갑이 지정한 사람에게 인수인계한다.'],
    '인수인계': ['인수인계', '을은 퇴직·부서 이동 시 담당 업무의 진행 상황과 자료를 후임자 또는 갑이 지정한 사람에게 인수인계한다.'],
    '연차': ['연차유급휴가', '을의 연차유급휴가는 근로기준법 제60조에 따라 부여하며, 사용 시기는 갑과 을이 협의하여 정한다.'],
    '휴게': ['휴게시간', '1일 근로시간이 4시간인 경우 30분 이상, 8시간인 경우 1시간 이상의 휴게시간을 근로시간 도중에 준다.'],
    '주휴': ['주휴일', '1주 소정근로일을 개근한 을에게는 주휴수당을 지급하고, 주휴일은 매주 일요일로 한다.']
  };

  function localAsk(c, text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var done = [], ch = [], hit = {};
    pushUndo(c);

    /* 1) 조항 삭제 */
    var m = t.match(/(?:제\s*)?([0-9]+)\s*조\s*(?:를|을)?\s*(?:삭제|지워|지우|없애|빼)/) ||
      t.match(/([0-9]+)\s*번(?:째)?\s*조(?:항)?\s*(?:를|을)?\s*(?:삭제|지워|없애|빼)/);
    if (m) {
      var idx = +m[1] - 1;
      var x = delClause(c, idx);
      if (x) { done.push('제' + (idx + 1) + '조「' + (x.title || '') + '」를 삭제했습니다. 조항 번호를 다시 매겼습니다.'); ch.push(idx); }
      else done.push('제' + (idx + 1) + '조가 없습니다.');
      hit.del = true;
    }
    if (/마지막\s*조항?\s*(?:삭제|지워|빼)/.test(t)) {
      var li = c.clauses.length - 1;
      var lx = delClause(c, li);
      if (lx) { done.push('마지막 조항「' + (lx.title || '') + '」를 삭제했습니다.'); ch.push(li); }
      hit.del = true;
    }

    /* 2) 수습기간 */
    if (!hit.del && /수습/.test(t)) {
      var del = /삭제|빼|지워|없애/.test(t);
      var mm = t.match(/수습(?:기간)?[^\d]{0,8}([0-9]+)\s*개월/);
      var si = findClause(c, /수습/);
      if (del) {
        if (si >= 0) { delClause(c, si); ch.push(si); }
        setF(c, '수습기간', '');
        done.push('수습기간 조항을 삭제했습니다.');
      } else if (mm) {
        var n = +mm[1];
        setF(c, '수습기간', n + '개월');
        var body = '수습기간은 입사일로부터 ' + n + '개월로 한다. 수습기간 중의 임금은 최저임금의 90% 이상으로 지급하며, 1년 이상의 기간을 정한 근로계약에 한한다.';
        if (si >= 0) { c.clauses[si].title = '수습기간'; c.clauses[si].text = body; ch.push(si); }
        else { var at = findClause(c, /계약기간|적용기간|임금/) + 1; ch.push(addClause(c, '수습기간', body, at > 0 ? at : 2)); }
        done.push('수습기간을 ' + n + '개월로 넣었습니다(수습 중 임금은 최저임금의 90% 이상).');
      } else {
        done.push('수습기간은 "수습기간 3개월"처럼 개월 수를 말해 주세요.');
      }
      hit.sus = true;
    }

    /* 3) 임금(연봉·기본급·식대·자가운전) */
    if (!hit.del) {
      var ma = t.match(moneyRe('연봉'));
      var mb = t.match(moneyRe('기본급|월급|월\\s*급여|월\\s*임금'));
      var mmeal = t.match(moneyRe('식대|식비'));
      var mcar = t.match(moneyRe('자가운전보조금|차량보조금|자가운전'));
      var mhour = t.match(moneyRe('시급'));
      if (ma || mb || mmeal || mcar || mhour) {
        var f = fillOf(c);
        var base = num(f.기본급), meal = num(f.식대), car = num(f.자가운전보조금);
        var hourly = num(f.시급), week = num(f.주시간) || 20;
        if (ma) {
          var annual = amountOf(ma[1], ma[2] || '원');
          if (annual > 0) {
            setF(c, '연봉', won(annual));
            var monthly = Math.round(annual / 12);
            var nb = floor10k(monthly - meal - car);
            if (nb <= 0) { nb = floor10k(monthly); }
            setF(c, '기본급', won(nb));
            done.push('연봉을 ' + won(annual) + '원으로 바꿨습니다(월 기본급 ' + won(nb) + '원).');
            hit.wage = true;
          }
        }
        if (mb) {
          var b = amountOf(mb[1], mb[2] || '원');
          if (b > 0) { setF(c, '기본급', won(b)); base = b; done.push('기본급을 ' + won(b) + '원으로 바꿨습니다.'); hit.wage = true; }
        }
        if (mmeal) {
          var ml = amountOf(mmeal[1], mmeal[2] || '원');
          if (ml >= 0) { setF(c, '식대', won(ml)); meal = ml; done.push('식대를 ' + won(ml) + '원으로 바꿨습니다.'); hit.wage = true; }
        }
        if (mcar) {
          var cr = amountOf(mcar[1], mcar[2] || '원');
          if (cr >= 0) { setF(c, '자가운전보조금', won(cr)); car = cr; done.push('자가운전보조금을 ' + won(cr) + '원으로 바꿨습니다.'); hit.wage = true; }
        }
        if (hit.wage && !ma) {
          var ny = (base + meal + car) * 12;
          setF(c, '연봉', won(ny));
          done.push('연봉 표기를 ' + won(ny) + '원으로 맞췄습니다.');
        }
        if (mhour) {
          var hr = amountOf(mhour[1], mhour[2] || '원');
          if (hr > 0) {
            setF(c, '시급', won(hr)); hourly = hr;
            setF(c, '월예상', won(Math.round(hourly * week * 4.345)));
            done.push('시급을 ' + won(hr) + '원으로 바꿨습니다');
            if (hr < MIN_WAGE) done.push('※ 2026년 최저임금 시급 ' + won(MIN_WAGE) + '원보다 낮습니다.');
            hit.wage = true;
          }
        }
        if (base && base < MIN_MONTH) done.push('※ 2026년 최저임금 기준 월 ' + won(MIN_MONTH) + '원보다 낮습니다. 확인해 주세요.');
      }
    }

    /* 4) 근무시간 · 휴게 · 근무일 */
    var mt = t.match(/([01]?\d|2[0-3])\s*[:시]\s*([0-5]\d)?\s*(?:~|-|부터|에서|∼)\s*([01]?\d|2[0-3])\s*[:시]\s*([0-5]\d)?/);
    if (/휴게/.test(t) && (mt || /[0-9]+\s*시간/.test(t))) {
      var brk = '';
      if (mt) {
        var s2 = pad2(+mt[1]) + ':' + (mt[2] || '00');
        var e2 = pad2(+mt[3]) + ':' + (mt[4] || '00');
        var dur = (hm2min(e2) - hm2min(s2));
        brk = s2 + '~' + e2 + ' (' + (Math.round(dur / 6) / 10) + '시간)';
      } else {
        var bh = (t.match(/([0-9]+)\s*시간/) || [0, 1])[1] * 60;
        var stt = fillOf(c).근무시간.split('~')[0];
        var sm = hm2min(stt) || 540;
        brk = min2hm(sm + 240) + '~' + min2hm(sm + 240 + (+bh)) + ' (' + (Math.round((+bh) / 6) / 10) + '시간)';
      }
      setF(c, '휴게시간', brk);
      var bi = findClause(c, /휴게/);
      if (bi >= 0) { ch.push(bi); }
      done.push('휴게시간을 ' + brk + '로 바꿨습니다.');
      hit.brk = true;
    }
    if (mt && !hit.brk) {
      var s3 = pad2(+mt[1]) + ':' + (mt[2] || '00');
      var e3 = pad2(+mt[3]) + ':' + (mt[4] || '00');
      setF(c, '근무시간', s3 + '~' + e3);
      var ti = findClause(c, /근로시간|근무시간/);
      if (ti >= 0) ch.push(ti);
      done.push('근무시간을 ' + s3 + '~' + e3 + '로 바꿨습니다.');
      var hoursPerDay = (hm2min(e3) - hm2min(s3)) / 60;
      if (hoursPerDay >= 4 && !/휴게/.test(allClausesText(c)) && !/휴게/.test(t)) {
        setF(c, '휴게시간', min2hm((hm2min(s3) || 540) + 240) + '~' + min2hm((hm2min(s3) || 540) + 300) + ' (1시간)');
        done.push('근로기준법에 따라 휴게시간 1시간을 함께 넣었습니다.');
      }
      hit.time = true;
    }
    var md = t.match(/주\s*([0-9])\s*일/);
    if (md && /근무|일|주/.test(t)) {
      var map = { 2: '화·목요일', 3: '월·수·금요일', 4: '월·화·수·목요일', 5: '월요일부터 금요일까지', 6: '월요일부터 토요일까지' };
      var wd = map[+md[1]] || ('주 ' + md[1] + '일');
      setF(c, '근무요일', wd);
      done.push('근무일을 ' + wd + '(주 ' + md[1] + '일)로 바꿨습니다.');
      hit.days = true;
    }
    var mwh = t.match(/주\s*([0-9]{1,2})\s*시간/);
    if (mwh && !/휴게/.test(t)) {
      var wk = Math.min(52, Math.max(1, +mwh[1]));
      setF(c, '주시간', String(wk));
      var hh = num(fillOf(c).시급);
      setF(c, '월예상', won(Math.round(hh * wk * 4.345)));
      done.push('1주 소정근로시간을 ' + wk + '시간으로 바꿨습니다(월 예상 ' + won(Math.round(hh * wk * 4.345)) + '원).');
      hit.week = true;
    }

    /* 5) 계약기간 */
    if (!hit.sus && /(계약|적용|근로)?\s*기간/.test(t)) {
      var dates = [];
      var re = /([0-9]{4})\s*[년\.\-]\s*([0-9]{1,2})\s*[월\.\-]\s*([0-9]{1,2})\s*일?/g, dm;
      while ((dm = re.exec(t))) dates.push(dm[1] + '-' + pad2(+dm[2]) + '-' + pad2(+dm[3]));
      var st4 = '', en4 = '';
      if (/정함이\s*없|무기|기간\s*없/.test(t)) { st4 = fmtDot(today()); en4 = ''; }
      else if (dates.length >= 2) { st4 = fmtDot(dates[0]); en4 = fmtDot(dates[1]); }
      else {
        var my = t.match(/([0-9]+)\s*년/);
        var mmo = t.match(/([0-9]+)\s*개월/);
        if (my) { st4 = fmtDot(today()); en4 = fmtDot(addYears(today(), +my[1])); }
        else if (mmo) { st4 = fmtDot(today()); en4 = fmtDot(addMonths(today(), +mmo[1])); }
      }
      if (st4 || en4) {
        setF(c, '계약시작', st4); setF(c, '계약종료', en4);
        var gi = findClause(c, /계약기간|적용기간|계약\s*기간|거래기간/);
        var gbody = en4 ? ('이 계약의 기간은 ' + st4 + '부터 ' + en4 + '까지로 한다.') : '이 계약은 기간의 정함이 없는 근로계약으로 한다.';
        if (gi >= 0) { c.clauses[gi].text = gbody; c.clauses[gi].title = '계약기간'; ch.push(gi); }
        else ch.push(addClause(c, '계약기간', gbody, 0));
        if (/annual|parttime|supply/.test(c.tplId)) c.sub = '계약기간 {{계약시작}} ~ {{계약종료}}';
        done.push(en4 ? ('계약기간을 ' + st4 + ' ~ ' + en4 + '로 정했습니다.') : '기간의 정함이 없는 계약으로 바꿨습니다.');
        hit.period = true;
      }
    }

    /* 6) 조항 추가 */
    if (!hit.del && !hit.sus && /(추가|넣|삽입|신설|보강)/.test(t) && !hit.wage && !hit.time) {
      var qm = t.match(/["'“”‘’]([^"'“”‘’]{2,120})["'“”‘’]\s*(?:조항|내용|문구)?\s*(?:를|을)?\s*(?:추가|넣|삽입)/);
      if (qm) {
        var tt2 = t.replace(/["'“”‘’][^"'“”‘’]*["'“”‘’]/g, '').replace(/조항|추가|넣어줘|넣어|해줘|해|줘|를|을|좀/g, '').trim() || '추가 조항';
        ch.push(addClause(c, tt2.slice(0, 20), qm[1]));
        done.push('「' + tt2.slice(0, 20) + '」 조항을 넣었습니다.');
        hit.add = true;
      } else {
        var kw = t.replace(/조항|추가|넣어줘|넣어|넣|삽입|신설|보강|해줘|해|줘|좀|하나|하나요|를|을/g, '').trim();
        var found = null;
        Object.keys(CLAUSE_LIB).some(function (k) { if (kw.indexOf(k) >= 0 || t.indexOf(k) >= 0) { found = CLAUSE_LIB[k]; return true; } return false; });
        if (found) {
          var dupi = findClause(c, new RegExp(found[0]));
          if (dupi >= 0) { done.push('이미「' + found[0] + '」조항이 있습니다(제' + (dupi + 1) + '조).'); ch.push(dupi); }
          else { ch.push(addClause(c, found[0], found[1])); done.push('「' + found[0] + '」조항을 추가했습니다.'); }
          hit.add = true;
        } else if (kw.length >= 2 && kw.length <= 20) {
          done.push('「' + kw + '」 조항의 기본 문구가 없습니다. 넣을 문구를 "' + kw + ' 내용"처럼 함께 알려 주시면 그대로 넣겠습니다.');
          hit.add = true;
        }
      }
    }

    /* 7) 근무장소 · 업무내용 · 지급일 · 제목 */
    var mpl = t.match(/근무\s*장소[^:：]{0,6}[:：]?\s*(.{2,50})/);
    if (mpl && !/추가|조항/.test(t)) {
      var pv = mpl[1].replace(/(으)?로\s*(변경|수정|바꿔|해).*$/, '').replace(/[.。]$/, '').trim();
      if (pv) { setF(c, '근무장소', pv); done.push('근무 장소를 "' + pv + '"로 바꿨습니다.'); hit.place = true; }
    }
    var mjob = t.match(/업무\s*(?:내용)?\s*[은는:：]\s*(.{2,60})/);
    if (mjob && !hit.add && !/추가|조항/.test(t)) {
      var jv = mjob[1].replace(/(으)?로\s*(변경|수정|바꿔|해).*$/, '').replace(/[.。]$/, '').trim();
      if (jv) { setF(c, '업무내용', jv); done.push('업무 내용을 "' + jv + '"로 바꿨습니다.'); hit.job = true; }
    }
    var mpay = t.match(/지급일[^0-9]{0,6}([0-9]{1,2})\s*일/) || t.match(/([0-9]{1,2})\s*일(?:에|날)?\s*지급/);
    if (mpay) {
      var pd = Math.min(31, Math.max(1, +mpay[1]));
      setF(c, '지급일', String(pd));
      done.push('임금 지급일을 매월 ' + pd + '일로 바꿨습니다.');
      hit.payday = true;
    }
    var mname = t.match(/제목[^"'“”‘’]{0,8}["'“”‘’]([^"'“”‘’]{2,40})["'“”‘’]/);
    if (mname) { c.title = mname[1]; done.push('계약서 제목을「' + mname[1] + '」로 바꿨습니다.'); hit.title = true; }

    /* 8) 문구 바꾸기 */
    var mq = t.match(/["'“”‘’]([^"'“”‘’]{2,80})["'“”‘’]\s*(?:를|을)?\s*["'“”‘’]([^"'“”‘’]{2,80})["'“”‘’]\s*(?:로|으로)?\s*(?:바꿔|변경|수정|고쳐)/);
    if (mq) { replaceText(c, mq[1], mq[2]); done.push('"' + mq[1] + '"를 "' + mq[2] + '"로 바꿨습니다.'); hit.replace = true; }

    /* 9) 서명·날짜 */
    if (/오늘\s*(날짜|일자)|작성일/.test(t)) { c.dateText = '{{작성일}}'; done.push('작성일을 오늘 날짜로 했습니다.'); }

    if (!done.length) {
      undoPop(c);
      var q = answerQuestion(c, t);
      pushChat('ai', q);
      return;
    }
    if (ch.length) hl = { id: c.id, idx: ch };
    save(c, 'ai');
    var msg = done.join('\n');
    if (ch.length) msg += '\n\n바뀐 조항: ' + ch.filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (i) { return '제' + (i + 1) + '조'; }).join(', ');
    pushChat('ai', msg);
    renderDoc(); renderCheck(); renderChips();
    flash(c.id, ch);
  }

  function undoPop(c) {
    var st = c && undoStack[c.id];
    if (st && st.length) st.pop();
    renderUndo();
  }

  function answerQuestion(c, t) {
    var f = fillOf(c), rt = resolve(c.intro + '\n' + c.outro + '\n' + allClausesText(c), f);
    if (/최저\s*임금/.test(t)) {
      var base = num(f.기본급), hourly = Math.round(base / MONTH_HOURS);
      return '2026년 최저임금은 시간급 ' + won(MIN_WAGE) + '원, 월 환산 ' + won(MIN_MONTH) + '원(주 40시간·209시간)입니다.\n' +
        '이 계약서의 기본급은 월 ' + won(base) + '원으로 환산 시급 약 ' + won(hourly) + '원입니다. ' +
        (base >= MIN_MONTH ? '최저임금 이상입니다.' : '최저임금보다 낮습니다 — 금액을 올려야 합니다.');
    }
    if (/수습/.test(t)) {
      return '수습기간은 1년 이상의 기간을 정한 근로계약에서 3개월 이내로 정할 수 있고, 그동안 최저임금의 90%까지 지급할 수 있습니다(단순노무직은 100%). 수습기간을 넣으려면 "수습기간 3개월 추가해줘"라고 말해 주세요.';
    }
    if (/연차/.test(t)) {
      return '연차유급휴가는 1년 미만 근로자는 1개월 개근 시 1일(최대 11일), 1년 이상은 15일이며 2년마다 1일씩 늘어 최대 25일입니다. 계약서에는 보통 "근로기준법에 따른다"로 적습니다.';
    }
    if (/퇴직금|퇴직/.test(t)) {
      return '퇴직금은 1주 소정근로 15시간 이상·1년 이상 계속 근무한 근로자에게 지급합니다(1년당 30일분 평균임금). 계약서에 별도 조항을 넣으려면 "퇴직금 조항 추가"라고 말해 주세요.';
    }
    if (/위험|불리|문제|검토|점검|어때|괜찮|확인/.test(t)) {
      var a = analyze(c);
      var bad = a.filter(function (x) { return x.lv !== 'ok'; });
      if (!bad.length) return '점검 결과 특별히 위험한 조항은 보이지 않습니다. 아래 점검 카드에서 항목별로 확인할 수 있습니다.';
      return '점검 결과 ' + bad.length + '가지가 걸립니다.\n' + bad.map(function (x) {
        return (x.lv === 'risk' ? '🚨 ' : '⚠️ ') + x.t + ' — ' + x.d;
      }).join('\n');
    }
    if (/기간/.test(t)) {
      return '이 계약서의 기간 표기는 ' + (f.계약시작 || '-') + ' ~ ' + (f.계약종료 || '기간의 정함 없음') + '입니다. "계약기간 1년으로"처럼 말하면 오늘부터 1년으로 맞춰 드립니다.';
    }
    return '이렇게 말해 보세요:\n· 수습기간 3개월 추가해줘\n· 연봉 4000만원으로 변경\n· 기본급 280만원 식대 20만원으로 수정\n· 근무시간 09:00~18:00\n· 계약기간 1년으로\n· 비밀유지 조항 추가\n· 제3조 삭제해줘';
  }

  /* ══════════ 조항 점검 ══════════ */
  function analyze(c) {
    var out = [];
    var f = fillOf(c);
    var rt = resolve((c.title || '') + '\n' + (c.intro || '') + '\n' + (c.outro || '') + '\n' + allClausesText(c), f);
    var low = rt.toLowerCase();
    var form = c.tplId || 'labor';
    var isWork = (form === 'labor' || form === 'annual' || form === 'parttime');
    var base = num(f.기본급), meal = num(f.식대), car = num(f.자가운전보조금);

    if (isWork) {
      if (!f.성명) out.push({ lv: 'risk', t: '을(근로자) 성명 없음', d: '직원을 고르거나 성명을 넣어 주세요.', fix: 'emp' });
      if (!base) out.push({ lv: 'risk', t: '임금 금액 없음', d: '근로기준법은 임금을 계약서에 명시하도록 합니다. 기본급을 넣어 주세요.', fix: 'wage' });
      else if (base < MIN_MONTH) out.push({
        lv: 'risk', t: '최저임금 미달', d: '월 기본급 ' + won(base) + '원은 2026년 최저임금 월 환산 ' + won(MIN_MONTH) + '원보다 낮습니다.',
        fix: 'minwage'
      });
      if (form === 'parttime') {
        var hourly = Math.round(base / MONTH_HOURS);
        if (base && hourly < MIN_WAGE) out.push({ lv: 'risk', t: '시급이 최저임금 미만', d: '환산 시급 약 ' + won(hourly) + '원 (최저 ' + won(MIN_WAGE) + '원)' });
      }
      if (!/근로\s*시간|근무\s*시간|소정근로/.test(rt)) out.push({ lv: 'warn', t: '근로시간 없음', d: '근로일·근로시간을 정한 조항을 넣어 주세요.', fix: 'hours' });
      if (!/휴게/.test(rt)) out.push({ lv: 'warn', t: '휴게시간 없음', d: '4시간 이상 근무 시 30분, 8시간 이상 시 1시간 이상의 휴게를 정해야 합니다.', fix: 'break' });
      if (!/휴일|주휴/.test(rt)) out.push({ lv: 'warn', t: '휴일·주휴 없음', d: '주휴일(보통 일요일)과 법정 공휴일 조항을 넣어 주세요.', fix: 'holiday' });
      if (!/연차/.test(rt)) out.push({ lv: 'warn', t: '연차유급휴가 없음', d: '근로기준법 제60조에 따른 연차 조항을 넣어 주세요.', fix: 'annual' });
      if (form === 'labor' || form === 'annual') {
        if (!/근무\s*장소/.test(rt)) out.push({ lv: 'warn', t: '근무 장소 없음', d: '근로기준법 제17조 필수 명시 사항입니다.', fix: 'place' });
        if (!/업무/.test(rt)) out.push({ lv: 'warn', t: '업무 내용 없음', d: '담당 업무를 적어 주세요.', fix: 'job' });
      }
    }
    if (/포괄\s*임금|포괄임금제/.test(rt)) out.push({ lv: 'warn', t: '포괄임금 조항', d: '포괄임금제는 실제 연장·야간·휴일근로가 많은 경우 무효가 될 수 있고, 근로자에게 불리하게 해석될 수 있습니다.' });
    if (/위약금/.test(rt)) out.push({ lv: 'warn', t: '위약금 조항', d: '근로계약에 위약금을 예정하는 것은 원칙적으로 무효입니다(근로기준법 제20조). 손해배상 예정액이 과도하면 조정하세요.' });
    if (/경업\s*금지|경쟁\s*금지/.test(rt)) out.push({ lv: 'warn', t: '경업금지 조항', d: '퇴직 후 경업금지는 1년 이내·정당한 대가가 있을 때만 효력이 인정되는 경우가 많습니다.' });
    if (/(90|80)\s*%/.test(rt) && form === 'parttime') out.push({ lv: 'risk', t: '수습 감액 위험', d: '단시간(1년 미만) 계약에서는 수습기간 최저임금 감액(90%)을 적용할 수 없습니다.' });
    if (/손해배상/.test(rt) && /배상하지\s*않|면책/.test(rt)) out.push({ lv: 'warn', t: '면책 조항', d: '을의 책임을 지나치게 면제하는 조항은 분쟁 시 불리하게 해석될 수 있습니다.' });
    if (form === 'supply') {
      if (!/검수/.test(rt)) out.push({ lv: 'warn', t: '검수 조항 없음', d: '수량·품질 확인 절차를 정해 두면 분쟁을 줄일 수 있습니다.', fix: 'inspect' });
      if (!/반품|교환/.test(rt)) out.push({ lv: 'warn', t: '반품·교환 조항 없음', d: '원산지·유통기한·품질 문제 시 처리 방법을 정해 주세요.', fix: 'return' });
      if (!/대금|지급/.test(rt)) out.push({ lv: 'warn', t: '대금 지급 조건 없음', d: '정산일과 지급일을 정해 주세요.', fix: 'payday' });
    }
    if (!(c.signs && c.signs.gab)) out.push({ lv: 'warn', t: '갑 서명 없음', d: '회사(갑) 서명을 넣어야 효력 다툼을 줄일 수 있습니다.', fix: 'signG' });
    if (!(c.signs && c.signs.eul)) out.push({ lv: 'warn', t: '을 서명 없음', d: '상대방(을) 서명을 받아 주세요.', fix: 'signE' });

    var uniq = [], seen = {};
    out.forEach(function (x) { var k = x.t; if (!seen[k]) { seen[k] = 1; uniq.push(x); } });
    return uniq;
  }

  function renderCheck() {
    var box = $('#ct-checkbox'); if (!box) return;
    var c = cur();
    setAiMode();
    if (!c) { box.innerHTML = '<p class="note" style="margin:0">계약서를 만들면 근로기준법 필수 항목과 불리한 조항을 점검해 드립니다.</p>'; $('#ct-check-mode').textContent = ''; return; }
    var a = analyze(c);
    var risk = a.filter(function (x) { return x.lv === 'risk'; }).length;
    var warn = a.filter(function (x) { return x.lv === 'warn'; }).length;
    var sum = risk ? ('🚨 위험 ' + risk + '건 · ⚠️ 주의 ' + warn + '건') : (warn ? ('⚠️ 주의 ' + warn + '건') : '✅ 점검 통과');
    $('#ct-check-mode').textContent = risk ? '확인 필요' : (warn ? '주의' : '통과');
    var html = '<div class="chk-sum ' + (risk ? 'risk' : (warn ? 'warn' : 'ok')) + '">' + sum + '</div>';
    if (!a.length) {
      html += '<div class="chk-item ok"><span class="ic">✅</span><span class="tx"><b>필수 항목이 모두 있습니다</b><span>임금·근로시간·휴게·휴일·연차·서명란을 확인했습니다.</span></span></div>';
    } else {
      html += a.map(function (x, i) {
        var ic = x.lv === 'risk' ? '🚨' : '⚠️';
        var fixBtn = (x.fix && isAdmin()) ? '<button class="fix" type="button" data-fix="' + esc(x.fix) + '">고치기</button>' : '';
        return '<div class="chk-item ' + x.lv + '"><span class="ic">' + ic + '</span><span class="tx"><b>' + esc(x.t) + '</b><span>' + esc(x.d) + '</span></span>' + fixBtn + '</div>';
      }).join('');
    }
    box.innerHTML = html;
  }

  function applyFix(key) {
    var c = cur(); if (!c) return;
    if (!isAdmin()) { toast('조회 전용입니다', true); return; }
    pushUndo(c);
    var f = fillOf(c);
    if (key === 'signG') { openSign('gab'); return; }
    if (key === 'signE') { openSign('eul'); return; }
    if (key === 'wage' || key === 'minwage') {
      var target = Math.max(MIN_MONTH, num(f.기본급));
      var nb = floor10k(target - num(f.식대) - num(f.자가운전보조금));
      if (nb < MIN_MONTH) nb = MIN_MONTH;
      setF(c, '기본급', won(nb));
      setF(c, '연봉', won((nb + num(f.식대) + num(f.자가운전보조금)) * 12));
      toast('기본급을 ' + won(nb) + '원으로 올렸습니다');
    } else if (key === 'hours') {
      if (findClause(c, /근로시간|근무시간/) < 0) addClause(c, '근로일 및 근로시간', '1주 근무일은 {{근무요일}}이며, 근로시간은 {{근무시간}}이다.', 2);
    } else if (key === 'break') {
      if (findClause(c, /휴게/) < 0) addClause(c, '휴게시간', '1일 근로시간이 4시간인 경우 30분 이상, 8시간인 경우 1시간 이상의 휴게시간을 근로시간 도중에 준다. 휴게시간은 {{휴게시간}}으로 한다.');
    } else if (key === 'holiday') {
      if (findClause(c, /휴일|주휴/) < 0) addClause(c, '휴일', '주휴일은 매주 일요일로 하며, 근로자의 날 등 법정 공휴일은 근로기준법이 정한 바에 따른다.');
    } else if (key === 'annual') {
      if (findClause(c, /연차/) < 0) addClause(c, '연차유급휴가', '을의 연차유급휴가는 근로기준법 제60조에 따라 부여하며, 사용 시기는 갑과 을이 협의하여 정한다.');
    } else if (key === 'place') {
      if (findClause(c, /근무\s*장소/) < 0) addClause(c, '근무 장소', '{{근무장소}}', 1);
    } else if (key === 'job') {
      if (findClause(c, /업무/) < 0) addClause(c, '업무의 내용', '{{업무내용}}', 2);
    } else if (key === 'inspect') {
      addClause(c, CLAUSE_LIB['검수'][0], CLAUSE_LIB['검수'][1]);
    } else if (key === 'return') {
      addClause(c, CLAUSE_LIB['반품'][0], CLAUSE_LIB['반품'][1]);
    } else if (key === 'payday') {
      addClause(c, CLAUSE_LIB['대금'][0], CLAUSE_LIB['대금'][1]);
    } else if (key === 'emp') {
      var sel = $('#ct-emp'); if (sel) sel.focus();
      toast('직원을 골라 주세요');
      return;
    }
    save(c, 'fix');
    pushChat('sys', '점검 항목을 고쳤습니다');
    renderDoc(); renderCheck(); renderChat();
  }

  /* ══════════ 전자서명 ══════════ */
  var pad = { canvas: null, ctx: null, strokes: [], cur: null, drawing: false, box: null, who: 'eul', targetId: '' };

  function setupCanvas() {
    var cv = $('#sign-canvas'); if (!cv) return;
    if (!cv.width) { cv.width = 1200; cv.height = 420; }
    pad.canvas = cv;
    pad.ctx = cv.getContext('2d');
    pad.ctx.lineWidth = 5;
    pad.ctx.lineCap = 'round';
    pad.ctx.lineJoin = 'round';
    pad.ctx.strokeStyle = '#111';
    redrawPad();
  }
  function ptOf(e) {
    var cv = pad.canvas, r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
  }
  function redrawPad() {
    var cv = pad.canvas, ctx = pad.ctx; if (!cv || !ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    pad.strokes.forEach(function (s) {
      if (!s.length) return;
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      for (var i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
      ctx.stroke();
    });
  }
  function padDown(e) {
    if (!pad.canvas) return;
    e.preventDefault();
    pad.drawing = true;
    pad.cur = [ptOf(e)];
    pad.strokes.push(pad.cur);
  }
  function padMove(e) {
    if (!pad.drawing) return;
    e.preventDefault();
    var p = ptOf(e);
    var s = pad.cur; s.push(p);
    var ctx = pad.ctx;
    ctx.beginPath();
    var a = s[s.length - 2] || p;
    ctx.moveTo(a.x, a.y); ctx.lineTo(p.x, p.y); ctx.stroke();
  }
  function padUp() { pad.drawing = false; pad.cur = null; }

  function openSign(who) {
    var c = cur(); if (!c) return;
    if (!mineOK(c)) { toast('본인 계약서만 서명할 수 있습니다', true); return; }
    if (!isAdmin() && who === 'gab') { toast('갑(회사) 서명은 관리자만 할 수 있습니다', true); return; }
    pad.who = who; pad.targetId = c.id;
    $('#sign-title').textContent = (who === 'gab' ? '갑 · 회사' : '을 · ' + (c.eulName || '상대방')) + ' 서명';
    $('#sign-note').textContent = '손가락이나 마우스로 아래 칸에 서명해 주세요. 서명은 계약서 본문과 인쇄·PDF에 함께 들어갑니다.';
    var s = (c.signs || {})[who];
    $('#sign-hint').textContent = s && s.at ? ('이미 서명한 기록이 있습니다 · ' + fmtDot(ymd(new Date(s.at))) + ' · 다시 서명하면 바뀝니다.') : '';
    pad.strokes = [];
    $('#modal-sign').hidden = false;
    setupCanvas();
    setTimeout(setupCanvas, 40);
  }

  function trimCanvas(cv) {
    var ctx = cv.getContext('2d');
    var w = cv.width, h = cv.height;
    var data = ctx.getImageData(0, 0, w, h).data;
    var minX = w, minY = h, maxX = 0, maxY = 0, found = false;
    for (var y = 0; y < h; y += 2) {
      for (var x = 0; x < w; x += 2) {
        if (data[(y * w + x) * 4 + 3] > 8) {
          found = true;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (!found) return null;
    var pad2p = 16;
    minX = Math.max(0, minX - pad2p); minY = Math.max(0, minY - pad2p);
    maxX = Math.min(w - 1, maxX + pad2p); maxY = Math.min(h - 1, maxY + pad2p);
    var cw = maxX - minX + 1, chh = maxY - minY + 1;
    var out = document.createElement('canvas');
    out.width = cw; out.height = chh;
    var octx = out.getContext('2d');
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, cw, chh);
    octx.drawImage(cv, minX, minY, cw, chh, 0, 0, cw, chh);
    return out;
  }

  function saveSign() {
    var c = cById(pad.targetId) || cur();
    if (!c) return;
    if (!pad.strokes.length) { toast('먼저 서명해 주세요', true); return; }
    var t = trimCanvas(pad.canvas);
    if (!t) { toast('서명이 비어 있습니다', true); return; }
    var data = t.toDataURL('image/png');
    if (data.length > 60000) data = t.toDataURL('image/jpeg', 0.8);
    var who = pad.who;
    var key = 'ctsig-' + c.id + '-' + who;
    c.signs = c.signs || {};
    c.signs[who] = { name: who === 'gab' ? ((fillOf(c).대표) || '') : (fillOf(c).성명 || ''), at: Date.now(), key: key };
    sigCache[key] = data;
    var st = store();
    if (st && st.putPhoto) {
      st.putPhoto(key, data).then(function (ok) {
        if (!ok) c.signs[who].data = data;
        save(c, 'sign');
        renderDoc(); renderCheck();
      }).catch(function () { c.signs[who].data = data; save(c, 'sign'); renderDoc(); renderCheck(); });
    } else {
      c.signs[who].data = data;
    }
    save(c, 'sign');
    $('#modal-sign').hidden = true;
    renderDoc(); renderCheck();
    pageAnim(c, who);
    toast((who === 'gab' ? '갑' : '을') + ' 서명을 넣었습니다');
    renderChat();
  }
  function pageAnim(c, who) {
    pushChat('sys', (who === 'gab' ? '갑(회사)' : '을(' + (c.eulName || '상대방') + ')') + ' 서명을 넣었습니다' + (c.signs && c.signs.gab && c.signs.eul ? ' · ✅ 서명완료' : ''));
  }

  function ensureSigs(c) {
    var ps = [];
    ['gab', 'eul'].forEach(function (w) {
      var s = c.signs && c.signs[w];
      if (s && s.key && !sigCache[s.key]) {
        ps.push(Promise.resolve(store().getPhoto(s.key)).then(function (t) {
          if (t) sigCache[s.key] = t;
        }).catch(function () { }));
      }
    });
    return Promise.all(ps);
  }

  /* ══════════ 인쇄 · PDF ══════════ */
  function fileNameOf(c) {
    var nm = (c.eulName || c.empName || '계약서').replace(/[\\\/:*?"<>|]/g, '');
    return '계약서_' + nm + '_' + today();
  }
  function doPrint() {
    var c = cur();
    if (!c) { toast('계약서를 먼저 만들어 주세요', true); return; }
    ensureSigs(c).then(function () {
      API.printHtml(docHtml(c, true), false);
      pushChat('sys', 'A4 인쇄를 열었습니다');
    });
  }
  function doPdf() {
    var c = cur();
    if (!c) { toast('계약서를 먼저 만들어 주세요', true); return; }
    ensureSigs(c).then(function () {
      API.savePdf(docHtml(c, true), fileNameOf(c), false);
      pushChat('sys', 'PDF로 저장했습니다');
    });
  }

  /* ══════════ 파일·양식 불러오기 ══════════ */
  function txtFromHtml(html) {
    var d = document.createElement('div');
    d.innerHTML = String(html || '');
    d.querySelectorAll('script,style,head').forEach(function (x) { x.remove(); });
    d.querySelectorAll('br').forEach(function (x) { x.replaceWith('\n'); });
    d.querySelectorAll('p,div,tr,li,h1,h2,h3,h4,table').forEach(function (x) { x.appendChild(document.createTextNode('\n')); });
    var t = d.innerText || d.textContent || '';
    return t;
  }
  function decodeEntities(s) {
    return String(s || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); });
  }
  function docxXmlToText(xml) {
    var s = String(xml || '');
    s = s.replace(/<w:tab[^>]*\/>/g, '\t');
    s = s.replace(/<w:br[^>]*\/>/g, '\n');
    s = s.replace(/<\/w:p>/g, '\n');
    s = s.replace(/<w:tc[^>]*>/g, ' ');
    s = s.replace(/<[^>]+>/g, '');
    s = decodeEntities(s);
    return s;
  }
  function zipEntry(buf, name) {
    var u8 = new Uint8Array(buf);
    var dv = new DataView(buf);
    var eocd = -1;
    for (var i = u8.length - 22; i >= 0 && i > u8.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ZIP 형식이 아닙니다');
    var n = dv.getUint16(eocd + 10, true);
    var off = dv.getUint32(eocd + 16, true);
    for (var k = 0; k < n; k++) {
      if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true);
      var csize = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true);
      var extraLen = dv.getUint16(off + 30, true);
      var cmtLen = dv.getUint16(off + 32, true);
      var lo = dv.getUint32(off + 42, true);
      var fn = '';
      for (var j = 0; j < nameLen; j++) fn += String.fromCharCode(u8[off + 46 + j]);
      if (fn === name) {
        var lnameLen = dv.getUint16(lo + 26, true);
        var lextra = dv.getUint16(lo + 28, true);
        var start = lo + 30 + lnameLen + lextra;
        return { method: method, data: u8.subarray(start, start + csize) };
      }
      off += 46 + nameLen + extraLen + cmtLen;
    }
    return null;
  }
  function inflateRaw(u8) {
    if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('이 브라우저는 docx 압축 해제를 지원하지 않습니다. .txt로 저장해 불러와 주세요.'));
    try {
      var ds = new DecompressionStream('deflate-raw');
      var w = ds.writable.getWriter();
      w.write(u8); w.close();
      return new Response(ds.readable).arrayBuffer();
    } catch (e) { return Promise.reject(e); }
  }
  function readDocx(buf) {
    var ent;
    try { ent = zipEntry(buf, 'word/document.xml'); } catch (e) { return Promise.reject(e); }
    if (!ent) return Promise.reject(new Error('docx 안에서 document.xml 을 찾지 못했습니다'));
    if (ent.method === 0) return Promise.resolve(docxXmlToText(new TextDecoder().decode(ent.data)));
    return inflateRaw(ent.data).then(function (ab) { return docxXmlToText(new TextDecoder().decode(ab)); });
  }

  function parseDocText(raw) {
    var lines = String(raw || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n')
      .map(function (s) { return s.replace(/[ \t]+$/g, '').replace(/^[ \t]+/g, ''); });
    while (lines.length && !lines[0]) lines.shift();
    var title = '', sub = '', intro = [], clauses = [], outro = [], stage = 'head';
    var reNo = /^제?\s*([0-9]+)\s*조\s*(?:[(\[（]\s*([^)\]）]{0,40})\s*[)\]）])?\s*(.*)$/;
    if (lines.length && !reNo.test(lines[0]) && lines[0].length <= 40) { title = lines.shift(); }
    if (lines.length && /(표준|근로|계약|합의|서약)/.test(lines[0]) && lines[0].length <= 50 && !reNo.test(lines[0])) { sub = lines.shift(); }
    var curC = null, pend = [];
    lines.forEach(function (ln) {
      if (!ln.trim()) { if (curC) curC.text += '\n'; else if (stage === 'head') pend.push(''); return; }
      var m = ln.match(reNo);
      if (m) {
        if (curC) clauses.push(curC);
        curC = { title: (m[2] || '').trim(), text: (m[3] || '').trim() };
        stage = 'body';
        return;
      }
      if (curC) {
        if (/^(위|이상|본 계약|상기)/.test(ln) && ln.length < 60) { outro.push(ln); return; }
        curC.text += (curC.text ? '\n' : '') + ln;
      } else if (stage === 'head') {
        if (/^(위|이상|본 계약|상기)/.test(ln)) { outro.push(ln); return; }
        intro.push(ln);
      } else {
        outro.push(ln);
      }
    });
    if (curC) clauses.push(curC);
    /* 조 번호가 없는 양식 — 문단을 조항으로 */
    if (!clauses.length) {
      var paras = intro.filter(function (x) { return x.trim(); });
      if (paras.length > 2) {
        intro = paras.slice(0, 1);
        clauses = paras.slice(1).map(function (p) { var m2 = p.match(/^([^:：]{2,18})[:：]\s*(.*)$/); return m2 ? { title: m2[1], text: m2[2] } : { title: '', text: p }; });
      } else {
        clauses = paras.map(function (p) { return { title: '', text: p }; });
        intro = [];
      }
    }
    return {
      title: title || '불러온 계약서',
      sub: sub || '외부 양식',
      intro: intro.join('\n').trim(),
      clauses: clauses,
      outro: outro.join('\n').trim()
    };
  }

  function importRaw(raw, label) {
    if (!isAdmin()) { toast('조회 전용입니다', true); return; }
    var p = parseDocText(raw);
    if (!p.clauses.length && !p.intro) { toast('문서에서 글자를 찾지 못했습니다', true); return; }
    pushUndo(cur() || null);
    var c = cur();
    var base = c && c.source === 'template' && !(c.signs && (c.signs.gab || c.signs.eul)) && c.clauses.length <= 2
      ? c : null;
    var nc = base || {
      id: uid('ct'), kind: 'contract', tplId: 'custom',
      labels: { gab: '갑(사용자)', eul: '을(상대방)' },
      fill: {}, signs: {}, dateText: '{{작성일}}', empId: '', empName: '', eulName: '',
      createdAt: Date.now()
    };
    nc.title = p.title; nc.sub = p.sub; nc.intro = p.intro;
    nc.clauses = p.clauses; nc.outro = p.outro;
    nc.source = 'import'; nc.updatedAt = Date.now();
    save(nc, 'import');
    openC(nc.id);
    pushChat('sys', (label || '문서') + '를 불러왔습니다 · ' + p.clauses.length + '개 조항');
    pushChat('ai', '불러온 양식입니다. 이제 AI에게 "제2조 삭제해줘", "기본급 300만원으로"처럼 말해 고칠 수 있습니다.');
    toast('양식을 불러왔습니다 · ' + p.clauses.length + '개 조항');
  }

  function readFile(f) {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('파일이 너무 큽니다(8MB 이하)', true); return; }
    var nm = String(f.name || '').toLowerCase();
    var rd = new FileReader();
    if (/\.docx$/.test(nm)) {
      rd.onload = function () {
        readDocx(rd.result).then(function (txt) { importRaw(txt, f.name); })
          .catch(function (e) { toast('docx를 읽지 못했습니다 · ' + (e.message || ''), true); });
      };
      rd.readAsArrayBuffer(f);
      return;
    }
    rd.onload = function () {
      var txt = String(rd.result || '');
      if (/\.html?$/.test(nm)) txt = txtFromHtml(txt);
      importRaw(txt, f.name);
    };
    rd.readAsText(f, 'utf-8');
  }

  /* ══════════ 연결 ══════════ */
  function attach(api) {
    API = api;
    if (!API) return;
    try { curId = localStorage.getItem(LS_CUR) || ''; } catch (e) { curId = ''; }
    if (curId && !cById(curId)) curId = '';
    if (!bound) { bind(); bound = true; }
    render();
  }

  function bind() {
    /* 새 계약서 */
    var onNew = function () { newContract($('#ct-tpl').value, $('#ct-emp').value); };
    if ($('#ct-new')) $('#ct-new').onclick = onNew;
    if ($('#ct-tpl-apply')) $('#ct-tpl-apply').onclick = onNew;
    if ($('#ct-tpl')) $('#ct-tpl').addEventListener('change', function () {
      try { localStorage.setItem(LS_TPL, this.value); } catch (e) { }
    });
    if ($('#ct-listbtn')) $('#ct-listbtn').onclick = function () { var b = $('#ct-listbox'); b.hidden = !b.hidden; if (!b.hidden) b.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };

    /* 목록 */
    if ($('#ct-list')) $('#ct-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        var id = del.getAttribute('data-del'); var c = cById(id);
        if (!c) return;
        API.confirmAsk('계약서 삭제', '「' + esc(c.title) + (c.empName ? ' · ' + esc(c.empName) : '') + '」를 지웁니다.<br>서명한 계약서라면 인쇄본을 먼저 보관해 두세요.', '지우기').then(function (ok) {
          if (!ok) return;
          store().remove(id);
          if (curId === id) { curId = ''; try { localStorage.removeItem(LS_CUR); } catch (e2) { } }
          toast('계약서를 지웠습니다'); render();
        });
        return;
      }
      var row = e.target.closest('[data-open]');
      if (row) {
        openC(row.getAttribute('data-open'));
        if (window.innerWidth < 980) {
          var w = $('.ct-wrap'); if (w) w.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });

    /* 직원 연동 */
    if ($('#ct-emp')) $('#ct-emp').addEventListener('change', function () {
      var c = cur(); if (!c) { toast('먼저 ＋ 새 계약서를 눌러 주세요', true); return; }
      if (!isAdmin()) return;
      var e = API.empById(this.value);
      pushUndo(c);
      c.empId = this.value || '';
      c.empName = e ? e.name : '';
      c.eulName = e ? e.name : '';
      save(c, 'emp');
      pushChat('sys', e ? (e.name + ' 직원 정보로 채웠습니다') : '직원 연동을 해제했습니다');
      renderDoc(); renderCheck();
    });
    if ($('#ct-fill')) $('#ct-fill').onclick = function () {
      var c = cur(); if (!c) { toast('먼저 계약서를 만들어 주세요', true); return; }
      if (!isAdmin()) return;
      var sel = $('#ct-emp'); if (sel.value) { sel.dispatchEvent(new Event('change')); }
      else { c.fill = {}; save(c, 'fill'); toast('직원을 고르면 정보가 채워집니다', true); }
      renderDoc(); renderCheck();
    };

    /* 파일·붙여넣기 */
    if ($('#ct-file')) $('#ct-file').onclick = function () { $('#ct-file-inp').click(); };
    if ($('#ct-file-inp')) $('#ct-file-inp').addEventListener('change', function () { readFile(this.files && this.files[0]); this.value = ''; });
    if ($('#ct-paste-btn')) $('#ct-paste-btn').onclick = function () { var b = $('#ct-paste-box'); b.hidden = !b.hidden; };
    if ($('#ct-paste-go')) $('#ct-paste-go').onclick = function () {
      var t = $('#ct-paste-tx').value.trim();
      if (!t) { toast('붙여넣은 내용이 없습니다', true); return; }
      importRaw(t, '붙여넣은 양식');
      $('#ct-paste-tx').value = '';
      $('#ct-paste-box').hidden = true;
    };

    /* AI */
    var send = function () {
      var el = $('#ct-req'); var t = (el.value || '').trim();
      if (!t) return;
      el.value = '';
      ask(t);
    };
    if ($('#ct-req-go')) $('#ct-req-go').onclick = send;
    if ($('#ct-req')) $('#ct-req').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    if ($('#ct-chips')) $('#ct-chips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-chip]'); if (!b) return;
      ask(b.getAttribute('data-chip'));
    });
    if ($('#ct-undo')) $('#ct-undo').onclick = doUndo;
    if ($('#ct-check-go')) $('#ct-check-go').onclick = function () {
      var c = cur(); if (!c) return;
      renderCheck();
      var a = analyze(c);
      var risk = a.filter(function (x) { return x.lv === 'risk'; }).length;
      toast(risk ? ('위험 ' + risk + '건이 있습니다') : (a.length ? ('주의 ' + a.length + '건') : '점검 통과'));
    };
    if ($('#ct-checkbox')) $('#ct-checkbox').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fix]'); if (!b) return;
      applyFix(b.getAttribute('data-fix'));
    });

    /* 문서 편집 */
    var paper = $('#ct-paper');
    if (paper) {
      paper.addEventListener('focusin', onEditFocus);
      paper.addEventListener('focusout', onEditBlur);
      paper.addEventListener('keydown', function (e) { if (e.key === 'Escape') e.target.blur(); });
    }

    /* 인쇄·PDF·서명 */
    if ($('#ct-print')) $('#ct-print').onclick = doPrint;
    if ($('#ct-pdf')) $('#ct-pdf').onclick = doPdf;
    if ($('#ct-print2')) $('#ct-print2').onclick = doPrint;
    if ($('#ct-pdf2')) $('#ct-pdf2').onclick = doPdf;
    if ($('#ct-sign-gab')) $('#ct-sign-gab').onclick = function () { openSign('gab'); };
    if ($('#ct-sign-eul')) $('#ct-sign-eul').onclick = function () { openSign('eul'); };

    /* 서명 패드 */
    if ($('#sign-close')) $('#sign-close').onclick = function () { $('#modal-sign').hidden = true; };
    if ($('#sign-cancel')) $('#sign-cancel').onclick = function () { $('#modal-sign').hidden = true; };
    if ($('#sign-clear')) $('#sign-clear').onclick = function () { pad.strokes = []; redrawPad(); };
    if ($('#sign-undo-pad')) $('#sign-undo-pad').onclick = function () { pad.strokes.pop(); redrawPad(); };
    if ($('#sign-del')) $('#sign-del').onclick = function () {
      var c = cById(pad.targetId) || cur(); if (!c || !pad.who) return;
      if (!isAdmin() && pad.who === 'gab') return;
      if (c.signs) delete c.signs[pad.who];
      save(c, 'sign'); renderDoc(); renderCheck();
      $('#modal-sign').hidden = true;
      toast('저장된 서명을 지웠습니다');
    };
    if ($('#sign-save')) $('#sign-save').onclick = saveSign;
    var cv = $('#sign-canvas');
    if (cv) {
      cv.addEventListener('pointerdown', padDown);
      cv.addEventListener('pointermove', padMove);
      cv.addEventListener('pointerup', padUp);
      cv.addEventListener('pointerleave', padUp);
      cv.addEventListener('pointercancel', padUp);
    }

    /* Gemini 키 — ⚙ 설정 */
    if ($('#s-ct-key-save')) $('#s-ct-key-save').onclick = function () {
      var s = API.setting(); if (!s) return;
      s.ai = s.ai || {};
      s.ai.geminiKey = ($('#s-ct-key').value || '').trim();
      API.saveSetting();
      pushNow();
      noteKey(s.ai.geminiKey);
      setAiMode();
      toast(s.ai.geminiKey ? 'Gemini 키를 저장했습니다' : '키를 비웠습니다 · 내장 AI로 동작합니다');
    };
    if ($('#s-ct-key-del')) $('#s-ct-key-del').onclick = function () {
      var s = API.setting(); if (!s) return;
      s.ai = s.ai || {}; s.ai.geminiKey = '';
      $('#s-ct-key').value = '';
      API.saveSetting();
      pushNow();
      noteKey(''); setAiMode();
      toast('키를 지웠습니다 · 내장 AI로 동작합니다');
    };
  }

  function noteKey(k) {
    var n = $('#s-ct-key-note'); if (!n) return;
    n.textContent = k ? '키가 저장되어 있습니다 · 계약서 탭에서 Gemini로 동작합니다' : '키가 없습니다 · 내장 무료 AI로 모든 기능이 동작합니다';
  }
  function pushNow() {
    try { var s = store(); if (s && s.push) s.push(); } catch (e) { }
  }

  /* 설정 창이 열릴 때 app.js 가 불러 준다 */
  function fillSettings() {
    var s = API && API.setting();
    var el = $('#s-ct-key'); if (!el || !s) return;
    el.value = (s.ai && s.ai.geminiKey) || '';
    noteKey(el.value);
    setAiMode();
  }

  window.HRC = {
    attach: attach,
    render: render,
    renderDoc: renderDoc,
    fillSettings: fillSettings,
    setAiMode: setAiMode,
    onSettingOpen: fillSettings,
    debug: function () {
      var c = cur();
      return {
        curId: curId, count: allC().length, visible: visible().length,
        title: c ? c.title : '', tpl: c ? c.tplId : '', clauses: c ? c.clauses.length : 0,
        emp: c ? c.empName : '', signs: c ? Object.keys(c.signs || {}) : [],
        text: c ? plainDoc(c) : '', chat: (chat[curId] || []).length,
        hasKey: !!aiKey(), check: c ? analyze(c) : [], undo: (undoStack[curId] || []).length,
        fill: c ? fillOf(c) : null
      };
    },
    newContract: newContract, openC: openC, analyze: analyze, ask: ask,
    importRaw: importRaw, parseDocText: parseDocText, docHtml: docHtml,
    curDoc: function () { var c = cur(); return c ? docHtml(c, true) : ''; },
    newFromTpl: makeFromTpl,
    saveSignNow: function (who) {
      var c = cur(); if (!c) return;
      c.signs = c.signs || {};
      c.signs[who] = { name: '테스트', at: Date.now(), data: 'data:image/png;base64,iVBORw0KGgo=' };
      save(c, 'sign');
    }
  };
})();
