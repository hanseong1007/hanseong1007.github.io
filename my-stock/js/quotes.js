/* ============================================================
   내 주식 관리 — quotes.js
   · 무료 시세·지수·뉴스 조회 (Cloudflare Functions: /api/stock-quote, /api/stock-news)
   · GitHub Pages 에서는 같은 API 를 kdw-portal 주소로 부른다
   · 인터넷이 없으면 마지막으로 받아 둔 가격을 그대로 보여 준다
   ============================================================ */
(function (global) {
  'use strict';
  var M = global.MS;

  var CF_BASE = 'https://kdw-portal.pages.dev';
  function base() {
    var h = location.hostname || '';
    if (h.indexOf('kdw-portal.pages.dev') >= 0) return '';       /* 같은 곳에 Functions 가 있다 */
    return CF_BASE;
  }
  function api(path, params) {
    var q = [];
    Object.keys(params || {}).forEach(function (k) { q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k])); });
    return base() + path + (q.length ? '?' + q.join('&') : '');
  }

  var quotesCache = {};   /* code → quote */
  var idxCache = { at: 0, list: [] };
  var newsCache = {};     /* name → {at, items} */

  async function getJSON(url, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms || 12000) : null;
    try {
      var r = await fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      if (!r.ok) throw new Error('시세 서버 응답 ' + r.status);
      var j = await r.json();
      if (j && j.ok === false) throw new Error(j.error || '시세를 받지 못했습니다');
      return j;
    } finally { if (t) clearTimeout(t); }
  }

  /* 여러 종목 시세 — state 에도 반영 */
  async function fetchQuotes(codes) {
    codes = (codes || []).map(function (c) { return String(c || '').trim(); }).filter(Boolean);
    if (!codes.length) return { quotes: {}, failed: [] };
    var out = {}, failed = [];
    /* 한 번에 20개까지 */
    for (var i = 0; i < codes.length; i += 20) {
      var part = codes.slice(i, i + 20);
      try {
        var j = await getJSON(api('/api/stock-quote', { codes: part.join(',') }));
        (j.quotes || []).forEach(function (q) {
          if (!q || !q.code) return;
          out[q.code] = q;
          quotesCache[q.code] = q;
        });
        (j.missing || []).forEach(function (c) { failed.push(c); });
      } catch (e) {
        part.forEach(function (c) { failed.push(c); });
      }
    }
    /* 보유·관심 종목에 반영 */
    var st = M.Store.state, touched = false;
    (st.stocks || []).forEach(function (s) {
      var q = out[s.code];
      if (q && q.price) { s.price = q.price; s.priceAt = q.at || Date.now(); s.priceSrc = 'live'; touched = true; }
    });
    (st.watch || []).forEach(function (s) {
      var q = out[s.code];
      if (q && q.price) { s.price = q.price; s.priceAt = q.at || Date.now(); touched = true; }
    });
    if (touched) await M.Store.saveNow();
    return { quotes: out, failed: failed };
  }

  /* 코스피·코스닥·환율·나스닥 */
  async function fetchIndices() {
    var j = await getJSON(api('/api/stock-quote', { indices: 1 }));
    idxCache = { at: Date.now(), list: j.indices || [] };
    return idxCache;
  }
  function indices() { return idxCache; }

  /* 종목 이름으로 코드 찾기 */
  async function search(q) {
    q = String(q || '').trim();
    if (!q) return [];
    var j = await getJSON(api('/api/stock-quote', { q: q }));
    return j.found || [];
  }

  /* 종목 하나 시세(이름 확인용) */
  async function quoteOne(code) {
    var r = await fetchQuotes([code]);
    return r.quotes[code] || null;
  }

  /* ---------- 뉴스 ---------- */
  var GOOD = ['상승', '급등', '신고가', '호실적', '최대 실적', '흑자', '수주', '계약', '목표가 상향', '매수 의견', '개선', '성장', '호재', '배당', '자사주', '승인', '수출 확대', '점유율 확대', '상향'];
  var BAD = ['하락', '급락', '부진', '적자', '손실', '리콜', '소송', '제재', '우려', '목표가 하향', '매도 의견', '악재', '실적 악화', '파업', '공매도', '하향', '경고', '조사', '과징금', '감소', '차익 매물', '반토막', '급감'];
  function toneOf(text) {
    var t = String(text || ''), g = 0, b = 0, hit = '';
    GOOD.forEach(function (k) { if (t.indexOf(k) >= 0) { g++; hit = hit || k; } });
    BAD.forEach(function (k) { if (t.indexOf(k) >= 0) { b++; hit = hit || k; } });
    if (g > b) return { tone: 'good', why: hit };
    if (b > g) return { tone: 'bad', why: hit };
    return { tone: 'neutral', why: '' };
  }

  async function newsFor(list, n) {
    var entries = (list || []).map(function (x) {
      if (typeof x === 'string') return { name: x, code: '' };
      return { name: (x && x.name) || '', code: (x && x.code) || '' };
    }).filter(function (e) { return e.name || e.code; }).slice(0, 6);
    if (!entries.length) return {};
    var q = entries.map(function (e) { return e.code ? (e.name + ':' + e.code) : e.name; }).join('|');
    var j = await getJSON(api('/api/stock-news', { q: q, n: n || 3 }), 25000);
    var out = {};
    Object.keys(j.items || {}).forEach(function (name) {
      out[name] = (j.items[name] || []).map(function (it) {
        var t = toneOf(it.title);
        return Object.assign({}, it, { tone: t.tone, why: t.why });
      });
      newsCache[name] = { at: Date.now(), items: out[name] };
    });
    return out;
  }
  function cachedNews(name) { return newsCache[name] || null; }

  global.MS.Quotes = {
    base: base, api: api, fetchQuotes: fetchQuotes, fetchIndices: fetchIndices, indices: indices,
    search: search, quoteOne: quoteOne, newsFor: newsFor, cachedNews: cachedNews,
    toneOf: toneOf, quotesCache: quotesCache
  };
})(window);
