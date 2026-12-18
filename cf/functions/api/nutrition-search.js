/* ============================================================
   /api/nutrition-search — 제품명으로 인터넷 식품영양성분 찾기
   제품영양성분 앱(nutrition-label)의 「🔍 인터넷 조회」가 부릅니다.

   · 1순위: 식약처 「K-FIND 식품영양성분 데이터베이스」
            (various.foodsafetykorea.go.kr — 공개 누리집, 열쇠 필요 없음)
            가공식품·원재료성식품·음식의 100g(100ml)당 값을 그대로 받아 옵니다.
   · 2순위: USDA FoodData Central (DEMO_KEY) — 영문 제품·수입 식품용
   · 값은 앱 기준(kcal·mg·g)으로 단위를 바꿔 돌려줍니다.
   · 개인정보를 다루지 않고, 검색어도 저장하지 않습니다.
   · GitHub Pages(hanseong1007.github.io)에서도 부를 수 있게 CORS 를 엽니다.
   ============================================================ */

const KF = 'https://various.foodsafetykorea.go.kr';
const USDA = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

/* ---------- 우리 앱의 영양소 (js/data.js 와 같은 이름·단위) ---------- */
const KEYS = {
  kcal: 'kcal', sodium: 'mg', carb: 'g', sugar: 'g', fat: 'g',
  transFat: 'g', satFat: 'g', cholesterol: 'mg', protein: 'g',
  fiber: 'g', calcium: 'mg', iron: 'mg', potassium: 'mg',
  vitaminA: 'ug', vitaminC: 'mg', vitaminD: 'ug', zinc: 'mg',
  magnesium: 'mg', phosphorus: 'mg'
};
const OPTIONAL = ['fiber', 'calcium', 'iron', 'potassium', 'vitaminA', 'vitaminC', 'vitaminD', 'zinc', 'magnesium', 'phosphorus'];

/* K-FIND 영양성분 이름 → 앱 키 */
const KF_MAP = {
  '에너지': 'kcal', '열량': 'kcal',
  '나트륨': 'sodium',
  '탄수화물': 'carb',
  '당류': 'sugar',
  '지방': 'fat',
  '트랜스지방산': 'transFat', '트랜스지방': 'transFat',
  '포화지방산': 'satFat', '포화지방': 'satFat',
  '콜레스테롤': 'cholesterol',
  '단백질': 'protein',
  '식이섬유': 'fiber',
  '칼슘': 'calcium',
  '철': 'iron',
  '칼륨': 'potassium',
  '비타민 A': 'vitaminA',
  '비타민 C': 'vitaminC',
  '비타민 D': 'vitaminD',
  '아연': 'zinc',
  '마그네슘': 'magnesium',
  '인': 'phosphorus'
};

/* USDA nutrientNumber → 앱 키 (100 g 기준 값) */
const USDA_MAP = {
  208: 'kcal', 268: 'kcal',
  307: 'sodium', 205: 'carb', 269: 'sugar', 204: 'fat',
  605: 'transFat', 606: 'satFat', 601: 'cholesterol', 203: 'protein',
  291: 'fiber', 301: 'calcium', 303: 'iron', 306: 'potassium',
  320: 'vitaminA', 401: 'vitaminC', 328: 'vitaminD', 309: 'zinc',
  304: 'magnesium', 305: 'phosphorus'
};

/* ---------- 작은 도구 ---------- */
function json(obj, status, extra) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      'Access-Control-Allow-Origin': '*'
    }, extra || {})
  });
}
function normUnit(u) {
  const s = String(u || '').trim();
  if (/^(㎉|kcal|cal|㎈)$/i.test(s)) return 'kcal';
  if (/^(㎎|mg)$/i.test(s)) return 'mg';
  if (/^(㎍|ug|µg|mcg)$/i.test(s)) return 'ug';
  return 'g';
}
/** 값을 앱 단위로 바꾼다 (예: 나트륨 0.05 g → 50 mg, 트랜스지방 13 ㎎ → 0.013 g) */
function convUnit(v, from, to) {
  const f = normUnit(from), t = normUnit(to);
  if (!isFinite(v)) return 0;
  if (f === t || t === 'kcal') return v;
  const toG = { g: 1, mg: 0.001, ug: 0.000001 };
  if (toG[f] != null && toG[t] != null) return v * toG[f] / toG[t];
  return v;
}
function round(v, d) {
  const p = Math.pow(10, d == null ? 2 : d);
  return Math.round(v * p) / p;
}

