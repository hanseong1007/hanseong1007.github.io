/* ============================================================
   실시간 상품 검색 API — Cloudflare Pages Function
   GET /api/shop-search?q=위닉스+제습기&page=1&limit=16
       (선택) &nid=네이버ClientID&nsec=네이버ClientSecret

   · 에누리(mobile.enuri.com)의 공개 검색 API 에서 실제 판매 중인
     상품명·최저가·이미지·상품 페이지 주소를 가져옵니다(키 필요 없음).
   · 네이버 검색 API 키를 함께 넘기면 네이버 쇼핑 결과(쿠팡·스마트스토어 등)도
     합쳐서 돌려줍니다.  키가 없어도 기본 검색은 항상 동작합니다.
   · 어디서든 부를 수 있게 CORS 를 열어 둡니다(개인용 조회 API, 개인정보 없음).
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
      'cache-control': maxAge === 0 ? 'no-store' : 'public, max-age=' + (maxAge || 300)
    }, CORS)
  });
}

function stripTags(s) {
  return String(s == null ? '' : s)
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function num(v) {
  const x = Number(String(v == null ? '' : v).replace(/[^0-9]/g, ''));
  return isNaN(x) ? 0 : x;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
  if (!q) return json({ ok: false, error: '검색어(q)를 넣어 주세요' }, 400, 0);

  const page = Math.max(1, Math.min(5, Number(url.searchParams.get('page') || 1) || 1));
  const limit = Math.max(4, Math.min(40, Number(url.searchParams.get('limit') || 16) || 16));
  const nid = String(url.searchParams.get('nid') || '').trim();
  const nsec = String(url.searchParams.get('nsec') || '').trim();

  const out = { ok: true, q, page, sources: [], items: [], total: 0, warnings: [] };

  /* ---------- 1) 에누리 가격비교 검색 (키 없이 동작) ---------- */
  try {
    const res = await fetch(
      ENURI + '/api/search/list?keyword=' + encodeURIComponent(q) + '&pageNum=' + page,
      {
        headers: {
          'user-agent': UA,
          'accept': 'application/json, text/plain, */*',
          'accept-language': 'ko-KR,ko;q=0.9',
          'referer': 'https://mobile.enuri.com/'
        },
        cf: { cacheTtl: 300, cacheEverything: true }
      }
    );
    if (!res.ok) {
      out.warnings.push('에누리 응답 ' + res.status);
    } else {
      const body = await res.json();
      const data = (body && body.data) || {};
      const rows = Array.isArray(data.items) ? data.items : [];
      out.total = num(data.total);
      let added = 0;
      for (const it of rows) {
        if (!it || it.isAd) continue;
        const link = String(it.link || '');
        const m = link.match(/\/catalog\/(\d+)/);
        const id = m ? m[1] : String(it.productId || '').replace(/\D/g, '');
        if (!id) continue;
        const thumb = it.thumbnail || {};
        out.items.push({
          src: 'enuri',
          id: id,
          title: stripTags(it.name),
          image: thumb.imageUrl || thumb.fallbackImageUrl || '',
          price: num(it.priceText),
          mall: '',
          mallCount: 0,
          ship: null,
          rating: (it.rating && it.rating.ratingValue) || null,
          reviews: (it.rating && it.rating.reviewCount) || null,
          url: ENURI + '/catalog/' + id,
          direct: ''
        });
        added++;
        if (added >= limit) break;
      }
      if (added) out.sources.push('enuri');
    }
  } catch (e) {
    out.warnings.push('에누리 연결 실패');
  }

  /* ---------- 2) 네이버 쇼핑 검색 (키를 넣었을 때만) ---------- */
  if (nid && nsec) {
    try {
      const res = await fetch(
        'https://openapi.naver.com/v1/search/shop.json?query=' + encodeURIComponent(q) +
          '&display=' + limit + '&start=' + ((page - 1) * limit + 1) + '&sort=asc',
        {
          headers: {
            'X-Naver-Client-Id': nid,
            'X-Naver-Client-Secret': nsec,
            'user-agent': UA
          }
        }
      );
      if (!res.ok) {
        out.warnings.push('네이버 API ' + res.status + (res.status === 401 ? ' (키를 확인해 주세요)' : ''));
      } else {
        const body = await res.json();
        const rows = Array.isArray(body.items) ? body.items : [];
        let added = 0;
        for (const it of rows) {
          const price = num(it.lprice);
          if (!price) continue;
          out.items.push({
            src: 'naver',
            id: 'n' + String(it.productId || it.link || ''),
            title: stripTags(it.title),
            image: String(it.image || '').replace(/^http:\/\//, 'https://'),
            price: price,
            mall: stripTags(it.mallName),
            mallCount: 0,
            ship: null,
            rating: null,
            reviews: null,
            url: String(it.link || ''),
            direct: String(it.link || '')
          });
          added++;
        }
        if (added) out.sources.push('naver');
      }
    } catch (e) {
      out.warnings.push('네이버 API 연결 실패');
    }
  }

  if (!out.items.length) {
    if (out.warnings.length) {
      return json({
        ok: false,
        q,
        error: '검색 서버가 잠시 응답하지 않았어요',
        warnings: out.warnings
      }, 502, 0);
    }
    return json({ ok: true, q, sources: [], items: [], total: 0, warnings: [] }, 200, 120);
  }

  return json(out, 200, 300);
}
