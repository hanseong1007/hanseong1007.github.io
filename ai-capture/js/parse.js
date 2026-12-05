/* ============================================================
   ai-capture — parse.js
   카톡·문자 주문, 종이 발주서·거래명세서(OCR 글자)에서
   품목·규격·수량·단위·단가·금액·거래처·납기일을 뽑아낸다. (100% 브라우저 안, 무료)
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD;

  var UNITS = ['박스', '상자', '케이스', '세트', '봉지', '봉', '팩', '속', '마리', '근', '킬로', 'kg', 'KG', 'Kg',
               '개', '통', '병', '캔', '포', '망', '묶음', '장', '줄', '판', '구', '두', '미', 'ea', 'EA', '입', '매'];
  var UNIT_RE = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + UNITS.map(function (u) { return u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')(?![가-힣])');
  var KR_QTY = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
  var KR_QTY_RE = new RegExp('(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(' + UNITS.join('|') + ')');

  var MONEY_RE = /(\d[\d,]*(?:\.\d+)?(?:\s*[만천백억](?:\s*\d[\d,]*)?)+|\d{1,3}(?:,\d{3})+|\d+)\s*(원)?/g;

  /* 합계·머리글 등 품목이 아닌 줄 */
  var NOT_ITEM = /^(합\s*계|총\s*액|총\s*합|소\s*계|계\s*$|공급\s*가액?|부가\s*세|세\s*액|청구\s*금액|결제\s*금액|받을\s*금액|잔\s*액|입금|출금|배송비|운송료|착불|선불|현금|카드|계좌|은행|예금주|사업자|등록번호|대표|주소|전화|팩스|담당|발주일|거래일|납기일|일자|품명|품\s*목|수량|단가|금액|규격|순번|번호|no\.?|비고|인수자|공급자|공급받는자|상호|성명|연락처|휴대폰|납\s*기|배\s*송|입\s*고|출\s*고|거래\s*처|메\s*모|요\s*청\s*사\s*항)/i;
  /* 품목 이름 자리에 홀로 남으면 품목이 아닌 낱말 */
  var LABEL_ONLY = /^(납기|배송|입고|출고|거래처|담당|연락|전화|주소|일자|날짜|합계|총액|공급가|공급가액|부가세|세액|비고|메모|품명|품목|수량|단가|금액|규격|순번|번호|no|건수|금액계|주문|요청|발주|납품|출고일|납기일|배송일)$/i;;
  /* 날짜·연락처만 있는 줄은 품목이 아니다 */
  var DATE_LINE = /^(납\s*기|배\s*송|입\s*고|출\s*고|거래\s*일|발행\s*일|작성\s*일|일\s*자|날\s*짜|주\s*문\s*일|전\s*화|연\s*락\s*처)[^\n]*$/;
  var GREET = /(안녕하세요|안녕하십니까|수고|감사|고맙|부탁\s*드립|드립니다|올림|배상|문의|연락\s*주|확인\s*부탁|주문\s*드|주문합니다|내일\s*배송|배송\s*부탁)/;
  var PARTNER_TAIL = '(수산|상회|마트|유통|농산|식품|푸드|물산|상사|상점|도매|건어물|수협|조합|호텔|식당|급식|정육|청과|상사|상역|무역|식자재|반찬|분식|횟집|음식점|마을|가게|상점)';

  function moneyVal(tok) {
    var s = String(tok || '').replace(/[\s,]/g, '').replace(/원$/, '');
    if (!s) return null;
    if (/[만천백억]/.test(s)) {
      var total = 0, last = 0, m;
      var re = /(\d+(?:\.\d+)?)(억|만|천|백)/g;
      while ((m = re.exec(s))) {
        total += Number(m[1]) * ({ '억': 100000000, '만': 10000, '천': 1000, '백': 100 })[m[2]];
        last = re.lastIndex;
      }
      var rest = s.slice(last).replace(/[^0-9.]/g, '');
      if (rest) total += Number(rest);
      return total || null;
    }
    var n = Number(s.replace(/[^0-9.]/g, ''));
    return isNaN(n) ? null : n;
  }
  function scanMoney(text) {
    var out = [], m;
    MONEY_RE.lastIndex = 0;
    while ((m = MONEY_RE.exec(text))) {
      var raw = m[0];
      var val = moneyVal(m[1]);
      if (val == null) continue;
      /* '3kg' 처럼 단위가 붙은 수는 돈이 아니다 */
      var after = text.slice(MONEY_RE.lastIndex, MONEY_RE.lastIndex + 2);
      if (!m[2] && /^[가-힣]/.test(after) && !/^원/.test(after)) {
        if (new RegExp('^(' + UNITS.join('|') + ')').test(after)) continue;
      }
      out.push({ raw: raw, val: val, at: m.index, end: MONEY_RE.lastIndex });
    }
    return out;
  }
  function stripQty(line) {
    var q = null;
    var m = UNIT_RE.exec(line);
    if (m) {
      q = { qty: Number(m[1]), unit: m[2], text: m[0], at: m.index, end: m.index + m[0].length };
    } else {
      var m2 = KR_QTY_RE.exec(line);
      if (m2) {
        q = { qty: KR_QTY[m2[1]] || 1, unit: m2[2], text: m2[0], at: m2.index, end: m2.index + m2[0].length };
      }
    }
    return q;
  }
  function cleanName(s) {
    var t = String(s || '');
    t = t.replace(/^[\s\-•*·:：\d\).\[\]]+/, ' ');
    t = t.replace(/(주문|요청|부탁|드립니다|입니다|이요|주세요|좀|추가|각|씩|정도|입고|출고|발송|으로|해주|해\s*주|부탁해요|감사합니다|수고하세요)/g, ' ');
    t = t.replace(/[(){}\[\]]/g, ' ');
    t = t.replace(/[~/@|^*_=+<>"']/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    t = t.replace(/^[\-·:]+|[\-·:]+$/g, '').trim();
    return t;
  }
  function specOf(line) {
    var m = /[(\[]([^)\]]{1,14})[)\]]/.exec(line);
    if (m) return m[1].trim();
    var s = /(^|\s)(특|중|대|소|상|특품|중품|상품|1호|2호|3호|4호|5호)(\s|$)/.exec(line);
    if (s) return s[2];
    return '';
  }

  /* ---------- 한 줄 → 품목 ---------- */
  function parseLine(rawLine) {
    var line = String(rawLine || '').replace(/\u00a0/g, ' ').replace(/\t/g, ' ').trim();
    if (!line || line.length < 2) return null;
    if (DATE_LINE.test(line) && !UNIT_RE.test(line)) return null;
    if (NOT_ITEM.test(line) && !UNIT_RE.test(line)) return null;
    if (/^\d+[).]?\s*$/.test(line)) return null;

    var q = stripQty(line);
    var spec = specOf(line);
    /* 수량·규격을 뺀 나머지에서 돈을 찾는다 */
    var rest = line;
    if (q) rest = rest.slice(0, q.at) + ' '.repeat(q.text.length) + rest.slice(q.end);
    if (spec) rest = rest.replace('(' + spec + ')', ' '.repeat(spec.length + 2)).replace('[' + spec + ']', ' '.repeat(spec.length + 2));
    var monies = scanMoney(rest);
    var nums = monies.map(function (m) { return m.val; });

    /* 줄 앞의 순번(1, 2 …)은 돈이 아니다 */
    if (monies.length && monies[0].at <= 2 && monies[0].val <= 99 && !monies[0].raw.match(/원$/)) {
      monies = monies.slice(1);
      nums = monies.map(function (m) { return m.val; });
    }
    if (!q && !monies.length) return null;

    var name = rest;
    monies.forEach(function (m) { name = name.replace(m.raw, ' '); });
    name = cleanName(name);
    if (spec) name = cleanName(name.replace(new RegExp('(^|\\s)' + spec + '(\\s|$)'), ' '));
    if (!name || !/[가-힣A-Za-z]/.test(name)) return null;
    if (LABEL_ONLY.test(name.replace(/\s+/g, ''))) return null;
    if (NOT_ITEM.test(name) && name.length <= 6) return null;
    if (name.length > 40) name = name.slice(0, 40);

    var qty = q ? q.qty : null;
    var unit = q ? q.unit : '';
    var price = null, amount = null, guess = '';

    /* 숫자 두 개가 '단가 × 수량 = 금액' 으로 딱 맞으면 그걸 믿는다 (표·OCR 에서 수량이 빠져도 복구) */
    function pairFit(list) {
      var best = null;
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var a = Math.max(list[i], list[j]), p = Math.min(list[i], list[j]);
          if (p < 50 || a <= 0) continue;
          if (a % p !== 0) continue;
          var q2 = a / p;
          if (q2 < 1 || q2 > 9999) continue;
          if (!best || a > best.a) best = { q: q2, p: p, a: a };
        }
      }
      return best;
    }
    var fit = nums.length >= 2 ? pairFit(nums) : null;
    if (fit && (qty == null || fit.q === qty)) {
      qty = fit.q; price = fit.p; amount = fit.a;
      if (!q) guess = '수량 자동';
    } else if (nums.length >= 2) {
      amount = Math.max.apply(null, nums);
      price = Math.min.apply(null, nums);
      if (amount === price) price = null;
      if (qty == null && price) qty = Math.max(1, Math.round(amount / price));
    } else if (nums.length === 1) {
      /* 수량과 숫자 하나 → 보통 '수량 단가' 순서로 쓴다. 금액과 다르면 검수에서 바로 고칠 수 있게 표시 */
      price = nums[0];
      amount = Math.round(price * (qty || 1));
      guess = (qty && qty > 1) ? '단가로 읽음' : '';
    } else {
      price = null;
      amount = 0;
      guess = '금액 없음';
    }
    if (qty == null) qty = 1;
    if (!unit) unit = '개';
    return {
      name: name, spec: spec, qty: qty, unit: unit,
      price: price, amount: amount, guess: guess,
      raw: line
    };
  }

  /* ---------- 거래처 ---------- */
  function findPartner(lines, text) {
    var i, m;
    for (i = 0; i < lines.length; i++) {
      m = /(?:거래처|상호|업체|발주처|받는\s*곳|보내는\s*곳|납품처|주문처)\s*[:：]?\s*([가-힣A-Za-z0-9()&.\- ]{2,20})/.exec(lines[i]);
      if (m) return m[1].trim();
    }
    for (i = 0; i < lines.length; i++) {
      m = new RegExp('(?:저는|여기는|여기|이쪽은)?\\s*([가-힣A-Za-z0-9()&]{2,12}' + PARTNER_TAIL + ')(?:입니다|이에요|에서|측|드림|올림|입니다\\.)').exec(lines[i]);
      if (m) return m[1].trim();
    }
    for (i = 0; i < lines.length; i++) {
      m = new RegExp('^\\s*([가-힣A-Za-z0-9()&]{2,12}' + PARTNER_TAIL + ')\\s*(?:드림|올림|배상)?\\s*$').exec(lines[i]);
      if (m) return m[1].trim();
    }
    /* 명세서 머리글의 '공급받는자' 다음 줄 */
    for (i = 0; i < lines.length - 1; i++) {
      if (/공급\s*받는\s*자|받는\s*자/.test(lines[i])) {
        var cand = cleanName(lines[i + 1]).replace(/[0-9]/g, '').trim();
        if (cand && cand.length >= 2 && cand.length <= 16) return cand;
      }
    }
    m = new RegExp('([가-힣A-Za-z0-9()&]{2,12}' + PARTNER_TAIL + ')').exec(text);
    if (m) return m[1].trim();
    return '';
  }

  /* ---------- 날짜 ---------- */
  function fullDate(y, mo, d) {
    var dt = new Date(Number(y), Number(mo) - 1, Number(d));
    if (isNaN(dt.getTime())) return '';
    return dt.getFullYear() + '-' + KD.pad(dt.getMonth() + 1) + '-' + KD.pad(dt.getDate());
  }
  function nearDate(txt, base) {
    var t = String(txt || '');
    var m = /(20\d{2})[.\-\/년]\s*(\d{1,2})[.\-\/월]\s*(\d{1,2})/.exec(t);
    if (m) return fullDate(m[1], m[2], m[3]);
    m = /(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?![.\-\/\d])/.exec(t);
    if (m) {
      var y = Number(base.slice(0, 4));
      var d1 = fullDate(y, m[1], m[2]);
      if (d1 && KD.dayDiff(base, d1) < -180) d1 = fullDate(y + 1, m[1], m[2]);
      return d1;
    }
    m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(t);
    if (m) {
      var y2 = Number(base.slice(0, 4));
      var d2 = fullDate(y2, m[1], m[2]);
      if (d2 && KD.dayDiff(base, d2) < -180) d2 = fullDate(y2 + 1, m[1], m[2]);
      return d2;
    }
    if (/모레|모래/.test(t)) return KD.addDays(base, 2);
    if (/내일|명일/.test(t)) return KD.addDays(base, 1);
    if (/오늘|금일/.test(t)) return base;
    var wd = ['일', '월', '화', '수', '목', '금', '토'];
    var wm = /(이번\s*주|다음\s*주|차주)?\s*(월|화|수|목|금|토|일)\s*요일/.exec(t);
    if (wm) {
      var target = wd.indexOf(wm[2]);
      var baseD = KD.parseYmd(base) || new Date();
      var diff = (target - baseD.getDay() + 7) % 7;
      if (wm[1] && /다음/.test(wm[1])) diff = diff === 0 ? 7 : diff + (diff < 7 ? 0 : 0);
      if (/이번/.test(wm[1] || '')) diff = diff;
      if (diff === 0) diff = 0;
      return KD.addDays(base, diff);
    }
    return '';
  }
  function findDate(lines, text, base) {
    var i, m;
    for (i = 0; i < lines.length; i++) {
      if (/(거래\s*일|발행\s*일|작성\s*일|일\s*자|날짜|주문\s*일)/.test(lines[i])) {
        var d = nearDate(lines[i], base);
        if (d) return d;
      }
    }
    m = /(20\d{2})[.\-\/년]\s*(\d{1,2})[.\-\/월]\s*(\d{1,2})/.exec(text);
    if (m) return fullDate(m[1], m[2], m[3]);
    return '';
  }
  function findDue(lines, text, base) {
    var i;
    for (i = 0; i < lines.length; i++) {
      if (/(납기|납품|배송|입고|출고|도착|까지|발송)/.test(lines[i])) {
        var d = nearDate(lines[i], base);
        if (d) return d;
      }
    }
    var m = /(납기|배송|입고)[^\n]{0,16}?(\d{1,2}\s*[.\/\-]\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일|내일|모레)/.exec(text);
    if (m) return nearDate(m[2], base);
    return '';
  }

  /* ---------- 문서 ---------- */
  function parse(rawText, opts) {
    opts = opts || {};
    var base = opts.today || KD.todayStr();
    var text = String(rawText || '').replace(/\r/g, '');
    var lines = text.split('\n').map(function (s) { return s.replace(/\u00a0/g, ' ').trim(); }).filter(function (s) { return s.length > 0; });

    var kind = 'order';
    if (/(거래\s*명세서|명세표|세금\s*계산서|계산서|거래\s*내역서)/.test(text)) kind = 'statement';
    else if (/(발주서|주문서|납품\s*요청서)/.test(text)) kind = 'order';

    var partner = findPartner(lines, text);
    var date = findDate(lines, text, base) || base;
    var due = findDue(lines, text, base);

    /* 합계 줄 따로 뽑기 */
    var docSupply = null, docVat = null, docTotal = null;
    lines.forEach(function (ln) {
      var ms = scanMoney(ln);
      if (!ms.length) return;
      var v = ms[ms.length - 1].val;
      if (/공급\s*가액?/.test(ln) && docSupply == null) docSupply = v;
      else if (/(부가\s*세|세\s*액)/.test(ln) && docVat == null) docVat = v;
      else if (/(합\s*계|총\s*액|총\s*합|청구\s*금액|결제\s*금액)/.test(ln) && docTotal == null) docTotal = v;
    });

    var items = [];
    var notes = [];
    lines.forEach(function (ln) {
      var it = parseLine(ln);
      if (it) { items.push(it); return; }
      if (GREET.test(ln) || /[가-힣]/.test(ln)) {
        if (notes.length < 6 && !NOT_ITEM.test(ln) && ln.length <= 60) notes.push(ln);
      }
    });

    /* 명세서에 합계만 있고 품목이 없으면 그 한 줄을 품목으로 */
    if (!items.length && (docTotal || docSupply)) {
      items.push({ name: '합계 금액', spec: '', qty: 1, unit: '건', price: docSupply || docTotal, amount: docSupply || docTotal, guess: '합계만 있음', raw: '' });
    }

    /* 명세서 합계와 품목 합이 맞도록, '숫자 하나'로 읽은 줄을 금액으로 다시 해석해 본다 */
    function sumOf(list) { return list.reduce(function (a, it) { return a + (Number(it.amount) || 0); }, 0); }
    var target = docSupply != null ? docSupply : (docTotal != null && (kind === 'order') ? docTotal : null);
    if (target && items.length && Math.abs(sumOf(items) - target) > Math.max(10, target * 0.01)) {
      var alt = items.map(function (it) {
        if (it.guess !== '단가로 읽음' || !it.qty || it.qty < 2) return it;
        var o = Object.assign({}, it);
        var amt = it.price;
        o.amount = amt;
        o.price = Math.round(amt / it.qty);
        o.guess = '금액으로 읽음';
        return o;
      });
      if (Math.abs(sumOf(alt) - target) < Math.abs(sumOf(items) - target)) items = alt;
    }

    var sum = items.reduce(function (a, it) { return a + (Number(it.amount) || 0); }, 0);
    var warnings = [];
    var vatMode = (kind === 'statement' || docVat != null) ? 'excluded' : 'included';

    var supply, vat, total;
    if (vatMode === 'excluded') {
      supply = docSupply != null ? docSupply : sum;
      vat = docVat != null ? docVat : Math.round(supply * 0.1);
      total = docTotal != null ? docTotal : supply + vat;
    } else {
      supply = docSupply != null ? docSupply : sum;
      vat = 0;
      total = docTotal != null ? docTotal : supply;
    }
    if (docTotal != null && items.length && Math.abs((vatMode === 'excluded' ? supply + vat : supply) - docTotal) > 10) {
      warnings.push('문서에 적힌 합계(' + KD.won(docTotal) + ')와 품목 합계가 다릅니다. 수량·단가를 확인해 주세요.');
    }
    if (items.some(function (it) { return it.guess === '단가로 읽음'; })) {
      warnings.push('숫자 하나만 있는 줄은 단가로 읽었습니다(수량 × 단가). 금액이면 검수 표에서 ↔ 버튼으로 바꿔 주세요.');
    }    if (!partner) warnings.push('거래처 이름을 찾지 못했습니다. 검수 화면에서 골라 주세요.');
    if (!items.length) warnings.push('품목을 찾지 못했습니다. 사진이 흐리면 다시 찍거나 직접 입력해 주세요.');

    return {
      v: 1, kind: kind, partner: partner, date: date, due: due,
      items: items, supply: supply, vat: vat, total: total, vatMode: vatMode,
      docSupply: docSupply, docVat: docVat, docTotal: docTotal,
      notes: notes, warnings: warnings, raw: text, source: opts.source || 'text',
      parsedAt: Date.now()
    };
  }

  /* ---------- 카톡 정리본 ---------- */
  function kakaoText(doc, partnerName) {
    var d = doc || {};
    var name = partnerName || d.partner || '거래처';
    var out = [];
    out.push('[' + (d.kind === 'statement' ? '거래명세서 확인' : '발주 확인') + '] ' + name);
    if (d.date) out.push('거래일: ' + d.date + (d.due ? ' · 납기: ' + d.due : ''));
    out.push('');
    (d.items || []).forEach(function (it, i) {
      var nm = it.name + (it.spec ? '(' + it.spec + ')' : '');
      out.push((i + 1) + '. ' + nm + ' ' + KD.fmt(it.qty) + it.unit +
        (it.price != null ? ' × ' + KD.fmt(it.price) + '원' : '') +
        ' = ' + KD.fmt(it.amount) + '원');
    });
    out.push('');
    if (d.vatMode === 'excluded') {
      out.push('공급가액: ' + KD.won(d.supply));
      out.push('부가세: ' + KD.won(d.vat));
    }
    out.push('합계: ' + KD.won(d.total) + (d.vatMode === 'excluded' ? ' (부가세 포함)' : ''));
    if (d.notes && d.notes.length) {
      out.push('');
      out.push('메모: ' + d.notes.slice(0, 2).join(' / '));
    }
    out.push('');
    out.push('— 경덕농수산');
    return out.join('\n');
  }

  /* ---------- 문서 지문(중복 확인) ---------- */
  function fingerprint(doc) {
    var names = (doc.items || []).map(function (it) { return it.name; }).sort().join(',');
    return KD.simpleHash([doc.kind, doc.partner || '', doc.date || '', Math.round(doc.total || 0), names].join('|'));
  }
  /* 같은 거래처·같은 금액이 3일 안에 또 들어왔는지 */
  function findDuplicate(docs, doc) {
    var fp = doc.fp || fingerprint(doc);
    var t = KD.parseYmd(doc.date) ? KD.parseYmd(doc.date).getTime() : Date.now();
    for (var i = 0; i < (docs || []).length; i++) {
      var d = docs[i];
      if (d.fp && d.fp === fp) return d;
      if (d.partner && doc.partner && d.partner === doc.partner &&
          Math.round(d.total || 0) === Math.round(doc.total || 0) &&
          d.kind === doc.kind) {
        var dt = KD.parseYmd(d.date) ? KD.parseYmd(d.date).getTime() : 0;
        if (Math.abs(dt - t) <= 3 * 86400000) return d;
      }
    }
    return null;
  }

  global.KDParse = {
    parse: parse, parseLine: parseLine, moneyVal: moneyVal, scanMoney: scanMoney,
    kakaoText: kakaoText, fingerprint: fingerprint, findDuplicate: findDuplicate,
    nearDate: nearDate, findPartner: findPartner, cleanName: cleanName
  };
})(window);