async function fetchText(url, opt, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 9000);
  try {
    const res = await fetch(url, Object.assign({}, opt, { signal: ctl.signal, redirect: 'follow' }));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally { clearTimeout(timer); }
}

/* ---------- 1. 식약처 K-FIND ---------- */
function kfindForm(q) {
  const p = new URLSearchParams();
  p.set('searchText', q);
  p.set('dbGrpCm', 'A');
  p.set('searchDetailMode', 'all');
  p.set('pagenum', '1');
  p.set('pagesize', '20');
  p.set('firstYn', 'N');
  p.set('impYn', '');
  p.set('searchOrderby', 'CAL');
  p.set('searchThrs', 'N');
  p.set('searchQc', '');
  p.set('searchHcln', '');
  p.set('searchReduct', '');
  p.set('pagingYn', '');
  return p.toString();
}

async function kfindSearch(q) {
  const txt = await fetchText(KF + '/nutrient/general/food/listJson.do', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'User-Agent': UA
    },
    body: kfindForm(q)
  }, 9000);
  const d = JSON.parse(txt);
  const list = (d && d.returnMap && d.returnMap.dataList) || [];
  const total = Number((d && d.paramMap && d.paramMap.totalListCnt) || list.length) || list.length;
  return { list: list, total: total };
}

function stripTags(html) {
  let s = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  return s.replace(/\s+/g, ' ');
}

/** K-FIND 상품 상세 페이지 → 100g(ml)당 영양성분 */
function parseKfindDetail(html) {
  const at = html.indexOf('영양성분 함량 기준량');
  if (at < 0) return null;
  const seg = stripTags(html.slice(at, at + 90000));

  const n = {};
  const re = /영양성분\s+([가-힣A-Za-z0-9()\/,·\s]{1,24}?)\s+[\d.]+\s*(?:g|ml)당\s*함량\s+([\d.]+)\s*(㎉|kcal|㎎|mg|g|㎍|ug|µg)/g;
  let m;
  while ((m = re.exec(seg)) !== null) {
    const ko = m[1].replace(/\s+/g, ' ').trim();
    const key = KF_MAP[ko];
    if (!key || n[key] != null) continue;
    const v = convUnit(parseFloat(m[2]), m[3], KEYS[key]);
    if (isFinite(v) && v >= 0 && v < 1000000) n[key] = round(v, key === 'kcal' ? 1 : 2);
  }

  const per = /영양성분 함량 기준량\s*([\d.]+)\s*(g|ml)/.exec(seg);
  const srv = /1회 섭취참고량\s*([\d.]+)\s*(g|ml)/.exec(seg);

  /* 쓸 만한 값이 하나도 없으면 버린다 */
  if (!Object.keys(n).length) return null;
  return {
    n: n,
    basis: per ? parseFloat(per[1]) : 100,
    basisUnit: per ? per[2] : 'g',
    serving: srv ? parseFloat(srv[1]) : 0,
    servingUnit: srv ? srv[2] : 'g'
  };
}

function kfindDetailUrl(it) {
  return KF + '/nutrient/general/food/detail.do?dbGrpCm=A&searchDetailMode=all&searchFoodCd=' +
    encodeURIComponent(it.foodCd) + '&searchRegionCd=' + encodeURIComponent(it.samplingRegionCd || 'ZZ') +
    '&searchMonthCd=' + encodeURIComponent(it.samplingMonthCd || 'AVG') + '&pagenum=1&pagesize=20';
}

async function kfindDetail(it) {
  const html = await fetchText(kfindDetailUrl(it), {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' }
  }, 9000);
  return parseKfindDetail(html);
}

