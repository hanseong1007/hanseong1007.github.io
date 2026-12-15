/* ============================================================
   내 주식 관리 — data.js
   · 보유 종목 계산(평가금액·평가손익·비중·오늘 손익)
   · 물타기/목표 시뮬레이션
   · 매매 기록 반영(평단·실현손익)
   · 기기 간 합치기(merge)
   ============================================================ */
(function (global) {
  'use strict';
  var M = global.MS;

  function n(v) { return Number(v) || 0; }

  /* 목표가·손절가: 퍼센트와 가격 중 있는 것을 서로 채운다 */
  function targetOf(s) {
    var byPct = s.avg > 0 && s.targetPct != null ? M.roundTick(s.avg * (1 + n(s.targetPct) / 100)) : null;
    if (s.targetPrice) return { price: n(s.targetPrice), pct: s.avg > 0 ? (n(s.targetPrice) / s.avg - 1) * 100 : null };
    if (byPct) return { price: byPct, pct: n(s.targetPct) };
    return { price: null, pct: null };
  }
  function stopOf(s) {
    var byPct = s.avg > 0 && s.stopPct != null ? M.roundTick(s.avg * (1 - Math.abs(n(s.stopPct)) / 100)) : null;
    if (s.stopPrice) return { price: n(s.stopPrice), pct: s.avg > 0 ? (n(s.stopPrice) / s.avg - 1) * 100 : null };
    if (byPct) return { price: byPct, pct: -Math.abs(n(s.stopPct)) };
    return { price: null, pct: null };
  }

  /* 지금 가격: 내가 직접 넣은 가격이 시세보다 최근이면 그 값을 쓴다 */
  function priceOf(s, q) {
    var useManual = s.priceSrc === 'manual' && s.price && (!q || !q.at || n(s.priceAt) >= n(q.at));
    if (useManual) return { price: n(s.price), live: false, manual: true };
    if (q && q.price) return { price: n(q.price), live: true, manual: false, at: n(q.at) };
    if (s.price) return { price: n(s.price), live: false, manual: s.priceSrc === 'manual' };
    return { price: n(s.avg), live: false, manual: false };
  }

  /* 종목 하나 계산. totalValue 는 비중 계산용 */
  function hold(s, totalValue, quote) {
    var q = quote || null;
    var p = priceOf(s, q);
    var price = p.price;
    var priceIsLive = p.live;
    var cost = n(s.qty) * n(s.avg);
    var value = n(s.qty) * price;
    var pl = value - cost;
    var plPct = cost > 0 ? (pl / cost) * 100 : 0;
    var tg = targetOf(s), sl = stopOf(s);
    var dayPct = q && q.changePct != null ? Number(q.changePct) : null;
    var dayChange = q && q.change != null ? Number(q.change) : null;
    var dayGain = dayChange != null ? dayChange * n(s.qty) : null;
    var badge = '';
    if (tg.price && price >= tg.price) badge = 'target';
    else if (sl.price && price <= sl.price) badge = 'stop';
    else if (sl.price && price <= sl.price * 1.03) badge = 'near';
    return {
      id: s.id, code: s.code, name: s.name, qty: n(s.qty), avg: n(s.avg),
      price: price, priceIsLive: priceIsLive, priceAt: priceIsLive && q.at ? q.at : n(s.priceAt),
      cost: cost, value: value, pl: pl, plPct: plPct,
      weight: totalValue > 0 ? (value / totalValue) * 100 : 0,
      dayPct: dayPct, dayChange: dayChange, dayGain: dayGain, badge: badge,
      target: tg, stop: sl,
      // 본전까지 필요한 상승률
      breakEvenPct: price > 0 ? ((n(s.avg) - price) / price) * 100 : null,
      reason: s.reason || ''
    };
  }

  function summary(state, quotes) {
    quotes = quotes || {};
    var totalValue = 0, totalCost = 0, dayGain = 0, dayGainKnown = false;
    var rows0 = state.stocks.filter(function (s) { return n(s.qty) > 0; });
    rows0.forEach(function (s) {
      totalValue += n(s.qty) * priceOf(s, quotes[s.code]).price;
      totalCost += n(s.qty) * n(s.avg);
    });
    var rows = rows0.map(function (s) {
      var h = hold(s, totalValue, quotes[s.code]);
      if (h.dayGain != null) { dayGain += h.dayGain; dayGainKnown = true; }
      return h;
    }).sort(function (a, b) { return b.value - a.value; });
    var pl = totalValue - totalCost;
    var winners = rows.filter(function (r) { return r.pl > 0; }).length;
    return {
      rows: rows, totalValue: totalValue, totalCost: totalCost, pl: pl,
      plPct: totalCost > 0 ? (pl / totalCost) * 100 : 0,
      dayGain: dayGainKnown ? dayGain : null,
      count: rows.length, winners: winners
    };
  }

  /* 매매 기록 요약 */
  function realized(state) {
    var sells = state.trades.filter(function (t) { return t.side === 'sell'; });
    var sum = 0, win = 0, loss = 0;
    sells.forEach(function (t) { sum += n(t.realized); if (n(t.realized) > 0) win++; else if (n(t.realized) < 0) loss++; });
    return {
      total: sum, sellCount: sells.length, winCount: win, lossCount: loss,
      winRate: sells.length ? (win / sells.length) * 100 : 0,
      count: state.trades.length
    };
  }

  /* 물타기 / 목표 시뮬레이션 */
  function simulate(s, opt) {
    opt = opt || {};
    var qty = n(s.qty), avg = n(s.avg), cur = n(opt.currentPrice || s.price || avg);
    var buyPrice = n(opt.buyPrice) || cur;
    var addQty = 0, addAmount = 0;
    if (opt.mode === 'qty') {
      addQty = Math.max(0, Math.floor(n(opt.qty)));
      addAmount = addQty * buyPrice;
    } else {
      addAmount = Math.max(0, n(opt.amount));
      addQty = buyPrice > 0 ? Math.floor(addAmount / buyPrice) : 0;
      addAmount = addQty * buyPrice;   /* 실제로 살 수 있는 금액 */
    }
    var newQty = qty + addQty;
    var newCost = qty * avg + addAmount;
    var newAvg = newQty > 0 ? newCost / newQty : 0;
    var oldCost = qty * avg;
    var newPlAtPct = newAvg > 0 ? ((cur - newAvg) / newAvg) * 100 : 0;
    var newPlAt = newQty * cur - newCost;
    var breakEvenRisePct = cur > 0 ? ((newAvg - cur) / cur) * 100 : 0;   /* 지금 가격에서 본전까지 */
    var tg = targetOf({ avg: newAvg, targetPct: s.targetPct, targetPrice: null });
    var sl = stopOf({ avg: newAvg, stopPct: s.stopPct, stopPrice: null });
    return {
      qty: qty, avg: avg, cur: cur, buyPrice: buyPrice, addQty: addQty, addAmount: addAmount,
      newQty: newQty, newAvg: newAvg, newCost: newCost, oldCost: oldCost,
      newPlAtPct: newPlAtPct, newPlAt: newPlAt,
      breakEvenRisePct: breakEvenRisePct,
      needRiseWon: Math.max(0, newAvg - cur),
      targetPrice: tg.price, stopPrice: sl.price,
      targetProfit: tg.price ? newQty * (tg.price - newAvg) : null,
      pctAtTarget: tg.price && newAvg > 0 ? ((tg.price - newAvg) / newAvg) * 100 : null,
      wholeSharesOnly: opt.mode !== 'qty'
    };
  }

  /* ---------- 고치기 ---------- */
  function touch(obj) { obj.upd = Date.now(); }

  function upsertStock(state, data) {
    var id = data.id;
    var cur = id ? state.stocks.filter(function (s) { return s.id === id; })[0] : null;
    if (cur) {
      Object.keys(data).forEach(function (k) { cur[k] = data[k]; });
      touch(cur);
      return cur;
    }
    var rec = Object.assign({ id: M.uid('s'), qty: 0, avg: 0, price: null, priceAt: 0, priceSrc: '', reason: '', memo: '' }, data);
    touch(rec);
    state.stocks.push(rec);
    return rec;
  }

  function removeStock(state, id) {
    state.stocks = state.stocks.filter(function (s) { return s.id !== id; });
    state.tomb[id] = Date.now();
  }

  function findStock(state, code, name) {
    code = String(code || '').trim();
    return state.stocks.filter(function (s) {
      if (code && s.code === code) return true;
      return !code && name && s.name === name;
    })[0] || null;
  }

  /* 거래 기록 + (원하면) 보유 종목에 반영 */
  function recordTrade(state, t, apply) {
    var rec = {
      id: M.uid('t'), date: t.date || M.todayStr(), code: String(t.code || ''), name: String(t.name || ''),
      side: t.side === 'sell' ? 'sell' : 'buy', qty: Math.max(0, Math.floor(n(t.qty))),
      price: n(t.price), fee: n(t.fee), realized: 0, memo: String(t.memo || ''), upd: Date.now()
    };
    var holding = findStock(state, rec.code, rec.name);
    if (apply) {
      if (rec.side === 'buy') {
        if (!holding) {
          holding = upsertStock(state, { code: rec.code, name: rec.name, qty: rec.qty, avg: rec.qty ? (rec.qty * rec.price + rec.fee) / rec.qty : rec.price });
        } else {
          var q0 = n(holding.qty), c0 = q0 * n(holding.avg);
          var q1 = q0 + rec.qty;
          holding.qty = q1;
          holding.avg = q1 > 0 ? (c0 + rec.qty * rec.price + rec.fee) / q1 : rec.price;
          touch(holding);
        }
      } else {
        var avg0 = holding ? n(holding.avg) : rec.price;
        rec.realized = (rec.price - avg0) * rec.qty - rec.fee;
        if (holding) {
          holding.qty = Math.max(0, n(holding.qty) - rec.qty);
          touch(holding);
        }
      }
    }
    state.trades.unshift(rec);
    state.trades.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.upd - a.upd); });
    return rec;
  }

  function removeTrade(state, id) {
    state.trades = state.trades.filter(function (t) { return t.id !== id; });
    state.tomb[id] = Date.now();
  }

  /* ---------- 합치기 (기기 간) ---------- */
  function mergeList(a, b, tomb, key) {
    var map = {};
    (a || []).concat(b || []).forEach(function (x) {
      if (!x || !x.id) return;
      if (tomb[x.id]) return;
      var old = map[x.id];
      if (!old || n(x.upd) >= n(old.upd)) map[x.id] = x;
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  /* 매매 원칙은 기기마다 기본 6개를 스스로 만들어 id 가 서로 다르다.
     id 로만 합치면 기기를 하나 더 붙일 때마다 같은 원칙이 6개씩 늘어나므로,
     글자까지 같은 원칙은 가장 최근 것 하나만 남긴다. */
  function mergePrinciples(a, b, tomb) {
    var list = mergeList(a, b, tomb);
    var byText = {}, out = [];
    list.forEach(function (p) {
      var k = String(p.text || '').trim();
      if (!k) { out.push(p); return; }
      var old = byText[k];
      if (!old) { byText[k] = p; out.push(p); return; }
      if (n(p.upd) >= n(old.upd)) {
        out[out.indexOf(old)] = p;
        byText[k] = p;
      }
    });
    return out;
  }

  function mergeStates(local, remote) {
    if (!remote) return local;
    var tomb = Object.assign({}, local.tomb || {}, remote.tomb || {});
    var out = M.normalizeState({
      v: 1,
      stocks: mergeList(local.stocks, remote.stocks, tomb),
      watch: mergeList(local.watch, remote.watch, tomb),
      trades: mergeList(local.trades, remote.trades, tomb),
      principles: mergePrinciples(local.principles, remote.principles, tomb),
      reviews: mergeList(local.reviews, remote.reviews, tomb),
      settings: local.settings,
      tomb: tomb,
      updatedAt: Math.max(n(local.updatedAt), n(remote.updatedAt))
    });
    return out;
  }

  global.MS.Data = {
    hold: hold, summary: summary, simulate: simulate, realized: realized, priceOf: priceOf,
    targetOf: targetOf, stopOf: stopOf, upsertStock: upsertStock, removeStock: removeStock,
    findStock: findStock, recordTrade: recordTrade, removeTrade: removeTrade,
    mergeStates: mergeStates, touch: touch
  };
})(window);
