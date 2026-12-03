/* ============================================================
   나의 가계부 — ai.js
   · 무료: 내장 키워드 분류 + 장부 자연어 질의(로컬 계산)
   · 선택: 내 Gemini 무료 키(AQ.… / AIza…)로 영수증 OCR · 소비 분석
   ============================================================ */
(function (global) {
  'use strict';
  var MF = global.MF, D = MF.Data;
  var won = MF.won, esc = MF.esc;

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
  function getKey() { var s = MF.Store.state; return s ? normKey(s.settings.geminiKey) : ''; }
  function hasKey() { return !!getKey(); }
  function setKey(k, model) {
    var s = MF.Store.state;
    if (!s) return;
    s.settings.geminiKey = normKey(k);
    if (model != null) s.settings.aiModel = String(model || '');
    MF.Store.save();
  }
  function maskKey(k) {
    k = normKey(k || getKey());
    if (!k) return '';
    var head = keyKind(k) === 'AQ' ? 7 : 6;
    return k.length <= head + 4 ? k.slice(0, 2) + '…' : k.slice(0, head) + '…' + k.slice(-4);
  }

  var MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
  function models() {
    var s = MF.Store.state;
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
    else body.generationConfig = { temperature: 0.4, maxOutputTokens: 900 };
    var lastErr = null;
    var list = models();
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
    var out = await generate([{ text: '연결 확인. "확인"이라고만 답해 주세요.' }], { system: '짧게 답한다.' });
    return out;
  }

  /* ---------- 장부 요약 (AI·로컬 공용) ---------- */
  function summary(state, month) {
    var list = D.txOfMonth(state, month);
    var t = D.totals(list);
    var cats = D.catTotals(list).slice(0, 6);
    var prev = D.totals(D.txOfMonth(state, MF.addMonths(month, -1)));
    var b = D.budgetOf(state, month);
    return {
      month: month,
      expense: t.expense, income: t.income, net: t.net,
      prevExpense: prev.expense,
      cats: cats,
      merchants: D.topMerchants(list, 5),
      budget: b.total,
      subsMonthly: D.monthlySubTotal(state),
      subs: D.activeSubs(state).map(function (s) { return { name: s.name, amount: s.amount, cycle: s.cycle, day: s.day, month: s.month }; }),
      count: list.length
    };
  }

  function summaryText(state, month) {
    var s = summary(state, month);
    return [
      '이번 달: ' + MF.monthLabel(month),
      '지출 ' + won(s.expense) + ' / 수입 ' + won(s.income) + ' / 순잔액 ' + won(s.net),
      '지난달 지출 ' + won(s.prevExpense),
      '예산 ' + won(s.budget) + ' (남은 ' + won(Math.max(0, s.budget - s.expense)) + ')',
      '분류별: ' + s.cats.map(function (c) { return c.cat + ' ' + won(c.amount); }).join(', '),
      '많이 쓴 곳: ' + s.merchants.map(function (m) { return m.merchant + ' ' + won(m.amount); }).join(', '),
      '월 구독료 합계 ' + won(s.subsMonthly) + ' — ' + s.subs.map(function (x) { return x.name + ' ' + won(x.amount); }).join(', '),
      '이번 달 거래 ' + s.count + '건'
    ].join('\n');
  }

  /* ---------- 무료 로컬 질의 ---------- */
  var CAT_ALIAS = {
    '식비': ['식비', '밥', '점심', '저녁', '아침', '외식', '먹', '식사'],
    '카페·간식': ['카페', '커피', '간식', '디저트'],
    '교통·주유': ['교통', '주유', '택시', '버스', '기름', '차량'],
    '쇼핑': ['쇼핑', '옷', '물건', '구매'],
    '구독·멤버십': ['구독', '멤버십', '정기결제', '넷플릭스', '유튜브'],
    '통신·공과금': ['통신', '공과금', '전기', '가스', '수도', '관리비', '휴대폰'],
    '의료·건강': ['의료', '병원', '약국', '건강'],
    '교육·자녀': ['교육', '학원', '자녀', '아이', '교재'],
    '교회·헌금': ['교회', '헌금', '십일조', '선교'],
    '생활·마트': ['생활', '마트', '장보기', '편의점'],
    '기타': ['기타']
  };

  function periodOf(q) {
    if (/지난달|저번달|전월|지난\s*달/.test(q)) return { month: MF.addMonths(MF.thisMonth(), -1), label: '지난달' };
    if (/이번달|이번\s*달|이달|당월|현재/.test(q)) return { month: MF.thisMonth(), label: '이번 달' };
    var m = q.match(/(\d{1,2})\s*월/);
    if (m) {
      var mm = Math.min(12, Math.max(1, Number(m[1])));
      var nowM = Number(MF.thisMonth().slice(5, 7));
      var year = Number(MF.thisMonth().slice(0, 4)) - (mm > nowM ? 1 : 0);
      return { month: year + '-' + MF.pad(mm), label: mm + '월' };
    }
    return { month: MF.thisMonth(), label: '이번 달' };
  }

  function catOf(q) {
    var keys = Object.keys(CAT_ALIAS);
    for (var i = 0; i < keys.length; i++) {
      var al = CAT_ALIAS[keys[i]];
      for (var j = 0; j < al.length; j++) if (q.indexOf(al[j]) >= 0) return keys[i];
    }
    return '';
  }

  function answer(q, state, month) {
    var t = String(q || '').trim();
    if (!t) return { html: '무엇이든 물어보세요. 예) “이번 달 식비 얼마나 썼어?”' };
    var p = periodOf(t);
    var m = p.month;
    var list = D.txOfMonth(state, m);
    var total = D.totals(list);
    var b = D.budgetOf(state, m);
    var cats = D.catTotals(list);
    var prev = D.totals(D.txOfMonth(state, MF.addMonths(m, -1)));
    var money = function (n) { return '<b>' + won(n) + '</b>'; };

    /* 1) 구독 */
    if (/구독|정기\s*결제|멤버십|넷플릭스|유튜브|멜론/.test(t)) {
      var subs = D.activeSubs(state);
      if (!subs.length) return { html: '등록된 정기구독이 없어요. <b>구독</b> 탭에서 추가하거나, 거래내역에서 자동 감지를 눌러 보세요.', goto: 'subs' };
      var monthly = D.monthlySubTotal(state);
      var up = D.upcomingSubs(state, 31).slice(0, 3);
      var html = '한 달 구독료는 모두 ' + money(monthly) + '예요. (' + subs.length + '개)<br>';
      html += subs.slice().sort(function (a, c) { return D.monthlyCost(c) - D.monthlyCost(a); }).slice(0, 5)
        .map(function (s) { return '· ' + esc(s.name) + ' ' + won(s.amount) + (s.cycle === 'yearly' ? '/년' : '/월'); }).join('<br>');
      if (up.length) {
        html += '<br><br>다음 결제: ' + up.map(function (x) {
          return esc(x.sub.name) + ' ' + (x.d === 0 ? '오늘' : x.d + '일 뒤') + ' ' + won(x.sub.amount);
        }).join(', ');
      }
      return { html: html, goto: 'subs' };
    }

    /* 2) 예산 */
    if (/예산|남은\s*돈|얼마나\s*남/.test(t)) {
      if (!b.total) return { html: p.label + ' 예산이 아직 없어요. <b>설정 → 예산</b>에서 정해 두면 진행률을 보여 드릴게요.', goto: 'set' };
      var left = b.total - total.expense;
      var pct = Math.round(total.expense / b.total * 100);
      var line = p.label + ' 예산 ' + money(b.total) + ' 중 ' + money(total.expense) + '을 썼어요(' + pct + '%). ';
      line += left >= 0 ? ('남은 금액은 ' + money(left) + '이고, 하루 평균 ' + money(Math.max(0, Math.round(left / Math.max(1, MF.daysInMonth(m) - new Date().getDate())))) + '씩 쓸 수 있어요.') : ('예산을 ' + money(-left) + ' 넘었어요.');
      var over = Object.keys(b.byCat || {}).map(function (c) {
        var spent = (cats.filter(function (x) { return x.cat === c; })[0] || {}).amount || 0;
        return { c: c, spent: spent, cap: Number(b.byCat[c]) || 0 };
      }).filter(function (x) { return x.cap && x.spent > x.cap; });
      if (over.length) line += '<br>넘은 분류: ' + over.map(function (x) { return x.c + ' ' + won(x.spent - x.cap) + ' 초과'; }).join(', ');
      return { html: line };
    }

    /* 3) 가장 많이 쓴 곳 */
    if (/가장\s*많이|제일\s*많이|많이\s*쓴|어디에|어디가|top/i.test(t)) {
      var top = D.topMerchants(list, 5);
      if (!top.length) return { html: p.label + ' 거래가 없어요.' };
      var h = p.label + ' 가장 많이 쓴 곳은 <b>' + esc(top[0].merchant) + '</b> (' + won(top[0].amount) + ', ' + top[0].count + '번)이에요.<br>';
      h += top.map(function (x, i) { return (i + 1) + '. ' + esc(x.merchant) + ' — ' + won(x.amount); }).join('<br>');
      if (cats.length) h += '<br><br>분류로는 <b>' + cats[0].cat + '</b>가 ' + won(cats[0].amount) + '으로 가장 많아요.';
      return { html: h };
    }

    /* 4) 분류별 */
    var cat = catOf(t);
    if (cat && !/구독/.test(t)) {
      var c0 = cats.filter(function (x) { return x.cat === cat; })[0];
      if (!c0) return { html: p.label + ' <b>' + cat + '</b> 지출은 없어요.' };
      var share = total.expense ? Math.round(c0.amount / total.expense * 100) : 0;
      var items = list.filter(function (x) { return x.type !== 'income' && x.cat === cat; }).slice(0, 4);
      var hh = p.label + ' <b>' + cat + '</b>에 ' + money(c0.amount) + '을 썼어요. 전체 지출의 ' + share + '%예요.';
      if (items.length) hh += '<br>' + items.map(function (x) { return '· ' + esc(x.date.slice(5)) + ' ' + esc(x.merchant) + ' ' + won(x.amount); }).join('<br>');
      return { html: hh };
    }

    /* 5) 수입 */
    if (/수입|월급|급여|벌었|들어온/.test(t)) {
      return { html: p.label + ' 수입은 ' + money(total.income) + '이고, 지출은 ' + money(total.expense) + '. 순잔액은 ' + money(total.net) + '이에요.' };
    }

    /* 6) 지난달 비교 — "지난달이랑 비교"는 이번 달과 지난달을 견준다 */
    if (/지난달|저번달|전월|비교|늘었|줄었/.test(t)) {
      var curM = (/비교|늘었|줄었|차이/.test(t) && /지난달|저번달|전월/.test(t)) ? MF.thisMonth() : m;
      var cur = D.totals(D.txOfMonth(state, curM));
      var before = D.totals(D.txOfMonth(state, MF.addMonths(curM, -1)));
      var diff = cur.expense - before.expense;
      var dir = diff > 0 ? '늘었' : diff < 0 ? '줄었' : '같';
      var hc = MF.monthLabel(curM) + ' 지출은 ' + money(cur.expense) + ', 그 전 달은 ' + money(before.expense) + '이에요. ';
      hc += (diff === 0 ? '거의 같아요.' : '<b>' + won(Math.abs(diff)) + '</b> ' + dir + '어요.');
      var curCats = D.catTotals(D.txOfMonth(state, curM));
      if (curCats.length) hc += '<br>가장 큰 분류는 ' + esc(curCats[0].cat) + ' ' + won(curCats[0].amount) + '예요.';
      return { html: hc };
    }

    /* 7) 그 밖의 지출 질문 */
    if (/지출|썼|쓰|나갔|소비|돈|얼마/.test(t)) {
      if (!total.countExpense) return { html: p.label + '에는 아직 지출 내역이 없어요. <b>+</b> 버튼으로 한 건 넣어 보세요.' };
      var top2 = D.topMerchants(list, 3);
      var msg = p.label + ' 총 지출은 ' + money(total.expense) + '이고, 수입은 ' + money(total.income) + ', 순잔액은 ' + money(total.net) + '이에요.';
      if (b.total) msg += '<br>예산의 ' + Math.round(total.expense / b.total * 100) + '%를 썼어요.';
      if (top2.length) msg += '<br>많이 쓴 곳: ' + top2.map(function (x) { return esc(x.merchant) + ' ' + won(x.amount); }).join(', ');
      return { html: msg };
    }

    /* 8) 인사·도움 */
    return {
      html: '이렇게 물어보세요 😊<br>· “이번 달 식비 얼마나 썼어?”<br>· “구독료 다 합하면 얼마야?”<br>· “가장 많이 쓴 곳이 어디야?”<br>· “예산 얼마나 남았어?”<br><br>“오늘 점심 김밥천국 8500원 카드”처럼 쓰면 바로 등록할 수 있어요.'
    };
  }

  /* ---------- 빠른 등록 문장 읽기 ---------- */
  var STOP = ['점심', '저녁', '아침', '야식', '간식', '커피', '장보기', '주유', '쇼핑', '지출', '결제', '구입', '구독료', '구독'];
  function parseQuickAdd(text, state) {
    var src = String(text || '').trim();
    if (!src) return null;
    var s = ' ' + src + ' ';
    var amount = 0;

    var mWon = s.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(만\s*원|천\s*원|원)/);
    if (mWon) {
      var num = Number(String(mWon[1]).replace(/,/g, ''));
      if (/만/.test(mWon[2])) num *= 10000;
      else if (/천/.test(mWon[2])) num *= 1000;
      amount = Math.round(num);
      s = s.replace(mWon[0], ' ');
    }
    if (!amount) {
      var mNum = s.match(/(?:^|\s)(\d{2,8})(?=\s|$)/);
      if (mNum) { amount = Number(mNum[1]); s = s.replace(mNum[0], ' '); }
    }
    if (!amount) return null;

    var date = MF.todayStr();
    if (/그저께|그제/.test(s)) { var d1 = new Date(); d1.setDate(d1.getDate() - 2); date = MF.ymd(d1); s = s.replace(/그저께|그제/g, ' '); }
    else if (/어제/.test(s)) { var d2 = new Date(); d2.setDate(d2.getDate() - 1); date = MF.ymd(d2); s = s.replace(/어제/g, ' '); }
    else if (/오늘/.test(s)) { s = s.replace(/오늘/g, ' '); }
    else {
      var mD = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
      if (mD) {
        var y = Number(MF.thisMonth().slice(0, 4));
        date = y + '-' + MF.pad(Math.min(12, Number(mD[1]))) + '-' + MF.pad(Math.min(31, Number(mD[2])));
        s = s.replace(mD[0], ' ');
      } else {
        var mS = s.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
        if (mS) {
          var y2 = Number(MF.thisMonth().slice(0, 4));
          date = y2 + '-' + MF.pad(Number(mS[1])) + '-' + MF.pad(Number(mS[2]));
          s = s.replace(mS[0], ' ');
        }
      }
    }

    var method = '카드';
    if (/체크/.test(s)) { method = '체크카드'; s = s.replace(/체크카드?/g, ' '); }
    else if (/현금/.test(s)) { method = '현금'; s = s.replace(/현금/g, ' '); }
    else if (/자동이체/.test(s)) { method = '자동이체'; s = s.replace(/자동이체/g, ' '); }
    else if (/계좌이체|이체/.test(s)) { method = '계좌이체'; s = s.replace(/계좌이체|이체/g, ' '); }
    else if (/휴대폰/.test(s)) { method = '휴대폰결제'; s = s.replace(/휴대폰/g, ' '); }
    else s = s.replace(/카드/g, ' ');

    var type = /월급|급여|입금|받았|환급|들어왔|수입|벌었/.test(src) ? 'income' : 'expense';

    var words = s.replace(/[·,.]/g, ' ').split(/\s+/).filter(function (w) { return w && STOP.indexOf(w) < 0; });
    var merchant = words.join(' ').trim();
    if (!merchant) {
      var c = catOf(src);
      merchant = c || (type === 'income' ? '수입' : '지출');
    }
    if (merchant.length > 40) merchant = merchant.slice(0, 40);
    var cat = type === 'income' ? (function () {
      if (/월급|급여/.test(src)) return '급여';
      if (/환급|지원금/.test(src)) return '환급·지원금';
      if (/이자|배당/.test(src)) return '이자·배당';
      return '사업·부수입';
    })() : D.classify(merchant + ' ' + src, state);

    return { date: date, type: type, amount: amount, merchant: merchant, method: method, cat: cat, memo: '' };
  }

  /* ---------- 영수증/결제내역 사진 ---------- */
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

  async function readReceipt(file, state, monthHint) {
    var img = await fileToInline(file);
    var sys = '너는 한국 영수증·카드 결제내역 사진에서 결제 정보만 뽑는 도우미다. 사진에 없는 값은 지어내지 않는다. ' +
      '답은 JSON 배열만. 형식: [{"date":"YYYY-MM-DD","merchant":"가맹점","amount":12345,"method":"카드","type":"expense"}] ' +
      '날짜가 없으면 오늘 날짜를 쓴다. 여러 건이면 여러 개. 금액은 숫자만.';
    var out = await generate([
      { text: '이 사진에서 결제 건을 뽑아 JSON 배열로만 답해 주세요. 오늘은 ' + MF.todayStr() + ' 입니다.' },
      { inlineData: { mimeType: img.mimeType, data: img.data } }
    ], { system: sys, json: true });
    var arr = [];
    try {
      var j = JSON.parse(out);
      arr = Array.isArray(j) ? j : (j.items || j.transactions || []);
    } catch (e) {
      var m = out.match(/\[[\s\S]*\]/);
      if (m) { try { arr = JSON.parse(m[0]); } catch (e2) {} }
    }
    return arr.map(function (x) {
      var amount = Math.round(Math.abs(Number(String(x.amount || 0).replace(/[^\d.]/g, '')) || 0));
      var merchant = String(x.merchant || x.name || '').trim() || '영수증';
      var type = String(x.type || '').indexOf('income') >= 0 ? 'income' : 'expense';
      var date = String(x.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = MF.todayStr();
      return { date: date, merchant: merchant, amount: amount, type: type, method: String(x.method || '카드'), cat: type === 'income' ? D.classifyIncome(merchant) : D.classify(merchant, state), memo: '영수증' };
    }).filter(function (x) { return x.amount > 0; });
  }

  async function analyze(question, state, month) {
    var sys = '너는 사용자의 개인 가계부 비서다. 아래 장부 요약에 있는 숫자만 근거로 삼고 없는 금액은 만들지 않는다. ' +
      '한국어로 다정하고 짧게(3~6문장) 답한다. 줄바꿈은 <br> 대신 실제 줄바꿈을 쓴다. 금액은 원 단위로 쉼표를 넣는다.';
    var prompt = '장부 요약\n' + summaryText(state, month) + '\n\n사용자 질문: ' + question + '\n\n위 자료를 바탕으로 조언해 주세요.';
    return await generate([{ text: prompt }], { system: sys });
  }

  global.MF.AI = {
    normKey: normKey, keyKind: keyKind, looksLikeKey: looksLikeKey, getKey: getKey, hasKey: hasKey,
    setKey: setKey, maskKey: maskKey, testKey: testKey, summary: summary, summaryText: summaryText,
    answer: answer, parseQuickAdd: parseQuickAdd, readReceipt: readReceipt, analyze: analyze, generate: generate
  };
})(window);
