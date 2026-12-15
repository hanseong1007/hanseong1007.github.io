/**
 * 종목 뉴스 — Cloudflare Pages Function
 * =====================================
 *   GET /api/stock-news?q=삼성전자|SK하이닉스&n=3
 *
 * 구글 뉴스 검색 RSS(공개)에서 종목 이름으로 오늘 기사를 모아 돌려줍니다. 키가 필요 없습니다.
 * 응답: { ok, at, items: { "삼성전자": [{title, link, source, at, timeLabel}] } }
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'public, max-age=600'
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
    .trim();
}

function grab(block, tag) {
  const m = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(block);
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
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

async function feed(name, n) {
  const q = encodeURIComponent(name + ' 주가');
  const url = 'https://news.google.com/rss/search?q=' + q + '&hl=ko&gl=KR&ceid=KR:ko';
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  let xml = '';
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml,application/xml,text/xml,*/*' }, signal: ctl.signal });
    if (!r.ok) throw new Error('upstream ' + r.status);
    xml = await r.text();
  } finally { clearTimeout(t); }

  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) && items.length < n) {
    const b = m[1];
    let title = grab(b, 'title');
    const source = grab(b, 'source');
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -((' - ' + source).length));
    const link = grab(b, 'link');
    const at = Date.parse(grab(b, 'pubDate')) || 0;
    if (!title) continue;
    items.push({ title, link, source, at, timeLabel: timeLabel(at) });
  }
  return items;
}

export async function onRequest(context) {
  const req = context.request;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  const raw = String(u.searchParams.get('q') || '').trim();
  const n = Math.min(6, Math.max(1, Number(u.searchParams.get('n')) || 3));
  const names = raw.split('|').map(s => s.trim()).filter(Boolean).slice(0, 6);
  if (!names.length) return json({ ok: false, error: 'q(종목명)를 넣어 주세요' }, 400);
  const items = {};
  await Promise.allSettled(names.map(async (name) => {
    try { items[name] = await feed(name, n); } catch (e) { items[name] = []; }
  }));
  return json({ ok: true, at: Date.now(), items });
}
