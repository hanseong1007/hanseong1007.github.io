/* ============================================================
   exec-dashboard — query.js
   AI 경영 비서: 무료 규칙 엔진이 장부를 바로 계산해 표와 숫자로 답한다.
   Gemini 무료 키를 넣으면 규칙에 없는 자유 질문도 답한다(집계 요약만 보냄).
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, D = global.KDExecData;

  function monthFrom(q, today) {
    today = today || KD.todayStr();
    if (/지난\s*달|전\s*달|저번\s*달/.test(q)) return KD.addMonths(KD.monthOf(today), -1);
    if (/이번\s*달|이번달|당월|이번\s*월/.test(q)) return KD.monthOf(today);
    var m = /(\d{1,2})\s*월/.exec(q);
    if (m) {
      var mm = Number(m[1]);
      if (mm >= 1 && mm <= 12) return today.slice(0, 4) + '-' + KD.pad(mm);
    }
    return KD.monthOf(today);
  }
  function threshold(q, def) {
    var m = /(\d+)\s*일\s*(?:이상|넘|지난|경과)/.exec(q);
    if (m) return Number(m[1]);
    return def;
  }
  function findPartner(state, q) {
    var best = null;
    (state.partners || []).forEach(function (p) {
      if (!p.name) return;
      if (q.indexOf(p.name) >= 0 && (!best || p.name.length > best.length)) best = p.name;
    });
    return best;
  }
  function won(n) { return KD.won(n); }
  function rowsForCharges(list) {
    return {
      head: ['거래처', '거래일', '납기', '금액', '남은 금액', '경과'],
      rows: list.map(function (c) {
        return [c.partner, c.date, c.due || '-', won(c.total), won(c.remain), c.past ? 'D+' + c.past : '-'];
      })
    };
  }

  function helpText() {
    return '이렇게 물어보세요:\n· 미수금 제일 많은 거래처 알려줘\n· 3일 이상 연체된 곳은?\n· 이번 달 매출과 입금률은?\n· OO수산 잔액 얼마야?\n· 이번 달 발주 건수와 원가율\n· 소비기한 임박한 원물\n· 결재 대기 몇 건이야?';
  }

  function answerLocal(state, q, today) {
    today = today || KD.todayStr();
    var L = D.ledger(state, today);
    var pname = findPartner(state, q);
    var month = monthFrom(q, today);
    var K = D.kpi(state, month, today);

    /* 1) 도움말 */
    if (/도움말|사용법|뭘\s*할|무엇을\s*할|어떻게\s*물어/.test(q)) {
      return { text: helpText(), kind: 'help' };
    }

    /* 2) 거래처 하나를 콕 집은 질문 */
    if (pname) {
      var p = null;
      L.partners.forEach(function (x) { if (x.name === pname) p = x; });
      if (p) {
        var unpaid = p.unpaid.slice().sort(function (a, b) { return b.past - a.past; });
        return {
          text: p.name + ' — 청구 ' + won(p.chargeTotal) + ' · 입금 ' + won(p.payTotal) + ' · **미수 ' + won(p.balance) + '**' +
            (p.oldest > 0 ? ' (최장 ' + p.oldest + '일 경과)' : ' (연체 없음)'),
          table: unpaid.length ? rowsForCharges(unpaid) : null,
          kind: 'partner'
        };
      }
    }

    /* 3) 연체 */
    if (/연체|밀린|오래된|경과/.test(q)) {
      var th = threshold(q, 3);
      var list = [];
      L.partners.forEach(function (p) {
        p.charges.forEach(function (c) { if (c.remain > 0 && c.past >= th) list.push(c); });
      });
      list.sort(function (a, b) { return b.past - a.past; });
      var amt = list.reduce(function (a, c) { return a + c.remain; }, 0);
      if (!list.length) return { text: th + '일 이상 연체된 청구가 없습니다. 미수금은 ' + won(L.totals.balance) + '입니다.', kind: 'overdue' };
      return {
        text: th + '일 이상 연체 **' + list.length + '건 · ' + won(amt) + '** 입니다. 가장 오래된 곳은 ' + list[0].partner + ' (D+' + list[0].past + ', ' + won(list[0].remain) + ')입니다.',
        table: rowsForCharges(list.slice(0, 20)),
        kind: 'overdue'
      };
    }

    /* 4) 미수금 순위 */
    if (/미수|받을\s*돈|외상|잔액|정산/.test(q) && /많|순위|제일|가장|top|어디|누가|높/.test(q)) {
      var rank = L.partners.filter(function (p) { return p.balance > 0; })
        .sort(function (a, b) { return b.balance - a.balance; }).slice(0, 5);
      if (!rank.length) return { text: '미수금이 남은 거래처가 없습니다. 전부 입금 완료입니다.', kind: 'rank' };
      return {
        text: '미수금이 가장 많은 곳은 **' + rank[0].name + ' · ' + won(rank[0].balance) + '** 입니다. 전체 미수금은 ' + won(L.totals.balance) + '입니다.',
        table: {
          head: ['거래처', '미수 잔액', '청구', '입금', '최장 경과'],
          rows: rank.map(function (p) { return [p.name, won(p.balance), won(p.chargeTotal), won(p.payTotal), p.oldest ? 'D+' + p.oldest : '-']; })
        },
        kind: 'rank'
      };
    }

    /* 5) 미수금 전체 */
    if (/미수|받을\s*돈|외상/.test(q)) {
      var open = [];
      L.partners.forEach(function (p) { p.charges.forEach(function (c) { if (c.remain > 0) open.push(c); }); });
      open.sort(function (a, b) { return b.past - a.past; });
      return {
        text: '미수금 총액은 **' + won(L.totals.balance) + '** · 미수 ' + open.length + '건입니다. 3일 이상 연체는 ' + L.totals.overdueCount + '건(' + won(L.totals.overdueAmount) + ')입니다.',
        table: open.length ? rowsForCharges(open.slice(0, 12)) : null,
        kind: 'receivable'
      };
    }

    /* 5-1) 거래처별 매출·비중 */
    if (/(거래처별|거래처 마다|거래처마다|상위 거래처|매출 비중|비중)/.test(q) && /매출|판매|비중|순위|상위/.test(q)) {
      var byP = {};
      (state.charges || []).forEach(function (c) {
        if (KD.monthOf(c.date) !== month) return;
        byP[c.partner || '(거래처 없음)'] = (byP[c.partner || '(거래처 없음)'] || 0) + (Number(c.total) || 0);
      });
      var rank = Object.keys(byP).map(function (k) { return { name: k, amt: byP[k] }; })
        .sort(function (a, b) { return b.amt - a.amt; });
      if (!rank.length) return { text: KD.monthLabel(month) + '에는 아직 매출 기록이 없습니다.', kind: 'partner-sales' };
      var tot = rank.reduce(function (a, r) { return a + r.amt; }, 0);
      return {
        text: KD.monthLabel(month) + ' 매출은 **' + won(tot) + '** · ' + rank.length + '곳입니다. 가장 큰 곳은 **' + rank[0].name + ' (' + won(rank[0].amt) + ', ' + Math.round(rank[0].amt / tot * 100) + '%)** 입니다.',
        table: {
          head: ['거래처', '매출', '비중'],
          rows: rank.slice(0, 10).map(function (r) { return [r.name, won(r.amt), Math.round(r.amt / tot * 100) + '%']; })
        },
        kind: 'partner-sales'
      };
    }

    /* 6) 매출·입금률 */
    if (/매출|판매|입금률|수금|입금/.test(q)) {
      var trend = D.monthlyTrend(state, 6, month);
      var prev = trend.length > 1 ? trend[trend.length - 2] : null;
      var diff = prev && prev.sales ? Math.round((K.sales - prev.sales) / prev.sales * 1000) / 10 : null;
      var txt = KD.monthLabel(month) + ' 매출 **' + won(K.sales) + '** (' + K.salesCount + '건) · 입금 ' + won(K.paid) +
        ' · 입금률 **' + K.collectRate + '%**';
      if (diff != null) txt += '\n지난달 대비 ' + (diff >= 0 ? '+' : '') + diff + '%';
      if (K.todaySales) txt += '\n오늘 매출 ' + won(K.todaySales) + '.';
      return {
        text: txt,
        table: {
          head: ['월', '매출', '입금'],
          rows: trend.map(function (t) { return [KD.monthLabel(t.month), won(t.sales), won(t.paid)]; })
        },
        kind: 'sales'
      };
    }

    /* 7) 발주·원가 */
    if (/발주|매입|원가/.test(q)) {
      return {
        text: KD.monthLabel(month) + ' 발주 **' + K.orders + '건 · ' + won(K.orderAmount) + '** · 매출 대비 원가율 **' + K.costRate + '%** 입니다.' +
          (K.orders ? '' : '\n발주 자료가 없으면 AI 발주 인식 앱에서 문서를 저장해 주세요(자동으로 잡힙니다).'),
        kind: 'order'
      };
    }

    /* 8) 결재 */
    if (/결재|승인|전자결재/.test(q)) {
      return {
        text: '업무일지 결재 대기 **' + K.approvals + '건**입니다.' +
          (K.approvals ? '\n결재는 업무일지 앱에서 처리합니다.' : '\n대기 중인 결재가 없습니다.'),
        kind: 'approval',
        link: { href: '../worklog-app/', label: '업무일지 열기' }
      };
    }

    /* 9) 소비기한 */
    if (/소비기한|유통기한|임박|원물/.test(q)) {
      var soon = (state.expiry || []).map(function (x) {
        return { x: x, d: x.exp ? KD.dayDiff(today, x.exp) : null };
      }).filter(function (o) { return o.d != null && o.d <= 14; })
        .sort(function (a, b) { return a.d - b.d; });
      if (!soon.length) return { text: '2주 안에 소비기한이 끝나는 원물이 없습니다. (원물정보 앱 자료를 설정에서 직접 넣을 수 있습니다)', kind: 'expiry' };
      return {
        text: '소비기한 임박 **' + soon.length + '건**입니다. 가장 급한 것은 ' + soon[0].x.name + ' (' + (soon[0].d < 0 ? '지남' : 'D-' + soon[0].d) + ')입니다.',
        table: { head: ['품목', '소비기한', '남은 날'], rows: soon.map(function (o) { return [o.x.name, o.x.exp, o.d < 0 ? '지남(' + (-o.d) + '일)' : 'D-' + o.d]; }) },
        kind: 'expiry'
      };
    }

    /* 10) 거래처 목록 */
    if (/거래처|몇\s*곳|목록/.test(q)) {
      var ps = L.partners.filter(function (p) { return p.chargeTotal || p.payTotal; });
      return {
        text: '장부에 잡힌 거래처는 **' + ps.length + '곳**입니다. 미수금이 있는 곳 ' + ps.filter(function (p) { return p.balance > 0; }).length + '곳.',
        table: ps.length ? {
          head: ['거래처', '미수 잔액', '최근 청구', '최근 입금'],
          rows: ps.slice(0, 20).map(function (p) { return [p.name, won(p.balance), p.lastCharge || '-', p.lastPay || '-']; })
        } : null,
        kind: 'partners'
      };
    }

    /* 11) 오늘 */
    if (/오늘/.test(q)) {
      return { text: '오늘 매출 **' + won(K.todaySales) + '** · 이번 달 누적 ' + won(K.sales) + ' · 미수금 ' + won(L.totals.balance) + '.', kind: 'today' };
    }

    return null;
  }

  /* ---------- Gemini (선택) ---------- */
  function summary(state, month, today) {
    var L = D.ledger(state, today);
    var K = D.kpi(state, month, today);
    return {
      오늘: today,
      이번달: month,
      요약: {
        매출: K.sales, 매출건수: K.salesCount, 입금: K.paid, 입금률: K.collectRate + '%',
        미수금: K.receivable, 연체3일이상건수: K.overdueCount, 연체금액: K.overdueAmount,
        발주건수: K.orders, 발주금액: K.orderAmount, 원가율: K.costRate + '%', 결재대기: K.approvals, 소비기한임박: K.expirySoon
      },
      거래처: L.partners.slice(0, 15).map(function (p) {
        return { 이름: p.name, 미수잔액: p.balance, 청구: p.chargeTotal, 입금: p.payTotal, 최장경과일: p.oldest, 미수건수: p.unpaidCount };
      }),
      월별추이: D.monthlyTrend(state, 6, month)
    };
  }

  function payloadKey(state) {
    var s = (state.settings && state.settings.geminiKey) || '';
    return String(s).trim();
  }
  function models(state) {
    var saved = (state.settings && state.settings.aiModel) || '';
    var list = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
    if (saved && list.indexOf(saved) < 0) list.unshift(saved);
    return list;
  }
  function callModel(model, key, body) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    function send(header) {
      var opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      var u = url;
      if (header) opt.headers['x-goog-api-key'] = key; else u += '?key=' + encodeURIComponent(key);
      return fetch(u, opt);
    }
    return send(true).catch(function () { return send(false); }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var msg = '';
          try { var j = JSON.parse(t); msg = (j.error && j.error.message) || ''; } catch (e) {}
          if (r.status === 429) msg = '무료 사용량을 다 썼습니다(429). 잠시 뒤 다시 해 주세요.';
          else if (r.status === 400 || r.status === 401) msg = 'API 키가 올바르지 않습니다. 설정에서 키를 확인해 주세요.';
          throw new Error(msg || ('AI 요청 실패(' + r.status + ')'));
        }
        var j = JSON.parse(t);
        var parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (!out) throw new Error('AI 응답이 비어 있습니다');
        return out;
      });
    }, function () { throw new Error('AI 서버에 연결하지 못했습니다 · 인터넷을 확인해 주세요.'); });
  }
  async function answerAi(state, q, month, today) {
    var key = payloadKey(state);
    if (!key) throw new Error('NO_KEY');
    var sum = summary(state, month, today);
    var body = {
      contents: [{ role: 'user', parts: [{ text:
        '다음은 경덕농수산 경영 장부의 집계다. 이 숫자만 근거로 질문에 한국어로 3문장 이내로 답해라. 없는 값은 모른다고 해라. 금액은 원 단위.\n' +
        JSON.stringify(sum) + '\n\n질문: ' + q }] }],
      systemInstruction: { parts: [{ text: '너는 수산물 도매 회사의 경영 비서다. 표를 지어내지 말고 주어진 집계만 쓴다.' }] },
      generationConfig: { temperature: 0.2, maxOutputTokens: 500 }
    };
    var lastErr = null, list = models(state);
    for (var i = 0; i < list.length; i++) {
      try { return await callModel(list[i], key, body); }
      catch (e) { lastErr = e; if (/키|429|연결하지/.test(e.message)) break; }
    }
    throw lastErr || new Error('AI 요청에 실패했습니다');
  }

  async function answer(state, q, opts) {
    opts = opts || {};
    var today = opts.today || KD.todayStr();
    var month = monthFrom(q, today);
    var local = answerLocal(state, q, today);
    if (local) return Object.assign({ via: 'rules' }, local);
    if (payloadKey(state)) {
      try {
        var txt = await answerAi(state, q, month, today);
        return { text: txt, via: 'ai', kind: 'ai' };
      } catch (e) {
        return { text: 'AI에 물어보지 못했습니다: ' + e.message + '\n\n' + helpText(), via: 'ai-err', kind: 'help' };
      }
    }
    return { text: '무료 규칙으로는 이 질문을 알아듣지 못했습니다.\n\n' + helpText(), via: 'rules', kind: 'help' };
  }

  global.KDExecQuery = { answer: answer, answerLocal: answerLocal, helpText: helpText, summary: summary };
})(window);
