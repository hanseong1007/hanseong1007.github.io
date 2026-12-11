/* ============================================================
   설계사 보험 워크스페이스 — silbi.js
   1~5세대 + 유병자 실손 예상 지급액 계산
   · 금융위원회 5세대 실손보험 자료(2026.5.6 시행)와 실손 표준약관 구조를 따름
   · 실제 지급은 보험사 심사·약관에 따르므로 "예상"임을 화면에 함께 표시
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP;

  var GENS = [
    { key: 1, name: '1세대', sub: '구실손 · 2009.9 이전', short: '급여·비급여 0~20% (상품별)' },
    { key: 2, name: '2세대', sub: '표준화 · 2009.10~2017.3', short: '급여 10% / 비급여 20%' },
    { key: 3, name: '3세대', sub: '착한실손 · 2017.4~2021.6', short: '급여 10·20% / 비급여 20%' },
    { key: 4, name: '4세대', sub: '2021.7~2026.5.5', short: '급여 20% / 비급여 30%' },
    { key: 5, name: '5세대', sub: '2026.5.6~', short: '급여 20% / 중증 30% · 비중증 50%' },
    { key: 'un', name: '유병자', sub: '유병력자(간편심사) 실손', short: '입원 10만·30% / 통원 2만·30%' }
  ];

  var HOSP = [
    { key: 'clinic', name: '의원', fixed: 10000 },
    { key: 'hospital', name: '병원', fixed: 15000 },
    { key: 'general', name: '종합병원', fixed: 20000 },
    { key: 'tertiary', name: '상급종합병원', fixed: 20000 }
  ];
  var HOSP_MAP = {};
  HOSP.forEach(function (h) { HOSP_MAP[h.key] = h; });

  /* 3대 비급여 (도수·체외충격파·증식 / 비급여 주사 / MRI·MRA) */
  var SPECIAL = [
    { key: 'manual',    name: '도수·체외충격파·증식', cap: 3500000, count: 50 },
    { key: 'injection', name: '비급여 주사',          cap: 2500000, count: 50 },
    { key: 'mri',       name: '비급여 MRI·MRA',       cap: 3000000, count: 0 }
  ];

  function input0() {
    return {
      gen: 4, kind: 'out', hospital: 'clinic', nhc: 30,
      covered: 0, nonCovered: 0, manual: 0, injection: 0, mri: 0,
      critical: false, rider: true, y1: false, coveredRate3: 20,
      used: { manual: 0, injection: 0, mri: 0 }
    };
  }

  function num(v) { return Math.max(0, Math.round(Number(v) || 0)); }
  function r0(n) { return Math.max(0, Math.floor(Number(n) || 0)); }
  function fixedOf(gen, kind, hospital) {
    var h = HOSP_MAP[hospital] || HOSP_MAP.clinic;
    if (gen === 1) return 5000;
    if (gen === 2 || gen === 3) return h.fixed;
    if (gen === 4) return hospital === 'clinic' || hospital === 'hospital' ? 10000 : 20000;
    if (gen === 5) return hospital === 'clinic' || hospital === 'hospital' ? 10000 : 20000;
    return 20000;
  }
  function specialFixed(gen, kind) {
    if (kind === 'in') return 0;
    if (gen === 3) return 20000;
    if (gen === 4) return 30000;
    if (gen === 5) return 30000;
    return 0;
  }

  /* 한 줄 계산 */
  function row(key, label, base, deduct, note, capPay) {
    base = num(base);
    deduct = Math.min(base, r0(deduct));
    var pay = Math.max(0, base - deduct);
    if (capPay && pay > capPay) {
      pay = capPay;
      note = (note ? note + ' · ' : '') + '회당 지급 한도 ' + IP.won(capPay);
    }
    return { key: key, label: label, base: base, deduct: deduct, pay: r0(pay), note: note || '' };
  }

  function calc(inp) {
    var gen = inp.gen, kind = inp.kind, out = kind === 'out';
    var covered = num(inp.covered), nc = num(inp.nonCovered);
    var fixed = fixedOf(gen, kind, inp.hospital);
    var rows = [], notes = [], caps = [];
    var sp = { manual: num(inp.manual), injection: num(inp.injection), mri: num(inp.mri) };
    var spTotal = sp.manual + sp.injection + sp.mri;

    if (gen === 1) {
      if (out) {
        var total = covered + nc + spTotal;
        var ded = Math.min(total, 5000);
        var alloc = total ? ded / total : 0;
        rows.push(row('c', '급여 본인부담금', covered, covered * alloc, '통원 5,000원 정액 공제(진료+약제 합산)'));
        rows.push(row('n', '비급여', nc, nc * alloc, '1세대는 비급여도 5,000원 공제 후 전액 보장'));
        SPECIAL.forEach(function (s) {
          if (!sp[s.key]) return;
          rows.push(row('s_' + s.key, s.name, sp[s.key], sp[s.key] * alloc, '3대 비급여 별도 한도 없음(연 한도 내)'));
        });
      } else {
        rows.push(row('c', '급여 본인부담금', covered, 0, '손해보험사 기준 0%(생명보험사 20% 상품 있음)'));
        rows.push(row('n', '비급여', nc, 0, '입원 자기부담 없음(상품별 차이)'));
        SPECIAL.forEach(function (s) {
          if (!sp[s.key]) return;
          rows.push(row('s_' + s.key, s.name, sp[s.key], 0, '3대 비급여 포함'));
        });
      }
      notes.push('1세대는 보험사·가입시기별 약관 차이가 커서 증권 확인이 꼭 필요합니다. 통원은 5,000원만 공제하고, 상해의료비 특약이 있으면 통원 자기부담이 없습니다.');
      caps.push('통원 1일 30만원 · 입원 연간 1억원 수준(상품별)');
    }

    else if (gen === 2) {
      var rC = 0.10, rN = 0.20;
      if (out) {
        var rawC = covered * rC, rawN = nc * rN;
        var need = Math.max(fixed, rawC + rawN);
        var giveC = rawC + rawN ? rawC / (rawC + rawN) : 0;
        rows.push(row('c', '급여 본인부담금(10%)', covered, need * giveC, '병원 규모별 정액(' + IP.fmtNum(fixed) + '원)과 정률 중 큰 금액'));
        rows.push(row('n', '비급여(20%)', nc, need * (1 - giveC), ''));
        rows.push(row('s', '3대 비급여', spTotal, spTotal * 0.30, '2세대는 3대 비급여를 별도 한도 없이 보장(자기부담 30% 수준)'));
      } else {
        rows.push(row('c', '급여 본인부담금(10%)', covered, covered * rC, '2015.9 이후 선택형Ⅱ는 급여 10%'));
        rows.push(row('n', '비급여(20%)', nc, nc * rN, ''));
        rows.push(row('s', '3대 비급여', spTotal, spTotal * 0.30, '입원 정률 공제'));
      }
      notes.push('2세대 표준화 실손은 2009.10~2017.3 가입분입니다. 2015.9 이후 선택형Ⅱ는 급여 10%·비급여 20%, 이전 표준형은 급여·비급여 20%인 경우가 많습니다.');
      caps.push('입원 연간 5천만원 · 통원 1일 30만원 수준');
    }

    else if (gen === 3) {
      var cr = Number(inp.coveredRate3) === 10 ? 0.10 : 0.20;
      if (out) {
        rows.push(row('c', '급여 본인부담금(' + (cr * 100) + '%)', covered, Math.max(fixed, covered * cr), '병원 규모별 정액(' + IP.fmtNum(fixed) + '원)과 정률 중 큰 금액'));
        rows.push(row('n', '비급여(20%)', nc, Math.max(20000, nc * 0.20), '최소 공제 2만원과 20% 중 큰 금액'));
      } else {
        rows.push(row('c', '급여 본인부담금(' + (cr * 100) + '%)', covered, covered * cr, ''));
        rows.push(row('n', '비급여(20%)', nc, nc * 0.20, ''));
      }
      SPECIAL.forEach(function (s) {
        var base = sp[s.key];
        if (!base) return;
        if (inp.rider) {
          rows.push(row('s_' + s.key, s.name + '(특약)', base, Math.max(specialFixed(3, kind), base * 0.30),
            '자기부담 30% · 연 한도 ' + IP.money(s.cap) + (s.count ? ' · 연 ' + s.count + '회' : '')));
        } else {
          rows.push(row('s_' + s.key, s.name + '(특약 미가입)', base, base * 0.20, '특약 미가입 시 일반 비급여로 20% 공제'));
        }
      });
      notes.push('3세대(착한실손)는 3대 비급여가 선택 특약입니다. 특약에 가입했는지 증권에서 먼저 확인하세요. 선택형Ⅱ는 급여 자기부담 20%입니다.');
      caps.push('입원 연간 5천만원 · 3대 비급여 연 350/250/300만원(특약)');
    }

    else if (gen === 4) {
      if (out) {
        rows.push(row('c', '급여 본인부담금(20%)', covered, Math.max(fixed, covered * 0.20), '정액(' + IP.fmtNum(fixed) + '원)과 20% 중 큰 금액'));
        rows.push(row('n', '비급여(30%)', nc, Math.max(30000, nc * 0.30), '3만원과 30% 중 큰 금액', 200000));
      } else {
        rows.push(row('c', '급여 본인부담금(20%)', covered, covered * 0.20, '입원은 정률 공제만'));
        rows.push(row('n', '비급여(30%)', nc, nc * 0.30, ''));
      }
      SPECIAL.forEach(function (s) {
        var base = sp[s.key];
        if (!base) return;
        if (inp.rider) {
          rows.push(row('s_' + s.key, s.name + '(특약)', base, Math.max(specialFixed(4, kind), base * 0.30),
            '자기부담 30% · 연 한도 ' + IP.money(s.cap) + (s.count ? ' · 연 ' + s.count + '회' : ''), out ? 200000 : 0));
        } else {
          rows.push(row('s_' + s.key, s.name, base, base, '4세대는 특약 미가입 시 보장 없음'));
        }
      });
      notes.push('4세대는 급여(주계약)와 비급여(특약)가 분리되어 있습니다. 도수·주사·MRI는 3대 비급여 특약에 가입해야 보장됩니다.');
      caps.push('비급여 연간 5천만원 · 통원 회당 20만원 · 도수/주사 연 50회');
    }

    else if (gen === 5) {
      var nhc = Math.min(100, Math.max(0, Number(inp.nhc) || 0)) / 100;
      if (out) {
        var d1 = covered * nhc, d2 = covered * 0.20, d3 = fixed;
        var ded5 = Math.max(d1, d2, d3);
        rows.push(row('c', '급여 본인부담금(20%)', covered, ded5,
          '건보 본인부담률 ' + Math.round(nhc * 100) + '%(' + IP.won(r0(d1)) + ') · 20%(' + IP.won(r0(d2)) + ') · 최소 ' + IP.fmtNum(d3) + '원 중 큰 금액'));
      } else {
        rows.push(row('c', '급여 본인부담금(20%)', covered, covered * 0.20, '입원 20%'));
      }
      if (inp.critical) {
        if (out) rows.push(row('n', '중증 비급여(특약1)', nc, Math.max(30000, nc * 0.30), '3만원과 30% 중 큰 금액', 200000));
        else rows.push(row('n', '중증 비급여(특약1)', nc, nc * 0.30, '입원 30%'));
      } else {
        if (out) rows.push(row('n', '비중증 비급여(특약2)', nc, Math.max(50000, nc * 0.50), '5만원과 50% 중 큰 금액', 200000));
        else rows.push(row('n', '비중증 비급여(특약2)', nc, nc * 0.50, '입원 50%', 3000000));
      }
      SPECIAL.forEach(function (s) {
        var base = sp[s.key];
        if (!base) return;
        if (s.key === 'mri' && !inp.critical) {
          rows.push(row('s_mri', '비급여 MRI·MRA(특약2)', base, Math.max(50000, base * 0.50), '비중증 MRI 연 200만원 한도'));
          return;
        }
        rows.push(row('s_' + s.key, s.name, base, base,
          inp.critical ? '5세대는 이 항목을 비중증 특약에서 제외(중증 특약만 보장)' : '5세대 비중증 보장 제외 항목'));
      });
      notes.push('5세대(2026.5.6~)는 급여 통원 자기부담이 건강보험 본인부담률과 연동됩니다. 도수·체외충격파·비급여 주사는 비중증 특약에서도 빠집니다.');
      if (inp.critical) caps.push('중증 비급여 연 5천만원 · 통원 회당 20만원 · 상급·종합병원 입원 연 자기부담 상한 500만원');
      else caps.push('비중증 비급여 연 1,000만원 · 통원 일 20만원 · 병·의원 입원 회당 300만원');
    }

    else {
      /* 유병자(유병력자) 실손 */
      if (out) {
        var uN = nc + spTotal;
        var rawU = covered * 0.30 + uN * 0.30;
        var needU = Math.max(20000, rawU);
        var sc = rawU ? (covered * 0.30) / rawU : 0;
        rows.push(row('c', '급여 본인부담금(30%)', covered, needU * sc, '2만원과 30% 중 큰 금액(진료 1회당)', 200000));
        rows.push(row('n', '비급여(30%)', uN, needU * (1 - sc), '3대 비급여는 유병자 실손에서 보장하지 않음'));
      } else {
        var rawI = covered * 0.30 + nc * 0.30;
        var needI = Math.max(100000, rawI);
        var scI = rawI ? (covered * 0.30) / rawI : 0;
        rows.push(row('c', '급여 본인부담금(30%)', covered, needI * scI, '10만원과 30% 중 큰 금액(입원 1회당)'));
        rows.push(row('n', '비급여(30%)', nc, needI * (1 - scI), '연간 자기부담 200만원 초과분은 보상'));
      }
      if (spTotal) notes.push('유병자 실손은 처방조제비와 3대 비급여(도수·주사·MRI)를 보장하지 않습니다.');
      if (inp.y1) notes.push('가입 1년 미만 감액(50%)을 적용하려면 아래 최종 지급액에 50%를 곱해 안내하세요.');
      caps.push('입원 상해·질병당 5천만원 · 통원 회당 20만원 · 연 180회');
    }

    /* 연간 한도 사용액 반영 (3대 비급여) */
    SPECIAL.forEach(function (s) {
      var r = rows.filter(function (x) { return x.key === 's_' + s.key; })[0];
      if (!r || !r.pay || !inp.rider) return;
      if (gen !== 3 && gen !== 4) return;
      var used = num((inp.used || {})[s.key]);
      var left = Math.max(0, s.cap - used);
      if (left < r.pay) {
        r.note = (r.note ? r.note + ' · ' : '') + '연간 잔여 한도 ' + IP.money(left) + ' 적용';
        r.deduct += r.pay - left;
        r.pay = left;
      }
    });

    var pay = rows.reduce(function (a, r) { return a + r.pay; }, 0);
    var deduct = rows.reduce(function (a, r) { return a + r.deduct; }, 0);
    var base = rows.reduce(function (a, r) { return a + r.base; }, 0);
    if (gen === 'un' && inp.y1) pay = r0(pay * 0.5);
    return {
      rows: rows, pay: r0(pay), deduct: r0(deduct), base: base,
      rate: base ? Math.round((pay / base) * 1000) / 10 : 0,
      notes: notes, caps: caps, gen: gen, y1: !!(gen === 'un' && inp.y1)
    };
  }

  /* 4세대 검증 예시: 통원 급여 320,000 + 비급여 180,000 */
  function selfTest() {
    var r = calc({ gen: 4, kind: 'out', hospital: 'clinic', covered: 320000, nonCovered: 180000, rider: true, used: {} });
    var c = r.rows.filter(function (x) { return x.key === 'c'; })[0];
    var n = r.rows.filter(function (x) { return x.key === 'n'; })[0];
    return {
      coveredDeduct: c.deduct, coveredPay: c.pay,
      ncDeduct: n.deduct, ncPay: n.pay,
      pay: r.pay, deduct: r.deduct,
      ok: c.deduct === 64000 && c.pay === 256000 && n.deduct === 54000 && n.pay === 126000 && r.pay === 382000
    };
  }

  IP.Silbi = { GENS: GENS, HOSP: HOSP, SPECIAL: SPECIAL, input0: input0, calc: calc, selfTest: selfTest };
})(window);
