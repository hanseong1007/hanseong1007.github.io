/**
 * 주식 시세·지수·종목 검색 — Cloudflare Pages Function
 * ====================================================
 * 네이버 금융의 공개 시세 자료를 그대로 받아 JSON 으로 돌려줍니다. 키가 필요 없습니다.
 *
 *   GET /api/stock-quote?codes=005930,000660   종목 시세(여러 개, 쉼표)
 *   GET /api/stock-quote?indices=1             코스피·코스닥·원/달러·나스닥
 *   GET /api/stock-quote?q=삼성                 종목 이름으로 코드 찾기
 *
 * 개인정보는 다루지 않고, 무엇을 조회했는지도 저장하지 않습니다.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'public, max-age=15'
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)
  });
}

function num(v) {
  const n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

async function getText(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json,text/plain,*/*', 'Referer': 'https://m.stock.naver.com/' },
      signal: ctl.signal
    });
    if (!r.ok) throw new Error('upstream ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

async function getJSON(url, ms) {
  const txt = await getText(url, ms);
  return JSON.parse(txt);
}

function quoteFrom(x) {
  const price = num(x.closePrice);
  const change = num(x.compareToPreviousClosePrice);
  return {
    code: String(x.itemCode || x.reutersCode || ''),
    name: String(x.stockName || x.indexName || ''),
    price,
    change,
    changePct: num(x.fluctuationsRatio),
    prevClose: price - change,
    open: num(x.openPrice),
    high: num(x.highPrice),
    low: num(x.lowPrice),
    volume: num(x.accumulatedTradingVolume),
    market: (x.stockExchangeType && (x.stockExchangeType.nameKor || x.stockExchangeType.name)) || '',
    status: String(x.marketStatus || ''),
    at: Date.parse(x.localTradedAt || '') || Date.now()
  };
}

async function quotes(codes) {
  /* 종목코드는 숫자 6자리뿐 아니라 알파벳이 섞인 신종목 코드도 있다(채비 0011T0, ACE K반도체TOP2+ 0210A0) */
  const list = codes.split(',').map(s => s.trim()).filter(s => /^[0-9A-Za-z]{6}$/.test(s)).slice(0, 20);
  if (!list.length) return { ok: true, quotes: [], missing: [] };
  const url = 'https://polling.finance.naver.com/api/realtime/domestic/stock/' + list.join(',');
  const j = await getJSON(url);
  const out = (j.datas || []).map(quoteFrom).filter(q => q.code);
  const got = new Set(out.map(q => q.code));
  return { ok: true, at: Date.now(), quotes: out, missing: list.filter(c => !got.has(c)) };
}

async function indices() {
  const out = [];
  const jobs = [
    (async () => {
      const j = await getJSON('https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI');
      const d = (j.datas || [])[0];
      if (d) out.push({ key: 'kospi', name: '코스피', value: String(d.closePrice), change: num(d.compareToPreviousClosePrice), changePct: num(d.fluctuationsRatio) });
    })(),
    (async () => {
      const j = await getJSON('https://polling.finance.naver.com/api/realtime/domestic/index/KOSDAQ');
      const d = (j.datas || [])[0];
      if (d) out.push({ key: 'kosdaq', name: '코스닥', value: String(d.closePrice), change: num(d.compareToPreviousClosePrice), changePct: num(d.fluctuationsRatio) });
    })(),
    (async () => {
      const j = await getJSON('https://api.stock.naver.com/marketindex/exchange/FX_USDKRW');
      const d = j.exchangeInfo || {};
      if (d.closePrice) out.push({ key: 'usdkrw', name: '원/달러', value: String(d.closePrice), change: num(d.fluctuations), changePct: num(d.fluctuationsRatio) });
    })(),
    (async () => {
      const j = await getJSON('https://polling.finance.naver.com/api/realtime/worldstock/index/.IXIC');
      const d = (j.datas || [])[0];
      if (d) out.push({ key: 'nasdaq', name: '나스닥', value: String(d.closePrice), change: num(d.compareToPreviousClosePrice), changePct: num(d.fluctuationsRatio) });
    })()
  ];
  await Promise.allSettled(jobs);
  return { ok: true, at: Date.now(), indices: out };
}

async function search(q) {
  const key = String(q || '').trim();
  if (!key) return { ok: true, found: [] };
  const jobs = [
    getJSON('https://m.stock.naver.com/api/stocks/marketValue/KOSPI?page=1&pageSize=100'),
    getJSON('https://m.stock.naver.com/api/stocks/marketValue/KOSDAQ?page=1&pageSize=100')
  ];
  const results = await Promise.allSettled(jobs);
  const all = [];
  results.forEach(r => {
    if (r.status !== 'fulfilled' || !r.value) return;
    (r.value.stocks || []).forEach(s => all.push(s));
  });
  const digits = key.replace(/[^0-9]/g, '');
  const found = all.filter(s => (s.stockName || '').indexOf(key) >= 0 || (digits && String(s.itemCode).indexOf(digits) === 0))
    .slice(0, 15)
    .map(s => ({ code: String(s.itemCode), name: String(s.stockName), price: num(s.closePrice), pct: num(s.fluctuationsRatio), market: (s.stockExchangeType && s.stockExchangeType.nameKor) || '' }));
  /* 이름이 정확히 맞는 것을 앞으로 */
  found.sort((a, b) => (a.name === key ? -1 : 0) - (b.name === key ? -1 : 0));
  return { ok: true, found };
}

export async function onRequest(context) {
  const req = context.request;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  try {
    if (u.searchParams.get('indices')) return json(await indices());
    const q = u.searchParams.get('q');
    if (q) return json(await search(q));
    const codes = u.searchParams.get('codes');
    if (codes) return json(await quotes(codes));
    return json({ ok: false, error: 'codes 또는 q 또는 indices 를 넣어 주세요' }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e && e.message) || e) }, 502);
  }
}
