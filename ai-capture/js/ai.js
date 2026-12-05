/* ============================================================
   ai-capture — ai.js
   선택 기능: 내 Gemini 무료 키(AQ.… / AIza…)로 비정형 카톡 문장·손글씨·복잡한 명세서 사진을
   정밀하게 JSON 으로 뽑는다. 키가 없으면 이 파일은 아무 것도 하지 않는다(전부 무료 파서로 동작).
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD;

  var MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];

  function normKey(k) {
    var s = String(k == null ? '' : k).trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/^(bearer|key\s*=)\s*/i, '');
    s = s.replace(/["'`]/g, '');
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

  function keyOf(state) {
    return normKey(state && state.settings ? state.settings.geminiKey : '');
  }
  function modelList(state) {
    var saved = state && state.settings ? String(state.settings.aiModel || '') : '';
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
        var j;
        try { j = JSON.parse(t); } catch (e) { throw new Error('AI 응답을 읽지 못했습니다'); }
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

  async function generate(state, parts, opts) {
    opts = opts || {};
    var key = keyOf(state);
    if (!key) throw new Error('NO_KEY');
    var body = { contents: [{ role: 'user', parts: parts }] };
    if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
    if (opts.json) body.generationConfig = { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 4096 };
    else body.generationConfig = { temperature: 0.3, maxOutputTokens: 1200 };
    var lastErr = null, list = modelList(state);
    for (var i = 0; i < list.length; i++) {
      try { return await callModel(list[i], key, body); }
      catch (e) {
        lastErr = e;
        if (/API 키|403|429|너무 늦|연결하지|차단/.test(e.message)) break;
      }
    }
    throw lastErr || new Error('AI 요청에 실패했습니다');
  }

  var SYSTEM = '너는 경덕농수산(수산물·건어물 도매)의 발주서·거래명세서 입력 담당자다. ' +
    '사진이나 글에서 거래처, 날짜, 납기일, 품목(품명·규격·수량·단위·단가·금액), 공급가액·부가세·합계를 정확히 뽑아 JSON 으로만 답한다. ' +
    '보이지 않는 값은 지어내지 말고 null 로 둔다. 숫자의 쉼표는 빼고 정수로 쓴다.';

  var SCHEMA = '{"kind":"order|statement","partner":"거래처명 또는 빈 문자열","date":"YYYY-MM-DD 또는 빈 문자열",' +
    '"due":"YYYY-MM-DD 또는 빈 문자열","vatIncluded":true|false,' +
    '"items":[{"name":"품명","spec":"규격 또는 빈 문자열","qty":숫자,"unit":"박스/개/속/kg 등","price":단가 또는 null,"amount":금액}],' +
    '"supply":공급가액 또는 null,"vat":부가세 또는 null,"total":합계 또는 null,"note":"메모 또는 빈 문자열"}';

  function numOrNull(v) {
    if (v == null || v === '') return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }

  /* AI JSON → 앱 문서 모양 */
  function toDoc(j, base) {
    var doc = {
      v: 1, kind: j.kind === 'statement' ? 'statement' : 'order',
      partner: String(j.partner || '').trim(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) ? j.date : (base.date || KD.todayStr()),
      due: /^\d{4}-\d{2}-\d{2}$/.test(String(j.due || '')) ? j.due : '',
      items: [], vatMode: j.vatIncluded === false ? 'excluded' : (j.kind === 'statement' ? 'excluded' : 'included'),
      notes: j.note ? [String(j.note)] : [], warnings: [], raw: base.raw || '', source: base.source || 'ai',
      ai: true, parsedAt: Date.now()
    };
    (Array.isArray(j.items) ? j.items : []).forEach(function (it) {
      var qty = numOrNull(it.qty);
      var price = numOrNull(it.price);
      var amount = numOrNull(it.amount);
      if (!it || !it.name) return;
      if (qty == null) qty = 1;
      if (amount == null && price != null) amount = Math.round(price * qty);
      if (price == null && amount != null && qty) price = Math.round(amount / qty);
      doc.items.push({
        name: String(it.name).trim(), spec: String(it.spec || '').trim(),
        qty: qty, unit: String(it.unit || '개').trim() || '개',
        price: price, amount: amount == null ? 0 : amount, guess: ''
      });
    });
    var sum = doc.items.reduce(function (a, it) { return a + (Number(it.amount) || 0); }, 0);
    var s = numOrNull(j.supply), v = numOrNull(j.vat), t = numOrNull(j.total);
    if (doc.vatMode === 'excluded') {
      doc.supply = s != null ? s : sum;
      doc.vat = v != null ? v : Math.round(doc.supply * 0.1);
      doc.total = t != null ? t : doc.supply + doc.vat;
    } else {
      doc.supply = s != null ? s : sum;
      doc.vat = 0;
      doc.total = t != null ? t : doc.supply;
    }
    if (!doc.partner) doc.warnings.push('AI가 거래처 이름을 찾지 못했습니다. 검수 화면에서 골라 주세요.');
    if (!doc.items.length) doc.warnings.push('AI가 품목을 찾지 못했습니다. 직접 입력해 주세요.');
    return doc;
  }

  async function fromText(state, text) {
    var prompt = '다음 글은 거래처가 보낸 발주·주문 카톡/문자, 또는 거래명세서 글자다. 아래 JSON 형식으로만 답해라.\n' +
      SCHEMA + '\n\n[글]\n' + String(text).slice(0, 6000);
    var out = await generate(state, [{ text: prompt }], { system: SYSTEM, json: true });
    var j;
    try { j = JSON.parse(out.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()); }
    catch (e) { throw new Error('AI 응답을 JSON 으로 읽지 못했습니다'); }
    return toDoc(j, { raw: text, source: 'ai-text' });
  }

  async function fromImage(state, dataUrl, hint) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('사진을 읽지 못했습니다');
    var prompt = '이 사진은 종이 발주서·거래명세서·카톡 화면을 찍은 것이다. 보이는 글자만 근거로 아래 JSON 형식으로만 답해라.\n' +
      SCHEMA + (hint ? '\n참고: ' + hint : '') + '\n표의 각 줄이 품목이다. 품명·수량·단가·금액을 표 열 순서대로 읽어라.';
    var out = await generate(state, [
      { text: prompt },
      { inline_data: { mime_type: m[1], data: m[2] } }
    ], { system: SYSTEM, json: true });
    var j;
    try { j = JSON.parse(out.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()); }
    catch (e) { throw new Error('AI 응답을 JSON 으로 읽지 못했습니다'); }
    return toDoc(j, { raw: '', source: 'ai-image' });
  }

  async function testKey(state) {
    var out = await generate(state, [{ text: '연결 확인. "확인" 이라고만 답해.' }], {});
    return String(out || '').slice(0, 40);
  }

  global.KDAI = {
    normKey: normKey, keyKind: keyKind, looksLikeKey: looksLikeKey, keyOf: keyOf,
    fromText: fromText, fromImage: fromImage, testKey: testKey, MODELS: MODELS
  };
})(window);
