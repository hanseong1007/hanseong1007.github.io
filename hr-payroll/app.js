/* 경덕농수산 인사·근태·급여 — 화면과 계산
   ─────────────────────────────────────────────────────────────
   · 자료는 kdrm.js 엔진으로 AES-256-GCM 잠금 → localStorage + 구글 시트(암호문만)
   · 포털 계정 하나로 로그인(SSO), 자료 열쇠는 포털 열쇠로 감싸 둔다
   · 인사(직원·연차·히스토리·증명서) / 근태(템플릿·표·달력·집계) / 급여(계산식·대장·명세서) / 세금(원천세 요약)
*/
(function () {
  'use strict';
  var K = window.KD, $ = K.$, $$ = K.$$, esc = K.esc, toast = K.toast;
  if (!K) { document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">화면을 불러오지 못했습니다. 새로고침해 주세요.</p>'; return; }

  /* ══════════ 기본값 ══════════ */
  var DEF_TPL = [
    { id: 'tpl-basic', name: '기본 08:30~17:30', in: '08:30', out: '17:30', breakMin: 60, weekdays: [1, 2, 3, 4, 5] },
    { id: 'tpl-shift1', name: '교대 06:00~14:00', in: '06:00', out: '14:00', breakMin: 60, weekdays: [1, 2, 3, 4, 5] },
    { id: 'tpl-shift2', name: '교대 14:00~22:00', in: '14:00', out: '22:00', breakMin: 60, weekdays: [1, 2, 3, 4, 5] },
    { id: 'tpl-part', name: '단시간 09:00~13:00', in: '09:00', out: '13:00', breakMin: 0, weekdays: [1, 2, 3, 4, 5] },
    { id: 'tpl-out', name: '외근 08:30~17:30', in: '08:30', out: '17:30', breakMin: 60, weekdays: [1, 2, 3, 4, 5] }
  ];
  var DEF_ITEMS = [
    { id: 'pi-base', code: 'P001', name: '기본급', type: 'pay', taxable: true, use: true, expr: '{기본급}', auto: 'base' },
    { id: 'pi-car', code: 'P010', name: '자가운전보조금', type: 'pay', taxable: false, limit: 200000, use: true, expr: '{자가운전보조금}', auto: 'car' },
    { id: 'pi-meal', code: 'P002', name: '식대', type: 'pay', taxable: false, limit: 200000, use: true, expr: '{식대}', auto: 'meal' },
    { id: 'pi-ot', code: 'P003', name: '연장근로수당', type: 'pay', taxable: true, use: true, expr: '{통상시급}*{연장시간}*1.5', auto: 'ot' },
    { id: 'pi-night', code: 'P004', name: '야간근로수당', type: 'pay', taxable: true, use: true, expr: '{통상시급}*{야간시간}*0.5', auto: 'night' },
    { id: 'pi-hol', code: 'P005', name: '휴일근로수당', type: 'pay', taxable: true, use: true, expr: '{통상시급}*{휴일시간}*1.5', auto: 'hol' },
    { id: 'pi-annual', code: 'P006', name: '미사용연차수당', type: 'pay', taxable: true, use: false, expr: '{통상시급}*8*{미사용연차}', auto: 'annual' },
    { id: 'di-np', code: 'D001', name: '국민연금', type: 'deduct', use: true, expr: '{기준소득월액}*0.045', auto: 'np' },
    { id: 'di-hi', code: 'D002', name: '건강보험', type: 'deduct', use: true, expr: '{과세급여}*0.03545', auto: 'hi' },
    { id: 'di-ltc', code: 'D003', name: '장기요양보험', type: 'deduct', use: true, expr: '{건강보험}*0.1295', auto: 'ltc' },
    { id: 'di-ei', code: 'D004', name: '고용보험', type: 'deduct', use: true, expr: '{과세급여}*0.009', auto: 'eiw' },
    { id: 'di-tax', code: 'D005', name: '소득세', type: 'deduct', use: true, expr: '{자동소득세}', auto: 'tax' },
    { id: 'di-ltax', code: 'D006', name: '주민세', type: 'deduct', use: true, expr: '{소득세}*0.1', auto: 'ltax' },
    { id: 'di-abs', code: 'D007', name: '결근공제', type: 'deduct', use: true, expr: '{통상시급}*8*{결근일수}', auto: 'abs' },
    { id: 'di-late', code: 'D008', name: '지각·조퇴공제', type: 'deduct', use: true, expr: '{통상시급}*({지각분}+{조퇴분})/60', auto: 'late' }
  ];
  /* 계산방법 표에 쓰는 산출방법 문구 (요율 설정을 따라간다) */
  var CALC_LABEL = {
    np: function (r) { return '기준소득월액*' + pct(r.np) + '%'; },
    hi: function (r) { return '과세대상임금*' + pct(r.hi) + '%'; },
    ltc: function (r) { return '건강보험료*' + pct(r.ltc) + '%'; },
    eiw: function (r) { return '과세대상임금*' + pct(r.eiw) + '%'; },
    tax: function (r, p) { return String(p.taxMode) === 'rate' ? ('과세대상임금*' + pct(p.taxRate) + '%') : '간이세액표 적용'; },
    ltax: function () { return '근로소득세*10%'; }
  };
  var DEF_SET = function () {
    return {
      id: 'setting-hr', kind: 'set', v: 1,
      company: { name: '(주)경덕농수산', ceo: '고경덕', bizno: '', tel: '', addr: '' },
      templates: JSON.parse(JSON.stringify(DEF_TPL)),
      pay: {
        monthHours: 209, mealLimit: 200000, taxMode: 'auto', taxRate: 3.5, payDay: 5,
        rates: { np: 4.5, hi: 3.545, ltc: 12.95, eiw: 0.9, eie: 1.15, eis: 0.25 }
      },
      items: JSON.parse(JSON.stringify(DEF_ITEMS)),
      tplSeq: 10, itemSeq: 10
    };
  };

  var TYPE = {
    normal: { t: '정상', s: '출', c: 'w' },
    annual: { t: '연차', s: '연', c: 'an' },
    half_am: { t: '반차(오전)', s: '반', c: 'ha' },
    half_pm: { t: '반차(오후)', s: '반', c: 'ha' },
    late: { t: '지각', s: '지', c: 'lt' },
    early: { t: '조퇴', s: '조', c: 'lt' },
    out: { t: '외근', s: '외', c: 'ou' },
    holiday: { t: '휴일근무', s: '휴', c: 'ho' },
    off: { t: '휴무', s: '무', c: 'of' },
    absent: { t: '결근', s: '결', c: 'ab' },
    sick: { t: '병가', s: '병', c: 'sk' }
  };
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  /* ══════════ 공휴일 (관공서의 공휴일에 관한 규정 · 대체공휴일 포함) ══════════
     2026년 개정으로 노동절(5/1)·제헌절(7/17)이 공휴일에 들어왔다.
     임시공휴일은 정부 공고분만 넣었다. 근태 대량 등록의 ‘공휴일은 빼기’에 쓴다. */
  var HOLI = {
    '2025-01-01': '신정', '2025-01-27': '임시공휴일',
    '2025-01-28': '설날', '2025-01-29': '설날', '2025-01-30': '설날',
    '2025-03-01': '삼일절', '2025-03-03': '대체공휴일',
    '2025-05-05': '어린이날·부처님오신날', '2025-05-06': '대체공휴일',
    '2025-06-03': '대통령선거일', '2025-06-06': '현충일',
    '2025-08-15': '광복절', '2025-10-03': '개천절',
    '2025-10-05': '추석', '2025-10-06': '추석', '2025-10-07': '추석', '2025-10-08': '대체공휴일',
    '2025-10-09': '한글날', '2025-12-25': '성탄절',
    '2026-01-01': '신정', '2026-02-16': '설날', '2026-02-17': '설날', '2026-02-18': '설날',
    '2026-03-01': '삼일절', '2026-03-02': '대체공휴일',
    '2026-05-01': '노동절', '2026-05-05': '어린이날',
    '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일',
    '2026-06-03': '지방선거일', '2026-06-06': '현충일', '2026-07-17': '제헌절',
    '2026-08-15': '광복절', '2026-08-17': '대체공휴일',
    '2026-09-24': '추석', '2026-09-25': '추석', '2026-09-26': '추석',
    '2026-10-03': '개천절', '2026-10-05': '대체공휴일', '2026-10-09': '한글날', '2026-12-25': '성탄절',
    '2027-01-01': '신정', '2027-02-06': '설날', '2027-02-07': '설날', '2027-02-08': '설날', '2027-02-09': '대체공휴일',
    '2027-03-01': '삼일절', '2027-05-01': '노동절', '2027-05-03': '대체공휴일',
    '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '대체공휴일',
    '2027-08-15': '광복절', '2027-08-16': '대체공휴일',
    '2027-09-14': '추석', '2027-09-15': '추석', '2027-09-16': '추석',
    '2027-10-03': '개천절', '2027-10-04': '대체공휴일', '2027-10-09': '한글날', '2027-10-11': '대체공휴일',
    '2027-12-25': '성탄절', '2027-12-27': '대체공휴일'
  };

  /* ══════════ 상태 ══════════ */
  var store = null, me = null, setting = null;
  var tab = 'hr', attView = 'table';  var attMonth = '', attEmp = '';
  var payMonth = '', taxMonth = '';
  var editId = null, attCell = null, psEmpId = '', psMonth = '', certKind = 'work', certEmpId = '';
  var payPicked = {};   /* 급여 탭에서 이미지로 저장할 직원 (empId → 1) */
  var sendEmpId = '', sendMonth = '';        /* 발송 화면에서 지금 다루는 직원·귀속월 */
  var sendQueue = [], sendQueueAt = 0;       /* 미발송부터 차례로 보내기 순서 */
  var printCleanup = null;

  /* ══════════ 작은 도구 ══════════ */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function today() { return K.todayIso(); }
  function thisMonth() { return today().slice(0, 7); }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function won(n) { return (Math.round(Number(n) || 0)).toLocaleString('ko-KR'); }
  function hours(min) { return (Math.round((Number(min) || 0) / 60 * 10) / 10); }
  function pct(v) { return (Math.round(Number(v) * 1000) / 1000); }
  function parseHM(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function hm(min) { min = Math.max(0, Math.round(min)); return pad2(Math.floor(min / 60) % 24) + ':' + pad2(min % 60); }
  function monthDays(ym) { var p = ym.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
  function dateOf(ym, d) { return ym + '-' + pad2(d); }
  function wdOf(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getDay(); }
  function addDays(iso, n) { var p = iso.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return ymd(d); }
  function addYears(iso, n) { var p = iso.split('-'); return (+p[0] + n) + '-' + p[1] + '-' + p[2]; }
  function fullYears(from, to) {
    if (!from) return 0;
    var a = from.split('-'), b = to.split('-');
    var y = (+b[0]) - (+a[0]);
    if ((+b[1]) < (+a[1]) || ((+b[1]) === (+a[1]) && (+b[2]) < (+a[2]))) y--;
    return Math.max(0, y);
  }
  function fullMonths(from, to) {
    if (!from) return 0;
    var a = from.split('-'), b = to.split('-');
    var m = ((+b[0]) - (+a[0])) * 12 + ((+b[1]) - (+a[1]));
    if ((+b[2]) < (+a[2])) m--;
    return Math.max(0, m);
  }
  function fmtDate(iso) {
    if (!iso) return '-';
    var p = String(iso).split('-');
    if (p.length < 3) return iso;
    return p[0] + '.' + p[1] + '.' + p[2];
  }
  function fmtDateKo(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    if (p.length < 3) return iso;
    return p[0] + '년 ' + (+p[1]) + '월 ' + (+p[2]) + '일';
  }
  function fmtMonth(ym) { var p = String(ym).split('-'); return p[0] + '년 ' + (+p[1]) + '월'; }
  function confirmAsk(title, body, okText) {
    return new Promise(function (res) {
      $('#ask-title').textContent = title;
      $('#ask-body').innerHTML = body;
      $('#ask-yes').textContent = okText || '확인';
      $('#modal-ask').hidden = false;
      function done(v) {
        $('#modal-ask').hidden = true;
        $('#ask-yes').onclick = null; $('#ask-no').onclick = null;
        res(v);
      }
      $('#ask-yes').onclick = function () { done(true); };
      $('#ask-no').onclick = function () { done(false); };
    });
  }
  function downloadFile(name, text, mime) {
    var blob = new Blob(['\ufeff' + text], { type: mime || 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvText(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }

  /* ══════════ 자료 접근 ══════════ */
  function all() { return store ? store.list() : []; }
  function emps() { return all().filter(function (i) { return i && i.kind === 'emp'; }); }
  function atts() { return all().filter(function (i) { return i && i.kind === 'att'; }); }
  function adjs() { return all().filter(function (i) { return i && i.kind === 'adj'; }); }
  function empById(id) { return emps().filter(function (e) { return e.id === id; })[0] || null; }
  function histOf(id) {
    return all().filter(function (i) { return i && i.kind === 'hist' && i.empId === id; })
      .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  }
  function adjOf(empId, ym) {
    return adjs().filter(function (a) { return a.empId === empId && a.month === ym; })[0] || null;
  }
  function recOf(empId, date) {
    return atts().filter(function (r) { return r.empId === empId && r.date === date; })[0] || null;
  }
  function tplOf(emp) {
    if (!emp) return ((setting && setting.templates) || DEF_TPL)[0] || DEF_TPL[0];
    var list = (setting && setting.templates) || DEF_TPL;
    return list.filter(function (t) { return t.id === emp.workType; })[0] || list[0] || DEF_TPL[0];
  }
  function sortedEmps() {
    var st = function (e) { return e.status === '재직' ? 0 : (e.status === '휴직' ? 1 : 2); };
    return emps().slice().sort(function (a, b) {
      return st(a) - st(b) || String(a.dept || '').localeCompare(String(b.dept || '')) || String(a.name || '').localeCompare(String(b.name || ''));
    });
  }

  /* ══════════ 열람 권한 ══════════
     관리자(role=admin·아이디 phs7604) · 본부장(chief·박복심/0002) · 대표(ceo·고경덕/0003) ·
     박한성(0001)은 인사·근태·급여·세금 탭에서 전체 직원 자료를 보고,
     그 밖의 직원 계정은 자기 자료만 본다. (2026-12-05) */
  var VIEW_ALL_IDS = ['phs7604', '0001', '0002', '0003'];
  var VIEW_ALL_NAMES = ['박한성', '박복심', '고경덕'];
  function whoOf(v) { return String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase(); }
  function canViewAllHr() {
    if (!me) return false;
    var role = String(me.role || '').toLowerCase();
    var appr = String(me.apprRole || '').toLowerCase();
    var id = whoOf(me.userId), nm = whoOf(me.name);
    if (role === 'admin' || appr === 'chief' || appr === 'ceo' || appr === 'all') return true;
    if (VIEW_ALL_IDS.indexOf(id) >= 0) return true;
    if (nm && VIEW_ALL_NAMES.indexOf(nm) >= 0) return true;
    return false;
  }
  /* 이 계정(포털 아이디)이 전체 열람 권한인지 — 포털 계정 목록을 보며 판단한다
     (자료 열쇠를 나눠 줄 수 있는 계정인지 확인할 때 쓴다) */
  function portalUserOf(id) {
    try {
      var d = JSON.parse(localStorage.getItem('kd.portal.users.v1') || 'null');
      var list = (d && d.users) || [];
      for (var i = 0; i < list.length; i++) if (whoOf(list[i].id) === whoOf(id)) return list[i];
    } catch (e) {}
    return null;
  }
  function idCanViewAll(id) {
    var w = whoOf(id);
    if (!w) return false;
    if (VIEW_ALL_IDS.indexOf(w) >= 0) return true;
    var rec = portalUserOf(w);
    if (!rec) return false;
    var role = String(rec.role || '').toLowerCase(), appr = String(rec.apprRole || '').toLowerCase();
    if (role === 'admin' || appr === 'chief' || appr === 'ceo' || appr === 'all') return true;
    return VIEW_ALL_NAMES.indexOf(whoOf(rec.name)) >= 0;
  }
  /* 로그인 계정에 해당하는 직원 기록 — 사번 또는 성명이 같으면 본인으로 본다 */
  function myEmps() {
    if (!me) return [];
    var id = whoOf(me.userId), nm = whoOf(me.name);
    return emps().filter(function (e) {
      var en = whoOf(e.name), eno = whoOf(e.no);
      return (!!id && (id === eno || id === en)) || (!!nm && nm === en);
    });
  }
  /* 화면에 보여 줄 직원 — 권한이 있으면 전부, 없으면 본인만 */
  function viewEmps() {
    var list = sortedEmps();
    if (canViewAllHr()) return list;
    var mine = {};
    myEmps().forEach(function (e) { mine[e.id] = 1; });
    return list.filter(function (e) { return mine[e.id]; });
  }
  /* 조회 전용 — 전체 열람 권한이 없는 직원은 인사·급여를 보기만 한다 (2026-12-05) */
  function isReadOnlyHr() { return !canViewAllHr(); }
  /* 권한에 따라 화면 버튼을 숨긴다
     일반 직원: ＋ 직원 추가 · 예시 · 직원 저장/삭제 · 다시 계산 · 급여 조정 · ⚙ 설정 */
  function paintPerms() {
    var ro = isReadOnlyHr();
    [$('#btn-emp-new'), $('#btn-demo'), $('#btn-pay-calc'), $('#btn-set'), $('#emp-save'), $('#emp-del')]
      .forEach(function (b) { if (b) b.hidden = ro; });
    /* 일반 직원에게는 🧾 세금 탭을 보이지 않게 — 인사·근태·급여 3개만 (2026-12-05) */
    $$('#tabs button[data-tab="tax"]').forEach(function (b) { b.hidden = ro; });
    if (ro && tab === 'tax') setTab('hr');
    var box = $('#ps-adj-box'); if (box) box.hidden = ro;
    /* 발송은 관리자·본부장·대표만 — 일반 직원에게는 발송 버튼을 아예 보이지 않는다 (2026-12-08) */
    ['#ps-send', '#btn-pay-send', '#pay-sendbar'].forEach(function (s) {
      var b = $(s); if (b) b.hidden = ro;
    });
    /* 조회 전용에서는 안내 버튼이 혼자 남아 줄을 다 채우지 않게 */
    var lh = $('#btn-leave-help'); if (lh) lh.style.flex = ro ? '0 0 auto' : '';
    var pn = $('#pay-note');
    if (pn) pn.innerHTML = ro
      ? '근태 기록과 직원 급여 기준으로 <b>자동 계산</b>됩니다. 직원 이름을 누르면 급여명세서가 열립니다.'
      : '근태 기록과 직원 급여 기준으로 <b>자동 계산</b>됩니다. 계산식·요율은 <b>⚙ 설정</b>에서 바꿀 수 있고, 직원 이름을 누르면 급여명세서가 열립니다.';
  }
  function paintScope() {
    var b = $('#scope-banner'); if (!b) return;
    paintPerms();
    if (canViewAllHr()) { b.hidden = true; b.textContent = ''; return; }
    var who = (me && (me.name || me.userId)) || '';
    b.hidden = false;
    b.textContent = '🔒 본인 자료만 보입니다 · 인사·급여는 조회 전용' + (who ? ' · 로그인: ' + who : '') +
      (myEmps().length ? '' : ' · 이 계정과 연결된 직원 정보가 없습니다. 관리자에게 사번·성명 확인을 요청해 주세요.');
  }

  /* ══════════ 연차 ══════════ */
  /* 급여월(ym) 기준 연차 — 인사(입사일·조정)와 근태 기록이 자동으로 이어진다
     · 발생연차 = 입사일 기준 부여 + 수기 조정
     · 금월 사용 = 그 달 연차 1.0 · 반차 0.5
     · 누적 사용 = 그 해 1월 ~ 그 달 연차·반차 + 초기 기사용
     · 잔여 = 발생 - 누적 */
  function leaveInfo(emp, ym) {
    ym = ym || thisMonth();
    var y = +String(ym).slice(0, 4), mo = +String(ym).slice(5, 7) || 1;
    var monthEnd = y + '-' + pad2(mo) + '-' + pad2(monthDays(ym));
    if (!emp || !emp.hire) {
      return { granted: 0, grantedBase: 0, used: 0, yearUsed: 0, monthUsed: 0, initUsed: 0, adj: 0, left: 0,
        dates: [], basis: '입사일 없음', start: '', end: '', years: 0, ym: ym };
    }
    var years = fullYears(emp.hire, monthEnd), granted, basis, start, end;
    if (years < 1) {
      granted = Math.min(11, fullMonths(emp.hire, monthEnd));
      basis = '1년 미만 · 월 1일';
      start = emp.hire; end = addYears(emp.hire, 1);
    } else {
      granted = Math.min(25, 15 + Math.floor((years - 1) / 2));
      basis = years + '년 근속 · ' + granted + '일';
      start = addYears(emp.hire, years); end = addYears(emp.hire, years + 1);
    }
    var adj = num(emp.leaveAdj), initUsed = num(emp.leaveUsedInit);
    var yearStart = y + '-01-01';
    var yearUsed = 0, monthUsed = 0, dates = [];
    atts().forEach(function (r) {
      if (r.empId !== emp.id) return;
      var d = String(r.date || '');
      var v = r.type === 'annual' ? 1 : (r.type === 'half_am' || r.type === 'half_pm' ? 0.5 : 0);
      if (!v || d < yearStart || d > monthEnd) return;
      yearUsed += v;
      if (d.slice(0, 7) === ym) { monthUsed += v; dates.push({ date: d, type: r.type }); }
    });
    dates.sort(function (a, b) { return a.date.localeCompare(b.date); });
    var accum = yearUsed + initUsed;
    var grantedTotal = granted + adj;
    return {
      granted: grantedTotal, grantedBase: granted, used: accum, yearUsed: yearUsed, monthUsed: monthUsed,
      initUsed: initUsed, adj: adj, left: grantedTotal - accum, dates: dates,
      basis: basis, start: start, end: end, years: years, ym: ym
    };
  }
  /* 연차사용일자 — 근태에서 자동으로 뽑아 15일 / 08일(오후) 형식으로 */
  function leaveDateLabel(d) {
    var day = +String(d.date).slice(8, 10);
    return pad2(day) + '일' + (d.type === 'half_am' ? '(오전)' : (d.type === 'half_pm' ? '(오후)' : ''));
  }
  function leaveDatesText(lv) {
    return (lv.dates || []).map(leaveDateLabel).join(', ');
  }
  function leaveDays(v) { return (Math.round(Number(v || 0) * 10) / 10).toFixed(1); }

  /* ══════════ 근태 계산 ══════════ */
  function overlap(a, b, c, d) { return Math.max(0, Math.min(b, d) - Math.max(a, c)); }

  function dayCalc(emp, rec) {
    var t = tplOf(emp);
    var ti = parseHM(t.in) == null ? 510 : parseHM(t.in);
    var to = parseHM(t.out) == null ? 1050 : parseHM(t.out);
    if (to <= ti) to += 1440;
    var brk = Number(t.breakMin) || 0;
    var base = Math.max(0, to - ti - brk);
    var out = { base: base, worked: 0, normal: 0, ot: 0, hol: 0, night: 0, late: 0, early: 0, annual: 0, half: 0, absent: 0, sick: 0, type: '' };
    if (!rec || !rec.type) return out;
    out.type = rec.type;
    if (rec.type === 'absent') { out.absent = 1; return out; }
    if (rec.type === 'off') { return out; }   /* 휴무 — 근무로 잡지 않는다 */
    if (rec.type === 'annual') { out.annual = 1; return out; }
    if (rec.type === 'sick') { out.sick = 1; return out; }
    var inM = rec.in ? parseHM(rec.in) : ti;
    var outM = rec.out ? parseHM(rec.out) : null;
    if (inM == null) inM = ti;
    if (outM == null) outM = inM + base + brk;
    if (outM <= inM) outM += 1440;
    var worked = Math.max(0, outM - inM - brk);
    if (rec.type === 'half_am' || rec.type === 'half_pm') {
      out.half = 0.5;
      worked = Math.max(0, outM - inM - Math.round(brk / 2));
      out.normal = worked;
      out.worked = worked;
      out.night = overlap(inM, outM, 1320, 1800);
      return out;
    }
    if (rec.type === 'holiday') {
      out.hol = worked; out.worked = worked;
      out.night = overlap(inM, outM, 1320, 1800);
      return out;
    }
    out.normal = Math.min(worked, base);
    out.ot = Math.max(0, worked - base);
    out.worked = worked;
    out.night = overlap(inM, outM, 1320, 1800);
    if (rec.type !== 'out') {
      out.late = Math.max(0, inM - ti);
      out.early = Math.max(0, to - outM);
    }
    return out;
  }

  function monthAgg(empId, ym) {
    var emp = empById(empId);
    var a = {
      empId: empId, year: ym.slice(0, 4), month: ym, days: 0, workDays: 0,
      workedMin: 0, normalMin: 0, otMin: 0, holMin: 0, nightMin: 0,
      lateMin: 0, earlyMin: 0, absentDays: 0, annualDays: 0, halfDays: 0, sickDays: 0
    };
    if (!emp) return a;
    atts().forEach(function (r) {
      if (r.empId !== empId || String(r.date).slice(0, 7) !== ym) return;
      var d = dayCalc(emp, r);
      a.days++;
      if (d.worked > 0) a.workDays++;
      a.workedMin += d.worked; a.normalMin += d.normal; a.otMin += d.ot;
      a.holMin += d.hol; a.nightMin += d.night;
      a.lateMin += d.late; a.earlyMin += d.early;
      a.absentDays += d.absent; a.annualDays += d.annual; a.halfDays += d.half; a.sickDays += d.sick;
    });
    a.leaveUsed = a.annualDays + a.halfDays * 0.5;
    return a;
  }

  /* ══════════ 계산식 ══════════ */
  function evalExpr(expr, tokens) {
    if (expr == null || String(expr).trim() === '') return 0;
    var s = String(expr);
    Object.keys(tokens).sort(function (a, b) { return b.length - a.length; }).forEach(function (k) {
      s = s.split('{' + k + '}').join('(' + (Math.round((Number(tokens[k]) || 0) * 10000) / 10000) + ')');
    });
    s = s.replace(/\{[^}]*\}/g, '0');
    if (!/^[-+*/().0-9\s]*$/.test(s)) return 0;
    try {
      var v = Function('"use strict";return (' + s + ')')();
      return isFinite(v) ? Math.round(v) : 0;
    } catch (e) { return 0; }
  }

  function incomeTax(taxable, emp, p, adj) {
    if (adj && num(adj.taxManual) > 0) return num(adj.taxManual);
    if (String(p.taxMode) === 'rate') return Math.round(taxable * (Number(p.taxRate) || 0) / 100);
    /* 간이세액표 근사 — 월 과세급여 구간별 누진 (부양가족 수에 따라 조금 줄어듦) */
    var br = [[1500000, .005], [2000000, .015], [3000000, .035], [4000000, .06], [5000000, .08], [7000000, .11], [Infinity, .14]];
    var t = 0, lo = 0;
    for (var i = 0; i < br.length; i++) {
      var hi = br[i][0], r = br[i][1];
      if (taxable > lo) t += (Math.min(taxable, hi) - lo) * r;
      lo = hi;
      if (taxable <= hi) break;
    }
    var dep = Math.max(1, num(emp.dependents) || 1);
    var f = Math.max(0.6, 1 - 0.05 * (dep - 1));
    return Math.round(t * f / 10) * 10;
  }

  function calcPay(emp, ym) {
    var agg = monthAgg(emp.id, ym);
    var p = (setting && setting.pay) || DEF_SET().pay;
    var divisor = Number(p.monthHours) || 209;
    var basePay = num(emp.basePay);
    var hourly = divisor ? basePay / divisor : 0;
    var leave = leaveInfo(emp, ym);
    var tokens = {
      '기본급': basePay, '자가운전보조금': num(emp.carPay), '식대': num(emp.mealPay), '통상시급': hourly,
      '통상일급': hourly * 8,
      '근무일수': agg.workDays, '연장시간': agg.otMin / 60, '야간시간': agg.nightMin / 60,
      '휴일시간': agg.holMin / 60, '결근일수': agg.absentDays, '지각분': agg.lateMin,
      '조퇴분': agg.earlyMin, '연차일수': agg.leaveUsed, '미사용연차': Math.max(0, leave.left),
      '월소정시간': divisor, '부양가족': Math.max(1, num(emp.dependents) || 1)
    };
    var adj = adjOf(emp.id, ym) || {};
    var rows = [], gross = 0, taxable = 0, exempt = 0;
    (setting.items || []).forEach(function (it) {
      if (it.type !== 'pay' || it.use === false) return;
      var amt = evalExpr(it.expr, tokens);
      var tx = 0, ex = 0;
      if (it.taxable) tx = amt;
      else {
        var lim = Number(it.limit) || 0;
        ex = lim > 0 ? Math.min(amt, lim) : amt;
        tx = amt - ex;
      }
      gross += amt; taxable += tx; exempt += ex;
      rows.push({ code: it.code, name: it.name, amt: amt, taxable: tx });
    });
    var bonus = num(adj.bonus);
    if (bonus) { gross += bonus; taxable += bonus; rows.push({ code: 'P900', name: '상여·수당', amt: bonus, taxable: bonus, manual: true }); }

    var autoTax = incomeTax(taxable, emp, p, adj);
    tokens['과세급여'] = taxable; tokens['비과세급여'] = exempt; tokens['지급계'] = gross;
    tokens['기준소득월액'] = num(emp.pensionBase) || taxable;
    tokens['자동소득세'] = autoTax; tokens['소득세'] = autoTax;

    var dedRows = [], ded = 0;
    (setting.items || []).forEach(function (it) {
      if (it.type !== 'deduct' || it.use === false) return;
      var amt = evalExpr(it.expr, tokens);
      ded += amt;
      if (it.code === 'D002') tokens['건강보험'] = amt;
      if (it.code === 'D005') tokens['소득세'] = amt;
      dedRows.push({ code: it.code, name: it.name, amt: amt });
    });
    var extra = num(adj.extraDeduct);
    if (extra) { ded += extra; dedRows.push({ code: 'D900', name: '기타공제', amt: extra, manual: true }); }

    return {
      emp: emp, ym: ym, agg: agg, rows: rows, dedRows: dedRows,
      gross: gross, taxable: taxable, exempt: exempt, ded: ded, net: gross - ded,
      hourly: hourly, autoTax: autoTax, leave: leave, adj: adj
    };
  }
  function amtOf(calc, code) {
    var hit = calc.rows.concat(calc.dedRows).filter(function (r) { return r.code === code; })[0];
    return hit ? hit.amt : 0;
  }
  function insuranceTotal(calc) {
    return amtOf(calc, 'D001') + amtOf(calc, 'D002') + amtOf(calc, 'D003') + amtOf(calc, 'D004');
  }

  /* ══════════ 열기 / 잠금 ══════════ */
  function paintSync() {
    var c = $('#sync-chip'); if (!c || !store) return;
    c.textContent = store.statusText();
    c.className = 'chip sync' + (store.status === 'ok' ? ' ok' : (store.status === 'error' ? ' err' : ''));
    var note = $('#set-sync-note');
    if (note) note.textContent = store.status === 'error' ? ('마지막 오류: ' + (store.lastErr || '알 수 없음')) : '';
  }
  function showGate(which) {
    ['gate-nosession', 'gate-lock', 'gate-new', 'gate-err'].forEach(function (id) { $('#' + id).hidden = (id !== which); });
    $('#app').hidden = !!which;
    /* 문 안내 버튼은 기본 상태로 되돌린다 */
    if ($('#btn-new')) $('#btn-new').hidden = false;
    if ($('#btn-new-portal')) { $('#btn-new-portal').hidden = true; $('#btn-new-portal').className = 'btn gray'; }
    if ($('#btn-lock-portal')) $('#btn-lock-portal').hidden = true;
    if ($('#lock-note')) $('#lock-note').textContent = '';
  }
  function boot() {
    if (window.KDWSEC && !KDWSEC.guard('hr')) return;
    me = K.session();
    if (!me) { showGate('gate-nosession'); return; }
    $('#who-chip').hidden = false;
    $('#who-chip').textContent = me.name || me.userId;
    store = new K.Store('hr', { scope: 'hr' });
    window.__hrStore = store;
    store.hooks = {
      paint: paintSync,
      afterPull: function () {
        var s = store.get('setting-hr');
        if (s) setting = s;
        if (!$('#app').hidden) renderAll();
      }
    };
    attMonth = attMonth || thisMonth();
    payMonth = payMonth || thisMonth();
    taxMonth = taxMonth || thisMonth();
    setAttView(window.innerWidth < 760 ? 'cal' : 'table');
    /* 이 기기에 남아 있는 다른 계정의 열쇠로도 열어 보는 것은 전체 열람 권한 계정끼리만 */
    store.unlock({ recover: canViewAllHr(), allow: idCanViewAll }).then(function (r) {
      if (r.ok) { openApp(r); return; }
      afterUnlockFail(r);
    }).catch(function () { afterUnlockFail({ reason: 'error' }); });
  }
  function afterUnlockFail(r) {
    if (r && r.reason === 'nosession') { showGate('gate-nosession'); return; }
    var why = (r && r.reason) || 'error';
    K.api({ action: 'get', doc: 'hr' }).then(function (j) {
      if (j && j.iv) {
        showGate('gate-lock');
        $('#lock-msg').textContent = '';
        /* 왜 물어보는지·무엇을 하면 되는지 늘 한 줄 적어 준다 (2026-12-08) */
        var note = '', canRelogin = true;
        if (why === 'nokek') {
          note = '이 기기에는 포털 열쇠가 없습니다. 포털에서 한 번 다시 로그인하면 자료 비밀번호를 묻지 않고 열립니다.';
        } else if (why === 'badwrap') {
          note = '포털 비밀번호를 바꾼 뒤라 이 기기에 저장된 열쇠가 오래되었습니다. 포털에서 다시 로그인하면 바로 열립니다.';
        } else if (why === 'nowrap') {
          note = canViewAllHr()
            ? '이 계정 몫의 열쇠가 아직 이 기기에 없습니다. 관리자 계정으로 이 기기에서 인사·급여를 한 번 열어 두면 열쇠가 자동으로 나뉘어 다음부터는 묻지 않습니다. 지금 열려면 아래에 자료 비밀번호를 넣어 주세요.'
            : '자료를 만든 사람에게 받은 자료 비밀번호를 넣어 주세요.';
        } else {
          note = '시트에 연결하지 못해 자료를 열지 못했습니다. 잠시 뒤 다시 열어 주세요.';
          canRelogin = false;
        }
        $('#lock-note').textContent = note;
        $('#btn-lock-portal').hidden = !canRelogin;
        return;
      }
      showGate('gate-new');
      if (why === 'nokek') {
        $('#new-pw-note').textContent = '이 기기에는 포털 열쇠가 없어 새 자료 비밀번호를 자동으로 감싸 둘 수 없습니다. 포털에서 한 번 다시 로그인한 뒤 여는 것을 권합니다.';
        $('#btn-new').hidden = true;
        $('#btn-new-portal').hidden = false;
        $('#btn-new-portal').className = 'btn';
      } else {
        autoInit();
      }
    }).catch(function (e) {
      showGate('gate-err');
      $('#gate-err-m').innerHTML = '시트에 연결하지 못했습니다 · ' + esc(K.errText(e)) + '<br>인터넷을 확인한 뒤 다시 시도해 주세요.';
    });
  }
  /* 자료를 연 뒤 — 이 기기에 열쇠가 남아 있는 다른 전체 열람 계정에도 열쇠를 나눠 둔다
     (폰에서 관리자 계정으로 한 번 열면, 같은 폰의 박한성 계정이 비밀번호 없이 열린다) */
  function shareKeys(r) {
    if (!store || !store.password) return;
    if (!canViewAllHr()) return;
    if (store._shared) return;      /* 한 번 열린 화면에서 한 번만 */
    store._shared = true;
    store.shareToDeviceAccounts(idCanViewAll).then(function (n) {
      if (n) toast('이 기기의 다른 계정에도 자료 열쇠를 나누어 두었습니다');
    }).catch(function () {});
  }
  function autoInit() {
    showGate(null);
    $('#app').hidden = false;
    store.initNew().then(function () {
      afterReady();
      toast('처음 자료를 만들었습니다 · 자료 비밀번호는 ⚙ 설정에서 볼 수 있습니다');
    }).catch(function (e) {
      showGate('gate-err');
      $('#gate-err-m').textContent = '자료를 만들지 못했습니다 · ' + K.errText(e);
    });
  }
  function afterReady() {
    /* 이 기기에서 처음 열 때 — 기본 설정을 먼저 만들면 시트의 회사정보·요율·AI 키를 덮어쓴다.
       그래서 시트 자료를 먼저 받아 온 뒤 화면을 그린다. (2026-12-08)
       다만 이 기기에만 있고 아직 시트로 올라가지 않은 기록이 있으면 그것부터 살린 뒤 합친다.
       (1.5초 저장 대기 중에 새로고침해도 방금 한 일이 사라지지 않게 — 2026-12-08 발송 기록) */
    if (store && store.ready() && !store.doc) {
      store.loadLocal().then(function (local) {
        if (local) store.doc = local;
        return store.pull(true);
      }).then(bootScreen, bootScreen);
      return;
    }
    bootScreen();
  }
  function bootScreen() {
    setting = store.get('setting-hr');
    if (!setting) {
      setting = DEF_SET();
      store.put(setting);
    } else {
      setting = normalizeSetting(setting);
      var migd = !!setting.__mig;
      delete setting.__mig;
      if (migd) setTimeout(function () { if (setting) store.put(setting); }, 0);
    }
    showGate(null);
    $('#app').hidden = false;
    attMonth = attMonth || thisMonth();
    payMonth = payMonth || thisMonth();
    taxMonth = taxMonth || thisMonth();
    store.start();
    renderAll();
  }
  function openApp(r) {
    afterReady();
    shareKeys(r);
  }

  function normalizeSetting(s) {
    var d = DEF_SET();
    s.company = Object.assign({}, d.company, s.company || {});
    s.pay = Object.assign({}, d.pay, s.pay || {});
    s.pay.rates = Object.assign({}, d.pay.rates, (s.pay && s.pay.rates) || {});
    s.templates = Array.isArray(s.templates) && s.templates.length ? s.templates : d.templates;
    s.items = Array.isArray(s.items) && s.items.length ? s.items : d.items;
    s.ai = Object.assign({ geminiKey: '' }, s.ai || {});
    /* 옛 이름 → 새 이름 (이미 쓰던 설정도 명세서 양식과 같은 이름으로) */
    var RENAME = { '연장수당': '연장근로수당', '야간수당': '야간근로수당', '휴일수당': '휴일근로수당', '지방소득세': '주민세' };
    var changed = false;
    s.items.forEach(function (it) {
      if (it && RENAME[it.name]) { it.name = RENAME[it.name]; changed = true; }
      /* 국민연금은 기준소득월액이 있으면 그 금액 기준으로 (없으면 과세급여와 같다) */
      if (it && it.auto === 'np' && String(it.expr || '').indexOf('{과세급여}') === 0) {
        it.expr = String(it.expr).replace('{과세급여}', '{기준소득월액}');
        changed = true;
      }
    });
    /* 자가운전보조금(비과세) 항목이 없던 설정에는 기본급 다음에 넣어 준다 */
    var hasCar = s.items.some(function (it) { return it.id === 'pi-car' || it.code === 'P010'; });
    if (!hasCar) {
      var carItem = JSON.parse(JSON.stringify(d.items.filter(function (it) { return it.id === 'pi-car'; })[0]));
      var at = s.items.map(function (it) { return it.code; }).indexOf('P001');
      s.items.splice(at >= 0 ? at + 1 : s.items.length, 0, carItem);
      changed = true;
    }
    s.__mig = changed;
    return s;
  }
  function saveSetting() { if (setting && store) store.put(setting); }

  /* ══════════ 화면 그리기 ══════════ */
  function renderAll() {
    if (!setting) return;
    $('#att-month').value = attMonth;
    $('#pay-month').value = payMonth;
    $('#tax-month').value = taxMonth;
    paintScope();
    fillEmpSelects();
    renderDatalists();
    renderHr(); renderAtt(); renderPay(); renderTax();
    if (window.HRC) window.HRC.render();
    var d = new Date();
    $('#tax-year-label').textContent = d.getFullYear() + '년';
  }
  function setTab(t) {
    /* 전체 열람 권한이 없는 직원은 세금 탭으로 갈 수 없다 (주소·콘솔로 불러도 인사로 돌린다) */
    if (t === 'tax' && !canViewAllHr()) t = 'hr';
    if (t !== 'contracts' && t !== 'hr' && t !== 'att' && t !== 'pay' && t !== 'tax') t = 'hr';
    tab = t;
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === t); });
    ['hr', 'att', 'pay', 'tax', 'contracts'].forEach(function (k) { $('#view-' + k).hidden = (k !== t); });
    document.body.classList.toggle('tab-ct', t === 'contracts');
    if (t === 'contracts' && window.HRC) window.HRC.render();
  }

  /* ── 인사 ── */
  function renderHr() {
    var list = viewEmps();
    var active = list.filter(function (e) { return e.status === '재직'; });
    var leave = list.filter(function (e) { return e.status === '휴직'; });
    var m = thisMonth();
    var newHire = list.filter(function (e) { return e.hire && e.hire.slice(0, 7) === m; });
    var totalBase = active.reduce(function (s, e) { return s + num(e.basePay) + num(e.mealPay); }, 0);
    $('#hr-stats').innerHTML = [
      stat('전체 직원', list.length, '명'),
      stat('재직', active.length, '명', true),
      stat('휴직', leave.length, '명'),
      stat('이번 달 입사', newHire.length, '명')
    ].join('') + '<div class="stat" style="grid-column:1/-1"><div class="k">재직자 월 급여 기준 합계 (기본급+식대)</div><div class="v">' + won(totalBase) + '<small>원</small></div></div>';

    var q = $('#emp-q').value.trim(), st = $('#emp-status').value;
    var rows = list.filter(function (e) {
      if (st === 'active' && e.status === '퇴직') return false;
      if (st && st !== 'active' && e.status !== st) return false;
      if (q && !K.matchQuery([e.name, e.dept, e.rank, e.no].join(' '), q)) return false;
      return true;
    });
    $('#emp-list').innerHTML = rows.map(function (e) {
      var lv = leaveInfo(e);
      var badge = e.status === '퇴직' ? 'gray' : (e.status === '휴직' ? 'warn' : '');
      var wt = tplOf(e);
      return '<div class="item" data-emp="' + esc(e.id) + '">' +
        '<div class="thumb">' + esc(String(e.name || '?').slice(0, 1)) + '</div>' +
        '<div class="tx"><b>' + esc(e.name || '(이름 없음)') + ' <span class="badge ' + badge + '">' + esc(e.status || '재직') + '</span></b>' +
        '<span>' + esc([e.dept, e.rank, e.empType].filter(Boolean).join(' · ')) + '</span>' +
        '<span>' + esc((wt ? wt.name : '') + ' · 입사 ' + fmtDate(e.hire)) + '</span></div>' +
        '<div class="rt"><span class="d">연차 ' + (Math.round(lv.left * 10) / 10) + '일</span>' +
        '<span class="s">' + lv.granted + '일 중 ' + (Math.round(lv.used * 10) / 10) + '일 사용</span></div>' +
        '</div>';
    }).join('');
    $('#emp-empty').hidden = rows.length > 0;
  }
  function stat(k, v, unit, on) {
    return '<div class="stat' + (on ? ' on' : '') + '"><div class="k">' + esc(k) + '</div><div class="v">' + v + '<small>' + esc(unit || '') + '</small></div></div>';
  }

  /* ── 근태 ── */
  function renderAtt() {
    var ym = attMonth, days = monthDays(ym);
    var list = viewEmps().filter(function (e) { return attEmp ? e.id === attEmp : e.status !== '퇴직'; });
    var head = '<thead><tr><th class="nm">직원</th>';
    for (var d = 1; d <= days; d++) {
      var w = wdOf(dateOf(ym, d));
      head += '<th class="' + (w === 0 ? 'wk' : '') + '">' + d + '<br><span style="font-size:9px;font-weight:700;color:#9aa8a1">' + WD[w] + '</span></th>';
    }
    head += '<th>근무</th><th>연장</th></tr></thead>';
    var body = '';
    list.forEach(function (e) {
      var agg = monthAgg(e.id, ym);
      body += '<tr><td class="nm"><b>' + esc(e.name) + '</b><span>' + esc(e.dept || '') + '</span></td>';
      for (var d = 1; d <= days; d++) {
        var iso = dateOf(ym, d);
        var r = recOf(e.id, iso);
        var w = wdOf(iso);
        var cls = r ? (TYPE[r.type] || TYPE.normal).c : '';
        var s = r ? (TYPE[r.type] || TYPE.normal).s : (w === 0 ? '·' : '');
        var before = e.hire && iso < e.hire;
        body += '<td class="day" data-emp="' + esc(e.id) + '" data-date="' + iso + '" title="' + esc(iso + (r ? ' ' + (TYPE[r.type] || {}).t : '')) + '">' +
          '<span class="cell ' + cls + (before ? ' none' : '') + '">' + esc(s) + '</span></td>';
      }
      body += '<td class="tot">' + (agg.workDays ? Math.round(agg.workedMin / 60 * 10) / 10 + 'h' : '-') + '</td>' +
        '<td class="tot">' + (agg.otMin ? Math.round(agg.otMin / 60 * 10) / 10 + 'h' : '-') + '</td></tr>';
    });
    if (!list.length) {
      body = '<tr><td colspan="' + (days + 3) + '" style="padding:22px;color:var(--muted);font-size:13px">직원을 먼저 등록해 주세요.</td></tr>';
    }
    $('#att-table').innerHTML = head + '<tbody>' + body + '</tbody>';

    renderAttCal();
    renderAttSum();
    $('#att-table-wrap').hidden = (attView !== 'table');
    $('#att-cal-wrap').hidden = (attView !== 'cal');
  }
  function renderAttCal() {
    var ym = attMonth, days = monthDays(ym);
    var e = attEmp ? empById(attEmp) : viewEmps()[0];
    $('#att-cal-name').textContent = e ? (e.name + ' · ' + fmtMonth(ym)) : fmtMonth(ym);
    if (!e) { $('#att-cal').innerHTML = '<p class="mini">직원을 먼저 등록해 주세요.</p>'; return; }
    var first = wdOf(dateOf(ym, 1));
    var html = WD.map(function (w, i) { return '<div class="hd' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + w + '</div>'; }).join('');
    for (var i = 0; i < first; i++) html += '<div class="dy out"></div>';
    for (var d = 1; d <= days; d++) {
      var iso = dateOf(ym, d), w = wdOf(iso), r = recOf(e.id, iso);
      var tp = r ? (TYPE[r.type] || TYPE.normal) : null;
      html += '<div class="dy' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + '" data-emp="' + esc(e.id) + '" data-date="' + iso + '">' +
        '<span class="n">' + d + '</span>' +
        (tp ? '<span class="c cell ' + tp.c + '" style="margin-top:3px">' + esc(tp.t) + '</span>' : (e.hire && iso < e.hire ? '' : '<span class="c" style="color:#c9d3cd">-</span>')) +
        '</div>';
    }
    $('#att-cal').innerHTML = html;
  }
  function renderAttSum() {
    var ym = attMonth;
    var list = attEmp ? [empById(attEmp)].filter(Boolean) : viewEmps().filter(function (e) { return e.status !== '퇴직'; });
    var total = { workDays: 0, workedMin: 0, totalMin: 0, otMin: 0, nightMin: 0, holMin: 0, lateMin: 0, earlyMin: 0, absentDays: 0, annualDays: 0, halfDays: 0, leaveUsed: 0 };
    list.forEach(function (e) {
      var a = monthAgg(e.id, ym);
      Object.keys(total).forEach(function (k) { total[k] += a[k] || 0; });
    });
    $('#att-sum-name').textContent = attEmp ? (empById(attEmp) || {}).name || '' : '전체';
    var rows = [
      ['근무일수', total.workDays + '일'],
      ['총 근무시간', (Math.round(total.workedMin / 60 * 10) / 10) + '시간'],
      ['연장근무', (Math.round(total.otMin / 60 * 10) / 10) + '시간'],
      ['야간근무', (Math.round(total.nightMin / 60 * 10) / 10) + '시간'],
      ['휴일근무', (Math.round(total.holMin / 60 * 10) / 10) + '시간'],
      ['지각·조퇴', total.lateMin + '분 · ' + total.earlyMin + '분'],
      ['결근', total.absentDays + '일'],
      ['연차 사용', (Math.round(total.leaveUsed * 10) / 10) + '일']
    ];
    $('#att-sum').innerHTML = '<div class="dl">' + rows.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd><b>' + esc(r[1]) + '</b></dd>';
    }).join('') + '</div>';
  }

  /* ── 체크박스(이미지 일괄저장할 직원) ── */
  function pickedPayEmps() {
    return viewEmps().filter(function (e) { return e.status !== '퇴직' && payPicked[e.id]; });
  }
  function paintPick() {
    $$('.pay-pick').forEach(function (b) { b.checked = !!payPicked[b.getAttribute('data-pay')]; });
    var rows = $$('#pay-table tbody .pay-pick');
    var n = pickedPayEmps().length;
    var allOn = rows.length > 0 && rows.every(function (b) { return !!payPicked[b.getAttribute('data-pay')]; });
    ['#pay-all-card', '#pay-table .pay-all'].forEach(function (sel) {
      var box = $(sel); if (!box) return;
      box.checked = allOn;
      box.indeterminate = !allOn && rows.some(function (b) { return !!payPicked[b.getAttribute('data-pay')]; });
    });
    var cnt = $('#pay-picked'); if (cnt) cnt.textContent = n + '명 선택';
    $$('.js-pay-img').forEach(function (b) { b.disabled = n === 0; });
  }
  function setPickAll(on) {
    $$('#pay-table tbody .pay-pick').forEach(function (b) {
      var id = b.getAttribute('data-pay');
      if (on) payPicked[id] = 1; else delete payPicked[id];
    });
    paintPick();
  }

  /* ── 급여 ── */
  function renderPay() {
    var ym = payMonth;
    var q = ($('#pay-q') && $('#pay-q').value || '').trim();
    var list = viewEmps().filter(function (e) {
      if (e.status === '퇴직') return false;
      if (q && !K.matchQuery(e.name + ' ' + (e.dept || ''), q)) return false;
      return true;
    });
    var alive = {};
    viewEmps().forEach(function (e) { if (e.status !== '퇴직') alive[e.id] = 1; });
    Object.keys(payPicked).forEach(function (id) { if (!alive[id]) delete payPicked[id]; });

    var canSend = canViewAllHr();   /* 발송 열·버튼은 관리자·본부장·대표만 */
    var head = '<thead><tr><th class="chk"><input type="checkbox" class="pay-all" aria-label="전체 선택"></th><th>성명</th><th>근무</th><th>기본급</th><th>자가운전</th><th>식대</th><th>연장</th><th>야간</th><th>휴일</th><th>상여</th>' +
      '<th>지급계</th><th>4대보험</th><th>소득세</th><th>주민세</th><th>공제계</th><th>실수령</th>' +
      (canSend ? '<th class="send">발송</th>' : '') + '</tr></thead>';
    var body = '', cards = '', sum = { gross: 0, ded: 0, net: 0, base: 0, car: 0, meal: 0, ot: 0, ins: 0, tax: 0 };
    list.forEach(function (e) {
      var c = calcPay(e, ym);
      var sr = canSend ? sendRec(e.id, ym) : null;
      sum.gross += c.gross; sum.ded += c.ded; sum.net += c.net;
      sum.base += amtOf(c, 'P001'); sum.car += amtOf(c, 'P010'); sum.meal += amtOf(c, 'P002'); sum.ot += amtOf(c, 'P003');
      sum.ins += insuranceTotal(c); sum.tax += amtOf(c, 'D005') + amtOf(c, 'D006');
      body += '<tr data-pay="' + esc(e.id) + '">' +
        '<td class="chk"><input type="checkbox" class="pay-pick" data-pay="' + esc(e.id) + '" aria-label="' + esc(e.name) + ' 선택"></td>' +
        '<td class="nm">' + esc(e.name) + (sr ? '<span class="sbadge">발송</span>' : '') + '<span class="sub2">' + esc(e.dept || '') + ' ' + esc(e.rank || '') + '</span></td>' +
        '<td>' + c.agg.workDays + '일</td>' +
        '<td>' + won(amtOf(c, 'P001')) + '</td>' +
        '<td>' + won(amtOf(c, 'P010')) + '</td>' +
        '<td>' + won(amtOf(c, 'P002')) + '</td>' +
        '<td>' + won(amtOf(c, 'P003')) + '</td>' +
        '<td>' + won(amtOf(c, 'P004')) + '</td>' +
        '<td>' + won(amtOf(c, 'P005')) + '</td>' +
        '<td>' + won(amtOf(c, 'P900')) + '</td>' +
        '<td><b>' + won(c.gross) + '</b></td>' +
        '<td>' + won(insuranceTotal(c)) + '</td>' +
        '<td>' + won(amtOf(c, 'D005')) + '</td>' +
        '<td>' + won(amtOf(c, 'D006')) + '</td>' +
        '<td>' + won(c.ded) + '</td>' +
        '<td class="net">' + won(c.net) + '</td>' +
        (canSend ? '<td class="send"><button class="btn sm ' + (sr ? 'gray' : 'soft') + '" type="button" data-send="' + esc(e.id) + '" aria-label="' + esc(e.name) + ' 명세서 발송">' + (sr ? '다시' : '보내기') + '</button></td>' : '') + '</tr>';
      cards += '<div class="item pay-card" data-pay="' + esc(e.id) + '">' +
        '<div class="tx"><div class="hd"><input type="checkbox" class="pay-pick" data-pay="' + esc(e.id) + '" aria-label="' + esc(e.name) + ' 선택">' +
        '<b>' + esc(e.name) + '</b>' + (sr ? '<span class="sbadge">발송</span>' : '') +
        '<span class="badge gray">' + c.agg.workDays + '일 근무</span><span class="sp"></span>' +
        '<span class="mini">' + esc(e.dept || '') + ' ' + esc(e.rank || '') + '</span></div>' +
        '<div class="paynums">' +
        '<div><i>지급계</i><b>' + won(c.gross) + '</b></div>' +
        '<div><i>공제계</i><b>' + won(c.ded) + '</b></div>' +
        '<div class="net"><i>실수령</i><b>' + won(c.net) + '</b></div>' +
        '</div>' + (canSend ? '<div class="sendfoot"><button class="btn soft sm" type="button" data-send="' + esc(e.id) + '">💬 명세서 발송' + (sr ? ' (재발송)' : '') + '</button></div>' : '') +
        '</div></div>';
    });
    if (!list.length) body = '<tr><td colspan="' + (canSend ? 17 : 16) + '" style="padding:24px;color:var(--muted)">직원을 먼저 등록해 주세요.</td></tr>';
    else body += '<tr class="total"><td class="chk"></td><td>합계</td><td></td><td>' + won(sum.base) + '</td><td>' + won(sum.car) + '</td><td>' + won(sum.meal) + '</td><td>' + won(sum.ot) +
      '</td><td></td><td></td><td></td><td>' + won(sum.gross) + '</td><td>' + won(sum.ins) + '</td><td>' + won(sum.tax) +
      '</td><td></td><td>' + won(sum.ded) + '</td><td class="net">' + won(sum.net) + '</td>' + (canSend ? '<td class="send"></td>' : '') + '</tr>';
    $('#pay-table').innerHTML = head + '<tbody>' + body + '</tbody>';
    $('#pay-cards').innerHTML = cards || '<div class="empty">직원을 먼저 등록해 주세요.</div>';
    $('#pay-total').innerHTML = '<div class="dl"><dt>인원</dt><dd><b>' + list.length + '명</b></dd>' +
      '<dt>총 지급</dt><dd><b>' + won(sum.gross) + '원</b></dd>' +
      '<dt>총 공제</dt><dd><b>' + won(sum.ded) + '원</b></dd>' +
      '<dt>총 실수령</dt><dd><b style="color:var(--brand-dark);font-size:15px">' + won(sum.net) + '원</b></dd></div>';
    if ($('#pay-folder')) {
      var fv = String($('#pay-folder').value || '').trim();
      if (!fv || /^급여명세서_\d{4}-\d{2}$/.test(fv)) $('#pay-folder').value = '급여명세서_' + ym;
    }
    paintPayImgNote();
    paintPick();
    paintSendBar();
  }

  /* ══════════ 급여명세서 이미지(PNG) 일괄 저장 ══════════
     PC 브라우저: 폴더를 골라(showDirectoryPicker) 그 폴더에 PNG 로 바로 저장
     휴대폰·앱(미지원): 폴더를 고를 수 없으므로 ZIP 한 파일 또는 PNG 하나씩 내려받기 */
  function canPickDir() { return typeof window.showDirectoryPicker === 'function'; }
  function safeName(s) { return String(s == null ? '' : s).replace(/[\\\/:*?"<>|\r\n\t]/g, '').trim() || '직원'; }
  function payImgFolder() {
    var v = (($('#pay-folder') || {}).value || '').trim();
    return safeName(v || ('급여명세서_' + payMonth));
  }
  function pngNameOf(e, ym) { return '급여명세서_' + safeName(e.name) + '_' + ym + '.png'; }
  function payImgMsg(t) { var el = $('#pay-img-msg'); if (el) el.textContent = t || ''; }
  function paintPayImgNote() {
    var el = $('#pay-img-note'); if (!el) return;
    var pc = canPickDir();
    /* PC 는 폴더 선택 창에서 폴더를 고르므로 이름 칸을 숨긴다. 휴대폰은 이름 칸·방식 칸을 쓴다. */
    if ($('#pay-mode-field')) $('#pay-mode-field').hidden = pc;
    if ($('#pay-folder-field')) $('#pay-folder-field').hidden = pc;
    el.innerHTML = pc
      ? 'PC 브라우저: <b>🖼️ 이미지 일괄저장</b>을 누르고 <b>저장할 폴더</b>를 고르면, 체크한 직원의 급여명세서가 <b>PNG 파일</b>로 그 폴더에 바로 저장됩니다. (폴더 선택을 취소하면 저장하지 않습니다)'
      : '휴대폰·앱: 운영체제 제한으로 저장 폴더를 직접 고를 수 없습니다. 위 이름의 <b>ZIP 한 파일</b>로 묶어 <b>다운로드 폴더</b>에 저장하거나(추천), <b>PNG 하나씩</b> 차례로 내려받습니다.';
  }
  function canvasPng(canvas) {
    return new Promise(function (res, rej) {
      if (!canvas || !canvas.toBlob) return rej(new Error('그림을 PNG로 만들 수 없습니다'));
      canvas.toBlob(function (b) { b ? res(b) : rej(new Error('PNG를 만들지 못했습니다')); }, 'image/png');
    });
  }
  function renderSlipPng(e, ym) {
    return window.KDWPDF.render(payslipHtml(e, ym, {}), {}).then(canvasPng);
  }
  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  function downloadPngs(files) {
    var i = 0;
    return new Promise(function (res) {
      (function next() {
        if (i >= files.length) { res(true); return; }
        var f = files[i++];
        downloadBlob(new Blob([f.u8], { type: 'image/png' }), f.name);
        setTimeout(next, 420);
      })();
    });
  }

  /* ── 아주 작은 ZIP 만들기 (압축 없이 묶기 · 한글 파일명) ── */
  var CRC_TABLE = null;
  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    CRC_TABLE = t; return t;
  }
  function crc32(u8) {
    var t = crcTable(), c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) {
    var enc = new TextEncoder(), now = new Date();
    var tm = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var dt = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    var parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), data = f.u8, crc = crc32(data);
      var lh = new Uint8Array(30 + nm.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, tm, true); dv.setUint16(12, dt, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, nm.length, true); dv.setUint16(28, 0, true);
      lh.set(nm, 30);
      parts.push(lh, data);
      var ch = new Uint8Array(46 + nm.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, tm, true); cv.setUint16(14, dt, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nm.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, off, true);
      ch.set(nm, 46);
      central.push(ch);
      off += lh.length + data.length;
    });
    var csize = central.reduce(function (n, c) { return n + c.length; }, 0);
    var eo = new Uint8Array(22), ev = new DataView(eo.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, csize, true); ev.setUint32(16, off, true);
    var all = parts.concat(central, [eo]);
    var total = all.reduce(function (n, c) { return n + c.length; }, 0);
    var out = new Uint8Array(total), at = 0;
    all.forEach(function (c) { out.set(c, at); at += c.length; });
    return new Blob([out], { type: 'application/zip' });
  }

  function savePayImages() {
    if (!window.KDWPDF || !window.KDWPDF.render) { toast('그림 저장 도구를 불러오지 못했습니다', true); return; }
    var ym = payMonth;
    var list = pickedPayEmps();
    if (!list.length) { toast('이미지로 저장할 직원을 먼저 체크해 주세요', true); return; }
    var folder = payImgFolder();
    var btns = $$('.js-pay-img');
    btns.forEach(function (b) { b.disabled = true; });
    function done() { btns.forEach(function (b) { b.disabled = !!($('#pay-picked') && pickedPayEmps().length === 0); }); paintPick(); }
    function fail(err) {
      done();
      if (err && err.name === 'AbortError') { payImgMsg('폴더 선택을 취소했습니다 · 저장하지 않았습니다'); toast('폴더 선택을 취소했습니다'); return; }
      var msg = '이미지를 저장하지 못했습니다 · ' + K.errText(err);
      payImgMsg(msg); toast(msg, true);
    }

    var dir = null;
    var start = Promise.resolve();
    if (canPickDir()) {
      payImgMsg('저장할 폴더를 고르는 중…');
      start = window.showDirectoryPicker({ id: 'kdw-payslip-png', mode: 'readwrite' }).then(function (d) { dir = d; }, function (err) {
        if (err && err.name === 'AbortError') throw err;
        dir = null;   /* 브라우저가 폴더를 열어 주지 못하면 ZIP 으로 */
      });
    }

    start.then(function () {
      var files = [];
      var chain = Promise.resolve();
      list.forEach(function (e, i) {
        chain = chain.then(function () {
          payImgMsg('저장 중 (' + (i + 1) + '/' + list.length + ')… ' + e.name);
          return renderSlipPng(e, ym).then(function (blob) {
            var name = pngNameOf(e, ym);
            if (dir) {
              return dir.getFileHandle(name, { create: true })
                .then(function (fh) { return fh.createWritable(); })
                .then(function (w) { return w.write(blob).then(function () { return w.close(); }); })
                .then(function () { return null; });
            }
            return blob.arrayBuffer().then(function (ab) {
              files.push({ name: name, u8: new Uint8Array(ab), size: blob.size });
              return null;
            });
          });
        });
      });
      return chain.then(function () { return files; });
    }).then(function (files) {
      if (dir) {
        var dn = dir.name ? (' · ' + dir.name) : '';
        payImgMsg('✅ ' + list.length + '개 PNG를 선택한 폴더에 저장했습니다' + dn);
        toast(list.length + '개 PNG를 폴더에 저장했습니다');
        done(); return;
      }
      var mode = (($('#pay-img-mode') || {}).value) || 'zip';
      if (mode === 'png') {
        payImgMsg('PNG ' + files.length + '개를 차례로 내려받는 중…');
        return downloadPngs(files).then(function () {
          payImgMsg('✅ PNG ' + files.length + '개를 내려받았습니다 (다운로드 폴더)');
          toast('PNG ' + files.length + '개를 내려받았습니다');
          done();
        });
      }
      var blob = zipStore(files);
      downloadBlob(blob, folder + '.zip');
      payImgMsg('✅ ' + folder + '.zip · ' + files.length + '개 (' + Math.max(1, Math.round(blob.size / 1024)) + 'KB)를 내려받았습니다');
      toast(folder + '.zip 을 내려받았습니다');
      done();
    }).catch(fail);
  }

  /* ══════════ 급여명세서 발송 (카톡·복사·메일) ══════════
     관리자·본부장·대표만 쓴다. 명세서 PNG 를 만들어
       · 휴대폰·앱 : Web Share 로 카톡에 이미지+문구 함께 보내기
       · PC       : PNG 를 클립보드에 넣어 카톡 대화창에 Ctrl+V
       · 메일     : 직원 이메일로 mailto 창을 열고 PNG 를 함께 저장(첨부용)
     보낸 기록(일시·방법)은 이 달·직원별로 한 건씩 두고 구글 시트에 함께 동기화한다. */
  var SEND_METHOD = { kakao: '카톡 공유', clip: '이미지 복사', png: '이미지 저장', mail: '메일', manual: '직접 발송' };

  function stampNow() {
    var d = new Date();
    return today() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  /* 이 달·직원의 발송 기록 — 한 건만 유지한다 */
  function sendRec(empId, ym) {
    return all().filter(function (i) { return i && i.kind === 'snd' && i.empId === empId && i.month === ym; })[0] || null;
  }
  function sendableEmps() {
    return viewEmps().filter(function (e) { return e.status !== '퇴직'; });
  }
  function markSent(empId, ym, method) {
    var old = sendRec(empId, ym);
    var data = {
      kind: 'snd', id: old ? old.id : ('snd-' + empId + '-' + ym),
      empId: empId, month: ym, at: stampNow(),
      method: method || 'manual', by: (me && (me.name || me.userId)) || ''
    };
    store.put(data);
    setTimeout(afterSendChange, 60);
    return data;
  }
  function clearSent(empId, ym) {
    var old = sendRec(empId, ym);
    if (!old) return;
    store.remove(old.id);
    setTimeout(afterSendChange, 60);
  }
  function afterSendChange() {
    renderPay();
    if ($('#modal-sendbox') && !$('#modal-sendbox').hidden) renderSendBox();
    paintSendOneStatus();
  }

  /* 보낼 문구 — 실수령액 포함 / 간단 인사 */
  function sendTextOf(e, ym, withAmount) {
    var c = calcPay(e, ym), co = setting.company || {}, adj = adjOf(e.id, ym) || {};
    var brand = String(co.name || '(주)경덕농수산');
    var body = (withAmount === false)
      ? fmtMonth(ym) + ' 급여명세서 보내 드립니다. 확인 부탁드립니다.'
      : fmtMonth(ym) + ' 급여명세서 보내 드립니다.\n· 지급일: ' + fmtDate(payDateOf(ym, adj)) + '\n· 실수령액: ' + won(c.net) + '원';
    return '[' + brand + '] ' + fmtMonth(ym) + ' 급여명세서\n' +
      e.name + ' 님, 안녕하세요.\n' + body +
      '\n\n궁금한 점은 회사로 연락 주세요. 감사합니다.\n※ 본인에게만 보내는 개인 급여 자료입니다.';
  }
  function mailtoOf(e, ym, txt) {
    var co = setting.company || {};
    var subject = '[' + String(co.name || '(주)경덕농수산') + '] ' + fmtMonth(ym) + ' 급여명세서 (' + e.name + ')';
    return 'mailto:' + encodeURIComponent(String(e.email || '').trim()) +
      '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(String(txt || ''));
  }
  function soMsg(t, isErr) {
    var el = $('#so-msg'); if (!el) return;
    el.textContent = t || '';
    el.className = 'note msg' + (isErr ? ' err' : '');
  }
  function copyPlain(txt, quiet) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { if (!quiet) toast('문구를 복사했습니다'); return true; },
        function () { fallbackCopy(txt, quiet); return false; });
    }
    fallbackCopy(txt, quiet); return Promise.resolve(true);
  }
  /* 명세서 PNG — 내려받기·공유에 쓸 Blob 과 File 을 함께 만든다.
     카톡 공유는 '누른 순간'에 불러야 하는 브라우저가 있어(아이폰·일부 크롬),
     발송 창을 열 때 미리 만들어 두고 누를 때는 그것을 바로 쓴다. */
  var sendBlobCache = {};
  /* ── 명세서 이미지 '한 달 한 장' 저장 기록 ──
     전송 버튼을 누를 때마다 PNG를 내려받으면 다운로드 폴더에 같은 파일이 계속 쌓인다.
     직원·귀속월마다 마지막으로 저장한 이미지의 지문(급여 내용)을 적어 두고, 같은 내용이면
     다시 내려받지 않는다. 급여 내역이 바뀌면 새 내용이므로 한 장 더 저장한다. */
  var IMG_SAVED_LS = 'hr.payslip.imgSaved.v1';
  function imgSavedMap() {
    try { var m = JSON.parse(localStorage.getItem(IMG_SAVED_LS) || '{}'); return (m && typeof m === 'object') ? m : {}; }
    catch (err) { return {}; }
  }
  function imgSavedKey(empId, ym) { return String(empId) + '|' + String(ym); }
  function slipSigOf(e, ym) {
    try {
      var c = calcPay(e, ym), adj = adjOf(e.id, ym) || {};
      var s = [ym, e.id, e.name, e.no || '', c.gross, c.taxable, c.ded, c.net,
               payDateOf(ym, adj), JSON.stringify(adj)].join('|');
      var h = 5381;
      for (var i = 0; i < s.length; i++) h = (((h << 5) + h) ^ s.charCodeAt(i)) >>> 0;
      return h.toString(36);
    } catch (err) { return '?'; }
  }
  function imgSavedRec(e, ym) {
    var r = imgSavedMap()[imgSavedKey(e.id, ym)];
    return (r && typeof r === 'object') ? r : null;
  }
  function imgSavedFresh(e, ym) {
    var r = imgSavedRec(e, ym);
    return !!(r && r.sig === slipSigOf(e, ym));
  }
  function markImgSaved(e, ym) {
    try {
      var m = imgSavedMap();
      m[imgSavedKey(e.id, ym)] = { sig: slipSigOf(e, ym), at: stampNow() };
      localStorage.setItem(IMG_SAVED_LS, JSON.stringify(m));
    } catch (err) { /* 저장 공간이 막혀 있으면 다음에 다시 시도한다 */ }
  }
  /* 자동 저장(공유 폴백·메일 첨부) — 같은 내용이면 이 달에 다시 내려받지 않는다 */
  function autoSaveSlipPng(e, ym, blob) {
    if (imgSavedFresh(e, ym)) return { skipped: true };
    downloadBlob(blob, pngNameOf(e, ym));
    markImgSaved(e, ym);
    return { skipped: false };
  }
  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      try {
        var fr = new FileReader();
        fr.onload = function () { var s = String(fr.result || ''); var k = s.indexOf(','); res(k >= 0 ? s.slice(k + 1) : s); };
        fr.onerror = function () { rej(fr.error || new Error('이미지를 읽지 못했습니다')); };
        fr.readAsDataURL(blob);
      } catch (err) { rej(err); }
    });
  }
  /* 경덕 앱(WebView)의 파일 공유 다리 — 새 버전 앱에만 있다 */
  function nativeShareImage() {
    var a = window.KdwApp;
    return (a && typeof a.shareImage === 'function') ? a : null;
  }
  function canWebShareFile(f) {
    try {
      return !!(f && f.file && navigator.share && typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [f.file] }));
    } catch (err) { return false; }
  }
  function canWebShareAnyFile() {
    try {
      return !!(navigator.share && typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }));
    } catch (err) { return false; }
  }
  function sendHintHtml() {
    if (nativeShareImage() || canWebShareAnyFile()) {
      return '💬 카톡으로 바로 보내기 = 명세서 <b>이미지</b>를 카톡으로 공유하고 <b>문구는 클립보드에 복사</b>해 둡니다. 카톡 대화방에서 이미지를 보낸 뒤 입력창을 길게 눌러 문구를 붙여넣으세요. PC 에서는 <b>📋 이미지 복사</b> 후 채팅창에 Ctrl+V 하세요.';
    }
    if (window.KdwApp) {
      return '💬 카톡으로 바로 보내기 = 설치된 앱 버전에서는 이미지를 직접 공유하지 못해, 명세서 <b>이미지를 한 달에 한 장</b>만 저장(다운로드 폴더)하고 <b>문구는 클립보드에 복사</b>해 둡니다. 카톡에서 사진을 골라 보내고 문구는 붙여넣기 하세요. 앱을 새 버전으로 업데이트하면 이미지가 카톡으로 바로 공유됩니다.';
    }
    return '💬 카톡으로 바로 보내기 = 이 화면은 이미지 파일을 직접 공유하지 못해, 명세서 <b>이미지를 한 달에 한 장</b>만 저장하고 <b>문구를 복사</b>해 둡니다. PC 에서는 <b>📋 이미지 복사</b> 후 카톡 대화창에 Ctrl+V 하세요.';
  }
  function slipBlobFile(e, ym) {
    var key = e.id + '|' + ym;
    if (sendBlobCache[key]) return Promise.resolve(sendBlobCache[key]);
    return renderSlipPng(e, ym).then(function (blob) {
      var file = null;
      try { file = new File([blob], pngNameOf(e, ym), { type: 'image/png' }); } catch (err) { file = null; }
      var out = { blob: blob, file: file };
      sendBlobCache[key] = out;
      return out;
    });
  }

  /* ── 발송 도우미(여러 직원) ── */
  function openSendBox() {
    if (isReadOnlyHr()) { toast('발송은 관리자·본부장·대표만 할 수 있습니다', true); return; }
    if (!setting) return;
    $('#sb-title').textContent = '💬 급여명세서 발송 · ' + fmtMonth(payMonth);
    if ($('#sb-only-unsent')) $('#sb-only-unsent').checked = false;
    renderSendBox();
    $('#modal-sendbox').hidden = false;
  }
  function renderSendBox() {
    var ym = payMonth;
    var list = sendableEmps();
    var sent = list.filter(function (e) { return !!sendRec(e.id, ym); });
    $('#sb-cnt').textContent = '발송 ' + sent.length + ' / ' + list.length + '명';
    $('#sb-month-note').innerHTML = fmtMonth(ym) + ' 명세서를 ' + (sent.length === list.length && list.length ? '<b>모두 보냈습니다</b>' : '보낼 수 있습니다') +
      ' · 보낸 기록은 이 달·직원별로 저장됩니다.';
    var onlyUnsent = !!($('#sb-only-unsent') || {}).checked;
    var rows = onlyUnsent ? list.filter(function (e) { return !sendRec(e.id, ym); }) : list;
    $('#sb-list').innerHTML = rows.map(function (e) {
      var r = sendRec(e.id, ym);
      var sub = r ? (esc(r.at) + ' · ' + esc(SEND_METHOD[r.method] || r.method) + (r.by ? ' · ' + esc(r.by) : ''))
        : (e.email ? esc(e.email) : '이메일 없음 · 카톡·이미지로 보내세요');
      return '<div class="send-row" data-sbrow="' + esc(e.id) + '">' +
        '<div class="tx"><div class="nmline"><b>' + esc(e.name) + '</b>' +
        (r ? '<span class="badge">발송완료</span>' : '<span class="badge gray">미발송</span>') +
        '<span class="mini" style="margin:0">' + esc((e.dept || '') + ' ' + (e.rank || '')) + '</span></div>' +
        '<span class="mini">' + sub + '</span></div>' +
        '<button class="btn sm ' + (r ? 'gray' : 'soft') + '" type="button" data-sbgo="' + esc(e.id) + '">' + (r ? '다시 보내기' : '보내기') + '</button>' +
        '</div>';
    }).join('') || '<div class="empty">' + (onlyUnsent ? '모두 보냈습니다. 🎉' : '보낼 직원이 없습니다.') + '</div>';
    var seq = $('#sb-seq');
    if (seq) seq.disabled = sent.length === list.length;
  }

  /* ── 한 사람 발송 ── */
  function openSendOne(empId, ym, queue, at) {
    if (isReadOnlyHr()) { toast('발송은 관리자·본부장·대표만 할 수 있습니다', true); return; }
    var e = empById(empId);
    if (!e) return;
    sendEmpId = empId; sendMonth = ym || payMonth;
    sendQueue = queue || []; sendQueueAt = at || 0;
    var c = calcPay(e, sendMonth);
    $('#so-title').textContent = '💬 ' + e.name + ' · ' + fmtMonth(sendMonth) + ' 명세서';
    $('#so-who').innerHTML = '<div class="dl">' +
      '<dt>성명</dt><dd><b>' + esc(e.name) + '</b> <span class="mini">' + esc((e.dept || '') + ' ' + (e.rank || '')) + '</span></dd>' +
      '<dt>귀속월</dt><dd>' + esc(fmtMonth(sendMonth)) + ' · 실수령 <b>' + won(c.net) + '원</b></dd>' +
      '<dt>연락처</dt><dd>' + esc(e.phone || '없음') + '</dd>' +
      '<dt>이메일</dt><dd>' + (e.email ? esc(e.email) : '<span class="mini">없음 · 메일로 보내려면 직원 정보에 넣어 주세요</span>') + '</dd></div>';
    $('#so-text').value = sendTextOf(e, sendMonth, true);
    soMsg('');
    $('#so-hint').innerHTML = sendHintHtml();
    paintSendOneStatus();
    paintSendQueue();
    $('#modal-sendone').hidden = false;
    /* 누를 때 바로 공유할 수 있게 명세서 그림을 미리 만든다 */
    slipBlobFile(e, sendMonth).catch(function () { /* 실패하면 누를 때 다시 시도한다 */ });
  }
  function paintSendQueue() {
    var b = $('#so-next'); if (!b) return;
    var more = sendQueue.length > sendQueueAt + 1;
    b.hidden = !more;
    if (more) b.textContent = '다음 직원 (' + (sendQueueAt + 2) + '/' + sendQueue.length + ')';
  }
  function paintSendOneStatus() {
    var box = $('#so-status'); if (!box) return;
    if (!sendEmpId) { box.innerHTML = ''; return; }
    var r = sendRec(sendEmpId, sendMonth);
    if (!r) { box.innerHTML = '<p class="mini" style="margin:8px 0 0">아직 발송 기록이 없습니다.</p>'; return; }
    box.innerHTML = '<div class="sentbox">✅ <b>발송완료</b> ' + esc(r.at) + ' · ' + esc(SEND_METHOD[r.method] || r.method) +
      (r.by ? ' · ' + esc(r.by) : '') +
      '<button class="btn sm gray" type="button" id="so-clear">기록 지우기</button></div>';
    var b = $('#so-clear');
    if (b) b.onclick = function () { clearSent(sendEmpId, sendMonth); soMsg('발송 기록을 지웠습니다'); };
  }

  /* ① 휴대폰·앱 — 카톡으로 바로(이미지 파일만 공유 · 문구는 클립보드에 복사)
     카톡은 이미지 파일과 글을 함께 넘기면 글만 받고 이미지를 빠뜨릴 때가 있어,
     문구는 클립보드에 복사해 두고 이미지 파일만 공유한다. 파일 공유가 안 되는 화면에서는
     문구만 카톡으로 보내지 않고, 명세서 이미지를 한 달에 한 장만 저장 + 문구 복사로 준비한다. */
  function sendShare() {
    var e = empById(sendEmpId); if (!e) return;
    var txt = ($('#so-text').value || '').trim();
    if (!window.KDWPDF || !window.KDWPDF.render) { soMsg('그림 도구를 불러오지 못했습니다', true); return; }
    soMsg('명세서 이미지를 만드는 중…');
    /* 누른 순간 바로 복사해 둔다(만드는 데 시간이 걸려도 복사 권한이 유지되도록) */
    var copied = copyPlain(txt, true);
    slipBlobFile(e, sendMonth).then(function (f) {
      var app = nativeShareImage();
      if (app) {
        /* 새 경덕 앱: 앱이 이미지를 임시 파일로 만들어 공유 시트를 띄우고 문구는 클립보드에 넣는다 */
        return blobToBase64(f.blob).then(function (b64) {
          app.shareImage(pngNameOf(e, sendMonth), 'image/png', b64, txt);
          markSent(sendEmpId, sendMonth, 'kakao');
          soMsg('✅ 명세서 이미지를 카톡 등으로 공유합니다 · 문구는 클립보드에 복사해 두었습니다 (카톡 입력창에 붙여넣기)');
        });
      }
      if (canWebShareFile(f)) {
        /* 휴대폰 브라우저: 이미지 파일만 넘긴다(text 를 함께 넘기면 카톡이 이미지를 빠뜨림) */
        return copied.then(function () {
          return navigator.share({ files: [f.file] }).then(function () {
            markSent(sendEmpId, sendMonth, 'kakao');
            soMsg('✅ 명세서 이미지를 공유했습니다 · 문구는 클립보드에 복사해 두었습니다 (카톡 입력창에 붙여넣기)');
          });
        });
      }
      /* 이 화면(예전 앱 버전 포함)은 이미지 파일을 직접 공유하지 못한다 — 문구만 보내지 않는다 */
      return copied.then(function () {
        var saved = autoSaveSlipPng(e, sendMonth, f.blob);
        soMsg((saved.skipped
          ? '이 달 명세서 이미지는 이미 저장해 두었습니다 · 문구는 클립보드에 복사했습니다'
          : '명세서 이미지를 저장하고 문구를 복사했습니다 · 카톡에서 사진을 골라 보내고 문구는 붙여넣기 하세요') +
          (window.KdwApp ? ' (앱을 새 버전으로 업데이트하면 카톡으로 이미지가 바로 공유됩니다)' : ''));
      });
    }).catch(function (err) {
      var s = String((err && err.name) || err || '');
      if (/Abort/i.test(s)) { soMsg('공유를 취소했습니다 · 보낸 기록은 남기지 않았습니다'); return; }
      if (/NotAllowed|not allowed/i.test(String((err && err.message) || ''))) {
        soMsg('공유 창을 열지 못했습니다 · 한 번 더 눌러 주세요 (명세서 그림은 이미 만들어 두었습니다)', true);
        return;
      }
      soMsg('공유하지 못했습니다 · ' + K.errText(err), true);
    });
  }

  /* ② PC — PNG 클립보드 복사(카톡 Ctrl+V). 복사가 되면 파일은 따로 저장하지 않는다 */
  function sendClip() {
    var e = empById(sendEmpId); if (!e) return;
    if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) {
      soMsg('이 브라우저는 이미지 복사를 지원하지 않습니다 · [🖼️ 이미지 저장]으로 저장해 카톡에 올려 주세요', true);
      return;
    }
    soMsg('명세서 이미지를 만드는 중…');
    slipBlobFile(e, sendMonth).then(function (f) {
      return navigator.clipboard.write([new ClipboardItem({ 'image/png': f.blob })]).then(function () {
        markSent(sendEmpId, sendMonth, 'clip');
        soMsg('✅ 이미지를 복사했습니다 · 카톡 대화창에서 Ctrl+V 로 붙여넣으세요');
      });
    }).catch(function (err) {
      soMsg('이미지를 복사하지 못했습니다 · [🖼️ 이미지 저장]으로 저장해 카톡에 올려 주세요 (' + K.errText(err) + ')', true);
    });
  }

  /* ③ PNG 파일로 저장 — 사용자가 직접 누른 저장은 항상 저장한다 */
  function sendPng() {
    var e = empById(sendEmpId); if (!e) return;
    soMsg('명세서 이미지를 만드는 중…');
    slipBlobFile(e, sendMonth).then(function (f) {
      var again = imgSavedFresh(e, sendMonth);
      downloadBlob(f.blob, pngNameOf(e, sendMonth));
      markImgSaved(e, sendMonth);
      soMsg('🖼️ ' + pngNameOf(e, sendMonth) + (again ? ' 를 다시 저장했습니다' : ' 를 저장했습니다') +
        ' · 카톡에 올려 보낸 뒤 [✅ 발송완료 표시]를 눌러 주세요');
    }).catch(function (err) { soMsg('이미지를 저장하지 못했습니다 · ' + K.errText(err), true); });
  }

  /* ④ 이메일 — mailto 로 열고 PNG 를 함께 저장(첨부용 · 한 달에 한 장) */
  function sendMail() {
    var e = empById(sendEmpId); if (!e) return;
    if (!String(e.email || '').trim()) {
      soMsg('직원 정보에 이메일이 없습니다 · 인사 탭에서 이 직원의 [이메일]을 넣어 주세요', true);
      return;
    }
    var txt = ($('#so-text').value || '').trim();
    soMsg('메일 창을 여는 중…');
    var a = document.createElement('a');
    a.href = mailtoOf(e, sendMonth, txt); a.rel = 'noopener';
    document.body.appendChild(a);
    try { a.click(); } catch (err) { /* 메일 앱이 없으면 조용히 */ }
    setTimeout(function () { a.remove(); }, 800);
    markSent(sendEmpId, sendMonth, 'mail');
    slipBlobFile(e, sendMonth).then(function (f) {
      var saved = autoSaveSlipPng(e, sendMonth, f.blob);
      soMsg('✅ 메일 창을 열었습니다 · ' + (saved.skipped
        ? '명세서 이미지는 이 달에 이미 저장해 두었습니다'
        : '명세서 이미지를 저장했습니다(한 달에 한 장)') +
        ' · 메일 창에서 📎로 PNG를 첨부해 보내 주세요');
    }).catch(function () {
      soMsg('✅ 메일 창을 열었습니다 · 메일 창에서 📎로 명세서 이미지를 첨부해 보내 주세요 ([🖼️ 이미지 저장]으로 받을 수 있습니다)');
    });
  }

  /* ── 급여 탭 안내 줄 ── */
  function paintSendBar() {
    var box = $('#pay-sendbar'); if (!box) return;
    if (isReadOnlyHr() || !setting) { box.hidden = true; return; }
    box.hidden = false;
    var list = sendableEmps();
    var sent = list.filter(function (e) { return !!sendRec(e.id, payMonth); });
    var cnt = $('#pay-send-cnt');
    if (cnt) cnt.textContent = '발송 ' + sent.length + ' / ' + list.length + '명';
    var note = $('#pay-send-note');
    if (!note) return;
    if (!list.length) note.innerHTML = '직원을 먼저 등록해 주세요.';
    else if (sent.length === list.length) note.innerHTML = '✅ 이 달 명세서를 <b>모두 보냈습니다</b>. 다시 보내려면 <b>💬 명세서 발송</b>을 누르세요.';
    else note.innerHTML = '카톡·이미지 복사·메일로 보낼 수 있습니다. 보낸 기록은 시트에 함께 저장됩니다.' +
      (sent.length ? ' 아직 <b>' + (list.length - sent.length) + '명</b>이 남았습니다.' : '');
  }

  /* ── 세금 ── */
  function taxSummary(ym) {
    var list = viewEmps().filter(function (e) { return e.status !== '퇴직'; });
    var p = (setting.pay) || DEF_SET().pay;
    var r = p.rates || {};
    var t = {
      n: 0, gross: 0, exempt: 0, taxable: 0, incomeTax: 0, localTax: 0,
      np: 0, hi: 0, ltc: 0, ei: 0,
      npE: 0, hiE: 0, ltcE: 0, eiE: 0, eiStab: 0
    };
    list.forEach(function (e) {
      var c = calcPay(e, ym);
      t.n++;
      t.gross += c.gross; t.exempt += c.exempt; t.taxable += c.taxable;
      t.incomeTax += amtOf(c, 'D005'); t.localTax += amtOf(c, 'D006');
      t.np += amtOf(c, 'D001'); t.hi += amtOf(c, 'D002'); t.ltc += amtOf(c, 'D003'); t.ei += amtOf(c, 'D004');
      t.npE += Math.round(c.taxable * (Number(r.np) || 0) / 100);
      t.hiE += Math.round(c.taxable * (Number(r.hi) || 0) / 100);
      t.ltcE += Math.round(c.taxable * (Number(r.hi) || 0) / 100 * (Number(r.ltc) || 0) / 100);
      t.eiE += Math.round(c.taxable * (Number(r.eie) || 0) / 100);
      t.eiStab += Math.round(c.taxable * (Number(r.eis) || 0) / 100);
    });
    t.workerIns = t.np + t.hi + t.ltc + t.ei;
    t.employer = t.npE + t.hiE + t.ltcE + t.eiE + t.eiStab;
    return t;
  }
  function renderTax() {
    /* 전체 열람 권한이 없는 직원에게는 세금 자료를 그리지 않는다 (2026-12-05) */
    if (!canViewAllHr()) {
      ['#tax-month-box', '#tax-year-table', '#tax-emp-table'].forEach(function (sel) {
        var el = $(sel); if (el) el.innerHTML = '';
      });
      return;
    }
    var ym = taxMonth;
    var t = taxSummary(ym);
    var rows = [
      ['신고 인원', t.n + '명'],
      ['총 지급액', won(t.gross) + '원'],
      ['비과세액', won(t.exempt) + '원'],
      ['과세표준 (과세 급여)', won(t.taxable) + '원'],
      ['소득세', won(t.incomeTax) + '원'],
      ['지방소득세', won(t.localTax) + '원'],
      ['국민연금 (근로자 / 사업주)', won(t.np) + ' / ' + won(t.npE) + '원'],
      ['건강보험 (근로자 / 사업주)', won(t.hi) + ' / ' + won(t.hiE) + '원'],
      ['장기요양 (근로자 / 사업주)', won(t.ltc) + ' / ' + won(t.ltcE) + '원'],
      ['고용보험 (근로자 / 사업주)', won(t.ei) + ' / ' + won(t.eiE + t.eiStab) + '원'],
      ['4대보험 근로자 합계', won(t.workerIns) + '원'],
      ['4대보험 사업주 합계', won(t.employer) + '원'],
      ['원천세 합계 (소득세+지방소득세)', won(t.incomeTax + t.localTax) + '원']
    ];
    $('#tax-month-box').innerHTML = '<div class="dl">' + rows.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd><b>' + esc(r[1]) + '</b></dd>';
    }).join('') + '</div>';

    var year = String(taxMonth).slice(0, 4);
    var head = '<thead><tr><th>월</th><th>인원</th><th>총지급</th><th>과세표준</th><th>소득세</th><th>지방세</th><th>4대보험(근로)</th><th>4대보험(사업주)</th></tr></thead>';
    var body = '', sum = { gross: 0, taxable: 0, incomeTax: 0, localTax: 0, workerIns: 0, employer: 0 };
    var limitYm = thisMonth();
    for (var m = 1; m <= 12; m++) {
      var ym2 = year + '-' + pad2(m);
      if (ym2 > limitYm) {
        body += '<tr><td style="text-align:left">' + m + '월</td><td colspan="7" style="text-align:center;color:var(--muted)">아직 지나지 않은 달</td></tr>';
        continue;
      }
      var s = taxSummary(ym2);
      sum.gross += s.gross; sum.taxable += s.taxable; sum.incomeTax += s.incomeTax;
      sum.localTax += s.localTax; sum.workerIns += s.workerIns; sum.employer += s.employer;
      body += '<tr' + (ym2 === taxMonth ? ' class="total"' : '') + '><td style="text-align:left">' + m + '월</td><td>' + s.n + '</td><td>' + won(s.gross) +
        '</td><td>' + won(s.taxable) + '</td><td>' + won(s.incomeTax) + '</td><td>' + won(s.localTax) +
        '</td><td>' + won(s.workerIns) + '</td><td>' + won(s.employer) + '</td></tr>';
    }
    body += '<tr class="total"><td style="text-align:left">합계</td><td></td><td>' + won(sum.gross) + '</td><td>' + won(sum.taxable) +
      '</td><td>' + won(sum.incomeTax) + '</td><td>' + won(sum.localTax) + '</td><td>' + won(sum.workerIns) + '</td><td>' + won(sum.employer) + '</td></tr>';
    $('#tax-year-table').innerHTML = head + '<tbody>' + body + '</tbody>';
    renderTaxEmp(year);
  }
  function yearEmpRows(year) {
    var limitYm = thisMonth();
    var out = [];
    viewEmps().filter(function (e) { return e.status !== '퇴직'; }).forEach(function (e) {
      var t = { emp: e, gross: 0, exempt: 0, taxable: 0, incomeTax: 0, localTax: 0, ins: 0, net: 0 };
      for (var m = 1; m <= 12; m++) {
        var ym = year + '-' + pad2(m);
        if (ym > limitYm) break;
        var c = calcPay(e, ym);
        t.gross += c.gross; t.exempt += c.exempt; t.taxable += c.taxable;
        t.incomeTax += amtOf(c, 'D005'); t.localTax += amtOf(c, 'D006');
        t.ins += insuranceTotal(c); t.net += c.net;
      }
      out.push(t);
    });
    return out;
  }
  function renderTaxEmp(year) {
    var rows = yearEmpRows(year);
    var head = '<thead><tr><th>성명</th><th>부서</th><th>지급총액</th><th>비과세</th><th>과세표준</th><th>소득세</th><th>지방소득세</th><th>4대보험(근로)</th><th>차감지급액</th></tr></thead>';
    var sum = { gross: 0, exempt: 0, taxable: 0, incomeTax: 0, localTax: 0, ins: 0, net: 0 };
    var body = rows.map(function (t) {
      Object.keys(sum).forEach(function (k) { sum[k] += t[k]; });
      return '<tr><td style="text-align:left">' + esc(t.emp.name) + '</td><td style="text-align:left">' + esc(t.emp.dept || '') + '</td>' +
        '<td>' + won(t.gross) + '</td><td>' + won(t.exempt) + '</td><td>' + won(t.taxable) + '</td>' +
        '<td>' + won(t.incomeTax) + '</td><td>' + won(t.localTax) + '</td><td>' + won(t.ins) + '</td><td class="net">' + won(t.net) + '</td></tr>';
    }).join('');
    if (!rows.length) body = '<tr><td colspan="9" style="padding:20px;color:var(--muted)">직원을 먼저 등록해 주세요.</td></tr>';
    else body += '<tr class="total"><td>합계</td><td></td><td>' + won(sum.gross) + '</td><td>' + won(sum.exempt) + '</td><td>' + won(sum.taxable) +
      '</td><td>' + won(sum.incomeTax) + '</td><td>' + won(sum.localTax) + '</td><td>' + won(sum.ins) + '</td><td class="net">' + won(sum.net) + '</td></tr>';
    $('#tax-emp-table').innerHTML = head + '<tbody>' + body + '</tbody>';
  }

  function fillEmpSelects() {
    var list = viewEmps();
    if (attEmp && !list.some(function (e) { return e.id === attEmp; })) attEmp = '';
    var cur = $('#att-emp').value;
    $('#att-emp').innerHTML = '<option value="">전체 직원</option>' + list.map(function (e) {
      return '<option value="' + esc(e.id) + '">' + esc(e.name + (e.dept ? ' · ' + e.dept : '')) + '</option>';
    }).join('');
    $('#att-emp').value = list.some(function (e) { return e.id === cur; }) ? cur : (attEmp || '');
  }
  function renderDatalists() {
    var depts = {}, ranks = {};
    emps().forEach(function (e) { if (e.dept) depts[e.dept] = 1; if (e.rank) ranks[e.rank] = 1; });
    $('#dept-list').innerHTML = Object.keys(depts).map(function (d) { return '<option value="' + esc(d) + '">'; }).join('');
    $('#rank-list').innerHTML = Object.keys(ranks).map(function (d) { return '<option value="' + esc(d) + '">'; }).join('');
  }

  /* ══════════ 직원 정보 ══════════ */
  function openEmp(id) {
    editId = id || null;
    var e = id ? empById(id) : null;
    $('#emp-title').textContent = e ? (e.name + ' · 직원 정보') : '새 직원';
    $('#e-name').value = e ? e.name || '' : '';
    $('#e-no').value = e ? e.no || '' : '';
    $('#e-dept').value = e ? e.dept || '' : '';
    $('#e-rank').value = e ? e.rank || '' : '';
    $('#e-hire').value = e ? e.hire || '' : today();
    $('#e-status-f').value = e ? e.status || '재직' : '재직';
    $('#e-emptype').value = e ? e.empType || '정규' : '정규';
    $('#e-phone').value = e ? e.phone || '' : '';
    $('#e-email').value = e ? e.email || '' : '';
    $('#e-birth').value = e ? e.birth || '' : '';
    $('#e-base').value = e ? won(e.basePay || 0) : '';
    $('#e-car').value = e && e.carPay ? won(e.carPay) : '';
    $('#e-meal').value = e ? won(e.mealPay || 0) : '200,000';
    $('#e-penbase').value = e && e.pensionBase ? won(e.pensionBase) : '';
    $('#e-dep').value = e ? (e.dependents || 1) : 1;
    $('#e-rrn').value = e ? e.rrn || '' : '';
    $('#e-memo').value = e ? e.memo || '' : '';
    $('#e-leave-adj').value = e && e.leaveAdj ? e.leaveAdj : '';
    $('#e-leave-note').value = e && e.leaveNote ? e.leaveNote : '';
    $('#e-leave-init').value = e && e.leaveUsedInit ? e.leaveUsedInit : '';
    $('#e-worktype').innerHTML = (setting.templates || []).map(function (t) {
      return '<option value="' + esc(t.id) + '">' + esc(t.name + ' (' + t.in + '~' + t.out + ', 휴게 ' + t.breakMin + '분)') + '</option>';
    }).join('');
    $('#e-worktype').value = e ? (e.workType || 'tpl-basic') : 'tpl-basic';
    /* 조회 전용 계정: 칸은 읽기만, 저장·삭제 버튼은 숨김 (증명서 발급은 그대로) */
    var ro = isReadOnlyHr();
    $('#emp-del').hidden = !e || ro;
    $('#emp-save').hidden = ro;
    var foot = $('#emp-save') && $('#emp-save').parentNode;
    if (foot) foot.hidden = ro;
    $$('#modal-emp .sheet-body .inp').forEach(function (f) {
      if (f.tagName === 'SELECT') f.disabled = ro; else f.readOnly = ro;
    });
    $('#emp-leave').innerHTML = e ? leaveBox(e) : '<p class="mini">입사일을 넣으면 연차가 자동으로 계산됩니다.</p>';
    $('#emp-hist').innerHTML = e ? histBox(e.id) : '<p class="mini">저장하면 여기에 이력이 쌓입니다.</p>';
    $('#modal-emp').hidden = false;
    setTimeout(function () { if (!e) $('#e-name').focus(); }, 120);
  }
  function leaveBox(e) {
    var lv = leaveInfo(e, thisMonth());
    return '<div class="dl" style="margin:0">' +
      '<dt>발생</dt><dd><b>' + leaveDays(lv.granted) + '일</b> <span class="mini">' + esc(lv.basis) +
      (lv.adj ? ' · 조정 ' + (lv.adj > 0 ? '+' : '') + lv.adj + '일' : '') + '</span></dd>' +
      '<dt>누적 사용</dt><dd><b>' + leaveDays(lv.used) + '일</b> <span class="mini">올해 1월~이번 달 연차·반차' +
      (lv.initUsed ? ' · 초기 ' + leaveDays(lv.initUsed) + '일 포함' : '') + '</span></dd>' +
      '<dt>잔여</dt><dd><b style="color:var(--brand-dark);font-size:15px">' + leaveDays(lv.left) + '일</b></dd>' +
      '<dt>부여 기간</dt><dd class="mini">' + fmtDate(lv.start) + ' ~ ' + fmtDate(addDays(lv.end, -1)) + '</dd></div>';
  }
  function histBox(id) {
    var h = histOf(id).slice(0, 12);
    if (!h.length) return '<p class="mini">아직 변경 이력이 없습니다.</p>';
    return h.map(function (x) {
      return '<div class="h"><div class="d">' + esc(fmtDate(x.at)) + ' · ' + esc(x.byText || '') + '</div>' +
        '<b>' + esc(fieldLabel(x.field)) + '</b> ' + esc(x.before || '-') + ' → <b>' + esc(x.after || '-') + '</b>' +
        '</div>';
    }).join('');
  }
  function fieldLabel(f) {
    return { dept: '부서', rank: '직급', basePay: '기본급', carPay: '자가운전보조금', mealPay: '식대', workType: '근무유형', empType: '고용형태', status: '상태', name: '성명', joined: '입사' }[f] || f;
  }
  function saveEmp() {
    if (isReadOnlyHr()) { toast('조회 전용입니다 · 직원 정보는 관리자만 고칠 수 있습니다', true); return; }
    var name = $('#e-name').value.trim();
    if (!name) { toast('성명을 넣어 주세요', true); $('#e-name').focus(); return; }
    var old = editId ? empById(editId) : null;
    var data = {
      kind: 'emp', name: name,
      no: $('#e-no').value.trim(),
      dept: $('#e-dept').value.trim(),
      rank: $('#e-rank').value.trim(),
      hire: $('#e-hire').value,
      status: $('#e-status-f').value,
      empType: $('#e-emptype').value,
      workType: $('#e-worktype').value,
      phone: $('#e-phone').value.trim(),
      email: $('#e-email').value.trim(),
      birth: $('#e-birth').value,
      rrn: $('#e-rrn').value.trim(),
      basePay: num($('#e-base').value),
      carPay: num($('#e-car').value),
      mealPay: num($('#e-meal').value),
      pensionBase: num($('#e-penbase').value),
      dependents: Math.max(1, num($('#e-dep').value) || 1),
      memo: $('#e-memo').value.trim(),
      leaveAdj: num($('#e-leave-adj').value),
      leaveNote: $('#e-leave-note').value.trim(),
      leaveUsedInit: num($('#e-leave-init').value)
    };
    var id = old ? old.id : K.uid('emp');
    data.id = id;
    var changes = [];
    if (old) {
      ['dept', 'rank', 'basePay', 'carPay', 'mealPay', 'workType', 'empType', 'status', 'name'].forEach(function (f) {
        var a = old[f], b = data[f];
        if (f === 'basePay' || f === 'mealPay' || f === 'carPay') { a = num(a); b = num(b); }
        if (String(a == null ? '' : a) !== String(b == null ? '' : b)) changes.push({ field: f, before: a, after: b });
      });
    }
    store.put(data).then(function () {
      if (!changes.length && !old) {
        changes.push({ field: 'joined', before: '', after: data.name + ' 입사 ' + fmtDate(data.hire) });
      }
      changes.forEach(function (c) {
        store.put({
          kind: 'hist', id: K.uid('h'), empId: id, at: today(),
          field: c.field,
          before: (c.field === 'basePay' || c.field === 'mealPay') ? (c.before ? won(c.before) + '원' : '') : String(c.before == null ? '' : c.before),
          after: (c.field === 'basePay' || c.field === 'mealPay') ? (c.after ? won(c.after) + '원' : '') : String(c.after == null ? '' : c.after),
          byText: (me && (me.name || me.userId)) || ''
        });
      });
      $('#modal-emp').hidden = true;
      toast(old ? '저장했습니다' : '직원을 추가했습니다');
      renderAll();
    });
  }
  function deleteEmp() {
    if (!editId) return;
    if (isReadOnlyHr()) { toast('조회 전용입니다 · 직원 삭제는 관리자만 할 수 있습니다', true); return; }
    var e = empById(editId);
    confirmAsk('직원 삭제', '<b>' + esc(e.name) + '</b> 직원과 이 직원의 근태·급여 조정 기록을 지웁니다.<br>지운 기록은 되살릴 수 없습니다.', '삭제').then(function (ok) {
      if (!ok) return;
      all().filter(function (i) { return i && i.empId === editId; }).forEach(function (i) { store.remove(i.id); });
      store.remove(editId);
      $('#modal-emp').hidden = true;
      toast('삭제했습니다');
      renderAll();
    });
  }

  /* ══════════ 근태 기록 ══════════ */
  function openAtt(empId, date) {
    var e = empById(empId);
    if (!e) return;
    attCell = { empId: empId, date: date };
    var r = recOf(empId, date);
    var t = tplOf(e);
    $('#att-title').textContent = e.name + ' · ' + fmtDateKo(date) + ' (' + WD[wdOf(date)] + ')';
    $('#a-type').value = r ? r.type : (wdOf(date) === 0 || wdOf(date) === 6 ? 'holiday' : 'normal');
    $('#a-in').value = r ? (r.in || '') : (t.in || '');
    $('#a-out').value = r ? (r.out || '') : (t.out || '');
    $('#a-note').value = r ? (r.note || '') : '';
    $('#att-del').hidden = !r;
    attCalcNote();
    $('#modal-att').hidden = false;
  }
  function attCalcNote() {
    var d = dayCalc(empById(attCell.empId), {
      type: $('#a-type').value, in: $('#a-in').value, out: $('#a-out').value
    });
    $('#a-calc').innerHTML = '근무 <b>' + (Math.round(d.worked / 6) / 10) + '시간</b>' +
      (d.ot ? ' · 연장 <b>' + (Math.round(d.ot / 6) / 10) + '시간</b>' : '') +
      (d.night ? ' · 야간 <b>' + (Math.round(d.night / 6) / 10) + '시간</b>' : '') +
      (d.hol ? ' · 휴일 <b>' + (Math.round(d.hol / 6) / 10) + '시간</b>' : '') +
      (d.late ? ' · 지각 ' + d.late + '분' : '') + (d.early ? ' · 조퇴 ' + d.early + '분' : '');
  }
  function saveAtt() {
    if (!attCell) return;
    var type = $('#a-type').value;
    var inV = $('#a-in').value, outV = $('#a-out').value;
    var rec = recOf(attCell.empId, attCell.date);
    var data = {
      kind: 'att', empId: attCell.empId, date: attCell.date, type: type,
      in: inV, out: outV, note: $('#a-note').value.trim()
    };
    if (rec) data.id = rec.id; else data.id = K.uid('att');
    store.put(data).then(function () {
      $('#modal-att').hidden = true;
      renderAtt();
      if (!$('#view-pay').hidden) renderPay();
      toast('근태를 저장했습니다');
    });
  }
  function deleteAtt() {
    if (!attCell) return;
    var rec = recOf(attCell.empId, attCell.date);
    if (!rec) { $('#modal-att').hidden = true; return; }
    store.remove(rec.id);
    $('#modal-att').hidden = true;
    renderAtt();
    toast('기록을 지웠습니다');
  }
  function fillMonth() {
    var ym = attMonth;
    var list = attEmp ? [empById(attEmp)].filter(Boolean) : viewEmps().filter(function (e) { return e.status === '재직'; });
    confirmAsk('평일 정상 근무 채우기', fmtMonth(ym) + ' 평일(월~금)에 <b>' + list.length + '명</b>의 정상 근무를 채웁니다.<br>이미 기록이 있는 날은 건드리지 않습니다.', '채우기').then(function (ok) {
      if (!ok) return;
      var n = 0;
      list.forEach(function (e) {
        var t = tplOf(e);
        var days = monthDays(ym);
        for (var d = 1; d <= days; d++) {
          var iso = dateOf(ym, d);
          if ((t.weekdays || [1, 2, 3, 4, 5]).indexOf(wdOf(iso)) < 0) continue;
          if (e.hire && iso < e.hire) continue;
          if (recOf(e.id, iso)) continue;
          store.put({ kind: 'att', id: K.uid('att'), empId: e.id, date: iso, type: 'normal', in: t.in, out: t.out, note: '' });
          n++;
        }
      });
      setTimeout(function () { renderAtt(); toast(n + '건 채웠습니다'); }, 350);
    });
  }
  function clearMonth() {
    var list = attEmp ? [empById(attEmp)].filter(Boolean) : viewEmps();
    confirmAsk('이 달 기록 지우기', fmtMonth(attMonth) + ' <b>' + (attEmp ? empById(attEmp).name : '전체 직원') + '</b>의 근태 기록을 모두 지웁니다.<br>되살릴 수 없습니다.', '지우기').then(function (ok) {
      if (!ok) return;
      var ids = {};
      list.forEach(function (e) { ids[e.id] = 1; });
      atts().forEach(function (r) {
        if (ids[r.empId] && String(r.date).slice(0, 7) === attMonth) store.remove(r.id);
      });
      setTimeout(function () { renderAtt(); toast('지웠습니다'); }, 350);
    });
  }

  /* ══════════ 급여명세서 ══════════ */
  var STD_DED = ['np', 'hi', 'ltc', 'eiw', 'tax', 'ltax'];
  function itemAuto(code) {
    var hit = (setting.items || []).filter(function (x) { return x.code === code; })[0];
    return hit ? (hit.auto || '') : '';
  }
  /* 지급일 — 명세서에서 따로 정한 날이 있으면 그것, 없으면 설정의 지급일(다음 달 N일) */
  function payDateOf(ym, adj) {
    if (adj && adj.payDate) return adj.payDate;
    var day = Number((setting.pay || {}).payDay) || 5;
    var y = +String(ym).slice(0, 4), m = (+String(ym).slice(5, 7) || 1) + 1;
    if (m > 12) { m = 1; y += 1; }
    var dim = new Date(y, m, 0).getDate();
    return y + '-' + pad2(m) + '-' + pad2(Math.min(day, dim));
  }
  function periodLabel(ym, payDate) {
    return String(ym).slice(0, 4) + '년 ' + pad2(+String(ym).slice(5, 7)) + '월분 (지급일 : ' + payDate + ')';
  }
  function openPayslip(empId, ym) {
    psEmpId = empId; psMonth = ym;
    sendBlobCache = {};   /* 조정이 바뀌면 명세서 그림도 새로 만든다 */
    var e = empById(empId);
    if (!e) return;
    var adj = adjOf(empId, ym) || {};
    $('#ps-title').textContent = e.name + ' · ' + fmtMonth(ym) + ' 급여명세서';
    $('#ps-bonus').value = adj.bonus ? won(adj.bonus) : '';
    $('#ps-ded').value = adj.extraDeduct ? won(adj.extraDeduct) : '';
    $('#ps-tax').value = adj.taxManual ? won(adj.taxManual) : '';
    $('#ps-memo').value = adj.memo || '';
    $('#ps-paydate').value = payDateOf(ym, adj);
    $('#ps-leave-dates').value = adj.leaveDates || '';
    var autoDates = leaveDatesText(leaveInfo(e, ym));
    $('#ps-leave-dates').placeholder = autoDates || '근태에 연차 기록 없음';
    $('#ps-leave-hint').textContent = '근태 자동: ' + (autoDates || '이 달 연차·반차 기록 없음');
    var adjBox = $('#ps-adj-box');
    if (adjBox) adjBox.hidden = isReadOnlyHr();
    renderPsPreview();
    $('#modal-payslip').hidden = false;
  }
  function renderPsPreview() {
    var e = empById(psEmpId); if (!e) return;
    $('#ps-preview').innerHTML = payslipHtml(e, psMonth, {
      payDate: ($('#ps-paydate') && $('#ps-paydate').value) || '',
      leaveDates: (($('#ps-leave-dates') && $('#ps-leave-dates').value) || '').trim()
    });
  }
  /* 경덕농수산 급여명세서 양식 — 지급/공제 · 계산방법 · 기타(연차)내역 */
  function payslipHtml(e, ym, ov) {
    ov = ov || {};
    var c = calcPay(e, ym);
    var co = setting.company || {};
    var adj = adjOf(e.id, ym) || {};
    var payDate = ov.payDate || payDateOf(ym, adj);
    var brand = String(co.name || '경덕농수산').replace(/^\(주\)/, '');
    var lv = leaveInfo(e, ym);
    var dateText = ov.leaveDates || adj.leaveDates || leaveDatesText(lv);

    /* 지급 — 고정급(기본급·자가운전·식대) → 기타수당 → 여유줄 → 연장·휴일근로수당 */
    var fixed = [], ot = [], others = [];
    c.rows.forEach(function (r) {
      var a = itemAuto(r.code);
      if (['base', 'car', 'meal'].indexOf(a) >= 0) fixed.push(r);
      else if (['ot', 'night', 'hol'].indexOf(a) >= 0) ot.push(r);
      else others.push(r);
    });
    var leftRows = fixed.concat(others.filter(function (r) { return r.amt; }));
    while (leftRows.length < 6) leftRows.push(null);
    ot.forEach(function (r) {
      if (r.amt || itemAuto(r.code) === 'ot' || itemAuto(r.code) === 'hol') leftRows.push(r);
    });

    /* 공제 — 국민연금·건강보험·장기요양·고용보험·소득세·주민세 + 실제로 있는 추가공제 */
    var rightRows = c.dedRows.filter(function (r) { return STD_DED.indexOf(itemAuto(r.code)) >= 0; });
    c.dedRows.forEach(function (r) {
      if (STD_DED.indexOf(itemAuto(r.code)) >= 0) return;
      if (r.amt) rightRows.push(r);
    });

    var n = Math.max(9, leftRows.length, rightRows.length);
    while (leftRows.length < n) leftRows.push(null);
    while (rightRows.length < n) rightRows.push(null);
    var body = '';
    for (var i = 0; i < n; i++) {
      var l = leftRows[i], r = rightRows[i];
      body += '<tr><td>' + (l ? esc(l.name) : '&nbsp;') + '</td><td class="num">' + (l && l.amt ? won(l.amt) : '') + '</td>' +
        '<td>' + (r ? esc(r.name) : '&nbsp;') + '</td><td class="num">' + (r && r.amt ? won(r.amt) : '') + '</td></tr>';
    }

    /* 계산방법 */
    var hours = Number((setting.pay || {}).monthHours) || 209;
    var calcLeft = [
      ['통상시급', '급여÷' + hours + '시간'],
      ['통상일급', '급여÷' + hours + '시간*8시간']
    ];
    while (calcLeft.length < 6) calcLeft.push(['', '']);
    var rates = (setting.pay || {}).rates || {};
    var calcRight = [['', '']];
    calcRight = c.dedRows.filter(function (row) { return STD_DED.indexOf(itemAuto(row.code)) >= 0; })
      .map(function (row) {
        var a = itemAuto(row.code), fn = CALC_LABEL[a];
        return [row.name, fn ? fn(rates, setting.pay || {}) : ''];
      });
    while (calcRight.length < 6) calcRight.push(['', '']);
    var calcBody = '';
    for (var j = 0; j < 6; j++) {
      calcBody += '<tr><td>' + (calcLeft[j][0] ? esc(calcLeft[j][0]) : '&nbsp;') + '</td><td class="l">' + (calcLeft[j][1] ? esc(calcLeft[j][1]) : '') + '</td>' +
        '<td>' + (calcRight[j][0] ? esc(calcRight[j][0]) : '&nbsp;') + '</td><td class="l">' + (calcRight[j][1] ? esc(calcRight[j][1]) : '') + '</td></tr>';
    }

    var emblem = '<svg class="ps-emblem" viewBox="0 0 40 40" aria-hidden="true">' +
      '<circle cx="20" cy="20" r="12" fill="none" stroke="#6cb046" stroke-width="7" stroke-dasharray="16 59.4" stroke-dashoffset="0"/>' +
      '<circle cx="20" cy="20" r="12" fill="none" stroke="#1b74b8" stroke-width="7" stroke-dasharray="16 59.4" stroke-dashoffset="-19.5"/>' +
      '<circle cx="20" cy="20" r="12" fill="none" stroke="#e05a24" stroke-width="7" stroke-dasharray="16 59.4" stroke-dashoffset="-39"/>' +
      '<circle cx="20" cy="20" r="12" fill="none" stroke="#f5b418" stroke-width="7" stroke-dasharray="16 59.4" stroke-dashoffset="-58.5"/>' +
      '</svg>';

    var noCell = (e.no ? esc(e.no) : '-') + (e.hire ? ' (' + esc(e.hire) + ')' : '');
    return '<div class="pdoc pslip">' +
      '<div class="ps-top">' +
        '<div class="ps-ttl">급 여 명 세 서</div>' +
        '<div class="ps-sub">' +
          '<div class="ps-brand">' + emblem + '<span>' + esc(brand) + '</span></div>' +
          '<div class="ps-yymm">' + esc(periodLabel(ym, payDate)) + '</div>' +
        '</div>' +
      '</div>' +
      '<table class="ps-t ps-info"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup>' +
        '<tr><th>성명</th><td>' + esc(e.name) + '</td><th>사번</th><td>' + noCell + '</td></tr>' +
        '<tr><th>부서</th><td>' + esc(e.dept || '-') + '</td><th>직급</th><td>' + esc(e.rank || '-') + '</td></tr>' +
      '</table>' +
      '<table class="ps-t"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup>' +
        '<tr class="bar"><td colspan="4">지급 및 공제 내역</td></tr>' +
        '<tr class="hd"><th>지급 항목</th><th>지급 금액(원)</th><th>공제 항목</th><th>공제 금액(원)</th></tr>' +
        body +
        '<tr class="total"><td>지급합계</td><td class="num">' + won(c.gross) + '</td><td>공제합계</td><td class="num">' + won(c.ded) + '</td></tr>' +
        '<tr><td colspan="2" class="blankcell"></td><td class="netl">실수령액(원)</td><td class="num netv">' + won(c.net) + '</td></tr>' +
      '</table>' +
      '<table class="ps-t"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup>' +
        '<tr class="bar"><td colspan="4">계 산 방 법</td></tr>' +
        '<tr class="hd"><th>지급 항목</th><th>산출방법</th><th>공제 항목</th><th>산출방법</th></tr>' +
        calcBody +
      '</table>' +
      '<table class="ps-t"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup>' +
        '<tr class="bar"><td colspan="4">기 타 내 역</td></tr>' +
        '<tr><td>발생연차</td><td class="num">' + leaveDays(lv.granted) + '</td><td>금월 사용연차</td><td class="num">' + leaveDays(lv.monthUsed) + '</td></tr>' +
        '<tr><td>누적사용연차</td><td class="num">' + leaveDays(lv.used) + '</td><td>연차사용일자</td><td class="num small">' + esc(dateText || '-') + '</td></tr>' +
        '<tr><td>잔여연차</td><td class="num">' + leaveDays(lv.left) + '</td><td>&nbsp;</td><td></td></tr>' +
        '<tr class="memo"><td>비 고</td><td colspan="3" class="l">' + (adj.memo ? esc(adj.memo).replace(/\n/g, '<br>') : '') + '</td></tr>' +
      '</table>' +
      '</div>';
  }
  function applyAdj() {
    if (!psEmpId) return;
    if (isReadOnlyHr()) { toast('조회 전용입니다 · 급여 조정은 관리자만 할 수 있습니다', true); return; }
    var e = empById(psEmpId);
    var old = adjOf(psEmpId, psMonth);
    var pd = ($('#ps-paydate').value || '').trim();
    var data = {
      kind: 'adj', id: old ? old.id : K.uid('adj'), empId: psEmpId, month: psMonth,
      bonus: num($('#ps-bonus').value), extraDeduct: num($('#ps-ded').value),
      taxManual: num($('#ps-tax').value), memo: $('#ps-memo').value.trim(),
      payDate: (pd && pd !== payDateOf(psMonth, null)) ? pd : '',
      leaveDates: $('#ps-leave-dates').value.trim()
    };
    if (!data.bonus && !data.extraDeduct && !data.taxManual && !data.memo && !data.payDate && !data.leaveDates) {
      if (old) store.remove(old.id);
    } else {
      store.put(data);
    }
    setTimeout(function () {
      sendBlobCache = {};
      renderPsPreview();
      renderPay(); renderTax();
      toast('조정을 저장했습니다');
    }, 300);
  }
  function psCopyText() {
    var e = empById(psEmpId), c = calcPay(e, psMonth);
    var lines = [
      '[' + (setting.company.name || '(주)경덕농수산') + '] ' + fmtMonth(psMonth) + ' 급여명세서',
      e.name + ' (' + (e.dept || '') + ' ' + (e.rank || '') + ')',
      '지급계: ' + won(c.gross) + '원'
    ].concat(c.rows.map(function (r) { return '· ' + r.name + ' ' + won(r.amt); }))
      .concat(['공제계: ' + won(c.ded) + '원'])
      .concat(c.dedRows.map(function (r) { return '· ' + r.name + ' ' + won(r.amt); }))
      .concat(['실수령: ' + won(c.net) + '원']);
    var txt = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('복사했습니다'); }, function () { fallbackCopy(txt); });
    } else fallbackCopy(txt);
  }
  function fallbackCopy(txt, quiet) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); if (!quiet) toast('복사했습니다'); }
    catch (e) { if (!quiet) toast('복사하지 못했습니다', true); }
    ta.remove();
  }

  /* ══════════ 증명서 ══════════ */
  function openCert(kind, empId) {
    certKind = kind; certEmpId = empId;
    var e = empById(empId);
    if (!e) return;
    $('#cert-title').textContent = (kind === 'work' ? '재직증명서' : '경력증명서') + ' · ' + e.name;
    $('#cert-date').value = today();
    $('#cert-use').value = kind === 'work' ? '관공서 제출용' : '경력 확인용';
    $('#cert-preview').innerHTML = certHtml();
    $('#modal-cert').hidden = false;
  }
  function certHtml() {
    var e = empById(certEmpId);
    if (!e) return '';
    var co = setting.company || {};
    var date = $('#cert-date').value || today();
    var use = $('#cert-use').value || '';
    var isWork = certKind === 'work';
    var lv = leaveInfo(e);
    var period = lv.years ? lv.years + '년' : '1년 미만';
    var row = function (k1, v1, k2, v2) {
      return '<tr><th>' + k1 + '</th><td>' + v1 + '</td><th>' + k2 + '</th><td>' + v2 + '</td></tr>';
    };
    var info = '<table class="ct-t"><colgroup><col class="k"><col class="v"><col class="k"><col class="v"></colgroup>' +
      '<tr><th>용　도</th><td colspan="3" class="l">' + esc(use || '-') + '</td></tr>' +
      row('성　명', '<b>' + esc(e.name) + '</b>', '생년월일', esc(e.birth || '-')) +
      (e.rrn ? '<tr><th>주민번호</th><td colspan="3" class="l">' + esc(e.rrn) + '</td></tr>' : '') +
      row('부　서', esc(e.dept || '-'), '직　급', esc(e.rank || '-')) +
      row('입사일', fmtDateKo(e.hire), '재직기간', period) +
      row('고용형태', esc(e.empType || '-'), '담당업무', esc(e.memo || '-')) +
      '</table>';
    var body = isWork
      ? '<div class="body">위 사람은 ' + esc(co.name || '(주)경덕농수산') + '에 재직하고 있음을 증명합니다.</div>'
      : '<div class="body">위 사람은 ' + fmtDateKo(e.hire) + '부터 ' + fmtDateKo(today()) + '까지<br>' + esc(co.name || '(주)경덕농수산') + '에서 ' + esc(e.dept || '') + ' ' + esc(e.rank || '') + '(으)로 근무하였음을 증명합니다.</div>';
    return '<div class="pdoc ct">' +
      '<div class="ph"><div class="co">' + esc(co.name || '(주)경덕농수산') + '</div>' +
      (co.bizno ? '<div class="tg">사업자등록번호 ' + esc(co.bizno) + '</div>' : '') + '</div>' +
      '<h3>' + (isWork ? '재 직 증 명 서' : '경 력 증 명 서') + '</h3>' +
      info + body +
      '<div class="sign">' + fmtDateKo(date) + '<br><br>' +
      '<b>' + esc(co.name || '(주)경덕농수산') + ' 대표이사 ' + esc(co.ceo || '') + '</b><span class="seal">(직인)</span></div>' +
      '<div class="foot">' + [co.addr, co.tel ? 'TEL ' + co.tel : ''].filter(Boolean).join(' · ') + '</div>' +
      '</div>';
  }
  /* ══════════ 인쇄 · PDF ══════════ */
  function clearPrintArea() {
    var pa = $('#print-area');
    if (pa) pa.innerHTML = '';
    var st = document.getElementById('kdw-page-size');
    if (st && st.parentNode) st.parentNode.removeChild(st);
    if (printCleanup) { clearTimeout(printCleanup); printCleanup = null; }
  }
  /* 브라우저 인쇄 — #print-area 에 문서를 넣고 두 프레임 + 짧은 지연 뒤 인쇄한다.
     안드로이드 앱은 인쇄가 비동기라 문서를 먼저 비우면 빈 종이가 나온다 → afterprint 또는 넉넉한 지연 뒤에만 지운다. */
  function printHtml(html, landscape) {
    if (!html) return;
    clearPrintArea();
    var pa = $('#print-area');
    pa.innerHTML = html;
    var st = document.createElement('style');
    st.id = 'kdw-page-size';
    st.textContent = '@page{size:A4 ' + (landscape ? 'landscape' : 'portrait') + ';margin:' + (landscape ? '10mm' : '12mm') + '}';
    document.head.appendChild(st);
    var fired = false;
    function fire() {
      if (fired) return;
      fired = true;
      try { window.print(); }
      catch (e) { toast('인쇄 창을 열지 못했습니다 · 📥 PDF 저장을 눌러 주세요', true); }
    }
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { setTimeout(fire, 60); });
    });
    printCleanup = setTimeout(clearPrintArea, 45000);
  }
  /* PDF 파일로 저장 — 인쇄가 막히는 앱·폰에서도 A4 그대로 나온다 */
  function savePdf(html, pdfName, landscape) {
    if (!html) { toast('저장할 문서가 없습니다', true); return; }
    if (!window.KDWPDF) { toast('PDF 저장 도구를 불러오지 못했습니다', true); return; }
    toast('PDF를 만드는 중입니다…');
    window.KDWPDF.save(html, { name: pdfName, landscape: !!landscape }).then(function (r) {
      toast('PDF를 저장했습니다 · ' + r.name);
    }, function (e) {
      toast('PDF를 만들지 못했습니다 · ' + K.errText(e), true);
    });
  }
  function fileName(prefix, name, tail) {
    return [prefix, name, tail].filter(Boolean).join('_').replace(/[\\\/:*?"<>|]/g, '');
  }

  /* ══════════ 설정 ══════════ */
  function openSet() {
    if (isReadOnlyHr()) { toast('조회 전용입니다 · 설정은 관리자만 바꿀 수 있습니다', true); return; }
    var co = setting.company || {};
    $('#s-com').value = co.name || '';
    $('#s-ceo').value = co.ceo || '';
    $('#s-biz').value = co.bizno || '';
    $('#s-tel').value = co.tel || '';
    $('#s-addr').value = co.addr || '';
    var p = setting.pay;
    $('#s-hours').value = p.monthHours;
    $('#s-meallim').value = won(p.mealLimit);
    $('#s-payday').value = p.payDay || 5;
    $('#s-taxmode').value = p.taxMode || 'auto';
    $('#s-taxrate').value = p.taxRate || 0;
    $('#s-taxrate-wrap').hidden = (p.taxMode !== 'rate');
    $('#s-np').value = p.rates.np; $('#s-hi').value = p.rates.hi; $('#s-ltc').value = p.rates.ltc;
    $('#s-eiw').value = p.rates.eiw; $('#s-eie').value = p.rates.eie; $('#s-eis').value = p.rates.eis;
    $('#set-pw-out').textContent = '';
    renderTplList(); renderItemList();
    if (window.HRC) window.HRC.fillSettings();
    $('#modal-set').hidden = false;
  }
  function renderTplList() {
    $('#set-tpl-list').innerHTML = setting.templates.map(function (t) {
      var wd = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
        var on = (t.weekdays || []).indexOf(d) >= 0;
        return '<label><input type="checkbox" data-tpl="' + esc(t.id) + '" data-wd="' + d + '"' + (on ? ' checked' : '') + '>' + WD[d] + '</label>';
      }).join('');
      return '<div class="tpl" data-tplrow="' + esc(t.id) + '">' +
        '<div class="tp-hd"><input class="inp" data-tplf="name" value="' + esc(t.name) + '" aria-label="템플릿 이름">' +
        '<button class="x" type="button" data-tpldel="' + esc(t.id) + '" aria-label="삭제">✕</button></div>' +
        '<div class="tp-times">' +
        '<label>출근<input class="inp" data-tplf="in" type="time" value="' + esc(t.in) + '"></label>' +
        '<label>퇴근<input class="inp" data-tplf="out" type="time" value="' + esc(t.out) + '"></label>' +
        '<label>휴게(분)<input class="inp" data-tplf="breakMin" type="number" min="0" step="10" value="' + (t.breakMin || 0) + '"></label>' +
        '</div>' +
        '<div class="wd">' + wd + '</div>' +
        '</div>';
    }).join('');
  }
  function itemCard(it) {
    return '<div class="itemcard" data-itemrow="' + esc(it.id) + '">' +
      '<div class="hd"><div class="ord"><button type="button" data-mv="up" data-id="' + esc(it.id) + '" aria-label="위로">▲</button>' +
      '<button type="button" data-mv="down" data-id="' + esc(it.id) + '" aria-label="아래로">▼</button></div>' +
      '<b>' + esc(it.name || '항목') + '</b><span class="sp"></span>' +
      '<button class="x" type="button" data-itemdel="' + esc(it.id) + '" aria-label="삭제">✕</button></div>' +
      '<div class="grid2">' +
      '<label>항목명<input class="inp" type="text" data-itemf="name" value="' + esc(it.name) + '"></label>' +
      '<label>코드<input class="inp" type="text" data-itemf="code" value="' + esc(it.code) + '"></label>' +
      '<label>구분<select class="inp" data-itemf="type"><option value="pay"' + (it.type === 'pay' ? ' selected' : '') + '>지급</option><option value="deduct"' + (it.type === 'deduct' ? ' selected' : '') + '>공제</option></select></label>' +
      (it.type === 'pay' && !it.taxable ? '<label>비과세 한도(월)<input class="inp" type="number" data-itemf="limit" value="' + (it.limit || 0) + '"></label>' : '<span></span>') +
      '</div>' +
      '<div style="margin-top:7px">' +
      (it.type === 'pay' ? '<label class="chk"><input type="checkbox" data-itemf="taxable"' + (it.taxable ? ' checked' : '') + '>과세</label>' : '') +
      '<label class="chk"><input type="checkbox" data-itemf="use"' + (it.use !== false ? ' checked' : '') + '>사용</label></div>' +
      '<label style="display:block;margin-top:7px">계산식<input class="inp" type="text" data-itemf="expr" value="' + esc(it.expr) + '"></label>' +
      '</div>';
  }
  function renderItemList() {
    var rows = setting.items.map(function (it, i) {
      return '<tr data-itemrow="' + esc(it.id) + '">' +
        '<td class="ord"><button type="button" data-mv="up" data-id="' + esc(it.id) + '">▲</button><button type="button" data-mv="down" data-id="' + esc(it.id) + '">▼</button></td>' +
        '<td><select data-itemf="type"><option value="pay"' + (it.type === 'pay' ? ' selected' : '') + '>지급</option><option value="deduct"' + (it.type === 'deduct' ? ' selected' : '') + '>공제</option></select></td>' +
        '<td><input type="text" data-itemf="name" value="' + esc(it.name) + '"></td>' +
        '<td><input type="text" data-itemf="code" value="' + esc(it.code) + '"></td>' +
        '<td>' + (it.type === 'pay' ? '<input type="checkbox" data-itemf="taxable"' + (it.taxable ? ' checked' : '') + '>' : '-') + '</td>' +
        '<td>' + (it.type === 'pay' && !it.taxable ? '<input type="number" data-itemf="limit" value="' + (it.limit || 0) + '" style="width:96px">' : '-') + '</td>' +
        '<td><input type="checkbox" data-itemf="use"' + (it.use !== false ? ' checked' : '') + '></td>' +
        '<td class="expr-cell"><input type="text" data-itemf="expr" value="' + esc(it.expr) + '"></td>' +
        '<td class="x"><button type="button" data-itemdel="' + esc(it.id) + '">✕</button></td>' +
        '</tr>';
    }).join('');
    $('#set-items').innerHTML = '<thead><tr><th></th><th>구분</th><th>항목명</th><th>코드</th><th>과세</th><th>비과세 한도</th><th>사용</th><th>계산식</th><th></th></tr></thead><tbody>' + rows + '</tbody>';
    $('#set-items-cards').innerHTML = setting.items.map(itemCard).join('');
  }
  function applyRatesToExpr() {
    var r = setting.pay.rates;
    var map = {
      np: '{기준소득월액}*' + (Number(r.np) / 100),
      hi: '{과세급여}*' + (Number(r.hi) / 100),
      ltc: '{건강보험}*' + (Number(r.ltc) / 100),
      eiw: '{과세급여}*' + (Number(r.eiw) / 100)
    };
    setting.items.forEach(function (it) {
      if (it.auto && map[it.auto]) it.expr = map[it.auto];
    });
  }

  /* ══════════ 예시 ══════════ */
  function loadDemo() {
    if (isReadOnlyHr()) { toast('조회 전용입니다 · 예시는 관리자만 넣을 수 있습니다', true); return; }
    var exist = emps().filter(function (e) { return /^emp-demo/.test(e.id); });
    var body = '예시 직원 3명(박한성·박복심·고경덕)과 ' + fmtMonth(thisMonth()) + ' 근태를 넣습니다.<br>' +
      '급여액은 <b>예시 숫자</b>이고, 실제 급여 자료가 있으면 <b>전체 지우기</b>로 정리할 수 있습니다.';
    if (exist.length) body = '이미 예시 직원 ' + exist.length + '명이 있습니다. 빠진 예시만 채웁니다.';
    confirmAsk('✨ 예시 불러오기', body, '불러오기').then(function (ok) {
      if (!ok) return;
      var demos = [
        { id: 'emp-demo1', no: '33', name: '박한성', dept: '영업팀', rank: '주임', hire: '2024-11-01', empType: '정규', workType: 'tpl-basic', basePay: 2700000, carPay: 200000, mealPay: 200000, dependents: 2, status: '재직' },
        { id: 'emp-demo2', no: '0002', name: '박복심', dept: '관리팀', rank: '본부장', hire: '2015-01-05', empType: '정규', workType: 'tpl-basic', basePay: 4500000, carPay: 200000, mealPay: 200000, dependents: 2, status: '재직' },
        { id: 'emp-demo3', no: '0003', name: '고경덕', dept: '대표이사', rank: '대표', hire: '2010-05-02', empType: '정규', workType: 'tpl-basic', basePay: 6000000, carPay: 200000, mealPay: 200000, dependents: 3, status: '재직' }
      ];
      demos.forEach(function (d) {
        if (empById(d.id)) return;
        d.kind = 'emp';
        store.put(d);
      });
      var ym = thisMonth();
      var days = monthDays(ym);
      var wdays = [];
      for (var wd1 = 1; wd1 <= days; wd1++) {
        var iso1 = dateOf(ym, wd1), w1 = wdOf(iso1);
        if (w1 >= 1 && w1 <= 5) wdays.push(iso1);
      }
      var pick = function (i) { return wdays[Math.min(i, wdays.length - 1)]; };
      var exceptions = {
        'emp-demo1': [
          { date: pick(2), type: 'late', in: '09:12' },
          { date: pick(7), type: 'normal', in: '08:30', out: '19:30' },
          { date: pick(12), type: 'absent' }
        ],
        'emp-demo2': [
          { date: pick(5), type: 'annual' },
          { date: pick(9), type: 'normal', in: '08:30', out: '20:00' }
        ],
        'emp-demo3': [
          { date: pick(10), type: 'half_pm', in: '08:30', out: '13:00' }
        ]
      };
      demos.forEach(function (d) {
        var exMap = {};
        (exceptions[d.id] || []).forEach(function (x) { exMap[x.date] = x; });
        for (var day = 1; day <= days; day++) {
          var iso = dateOf(ym, day), w = wdOf(iso);
          if (w < 1 || w > 5) continue;
          if (recOf(d.id, iso)) continue;
          var ex = exMap[iso] || { type: 'normal' };
          store.put({
            kind: 'att', id: K.uid('att'), empId: d.id, date: iso,
            type: ex.type || 'normal', in: ex.in || '08:30', out: ex.out || '17:30', note: ''
          });
        }
        /* 지난 토요일 휴일근무 한 건 */
        if (d.id === 'emp-demo1') {
          for (var dd = days; dd >= 1; dd--) {
            var iso2 = dateOf(ym, dd);
            if (wdOf(iso2) === 6) {
              if (!recOf(d.id, iso2)) store.put({ kind: 'att', id: K.uid('att'), empId: d.id, date: iso2, type: 'holiday', in: '09:00', out: '13:00', note: '휴일 출고' });
              break;
            }
          }
        }
      });
      setTimeout(function () {
        renderAll();
        $('#modal-set').hidden = true;
        setTab('pay');
        toast('예시를 불러왔습니다 · 급여 탭에서 계산 결과를 보세요');
      }, 500);
    });
  }
  function clearDemo() {
    confirmAsk('예시만 지우기', '예시 직원(박한성·박복심·고경덕)과 그 근태 기록만 지웁니다. 직접 넣은 자료는 그대로 둡니다.', '지우기').then(function (ok) {
      if (!ok) return;
      var ids = {};
      emps().forEach(function (e) { if (/^emp-demo/.test(e.id)) ids[e.id] = 1; });
      all().forEach(function (i) {
        if (!i) return;
        if (ids[i.id] || (i.empId && ids[i.empId])) store.remove(i.id);
      });
      setTimeout(function () { renderAll(); toast('예시를 지웠습니다'); }, 400);
    });
  }
  function clearAllData() {
    confirmAsk('전체 지우기', '직원·근태·급여 조정·설정을 <b>모두</b> 지웁니다.<br>구글 시트의 암호문도 다음 동기화 때 빈 자료로 바뀝니다. 되살릴 수 없습니다.', '모두 지우기').then(function (ok) {
      if (!ok) return;
      store.list().forEach(function (i) { store.remove(i.id); });
      setting = DEF_SET();
      store.put(setting);
      setTimeout(function () { renderAll(); $('#modal-set').hidden = true; toast('모두 지웠습니다'); }, 500);
    });
  }

  /* ══════════ 내보내기 · 인쇄 ══════════ */
  function payrollCsv() {
    var ym = payMonth;
    var list = viewEmps().filter(function (e) { return e.status !== '퇴직'; });
    var rows = [['귀속월', '성명', '사번', '부서', '직급', '근무일수', '기본급', '자가운전보조금', '식대', '연장근로수당', '야간근로수당', '휴일근로수당', '상여', '지급계', '국민연금', '건강보험', '장기요양', '고용보험', '소득세', '주민세', '공제계', '실수령']];
    list.forEach(function (e) {
      var c = calcPay(e, ym);
      rows.push([ym, e.name, e.no || '', e.dept || '', e.rank || '', c.agg.workDays,
        amtOf(c, 'P001'), amtOf(c, 'P010'), amtOf(c, 'P002'), amtOf(c, 'P003'), amtOf(c, 'P004'), amtOf(c, 'P005'), amtOf(c, 'P900'), c.gross,
        amtOf(c, 'D001'), amtOf(c, 'D002'), amtOf(c, 'D003'), amtOf(c, 'D004'),
        amtOf(c, 'D005'), amtOf(c, 'D006'), c.ded, c.net]);
    });
    downloadFile('급여대장_' + ym + '.csv', csvText(rows));
  }
  function taxCsv() {
    var ym = taxMonth, t = taxSummary(ym);
    var rows = [
      ['원천세 신고 요약 (참고)', fmtMonth(ym)],
      ['신고 인원', t.n],
      ['총 지급액', t.gross], ['비과세액', t.exempt], ['과세표준', t.taxable],
      ['소득세', t.incomeTax], ['지방소득세', t.localTax],
      ['국민연금 근로자', t.np], ['국민연금 사업주', t.npE],
      ['건강보험 근로자', t.hi], ['건강보험 사업주', t.hiE],
      ['장기요양 근로자', t.ltc], ['장기요양 사업주', t.ltcE],
      ['고용보험 근로자', t.ei], ['고용보험 사업주', t.eiE + t.eiStab],
      ['4대보험 근로자 합계', t.workerIns], ['4대보험 사업주 합계', t.employer]
    ];
    downloadFile('원천세요약_' + ym + '.csv', csvText(rows));
  }
  function taxYearCsv() {
    var year = String(taxMonth).slice(0, 4);
    var rows = [['월', '인원', '총지급', '비과세', '과세표준', '소득세', '지방소득세', '4대보험근로자', '4대보험사업주']];
    var limitYm = thisMonth();
    for (var m = 1; m <= 12; m++) {
      var ym2 = year + '-' + pad2(m);
      if (ym2 > limitYm) { rows.push([m + '월', '', '', '', '', '', '', '', '']); continue; }
      var t = taxSummary(ym2);
      rows.push([m + '월', t.n, t.gross, t.exempt, t.taxable, t.incomeTax, t.localTax, t.workerIns, t.employer]);
    }
    downloadFile('연간원천세_' + year + '.csv', csvText(rows));
  }
  function taxEmpCsv() {
    var year = String(taxMonth).slice(0, 4);
    var rows = [['귀속연도', '성명', '사번', '부서', '지급총액', '비과세액', '과세표준', '소득세', '지방소득세', '4대보험근로자', '차감지급액']];
    yearEmpRows(year).forEach(function (t) {
      rows.push([year, t.emp.name, t.emp.no || '', t.emp.dept || '', t.gross, t.exempt, t.taxable, t.incomeTax, t.localTax, t.ins, t.net]);
    });
    downloadFile('지급명세서요약_' + year + '.csv', csvText(rows));
  }
  function ledgerHtml(ym) {
    var list = viewEmps().filter(function (e) { return e.status !== '퇴직'; });
    var co = setting.company || {};
    var tot = { gross: 0, ded: 0, net: 0 };
    var body = list.map(function (e, i) {
      var c = calcPay(e, ym);
      tot.gross += c.gross; tot.ded += c.ded; tot.net += c.net;
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(e.name) + '</td><td>' + esc(e.dept || '') + '</td><td>' + esc(e.rank || '') + '</td>' +
        '<td>' + c.agg.workDays + '</td><td>' + won(amtOf(c, 'P001')) + '</td><td>' + won(amtOf(c, 'P010')) + '</td><td>' + won(amtOf(c, 'P002')) + '</td>' +
        '<td>' + won(amtOf(c, 'P003') + amtOf(c, 'P004') + amtOf(c, 'P005') + amtOf(c, 'P900')) + '</td>' +
        '<td>' + won(c.gross) + '</td><td>' + won(insuranceTotal(c)) + '</td><td>' + won(amtOf(c, 'D005') + amtOf(c, 'D006')) + '</td>' +
        '<td>' + won(c.ded) + '</td><td><b>' + won(c.net) + '</b></td></tr>';
    }).join('');
    return '<div class="pdoc"><div class="ph"><div class="co">' + esc(co.name || '(주)경덕농수산') + '</div>' +
      '<div class="tg">' + fmtMonth(ym) + ' 급여대장</div></div>' +
      '<table class="ledger"><tr><th>No</th><th>성명</th><th>부서</th><th>직급</th><th>근무</th><th>기본급</th><th>자가운전</th><th>식대</th><th>수당</th><th>지급계</th><th>4대보험</th><th>세금</th><th>공제계</th><th>실수령</th></tr>' +
      body + '<tr><th colspan="9">합계</th><th>' + won(tot.gross) + '</th><th colspan="2"></th><th>' + won(tot.ded) + '</th><th>' + won(tot.net) + '</th></tr></table>' +
      '<div class="mini-note">근태 기록과 급여 계산식으로 자동 계산한 참고 자료입니다. · 출력일 ' + fmtDateKo(today()) + '</div></div>';
  }
  function taxPrintHtml(ym) {
    var t = taxSummary(ym);
    var co = setting.company || {};
    var rows = [
      ['신고 인원', t.n + '명'], ['총 지급액', won(t.gross) + '원'], ['비과세액', won(t.exempt) + '원'],
      ['과세표준', won(t.taxable) + '원'], ['소득세', won(t.incomeTax) + '원'], ['지방소득세', won(t.localTax) + '원'],
      ['국민연금', '근로 ' + won(t.np) + ' / 사업주 ' + won(t.npE)],
      ['건강보험', '근로 ' + won(t.hi) + ' / 사업주 ' + won(t.hiE)],
      ['장기요양', '근로 ' + won(t.ltc) + ' / 사업주 ' + won(t.ltcE)],
      ['고용보험', '근로 ' + won(t.ei) + ' / 사업주 ' + won(t.eiE + t.eiStab)],
      ['4대보험 합계', '근로 ' + won(t.workerIns) + ' / 사업주 ' + won(t.employer)],
      ['원천세 합계', won(t.incomeTax + t.localTax) + '원']
    ];
    return '<div class="pdoc"><div class="ph"><div class="co">' + esc(co.name || '(주)경덕농수산') + '</div>' +
      '<div class="tg">' + fmtMonth(ym) + ' 원천세 신고 요약 (참고)</div></div>' +
      '<table>' + rows.map(function (r) { return '<tr><th style="width:150px">' + esc(r[0]) + '</th><td class="l">' + esc(r[1]) + '</td></tr>'; }).join('') + '</table>' +
      '<div class="mini-note">실제 신고는 홈택스 원천세 신고 화면에서 확인해 주세요. · 출력일 ' + fmtDateKo(today()) + '</div></div>';
  }
  function yearPrintHtml() {
    var year = String(taxMonth).slice(0, 4);
    var co = setting.company || {};
    var body = '';
    var sum = { gross: 0, taxable: 0, incomeTax: 0, localTax: 0, workerIns: 0, employer: 0 };
    var limitYm2 = thisMonth();
    for (var m = 1; m <= 12; m++) {
      var ym2 = year + '-' + pad2(m);
      if (ym2 > limitYm2) { body += '<tr><td>' + m + '월</td><td colspan="7" style="color:#777">-</td></tr>'; continue; }
      var t = taxSummary(ym2);
      sum.gross += t.gross; sum.taxable += t.taxable; sum.incomeTax += t.incomeTax;
      sum.localTax += t.localTax; sum.workerIns += t.workerIns; sum.employer += t.employer;
      body += '<tr><td>' + m + '월</td><td>' + t.n + '</td><td>' + won(t.gross) + '</td><td>' + won(t.taxable) + '</td><td>' + won(t.incomeTax) +
        '</td><td>' + won(t.localTax) + '</td><td>' + won(t.workerIns) + '</td><td>' + won(t.employer) + '</td></tr>';
    }
    body += '<tr><th>합계</th><th></th><th>' + won(sum.gross) + '</th><th>' + won(sum.taxable) + '</th><th>' + won(sum.incomeTax) +
      '</th><th>' + won(sum.localTax) + '</th><th>' + won(sum.workerIns) + '</th><th>' + won(sum.employer) + '</th></tr>';
    return '<div class="pdoc"><div class="ph"><div class="co">' + esc(co.name || '(주)경덕농수산') + '</div>' +
      '<div class="tg">' + year + '년 월별 원천세 요약 (참고)</div></div>' +
      '<table class="ledger"><tr><th>월</th><th>인원</th><th>총지급</th><th>과세표준</th><th>소득세</th><th>지방세</th><th>4대보험(근로)</th><th>4대보험(사업주)</th></tr>' +
      body + '</table><div class="mini-note">출력일 ' + fmtDateKo(today()) + '</div></div>';
  }

  function setAttView(v) {
    attView = v;
    $$('#att-view-tabs button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-v') === v); });
  }

  /* ══════════ 이름 입력칸 → 직원 목록 드롭다운 ══════════
     인사 탭 ‘이름·부서·직급 검색’과 급여 탭 ‘직원 찾기’에서 칸을 누르면
     등록된 직원(성명 · 부서 · 직급)이 바로 펼쳐지고, 고르면 그 이름으로 거른다. */
  function attachEmpPicker(input) {
    if (!input || input.__empPk) return null;
    var wrap = document.createElement('div');
    wrap.className = 'emp-pk';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var x = document.createElement('button');
    x.type = 'button'; x.className = 'emp-pk-x'; x.innerHTML = '&times;';
    x.setAttribute('aria-label', '이름 지우기'); x.title = '지우기';
    wrap.appendChild(x);
    var dd = document.createElement('div');
    dd.className = 'emp-pk-dd'; dd.hidden = true;
    dd.setAttribute('role', 'listbox');
    wrap.appendChild(dd);
    input.__empPk = true;
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    var rows = [], cur = -1;

    function pool() {
      var list = viewEmps();
      if (input.id === 'emp-q') {
        var st = $('#emp-status') ? $('#emp-status').value : '';
        list = list.filter(function (e) {
          if (st === 'active') return e.status !== '퇴직';
          return !st || e.status === st;
        });
      } else {
        list = list.filter(function (e) { return e.status !== '퇴직'; });
      }
      return list;
    }
    function filtered() {
      var q = String(input.value || '').trim(), list = pool();
      if (q) list = list.filter(function (e) { return K.matchQuery([e.name, e.dept, e.rank, e.no].join(' '), q); });
      return list;
    }
    function paint() {
      rows = filtered(); cur = -1;
      if (!rows.length) {
        dd.innerHTML = '<div class="emp-pk-empty">' + (pool().length ? '찾는 직원이 없습니다' : '먼저 직원을 등록해 주세요') + '</div>';
      } else {
        dd.innerHTML = rows.map(function (e, i) {
          return '<button type="button" class="emp-pk-row" data-pk="' + i + '" role="option">' +
            '<span class="av">' + esc(String(e.name || '?').slice(0, 1)) + '</span>' +
            '<span class="nm">' + esc(e.name || '(이름 없음)') +
            '<small>' + esc([e.dept, e.rank].filter(Boolean).join(' · ') || '부서·직급 없음') + '</small></span>' +
            (e.status && e.status !== '재직' ? '<span class="bd">' + esc(e.status) + '</span>' : '') +
            '</button>';
        }).join('');
      }
      wrap.classList.toggle('has', !!String(input.value || '').length);
    }
    function show() { paint(); dd.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function hide() { dd.hidden = true; input.setAttribute('aria-expanded', 'false'); cur = -1; }
    function markRow(i) {
      $$('.emp-pk-row', dd).forEach(function (b, k) { b.classList.toggle('on', k === i); });
      cur = i;
    }
    function pick(i) {
      var e = rows[i]; if (!e) return;
      input.value = e.name || '';
      wrap.classList.add('has');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      hide();
    }

    input.addEventListener('focus', show);
    input.addEventListener('click', function () { if (dd.hidden) show(); });
    input.addEventListener('input', function () { paint(); dd.hidden = false; input.setAttribute('aria-expanded', 'true'); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (dd.hidden) { show(); e.preventDefault(); return; }
        var n = rows.length; if (!n) return;
        var i = cur + (e.key === 'ArrowDown' ? 1 : -1);
        if (i < 0) i = n - 1; if (i >= n) i = 0;
        markRow(i); e.preventDefault();
      } else if (e.key === 'Enter') {
        if (!dd.hidden && cur >= 0) { pick(cur); e.preventDefault(); }
      } else if (e.key === 'Escape') {
        if (!dd.hidden) { hide(); e.preventDefault(); }
      }
    });
    dd.addEventListener('mousedown', function (e) { e.preventDefault(); });  /* 포커스가 먼저 빠져 닫히지 않게 */
    dd.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pk]'); if (!b) return;
      pick(Number(b.getAttribute('data-pk')));
    });
    x.addEventListener('click', function () {
      input.value = '';
      wrap.classList.remove('has');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      hide();
      input.focus();
    });
    document.addEventListener('pointerdown', function (e) {
      if (!wrap.contains(e.target)) hide();
    }, true);
    wrap.addEventListener('focusout', function () {
      setTimeout(function () { if (!wrap.contains(document.activeElement)) hide(); }, 120);
    });
    return { paint: paint };
  }

  /* ══════════ 근태 대량 등록 ══════════ */
  var bulkMode = 'range', bulkWd = [1, 2, 3, 4, 5], bulkPick = {}, bulkCalYm = '', bulkSel = {};
  var BULK_LABEL = {
    normal: '정상근무', ot: '연장근무', holiday: '휴일근무', annual: '연차', half_am: '오전반차',
    half_pm: '오후반차', off: '휴무', out: '외근·출장', late: '지각', early: '조퇴', absent: '결근', sick: '병가·휴직'
  };
  var BULK_TIMED = ['normal', 'ot', 'holiday', 'half_am', 'half_pm', 'out', 'late', 'early'];

  function dLab(iso) { return (+iso.slice(5, 7)) + '/' + (+iso.slice(8, 10)) + '(' + WD[wdOf(iso)] + ')'; }
  function shiftYm(ym, n) {
    var p = String(ym || thisMonth()).split('-');
    var d = new Date(+p[0], (+p[1] || 1) - 1 + n, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  /* 대량 등록 목록에 올릴 직원 — 일반 직원은 본인만 */
  function bulkEmps() { return viewEmps().filter(function (e) { return e.status !== '퇴직'; }); }
  function bulkEmpIds() { return bulkEmps().filter(function (e) { return !!bulkSel[e.id]; }).map(function (e) { return e.id; }); }

  function openBulk() {
    var list = bulkEmps();
    if (!list.length) { toast('등록할 직원이 없습니다 · 먼저 직원을 등록해 주세요', true); return; }
    var ym = attMonth || thisMonth();
    bulkMode = 'range';
    bulkWd = [1, 2, 3, 4, 5];
    bulkPick = {};
    bulkCalYm = ym;
    bulkSel = {};
    list.forEach(function (e) {
      if (!canViewAllHr()) { bulkSel[e.id] = 1; return; }
      if (attEmp) { if (e.id === attEmp) bulkSel[e.id] = 1; }
      else if (e.status === '재직') bulkSel[e.id] = 1;
    });
    if (!bulkEmpIds().length) list.forEach(function (e) { bulkSel[e.id] = 1; });
    $('#bulk-start').value = dateOf(ym, 1);
    $('#bulk-end').value = dateOf(ym, monthDays(ym));
    $('#bulk-type').value = 'normal';
    $('#bulk-ot').value = '2';
    $('#bulk-time-mode').value = 'tpl';
    $('#bulk-note').value = '';
    $('#bulk-ow').checked = true;
    $$('#bulk-modes button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-bm') === 'range'); });
    $('#modal-bulk').hidden = false;
    paintBulkAll();
  }
  function paintBulkAll() {
    paintBulkEmps(); paintBulkWd(); paintBulkType(); paintBulkMode();
    paintBulkDates(); paintBulkPreview();
  }
  function paintBulkEmps() {
    var list = bulkEmps(), ro = !canViewAllHr();
    $('#bulk-emps').innerHTML = list.map(function (e) {
      var on = !!bulkSel[e.id];
      return '<label class="bulk-emp' + (on ? ' on' : '') + '">' +
        '<input type="checkbox" data-bemp="' + esc(e.id) + '"' + (on ? ' checked' : '') + (ro ? ' disabled' : '') + '>' +
        '<span class="nm">' + esc(e.name) +
        '<small>' + esc([e.dept, e.rank].filter(Boolean).join(' · ') || '—') + '</small></span>' +
        '<span class="badge ' + (e.status === '휴직' ? 'warn' : '') + '">' + esc(e.status || '재직') + '</span></label>';
    }).join('') || '<p class="note" style="margin:0">등록할 직원이 없습니다.</p>';
    var n = bulkEmpIds().length, all = list.length > 0 && n === list.length;
    $('#bulk-emp-cnt').textContent = n + '명 / ' + list.length + '명';
    $('#bulk-all').checked = all;
    $('#bulk-all').indeterminate = !all && n > 0;
    $('#bulk-all').disabled = ro || !list.length;
    $('#bulk-all-wrap').hidden = ro;
    $('#bulk-emp-note').textContent = ro
      ? '일반 직원은 본인 근태만 등록할 수 있습니다.' : '';
  }
  function paintBulkWd() {
    $('#bulk-wd').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
      return '<button type="button" data-bwd="' + d + '" class="' + (bulkWd.indexOf(d) >= 0 ? 'on' : '') +
        (d === 0 ? ' sun' : '') + '">' + WD[d] + '</button>';
    }).join('');
  }
  function paintBulkType() {
    var t = $('#bulk-type').value;
    var timed = BULK_TIMED.indexOf(t) >= 0;
    $('#bulk-ot-wrap').hidden = t !== 'ot';
    var tf = $('#bulk-time-mode').closest('.field');
    if (tf) tf.hidden = !timed;
    $('#bulk-times').hidden = !timed || $('#bulk-time-mode').value !== 'fix';
  }
  function paintBulkMode() {
    $('#bulk-range').hidden = bulkMode !== 'range';
    $('#bulk-calwrap').hidden = bulkMode !== 'cal';
    $$('#bulk-modes button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-bm') === bulkMode); });
    if (bulkMode === 'cal') paintBulkCal();
  }
  function paintBulkCal() {
    var ym = bulkCalYm || attMonth || thisMonth(), days = monthDays(ym);
    $('#bulk-cal-label').textContent = fmtMonth(ym);
    var first = wdOf(dateOf(ym, 1));
    var html = WD.map(function (w, i) { return '<div class="hd' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + w + '</div>'; }).join('');
    for (var i = 0; i < first; i++) html += '<div class="dy out"></div>';
    for (var d = 1; d <= days; d++) {
      var iso = dateOf(ym, d), w = wdOf(iso), h = HOLI[iso];
      html += '<div class="dy' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + (bulkPick[iso] ? ' pick' : '') +
        (h ? ' holi' : '') + '" data-bdate="' + iso + '">' +
        '<span class="n">' + d + '</span>' +
        (h ? '<span class="tag">' + esc(h) + '</span>' : '') + '</div>';
    }
    $('#bulk-cal-grid').innerHTML = html;
  }
  function bulkDates() {
    if (bulkMode === 'cal') return Object.keys(bulkPick).sort();
    var s = $('#bulk-start').value, e = $('#bulk-end').value;
    if (!s || !e || e < s) return [];
    var noHol = $('#bulk-no-hol').checked, out = [], iso = s, guard = 0;
    while (iso <= e && guard < 400) {
      if (bulkWd.indexOf(wdOf(iso)) >= 0 && !(noHol && HOLI[iso])) out.push(iso);
      iso = addDays(iso, 1); guard++;
    }
    return out;
  }
  function paintBulkDates() {
    var ds = bulkDates();
    $('#bulk-date-cnt').textContent = ds.length + '일';
    var el = $('#bulk-dates');
    if (!ds.length) el.innerHTML = bulkMode === 'cal' ? '달력에서 날짜를 톡톡 눌러 주세요.' : '기간과 요일을 골라 주세요.';
    else el.innerHTML = '<b>' + ds.length + '일</b> · ' + ds.slice(0, 10).map(dLab).join(', ') +
      (ds.length > 10 ? ' 외 ' + (ds.length - 10) + '일' : '');
    var hn = $('#bulk-hol-note');
    if (hn) {
      var txt = '';
      if (bulkMode === 'range' && $('#bulk-no-hol').checked) {
        var s = $('#bulk-start').value, e = $('#bulk-end').value, hs = [], iso = s, guard = 0;
        while (s && e && iso <= e && guard < 400) {
          if (HOLI[iso] && bulkWd.indexOf(wdOf(iso)) >= 0) hs.push(iso);
          iso = addDays(iso, 1); guard++;
        }
        if (hs.length) txt = '공휴일 ' + hs.length + '일 제외: ' + hs.map(dLab).join(', ');
      }
      hn.textContent = txt;
    }
  }
  function paintBulkPreview() {
    var ds = bulkDates(), ids = bulkEmpIds(), el = $('#bulk-preview');
    if (!ids.length || !ds.length) {
      el.className = 'bulk-preview warn';
      el.textContent = !ids.length ? '대상 직원을 한 명 이상 골라 주세요.' : '날짜를 한 개 이상 골라 주세요.';
      $('#bulk-apply').disabled = true;
      return;
    }
    $('#bulk-apply').disabled = false;
    var over = $('#bulk-ow').checked, write = 0, exist = 0, skip = 0;
    ids.forEach(function (id) {
      var e = empById(id); if (!e) return;
      ds.forEach(function (d) {
        if (e.hire && d < e.hire) { skip++; return; }
        var r = recOf(id, d);
        if (r) { exist++; if (!over) { skip++; return; } }
        write++;
      });
    });
    var t = '<b>' + ids.length + '명</b> × <b>' + ds.length + '일</b> → ' + (BULK_LABEL[$('#bulk-type').value] || '') +
      ' <b>' + write + '건</b> 등록';
    if (exist) t += ' · 기존 기록 ' + exist + '건은 ' + (over ? '덮어씁니다' : '그대로 둡니다');
    if (skip) t += ' · 건너뜀 ' + skip + '건';
    el.className = 'bulk-preview';
    el.innerHTML = t;
  }
  /* 한 사람·하루치 기록을 만든다 */
  function bulkRecOf(t, type, useTpl, fixIn, fixOut, otH, note) {
    var inV = '', outV = '', timed = BULK_TIMED.indexOf(type) >= 0;
    if (timed) {
      inV = useTpl ? (t.in || '') : fixIn;
      outV = useTpl ? (t.out || '') : fixOut;
      if (type === 'ot' && otH && parseHM(outV) != null) outV = hm(parseHM(outV) + otH * 60);
    }
    var memo = note || '';
    if (type === 'ot' && !memo) memo = '연장 ' + otH + '시간';
    return { type: type === 'ot' ? 'normal' : type, in: inV, out: outV, note: memo };
  }
  function applyBulk() {
    var ids = bulkEmpIds(), ds = bulkDates();
    if (!ids.length) { toast('대상 직원을 골라 주세요', true); return; }
    if (!ds.length) { toast('날짜를 골라 주세요', true); return; }
    if (!canViewAllHr()) {   /* 일반 직원은 본인 기록만 */
      var mine = {};
      myEmps().forEach(function (e) { mine[e.id] = 1; });
      ids = ids.filter(function (id) { return mine[id]; });
      if (!ids.length) { toast('일반 직원은 본인 근태만 등록할 수 있습니다', true); return; }
    }
    var over = $('#bulk-ow').checked;
    var type = $('#bulk-type').value;
    var otH = type === 'ot' ? (num($('#bulk-ot').value) || 0) : 0;
    var useTpl = $('#bulk-time-mode').value === 'tpl';
    var fixIn = $('#bulk-in').value, fixOut = $('#bulk-out').value;
    var note = $('#bulk-note').value.trim();
    var n = 0, skip = 0, ow = 0;
    ids.forEach(function (id) {
      var e = empById(id); if (!e) return;
      var t = tplOf(e);
      ds.forEach(function (d) {
        if (e.hire && d < e.hire) { skip++; return; }
        var old = recOf(id, d);
        if (old && !over) { skip++; return; }
        var rec = bulkRecOf(t, type, useTpl, fixIn, fixOut, otH, note);
        rec.kind = 'att'; rec.empId = id; rec.date = d;
        rec.id = old ? old.id : K.uid('att');
        store.put(rec);
        n++; if (old) ow++;
      });
    });
    $('#modal-bulk').hidden = true;
    renderAll();
    toast(n + '건 등록했습니다' + (ow ? ' · 덮어씀 ' + ow + '건' : '') + (skip ? ' · 건너뜀 ' + skip + '건' : '') +
      ' · 급여·연차 다시 계산');
  }

  /* ══════════ 연결 ══════════ */
  /* 탭 */
  $('#tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]'); if (!b) return;
    setTab(b.getAttribute('data-tab'));
  });
  $('#att-view-tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'); if (!b) return;
    var v = b.getAttribute('data-v');
    if (v === 'cal' && !attEmp) {
      var first = viewEmps().filter(function (x) { return x.status !== '퇴직'; })[0];
      if (first) { attEmp = first.id; $('#att-emp').value = first.id; }
    }
    setAttView(v);
    renderAtt();
  });

  /* 인사 */
  $('#btn-emp-new').onclick = function () { if (isReadOnlyHr()) return; openEmp(null); };
  $('#btn-demo').onclick = loadDemo;
  $('#btn-leave-help').onclick = function () { var b = $('#leave-help'); b.hidden = !b.hidden; if (!b.hidden) b.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('#emp-q').addEventListener('input', renderHr);
  $('#emp-status').onchange = renderHr;
  attachEmpPicker($('#emp-q'));
  $('#emp-list').addEventListener('click', function (e) {
    var it = e.target.closest('[data-emp]'); if (!it) return;
    openEmp(it.getAttribute('data-emp'));
  });
  $('#emp-close').onclick = function () { $('#modal-emp').hidden = true; };
  $('#emp-save').onclick = saveEmp;
  $('#emp-del').onclick = deleteEmp;
  $('#e-leave-adj').addEventListener('change', function () {
    var e = editId ? empById(editId) : null;
    if (!e) return;
    var tmp = Object.assign({}, e, { leaveAdj: num($('#e-leave-adj').value), leaveNote: $('#e-leave-note').value });
    $('#emp-leave').innerHTML = leaveBox(tmp);
  });
  $('#btn-cert-work').onclick = function () { if (editId) openCert('work', editId); };
  $('#btn-cert-career').onclick = function () { if (editId) openCert('career', editId); };

  /* 근태 */
  $('#att-month').addEventListener('change', function () { attMonth = this.value || thisMonth(); renderAtt(); });
  $('#att-emp').addEventListener('change', function () { attEmp = this.value; renderAtt(); });
  $('#btn-att-fill').onclick = fillMonth;
  $('#btn-att-clear').onclick = clearMonth;
  $('#att-table').addEventListener('click', function (e) {
    var td = e.target.closest('td.day'); if (!td) return;
    openAtt(td.getAttribute('data-emp'), td.getAttribute('data-date'));
  });
  $('#att-cal').addEventListener('click', function (e) {
    var d = e.target.closest('[data-date]'); if (!d) return;
    openAtt(d.getAttribute('data-emp'), d.getAttribute('data-date'));
  });
  $('#att-close').onclick = function () { $('#modal-att').hidden = true; };
  $('#att-save').onclick = saveAtt;
  $('#att-del').onclick = deleteAtt;
  ['#a-type', '#a-in', '#a-out'].forEach(function (s) { $(s).addEventListener('change', attCalcNote); });

  /* 근태 — 대량 등록 */
  $('#btn-att-bulk').onclick = function () { if (!store) return; openBulk(); };
  $('#bulk-close').onclick = function () { $('#modal-bulk').hidden = true; };
  $('#bulk-cancel').onclick = function () { $('#modal-bulk').hidden = true; };
  $('#bulk-apply').onclick = applyBulk;
  $('#bulk-modes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-bm]'); if (!b) return;
    bulkMode = b.getAttribute('data-bm');
    paintBulkMode(); paintBulkDates(); paintBulkPreview();
  });
  $('#bulk-wd').addEventListener('click', function (e) {
    var b = e.target.closest('[data-bwd]'); if (!b) return;
    var d = Number(b.getAttribute('data-bwd')), i = bulkWd.indexOf(d);
    if (i >= 0) bulkWd.splice(i, 1); else bulkWd.push(d);
    paintBulkWd(); paintBulkDates(); paintBulkPreview();
  });
  $('#bulk-cal-grid').addEventListener('click', function (e) {
    var d = e.target.closest('[data-bdate]'); if (!d) return;
    var iso = d.getAttribute('data-bdate');
    if (bulkPick[iso]) delete bulkPick[iso]; else bulkPick[iso] = 1;
    paintBulkCal(); paintBulkDates(); paintBulkPreview();
  });
  $('#bulk-cal-prev').onclick = function () { bulkCalYm = shiftYm(bulkCalYm, -1); paintBulkCal(); };
  $('#bulk-cal-next').onclick = function () { bulkCalYm = shiftYm(bulkCalYm, 1); paintBulkCal(); };
  $('#bulk-cal-week').onclick = function () {
    var ym = bulkCalYm || attMonth || thisMonth(), days = monthDays(ym);
    for (var d = 1; d <= days; d++) {
      var iso = dateOf(ym, d), w = wdOf(iso);
      if (w >= 1 && w <= 5 && !HOLI[iso]) bulkPick[iso] = 1;
    }
    paintBulkCal(); paintBulkDates(); paintBulkPreview();
  };
  $('#bulk-cal-none').onclick = function () {
    bulkPick = {};
    paintBulkCal(); paintBulkDates(); paintBulkPreview();
  };
  $('#modal-bulk').addEventListener('change', function (e) {
    var t = e.target, id = t.id;
    if (id === 'bulk-all') {
      var on = !!t.checked;
      bulkEmps().forEach(function (x) { if (on) bulkSel[x.id] = 1; else delete bulkSel[x.id]; });
      paintBulkEmps(); paintBulkPreview(); return;
    }
    if (t.getAttribute('data-bemp')) {
      var bid = t.getAttribute('data-bemp');
      if (t.checked) bulkSel[bid] = 1; else delete bulkSel[bid];
      paintBulkEmps(); paintBulkPreview(); return;
    }
    if (id === 'bulk-type') paintBulkType();
    if (id === 'bulk-time-mode') $('#bulk-times').hidden = t.value !== 'fix';
    paintBulkDates(); paintBulkPreview();
  });

  /* 급여 */
  $('#pay-month').addEventListener('change', function () {
    payMonth = this.value || thisMonth();
    renderPay();
    if ($('#modal-sendbox') && !$('#modal-sendbox').hidden) {
      $('#sb-title').textContent = '💬 급여명세서 발송 · ' + fmtMonth(payMonth);
      renderSendBox();
    }
  });
  $('#pay-q').addEventListener('input', renderPay);
  attachEmpPicker($('#pay-q'));
  $('#btn-pay-calc').onclick = function () { renderPay(); toast('다시 계산했습니다'); };
  $('#btn-pay-csv').onclick = payrollCsv;
  $('#btn-pay-print').onclick = function () { printHtml(ledgerHtml(payMonth), true); };
  $('#btn-pay-pdf').onclick = function () { savePdf(ledgerHtml(payMonth), fileName('급여대장', payMonth), true); };
  $('#pay-table').addEventListener('click', function (e) {
    if (e.target.closest('input')) return;
    var sb = e.target.closest('[data-send]');
    if (sb) { e.stopPropagation(); openSendOne(sb.getAttribute('data-send'), payMonth); return; }
    var tr = e.target.closest('[data-pay]'); if (!tr) return;
    openPayslip(tr.getAttribute('data-pay'), payMonth);
  });
  $('#pay-cards').addEventListener('click', function (e) {
    if (e.target.closest('input')) return;
    var sb = e.target.closest('[data-send]');
    if (sb) { e.stopPropagation(); openSendOne(sb.getAttribute('data-send'), payMonth); return; }
    var tr = e.target.closest('[data-pay]'); if (!tr) return;
    openPayslip(tr.getAttribute('data-pay'), payMonth);
  });
  function onPayPick(e) {
    var b = e.target;
    if (!b || !b.classList || !b.classList.contains('pay-pick')) return;
    var id = b.getAttribute('data-pay');
    if (b.checked) payPicked[id] = 1; else delete payPicked[id];
    paintPick();
  }
  $('#pay-table').addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('pay-all')) { setPickAll(!!e.target.checked); return; }
    onPayPick(e);
  });
  $('#pay-cards').addEventListener('change', onPayPick);
  if ($('#pay-all-card')) $('#pay-all-card').addEventListener('change', function () { setPickAll(!!this.checked); });
  $$('.js-pay-img').forEach(function (b) { b.addEventListener('click', savePayImages); });
  $('#ps-close').onclick = function () { $('#modal-payslip').hidden = true; };
  $('#ps-apply').onclick = applyAdj;
  $('#ps-paydate').addEventListener('change', renderPsPreview);
  $('#ps-leave-dates').addEventListener('input', renderPsPreview);
  $('#ps-reset').onclick = function () {
    $('#ps-bonus').value = ''; $('#ps-ded').value = ''; $('#ps-tax').value = ''; $('#ps-memo').value = '';
    $('#ps-leave-dates').value = '';
    $('#ps-paydate').value = payDateOf(psMonth, null);
    applyAdj();
  };
  $('#ps-print').onclick = function () { printHtml($('#ps-preview').innerHTML, false); };
  $('#ps-pdf').onclick = function () {
    var e = empById(psEmpId);
    savePdf(payslipHtml(e, psMonth, { payDate: ($('#ps-paydate') || {}).value || '',
      leaveDates: (($('#ps-leave-dates') || {}).value || '').trim() }),
      fileName('급여명세서', e ? e.name : '', psMonth), false);
  };
  $('#ps-copy').onclick = psCopyText;
  $('#ps-send').onclick = function () {
    if (!psEmpId) return;
    openSendOne(psEmpId, psMonth);
  };

  /* 급여명세서 발송 */
  $('#btn-pay-send').onclick = openSendBox;
  $('#sb-close').onclick = function () { $('#modal-sendbox').hidden = true; };
  $('#sb-close2').onclick = function () { $('#modal-sendbox').hidden = true; };
  $('#sb-only-unsent').addEventListener('change', renderSendBox);
  $('#sb-list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-sbgo]'); if (!b) return;
    openSendOne(b.getAttribute('data-sbgo'), payMonth);
  });
  $('#sb-seq').onclick = function () {
    var q = sendableEmps().filter(function (e) { return !sendRec(e.id, payMonth); }).map(function (e) { return e.id; });
    if (!q.length) { toast('이 달은 모두 보냈습니다'); return; }
    openSendOne(q[0], payMonth, q, 0);
  };
  $('#so-close').onclick = function () { $('#modal-sendone').hidden = true; };
  $('#so-close2').onclick = function () { $('#modal-sendone').hidden = true; };
  $('#so-share').onclick = sendShare;
  $('#so-clip').onclick = sendClip;
  $('#so-png').onclick = sendPng;
  $('#so-mail').onclick = sendMail;
  $('#so-done').onclick = function () {
    if (!sendEmpId) return;
    markSent(sendEmpId, sendMonth, 'manual');
    soMsg('✅ 발송완료로 표시했습니다');
  };
  $('#so-copy-text').onclick = function () {
    copyPlain(($('#so-text').value || '').trim());
  };
  $('#so-preset-amount').onclick = function () {
    var e = empById(sendEmpId); if (!e) return;
    $('#so-text').value = sendTextOf(e, sendMonth, true);
  };
  $('#so-preset-simple').onclick = function () {
    var e = empById(sendEmpId); if (!e) return;
    $('#so-text').value = sendTextOf(e, sendMonth, false);
  };
  $('#so-next').onclick = function () {
    if (sendQueue.length > sendQueueAt + 1) {
      openSendOne(sendQueue[sendQueueAt + 1], sendMonth, sendQueue, sendQueueAt + 1);
    } else {
      $('#modal-sendone').hidden = true;
      toast('이 달 명세서를 모두 처리했습니다');
    }
  };

  /* 세금 */
  $('#tax-month').addEventListener('change', function () { taxMonth = this.value || thisMonth(); renderTax(); });
  $('#btn-tax-csv').onclick = taxCsv;
  $('#btn-tax-year-csv').onclick = taxYearCsv;
  $('#btn-tax-emp-csv').onclick = taxEmpCsv;
  $('#btn-tax-print').onclick = function () { printHtml(taxPrintHtml(taxMonth), false); };
  $('#btn-tax-pdf').onclick = function () { savePdf(taxPrintHtml(taxMonth), fileName('원천세요약', taxMonth), false); };
  $('#btn-year-print').onclick = function () { printHtml(yearPrintHtml(), true); };

  /* 증명서 */
  $('#cert-close').onclick = function () { $('#modal-cert').hidden = true; };
  $('#cert-print').onclick = function () { printHtml($('#cert-preview').innerHTML, false); };
  $('#cert-pdf').onclick = function () {
    var e = empById(certEmpId);
    var issued = ($('#cert-date') || {}).value || today();
    savePdf(certHtml(), fileName(certKind === 'work' ? '재직증명서' : '경력증명서', e ? e.name : '', issued), false);
  };
  window.addEventListener('afterprint', clearPrintArea);
  ['#cert-use', '#cert-date'].forEach(function (s) { $(s).addEventListener('change', function () { $('#cert-preview').innerHTML = certHtml(); }); });

  /* 설정 */
  $('#btn-set').onclick = function () { if (setting) openSet(); };
  $('#set-close').onclick = function () { $('#modal-set').hidden = true; };
  $('#who-chip').onclick = function () { if (setting && canViewAllHr()) openSet(); };
  $('#btn-portal').onclick = function (e) { e.preventDefault(); K.goPortal(); };
  $('#btn-gate-portal').onclick = K.goPortal;
  $('#btn-gate-retry').onclick = function () { location.reload(); };
  $('#btn-lock-portal').onclick = function () { K.goPortal(); };
  $('#btn-new-portal').onclick = function () { K.goPortal(); };
  $('#sync-chip').onclick = function () {
    if (!store) return;
    store.push().then(function (ok) { if (ok) toast('시트에 저장했습니다'); });
  };
  ['s-com', 's-ceo', 's-biz', 's-tel', 's-addr'].forEach(function (id) {
    $('#' + id).addEventListener('change', function () {
      setting.company = { name: $('#s-com').value.trim(), ceo: $('#s-ceo').value.trim(), bizno: $('#s-biz').value.trim(), tel: $('#s-tel').value.trim(), addr: $('#s-addr').value.trim() };
      saveSetting();
    });
  });
  $('#s-hours').addEventListener('change', function () { setting.pay.monthHours = Math.max(1, num(this.value) || 209); saveSetting(); renderPay(); });
  $('#s-payday').addEventListener('change', function () {
    setting.pay.payDay = Math.min(31, Math.max(1, num(this.value) || 5));
    this.value = setting.pay.payDay;
    saveSetting();
    if (!$('#modal-payslip').hidden) renderPsPreview();
  });
  $('#s-meallim').addEventListener('change', function () {
    setting.pay.mealLimit = num(this.value);
    var meal = setting.items.filter(function (it) { return it.code === 'P002'; })[0];
    if (meal) { meal.limit = setting.pay.mealLimit; renderItemList(); }
    saveSetting(); renderPay(); renderTax();
  });
  $('#s-taxmode').addEventListener('change', function () {
    setting.pay.taxMode = this.value;
    $('#s-taxrate-wrap').hidden = (this.value !== 'rate');
    saveSetting(); renderPay(); renderTax();
  });
  $('#s-taxrate').addEventListener('change', function () { setting.pay.taxRate = Number(this.value) || 0; saveSetting(); renderPay(); });
  ['np', 'hi', 'ltc', 'eiw', 'eie', 'eis'].forEach(function (k) {
    $('#s-' + k).addEventListener('change', function () {
      setting.pay.rates[k] = Number(this.value) || 0;
      applyRatesToExpr();
      saveSetting(); renderItemList(); renderPay(); renderTax();
    });
  });
  $('#btn-tpl-add').onclick = function () {
    setting.tplSeq = (setting.tplSeq || 10) + 1;
    setting.templates.push({ id: 'tpl-' + setting.tplSeq, name: '새 근무 ' + setting.tplSeq, in: '08:30', out: '17:30', breakMin: 60, weekdays: [1, 2, 3, 4, 5] });
    saveSetting(); renderTplList();
  };
  $('#set-tpl-list').addEventListener('change', function (e) {
    var row = e.target.closest('[data-tplrow]'); if (!row) return;
    var t = setting.templates.filter(function (x) { return x.id === row.getAttribute('data-tplrow'); })[0];
    if (!t) return;
    if (e.target.hasAttribute('data-wd')) {
      var d = Number(e.target.getAttribute('data-wd'));
      var wd = (t.weekdays || []).slice();
      if (e.target.checked) { if (wd.indexOf(d) < 0) wd.push(d); }
      else wd = wd.filter(function (x) { return x !== d; });
      t.weekdays = wd.sort();
    } else if (e.target.hasAttribute('data-tplf')) {
      var f = e.target.getAttribute('data-tplf');
      t[f] = (f === 'breakMin') ? Math.max(0, num(e.target.value)) : e.target.value;
    }
    saveSetting();
    if (e.target.hasAttribute('data-tplf')) renderTplList();
  });
  $('#set-tpl-list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tpldel]'); if (!b) return;
    var id = b.getAttribute('data-tpldel');
    if (setting.templates.length <= 1) { toast('템플릿은 하나 이상 있어야 합니다', true); return; }
    if (emps().some(function (x) { return x.workType === id; })) { toast('이 근무유형을 쓰는 직원이 있습니다', true); return; }
    setting.templates = setting.templates.filter(function (t) { return t.id !== id; });
    saveSetting(); renderTplList();
  });
  $('#btn-item-add').onclick = function () {
    setting.itemSeq = (setting.itemSeq || 10) + 1;
    setting.items.push({ id: 'item-' + setting.itemSeq, code: 'X' + setting.itemSeq, name: '새 항목', type: 'pay', taxable: true, use: false, expr: '0', auto: '' });
    saveSetting(); renderItemList();
  };
  function onItemChange(e) {
    var row = e.target.closest('[data-itemrow]'); if (!row) return;
    var it = setting.items.filter(function (x) { return x.id === row.getAttribute('data-itemrow'); })[0];
    if (!it) return;
    var f = e.target.getAttribute('data-itemf');
    if (!f) return;
    if (f === 'use' || f === 'taxable') it[f] = e.target.checked;
    else if (f === 'limit') it.limit = num(e.target.value);
    else if (f === 'expr') { it.expr = e.target.value; it.auto = ''; }
    else it[f] = e.target.value;
    saveSetting(); renderItemList(); renderPay(); renderTax();
  }
  function onItemClick(e) {
    var del = e.target.closest('[data-itemdel]');
    var mv = e.target.closest('[data-mv]');
    if (del) {
      var id = del.getAttribute('data-itemdel');
      setting.items = setting.items.filter(function (it) { return it.id !== id; });
      saveSetting(); renderItemList(); renderPay();
      return;
    }
    if (mv) {
      var id2 = mv.getAttribute('data-id');
      var i = setting.items.map(function (x) { return x.id; }).indexOf(id2);
      var j = mv.getAttribute('data-mv') === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= setting.items.length) return;
      var tmp = setting.items[i]; setting.items[i] = setting.items[j]; setting.items[j] = tmp;
      saveSetting(); renderItemList();
    }
  }
  $('#set-items').addEventListener('change', onItemChange);
  $('#set-items-cards').addEventListener('change', onItemChange);
  $('#set-items').addEventListener('click', onItemClick);
  $('#set-items-cards').addEventListener('click', onItemClick);
  $('#set-sync').onclick = function () {
    if (!store) return;
    store.push().then(function (ok) { toast(ok ? '시트에 저장했습니다' : '저장하지 못했습니다', !ok); });
  };
  $('#set-pull').onclick = function () {
    if (!store) return;
    store.pull(true).then(function () { renderAll(); toast('시트에서 새로 받았습니다'); });
  };
  $('#set-pw').onclick = function () {
    $('#set-pw-out').textContent = store && store.password ? store.password : '이 기기에서는 지금 비밀번호를 알 수 없습니다. 자료를 만든 기기에서 확인해 주세요.';
  };
  $('#set-pw-copy').onclick = function () { if (store && store.password) fallbackCopy(store.password); };
  $('#set-demo').onclick = loadDemo;
  $('#set-demo-clear').onclick = clearDemo;
  $('#set-all-clear').onclick = clearAllData;

  /* 잠금 화면 */
  $('#btn-lock').onclick = function () {
    var pw = $('#lock-pw').value.trim();
    if (!pw) { $('#lock-msg').textContent = '자료 비밀번호를 넣어 주세요'; return; }
    $('#lock-msg').textContent = '확인 중…';
    store.unlockWith(pw).then(function (r) {
      if (r.ok) { toast('자료를 열었습니다'); $('#lock-pw').value = ''; openApp(r); return; }
      $('#lock-msg').textContent = r.reason === 'badpw' ? '비밀번호가 맞지 않습니다' :
        (r.reason === 'nodata' ? '시트에 자료가 없습니다' : ('열지 못했습니다 · ' + (r.error || '')));
    });
  };
  $('#lock-pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#btn-lock').click(); });
  $('#btn-new').onclick = function () {
    showGate(null); $('#app').hidden = false;
    store.initNew().then(function () {
      $('#new-pw-note').textContent = '만들어진 자료 비밀번호: ' + store.password;
      afterReady();
    }).catch(function (e) { toast('시작하지 못했습니다 · ' + K.errText(e), true); });
  };

  /* 숫자 칸에 콤마 */
  document.addEventListener('blur', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('money')) {
      e.target.value = e.target.value.trim() ? won(num(e.target.value)) : '';
    }
  }, true);

  /* 다른 화면으로 갔다 오면 시트 확인 */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && store && store.ready() && document.body.contains($('#app')) && !$('#app').hidden) {
      store.pull(false).then(function (n) { if (n) renderAll(); });
    }
  });

  /* 시험·디버그용 (앱 동작에는 쓰지 않음) */
  window.__hr = {
    calcPay: function (empId, ym) { var e = empById(empId); return e ? calcPay(e, ym) : null; },
    leave: function (empId, ym) { var e = empById(empId); return e ? leaveInfo(e, ym) : null; },
    payslipHtml: payslipHtml, ledgerHtml: ledgerHtml, certHtml: certHtml, taxSummary: taxSummary,
    openCert: openCert, openPayslip: openPayslip, ledgerHtmlOf: function (ym) { return ledgerHtml(ym); },
    state: function () { return { tab: tab, emps: emps().length, viewEmps: viewEmps().length, atts: atts().length, setting: setting, month: payMonth, canViewAll: canViewAllHr(), me: me }; },
    todayCalc: function (emp, rec) { return dayCalc(emp, rec); },
    canViewAllHr: canViewAllHr, viewEmps: viewEmps, myEmps: myEmps, setTab: setTab,
    tabButton: function (t) { var b = $('#tabs button[data-tab="' + t + '"]'); return b ? { hidden: b.hidden, display: getComputedStyle(b).display } : null; },
    picked: function () { return pickedPayEmps().map(function (e) { return e.name; }); },
    attRecs: function () {
      return atts().map(function (r) { return { empId: r.empId, date: r.date, type: r.type, in: r.in, out: r.out, note: r.note }; });
    },
    bulk: function () {
      return {
        open: !$('#modal-bulk').hidden, mode: bulkMode, dates: bulkDates(), ids: bulkEmpIds(),
        picked: Object.keys(bulkPick).sort(), calYm: bulkCalYm, wd: bulkWd.slice(),
        days: $('#bulk-date-cnt').textContent, emps: $('#bulk-emp-cnt').textContent,
        preview: $('#bulk-preview').textContent, holiday: HOLI
      };
    },
    savePayImages: savePayImages, pngName: pngNameOf, zipStore: zipStore,
    imgSaved: function (empId, ym) { var m = imgSavedMap(); return m[imgSavedKey(empId, ym)] || null; },
    sendRec: sendRec, markSent: markSent, clearSent: clearSent, sendTextOf: sendTextOf, mailtoOf: mailtoOf,
    openSendOne: openSendOne, openSendBox: openSendBox,
    sendBox: function () {
      return { open: !$('#modal-sendbox').hidden, cnt: ($('#sb-cnt') || {}).textContent || '',
        rows: $$('#sb-list [data-sbrow]').length, seqDisabled: !!($('#sb-seq') || {}).disabled };
    },
    sendOne: function () {
      return { open: !$('#modal-sendone').hidden, empId: sendEmpId, month: sendMonth,
        title: ($('#so-title') || {}).textContent || '', text: ($('#so-text') || {}).value || '',
        msg: ($('#so-msg') || {}).textContent || '', next: !!($('#so-next') && !$('#so-next').hidden),
        nextLabel: ($('#so-next') || {}).textContent || '', status: ($('#so-status') || {}).textContent || '',
        email: sendEmpId && empById(sendEmpId) ? (empById(sendEmpId).email || '') : '' };
    },
    sendable: function () { return sendableEmps().map(function (e) { return e.name; }); },
    ct: function () { return window.HRC ? window.HRC.debug() : null; },
    ctNew: function (t, e) { return window.HRC ? window.HRC.newContract(t, e) : null; },
    ctOpen: function (id) { if (window.HRC) window.HRC.openC(id); },
    ctAsk: function (t) { if (window.HRC) window.HRC.ask(t); },
    ctImport: function (t, l) { if (window.HRC) window.HRC.importRaw(t, l); },
    ctDoc: function () { return window.HRC ? window.HRC.curDoc() : ''; }
  };

  /* ══════════ AI 계약서(contracts.js) 연결 ══════════ */
  window.__HRAPI = {
    getStore: function () { return store; },
    emps: function () { return emps(); },
    empById: empById, tplOf: tplOf,
    myEmps: function () { return myEmps(); },
    whoMe: function () { return me ? (me.name || me.userId || '') : ''; },
    canViewAll: canViewAllHr,
    setting: function () { return setting; },
    saveSetting: saveSetting,
    printHtml: printHtml, savePdf: savePdf,
    toast: toast, uid: K.uid, esc: esc, won: won, num: num, today: today,
    confirmAsk: confirmAsk
  };
  if (window.HRC) window.HRC.attach(window.__HRAPI);

  boot();
})();
