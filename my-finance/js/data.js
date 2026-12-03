/* ============================================================
   나의 가계부 — data.js
   분류·통계·정기구독 감지·샘플 자료
   ============================================================ */
(function (global) {
  'use strict';
  var MF = global.MF;
  var won = MF.won, fmtNum = MF.fmtNum, pad = MF.pad;

  var EXPENSE_CATS = ['식비', '카페·간식', '교통·주유', '쇼핑', '구독·멤버십', '통신·공과금', '의료·건강', '교육·자녀', '교회·헌금', '생활·마트', '기타'];
  var INCOME_CATS = ['급여', '사업·부수입', '이자·배당', '환급·지원금', '기타수입'];
  var CAT_COLOR = {
    '식비': '#ff6b6b', '카페·간식': '#ffa94d', '교통·주유': '#4dabf7', '쇼핑': '#b197fc',
    '구독·멤버십': '#f783ac', '통신·공과금': '#38d9a9', '의료·건강': '#20c997',
    '교육·자녀': '#74c0fc', '교회·헌금': '#fcc419', '생활·마트': '#a9e34b', '기타': '#adb5bd',
    '급여': '#2f9e44', '사업·부수입': '#37b24d', '이자·배당': '#66a80f', '환급·지원금': '#82c91e', '기타수입': '#94d82d'
  };
  var CAT_ICON = {
    '식비': '🍚', '카페·간식': '☕', '교통·주유': '🚗', '쇼핑': '🛍️', '구독·멤버십': '📺',
    '통신·공과금': '💡', '의료·건강': '🏥', '교육·자녀': '🎓', '교회·헌금': '⛪', '생활·마트': '🛒', '기타': '📌',
    '급여': '💰', '사업·부수입': '💼', '이자·배당': '🏦', '환급·지원금': '🎁', '기타수입': '✨'
  };
  var METHODS = ['카드', '체크카드', '현금', '계좌이체', '자동이체', '휴대폰결제'];

  /* ---------- 무료 키워드 분류 ----------
     위에서부터 먼저 맞는 것을 쓴다. 사용자가 만든 규칙이 언제나 먼저다. */
  var KEYWORDS = [
    ['구독·멤버십', ['넷플릭스', '유튜브프리미엄', '유튜브 프리미엄', '유튜브뮤직', '유튜브 뮤직', '디즈니', '웨이브', '티빙', '왓챠', '쿠팡플레이', '멜론', '지니뮤직', '지니', '플로', '벅스뮤직', 'bugs', '스포티파이', '네이버플러스', '네이버 플러스', '네이버멤버십', '쿠팡와우', '쿠팡 와우', '챗지피티', 'chatgpt', 'openai', '클로드', 'claude', 'notion', '노션', '어도비', 'adobe', 'icloud', '아이클라우드', '애플뮤직', '애플원', '마이크로소프트365', 'ms365', '구독', '정기결제', '멤버십', '배민클럽', '배달의민족클럽', '밀리의서재', '리디셀렉트', '윌라', '크레마', '왓챠피디아', '트렌비', '무신사멤버스']],
    ['통신·공과금', ['skt', 'kt', 'lgu', 'lg유플러스', '유플러스', '통신', '휴대폰', '인터넷', '한국전력', '전기', '도시가스', '가스비', '수도', '상수도', '관리비', '아파트관리', '정수기', '렌탈', '코웨이', 'sk매직', '쓰레기', 'tv수신', '방송수신', 'kt스카이라이프', '헬로모바일', '알뜰폰', '통신요금']],
    ['교통·주유', ['gs칼텍스', 'sk에너지', 's-oil', 's에너지', '에쓰오일', 'hd현대오일', '오일뱅크', '주유', '충전소', '택시', '카카오t', '카카오 t', '우버', '버스', '지하철', 'ktx', 'srt', '코레일', '티머니', '하이패스', '주차', '렌터카', '쏘카', '그린카', '킥보드', '씽씽', '빔', '지쿠터', '교통카드', '고속도로', '통행료']],
    ['의료·건강', ['병원', '의원', '약국', '치과', '한의원', '한의학', '클리닉', '건강검진', '보건소', '정형외과', '내과', '이비인후과', '피부과', '안과', '산부인과', '소아과', '헬스', '피트니스', '필라테스', '요가', '수영장', '스포애니', '애슐리짐', 'pt', '건강원', '영양제', '홍삼']],
    ['교육·자녀', ['학원', '학교', '유치원', '어린이집', '교육', '교재', '문제집', '문구', '독서실', '인강', '수강', '학습지', 'ebs', '태권도', '피아노', '미술학원', '논술', '보습', '과외', '등록금', '방과후', '돌봄', '키즈', '아이스크림홈런', '웅진', '구몬', '한솔교육', '튼튼영어']],
    ['교회·헌금', ['교회', '헌금', '십일조', '감사헌금', '선교', '구제', '주일', '덕신', '예배', '기도원', '수련회', '성경']],
    ['카페·간식', ['스타벅스', '메가커피', '메가엠지씨', '컴포즈', '투썸', '이디야', '커피빈', '파리바게뜨', '뚜레쥬르', '던킨', '크리스피', '배스킨라빈스', '베스킨', '설빙', '요거트', '아이스크림', '카페', '커피', '베이커리', '빵집', '제과', '디저트', '와플', '도넛', '탕후루', '젤라또']],
    ['식비', ['김밥', '백반', '국밥', '식당', '분식', '치킨', '피자', '햄버거', '맥도날드', '롯데리아', '버거킹', '맘스터치', '한식', '중식', '일식', '고기', '삼겹', '곱창', '순대', '냉면', '칼국수', '도시락', '급식', '김치찌개', '된장찌개', '배달', '배민', '배달의민족', '요기요', '쿠팡이츠', '초밥', '스시', '쌀국수', '떡볶이', '찜닭', '부대찌개', '갈비', '족발', '보쌈', '횟집', '회센타', '구내식당', '정식', '뷔페', '샐러드', '서브웨이']],
    ['쇼핑', ['쿠팡', '11번가', 'g마켓', '지마켓', '옥션', '위메프', '티몬', '스마트스토어', '네이버쇼핑', '네이버페이', '무신사', '유니클로', '자라', 'h&m', '이케아', '백화점', '롯데온', 'ssg', '쓱', '오늘의집', '알리', '테무', '아마존', '다이소', '올리브영', '화장품', '의류', '신발', '가방', '전자제품', '삼성닷컴', '애플스토어', '하이마트', '전자랜드', '쿠팡로켓']],
    ['생활·마트', ['이마트', '홈플러스', '롯데마트', '하나로마트', '농협', '축협', '마트', '슈퍼', '편의점', 'gs25', 'cu', '씨유', '세븐일레븐', '이마트24', '미니스톱', '생활', '청소', '세탁', '빨래방', '미용실', '이발', '헤어', '네일', '반려', '동물병원', '펫', '사료', '주방', '욕실', '생필품', '마켓컬리', '컬리', '오아시스']],
    ['기타', ['경조사', '축의금', '조의금', '회비', '후원', '기부', '수수료', '이자', '세금', '국세', '지방세', '과태료', '보험', '실손', '자동차보험', '적금', '예금', '투자', '증권']]
  ];

  var normText = function (s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); };

  /* 짧은 영문 키워드는 낱말 경계로 본다 — 'pt' 가 'option' 안에서 걸리지 않게 */
  function hit(t, kw) {
    if (!kw) return false;
    if (/^[a-z0-9.]+$/.test(kw) && kw.length <= 3) {
      var esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)').test(t);
    }
    return t.indexOf(kw) >= 0;
  }

  function classify(text, state) {
    var t = normText(text);
    if (!t) return '기타';
    var rules = (state && state.rules) || [];
    for (var r = 0; r < rules.length; r++) {
      var kw = normText(rules[r].keyword);
      if (kw && t.indexOf(kw) >= 0) return rules[r].cat;
    }
    for (var i = 0; i < KEYWORDS.length; i++) {
      var cat = KEYWORDS[i][0], list = KEYWORDS[i][1];
      for (var j = 0; j < list.length; j++) {
        if (hit(t, normText(list[j]))) return cat;
      }
    }
    return '기타';
  }

  function classifyIncome(text) {
    var t = normText(text);
    if (/급여|월급|급여입금|상여/.test(t)) return '급여';
    if (/환급|지원금|캐시백|포인트/.test(t)) return '환급·지원금';
    if (/이자|배당|예금이자/.test(t)) return '이자·배당';
    if (/사업|정산|부수입|판매|외주|프리랜스/.test(t)) return '사업·부수입';
    return '기타수입';
  }

  /* ---------- 거래 ---------- */
  function addTx(state, t, silent) {
    var rec = {
      id: t.id || MF.uid('t'),
      date: t.date || MF.todayStr(),
      type: t.type === 'income' ? 'income' : 'expense',
      amount: Math.round(Math.abs(Number(t.amount) || 0)),
      merchant: String(t.merchant || '').trim() || '(이름 없음)',
      cat: t.cat || classify(t.merchant, state),
      method: t.method || '카드',
      memo: String(t.memo || ''),
      upd: Date.now()
    };
    if (!rec.amount) return null;
    if (t.id) {
      for (var i = 0; i < state.tx.length; i++) if (state.tx[i].id === t.id) { state.tx[i] = Object.assign(state.tx[i], rec); return state.tx[i]; }
    }
    state.tx.push(rec);
    delete state.tomb[rec.id];
    if (!silent) MF.Store.save();
    return rec;
  }

  function deleteTx(state, id) {
    state.tx = state.tx.filter(function (t) { return t.id !== id; });
    state.tomb[id] = Date.now();
    MF.Store.save();
  }

  function txOfMonth(state, month) {
    return state.tx.filter(function (t) { return String(t.date).slice(0, 7) === month; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.upd || 0) - (a.upd || 0); });
  }
  function totals(list) {
    var out = { expense: 0, income: 0, net: 0, countExpense: 0, countIncome: 0 };
    list.forEach(function (t) {
      if (t.type === 'income') { out.income += Number(t.amount) || 0; out.countIncome++; }
      else { out.expense += Number(t.amount) || 0; out.countExpense++; }
    });
    out.net = out.income - out.expense;
    return out;
  }
  function catTotals(list) {
    var m = {};
    list.forEach(function (t) {
      if (t.type === 'income') return;
      var c = t.cat || '기타';
      m[c] = (m[c] || 0) + (Number(t.amount) || 0);
    });
    return Object.keys(m).map(function (c) { return { cat: c, amount: m[c], color: CAT_COLOR[c] || '#adb5bd' }; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }
  function topMerchants(list, n) {
    var m = {};
    list.forEach(function (t) {
      if (t.type === 'income') return;
      var k = t.merchant || '(이름 없음)';
      if (!m[k]) m[k] = { merchant: k, amount: 0, count: 0, cat: t.cat };
      m[k].amount += Number(t.amount) || 0; m[k].count++;
    });
    return Object.keys(m).map(function (k) { return m[k]; })
      .sort(function (a, b) { return b.amount - a.amount; }).slice(0, n || 5);
  }
  function merchantGroups(list) {
    var m = {};
    list.forEach(function (t) {
      if (t.type === 'income') return;
      var k = normText(t.merchant);
      if (!k) return;
      if (!m[k]) m[k] = { key: k, name: t.merchant, items: [] };
      m[k].items.push(t);
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  }

  /* ---------- 예산 ---------- */
  function budgetOf(state, month) {
    var base = state.budget || { total: 0, byCat: {} };
    var ov = (state.budgetMonths || {})[month];
    if (!ov) return { total: Number(base.total) || 0, byCat: Object.assign({}, base.byCat || {}) };
    return { total: Number(ov.total != null ? ov.total : base.total) || 0, byCat: Object.assign({}, base.byCat || {}, ov.byCat || {}) };
  }
  function setBudget(state, month, total, byCat) {
    var rec = { total: Number(total) || 0, byCat: byCat || {}, upd: Date.now() };
    if (month === '__default') state.budget = rec;
    else { state.budgetMonths[month] = rec; }
    MF.Store.save();
  }

  /* ---------- 구독 ---------- */
  function addSub(state, s) {
    var rec = {
      id: s.id || MF.uid('s'),
      name: String(s.name || '').trim() || '구독',
      amount: Math.round(Math.abs(Number(s.amount) || 0)),
      cycle: s.cycle === 'yearly' ? 'yearly' : 'monthly',
      day: Math.min(31, Math.max(1, Number(s.day) || 1)),
      month: Math.min(12, Math.max(1, Number(s.month) || 1)),
      method: s.method || '카드',
      cat: s.cat || '구독·멤버십',
      active: s.active !== false,
      memo: String(s.memo || ''),
      upd: Date.now()
    };
    if (s.id) {
      for (var i = 0; i < state.subs.length; i++) if (state.subs[i].id === s.id) { state.subs[i] = Object.assign(state.subs[i], rec); MF.Store.save(); return state.subs[i]; }
    }
    state.subs.push(rec);
    delete state.tomb[rec.id];
    MF.Store.save();
    return rec;
  }
  function deleteSub(state, id) {
    state.subs = state.subs.filter(function (s) { return s.id !== id; });
    state.tomb[id] = Date.now();
    MF.Store.save();
  }
  function monthlyCost(s) {
    var a = Number(s.amount) || 0;
    return s.cycle === 'yearly' ? Math.round(a / 12) : a;
  }
  function nextPay(s, from) {
    var base = from ? new Date(from.getTime()) : new Date();
    base.setHours(0, 0, 0, 0);
    var y = base.getFullYear(), m = base.getMonth(), d = base.getDate();
    if (s.cycle === 'yearly') {
      var mo = Math.min(11, Math.max(0, (Number(s.month) || 1) - 1));
      var dimY = new Date(y, mo + 1, 0).getDate();
      var cand = new Date(y, mo, Math.min(Number(s.day) || 1, dimY));
      if (cand < base) {
        var dimY2 = new Date(y + 1, mo + 1, 0).getDate();
        cand = new Date(y + 1, mo, Math.min(Number(s.day) || 1, dimY2));
      }
      return cand;
    }
    var dim = new Date(y, m + 1, 0).getDate();
    var c = new Date(y, m, Math.min(Number(s.day) || 1, dim));
    if (c < base) {
      var dim2 = new Date(y, m + 2, 0).getDate();
      c = new Date(y, m + 1, Math.min(Number(s.day) || 1, dim2));
    }
    return c;
  }
  function dday(date) {
    var a = new Date(); a.setHours(0, 0, 0, 0);
    var b = new Date(date.getTime()); b.setHours(0, 0, 0, 0);
    return Math.round((b - a) / 86400000);
  }
  function activeSubs(state) { return state.subs.filter(function (s) { return s.active !== false; }); }
  function monthlySubTotal(state) { return activeSubs(state).reduce(function (a, s) { return a + monthlyCost(s); }, 0); }
  function upcomingSubs(state, days) {
    var limit = days == null ? 31 : days;
    return activeSubs(state).map(function (s) { return { sub: s, date: nextPay(s), d: dday(nextPay(s)) }; })
      .filter(function (x) { return x.d <= limit; })
      .sort(function (a, b) { return a.d - b.d; });
  }

  /* ---------- 정기구독 자동 감지 ---------- */
  function detectSubs(state, monthsBack) {
    var from = MF.addMonths(MF.thisMonth(), -(monthsBack || 5));
    var list = state.tx.filter(function (t) {
      if (t.type === 'income') return false;
      var m = String(t.date).slice(0, 7);
      return m >= from && m <= MF.thisMonth();
    });
    var groups = merchantGroups(list);
    var existing = {};
    state.subs.forEach(function (s) { existing[normText(s.name)] = s; });
    var out = [];
    groups.forEach(function (g) {
      var months = {}, amounts = [], days = {};
      g.items.forEach(function (t) {
        months[String(t.date).slice(0, 7)] = 1;
        amounts.push(Number(t.amount) || 0);
        var d = Number(String(t.date).slice(8, 10));
        days[d] = (days[d] || 0) + 1;
      });
      var mc = Object.keys(months).length;
      var lastCat = g.items[g.items.length - 1].cat;
      /* 구독·멤버십은 두 달, 그 밖의 결제는 세 달 이상 반복돼야 정기결제로 본다 */
      var needMonths = lastCat === '구독·멤버십' ? 2 : 3;
      if (lastCat === '교회·헌금' || lastCat === '기타') return;
      if (mc < needMonths || g.items.length < needMonths) return;
      amounts.sort(function (a, b) { return a - b; });
      var med = amounts[Math.floor(amounts.length / 2)];
      if (med < 1000) return;
      var max = amounts[amounts.length - 1], min = amounts[0];
      if (max / Math.max(1, min) > 1.25) return;      /* 금액이 들쭉날쭉하면 정기결제가 아니다 */
      if (existing[g.key]) return;
      var bestDay = 1, bestN = 0;
      Object.keys(days).forEach(function (d) { if (days[d] > bestN) { bestN = days[d]; bestDay = Number(d); } });
      out.push({
        name: g.name, amount: med, day: bestDay, cycle: 'monthly', months: mc,
        count: g.items.length, cat: g.items[g.items.length - 1].cat, method: g.items[g.items.length - 1].method
      });
    });
    return out.sort(function (a, b) { return b.amount - a.amount; }).slice(0, 8);
  }

  /* ---------- 기기 간 합치기 ---------- */
  function mergeStates(local, remote) {
    var out = MF.normalizeState(JSON.parse(JSON.stringify(local)));
    if (!remote) return out;
    remote = MF.normalizeState(remote);
    var tomb = Object.assign({}, remote.tomb || {}, out.tomb || {});
    Object.keys(tomb).forEach(function (id) {
      var a = out.tomb[id], b = (remote.tomb || {})[id];
      tomb[id] = Math.max(Number(a) || 0, Number(b) || 0);
    });
    function mergeList(key, prefix) {
      var map = {};
      (out[key] || []).forEach(function (r) { if (r && r.id) map[r.id] = r; });
      (remote[key] || []).forEach(function (r) {
        if (!r || !r.id) return;
        var cur = map[r.id];
        if (!cur || (Number(r.upd) || 0) > (Number(cur.upd) || 0)) map[r.id] = r;
      });
      out[key] = Object.keys(map).map(function (id) { return map[id]; })
        .filter(function (r) { return !tomb[r.id] || Number(tomb[r.id]) < (Number(r.upd) || 0); });
    }
    mergeList('tx'); mergeList('subs'); mergeList('rules');
    out.tomb = tomb;
    /* 예산: 더 최근에 고친 쪽 */
    function pickBudget(a, b) {
      var au = Number(a && a.upd) || 0, bu = Number(b && b.upd) || 0;
      return bu > au ? b : a;
    }
    out.budget = pickBudget(out.budget, remote.budget) || { total: 0, byCat: {} };
    out.budgetMonths = Object.assign({}, remote.budgetMonths || {});
    Object.keys(remote.budgetMonths || {}).forEach(function (m) {
      out.budgetMonths[m] = pickBudget((out.budgetMonths || {})[m], remote.budgetMonths[m]);
    });
    (out.budgetMonths ? Object.keys(out.budgetMonths) : []).forEach(function (m) {});
    out.updatedAt = Math.max(Number(out.updatedAt) || 0, Number(remote.updatedAt) || 0);
    return out;
  }

  /* ---------- 샘플 자료 ---------- */
  function sampleData() {
    var state = MF.emptyState();
    var today = new Date();
    var months = [0, -1, -2].map(function (n) { return MF.addMonths(MF.thisMonth(), n); });

    var fixed = [
      { name: '넷플릭스', amount: 13500, day: 5, cat: '구독·멤버십', method: '카드' },
      { name: '유튜브 프리미엄', amount: 14900, day: 12, cat: '구독·멤버십', method: '카드' },
      { name: '네이버플러스 멤버십', amount: 4900, day: 18, cat: '구독·멤버십', method: '카드' },
      { name: '멜론', amount: 10900, day: 25, cat: '구독·멤버십', method: '카드' },
      { name: '쿠팡 와우 멤버십', amount: 7890, day: 2, cat: '구독·멤버십', method: '카드' },
      { name: 'SKT 통신요금', amount: 65000, day: 20, cat: '통신·공과금', method: '자동이체' },
      { name: '아파트 관리비', amount: 182000, day: 25, cat: '통신·공과금', method: '자동이체' },
      { name: '한국전력', amount: 42600, day: 15, cat: '통신·공과금', method: '자동이체' },
      { name: '도시가스', amount: 28400, day: 10, cat: '통신·공과금', method: '자동이체' },
      { name: '코웨이 렌탈', amount: 29900, day: 8, cat: '통신·공과금', method: '자동이체' }
    ];
    var picks = {
      '식비': [['김밥천국', 8500], ['순천국밥집', 9000], ['맘스터치', 9800], ['교촌치킨', 23000], ['한솔식당', 8000], ['배달의민족', 21500], ['삼겹살집', 38000], ['초밥집', 26000], ['칼국수', 9000], ['쿠팡이츠', 18900], ['김치찌개', 8000], ['서브웨이', 8900]],
      '카페·간식': [['스타벅스', 6300], ['메가커피', 2500], ['컴포즈커피', 2000], ['투썸플레이스', 7500], ['파리바게뜨', 8900], ['배스킨라빈스', 6200], ['이디야', 4500]],
      '생활·마트': [['이마트', 63500], ['하나로마트', 42800], ['GS25', 5200], ['CU', 4300], ['홈플러스', 51200], ['다이소', 4500]],
      '교통·주유': [['GS칼텍스', 60000], ['카카오T', 9800], ['S-OIL', 55000], ['주차장', 3000], ['KTX', 29400]],
      '쇼핑': [['쿠팡', 28900], ['11번가', 15900], ['무신사', 69000], ['올리브영', 23400]],
      '의료·건강': [['순천중앙병원', 12000], ['온누리약국', 8500], ['치과', 35000]],
      '교육·자녀': [['문구나라', 12000], ['독서실', 90000], ['피아노학원', 120000]],
      '교회·헌금': [['덕신교회 헌금', 100000]],
      '기타': [['경조사', 50000], ['회비', 20000]]
    };
    var pickCats = Object.keys(picks);

    months.forEach(function (month, mi) {
      var dim = MF.daysInMonth(month);
      var limit = month === MF.thisMonth() ? today.getDate() : dim;
      /* 고정 결제 */
      fixed.forEach(function (f) {
        if (f.day > limit) return;
        addTx(state, { date: month + '-' + pad(f.day), amount: f.amount, merchant: f.name, cat: f.cat, method: f.method, type: 'expense' }, true);
      });
      /* 수입 */
      if (limit >= 3) addTx(state, { date: month + '-03', amount: 500000, merchant: '생활비 이체', cat: '기타수입', method: '계좌이체', type: 'income' }, true);
      if (limit >= 25) addTx(state, { date: month + '-25', amount: 3200000, merchant: '급여', cat: '급여', method: '계좌이체', type: 'income' }, true);
      if (mi === 1 && limit >= 14) addTx(state, { date: month + '-14', amount: 150000, merchant: '부수입 정산', cat: '사업·부수입', method: '계좌이체', type: 'income' }, true);
      /* 생활 결제 — 하루 2~3건 */
      for (var d = 1; d <= limit; d++) {
        var n = 1 + ((d * 7 + mi * 3) % 3);
        for (var k = 0; k < n; k++) {
          var cat = pickCats[(d + k * 3 + mi) % pickCats.length];
          var arr = picks[cat];
          var item = arr[(d * 5 + k * 2 + mi) % arr.length];
          if (cat === '교회·헌금' && d % 7 !== 0) continue;
          addTx(state, { date: month + '-' + pad(d), amount: item[1], merchant: item[0], cat: cat, method: '카드', type: 'expense' }, true);
        }
      }
    });

    /* 정기구독 등록 */
    state.subs = [];
    [{ name: '넷플릭스', amount: 13500, day: 5 }, { name: '유튜브 프리미엄', amount: 14900, day: 12 },
     { name: '네이버플러스 멤버십', amount: 4900, day: 18 }, { name: '멜론', amount: 10900, day: 25 },
     { name: '쿠팡 와우 멤버십', amount: 7890, day: 2 }].forEach(function (s) {
      state.subs.push(Object.assign({ id: MF.uid('s'), cycle: 'monthly', cat: '구독·멤버십', method: '카드', active: true, upd: Date.now() }, s));
    });

    state.budget = { total: 2500000, byCat: { '식비': 600000, '카페·간식': 150000, '쇼핑': 300000, '구독·멤버십': 100000, '통신·공과금': 400000, '생활·마트': 450000 }, upd: Date.now() };
    state.rules = [];
    return state;
  }

  global.MF.Data = {
    EXPENSE_CATS: EXPENSE_CATS, INCOME_CATS: INCOME_CATS, CAT_COLOR: CAT_COLOR, CAT_ICON: CAT_ICON, METHODS: METHODS,
    classify: classify, classifyIncome: classifyIncome, addTx: addTx, deleteTx: deleteTx, txOfMonth: txOfMonth, totals: totals, catTotals: catTotals,
    topMerchants: topMerchants, merchantGroups: merchantGroups, budgetOf: budgetOf, setBudget: setBudget,
    addSub: addSub, deleteSub: deleteSub, monthlyCost: monthlyCost, nextPay: nextPay, dday: dday,
    activeSubs: activeSubs, monthlySubTotal: monthlySubTotal, upcomingSubs: upcomingSubs,
    detectSubs: detectSubs, mergeStates: mergeStates, sampleData: sampleData
  };
})(window);