/** 검색어와 얼마나 가까운 이름인지 (관련도순 위에 우리 기준을 얹는다) */
function scoreOf(it, q) {
  const qq = q.toLowerCase().replace(/\s+/g, '');
  const name = String(it.orderNm || it.foodNmKr || '').toLowerCase().replace(/\s+/g, '');
  const alt = String(it.foodNmKr || '').toLowerCase().replace(/\s+/g, '');
  let s = 0;
  if (name === qq || alt === qq) s += 100;
  else if (name.indexOf(qq) === 0 || alt.indexOf(qq) === 0) s += 60;
  else if (name.indexOf(qq) >= 0 || alt.indexOf(qq) >= 0) s += 25;
  else s -= 15;
  if (it.dbGrpNm === '가공식품') s += 8;         /* 라벨을 만드는 제품이라 우선 */
  if (it.dbGrpNm === '원재료성식품') s += 5;
  if (it.dbGrpNm === '음식') s -= 6;             /* 조리 음식은 뒤로 */
  const lq = qq.length;
  s -= Math.min(12, Math.abs(name.length - lq));
  return s;
}

async function fromKfind(q) {
  const found = await kfindSearch(q);
  if (!found.list.length) return { items: [], total: found.total, source: 'kfind' };

  const ranked = found.list.map((it, i) => ({ it: it, i: i, s: scoreOf(it, q) }))
    .sort((a, b) => (b.s - a.s) || (a.i - b.i))
    .slice(0, 7);

  const settled = await Promise.all(ranked.map(async (x) => {
    try {
      const d = await kfindDetail(x.it);
      if (!d) return null;
      return { rank: x.i, it: x.it, d: d };
    } catch (e) { return null; }
  }));

  const items = [];
  const seen = {};
  settled.forEach((r) => {
    if (!r || !r.d) return;
    const it = r.it;
    const name = it.orderNm || it.foodNmKr || '';
    const brand = it.makerNm || '';
    const n = r.d.n;
    /* 이름·제조사·주요 값이 같으면 같은 제품으로 본다 (영양소가 더 많은 쪽을 남긴다) */
    const fp = (name + '|' + brand + '|' + [n.kcal, n.sodium, n.carb, n.fat, n.protein].join('|')).toLowerCase();
    if (seen[fp] != null) {
      const cur = items[seen[fp]];
      if (Object.keys(n).length > Object.keys(cur.n).length) {
        cur.n = n;
        cur.has = OPTIONAL.filter((k) => n[k] != null);
        cur.key = it.foodCd;
        cur.url = kfindDetailUrl(it);
      }
      return;
    }
    seen[fp] = items.length;
    items.push({
      key: it.foodCd,
      name: name,
      nameEn: it.foodNmEn || '',
      brand: brand,
      category: it.groupNm || '',
      db: it.dbGrpNm || '',
      basis: r.d.basis,
      basisUnit: r.d.basisUnit,
      serving: r.d.serving,
      servingUnit: r.d.servingUnit,
      n: n,
      has: OPTIONAL.filter((k) => n[k] != null),
      source: '식약처 K-FIND',
      url: kfindDetailUrl(it)
    });
  });
  return { items: items, total: found.total, source: 'kfind' };   /* ranked 순서를 그대로 지킨다 */
}

/* ---------- 2. USDA FoodData Central (영문·수입 식품) ---------- */
async function fromUsda(q) {
  const url = USDA + '?api_key=DEMO_KEY&pageSize=8&dataType=' + encodeURIComponent('Foundation,SR Legacy,Branded') +
    '&query=' + encodeURIComponent(q);
  const txt = await fetchText(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } }, 9000);
  const d = JSON.parse(txt);
  const foods = (d && d.foods) || [];
  const items = [];
  foods.forEach((f) => {
    const raw = (f.foodNutrients || []).map((x) => ({
      num: Number(x.nutrientNumber || x.nutrientId),
      val: Number(x.value),
      unit: String(x.unitName || '')
    }));
    const n = {};

    /* 에너지 — 208(kcal)을 먼저, 없으면 268(kJ)을 4.184 로 나눠 kcal 로 */
    const e208 = raw.filter((r) => r.num === 208 && isFinite(r.val))[0];
    const e268 = raw.filter((r) => r.num === 268 && isFinite(r.val))[0];
    if (e208) n.kcal = round(/KJ/i.test(e208.unit) ? e208.val / 4.184 : e208.val, 1);
    else if (e268) n.kcal = round(e268.val / 4.184, 1);

    raw.forEach((x) => {
      const key = USDA_MAP[x.num];
      if (!key || key === 'kcal' || n[key] != null || x.num === 268) return;
      const v = convUnit(x.val, x.unit, KEYS[key]);
      if (isFinite(v) && v >= 0) n[key] = round(v, key === 'kcal' ? 1 : 2);
    });

    if (n.kcal == null && (n.carb != null || n.fat != null || n.protein != null)) {
      n.kcal = Math.round((n.carb || 0) * 4 + (n.fat || 0) * 9 + (n.protein || 0) * 4);   /* 열량이 없으면 탄·단·지로 계산 */
    }
    if (n.kcal == null && !n.sodium && !n.protein) return;      /* 값이 거의 없으면 버린다 */
    const desc = String(f.description || '').replace(/\s+/g, ' ').trim();
    items.push({
      key: 'usda-' + f.fdcId,
      name: desc,
      nameEn: desc,
      brand: f.brandOwner || f.brandName || '',
      category: (f.foodCategory || '') + (f.dataType ? ' · ' + f.dataType : ''),
      db: 'USDA',
      basis: 100,
      basisUnit: 'g',
      serving: 0,
      servingUnit: 'g',
      n: n,
      has: OPTIONAL.filter((k) => n[k] != null),
      source: 'USDA FoodData Central',
      url: 'https://fdc.nal.usda.gov/food-details/' + f.fdcId + '/nutrients'
    });
  });
  return { items: items.slice(0, 6), total: (d && d.totalHits) || items.length, source: 'usda' };
}

