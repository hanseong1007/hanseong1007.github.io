/* ============================================================
   그랜터 비즈 — data.js
   계정과목·분류 학습 엔진·기간 손익·증빙 대사·샘플 자료
   ============================================================ */
(function (global) {
  'use strict';
  var BF = global.BF;
  var won = BF.won, pad = BF.pad;

  /* ---------- 계정과목 ----------
     group: 수익 / 매출원가 / 판관비 / 영업외
     fixed: true → 고정비, false → 변동비 (판관비만 의미) */
  var CATS = [
    { name: '매출', group: '수익', fixed: false, icon: '📈' },
    { name: '기타수익', group: '수익', fixed: false, icon: '✨' },
    { name: '원재료비', group: '매출원가', fixed: false, icon: '🐟' },
    { name: '상품매입', group: '매출원가', fixed: false, icon: '📦' },
    { name: '외주가공비', group: '매출원가', fixed: false, icon: '🔪' },
    { name: '포장재비', group: '매출원가', fixed: false, icon: '🎁' },
    { name: '급여', group: '판관비', fixed: true, icon: '👥' },
    { name: '상여금', group: '판관비', fixed: true, icon: '🎉' },
    { name: '잡급', group: '판관비', fixed: true, icon: '🧑‍🔧' },
    { name: '4대보험', group: '판관비', fixed: true, icon: '🏥' },
    { name: '퇴직급여', group: '판관비', fixed: true, icon: '🪪' },
    { name: '복리후생비', group: '판관비', fixed: false, icon: '🍱' },
    { name: '여비교통비', group: '판관비', fixed: false, icon: '🚕' },
    { name: '차량유지비', group: '판관비', fixed: false, icon: '🚚' },
    { name: '운반비', group: '판관비', fixed: false, icon: '📮' },
    { name: '통신비', group: '판관비', fixed: true, icon: '📞' },
    { name: '임차료', group: '판관비', fixed: true, icon: '🏭' },
    { name: '수도광열비', group: '판관비', fixed: false, icon: '💡' },
    { name: '세금과공과', group: '판관비', fixed: true, icon: '🏛️' },
    { name: '감가상각비', group: '판관비', fixed: true, icon: '📉' },
    { name: '광고선전비', group: '판관비', fixed: false, icon: '📣' },
    { name: '접대비', group: '판관비', fixed: false, icon: '🍶' },
    { name: '소모품비', group: '판관비', fixed: false, icon: '🧰' },
    { name: '수수료비용', group: '판관비', fixed: false, icon: '💳' },
    { name: '보험료', group: '판관비', fixed: true, icon: '🛡️' },
    { name: '교육훈련비', group: '판관비', fixed: false, icon: '🎓' },
    { name: '도서인쇄비', group: '판관비', fixed: false, icon: '🖨️' },
    { name: '잡비', group: '판관비', fixed: false, icon: '📌' },
    { name: '이자비용', group: '영업외', fixed: true, icon: '🏦' },
    { name: '기타비용', group: '영업외', fixed: false, icon: '🧾' }
  ];
  var CAT_MAP = {};
  CATS.forEach(function (c) { CAT_MAP[c.name] = c; });
  var COGS = CATS.filter(function (c) { return c.group === '매출원가'; }).map(function (c) { return c.name; });
  var SGA = CATS.filter(function (c) { return c.group === '판관비'; }).map(function (c) { return c.name; });
  var NONOP = CATS.filter(function (c) { return c.group === '영업외'; }).map(function (c) { return c.name; });
  var FIXED_CATS = SGA.filter(function (n) { return CAT_MAP[n].fixed; });
  var VAR_CATS = SGA.filter(function (n) { return !CAT_MAP[n].fixed; });

  var CAT_COLOR = {
    '매출': '#1d6fd8', '기타수익': '#38bdf8',
    '원재료비': '#0e9f6e', '상품매입': '#14b8a6', '외주가공비': '#2dd4bf', '포장재비': '#84cc16',
    '급여': '#6366f1', '상여금': '#818cf8', '잡급': '#a5b4fc', '4대보험': '#8b5cf6', '퇴직급여': '#c4b5fd',
    '복리후생비': '#f59e0b', '여비교통비': '#f97316', '차량유지비': '#fb923c', '운반비': '#fbbf24',
    '통신비': '#06b6d4', '임차료': '#0891b2', '수도광열비': '#22d3ee', '세금과공과': '#64748b',
    '감가상각비': '#94a3b8', '광고선전비': '#ec4899', '접대비': '#f43f5e', '소모품비': '#a3a3a3',
    '수수료비용': '#7c3aed', '보험료': '#0ea5e9', '교육훈련비': '#3b82f6', '도서인쇄비': '#64748b',
    '잡비': '#9ca3af', '이자비용': '#b45309', '기타비용': '#78716c'
  };

  var METHODS = ['계좌이체', '사업용 카드', '현금', '세금계산서', '현금영수증', '자동이체'];
  var EVIDENCE = ['세금계산서', '현금영수증', '카드전표', '계산서', '없음'];
  var TAGS = ['본사', '도매', '쇼핑몰', '배송'];
  var STATUS = { approved: '승인', pending: '대기', rejected: '반려' };

  /* ---------- 무료 키워드 분류 ----------
     위에서부터 먼저 맞는 것을 쓴다. 사용자가 만든 규칙이 언제나 먼저다. */
  var KEYWORDS = [
    ['매출', ['스마트스토어', '쿠팡', '네이버', '정산', '판매', '매출', '입금', '도매', '납품', '외상매출', '쇼핑몰', '온라인']],
    ['원재료비', ['원물', '원재료', '수산', '수협', '활어', '선어', '생선', '오징어', '조기', '갈치', '김', '미역', '다시마', '멸치', '전복', '굴', '홍합', '새우', '게', '낙지', '문어', '광어', '우럭', '연어', '참치', '고등어', '삼치', '방어', '농산', '청과', '과일', '채소', '야채', '축산', '정육', '한우', '돈육', '계란', '달걀', '쌀', '잡곡', '노량진', '완도', '여수수협', '목포수협', '인천수협', '부산공동어시장']],
    ['포장재비', ['포장', '박스', '비닐', '아이스팩', '스티로폼', '스치로폼', '테이프', '완충', '라벨', '스티커', '봉투', '포장재', '골판지']],
    ['상품매입', ['상품매입', '매입', '도매', '납품', '물품', '완제품', '가공품', '수입산', '식자재', '유통']],
    ['운반비', ['운송', '운반', '택배', '화물', '용달', '퀵', '배송', '롯데택배', '롯데글로벌', 'cj대한통운', '대한통운', '한진', '우체국택배', '경동택배', '로젠', '합동택배', '지입', '냉동탑차', '운송료']],
    ['급여', ['급여', '월급', '임금', '인건비', '아르바이트', '알바', '직원급여', '일당', '시급']],
    ['4대보험', ['국민연금', '건강보험', '고용보험', '산재보험', '4대보험', '사대보험']],
    ['복리후생비', ['식대', '간식', '커피', '회식', '야유회', '명절선물', '생일', '음료', '정수기', '복리후생']],
    ['여비교통비', ['주유', '주차', '통행료', '하이패스', 'ktx', 'srt', '버스', '택시', '출장', '항공', '여비', '교통비']],
    ['차량유지비', ['정비', '수리', '카센터', '타이어', '오일', '세차', '부품', '차량유지', '엔진오일', '요소수']],
    ['통신비', ['통신', '인터넷', '핸드폰', '휴대폰', 'skt', 'kt', 'lgu', 'lg유플러스', '유플러스', '알뜰폰', '전화요금']],
    ['임차료', ['월세', '임대', '창고임대', '임차', '사무실임대', '공장임대', '보관료']],
    ['수도광열비', ['전기', '가스', '수도', '상수도', '한국전력', '도시가스', '관리비', '냉동', '유류비']],
    ['세금과공과', ['세금', '국세', '지방세', '면허세', '과태료', '등록면허', '재산세', '자동차세', '주민세', '법인세', '부가세']],
    ['광고선전비', ['광고', '홍보', '전단', '현수막', '배너', '네이버광고', '쿠팡광고', '키워드광고', '쇼핑광고', '인쇄광고', '판촉']],
    ['접대비', ['접대', '골프', '노래방', '유흥', '술자리', '선물']],
    ['소모품비', ['사무용품', '문구', '소모품', '부자재', '장갑', '위생', '마스크', '세제', '청소용품', '건전지']],
    ['수수료비용', ['수수료', 'pg', '결제수수료', '중개', '플랫폼', '배달수수료', '판매수수료', '이체수수료', '송금수수료']],
    ['보험료', ['보험', '화재보험', '차량보험', '자동차보험', '산재보험료', '단체보험']],
    ['교육훈련비', ['교육', '세미나', '강의', '연수', '아카데미', '자격증']],
    ['도서인쇄비', ['도서', '서적', '책', '인쇄', '명함', '카탈로그', '리플릿']],
    ['이자비용', ['이자', '대출이자', '대출']],
    ['기타수익', ['이자수익', '예금이자', '환급', '지원금', '보조금', '캐시백', '포인트']]
  ];

  function normText(s) { return String(s || '').toLowerCase().replace(/\s+/g, '').replace(/[()\[\]{}.,·\-_/]/g, ''); }
  function vendorKey(s) {
    return normText(s)
      .replace(/^주식회사/, '').replace(/주식회사$/, '')
      .replace(/\(주\)/g, '').replace(/㈜/g, '')
      .slice(0, 40);
  }

  /* 짧은 영문 키워드는 낱말 경계로 본다 — 'pt' 가 'option' 안에서 걸리지 않게 */
  function hit(t, kw) {
    if (!kw) return false;
    if (/^[a-z0-9.]+$/.test(kw) && kw.length <= 3) {
      var esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)').test(t);
    }
    return t.indexOf(kw) >= 0;
  }

  function keywordCat(text, flow) {
    var t = normText(text);
    if (!t) return null;
    for (var i = 0; i < KEYWORDS.length; i++) {
      var cat = KEYWORDS[i][0], list = KEYWORDS[i][1];
      /* 입금이면 수익 계정만, 출금이면 비용 계정만 본다 */
      if (flow === 'in' && ['매출', '기타수익'].indexOf(cat) < 0) continue;
      if (flow === 'out' && ['매출', '기타수익'].indexOf(cat) >= 0) continue;
      for (var j = 0; j < list.length; j++) {
        var kw = normText(list[j]);
        if (hit(t, kw)) return { cat: cat, kw: list[j] };
      }
    }
    return null;
  }

  /* ---------- 분류 제안 엔진 ----------
     1) 내 규칙 → 2) 과거 같은 거래처 승인 패턴 → 3) 내장 키워드 → 4) 기본값 */
  function propose(state, tx) {
    var vendor = String(tx.vendor || '');
    var memo = String(tx.memo || '');
    var vkey = vendorKey(vendor);
    var r, i;

    /* 1) 내 규칙 */
    var text = normText(vendor + ' ' + memo);
    for (i = 0; i < state.rules.length; i++) {
      r = state.rules[i];
      var kw = normText(r.keyword);
      if (kw && text.indexOf(kw) >= 0) {
        return { cat: r.cat, source: 'rule', confidence: 0.98, basis: '내 규칙 · “' + r.keyword + '” → ' + r.cat };
      }
    }

    /* 2) 과거 같은 거래처의 승인 패턴 */
    if (vkey.length >= 2) {
      var counts = {}, total = 0, last = {};
      for (i = 0; i < state.tx.length; i++) {
        var t = state.tx[i];
        if (t.id === tx.id || t.status !== 'approved') continue;
        if (vendorKey(t.vendor) !== vkey) continue;
        if ((t.flow === 'in') !== (tx.flow === 'in')) continue;
        if (!t.cat) continue;
        counts[t.cat] = (counts[t.cat] || 0) + 1;
        total++;
        last[t.cat] = Math.max(last[t.cat] || 0, Number(t.date) || 0);
      }
      var best = null;
      Object.keys(counts).forEach(function (c) {
        if (!best || counts[c] > counts[best] || (counts[c] === counts[best] && (last[c] || 0) > (last[best] || 0))) best = c;
      });
      if (best) {
        var pct = counts[best] / total;
        return {
          cat: best, source: 'pattern', confidence: Math.min(0.96, 0.72 + 0.08 * counts[best]),
          basis: '과거 같은 거래처 ' + counts[best] + '건 기준 (승인 ' + total + '건 중 ' + Math.round(pct * 100) + '%)'
        };
      }
    }

    /* 3) 내장 키워드 */
    var k = keywordCat(vendor + ' ' + memo, tx.flow);
    if (k) return { cat: k.cat, source: 'keyword', confidence: 0.74, basis: '키워드 “' + k.kw + '” 자동 분류' };

    /* 4) 흐름에 따른 기본값 */
    if (tx.flow === 'in') return { cat: '매출', source: 'default', confidence: 0.35, basis: '입금 거래 → 매출로 두었어요' };
    return { cat: '잡비', source: 'default', confidence: 0.3, basis: '분류 근거가 없어 잡비로 두었어요' };
  }

  function sourceLabel(src, catSource) {
    var s = src || catSource;
    return { manual: '직접 지정', rule: '내 규칙', pattern: '패턴 학습', keyword: '키워드', ai: 'Gemini 추천', default: '기본값' }[s] || '—';
  }

  /* ---------- 거래 ---------- */
  function num(v) { return Math.round(Math.abs(Number(String(v == null ? '' : v).replace(/[^\d.-]/g, '')) || 0)); }

  function addTx(state, t, silent) {
    var flow = t.flow === 'in' ? 'in' : 'out';
    var amount = num(t.amount);
    var vat = t.vat == null || t.vat === '' ? 0 : num(t.vat);
    if (vat > amount) vat = 0;
    var rec = {
      id: t.id || BF.uid('t'),
      date: t.date || BF.todayStr(),
      flow: flow,
      kind: t.kind || (flow === 'in' ? '매출' : (t.cat && COGS.indexOf(t.cat) >= 0 ? '매입' : '비용')),
      amount: amount,
      vat: vat,
      vendor: String(t.vendor || '').trim() || '(거래처 없음)',
      cat: t.cat || '잡비',
      method: t.method || (flow === 'in' ? '계좌이체' : '사업용 카드'),
      tag: t.tag || '',
      memo: String(t.memo || ''),
      settled: t.settled !== false,
      evidence: { kind: (t.evidence && t.evidence.kind) || '없음', no: (t.evidence && t.evidence.no) || '' },
      matchId: t.matchId || '',
      status: t.status || 'approved',
      catSource: t.catSource || 'manual',
      basis: String(t.basis || ''),
      img: String(t.img || ''),
      upd: Date.now()
    };
    if (!rec.amount) return null;
    if (t.id) {
      for (var i = 0; i < state.tx.length; i++) if (state.tx[i].id === t.id) {
        state.tx[i] = Object.assign(state.tx[i], rec);
        delete state.tomb[rec.id];
        if (!silent) BF.Store.save();
        return state.tx[i];
      }
    }
    state.tx.push(rec);
    delete state.tomb[rec.id];
    if (!silent) BF.Store.save();
    return rec;
  }

  function deleteTx(state, id) {
    state.tx = state.tx.filter(function (t) { return t.id !== id; });
    state.tomb[id] = Date.now();
    BF.Store.save();
  }

  /* 승인 + 이 거래처 기억(규칙) */
  function approve(state, id, cat, remember) {
    var tx = state.tx.filter(function (x) { return x.id === id; })[0];
    if (!tx) return null;
    if (cat) { tx.cat = cat; tx.catSource = 'manual'; tx.basis = '직접 고른 계정과목'; }
    tx.status = 'approved';
    tx.upd = Date.now();
    if (remember !== false && tx.vendor && tx.vendor.length >= 2) {
      var key = vendorKey(tx.vendor);
      var found = null;
      for (var i = 0; i < state.rules.length; i++) {
        if (vendorKey(state.rules[i].keyword) === key && state.rules[i].flow === tx.flow) { found = state.rules[i]; break; }
      }
      if (found) { found.cat = tx.cat; found.upd = Date.now(); }
      else state.rules.push({ id: BF.uid('r'), keyword: tx.vendor, cat: tx.cat, flow: tx.flow, upd: Date.now() });
    }
    BF.Store.save();
    return tx;
  }

  function reject(state, id) {
    var tx = state.tx.filter(function (x) { return x.id === id; })[0];
    if (!tx) return null;
    tx.status = 'rejected';
    tx.upd = Date.now();
    BF.Store.save();
    return tx;
  }

  function pendingList(state) {
    return state.tx.filter(function (t) { return t.status === 'pending'; })
      .map(function (t) { return { tx: t, prop: propose(state, t) }; })
      .sort(function (a, b) { return a.prop.confidence - b.prop.confidence || (a.tx.date < b.tx.date ? 1 : -1); });
  }

  function txOfPeriod(state, from, to) {
    return state.tx.filter(function (t) { return t.date >= from && t.date <= to; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.upd || 0) - (a.upd || 0); });
  }
  function txOfMonth(state, month) {
    return txOfPeriod(state, month + '-01', month + '-' + BF.pad(BF.daysInMonth(month)));
  }

  function supply(t) { return Math.max(0, (Number(t.amount) || 0) - (Number(t.vat) || 0)); }

  /* 세금계산서와 연결된 결제 건 — 손익에서 한 번만 세기 위해 결제 쪽은 뺀다 */
  function isLinkedPayment(t) {
    if (!t || !t.matchId) return false;
    var invoice = (t.evidence && t.evidence.kind === '세금계산서') || t.method === '세금계산서';
    return !invoice;
  }

  /* ---------- 기간 ---------- */
  function periodRange(month, mode) {
    var y = Number(String(month).slice(0, 4));
    var m = Number(String(month).slice(5, 7));
    if (mode === 'year') return { from: y + '-01-01', to: y + '-12-31', label: y + '년', mode: mode };
    if (mode === 'quarter') {
      var q = Math.floor((m - 1) / 3) + 1;
      var sm = (q - 1) * 3 + 1;
      var em = sm + 2;
      return {
        from: y + '-' + pad(sm) + '-01',
        to: y + '-' + pad(em) + '-' + pad(BF.daysInMonth(y + '-' + pad(em))),
        label: y + '년 ' + q + '분기', mode: mode
      };
    }
    return { from: month + '-01', to: month + '-' + pad(BF.daysInMonth(month)), label: BF.monthLabel(month), mode: 'month' };
  }

  /* ---------- 손익계산서 ---------- */
  function pl(state, from, to) {
    var list = state.tx.filter(function (t) { return t.date >= from && t.date <= to && t.status === 'approved' && !isLinkedPayment(t); });
    var out = {
      from: from, to: to,
      sales: 0, salesCount: 0, otherIncome: 0,
      cogs: 0, cogsBy: {},
      sga: 0, sgaBy: {}, fixed: 0, variable: 0,
      nonOp: 0, nonOpBy: {}, nonOpIncome: 0,
      vatSales: 0, vatPurchase: 0,
      gross: 0, operating: 0, net: 0
    };
    list.forEach(function (t) {
      var s = supply(t);
      if (t.flow === 'in') {
        out.vatSales += Number(t.vat) || 0;
        if (t.kind === '기타' || t.cat === '기타수익') { out.otherIncome += s; out.nonOpIncome += s; }
        else { out.sales += s; out.salesCount++; }
        return;
      }
      out.vatPurchase += Number(t.vat) || 0;
      if (COGS.indexOf(t.cat) >= 0) {
        out.cogs += s;
        out.cogsBy[t.cat] = (out.cogsBy[t.cat] || 0) + s;
      } else if (NONOP.indexOf(t.cat) >= 0) {
        out.nonOp += s;
        out.nonOpBy[t.cat] = (out.nonOpBy[t.cat] || 0) + s;
      } else {
        out.sga += s;
        out.sgaBy[t.cat] = (out.sgaBy[t.cat] || 0) + s;
        if (CAT_MAP[t.cat] && CAT_MAP[t.cat].fixed) out.fixed += s; else out.variable += s;
      }
    });
    out.gross = out.sales - out.cogs;
    out.operating = out.gross - out.sga;
    out.net = out.operating + out.nonOpIncome - out.nonOp;
    out.vatDue = out.vatSales - out.vatPurchase;
    return out;
  }

  function sgaRows(p) {
    var names = Object.keys(p.sgaBy).sort(function (a, b) { return p.sgaBy[b] - p.sgaBy[a]; });
    return names.map(function (n) { return { cat: n, amount: p.sgaBy[n], fixed: !!(CAT_MAP[n] && CAT_MAP[n].fixed) }; });
  }

  function cashStats(state, month) {
    var p = pl(state, month + '-01', month + '-' + pad(BF.daysInMonth(month)));
    var assets = state.accounts.reduce(function (a, x) { return a + (Number(x.balance) || 0); }, 0);
    var receivable = 0, payable = 0;
    state.tx.forEach(function (t) {
      if (t.status !== 'approved' || t.settled !== false || isLinkedPayment(t)) return;
      if (t.flow === 'in') receivable += Number(t.amount) || 0;
      else payable += Number(t.amount) || 0;
    });
    return {
      pl: p, assets: assets, receivable: receivable, payable: payable,
      net: p.net, sales: p.sales, expense: p.cogs + p.sga + p.nonOp, vatDue: p.vatDue
    };
  }

  /* ---------- 고정 지출 D-day ---------- */
  function nextFixed(f, from) {
    var base = from ? new Date(from.getTime()) : new Date();
    base.setHours(0, 0, 0, 0);
    var y = base.getFullYear(), m = base.getMonth();
    var day = Math.min(Number(f.day) || 1, new Date(y, m + 1, 0).getDate());
    var cand = new Date(y, m, day);
    if (cand < base) {
      var day2 = Math.min(Number(f.day) || 1, new Date(y, m + 2, 0).getDate());
      cand = new Date(y, m + 1, day2);
    }
    return cand;
  }
  function dday(date) {
    var a = new Date(); a.setHours(0, 0, 0, 0);
    var b = new Date(date.getTime()); b.setHours(0, 0, 0, 0);
    return Math.round((b - a) / 86400000);
  }
  function upcomingFixed(state, days) {
    var limit = days == null ? 31 : days;
    return state.fixed.map(function (f) { var d = nextFixed(f); return { fixed: f, date: d, d: dday(d) }; })
      .filter(function (x) { return x.d <= limit; })
      .sort(function (a, b) { return a.d - b.d; });
  }
  function monthlyFixedTotal(state) {
    return state.fixed.reduce(function (a, f) { return a + (Number(f.amount) || 0); }, 0);
  }

  /* ---------- 증빙 대사 ----------
     세금계산서로 잡아 둔 건과, 같은 금액이 계좌·카드로 빠져나간 건을 짝지어 제안 */
  function matchProposals(state) {
    var invoices = state.tx.filter(function (t) {
      return t.matchId === '' && t.status !== 'rejected' &&
        (t.evidence.kind === '세금계산서' || t.method === '세금계산서');
    });
    var pays = state.tx.filter(function (t) {
      return t.matchId === '' && t.evidence.kind !== '세금계산서' && t.method !== '세금계산서';
    });
    var out = [];
    var used = {};
    invoices.forEach(function (inv) {
      var best = null;
      pays.forEach(function (p) {
        if (used[p.id]) return;
        if (p.flow !== inv.flow) return;
        var diff = Math.abs((Number(p.amount) || 0) - (Number(inv.amount) || 0));
        var tol = Math.max(10, Math.round((Number(inv.amount) || 0) * 0.01));
        if (diff > tol) return;
        var days = Math.abs((BF.parseYmd(p.date) - BF.parseYmd(inv.date)) / 86400000);
        if (days > 10) return;
        if (!best || diff < best.diff || (diff === best.diff && days < best.days)) best = { pay: p, diff: diff, days: days };
      });
      if (best) {
        used[best.pay.id] = 1;
        out.push({ invoice: inv, pay: best.pay, diff: best.diff, days: best.days });
      }
    });
    return out;
  }

  /* ---------- 증빙 누락 점검 ---------- */
  function evidenceIssues(state, from, to) {
    /* 급여·4대보험처럼 적격증빙 대신 급여대장·고지서로 뒷받침되는 계정은 뺀다 */
    var skip = ['급여', '상여금', '잡급', '4대보험', '퇴직급여', '보험료', '세금과공과', '감가상각비', '이자비용'];
    var list = state.tx.filter(function (t) {
      if (t.date < from || t.date > to || t.status !== 'approved' || isLinkedPayment(t)) return false;
      if (skip.indexOf(t.cat) >= 0) return false;
      var noEv = !t.evidence || t.evidence.kind === '없음';
      if (t.flow === 'out') return noEv && (Number(t.amount) || 0) >= 30000;
      return noEv && t.kind === '매출' && (Number(t.amount) || 0) >= 100000;
    });
    return list.sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); });
  }

  /* ---------- 거래처·태그 집계 ---------- */
  function topVendors(state, from, to, flow, n) {
    var m = {};
    state.tx.forEach(function (t) {
      if (t.date < from || t.date > to || t.status !== 'approved' || isLinkedPayment(t)) return;
      if (flow && t.flow !== flow) return;
      var k = t.vendor || '(거래처 없음)';
      if (!m[k]) m[k] = { vendor: k, amount: 0, count: 0, cat: t.cat };
      m[k].amount += supply(t); m[k].count++;
    });
    return Object.keys(m).map(function (k) { return m[k]; })
      .sort(function (a, b) { return b.amount - a.amount; }).slice(0, n || 5);
  }

  function tagPL(state, from, to) {
    var m = {};
    state.tx.forEach(function (t) {
      if (t.date < from || t.date > to || t.status !== 'approved' || isLinkedPayment(t)) return;
      var k = t.tag || '미지정';
      if (!m[k]) m[k] = { tag: k, sales: 0, cost: 0, count: 0 };
      m[k].count++;
      if (t.flow === 'in') m[k].sales += supply(t); else m[k].cost += supply(t);
    });
    return Object.keys(m).map(function (k) {
      m[k].profit = m[k].sales - m[k].cost;
      m[k].rate = m[k].sales ? m[k].profit / m[k].sales : 0;
      return m[k];
    }).sort(function (a, b) { return b.sales - a.sales; });
  }

  function monthTrend(state, months) {
    return months.map(function (m) {
      var p = pl(state, m + '-01', m + '-' + pad(BF.daysInMonth(m)));
      return { month: m, sales: p.sales, cogs: p.cogs, sga: p.sga, fixed: p.fixed, variable: p.variable, net: p.net };
    });
  }

  /* ---------- 기기 간 합치기 ---------- */
  function mergeStates(local, remote) {
    var out = BF.normalizeState(JSON.parse(JSON.stringify(local)));
    if (!remote) return out;
    remote = BF.normalizeState(remote);
    var tomb = Object.assign({}, remote.tomb || {}, out.tomb || {});
    Object.keys(tomb).forEach(function (id) {
      var a = out.tomb[id], b = (remote.tomb || {})[id];
      tomb[id] = Math.max(Number(a) || 0, Number(b) || 0);
    });
    function mergeList(key) {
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
    mergeList('tx'); mergeList('rules'); mergeList('fixed');
    out.tomb = tomb;
    var cu = Number(out.company && out.company.upd) || 0, ru = Number(remote.company && remote.company.upd) || 0;
    if (ru > cu && remote.company) out.company = remote.company;
    var au = Number((out.accounts && out.accounts.upd) || 0), aru = Number((remote.accounts && remote.accounts.upd) || 0);
    if (aru > au && remote.accounts) out.accounts = remote.accounts;
    out.updatedAt = Math.max(Number(out.updatedAt) || 0, Number(remote.updatedAt) || 0);
    return out;
  }

  /* ---------- 샘플 자료 (경덕물산 · 가상) ---------- */
  function sampleData() {
    var state = BF.emptyState();
    var months = [BF.addMonths(BF.thisMonth(), -2), BF.addMonths(BF.thisMonth(), -1), BF.thisMonth()];
    var today = new Date().getDate();

    function seed(monthStr, mi) {
      var dim = (monthStr === BF.thisMonth()) ? today : BF.daysInMonth(monthStr);
      function day(n) { return monthStr + '-' + pad(Math.min(n, dim)); }
      function put(o) {
        if (Number(String(o.date).slice(8, 10)) > dim) return;
        var a = o.amount;
        var vat = o.vat != null ? o.vat : (a - Math.round(a / 1.1));
        addTx(state, Object.assign({ vat: vat, status: 'approved', catSource: 'manual', settled: true }, o), true);
      }

      /* 매출 — 도매 거래처 */
      var sales = [
        { vendor: '하나로마트 순천점', amount: 6820000, tag: '도매', day: 3, ev: '세금계산서' },
        { vendor: '광양중앙식당', amount: 2640000, tag: '도매', day: 6, ev: '세금계산서' },
        { vendor: '여수바다횟집', amount: 3850000, tag: '도매', day: 11, ev: '세금계산서' },
        { vendor: '순천수산시장 상인회', amount: 4950000, tag: '도매', day: 16, ev: '현금영수증' },
        { vendor: '네이버 스마트스토어', amount: 1980000, tag: '쇼핑몰', day: 8, ev: '현금영수증' },
        { vendor: '쿠팡', amount: 2310000, tag: '쇼핑몰', day: 19, ev: '세금계산서' },
        { vendor: '벌교꼬막식당', amount: 1320000, tag: '도매', day: 23, ev: '세금계산서' }
      ];
      sales.forEach(function (s, i) {
        put({
          date: day(s.day), flow: 'in', kind: '매출', amount: s.amount, vendor: s.vendor,
          cat: '매출', method: s.tag === '쇼핑몰' ? '계좌이체' : '계좌이체', tag: s.tag,
          evidence: { kind: s.ev, no: s.ev === '세금계산서' ? '2026-' + pad(mi + 1) + '-' + pad(100 + i) : '' },
          settled: !(mi === 2 && (s.vendor === '벌교꼬막식당' || s.vendor === '여수바다횟집'))
        });
      });

      /* 원재료 매입 */
      var buys = [
        { vendor: '노량진수산 도매', amount: 3410000, day: 2, ev: '세금계산서' },
        { vendor: '완도수산 조합', amount: 2750000, day: 9, ev: '세금계산서' },
        { vendor: '여수수협', amount: 1980000, day: 15, ev: '세금계산서' },
        { vendor: '목포수산 유통', amount: 1650000, day: 22, ev: '세금계산서' }
      ];
      buys.forEach(function (b, i) {
        put({
          date: day(b.day), flow: 'out', kind: '매입', amount: b.amount, vendor: b.vendor,
          cat: '원재료비', method: '계좌이체', tag: '도매',
          evidence: { kind: b.ev, no: '2026-' + pad(mi + 1) + '-' + pad(200 + i) },
          settled: !(mi === 2 && i === 3)
        });
      });

      /* 포장재 · 운반비 */
      put({ date: day(4), flow: 'out', kind: '매입', amount: 385000, vendor: '대한포장', cat: '포장재비', method: '사업용 카드', tag: '배송', evidence: { kind: '카드전표' } });
      put({ date: day(13), flow: 'out', kind: '비용', amount: 462000, vendor: '롯데택배', cat: '운반비', method: '자동이체', tag: '배송', evidence: { kind: '세금계산서', no: '2026-' + pad(mi + 1) + '-730' } });
      put({ date: day(27), flow: 'out', kind: '비용', amount: 318000, vendor: 'CJ대한통운', cat: '운반비', method: '자동이체', tag: '배송', evidence: { kind: '세금계산서' } });

      /* 고정비 */
      put({ date: day(1), flow: 'out', kind: '비용', amount: 880000, vendor: '순천냉동창고', cat: '임차료', method: '자동이체', tag: '본사', evidence: { kind: '세금계산서' } });
      put({ date: day(10), flow: 'out', kind: '비용', amount: 451000, vendor: '국민건강보험공단', cat: '4대보험', method: '자동이체', tag: '본사', vat: 0, evidence: { kind: '계산서' } });
      put({ date: day(20), flow: 'out', kind: '비용', amount: 66000, vendor: 'SKT 사업자', cat: '통신비', method: '자동이체', tag: '본사', evidence: { kind: '계산서' } });
      put({ date: day(15), flow: 'out', kind: '비용', amount: 486000, vendor: '한국전력', cat: '수도광열비', method: '자동이체', tag: '본사', evidence: { kind: '계산서' } });
      put({ date: day(25), flow: 'out', kind: '비용', amount: 6400000, vendor: '직원 급여', cat: '급여', method: '계좌이체', tag: '본사', vat: 0, evidence: { kind: '없음' } });
      put({ date: day(25), flow: 'out', kind: '비용', amount: 120000, vendor: '근로복지공단', cat: '보험료', method: '자동이체', tag: '본사', vat: 0, evidence: { kind: '계산서' } });

      /* 변동 판관비 */
      put({ date: day(5), flow: 'out', kind: '비용', amount: 88000, vendor: '쿠팡 판매수수료', cat: '수수료비용', method: '계좌이체', tag: '쇼핑몰', evidence: { kind: '계산서' } });
      put({ date: day(12), flow: 'out', kind: '비용', amount: 132000, vendor: '네이버 쇼핑광고', cat: '광고선전비', method: '사업용 카드', tag: '쇼핑몰', evidence: { kind: '카드전표' } });
      put({ date: day(17), flow: 'out', kind: '비용', amount: 96000, vendor: 'GS칼텍스', cat: '여비교통비', method: '사업용 카드', tag: '배송', evidence: { kind: '카드전표' } });
      put({ date: day(18), flow: 'out', kind: '비용', amount: 74000, vendor: '순천카센터', cat: '차량유지비', method: '사업용 카드', tag: '배송', evidence: { kind: '카드전표' } });
      put({ date: day(21), flow: 'out', kind: '비용', amount: 128000, vendor: '직원 식대', cat: '복리후생비', method: '현금', tag: '본사', vat: 0, evidence: { kind: '없음' } });
      put({ date: day(24), flow: 'out', kind: '비용', amount: 56000, vendor: '사무용품마트', cat: '소모품비', method: '사업용 카드', tag: '본사', evidence: { kind: '카드전표' } });
    }

    months.forEach(seed);

    /* 세금계산서 ↔ 결제 대사 시연용 — 같은 금액의 계산서와 입금·출금 */
    (function () {
      var t0 = BF.todayStr();
      addTx(state, {
        date: BF.addDays(t0, -1), flow: 'out', kind: '매입', amount: 1540000,
        vat: 1540000 - Math.round(1540000 / 1.1), vendor: '완도수산 조합', cat: '원재료비',
        method: '세금계산서', tag: '도매', evidence: { kind: '세금계산서', no: '2026-12-903' },
        settled: false, status: 'pending', catSource: 'manual', basis: '세금계산서로 접수'
      }, true);
      addTx(state, {
        date: t0, flow: 'out', kind: '매입', amount: 1540000,
        vat: 1540000 - Math.round(1540000 / 1.1), vendor: '완도수산 조합 계좌', cat: '원재료비',
        method: '계좌이체', tag: '도매', evidence: { kind: '없음' },
        status: 'approved', catSource: 'manual', basis: '통장 출금'
      }, true);
    })();

    /* AI 대기함 시연용 — 일부러 분류를 비워 둔 건 */
    var todayStr = BF.todayStr();
    var pend = [
      { date: todayStr, flow: 'in', kind: '매출', amount: 1870000, vendor: '하나로마트 순천점', cat: '매출', method: '계좌이체', tag: '도매', evidence: { kind: '세금계산서', no: '2026-12-901' } },
      { date: todayStr, flow: 'out', kind: '매입', amount: 1240000, vendor: '완도수산 조합', cat: '잡비', method: '계좌이체', tag: '본사', evidence: { kind: '세금계산서', no: '2026-12-902' } },
      { date: BF.addDays(todayStr, -2), flow: 'out', kind: '비용', amount: 238000, vendor: '한진택배', cat: '잡비', method: '자동이체', tag: '배송', evidence: { kind: '세금계산서' } },
      { date: BF.addDays(todayStr, -3), flow: 'out', kind: '비용', amount: 154000, vendor: '순천노래방', cat: '잡비', method: '사업용 카드', tag: '본사', evidence: { kind: '카드전표' } },
      { date: BF.addDays(todayStr, -4), flow: 'out', kind: '비용', amount: 86000, vendor: '아이스팩유통', cat: '잡비', method: '사업용 카드', tag: '배송', evidence: { kind: '없음' } },
      { date: BF.addDays(todayStr, -5), flow: 'out', kind: '비용', amount: 322000, vendor: '모바일 명함인쇄', cat: '잡비', method: '사업용 카드', tag: '본사', evidence: { kind: '카드전표' } },
      { date: BF.addDays(todayStr, -6), flow: 'in', kind: '기타', amount: 34000, vendor: '예금이자', cat: '기타수익', method: '계좌이체', tag: '본사', evidence: { kind: '계산서' } }
    ];
    pend.forEach(function (p) {
      p.status = 'pending';
      p.catSource = 'default';
      p.basis = '';
      addTx(state, Object.assign({ vat: p.amount - Math.round(p.amount / 1.1) }, p), true);
    });

    state.company = { name: '경덕물산(주)', ceo: '김경덕', bizNo: '123-45-67890', addr: '전남 순천시 해룡면', phone: '061-000-0000' };
    state.accounts = [
      { id: 'acct-main', name: '농협 사업계좌', kind: '은행', balance: 18450000 },
      { id: 'acct-card', name: '신한 사업용 카드', kind: '카드', balance: -1240000 },
      { id: 'acct-cash', name: '현금 시재', kind: '현금', balance: 380000 }
    ];
    state.fixed = [
      { id: BF.uid('f'), name: '직원 급여', amount: 6400000, day: 25, cat: '급여', memo: '4명' },
      { id: BF.uid('f'), name: '냉동창고 임차료', amount: 880000, day: 1, cat: '임차료', memo: '순천냉동창고' },
      { id: BF.uid('f'), name: '4대보험', amount: 451000, day: 10, cat: '4대보험', memo: '' },
      { id: BF.uid('f'), name: 'SKT 사업자', amount: 66000, day: 20, cat: '통신비', memo: '' },
      { id: BF.uid('f'), name: '근로복지공단 보험료', amount: 120000, day: 25, cat: '보험료', memo: '' }
    ];
    state.rules = [
      { id: BF.uid('r'), keyword: '롯데택배', cat: '운반비', flow: 'out', upd: Date.now() },
      { id: BF.uid('r'), keyword: '하나로마트', cat: '매출', flow: 'in', upd: Date.now() }
    ];
    return state;
  }

  global.BF.Data = {
    CATS: CATS, CAT_MAP: CAT_MAP, COGS: COGS, SGA: SGA, NONOP: NONOP,
    FIXED_CATS: FIXED_CATS, VAR_CATS: VAR_CATS, CAT_COLOR: CAT_COLOR,
    METHODS: METHODS, EVIDENCE: EVIDENCE, TAGS: TAGS, STATUS: STATUS,
    keywordCat: keywordCat, propose: propose, sourceLabel: sourceLabel, vendorKey: vendorKey,
    addTx: addTx, deleteTx: deleteTx, approve: approve, reject: reject, pendingList: pendingList,
    isLinkedPayment: isLinkedPayment,
    txOfPeriod: txOfPeriod, txOfMonth: txOfMonth, supply: supply, periodRange: periodRange,
    pl: pl, sgaRows: sgaRows, cashStats: cashStats, nextFixed: nextFixed, dday: dday,
    upcomingFixed: upcomingFixed, monthlyFixedTotal: monthlyFixedTotal,
    matchProposals: matchProposals, evidenceIssues: evidenceIssues,
    topVendors: topVendors, tagPL: tagPL, monthTrend: monthTrend,
    mergeStates: mergeStates, sampleData: sampleData, normText: normText
  };
})(window);
