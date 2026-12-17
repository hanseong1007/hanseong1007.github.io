/* ============================================================
   우리 가족 보험 보장분석 — parse.js
   · 증권 글자에서 보험사·상품·보험료·가입일·담보를 뽑는 무료 규칙 엔진
   · 서버로 보내지 않고 이 브라우저 안에서만 계산한다
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI, D = MI.Data;

  var INSURERS = [
    '삼성화재', '삼성생명', 'DB손해보험', 'DB생명', '현대해상', '현대해상화재', 'KB손해보험', 'KB라이프', 'KB생명',
    '메리츠화재', '메리츠화재해상', '한화손해보험', '한화생명', '롯데손해보험', '흥국화재', '흥국생명', 'MG손해보험',
    '농협손해보험', 'NH농협생명', '교보생명', '교보라이프플래닛', '신한라이프', '신한EZ손해보험', '미래에셋생명', '미래에셋생명보험',
    '동양생명', 'ABL생명', 'iM라이프', 'iM라이프생명', 'KDB생명', 'AIA생명', '라이나생명', '처브라이프', '메트라이프',
    '푸르덴셜생명', '동부화재', '카카오페이손해보험', '토스뎃브리핑', '토스손해보험', '하나손해보험', '한화에너지',
    '캐롯손해보험', '더블유손해보험', 'SGI서울보증', '우체국보험', '수협', 'AIN온라인'
  ];

  /* 그리고 기둥 판정 순서: 구체적인 담보를 먼저 잡는다 */
  var ORDER = [
    'drive_agreement', 'drive_lawyer', 'drive_fine',
    'sim_cancer', 'high_cancer', 'cancer',
    'stroke', 'hemorrhage', 'brain', 'ami', 'heart',
    'surg_1to5', 'surg_ntype', 'surg_disease', 'surg_injury',
    'hosp_disease', 'hosp_injury', 'care',
    'fracture5', 'fracture', 'burn',
    'disability_i', 'disability', 'death_disease', 'death_injury',
    'liability', 'silbi'
  ];
  var ORDER_PILLARS = ORDER.map(function (k) { return MI.PILLAR_MAP[k]; }).filter(Boolean);

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/\u00a0/g, ' ')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(/[．。]/g, '.')
      .replace(/[，]/g, ',')
      .replace(/（/g, '(').replace(/）/g, ')')
      .replace(/[：]/g, ':')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  /* "1억 2,000만원" "3천만" "5천만" "30,000,000원" "3만원" → 원 */
  function amountOf(str) {
    var s = norm(str).replace(/\s+/g, '');
    if (!s) return 0;
    var m = /(\d+(?:\.\d+)?)억(?:([\d,]+(?:\.\d+)?)(만|천)?)?/.exec(s);
    if (m) {
      var v = Number(m[1]) * 100000000;
      if (m[2]) {
        var n2 = Number(String(m[2]).replace(/,/g, '')) || 0;
        v += n2 * (m[3] === '천' ? 1000 : m[3] === '만' ? 10000 : 1);
      }
      return v;
    }
    m = /(\d+(?:\.\d+)?)천만/.exec(s);
    if (m) return Number(m[1]) * 10000000;
    m = /(\d+(?:\.\d+)?)만/.exec(s);
    if (m) return Number(m[1]) * 10000;
    m = /(\d+(?:\.\d+)?)천/.exec(s);
    if (m) return Number(m[1]) * 1000;
    m = /(\d{1,3}(?:,\d{3})+)/.exec(s);
    if (m) return Number(m[1].replace(/,/g, ''));
    m = /(\d{4,})/.exec(s);
    if (m) return Number(m[1]);
    return 0;
  }

  /* 한 줄에서 담보 이름과 금액을 뽑는다 */
  var SKIP = [
    /대중교통\s*이용\s*중?\s*\d*\s*%?\s*이상\s*후유장해/,   /* 교통수단 이용 중만 보장 — 3~100% 기둥과 다름 */
    /적립부분|해지\s*환급금|만기\s*환급금/
  ];
  /* 이름이 긴 담보는 기둥 키워드보다 먼저 정확히 잡는다(상해사망후유장해처럼 두 기둥이 겹치는 이름) */
  var NAMED = [
    { re: /상해\s*사망\s*후유장해/, key: 'death_injury' },
    { re: /질병\s*사망\s*\d*\s*%?\s*이상\s*후유장해/, key: 'death_disease' },
    { re: /상해\s*\d*\s*%?\s*이상\s*후유장해/, key: 'disability_i' }
  ];
  function pickCover(line) {
    var l = norm(line);
    if (!l || l.length > 90) return null;
    if (/^(합계|총액|소계|구분|담보명|보장내용|지급사유|가입금액|보험료)/.test(l)) return null;
    for (var s = 0; s < SKIP.length; s++) if (SKIP[s].test(l)) return null;
    for (var n = 0; n < NAMED.length; n++) {
      if (!NAMED[n].re.test(l)) continue;
      var na = amountOf(l);
      if (na) return { key: NAMED[n].key, amount: na, line: l };
    }
    for (var i = 0; i < ORDER_PILLARS.length; i++) {
      var p = ORDER_PILLARS[i];
      for (var j = 0; j < p.kw.length; j++) {
        if (!p.kw[j].test(l)) continue;
        var amt = amountOf(l);
        if (!amt) continue;
        /* 실비는 한도 금액이 크게 나오므로 그대로 둔다 */
        return { key: p.key, amount: amt, line: l };
      }
    }
    return null;
  }

  function findDate(text) {
    var t = norm(text).replace(/\s+/g, ' ');
    var m = /(?:가입일|계약일|청약일|최초\s*가입일|보험기간\s*시작일|책임개시일)[^\d]{0,14}(\d{4})[.\-년\/]\s*(\d{1,2})[.\-월\/]\s*(\d{1,2})/.exec(t);
    if (!m) m = /(\d{4})[.\-년\/]\s*(\d{1,2})[.\-월\/]\s*(\d{1,2})/.exec(t);
    if (m) {
      var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return y + '-' + MI.pad(mo) + '-' + MI.pad(d);
      }
    }
    return '';
  }

  function findInsurer(text) {
    var t = norm(text);
    if (/프로미라이프|idbins|i\s*DB/.test(t)) return 'DB손해보험';   /* DB손해보험 다이렉트 브랜드 */
    for (var i = 0; i < INSURERS.length; i++) {
      if (t.indexOf(INSURERS[i]) >= 0) return INSURERS[i];
    }
    var m = /([가-힣A-Za-z]{2,12}(?:화재|손해보험|생명|생명보험|라이프))/.exec(t);
    return m ? m[1] : '';
  }

  function findProduct(text, insurer) {
    var lines = String(text).split(/\n+/).map(norm).filter(Boolean);
    var i, l;
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      var m = /(?:상품명|보험종목|종목명)\s*[:]?\s*(.+)$/.exec(l);
      if (m && m[1].length >= 3) return m[1].replace(/\s*(?:증권\s*번호|계약\s*번호|보험\s*기간).*$/, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    }
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      if (l.length > 60) continue;
      if (!/보험|보장|플랜|특약/.test(l)) continue;
      if (/보험료|보험기간|보험사|보험금|청구|계약자|피보험자|수익자|증권번호|안내|약관/.test(l)) continue;
      if (/무배당/.test(l) || /(종합|실손|실비|운전자|어린이|암|건강|간편|치아|펫|반려)/.test(l)) return l.replace(/\s+/g, ' ').slice(0, 60);
    }
    return insurer ? insurer + ' 보험' : '';
  }

  function findMonthly(text) {
    var t = norm(text).replace(/\n/g, ' ');
    var cands = [];
    var re = /(?:월\s*보험료|월납\s*보험료|월\s*납입액|월납|매월\s*보험료|보험료\s*합계|합계\s*보험료|납입보험료)[^\d]{0,14}([0-9,]{4,12})\s*원?/g;
    var m;
    while ((m = re.exec(t))) {
      var v = Number(String(m[1]).replace(/,/g, ''));
      if (v >= 100 && v < 3000000) cands.push(v);
    }
    if (!cands.length) {
      var re2 = /([0-9]{1,3}(?:,[0-9]{3})+)\s*원/g;
      while ((m = re2.exec(t))) {
        var v2 = Number(String(m[1]).replace(/,/g, ''));
        if (v2 >= 1000 && v2 < 1000000) cands.push(v2);
      }
    }
    if (!cands.length) return 0;
    /* 가장 작은 보험료가 보통 월 보험료(총 납입액이 더 큰 경우가 많다) */
    return Math.min.apply(null, cands);
  }

  function findPolicyNo(text) {
    var m = /(?:증권번호|계약번호)\s*[:]?\s*([A-Za-z0-9\-*]{6,24})/.exec(norm(text).replace(/\n/g, ' '));
    return m ? m[1] : '';
  }

  /* ---------- 본체 ---------- */
  function parseText(text, opts) {
    text = String(text || '');
    var flat = text.replace(/\r/g, '');
    var lines = flat.split(/\n+/).map(norm).filter(function (x) { return x; });
    var covers = {}, hits = [];
    lines.forEach(function (line) {
      /* 한 줄에 담보 두 개가 붙은 경우: 이름 사이를 끊어 본다 */
      var pieces = line.split(/\s{3,}|[|｜]/).filter(function (x) { return x && x.trim(); });
      var got = false;
      if (pieces.length > 1) {
        pieces.forEach(function (piece) {
          var c = pickCover(piece);
          if (c) { addCover(covers, c); hits.push(c); got = true; }
        });
      }
      if (!got) {
        var c = pickCover(line);
        if (c) { addCover(covers, c); hits.push(c); }
      }
    });

    var insurer = findInsurer(text);
    var startDate = findDate(text);
    var out = {
      insurer: insurer,
      product: findProduct(text, insurer) || (opts && opts.fileName ? String(opts.fileName).replace(/\.(pdf|png|jpe?g)$/i, '') : ''),
      monthly: findMonthly(text),
      startDate: startDate,
      policyNo: findPolicyNo(text),
      covers: covers,
      hits: hits,
      chars: text.length,
      ok: !!(Object.keys(covers).length || insurer || startDate)
    };
    return out;
  }

  function addCover(covers, c) {
    var cur = covers[c.key];
    if (!cur) { covers[c.key] = { amount: c.amount, memo: '' }; return; }
    /* 같은 담보가 여러 번 나오면 큰 금액을 남긴다(합산은 증권 단위에서) */
    if (c.amount > Number(cur.amount || 0)) cur.amount = c.amount;
  }

  /* ---------- AI 응답(JSON) 정리 ---------- */
  function fromAIJson(obj) {
    var covers = {};
    var arr = (obj && (obj.covers || obj.담보 || obj.coverage)) || [];
    if (Array.isArray(arr)) {
      arr.forEach(function (it) {
        if (!it) return;
        var key = String(it.key || it.기둥 || it.name || '').trim();
        var mapped = MI.PILLAR_MAP[key] ? key : guessKey(key);
        if (!mapped) return;
        var amt = Number(String(it.amount != null ? it.amount : it.금액 || '').replace(/[^0-9]/g, '')) || 0;
        if (amt > 0) covers[mapped] = { amount: amt, memo: String(it.memo || it.비고 || '') };
      });
    }
    return {
      insurer: String(obj.insurer || obj.보험사 || ''),
      product: String(obj.product || obj.상품명 || ''),
      monthly: Number(String(obj.monthly != null ? obj.monthly : obj['월보험료'] || '').replace(/[^0-9]/g, '')) || 0,
      startDate: String(obj.startDate || obj.가입일 || '').replace(/[^0-9]/g, function (c) { return c; }).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'),
      policyNo: String(obj.policyNo || obj.증권번호 || ''),
      covers: covers,
      hits: [], chars: 0, ok: true, byAI: true
    };
  }

  function guessKey(name) {
    var l = norm(name);
    if (!l) return '';
    for (var i = 0; i < ORDER_PILLARS.length; i++) {
      var p = ORDER_PILLARS[i];
      for (var j = 0; j < p.kw.length; j++) if (p.kw[j].test(l)) return p.key;
    }
    return '';
  }

  MI.Parse = { parseText: parseText, amountOf: amountOf, findDate: findDate, findInsurer: findInsurer, fromAIJson: fromAIJson, guessKey: guessKey };
})(window);
