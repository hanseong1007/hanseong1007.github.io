/* ============================================================
   카드할인 최저가 — data.js
   카드·멤버십·상품·판매처와 "실결제 최저가" 계산

   계산 규칙 (화면의 '계산 방법'과 같습니다)
     몰 할인 = 몰 쿠폰(원) + 판매가 × 몰 할인율
     카드 기준액 = 판매가 − 몰 할인
     카드 혜택 = 카드 기준액 × (카드 할인율 + 이 판매처의 카드 프로모션)
                 → 월 남은 한도 · 건당 한도로 잘림
     적립 = 판매처 적립(원·%) + 멤버십 추가 적립(%) + 카드 적립형 혜택
     실결제(청구액) = 판매가 + 배송비 − 몰 할인 − 카드 즉시/청구할인
     체감가 = 실결제 − 적립 환산
   ============================================================ */
(function (global) {
  'use strict';
  var CD = global.CD;
  var n = CD.num, won = CD.won, uid = CD.uid, esc = CD.esc;

  var ISSUERS = [
    { name: '신한카드', short: '신한', color: '#0b4da2' },
    { name: '삼성카드', short: '삼성', color: '#1428a0' },
    { name: '현대카드', short: '현대', color: '#1f1f1f' },
    { name: 'KB국민카드', short: '국민', color: '#4b5563' },
    { name: '롯데카드', short: '롯데', color: '#d3273e' },
    { name: 'NH농협카드', short: '농협', color: '#0b7a3b' },
    { name: '우리카드', short: '우리', color: '#0067ac' },
    { name: '하나카드', short: '하나', color: '#008485' },
    { name: '카카오뱅크', short: '카카오', color: '#3c1e1e' },
    { name: '토스뱅크', short: '토스', color: '#2b5cf6' },
    { name: '네이버페이', short: '네이버', color: '#03c75a' },
    { name: 'BC카드', short: 'BC', color: '#e60012' },
    { name: 'IBK기업은행', short: '기업', color: '#0a5c9e' },
    { name: '우체국', short: '우체국', color: '#e8442a' },
    { name: '기타', short: '기타', color: '#6b7684' }
  ];
  var PAY_TYPE = [
    { v: 'discount', t: '할인형 (즉시·청구 할인)' },
    { v: 'point', t: '적립형 (포인트·마일리지)' }
  ];

  function issuerInfo(name) {
    var s = String(name || '');
    for (var i = 0; i < ISSUERS.length; i++) {
      if (s === ISSUERS[i].name || s.indexOf(ISSUERS[i].short) >= 0 || s.indexOf(ISSUERS[i].name) >= 0) return ISSUERS[i];
    }
    return ISSUERS[ISSUERS.length - 1];
  }
  function issuerOf(card) { return card.issuer || issuerInfo(card.name).name; }
  function cardTitle(card) {
    if (!card) return '카드 없이';
    var i = issuerInfo(issuerOf(card));
    return (card.name && card.name.indexOf(i.short) >= 0 ? card.name : i.short + ' ' + (card.name || ''));
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  function cardOf(state, id) {
    if (!id) return null;
    var list = (state && state.cards) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function productOf(state, id) {
    var list = (state && state.products) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function offerOf(product, id) {
    var list = (product && product.offers) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* 이 쇼핑몰에 쓸 수 있는 멤버십 (이름·쇼핑몰 이름이 서로 들어 있으면 같은 곳으로 본다) */
  function membershipFor(state, store) {
    var s = norm(store);
    if (!s) return null;
    var list = (state && state.memberships) || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.active === false) continue;
      var keys = [norm(m.store), norm(m.name)];
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        if (!k) continue;
        if (k.length >= 2 && (s.indexOf(k) >= 0 || k.indexOf(s) >= 0)) return m;
      }
    }
    return null;
  }

  /* 판매처에 걸린 카드 프로모션 (예: '신한카드 5% 즉시할인') */
  function promoFor(offer, card) {
    if (!offer || !card) return { pct: 0, amt: 0, list: [] };
    var iss = issuerInfo(issuerOf(card));
    var out = { pct: 0, amt: 0, list: [] };
    (offer.cardPromos || []).forEach(function (p) {
      var key = norm(p.card);
      if (!key) return;
      var hit = key === norm(iss.short) || key === norm(iss.name) || key === norm(card.name) ||
        (key.length >= 2 && (norm(iss.name).indexOf(key) >= 0 || norm(card.name).indexOf(key) >= 0));
      if (!hit) return;
      out.pct += n(p.pct);
      out.amt += n(p.amt);
      out.list.push(p);
    });
    return out;
  }

  /* 이번 달 남은 혜택 한도 (0 이면 무제한) */
  function monthlyLeft(card) {
    if (!card) return Infinity;
    var lim = n(card.monthlyLimit);
    if (lim <= 0) return Infinity;
    return Math.max(0, lim - n(card.usedLimit));
  }

  /* 한 조합(판매처 × 카드)의 계산 결과 */
  function quote(state, offer, card) {
    var price = Math.max(0, n(offer.price));
    var shipRaw = Math.max(0, n(offer.ship));
    var mem = membershipFor(state, offer.store);

    var freeShip = !!(mem && mem.freeShipping && shipRaw > 0);
    var ship = freeShip ? 0 : shipRaw;

    var coupon = Math.max(0, n(offer.couponAmt) + Math.floor(price * n(offer.couponPct) / 100));
    coupon = Math.min(coupon, price);
    var base = Math.max(0, price - coupon);        /* 카드 할인·적립 기준액 */

    var rate = 0, promoPct = 0, promoAmt = 0;
    var cardCash = 0, cardPoint = 0, cardLimited = false, cardBlocked = '';
    if (card) {
      var promo = promoFor(offer, card);
      promoPct = promo.pct; promoAmt = promo.amt;
      rate = Math.max(0, n(card.rate)) + promoPct;
      var raw = Math.floor(base * rate / 100) + promoAmt;

      if (card.active === false) {
        cardBlocked = '이 카드는 꺼 두었어요';
      } else if (n(card.minPay) > 0 && base < n(card.minPay)) {
        cardBlocked = '최소결제 ' + won(n(card.minPay)) + ' 미달';
      } else if (n(card.prevSpendNeed) > 0 && n(card.prevSpend) < n(card.prevSpendNeed)) {
        cardBlocked = '전월실적 ' + won(n(card.prevSpendNeed)) + ' 부족';
      }

      if (!cardBlocked && raw > 0) {
        var cap = monthlyLeft(card);
        if (n(card.txnLimit) > 0) cap = Math.min(cap, n(card.txnLimit));
        if (raw > cap) { raw = cap; cardLimited = true; }
        if (n(card.monthlyLimit) > 0 && monthlyLeft(card) <= 0) { raw = 0; cardLimited = true; }
        if (card.rateType === 'point') cardPoint = Math.round(raw);
        else cardCash = Math.round(raw);
      }
    }

    var memPoints = mem ? Math.floor(base * n(mem.extraRate) / 100) : 0;
    var offerPoints = Math.max(0, n(offer.pointAmt) + Math.floor(base * n(offer.pointPct) / 100));
    var points = offerPoints + memPoints + cardPoint;
    var pv = n(state && state.settings && state.settings.pointValue) || 1;
    var pointsValue = Math.round(points * pv);

    var pay = Math.max(0, price + ship - coupon - cardCash);      /* 카드 청구액 */
    var final = Math.max(0, pay - pointsValue);                   /* 체감가 */
    var benefit = Math.max(0, price + shipRaw - final);           /* 판매가+배송비 대비 아낀 금액 */

    return {
      price: price, shipRaw: shipRaw, ship: ship, freeShip: freeShip,
      coupon: coupon, base: base,
      rate: rate, promoPct: promoPct, promoAmt: promoAmt,
      cardId: card ? card.id : '', cardName: card ? cardTitle(card) : '카드 없이',
      cardCash: cardCash, cardPoint: cardPoint, cardLimited: cardLimited, cardBlocked: cardBlocked,
      offerPoints: offerPoints, memPoints: memPoints, membership: mem ? mem.name : '',
      points: points, pointValue: pv, pointsValue: pointsValue,
      pay: pay, final: final, benefit: benefit
    };
  }

  /* 상품 하나의 전체 조합 순위 (쌀수록 앞) */
  function rankProduct(state, product) {
    var rows = [];
    var cards = (state.cards || []).slice();
    (product.offers || []).forEach(function (o) {
      rows.push(makeRow(state, product, o, null));
      cards.forEach(function (c) { rows.push(makeRow(state, product, o, c)); });
    });
    rows.sort(function (a, b) { return a.final - b.final || a.pay - b.pay || a.price - b.price; });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    return rows;
  }
  function makeRow(state, product, offer, card) {
    var q = quote(state, offer, card);
    return Object.assign(q, {
      pid: product.id, oid: offer.id, store: offer.store || '쇼핑몰',
      cardId: card ? card.id : '', link: offer.link || '', offer: offer, card: card
    });
  }
  function bestOf(state, product) {
    var rows = rankProduct(state, product);
    return rows.length ? rows[0] : null;
  }
  function worstOf(state, product) {
    var rows = rankProduct(state, product);
    return rows.length ? rows[rows.length - 1] : null;
  }
  function goalHit(product, best) {
    var t = n(product && product.target);
    return !!(t > 0 && best && best.final <= t);
  }

  /* ---------- 손대는 함수들 ---------- */
  function touch(state, list, rec) {
    rec.upd = Date.now();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === rec.id) {
        list[i] = Object.assign(list[i], rec);
        delete state.tomb[rec.id];
        CD.Store.save();
        return list[i];
      }
    }
    list.push(rec);
    delete state.tomb[rec.id];
    CD.Store.save();
    return rec;
  }
  function remove(list, id, state) {
    var out = [];
    list.forEach(function (r) { if (r.id !== id) out.push(r); else state.tomb[id] = Date.now(); });
    CD.Store.save();
    return out;
  }

  function saveCard(state, rec) {
    rec.id = rec.id || uid('card');
    rec.issuer = rec.issuer || '기타';
    rec.rate = n(rec.rate);
    rec.rateType = rec.rateType === 'point' ? 'point' : 'discount';
    ['monthlyLimit', 'usedLimit', 'txnLimit', 'minPay', 'prevSpend', 'prevSpendNeed'].forEach(function (k) { rec[k] = n(rec[k]); });
    rec.active = rec.active !== false;
    return touch(state, state.cards, rec);
  }
  function saveMembership(state, rec) {
    rec.id = rec.id || uid('mem');
    ['monthlyFee', 'extraRate', 'couponAmt'].forEach(function (k) { rec[k] = n(rec[k]); });
    rec.freeShipping = !!rec.freeShipping;
    rec.active = rec.active !== false;
    return touch(state, state.memberships, rec);
  }
  function saveProduct(state, rec) {
    rec.id = rec.id || uid('prd');
    rec.target = n(rec.target);
    if (!Array.isArray(rec.offers)) rec.offers = [];
    if (!Array.isArray(rec.history)) rec.history = [];
    return touch(state, state.products, rec);
  }
  function saveOffer(state, product, rec) {
    rec.id = rec.id || uid('off');
    ['price', 'ship', 'couponAmt', 'couponPct', 'pointAmt', 'pointPct'].forEach(function (k) { rec[k] = n(rec[k]); });
    rec.cardPromos = (rec.cardPromos || []).filter(function (p) { return p && p.card; }).map(function (p) {
      return { card: String(p.card), pct: n(p.pct), amt: n(p.amt) };
    });
    rec.upd = Date.now();
    var found = false;
    for (var i = 0; i < product.offers.length; i++) {
      if (product.offers[i].id === rec.id) { product.offers[i] = Object.assign(product.offers[i], rec); found = true; break; }
    }
    if (!found) product.offers.push(rec);
    product.upd = Date.now();
    recordPrice(product);
    CD.Store.save();
    return rec;
  }

  /* 가격 기록 — 가장 싼 조합의 체감가를 남긴다 */
  function recordPrice(product, force) {
    var best = bestOf(CD.Store.state, product);
    if (!best) return null;
    product.history = product.history || [];
    var last = product.history[product.history.length - 1];
    if (last && !force && Math.abs(n(last.price) - best.final) < 1) return last;
    var rec = { at: Date.now(), price: best.final, store: best.store, card: best.cardName, oid: best.oid };
    product.history.push(rec);
    if (product.history.length > 40) product.history = product.history.slice(-40);
    return rec;
  }

  /* 샀어요 — 절약액을 남긴다 */
  function buyProduct(state, product, row) {
    var best = row || bestOf(state, product);
    if (!best) return null;
    var worst = worstOf(state, product);
    var base = worst ? Math.max(worst.final, best.final) : best.price;
    var rec = {
      id: uid('buy'),
      pid: product.id,
      name: product.name,
      at: Date.now(),
      store: best.store,
      card: best.cardName,
      price: best.final,
      pay: best.pay,
      points: best.pointsValue,
      base: base,
      saved: Math.max(0, base - best.final)
    };
    state.purchases.push(rec);
    product.bought = { at: rec.at, price: rec.price, store: rec.store, card: rec.card };
    product.waiting = false;
    recordPrice(product, true);
    CD.Store.save();
    return rec;
  }
  function removePurchase(state, id) {
    state.purchases = remove(state.purchases, id, state);
    CD.Store.save();
  }

  /* ---------- 통계 ---------- */
  function stats(state) {
    var out = { saved: 0, count: 0, paid: 0, base: 0, rate: 0, best: null, products: 0, goals: 0, offers: 0, records: 0 };
    (state.purchases || []).forEach(function (p) {
      out.saved += n(p.saved);
      out.count += 1;
      out.paid += n(p.price);
      out.base += n(p.base);
      if (!out.best || n(p.saved) > n(out.best.saved)) out.best = p;
    });
    out.rate = out.base > 0 ? Math.round(out.saved / out.base * 1000) / 10 : 0;
    (state.products || []).forEach(function (p) {
      out.products += 1;
      out.offers += (p.offers || []).length;
      out.records += (p.history || []).length;
      if (goalHit(p, bestOf(state, p))) out.goals += 1;
    });
    return out;
  }
  function goalProducts(state) {
    var list = [];
    (state.products || []).forEach(function (p) {
      var b = bestOf(state, p);
      if (goalHit(p, b) && !p.bought) list.push({ product: p, best: b });
    });
    list.sort(function (a, b) { return (a.best.final / Math.max(1, n(a.product.target))) - (b.best.final / Math.max(1, n(b.product.target))); });
    return list;
  }
  function recentProducts(state, limit) {
    var list = (state.products || []).slice();
    list.sort(function (a, b) { return (n(b.upd) || 0) - (n(a.upd) || 0); });
    return list.slice(0, limit || 3);
  }
  function recentPurchases(state, limit) {
    var list = (state.purchases || []).slice();
    list.sort(function (a, b) { return (n(b.at) || 0) - (n(a.at) || 0); });
    return list.slice(0, limit || 5);
  }

  /* ---------- 기기 간 합치기 ---------- */
  function mergeStates(local, remote) {
    var out = CD.normalizeState(JSON.parse(JSON.stringify(local)));
    if (!remote) return out;
    remote = CD.normalizeState(remote);

    var tomb = Object.assign({}, remote.tomb || {}, out.tomb || {});
    Object.keys(tomb).forEach(function (id) {
      tomb[id] = Math.max(n(out.tomb && out.tomb[id]), n(remote.tomb && remote.tomb[id]));
    });

    function mergeList(key) {
      var map = {};
      (out[key] || []).forEach(function (r) { if (r && r.id) map[r.id] = r; });
      (remote[key] || []).forEach(function (r) {
        if (!r || !r.id) return;
        var cur = map[r.id];
        if (!cur || (n(r.upd) || 0) > (n(cur.upd) || 0)) map[r.id] = r;
      });
      out[key] = Object.keys(map).map(function (id) { return map[id]; })
        .filter(function (r) { return !tomb[r.id] || n(tomb[r.id]) < n(r.upd); });
    }
    mergeList('cards'); mergeList('memberships');

    /* 상품은 판매처·가격기록까지 안쪽에서 합친다 */
    var pmap = {};
    (out.products || []).forEach(function (p) { if (p && p.id) pmap[p.id] = p; });
    (remote.products || []).forEach(function (p) {
      if (!p || !p.id) return;
      var cur = pmap[p.id];
      if (!cur) { pmap[p.id] = p; return; }
      var newer = (n(p.upd) || 0) > (n(cur.upd) || 0) ? p : cur;
      var older = newer === p ? cur : p;
      var merged = Object.assign({}, older, newer);
      var omap = {};
      (older.offers || []).forEach(function (o) { if (o && o.id) omap[o.id] = o; });
      (newer.offers || []).forEach(function (o) {
        if (!o || !o.id) return;
        var prev = omap[o.id];
        if (!prev || (n(o.upd) || 0) >= (n(prev.upd) || 0)) omap[o.id] = o;
      });
      merged.offers = Object.keys(omap).map(function (k) { return omap[k]; });
      var hist = [].concat(older.history || [], newer.history || []);
      var seen = {};
      merged.history = hist.filter(function (h) {
        var k = n(h.at) + '|' + n(h.price);
        if (seen[k]) return false;
        seen[k] = 1;
        return true;
      }).sort(function (a, b) { return n(a.at) - n(b.at); }).slice(-40);
      pmap[p.id] = merged;
    });
    out.products = Object.keys(pmap).map(function (k) { return pmap[k]; })
      .filter(function (p) { return !tomb[p.id] || n(tomb[p.id]) < n(p.upd); });

    var buy = {};
    (out.purchases || []).concat(remote.purchases || []).forEach(function (p) { if (p && p.id) buy[p.id] = p; });
    out.purchases = Object.keys(buy).map(function (k) { return buy[k]; })
      .sort(function (a, b) { return n(a.at) - n(b.at); });

    out.tomb = tomb;
    out.updatedAt = Math.max(n(out.updatedAt), n(remote.updatedAt));
    return out;
  }

  /* ---------- 예시 자료 (지우면 그만인 체험용) ---------- */
  function sampleData() {
    var state = CD.Store.state || CD.emptyState();
    CD.Store.state = state;
    var added = { cards: 0, memberships: 0, products: 0 };
    function hasCard(issuer, name) {
      return (state.cards || []).some(function (c) { return c.issuer === issuer && c.name === name; });
    }
    function hasProduct(name) {
      return (state.products || []).some(function (p) { return p.name === name; });
    }

    if (!hasCard('신한카드', 'Deep Dream')) {
      saveCard(state, {
        issuer: '신한카드', name: 'Deep Dream', rate: 5, rateType: 'discount',
        monthlyLimit: 30000, usedLimit: 0, txnLimit: 0, minPay: 30000,
        prevSpend: 520000, prevSpendNeed: 300000, memo: '생활비 카드'
      });
      added.cards++;
    }
    if (!hasCard('삼성카드', 'taptap O')) {
      saveCard(state, {
        issuer: '삼성카드', name: 'taptap O', rate: 3, rateType: 'discount',
        monthlyLimit: 50000, usedLimit: 12000, txnLimit: 0, minPay: 0,
        prevSpend: 0, prevSpendNeed: 0, memo: '온라인 3% 할인 / 이번 달 12,000원 사용'
      });
      added.cards++;
    }
    if (!hasCard('KB국민카드', '노리2 체크')) {
      saveCard(state, {
        issuer: 'KB국민카드', name: '노리2 체크', rate: 5, rateType: 'point',
        monthlyLimit: 20000, usedLimit: 0, txnLimit: 0, minPay: 10000,
        prevSpend: 0, prevSpendNeed: 0, memo: '체크라 실적 조건 없음'
      });
      added.cards++;
    }
    if (!(state.memberships || []).some(function (m) { return m.name === '쿠팡 와우'; })) {
      saveMembership(state, { name: '쿠팡 와우', store: '쿠팡', monthlyFee: 7890, freeShipping: true, extraRate: 2, memo: '무료배송 + 2% 적립' });
      added.memberships++;
    }
    if (!(state.memberships || []).some(function (m) { return m.name === '네이버플러스 멤버십'; })) {
      saveMembership(state, { name: '네이버플러스 멤버십', store: '네이버', monthlyFee: 4900, freeShipping: false, extraRate: 4, memo: '네이버 쇼핑 4% 적립' });
      added.memberships++;
    }

    if (!hasProduct('삼성 오디세이 노트북 NT750XHA-K71A')) {
      var p1 = saveProduct(state, {
        name: '삼성 오디세이 노트북 NT750XHA-K71A', target: 890000,
        memo: '딸 대학 입학 선물 — 12월 안에', link: ''
      });
      saveOffer(state, p1, { store: '쿠팡', price: 949000, ship: 0, couponAmt: 0, couponPct: 0, pointAmt: 0, pointPct: 0, memo: '로켓배송' });
      saveOffer(state, p1, { store: '11번가', price: 929000, ship: 0, couponAmt: 30000, couponPct: 0, pointPct: 1, memo: '즉시할인 3만원' });
      saveOffer(state, p1, {
        store: '네이버 스마트스토어', price: 939000, ship: 3000, couponAmt: 0, couponPct: 5, pointPct: 0,
        cardPromos: [{ card: '신한', pct: 2, amt: 0 }], memo: '5% 쿠폰 + 신한 2% 추가'
      });
      added.products++;
    }
    if (!hasProduct('위닉스 제습기 20L DQ3E200-KWK')) {
      var p2 = saveProduct(state, {
        name: '위닉스 제습기 20L DQ3E200-KWK', target: 350000,
        memo: '장마철 전에 사기', link: ''
      });
      saveOffer(state, p2, { store: '쿠팡', price: 419000, ship: 0 });
      saveOffer(state, p2, { store: '11번가', price: 409000, ship: 0, couponAmt: 20000 });
      saveOffer(state, p2, { store: 'G마켓', price: 399000, ship: 2500, couponPct: 3 });
      added.products++;
    }

    CD.Store.saveNow();
    return added;
  }

  global.CD.Data = {
    ISSUERS: ISSUERS, PAY_TYPE: PAY_TYPE,
    issuerInfo: issuerInfo, issuerOf: issuerOf, cardTitle: cardTitle,
    cardOf: cardOf, productOf: productOf, offerOf: offerOf,
    membershipFor: membershipFor, promoFor: promoFor, monthlyLeft: monthlyLeft,
    quote: quote, rankProduct: rankProduct, bestOf: bestOf, worstOf: worstOf, goalHit: goalHit,
    saveCard: saveCard, saveMembership: saveMembership, saveProduct: saveProduct, saveOffer: saveOffer,
    recordPrice: recordPrice, buyProduct: buyProduct, removePurchase: removePurchase,
    remove: remove, stats: stats, goalProducts: goalProducts,
    recentProducts: recentProducts, recentPurchases: recentPurchases,
    mergeStates: mergeStates, sampleData: sampleData
  };
})(window);
