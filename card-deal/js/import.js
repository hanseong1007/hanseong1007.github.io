/* ============================================================
   카드할인 최저가 — import.js
   · 무료: 쇼핑몰 화면 글자를 붙여넣으면 규칙으로 가격·할인·카드혜택을 뽑는다
   · 선택: 내 Gemini 키(AQ.… / AIza…)로 상품 화면 캡처를 읽는다
   ============================================================ */
(function (global) {
  'use strict';
  var CD = global.CD;

  var AMOUNT = '([0-9][0-9,]{1,12})';
  function toNum(s) { return CD.num(String(s || '').replace(/[^0-9.]/g, '')); }

  var CARD_WORDS = ['신한', '삼성', '현대', '국민', 'KB', '롯데', '농협', 'NH', '우리', '하나', '카카오', '토스', '네이버', 'BC', '비씨', '기업', 'IBK', '수협', '우체국', '씨티'];

  function cardWordIn(text) {
    for (var i = 0; i < CARD_WORDS.length; i++) {
      var re = new RegExp(CARD_WORDS[i] + '\\s*카드?');
      if (re.test(text)) return CARD_WORDS[i];
    }
    if (/카드/.test(text)) return '카드';
    return '';
  }

  /* ---------- 붙여넣은 글자 읽기 ---------- */
  function parseText(raw) {
    var text = String(raw || '').replace(/\r/g, '');
    var out = {
      name: '', price: 0, listPrice: 0, ship: 0, shipFound: false,
      couponAmt: 0, couponPct: 0, pointAmt: 0, pointPct: 0,
      cardPromos: [], notes: [], store: ''
    };
    if (!text.trim()) return out;

    var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    out.name = (lines[0] || '').slice(0, 70);

    /* 정가 */
    var mList = text.match(new RegExp('(?:정가|소비자가|원가|출고가|판매가\\s*원가)\\s*[:：]?\\s*' + AMOUNT + '\\s*원'));
    if (mList) out.listPrice = toNum(mList[1]);

    /* 판매가 */
    var mPrice = text.match(new RegExp('(?:판매가|할인가|최저가|구입가|구매가|현재가|결제가|최종\\s*가격|가격)\\s*[:：]?\\s*' + AMOUNT + '\\s*원'));
    if (mPrice) out.price = toNum(mPrice[1]);
    if (!out.price) {
      var mDisc = text.match(new RegExp(AMOUNT + '\\s*원\\s*\\(?\\s*\\d{1,2}\\s*%\\s*할인'));
      if (mDisc) out.price = toNum(mDisc[1]);
    }
    if (!out.price) {
      var all = [];
      var re = new RegExp(AMOUNT + '\\s*원', 'g'), mm;
      while ((mm = re.exec(text)) !== null) {
        var v = toNum(mm[1]);
        if (v >= 100) all.push(v);
      }
      if (all.length) {
        var uniq = all.filter(function (v, i) { return all.indexOf(v) === i; });
        uniq.sort(function (a, b) { return a - b; });
        out.price = out.listPrice ? uniq.filter(function (v) { return v !== out.listPrice; })[0] || uniq[0] : uniq[0];
      }
    }

    /* 배송비 */
    if (/무료\s*배송|배송비\s*무료|무료배송/.test(text)) { out.ship = 0; out.shipFound = true; }
    else {
      var mShip = text.match(new RegExp('배송비\\s*[:：]?\\s*' + AMOUNT + '\\s*원'));
      if (mShip) { out.ship = toNum(mShip[1]); out.shipFound = true; }
      else if (/배송비\s*(별도|유료)/.test(text)) { out.ship = 3000; out.shipFound = true; out.notes.push('배송비가 "별도"라 3,000원으로 넣어 두었어요.'); }
    }

    /* 몰 쿠폰·즉시할인 (원) */
    var mCoupon = text.match(new RegExp('(?:쿠폰|즉시\\s*할인|할인\\s*쿠폰|장바구니\\s*쿠폰)[^0-9\\n]{0,12}' + AMOUNT + '\\s*원'));
    if (!mCoupon) mCoupon = text.match(new RegExp(AMOUNT + '\\s*원[^0-9\\n]{0,6}(?:쿠폰|즉시\\s*할인)'));
    if (mCoupon) out.couponAmt = toNum(mCoupon[1]);

    /* 몰 할인 % */
    var mPct = text.match(/(\d{1,2})\s*%\s*(?:쿠폰|할인\s*쿠폰|즉시\s*할인)/);
    if (mPct) out.couponPct = Number(mPct[1]);

    /* 적립 */
    var mPointPct = text.match(/(\d{1,2}(?:\.\d)?)\s*%\s*(?:적립|포인트|페이백|캐시백)/);
    if (mPointPct) out.pointPct = Number(mPointPct[1]);
    var mPointAmt = text.match(new RegExp(AMOUNT + '\\s*(?:원|P|p|포인트)\\s*(?:적립|포인트)'));
    if (mPointAmt) out.pointAmt = toNum(mPointAmt[1]);

    /* 카드 프로모션 — '신한카드 5% 즉시할인', '삼성 7% 청구할인' */
    var reCard = /([가-힣A-Za-z]{2,6})\s*카드\s*(?:로|으로)?\s*(?:결제\s*시)?\s*(\d{1,2})\s*%\s*(즉시|청구)?\s*할인/g;
    var cm;
    while ((cm = reCard.exec(text)) !== null) {
      var w = cm[1];
      var known = CARD_WORDS.filter(function (k) { return w.indexOf(k) >= 0 || k.indexOf(w) >= 0; })[0];
      if (!known) continue;
      out.cardPromos.push({ card: known === '비씨' ? 'BC' : known, pct: Number(cm[2]), amt: 0 });
    }
    if (!out.cardPromos.length) {
      var reCard2 = /(\d{1,2})\s*%\s*(즉시|청구)?\s*할인[^.\n]{0,20}?([가-힣A-Za-z]{2,6})\s*카드/g;
      while ((cm = reCard2.exec(text)) !== null) {
        var k2 = CARD_WORDS.filter(function (k) { return cm[3].indexOf(k) >= 0; })[0];
        if (k2) out.cardPromos.push({ card: k2 === '비씨' ? 'BC' : k2, pct: Number(cm[1]), amt: 0 });
      }
    }

    /* 최대 한도 문구는 메모로 */
    var mCap = text.match(new RegExp('최대\\s*' + AMOUNT + '\\s*원'));
    if (mCap && out.cardPromos.length) out.notes.push('카드 혜택 "최대 ' + CD.fmtNum(toNum(mCap[1])) + '원" — 카드의 월 한도에 넣어 주세요.');

    if (!out.price) out.notes.push('판매가를 찾지 못했어요. 직접 넣어 주세요.');
    return out;
  }

  /* 붙여넣은 글자에서 쇼핑몰 이름 짐작 */
  function guessStore(text) {
    var t = String(text || '');
    var map = [['쿠팡', /쿠팡/], ['11번가', /11\s*번가/], ['G마켓', /지마켓|G\s*마켓/i], ['옥션', /옥션/],
      ['네이버', /네이버|스마트스토어/], ['SSG', /SSG|쓱/], ['롯데온', /롯데온/], ['위메프', /위메프/],
      ['티몬', /티몬/], ['컬리', /컬리/], ['오늘의집', /오늘의집/], ['알리', /알리|AliExpress/i], ['테무', /테무|Temu/i]];
    for (var i = 0; i < map.length; i++) if (map[i][1].test(t)) return map[i][0];
    return '';
  }

  /* ---------- Gemini (선택) ---------- */
  function normKey(k) {
    var s = String(k == null ? '' : k).trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/^(bearer|key\s*=)\s*/i, '');
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/[\s\u200b-\u200d\ufeff]/g, '');
    return s;
  }
  function keyKind(k) {
    k = normKey(k);
    if (!k) return '';
    if (/^AQ\./i.test(k)) return 'AQ';
    if (/^AIza/i.test(k)) return 'AIza';
    return 'other';
  }
  function looksLikeKey(k) { return /^[A-Za-z0-9_.\-]{20,300}$/.test(normKey(k)); }
  function getKey() { var s = CD.Store.state; return s ? normKey(s.settings.geminiKey) : ''; }
  function hasKey() { return !!getKey(); }
  function setKey(k, model) {
    var s = CD.Store.state;
    if (!s) return;
    s.settings.geminiKey = normKey(k);
    if (model != null) s.settings.aiModel = String(model || '');
    CD.Store.save();
  }
  function maskKey(k) {
    k = normKey(k || getKey());
    if (!k) return '';
    var head = keyKind(k) === 'AQ' ? 7 : 6;
    return k.length <= head + 4 ? k.slice(0, 2) + '…' : k.slice(0, head) + '…' + k.slice(-4);
  }

  var MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
  function models() {
    var s = CD.Store.state;
    var saved = s && s.settings.aiModel ? String(s.settings.aiModel) : '';
    var list = MODELS.slice();
    if (saved && list.indexOf(saved) < 0) list.unshift(saved);
    return list;
  }

  function httpError(status, body) {
    var msg = '';
    try { var j = JSON.parse(body); if (j && j.error && j.error.message) msg = j.error.message; } catch (e) { msg = String(body || '').slice(0, 120); }
    if ((status === 400 || status === 401) && /API key not valid|API_KEY_INVALID|ACCESS_TOKEN_TYPE_UNSUPPORTED|UNAUTHENTICATED/i.test(msg)) {
      return 'API 키가 올바르지 않습니다(AQ.… · AIza… 모두 됩니다). aistudio.google.com/apikey 에서 새 키를 복사해 다시 넣어 주세요.';
    }
    if (status === 403) return '이 키로는 쓸 수 없습니다(403). 키 제한을 확인해 주세요.';
    if (status === 404) return '모델을 찾지 못했습니다(404). 잠시 뒤 다시 시도해 주세요.';
    if (status === 429) return '무료 사용량을 다 썼습니다(429). 잠시 뒤 또는 내일 다시 해 주세요.';
    if (status >= 500) return '구글 서버가 잠시 응답하지 않습니다(' + status + '). 잠시 뒤 다시 해 주세요.';
    return 'AI 요청에 실패했습니다(' + status + ')' + (msg ? ': ' + msg : '');
  }

  function callModel(model, key, body, timeoutMs) {
    var base = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    function send(viaHeader) {
      var opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      var url = base;
      if (viaHeader) opt.headers['x-goog-api-key'] = key; else url += '?key=' + encodeURIComponent(key);
      var ctrl = null;
      try { ctrl = new AbortController(); } catch (e) {}
      if (ctrl) { opt.signal = ctrl.signal; setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 60000); }
      return fetch(url, opt);
    }
    return send(true).catch(function (e) {
      if (e && e.name === 'AbortError') throw e;
      return send(false);
    }).then(function (res) {
      return res.text().then(function (t) {
        if (!res.ok) throw new Error(httpError(res.status, t));
        var j; try { j = JSON.parse(t); } catch (e) { throw new Error('AI 응답을 읽지 못했습니다'); }
        var cand = (j.candidates && j.candidates[0]) || null;
        var parts = (cand && cand.content && cand.content.parts) || [];
        var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (!out) {
          var why = (j.promptFeedback && j.promptFeedback.blockReason) || (cand && cand.finishReason) || '';
          throw new Error(why ? 'AI가 답을 만들지 못했습니다(' + why + ')' : 'AI 응답이 비어 있습니다');
        }
        return out;
      });
    }, function (e) {
      if (e && e.name === 'AbortError') throw new Error('AI 응답이 너무 늦습니다. 잠시 뒤 다시 해 주세요.');
      throw new Error('AI 서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.');
    });
  }

  async function generate(bodyParts, opts) {
    opts = opts || {};
    var key = getKey();
    if (!key) throw new Error('NO_KEY');
    var body = { contents: [{ role: 'user', parts: bodyParts }] };
    if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
    if (opts.json) body.generationConfig = { responseMimeType: 'application/json', temperature: 0.1 };
    else body.generationConfig = { temperature: 0.3, maxOutputTokens: 900 };
    var lastErr = null, list = models();
    for (var i = 0; i < list.length; i++) {
      try { return await callModel(list[i], key, body); }
      catch (e) {
        lastErr = e;
        if (/API 키|403|429|너무 늦|연결하지/.test(e.message)) break;
      }
    }
    throw lastErr || new Error('AI 요청에 실패했습니다');
  }

  async function testKey() {
    var key = getKey();
    if (!key) throw new Error('키가 없습니다');
    return await generate([{ text: '연결 확인. "확인"이라고만 답해 주세요.' }], { system: '짧게 답한다.' });
  }

  function fileToInline(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = function () { reject(new Error('사진을 읽지 못했습니다')); };
      r.onload = function () {
        var data = String(r.result || '');
        var m = /^data:([^;]+);base64,(.*)$/.exec(data);
        if (!m) { reject(new Error('사진 형식을 읽지 못했습니다')); return; }
        resolve({ mimeType: m[1], data: m[2] });
      };
      r.readAsDataURL(file);
    });
  }

  var SYS = '너는 한국 쇼핑몰 상품 화면에서 "가격과 할인 정보"만 뽑는 도우미다. 화면에 없는 값은 지어내지 않고 0으로 둔다. ' +
    '답은 JSON 하나만. 형식: {"name":"상품명","store":"쇼핑몰","price":949000,"listPrice":1099000,"ship":0,' +
    '"couponAmt":0,"couponPct":5,"pointAmt":0,"pointPct":2,"cardPromos":[{"card":"신한","pct":5}],"note":""} ' +
    'price 는 실제 판매가(할인 적용 후), listPrice 는 정가. 배송비가 무료면 ship 은 0. couponAmt 는 원 단위 쿠폰, couponPct 는 % 쿠폰. ' +
    'cardPromos 의 card 는 신한·삼성·현대·국민·롯데·농협·우리·하나·카카오·토스·네이버·BC 중 하나로 적는다. 금액은 숫자만.';

  async function readImage(file) {
    var img = await fileToInline(file);
    var out = await generate([
      { text: '이 상품 화면 사진에서 가격·배송비·쿠폰·적립·카드 혜택을 뽑아 JSON 하나로만 답해 주세요. 오늘은 ' + CD.todayStr() + ' 입니다.' },
      { inlineData: { mimeType: img.mimeType, data: img.data } }
    ], { system: SYS, json: true });
    var j = null;
    try { j = JSON.parse(out); }
    catch (e) {
      var m = out.match(/\{[\s\S]*\}/);
      if (m) { try { j = JSON.parse(m[0]); } catch (e2) { j = null; } }
    }
    if (!j) throw new Error('사진에서 값을 읽지 못했어요. 글자를 붙여넣어 주세요.');
    return {
      name: String(j.name || '').slice(0, 70),
      store: String(j.store || ''),
      price: CD.num(j.price),
      listPrice: CD.num(j.listPrice),
      ship: CD.num(j.ship),
      shipFound: true,
      couponAmt: CD.num(j.couponAmt),
      couponPct: CD.num(j.couponPct),
      pointAmt: CD.num(j.pointAmt),
      pointPct: CD.num(j.pointPct),
      cardPromos: (Array.isArray(j.cardPromos) ? j.cardPromos : []).filter(function (p) { return p && p.card; })
        .map(function (p) { return { card: String(p.card), pct: CD.num(p.pct), amt: CD.num(p.amt) }; }),
      notes: j.note ? [String(j.note)] : []
    };
  }

  global.CD.Import = {
    parseText: parseText, guessStore: guessStore,
    normKey: normKey, keyKind: keyKind, looksLikeKey: looksLikeKey, getKey: getKey, hasKey: hasKey,
    setKey: setKey, maskKey: maskKey, testKey: testKey, generate: generate, readImage: readImage
  };
})(window);
