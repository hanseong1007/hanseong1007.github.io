/* ============================================================
   내 주식 관리 — ui.js
   화면 그리기 + 종목/거래/원칙/복기 입력 창 + A4 인쇄
   ============================================================ */
(function (global) {
  'use strict';
  var M = global.MS, D = M.Data, Q = M.Quotes, S = M.Sync;
  var esc = M.esc, fmt = M.fmt, won = M.won, pct = M.pct;

  var quotes = {};          /* code → 실시간 시세 */
  var quoteAt = 0;
  var calcSel = null;       /* 계산기에서 고른 종목 id */
  var calcMode = 'amount';
  var lastSim = {};         /* 종목 id → 마지막 계산 결과 */
  var newsMap = {};         /* name → [{title,...}] */
  var briefAt = 0;
  var briefBusy = false;

  function st() { return M.Store.state; }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function cls(v) { return Number(v) > 0 ? 'up' : Number(v) < 0 ? 'down' : 'flat'; }
  function signWon(v) { v = Number(v) || 0; return (v > 0 ? '+' : '') + won(v); }
  function arrow(v) { v = Number(v) || 0; return v > 0 ? '▲' : v < 0 ? '▼' : '–'; }
  function timeLabel(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return d.getMonth() + 1 + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, isErr ? 3600 : 2200);
  }

  /* ═══════════ 창(모달) ═══════════ */
  function modal(opt) {
    var root = $('#modalRoot');
    var back = document.createElement('div');
    back.className = 'backdrop';
    back.innerHTML =
      '<div class="sheet" role="dialog" aria-modal="true">' +
      '<h2>' + esc(opt.title || '') + '</h2>' +
      (opt.sub ? '<p class="sub">' + esc(opt.sub) + '</p>' : '') +
      '<form class="mform" autocomplete="off">' + (opt.body || '') + '</form>' +
      '<div class="sheet-actions">' +
      (opt.noCancel ? '' : '<button type="button" class="btn" data-mo="cancel">' + esc(opt.cancelText || '닫기') + '</button>') +
      '<button type="button" class="btn primary" data-mo="ok">' + esc(opt.okText || '저장') + '</button>' +
      '</div></div>';
    root.appendChild(back);
    var sheet = $('.sheet', back), form = $('.mform', back);
    function close() { back.remove(); }
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    $('[data-mo="cancel"]', back) && $('[data-mo="cancel"]', back).addEventListener('click', close);
    var okBtn = $('[data-mo="ok"]', back);
    if (opt.hideOk) okBtn.hidden = true;
    okBtn.addEventListener('click', async function () {
      okBtn.disabled = true;
      try {
        var r = await opt.onOk(form, close);
        if (r !== false) close();
      } catch (e) {
        toast(e.message || '저장하지 못했습니다', true);
      } finally { okBtn.disabled = false; }
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); okBtn.click(); });
    if (opt.onOpen) { try { opt.onOpen(form, close); } catch (e) {} }
    return { el: back, close: close, form: form };
  }

  function val(form, name) {
    var el = form.querySelector('[name="' + name + '"]');
    return el ? String(el.value || '').trim() : '';
  }
  function numv(form, name) {
    var el = form.querySelector('[name="' + name + '"]');
    if (!el) return null;
    var raw = String(el.value || '').replace(/[^0-9.\-]/g, '');
    if (!raw) return null;
    var n = Number(raw);
    return isNaN(n) ? null : n;
  }

  /* ═══════════ 홈 ═══════════ */
  function renderHome() {
    var s = st();
    var sum = D.summary(s, quotes);
    $('#hValue').innerHTML = fmt(sum.totalValue) + '<small>원</small>';
    $('#hCost').textContent = won(sum.totalCost);
    var plEl = $('#hPl');
    plEl.textContent = signWon(sum.pl);
    plEl.className = cls(sum.pl);
    var plPill = $('#hPlPct');
    plPill.textContent = (sum.pl > 0 ? '+' : '') + pct(sum.plPct, 2);
    plPill.className = 'pill ' + cls(sum.pl);

    var dayEl = $('#hDay');
    if (sum.dayGain == null) { dayEl.textContent = '-'; dayEl.className = 'v flat'; }
    else {
      var base = sum.totalValue - sum.dayGain;
      dayEl.textContent = signWon(sum.dayGain) + (base > 0 ? ' (' + (sum.dayGain > 0 ? '+' : '') + pct((sum.dayGain / base) * 100, 2) + ')' : '');
      dayEl.className = 'v ' + cls(sum.dayGain);
    }
    $('#hCount').textContent = sum.winners + ' / ' + sum.count + '종목';

    var latest = 0;
    sum.rows.forEach(function (r) { if (r.priceAt > latest) latest = r.priceAt; });
    $('#hAsOf').textContent = latest ? timeLabel(latest) + ' 시세' : (sum.count ? '현재가 직접 입력' : '');

    renderIdx();
    renderHolds(sum);
    renderWatch();
  }

  function renderIdx() {
    var wrap = $('#idxStrip');
    var list = Q.indices().list || [];
    if (!list.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = list.map(function (x) {
      return '<div class="idx"><div class="nm">' + esc(x.name) + '</div>' +
        '<div class="vl">' + esc(x.value) + '</div>' +
        '<div class="df ' + cls(x.changePct) + '">' + arrow(x.changePct) + ' ' + esc(x.changePct == null ? '' : Math.abs(x.changePct).toFixed(2) + '%') + '</div></div>';
    }).join('');
  }

  function renderHolds(sum) {
    var wrap = $('#holdList');
    var s = st();
    if (!sum.rows.length) {
      wrap.innerHTML = '<div class="empty"><span class="big">📈</span>아직 넣은 종목이 없어요.<br>가진 종목을 넣으면 지금 얼마인지, 얼마 벌고 있는지 바로 보여 드려요.<br><br>' +
        '<button class="btn primary" data-act="addStock">＋ 첫 종목 넣기</button></div>';
      return;
    }
    wrap.innerHTML = sum.rows.map(function (r) {
      var badge = r.badge === 'target' ? '<span class="badge target">🎯 목표 도달</span>'
        : r.badge === 'stop' ? '<span class="badge stop">⚠️ 손절선 이탈</span>'
          : r.badge === 'near' ? '<span class="badge near">손절 임박</span>' : '';
      var day = r.dayPct == null ? '' : '<span class="day ' + cls(r.dayPct) + '">' + arrow(r.dayPct) + ' ' + fmt(Math.abs(r.dayChange || 0)) + ' (' + pct(Math.abs(r.dayPct), 2) + ')</span>';
      var tg = r.target.price ? '목표 ' + (r.target.pct > 0 ? '+' : '') + pct(r.target.pct, 1) + ' · ' + fmt(r.target.price) + '원' : '목표 없음';
      var sl = r.stop.price ? '손절 ' + pct(r.stop.pct, 1) + ' · ' + fmt(r.stop.price) + '원' : '손절 없음';
      return '<div class="hold' + (r.badge === 'target' ? ' hit-target' : r.badge === 'stop' ? ' hit-stop' : '') + '">' +
        '<div class="h-top"><b>' + esc(r.name) + '</b><span class="code">' + esc(r.code || '') + '</span>' + badge + '</div>' +
        '<div class="h-mid"><span class="now">' + fmt(r.price) + '</span>' + day +
        '<span class="src">' + (r.priceIsLive ? '실시간' : '내 입력') + '</span></div>' +
        '<div class="h-grid">' +
        '<div><div class="k">보유</div><div class="v">' + fmt(r.qty) + '주</div></div>' +
        '<div><div class="k">평단</div><div class="v">' + fmt(r.avg) + '</div></div>' +
        '<div><div class="k">평가금액</div><div class="v">' + fmt(r.value) + '</div></div>' +
        '<div><div class="k">평가손익</div><div class="v ' + cls(r.pl) + '">' + signWon(r.pl) + '</div></div>' +
        '<div><div class="k">수익률</div><div class="v ' + cls(r.pl) + '">' + (r.plPct > 0 ? '+' : '') + pct(r.plPct, 2) + '</div></div>' +
        '<div><div class="k">비중</div><div class="v">' + pct(r.weight, 1) + '</div></div>' +
        '</div>' +
        '<div class="weight"><i style="width:' + Math.min(100, Math.max(1, r.weight)).toFixed(1) + '%"></i></div>' +
        '<div class="h-tags"><span>' + esc(tg) + '</span><span>' + esc(sl) + '</span></div>' +
        (r.reason ? '<div class="h-reason">💬 ' + esc(r.reason) + '</div>' : '') +
        '<div class="h-actions no-print">' +
        '<button class="btn sm" data-act="calc" data-id="' + r.id + '">🧮 물타기</button>' +
        '<button class="btn sm" data-act="price" data-id="' + r.id + '">현재가</button>' +
        '<button class="btn sm" data-act="edit" data-id="' + r.id + '">수정</button>' +
        '</div></div>';
    }).join('');
  }

  function renderWatch() {
    var s = st();
    var card = $('#watchCard'), wrap = $('#watchList');
    if (!s.watch.length) { card.hidden = true; return; }
    card.hidden = false;
    wrap.innerHTML = s.watch.map(function (w) {
      var q = quotes[w.code] || null;
      var price = q && q.price ? q.price : w.price;
      var chg = q && q.changePct != null ? q.changePct : null;
      return '<div class="wrow"><div><div class="nm">' + esc(w.name) + '</div><div class="cd">' + esc(w.code || '') + '</div></div>' +
        '<div class="pr"><b>' + (price ? fmt(price) : '-') + '</b>' +
        '<span class="' + cls(chg) + '">' + (chg == null ? '' : arrow(chg) + ' ' + pct(Math.abs(chg), 2)) + '</span></div>' +
        '<button class="no-print" data-act="delWatch" data-id="' + w.id + '" aria-label="지우기">✕</button></div>';
    }).join('');
  }

  /* ═══════════ 계산기 ═══════════ */
  function renderCalc() {
    var s = st();
    var holds = s.stocks.filter(function (x) { return Number(x.qty) > 0; });
    var picks = $('#calcPicks');
    if (!holds.length) {
      picks.innerHTML = '';
      $('#calcOut').innerHTML = '<div class="empty"><span class="big">🧮</span>종목을 먼저 넣으면<br>물타기 계산을 해 드려요.</div>';
      return;
    }
    if (!calcSel || !holds.some(function (h) { return h.id === calcSel; })) calcSel = holds[0].id;
    picks.innerHTML = holds.map(function (h) {
      return '<button class="chip' + (h.id === calcSel ? ' on' : '') + '" data-act="calcPick" data-id="' + h.id + '">' + esc(h.name) + '</button>';
    }).join('');

    var cur = s.stocks.filter(function (x) { return x.id === calcSel; })[0];
    var h = D.hold(cur, 0, quotes[cur.code]);
    var priceInput = $('#calcPrice');
    if (!priceInput.value) priceInput.placeholder = '비우면 지금 가격(' + fmt(h.price) + '원)';

    var opt = {
      mode: calcMode,
      amount: M.num($('#calcAmount').value),
      qty: M.num($('#calcQty').value),
      buyPrice: M.num($('#calcPrice').value) || 0,
      currentPrice: h.price
    };
    var r = D.simulate(cur, opt);
    lastSim[cur.id] = r;

    var buyPrice = opt.buyPrice || h.price;
    var out = '';
    if (r.addQty <= 0) {
      out = '<div class="card"><div class="card-head"><h2>' + esc(cur.name) + ' 계산</h2></div>' +
        '<div class="kv"><span class="k">지금</span><span class="v">' + fmt(r.qty) + '주 · 평단 ' + fmt(r.avg) + '원 · 현재가 ' + fmt(r.cur) + '원</span></div>' +
        '<div class="kv"><span class="k">현재 손익</span><span class="v ' + cls(r.cur - r.avg) + '">' + (r.avg > 0 ? ((r.cur / r.avg - 1) * 100 > 0 ? '+' : '') + pct((r.cur / r.avg - 1) * 100, 2) : '-') + '</span></div>' +
        '<div class="tiny" style="margin-top:8px">위에 <b>얼마를 더 살지</b> 넣으면 새 평단과 본전까지 얼마나 올라야 하는지 바로 알려 드려요.</div></div>';
      $('#calcOut').innerHTML = out;
      return;
    }

    out = '<div class="result-hero">' +
      '<div class="lbl">추가 매수 후 새 평단</div>' +
      '<div class="big">' + fmt(r.newAvg) + '원</div>' +
      '<div class="chg ' + (r.newAvg < r.avg ? 'down' : r.newAvg > r.avg ? 'up' : '') + '">' +
      (r.newAvg === r.avg ? '평단 그대로' : (r.newAvg < r.avg ? '평단 ' + fmt(r.avg - r.newAvg) + '원 내려감' : '평단 ' + fmt(r.newAvg - r.avg) + '원 올라감')) +
      ' <span style="opacity:.75">(' + fmt(r.avg) + ' → ' + fmt(r.newAvg) + ')</span></div>' +
      '<div class="res-grid">' +
      '<div><div class="k">사는 수량</div><div class="v">' + fmt(r.addQty) + '주 · ' + fmt(r.addAmount) + '원</div></div>' +
      '<div><div class="k">보유 수량</div><div class="v">' + fmt(r.qty) + ' → ' + fmt(r.newQty) + '주</div></div>' +
      '<div><div class="k">총 투자금</div><div class="v">' + fmt(r.newCost) + '원</div></div>' +
      '<div><div class="k">현재가 ' + fmt(r.cur) + ' 기준 손익</div><div class="v">' + signWon(r.newPlAt) + ' (' + (r.newPlAtPct > 0 ? '+' : '') + pct(r.newPlAtPct, 2) + ')</div></div>' +
      '</div></div>';

    out += '<div class="card"><div class="card-head"><h2>본전·목표·손절</h2></div>' +
      '<div class="kv"><span class="k">본전 가격(=새 평단)</span><span class="v">' + fmt(r.newAvg) + '원</span></div>' +
      '<div class="kv"><span class="k">지금 가격에서 본전까지</span><span class="v ' + (r.breakEvenRisePct > 0 ? 'up' : 'flat') + '">' +
      (r.breakEvenRisePct > 0.05 ? '+' + pct(r.breakEvenRisePct, 2) + ' (' + fmt(r.needRiseWon) + '원 더 올라야)' : '이미 본전 위') + '</span></div>' +
      (r.targetPrice ? '<div class="kv"><span class="k">목표가 도달 시</span><span class="v up">' + fmt(r.targetPrice) + '원 · +' + fmt(r.targetProfit) + '원</span></div>' : '') +
      (r.stopPrice ? '<div class="kv"><span class="k">손절가</span><span class="v down">' + fmt(r.stopPrice) + '원</span></div>' : '') +
      '<div class="tiny" style="margin-top:8px">수수료·세금은 넣지 않은 계산이에요. 살 때 가격을 비우면 지금 가격(' + fmt(buyPrice) + '원)으로 계산합니다.</div>' +
      '<div class="row no-print" style="margin:12px 0 0"><button class="btn mint wide" data-act="calcTrade" data-id="' + cur.id + '">이대로 매수 기록하기</button></div>' +
      '</div>';
    $('#calcOut').innerHTML = out;
  }

  /* ═══════════ 이슈 브리핑 ═══════════ */
  function renderBrief() {
    var s = st();
    var list = Q.indices().list || [];
    $('#briefIdx').innerHTML = list.length ? list.map(function (x) {
      return '<div class="idx-card"><div class="nm">' + esc(x.name) + '</div>' +
        '<div class="vl ' + cls(x.changePct) + '">' + esc(x.value) + '</div>' +
        '<div class="df ' + cls(x.changePct) + '">' + arrow(x.changePct) + ' ' + esc(x.changePct == null ? '' : Math.abs(x.changePct).toFixed(2) + '%') + '</div></div>';
    }).join('') : '<div class="idx-card"><div class="nm">지수</div><div class="vl flat">-</div><div class="tiny">아래 버튼을 눌러 주세요</div></div>';

    var names = s.stocks.filter(function (x) { return Number(x.qty) > 0; })
      .concat(s.watch)
      .map(function (x) { return x.name; })
      .filter(function (v, i, a) { return v && a.indexOf(v) === i; });

    if (!names.length) {
      $('#briefList').innerHTML = '<div class="empty"><span class="big">📰</span>종목을 넣으면<br>그 종목의 오늘 뉴스와 좋은/나쁜 이슈를 모아 드려요.</div>';
      return;
    }
    var sum = D.summary(s, quotes);
    var html = '<div class="card"><div class="card-head"><h2>오늘 내 종목</h2><span class="tiny">' + (briefAt ? timeLabel(briefAt) + ' 기준' : '') + '</span></div>';
    html += sum.rows.map(function (r) {
      return '<div class="brief-row"><span class="nm">' + esc(r.name) + '</span>' +
        '<span class="tiny">' + fmt(r.price) + '원</span>' +
        '<span class="df ' + cls(r.pl) + '">' + (r.dayPct == null ? pct(r.plPct, 2) : (r.dayPct > 0 ? '+' : '') + pct(r.dayPct, 2)) + '</span></div>';
    }).join('') || '<div class="tiny">보유 종목이 없습니다.</div>';
    html += '</div>';

    html += names.map(function (name) {
      var items = newsMap[name] || [];
      var body;
      if (!items.length) body = '<div class="tiny" style="padding:8px 0">아직 불러온 뉴스가 없어요. 위의 <b>오늘 이슈 불러오기</b>를 눌러 주세요.</div>';
      else body = items.map(function (it) {
        var tone = it.tone === 'good' ? '<span class="tone good">호재</span>' : it.tone === 'bad' ? '<span class="tone bad">악재</span>' : '<span class="tone neutral">중립</span>';
        return '<a class="news-item" href="' + esc(it.link) + '" target="_blank" rel="noopener">' +
          '<div class="ti">' + esc(it.title) + '</div>' +
          '<div class="mt">' + tone + '<span>' + esc(it.source || '') + '</span><span>' + esc(it.timeLabel || '') + '</span></div></a>';
      }).join('');
      var good = items.filter(function (i) { return i.tone === 'good'; }).length;
      var bad = items.filter(function (i) { return i.tone === 'bad'; }).length;
      var summary = items.length ? ('호재 ' + good + ' · 악재 ' + bad + ' · 중립 ' + (items.length - good - bad)) : '';
      return '<div class="card"><div class="card-head"><h2>' + esc(name) + '</h2><span class="tiny">' + summary + '</span></div>' + body + '</div>';
    }).join('');
    $('#briefList').innerHTML = html;
    $('#briefAt').textContent = briefAt ? timeLabel(briefAt) + ' 불러옴' : '';
  }

  async function loadBrief(silent) {
    if (briefBusy) return;
    var s = st();
    var names = s.stocks.filter(function (x) { return Number(x.qty) > 0; })
      .concat(s.watch).map(function (x) { return x.name; })
      .filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    if (!names.length) { if (!silent) toast('종목을 먼저 넣어 주세요'); return; }
    var entries = names.map(function (nm) {
      var f = s.stocks.concat(s.watch).filter(function (x) { return x.name === nm; })[0];
      return { name: nm, code: f ? f.code : '' };
    });
    briefBusy = true;
    var btn = $('#btnBrief');
    if (btn) { btn.disabled = true; btn.textContent = '불러오는 중…'; }
    try {
      var codes = entries.map(function (e) { return e.code; }).filter(Boolean);
      var qJob = Q.fetchQuotes(codes).then(function (r) {
        Object.keys(r.quotes).forEach(function (c) { quotes[c] = r.quotes[c]; });
        quoteAt = Date.now();
      }).catch(function () {});
      var iJob = Q.indices().list.length ? Promise.resolve() : Q.fetchIndices().catch(function () {});
      var nJob = Q.newsFor(entries, 3);
      await Promise.all([qJob, iJob]);
      newsMap = await nJob;
      briefAt = Date.now();
      renderBrief(); renderHome();
      if (!silent) toast('오늘 이슈를 불러왔어요');
    } catch (e) {
      if (!silent) toast(e.message || '뉴스를 불러오지 못했습니다', true);
    } finally {
      briefBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = '📰 오늘 이슈 불러오기'; }
    }
  }

  /* ═══════════ 복기 ═══════════ */
  function renderJournal() {
    var s = st();
    var r = D.realized(s);
    $('#realStats').innerHTML =
      '<div class="stat"><div class="k">총 실현손익</div><div class="v ' + cls(r.total) + '">' + signWon(r.total) + '</div></div>' +
      '<div class="stat"><div class="k">매매 횟수</div><div class="v">' + r.count + '번</div></div>' +
      '<div class="stat"><div class="k">이긴 매매 / 진 매매</div><div class="v">' + r.winCount + ' / ' + r.lossCount + '</div></div>' +
      '<div class="stat"><div class="k">승률</div><div class="v">' + (r.sellCount ? pct(r.winRate, 0) : '-') + '</div></div>';

    $('#tradeCount').textContent = s.trades.length ? s.trades.length + '건' : '';
    $('#tradeList').innerHTML = s.trades.length ? s.trades.slice(0, 60).map(function (t) {
      return '<div class="trade">' +
        '<span class="side ' + (t.side === 'sell' ? 'sell' : 'buy') + '">' + (t.side === 'sell' ? '매도' : '매수') + '</span>' +
        '<div class="mid"><div class="nm">' + esc(t.name || t.code) + '</div>' +
        '<div class="sub">' + esc(M.dayLabel(t.date)) + ' · ' + fmt(t.qty) + '주 × ' + fmt(t.price) + '원' + (t.memo ? ' · ' + esc(t.memo) : '') + '</div></div>' +
        '<div class="pl ' + (t.side === 'sell' ? cls(t.realized) : 'flat') + '">' + (t.side === 'sell' ? signWon(t.realized) : fmt(t.qty * t.price)) + '</div>' +
        '<button class="del no-print" data-act="delTrade" data-id="' + t.id + '" aria-label="지우기">✕</button></div>';
    }).join('') : '<div class="tiny" style="padding:6px 0">아직 기록이 없어요. 사고팔 때마다 적어 두면 내가 어떤 매매를 잘하는지 보여요.</div>';

    var checked = (s.settings.checkDate === M.todayStr() && Array.isArray(s.settings.checked)) ? s.settings.checked : [];
    $('#prinList').innerHTML = s.principles.length ? s.principles.map(function (p, i) {
      var on = checked.indexOf(i) >= 0;
      return '<div class="prin' + (on ? ' checked' : '') + '"><input type="checkbox" class="no-print" data-act="prinCheck"' + (on ? ' checked' : '') + '><span>' + esc(p.text) + '</span>' +
        '<button class="del no-print" data-act="delPrin" data-id="' + p.id + '" aria-label="지우기">✕</button></div>';
    }).join('') : '<div class="tiny">원칙을 하나 넣어 보세요.</div>';

    $('#reviewList').innerHTML = s.reviews.length ? s.reviews.slice(0, 40).map(function (v) {
      return '<div class="review"><div class="hd"><b>' + esc(v.title || v.name || '복기') + '</b>' +
        (v.name ? '<span class="dt">' + esc(v.name) + '</span>' : '') +
        '<span class="dt">' + esc(M.dayLabel(v.date)) + '</span>' +
        '<button class="del no-print" data-act="delReview" data-id="' + v.id + '" aria-label="지우기">✕</button></div>' +
        (v.good ? '<p><label>좋았던</label> ' + esc(v.good) + '</p>' : '') +
        (v.bad ? '<p><label>아쉬운</label> ' + esc(v.bad) + '</p>' : '') +
        (v.lesson ? '<p><label>배운 것</label> ' + esc(v.lesson) + '</p>' : '') + '</div>';
    }).join('') : '<div class="tiny" style="padding:6px 0">손실이 났을 때·크게 번 날에 짧게 적어 두면 다음 매매가 달라져요.</div>';
  }

  /* ═══════════ 설정 ═══════════ */
  function renderSet() {
    var s = st(), inf = S.info();
    var on = S.isOn();
    var html = '';
    html += '<div class="card"><div class="card-head"><h2>시세</h2></div>' +
      '<div class="set-row"><div class="mid"><b>앱 열 때 시세 자동 받기</b><p>네이버 금융 공개 자료를 무료로 받아 옵니다</p></div>' +
      '<label class="switch"><input type="checkbox" id="swAuto"' + (s.settings.autoQuote ? ' checked' : '') + '><i></i></label></div>' +
      '<div class="set-row"><div class="mid"><b>지금 새로고침</b><p>' + (quoteAt ? timeLabel(quoteAt) + ' 받음' : '아직 받지 않았습니다') + '</p></div>' +
      '<button class="btn sm" data-act="refresh">새로고침</button></div></div>';

    html += '<div class="card"><div class="card-head"><h2>구글 시트 동기화</h2><span class="tiny">' + (on ? '연결됨' : '안 되어 있음') + '</span></div>' +
      '<div class="tiny" style="margin-bottom:10px">폰과 PC 가 같은 종목·기록을 보게 됩니다. 시트에는 <b>암호문만</b> 올라가고 암호는 기기 밖으로 나가지 않아요.</div>' +
      '<label class="field"><span>Apps Script 웹앱 주소(/exec)</span>' +
      '<input id="syncUrl" value="' + esc(inf.url || '') + '" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>' +
      '<label class="field"><span>동기화 암호 (6자 이상)</span>' +
      '<input id="syncPw" type="password" placeholder="' + (on ? '바꿀 때만 새로 입력' : '예) 주식1234') + '" autocomplete="off"></label>' +
      '<div class="row no-print"><button class="btn sm" data-act="genPw">암호 만들어 주기</button>' +
      '<button class="btn sm" data-act="syncHelp">시트·코드 준비 방법</button></div>' +
      '<div class="row"><button class="btn primary wide" data-act="syncConnect">' + (on ? '암호·주소 다시 연결' : '연결하기') + '</button>' +
      (on ? '<button class="btn" data-act="syncNow">지금 동기화</button>' : '') + '</div>' +
      (on ? '<div class="row"><button class="btn sm danger" data-act="syncOff">동기화 끊기</button>' +
        '<span class="tiny">마지막 저장 ' + (inf.at ? timeLabel(inf.at) : '-') + ' · rev ' + (inf.rev || 0) + '</span></div>' : '') +
      '</div>';

    html += '<div class="card"><div class="card-head"><h2>인쇄·백업</h2></div>' +
      '<div class="set-row"><div class="mid"><b>내 포트폴리오 A4 인쇄</b><p>보유 종목·손익·목표가 정리</p></div><button class="btn sm" data-act="printHome">인쇄</button></div>' +
      '<div class="set-row"><div class="mid"><b>복기 요약 A4 인쇄</b><p>실현손익·매매일지·복기 노트</p></div><button class="btn sm" data-act="printJournal">인쇄</button></div>' +
      '<div class="set-row"><div class="mid"><b>자료 내려받기(JSON)</b><p>기기 백업용</p></div><button class="btn sm" data-act="export">내려받기</button></div>' +
      '<div class="set-row"><div class="mid"><b>자료 올리기(복원)</b><p>내려받은 파일로 되돌리기</p></div>' +
      '<label class="btn sm" for="importFile">파일 고르기</label><input type="file" id="importFile" accept="application/json,.json" hidden></div>' +
      '<div class="set-row"><div class="mid"><b>앱 자료 모두 지우기</b><p>이 기기의 종목·기록을 지웁니다</p></div><button class="btn sm danger" data-act="wipe">지우기</button></div>' +
      '</div>';

    html += '<p class="tiny foot">내 주식 관리 · 개인용 · 자료는 이 기기에만 암호(AES-256-GCM)로 저장됩니다.<br>' +
      '시세·뉴스는 네이버 금융·구글 뉴스 공개 자료를 무료로 받아 오며, 실제 주문·체결 정보가 아닙니다. 투자 판단은 본인 몫이에요.</p>';
    $('#setBody').innerHTML = html;
  }

  function bindSet() {
    var sw = $('#swAuto');
    if (sw) sw.addEventListener('change', function () {
      st().settings.autoQuote = sw.checked; M.Store.save(); toast(sw.checked ? '앱을 열 때 시세를 받아 옵니다' : '시세 자동 받기를 껐어요');
    });
    var imp = $('#importFile');
    if (imp) imp.addEventListener('change', async function () {
      var f = imp.files && imp.files[0];
      if (!f) return;
      try {
        var text = await f.text();
        var j = JSON.parse(text);
        var next = M.normalizeState(j.data || j);
        if (!next.stocks.length && !next.trades.length) throw new Error('복원할 자료가 없는 파일입니다');
        M.Store.state.stocks = next.stocks;
        M.Store.state.watch = next.watch;
        M.Store.state.trades = next.trades;
        M.Store.state.principles = next.principles;
        M.Store.state.reviews = next.reviews;
        await M.Store.saveNow();
        renderAll(); toast('자료를 되돌렸어요');
      } catch (e) { toast(e.message || '파일을 읽지 못했습니다', true); }
      imp.value = '';
    });
  }

  /* ═══════════ 입력 창 ═══════════ */
  function stockForm(existing) {
    var s = existing || {};
    var body =
      '<label class="field"><span>종목명</span><input name="name" value="' + esc(s.name || '') + '" placeholder="예) 삼성전자"></label>' +
      '<div class="two">' +
      '<label class="field"><span>종목코드 (6자리)</span><input name="code" value="' + esc(s.code || '') + '" inputmode="numeric" placeholder="예) 005930"></label>' +
      '<div class="field"><span>&nbsp;</span><button type="button" class="btn sm" id="btnFind" style="width:100%;padding:12px 8px">🔍 이름으로 찾기</button></div>' +
      '</div>' +
      '<div id="findBox"></div>' +
      '<div class="two">' +
      '<label class="field"><span>보유 수량(주)</span><input name="qty" value="' + (s.qty != null ? fmt(s.qty) : '') + '" inputmode="numeric" placeholder="예) 10"></label>' +
      '<label class="field"><span>평균 매수가(원)</span><input name="avg" value="' + (s.avg ? fmt(s.avg) : '') + '" inputmode="numeric" placeholder="예) 72000"></label>' +
      '</div>' +
      '<div class="two">' +
      '<label class="field"><span>목표 수익률(%)</span><input name="targetPct" value="' + (s.targetPct != null ? s.targetPct : '') + '" inputmode="decimal" placeholder="예) 15"></label>' +
      '<label class="field"><span>목표가(원)</span><input name="targetPrice" value="' + (s.targetPrice ? fmt(s.targetPrice) : '') + '" inputmode="numeric" placeholder="비워도 됨"></label>' +
      '</div>' +
      '<div class="two">' +
      '<label class="field"><span>손절 기준(%)</span><input name="stopPct" value="' + (s.stopPct != null ? Math.abs(s.stopPct) : '') + '" inputmode="decimal" placeholder="예) 8"></label>' +
      '<label class="field"><span>손절가(원)</span><input name="stopPrice" value="' + (s.stopPrice ? fmt(s.stopPrice) : '') + '" inputmode="numeric" placeholder="비워도 됨"></label>' +
      '</div>' +
      '<div class="tiny" style="margin:-2px 0 10px">목표·손절은 <b>%와 가격 중 하나만</b> 넣어도 됩니다. 나머지는 평단에서 자동으로 계산돼요.</div>' +
      '<label class="field"><span>매수 이유 메모</span><textarea name="reason" placeholder="왜 샀는지 한 줄 (예: 배당 + 신제품 기대)">' + esc(s.reason || '') + '</textarea></label>' +
      '<label class="field"><span>지금 가격(원) — 비우면 시세로 채웁니다</span><input name="price" value="' + (s.price ? fmt(s.price) : '') + '" inputmode="numeric" placeholder="예) 172000"></label>';

    var m = modal({
      title: existing ? '종목 수정' : '종목 추가',
      sub: existing ? '값을 고치고 저장하면 바로 반영됩니다' : '가진 종목을 넣어 주세요. 모르는 칸은 비워 두어도 됩니다',
      body: body,
      okText: existing ? '저장' : '넣기',
      onOpen: function (form) {
        var find = $('#btnFind', form);
        find.addEventListener('click', async function () {
          var q = val(form, 'name') || val(form, 'code');
          if (!q) { toast('종목명을 먼저 적어 주세요'); return; }
          var box = $('#findBox', form);
          box.innerHTML = '<div class="tiny" style="padding:8px 0">찾는 중…</div>';
          try {
            var found = await Q.search(q);
            if (!found.length) { box.innerHTML = '<div class="tiny" style="padding:8px 0">못 찾았어요. 종목코드를 직접 넣어 주세요.</div>'; return; }
            box.innerHTML = '<div class="picklist">' + found.slice(0, 12).map(function (f) {
              return '<button type="button" data-code="' + esc(f.code) + '" data-name="' + esc(f.name) + '">' +
                '<span class="nm">' + esc(f.name) + '</span><span class="cd">' + esc(f.code) + '</span>' +
                '<span class="pr ' + cls(f.pct) + '">' + (f.price ? fmt(f.price) : '') + ' ' + (f.pct == null ? '' : pct(f.pct, 2)) + '</span></button>';
            }).join('') + '</div>';
            $$('.picklist button', box).forEach(function (b) {
              b.addEventListener('click', function () {
                form.querySelector('[name="code"]').value = b.dataset.code;
                form.querySelector('[name="name"]').value = b.dataset.name;
                if (b.querySelector('.pr') && !val(form, 'price')) {
                  var p = M.num(b.querySelector('.pr').textContent);
                  if (p) form.querySelector('[name="price"]').value = fmt(p);
                }
                box.innerHTML = '';
                toast(b.dataset.name + ' 선택됨');
              });
            });
          } catch (e) { box.innerHTML = '<div class="tiny" style="padding:8px 0">시세 서버에 연결하지 못했어요. 코드를 직접 넣어 주세요.</div>'; }
        });
      },
      onOk: async function (form) {
        var name = val(form, 'name'), code = val(form, 'code');
        if (!name && !code) throw new Error('종목명이나 종목코드를 넣어 주세요');
        if (code && !/^\d{6}$/.test(code)) throw new Error('종목코드는 숫자 6자리입니다 (예: 005930)');
        var qty = numv(form, 'qty') || 0, avg = numv(form, 'avg') || 0;
        if (qty < 0 || avg < 0) throw new Error('수량과 평단은 0보다 커야 합니다');
        var data = {
          name: name, code: code, qty: qty, avg: avg,
          targetPct: numv(form, 'targetPct'), targetPrice: numv(form, 'targetPrice'),
          stopPct: numv(form, 'stopPct'), stopPrice: numv(form, 'stopPrice'),
          reason: val(form, 'reason'),
          price: numv(form, 'price') || (existing && existing.id ? existing.price : null),
          priceAt: numv(form, 'price') ? Date.now() : (existing && existing.priceAt) || 0,
          priceSrc: numv(form, 'price') ? 'manual' : (existing && existing.priceSrc) || ''
        };
        if (existing && existing.id) data.id = existing.id;
        D.upsertStock(st(), data);
        await M.Store.saveNow();
        S.schedule();
        renderAll();
        if (data.code && !numv(form, 'price')) refreshQuotes(true);
        toast(existing ? '고쳤어요' : '종목을 넣었어요');
      }
    });
    if (existing && existing.id) {
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'btn danger wide'; del.textContent = '이 종목 지우기';
      del.style.marginTop = '8px';
      del.addEventListener('click', function () {
        if (!confirm('이 종목을 목록에서 지울까요? (매매 기록은 그대로 남습니다)')) return;
        D.removeStock(st(), existing.id);
        M.Store.saveNow(); S.schedule(); m.close(); renderAll(); toast('지웠어요');
      });
      m.form.appendChild(del);
    }
  }

  function watchForm() {
    modal({
      title: '관심 종목 추가',
      sub: '아직 안 샀지만 지켜볼 종목을 넣어 두세요',
      body: '<label class="field"><span>종목명</span><input name="name" placeholder="예) SK하이닉스"></label>' +
        '<label class="field"><span>종목코드 (6자리)</span><input name="code" inputmode="numeric" placeholder="예) 000660"></label>' +
        '<label class="field"><span>메모</span><input name="memo" placeholder="예) 조정 오면 살까"></label>',
      okText: '넣기',
      onOk: async function (form) {
        var name = val(form, 'name'), code = val(form, 'code');
        if (!name && !code) throw new Error('종목명이나 코드를 넣어 주세요');
        st().watch.push({ id: M.uid('w'), code: code, name: name, price: null, priceAt: 0, memo: val(form, 'memo'), upd: Date.now() });
        await M.Store.saveNow(); S.schedule(); renderAll();
        if (code) refreshQuotes(true);
        toast('관심 종목에 넣었어요');
      }
    });
  }

  function priceForm(id) {
    var s = st().stocks.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    modal({
      title: s.name + ' 현재가',
      sub: '시세를 못 받을 때 직접 넣으면 바로 계산됩니다',
      body: '<label class="field"><span>지금 1주 가격(원)</span><input name="price" inputmode="numeric" value="' + (s.price ? fmt(s.price) : '') + '" placeholder="예) 172000"></label>' +
        '<div class="tiny">저장하면 평가금액·수익률이 곧바로 다시 계산돼요. 다음 시세 새로고침 때는 실제 시세로 바뀝니다.</div>',
      okText: '반영',
      onOk: async function (form) {
        var p = numv(form, 'price');
        if (!p || p <= 0) throw new Error('가격을 넣어 주세요');
        s.price = p; s.priceAt = Date.now(); s.priceSrc = 'manual'; D.touch(s);
        await M.Store.saveNow(); S.schedule(); renderAll(); toast('현재가를 반영했어요');
      }
    });
  }

  function tradeForm(prefill) {
    var s = st();
    prefill = prefill || {};
    var opts = s.stocks.map(function (x) { return '<option value="' + esc(x.code) + '" data-name="' + esc(x.name) + '">' + esc(x.name) + ' (' + esc(x.code || '') + ')</option>'; }).join('');
    modal({
      title: '매매 기록',
      sub: '매도는 실현손익을 자동으로 계산합니다',
      body:
        '<div class="seg" id="sideSeg"><button type="button" data-side="buy" class="on">매수</button><button type="button" data-side="sell">매도</button></div>' +
        '<label class="field"><span>날짜</span><input name="date" type="date" value="' + M.todayStr() + '"></label>' +
        '<label class="field"><span>종목</span><select name="pick"><option value="">직접 입력</option>' + opts + '</select></label>' +
        '<div class="two"><label class="field"><span>종목명</span><input name="name" placeholder="예) 삼성전자"></label>' +
        '<label class="field"><span>종목코드</span><input name="code" inputmode="numeric" placeholder="예) 005930"></label></div>' +
        '<div class="two"><label class="field"><span>수량(주)</span><input name="qty" inputmode="numeric" placeholder="예) 10"></label>' +
        '<label class="field"><span>1주 가격(원)</span><input name="price" inputmode="numeric" placeholder="예) 172000"></label></div>' +
        '<label class="field"><span>수수료(원) — 모르면 비워 두세요</span><input name="fee" inputmode="numeric" placeholder="예) 1500"></label>' +
        '<label class="field"><span>메모</span><input name="memo" placeholder="예) 손절선 닿아서 정리"></label>' +
        '<label class="prin" style="border:0"><input type="checkbox" name="apply" checked><span>보유 종목 수량·평단에도 반영합니다</span></label>',
      okText: '기록',
      onOpen: function (form) {
        var side = 'buy';
        $$('#sideSeg button', form).forEach(function (b) {
          b.addEventListener('click', function () {
            side = b.dataset.side;
            $$('#sideSeg button', form).forEach(function (x) { x.classList.toggle('on', x === b); });
          });
        });
        form._side = function () { return side; };
        var pick = form.querySelector('[name="pick"]');
        pick.addEventListener('change', function () {
          var o = pick.options[pick.selectedIndex];
          if (o && o.value) {
            form.querySelector('[name="code"]').value = o.value;
            form.querySelector('[name="name"]').value = o.dataset.name || '';
            var hold = s.stocks.filter(function (x) { return x.code === o.value; })[0];
            if (hold && hold.price) form.querySelector('[name="price"]').value = fmt(hold.price);
          }
        });
        if (prefill.stockId) {
          var hs = s.stocks.filter(function (x) { return x.id === prefill.stockId; })[0];
          if (hs) {
            form.querySelector('[name="code"]').value = hs.code || '';
            form.querySelector('[name="name"]').value = hs.name || '';
            form.querySelector('[name="price"]').value = fmt(prefill.price || hs.price || hs.avg || 0);
            form.querySelector('[name="qty"]').value = prefill.qty ? fmt(prefill.qty) : '';
            if (prefill.qty) form.querySelector('[name="memo"]').value = '물타기 계산대로 매수';
          }
        }
      },
      onOk: async function (form) {
        var side = form._side ? form._side() : 'buy';
        var qty = numv(form, 'qty'), price = numv(form, 'price');
        var name = val(form, 'name'), code = val(form, 'code');
        if (!name && !code) throw new Error('종목을 골라 주세요');
        if (!qty || qty <= 0) throw new Error('수량을 넣어 주세요');
        if (!price || price <= 0) throw new Error('1주 가격을 넣어 주세요');
        var apply = form.querySelector('[name="apply"]').checked;
        if (side === 'sell' && apply) {
          var hold = D.findStock(st(), code, name);
          var have = hold ? Number(hold.qty) || 0 : 0;
          if (qty > have) throw new Error('가진 수량(' + have + '주)보다 많이 팔 수 없어요');
        }
        D.recordTrade(st(), { date: val(form, 'date'), code: code, name: name, side: side, qty: qty, price: price, fee: numv(form, 'fee') || 0, memo: val(form, 'memo') }, apply);
        await M.Store.saveNow(); S.schedule(); renderAll();
        toast(side === 'sell' ? '매도 기록을 남겼어요' : '매수 기록을 남겼어요');
      }
    });
  }

  function reviewForm() {
    modal({
      title: '복기 노트',
      sub: '잘한 점·아쉬운 점·배운 점을 짧게 적어 두세요',
      body: '<label class="field"><span>날짜</span><input name="date" type="date" value="' + M.todayStr() + '"></label>' +
        '<label class="field"><span>제목</span><input name="title" placeholder="예) 삼성전자 손절 복기"></label>' +
        '<label class="field"><span>종목명 (선택)</span><input name="name" placeholder="예) 삼성전자"></label>' +
        '<label class="field"><span>좋았던 점</span><textarea name="good" placeholder="예) 손절선을 지켰다"></textarea></label>' +
        '<label class="field"><span>아쉬웠던 점</span><textarea name="bad" placeholder="예) 뉴스만 보고 급하게 샀다"></textarea></label>' +
        '<label class="field"><span>다음에 지킬 것</span><textarea name="lesson" placeholder="예) 3일은 지켜보고 사자"></textarea></label>',
      okText: '저장',
      onOk: async function (form) {
        var title = val(form, 'title');
        if (!title) throw new Error('제목을 넣어 주세요');
        st().reviews.unshift({ id: M.uid('r'), date: val(form, 'date') || M.todayStr(), name: val(form, 'name'), title: title, good: val(form, 'good'), bad: val(form, 'bad'), lesson: val(form, 'lesson'), upd: Date.now() });
        st().reviews.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
        await M.Store.saveNow(); S.schedule(); renderAll(); toast('복기 노트를 남겼어요');
      }
    });
  }

  function prinForm() {
    modal({
      title: '매매 원칙 추가',
      sub: '지키고 싶은 규칙을 한 줄로 적어 주세요',
      body: '<label class="field"><span>원칙</span><input name="text" placeholder="예) 20% 오르면 절반은 익절한다"></label>',
      okText: '추가',
      onOk: async function (form) {
        var t = val(form, 'text');
        if (!t) throw new Error('원칙을 넣어 주세요');
        st().principles.push({ id: M.uid('p'), text: t, upd: Date.now() });
        await M.Store.saveNow(); S.schedule(); renderAll(); toast('원칙을 넣었어요');
      }
    });
  }

  /* ═══════════ 시세 ═══════════ */
  var refreshing = false;
  async function refreshQuotes(silent) {
    var s = st();
    var codes = s.stocks.concat(s.watch).map(function (x) { return x.code; }).filter(Boolean);
    codes = codes.filter(function (c, i, a) { return a.indexOf(c) === i; });
    if (refreshing) return;
    if (!codes.length) {
      try { await Q.fetchIndices(); renderAll(); } catch (e) {}
      if (!silent) toast('넣은 종목이 없어 지수만 받았어요');
      return;
    }
    refreshing = true;
    var btn = $('#btnRefresh');
    if (btn) btn.classList.add('spin');
    try {
      var r = await Q.fetchQuotes(codes);
      Object.keys(r.quotes).forEach(function (c) { quotes[c] = r.quotes[c]; });
      quoteAt = Date.now();
      try { await Q.fetchIndices(); } catch (e) {}
      renderAll();
      if (!silent) toast(Object.keys(r.quotes).length + '개 종목 시세를 받았어요');
      if (r.failed.length && !silent) toast('일부 종목 시세를 못 받았어요(' + r.failed.join(', ') + '). 현재가는 직접 넣을 수 있어요', true);
    } catch (e) {
      if (!silent) toast(e.message || '시세를 받지 못했습니다', true);
    } finally {
      refreshing = false;
      if (btn) btn.classList.remove('spin');
    }
  }

  /* ═══════════ 인쇄 ═══════════ */
  function printHTML(which) {
    var s = st(), sum = D.summary(s, quotes), r = D.realized(s);
    var today = new Date();
    var head = '<div class="p-title">' + (which === 'journal' ? '매매 복기 요약' : '내 주식 포트폴리오') + '</div>' +
      '<div class="p-sub">' + today.getFullYear() + '년 ' + (today.getMonth() + 1) + '월 ' + today.getDate() + '일 기준 · 시세는 네이버 금융 공개 자료(지연될 수 있음)</div>';
    if (which === 'journal') {
      var out = head +
        '<div class="p-kpis">' +
        '<div class="p-kpi"><div class="k">총 실현손익</div><div class="v">' + signWon(r.total) + '</div></div>' +
        '<div class="p-kpi"><div class="k">매매 횟수</div><div class="v">' + r.count + '번</div></div>' +
        '<div class="p-kpi"><div class="k">이긴/진 매매</div><div class="v">' + r.winCount + ' / ' + r.lossCount + '</div></div>' +
        '<div class="p-kpi"><div class="k">승률</div><div class="v">' + (r.sellCount ? pct(r.winRate, 0) : '-') + '</div></div>' +
        '</div>';
      out += '<div class="p-sec">매매 일지</div><table class="p-table jr"><colgroup><col class="j1"><col class="j2"><col class="j3"><col class="j4"><col class="j5"><col class="j6"><col class="j7"></colgroup><thead><tr><th>날짜</th><th>종목</th><th>구분</th><th>수량</th><th>가격</th><th>실현손익</th><th>메모</th></tr></thead><tbody>';
      out += s.trades.slice(0, 80).map(function (t) {
        return '<tr><td class="num">' + esc(t.date) + '</td><td><span class="p-name">' + esc(t.name || t.code) + '</span> <span class="p-code">' + esc(t.code || '') + '</span></td><td>' + (t.side === 'sell' ? '매도' : '매수') + '</td><td class="num">' + fmt(t.qty) + '</td><td class="num">' + fmt(t.price) + '</td><td class="num">' + (t.side === 'sell' ? signWon(t.realized) : '-') + '</td><td style="text-align:left">' + esc(t.memo || '') + '</td></tr>';
      }).join('') || '<tr><td colspan="7">기록 없음</td></tr>';
      out += '</tbody></table>';
      out += '<div class="p-sec">복기 노트</div>';
      out += s.reviews.slice(0, 20).map(function (v) {
        return '<div class="p-review"><b>' + esc(v.title) + '</b> · ' + esc(v.date) + (v.name ? ' · ' + esc(v.name) : '') +
          (v.good ? '<div>좋았던 점: ' + esc(v.good) + '</div>' : '') +
          (v.bad ? '<div>아쉬운 점: ' + esc(v.bad) + '</div>' : '') +
          (v.lesson ? '<div>다음에: ' + esc(v.lesson) + '</div>' : '') + '</div>';
      }).join('') || '<div class="p-review">복기 노트 없음</div>';
      out += '<div class="p-sec">내 매매 원칙</div><ul style="font-size:9.5pt;margin:0;padding-left:5mm">' +
        s.principles.map(function (p) { return '<li>' + esc(p.text) + '</li>'; }).join('') + '</ul>';
      out += '<div class="p-note">실현손익은 매도 때 평단가를 기준으로 계산했습니다(수수료 반영).</div>';
      return out;
    }
    var out2 = head +
      '<div class="p-kpis">' +
      '<div class="p-kpi"><div class="k">총 매입금액</div><div class="v">' + won(sum.totalCost) + '</div></div>' +
      '<div class="p-kpi"><div class="k">총 평가금액</div><div class="v">' + won(sum.totalValue) + '</div></div>' +
      '<div class="p-kpi"><div class="k">평가손익</div><div class="v">' + signWon(sum.pl) + ' (' + pct(sum.plPct, 2) + ')</div></div>' +
      '</div>';
    out2 += '<table class="p-table pf"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"><col class="c5"><col class="c6"><col class="c7"><col class="c8"></colgroup><thead><tr><th>종목</th><th>수량</th><th>평단</th><th>현재가</th><th>평가금액</th><th>평가손익</th><th>수익률</th><th>목표 / 손절</th></tr></thead><tbody>';
    out2 += sum.rows.map(function (x) {
      var ts = (x.target.price ? fmt(x.target.price) : '-') + ' / ' + (x.stop.price ? fmt(x.stop.price) : '-');
      return '<tr><td><span class="p-name">' + esc(x.name) + '</span> <span class="p-code">' + esc(x.code) + '</span></td><td class="num">' + fmt(x.qty) + '</td><td class="num">' + fmt(x.avg) + '</td><td class="num">' + fmt(x.price) + '</td><td class="num">' + fmt(x.value) + '</td><td class="num">' + signWon(x.pl) + '</td><td class="num">' + (x.plPct > 0 ? '+' : '') + pct(x.plPct, 2) + '</td><td class="num">' + ts + '</td></tr>';
    }).join('') || '<tr><td colspan="8">보유 종목 없음</td></tr>';
    out2 += '</tbody></table>';
    var reasons = sum.rows.filter(function (x) { return x.reason; });
    if (reasons.length) {
      out2 += '<div class="p-sec">매수 이유</div>';
      out2 += reasons.map(function (x) { return '<div class="p-review"><b>' + esc(x.name) + '</b> — ' + esc(x.reason) + '</div>'; }).join('');
    }
    out2 += '<div class="p-note">시세 기준: ' + (quoteAt ? timeLabel(quoteAt) : '직접 입력') + ' · 이 자료는 참고용이며 투자 판단의 책임은 본인에게 있습니다.</div>';
    return out2;
  }

  function doPrint(which) {
    var root = $('#printRoot');
    root.innerHTML = printHTML(which || 'portfolio');
    window.print();
    setTimeout(function () { root.innerHTML = ''; }, 800);
  }

  /* ═══════════ 동기화 도움 창 ═══════════ */
  async function syncHelp() {
    var code = '';
    try { code = await S.loadScript(); } catch (e) {}
    modal({
      title: '구글 시트 동기화 준비',
      sub: '한 번만 해 두면 폰·PC 가 같은 자료를 봅니다',
      okText: '코드 복사',
      cancelText: '닫기',
      body:
        '<div class="tiny" style="line-height:1.8">' +
        '<b>이미 준비해 둔 것이 있어요.</b><br>' +
        '· 구글 시트 <b>내 주식 관리 동기화</b> (탭: 동기화·기록·사용안내)<br>' +
        '· Apps Script 웹앱(<b>/exec</b>) — 주소는 아래 칸에 이미 채워져 있습니다<br>' +
        '그래서 <b>할 일은 하나</b>뿐입니다: <b>동기화 암호</b>(6자 이상)를 정해 <b>연결하기</b>를 누르면 끝.<br>' +
        '폰과 PC 에서 <b>같은 암호</b>를 넣으면 같은 자료를 봅니다.' +
        '</div>' +
        '<details style="margin-top:10px"><summary class="tiny" style="cursor:pointer;font-weight:700">직접 새로 만들고 싶다면 (4단계)</summary>' +
        '<div class="tiny" style="line-height:1.7;margin-top:6px">' +
        '<b>1.</b> 구글 시트를 새로 만들고 이름을 <b>내 주식 관리 동기화</b>로 정합니다.<br>' +
        '<b>2.</b> 그 시트에서 <b>확장 프로그램 → Apps Script</b> 를 엽니다.<br>' +
        '<b>3.</b> 아래 <b>코드 복사</b>로 붙여넣고 저장한 뒤, <b>배포 → 새 배포 → 웹앱(실행 나·액세스 모든 사용자)</b> 로 배포합니다.<br>' +
        '<b>4.</b> 나온 <b>/exec</b> 주소를 앱의 주소 칸에 넣고 암호를 정해 연결합니다.' +
        '</div></details>' +
        (code ? '<div class="code-box" id="gsCode">' + esc(code) + '</div>' : '<div class="tiny">코드를 불러오지 못했어요.</div>'),
      onOk: async function () {
        if (!code) { toast('코드가 없습니다', true); return false; }
        try {
          await navigator.clipboard.writeText(code);
          toast('복사했어요 — Apps Script 편집기에 붙여넣으세요');
        } catch (e) {
          var box = $('#gsCode');
          if (box) { var r = document.createRange(); r.selectNodeContents(box); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
          toast('코드를 길게 눌러 복사해 주세요', true);
          return false;
        }
      }
    });
  }

  /* ═══════════ 전체 그리기 ═══════════ */
  function renderAll() {
    renderHome();
    if (!$('#v-calc').hidden) renderCalc();
    if (!$('#v-brief').hidden) renderBrief();
    renderJournal();
    if (!$('#v-set').hidden) { renderSet(); bindSet(); }
  }

  function go(view) {
    ['home', 'calc', 'brief', 'journal', 'set'].forEach(function (v) {
      var el = $('#v-' + v);
      if (el) el.hidden = (v !== view);
    });
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.go === view); });
    if (view === 'calc') renderCalc();
    if (view === 'brief') renderBrief();
    if (view === 'set') { renderSet(); bindSet(); }
    M.writeJSON(M.LS.ui, { view: view });
    window.scrollTo(0, 0);
  }

  global.MS.UI = {
    renderAll: renderAll, renderHome: renderHome, renderCalc: renderCalc, renderBrief: renderBrief,
    renderJournal: renderJournal, renderSet: renderSet, bindSet: bindSet, go: go,
    stockForm: stockForm, watchForm: watchForm, priceForm: priceForm, tradeForm: tradeForm,
    reviewForm: reviewForm, prinForm: prinForm, refreshQuotes: refreshQuotes, loadBrief: loadBrief,
    doPrint: doPrint, syncHelp: syncHelp, toast: toast, modal: modal,
    calcPick: function (id) { calcSel = id; renderCalc(); },
    setCalcMode: function (m) { calcMode = m; renderCalc(); },
    lastPlan: function (id) { return lastSim[id] || null; },
    onSynced: function () { renderAll(); },
    quotes: quotes,
    getQuoteAt: function () { return quoteAt; },
    addQuote: function (q) { if (q && q.code) quotes[q.code] = q; }
  };
})(window);
