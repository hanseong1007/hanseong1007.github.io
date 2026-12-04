/* ============================================================
   카드할인 최저가 — search.js
   상품 이름만 적으면 인터넷에서 실제 판매 상품을 찾아
   · 최저가·쇼핑몰·사진·상품 링크를 보여 주고
   · 내 카드 할인까지 계산한 실결제 금액으로 줄을 세우고
   · 누르면 그 쇼핑몰 상품 페이지로 바로 이동합니다.

   서버: /api/shop-search (Cloudflare Pages Function)
        GitHub Pages 에서 열면 kdw-portal.pages.dev 의 같은 API 를 부릅니다.
   ============================================================ */
(function (global) {
  'use strict';
  var CD = global.CD, D = CD.Data;
  var esc = CD.esc, won = CD.won, n = CD.num;

  var API_HOST = 'https://kdw-portal.pages.dev';
  var MAX_OFFER_FETCH = 16;      /* 첫 화면에 보이는 상품은 모두 판매처 가격까지 미리 받아 둔다 */

  var S = {
    q: '',
    items: [],
    loading: false,
    error: '',
    warnings: [],
    sort: 'pay',           /* pay = 실결제 최저가순, price = 판매가순 */
    page: 0,
    hasMore: false,
    open: {},              /* 판매처 펼친 상품 */
    seq: 0,
    pending: 0             /* 판매처 가격을 기다리는 상품 수 */
  };

  function apiBase() {
    var h = location.hostname;
    if (/\.pages\.dev$/i.test(h) || h === 'localhost' || h === '127.0.0.1') return '';
    return API_HOST;
  }

  function settings() {
    var s = CD.Store.state || {};
    return s.settings || {};
  }

  function naverParams() {
    var st = settings();
    var id = String(st.naverId || '').trim();
    var sec = String(st.naverSecret || '').trim();
    return id && sec ? '&nid=' + encodeURIComponent(id) + '&nsec=' + encodeURIComponent(sec) : '';
  }

  function inApp() {
    return /CardDeal\//.test(navigator.userAgent || '');
  }

  /* 카드 없는 기준(카드 없이)과 카드별 조합을 모두 만들어 싼 순으로 */
  function combos(item) {
    var s = CD.Store.state || {};
    var offers = (item.offers && item.offers.length) ? item.offers : null;
    if (!offers) {
      var only = [{
        mall: item.mall || '판매처', price: item.price, ship: 0, points: 0,
        link: item.direct || item.url, total: item.price
      }];
      offers = only;
    }
    var cards = (s.cards || []).filter(function (c) { return c && c.active !== false; });
    var rows = [];
    offers.forEach(function (o) {
      var offer = {
        id: 'search', store: o.mall || '', price: n(o.price), ship: n(o.ship),
        couponAmt: 0, couponPct: 0, pointAmt: n(o.points), pointPct: 0,
        cardPromos: [], link: o.link || item.direct || item.url
      };
      rows.push(Object.assign(D.quote(s, offer, null), {
        store: o.mall || '판매처', cardId: '', card: null, link: offer.link,
        offerPrice: n(o.price), offerShip: n(o.ship), points: n(o.points)
      }));
      cards.forEach(function (c) {
        rows.push(Object.assign(D.quote(s, offer, c), {
          store: o.mall || '판매처', cardId: c.id, card: c, link: offer.link,
          offerPrice: n(o.price), offerShip: n(o.ship), points: n(o.points)
        }));
      });
    });
    rows.sort(function (a, b) { return a.pay - b.pay || a.final - b.final; });
    return rows;
  }

  function bestOf(item) {
    var rows = combos(item);
    return rows.length ? rows[0] : null;
  }

  /* 카드까지 써서 아낀 금액 (카드 없이 살 때와 비교) */
  function cardGain(item, best) {
    if (!best || !best.cardId) return 0;
    var rows = combos(item);
    for (var i = 0; i < rows.length; i++) if (!rows[i].cardId) return Math.max(0, rows[i].pay - best.pay);
    return 0;
  }

  function sorted() {
    var list = S.items.slice();
    if (S.sort === 'price') {
      list.sort(function (a, b) {
        var pa = a.offers && a.offers.length ? a.offers[0].total : n(a.price);
        var pb = b.offers && b.offers.length ? b.offers[0].total : n(b.price);
        return pa - pb;
      });
    } else if (S.sort === 'rec') {
      /* 추천순 = 에누리가 보여 준 순서 그대로 */
      return list;
    } else {
      list.sort(function (a, b) {
        var ba = bestOf(a), bb = bestOf(b);
        var va = ba ? ba.pay : n(a.price), vb = bb ? bb.pay : n(b.price);
        return va - vb;
      });
    }
    return list;
  }

  /* ---------------- 그리기 ---------------- */

  function cardHTML(item, idx) {
    var best = item.offers ? bestOf(item) : null;
    var gain = best ? cardGain(item, best) : 0;
    var priceLine;
    if (best) {
      priceLine = '<div class="sr-amount"><b>' + CD.fmtNum(best.pay) + '</b><span>원</span><i class="sr-cap">실결제</i></div>' +
        '<div class="sr-mall">' + esc(best.store) + '</div>';
    } else {
      priceLine = '<div class="sr-amount"><b>' + CD.fmtNum(n(item.price)) + '</b><span>원</span></div>' +
        '<div class="sr-mall">' + (item.mall ? esc(item.mall) : '최저가') + '</div>';
    }

    var lines = [];
    if (best) {
      if (best.cardId) {
        lines.push('<div class="sr-line hi">' + esc(best.cardName) + ' ' + (n(best.rate) ? n(best.rate) + '% ' : '') +
          '적용 → ' + (best.cardCash ? '−' + won(best.cardCash) : '적립 ' + won(best.cardPoint)) +
          (best.cardLimited ? ' <span class="warn">한도 적용</span>' : '') + '</div>');
      } else {
        var noCard = (CD.Store.state.cards || []).filter(function (c) { return c && c.active !== false; }).length === 0;
        lines.push('<div class="sr-line">' +
          (noCard ? '카드를 넣으면 여기서 더 내려가요' : '카드 없이 · 지금은 카드 혜택이 더 없어요') + '</div>');
      }
      lines.push('<div class="sr-sub">판매가 ' + won(best.offerPrice) +
        (best.offerShip ? ' + 배송 ' + won(best.offerShip) : ' · 무료배송') +
        (best.pointsValue ? ' · 적립 ' + won(best.pointsValue) : '') + '</div>');
      if (gain > 0) lines.push('<div class="sr-sub save">카드로 ' + won(gain) + ' 더 아껴요</div>');
    } else {
      lines.push('<div class="sr-line">판매처 가격을 확인하는 중…</div>');
    }

    var open = !!S.open[item.id];
    var offerCount = item.offers ? item.offers.length : 0;
    var goLink = best ? best.link : (item.direct || item.url);

    var h = '';
    h += '<article class="sr" data-id="' + esc(item.id) + '">';
    h += '<div class="sr-head">';
    h += '<button class="sr-img" type="button" data-act="srch-open" data-id="' + esc(item.id) + '">' +
      (item.image ? '<img src="' + esc(item.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="noimg">🛒</span>') +
      '<span class="sr-rank">' + (idx + 1) + '</span></button>';
    h += '<div class="sr-main">';
    h += '<h3 class="sr-name" data-act="srch-open" data-id="' + esc(item.id) + '">' + esc(item.title || '상품') + '</h3>';
    h += '<div class="sr-buy">' + priceLine + '</div>';
    h += lines.join('');
    h += '</div></div>';
    h += '<div class="sr-act">';
    h += '<a class="btn primary sm sr-go" href="' + esc(goLink) + '" target="_blank" rel="noopener noreferrer" data-shop="1">바로가기 ↗</a>';
    h += '<button class="btn sm" type="button" data-act="srch-offers" data-id="' + esc(item.id) + '">' +
      (offerCount ? '판매처 ' + offerCount + '곳' : '판매처 보기') + '</button>';
    h += '<button class="btn sm" type="button" data-act="srch-add" data-id="' + esc(item.id) + '">＋ 비교함</button>';
    h += '<button class="btn sm ghost" type="button" data-act="srch-target" data-id="' + esc(item.id) + '" title="목표가 정하고 담기">🎯</button>';
    h += '</div>';
    h += '<div class="sr-offers" data-id="' + esc(item.id) + '"' + (open ? '' : ' hidden') + '>' + offersHTML(item) + '</div>';
    h += '</article>';
    return h;
  }

  function offersHTML(item) {
    if (!item.offers) return '<div class="sr-offer-load">판매처 가격을 불러오는 중…</div>';
    if (!item.offers.length) return '<div class="sr-offer-load">판매처 정보가 없어요. 에누리에서 확인해 주세요.</div>';
    var h = '';
    item.offers.forEach(function (o, i) {
      h += '<a class="sr-offer" href="' + esc(o.link || item.url) + '" target="_blank" rel="noopener noreferrer" data-shop="1">' +
        '<span class="m">' + esc(o.mall) + '</span>' +
        '<span class="p"><b>' + CD.fmtNum(o.total) + '</b>원' +
        (o.ship ? ' <em>배송 ' + CD.fmtNum(o.ship) + '원</em>' : ' <em>무료배송</em>') +
        (o.points ? ' <i>적립 ' + CD.fmtNum(o.points) + '</i>' : '') + '</span>' +
        '<span class="go">↗</span></a>';
    });
    h += '<div class="sr-etc">' +
      '<a href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer" data-shop="1">에누리에서 가격 비교 더 보기 ↗</a>' +
      '<a href="https://www.coupang.com/np/search?q=' + encodeURIComponent(item.title || '') + '" target="_blank" rel="noopener noreferrer" data-shop="1">쿠팡에서 찾기 ↗</a>' +
      '<a href="https://search.shopping.naver.com/search/all?query=' + encodeURIComponent(item.title || '') + '" target="_blank" rel="noopener noreferrer" data-shop="1">네이버쇼핑에서 찾기 ↗</a>' +
      '</div>';
    return h;
  }

  function skeletonHTML(cnt) {
    var h = '';
    for (var i = 0; i < cnt; i++) {
      h += '<div class="sr sk"><div class="sr-head"><div class="sr-img"></div><div class="sr-main">' +
        '<div class="sk-line w80"></div><div class="sk-line w40"></div><div class="sk-line w60"></div>' +
        '</div></div></div>';
    }
    return h;
  }

  function cardLineHTML() {
    var s = CD.Store.state || {};
    var cards = (s.cards || []).filter(function (c) { return c && c.active !== false; });
    if (!cards.length) {
      return '<span class="warn">카드를 넣으면 할인까지 계산해 <b>실결제 최저가</b>를 보여 드려요.</span> ' +
        '<button class="link" type="button" data-go="cards">카드 넣기 ›</button>';
    }
    return '<b>' + cards.length + '장</b>의 카드로 계산해요 · ' +
      esc(cards.slice(0, 3).map(function (c) { return D.cardTitle(c); }).join(' · ')) +
      ' <button class="link" type="button" data-go="cards">카드 관리 ›</button>';
  }

  function render() {
    var box = document.getElementById('searchResults');
    if (!box) return;
    setCardLine();
    var panel = document.getElementById('homePanel');
    if (panel) panel.hidden = !!(S.q || S.loading);

    if (S.loading && !S.items.length) {
      box.innerHTML = '<div class="sr-head-bar"><span>인터넷에서 찾는 중…</span></div>' + skeletonHTML(4);
      return;
    }
    if (S.error) {
      box.innerHTML = '<div class="card"><div class="empty">' + esc(S.error) +
        '<br><br><button class="btn sm primary" type="button" data-act="srch-retry">다시 검색</button></div></div>';
      return;
    }
    if (!S.q) { box.innerHTML = ''; return; }
    if (!S.items.length) {
      box.innerHTML = '<div class="card"><div class="empty">“' + esc(S.q) + '” 에 맞는 상품을 찾지 못했어요.<br>' +
        '브랜드나 모델 이름을 넣어 다시 검색해 보세요.</div></div>';
      return;
    }

    var list = sorted();
    var h = '<div class="sr-head-bar">' +
      '<span><b>' + list.length + '</b>개 · ' + (S.sources.indexOf('naver') >= 0 ? '에누리+네이버' : '에누리 실시간') + '</span>' +
      '<span class="sr-sort">' +
      '<button type="button" data-act="srch-sort" data-id="pay" class="' + (S.sort === 'pay' ? 'on' : '') + '">실결제순</button>' +
      '<button type="button" data-act="srch-sort" data-id="price" class="' + (S.sort === 'price' ? 'on' : '') + '">판매가순</button>' +
      '<button type="button" data-act="srch-sort" data-id="rec" class="' + (S.sort === 'rec' ? 'on' : '') + '">추천순</button>' +
      '</span>' +
      '<button class="sr-x" type="button" data-act="srch-clear" title="검색 결과 접기">✕</button></div>';
    h += list.map(function (it, i) { return cardHTML(it, i); }).join('');
    if (S.loading) h += skeletonHTML(2);
    if (S.hasMore && !S.loading) {
      h += '<button class="btn sm big-wide" type="button" data-act="srch-more">결과 더 보기 ＋</button>';
    }
    h += '<p class="tiny sr-foot">가격은 에누리의 실시간 최저가예요. 결제 직전 쇼핑몰에서 최종 금액·쿠폰을 한 번만 확인해 주세요.</p>';
    box.innerHTML = h;
  }

  function setCardLine() {
    var e = document.getElementById('cardLine');
    if (e) e.innerHTML = cardLineHTML();
  }

  function paintItem(item) {
    var box = document.getElementById('searchResults');
    if (!box) return;
    var node = box.querySelector('.sr[data-id="' + String(item.id).replace(/"/g, '') + '"]');
    if (!node) return;
    var idx = 0;
    var list = sorted();
    for (var i = 0; i < list.length; i++) if (list[i].id === item.id) { idx = i; break; }
    var tmp = document.createElement('div');
    tmp.innerHTML = cardHTML(item, idx);
    var fresh = tmp.firstChild;
    if (fresh) node.parentNode.replaceChild(fresh, node);
  }

  /* ---------------- 통신 ---------------- */

  async function loadOffers(item) {
    if (!item || item.offers || item.src !== 'enuri') return;
    try {
      var r = await fetch(apiBase() + '/api/shop-offers?catalog=' + encodeURIComponent(item.id), { cache: 'no-store' });
      var d = await r.json();
      if (d && d.ok && Array.isArray(d.offers) && d.offers.length) {
        item.offers = d.offers;
      } else {
        item.offers = [];
      }
    } catch (e) {
      item.offers = [];
    }
    if (S.open[item.id]) {
      var box = document.querySelector('.sr-offers[data-id="' + item.id + '"]');
      if (box) box.innerHTML = offersHTML(item);
    }
    paintItem(item);
  }

  /* 앞쪽 상품의 판매처 가격을 받고, 다 받으면 그때 실결제 최저가순으로 한 번 정렬 */
  function fetchBatch(items) {
    var todo = items.filter(function (it) { return it.src === 'enuri' && !it.offers; }).slice(0, MAX_OFFER_FETCH);
    if (!todo.length) return;
    S.pending = todo.length;
    todo.forEach(function (it) {
      loadOffers(it).then(function () {
        S.pending -= 1;
        if (S.pending <= 0 && S.sort === 'pay') render();
      });
    });
  }

  async function run(q, more) {
    q = String(q || '').trim();
    if (!q) { CD.UI.toast('상품 이름을 적어 주세요'); return; }
    S.q = q;
    S.error = '';
    S.loading = true;
    if (!more) {
      S.items = [];
      S.page = 0;
      S.open = {};
      S.hasMore = false;
    }
    S.page += 1;
    render();
    scrollToResults();

    var myseq = ++S.seq;
    try {
      var url = apiBase() + '/api/shop-search?q=' + encodeURIComponent(q) + '&page=' + S.page + '&limit=16' + naverParams();
      var r = await fetch(url, { cache: 'no-store' });
      var d = await r.json();
      if (myseq !== S.seq) return;
      S.loading = false;
      if (!d || !d.ok) {
        S.error = (d && d.error) || '검색 결과를 가져오지 못했어요';
        render();
        return;
      }
      var incoming = d.items || [];
      var seen = {};
      S.items.forEach(function (it) { seen[it.id] = 1; });
      incoming.forEach(function (it) { if (!seen[it.id]) { S.items.push(it); seen[it.id] = 1; } });
      S.sources = d.sources || [];
      S.hasMore = S.items.length > 0 && S.page < 3;
      render();

      /* 보이는 앞쪽 상품은 판매처 가격까지 미리 받아 카드 할인을 계산한다 */
      fetchBatch(S.items);
    } catch (e) {
      if (myseq !== S.seq) return;
      S.loading = false;
      S.error = '인터넷 검색이 잠시 막혔어요. 잠시 뒤 다시 해 보세요.';
      render();
    }
  }

  function scrollToResults() {
    var box = document.getElementById('searchResults');
    if (!box) return;
    try {
      var top = box.getBoundingClientRect().top + window.pageYOffset - 64;
      window.scrollTo({ top: top > 0 ? top : 0, behavior: 'smooth' });
    } catch (e) {}
  }

  function byId(id) {
    for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) return S.items[i];
    return null;
  }

  /* ---------------- 비교함 담기 ---------------- */

  function saveProduct(item, target) {
    var s = CD.Store.state;
    var best = item.offers && item.offers.length ? bestOf(item) : null;
    var name = item.title || '상품';
    var exists = (s.products || []).filter(function (p) { return p.name === name; })[0];
    var p = exists || D.saveProduct(s, {
      name: name,
      target: n(target),
      memo: '인터넷 검색에서 담음',
      link: best ? best.link : (item.direct || item.url)
    });
    if (exists) {
      if (n(target)) p.target = n(target);
      p.upd = Date.now();
    }
    var offers = item.offers && item.offers.length ? item.offers : [{
      mall: item.mall || '판매처', price: item.price, ship: 0, points: 0, link: item.direct || item.url
    }];
    offers.forEach(function (o) {
      D.saveOffer(s, p, {
        store: o.mall || '판매처',
        price: n(o.price),
        ship: n(o.ship),
        couponAmt: 0, couponPct: 0,
        pointAmt: n(o.points), pointPct: 0,
        link: o.link || '',
        memo: '검색에서 담음 · ' + CD.todayStr()
      });
    });
    CD.Store.saveNow();
    return p;
  }

  /* ---------------- 동작 ---------------- */

  function onAct(act, id, btn, ev) {
    var item = byId(id);
    switch (act) {
      case 'srch-sort':
        S.sort = id === 'price' ? 'price' : (id === 'rec' ? 'rec' : 'pay');
        var ui = CD.readJSON(CD.LS.ui, {}) || {};
        ui.sort = S.sort;
        CD.writeJSON(CD.LS.ui, ui);
        render();
        break;
      case 'srch-open':
        if (!item) break;
        S.open[item.id] = !S.open[item.id];
        var box = document.querySelector('.sr-offers[data-id="' + item.id + '"]');
        if (box) {
          box.hidden = !S.open[item.id];
          if (!box.hidden && !item.offers) loadOffers(item);
        }
        break;
      case 'srch-offers':
        if (!item) break;
        S.open[item.id] = true;
        var b2 = document.querySelector('.sr-offers[data-id="' + item.id + '"]');
        if (b2) { b2.hidden = false; if (!item.offers) loadOffers(item); else b2.innerHTML = offersHTML(item); }
        break;
      case 'srch-add':
        if (!item) break;
        addToBox(item);
        break;
      case 'srch-target':
        if (!item) break;
        askTarget(item);
        break;
      case 'srch-more':
        run(S.q, true);
        break;
      case 'srch-retry':
        run(S.q, false);
        break;
      case 'srch-clear':
        S.q = ''; S.items = []; S.error = ''; S.open = {};
        var inp = document.getElementById('qInput');
        if (inp) inp.value = '';
        render();
        break;
      default: break;
    }
  }

  function addToBox(item) {
    if (item.src === 'enuri' && !item.offers) {
      CD.UI.toast('판매처 가격을 받고 있어요. 잠시만요');
      loadOffers(item).then(function () { addToBox(item); });
      return;
    }
    var p = saveProduct(item, 0);
    CD.UI.toast('비교함에 담았어요 · ' + (p.offers || []).length + '곳 가격');
    CD.UI.renderAll();
  }

  function askTarget(item) {
    var best = item.offers && item.offers.length ? bestOf(item) : null;
    var now = best ? best.pay : n(item.price);
    var suggest = Math.max(1, Math.round(now * 0.95 / 1000) * 1000);
    var input = prompt('목표가를 넣으면 이 가격이 될 때 알려 드려요.\n(지금 최저 ' + won(now) + ')', String(suggest));
    if (input === null) return;
    var t = n(input);
    if (!t) { CD.UI.toast('숫자로 넣어 주세요'); return; }
    if (item.src === 'enuri' && !item.offers) {
      loadOffers(item).then(function () { saveProduct(item, t); CD.UI.renderAll(); CD.UI.toast('목표가 ' + won(t) + '로 담았어요'); });
      return;
    }
    saveProduct(item, t);
    CD.UI.renderAll();
    CD.UI.toast('목표가 ' + won(t) + '로 비교함에 담았어요');
  }

  /* 앱(WebView) 안에서는 target=_blank 가 안 먹히므로 바깥 브라우저로 넘긴다 */
  function bindShopLinks() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[data-shop]') : null;
      if (!a) return;
      if (!inApp()) return;
      e.preventDefault();
      var href = a.getAttribute('href');
      if (href) location.href = href;
    }, true);
  }

  function bindForm() {
    var inp = document.getElementById('qInput');
    var btn = document.getElementById('btnSearch');
    if (btn) btn.addEventListener('click', function () { run(inp ? inp.value : ''); });
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); run(inp.value); }
      });
    }
    var chips = document.getElementById('qChips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var b = e.target.closest('[data-q]');
        if (!b) return;
        if (inp) inp.value = b.getAttribute('data-q');
        run(b.getAttribute('data-q'));
      });
    }
  }

  function init() {
    bindForm();
    bindShopLinks();
    var ui = CD.readJSON(CD.LS.ui, {}) || {};
    if (ui.sort === 'price' || ui.sort === 'rec' || ui.sort === 'pay') S.sort = ui.sort;
    setCardLine();
  }

  global.CD.Search = {
    S: S,
    init: init,
    run: run,
    render: render,
    onAct: onAct,
    setCardLine: setCardLine,
    openOffers: function (id) { var it = byId(id); if (it) loadOffers(it); }
  };
})(window);
