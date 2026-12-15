/* ============================================================
   내 주식 관리 — app.js
   시작하기 · 탭 이동 · 버튼 연결
   ============================================================ */
(function (global) {
  'use strict';
  var M = global.MS, D = M.Data, S = M.Sync, UI = M.UI;
  var $ = M.$, $$ = M.$$;

  function st() { return M.Store.state; }

  /* ═══════════ 시작 ═══════════ */
  async function boot() {
    try { await M.Store.init(); } catch (e) { console.error(e); }
    $('#app').hidden = false;
    bindStatic();

    var ui = M.readJSON(M.LS.ui, { view: 'home' }) || { view: 'home' };
    UI.go(ui.view || 'home');
    UI.renderAll();
    S.setDot(S.isOn() ? 'ok' : '');

    if (S.isOn()) {
      S.syncNow().then(function () { UI.renderAll(); S.setDot('ok'); }).catch(function () { S.setDot('off'); });
    }
    if (st().settings.autoQuote !== false) UI.refreshQuotes(true);

    /* 5분마다 조용히 시세만 새로 (화면에 알리지 않음) */
    setInterval(function () {
      if (document.hidden) return;
      if (st().settings.autoQuote === false) return;
      UI.refreshQuotes(true);
    }, 5 * 60 * 1000);

    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) {}
    }
  }

  function bindStatic() {
    /* 탭 */
    $$('#tabs button').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.go); });
    });
    $('#fab').addEventListener('click', function () { UI.stockForm(null); });
    $('#btnRefresh').addEventListener('click', function () { UI.refreshQuotes(false); });
    $('#btnAddStock').addEventListener('click', function () { UI.stockForm(null); });
    $('#btnAddWatch').addEventListener('click', function () { UI.watchForm(); });
    $('#btnPrintHome').addEventListener('click', function () { UI.doPrint('portfolio'); });
    $('#btnBrief').addEventListener('click', function () { UI.loadBrief(false); });
    $('#btnAddTrade').addEventListener('click', function () { UI.tradeForm(null); });
    $('#btnAddPrin').addEventListener('click', function () { UI.prinForm(); });
    $('#btnAddReview').addEventListener('click', function () { UI.reviewForm(); });
    $('#btnPrintJournal').addEventListener('click', function () { UI.doPrint('journal'); });

    /* 계산기 입력 */
    ['calcAmount', 'calcQty', 'calcPrice'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', M.debounce(UI.renderCalc, 180));
    });
    $$('#calcMode button').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#calcMode button').forEach(function (x) { x.classList.toggle('on', x === b); });
        var mode = b.dataset.mode;
        $('#calcAmountWrap').hidden = mode !== 'amount';
        $('#calcQtyWrap').hidden = mode !== 'qty';
        UI.setCalcMode(mode);
      });
    });
    $$('#calcQuick button').forEach(function (b) {
      b.addEventListener('click', function () {
        var amt = b.dataset.amt;
        $('#calcAmount').value = amt && amt !== '0' ? M.fmt(amt) : '';
        UI.renderCalc();
      });
    });

    /* 목록 안의 버튼들 */
    document.addEventListener('click', onAction);
    document.addEventListener('change', onChange);
  }

  async function onAction(e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.dataset.act, id = el.dataset.id;
    var s = st();

    if (act === 'addStock') { UI.stockForm(null); return; }
    if (act === 'go') { UI.go(el.dataset.go); return; }

    if (act === 'edit') {
      var stock = s.stocks.filter(function (x) { return x.id === id; })[0];
      if (stock) UI.stockForm(stock);
      return;
    }
    if (act === 'price') { UI.priceForm(id); return; }
    if (act === 'calc') {
      var hs = s.stocks.filter(function (x) { return x.id === id; })[0];
      if (!hs) return;
      UI.go('calc');
      UI.calcPick(id);
      return;
    }
    if (act === 'calcPick') { UI.calcPick(id); return; }
    if (act === 'calcTrade') {
      var cs = s.stocks.filter(function (x) { return x.id === id; })[0];
      var plan = UI.lastPlan ? UI.lastPlan(id) : null;
      UI.tradeForm({ stockId: id, qty: plan ? plan.addQty : null, price: plan ? plan.buyPrice : (cs ? cs.price : null) });
      return;
    }
    if (act === 'delWatch') {
      if (!confirm('관심 종목에서 지울까요?')) return;
      s.watch = s.watch.filter(function (x) { return x.id !== id; });
      s.tomb[id] = Date.now();
      await M.Store.saveNow(); S.schedule(); UI.renderAll(); UI.toast('지웠어요');
      return;
    }
    if (act === 'delTrade') {
      if (!confirm('이 매매 기록을 지울까요? (보유 수량은 그대로입니다)')) return;
      D.removeTrade(s, id);
      await M.Store.saveNow(); S.schedule(); UI.renderAll(); UI.toast('지웠어요');
      return;
    }
    if (act === 'delReview') {
      if (!confirm('이 복기 노트를 지울까요?')) return;
      s.reviews = s.reviews.filter(function (x) { return x.id !== id; });
      s.tomb[id] = Date.now();
      await M.Store.saveNow(); S.schedule(); UI.renderAll(); UI.toast('지웠어요');
      return;
    }
    if (act === 'delPrin') {
      if (!confirm('이 원칙을 지울까요?')) return;
      s.principles = s.principles.filter(function (x) { return x.id !== id; });
      s.tomb[id] = Date.now();
      await M.Store.saveNow(); S.schedule(); UI.renderAll();
      return;
    }
    if (act === 'printHome') { UI.doPrint('portfolio'); return; }
    if (act === 'printJournal') { UI.doPrint('journal'); return; }
    if (act === 'refresh') { UI.refreshQuotes(false); return; }
    if (act === 'brief') { UI.loadBrief(false); return; }
    if (act === 'syncHelp') { UI.syncHelp(); return; }
    if (act === 'genPw') {
      var pw = S.suggestPassword();
      var inp = $('#syncPw');
      if (inp) { inp.type = 'text'; inp.value = pw; }
      UI.toast('암호: ' + pw + ' — 이 암호를 기억해 두세요');
      return;
    }
    if (act === 'syncConnect') { await doConnect(); return; }
    if (act === 'syncNow') {
      try { var r = await S.syncNow(); S.setDot('ok', r.at); UI.renderAll(); UI.toast('구글 시트와 맞췄어요'); }
      catch (err) { S.setDot('off'); UI.toast(err.message || '동기화하지 못했습니다', true); }
      return;
    }
    if (act === 'syncOff') {
      if (!confirm('이 기기에서 동기화를 끊을까요? 시트의 자료는 그대로 남습니다.')) return;
      S.disconnect(); S.setDot(''); UI.renderSet(); UI.bindSet(); UI.toast('동기화를 끊었어요');
      return;
    }
    if (act === 'export') {
      var data = { app: 'my-stock', at: new Date().toISOString(), data: st() };
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '내주식관리-백업-' + M.todayStr() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      UI.toast('백업 파일을 내려받았어요');
      return;
    }
    if (act === 'wipe') {
      if (!confirm('이 기기의 종목·매매·복기 기록을 모두 지울까요? 되돌릴 수 없습니다.')) return;
      if (!confirm('정말 지울까요? 시트에 백업이 있으면 동기화로 되살릴 수 있습니다.')) return;
      await M.Store.wipe(); UI.renderAll(); UI.toast('자료를 지웠습니다');
      return;
    }
  }

  async function doConnect() {
    var url = $('#syncUrl') ? $('#syncUrl').value.trim() : '';
    var pw = $('#syncPw') ? $('#syncPw').value.trim() : '';
    if (!url) { UI.toast('Apps Script 웹앱 주소를 넣어 주세요', true); return; }
    if (!pw) { UI.toast('동기화 암호를 넣어 주세요 (6자 이상)', true); return; }
    try {
      await S.connect(url, pw);
      var r = await S.syncNow();
      S.setDot('ok', r.at);
      UI.renderAll();
      UI.toast(r.skipped ? '연결됐어요 — 아직 올릴 자료가 없어서 시트는 비어 있습니다' : '연결됐어요 — 이제 폰·PC 가 같은 자료를 봅니다');
    } catch (e) {
      S.disconnect();
      S.setDot('');
      UI.renderSet(); UI.bindSet();
      UI.toast(e.message || '연결하지 못했습니다', true);
    }
  }

  async function onChange(e) {
    var el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.act === 'prinCheck') {
      var s = st();
      el.parentNode.classList.toggle('checked', el.checked);
      if (!s.settings.checkDate) s.settings.checkDate = M.todayStr();
      if (s.settings.checkDate !== M.todayStr()) { s.settings.checkDate = M.todayStr(); s.settings.checked = []; }
      var idx = $$('#prinList .prin input[type=checkbox]').indexOf(el);
      s.settings.checked = s.settings.checked || [];
      if (el.checked) { if (s.settings.checked.indexOf(idx) < 0) s.settings.checked.push(idx); }
      else s.settings.checked = s.settings.checked.filter(function (i) { return i !== idx; });
      M.Store.save();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