/* ---------- 손님 ---------- */
export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const q = String(url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
  const limit = Math.min(10, Math.max(1, Number(url.searchParams.get('limit')) || 6));

  if (!q) return json({ ok: false, error: '제품명을 입력해 주세요.', items: [] }, 400, CORS);
  if (q.length > 60) return json({ ok: false, error: '제품명이 너무 길어요.', items: [] }, 400, CORS);

  /* 같은 검색어는 10분 동안 캐시에서 (K-FIND 서버에 부담을 주지 않는다) */
  let cache = null, cacheKey = null;
  try {
    cache = caches.default;
    cacheKey = new Request('https://kdw-portal.pages.dev/__cache/nutrition-search?q=' + encodeURIComponent(q) + '&limit=' + limit, { method: 'GET' });
    const hit = await cache.match(cacheKey);
    if (hit) {
      const body = await hit.text();
      return new Response(body, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=600',
          'Access-Control-Allow-Origin': '*',
          'X-Cache': 'HIT'
        }
      });
    }
  } catch (e) { cache = null; }

  const warnings = [];
  let items = [], total = 0, source = 'kfind';
  const ascii = /[a-z]/i.test(q) && !/[\u3131-\uD7A3]/.test(q);   /* 영문 검색어면 USDA 자리를 남긴다 */

  /* 1순위 — 식약처 */
  try {
    const r = await fromKfind(q);
    items = ascii ? r.items.slice(0, Math.max(1, limit - 2)) : r.items;
    total = r.total; source = r.source;
  } catch (e) {
    warnings.push('식약처 DB 조회 실패: ' + (e && e.message ? e.message : '알 수 없는 오류'));
  }

  /* 2순위 — 영문 검색어면 USDA 도 본다 */
  if (items.length < limit && ascii) {
    try {
      const u = await fromUsda(q);
      u.items.forEach((it) => { if (items.length < limit) items.push(it); });
      if (!total) total = u.total;
      if (u.items.length && source === 'kfind') source = 'kfind+usda';
    } catch (e) {
      warnings.push('USDA 조회 실패: ' + (e && e.message ? e.message : '알 수 없는 오류'));
    }
  }

  items = items.slice(0, limit);

  const body = {
    ok: true,
    q: q,
    source: source,
    sourceName: source === 'usda' ? '미국 USDA FoodData Central' : '식약처 K-FIND 식품영양성분 DB',
    total: total,
    count: items.length,
    items: items,
    warnings: warnings,
    note: '값은 100 g(100 ml)당입니다. 실제 제품의 표시사항과 꼭 대조해 주세요.'
  };

  const text = JSON.stringify(body);
  if (cache && cacheKey) {
    try {
      await cache.put(cacheKey, new Response(text, {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=600' }
      }));
    } catch (e) { /* 캐시는 없어도 그만 */ }
  }
  return new Response(text, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      'Access-Control-Allow-Origin': '*'
    }
  });
}
