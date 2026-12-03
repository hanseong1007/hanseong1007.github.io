/* ============================================================
   나의 가계부 — ui.js
   화면 그리기 · 입력 창 · 가져오기/내보내기 · 비서 대화
   ============================================================ */
(function (global) {
  'use strict';
  var MF = global.MF, D = MF.Data, U = MF.Import, AI = MF.AI;
  var $ = MF.$, $$ = MF.$$, esc = MF.esc, won = MF.won, num = MF.fmtNum, pad = MF.pad;
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  function shortWon(n) {
    n = Number(n) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (n >= 10000) return Math.round(n / 10000) + '만';
    return num(n);
  }
  function dayLabel(dateStr) {
    var d = MF.parseYmd(dateStr);
    if (!d) return dateStr;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')';
  }
  function catIcon(c) { return D.CAT_ICON[c] || '📌'; }

  var UI = {
    month: MF.thisMonth(),
    view: 'home',
    filter: { type: 'all', cat: 'all', q: '' },
    chat: [],
    pending: {},
    _suggest: null,

    /* ---------- 시작 ---------- */
    init() {
      if (this._inited) { this.renderAll(); this.bootChat(); return; }
      this._inited = true;
      var ui = MF.readJSON(MF.LS.ui, null);
      if (ui && ui.month) this.month = ui.month;
      this.bind();
      this.renderAll();
      this.bootChat();
      this.syncBadge(MF.Sync.isOn() ? '☁️ 연결됨' : '☁️ 시트 백업');
    },

    bind() {
      var self = this;
      $('#tabs').addEventListener('click', function (e) {
        var b = e.target.closest('[data-go]'); if (b) self.go(b.getAttribute('data-go'));
      });
      document.addEventListener('click', function (e) {
        var g = e.target.closest('[data-go]');
        if (g && !g.closest('#tabs')) self.go(g.getAttribute('data-go'));
        var w = e.target.closest('[data-welcome]');
        if (w) {
          if (w.getAttribute('data-welcome') === 'sample') self.fillSample();
          else self.openTxForm(null, '첫 지출이나 수입을 적어 보세요.');
        }
      });
      $('#mPrev').onclick = function () { self.month = MF.addMonths(self.month, -1); self.saveUi(); self.renderAll(); };
      $('#mNext').onclick = function () { self.month = MF.addMonths(self.month, 1); self.saveUi(); self.renderAll(); };
      $('#mToday').onclick = function () { self.month = MF.thisMonth(); self.saveUi(); self.renderAll(); };
      $('#fab').onclick = function () { self.openTxForm(null); };
      $('#budgetEdit').onclick = function () { self.openBudget(); };
      $('#btnImport').onclick = function () { self.openImport(); };
      $('#btnExport').onclick = function () { self.openExport(); };
      $('#qSearch').addEventListener('input', MF.debounce(function (e) { self.filter.q = e.target.value; self.renderTx(); }, 150));
      $('#qClear').onclick = function () { $('#qSearch').value = ''; self.filter.q = ''; self.renderTx(); };
      $('#fType').addEventListener('click', function (e) {
        var b = e.target.closest('[data-type]'); if (!b) return;
        self.filter.type = b.getAttribute('data-type'); self.filter.cat = 'all'; self.renderTx();
      });
      $('#fCat').addEventListener('click', function (e) {
        var b = e.target.closest('[data-cat]'); if (!b) return;
        self.filter.cat = b.getAttribute('data-cat'); self.renderTx();
      });
      $('#subAdd').onclick = function () { self.openSubForm(null); };
      $('#suggestAgain').onclick = function () { self._suggest = null; self.renderSubs(); };
      $('#suggestList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-addsub]'); if (!b) return;
        var i = Number(b.getAttribute('data-addsub'));
        var sg = (self._suggest || [])[i]; if (!sg) return;
        D.addSub(MF.Store.state, sg);
        self._suggest = null;
        self.renderSubs(); self.renderHome();
        self.toast('구독에 등록했어요');
      });
      $('#chatForm').addEventListener('submit', function (e) { e.preventDefault(); var v = $('#chatInput').value.trim(); if (!v) return; $('#chatInput').value = ''; self.sendMessage(v); });
      $('#chatChips').addEventListener('click', function (e) {
        var b = e.target.closest('[data-q]'); if (b) self.sendMessage(b.getAttribute('data-q'));
      });
      $('#chatLog').addEventListener('click', function (e) {
        var p = e.target.closest('[data-prop]');
        if (p) { self.confirmProposal(p.getAttribute('data-prop')); return; }
        var x = e.target.closest('[data-drop]');
        if (x) { delete self.pending[x.getAttribute('data-drop')]; self.renderChat(); return; }
        var a = e.target.closest('[data-aiq]');
        if (a) { self.askGemini(a.getAttribute('data-aiq')); }
      });
      $('#aiSetup').onclick = function () { self.go('set'); setTimeout(function () { var el = document.getElementById('aiKeyInput'); if (el) el.focus(); }, 120); };
      $('#receiptInput').onchange = function (e) { var f = e.target.files[0]; e.target.value = ''; if (f) self.handleReceipt(f); };
      $('#cameraInput').onchange = function (e) { var f = e.target.files[0]; e.target.value = ''; if (f) self.handleReceipt(f); };
      $('#btnSync').onclick = function () { self.openSync(); };
      $('#btnLockNow').onclick = function () { self.lockNow(); };
      $('#setBody').addEventListener('click', function (e) { self.onSettingClick(e); });
      $('#setBody').addEventListener('change', function (e) {
        if (e.target && e.target.id === 'aiKeyInput') { /* 저장 버튼으로만 저장 */ }
      });
    },

    saveUi() { MF.writeJSON(MF.LS.ui, { month: this.month, view: this.view }); },

    go(view) {
      this.view = view;
      ['home', 'tx', 'subs', 'ai', 'set'].forEach(function (v) {
        var el = document.getElementById('v-' + v);
        if (el) el.hidden = v !== view;
      });
      $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === view); });
      $('#monthbar').hidden = !(view === 'home' || view === 'tx');
      $('#fab').hidden = view === 'ai' || view === 'set';
      this.saveUi();
      if (view === 'home') this.renderHome();
      if (view === 'tx') this.renderTx();
      if (view === 'subs') this.renderSubs();
      if (view === 'ai') { this.renderAI(); this.scrollChat(); }
      if (view === 'set') this.renderSettings();
      window.scrollTo(0, 0);
    },

    renderAll() {
      $('#monthLabel').textContent = MF.monthLabel(this.month);
      if (this.view === 'home') this.renderHome();
      if (this.view === 'tx') this.renderTx();
      if (this.view === 'subs') this.renderSubs();
      if (this.view === 'ai') this.renderAI();
      if (this.view === 'set') this.renderSettings();
    },

    toast(msg, ms) {
      var t = $('#toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(this._tt);
      this._tt = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
    },

    syncBadge(text) {
      var b = $('#btnSync');
      if (b) b.title = text;
      var st = $('#aiStateText');
    },

    /* ---------- 홈 ---------- */
    renderHome() {
      var s = MF.Store.state; if (!s) return;
      var list = D.txOfMonth(s, this.month);
      var t = D.totals(list);
      var slot = $('#welcomeSlot');
      if (slot) {
        slot.innerHTML = (!s.tx.length && !MF.Store.lockRec) ?
          '<div class="card" style="border:1.5px solid #b9e2d6;background:linear-gradient(135deg,#f2fbf8,#ffffff)">' +
          '<div style="font-size:15px;font-weight:800;margin-bottom:4px">처음 오셨나요? 👋</div>' +
          '<div class="tiny" style="margin-bottom:10px">샘플로 먼저 둘러보거나, 첫 내역을 바로 적어 보세요. 둘 다 이 기기 안에서만 저장됩니다.</div>' +
          '<div class="row"><button class="btn sm primary" data-welcome="sample">✨ 샘플로 둘러보기</button>' +
          '<button class="btn sm" data-welcome="add">+ 첫 내역 적기</button></div></div>' : '';
      }
      $('#hExpense').innerHTML = num(t.expense) + '<small>원</small>';
      $('#hIncome').textContent = won(t.income);
      $('#hNet').textContent = (t.net < 0 ? '−' : '') + won(Math.abs(t.net));

      var b = D.budgetOf(s, this.month);
      var spent = t.expense;
      if (b.total) {
        var pct = Math.round(spent / b.total * 100);
        $('#bSpent').innerHTML = '<b>' + won(spent) + '</b> 사용';
        $('#bTotal').textContent = '예산 ' + won(b.total);
        $('#bGaugeWrap').classList.toggle('over', pct > 100);
        $('#bGauge').style.width = Math.min(100, pct) + '%';
        var left = b.total - spent;
        $('#bLeft').innerHTML = left >= 0 ? ('남은 금액 <b>' + won(left) + '</b>') : ('<b style="color:var(--expense)">' + won(-left) + ' 초과</b>');
        $('#bPct').textContent = pct + '%';
      } else {
        $('#bSpent').innerHTML = '<b>' + won(spent) + '</b> 사용';
        $('#bTotal').textContent = '예산을 정해 보세요';
        $('#bGaugeWrap').classList.remove('over');
        $('#bGauge').style.width = '0%';
        $('#bLeft').textContent = '이번 달 예산을 넣으면 진행률을 보여 드려요';
        $('#bPct').textContent = '';
      }

      var cats = D.catTotals(list);
      this.renderDonut(cats, t.expense);
      $('#catSum').textContent = cats.length ? cats.length + '개 분류' : '';

      var up = D.upcomingSubs(s, 45).slice(0, 4);
      $('#homeSubs').innerHTML = up.length ? up.map(function (x) {
        var d = x.d;
        return '<div class="sub-item" role="button" tabindex="0" data-sub="' + x.sub.id + '">' +
          '<div class="ico">' + catIcon(x.sub.cat) + '</div>' +
          '<div style="min-width:0"><div class="n">' + esc(x.sub.name) + '</div><div class="d">' + (d === 0 ? '오늘 결제' : d + '일 뒤') + ' · ' + (x.date.getMonth() + 1) + '.' + pad(x.date.getDate()) + '</div></div>' +
          '<div class="right"><div class="a">' + won(x.sub.amount) + '</div><span class="dday' + (d <= 3 ? ' near' : '') + '">' + (d === 0 ? 'D-day' : 'D-' + d) + '</span></div></div>';
      }).join('') : '<div class="empty">등록된 정기구독이 없어요.<br><button class="btn sm" data-go="subs">구독 추가하기</button></div>';
      $('#homeSubs').querySelectorAll('[data-sub]').forEach(function (el) {
        el.onclick = function () {
          var sub = s.subs.filter(function (x) { return x.id === el.getAttribute('data-sub'); })[0];
          if (sub) UI.openSubForm(sub);
        };
      });

      var recent = list.slice(0, 5);
      $('#homeRecent').innerHTML = recent.length ? recent.map(function (x) {
        return '<div class="tx" role="button" tabindex="0" data-tx="' + x.id + '" style="box-shadow:none">' +
          '<div class="ico">' + catIcon(x.cat) + '</div><div class="body"><div class="n">' + esc(x.merchant) + '</div>' +
          '<div class="m">' + esc(x.cat) + ' · ' + esc(x.method) + '</div></div>' +
          '<div class="am ' + (x.type === 'income' ? 'in' : 'out') + '">' + (x.type === 'income' ? '+' : '−') + num(x.amount) + '<small>' + esc(x.date.slice(5).replace('-', '.')) + '</small></div></div>';
      }).join('') : '<div class="empty">아직 내역이 없어요.<br><b>+</b> 버튼으로 첫 기록을 남겨 보세요.</div>';
      $('#homeRecent').querySelectorAll('[data-tx]').forEach(function (el) {
        el.onclick = function () {
          var tx = s.tx.filter(function (x) { return x.id === el.getAttribute('data-tx'); })[0];
          if (tx) UI.openTxForm(tx);
        };
      });
    },

    renderDonut(cats, total) {
      var C = 2 * Math.PI * 54;
      var html = '';
      if (!total || !cats.length) {
        html = '<svg viewBox="0 0 120 120" width="136" height="136"><circle cx="60" cy="60" r="54" fill="none" stroke="#edf2f4" stroke-width="18"/></svg>' +
          '<div class="center"><div class="k">이번 달</div><div class="v">0원</div></div>';
        $('#donut').innerHTML = html;
        $('#legend').innerHTML = '<div class="empty" style="padding:10px 0">지출을 넣으면 분류별로 보여 드려요</div>';
        return;
      }
      var acc = 0;
      cats.forEach(function (c) {
        var len = C * (c.amount / total);
        html += '<circle cx="60" cy="60" r="54" fill="none" stroke="' + c.color + '" stroke-width="18" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-acc).toFixed(2) + '"></circle>';
        acc += len;
      });
      $('#donut').innerHTML = '<svg viewBox="0 0 120 120" width="136" height="136">' + html + '</svg>' +
        '<div class="center"><div class="k">이번 달 지출</div><div class="v">' + shortWon(total) + '</div></div>';
      $('#legend').innerHTML = cats.slice(0, 6).map(function (c) {
        var p = total ? Math.round(c.amount / total * 100) : 0;
        return '<div class="legend-row" title="' + won(c.amount) + '"><span class="dot" style="background:' + c.color + '"></span>' +
          '<span class="n">' + esc(c.cat) + '</span><span class="p">' + p + '%</span></div>';
      }).join('');
    },

    /* ---------- 내역 ---------- */
    renderTx() {
      var s = MF.Store.state; if (!s) return;
      var f = this.filter;
      var monthList = D.txOfMonth(s, this.month);
      var catsPresent = {};
      monthList.forEach(function (t) { catsPresent[t.cat || '기타'] = 1; });
      var pool = f.type === 'income' ? D.INCOME_CATS : f.type === 'expense' ? D.EXPENSE_CATS : D.EXPENSE_CATS.concat(D.INCOME_CATS);
      var catList = pool.filter(function (c) { return catsPresent[c]; });
      if (f.cat !== 'all' && catList.indexOf(f.cat) < 0) f.cat = 'all';
      var chips = ['<button class="chip' + (f.cat === 'all' ? ' on' : '') + '" data-cat="all">분류 전체</button>'];
      catList.forEach(function (c) {
        chips.push('<button class="chip' + (f.cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>');
      });
      $('#fCat').innerHTML = chips.join('');
      $$('#fType [data-type]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === f.type); });

      var q = f.q.trim().toLowerCase();
      var list = monthList.filter(function (t) {
        if (f.type !== 'all' && t.type !== f.type) return false;
        if (f.cat !== 'all' && (t.cat || '기타') !== f.cat) return false;
        if (q) {
          var hay = (t.merchant + ' ' + (t.memo || '') + ' ' + t.cat + ' ' + t.method).toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });
      var t = D.totals(list);
      $('#txSummary').textContent = list.length + '건 · 지출 ' + won(t.expense) + ' · 수입 ' + won(t.income);
      var ph = $('#printHead');
      if (ph) ph.innerHTML = '<h2 style="font-size:16px;margin-bottom:4px">나의 가계부 — ' + esc(MF.monthLabel(this.month)) + '</h2>' +
        '<div style="font-size:12px;color:#555">지출 ' + won(t.expense) + ' · 수입 ' + won(t.income) + ' · 순잔액 ' + won(t.net) + ' · ' + list.length + '건</div>' +
        '<div style="font-size:10px;color:#888;margin-top:2px">' + esc(MF.todayStr()) + ' 인쇄</div>';

      if (!list.length) {
        $('#txList').innerHTML = '<div class="card"><div class="empty">' + (monthList.length ? '조건에 맞는 내역이 없어요' : MF.monthLabel(this.month) + ' 내역이 없어요') + '<br><button class="btn sm primary" id="emptyAdd">+ 내역 추가</button></div></div>';
        var add = $('#emptyAdd'); if (add) add.onclick = function () { UI.openTxForm(null); };
        return;
      }
      var groups = {}, order = [];
      list.forEach(function (x) {
        if (!groups[x.date]) { groups[x.date] = []; order.push(x.date); }
        groups[x.date].push(x);
      });
      var html = order.map(function (date) {
        var items = groups[date];
        var dayOut = 0, dayIn = 0;
        items.forEach(function (x) { if (x.type === 'income') dayIn += Number(x.amount) || 0; else dayOut += Number(x.amount) || 0; });
        var dayTxt = dayOut && dayIn ? ('−' + won(dayOut) + ' / +' + won(dayIn)) : dayOut ? ('−' + won(dayOut)) : ('+' + won(dayIn));
        return '<div class="day-head"><span>' + dayLabel(date) + '</span><span>' + dayTxt + '</span></div>' +
          items.map(function (x) {
            return '<button class="tx" data-tx="' + x.id + '">' +
              '<span class="ico">' + catIcon(x.cat) + '</span>' +
              '<span class="body"><span class="n">' + esc(x.merchant) + '</span>' +
              '<span class="m"><span>' + esc(x.cat) + '</span><span>·</span><span>' + esc(x.method) + '</span>' + (x.memo ? '<span>· ' + esc(x.memo) + '</span>' : '') + '</span></span>' +
              '<span class="am ' + (x.type === 'income' ? 'in' : 'out') + '">' + (x.type === 'income' ? '+' : '−') + num(x.amount) + '원</span></button>';
          }).join('');
      }).join('');
      $('#txList').innerHTML = html;
      $$('#txList [data-tx]').forEach(function (el) {
        el.onclick = function () {
          var tx = s.tx.filter(function (x) { return x.id === el.getAttribute('data-tx'); })[0];
          if (tx) UI.openTxForm(tx);
        };
      });
    },

    /* ---------- 구독 ---------- */
    renderSubs() {
      var s = MF.Store.state; if (!s) return;
      $('#subTotal').textContent = won(D.monthlySubTotal(s));
      var subs = s.subs.slice().sort(function (a, b) {
        if ((a.active !== false) !== (b.active !== false)) return a.active === false ? 1 : -1;
        return D.nextPay(a) - D.nextPay(b);
      });
      $('#subList').innerHTML = subs.length ? subs.map(function (x) {
        var np = D.nextPay(x), d = D.dday(np);
        return '<button class="sub-item" data-sub="' + x.id + '" style="width:100%;text-align:left;' + (x.active === false ? 'opacity:.5' : '') + '">' +
          '<span class="ico">' + catIcon(x.cat) + '</span>' +
          '<span style="min-width:0;flex:1"><span class="n">' + esc(x.name) + '</span>' +
          '<span class="d">' + (x.cycle === 'yearly' ? '매년 ' + (x.month || 1) + '월 ' + x.day + '일' : '매월 ' + x.day + '일') + ' · ' + esc(x.method) + (x.active === false ? ' · 해지' : '') + '</span></span>' +
          '<span class="right"><span class="a">' + won(x.amount) + '</span>' + (x.cycle === 'yearly' ? '<span class="d">연</span>' : '') +
          (x.active !== false ? '<br><span class="dday' + (d <= 3 ? ' near' : '') + '">' + (d === 0 ? 'D-day' : 'D-' + d) + '</span>' : '') + '</span></button>';
      }).join('') : '<div class="empty">정기구독을 추가하면 다음 결제일과 한 달 고정비를 알려 드려요.</div>';
      $$('#subList [data-sub]').forEach(function (el) {
        el.onclick = function () {
          var sub = s.subs.filter(function (x) { return x.id === el.getAttribute('data-sub'); })[0];
          if (sub) UI.openSubForm(sub);
        };
      });

      if (!this._suggest) this._suggest = D.detectSubs(s, 5);
      var sg = this._suggest;
      $('#suggestCard').hidden = false;
      $('#suggestList').innerHTML = sg.length ? sg.map(function (x, i) {
        return '<div class="sub-item"><div class="ico">🔍</div><div style="min-width:0;flex:1"><div class="n">' + esc(x.name) + '</div>' +
          '<div class="d">' + x.months + '개월 반복 · ' + won(x.amount) + ' · 매월 ' + x.day + '일쯤</div></div>' +
          '<button class="btn sm primary" data-addsub="' + i + '">등록</button></div>';
      }).join('') : '<div class="empty">새로 찾은 정기결제가 없어요.<br>(두 달 이상 같은 금액으로 나간 결제를 찾습니다)</div>';
    },

    /* ---------- AI ---------- */
    bootChat() {
      if (this.chat.length) return;
      this.chat.push({
        role: 'bot',
        html: '안녕하세요! <b>나의 가계부 비서</b>예요.<br>이번 달 돈 이야기를 바로 답해 드리고, “오늘 점심 김밥천국 8500원 카드”처럼 쓰면 그대로 등록해 드려요.'
      });
      this.renderChat();
    },

    renderAI() {
      var key = AI.hasKey();
      $('#aiState').classList.toggle('on', key);
      $('#aiStateText').textContent = key ? ('Gemini 연결됨 · ' + AI.maskKey()) : '무료 모드 (내장 분석 · 키 없이 동작)';
      this.renderChat();
    },

    renderChat() {
      var self = this;
      $('#chatLog').innerHTML = this.chat.map(function (m) {
        if (m.role === 'me') return '<div class="msg me">' + esc(m.text) + '</div>';
        var extra = '';
        if (m.proposal) {
          var p = m.proposal;
          extra = '<div class="proposal">' +
            '<div class="proposal-line"><span>' + esc(p.date) + '</span><span>' + (p.type === 'income' ? '수입' : '지출') + '</span></div>' +
            '<div class="proposal-line"><span><b>' + esc(p.merchant) + '</b></span><span><b>' + won(p.amount) + '</b></span></div>' +
            '<div class="proposal-line"><span>' + esc(p.cat) + ' · ' + esc(p.method) + '</span></div>' +
            '<div class="row" style="margin-top:8px"><button class="btn sm primary" data-prop="' + m.pid + '">등록하기</button>' +
            '<button class="btn sm ghost" data-drop="' + m.pid + '">취소</button></div></div>';
        }
        var aibtn = m.aiq ? '<div style="margin-top:7px"><button class="btn sm" data-aiq="' + esc(m.aiq) + '">🤖 AI에게 더 물어보기</button></div>' : '';
        return '<div class="msg bot">' + m.html + extra + aibtn + '</div>';
      }).join('');
    },

    scrollChat() { var el = $('#chatLog'); if (el) el.scrollTop = el.scrollHeight; },

    pushChat(m) { this.chat.push(m); if (this.chat.length > 60) this.chat = this.chat.slice(-60); this.renderChat(); this.scrollChat(); },

    sendMessage(text) {
      var self = this;
      var s = MF.Store.state;
      this.pushChat({ role: 'me', text: text });
      this.go('ai');
      var prop = AI.parseQuickAdd(text, s);
      if (prop) {
        var pid = 'p' + Date.now();
        this.pending[pid] = prop;
        var html = '이렇게 등록할까요?';
        if (prop.type === 'income') html = '수입으로 등록할까요?';
        this.pushChat({ role: 'bot', html: html, proposal: prop, pid: pid });
        return;
      }
      var a = AI.answer(text, s, this.month);
      var msg = { role: 'bot', html: a.html };
      if (AI.hasKey() && /분석|조언|줄이|어떻게|왜|추천|살펴|자세히/.test(text)) { this.askGemini(text); return; }
      if (AI.hasKey()) msg.aiq = text;
      this.pushChat(msg);
    },

    askGemini(text) {
      var self = this;
      this.pushChat({ role: 'bot', html: '<span class="typing"><i></i><i></i><i></i></span>' });
      var idx = this.chat.length - 1;
      AI.analyze(text, MF.Store.state, this.month).then(function (out) {
        self.chat[idx] = { role: 'bot', html: esc(out).replace(/\n/g, '<br>') };
        self.renderChat(); self.scrollChat();
      }).catch(function (e) {
        self.chat[idx] = { role: 'bot', html: esc(e.message === 'NO_KEY' ? 'AI 키가 없어요. 설정에서 Gemini 무료 키를 넣어 주세요.' : e.message) };
        self.renderChat(); self.scrollChat();
      });
    },

    confirmProposal(pid) {
      var p = this.pending[pid]; if (!p) return;
      var s = MF.Store.state;
      var rec = D.addTx(s, p);
      delete this.pending[pid];
      this.renderChat();
      if (rec) {
        this.pushChat({ role: 'bot', html: '✅ <b>' + esc(rec.merchant) + '</b> ' + won(rec.amount) + '을 ' + esc(rec.cat) + '으로 등록했어요.' });
        this.toast('등록했어요');
        this._suggest = null;
        this.renderHome(); this.renderTx();
      }
    },

    handleReceipt(file) {
      var self = this;
      this.go('ai');
      if (!AI.hasKey()) {
        this.toast('AI 키가 없어 직접 입력 창을 열어요');
        this.openTxForm(null, '영수증을 보며 금액과 가맹점을 적어 주세요.');
        return;
      }
      this.pushChat({ role: 'bot', html: '🧾 영수증을 읽고 있어요… <span class="typing"><i></i><i></i><i></i></span>' });
      AI.readReceipt(file, MF.Store.state).then(function (items) {
        self.chat.pop();
        if (!items.length) {
          self.pushChat({ role: 'bot', html: '사진에서 결제 정보를 찾지 못했어요. 직접 입력 창을 열어 드릴게요.' });
          self.openTxForm(null, '영수증을 보며 적어 주세요.');
          return;
        }
        if (items.length === 1) {
          self.pushChat({ role: 'bot', html: '영수증에서 이렇게 읽었어요. 확인하고 등록해 주세요.' });
          self.openTxForm(Object.assign({}, items[0]));
        } else {
          self.openReceiptList(items);
        }
      }).catch(function (e) {
        self.chat.pop();
        self.pushChat({ role: 'bot', html: '읽지 못했어요: ' + esc(e.message) });
        self.openTxForm(null, '영수증을 보며 적어 주세요.');
      });
    },

    openReceiptList(items) {
      var self = this;
      var rows = items.map(function (x, i) {
        return '<tr><td><input type="checkbox" data-ri="' + i + '" checked></td><td>' + esc(x.merchant) + '</td><td>' + esc(x.date) + '</td><td class="num">' + won(x.amount) + '</td><td>' + esc(x.cat) + '</td></tr>';
      }).join('');
      var bd = this.openSheet('영수증에서 읽은 내역', '<div class="scroll-x"><table class="tbl"><thead><tr><th></th><th>가맹점</th><th>날짜</th><th>금액</th><th>분류</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="tiny" style="margin-top:8px">고칠 것이 있으면 등록한 뒤 내역에서 눌러 수정하세요.</p>',
        [{ label: '취소', cls: '' }, {
          label: '등록', cls: 'primary', close: true, fn: function (e, bd) {
            var s = MF.Store.state, n = 0;
            $$('[data-ri]', bd).forEach(function (c) {
              if (!c.checked) return;
              var it = items[Number(c.getAttribute('data-ri'))];
              if (it && D.addTx(s, it, true)) n++;
            });
            MF.Store.save();
            self.renderHome(); self.renderTx();
            self.pushChat({ role: 'bot', html: n + '건을 등록했어요.' });
            self.toast(n + '건 등록');
          }
        }]);
    },

    /* ---------- 거래 입력 ---------- */
    openTxForm(tx, note) {
      var self = this;
      var isEdit = !!(tx && tx.id);
      var t = Object.assign({ date: MF.todayStr(), type: 'expense', amount: '', merchant: '', cat: '식비', method: '카드', memo: '' }, tx || {});
      var type = t.type || 'expense';
      var body =
        '<div class="seg" id="txType">' +
        '<button type="button" data-t="expense" class="' + (type === 'expense' ? 'on' : '') + '">지출</button>' +
        '<button type="button" data-t="income" class="' + (type === 'income' ? 'on' : '') + '">수입</button></div>' +
        (note ? '<div class="ok-note" style="margin:10px 0">' + esc(note) + '</div>' : '') +
        '<label class="field"><span>금액 *</span><input id="fAmount" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="' + (t.amount || '') + '"></label>' +
        '<label class="field"><span>가맹점 · 내용</span><input id="fMerchant" type="text" maxlength="60" placeholder="예) 김밥천국" value="' + esc(t.merchant) + '"></label>' +
        '<div class="two">' +
        '<label class="field"><span>날짜</span><input id="fDate" type="date" value="' + esc(t.date) + '"></label>' +
        '<label class="field"><span>분류</span><select id="fCat">' + catOptions(type, t.cat) + '</select></label></div>' +
        '<div class="two">' +
        '<label class="field"><span>결제수단</span><select id="fMethod">' + methodOptions(t.method) + '</select></label>' +
        '<label class="field"><span>메모</span><input id="fMemo" type="text" maxlength="80" value="' + esc(t.memo || '') + '"></label></div>' +
        (isEdit ? '<div class="danger-line"><button type="button" id="delTx">이 내역 삭제</button></div>' : '');

      var bd = this.openSheet(isEdit ? '내역 수정' : '내역 추가', body, [
        { label: '취소', cls: '' },
        {
          label: isEdit ? '저장' : '등록', cls: 'primary', close: true, fn: function (e, root) {
            var amount = Number($('#fAmount', root).value.replace(/[^\d.]/g, ''));
            if (!amount) { self.toast('금액을 넣어 주세요'); return false; }
            var rec = D.addTx(MF.Store.state, {
              id: isEdit ? tx.id : undefined,
              date: $('#fDate', root).value || MF.todayStr(),
              type: root.querySelector('#txType .on').getAttribute('data-t'),
              amount: amount,
              merchant: $('#fMerchant', root).value.trim(),
              cat: $('#fCat', root).value,
              method: $('#fMethod', root).value,
              memo: $('#fMemo', root).value.trim()
            });
            MF.Store.save();
            self._suggest = null;
            self.renderHome(); self.renderTx(); self.renderSubs();
            if (rec) self.toast(isEdit ? '수정했어요' : '등록했어요');
          }
        }
      ], function (root) {
        root.querySelector('#txType').addEventListener('click', function (e) {
          var b = e.target.closest('[data-t]'); if (!b) return;
          $$('#txType [data-t]', root).forEach(function (x) { x.classList.toggle('on', x === b); });
          $('#fCat', root).innerHTML = catOptions(b.getAttribute('data-t'), null);
        });
        var del = $('#delTx', root);
        if (del) del.onclick = function () {
          self.confirm('이 내역을 지울까요?', function () {
            D.deleteTx(MF.Store.state, tx.id);
            self.closeSheet(); self._suggest = null; self.renderHome(); self.renderTx();
            self.toast('지웠어요');
          }, '지우기');
        };
        setTimeout(function () { var a = $('#fAmount', root); if (a) a.focus(); }, 80);
      });
    },

    /* ---------- 구독 입력 ---------- */
    openSubForm(sub) {
      var self = this;
      var isEdit = !!(sub && sub.id);
      var s = Object.assign({ name: '', amount: '', cycle: 'monthly', day: new Date().getDate(), month: new Date().getMonth() + 1, method: '카드', cat: '구독·멤버십', active: true, memo: '' }, sub || {});
      var body =
        '<label class="field"><span>서비스 이름 *</span><input id="sName" type="text" maxlength="40" placeholder="예) 넷플릭스" value="' + esc(s.name) + '"></label>' +
        '<div class="two"><label class="field"><span>금액 *</span><input id="sAmount" type="number" inputmode="numeric" min="0" placeholder="0" value="' + (s.amount || '') + '"></label>' +
        '<label class="field"><span>주기</span><select id="sCycle"><option value="monthly"' + (s.cycle !== 'yearly' ? ' selected' : '') + '>매월</option><option value="yearly"' + (s.cycle === 'yearly' ? ' selected' : '') + '>매년</option></select></label></div>' +
        '<div class="two"><label class="field"><span>결제일</span><input id="sDay" type="number" inputmode="numeric" min="1" max="31" value="' + (s.day || 1) + '"></label>' +
        '<label class="field" id="sMonthWrap"' + (s.cycle === 'yearly' ? '' : ' hidden') + '><span>결제월</span><input id="sMonth" type="number" inputmode="numeric" min="1" max="12" value="' + (s.month || 1) + '"></label></div>' +
        '<div class="two"><label class="field"><span>결제수단</span><select id="sMethod">' + methodOptions(s.method) + '</select></label>' +
        '<label class="field"><span>분류</span><select id="sCat">' + D.EXPENSE_CATS.map(function (c) { return '<option' + (c === s.cat ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="field"><span>메모</span><input id="sMemo" maxlength="80" value="' + esc(s.memo || '') + '"></label>' +
        '<label class="set-item" style="border:0;padding:4px 2px"><span class="si">✅</span><span class="st"><b>사용 중</b><span>해지했다면 꺼 두세요</span></span><span class="toggle' + (s.active !== false ? ' on' : '') + '" id="sActive"></span></label>' +
        (isEdit ? '<div class="danger-line"><button type="button" id="delSub">이 구독 삭제</button></div>' : '');
      var bd = this.openSheet(isEdit ? '구독 수정' : '구독 추가', body, [
        { label: '취소', cls: '' },
        {
          label: '저장', cls: 'primary', close: true, fn: function (e, root) {
            var amount = Number($('#sAmount', root).value.replace(/[^\d.]/g, ''));
            var name = $('#sName', root).value.trim();
            if (!name) { self.toast('이름을 넣어 주세요'); return false; }
            if (!amount) { self.toast('금액을 넣어 주세요'); return false; }
            D.addSub(MF.Store.state, {
              id: isEdit ? sub.id : undefined,
              name: name, amount: amount, cycle: $('#sCycle', root).value,
              day: Number($('#sDay', root).value) || 1, month: Number($('#sMonth', root).value) || 1,
              method: $('#sMethod', root).value, cat: $('#sCat', root).value,
              active: $('#sActive', root).classList.contains('on'), memo: $('#sMemo', root).value.trim()
            });
            self._suggest = null;
            self.renderSubs(); self.renderHome();
            self.toast('저장했어요');
          }
        }
      ], function (root) {
        $('#sCycle', root).onchange = function () { $('#sMonthWrap', root).hidden = this.value !== 'yearly'; };
        $('#sActive', root).onclick = function () { this.classList.toggle('on'); };
        var del = $('#delSub', root);
        if (del) del.onclick = function () {
          self.confirm('이 구독을 지울까요?', function () {
            D.deleteSub(MF.Store.state, sub.id);
            self.closeSheet(); self.renderSubs(); self.renderHome();
            self.toast('지웠어요');
          }, '지우기');
        };
      });
    },

    /* ---------- 예산 ---------- */
    openBudget() {
      var self = this;
      var s = MF.Store.state;
      var month = this.month;
      var b = D.budgetOf(s, month);
      var isDefaultMonth = !s.budgetMonths[month];
      var body =
        '<p class="tiny" style="margin-bottom:10px">' + esc(MF.monthLabel(month)) + ' 기준이에요.</p>' +
        '<label class="field"><span>월 총 예산</span><input id="budTotal" type="number" inputmode="numeric" min="0" step="10000" placeholder="예) 2500000" value="' + (b.total || '') + '"></label>' +
        '<div class="card-head" style="margin:14px 0 8px"><h2 style="font-size:13px">분류별 예산 (비워 두면 안 정함)</h2></div>' +
        D.EXPENSE_CATS.map(function (c) {
          return '<label class="field" style="display:flex;align-items:center;gap:10px;margin-bottom:7px"><span style="flex:0 0 96px;margin:0;font-size:12.5px">' + catIcon(c) + ' ' + esc(c) + '</span>' +
            '<input data-bc="' + esc(c) + '" type="number" inputmode="numeric" min="0" step="10000" placeholder="0" value="' + (b.byCat && b.byCat[c] ? b.byCat[c] : '') + '" style="margin:0"></label>';
        }).join('') +
        '<label class="set-item" style="border:0;padding:8px 2px"><span class="si">📌</span><span class="st"><b>모든 달에 같은 예산</b><span>앞으로 매달 이 예산으로 시작해요</span></span><span class="toggle' + (isDefaultMonth ? ' on' : '') + '" id="bAll"></span></label>';
      this.openSheet('예산 설정', body, [
        { label: '취소', cls: '' },
        {
          label: '저장', cls: 'primary', close: true, fn: function (e, root) {
            var total = Number($('#budTotal', root).value.replace(/[^\d.]/g, '')) || 0;
            var byCat = {};
            $$('[data-bc]', root).forEach(function (inp) {
              var v = Number(inp.value.replace(/[^\d.]/g, ''));
              if (v > 0) byCat[inp.getAttribute('data-bc')] = v;
            });
            var all = $('#bAll', root).classList.contains('on');
            D.setBudget(MF.Store.state, month, total, byCat);
            if (all) D.setBudget(MF.Store.state, '__default', total, byCat);
            self.renderHome();
            self.toast('예산을 저장했어요');
          }
        }
      ], function (root) {
        $('#bAll', root).onclick = function () { this.classList.toggle('on'); };
      });
    },

    /* ---------- 규칙 ---------- */
    openRule(rule) {
      var self = this;
      var body =
        '<label class="field"><span>가맹점에 들어가는 말 *</span><input id="rKw" maxlength="20" placeholder="예) 김밥" value="' + esc(rule ? rule.keyword : '') + '"></label>' +
        '<label class="field"><span>이 분류로</span><select id="rCat">' + D.EXPENSE_CATS.map(function (c) { return '<option' + (rule && rule.cat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
        '<p class="tiny">같은 말이 들어간 결제는 내가 정한 분류가 먼저 적용돼요.</p>';
      this.openSheet(rule ? '분류 규칙 수정' : '분류 규칙 추가', body, [
        { label: '취소', cls: '' },
        {
          label: '저장', cls: 'primary', close: true, fn: function (e, root) {
            var kw = $('#rKw', root).value.trim();
            if (!kw) { self.toast('키워드를 넣어 주세요'); return false; }
            var s = MF.Store.state;
            if (rule) {
              rule.keyword = kw; rule.cat = $('#rCat', root).value; rule.upd = Date.now();
            } else {
              s.rules.push({ id: MF.uid('r'), keyword: kw, cat: $('#rCat', root).value, upd: Date.now() });
            }
            MF.Store.save(); self.renderSettings();
            self.toast('규칙을 저장했어요');
          }
        }
      ]);
    },

    /* ---------- 가져오기 ---------- */
    openImport() {
      var self = this;
      var body =
        '<div class="ok-note" style="margin-bottom:12px">카드사·은행에서 받은 <b>엑셀(.xlsx/.xls)</b>이나 <b>CSV</b>를 그대로 올리면 날짜·가맹점·금액 열을 스스로 찾아 읽어요.</div>' +
        '<label class="btn primary big" for="impFile" style="cursor:pointer">📂 파일 고르기</label>' +
        '<input id="impFile" type="file" accept=".xlsx,.xls,.csv,.txt" hidden>' +
        '<p class="tiny" style="margin-top:10px">읽은 뒤 미리보기에서 중복 건을 표시하고, 확인한 것만 등록합니다. 파일은 이 기기 안에서만 읽어요.</p>';
      this.openSheet('엑셀·CSV 가져오기', body, [{ label: '닫기', cls: '' }], function (root) {
        $('#impFile', root).onchange = function (e) {
          var f = e.target.files[0]; e.target.value = '';
          if (!f) return;
          self.importFile(f);
        };
      });
    },

    importFile(file) {
      var self = this;
      this.openSheet('파일 읽는 중', '<div class="empty">잠시만요…<br><span class="typing"><i></i><i></i><i></i></span></div>', []);
      U.readRowsFromFile(file).then(function (res) {
        var rows = res.rows || [];
        if (!rows.length) throw new Error('표가 비어 있습니다');
        var head = U.detectHeader(rows);
        if (!head || head.cols.date < 0) throw new Error('날짜 열을 찾지 못했습니다. 카드사 엑셀 원본 그대로 올려 주세요.');
        if (head.cols.merchant < 0) head.cols.merchant = -1;
        var list = U.buildPreview(rows, head.cols, MF.Store.state);
        if (!list.length) throw new Error('등록할 결제 건을 찾지 못했습니다');
        self.openImportPreview(list, file.name, res.sheet);
      }).catch(function (e) {
        self.openSheet('가져오지 못했어요', '<div class="note">' + esc(e.message || '파일을 읽지 못했습니다') + '</div><p class="tiny" style="margin-top:10px">엑셀 첫 시트에 날짜·가맹점·이용금액 열이 있는 원본을 올려 주세요.</p>', [{ label: '닫기', cls: '' }, { label: '다시 고르기', cls: 'primary', fn: function () { self.openImport(); } }]);
      });
    },

    openImportPreview(list, fileName, sheet) {
      var self = this;
      var dupN = list.filter(function (t) { return t.dup; }).length;
      var rows = list.slice(0, 300).map(function (t, i) {
        return '<tr class="' + (t.dup ? 'dup' : '') + '"><td><input type="checkbox" data-ii="' + i + '" ' + (t.dup ? '' : 'checked') + '></td>' +
          '<td>' + esc(t.date) + '</td><td class="mch">' + esc(t.merchant) + '</td>' +
          '<td class="num">' + (t.type === 'income' ? '+' : '') + num(t.amount) + '</td>' +
          '<td>' + esc(t.cat) + (t.dup ? ' <span class="badge dup">중복</span>' : (t.type === 'income' ? ' <span class="badge inc">수입</span>' : '')) + '</td></tr>';
      }).join('');
      var more = list.length > 300 ? '<p class="tiny">앞 300건만 보여 드려요. 모두 읽었습니다(' + list.length + '건).</p>' : '';
      var body = '<div class="note" style="margin-bottom:10px">' + esc(fileName) + (sheet ? ' · ' + esc(sheet) + ' 시트' : '') + ' — <b>' + list.length + '건</b>을 읽었고 그중 <b>' + dupN + '건</b>이 이미 있는 내역이에요. 중복은 체크를 풀어 두었습니다.</div>' +
        '<div class="row" style="margin-bottom:8px"><button class="btn sm" id="pickAll">전체 선택</button><button class="btn sm" id="pickNone">전체 해제</button></div>' +
        '<div class="scroll-x"><table class="tbl"><thead><tr><th></th><th>날짜</th><th>가맹점</th><th>금액</th><th>분류</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + more +
        '<p class="tiny" style="margin-top:8px">분류는 내장 키워드로 자동 분류했어요. 등록한 뒤 내역에서 눌러 고칠 수 있습니다.</p>';
      this.openSheet('가져오기 미리보기', body, [
        { label: '취소', cls: '' },
        {
          label: '선택한 것 등록', cls: 'primary', close: true, fn: function (e, root) {
            var chosen = [];
            $$('[data-ii]', root).forEach(function (c) { if (c.checked) chosen.push(list[Number(c.getAttribute('data-ii'))]); });
            var r = U.commit(MF.Store.state, chosen);
            self.renderHome(); self.renderTx(); self._suggest = null;
            self.toast(r.added + '건 등록했어요' + (r.skipped ? ' (중복 ' + r.skipped + '건 건너뜀)' : ''));
          }
        }
      ], function (root) {
        $('#pickAll', root).onclick = function () { $$('[data-ii]', root).forEach(function (c) { c.checked = true; }); };
        $('#pickNone', root).onclick = function () { $$('[data-ii]', root).forEach(function (c) { c.checked = false; }); };
      });
    },

    openExport() {
      var self = this;
      var body =
        '<div class="set-item" role="button" tabindex="0" data-exp="xlsx"><span class="si">📊</span><span class="st"><b>엑셀(.xlsx)</b><span>거래내역 · 구독 · 예산 세 장으로</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="csv"><span class="si">📄</span><span class="st"><b>CSV</b><span>다른 가계부 앱에 넣을 때</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="json"><span class="si">🔐</span><span class="st"><b>JSON 백업</b><span>기기 이사·복원용 (파일에는 평문이 들어갑니다)</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="print"><span class="si">🖨️</span><span class="st"><b>A4 인쇄</b><span>' + esc(MF.monthLabel(this.month)) + ' 내역을 종이로</span></span><span class="arrow">›</span></div>';
      this.openSheet('내보내기', body, [{ label: '닫기', cls: '' }], function (root) {
        root.addEventListener('click', function (e) {
          var b = e.target.closest('[data-exp]'); if (!b) return;
          var k = b.getAttribute('data-exp');
          if (k === 'xlsx') { U.exportXLSX(MF.Store.state); self.closeSheet(); self.toast('엑셀 파일을 만들었어요'); }
          if (k === 'csv') { U.exportCSV(MF.Store.state); self.closeSheet(); self.toast('CSV 파일을 만들었어요'); }
          if (k === 'json') { U.exportJSON(MF.Store.state); self.closeSheet(); self.toast('백업 파일을 만들었어요'); }
          if (k === 'print') { self.closeSheet(); self.go('tx'); setTimeout(function () { window.print(); }, 250); }
        });
      });
    },

    /* ---------- 동기화 ---------- */
    openSync() {
      var self = this;
      var inf = MF.Sync.info();
      var on = MF.Sync.isOn();
      var steps =
        '<ol style="padding-left:18px;font-size:12.5px;line-height:1.9;color:var(--sub);margin:8px 0 0">' +
        '<li>새 구글 시트 → 확장 프로그램 → <b>Apps Script</b> 를 엽니다.</li>' +
        '<li>아래 <b>코드 복사</b>를 눌러 붙여 넣고, <b>배포 → 새 배포 → 웹앱</b>(실행: 나, 액세스: 모든 사용자)으로 배포합니다.</li>' +
        '<li>나온 <b>/exec</b> 주소를 아래에 붙여 넣고 같은 암호키를 넣으면 끝. 다른 기기에서도 같은 주소·암호키를 넣으면 이어집니다.</li></ol>';
      var body =
        '<label class="field"><span>구글 Apps Script 웹앱 주소</span><input id="syUrl" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(on ? inf.url : '') + '"></label>' +
        '<label class="field"><span>동기화 암호키</span><input id="syPw" type="password" autocomplete="new-password" placeholder="' + (on ? '바꿀 때만 새로 입력' : '6자 이상, 잊지 않게') + '">' +
        '<span class="hint" style="display:block;margin-top:4px;color:var(--faint);font-size:11px">이 열쇠로 자료를 잠가 시트에 올려요. 열쇠는 서버에 보내지 않고, 잊으면 시트 자료를 풀 수 없습니다.</span></label>' +
        '<div class="ok-note" style="margin:10px 0">' + (on ? '지금 연결됨 · 마지막 동기화 ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '없음') : '아직 연결하지 않았습니다. 연결하면 지금 자료를 암호문으로 올립니다.') + '</div>' +
        '<div class="row"><button class="btn sm" id="copyGs">📋 코드 복사</button><a class="btn sm" href="apps-script/my-finance-sync.gs" download>⬇️ 코드 파일</a>' +
        (on ? '<button class="btn sm primary" id="doSync">☁️ 지금 동기화</button>' : '') + '</div>' +
        '<div style="margin-top:14px"><b style="font-size:12.5px">쉬운 3단계</b>' + steps +
        '<details style="margin-top:8px"><summary style="font-size:12px;color:var(--sub);cursor:pointer">코드 미리 보기</summary><pre id="gsCode" style="font-size:10.5px;line-height:1.4;max-height:180px;overflow:auto;background:#0f1c22;color:#cfe8e0;padding:10px;border-radius:10px;margin-top:6px">불러오는 중…</pre></details></div>';
      var actions = [{ label: '닫기', cls: '' }];
      if (on) actions.push({ label: '연결 끊기', cls: 'danger', fn: function () { MF.Sync.disconnect(); self.renderSettings(); self.toast('연결을 끊었어요'); } });
      actions.push({
        label: on ? '저장' : '연결하기', cls: 'primary', fn: function (e, root) {
          var url = $('#syUrl', root).value.trim();
          var pw = $('#syPw', root).value;
          if (!url) { self.toast('주소를 넣어 주세요'); return false; }
          if (!pw && on) { self.toast('새 암호키를 넣어 주세요'); return false; }
          return MF.Sync.connect(url, pw).then(function () {
            return MF.Sync.syncNow();
          }).then(function (r) {
            self.closeSheet(); self.renderAll();
            self.toast('동기화됐어요 · ' + r.count + '건');
          }).catch(function (err) { self.toast(err.message); return false; });
        }
      });
      this.openSheet('구글 시트 동기화', body, actions, function (root) {
        MF.Sync.loadScript().then(function (code) {
          var pre = $('#gsCode', root); if (pre) pre.textContent = code;
        }).catch(function () {});
        $('#copyGs', root).onclick = function () {
          MF.Sync.loadScript().then(function (code) { self.copy(code); }).catch(function () { self.toast('코드를 불러오지 못했어요'); });
        };
        var doSync = $('#doSync', root);
        if (doSync) doSync.onclick = function () {
          self.toast('동기화 중…');
          MF.Sync.syncNow().then(function (r) { self.closeSheet(); self.renderAll(); self.toast('동기화됐어요 · ' + r.count + '건'); })
            .catch(function (err) { self.toast(err.message); });
        };
      });
    },

    copy(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { UI.toast('코드를 복사했어요'); }, function () { UI.copyFallback(text); });
      } else this.copyFallback(text);
    },
    copyFallback(text) {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); this.toast('코드를 복사했어요'); } catch (e) { this.toast('복사가 안 되면 코드 파일을 내려받아 주세요'); }
      ta.remove();
    },

    /* ---------- 설정 ---------- */
    renderSettings() {
      var s = MF.Store.state; if (!s) return;
      var AIk = AI.getKey();
      var lockOn = !!MF.Store.lockRec;
      var inf = MF.Sync.info();
      var on = MF.Sync.isOn();
      var b = D.budgetOf(s, this.month);
      var stats = '거래 ' + s.tx.length + '건 · 구독 ' + s.subs.length + '개 · 규칙 ' + s.rules.length + '개';

      var html = '';
      html += setCard('💵 예산', '이번 달', [
        setRow('budget', '💰', '월 예산', b.total ? won(b.total) : '아직 정하지 않았어요')
      ]);
      html += setCard('🤖 AI 비서', AIk ? 'Gemini 연결됨' : '무료 모드', [
        '<div style="padding:6px 2px 10px">' +
          '<label class="field"><span>Gemini API 키 (선택 · 무료 발급)</span>' +
          '<input id="aiKeyInput" type="password" autocomplete="new-password" spellcheck="false" placeholder="' + (AIk ? '저장됨 · ' + esc(AI.maskKey()) + ' (바꿀 때만 입력)' : 'AQ.… 또는 AIza…') + '"></label>' +
          '<div class="row"><button class="btn sm primary" data-act="aiSave">키 저장</button>' +
          '<button class="btn sm" data-act="aiTest">연결 시험</button>' +
          (AIk ? '<button class="btn sm danger" data-act="aiDel">키 지우기</button>' : '') + '</div>' +
          '<p class="tiny" style="margin-top:8px">키 없이도 자동분류·장부 질의·모든 계산이 됩니다. 키를 넣으면 <b>영수증 사진 읽기</b>와 <b>AI 소비 분석</b>이 더해져요.<br>' +
          '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> 에서 무료로 받아 복사해 넣으세요. 키는 이 기기 안에만 암호화해 두고 동기화하지 않습니다.<br>' +
          '키를 넣은 뒤 영수증을 읽히거나 AI 분석을 누르면 그 사진·질문과 <b>이번 달 장부 요약</b>이 구글 Gemini 로 전송됩니다. 그 밖의 계산은 모두 이 기기 안에서 합니다.</p>' +
        '</div>'
      ]);
      html += setCard('☁️ 백업 · 동기화', on ? '연결됨' : '꺼짐', [
        '<div style="padding:2px 2px 10px">' +
          '<div class="ok-note" style="margin-bottom:10px">' + (on ? '구글 시트와 암호문으로 주고받아요.<br>마지막: ' + esc(inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '없음') : '폰을 바꾸거나 지워도 자료를 되살릴 수 있어요. 시트에는 <b>암호문만</b> 쌓입니다.') + '</div>' +
          '<div class="row"><button class="btn sm primary" data-act="syncOpen">' + (on ? '설정 · 지금 동기화' : '연결하기') + '</button>' +
          (on ? '<button class="btn sm" data-act="syncAuto">자동 ' + (inf.auto === false ? '켜기' : '끄기') + '</button>' : '') + '</div>' +
        '</div>'
      ]);
      html += setCard('🔒 잠금', lockOn ? 'PIN 켜짐' : '꺼짐', [
        '<div style="padding:2px 2px 10px">' +
          '<div class="tiny" style="margin-bottom:10px">' + (lockOn ? '앱을 열 때 PIN 을 넣어야 자료가 보입니다. PIN 은 SHA-256 해시로만 저장돼요.' : '켜 두면 폰을 잠깐 빌려 줘도 가계부가 보이지 않아요. PIN 은 숫자 4~8자리.') + '</div>' +
          '<div class="row">' + (lockOn ? '<button class="btn sm" data-act="pinChange">PIN 바꾸기</button><button class="btn sm danger" data-act="pinOff">잠금 끄기</button>' : '<button class="btn sm primary" data-act="pinOn">PIN 잠금 켜기</button>') + '</div>' +
        '</div>'
      ]);
      html += setCard('🏷️ 분류 규칙', s.rules.length + '개', [
        s.rules.length ? s.rules.map(function (r) {
          return '<div class="set-item" role="button" tabindex="0" data-act="ruleEdit" data-id="' + r.id + '"><span class="si">' + catIcon(r.cat) + '</span><span class="st"><b>' + esc(r.keyword) + '</b><span>' + esc(r.cat) + '</span></span>' +
            '<button class="btn sm ghost" data-act="ruleDel" data-id="' + r.id + '">지우기</button></div>';
        }).join('') : '<div class="tiny" style="padding:4px 2px 8px">내장 키워드 분류를 쓰고 있어요. “김밥 → 식비”처럼 내 규칙을 더할 수 있어요.</div>',
        '<button class="btn sm" data-act="ruleAdd" style="margin-top:8px">+ 규칙 추가</button>'
      ]);
      html += setCard('🗂️ 자료', stats, [
        setRow('sample', '✨', '샘플 자료 채우기', '처음 쓸 때 감을 잡기 좋아요'),
        setRow('wipe', '🧹', '전체 비우기', '모든 내역·구독·예산을 지웁니다'),
        setRow('export', '📤', '내보내기', '엑셀 · CSV · JSON · A4 인쇄'),
        setRow('importJson', '📥', 'JSON 백업 가져오기', '다른 기기 백업 파일 복원')
      ]);
      html += setCard('ℹ️ 앱 정보', 'v1.0.0', [
        '<div style="padding:4px 2px 8px;font-size:12px;line-height:1.9;color:var(--sub)">' +
        '· 모든 자료는 이 기기에서 <b>AES-256-GCM</b> 으로 잠가 저장합니다.<br>' +
        '· 검색엔진에 잡히지 않게 <b>noindex</b> 로 두었고, 통합포털 메뉴에는 넣지 않았습니다.<br>' +
        '· 초기 관리자 비밀번호 같은 기본 계정은 만들지 않습니다.<br>' +
        '· 무료로 100% 동작하며, Gemini 키는 선택입니다.' +
        '</div>'
      ]);
      $('#setBody').innerHTML = html;
    },

    onSettingClick(e) {
      var self = this;
      var r = e.target.closest('[data-act]');
      if (!r) return;
      var act = r.getAttribute('data-act');
      if (act === 'budget') this.openBudget();
      else if (act === 'ruleAdd') this.openRule(null);
      else if (act === 'ruleEdit') {
        var rid = r.getAttribute('data-id');
        var rr = MF.Store.state.rules.filter(function (x) { return x.id === rid; })[0];
        if (rr) this.openRule(rr);
      }
      else if (act === 'ruleDel') {
        var id = r.getAttribute('data-id');
        this.confirm('이 규칙을 지울까요?', function () {
          var s = MF.Store.state;
          s.rules = s.rules.filter(function (x) { return x.id !== id; });
          s.tomb[id] = Date.now(); MF.Store.save(); self.renderSettings(); self.toast('지웠어요');
        }, '지우기');
      }
      else if (act === 'aiSave') {
        var k = $('#aiKeyInput').value;
        if (!k.trim()) { this.toast('키를 붙여 넣어 주세요'); return; }
        if (!AI.looksLikeKey(k)) { this.toast('키 모양이 아닙니다. AQ.… 또는 AIza… 값을 넣어 주세요'); return; }
        AI.setKey(k); this.renderSettings(); this.renderAI();
        this.toast('키를 저장했어요 · 연결 시험을 해 보세요');
      }
      else if (act === 'aiTest') {
        if (!AI.hasKey()) { this.toast('먼저 키를 저장해 주세요'); return; }
        this.toast('연결을 확인하고 있어요…');
        AI.testKey().then(function () { UI.toast('✅ Gemini 연결됨'); }).catch(function (err) { UI.toast(err.message); });
      }
      else if (act === 'aiDel') {
        this.confirm('저장한 AI 키를 지울까요?', function () { AI.setKey(''); self.renderSettings(); self.toast('키를 지웠어요'); }, '지우기');
      }
      else if (act === 'syncOpen') this.openSync();
      else if (act === 'syncAuto') {
        var inf = MF.Sync.info(); inf.auto = inf.auto === false; MF.writeJSON(MF.LS.sync, inf); this.renderSettings();
        this.toast('자동 동기화를 ' + (inf.auto ? '켰어요' : '껐어요'));
      }
      else if (act === 'pinOn') this.openPinSetup(false);
      else if (act === 'pinOff') this.openPinOff();
      else if (act === 'pinChange') this.openPinSetup(true);
      else if (act === 'sample') this.fillSample();
      else if (act === 'wipe') {
        this.confirm('정말 모든 자료를 지울까요? 되돌릴 수 없습니다.', function () {
          MF.Store.wipe().then(function () {
            self._suggest = null; self.renderAll(); self.go('home'); self.toast('모두 지웠어요');
          });
        }, '전부 지우기');
      }
      else if (act === 'export') this.openExport();
      else if (act === 'importJson') this.importJSON();
    },

    fillSample() {
      var self = this;
      this.confirm('샘플 거래·구독·예산을 채울까요? 지금 자료에 더해집니다.', function () {
        var sm = D.sampleData();
        var s = MF.Store.state;
        s.tx = s.tx.concat(sm.tx);
        sm.subs.forEach(function (x) { s.subs.push(x); });
        s.budget = sm.budget;
        MF.Store.saveNow().then(function () {
          self._suggest = null; self.renderAll(); self.toast('샘플 자료를 채웠어요');
        });
      }, '채우기');
    },

    importJSON() {
      var self = this;
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        U.readJSONFile(f).then(function (st) {
          self.confirm('백업 ' + st.tx.length + '건을 이 기기에 합칠까요? (같은 건은 최신 것으로 합칩니다)', function () {
            var merged = D.mergeStates(MF.Store.state, st);
            MF.Store.state = merged;
            MF.Store.saveNow().then(function () {
              self._suggest = null; self.renderAll(); self.toast('백업을 합쳤어요');
            });
          }, '합치기');
        }).catch(function (e) { self.toast(e.message); });
      };
      inp.click();
    },

    /* ---------- PIN ---------- */
    openPinSetup(isChange) {
      var self = this;
      var body =
        (isChange ? '<label class="field"><span>지금 PIN</span><input id="pinOld" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password"></label>' : '') +
        '<label class="field"><span>새 PIN (숫자 4~8자리)</span><input id="pinNew" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<label class="field"><span>한 번 더</span><input id="pinNew2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<div class="note">PIN 을 잊으면 이 기기의 잠긴 자료를 열 수 없습니다. 구글 시트 동기화를 켜 두면 새 기기에서 되살릴 수 있어요.</div>';
      this.openSheet(isChange ? 'PIN 바꾸기' : 'PIN 잠금 켜기', body, [
        { label: '취소', cls: '' },
        {
          label: '저장', cls: 'primary', close: false, fn: function (e, root) {
            var np = $('#pinNew', root).value, np2 = $('#pinNew2', root).value;
            if (!/^\d{4,8}$/.test(np)) { self.toast('숫자 4~8자리로 정해 주세요'); return false; }
            if (np !== np2) { self.toast('두 번 넣은 PIN 이 달라요'); return false; }
            var work = isChange ? MF.Store.changePin($('#pinOld', root).value, np) : MF.Store.setLock(np);
            return work.then(function () {
              self.closeSheet(); self.renderSettings(); self.toast('PIN 잠금을 켰어요');
            }).catch(function (err) { self.toast(err.message); });
          }
        }
      ], function (root) { setTimeout(function () { var el = root.querySelector('input'); if (el) el.focus(); }, 80); });
    },

    openPinOff() {
      var self = this;
      var body = '<label class="field"><span>지금 PIN</span><input id="pinOff" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password"></label>';
      this.openSheet('잠금 끄기', body, [
        { label: '취소', cls: '' },
        {
          label: '끄기', cls: 'danger', close: false, fn: function (e, root) {
            return MF.Store.clearLock($('#pinOff', root).value).then(function () {
              self.closeSheet(); self.renderSettings(); self.toast('잠금을 껐어요');
            }).catch(function (err) { self.toast(err.message); });
          }
        }
      ]);
    },

    lockNow() {
      if (!MF.Store.lockRec) { this.toast('설정 → 잠금에서 PIN 을 먼저 켜 주세요'); return; }
      this.closeSheet();
      MF.Store.locked = true;
      MF.Store.state = null;
      document.getElementById('app').hidden = true;
      document.getElementById('lockScreen').hidden = false;
      if (global.MF.showLock) global.MF.showLock();
    },

    /* ---------- 시트 ---------- */
    openSheet(title, body, actions, onMount) {
      this.closeSheet();
      var root = document.getElementById('modalRoot');
      var bd = document.createElement('div');
      bd.className = 'backdrop';
      var acts = (actions || []).map(function (a, i) {
        return '<button class="btn ' + (a.cls || '') + '" data-act-i="' + i + '">' + esc(a.label) + '</button>';
      }).join('');
      bd.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
        '<div class="grab"></div><h3>' + esc(title) + '<button class="close" aria-label="닫기">×</button></h3>' +
        '<div class="sheet-body">' + body + '</div>' + (acts ? '<div class="sheet-actions">' + acts + '</div>' : '') + '</div>';
      root.appendChild(bd);
      var sheet = bd.querySelector('.sheet');
      bd.addEventListener('click', function (e) { if (e.target === bd) UI.closeSheet(); });
      bd.querySelector('.close').onclick = function () { UI.closeSheet(); };
      (actions || []).forEach(function (a, i) {
        var btn = bd.querySelector('[data-act-i="' + i + '"]');
        if (!btn) return;
        btn.onclick = function (e) {
          if (!a.fn) { UI.closeSheet(); return; }
          var r = a.fn(e, bd);
          if (r && typeof r.then === 'function') {
            btn.disabled = true;
            r.then(function (ok) { btn.disabled = false; if (ok === false) { /* 닫지 않음 */ } }).catch(function (err) { btn.disabled = false; UI.toast(err.message || '문제가 생겼어요'); });
          } else if (r !== false) {
            if (a.close !== false) UI.closeSheet();
          }
        };
      });
      if (onMount) { try { onMount(bd); } catch (e) { console.warn(e); } }
      return bd;
    },

    closeSheet() {
      var root = document.getElementById('modalRoot');
      if (root) root.innerHTML = '';
    },

    confirm(message, fn, okLabel) {
      var bd = this.openSheet('확인', '<p style="font-size:14px;line-height:1.7">' + esc(message) + '</p>', [
        { label: '취소', cls: '' },
        { label: okLabel || '확인', cls: 'primary', close: true, fn: function () { fn(); } }
      ]);
    }
  };

  /* ---------- HTML 조각 ---------- */
  function catOptions(type, sel) {
    var cats = type === 'income' ? D.INCOME_CATS : D.EXPENSE_CATS;
    return cats.map(function (c) { return '<option value="' + esc(c) + '"' + (c === sel ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
  }
  function methodOptions(sel) {
    return D.METHODS.map(function (m) { return '<option' + (m === sel ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') +
      (sel && D.METHODS.indexOf(sel) < 0 ? '<option selected>' + esc(sel) + '</option>' : '');
  }
  function setCard(title, meta, rows) {
    return '<div class="card"><div class="card-head"><h2>' + title + '</h2><span class="more">' + esc(meta || '') + '</span></div>' + rows.join('') + '</div>';
  }
  function setRow(act, icon, title, sub) {
    return '<div class="set-item" role="button" tabindex="0" data-act="' + act + '"><span class="si">' + icon + '</span><span class="st"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></span><span class="arrow">›</span></div>';
  }

  global.MF.UI = UI;
})(window);
