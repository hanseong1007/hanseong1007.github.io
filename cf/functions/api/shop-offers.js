/* ============================================================
   상품 하나의 판매처별 가격 — Cloudflare Pages Function
   GET /api/shop-offers?catalog=85468872

   · 에누리 가격비교의 공개 API 에서 이 상품을 파는 쇼핑몰별
     가격·배송비·적립·상품 페이지 주소를 모아 싼 순으로 돌려줍니다.
   · 쇼핑몰 이름으로 각 몰의 상품 주소를 만들어 주고, 만들 수 없는
     작은 몰은 에누리 상품 페이지로 보냅니다.
   ============================================================ */

const ENURI = 'https://mobile.enuri.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400'
};

function json(body, status, maxAge) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge === 0 ? 'no-store' : 'public, max-age=' + (maxAge || 600)
    }, CORS)
  });
}

function num(v) {
  const x = Number(String(v == null ? '' : v).replace(/[^0-9]/g, ''));
  return isNaN(x) ? 0 : x;
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/* 쇼핑몰 이름 + 상품번호 → 그 몰의 상품 페이지 주소 */
function mallUrl(shopName, goodsCode) {
  const s = String(shopName || '').replace(/\s+/g, '');
  const g = String(goodsCode || '').trim();
  if (!g) return '';
  if (s.indexOf('11번가') >= 0) return 'https://www.11st.co.kr/products/' + g;
  if (s.indexOf('G마켓') >= 0 || s.indexOf('지마켓') >= 0) return 'https://item.gmarket.co.kr/Item?goodscode=' + g;
  if (s.indexOf('옥션') >= 0) return 'https://itempage3.auction.co.kr/DetailView.aspx?itemno=' + g;
  if (s.indexOf('롯데ON') >= 0 || s.indexOf('롯데온') >= 0) return 'https://www.lotteon.com/p/product/' + g;
  if (s.indexOf('SSG') >= 0 || s.indexOf('신세계') >= 0) return 'https://www.ssg.com/item/itemView.ssg?itemId=' + g;
  if (s.indexOf('쿠팡') >= 0) return 'https://www.coupang.com/vp/products/' + g;
  if (s.indexOf('CJ온스타일') >= 0) return 'https://display.cjonstyle.com/p/item/' + g;
  if (s.indexOf('네이버') >= 0) return 'https://search.shopping.naver.com/search/all?query=' + encodeURIComponent(g);
  return '';
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const catalog = String(url.searchParams.get('catalog') || '').replace(/\D/g, '');
  if (!catalog) return json({ ok: false, error: 'catalog 를 넣어 주세요' }, 400, 0);

  let priceList = [];
  let total = 0;
  try {
    const res = await fetch(
      ENURI + '/api/product/catalog/price-comparison?catalogNo=' + catalog + '&pageNum=1',
      {
        headers: {
          'user-agent': UA,
          'accept': 'application/json, text/plain, */*',
          'accept-language': 'ko-KR,ko;q=0.9',
          'referer': 'https://mobile.enuri.com/catalog/' + catalog
        },
        cf: { cacheTtl: 600, cacheEverything: true }
      }
    );
    if (!res.ok) return json({ ok: false, error: '에누리 응답 ' + res.status, offers: [] }, 502, 0);
    const body = await res.json();
    const d = (body && body.data) || {};
    priceList = (d.data && Array.isArray(d.data.priceList)) ? d.data.priceList : [];
    total = num(d.total);
  } catch (e) {
    return json({ ok: false, error: '판매처 정보를 가져오지 못했어요', offers: [] }, 502, 0);
  }

  const fallback = ENURI + '/catalog/' + catalog;
  const byMail = new Map();
  for (const r of priceList) {
    if (!r) continue;
    const price = num(r.price);
    if (!price) continue;
    const shop = stripTags(r.shopName) || '판매처';
    const ship = num(r.deliveryPrice);
    const row = {
      mall: shop,
      price: price,
      ship: ship,
      shipText: ship > 0 ? '배송 ' + ship.toLocaleString('ko-KR') + '원' : '무료배송',
      total: price + ship,
      goodsCode: String(r.goodsCode || ''),
      name: stripTags(r.productName),
      points: (r.rewardInfo && num(r.rewardInfo.amount)) || 0,
      lowest: !!r.isLowestPrice,
      link: mallUrl(shop, r.goodsCode) || fallback
    };
    const key = shop;
    const prev = byMail.get(key);
    if (!prev || row.total < prev.total) byMail.set(key, row);
  }

  const offers = Array.from(byMail.values())
    .sort(function (a, b) { return a.total - b.total || a.price - b.price; })
    .slice(0, 12);

  return json({ ok: true, catalog: catalog, total: total, offers: offers, url: fallback }, 200, 600);
}
