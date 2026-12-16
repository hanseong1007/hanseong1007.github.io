/* ============================================================
   사장님 세무·절세 계산기 — tax.js
   12가지 계산기의 순수 계산 엔진 (화면·저장과 분리)
   - 2025/2026년 대한민국 세법·4대보험 요율 기준 (참고용 예상치)
   - 브라우저(window.TC)와 Node 테스트에서 함께 쓴다
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------- 작은 도구 ---------- */
  function n0(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; }
  function pos(v) { return Math.max(0, n0(v)); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function fmt(v) { v = Math.round(n0(v)); return v.toLocaleString('ko-KR'); }
  function won(v) { return fmt(v) + '원'; }
  function fl(x) { return Math.floor(Number(x) + 1e-6); } /* 부동소수점 오차 보정 소수점 절사 */
  function wonShort(v) {
    var n = Math.round(Number(v) || 0), neg = n < 0, a = Math.abs(n), s;
    if (a >= 100000000) {
      var eok = Math.floor(a / 100000000), man = Math.round((a % 100000000) / 10000);
      s = eok + '억' + (man ? ' ' + man.toLocaleString('ko-KR') + '만' : '') + '원';
    } else if (a >= 100000) {
      s = Math.round(a / 10000).toLocaleString('ko-KR') + '만원';
    } else s = a.toLocaleString('ko-KR') + '원';
    return (neg ? '-' : '') + s;
  }
  function pct(v, d) { d = d == null ? 1 : d; return (Math.round((Number(v) || 0) * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d) + '%'; }
  function parseDate(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function ymd(d) { function p(x) { return (x < 10 ? '0' : '') + x; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }

  /* ---------- 요율 (2025 / 2026) ---------- */
  var RATES = {
    2026: {
      pension: { emp: 0.0475, er: 0.0475, minBase: 410000, maxBase: 6590000 },
      health: { total: 0.0719, emp: 0.03595, er: 0.03595 },
      ltc: { rateOfHealth: 0.1314 },
      unemployment: { emp: 0.009, er: 0.009 },
      stability: 0.0025,
      corporate: [
        { upTo: 200000000, rate: 0.10, ded: 0 },
        { upTo: 20000000000, rate: 0.20, ded: 20000000 },
        { upTo: 300000000000, rate: 0.22, ded: 420000000 },
        { upTo: Infinity, rate: 0.25, ded: 9420000000 }
      ],
      grossUp: 0.10
    },
    2025: {
      pension: { emp: 0.045, er: 0.045, minBase: 400000, maxBase: 6370000 },
      health: { total: 0.0709, emp: 0.03545, er: 0.03545 },
      ltc: { rateOfHealth: 0.1295 },
      unemployment: { emp: 0.009, er: 0.009 },
      stability: 0.0025,
      corporate: [
        { upTo: 200000000, rate: 0.09, ded: 0 },
        { upTo: 20000000000, rate: 0.19, ded: 20000000 },
        { upTo: 300000000000, rate: 0.21, ded: 420000000 },
        { upTo: Infinity, rate: 0.24, ded: 9420000000 }
      ],
      grossUp: 0.10
    }
  };

  var INCOME_BRACKETS = [
    { upTo: 14000000, rate: 0.06, ded: 0 },
    { upTo: 50000000, rate: 0.15, ded: 1260000 },
    { upTo: 88000000, rate: 0.24, ded: 5760000 },
    { upTo: 150000000, rate: 0.35, ded: 15440000 },
    { upTo: 300000000, rate: 0.38, ded: 19940000 },
    { upTo: 500000000, rate: 0.40, ded: 25940000 },
    { upTo: 1000000000, rate: 0.42, ded: 35940000 },
    { upTo: Infinity, rate: 0.45, ded: 65940000 }
  ];

  var MIN_WAGE_2026 = 10320;

  /* ---------- 세율 계산 ---------- */
  function bracketOf(base, brackets) {
    base = Math.max(0, base);
    for (var i = 0; i < brackets.length; i++) if (base <= brackets[i].upTo) return brackets[i];
    return brackets[brackets.length - 1];
  }
  function incomeTax(base) {
    base = Math.max(0, base);
    if (base <= 0) return 0;
    var b = bracketOf(base, INCOME_BRACKETS);
    return Math.max(0, Math.floor(base * b.rate - b.ded));
  }
  function incomeMarginal(base) {
    return bracketOf(Math.max(0, base), INCOME_BRACKETS).rate;
  }
  function corporateTax(base, year) {
    base = Math.max(0, base);
    if (base <= 0) return 0;
    var b = bracketOf(base, RATES[year].corporate);
    return Math.max(0, Math.floor(base * b.rate - b.ded));
  }
  /* 근로소득공제 (소득세법 제47조) */
  function earnedIncomeDeduction(gross) {
    gross = Math.max(0, gross);
    if (gross <= 5000000) return gross * 0.7;
    if (gross <= 15000000) return 3500000 + (gross - 5000000) * 0.4;
    if (gross <= 45000000) return 7500000 + (gross - 15000000) * 0.15;
    if (gross <= 100000000) return 12000000 + (gross - 45000000) * 0.05;
    return 14750000 + (gross - 100000000) * 0.02;
  }
  /* 근로소득세액공제 (소득세법 제59조) */
  function earnedTaxCredit(sanctTax, gross) {
    sanctTax = Math.max(0, sanctTax); gross = Math.max(0, gross);
    var calc = sanctTax <= 1300000 ? sanctTax * 0.55 : 715000 + (sanctTax - 1300000) * 0.3;
    var limit;
    if (gross <= 33000000) limit = 740000;
    else if (gross <= 70000000) limit = Math.max(660000, 740000 - (gross - 33000000) * 0.008);
    else if (gross <= 120000000) limit = Math.max(500000, 660000 - (gross - 70000000) * 0.5);
    else limit = Math.max(200000, 500000 - (gross - 120000000) * 0.5);
    return Math.min(calc, limit);
  }

  /* 급여(연봉, 세전) 한 사람의 4대보험·소득세 (대표·직원 공통) */
  function salaryBreakdown(annualGross, dependents, year) {
    var R = RATES[year];
    var S = Math.max(0, annualGross);
    var dep = Math.max(0, Math.round(dependents || 0));
    if (S <= 0) {
      return { S: 0, eePension: 0, eeHealth: 0, eeLtc: 0, eeIns: 0, erPension: 0, erHealth: 0, erLtc: 0, erIns: 0,
        earnedDed: 0, basic: 0, taxable: 0, sanct: 0, credit: 0, incomeTax: 0, localTax: 0, net: 0 };
    }
    var m = S / 12;
    var pBase = clamp(m, R.pension.minBase, R.pension.maxBase);
    var eePension = fl(pBase * R.pension.emp) * 12;
    var erPension = fl(pBase * R.pension.er) * 12;
    var eeHealthM = fl(m * R.health.emp);
    var erHealthM = fl(m * R.health.er);
    var eeHealth = eeHealthM * 12, erHealth = erHealthM * 12;
    var eeLtc = fl(eeHealthM * R.ltc.rateOfHealth) * 12;
    var erLtc = fl(erHealthM * R.ltc.rateOfHealth) * 12;
    var eeIns = eePension + eeHealth + eeLtc;
    var erIns = erPension + erHealth + erLtc;
    var earnedDed = earnedIncomeDeduction(S);
    var basic = 1500000 * (1 + dep);
    var taxable = Math.max(0, S - earnedDed - basic - eePension - eeHealth - eeLtc);
    var sanct = incomeTax(taxable);
    var credit = Math.min(sanct, earnedTaxCredit(sanct, S) + 130000);
    var tax = Math.max(0, sanct - credit);
    var local = Math.floor(tax * 0.1);
    return {
      S: S, eePension: eePension, eeHealth: eeHealth, eeLtc: eeLtc, eeIns: eeIns,
      erPension: erPension, erHealth: erHealth, erLtc: erLtc, erIns: erIns,
      earnedDed: earnedDed, basic: basic, taxable: taxable, sanct: sanct, credit: credit,
      incomeTax: tax, localTax: local, net: S - tax - local - eeIns
    };
  }

  /* 배당소득세: 2,000만원 이하 15.4%, 초과 시 금융소득 종합과세(비교과세·배당가산·배당세액공제) 단순 적용 */
  function dividendTax(dividend, otherBase, year) {
    var D = Math.max(0, dividend);
    if (D <= 0) return { total: 0, withheld: 0, additionalIncome: 0, additionalLocal: 0, effective: 0 };
    var base20 = Math.min(D, 20000000);
    var withheldIncome = Math.floor(base20 * 0.14);
    var withheldLocal = Math.floor(base20 * 0.014);
    if (D <= 20000000) {
      var t0 = withheldIncome + withheldLocal;
      return { total: t0, withheld: t0, additionalIncome: 0, additionalLocal: 0, effective: D ? t0 / D : 0 };
    }
    var R = RATES[year];
    var excess = D - 20000000;
    var grossUp = Math.floor(Math.min(D, excess) * R.grossUp);
    var otherTax = incomeTax(otherBase);
    var method1 = 20000000 * 0.14 + incomeTax(excess + grossUp + otherBase);
    var method2 = D * 0.14 + otherTax;
    var sanct = Math.max(method1, method2);
    var credit = Math.min(grossUp, Math.max(0, method1 - method2));
    var determined = Math.max(0, Math.floor(sanct - credit));
    var allWithheldIncome = Math.floor(D * 0.14);
    var allWithheldLocal = Math.floor(D * 0.014);
    var addIncome = Math.max(0, Math.floor(determined - otherTax - allWithheldIncome));
    var addLocal = Math.floor(addIncome * 0.1);
    var total = allWithheldIncome + allWithheldLocal + addIncome + addLocal;
    return { total: total, withheld: allWithheldIncome + allWithheldLocal, additionalIncome: addIncome,
      additionalLocal: addLocal, effective: D ? total / D : 0, grossUp: grossUp, method1: method1, method2: method2 };
  }

  /* 직장가입자 배당 등 보수 외 소득 2,000만원 초과 시 소득월액보험료 (전액 본인) */
  function extraHealthForDividend(dividend, hasSalary, year) {
    if (!hasSalary) return 0;
    var excess = Math.max(0, dividend - 20000000);
    if (excess <= 0) return 0;
    var R = RATES[year];
    var m = excess / 12;
    var h = Math.floor(m * R.health.total);
    var l = Math.floor(h * R.ltc.rateOfHealth);
    return (h + l) * 12;
  }

  /* ════════════════════════════════════════════════════════════
     1. 법인 대표 실수령 계산기
     ════════════════════════════════════════════════════════════ */
  /* 급여 + 회사 부담 4대보험 ≤ 법인 이익 이 되는 최대 급여 */
  function maxFeasibleSalary(P, dep, year) {
    if (P <= 0) return 0;
    var lo = 0, hi = P;
    for (var i = 0; i < 50; i++) {
      var mid = (lo + hi) / 2;
      if (mid + salaryBreakdown(mid, dep, year).erIns <= P) lo = mid; else hi = mid;
    }
    return Math.floor(lo / 1000) * 1000;
  }
  function ceoDetail(v) {
    var year = String(v.year) === '2025' ? 2025 : 2026;
    var P = pos(v.profit);
    var dep = Math.max(0, Math.round(n0(v.dependents)));
    var maxS = maxFeasibleSalary(P, dep, year);
    var S = clamp(pos(v.salary), 0, maxS);
    var sb = salaryBreakdown(S, dep, year);
    var corpBase = Math.max(0, P - S - sb.erIns);
    var cTax = corporateTax(corpBase, year);
    var cLocal = Math.floor(cTax * 0.1);
    var dividend = Math.max(0, corpBase - cTax - cLocal);
    var dt = dividendTax(dividend, sb.taxable, year);
    var extraHealth = extraHealthForDividend(dividend, S > 0, year);
    var salaryNet = sb.net;
    var dividendNet = Math.max(0, dividend - dt.total - extraHealth);
    var net = salaryNet + dividendNet;
    return { year: year, profit: P, dep: dep, salary: S, sb: sb, corpBase: corpBase, corpTax: cTax, corpLocal: cLocal,
      dividend: dividend, divTax: dt, extraHealth: extraHealth, salaryNet: salaryNet, dividendNet: dividendNet,
      net: net, monthly: net / 12 };
  }

  function ceoNet(v) {
    var d = ceoDetail(v);
    // 최적 급여 구간 찾기 (1만원~500만원 단위로 훑는다)
    var P = d.profit, dep = d.dep, year = d.year;
    var step = P <= 120000000 ? 1000000 : P <= 600000000 ? 2500000 : P <= 3000000000 ? 10000000 : 50000000;
    var best = { salary: 0, net: -1 };
    var pts = [];
    var maxS = maxFeasibleSalary(P, dep, year);
    for (var s = 0; s <= maxS + step; s += step) {
      var x = Math.min(s, maxS);
      var val = ceoDetail({ profit: P, salary: x, dependents: dep, year: year }).net;
      pts.push({ s: x, net: val });
      if (val > best.net) best = { salary: x, net: val };
    }
    var thresh = best.net * 0.997;
    var lo = null, hi = null;
    pts.forEach(function (p) { if (p.net >= thresh) { if (lo == null) lo = p.s; hi = p.s; } });
    var bestD = ceoDetail({ profit: P, salary: best.salary, dependents: dep, year: year });

    var rows = [
      { sec: '법인에서' },
      { k: '법인 예상 이익 (급여 차감 전)', v: won(d.profit) },
      { k: '대표 연 급여 (세전)', v: won(d.salary), sub: '월 ' + won(d.salary / 12) },
      { k: '회사 부담 4대보험 (대표분)', v: '-' + won(d.sb.erIns), cls: 'minus' },
      { k: '법인 과세표준', v: won(d.corpBase) },
      { k: '법인세 + 지방소득세', v: '-' + won(d.corpTax + d.corpLocal), cls: 'minus' },
      { k: '배당 가능 이익 (전액 배당 가정)', v: won(d.dividend) },
      { sec: '대표 개인에게' },
      { k: '급여 소득세 + 지방소득세', v: '-' + won(d.sb.incomeTax + d.sb.localTax), cls: 'minus' },
      { k: '급여 4대보험 (대표 본인 부담)', v: '-' + won(d.sb.eeIns), cls: 'minus' },
      { k: '급여 실수령', v: won(d.salaryNet), cls: 'sub' },
      { k: '배당소득세' + (d.dividend > 20000000 ? ' (종합과세 포함)' : ' (15.4%)'), v: '-' + won(d.divTax.total), cls: 'minus' },
      { k: '건강보험 소득월액보험료 (배당 초과분)', v: '-' + won(d.extraHealth), cls: 'minus' },
      { k: '배당 실수령', v: won(d.dividendNet), cls: 'sub' },
      { k: '합계 연 실수령', v: won(d.net), cls: 'strong' },
      { k: '합계 월 실수령', v: won(d.monthly), cls: 'strong' }
    ];

    var notes = [];
    notes.push('법인세는 2026년 사업연도부터 10/20/22/25%(2025년 9/19/21/24%)가 적용돼요. 지방소득세 10%를 함께 넣었어요.');
    notes.push('부양가족 ' + (d.dep + 1) + '명(본인 포함) 기준 기본공제·보험료 공제·근로소득세액공제·표준세액공제 13만원을 반영한 단순 추정이에요.');
    if (d.dividend > 20000000) notes.push('배당이 2,000만원을 넘어 금융소득 종합과세를 단순 계산했어요(배당가산 10%, 배당세액공제, 비교과세). 실제 신고는 세무사 확인이 필요해요.');
    if (d.salary <= 0) notes.push('대표 급여가 0원이면 건강보험 지역가입자로 따로 보험료가 부과돼요(이 계산에는 미포함).');
    else if (d.dividend > 20000000) notes.push('직장가입자 보수 외 소득(배당) 2,000만원 초과분에 건강보험 소득월액보험료가 추가로 붙어요.');
    notes.push('법인 비용으로 인정되는 급여는 정관·주주총회 결의 등 임원보수 한도 안의 금액이에요. 가지급금·감면·최저한세는 반영하지 않았어요.');

    var diff = best.net - d.net;
    var tips = [];
    tips.push('최적 구간: 급여 약 ' + wonShort(best.salary) + ' + 배당 약 ' + wonShort(bestD.dividend) + ' → 연 실수령 약 ' + wonShort(best.net));
    if (lo != null && hi != null) tips.push('실수령이 최대와 거의 같은(99.7% 이상) 급여 범위: ' + wonShort(lo) + ' ~ ' + wonShort(hi));
    if (diff > 10000) tips.push('지금 급여 설정은 최적 구간보다 연 ' + wonShort(diff) + ' 적어요. 급여 칸을 바꿔 보세요.');
    else tips.push('지금 급여 설정이 최적 구간과 거의 같아요.');
    tips.push('급여는 소득세율이 법인세+배당소득세보다 낮은 구간까지가 유리한 경우가 많아요. 배당은 2,000만원 이하일 때 15.4%로 끝나요.');

    return {
      hero: { label: '대표 연 실수령액 (세후)', value: wonShort(d.net), sub: '월 약 ' + wonShort(d.monthly) + ' · 급여 ' + wonShort(d.salary) + ' + 배당 ' + wonShort(d.dividend) },
      kpis: [
        { k: '법인세+지방소득세', v: wonShort(d.corpTax + d.corpLocal) },
        { k: '대표 소득세 합계', v: wonShort(d.sb.incomeTax + d.sb.localTax + d.divTax.total) },
        { k: '대표 4대보험+건보 추가', v: wonShort(d.sb.eeIns + d.extraHealth) },
        { k: '최적 급여 구간', v: wonShort(best.salary) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     2. 사장님 노란우산 공제 계산기
     ════════════════════════════════════════════════════════════ */
  function yellowDeductionLimit(baseIncome) {
    if (baseIncome <= 40000000) return 6000000;
    if (baseIncome <= 60000000) return 5000000;
    if (baseIncome <= 100000000) return 4000000;
    return 2000000;
  }
  function yellow(v) {
    var kind = v.kind === 'corp' ? 'corp' : 'sole';
    var income = pos(v.income);
    var paid = pos(v.paid);
    var eligible = true, baseIncome = income, gross = null, why = '';
    if (kind === 'corp') {
      gross = income;
      if (gross > 80000000) { eligible = false; baseIncome = 0; why = '법인 대표는 총급여 8,000만원 이하일 때만 소득공제를 받을 수 있어요.'; }
      else baseIncome = Math.max(0, gross - earnedIncomeDeduction(gross)); // 근로소득금액
    }
    var limit = eligible ? yellowDeductionLimit(baseIncome) : 0;
    var deduct = Math.min(paid, limit);
    var mr = eligible && baseIncome > 0 ? incomeMarginal(baseIncome) : 0.06;
    if (kind === 'corp') mr = baseIncome > 0 ? incomeMarginal(baseIncome) : 0.06;
    var localRate = mr * 1.1;
    var saving = eligible ? Math.round(deduct * localRate) : 0;
    var room = Math.max(0, limit - paid);

    var rows = [
      { k: '가입자 구분', v: kind === 'corp' ? '법인 대표' : '개인사업자' },
      { k: kind === 'corp' ? '올해 총급여' : '올해 사업소득금액', v: won(income) }
    ];
    if (kind === 'corp') rows.push({ k: '근로소득금액 (총급여 − 근로소득공제)', v: eligible ? won(baseIncome) : '소득공제 대상 아님' });
    rows.push({ k: '올해 납입액', v: won(paid) });
    rows.push({ k: '2025·2026년 소득공제 한도', v: eligible ? won(limit) : '0원', cls: 'strong' });
    rows.push({ k: '올해 소득공제 적용액', v: won(deduct) });
    rows.push({ k: '한도까지 추가 납입 가능액', v: won(room), cls: room > 0 ? 'plus' : '' });
    rows.push({ k: '예상 한계세율 (종합소득세+지방)', v: eligible ? pct(localRate, 1) : '-' });
    rows.push({ k: '예상 절세액', v: eligible ? won(saving) : '0원', cls: 'strong' });

    var notes = [];
    notes.push('2025년 납입분부터 한도가 올라 4,000만원 이하 600만원 · 4,000~6,000만원 500만원 · 6,000만~1억원 400만원 · 1억원 초과 200만원이에요.');
    notes.push('소득공제는 「올해 납입액」과 「한도」 중 적은 금액이에요. 한도를 넘긴 납입액은 다음 해로 넘어가지 않아요.');
    if (kind === 'corp') notes.push('법인 대표는 총급여 8,000만원 이하일 때 근로소득금액(총급여 − 근로소득공제)을 기준으로 공제돼요.');
    else notes.push('2019년 이후 가입자는 부동산임대업 소득이 있으면 그 비율만큼 소득공제가 줄어요.');
    notes.push('예상 절세액은 입력한 소득을 과세표준으로 단순 적용한 참고값이에요. 중도해지하면 소득공제가 배제되고 공제금에 퇴직소득세가 붙을 수 있어요.');
    if (!eligible) notes.unshift(why);

    var tips = [
      '한계세율 구간이 높을수록 절세 효과가 커요(6.6%~49.5%).',
      '여유자금으로 오래 납입하는 편이 유리해요. 납입·중도해지 조건은 노란우산(중소기업중앙회) 안내를 확인하세요.'
    ];
    if (room > 0 && eligible) tips.unshift('한도까지 ' + wonShort(room) + ' 더 납입할 수 있어요 → 예상 절세 ' + wonShort(Math.round(room * localRate)) + ' 추가');

    return {
      hero: { label: eligible ? '올해 소득공제 한도' : '소득공제 불가', value: eligible ? wonShort(limit) : '0원',
        sub: eligible ? (deduct > 0 ? '예상 절세 약 ' + wonShort(saving) : '납입액을 넣으면 절세액을 알려드려요') : '총급여 8,000만원 초과' },
      kpis: [
        { k: '올해 공제 적용액', v: eligible ? wonShort(deduct) : '0원' },
        { k: '예상 절세액', v: eligible ? wonShort(saving) : '0원' },
        { k: '추가 납입 가능', v: eligible ? wonShort(room) : '0원' },
        { k: '적용 한계세율', v: eligible ? pct(localRate, 1) : '-' }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     3. 직원 인건비·4대보험 계산기
     ════════════════════════════════════════════════════════════ */
  function payroll(v) {
    var year = String(v.year) === '2025' ? 2025 : 2026;
    var R = RATES[year];
    var pay = pos(v.pay);
    var W = v.payType === 'year' ? pay / 12 : pay;
    var N = clamp(pos(v.meal), 0, 200000);
    var dep = Math.max(0, Math.round(n0(v.dependents)));
    var accRate = clamp(n0(v.accident), 0, 30) / 100;
    var stabRate = clamp(n0(v.stability), 0, 2) / 100;

    var pBase = clamp(W, R.pension.minBase, R.pension.maxBase);
    var eePension = fl(pBase * R.pension.emp), erPension = fl(pBase * R.pension.er);
    var eeHealth = fl(W * R.health.emp), erHealth = fl(W * R.health.er);
    var eeLtc = fl(eeHealth * R.ltc.rateOfHealth), erLtc = fl(erHealth * R.ltc.rateOfHealth);
    var eeEmpIns = fl(W * R.unemployment.emp), erEmpIns = fl(W * R.unemployment.er);
    var erStab = fl(W * stabRate);
    var erAcc = fl(W * accRate);

    var annualGross = W * 12;
    var eePenY = eePension * 12, eeHealthY = (eeHealth + eeLtc) * 12;
    var earnedDed = earnedIncomeDeduction(annualGross);
    var basic = 1500000 * (1 + dep);
    var incomeBase = Math.max(0, annualGross - earnedDed - basic - eePenY - eeHealthY);
    var sanct = incomeTax(incomeBase);
    var credit = Math.min(sanct, earnedTaxCredit(sanct, annualGross) + 130000);
    var annualTax = Math.max(0, sanct - credit);
    var monthTax = Math.floor(annualTax / 12 / 10) * 10;
    var monthLocal = Math.floor(monthTax * 0.1 / 10) * 10;

    var eeDeduct = eePension + eeHealth + eeLtc + eeEmpIns + monthTax + monthLocal;
    var net = W + N - eeDeduct;
    var erInsurance = erPension + erHealth + erLtc + erEmpIns + erStab + erAcc;
    var severance = Math.floor((W + N) / 12);
    var companyCost = W + N + erInsurance + severance;

    var rows = [
      { sec: '급여' },
      { k: '세전 월 급여', v: won(W) },
      { k: '월 식대 (비과세)', v: won(N), sub: '최대 20만원' },
      { k: '월 급여 합계 (지급액)', v: won(W + N), cls: 'sub' },
      { sec: '직원 부담 (월)' },
      { k: '국민연금 (' + pct(R.pension.emp * 100, 2) + ')', v: '-' + won(eePension) },
      { k: '건강보험 (' + pct(R.health.emp * 100, 2) + ')', v: '-' + won(eeHealth) },
      { k: '장기요양보험 (건강보험의 ' + pct(R.ltc.rateOfHealth * 100, 2) + ')', v: '-' + won(eeLtc) },
      { k: '고용보험 (' + pct(R.unemployment.emp * 100, 1) + ')', v: '-' + won(eeEmpIns) },
      { k: '소득세 (연말정산 기준 추정)', v: '-' + won(monthTax) },
      { k: '지방소득세 (10%)', v: '-' + won(monthLocal) },
      { k: '직원 공제 합계', v: '-' + won(eeDeduct), cls: 'minus' },
      { k: '직원 월 실수령액', v: won(net), cls: 'strong' },
      { sec: '회사 부담 (월)' },
      { k: '국민연금 (' + pct(R.pension.er * 100, 2) + ')', v: won(erPension) },
      { k: '건강보험 (' + pct(R.health.er * 100, 2) + ')', v: won(erHealth) },
      { k: '장기요양보험', v: won(erLtc) },
      { k: '고용보험 실업급여 (' + pct(R.unemployment.er * 100, 1) + ')', v: won(erEmpIns) },
      { k: '고용안정·직업능력개발 (' + pct(stabRate * 100, 2) + ')', v: won(erStab) },
      { k: '산재보험 (' + pct(accRate * 100, 2) + ', 사업주 전액)', v: won(erAcc) },
      { k: '회사 부담 4대보험 합계', v: won(erInsurance), cls: 'sub' },
      { k: '퇴직금 충당 (지급액의 1/12)', v: won(severance) },
      { k: '회사 총 인건비 (월)', v: won(companyCost), cls: 'strong' },
      { k: '회사 총 인건비 (연)', v: won(companyCost * 12), cls: 'strong' }
    ];

    var notes = [
      year + '년 요율: 국민연금 9.5%(각 4.75%)·건강보험 7.19%(각 3.595%)·장기요양 건강보험료의 13.14%·고용보험 실업급여 1.8%(각 0.9%).',
      '소득세는 연말정산 기준으로 단순 계산한 추정이에요. 실제 원천징수(간이세액표)는 부양가족·공제 선택에 따라 달라져요.',
      '식대 비과세는 월 20만원까지 반영했어요. 초과분은 과세 대상이에요.',
      '산재보험료율은 업종마다 달라요(2026년 0.5%~18.5%). 기본값 0.7%는 참고용으로 꼭 확인해 주세요.',
      '퇴직금 충당은 1개월 이상 계속 근무한 직원(주 15시간 이상)에게 발생해요.'
    ];
    var tips = [
      '직원 1명을 채용하면 월 급여의 약 ' + pct(companyCost / (W || 1) * 100, 1) + ' 정도가 회사 총 부담이에요.',
      '2026년 최저임금은 시급 10,320원(주 40시간 월 209시간 2,156,880원)이에요.'
    ];
    if (W / 12 * 12 < MIN_WAGE_2026 * 209) tips.push('월 급여가 최저임금 월 환산액(2,156,880원)보다 낮아요. 최저임금 이상인지 확인해 주세요.');

    return {
      hero: { label: '회사 총 인건비 (월, 퇴직금 충당 포함)', value: wonShort(companyCost),
        sub: '직원 월 실수령 약 ' + wonShort(net) + ' · 연 총 인건비 ' + wonShort(companyCost * 12) },
      kpis: [
        { k: '직원 월 실수령', v: wonShort(net) },
        { k: '회사 부담 4대보험', v: wonShort(erInsurance) },
        { k: '퇴직금 충당', v: wonShort(severance) },
        { k: '직원 공제 합계', v: wonShort(eeDeduct) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     4. 프리랜서 3.3% 계산기 (양방향)
     ════════════════════════════════════════════════════════════ */
  function freelanceTax(contract) {
    contract = Math.max(0, Math.round(contract));
    var inc = fl(contract * 0.03);
    var loc = Math.floor(inc * 0.1 / 10 + 1e-9) * 10;
    return { contract: contract, inc: inc, loc: loc, total: inc + loc, net: contract - inc - loc };
  }
  function freelance(v) {
    var mode = v.mode === 'toGross' ? 'toGross' : 'toNet';
    var amt = pos(v.amount);
    var r;
    if (mode === 'toNet') {
      r = freelanceTax(amt);
    } else {
      var guess = Math.round(amt / 0.967);
      var best = freelanceTax(guess), bestDiff = Math.abs(best.net - amt);
      for (var d = -3; d <= 3; d++) {
        var c = freelanceTax(guess + d);
        var df = Math.abs(c.net - amt);
        if (df < bestDiff) { best = c; bestDiff = df; }
      }
      r = best;
    }
    var rows = [
      { k: '계약금액 (세전)', v: won(r.contract), cls: 'strong' },
      { k: '소득세 (3%)', v: '-' + won(r.inc), cls: 'minus' },
      { k: '지방소득세 (소득세의 10% = 0.3%)', v: '-' + won(r.loc), cls: 'minus' },
      { k: '원천징수 합계 (3.3%)', v: '-' + won(r.total), cls: 'minus' },
      { k: '실지급액 (세후)', v: won(r.net), cls: 'strong' },
      { k: '실수령률', v: r.contract ? pct(r.net / r.contract * 100, 2) : '-' }
    ];
    var notes = [
      '3.3%는 소득세 3% + 지방소득세 0.3%예요. 사업소득(인적용역)을 지급할 때 원천징수하는 비율이에요.',
      '3.3%는 최종 세금이 아니라 미리 낸 세금이에요. 다음 해 5월 종합소득세 신고에서 필요경비·공제·세율을 반영해 환급받거나 더 낼 수 있어요.',
      '일용직(일급 15만원 공제, 실효 2.7%)·기타소득(8.8%)·강연료 등과는 다른 제도예요.',
      '지급하는 사업주는 지급명세서 제출과 원천세 신고(다음 달 10일까지)를 해야 해요.'
    ];
    var tips = ['실지급액을 알면 계약금액을 역산할 수 있어요 — 위의 방향을 「실지급액 → 계약금액」으로 바꿔 보세요.',
      '월 3,000,000원 계약이면 세후 2,901,000원(소득세 90,000원 + 지방소득세 9,000원)이에요.'];
    return {
      hero: { label: mode === 'toNet' ? '실지급액 (세후)' : '계약금액 (세전)', value: wonShort(mode === 'toNet' ? r.net : r.contract),
        sub: mode === 'toNet' ? ('계약금 ' + wonShort(r.contract) + ' − 원천징수 ' + wonShort(r.total)) : ('실지급 ' + wonShort(r.net) + ' 기준 역산') },
      kpis: [
        { k: '소득세 3%', v: wonShort(r.inc) },
        { k: '지방소득세 0.3%', v: wonShort(r.loc) },
        { k: '원천징수 합계', v: wonShort(r.total) },
        { k: '실수령률', v: r.contract ? pct(r.net / r.contract * 100, 1) : '-' }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     5. 부가가치세(VAT) 예상 계산기
     ════════════════════════════════════════════════════════════ */
  var VAT_SECTORS = [
    { v: '0.15', t: '소매업·음식점업 (부가가치율 15%)' },
    { v: '0.20', t: '제조업·농림어업·소화물운송 (20%)' },
    { v: '0.25', t: '숙박업 (25%)' },
    { v: '0.30', t: '건설업·운수창고·정보통신·기타 서비스업 (30%)' },
    { v: '0.40', t: '금융·보험·전문·과학·기술·부동산임대 등 (40%)' }
  ];
  function vat(v) {
    var type = v.type === 'simple' ? 'simple' : 'general';
    var sales = pos(v.sales), purchase = pos(v.purchase), card = pos(v.card);
    var cardCredit = Math.min(10000000, fl(card * 0.013));
    var rows = [], notes = [], tips = [], hero, kpis;

    if (type === 'general') {
      var outTax = fl(sales * 10 / 110);
      var inTax = fl(purchase * 10 / 110);
      var before = outTax - inTax;
      var payable = before > 0 ? Math.max(0, before - cardCredit) : before;
      var refund = payable < 0 ? -payable : 0;
      hero = refund > 0
        ? { label: '예상 환급세액', value: wonShort(refund), sub: '매입세액이 매출세액보다 많아요' }
        : { label: '예상 납부세액', value: wonShort(payable), sub: '매출세액 ' + wonShort(outTax) + ' − 매입세액 ' + wonShort(inTax) + (cardCredit ? ' − 카드 공제 ' + wonShort(Math.min(cardCredit, Math.max(0, before))) : '') };
      kpis = [
        { k: '매출세액 (매출×10/110)', v: wonShort(outTax) },
        { k: '매입세액 (매입×10/110)', v: wonShort(inTax) },
        { k: '카드 발행세액공제 (1.3%)', v: wonShort(before > 0 ? Math.min(cardCredit, before) : 0) },
        { k: '예상 납부(환급)세액', v: wonShort(Math.abs(payable)) }
      ];
      rows = [
        { k: '한 해 매출 (부가세 포함 공급대가)', v: won(sales) },
        { k: '매출세액 (× 10/110)', v: won(outTax) },
        { k: '한 해 매입 (부가세 포함 공급대가)', v: won(purchase) },
        { k: '매입세액 (× 10/110)', v: '-' + won(inTax) },
        { k: '차감 세액', v: won(before), cls: 'sub' },
        { k: '신용카드·현금영수증 매출 발행액', v: won(card) },
        { k: '카드 발행세액공제 (1.3%, 연 최대 1,000만원)', v: '-' + won(before > 0 ? Math.min(cardCredit, before) : 0) },
        refund > 0 ? { k: '예상 환급세액', v: won(refund), cls: 'strong' } : { k: '예상 납부세액', v: won(payable), cls: 'strong' }
      ];
      notes = [
        '일반과세자는 매출세액 − 매입세액이 기본이에요. 매입세액이 더 크면 환급되지만, 신용카드 발행세액공제는 납부세액이 있을 때만 쓸 수 있어요.',
        '신용카드·현금영수증 발행세액공제는 직전 연도 공급가액 10억원 이하 개인사업자가 대상이고, 2026년 12월 31일까지 1.3%·연 1,000만원 한도예요(2027년부터 1%·500만원).',
        '접대비·비영업용 승용차 등 매입세액 불공제 대상과 의제매입세액·대손세액·가산세는 반영하지 않았어요.'
      ];
      tips = ['신고·납부 기한: 1월 25일(2기 확정), 4월 25일(1기 예정), 7월 25일(1기 확정), 10월 25일(2기 예정)이에요.', '매입 세금계산서·카드전표를 빠짐없이 모으는 것이 절세의 기본이에요.'];
    } else {
      var rate = n0(v.sector); if (!rate) rate = 0.15;
      var outTaxS = fl(sales * rate * 0.10);
      var purchaseCredit = fl(purchase * 0.005);
      var creditTotal = purchaseCredit + cardCredit;
      var raw = outTaxS - creditTotal;
      var exempt = sales < 48000000;
      var payableS = exempt ? 0 : Math.max(0, raw);
      var usedCard = 0;
      if (!exempt && raw > 0) usedCard = Math.min(cardCredit, Math.max(0, outTaxS - purchaseCredit));
      var usedPurchase = !exempt && raw > 0 ? Math.min(purchaseCredit, outTaxS) : purchaseCredit;
      hero = exempt
        ? { label: '부가세 납부의무 면제', value: '0원', sub: '공급대가 4,800만원 미만 — 신고서는 제출해야 해요' }
        : { label: '예상 납부세액', value: wonShort(payableS), sub: '매출세액 ' + wonShort(outTaxS) + ' − 공제 ' + wonShort(Math.min(creditTotal, outTaxS)) };
      kpis = [
        { k: '매출세액 (공급대가×' + pct(rate * 100, 0) + '×10%)', v: wonShort(outTaxS) },
        { k: '매입 공제 (매입×0.5%)', v: wonShort(purchaseCredit) },
        { k: '카드 발행세액공제 (1.3%)', v: wonShort(cardCredit) },
        { k: '예상 납부세액', v: exempt ? '면제' : wonShort(payableS) }
      ];
      rows = [
        { k: '한 해 매출 (부가세 포함 공급대가)', v: won(sales) },
        { k: '업종별 부가가치율', v: pct(rate * 100, 0) },
        { k: '매출세액 (공급대가 × 부가가치율 × 10%)', v: won(outTaxS) },
        { k: '세금계산서 등 받은 매입 공급대가', v: won(purchase) },
        { k: '매입 공제 (매입 × 0.5%)', v: '-' + won(purchaseCredit) },
        { k: '신용카드·현금영수증 매출 발행액', v: won(card) },
        { k: '카드 발행세액공제 (1.3%, 연 최대 1,000만원)', v: '-' + won(cardCredit) },
        { k: '공제 합계 (납부세액을 넘으면 0원)', v: '-' + won(Math.min(creditTotal, outTaxS)) },
        exempt ? { k: '납부의무', v: '면제 (공급대가 4,800만원 미만)', cls: 'strong' } : { k: '예상 납부세액', v: won(payableS), cls: 'strong' }
      ];
      notes = [
        '간이과세자는 매출세액(공급대가 × 업종별 부가가치율 × 10%)에서 매입 0.5%·카드 1.3% 공제를 빼요. 공제가 세액을 넘어도 환급은 없어요.',
        '한 해 공급대가가 4,800만원 미만이면 납부의무가 면제돼요(신고서는 제출). 1억 400만원 이상이면 다음 해 7월부터 일반과세자로 바뀌어요.',
        '부가가치율: 소매·음식점 15% · 제조·농림어업 20% · 숙박 25% · 건설·운수창고·정보통신·기타 서비스 30% · 금융·전문·부동산 등 40%.',
        '카드 발행세액공제는 주로 소비자를 상대하는 업종 등 대상이에요(직전 연도 공급가액 10억원 이하, 2026.12.31까지 1.3%·연 1,000만원).'
      ];
      if (sales >= 104000000) notes.unshift('올해 공급대가가 1억 400만원 이상 → 내년 7월 1일부터 일반과세자로 전환돼요.');
      if (exempt) notes.unshift('공급대가가 4,800만원 미만이면 납부세액은 0원이지만 신고서는 제출해야 해요.');
      tips = ['간이과세자 신고·납부 기한은 다음 해 1월 25일이에요.', '매입 세금계산서(사업용 카드 포함)를 받아 두면 매입 공급대가의 0.5%를 공제받을 수 있어요.'];
      if (rate === 0.15) tips.push('소매·음식점업은 공급대가의 1.5%에서 공제를 뺀 금액이 대략적인 세부담이에요.');
    }
    return { hero: hero, kpis: kpis, rows: rows, notes: notes, tips: tips };
  }

  /* ════════════════════════════════════════════════════════════
     6. 종합소득세 예상 계산기
     ════════════════════════════════════════════════════════════ */
  function incomeTaxCalc(v) {
    var mode = v.mode === 'base' ? 'base' : 'income';
    var income = pos(v.income);
    var dep = Math.max(0, Math.round(n0(v.dependents)));
    var otherDed = pos(v.otherDed);
    var paid = pos(v.paid);
    var baseInput = pos(v.base);
    var basicDed = 1500000 * (1 + dep);
    var taxable;
    if (mode === 'base') taxable = baseInput;
    else taxable = Math.max(0, income - basicDed - otherDed);
    var sanct = incomeTax(taxable);
    var credit = Math.min(sanct, 130000); // 표준세액공제 13만원 가정
    var determined = Math.max(0, sanct - credit);
    var local = Math.floor(determined * 0.1 / 10) * 10;
    var total = determined + local;
    var diff = total - paid;
    var b = bracketOf(taxable, INCOME_BRACKETS);
    var rows = [];
    if (mode === 'income') {
      rows.push({ k: '연간 사업소득금액 (매출 − 필요경비)', v: won(income) });
      rows.push({ k: '기본공제 (본인 150만 + 부양가족 ' + dep + '명×150만)', v: '-' + won(basicDed) });
      rows.push({ k: '그 밖의 소득공제 (노란우산·연금저축 등)', v: '-' + won(otherDed) });
    }
    rows.push({ k: '종합소득 과세표준', v: won(taxable), cls: 'strong' });
    rows.push({ k: '적용 세율 (구간)', v: pct(b.rate * 100, 0) + (b.ded ? ' · 누진공제 ' + won(b.ded) : '') });
    rows.push({ k: '산출세액 (과세표준×세율−누진공제)', v: won(sanct) });
    rows.push({ k: '표준세액공제 (13만원 가정)', v: '-' + won(credit) });
    rows.push({ k: '결정세액', v: won(determined) });
    rows.push({ k: '지방소득세 (10%)', v: won(local) });
    rows.push({ k: '총 세액 (소득세 + 지방소득세)', v: won(total), cls: 'strong' });
    rows.push({ k: '이미 낸 세금 (중간예납·원천징수)', v: '-' + won(paid) });
    rows.push(diff >= 0 ? { k: '예상 납부액', v: won(diff), cls: 'strong' } : { k: '예상 환급액', v: won(-diff), cls: 'plus' });

    var notes = [
      '소득세는 과세표준(소득금액 − 소득공제)에 6%~45% 누진세율을 적용하고, 산출세액에서 세액공제를 뺀 금액이에요. 지방소득세 10%가 따로 붙어요.',
      '표준세액공제 13만원만 반영했어요. 실제로는 노란우산·연금저축·의료비·자녀 세액공제 등에 따라 달라지고, 사업소득 외 근로·임대·금융소득이 있으면 합산돼요.',
      '신고·납부 기한은 5월 1일~5월 31일(성실신고확인 대상자는 6월 30일)이에요.',
      '노란우산 공제를 늘리면 과세표준이 줄어드는 효과가 있어요(노란우산 계산기에서 한도 확인).'
    ];
    var tips = ['2025년 귀속부터 노란우산 소득공제 한도가 4,000만원 이하 600만원 등으로 올라요.',
      '사업용 카드·적격증빙을 빠짐없이 챙기면 필요경비 인정이 수월해요.'];
    return {
      hero: diff >= 0 ? { label: '예상 납부세액 (소득세+지방소득세)', value: wonShort(diff), sub: '과세표준 ' + wonShort(taxable) + ' · 세율 ' + pct(b.rate * 100, 0) }
        : { label: '예상 환급세액', value: wonShort(-diff), sub: '기납부세액이 총 세액보다 많아요' },
      kpis: [
        { k: '과세표준', v: wonShort(taxable) },
        { k: '산출세액', v: wonShort(sanct) },
        { k: '총 세액 (지방세 포함)', v: wonShort(total) },
        { k: '기납부세액', v: wonShort(paid) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     7. 법인세 예상 계산기
     ════════════════════════════════════════════════════════════ */
  function corpTaxCalc(v) {
    var year = String(v.year) === '2025' ? 2025 : 2026;
    var base = pos(v.base);
    var bs = RATES[year].corporate;
    var tax = corporateTax(base, year);
    var local = Math.floor(tax * 0.1);
    var total = tax + local;
    var b = bracketOf(base, bs);
    var rows = [{ k: '과세표준 (각 사업연도 소득)', v: won(base), cls: 'strong' }, { sec: '구간별 세액' }];
    var prev = 0;
    for (var i = 0; i < bs.length && base > prev; i++) {
      var br = bs[i];
      var top = Math.min(base, br.upTo === Infinity ? base : br.upTo);
      var amt = Math.max(0, top - prev);
      if (amt > 0) {
        rows.push({ k: '  ' + wonShort(prev) + ' 초과 ~ ' + (br.upTo === Infinity ? '이상' : wonShort(br.upTo)) + '까지 · ' + pct(br.rate * 100, 0), v: won(Math.floor(amt * br.rate)) });
      }
      prev = br.upTo;
    }
    rows.push({ k: '산출세액 (과세표준×세율−누진공제)', v: won(tax), cls: 'sub' });
    rows.push({ k: '지방소득세 (법인세의 10%)', v: won(local) });
    rows.push({ k: '법인세 + 지방소득세 합계', v: won(total), cls: 'strong' });
    rows.push({ k: '실효세율 (합계 ÷ 과세표준)', v: base ? pct(total / base * 100, 1) : '-' });

    var notes = [
      year + '년 사업연도 법인세율: ' + (year === 2026 ? '2억원 이하 10% · 2억~200억원 20% · 200억~3,000억원 22% · 3,000억원 초과 25%' : '2억원 이하 9% · 2억~200억원 19% · 200억~3,000억원 21% · 3,000억원 초과 24%') + ' (+ 지방소득세 10%).',
      '2026년 1월 1일 이후 개시하는 사업연도부터 법인세율이 구간별로 1%p 올랐어요(2025년은 9/19/21/24%).',
      '지방소득세는 법인세액의 10%예요. 성실신고확인대상 소규모 법인(부동산임대업 주업 등)은 별도 20% 단일세율이 적용돼요.',
      '세액공제·감면·최저한세·기납부세액(중간예납)은 반영하지 않은 순수 과세표준 기준 계산이에요.'
    ];
    var tips = ['중간예납(8월) 납부액을 빼면 확정 신고 때 낼 세금이에요.', '대표 급여·퇴직금·노란우산 납입 등 비용 인정 항목을 점검하면 과세표준을 줄일 수 있어요.'];
    return {
      hero: { label: '법인세 + 지방소득세', value: wonShort(total), sub: '산출세액 ' + wonShort(tax) + ' · 실효세율 ' + (base ? pct(total / base * 100, 1) : '-') },
      kpis: [
        { k: '산출세액', v: wonShort(tax) },
        { k: '지방소득세', v: wonShort(local) },
        { k: '적용 구간 세율', v: pct(b.rate * 100, 0) },
        { k: '실효세율', v: base ? pct(total / base * 100, 1) : '-' }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     8. 급여 vs 배당 비교 계산기
     ════════════════════════════════════════════════════════════ */
  function salaryVsDividend(v) {
    var year = String(v.year) === '2025' ? 2025 : 2026;
    var R = RATES[year];
    var P = pos(v.amount);
    var dep = Math.max(0, Math.round(n0(v.dependents)));

    // A. 전액 급여: P = 급여 + 회사 부담 4대보험 (법인세 0)
    var lo = 0, hi = P;
    for (var i = 0; i < 50; i++) {
      var mid = (lo + hi) / 2;
      var sbMid = salaryBreakdown(mid, dep, year);
      if (mid + sbMid.erIns <= P) lo = mid; else hi = mid;
    }
    var SA = Math.floor(lo / 1000) * 1000;
    var sbA = salaryBreakdown(SA, dep, year);
    var netA = sbA.net;
    var burdenA = P - netA;
    var insTotalA = sbA.eeIns + sbA.erIns;

    // B. 전액 배당: 법인세 낸 뒤 배당 → 배당소득세 (급여 0 → 지역가입자 건강보험료 소득분 추정)
    var cTaxB = corporateTax(P, year);
    var cLocalB = Math.floor(cTaxB * 0.1);
    var DB = Math.max(0, P - cTaxB - cLocalB);
    var dtB = dividendTax(DB, 0, year);
    var healthB = DB > 10000000 ? Math.floor(DB * R.health.total * (1 + R.ltc.rateOfHealth)) : 0;
    var netB = Math.max(0, DB - dtB.total - healthB);
    var burdenB = P - netB;

    var diff = netA - netB;
    var winner = diff >= 0 ? '급여' : '배당';
    var rows = [
      { sec: 'A. 전액 급여로 받을 때' },
      { k: '연 급여 (세전)', v: won(SA) },
      { k: '회사 부담 4대보험 (법인 비용)', v: won(sbA.erIns) },
      { k: '법인세', v: '0원' },
      { k: '대표 소득세 + 지방소득세', v: '-' + won(sbA.incomeTax + sbA.localTax), cls: 'minus' },
      { k: '대표 4대보험 본인 부담', v: '-' + won(sbA.eeIns), cls: 'minus' },
      { k: '대표 실수령', v: won(netA), cls: 'strong' },
      { k: '총 부담 (세금+4대보험, 회사·대표 합계)', v: won(burdenA), sub: pct(burdenA / (P || 1) * 100, 1) },
      { sec: 'B. 전액 배당으로 받을 때' },
      { k: '법인 과세표준 (= 가져갈 세전 이익)', v: won(P) },
      { k: '법인세 + 지방소득세', v: '-' + won(cTaxB + cLocalB), cls: 'minus' },
      { k: '배당금 (세후 이익)', v: won(DB) },
      { k: '배당소득세' + (DB > 20000000 ? ' (종합과세 포함)' : ' (15.4%)'), v: '-' + won(dtB.total), cls: 'minus' },
      { k: '지역가입자 건강보험료 (소득분 추정)', v: '-' + won(healthB), cls: 'minus' },
      { k: '대표 실수령', v: won(netB), cls: 'strong' },
      { k: '총 부담 (법인세+배당세+건보료)', v: won(burdenB), sub: pct(burdenB / (P || 1) * 100, 1) },
      { sec: '비교' },
      { k: '더 유리한 방법', v: winner + ' (' + wonShort(Math.abs(diff)) + ' 차이)', cls: 'strong' },
      { k: '급여 시 회사 총 부담', v: won(SA + sbA.erIns) },
      { k: '배당 시 법인세 포함 총 부담', v: won(P) }
    ];

    var notes = [
      '같은 금액(' + won(P) + ')을 법인에서 대표 개인에게 가져올 때 급여와 배당의 세금·건강보험료를 비교했어요.',
      '급여는 법인 비용이 되어 법인세를 줄이고, 대표에게는 근로소득세(6~45%)와 4대보험(국민연금·건강·장기요양)이 붙어요.',
      '배당은 법인세(2026년 10/20/22/25%)를 낸 뒤 남은 이익에서 주고, 배당소득세 15.4%(2,000만원 초과 시 종합과세)가 붙어요.',
      '배당만 받으면 지역가입자로 건강보험료가 소득·재산 기준으로 부과돼요(재산 보험료는 미반영, 소득 1,000만원 초과분 기준 단순 추정).',
      '배당해야 할 이익잉여금이 있어야 배당할 수 있고, 대표 급여는 정관·주주총회 한도 안에서 비용으로 인정돼요.'
    ];
    var tips = [
      '보통 소득세율이 15% 이하 구간이면 급여가, 24% 이상 구간이면 배당이 유리해질 수 있어요.',
      '급여와 배당을 섞는 것이 가장 유리한 경우가 많아요 — 「법인 대표 실수령 계산기」에서 최적 구간을 확인하세요.'
    ];
    return {
      hero: { label: '더 유리한 방법: ' + winner, value: (diff >= 0 ? '+' : '-') + wonShort(Math.abs(diff)), sub: '급여 실수령 ' + wonShort(netA) + ' vs 배당 실수령 ' + wonShort(netB) },
      kpis: [
        { k: '급여 실수령', v: wonShort(netA) },
        { k: '배당 실수령', v: wonShort(netB) },
        { k: '급여 총 부담률', v: pct(burdenA / (P || 1) * 100, 1) },
        { k: '배당 총 부담률', v: pct(burdenB / (P || 1) * 100, 1) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     9. 퇴직금·퇴직소득세 계산기
     ════════════════════════════════════════════════════════════ */
  function serviceYearsDeduction(years) {
    if (years <= 5) return years * 1000000;
    if (years <= 10) return 5000000 + (years - 5) * 2000000;
    if (years <= 20) return 15000000 + (years - 10) * 2500000;
    return 40000000 + (years - 20) * 3000000;
  }
  function convertedDeduction(c) {
    if (c <= 8000000) return c;
    if (c <= 70000000) return 8000000 + (c - 8000000) * 0.6;
    if (c <= 100000000) return 45200000 + (c - 70000000) * 0.55;
    if (c <= 300000000) return 61700000 + (c - 100000000) * 0.45;
    return 151700000 + (c - 300000000) * 0.35;
  }
  function serviceYears(join, leave) {
    if (!join || !leave || leave < join) return 0;
    var whole = leave.getFullYear() - join.getFullYear();
    var anniv = new Date(join.getFullYear() + whole, join.getMonth(), join.getDate());
    if (anniv > leave) whole--;
    var hasRem = new Date(join.getFullYear() + whole, join.getMonth(), join.getDate()) < leave;
    return Math.max(0, whole + (hasRem ? 1 : 0));
  }
  function severance(v) {
    var join = parseDate(v.joinDate), leave = parseDate(v.leaveDate);
    var monthly = pos(v.avgMonthly);
    var notes = [], tips = [];
    if (!join || !leave || leave <= join) {
      return {
        hero: { label: '예상 실수령 퇴직금', value: '0원', sub: '입사일·퇴사일을 확인해 주세요' },
        kpis: [{ k: '퇴직금', v: '0원' }, { k: '퇴직소득세', v: '0원' }, { k: '지방소득세', v: '0원' }, { k: '근속연수', v: '-' }],
        rows: [], notes: ['퇴사일이 입사일보다 뒤여야 퇴직금을 계산할 수 있어요.'], tips: []
      };
    }
    var days = Math.round((leave - join) / 86400000) + 1; // 재직일수(입사일·퇴사일 포함)
    var from3 = new Date(leave.getFullYear(), leave.getMonth() - 3, leave.getDate());
    var days3 = Math.max(1, Math.round((leave - from3) / 86400000));
    var dailyAvg = (monthly * 3) / days3;
    var severancePay = fl(dailyAvg * 30 * (days / 365));
    var years = Math.max(1, serviceYears(join, leave));
    var sDed = Math.min(severancePay, serviceYearsDeduction(years));
    var after = Math.max(0, severancePay - sDed);
    var converted = Math.floor(after / years * 12);
    var cDed = Math.min(converted, convertedDeduction(converted));
    var base = Math.max(0, converted - cDed);
    var convTax = incomeTax(base);
    var tax = Math.floor(convTax / 12 * years);
    var local = Math.floor(tax * 0.1);
    var net = severancePay - tax - local;

    var rows = [
      { sec: '퇴직금' },
      { k: '입사일 ~ 퇴사일', v: partnerDate(join) + ' ~ ' + partnerDate(leave) + ' (' + days.toLocaleString('ko-KR') + '일)' },
      { k: '근속연수 (1년 미만 올림)', v: years + '년' },
      { k: '최근 3개월 월평균 임금', v: won(monthly) },
      { k: '최근 3개월 일수', v: days3 + '일' },
      { k: '1일 평균임금 (3개월 임금 ÷ 3개월 일수)', v: won(dailyAvg) },
      { k: '퇴직금 (1일 평균임금 × 30 × 근속연수)', v: won(severancePay), cls: 'strong' },
      { sec: '퇴직소득세 (분류과세·연분연승)' },
      { k: '근속연수공제', v: '-' + won(sDed) },
      { k: '환산급여 (남은 금액 ÷ 근속연수 × 12)', v: won(converted) },
      { k: '환산급여공제', v: '-' + won(cDed) },
      { k: '퇴직소득 과세표준 (환산)', v: won(base) },
      { k: '환산산출세액 (기본세율)', v: won(convTax) },
      { k: '퇴직소득세 (÷12 × 근속연수)', v: '-' + won(tax), cls: 'minus' },
      { k: '지방소득세 (10%)', v: '-' + won(local), cls: 'minus' },
      { k: '예상 실수령 퇴직금', v: won(net), cls: 'strong' }
    ];
    notes = [
      '퇴직금 = 1일 평균임금 × 30일 × (재직일수 ÷ 365). 1일 평균임금은 퇴직 전 3개월 임금총액 ÷ 3개월 총일수예요.',
      '퇴직소득세는 근속연수공제 → 환산급여 → 환산급여공제 → 기본세율(6~45%) → ÷12 × 근속연수 순서로 계산하고 지방소득세 10%가 붙어요.',
      '근속연수는 1년 미만 기간이 있으면 1년으로 올려 계산해요(2023년 이후 퇴직분 기준 공제표).',
      '3개월 평균임금에는 상여금·수당 등 실제 임금이 포함되고 비과세 소득은 빠져요. 중간정산·2012년 이전 입사자 경과조치·IRP 과세이연은 반영하지 않았어요.'
    ];
    tips = [
      'IRP·연금저축으로 받으면 퇴직소득세를 바로 떼지 않고 연금 받을 때까지 미룰 수 있어요.',
      '퇴직금은 퇴직일부터 14일 이내에 지급하는 것이 원칙이에요.',
      '예상 세율: ' + (severancePay ? pct((tax + local) / severancePay * 100, 2) : '-')
    ];
    return {
      hero: { label: '예상 실수령 퇴직금', value: wonShort(net), sub: '퇴직금 ' + wonShort(severancePay) + ' − 세금 ' + wonShort(tax + local) },
      kpis: [
        { k: '퇴직금 총액', v: wonShort(severancePay) },
        { k: '퇴직소득세', v: wonShort(tax) },
        { k: '지방소득세', v: wonShort(local) },
        { k: '근속연수', v: years + '년' }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }
  function partnerDate(d) { return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate(); }

  /* ════════════════════════════════════════════════════════════
     10. 일용직·알바 세금 계산기
     ════════════════════════════════════════════════════════════ */
  function dailyWorker(v) {
    var daily = pos(v.dailyPay);
    var days = Math.max(0, Math.round(n0(v.days)));
    var lump = v.payMode !== 'each';
    var empOn = v.empIns !== 'off';
    var taxableDaily = Math.max(0, daily - 150000);
    var perDayTax = fl(taxableDaily * 0.027);
    var incomeTax;
    if (lump) { var sum = perDayTax * days; incomeTax = sum < 1000 ? 0 : sum; }
    else { incomeTax = (perDayTax < 1000 ? 0 : perDayTax) * days; }
    var localTax = Math.floor(incomeTax * 0.1 / 10) * 10;
    var totalPay = daily * days;
    var empIns = empOn ? Math.floor(totalPay * 0.009 / 10 + 1e-9) * 10 : 0;
    var net = totalPay - incomeTax - localTax - empIns;

    var rows = [
      { k: '일당 (세전)', v: won(daily) },
      { k: '근무일수', v: days + '일' },
      { k: '총 지급액', v: won(totalPay), cls: 'strong' },
      { k: '하루 비과세 공제 (일 15만원)', v: '-' + won(Math.min(daily, 150000)) },
      { k: '하루 과세대상 (일당 − 15만원)', v: won(taxableDaily) },
      { k: '하루 소득세 ((일당−15만)×6%×45%)', v: won(Math.floor(taxableDaily * 0.06) * 0.45) },
      { k: '소득세 합계' + (lump ? ' (모아서 지급 — 합계로 소액부징수 판단)' : ' (날마다 지급 — 하루씩 소액부징수)'), v: '-' + won(incomeTax), cls: 'minus' },
      { k: '지방소득세 (소득세의 10%)', v: '-' + won(localTax), cls: 'minus' },
      { k: '고용보험 (근로자 0.9%)', v: empOn ? '-' + won(empIns) : '제외', cls: empOn ? 'minus' : '' },
      { k: '총 공제액', v: '-' + won(incomeTax + localTax + empIns), cls: 'minus' },
      { k: '예상 실수령액', v: won(net), cls: 'strong' }
    ];
    var notes = [
      '일용근로소득은 하루 15만원을 공제한 금액에 6%를 매기고 근로소득세액공제 55%를 뺀 실효 2.7%로 원천징수해요. 지방소득세는 소득세의 10%예요.',
      '떼는 소득세가 1,000원 미만이면 소액부징수로 0원이 돼요. 하루씩 받으면 일당 약 187,000원까지 소득세가 없고, 여러 날을 모아 받으면 합계로 판단해요.',
      '고용보험은 일용직도 0.9%(근로자 부담)가 적용돼요(65세 이후 새로 고용된 경우 등 제외). 사업주는 별도로 사업주 부담분과 산재보험료를 내요.',
      '같은 사업장에서 1개월 이상 계속 근무하고 월 8일 이상(또는 60시간 이상)이면 국민연금·건강보험 대상이 될 수 있어요(이 계산에는 미포함).',
      '일용근로소득은 분리과세라 연말정산·종합소득세 신고가 없어요. 3.3%가 떼였다면 프리랜서(사업소득)로 신고된 거예요.'
    ];
    var tips = [
      '일당 150,000원 이하 → 소득세 0원',
      '하루씩 받을 때: 일당 187,037원까지 소득세 0원 / 모아 받을 때: 합계 세액 1,000원 이상이면 떼요',
      '3개월 이상 계속 고용(건설공사 1년)이면 일반 근로자로 월급·간이세액표가 적용돼요.'
    ];
    return {
      hero: { label: '예상 실수령액 (세후)', value: wonShort(net), sub: '총 지급 ' + wonShort(totalPay) + ' − 공제 ' + wonShort(incomeTax + localTax + empIns) + ' · 하루 ' + wonShort(days ? net / days : 0) },
      kpis: [
        { k: '총 지급액', v: wonShort(totalPay) },
        { k: '소득세', v: wonShort(incomeTax) },
        { k: '지방소득세', v: wonShort(localTax) },
        { k: '고용보험 (0.9%)', v: empOn ? wonShort(empIns) : '제외' }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     11. 주휴수당·연차수당 계산기
     ════════════════════════════════════════════════════════════ */
  function holidayPay(v) {
    var hourly = pos(v.hourly);
    var weekly = pos(v.weekly);
    var dailyHours = clamp(pos(v.dailyHours) || 8, 1, 8);
    var unused = pos(v.unused);
    var tenure = pos(v.tenure);
    var fivePlus = v.workplace !== 'under';
    var eligible = weekly >= 15;
    var weeklyHours = eligible ? Math.min(weekly, 40) / 40 * 8 : 0;
    var weeklyPay = Math.floor(weeklyHours * hourly);
    var monthlyHours = Math.round((Math.min(weekly, 40) + weeklyHours) * 365 / 7 / 12); /* 주 40시간 → 209시간 */
    var monthlyPay = Math.round(hourly * monthlyHours / 10) * 10;
    var dailyWage = Math.floor(hourly * dailyHours);
    var annualDays = 0;
    if (fivePlus && weekly >= 15) {
      if (tenure < 1) annualDays = Math.min(11, Math.floor(tenure * 12));
      else annualDays = Math.min(25, 15 + Math.floor((Math.floor(tenure) - 1) / 2));
    }
    var annualPay = fl(unused * dailyWage);
    var underMin = hourly > 0 && hourly < MIN_WAGE_2026;

    var rows = [
      { k: '통상시급', v: won(hourly) + (underMin ? ' ⚠ 2026년 최저임금 10,320원 미만' : '') },
      { k: '1주 소정근로시간', v: weekly + '시간' },
      { k: '주휴 대상 (주 15시간 이상)', v: eligible ? '대상' : '제외' },
      { k: '주휴시간 (주 소정 ÷ 40 × 8, 최대 8시간)', v: weeklyHours + '시간' },
      { k: '주휴수당 (주급 기준)', v: won(weeklyPay), cls: 'strong' },
      { k: '월 주휴수당 (× 4.345주)', v: won(Math.round(weeklyPay * 365 / 7 / 12 / 10) * 10) },
      { k: '월 환산 급여 (주휴 포함)', v: won(monthlyPay) },
      { k: '1일 통상임금 (시급 × 1일 소정시간)', v: won(dailyWage) },
      { k: '5인 이상 사업장 여부', v: fivePlus ? '연차 규정 적용' : '연차 규정 미적용(5인 미만)' },
      { k: '근속연수', v: tenure + '년' },
      { k: '법정 연차일수', v: annualDays + '일' },
      { k: '미사용 연차일수', v: unused + '일' },
      { k: '연차수당 (미사용 일수 × 1일 통상임금)', v: won(annualPay), cls: 'strong' }
    ];
    var notes = [
      '주휴수당 = (1주 소정근로시간 ÷ 40) × 8시간 × 시급. 4주 평균 주 15시간 이상이고 소정근로일을 개근해야 받아요(5인 미만 사업장도 적용).',
      '연차수당 = 미사용 연차일수 × 1일 통상임금. 연차는 1년 이상 15일, 3년 이상부터 2년마다 1일 추가(최대 25일)예요.',
      '연차휴가 규정은 상시 근로자 5인 이상 사업장에 적용돼요. 5인 미만은 법정 연차수당이 없어요.',
      '단시간 근로자는 연차·주휴가 근로시간에 비례해요. 월급제라면 주휴수당이 월급(209시간 기준)에 이미 포함돼 있어요.',
      '2026년 최저임금은 시급 10,320원(주 40시간 월 209시간 2,156,880원)이에요.'
    ];
    var tips = [
      '주 40시간·최저시급이면 주휴 82,560원, 월 환산 2,156,880원이에요.',
      '주휴수당은 주휴일까지 근로관계가 유지돼야 발생해요(퇴사 주 마지막 날 확인).',
      '회사가 연차 사용촉진 절차를 밟았다면 미사용 연차수당 지급 의무가 없을 수 있어요.'
    ];
    if (underMin) tips.unshift('시급이 2026년 최저임금 10,320원보다 낮아요 → 최소 10,320원 이상으로 확인해 주세요.');
    return {
      hero: { label: '주휴수당 (주급 기준)', value: wonShort(weeklyPay), sub: '월 환산 급여 ' + wonShort(monthlyPay) + ' · 연차수당 ' + wonShort(annualPay) },
      kpis: [
        { k: '주휴시간', v: weeklyHours + '시간' },
        { k: '월 환산 급여', v: wonShort(monthlyPay) },
        { k: '1일 통상임금', v: wonShort(dailyWage) },
        { k: '연차수당', v: wonShort(annualPay) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     12. 손익분기점(BEP) & 절세 점검표
     ════════════════════════════════════════════════════════════ */
  var CHECKLIST = [
    { id: 'c1', t: '적격증빙(세금계산서·현금영수증·신용카드 매출전표)을 빠짐없이 받았다' },
    { id: 'c2', t: '매입세액 공제 대상과 불공제 대상(접대비·비영업용 승용차 등)을 구분했다' },
    { id: 'c3', t: '노란우산 공제 한도까지 납입하고 납입증명서를 보관했다' },
    { id: 'c4', t: '부가세 신고·납부 기한(1·4·7·10월 25일, 간이는 1월 25일)을 확인했다' },
    { id: 'c5', t: '원천세 신고·납부(매월 10일)와 지급명세서 제출 일정을 챙겼다' },
    { id: 'c6', t: '직원 급여대장·이체내역·4대보험 납부 내역을 보관했다' },
    { id: 'c7', t: '퇴직금 충당(월 급여의 1/12)을 인건비에 반영했다' },
    { id: 'c8', t: '3.3% 프리랜서 지급 시 사업소득 원천징수·지급명세서를 챙겼다' },
    { id: 'c9', t: '법인 대표 급여·배당 설계와 가지급금을 점검했다' },
    { id: 'c10', t: '연금저축·IRP 등 세액공제 대상 납입을 확인했다' }
  ];
  function bep(v) {
    var fixed = pos(v.fixedCost);
    var varPct = clamp(n0(v.varPct), 0, 99.9);
    var target = pos(v.targetProfit);
    var workDays = Math.max(1, Math.round(n0(v.workDays)) || 26);
    var cm = 1 - varPct / 100;
    var bepRev = cm > 0 ? fixed / cm : 0;
    var targetRev = cm > 0 ? (fixed + target) / cm : 0;
    var rows = [
      { k: '월 고정비 (임대료·인건비·기본요금)', v: won(fixed) },
      { k: '변동비율 (매출 대비)', v: pct(varPct, 1) },
      { k: '공헌이익률 (1 − 변동비율)', v: pct(cm * 100, 1), cls: 'strong' },
      { k: '손익분기점(BEP) 월 매출', v: won(bepRev), cls: 'strong' },
      { k: '손익분기 하루 필요 매출 (' + workDays + '일 기준)', v: won(bepRev / workDays) },
      { k: '목표 월 이익', v: won(target) },
      { k: '목표이익 달성 월 매출', v: won(targetRev), cls: 'strong' },
      { k: '목표이익 달성 하루 매출', v: won(targetRev / workDays) }
    ];
    var notes = [
      '손익분기점 매출 = 월 고정비 ÷ 공헌이익률(1 − 변동비율). 목표이익 달성 매출 = (고정비 + 목표이익) ÷ 공헌이익률이에요.',
      '변동비에는 원재료·상품 매입, 배달·결제 수수료 등 매출에 따라 늘어나는 비용을 넣으세요. 고정비에는 임대료·직원 급여·기본요금·보험료 등이 들어가요.',
      '부가가치세는 매출에 붙는 세금이라 위 매출은 부가세 별도(공급가액) 기준으로 보는 것이 계산하기 쉬워요.'
    ];
    var tips = [
      '고정비를 10% 줄이면 손익분기 매출도 약 10% 낮아져요.',
      '변동비율이 80%면 공헌이익률 20% → 고정비 500만원을 회수하려면 월 매출 2,500만원이 필요해요.',
      '아래 절세 점검표를 하나씩 확인해 보세요(체크 내용은 암호화되어 저장·동기화돼요).'
    ];
    return {
      hero: { label: '손익분기점(BEP) 월 매출', value: wonShort(bepRev), sub: '하루 약 ' + wonShort(bepRev / workDays) + ' · 공헌이익률 ' + pct(cm * 100, 1) },
      kpis: [
        { k: '손익분기 월 매출', v: wonShort(bepRev) },
        { k: '하루 필요 매출', v: wonShort(bepRev / workDays) },
        { k: '목표이익 달성 매출', v: wonShort(targetRev) },
        { k: '공헌이익률', v: pct(cm * 100, 1) }
      ],
      rows: rows, notes: notes, tips: tips
    };
  }

  /* ════════════════════════════════════════════════════════════
     계산기 목록 (12가지)
     ════════════════════════════════════════════════════════════ */
  var CALCS = [
    {
      id: 'ceo-net', cat: '대표·절세', icon: '👔', title: '법인 대표 실수령 계산기',
      desc: '법인 이익을 급여·배당으로 받을 때 법인세·소득세·4대보험을 빼고 연/월 실수령액과 최적 급여 구간을 알려드려요.',
      fields: [
        { id: 'profit', label: '올해 법인 예상 이익 (대표 급여·법인세 전)', type: 'money', hint: '대표 급여를 빼기 전 법인 순이익' },
        { id: 'salary', label: '대표 연 급여 (세전)', type: 'money', hint: '월 300만원 = 연 3,600만원' },
        { id: 'year', label: '기준 연도', type: 'seg', options: [{ v: '2026', t: '2026년' }, { v: '2025', t: '2025년' }] },
        { id: 'dependents', label: '부양가족 수 (본인 제외)', type: 'number', hint: '기본공제 1인당 150만원' }
      ],
      defaults: { profit: 100000000, salary: 36000000, year: '2026', dependents: 1 },
      compute: ceoNet
    },
    {
      id: 'yellow', cat: '대표·절세', icon: '🟡', title: '사장님 노란우산 공제 계산기',
      desc: '올해 소득과 납입액으로 노란우산 소득공제 한도·예상 절세액·추가 납입 가능액을 계산해요.',
      fields: [
        { id: 'kind', label: '가입자 구분', type: 'seg', options: [{ v: 'sole', t: '개인사업자' }, { v: 'corp', t: '법인 대표' }] },
        { id: 'income', label: function (v) { return v.kind === 'corp' ? '올해 총급여 (법인 대표)' : '올해 사업소득금액'; }, type: 'money', hint: '소득공제 한도 구간을 정하는 소득' },
        { id: 'paid', label: '올해 노란우산 납입액', type: 'money', hint: '1년 동안 낸 공제부금 합계' }
      ],
      defaults: { kind: 'sole', income: 30000000, paid: 3000000 },
      compute: yellow
    },
    {
      id: 'payroll', cat: '인건비', icon: '👥', title: '직원 인건비·4대보험 계산기',
      desc: '세전 월급·연봉으로 직원 실수령액과 회사가 내는 4대보험·퇴직금 충당을 포함한 총 인건비를 계산해요.',
      fields: [
        { id: 'payType', label: '입력 방식', type: 'seg', options: [{ v: 'month', t: '월급' }, { v: 'year', t: '연봉' }] },
        { id: 'pay', label: function (v) { return v.payType === 'year' ? '세전 연봉' : '세전 월급'; }, type: 'money' },
        { id: 'meal', label: '월 식대 (비과세, 최대 20만원)', type: 'money', hint: '없으면 0' },
        { id: 'dependents', label: '부양가족 수 (본인 제외)', type: 'number', hint: '소득세 추정용' },
        { id: 'year', label: '기준 연도', type: 'seg', options: [{ v: '2026', t: '2026년' }, { v: '2025', t: '2025년' }] },
        { id: 'accident', label: '산재보험료율 (%, 업종별 · 사업주 전액)', type: 'percent', hint: '2026년 0.5~18.5% · 기본 0.7%' },
        { id: 'stability', label: '고용안정·직업능력개발 (%, 사업주)', type: 'percent', hint: '150인 미만 0.25%' }
      ],
      defaults: { payType: 'month', pay: 3000000, meal: 200000, dependents: 1, year: '2026', accident: 0.7, stability: 0.25 },
      compute: payroll
    },
    {
      id: 'freelance', cat: '인건비', icon: '🧾', title: '프리랜서 3.3% 계산기',
      desc: '계약금액에서 3.3%를 뗀 실지급액, 또는 실지급액에서 계약금액을 양방향으로 역산해요.',
      fields: [
        { id: 'mode', label: '계산 방향', type: 'seg', options: [{ v: 'toNet', t: '계약금액 → 실지급액' }, { v: 'toGross', t: '실지급액 → 계약금액' }] },
        { id: 'amount', label: function (v) { return v.mode === 'toGross' ? '실지급액 (세후)' : '계약금액 (세전)'; }, type: 'money' }
      ],
      defaults: { mode: 'toNet', amount: 3000000 },
      compute: freelance
    },
    {
      id: 'vat', cat: '세금신고', icon: '🧮', title: '부가가치세(VAT) 예상 계산기',
      desc: '일반과세자·간이과세자의 매출·매입·신용카드 발행세액공제를 반영해 예상 납부세액을 계산해요.',
      fields: [
        { id: 'type', label: '과세 유형', type: 'seg', options: [{ v: 'general', t: '일반과세자' }, { v: 'simple', t: '간이과세자' }] },
        { id: 'sales', label: '한 해 매출 (부가세 포함 공급대가)', type: 'money' },
        { id: 'purchase', label: '한 해 매입 (부가세 포함 공급대가)', type: 'money', hint: '세금계산서·사업용 카드 등 받은 매입' },
        { id: 'card', label: '신용카드·현금영수증 매출 발행액', type: 'money', hint: '1.3% 세액공제 (연 1,000만원 한도)' },
        { id: 'sector', label: '업종 (간이과세자)', type: 'select', options: VAT_SECTORS.map(function (s) { return { v: s.v, t: s.t }; }), if: function (v) { return v.type === 'simple'; } }
      ],
      defaults: { type: 'general', sales: 100000000, purchase: 50000000, card: 60000000, sector: '0.15' },
      compute: vat
    },
    {
      id: 'income', cat: '세금신고', icon: '📄', title: '종합소득세 예상 계산기',
      desc: '개인사업자의 소득금액·과세표준·기본공제·기납부세액으로 5월에 낼 종합소득세(또는 환급액)를 예상해요.',
      fields: [
        { id: 'mode', label: '입력 방식', type: 'seg', options: [{ v: 'income', t: '소득금액으로' }, { v: 'base', t: '과세표준으로' }] },
        { id: 'income', label: '연간 사업소득금액 (매출 − 필요경비)', type: 'money', if: function (v) { return v.mode !== 'base'; } },
        { id: 'dependents', label: '부양가족 수 (본인 제외)', type: 'number', if: function (v) { return v.mode !== 'base'; } },
        { id: 'otherDed', label: '그 밖의 소득공제 (노란우산·연금저축 등)', type: 'money', if: function (v) { return v.mode !== 'base'; } },
        { id: 'base', label: '종합소득 과세표준', type: 'money', if: function (v) { return v.mode === 'base'; } },
        { id: 'paid', label: '이미 낸 세금 (기납부세액: 중간예납·원천징수)', type: 'money' }
      ],
      defaults: { mode: 'income', income: 40000000, dependents: 1, otherDed: 0, base: 20000000, paid: 0 },
      compute: incomeTaxCalc
    },
    {
      id: 'corp', cat: '세금신고', icon: '🏢', title: '법인세 예상 계산기',
      desc: '법인 과세표준으로 구간별 법인세율(2026년 10/20/22/25%)과 지방소득세 10%를 계산해요.',
      fields: [
        { id: 'base', label: '과세표준 (각 사업연도 소득)', type: 'money' },
        { id: 'year', label: '기준 연도', type: 'seg', options: [{ v: '2026', t: '2026년 (10~25%)' }, { v: '2025', t: '2025년 (9~24%)' }] }
      ],
      defaults: { base: 100000000, year: '2026' },
      compute: corpTaxCalc
    },
    {
      id: 'salary-vd', cat: '대표·절세', icon: '⚖️', title: '급여 vs 배당 비교 계산기',
      desc: '법인에서 같은 금액을 가져갈 때 급여와 배당의 세금·건강보험료 실부담을 나란히 비교해요.',
      fields: [
        { id: 'amount', label: '법인에서 가져갈 금액 (세전 이익)', type: 'money' },
        { id: 'year', label: '기준 연도', type: 'seg', options: [{ v: '2026', t: '2026년' }, { v: '2025', t: '2025년' }] },
        { id: 'dependents', label: '부양가족 수 (본인 제외)', type: 'number' }
      ],
      defaults: { amount: 50000000, year: '2026', dependents: 1 },
      compute: salaryVsDividend
    },
    {
      id: 'severance', cat: '인건비', icon: '💼', title: '퇴직금·퇴직소득세 계산기',
      desc: '입사일·퇴사일과 최근 3개월 평균임금으로 퇴직금과 근속연수공제를 반영한 예상 실수령 퇴직금을 계산해요.',
      fields: [
        { id: 'joinDate', label: '입사일', type: 'date' },
        { id: 'leaveDate', label: '퇴사일', type: 'date' },
        { id: 'avgMonthly', label: '최근 3개월 월평균 임금 (세전)', type: 'money', hint: '상여·수당 포함 실제 받은 임금' }
      ],
      defaults: { joinDate: '2018-01-01', leaveDate: '2026-12-31', avgMonthly: 3500000 },
      compute: severance
    },
    {
      id: 'daily', cat: '인건비', icon: '🔨', title: '일용직·알바 세금 계산기',
      desc: '일당(하루 15만원 비과세)과 근무일수로 소득세 2.7%·지방소득세·고용보험을 뺀 실수령액을 계산해요.',
      fields: [
        { id: 'dailyPay', label: '일당 (세전)', type: 'money', hint: '하루 15만원까지 비과세' },
        { id: 'days', label: '근무일수', type: 'number' },
        { id: 'payMode', label: '지급 방식', type: 'seg', options: [{ v: 'lump', t: '모아서 한 번에' }, { v: 'each', t: '날마다' }] },
        { id: 'empIns', label: '고용보험 (근로자 0.9%)', type: 'seg', options: [{ v: 'on', t: '적용' }, { v: 'off', t: '제외 (65세 이후 신규 고용 등)' }] }
      ],
      defaults: { dailyPay: 200000, days: 10, payMode: 'lump', empIns: 'on' },
      compute: dailyWorker
    },
    {
      id: 'holiday', cat: '인건비', icon: '📅', title: '주휴수당·연차수당 계산기',
      desc: '시급·1주 소정근로시간·미사용 연차일수로 주휴수당, 월 환산 급여, 연차수당을 계산해요(2026 최저임금 점검).',
      fields: [
        { id: 'hourly', label: '통상시급', type: 'money', hint: '2026년 최저임금 10,320원' },
        { id: 'weekly', label: '1주 소정근로시간', type: 'number', hint: '주 5일 8시간 = 40' },
        { id: 'dailyHours', label: '1일 소정근로시간', type: 'number', hint: '보통 8시간' },
        { id: 'tenure', label: '근속연수 (년)', type: 'number', hint: '법정 연차일수 안내용' },
        { id: 'unused', label: '미사용 연차일수', type: 'number' },
        { id: 'workplace', label: '사업장 규모', type: 'seg', options: [{ v: 'five', t: '5인 이상 (연차 적용)' }, { v: 'under', t: '5인 미만 (연차 미적용)' }] }
      ],
      defaults: { hourly: 10320, weekly: 40, dailyHours: 8, tenure: 3, unused: 5, workplace: 'five' },
      compute: holidayPay
    },
    {
      id: 'bep', cat: '대표·절세', icon: '📊', title: '손익분기점(BEP) & 절세 점검표',
      desc: '월 고정비와 변동비율로 손익분기 매출·목표이익 달성 매출을 계산하고, 절세 점검표로 챙길 것을 확인해요.',
      fields: [
        { id: 'fixedCost', label: '월 고정비 (임대료·인건비·기본요금)', type: 'money' },
        { id: 'varPct', label: '변동비율 (매출 대비 %)', type: 'percent', hint: '원재료·수수료 등 매출에 따라 늘어나는 비용' },
        { id: 'targetProfit', label: '목표 월 이익 (선택)', type: 'money' },
        { id: 'workDays', label: '월 영업일수', type: 'number' }
      ],
      defaults: { fixedCost: 5000000, varPct: 40, targetProfit: 2000000, workDays: 26 },
      compute: bep
    }
  ];

  function getCalc(id) {
    for (var i = 0; i < CALCS.length; i++) if (CALCS[i].id === id) return CALCS[i];
    return null;
  }

  var CATS = ['전체', '대표·절세', '인건비', '세금신고', '보관함'];

  var API = {
    RATES: RATES, INCOME_BRACKETS: INCOME_BRACKETS, CALCS: CALCS, CATS: CATS, CHECKLIST: CHECKLIST, VAT_SECTORS: VAT_SECTORS,
    MIN_WAGE_2026: MIN_WAGE_2026, getCalc: getCalc,
    n0: n0, pos: pos, clamp: clamp, fmt: fmt, won: won, wonShort: wonShort, pct: pct, parseDate: parseDate, ymd: ymd,
    incomeTax: incomeTax, incomeMarginal: incomeMarginal, corporateTax: corporateTax,
    earnedIncomeDeduction: earnedIncomeDeduction, earnedTaxCredit: earnedTaxCredit,
    salaryBreakdown: salaryBreakdown, dividendTax: dividendTax, extraHealthForDividend: extraHealthForDividend,
    yellowDeductionLimit: yellowDeductionLimit, serviceYearsDeduction: serviceYearsDeduction, convertedDeduction: convertedDeduction,
    serviceYears: serviceYears, freelanceTax: freelanceTax,
    ceoDetail: ceoDetail, ceoNet: ceoNet, yellow: yellow, payroll: payroll, freelance: freelance, vat: vat,
    incomeTaxCalc: incomeTaxCalc, corpTaxCalc: corpTaxCalc, salaryVsDividend: salaryVsDividend, severance: severance,
    dailyWorker: dailyWorker, holidayPay: holidayPay, bep: bep
  };
  global.TaxCalcEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
