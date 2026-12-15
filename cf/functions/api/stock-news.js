/**
 * 종목 뉴스 — Cloudflare Pages Function
 * =====================================
 *   GET /api/stock-news?q=삼성전자:005930|SK하이닉스:000660&n=3
 *   (코드는 없어도 됩니다: q=삼성전자|SK하이닉스)
 *   GET /api/stock-news?...&dbg=1   → 어느 곳에서 가져왔는지까지 표시
 *
 * 구글 뉴스 → 빙 뉴스 → 네이버 증권 뉴스 순으로 시도해 종목 이름으로 기사를 모읍니다. 키가 필요 없습니다.
 * 응답: { ok, at, items: { "삼성전자": [{title, link, source, at, timeLabel}] } }
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'public, max-age=300'
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)
  });
}

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&#x27;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function grab(block, tag) {
  const m = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(block);
  return m ? decode(m[1]) : '';
}

/* 빙 RSS 는 <News:Source>파이낸셜뉴스</News:Source> 로 언론사를 준다 */
function newsSource(block) {
  const m = /<News:Source[^>]*>([\s\S]*?)<\/News:Source>/i.exec(block);
  return m ? decode(m[1]) : '';
}

function timeLabel(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  if (diff < 0) return '';
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return min + '분 전';
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + '시간 전';
  const d = new Date(ts + 9 * 3600 * 1000);   /* 한국 시간 */
  return (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
}

async function fetchText(url, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept': 'application/rss+xml,application/xml,application/json,text/xml,*/*',
        'Accept-Language': 'ko-KR,ko;q=0.9'
      },
      signal: ctl.signal
    });
    if (!r.ok) throw new Error('upstream ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

function rssItems(xml, n) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) && out.length < n) {
    const b = m[1];
    let title = grab(b, 'title');
    const source = grab(b, 'source') || newsSource(b);
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -((' - ' + source).length));
    const link = grab(b, 'link');
    const at = Date.parse(grab(b, 'pubDate')) || 0;
    if (!title) continue;
    out.push({ title, link, source: source || '', at, timeLabel: timeLabel(at) });
  }
  return out;
}

async function google(name, n) {
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(name + ' 주가') + '&hl=ko&gl=KR&ceid=KR:ko';
  return rssItems(await fetchText(url), n);
}

async function bing(name, n) {
  const url = 'https://www.bing.com/news/search?q=' + encodeURIComponent(name + ' 주가') + '&format=RSS&setmkt=ko-KR';
  return rssItems(await fetchText(url), n);
}

/* 네이버 증권이 종목에 붙여 주는 기사(코드가 있을 때만) */
async function naver(code, n) {
  const url = 'https://m.stock.naver.com/api/news/stock/' + encodeURIComponent(code) + '?pageSize=' + Math.max(n * 3, 9);
  const txt = await fetchText(url);
  const j = JSON.parse(txt);
  const list = [];
  (Array.isArray(j) ? j : []).forEach(blk => {
    (blk.items || []).forEach(it => {
      const t = String(it.titleFull || it.title || '');
      if (!t) return;
      let at = 0;
      const d = String(it.datetime || '');
      if (d.length >= 12) at = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10) - 9, +d.slice(10, 12));
      list.push({ title: decode(t), link: String(it.mobileNewsUrl || ''), source: String(it.officeName || ''), at, timeLabel: timeLabel(at) });
    });
  });
  list.sort((a, b) => b.at - a.at);
  return list.slice(0, n);
}

/* 여러 곳에 동시에 물어보고 가장 먼저 결과가 온 곳을 쓴다 */
function firstNonEmpty(tasks) {
  return new Promise((resolve) => {
    let pending = tasks.length, settled = false;
    if (!pending) return resolve(null);
    tasks.forEach((t) => {
      t.fn().then((items) => {
        if (settled) return;
        if (items && items.length) { settled = true; resolve({ via: t.via, items }); return; }
        if (--pending === 0) { settled = true; resolve(null); }
      }).catch(() => {
        if (settled) return;
        if (--pending === 0) { settled = true; resolve(null); }
      });
    });
  });
}

export async function onRequest(context) {
  const req = context.request;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  const raw = String(u.searchParams.get('q') || '').trim();
  const n = Math.min(6, Math.max(1, Number(u.searchParams.get('n')) || 3));
  const dbg = u.searchParams.get('dbg') === '1';
  const entries = raw.split('|').map(s => s.trim()).filter(Boolean).slice(0, 6).map(s => {
    const p = s.split(':');
    return { name: (p[0] || '').trim(), code: (p[1] || '').trim() };
  });
  if (!entries.length) return json({ ok: false, error: 'q(종목명)를 넣어 주세요' }, 400);

  const items = {}, meta = [];
  await Promise.allSettled(entries.map(async (e) => {
    const main = await firstNonEmpty([
      { via: 'bing', fn: async () => bing(e.name, n) },
      { via: 'google', fn: async () => google(e.name, n) }
    ]);
    if (main) {
      items[e.name] = main.items;
      meta.push({ name: e.name, via: main.via, count: main.items.length });
      return;
    }
    meta.push({ name: e.name, via: 'bing+google', count: 0 });
    if (e.code) {
      try {
        const got = await naver(e.code, n);
        items[e.name] = got;
        meta.push({ name: e.name, via: 'naver', count: got.length });
        return;
      } catch (err) {
        meta.push({ name: e.name, via: 'naver', error: String((err && err.message) || err) });
      }
    }
    items[e.name] = [];
  }));
  const out = { ok: true, at: Date.now(), items };
  if (dbg) out.meta = meta;
  return json(out);
}
