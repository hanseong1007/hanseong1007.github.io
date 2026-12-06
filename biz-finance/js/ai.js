/* ============================================================
   그랜터 비즈 — ai.js
   · 무료: 내장 규칙·패턴 분류 + 장부 자연어 질의(로컬 계산)
   · 선택: 내 Gemini 무료 키(AQ.… / AIza…)로 미분류 일괄 추천 · 심층 분석
   ============================================================ */
(function (global) {
  'use strict';
  var BF = global.BF, D = BF.Data;
  var won = BF.won, esc = BF.esc;

  /* ---------- 키 ---------- */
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
  function getKey() { var s = BF.Store.state; return s ? normKey(s.settings.geminiKey) : ''; }
  function hasKey() { return !!getKey(); }
  function setKey(k, model) {
    var s = BF.Store.state;
    if (!s) return;
    s.settings.geminiKey = normKey(k);
    if (model != null) s.settings.aiModel = String(model || '');
    BF.Store.save();
  }
  function maskKey(k) {
    k = normKey(k || getKey());
    if (!k) return '';
    var head = keyKind(k) === 'AQ' ? 7 : 6;
    return k.length <= head + 4 ? k.slice(0, 2) + '…' : k.slice(0, head) + '…' + k.slice(-4);
  }

  var MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
  function models() {
    var s = BF.Store.state;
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
      return res.text().then(function (txt) {
        if (!res.ok) throw new Error(httpError(res.status, txt));
        var j;
        try { j = JSON.parse(txt); } catch (e) { throw new Error('AI 응답을 읽지 못했습니다.'); }
        var cand = (j.candidates || [])[0] || {};
        var parts = (cand.content && cand.content.parts) || [];
        var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (!out) throw new Error('AI 가 빈 답을 보냈습니다. 다시 시도해 주세요.');
        return out;
      });
    });
  }

  async function askModel(prompt, json) {
    var key = getKey();
    if (!key) throw new Error('Gemini 키가 없습니다. 설정에서 무료 키를 넣어 주세요.');
    var body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: json ? { temperature: 0.2, responseMimeType: 'application/json' } : { temperature: 0.4, maxOutputTokens: 900 }
    };
    var list = models(), lastErr = null;
    for (var i = 0; i < list.length; i++) {
      try { return await callModel(list[i], key, body, 70000); }
      catch (e) { lastErr = e; if (/모델을 찾지/.test(e.message)) continue; throw e; }
    }
    throw lastErr || new Error('AI 요청에 실패했습니다.');
  }

  async function testKey() {
    var out = await askModel('딱 한 단어로만 답하세요: 연결됨', false);
    return out.slice(0, 40);
  }

  /* ---------- 로컬 장부 질의 ---------- */
  function findCatIn(text) {
    var t = D.normText(text);
    var best = null;
    D.CATS.forEach(function (c) {
      var n = D.normText(c.name);
      if (t.indexOf(n) >= 0 && (!best || n.length > D.normText(best).length)) best = c.name;
    });
    return best;
  }

  function localAnswer(q, state, month) {
    var t = String(q || '');
    var m = month || BF.thisMonth();
    var p = D.pl(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)));
    var prev = BF.addMonths(m, -1);
    var pp = D.pl(state, prev + '-01', prev + '-' + BF.pad(BF.daysInMonth(prev)));
    var label = BF.monthLabel(m);
    var lines = [];

    var cat = findCatIn(t);
    if (cat && (cat === '매출' || cat === '기타수익' || D.COGS.indexOf(cat) >= 0 || D.SGA.indexOf(cat) >= 0 || D.NONOP.indexOf(cat) >= 0)) {
      var now = cat === '매출' ? p.sales : (p.sgaBy[cat] || p.cogsBy[cat] || p.nonOpBy[cat] || 0);
      var before = cat === '매출' ? pp.sales : (pp.sgaBy[cat] || pp.cogsBy[cat] || pp.nonOpBy[cat] || 0);
      var diff = now - before;
      lines.push('<b>' + esc(label) + ' ' + esc(cat) + '</b>는 ' + won(now) + '입니다.');
      if (before) {
        lines.push('지난달(' + won(before) + ')보다 ' + (diff >= 0 ? '+' : '−') + won(Math.abs(diff)) + ' (' + (diff >= 0 ? '+' : '−') + Math.abs(Math.round(diff / before * 100)) + '%)');
        var v = D.topVendors(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)), cat === '매출' ? 'in' : 'out', 3)
          .filter(function (x) { return x.cat === cat; });
        if (v.length) lines.push('주요 거래처: ' + v.map(function (x) { return esc(x.vendor) + ' ' + won(x.amount); }).join(' · '));
      } else if (!now) lines.push('이번 달에는 아직 이 계정과목으로 잡힌 건이 없습니다.');
      return lines.join('<br>');
    }

    if (/미수|받을돈|외상/.test(t)) {
      var rec = state.tx.filter(function (x) { return x.flow === 'in' && x.settled === false; });
      return '받지 못한 매출(미수금)은 <b>' + won(rec.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0)) + '</b>입니다.' +
        (rec.length ? '<br>' + rec.slice(0, 5).map(function (x) { return '· ' + esc(x.vendor) + ' ' + won(x.amount) + ' (' + esc(x.date) + ')'; }).join('<br>') : '');
    }
    if (/미지급|줄돈|외상매입/.test(t)) {
      var pay = state.tx.filter(function (x) { return x.flow === 'out' && x.settled === false; });
      return '아직 갚지 않은 돈(미지급금)은 <b>' + won(pay.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0)) + '</b>입니다.' +
        (pay.length ? '<br>' + pay.slice(0, 5).map(function (x) { return '· ' + esc(x.vendor) + ' ' + won(x.amount) + ' (' + esc(x.date) + ')'; }).join('<br>') : '');
    }
    if (/부가세|vat/i.test(t)) {
      return esc(label) + ' 부가세는 매출세액 ' + won(p.vatSales) + ' − 매입세액 ' + won(p.vatPurchase) + ' = <b>' + won(p.vatDue) + '</b> 납부 예상입니다.' +
        '<br><small>실제 신고 금액은 세금계산서 발행·수취 내역과 다를 수 있어요.</small>';
    }
    if (/고정비/.test(t)) {
      return esc(label) + ' 고정비는 <b>' + won(p.fixed) + '</b>, 변동비는 ' + won(p.variable) + '입니다.' +
        '<br>판관비 ' + won(p.sga) + ' 중 고정비 비중 ' + (p.sga ? Math.round(p.fixed / p.sga * 100) : 0) + '%';
    }
    if (/순이익|이익|남은|벌었/.test(t)) {
      var d = p.net - pp.net;
      return esc(label) + ' 순이익은 <b>' + won(p.net) + '</b>입니다.<br>매출 ' + won(p.sales) + ' − 매출원가 ' + won(p.cogs) +
        ' − 판관비 ' + won(p.sga) + (p.nonOp ? ' − 영업외 ' + won(p.nonOp) : '') +
        '<br>지난달 ' + won(pp.net) + '보다 ' + (d >= 0 ? '+' : '−') + won(Math.abs(d)) + ' ' + (d >= 0 ? '늘었어요' : '줄었어요') + '.';
    }
    if (/지출|비용|썼/.test(t)) {
      var top = D.topVendors(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)), 'out', 5);
      return esc(label) + ' 매입·비용은 <b>' + won(p.cogs + p.sga + p.nonOp) + '</b>입니다.' +
        (top.length ? '<br>많이 쓴 곳: ' + top.map(function (x) { return esc(x.vendor) + ' ' + won(x.amount); }).join(' · ') : '');
    }
    if (/매출|팔|판매/.test(t)) {
      var tv = D.topVendors(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)), 'in', 5);
      return esc(label) + ' 매출은 <b>' + won(p.sales) + '</b> (공급가액 기준, ' + p.salesCount + '건)입니다.' +
        (tv.length ? '<br>거래처: ' + tv.map(function (x) { return esc(x.vendor) + ' ' + won(x.amount); }).join(' · ') : '') +
        '<br>지난달은 ' + won(pp.sales) + '이었습니다.';
    }
    return '이번 달 순이익 <b>' + won(p.net) + '</b> · 매출 ' + won(p.sales) + ' · 비용 ' + won(p.cogs + p.sga + p.nonOp) +
      '<br>“운반비가 왜 늘었어?”, “미수금 얼마야?”, “부가세 얼마 나와?”처럼 물어보세요.';
  }

  function summaryForAI(state, month) {
    var m = month || BF.thisMonth();
    var p = D.pl(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)));
    var rows = D.sgaRows(p).map(function (r) { return r.cat + ' ' + r.amount; }).join(', ');
    var cogs = Object.keys(p.cogsBy).map(function (k) { return k + ' ' + p.cogsBy[k]; }).join(', ');
    var top = D.topVendors(state, m + '-01', m + '-' + BF.pad(BF.daysInMonth(m)), 'in', 5)
      .map(function (x) { return x.vendor + ' ' + x.amount; }).join(', ');
    return '기간: ' + p.from + '~' + p.to + '\n매출 ' + p.sales + ' / 매출원가 ' + p.cogs + ' (' + cogs + ') / 판관비 ' + p.sga +
      ' (' + rows + ') / 고정비 ' + p.fixed + ' / 변동비 ' + p.variable + ' / 영업이익 ' + p.operating + ' / 순이익 ' + p.net +
      '\n주요 매출처: ' + top + '\n미수금 ' + state.tx.filter(function (t) { return t.flow === 'in' && t.settled === false; }).reduce(function (a, t) { return a + (Number(t.amount) || 0); }, 0);
  }

  async function ask(q, state, month) {
    if (!hasKey()) return { html: localAnswer(q, state, month), local: true };
    var prompt = '너는 한국 사업자의 재무·회계 비서다. 아래 장부 요약을 근거로 쉽고 정확하게 한국어로 답한다. ' +
      '숫자는 장부에 있는 값만 쓰고, 추측하면 "추정"이라고 밝힌다. 4문장 이내로 답하고 필요한 조언은 한 줄만 덧붙인다. ' +
      '세무 신고를 단정하지 말고 필요하면 세무사 확인을 권한다.\n\n[장부 요약]\n' + summaryForAI(state, month) + '\n\n[질문] ' + q;
    try {
      var out = await askModel(prompt, false);
      return { html: esc(out).replace(/\n/g, '<br>'), local: false };
    } catch (e) {
      return { html: localAnswer(q, state, month) + '<br><span class="tiny">(AI 연결 실패: ' + esc(e.message) + ')</span>', local: true, error: e.message };
    }
  }

  /* ---------- 미분류 일괄 추천 ---------- */
  async function batchSuggest(state, items) {
    if (!items.length) return [];
    var cats = D.CATS.map(function (c) { return c.name + '(' + c.group + ')'; }).join(', ');
    var payload = items.slice(0, 40).map(function (x, i) {
      return (i + 1) + '. ' + x.vendor + ' | ' + (x.flow === 'in' ? '입금' : '출금') + ' | ' + x.amount + '원 | ' + (x.memo || '');
    }).join('\n');
    var prompt = '한국 사업장 장부의 미분류 거래다. 각 거래에 가장 알맞은 계정과목을 아래 목록에서 하나만 골라라.\n' +
      '계정과목 목록: ' + cats + '\n\n거래:\n' + payload +
      '\n\n반드시 JSON 배열로만 답하라. 형식: [{"i":1,"cat":"운반비","why":"택배사"}] — 모든 번호를 빠짐없이 넣는다.';
    var txt = await askModel(prompt, true);
    var arr;
    try { arr = JSON.parse(txt); } catch (e) {
      var m = txt.match(/\[[\s\S]*\]/);
      arr = m ? JSON.parse(m[0]) : [];
    }
    return arr.map(function (r) {
      var item = items[Number(r.i) - 1];
      if (!item) return null;
      var cat = String(r.cat || '');
      if (!D.CAT_MAP[cat]) return null;
      return { id: item.id, cat: cat, why: String(r.why || '') };
    }).filter(Boolean);
  }

  global.BF.AI = {
    normKey: normKey, keyKind: keyKind, looksLikeKey: looksLikeKey, getKey: getKey, hasKey: hasKey,
    setKey: setKey, maskKey: maskKey, models: models, testKey: testKey,
    ask: ask, askModel: askModel, localAnswer: localAnswer, batchSuggest: batchSuggest, summaryForAI: summaryForAI
  };
})(window);
