/* ============================================================
   제품영양성분 — parse-ai.js
   📋 AI 텍스트 붙여넣기 자동 채우기 (완전 오프라인 · 바깥 통신 없음)

   ChatGPT·Gemini 등에서 복사한 영양성분표 글을 그대로 붙여넣으면
   제품명·기준량·영양성분 칸을 알아서 채운다.

   읽는 형식
   · 마크다운 표       | Sodium (나트륨) | 450mg | 20% |
   · 항목: 값          Sodium: 450mg / 나트륨: 450 mg
   · 항목 값(콜론 없이) 나트륨 450mg / Calories 370 kcal
   · 수치가 앞에 오는 표기 Includes 0g Added Sugars (첨가당)
   · 영문/국문 혼용     Saturated Fat (포화지방)

   지키는 규칙
   · % 기준치 열(3% · 50% · 160% · (20% DV))은 함량으로 읽지 않는다
   · 단위가 다르면 환산한다 — g↔mg, mg↔mcg(㎍), kJ→kcal
   · 기준: per 100g/100g당 → pasted 값을 100 g/ml 당 기준으로,
           1회 제공량 30g 처럼 1회 기준 → 그 제공량을 그대로 반영
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL;
  if (!C || !C.Data) return;
  var D = C.Data;

  var MASS_TO_G = { g: 1, mg: 0.001, mcg: 0.000001, kg: 1000 };
  var S = { last: null };

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o || {}, k); }
  function round3(v) { return Math.round(Number(v) * 1000) / 1000; }
  function r1(v) { return Math.round(Number(v) * 10) / 10; }

  /* ---------- 영양소 이름 별칭 (위에서부터 먼저 맞는 것) ---------- */
  var ALIASES = [
    ['addedSugar', /^(?:added\s+sugars?(?![a-z])|첨가\s*당)/i],
    ['transFat', /^(?:trans\s*-?\s*fats?(?![a-z])|트랜스\s*지방산?|트랜스\s*지방)/i],
    ['satFat', /^(?:saturat(?:ed|es?)\s*fats?(?![a-z])|sat\.?\s*fats?(?![a-z])|포화\s*지방산?|포화\s*지방)/i],
    ['fiber', /^(?:(?:total\s+)?dietary\s+fiber(?![a-z])|fiber(?![a-z])|식이\s*섬유)/i],
    ['sugar', /^(?:(?:total\s+)?sugars?(?![a-z])|of\s+which\s+sugars?(?![a-z])|(?:총\s*)?당류)/i],
    ['cholesterol', /^(?:cholesterol(?![a-z])|콜레스테롤)/i],
    ['sodium', /^(?:sodium(?![a-z])|나트륨)/i],
    ['potassium', /^(?:potassium(?![a-z])|칼륨)/i],
    ['calcium', /^(?:calcium(?![a-z])|칼슘)/i],
    ['iron', /^(?:iron(?![a-z])|철분|철(?=\s|\(|:|$))/i],
    ['magnesium', /^(?:magnesium(?![a-z])|마그네슘)/i],
    ['phosphorus', /^(?:phosphorus(?![a-z])|인(?=\s*\(|\s*[:：]|\s*$))/i],
    ['zinc', /^(?:zinc(?![a-z])|아연)/i],
    ['vitaminA', /^(?:vitamin\s*a(?![a-z])|비타민\s*a(?![a-z가-힣]))/i],
    ['vitaminC', /^(?:vitamin\s*c(?![a-z])|비타민\s*c(?![a-z가-힣]))/i],
    ['vitaminD', /^(?:vitamin\s*d(?![a-z])|비타민\s*d(?![a-z가-힣]))/i],
    ['kcal', /^(?:calories|calorie(?![a-z])|energy|kcal(?![a-z])|열량|칼로리|에너지)/i],
    ['protein', /^(?:proteins?(?![a-z])|단백질)/i],
    ['carb', /^(?:total\s+carbohydrates?(?![a-z])|carbohydrates?(?![a-z])|carbs?(?![a-z])|total\s+carb(?![a-z])|탄수화물)/i],
    ['fat', /^(?:total\s+fats?(?![a-z])|fats?(?![a-z])|총\s*지방|지방)/i]
  ];

  /* ---------- 글 정리 ---------- */
  function normText(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00a0\u2007\u202f\u200b\u2060\ufeff]/g, ' ')
      .replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); })
      .replace(/[．]/g, '.')
      .replace(/[：]/g, ':')
      .replace(/㎎/g, 'mg').replace(/㎍/g, 'mcg').replace(/㎖/g, 'ml').replace(/㎏/g, 'kg')
      .replace(/µg|μg/g, 'mcg').replace(/㎉/g, 'kcal');
  }
  function normLine(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }
  function stripBullet(s) {
    return String(s || '')
      .replace(/^\s*(?:[-–—•·*>]+|\d+[.)])\s*/, '')
      .replace(/^[*†‡]+\s*/, '')
      .replace(/[*†‡]+/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  /* ---------- 영양소 이름 판별 ---------- */
  function matchNutrient(name) {
    var t = String(name || '').replace(/[*†‡]+/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    var tries = [t];
    var noParen = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (noParen && noParen !== t) tries.push(noParen);
    var m, re = /\(([^)]*)\)/g;
    while ((m = re.exec(t))) { if (m[1] && m[1].trim()) tries.push(m[1].trim()); }
    for (var i = 0; i < tries.length; i++) {
      var s = tries[i].replace(/^(?:includes?|contains?|of\s+which)\s+/i, '').trim();
      if (!s) continue;
      for (var r = 0; r < ALIASES.length; r++) {
        if (ALIASES[r][1].test(s)) return ALIASES[r][0];
      }
    }
    return null;
  }

  /* ---------- 수치·단위 ---------- */
  var NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+)';
  var AMT_RE = new RegExp(NUM + '\\s*(kcal|kj|cal|mg|mcg|kg|g|%)' + '(?![a-z])', 'gi');
  var BARE_RE = /(?:^|[^\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/;

  /* % 기준치(비율)는 함량이 아니다 — 먼저 지운다 */
  function stripPercent(s) {
    return String(s || '')
      .replace(/\(\s*[^()]*?%[^()]*?\)/g, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*%\s*(?:DV\b|Daily\s*Value\*?|기준치)?/gi, ' ')
      .replace(/%\s*(?:Daily\s*Value\*?|DV\b)/gi, ' ')
      .replace(/\(\s*\)/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function parseAmtTokens(s) {
    var out = [], m;
    AMT_RE.lastIndex = 0;
    while ((m = AMT_RE.exec(s))) {
      if (m[2] === '%') continue;
      out.push({ v: parseFloat(String(m[1]).replace(/,/g, '')), u: m[2].toLowerCase() });
    }
    return out;
  }

  /* 함량을 영양소의 기본 단위로 환산 — g↔mg↔mcg, kJ→kcal */
  function convertToTarget(v, srcUnit, key) {
    var n = D.N[key];
    if (!n) return null;
    if (key === 'kcal') {
      if (srcUnit === 'kj') return v / 4.184;
      if (srcUnit === 'kcal' || srcUnit === 'cal' || !srcUnit) return v;
      return null;
    }
    if (srcUnit === 'kcal' || srcUnit === 'kj' || srcUnit === 'cal') return null;
    var tu = (n.unit === '㎍ RAE' || n.unit === '㎍') ? 'mcg' : n.unit;
    var su = srcUnit || tu;
    var sf = MASS_TO_G[su], tf = MASS_TO_G[tu];
    if (sf == null || tf == null) return null;
    return v * sf / tf;
  }

  /* 한 줄에서 영양성분 하나 읽기 — 없으면 null */
  function parseNutrientLine(line) {
    var s = normLine(line);
    if (!s) return null;
    s = stripBullet(s)
      .replace(/[·._]{3,}/g, ' ')
      .replace(/\s+/g, ' ').trim();
    /* 줄 앞에 붙은 기준 문구는 이름이 아니다: "100g 당 나트륨 450mg" */
    s = s.replace(/^(?:per\s*100\s*(?:g|ml)|100\s*(?:g|ml)\s*(?:당|기준)|1\s*회\s*(?:제공량|섭취량|분량)\s*(?:당|기준))\s*[:：\-]?\s*/i, '').trim();
    if (!s) return null;
    s = stripPercent(s);
    if (!s) return null;

    var amts = parseAmtTokens(s);
    var nameOnly = s.replace(AMT_RE, ' ').replace(/\s+/g, ' ').trim();
    var key = matchNutrient(nameOnly);
    if (!key) {
      /* "450 Sodium" 처럼 수치가 앞에 오는 표기 — 앞쪽 수치를 떼고 한 번 더 */
      var noNum = nameOnly.replace(/^\d+[.,\d]*\s*/, '').trim();
      if (noNum && noNum !== nameOnly) key = matchNutrient(noNum);
    }
    if (!key) return null;

    var amount = null;
    if (amts.length) amount = amts[0];
    else {
      /* 단위 없이 숫자만 있는 줄("Calories 370", "나트륨 450") — 영양소 기본 단위로 읽는다 */
      var bm = stripPercent(s).match(BARE_RE);
      if (bm) amount = { v: parseFloat(bm[1].replace(/,/g, '')), u: '' };
    }
    if (!amount) return null;

    var srcUnit = amount.u;
    if (!srcUnit) {
      var hint = (s.match(/\(\s*(kcal|kj|cal|mg|mcg|kg|g)\s*\)/i) || [])[1];
      if (hint) srcUnit = hint.toLowerCase();
    }
    var val = convertToTarget(amount.v, srcUnit, key);
    if (val == null || !isFinite(val)) return null;
    return { key: key, v: round3(val) };
  }

  /* ---------- 마크다운 표 한 줄 ---------- */
  function isTableSep(cells) {
    var any = false;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i].trim();
      if (!c) continue;
      any = true;
      if (!/^:?-{2,}:?$/.test(c) && !/^[-–—:=]+$/.test(c)) return false;
    }
    return any;
  }
  function isPctOnly(c) {
    c = String(c || '').trim();
    if (!c) return true;
    if (/^[-–—]$/.test(c)) return true;
    return /^[\d.,~<\s]*%\s*(?:DV\b|Daily\s*Value\*?|기준치|영양성분\s*기준치)?$/i.test(c);
  }
  function isHeaderRow(cells, line) {
    var first = (cells[0] || '').trim();
    if (matchNutrient(first)) return false;
    if (/^(?:nutrient|nutrients|항목|성분|영양소|영양성분|name|항\s*목)/i.test(first)) return true;
    return /(?:%?\s*daily\s*value|%\s*DV\b|%?\s*영양성분\s*기준치|기준치\s*비율|amount\s*per|함량)/i.test(line) && !/\d/.test(first);
  }
  function parseTableLine(line) {
    if (line.indexOf('|') < 0) return null;
    var cells = line.split('|').map(function (c) { return c.replace(/\s+/g, ' ').trim(); });
    if (cells.length && cells[0] === '') cells.shift();
    if (cells.length && cells[cells.length - 1] === '') cells.pop();
    if (!cells.length) return null;
    if (isTableSep(cells)) return null;
    if (isHeaderRow(cells, line)) return null;

    var nameCell = cells[0] || '';
    var amtCell = '', unitCell = '';
    for (var i = 1; i < cells.length; i++) {
      var c = cells[i];
      if (!c) continue;
      if (isPctOnly(c)) continue;
      var hasDigit = /\d/.test(c);
      var isPctText = /%/.test(c) && !/[a-z㎍µ]/i.test(c.replace(/%/g, ''));
      if (isPctText && isPctOnly(c)) continue;
      if (hasDigit && !amtCell) {
        amtCell = c;
        /* "| 나트륨 | 0.45 | g | 20% |" 처럼 단위가 따로 있는 열 */
        if (!/[a-z]/i.test(c.replace(/[\d.,\s]/g, '')) && cells[i + 1] && /^(kcal|kj|cal|mg|g|kg|mcg)$/i.test(cells[i + 1].trim())) {
          unitCell = cells[i + 1].trim();
        }
        continue;
      }
      break;
    }
    var one = nameCell + (amtCell ? ' ' + amtCell : '') + (unitCell ? ' ' + unitCell : '');
    return parseNutrientLine(one);
  }

  /* ---------- 제품명 ---------- */
  var NAME_RE = /^(?:product\s*name|english\s*name|name|제품명|품명|상품명|영문\s*제품명|영문명)\s*(?:\([^)]*\))?\s*[:：]\s*(.+)$/i;

  function trimNameProse(v) {
    var s = String(v || '').replace(/[*†‡]+$/g, '').trim();
    /* "Dried Pollack Strips 외에도 …" — 영문 이름 뒤 한글 설명은 자른다 */
    var m = s.match(/^(.*?[A-Za-z0-9\)\]])\s+[가-힣]/);
    if (m) s = m[1].trim();
    s = s.replace(/[.。]\s+.*$/, '');
    if (s.length > 80) s = s.slice(0, 80).trim();
    return s;
  }
  function parseNameLine(line) {
    var m = stripBullet(line).match(NAME_RE);
    if (!m) return null;
    var val = trimNameProse(m[1]);
    if (!val) return null;
    var res = { koName: '', enName: '', altName: '' };
    function isKo(x) { return /[가-힣]/.test(x); }
    var mm = val.match(/^([^\(\[]+?)\s*[\(\[]([^\)\]]+)[\)\]]\s*$/);
    var main = val, alt = '';
    if (mm) { main = mm[1].trim(); alt = mm[2].trim(); }
    if (isKo(main)) {
      res.koName = main.replace(/\s+/g, ' ').slice(0, 60);
      if (alt && !isKo(alt)) res.enName = alt.slice(0, 80);
    } else {
      res.enName = main.replace(/\s+/g, ' ').slice(0, 80);
      if (alt) {
        if (isKo(alt)) res.koName = alt.slice(0, 60);
        else res.altName = alt;
      }
    }
    return (res.koName || res.enName) ? res : null;
  }

  /* ---------- 중량 읽기 (Serving Size / 총 내용량) ---------- */
  var W_RE = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(ml|g|kg|oz\.?)(?![a-z])/i;
  function extractWeight(str) {
    if (!str) return null;
    var s = String(str);
    var pm = s.match(/[\(（]([^)）]+)[\)）]/);
    var cand = null;
    if (pm) cand = pm[1].match(W_RE);
    if (!cand) cand = s.match(W_RE);
    if (!cand) return null;
    var v = parseFloat(String(cand[1]).replace(/,/g, ''));
    var u = String(cand[2]).toLowerCase().replace('.', '');
    if (!(v > 0) || !isFinite(v)) return null;
    if (u === 'oz') return { v: r1(v * 28.3495), u: 'g' };
    if (u === 'kg') return { v: v * 1000, u: 'g' };
    return { v: v, u: (u === 'ml' ? 'ml' : 'g') };
  }
  var SERVING_KW = /(?:serving\s*siz(?:e|ing)|serving\s*amount|1\s*회\s*(?:제공량|섭취량|분량|제공\s*량)|1\s*회분\s*량)/i;
  function parseServing(line) {
    var s = stripBullet(line);
    var kw = s.match(SERVING_KW);
    if (!kw) return null;
    var rest = s.slice(kw.index + kw[0].length);
    if (!rest) return null;
    var pm = rest.match(/^\s*[\(（]([^)）]*)[\)）]/);
    if (pm) {
      var w = extractWeight(pm[1]);
      if (w) return w;
      var after = rest.slice(pm[0].length).trim();
      /* "1회 제공량(Serving Size)을 100g이 아닌 …" 같은 설명 문장은 제공량이 아니다 */
      if (/^[가-힣]/.test(after)) return null;
      rest = rest.slice(pm[0].length);
    }
    rest = rest.replace(/^\s*[:：=\-]?\s*/, '');
    if (!/^[\d(（]/.test(rest)) return null;
    rest = rest.split(/(?:총\s*내용량|net\s*(?:wt\.?|weight)|servings?\s*per|1\s*회\s*제공량)/i)[0];
    return extractWeight(rest);
  }
  var TOTAL_RE = /(?:총\s*내용량|내용량|net\s*(?:wt\.?|weight|content)|total\s*(?:weight|content))/i;
  function parseTotal(line) {
    var s = stripBullet(line);
    var m = s.match(TOTAL_RE);
    if (!m) return null;
    var rest = s.slice(m.index + m[0].length).replace(/^\s*[:：=\-]?\s*/, '');
    if (!/^[\d(（]/.test(rest)) return null;
    rest = rest.split(/(?:1\s*회|serving\s*siz|servings?\s*per)/i)[0];
    return extractWeight(rest);
  }
  function parseServingsPer(line) {
    var s = stripBullet(line);
    var m = s.match(/(?:servings?\s*per\s*(?:container|pack|package|bag|box)|총\s*(?:제공\s*)?횟수)/i);
    if (m) {
      var b = ((s.slice(0, m.index) || '') + ' ' + s.slice(m.index + m[0].length)).match(/(\d+(?:\.\d+)?)/);
      if (b) { var v = parseFloat(b[1]); if (v > 0) return v; }
      return 0;
    }
    var k = s.match(/(?:총\s*)?(\d+)\s*회\s*제공/);
    return k ? (parseFloat(k[1]) || 0) : 0;
  }

  /* ---------- 기준 문구 ---------- */
  var PER100_RE = /(?:per\s*100\s*(?:g|ml|gram)|100\s*(?:g|ml)\s*(?:당|기준)|per\s*100\b)/i;
  var PERSERV_RE = /(?:per\s*serv(?:ing)?\b|amount\s+per\s+serv|nutrients?\s+per\s+serv|1\s*회\s*(?:제공량|섭취량|분량)\s*(?:당|기준)|1\s*회\s*제공량\s*\([^)]*\)\s*당)/i;

  /* ---------- 본문 파싱 ---------- */
  function parse(text) {
    var src = normText(text);
    var lines = src.split('\n');
    var out = {
      ok: false, koName: '', enName: '', altName: '',
      serving: 0, total: 0, unit: '', unitSet: false,
      basis: '100g', per: '100g', servingsPer: 0,
      n: {}, keys: [], count: 0
    };
    var per100 = false, perServing = false;
    var servingW = null, totalW = null, servingsPer = 0;
    var nameTaken = false;
    var literal = {};

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (!raw || !raw.trim()) continue;
      var line = normLine(raw);

      if (PER100_RE.test(line)) per100 = true;
      if (PERSERV_RE.test(line)) perServing = true;

      if (!nameTaken) {
        var nm = parseNameLine(line);
        if (nm) {
          nameTaken = true;
          if (nm.koName && !out.koName) out.koName = nm.koName;
          if (nm.enName && !out.enName) out.enName = nm.enName;
          if (nm.altName && !out.altName) out.altName = nm.altName;
        }
      }

      if (!servingW) { var sv = parseServing(line); if (sv) servingW = sv; }
      if (!totalW) { var tt = parseTotal(line); if (tt) totalW = tt; }
      if (!servingsPer) { var sp = parseServingsPer(line); if (sp > 0) servingsPer = sp; }

      var got = (line.indexOf('|') >= 0) ? parseTableLine(line) : parseNutrientLine(line);
      if (got) {
        literal[got.key] = got.v;
        if (out.keys.indexOf(got.key) < 0) out.keys.push(got.key);
      }
    }

    /* "황태채(Dried Pollack Strips)" 처럼 안내문에 영문명과 함께 적힌 국문 이름 찾기 */
    if (!out.koName && out.enName) {
      try {
        var enPat = out.enName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
        var km = src.match(new RegExp('(?:^|[^가-힣])([가-힣]{2,12})\\s*[\\(（\\[]\\s*' + enPat + '\\s*[\\)）\\]]', 'i'));
        if (km) out.koName = km[1];
      } catch (e) {}
    }

    var n = {};
    out.keys.forEach(function (k) { n[k] = literal[k]; });

    var servingGiven = servingW ? servingW.v : 0;
    var totalGiven = totalW ? totalW.v : 0;
    if (servingW && servingW.u) { out.unit = servingW.u; out.unitSet = true; }
    else if (totalW && totalW.u) { out.unit = totalW.u; out.unitSet = true; }

    /* 기준 판단
       · per 100g / 100g당 → 100 g/ml 당 기준 그대로
       · per serving / 1회 제공량이 100이 아님 → 1회 기준 값
         (총 내용량이 함께 있고 1회보다 크면 100 g/ml 당 값으로 환산해 기준을 맞춘다) */
    var basis = '100g', per = '100g', servOut = 0, totalOut = 0;
    if (per100) {
      basis = '100g'; per = '100g';
      servOut = servingGiven; totalOut = totalGiven;
    } else if (perServing || (servingGiven > 0 && Math.abs(servingGiven - 100) > 0.001)) {
      if (servingGiven > 0 && totalGiven > 0 && Math.abs(totalGiven - servingGiven) > 0.001) {
        Object.keys(n).forEach(function (k) { n[k] = round3(n[k] * 100 / servingGiven); });
        basis = '100g'; per = '100g';
        servOut = servingGiven; totalOut = totalGiven;
      } else {
        basis = 'total'; per = 'serving';
        servOut = servingGiven;
        totalOut = servingGiven > 0 ? servingGiven : 0;
      }
    } else {
      basis = '100g'; per = '100g';
      servOut = servingGiven; totalOut = totalGiven;
    }

    out.n = n;
    out.basis = basis;
    out.per = per;
    out.serving = servOut;
    out.total = totalOut;
    out.servingsPer = servingsPer;
    out.count = out.keys.length;
    out.ok = out.count > 0;
    return out;
  }

  /* ---------- 요약 문구 ---------- */
  function unitOf(r) { return r && r.unit === 'ml' ? 'ml' : 'g'; }
  function basisLabel(r) {
    if (r.basis === '100g') return '100 ' + unitOf(r) + ' 당';
    if (r.per === 'serving' && r.serving > 0) return '1회 제공량 ' + r1(r.serving) + ' ' + unitOf(r) + ' 기준';
    return '총 내용량 기준';
  }
  function summaryChips(r) {
    var chips = [];
    var nm = [];
    if (r.koName) nm.push(r.koName);
    if (r.enName && r.enName !== r.koName) nm.push(r.enName);
    if (nm.length) chips.push({ label: '제품명', value: nm.join(' / ') });
    chips.push({ label: '기준', value: basisLabel(r) });
    chips.push({ label: '영양성분', value: r.count + '개 항목 반영됨' });
    return chips;
  }
  function summaryText(r) {
    return summaryChips(r).map(function (c) { return c.label + ' ' + c.value; }).join(' · ');
  }

  /* ============================================================
     화면(편집 탭) — 붙여넣기 칸 · 자동 채우기 · 비우기 · 요약 배지
     ============================================================ */
  function el(id) { return global.document ? global.document.getElementById(id) : null; }

  function showSummary(r) {
    var box = el('paSummary');
    if (!box) return;
    var chips = summaryChips(r).map(function (c) {
      return '<span class="pa-chip">' + C.esc(c.label) + ' <b>' + C.esc(c.value) + '</b></span>';
    }).join('');
    box.className = 'pa-summary ok';
    box.innerHTML = '<div class="pa-sum-head">✅ 자동 채우기 완료</div>' +
      '<div class="pa-chips">' + chips + '</div>' +
      '<div class="pa-sum-note">% 기준치 열은 빼고 함량만 채웠어요. 필요하면 아래 영양성분 칸에서 고쳐 주세요.</div>';
    box.hidden = false;
  }
  function showMsg(msg, isErr) {
    var box = el('paSummary');
    if (!box) return;
    box.className = 'pa-summary' + (isErr ? ' err' : '');
    box.innerHTML = C.esc(msg);
    box.hidden = false;
  }

  var CORE_CHECK = ['kcal', 'sodium', 'carb', 'sugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'];
  function hasValues(d) {
    return CORE_CHECK.some(function (k) { return Number(d && d.n && d.n[k]) > 0; });
  }

  /** 파싱 결과를 편집 중인 제품(draft)에 반영한다 */
  function applyParsed(r) {
    var UI = global.NL.UI;
    if (!UI || !UI.draft || !r) return;
    UI.applyDraft(function (dr) {
      if (r.koName) dr.koName = r.koName;
      if (r.enName) dr.enName = r.enName;
      if (!dr.koName && r.enName) dr.koName = r.enName;
      if (r.unitSet) dr.unit = (r.unit === 'ml' ? 'ml' : 'g');
      if (r.serving > 0) dr.serving = r.serving;
      if (r.total > 0) dr.total = r.total;
      dr.basis = (r.basis === '100g') ? '100g' : 'total';

      dr.n = dr.n || {};
      D.INPUT_KEYS.forEach(function (k) {
        dr.n[k] = has(r.n, k) ? r.n[k] : 0;
      });
      /* 선택 영양소 + 첨가당(영문 라벨용) — 붙여넣은 글에 있으면 보이고 고칠 수 있게 */
      var opts = D.OPTIONAL_KEYS.concat(['addedSugar']);
      dr.optional = (dr.optional || []).slice();
      opts.forEach(function (k) {
        var idx = dr.optional.indexOf(k);
        if (has(r.n, k)) {
          dr.n[k] = r.n[k];
          if (idx < 0) dr.optional.push(k);
        } else {
          if (idx >= 0) dr.optional.splice(idx, 1);
          delete dr.n[k];
        }
      });
    });
  }

  async function runFill() {
    var ta = el('paText');
    if (!ta) return;
    var txt = ta.value;
    if (!txt || !txt.trim()) {
      showMsg('붙여넣은 글이 없어요. AI가 알려준 영양성분표를 붙여넣어 주세요.', true);
      try { ta.focus(); } catch (e) {}
      return;
    }
    var r = parse(txt);
    if (!r.ok) {
      showMsg('영양성분을 찾지 못했어요. 마크다운 표나 ‘나트륨 450mg’ 같은 줄이 들어 있는지 확인해 주세요.', true);
      return;
    }
    var UI = global.NL.UI;
    if (!UI || !UI.draft) return;
    if (hasValues(UI.draft)) {
      var ok = await UI.confirmBox('붙여넣은 값으로 바꿀까요?',
        '지금 적어 둔 영양성분이 붙여넣은 값으로 바뀝니다.', '채우기');
      if (!ok) return;
    }
    applyParsed(r);
    S.last = r;
    showSummary(r);
    UI.toast('붙여넣은 글에서 영양성분 ' + r.count + '개를 채웠어요');
    var nut = el('nutInputs');
    if (nut && nut.scrollIntoView) {
      try { nut.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { nut.scrollIntoView(); }
    }
  }

  function clearAll() {
    var ta = el('paText');
    if (ta) ta.value = '';
    var box = el('paSummary');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    S.last = null;
    if (global.NL.UI && global.NL.UI.toast) global.NL.UI.toast('붙여넣기 칸을 비웠어요');
  }

  function reset() {
    var ta = el('paText');
    if (ta) ta.value = '';
    var box = el('paSummary');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    S.last = null;
  }

  function toggleBody() {
    var body = el('paBody'), btn = el('paToggle');
    if (!body || !btn) return;
    var willHide = !body.hidden;
    body.hidden = willHide;
    btn.textContent = willHide ? '펼치기' : '접기';
    btn.setAttribute('aria-expanded', willHide ? 'false' : 'true');
  }

  function bind() {
    if (!global.document) return;
    var fill = el('paFill'), clear = el('paClear'), ta = el('paText'), tg = el('paToggle');
    if (fill) fill.addEventListener('click', runFill);
    if (clear) clear.addEventListener('click', clearAll);
    if (tg) tg.addEventListener('click', toggleBody);
    if (ta) ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runFill(); }
    });
  }

  if (global.document) {
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }

  global.NL.ParseAI = {
    parse: parse, apply: applyParsed, summaryText: summaryText, summaryChips: summaryChips,
    basisLabel: basisLabel, reset: reset, runFill: runFill, state: S, _matchNutrient: matchNutrient
  };
})(typeof window !== 'undefined' ? window : globalThis);
