/* ============================================================
   제품영양성분 — data.js
   · 영양소 정의(국문 식약처 / 영문 FDA 기준치), 예시 제품, 환산·병합
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL;

  /* 기준치: 식약처 「1일 영양성문 기준치」(2022) / 미국 FDA Daily Value(2020) */
  var N = {
    kcal:        { ko: '열량',        en: 'Calories',           unit: 'kcal',    koDv: 0,    enDv: 0,    core: true },
    sodium:      { ko: '나트륨',      en: 'Sodium',             unit: 'mg',      koDv: 2000, enDv: 2300, core: true },
    carb:        { ko: '탄수화물',    en: 'Total Carbohydrate', unit: 'g',       koDv: 324,  enDv: 275,  core: true },
    sugar:       { ko: '당류',        en: 'Total Sugars',       unit: 'g',       koDv: 100,  enDv: 0,    core: true, indent: 1 },
    addedSugar:  { ko: '첨가당',      en: 'Added Sugars',        unit: 'g',    koDv: 0,    enDv: 50,   core: false, indent: 1 },
    fat:         { ko: '지방',        en: 'Total Fat',          unit: 'g',       koDv: 54,   enDv: 78,   core: true },
    transFat:    { ko: '트랜스지방',  en: 'Trans Fat',          unit: 'g',       koDv: 0,    enDv: 0,    core: true, indent: 1 },
    satFat:      { ko: '포화지방',    en: 'Saturated Fat',      unit: 'g',       koDv: 15,   enDv: 20,   core: true, indent: 1 },
    cholesterol: { ko: '콜레스테롤',  en: 'Cholesterol',        unit: 'mg',      koDv: 300,  enDv: 300,  core: true },
    protein:     { ko: '단백질',      en: 'Protein',            unit: 'g',       koDv: 55,   enDv: 50,   core: true },
    fiber:       { ko: '식이섬유',    en: 'Dietary Fiber',      unit: 'g',       koDv: 25,   enDv: 28,   core: false, indent: 1 },
    calcium:     { ko: '칼슘',        en: 'Calcium',            unit: 'mg',      koDv: 700,  enDv: 1300, core: false },
    iron:        { ko: '철',          en: 'Iron',               unit: 'mg',      koDv: 12,   enDv: 18,   core: false },
    potassium:   { ko: '칼륨',        en: 'Potassium',          unit: 'mg',      koDv: 3500, enDv: 4700, core: false },
    vitaminA:    { ko: '비타민 A',    en: 'Vitamin A',          unit: '㎍ RAE',  koDv: 700,  enDv: 900,  core: false },
    vitaminC:    { ko: '비타민 C',    en: 'Vitamin C',          unit: 'mg',      koDv: 100,  enDv: 90,   core: false },
    vitaminD:    { ko: '비타민 D',    en: 'Vitamin D',          unit: '㎍',      koDv: 10,   enDv: 20,   core: false },
    zinc:        { ko: '아연',        en: 'Zinc',               unit: 'mg',      koDv: 8.5,  enDv: 11,   core: false },
    magnesium:   { ko: '마그네슘',    en: 'Magnesium',          unit: 'mg',      koDv: 315,  enDv: 420,  core: false },
    phosphorus:  { ko: '인',          en: 'Phosphorus',         unit: 'mg',      koDv: 700,  enDv: 1250, core: false }
  };

  /* 입력 화면에 늘 보이는 기본 9가지 */
  var INPUT_KEYS = ['kcal', 'sodium', 'carb', 'sugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'];
  /* 선택 영양소(‘＋ 영양소 추가’ 목록) */
  var OPTIONAL_KEYS = ['fiber', 'calcium', 'iron', 'potassium', 'vitaminA', 'vitaminC', 'vitaminD', 'zinc', 'magnesium', 'phosphorus'];

  /* 표 순서 — 국문은 식약처 순서, 영문은 FDA 순서 */
  var KO_ORDER = ['sodium', 'carb', 'sugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein', 'fiber',
    'calcium', 'iron', 'potassium', 'vitaminA', 'vitaminC', 'vitaminD', 'zinc', 'magnesium', 'phosphorus'];
  /* 영문(FDA) 라벨 순서 — 사용자 원본 라벨 양식: 나트륨 → 탄수화물 → 지방 → 콜레스테롤 → 단백질 → 비타민·무기질 */
  var EN_ORDER = ['sodium', 'carb', 'fiber', 'sugar', 'addedSugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein',
    'vitaminD', 'calcium', 'iron', 'potassium', 'vitaminA', 'vitaminC', 'zinc', 'magnesium', 'phosphorus'];

  var LAYOUTS = {
    vertical:   { name: '세로 표준형', desc: '봉투·박스 뒷면', w: 60, h: 90 },
    horizontal: { name: '가로형',      desc: '납작한 파우치·라벨', w: 92, h: 56 },
    compact:    { name: '콤팩트형',    desc: '소형 스티커', w: 64, h: 46 }
  };

  function nz(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function s(v, max) { return String(v == null ? '' : v).slice(0, max || 300); }

  /* ---------- 예시 제품 ----------
     시각은 고정값을 쓴다. 기기를 새로 열 때마다 지금 시각으로 다시 만들면
     지운 예시 제품이 '더 최근 자료'로 되살아난다. */
  var SEED_AT = Date.UTC(2026, 0, 1, 0, 0, 0);
  function seedProducts() {
    return [
      {
        id: 'seed-laver', koName: '재래김', enName: 'Roasted Laver', category: '건어물',
        total: 20, unit: 'g', serving: 5, basis: '100g',
        n: { kcal: 530, sodium: 1600, carb: 40, sugar: 1, addedSugar: 0, fat: 38, transFat: 0, satFat: 5.5, cholesterol: 0, protein: 30, fiber: 25, calcium: 260 },
        custom: [],
        ingredientsKo: '재래김 100%(국산)', ingredientsEn: 'Roasted laver 100% (Korea)',
        allergenKo: '없음', allergenEn: 'None',
        storageKo: '직사광선을 피해 서늘한 곳에 보관하십시오.', storageEn: 'Store in a cool, dry place away from direct sunlight.',
        makerKo: '(주)경덕농수산', makerEn: 'Kyungdeok Fisheries Co., Ltd.',
        style: { layout: 'vertical', scale: 1, bg: 'white', border: 2, showName: true },
        updatedAt: SEED_AT + 3
      },
      {
        id: 'seed-anchovy', koName: '볶음멸치', enName: 'Roasted Anchovy', category: '건어물',
        total: 150, unit: 'g', serving: 10, basis: '100g',
        n: { kcal: 320, sodium: 1800, carb: 3, sugar: 0, addedSugar: 0, fat: 6, transFat: 0, satFat: 1.5, cholesterol: 120, protein: 55, calcium: 900 },
        custom: [],
        ingredientsKo: '멸치 100%(국산)', ingredientsEn: 'Anchovy 100% (Korea)',
        allergenKo: '멸치 함유', allergenEn: 'Contains anchovy',
        storageKo: '냉동 보관하거나 서늘한 곳에 밀봉 보관하십시오.', storageEn: 'Keep frozen or sealed in a cool place.',
        makerKo: '(주)경덕농수산', makerEn: 'Kyungdeok Fisheries Co., Ltd.',
        style: { layout: 'vertical', scale: 1, bg: 'white', border: 2, showName: true },
        updatedAt: SEED_AT + 2
      },
      {
        id: 'seed-squid', koName: '진미채', enName: 'Seasoned Dried Squid', category: '건어물',
        total: 200, unit: 'g', serving: 15, basis: '100g',
        n: { kcal: 300, sodium: 1500, carb: 20, sugar: 12, addedSugar: 9, fat: 3, transFat: 0, satFat: 0.8, cholesterol: 250, protein: 45 },
        custom: [],
        ingredientsKo: '오징어 85%(원양산), 설탕, 정제소금, 물엿', ingredientsEn: 'Squid 85%, sugar, refined salt, corn syrup',
        allergenKo: '오징어 함유', allergenEn: 'Contains squid',
        storageKo: '개봉 후 냉동 보관하십시오.', storageEn: 'Refrigerate or freeze after opening.',
        makerKo: '(주)경덕농수산', makerEn: 'Kyungdeok Fisheries Co., Ltd.',
        style: { layout: 'horizontal', scale: 1, bg: 'white', border: 2, showName: true },
        updatedAt: SEED_AT + 1
      }
    ];
  }

  /* ---------- 정규화 ---------- */
  function normalizeProduct(p) {
    var out = {
      id: s(p && p.id, 40) || C.uid('p'),
      koName: s(p && p.koName, 60),
      enName: s(p && p.enName, 80),
      category: s(p && p.category, 30),
      total: nz(p && p.total) || 100,
      unit: (p && p.unit) === 'ml' ? 'ml' : 'g',
      serving: nz(p && p.serving),
      basis: (p && p.basis) === 'total' ? 'total' : '100g',
      n: {},
      optional: [],
      custom: [],
      ingredientsKo: s(p && p.ingredientsKo, 400),
      ingredientsEn: s(p && p.ingredientsEn, 500),
      allergenKo: s(p && p.allergenKo, 200),
      allergenEn: s(p && p.allergenEn, 240),
      storageKo: s(p && p.storageKo, 240),
      storageEn: s(p && p.storageEn, 300),
      makerKo: s(p && p.makerKo, 80),
      makerEn: s(p && p.makerEn, 100),
      style: {
        layout: (p && p.style && LAYOUTS[p.style.layout]) ? p.style.layout : 'vertical',
        scale: Math.min(1.3, Math.max(0.8, nz(p && p.style && p.style.scale) || 1)),
        bg: (p && p.style && p.style.bg) === 'transparent' ? 'transparent' : 'white',
        border: Math.min(4, Math.max(0, Math.round(nz(p && p.style && p.style.border)))),
        showName: !(p && p.style && p.style.showName === false)
      },
      updatedAt: nz(p && p.updatedAt) || Date.now()
    };
    if (p && p.n && typeof p.n === 'object') {
      Object.keys(N).forEach(function (k) { if (p.n[k] != null && p.n[k] !== '') out.n[k] = nz(p.n[k]); });
    }
    if (p && Array.isArray(p.custom)) {
      out.custom = p.custom.slice(0, 12).map(function (c) {
        return {
          id: s(c && c.id, 30) || C.uid('c'),
          ko: s(c && c.ko, 40), en: s(c && c.en, 50),
          unit: s(c && c.unit, 10) || 'g',
          koDv: nz(c && c.koDv), enDv: nz(c && c.enDv)
        };
      }).filter(function (c) { return c.ko || c.en; });
      out.custom.forEach(function (c) {
        var key = 'c_' + c.id;
        if (p.n && p.n[key] != null && p.n[key] !== '') out.n[key] = nz(p.n[key]);
      });
    }
    if (p && Array.isArray(p.optional)) {
      out.optional = p.optional.filter(function (k) { return N[k]; }).slice(0, 12);
    }
    return out;
  }

  function normalizeState(st) {
    var base = C.emptyState();
    if (!st || typeof st !== 'object') return base;
    var out = { v: 1, products: [], tomb: {}, updatedAt: nz(st.updatedAt) };
    var seen = {};
    (Array.isArray(st.products) ? st.products : []).forEach(function (p) {
      var np = normalizeProduct(p);
      if (seen[np.id]) return;
      seen[np.id] = 1;
      out.products.push(np);
    });
    if (st.tomb && typeof st.tomb === 'object') {
      Object.keys(st.tomb).forEach(function (k) { out.tomb[k] = nz(st.tomb[k]); });
    }
    out.products = out.products.filter(function (p) { return !(out.tomb[p.id] && out.tomb[p.id] >= p.updatedAt); });
    out.products.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    return out;
  }

  /* 두 기기의 자료를 합친다 — 같은 제품은 더 최근 것을 쓰고, 지운 것은 지운 채로 둔다 */
  function mergeStates(a, b) {
    var A = normalizeState(a), B = normalizeState(b);
    /* 지운 기록은 더 최근 시각을 남긴다 — 오래된 기록이 새 삭제를 덮으면 지운 제품이 되살아난다 */
    var tomb = {};
    Object.keys(A.tomb).forEach(function (k) { tomb[k] = A.tomb[k]; });
    Object.keys(B.tomb).forEach(function (k) { tomb[k] = Math.max(tomb[k] || 0, B.tomb[k]); });
    var map = {};
    A.products.forEach(function (p) { map[p.id] = p; });
    B.products.forEach(function (p) {
      var cur = map[p.id];
      if (!cur || p.updatedAt > cur.updatedAt) map[p.id] = p;
    });
    var products = Object.keys(map).map(function (k) { return map[k]; })
      .filter(function (p) { return !(tomb[p.id] && tomb[p.id] >= p.updatedAt); });
    products.sort(function (x, y) { return y.updatedAt - x.updatedAt; });
    return { v: 1, products: products, tomb: tomb, updatedAt: Math.max(A.updatedAt, B.updatedAt) };
  }

  /* ---------- 환산 ---------- */
  function servingsOf(p) {
    if (!(p.serving > 0) || !(p.total > 0)) return 0;
    return p.total / p.serving;
  }
  /** p.basis('100g'|'total') 로 적힌 값을 'total' 기준으로 */
  function toTotal(p, v) {
    if (p.basis === '100g') return (Number(v) || 0) * (p.total / 100);
    return Number(v) || 0;
  }
  function fromTotal(p, v) {
    if (p.basis === '100g') return p.total > 0 ? (Number(v) || 0) * 100 / p.total : 0;
    return Number(v) || 0;
  }
  /** 기준 바꾸기 — fromBasis 의 값을 toBasis 로 (총 내용량은 p.total) */
  function convert(v, fromBasis, toBasis, total) {
    v = Number(v) || 0;
    if (fromBasis === toBasis) return v;
    var t = fromBasis === '100g' ? (total > 0 ? v * total / 100 : 0) : v;
    return toBasis === '100g' ? (total > 0 ? t * 100 / total : 0) : t;
  }
  /** 화면·라벨에 쓸 값 묶음 — basis: 'serving' | 'total' | '100g' */
  function valuesAt(p, basis) {
    var out = {}, fs = servingsOf(p);
    var mode = basis === 'serving' && !(fs > 0) ? 'total' : basis;
    Object.keys(N).forEach(function (k) {
      var t = toTotal(p, p.n[k]);
      var v;
      if (mode === 'serving') v = t / fs;
      else if (mode === '100g') v = (p.total > 0 ? t * 100 / p.total : 0);
      else v = t;
      out[k] = v;
    });
    (p.custom || []).forEach(function (c) {
      out['c_' + c.id] = valuesAt_dummy(p, c, mode, fs);
    });
    return { mode: mode, values: out };
  }
  function valuesAt_dummy(p, c, mode, fs) {
    /* custom 은 n['c_'+id] 에 같은 기준으로 저장돼 있다 */
    var t = toTotal(p, p.n['c_' + c.id]);
    if (mode === 'serving') return t / fs;
    if (mode === '100g') return p.total > 0 ? t * 100 / p.total : 0;
    return t;
  }

  /** 라벨에 그릴 줄 목록 (언어별) */
  function rowsFor(p, lang) {
    var order = lang === 'en' ? EN_ORDER : KO_ORDER;
    var rows = [];
    order.forEach(function (k) {
      var d = N[k];
      if (!d) return;
      var v = nz(p.n[k]);
      var isCore = (lang === 'en'
        ? ['sodium', 'carb', 'fiber', 'sugar', 'addedSugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'].indexOf(k) >= 0
        : ['sodium', 'carb', 'sugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'].indexOf(k) >= 0);
      if (!isCore && v <= 0) return;   /* 선택 영양소는 값이 있을 때만 */
      rows.push({
        key: k,
        ko: d.ko, en: d.en, unit: d.unit,
        indent: d.indent || 0,
        koDv: d.koDv, enDv: d.enDv,
        isKcal: k === 'kcal'
      });
    });
    (p.custom || []).forEach(function (c) {
      var v = nz(p.n['c_' + c.id]);
      if (v <= 0) return;
      rows.push({
        key: 'c_' + c.id, ko: c.ko || c.en, en: c.en || c.ko, unit: c.unit || 'g',
        indent: 0, koDv: c.koDv, enDv: c.enDv
      });
    });
    return rows;
  }

  function dvOf(row, lang) {
    return lang === 'en' ? nz(row.enDv) : nz(row.koDv);
  }

  global.NL.Data = {
    N: N, INPUT_KEYS: INPUT_KEYS, OPTIONAL_KEYS: OPTIONAL_KEYS,
    KO_ORDER: KO_ORDER, EN_ORDER: EN_ORDER, LAYOUTS: LAYOUTS,
    seedProducts: seedProducts, normalizeProduct: normalizeProduct, normalizeState: normalizeState,
    mergeStates: mergeStates, servingsOf: servingsOf, toTotal: toTotal, fromTotal: fromTotal, convert: convert,
    valuesAt: valuesAt, rowsFor: rowsFor, dvOf: dvOf
  };
})(window);
