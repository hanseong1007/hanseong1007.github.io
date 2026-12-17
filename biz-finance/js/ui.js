/* ============================================================
   그랜터 비즈 — ui.js
   화면 그리기 · 거래 등록/수정 · 가져오기 · AI 대기함 · 손익 · 세무·설정
   ============================================================ */
(function (global) {
  'use strict';
  var BF = global.BF, D = BF.Data, U = BF.Import, AI = BF.AI;
  var won = BF.won, esc = BF.esc, fmt = BF.fmtNum, pad = BF.pad;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function catIcon(c) { return (D.CAT_MAP[c] && D.CAT_MAP[c].icon) || '📌'; }
  function shortWon(n) {
    n = Number(n) || 0;
    var a = Math.abs(n);
    if (a >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (a >= 10000) return Math.round(n / 10000) + '만';
    return fmt(n);
  }
  function dayLabel(d) {
    var dt = BF.parseYmd(d);
    if (!dt) return d;
    var w = ['일', '월', '화', '수', '목', '금', '토'][dt.getDay()];
    return (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일 (' + w + ')';
  }

  var UI = {
    view: 'home',
    month: BF.thisMonth(),
    plMode: 'month',
    filter: { type: 'all', q: '', tag: '' },
    chat: [],
    _aiSug: null,
    _chatBusy: false,

    /* ================= 시작 ================= */
    init() {
      var self = this;
      var saved = BF.readJSON(BF.LS.ui, null);
      if (saved) {
        if (saved.month) this.month = saved.month;
        if (saved.view) this.view = saved.view;
        if (saved.plMode) this.plMode = saved.plMode;
      }

      $('#tabs').addEventListener('click', function (e) {
        var b = e.target.closest('[data-go]'); if (b) self.go(b.getAttribute('data-go'));
      });
      document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-go]');
        if (!b || e.target.closest('#tabs')) return;
        var v = b.getAttribute('data-go');
        if (['home', 'tx', 'ai', 'pl', 'set'].indexOf(v) >= 0) self.go(v);
      });

      $('#mPrev').onclick = function () { self.month = BF.addMonths(self.month, -1); self.saveUi(); self.renderAll(); };
      $('#mNext').onclick = function () { self.month = BF.addMonths(self.month, 1); self.saveUi(); self.renderAll(); };
      $('#mToday').onclick = function () { self.month = BF.thisMonth(); self.saveUi(); self.renderAll(); };
      $('#fab').onclick = function () { self.openTxForm(null); };
      $('#btnLockNow').onclick = function () { self.lockNow(); };
      $('#btnSync').onclick = function () { self.openSync(); };

      /* 홈 */
      $('#inboxBody').addEventListener('click', function (e) {
        var ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]');
        if (ok) { self.approveOne(ok.getAttribute('data-ok')); }
        else if (no) { self.rejectOne(no.getAttribute('data-no')); }
        else {
          var row = e.target.closest('[data-tx]');
          if (row) { var t = self.findTx(row.getAttribute('data-tx')); if (t) self.openTxForm(t); }
        }
      });
      $('#btnApproveAll').onclick = function () { self.approveAll(); };
      $('#accAdd').onclick = function () { self.openAccount(null); };
      $('#accList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-acc]'); if (!b) return;
        var a = BF.Store.state.accounts.filter(function (x) { return x.id === b.getAttribute('data-acc'); })[0];
        if (a) self.openAccount(a);
      });

      /* 거래 */
      $('#btnImport').onclick = function () { self.pickFile(); };
      $('#btnPaste').onclick = function () { self.openPaste(); };
      $('#btnExport').onclick = function () { self.openExport(); };
      $('#qSearch').addEventListener('input', BF.debounce(function (e) { self.filter.q = e.target.value.trim(); self.renderTx(); }, 150));
      $('#qClear').onclick = function () { $('#qSearch').value = ''; self.filter.q = ''; self.renderTx(); };
      $('#fType').addEventListener('click', function (e) {
        var b = e.target.closest('[data-type]'); if (!b) return;
        self.filter.type = b.getAttribute('data-type');
        self.renderTx();
      });
      $('#fTag').addEventListener('click', function (e) {
        var b = e.target.closest('[data-tag]'); if (!b) return;
        self.filter.tag = b.getAttribute('data-tag');
        self.renderTx();
      });
      $('#txList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-tx]'); if (!b) return;
        var t = self.findTx(b.getAttribute('data-tx'));
        if (t) self.openTxForm(t);
      });
      $('#homeRecent').addEventListener('click', function (e) {
        var b = e.target.closest('[data-tx]'); if (!b) return;
        var t = self.findTx(b.getAttribute('data-tx'));
        if (t) self.openTxForm(t);
      });

      /* AI */
      $('#aiSetup').onclick = function () { self.go('set'); setTimeout(function () { var el = $('#aiKeyInput'); if (el) el.scrollIntoView({ block: 'center' }); }, 120); };
      $('#suggestList').addEventListener('click', function (e) {
        var ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]'), ed = e.target.closest('[data-edit]');
        if (ok) self.approveOne(ok.getAttribute('data-ok'));
        else if (no) self.rejectOne(no.getAttribute('data-no'));
        else if (ed) { var t = self.findTx(ed.getAttribute('data-edit')); if (t) self.openCategoryPicker(t); }
      });
      $('#btnBatch').onclick = function () { self.batchAI(); };
      $('#btnApproveAll2').onclick = function () { self.approveAll(); };
      $('#matchList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-link]'); if (!b) return;
        self.linkMatch(b.getAttribute('data-link'));
      });
      $('#btnMatchScan').onclick = function () { self.renderAI(); self.toast('다시 찾았어요'); };
      $('#chatForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var v = $('#chatInput').value.trim(); if (!v) return;
        $('#chatInput').value = '';
        self.sendMessage(v);
      });
      $('#chatChips').addEventListener('click', function (e) {
        var b = e.target.closest('[data-q]'); if (b) self.sendMessage(b.getAttribute('data-q'));
      });

      /* 손익 */
      $('#plSeg').addEventListener('click', function (e) {
        var b = e.target.closest('[data-mode]'); if (!b) return;
        self.plMode = b.getAttribute('data-mode');
        self.saveUi(); self.renderPL();
      });
      $('#btnPrintPL').onclick = function () { self.printPL(); };

      /* 설정 */
      $('#setBody').addEventListener('click', function (e) { self.onSettingClick(e); });
      $('#setBody').addEventListener('change', function (e) {
        if (e.target && e.target.id === 'jsonFile') {
          var f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (f) self.restoreFile(f);
        }
      });

      if (!this.chat.length) {
        this.chat = [{
          role: 'bot',
          html: '사업장 장부를 이 기기 안에서 계산해 답해 드려요.<br>“이번 달 순이익 얼마야?”, “운반비가 왜 늘었어?”, “부가세 얼마 나와?”처럼 물어보세요.'
        }];
      }

      this.bindListensers();
      this.renderAll();
    },
    bindListensers() {},
    saveUi() { BF.writeJSON(BF.LS.ui, { month: this.month, view: this.view, plMode: this.plMode }); },

    go(v, noScroll) {
      this.view = v;
      ['home', 'tx', 'ai', 'pl', 'set'].forEach(function (x) {
        var el = document.getElementById('v-' + x);
        if (el) el.hidden = (x !== v);
      });
      $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === v); });
      this.saveUi();
      if (v === 'ai') this.renderAI();
      if (v === 'pl') this.renderPL();
      if (v === 'set') this.renderSettings();
      if (!noScroll) window.scrollTo(0, 0);
    },

    findTx(id) { return BF.Store.state.tx.filter(function (t) { return t.id === id; })[0]; },

    renderAll() {
      $('#monthLabel').textContent = BF.monthLabel(this.month);
      this.renderHome();
      this.renderTx();
      this.renderAI();
      this.renderPL();
      this.renderSettings();
      this.go(this.view, true);
    },

    toast(msg, ms) {
      var t = $('#toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(this._tt);
      this._tt = setTimeout(function () { t.classList.remove('show'); }, ms || 2400);
    },

    /* ================= 홈 ================= */
    renderHome() {
      var s = BF.Store.state;
      var cs = D.cashStats(s, this.month);
      var p = cs.pl;

      $('#hNet').innerHTML = fmt(cs.net) + '<small>원</small>';
      $('#hSales').textContent = won(cs.sales);
      $('#hExpense').textContent = won(cs.expense);
      $('#hAssets').textContent = won(cs.assets);
      $('#hReceivable').textContent = won(cs.receivable);
      $('#hPayable').textContent = won(cs.payable);
      $('#hVat').textContent = won(cs.vatDue);
      ['hAssets', 'hReceivable', 'hPayable'].forEach(function (id) {
        var el = document.getElementById(id);
        var v = id === 'hAssets' ? cs.assets : id === 'hReceivable' ? cs.receivable : cs.payable;
        el.className = v < 0 ? 'minus' : '';
      });

      /* 온보딩 */
      var w = $('#welcomeSlot');
      if (!s.tx.length && !s.company.name) {
        w.innerHTML = '<div class="card" style="border-left:4px solid var(--brand)">' +
          '<div class="card-head"><h2>사업장 장부를 시작해 볼까요?</h2></div>' +
          '<p class="tiny" style="margin-bottom:10px">경덕물산 같은 <b>가상 예시</b>로 먼저 둘러보면 감이 잡혀요. 언제든 내 자료로 바꿀 수 있습니다.</p>' +
          '<div class="row"><button class="btn sm primary" data-go="sample">✨ 샘플로 둘러보기</button><button class="btn sm" data-go="tx">내 거래 넣기</button></div></div>';
        w.querySelector('[data-go="sample"]').onclick = function () { UI.loadSample(); };
        w.querySelector('[data-go="tx"]').onclick = function () { UI.openTxForm(null); };
      } else if (!s.tx.length) {
        w.innerHTML = '<div class="card"><div class="card-head"><h2>' + esc(s.company.name) + '</h2></div>' +
          '<p class="tiny">아직 이번 달 거래가 없어요. + 버튼이나 엑셀·텍스트로 장부를 채워 보세요.</p></div>';
      } else w.innerHTML = '';

      /* AI 대기함 */
      var pend = D.pendingList(s);
      $('#inboxCount').textContent = pend.length + '건';
      if (!pend.length) {
        $('#inboxBody').innerHTML = '<div class="empty" style="padding:10px 0">대기 중인 거래가 없어요 👍<br><span class="tiny">가져온 거래는 승인 전까지 여기에 모입니다.</span></div>';
        $('#inboxActions').hidden = true;
      } else {
        $('#inboxActions').hidden = false;
        $('#inboxBody').innerHTML = pend.slice(0, 3).map(function (x) {
          var t = x.tx;
          return '<div class="inbox-item" data-tx="' + t.id + '">' +
            '<div class="who"><b>' + esc(t.vendor) + '</b><span>' + esc(t.date.slice(5)) + ' · ' + won(t.amount) + '</span><em>' + esc(x.prop.basis) + '</em></div>' +
            '<div class="propbox">→ ' + esc(x.prop.cat) + ' <span class="conf">' + Math.round(x.prop.confidence * 100) + '%</span></div>' +
            '<div class="acts"><button class="mini-btn ok" data-ok="' + t.id + '">승인</button><button class="mini-btn no" data-no="' + t.id + '">반려</button></div>' +
            '</div>';
        }).join('') + (pend.length > 3 ? '<p class="tiny" style="margin-top:8px">외 ' + (pend.length - 3) + '건 더 있어요.</p>' : '');
        var mm = D.matchProposals(s).length;
        if (mm) $('#inboxBody').innerHTML += '<div class="tiny" style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">🧾 결제와 연결할 세금계산서 <b>' + mm + '건</b> — AI 분류에서 연결하세요</div>';
      }

      /* 고정비 vs 변동비 */
      var tot = p.fixed + p.variable;
      $('#fixedAmt').textContent = won(p.fixed);
      $('#varAmt').textContent = won(p.variable);
      $('#fixedGauge').style.width = (tot ? Math.round(p.fixed / tot * 100) : 0) + '%';
      $('#varGauge').style.width = (tot ? Math.round(p.variable / tot * 100) : 0) + '%';
      $('#fixedPct').textContent = (p.sga ? Math.round(p.fixed / p.sga * 100) : 0) + '%';
      $('#fixedPlan').textContent = won(D.monthlyFixedTotal(s));
      $('#fixedMonth').textContent = BF.monthLabel(this.month);

      /* D-day */
      var up = D.upcomingFixed(s, 40);
      $('#ddayList').innerHTML = up.length ? up.slice(0, 4).map(function (x) {
        return '<div class="fixed-item" data-fixed="' + x.fixed.id + '"><span class="ico">' + catIcon(x.fixed.cat) + '</span>' +
          '<span class="st"><span class="n">' + esc(x.fixed.name) + '</span><span class="d">' + (x.date.getMonth() + 1) + '월 ' + x.date.getDate() + '일' + (x.fixed.memo ? ' · ' + esc(x.fixed.memo) : '') + '</span></span>' +
          '<span class="right"><b>' + shortWon(x.fixed.amount) + '원</b><br><span class="dday' + (x.d <= 3 ? ' near' : '') + '">' + (x.d === 0 ? '오늘' : 'D-' + x.d) + '</span></span></div>';
      }).join('') : '<div class="empty" style="padding:10px 0">등록한 고정 지출이 없어요.<br><span class="tiny">세무·설정 → 고정 지출 예약에서 추가하세요.</span></div>';
      $$('#ddayList [data-fixed]').forEach(function (el) {
        el.onclick = function () {
          var f = s.fixed.filter(function (x) { return x.id === el.getAttribute('data-fixed'); })[0];
          if (f) UI.openFixed(f);
        };
      });

      /* 계좌 */
      $('#accList').innerHTML = s.accounts.map(function (a) {
        return '<div class="acc-item" data-acc="' + a.id + '" role="button" tabindex="0"><span class="ico">' + (a.kind === '카드' ? '💳' : a.kind === '현금' ? '💵' : '🏦') + '</span>' +
          '<span class="st"><span class="n">' + esc(a.name) + '</span><span class="d">' + esc(a.kind) + '</span></span>' +
          '<span class="right"><b style="' + (Number(a.balance) < 0 ? 'color:var(--expense)' : '') + '">' + won(a.balance) + '</b></span></div>';
      }).join('');
      $('#accList').querySelectorAll('[data-acc]').forEach(function (el) {
        el.style.cursor = 'pointer';
      });

      /* 최근 */
      var recent = D.txOfMonth(s, this.month).slice(0, 6);
      $('#homeRecent').innerHTML = recent.length ? recent.map(this.txRow, this).join('') :
        '<div class="empty" style="padding:10px 0">이번 달 거래가 없어요.</div>';
    },

    txRow(t) {
      var ev = (t.evidence && t.evidence.kind) || '없음';
      var bits = [];
      bits.push('<span class="badge ' + (t.flow === 'in' ? 'inc' : '') + '">' + (t.flow === 'in' ? '매출' : esc(t.kind)) + '</span>');
      bits.push('<span>' + esc(t.cat) + '</span>');
      bits.push(ev === '없음' ? '<span class="badge warn">증빙없음</span>' : '<span class="badge ev">' + esc(ev) + '</span>');
      if (t.status === 'pending') bits.push('<span class="badge pending">AI대기</span>');
      if (t.settled === false) bits.push('<span class="badge warn">외상</span>');
      if (t.matchId) bits.push('<span class="badge">대사됨</span>');
      if (t.img) bits.push('<span class="badge ev">📎 사진</span>');
      return '<button class="tx" data-tx="' + t.id + '">' +
        '<span class="ico">' + catIcon(t.cat) + '</span>' +
        '<span class="body"><span class="n">' + esc(t.vendor) + '</span><span class="m">' + bits.join('') + '</span></span>' +
        '<span class="am ' + (t.flow === 'in' ? 'in' : '') + '">' + (t.flow === 'in' ? '+' : '−') + fmt(t.amount) + '<small>' + esc(t.date.slice(5)) + '</small></span></button>';
    },

    /* ================= 거래·증빙 ================= */
    renderTx() {
      var s = BF.Store.state, f = this.filter;
      var monthList = D.txOfMonth(s, this.month);
      $$('#fType [data-type]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === f.type); });

      var tagsPresent = [];
      monthList.forEach(function (t) { if (t.tag && tagsPresent.indexOf(t.tag) < 0) tagsPresent.push(t.tag); });
      $('#fTag').innerHTML = '<button class="chip' + (!f.tag ? ' on' : '') + '" data-tag="">태그 전체</button>' +
        tagsPresent.map(function (tg) { return '<button class="chip' + (f.tag === tg ? ' on' : '') + '" data-tag="' + esc(tg) + '">' + esc(tg) + '</button>'; }).join('');

      var list = monthList.filter(function (t) {
        if (f.type === 'in' && t.flow !== 'in') return false;
        if (f.type === 'out' && t.flow !== 'out') return false;
        if (f.type === 'pending' && t.status !== 'pending') return false;
        if (f.type === 'noev' && !(t.evidence && t.evidence.kind === '없음')) return false;
        if (f.type === 'unpaid' && t.settled !== false) return false;
        if (f.tag && t.tag !== f.tag) return false;
        if (f.q) {
          var q = f.q.toLowerCase();
          var hay = (t.vendor + ' ' + t.cat + ' ' + (t.memo || '') + ' ' + (t.tag || '') + ' ' + t.method).toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });

      var inSum = 0, outSum = 0;
      list.forEach(function (t) { if (t.flow === 'in') inSum += Number(t.amount) || 0; else outSum += Number(t.amount) || 0; });
      $('#txSummary').innerHTML = BF.monthLabel(this.month) + ' · <b>' + list.length + '건</b> · 매출 ' + won(inSum) + ' · 매입·비용 ' + won(outSum) +
        (list.length !== monthList.length ? ' <span style="color:var(--faint)">(전체 ' + monthList.length + '건)</span>' : '');

      if (!list.length) {
        $('#txList').innerHTML = '<div class="empty">조건에 맞는 거래가 없어요.<br><span class="tiny">+ 버튼으로 넣거나, 엑셀·텍스트를 붙여 넣어 보세요.</span></div>';
        return;
      }
      var order = [], groups = {};
      list.forEach(function (t) { if (!groups[t.date]) { groups[t.date] = []; order.push(t.date); } groups[t.date].push(t); });
      order.sort().reverse();
      $('#txList').innerHTML = order.map(function (date) {
        var items = groups[date], di = 0, doo = 0;
        items.forEach(function (t) { if (t.flow === 'in') di += Number(t.amount) || 0; else doo += Number(t.amount) || 0; });
        return '<div class="day-head"><span>' + dayLabel(date) + '</span><span>' +
          (di ? '+' + shortWon(di) : '') + (di && doo ? ' · ' : '') + (doo ? '−' + shortWon(doo) : '') + '</span></div>' +
          items.map(this.txRow, this).join('');
      }, this).join('');
    },

    /* ================= AI ================= */
    renderAI() {
      var s = BF.Store.state;
      var key = AI.hasKey();
      $('#aiState').classList.toggle('on', key);
      $('#aiStateText').textContent = key ? 'Gemini 연결됨 · ' + AI.maskKey() : '무료 스마트 분류 (키 없이 동작)';
      $('#aiChatMode').textContent = key ? 'Gemini 답변' : '무료 계산';

      var pend = D.pendingList(s);
      $('#suggestCount').textContent = pend.length + '건';
      if (!pend.length) {
        $('#suggestList').innerHTML = '<div class="empty" style="padding:10px 0">분류를 기다리는 거래가 없어요 👍</div>';
      } else {
        $('#suggestList').innerHTML = pend.slice(0, 20).map(function (x) {
          var t = x.tx;
          var ai = UI._aiSug && UI._aiSug[t.id];
          var cat = ai ? ai.cat : x.prop.cat;
          var why = ai ? 'Gemini 추천 · ' + ai.why : x.prop.basis;
          return '<div class="suggest"><div class="sbody"><b>' + esc(t.vendor) + ' <span class="tiny">' + (t.flow === 'in' ? '+' : '−') + fmt(t.amount) + '원</span></b>' +
            '<span>' + esc(t.date) + ' · ' + esc(t.kind) + ' · ' + esc(t.method) + (t.tag ? ' · ' + esc(t.tag) : '') + '</span>' +
            '<em>' + esc(why) + '</em>' +
            '<span class="propbox">→ ' + esc(cat) + ' <span class="conf">' + (ai ? 'Gemini' : D.sourceLabel(null, x.prop.source) + ' ' + Math.round(x.prop.confidence * 100) + '%') + '</span></span></div>' +
            '<div class="sacts"><button class="mini-btn ok" data-ok="' + t.id + '">승인</button>' +
            '<button class="mini-btn" data-edit="' + t.id + '">수정</button>' +
            '<button class="mini-btn no" data-no="' + t.id + '">반려</button></div></div>';
        }).join('') + (pend.length > 20 ? '<p class="tiny" style="margin-top:8px">앞 20건만 보여 드려요. 승인하면 다음 건이 올라옵니다.</p>' : '');
      }

      var matches = D.matchProposals(s);
      $('#matchCount').textContent = matches.length + '건';
      $('#matchList').innerHTML = matches.length ? matches.map(function (m) {
        return '<div class="suggest"><div class="sbody"><b>🧾 ' + esc(m.invoice.vendor) + ' ' + won(m.invoice.amount) + '</b>' +
          '<span>세금계산서 ' + esc(m.invoice.date) + ' ↔ 결제 ' + esc(m.pay.vendor) + ' ' + esc(m.pay.date) + '</span>' +
          '<em>금액 차이 ' + won(m.diff) + ' · ' + m.days + '일 차이</em></div>' +
          '<div class="sacts"><button class="mini-btn ok" data-link="' + m.invoice.id + '|' + m.pay.id + '">연결</button></div></div>';
      }).join('') : '<div class="empty" style="padding:10px 0">지금은 짝지을 세금계산서가 없어요.<br><span class="tiny">증빙을 ‘세금계산서’로 넣으면 자동으로 찾습니다.</span></div>';

      this.renderChat();
    },

    approveOne(id) {
      var s = BF.Store.state;
      var tx = this.findTx(id); if (!tx) return;
      var prop = D.propose(s, tx);
      var ai = UI._aiSug && UI._aiSug[id];
      var cat = ai ? ai.cat : prop.cat;
      D.approve(s, id, cat, true);
      if (UI._aiSug) delete UI._aiSug[id];
      this.renderAll();
      this.toast('승인 · ' + cat + ' (거래처 기억)');
    },
    rejectOne(id) {
      D.reject(BF.Store.state, id);
      this.renderAll();
      this.toast('반려했어요');
    },
    approveAll() {
      var s = BF.Store.state;
      var pend = D.pendingList(s);
      if (!pend.length) { this.toast('대기 중인 거래가 없어요'); return; }
      var self = this;
      this.confirm(pend.length + '건을 모두 제안대로 승인할까요?', function () {
        pend.forEach(function (x) {
          var ai = self._aiSug && self._aiSug[x.tx.id];
          D.approve(s, x.tx.id, ai ? ai.cat : x.prop.cat, true);
        });
        self._aiSug = null;
        BF.Store.save();
        self.renderAll();
        self.toast(pend.length + '건 승인했어요');
      }, '모두 승인');
    },

    async batchAI() {
      var s = BF.Store.state;
      if (!AI.hasKey()) {
        this.toast('Gemini 무료 키를 넣으면 AI가 골라 줍니다');
        this.go('set');
        setTimeout(function () { var el = $('#aiKeyInput'); if (el) el.scrollIntoView({ block: 'center' }); }, 150);
        return;
      }
      var pend = D.pendingList(s);
      if (!pend.length) { this.toast('대기 중인 거래가 없어요'); return; }
      this.toast('Gemini가 계정과목을 고르는 중…', 6000);
      try {
        var items = pend.map(function (x) { return x.tx; });
        var res = await AI.batchSuggest(s, items);
        var map = {};
        res.forEach(function (r) { map[r.id] = { cat: r.cat, why: r.why }; });
        this._aiSug = map;
        this.renderAI();
        this.toast(res.length ? res.length + '건 추천 — 확인하고 승인하세요' : '추천을 받지 못했어요. 다시 시도해 주세요');
      } catch (e) {
        this.toast(e.message, 5000);
      }
    },

    linkMatch(spec) {
      var s = BF.Store.state;
      var p = String(spec).split('|');
      var a = this.findTx(p[0]), b = this.findTx(p[1]);
      if (!a || !b) return;
      a.matchId = b.id; b.matchId = a.id;
      a.settled = true; b.settled = true;
      if (a.status === 'pending') a.status = 'approved';
      if (b.status === 'pending') b.status = 'approved';
      a.upd = b.upd = Date.now();
      BF.Store.save();
      this.renderAll();
      this.toast('대사 연결했어요 — 손익에서 한 번만 셉니다');
    },

    renderChat() {
      $('#chatLog').innerHTML = this.chat.map(function (m) {
        return '<div class="msg ' + (m.role === 'me' ? 'me' : 'bot') + '">' + (m.role === 'me' ? esc(m.text || '') : m.html) + '</div>';
      }).join('');
      var log = $('#chatLog');
      log.scrollTop = log.scrollHeight;
    },

    async sendMessage(q) {
      if (this._chatBusy) return;
      this._chatBusy = true;
      this.chat.push({ role: 'me', text: q });
      var idx = this.chat.length;
      this.chat.push({ role: 'bot', html: '<span class="typing"><i></i><i></i><i></i></span>' });
      this.renderChat();
      var out;
      try {
        out = await AI.ask(q, BF.Store.state, this.month);
      } catch (e) {
        out = { html: esc(AI.localAnswer(q, BF.Store.state, this.month)) };
      }
      this.chat[idx] = { role: 'bot', html: out.html };
      this.chat = this.chat.filter(function (m) { return !(m.html && m.html.indexOf('class="typing"') >= 0); });
      this._chatBusy = false;
      this.renderChat();
    },

    /* ================= 손익 ================= */
    renderPL() {
      var s = BF.Store.state;
      var r = D.periodRange(this.month, this.plMode);
      var p = D.pl(s, r.from, r.to);
      $$('#plSeg [data-mode]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === UI.plMode); });
      $('#plLabel').textContent = r.label + ' 손익계산서';

      var rows = [];
      function row(label, val, cls, pct) {
        var rate = p.sales ? Math.round(Math.abs(val) / p.sales * 100) : 0;
        rows.push('<tr class="' + (cls || '') + '"><td>' + label + '</td><td class="n ' + (val < 0 ? 'neg' : '') + '">' + (val < 0 ? '△' : '') + fmt(Math.abs(val)) + '</td><td class="n" style="color:var(--faint);font-weight:600">' + (pct === false ? '' : rate + '%') + '</td></tr>');
      }
      rows.push('<tr class="head"><td>계정과목</td><td class="n">금액</td><td class="n">매출대비</td></tr>');
      row('매출', p.sales);
      row('매출원가', -p.cogs, 'sub');
      Object.keys(p.cogsBy).sort(function (a, b) { return p.cogsBy[b] - p.cogsBy[a]; }).forEach(function (c) {
        rows.push('<tr class="sub"><td>· ' + esc(c) + '</td><td class="n">' + fmt(p.cogsBy[c]) + '</td><td class="n" style="color:var(--faint)">' + (p.sales ? Math.round(p.cogsBy[c] / p.sales * 100) : 0) + '%</td></tr>');
      });
      row('매출총이익', p.gross, 'sum');
      row('판매비와 관리비', -p.sga, 'sub');
      Object.keys(p.sgaBy).sort(function (a, b) { return p.sgaBy[b] - p.sgaBy[a]; }).forEach(function (c) {
        var fx = D.CAT_MAP[c] && D.CAT_MAP[c].fixed;
        rows.push('<tr class="sub"><td>· ' + esc(c) + ' <span class="tiny">' + (fx ? '고정' : '변동') + '</span></td><td class="n">' + fmt(p.sgaBy[c]) + '</td><td class="n" style="color:var(--faint)">' + (p.sales ? Math.round(p.sgaBy[c] / p.sales * 100) : 0) + '%</td></tr>');
      });
      rows.push('<tr class="sub"><td>· 고정비 합계</td><td class="n">' + fmt(p.fixed) + '</td><td class="n" style="color:var(--faint)">' + (p.sales ? Math.round(p.fixed / p.sales * 100) : 0) + '%</td></tr>');
      rows.push('<tr class="sub"><td>· 변동비 합계</td><td class="n">' + fmt(p.variable) + '</td><td class="n" style="color:var(--faint)">' + (p.sales ? Math.round(p.variable / p.sales * 100) : 0) + '%</td></tr>');
      row('영업이익', p.operating, 'sum');
      if (p.nonOpIncome) row('영업외수익', p.nonOpIncome, 'sub');
      if (p.nonOp) row('영업외비용', -p.nonOp, 'sub');
      row('순이익', p.net, 'total');
      $('#plTable').innerHTML = rows.join('');

      /* 3개월 추이 */
      var months = [BF.addMonths(this.month, -2), BF.addMonths(this.month, -1), this.month];
      var tr = D.monthTrend(s, months);
      var max = Math.max.apply(null, tr.map(function (x) { return x.fixed + x.variable; }).concat([1]));
      $('#trendBars').innerHTML = tr.map(function (x) {
        var fh = Math.round(x.fixed / max * 88), vh = Math.round(x.variable / max * 88);
        return '<div class="bar-col"><div class="bar-stack"><div class="bar f" style="height:' + Math.max(1, fh) + 'px" title="고정 ' + won(x.fixed) + '"></div>' +
          '<div class="bar v" style="height:' + Math.max(1, vh) + 'px" title="변동 ' + won(x.variable) + '"></div></div>' +
          '<div class="bar-label">' + Number(x.month.slice(5, 7)) + '월</div></div>';
      }).join('');
      $('#trendNote').textContent = '단위 ' + shortWon(max) + '원';
      $('#trendNet').innerHTML = tr.map(function (x) {
        return '<span>' + (x.net >= 0 ? '+' : '−') + shortWon(Math.abs(x.net)) + '</span>';
      }).join('');

      /* 거래처 TOP */
      var ti = D.topVendors(s, r.from, r.to, 'in', 5);
      var to = D.topVendors(s, r.from, r.to, 'out', 5);
      $('#topNote').textContent = r.label;
      $('#topIn').innerHTML = ti.length ? ti.map(function (x) {
        return '<div class="r"><span class="nm">' + esc(x.vendor) + '</span><span class="v">' + shortWon(x.amount) + '</span></div>';
      }).join('') : '<div class="tiny">없음</div>';
      $('#topOut').innerHTML = to.length ? to.map(function (x) {
        return '<div class="r"><span class="nm">' + esc(x.vendor) + '</span><span class="v">' + shortWon(x.amount) + '</span></div>';
      }).join('') : '<div class="tiny">없음</div>';

      /* 태그별 */
      var tags = D.tagPL(s, r.from, r.to);
      $('#tagTable').innerHTML = '<thead><tr><th>지점·사업부</th><th class="num">매출</th><th class="num">비용</th><th class="num">손익</th><th class="num">이익률</th></tr></thead><tbody>' +
        (tags.length ? tags.map(function (x) {
          return '<tr><td>' + esc(x.tag) + '</td><td class="num">' + fmt(x.sales) + '</td><td class="num">' + fmt(x.cost) + '</td>' +
            '<td class="num" style="' + (x.profit < 0 ? 'color:var(--expense)' : '') + '">' + (x.profit < 0 ? '△' : '') + fmt(Math.abs(x.profit)) + '</td>' +
            '<td class="num">' + Math.round(x.rate * 100) + '%</td></tr>';
        }).join('') : '<tr><td colspan="5" class="tiny">태그가 붙은 거래가 없어요.</td></tr>') + '</tbody>';
    },

    /* ================= 인쇄 ================= */
    printPL() {
      var s = BF.Store.state;
      var r = D.periodRange(this.month, this.plMode);
      var c = s.company;
      $('#printHead').innerHTML = '<h1>' + esc(c.name || '사업장') + ' 손익계산서</h1>' +
        '<p>' + esc(r.label) + ' · ' + esc(c.ceo || '') + (c.bizNo ? ' · 사업자 ' + esc(c.bizNo) : '') + ' · 공급가액 기준</p>';
      this.go('pl');
      document.body.classList.add('print-pl');
      var self = this;
      setTimeout(function () {
        window.print();
        setTimeout(function () { document.body.classList.remove('print-pl'); }, 400);
      }, 220);
    },
    printTX() {
      var s = BF.Store.state;
      var r = D.periodRange(this.month, 'month');
      var c = s.company;
      $('#printHead').innerHTML = '<h1>' + esc(c.name || '사업장') + ' 거래장</h1><p>' + esc(r.label) + ' · ' + esc(c.bizNo || '') + '</p>';
      this.go('tx');
      setTimeout(function () { window.print(); }, 220);
    },

    /* ================= 시트 도우미 ================= */
    openSheet(title, body, actions, after) {
      var root = $('#modalRoot');
      var acts = (actions || [{ label: '닫기', cls: '' }]).map(function (a, i) {
        return '<button class="btn ' + (a.cls || '') + '" data-act-i="' + i + '">' + a.label + '</button>';
      }).join('');
      root.innerHTML = '<div class="backdrop"><div class="sheet"><div class="grab"></div>' +
        '<h3>' + title + '<button class="close" aria-label="닫기">✕</button></h3>' +
        '<div class="sheet-body">' + body + '</div><div class="sheet-actions">' + acts + '</div></div></div>';
      document.body.style.overflow = 'hidden';
      var bd = root.querySelector('.backdrop');
      function close() { root.innerHTML = ''; document.body.style.overflow = ''; }
      root.querySelector('.close').onclick = close;
      bd.addEventListener('click', function (e) { if (e.target === bd) close(); });
      root.querySelectorAll('[data-act-i]').forEach(function (btn) {
        btn.onclick = function (e) {
          var a = actions[Number(btn.getAttribute('data-act-i'))];
          if (!a) return;
          if (!a.fn) { close(); return; }
          var r = a.fn(e, root);
          if (r && typeof r.then === 'function') {
            btn.disabled = true;
            r.then(function (keep) { btn.disabled = false; if (keep !== false && a.close !== false) close(); }, function () { btn.disabled = false; });
          } else if (r !== false && a.close !== false) close();
        };
      });
      if (after) after(root);
      return root;
    },
    closeSheet() { $('#modalRoot').innerHTML = ''; document.body.style.overflow = ''; },
    confirm(msg, fn, label) {
      this.openSheet('확인', '<p style="font-size:14px;line-height:1.7;padding:4px 2px 8px">' + msg + '</p>',
        [{ label: '취소', cls: '' }, { label: label || '확인', cls: 'primary', fn: function () { fn(); } }]);
    },

    catOptions(flow, selected) {
      var groups = flow === 'in' ? ['수익'] : ['매출원가', '판관비', '영업외'];
      return groups.map(function (g) {
        return '<optgroup label="' + g + '">' + D.CATS.filter(function (c) { return c.group === g; }).map(function (c) {
          return '<option value="' + esc(c.name) + '"' + (c.name === selected ? ' selected' : '') + '>' + esc(c.name) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
    },

    /* ================= 거래 등록·수정 ================= */
    openTxForm(tx) {
      var self = this;
      var s = BF.Store.state;
      var isEdit = !!tx;
      var t = tx || { date: BF.todayStr(), flow: 'out', kind: '비용', amount: '', vat: 0, vendor: '', cat: '원재료비', method: '사업용 카드', tag: '본사', memo: '', settled: true, evidence: { kind: '세금계산서', no: '' }, status: 'approved' };
      var body =
        '<div class="seg" id="txFlow" style="margin-bottom:12px">' +
        '<button data-flow="in" class="' + (t.flow === 'in' ? 'on' : '') + '">📈 매출</button>' +
        '<button data-flow="out" class="' + (t.flow === 'out' ? 'on' : '') + '">📉 매입·비용</button></div>' +
        '<div class="two"><label class="field"><span>날짜</span><input id="fDate" type="date" value="' + esc(t.date) + '"></label>' +
        '<label class="field"><span>결제수단</span><select id="fMethod">' + D.METHODS.map(function (m) { return '<option' + (m === t.method ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="field"><span>거래처</span><input id="fVendor" list="vendorList" value="' + esc(t.vendor) + '" placeholder="예) 하나로마트 순천점" autocomplete="off"></label>' +
        '<datalist id="vendorList">' + s.tx.map(function (x) { return esc(x.vendor); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 60).map(function (v) { return '<option value="' + v + '">'; }).join('') + '</datalist>' +
        '<div id="sugLine" class="tiny" style="margin:-4px 0 8px;min-height:16px"></div>' +
        '<div class="two"><label class="field"><span>합계금액 (원)</span><input id="fAmount" inputmode="numeric" value="' + (t.amount ? fmt(t.amount) : '') + '" placeholder="0"></label>' +
        '<label class="field"><span>부가세 (원)</span><input id="fVat" inputmode="numeric" value="' + (Number(t.vat) ? fmt(t.vat) : '') + '" placeholder="0"><span class="hint"><button type="button" id="vatAuto" style="color:var(--brand);font-weight:700">10% 자동</button></span></label></div>' +
        '<label class="field"><span>계정과목</span><select id="fCat">' + this.catOptions(t.flow, t.cat) + '</select></label>' +
        '<div class="two"><label class="field"><span>증빙</span><select id="fEv">' + D.EVIDENCE.map(function (e) { return '<option' + (e === (t.evidence && t.evidence.kind) ? ' selected' : '') + '>' + e + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>증빙번호 (선택)</span><input id="fEvNo" value="' + esc((t.evidence && t.evidence.no) || '') + '" placeholder="세금계산서 번호"></label></div>' +
        '<div class="two"><label class="field"><span>지점·사업부</span><input id="fTag" list="tagList" value="' + esc(t.tag || '') + '" placeholder="본사"><datalist id="tagList">' + D.TAGS.map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist></label>' +
        '<label class="field"><span>결제 상태</span><select id="fSettled"><option value="1"' + (t.settled !== false ? ' selected' : '') + '>결제됨</option><option value="0"' + (t.settled === false ? ' selected' : '') + '>외상 (미수·미지급)</option></select></label></div>' +
        '<label class="field"><span>메모</span><input id="fMemo" value="' + esc(t.memo || '') + '" placeholder="품목·적요 등"></label>' +
        '<div class="field"><span>영수증·명세서 사진 (선택)</span>' +
        '<div class="row"><label class="btn sm" for="txImg">📷 사진 첨부</label>' +
        '<input type="file" id="txImg" accept="image/*" hidden>' +
        '<button type="button" class="btn sm danger" id="imgDel" style="' + (t.img ? '' : 'display:none') + '">사진 지우기</button></div>' +
        '<div id="imgPrev">' + (t.img ? '<img src="' + t.img + '" alt="첨부한 영수증" style="max-width:100%;max-height:150px;border-radius:10px;margin-top:8px">' : '') + '</div>' +
        '<span class="hint">사진은 이 기기 안에서만 줄여서 보관하고, 다른 기기로 올리지 않습니다.</span></div>' +
        (isEdit ? '<div class="danger-line"><button type="button" id="delTx">이 거래 지우기</button></div>' : '');

      var pendingImg = isEdit ? (tx.img || '') : '';
      var actions = [{ label: '취소', cls: '' }, {
        label: isEdit ? '저장' : '등록', cls: 'primary', fn: function (e, root) {
          var amount = U.parseAmount($('#fAmount', root).value);
          if (!amount) { self.toast('금액을 넣어 주세요'); return false; }
          var flow = root.querySelector('#txFlow .on').getAttribute('data-flow');
          var cat = $('#fCat', root).value;
          var rec = D.addTx(s, {
            id: isEdit ? tx.id : undefined,
            date: $('#fDate', root).value || BF.todayStr(),
            flow: flow,
            kind: flow === 'in' ? (cat === '기타수익' ? '기타' : '매출') : (D.COGS.indexOf(cat) >= 0 ? '매입' : '비용'),
            amount: amount,
            vat: U.parseAmount($('#fVat', root).value),
            vendor: $('#fVendor', root).value.trim(),
            cat: cat,
            method: $('#fMethod', root).value,
            tag: $('#fTag', root).value.trim(),
            memo: $('#fMemo', root).value.trim(),
            settled: $('#fSettled', root).value === '1',
            evidence: { kind: $('#fEv', root).value, no: $('#fEvNo', root).value.trim() },
            status: isEdit ? tx.status : 'approved',
            catSource: 'manual',
            basis: isEdit ? tx.basis : '직접 입력',
            img: pendingImg
          });
          BF.Store.save();
          self.renderAll();
          if (rec) self.toast(isEdit ? '수정했어요' : '등록했어요');
        }
      }];
      this.openSheet(isEdit ? '거래 수정' : '거래 추가', body, actions, function (root) {
        var flow = t.flow;
        var imgIn = $('#txImg', root);
        if (imgIn) imgIn.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          self.shrinkImage(f).then(function (url) {
            pendingImg = url;
            $('#imgPrev', root).innerHTML = '<img src="' + url + '" alt="첨부한 영수증" style="max-width:100%;max-height:150px;border-radius:10px;margin-top:8px">';
            var d = $('#imgDel', root); if (d) d.style.display = '';
            self.toast('사진을 붙였어요 — 저장을 눌러 주세요');
          }).catch(function (err) { self.toast(err.message); });
        };
        var imgDel = $('#imgDel', root);
        if (imgDel) imgDel.onclick = function () {
          pendingImg = '';
          $('#imgPrev', root).innerHTML = '';
          imgDel.style.display = 'none';
        };
        root.querySelector('#txFlow').addEventListener('click', function (e) {
          var b = e.target.closest('[data-flow]'); if (!b) return;
          flow = b.getAttribute('data-flow');
          $$('#txFlow [data-flow]', root).forEach(function (x) { x.classList.toggle('on', x === b); });
          var cur = $('#fCat', root).value;
          var keep = (flow === 'in') === (cur === '매출' || cur === '기타수익');
          $('#fCat', root).innerHTML = self.catOptions(flow, keep ? cur : (flow === 'in' ? '매출' : '원재료비'));
          suggest();
        });
        root.querySelector('#vatAuto').onclick = function () {
          var a = U.parseAmount($('#fAmount', root).value);
          if (!a) { self.toast('금액을 먼저 넣어 주세요'); return; }
          $('#fVat', root).value = fmt(a - Math.round(a / 1.1));
        };
        var sugTimer = null;
        function suggest() {
          clearTimeout(sugTimer);
          sugTimer = setTimeout(function () {
            if (!document.body.contains(root)) return;
            var vEl = $('#fVendor', root);
            var line = $('#sugLine', root);
            if (!vEl || !line) return;
            var vendor = vEl.value.trim();
            if (!vendor || vendor.length < 2) { line.innerHTML = ''; return; }
            var temp = { id: isEdit ? tx.id : '', date: $('#fDate', root).value, flow: flow, vendor: vendor, memo: $('#fMemo', root).value, amount: 1 };
            var prop = D.propose(s, temp);
            line.innerHTML = '제안: <b style="color:var(--brand)">' + esc(prop.cat) + '</b> · ' + esc(prop.basis) +
              ' <button type="button" id="applySug" style="color:var(--brand);font-weight:800">적용</button>';
            var ap = $('#applySug', root);
            if (ap) ap.onclick = function () { $('#fCat', root).value = prop.cat; line.innerHTML = '제안 적용: <b>' + esc(prop.cat) + '</b>'; };
          }, 220);
        }
        $('#fVendor', root).addEventListener('input', suggest);
        $('#fMemo', root).addEventListener('input', suggest);
        suggest();
        var del = $('#delTx', root);
        if (del) del.onclick = function () {
          self.confirm('이 거래를 지울까요? 되돌릴 수 없습니다.', function () {
            D.deleteTx(s, tx.id);
            self.closeSheet(); self.renderAll(); self.toast('지웠어요');
          }, '지우기');
        };
        setTimeout(function () { var a = $('#fAmount', root); if (a) a.focus(); }, 80);
      });
    },

    /* 영수증 사진을 기기 안에서 줄인다 (바깥으로 보내지 않음) */
    shrinkImage(file) {
      return new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onerror = function () { reject(new Error('사진을 읽지 못했어요')); };
        r.onload = function () {
          var img = new Image();
          img.onerror = function () { reject(new Error('사진을 읽지 못했어요')); };
          img.onload = function () {
            var max = 900;
            var w = img.width, h = img.height;
            if (w > max || h > max) { var k = Math.min(max / w, max / h); w = Math.round(w * k); h = Math.round(h * k); }
            var c = document.createElement('canvas');
            c.width = w; c.height = h;
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            var url = c.toDataURL('image/jpeg', 0.62);
            if (url.length > 700000) url = c.toDataURL('image/jpeg', 0.42);
            resolve(url);
          };
          img.src = String(r.result);
        };
        r.readAsDataURL(file);
      });
    },

    openCategoryPicker(tx) {      var self = this, s = BF.Store.state;
      var groups = tx.flow === 'in' ? ['수익'] : ['매출원가', '판관비', '영업외'];
      var body = '<p class="tiny" style="margin-bottom:8px">' + esc(tx.vendor) + ' ' + won(tx.amount) + ' — 계정과목을 고르면 승인하고 이 거래처를 기억합니다.</p>';
      groups.forEach(function (g) {
        body += '<div class="tiny" style="font-weight:800;margin:8px 0 4px">' + g + '</div><div class="row" style="gap:6px">' +
          D.CATS.filter(function (c) { return c.group === g; }).map(function (c) {
            return '<button class="chip" data-cat="' + esc(c.name) + '" style="flex:0 0 auto">' + esc(c.icon) + ' ' + esc(c.name) + '</button>';
          }).join('') + '</div>';
      });
      this.openSheet('계정과목 고르기', body, [{ label: '닫기', cls: '' }], function (root) {
        root.addEventListener('click', function (e) {
          var b = e.target.closest('[data-cat]'); if (!b) return;
          D.approve(s, tx.id, b.getAttribute('data-cat'), true);
          self.closeSheet(); self.renderAll();
          self.toast(b.getAttribute('data-cat') + '로 승인 · 거래처 기억');
        });
      });
    },

    /* ================= 가져오기 ================= */
    pickFile() {
      var self = this;
      var inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.xlsx,.xls,.csv,.txt';
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        self.toast('파일을 읽는 중…', 5000);
        U.readRowsFromFile(f).then(function (res) {
          var head = U.detectHeader(res.rows);
          if (!head) throw new Error('표를 찾지 못했습니다. 첫 줄에 날짜·거래처·금액이 있는 파일인지 확인해 주세요.');
          var list = U.buildPreview(res.rows, head, BF.Store.state);
          if (!list.length) throw new Error('읽을 거래가 없습니다. 날짜와 금액 열을 확인해 주세요.');
          self.showPreview(list, f.name + (res.sheet ? ' · ' + res.sheet : ''), head.guessed ? '머리글을 값 모양으로 추정했어요. 미리보기에서 확인해 주세요.' : '');
        }).catch(function (e) { self.toast(e.message, 5000); });
      };
      inp.click();
    },

    openPaste() {
      var self = this;
      var body = '<p class="tiny" style="margin-bottom:8px">은행·카드·홈택스 화면에서 긁어 붙여 넣으세요. 한 줄에 한 건, 탭이나 쉼표로 나뉘어도 됩니다.<br>예) <b>2026-12-01&nbsp;&nbsp;하나로마트&nbsp;&nbsp;6,820,000</b> / <b>12/01,롯데택배,462000,출금</b></p>' +
        '<label class="field"><span>붙여넣기</span><textarea id="pasteBox" rows="7" placeholder="2026-12-01  하나로마트 순천점  6,820,000&#10;2026-12-02  노량진수산 도매  3,410,000" style="font-family:ui-monospace,Menlo,monospace;font-size:12.5px"></textarea></label>';
      this.openSheet('텍스트로 가져오기', body, [{ label: '취소', cls: '' }, {
        label: '읽기', cls: 'primary', fn: function (e, root) {
          var list = U.parseText($('#pasteBox', root).value, BF.Store.state);
          if (!list.length) { self.toast('읽을 줄이 없어요. 날짜와 금액을 확인해 주세요'); return false; }
          self.closeSheet();
          self.showPreview(list, '붙여넣은 텍스트', '');
          return false;
        }
      }]);
    },

    showPreview(list, name, extra) {
      var self = this;
      var dupN = list.filter(function (t) { return t.dup; }).length;
      var rows = list.slice(0, 300).map(function (t, i) {
        return '<tr class="' + (t.dup ? 'dup' : '') + '"><td><input type="checkbox" data-ii="' + i + '" ' + (t.dup ? '' : 'checked') + '></td>' +
          '<td>' + esc(t.date) + '</td><td class="mch">' + esc(t.vendor) + '</td>' +
          '<td class="num">' + (t.flow === 'in' ? '+' : '−') + fmt(t.amount) + '</td>' +
          '<td>' + esc(t.cat) + (t.dup ? ' <span class="badge dup">중복</span>' : '') + '<br><span class="tiny">' + esc(t.basis || '') + '</span></td></tr>';
      }).join('');
      var body = '<div class="note" style="margin-bottom:10px">' + esc(name) + ' — <b>' + list.length + '건</b>을 읽었고 <b>' + dupN + '건</b>은 이미 있는 거래예요. 중복은 체크를 풀어 두었습니다.' + (extra ? '<br>' + esc(extra) : '') + '</div>' +
        '<div class="row" style="margin-bottom:8px"><button class="btn sm" id="pickAll">전체 선택</button><button class="btn sm" id="pickNone">전체 해제</button></div>' +
        '<div class="scroll-x"><table class="tbl"><thead><tr><th></th><th>날짜</th><th>거래처</th><th>금액</th><th>제안 계정</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="tiny" style="margin-top:8px">등록하면 <b>AI 분류 대기함</b>에 쌓입니다. 제안을 확인하고 승인하면 장부에 확정됩니다.</p>';
      this.openSheet('가져오기 미리보기', body, [{ label: '취소', cls: '' }, {
        label: '선택한 것 등록', cls: 'primary', close: true, fn: function (e, root) {
          var chosen = [];
          $$('[data-ii]', root).forEach(function (c) { if (c.checked) chosen.push(list[Number(c.getAttribute('data-ii'))]); });
          var r = U.commit(BF.Store.state, chosen);
          self.renderAll();
          self.toast(r.added + '건 등록' + (r.skipped ? ' · 중복 ' + r.skipped + '건 건너뜀' : '') + ' — AI 분류에서 승인하세요', 4000);
        }
      }], function (root) {
        $('#pickAll', root).onclick = function () { $$('[data-ii]', root).forEach(function (c) { c.checked = true; }); };
        $('#pickNone', root).onclick = function () { $$('[data-ii]', root).forEach(function (c) { c.checked = false; }); };
      });
    },

    openExport() {
      var self = this;
      var r = D.periodRange(this.month, this.plMode);
      var body =
        '<div class="set-item" role="button" tabindex="0" data-exp="xlsx"><span class="si">📊</span><span class="st"><b>엑셀(.xlsx)</b><span>거래장 + 손익요약 두 장 · ' + esc(r.label) + '</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="csv"><span class="si">📄</span><span class="st"><b>CSV</b><span>세무·회계 프로그램에 넣을 때</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="tax"><span class="si">🧾</span><span class="st"><b>세무사 전달용 CSV</b><span>매출 / 매입·비용 두 묶음</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="json"><span class="si">🔐</span><span class="st"><b>JSON 백업</b><span>기기 이사·복원용 (파일에는 평문이 들어갑니다)</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-exp="print"><span class="si">🖨️</span><span class="st"><b>거래장 A4 인쇄</b><span>' + esc(r.label) + ' 거래를 종이로</span></span><span class="arrow">›</span></div>';
      this.openSheet('내보내기', body, [{ label: '닫기', cls: '' }], function (root) {
        root.addEventListener('click', function (e) {
          var b = e.target.closest('[data-exp]'); if (!b) return;
          var k = b.getAttribute('data-exp');
          if (k === 'xlsx') { U.exportXLSX(BF.Store.state, r.from, r.to); self.toast('엑셀 파일을 만들었어요'); }
          if (k === 'csv') { U.exportCSV(BF.Store.state, r.from, r.to); self.toast('CSV 파일을 만들었어요'); }
          if (k === 'tax') { U.exportTaxCSV(BF.Store.state, r.from, r.to); self.toast('세무 전달용 CSV 를 만들었어요'); }
          if (k === 'json') { U.exportJSON(BF.Store.state); self.toast('백업 파일을 만들었어요'); }
          if (k === 'print') { self.closeSheet(); self.printTX(); }
        });
      });
    },

    /* ================= 계좌·고정지출 ================= */
    openAccount(a) {
      var self = this, s = BF.Store.state;
      var isEdit = !!a;
      var x = a || { name: '', kind: '은행', balance: 0 };
      var body = '<label class="field"><span>이름</span><input id="acName" value="' + esc(x.name) + '" placeholder="예) 농협 사업계좌"></label>' +
        '<div class="two"><label class="field"><span>종류</span><select id="acKind">' + ['은행', '카드', '현금'].map(function (k) { return '<option' + (k === x.kind ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>지금 잔액 (원)</span><input id="acBal" inputmode="numeric" value="' + fmt(x.balance) + '"></label></div>' +
        (isEdit ? '<div class="danger-line"><button type="button" id="acDel">계좌 지우기</button></div>' : '');
      this.openSheet(isEdit ? '계좌 수정' : '계좌 추가', body, [{ label: '취소', cls: '' }, {
        label: '저장', cls: 'primary', fn: function (e, root) {
          var name = $('#acName', root).value.trim();
          if (!name) { self.toast('이름을 넣어 주세요'); return false; }
          var rec = { id: isEdit ? a.id : BF.uid('acct'), name: name, kind: $('#acKind', root).value, balance: U.parseAmount($('#acBal', root).value) };
          if (isEdit) {
            for (var i = 0; i < s.accounts.length; i++) if (s.accounts[i].id === a.id) s.accounts[i] = rec;
          } else s.accounts.push(rec);
          s.accounts.upd = Date.now();
          BF.Store.save(); self.renderAll(); self.toast('저장했어요');
        }
      }], function (root) {
        var del = $('#acDel', root);
        if (del) del.onclick = function () {
          self.confirm('이 계좌를 지울까요?', function () {
            s.accounts = s.accounts.filter(function (x2) { return x2.id !== a.id; });
            s.accounts.upd = Date.now(); BF.Store.save(); self.closeSheet(); self.renderAll();
          }, '지우기');
        };
      });
    },

    openFixed(f) {
      var self = this, s = BF.Store.state;
      var isEdit = !!f;
      var x = f || { name: '', amount: '', day: 25, cat: '급여', memo: '' };
      var body = '<label class="field"><span>이름</span><input id="fxName" value="' + esc(x.name) + '" placeholder="예) 직원 급여"></label>' +
        '<div class="two"><label class="field"><span>금액 (원)</span><input id="fxAmount" inputmode="numeric" value="' + (x.amount ? fmt(x.amount) : '') + '"></label>' +
        '<label class="field"><span>매달 며칠</span><input id="fxDay" type="number" min="1" max="31" value="' + (x.day || 25) + '"></label></div>' +
        '<label class="field"><span>계정과목</span><select id="fxCat">' + this.catOptions('out', x.cat) + '</select></label>' +
        '<label class="field"><span>메모</span><input id="fxMemo" value="' + esc(x.memo || '') + '"></label>' +
        (isEdit ? '<div class="danger-line"><button type="button" id="fxDel">고정 지출 지우기</button></div>' : '');
      this.openSheet(isEdit ? '고정 지출 수정' : '고정 지출 추가', body, [{ label: '취소', cls: '' }, {
        label: '저장', cls: 'primary', fn: function (e, root) {
          var name = $('#fxName', root).value.trim();
          var amount = U.parseAmount($('#fxAmount', root).value);
          if (!name || !amount) { self.toast('이름과 금액을 넣어 주세요'); return false; }
          var rec = { id: isEdit ? f.id : BF.uid('f'), name: name, amount: amount, day: Math.min(31, Math.max(1, Number($('#fxDay', root).value) || 1)), cat: $('#fxCat', root).value, memo: $('#fxMemo', root).value.trim(), upd: Date.now() };
          if (isEdit) { for (var i = 0; i < s.fixed.length; i++) if (s.fixed[i].id === f.id) s.fixed[i] = rec; }
          else s.fixed.push(rec);
          BF.Store.save(); self.renderAll(); self.toast('저장했어요');
        }
      }], function (root) {
        var del = $('#fxDel', root);
        if (del) del.onclick = function () {
          self.confirm('이 고정 지출을 지울까요?', function () {
            s.fixed = s.fixed.filter(function (x2) { return x2.id !== f.id; });
            BF.Store.save(); self.closeSheet(); self.renderAll();
          }, '지우기');
        };
      });
    },

    openRule(r) {
      var self = this, s = BF.Store.state;
      var isEdit = !!r;
      var x = r || { keyword: '', cat: '운반비', flow: 'out' };
      var body = '<label class="field"><span>거래처·키워드</span><input id="rKey" value="' + esc(x.keyword) + '" placeholder="예) 롯데택배"></label>' +
        '<div class="two"><label class="field"><span>구분</span><select id="rFlow"><option value="out"' + (x.flow === 'out' ? ' selected' : '') + '>매입·비용</option><option value="in"' + (x.flow === 'in' ? ' selected' : '') + '>매출</option></select></label>' +
        '<label class="field"><span>계정과목</span><select id="rCat">' + this.catOptions(x.flow, x.cat) + '</select></label></div>' +
        '<p class="tiny">이 키워드가 거래처나 메모에 들어가면 항상 이 계정과목으로 제안합니다.</p>';
      this.openSheet(isEdit ? '규칙 수정' : '규칙 추가', body, [{ label: '취소', cls: '' }, {
        label: '저장', cls: 'primary', fn: function (e, root) {
          var kw = $('#rKey', root).value.trim();
          if (!kw) { self.toast('키워드를 넣어 주세요'); return false; }
          var rec = { id: isEdit ? r.id : BF.uid('r'), keyword: kw, cat: $('#rCat', root).value, flow: $('#rFlow', root).value, upd: Date.now() };
          if (isEdit) { for (var i = 0; i < s.rules.length; i++) if (s.rules[i].id === r.id) s.rules[i] = rec; }
          else s.rules.push(rec);
          BF.Store.save(); self.renderSettings(); self.toast('저장했어요');
        }
      }], function (root) {
        $('#rFlow', root).addEventListener('change', function (e) {
          $('#rCat', root).innerHTML = self.catOptions(e.target.value, e.target.value === 'in' ? '매출' : '원재료비');
        });
      });
    },

    /* ================= 설정·세무 ================= */
    setCard(title, badge, inner) {
      return '<div class="card set-card"><h3>' + title + (badge ? ' <span>' + badge + '</span>' : '') + '</h3>' + inner + '</div>';
    },

    renderSettings() {
      var s = BF.Store.state, self = this;
      var c = s.company;
      var r = D.periodRange(this.month, 'month');
      var p = D.pl(s, r.from, r.to);
      var miss = D.evidenceIssues(s, r.from, r.to);
      var inf = BF.Sync.info(), on = BF.Sync.isOn(), lockOn = !!BF.Store.lockRec, key = AI.hasKey();
      var html = '';

      /* 사업자 정보 */
      html += this.setCard('🏢 사업자 정보', c.name || '아직 없음',
        '<div class="two"><label class="field"><span>상호</span><input id="bzName" value="' + esc(c.name) + '" placeholder="경덕물산(주)"></label>' +
        '<label class="field"><span>대표</span><input id="bzCeo" value="' + esc(c.ceo) + '" placeholder="대표자"></label></div>' +
        '<div class="two"><label class="field"><span>사업자등록번호</span><input id="bzNo" value="' + esc(c.bizNo) + '" inputmode="numeric" placeholder="000-00-00000"></label>' +
        '<label class="field"><span>전화</span><input id="bzPhone" value="' + esc(c.phone) + '" inputmode="tel"></label></div>' +
        '<label class="field"><span>주소</span><input id="bzAddr" value="' + esc(c.addr) + '"></label>' +
        '<button class="btn sm primary" data-act="bizSave">사업자 정보 저장</button>');

      /* 부가세·세무 */
      html += this.setCard('🧾 부가세·세무 준비', BF.monthLabel(this.month),
        '<div class="budget-line" style="padding:3px 0"><span>매출세액</span><b>' + won(p.vatSales) + '</b></div>' +
        '<div class="budget-line" style="padding:3px 0"><span>매입세액</span><b>' + won(p.vatPurchase) + '</b></div>' +
        '<div class="budget-line" style="padding:3px 0;border-top:1px solid var(--line);margin-top:4px"><span><b>납부 예상</b></span><b style="color:' + (p.vatDue > 0 ? 'var(--expense)' : 'var(--income)') + '">' + won(p.vatDue) + '</b></div>' +
        '<div class="' + (miss.length ? 'note' : 'ok-note') + '" style="margin:10px 0">' + (miss.length ? '증빙이 빠진 거래가 <b>' + miss.length + '건</b> 있어요. 3만원 이상 매입·비용은 적격증빙이 필요합니다.' : '이번 달 증빙 누락이 없어요 👍') + '</div>' +
        '<div class="row"><button class="btn sm" data-act="checklist">증빙 점검표</button><button class="btn sm" data-act="taxcsv">세무사 전달 CSV</button></div>' +
        '<p class="tiny" style="margin-top:8px">부가세는 일반과세·10% 가정입니다. 실제 신고는 세금계산서 발행·수취 내역과 세무사 확인이 필요합니다.</p>');

      /* 인쇄 */
      html += this.setCard('🖨️ 인쇄·내보내기', '',
        '<div class="set-item" role="button" tabindex="0" data-act="printpl"><span class="si">📄</span><span class="st"><b>손익계산서 A4</b><span>' + esc(D.periodRange(this.month, this.plMode).label) + ' · 인쇄 미리보기</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-act="printtx"><span class="si">📒</span><span class="st"><b>거래장 A4</b><span>' + esc(BF.monthLabel(this.month)) + ' 거래 내역</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-act="export"><span class="si">📤</span><span class="st"><b>엑셀·CSV·백업</b><span>세무사 전달 · JSON 복원용</span></span><span class="arrow">›</span></div>');

      /* 보안 */
      html += this.setCard('🔒 보안·백업', lockOn ? 'PIN 켜짐' : 'PIN 꺼짐',
        '<div class="tiny" style="margin-bottom:10px">' + (lockOn ? '앱을 열 때 PIN 을 넣어야 합니다. PIN 은 SHA-256 해시로만 저장돼요.' : '폰을 잠깐 빌려 줘도 장부가 보이지 않게 PIN 을 켜 두세요. 숫자 4~8자리.') + '</div>' +
        '<div class="row">' + (lockOn ? '<button class="btn sm" data-act="pinChange">PIN 바꾸기</button><button class="btn sm danger" data-act="pinOff">잠금 끄기</button>' : '<button class="btn sm primary" data-act="pinOn">PIN 잠금 켜기</button>') + '</div>' +
        '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="backup">JSON 백업</button><button class="btn sm" data-act="restore">백업 복원</button></div>' +
        '<input type="file" id="jsonFile" accept=".json" hidden>');

      /* 동기화 */
      html += this.setCard('☁️ 구글 시트 동기화', on ? '연결됨' : '꺼짐',
        '<div class="' + (on ? 'ok-note' : 'info-note') + '" style="margin-bottom:10px">' + (on ? '두 사이트(GitHub·Cloudflare)에서 같은 주소·암호키를 넣으면 같은 시트로 이어집니다.<br>마지막: ' + esc(inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '없음') : '폰을 바꾸거나 지워도 자료를 되살릴 수 있어요. 시트에는 <b>암호문만</b> 쌓입니다.') + '</div>' +
        '<div class="row"><button class="btn sm primary" data-act="syncOpen">' + (on ? '설정 · 지금 동기화' : '연결하기') + '</button>' +
        (on ? '<button class="btn sm" data-act="syncAuto">자동 ' + (inf.auto === false ? '켜기' : '끄기') + '</button>' : '') + '</div>');

      /* AI */
      html += this.setCard('🤖 Gemini (선택)', key ? '연결됨 · ' + AI.maskKey() : '무료 모드',
        '<div style="padding:2px 0 6px">' +
        '<label class="field"><span>Gemini API 키 (무료 발급)</span><input id="aiKeyInput" type="password" autocomplete="new-password" spellcheck="false" placeholder="' + (key ? '저장됨 · ' + esc(AI.maskKey()) + ' (바꿀 때만 입력)' : 'AQ.… 또는 AIza…') + '"></label>' +
        '<div class="row"><button class="btn sm primary" data-act="aiSave">키 저장</button><button class="btn sm" data-act="aiTest">연결 시험</button>' +
        (key ? '<button class="btn sm danger" data-act="aiDel">키 지우기</button>' : '') + '</div>' +
        '<p class="tiny" style="margin-top:8px">키 없이도 거래 분류·손익·부가세·장부 질의가 모두 됩니다. 키를 넣으면 <b>미분류 일괄 추천</b>과 <b>자연어 심층 분석</b>이 더해져요.<br>' +
        '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> 에서 무료로 받아 복사해 넣으세요. 키는 이 기기 안에만 암호화해 두고 동기화하지 않습니다.<br>' +
        'AI 를 쓰면 그때 <b>장부 요약(금액·거래처)</b>이 구글 Gemini 로 전송됩니다. 그 밖의 계산은 모두 이 기기 안에서 합니다.</p></div>');

      /* 규칙 */
      html += this.setCard('🧠 기억한 규칙', s.rules.length + '개',
        (s.rules.length ? s.rules.map(function (x) {
          return '<div class="set-item"><span class="si">' + catIcon(x.cat) + '</span><span class="st"><b>' + esc(x.keyword) + '</b><span>' + esc(x.cat) + ' · ' + (x.flow === 'in' ? '매출' : '매입·비용') + '</span></span>' +
            '<button class="mini-btn" data-act="ruleDel" data-id="' + x.id + '">지우기</button></div>';
        }).join('') : '<div class="tiny" style="padding:4px 2px 8px">아직 없어요. 거래를 승인하면 그 거래처를 기억합니다.</div>') +
        '<button class="btn sm" data-act="ruleAdd" style="margin-top:8px">+ 규칙 추가</button>');

      /* 고정 지출 */
      html += this.setCard('📅 고정 지출 예약', s.fixed.length + '개 · 월 ' + shortWon(D.monthlyFixedTotal(s)) + '원',
        (s.fixed.length ? s.fixed.map(function (x) {
          return '<div class="set-item"><span class="si">' + catIcon(x.cat) + '</span><span class="st"><b>' + esc(x.name) + '</b><span>' + esc(x.cat) + ' · 매달 ' + x.day + '일</span></span>' +
            '<b style="font-size:12.5px">' + shortWon(x.amount) + '</b><button class="mini-btn" data-act="fixedEdit" data-id="' + x.id + '" style="margin-left:6px">수정</button></div>';
        }).join('') : '<div class="tiny" style="padding:4px 2px 8px">등록하면 홈에 D-day 로 알려 드려요.</div>') +
        '<button class="btn sm" data-act="fixedAdd" style="margin-top:8px">+ 고정 지출 추가</button>');

      /* 자료 */
      html += this.setCard('🗂️ 자료', '거래 ' + s.tx.length + '건',
        '<div class="set-item" role="button" tabindex="0" data-act="sample"><span class="si">✨</span><span class="st"><b>샘플 자료 채우기</b><span>경덕물산 가상 예시로 둘러보기 (지금 자료는 바뀝니다)</span></span><span class="arrow">›</span></div>' +
        '<div class="set-item" role="button" tabindex="0" data-act="wipe"><span class="si">🧹</span><span class="st"><b>샘플 비우고 내 데이터로 시작</b><span>거래·규칙·고정지출을 모두 지웁니다</span></span><span class="arrow">›</span></div>');

      html += this.setCard('ℹ️ 앱 정보', 'v1.0.0',
        '<div style="padding:2px 2px 6px;font-size:12px;line-height:1.9;color:var(--sub)">' +
        '· 모든 장부는 이 기기에서 <b>AES-256-GCM</b> 으로 잠가 저장합니다.<br>' +
        '· 검색엔진에 잡히지 않게 <b>noindex</b> 로 두었고, 개인 가계부와 분리한 독립 앱입니다.<br>' +
        '· 기본 관리자 비밀번호 같은 계정은 만들지 않습니다.<br>' +
        '· 무료로 100% 동작하며, Gemini 키는 선택입니다.</div>');

      $('#setBody').innerHTML = html;
    },

    onSettingClick(e) {
      var self = this, s = BF.Store.state;
      var r = e.target.closest('[data-act]');
      if (!r) return;
      var act = r.getAttribute('data-act');

      if (act === 'bizSave') {
        s.company = {
          name: $('#bzName').value.trim(), ceo: $('#bzCeo').value.trim(), bizNo: $('#bzNo').value.trim(),
          addr: $('#bzAddr').value.trim(), phone: $('#bzPhone').value.trim(), upd: Date.now()
        };
        BF.Store.save(); this.renderHome(); this.toast('사업자 정보를 저장했어요');
      }
      else if (act === 'checklist') { this.openChecklist(); }
      else if (act === 'taxcsv') {
        var rr = D.periodRange(this.month, 'month');
        U.exportTaxCSV(s, rr.from, rr.to); this.toast('세무사 전달용 CSV 를 만들었어요');
      }
      else if (act === 'printpl') this.printPL();
      else if (act === 'printtx') this.printTX();
      else if (act === 'export') this.openExport();
      else if (act === 'pinOn') this.openPin('on');
      else if (act === 'pinOff') this.openPin('off');
      else if (act === 'pinChange') this.openPin('change');
      else if (act === 'backup') { U.exportJSON(s); this.toast('백업 파일을 만들었어요'); }
      else if (act === 'restore') { var f = $('#jsonFile'); if (f) f.click(); }
      else if (act === 'syncOpen') this.openSync();
      else if (act === 'syncAuto') {
        var inf = BF.Sync.info(); inf.auto = inf.auto === false; BF.writeJSON(BF.LS.sync, inf);
        this.renderSettings(); this.toast('자동 동기화를 ' + (inf.auto ? '켰어요' : '껐어요'));
      }
      else if (act === 'aiSave') {
        var k = $('#aiKeyInput').value;
        if (!k.trim()) { this.toast('키를 붙여 넣어 주세요'); return; }
        if (!AI.looksLikeKey(k)) { this.toast('키 모양이 아닙니다. AQ.… 또는 AIza… 값을 넣어 주세요'); return; }
        AI.setKey(k); this.renderAll(); this.toast('키를 저장했어요 · 연결 시험을 해 보세요');
      }
      else if (act === 'aiTest') {
        this.toast('Gemini 에 연결하는 중…', 7000);
        AI.testKey().then(function (txt) { UI.toast('연결됐어요 · ' + txt); }, function (err) { UI.toast(err.message, 5000); });
      }
      else if (act === 'aiDel') {
        var st = s; st.settings.geminiKey = ''; BF.Store.save(); this.renderAll(); this.toast('키를 지웠어요');
      }
      else if (act === 'ruleAdd') this.openRule(null);
      else if (act === 'ruleDel') {
        var rid = r.getAttribute('data-id');
        this.confirm('이 규칙을 지울까요?', function () {
          s.rules = s.rules.filter(function (x) { return x.id !== rid; });
          s.tomb[rid] = Date.now(); BF.Store.save(); UI.renderAll(); UI.toast('지웠어요');
        }, '지우기');
      }
      else if (act === 'fixedAdd') this.openFixed(null);
      else if (act === 'fixedEdit') {
        var fid = r.getAttribute('data-id');
        var fx = s.fixed.filter(function (x) { return x.id === fid; })[0];
        if (fx) this.openFixed(fx);
      }
      else if (act === 'sample') this.loadSample();
      else if (act === 'wipe') {
        this.confirm('모든 거래·규칙·계좌·고정지출을 지우고 빈 장부로 시작할까요? 되돌릴 수 없습니다.<br><span class="tiny">먼저 JSON 백업을 받아 두면 안전해요.</span>', function () {
          BF.Store.wipe().then(function () { UI.renderAll(); UI.toast('빈 장부로 시작했어요'); });
        }, '모두 지우기');
      }
    },

    loadSample() {
      var self = this;
      this.confirm('샘플 자료(경덕물산 가상 예시)를 채울까요?<br><span class="tiny">지금 이 기기의 장부는 샘플로 바뀝니다. 필요하면 먼저 JSON 백업을 받아 두세요.</span>', function () {
        BF.Store.state = D.sampleData();
        var n = D.pendingList(BF.Store.state).length;
        BF.Store.saveNow().then(function () {
          self.renderAll();
          self.toast('샘플을 채웠어요 · AI 분류에 ' + n + '건이 기다려요', 4000);
        });
      }, '샘플 채우기');
    },

    openChecklist() {
      var self = this, s = BF.Store.state;
      var r = D.periodRange(this.month, 'month');
      var miss = D.evidenceIssues(s, r.from, r.to);
      var pend = D.pendingList(s);
      var matches = D.matchProposals(s);
      var lines = [];
      lines.push('<div class="chk"><span class="im">' + (miss.length ? '⚠️' : '✅') + '</span><span><b>증빙 누락 ' + miss.length + '건</b><br>' +
        (miss.length ? '3만원 이상 매입·비용에 적격증빙이 없으면 손금 불산입 위험이 있어요.' : '이번 달은 누락이 없습니다.') + '</span></div>');
      lines.push('<div class="chk"><span class="im">' + (pend.length ? '🤖' : '✅') + '</span><span><b>AI 분류 대기 ' + pend.length + '건</b><br>승인해야 손익에 확정됩니다.</span></div>');
      lines.push('<div class="chk"><span class="im">' + (matches.length ? '🔗' : '✅') + '</span><span><b>세금계산서 대사 ' + matches.length + '건</b><br>결제와 연결하면 중복 계상이 없어집니다.</span></div>');
      var body = '<p class="tiny" style="margin-bottom:8px">' + esc(BF.monthLabel(this.month)) + ' 결산 준비 점검입니다. 항목을 누르면 해당 거래를 고칠 수 있어요.</p>' +
        lines.join('') +
        (miss.length ? '<div style="margin-top:10px"><b style="font-size:12.5px">증빙 없는 거래</b>' +
          '<div class="scroll-x" style="margin-top:6px"><table class="tbl"><thead><tr><th>날짜</th><th>거래처</th><th>금액</th><th>계정</th></tr></thead><tbody>' +
          miss.map(function (t) { return '<tr data-tx="' + t.id + '"><td>' + esc(t.date.slice(5)) + '</td><td class="mch">' + esc(t.vendor) + '</td><td class="num">' + fmt(t.amount) + '</td><td>' + esc(t.cat) + '</td></tr>'; }).join('') +
          '</tbody></table></div></div>' : '');
      this.openSheet('세무·결산 점검표', body, [{ label: '닫기', cls: '' }], function (root) {
        root.addEventListener('click', function (e) {
          var tr = e.target.closest('[data-tx]'); if (!tr) return;
          var t = self.findTx(tr.getAttribute('data-tx'));
          if (t) { self.closeSheet(); self.openTxForm(t); }
        });
      });
    },

    openPin(mode) {
      var self = this;
      var body = (mode === 'change' ? '<label class="field"><span>지금 PIN</span><input id="pnOld" type="password" inputmode="numeric" maxlength="8"></label>' : '') +
        (mode !== 'off' ? '<label class="field"><span>새 PIN (숫자 4~8자리)</span><input id="pnNew" type="password" inputmode="numeric" maxlength="8"></label>' +
          '<label class="field"><span>새 PIN 한 번 더</span><input id="pnNew2" type="password" inputmode="numeric" maxlength="8"></label>' : '') +
        (mode === 'off' ? '<label class="field"><span>지금 PIN</span><input id="pnOld" type="password" inputmode="numeric" maxlength="8"></label>' : '') +
        '<p class="tiny">PIN 을 잊으면 이 기기의 장부를 열 수 없습니다. 구글 시트에 백업이 있으면 새 기기에서 복원할 수 있어요.</p>';
      var label = mode === 'on' ? '잠금 켜기' : mode === 'off' ? '잠금 끄기' : 'PIN 바꾸기';
      this.openSheet(label, body, [{ label: '취소', cls: '' }, {
        label: label, cls: 'primary', fn: function (e, root) {
          var oldp = $('#pnOld', root) ? $('#pnOld', root).value : '';
          var np = $('#pnNew', root) ? $('#pnNew', root).value : '';
          var np2 = $('#pnNew2', root) ? $('#pnNew2', root).value : '';
          if (mode !== 'off' && np !== np2) { self.toast('새 PIN 이 서로 다릅니다'); return false; }
          var job = mode === 'on' ? BF.Store.setLock(np)
            : mode === 'off' ? BF.Store.clearLock(oldp)
              : BF.Store.changePin(oldp, np);
          job.then(function () { self.renderSettings(); self.toast('PIN 설정을 바꿨어요'); })
            .catch(function (err) { self.toast(err.message); return false; });
          return job;
        }
      }]);
    },

    lockNow() {
      if (!BF.Store.lockRec) { this.toast('세무·설정에서 PIN 잠금을 먼저 켜 주세요'); return; }
      BF.Store.locked = true;
      if (BF.showLock) BF.showLock();
    },

    openSync() {
      var self = this;
      var inf = BF.Sync.info(), on = BF.Sync.isOn();
      var steps =
        '<ol style="padding-left:18px;font-size:12.5px;line-height:1.9;color:var(--sub);margin:8px 0 0">' +
        '<li>구글 시트에 붙인 동기화 서버(Apps Script 웹앱)는 <b>이미 배포되어 있어요</b> — 주소는 아래에 미리 채워져 있습니다.</li>' +
        '<li>아래 <b>동기화 암호</b>만 정하면 끝. 폰과 PC에서 <b>같은 암호</b>를 넣으면 같은 시트로 이어집니다.</li>' +
        '<li>다른 시트로 옮기고 싶을 때만 직접 배포하세요: 새 구글 시트 → 확장 프로그램 → <b>Apps Script</b> → <b>코드 복사</b>를 붙여 넣고 배포 → 새 배포 → 웹앱(실행: 나, 액세스: 모든 사용자).</li></ol>';
      var body =
        '<label class="field"><span>구글 Apps Script 웹앱 주소</span><input id="syUrl" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(inf.url) + '"></label>' +
        '<label class="field"><span>동기화 암호</span><input id="syPw" type="password" autocomplete="new-password" placeholder="' + (on ? '바꿀 때만 새로 입력' : '6자 이상, 폰과 PC에서 같게') + '">' +
        '<span class="hint" style="display:block;margin-top:4px;color:var(--faint);font-size:11px">이 암호로 장부를 잠가 시트에 올려요. 암호는 서버에 보내지 않고, 잊으면 시트 자료를 풀 수 없습니다.</span></label>' +
        '<div class="ok-note" style="margin:10px 0">' + (on ? '지금 연결됨 · 마지막 동기화 ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '없음') : '아직 연결하지 않았습니다. 아래 암호만 정하면 지금 장부가 암호문으로 시트에 올라가고, 다른 기기에서 같은 암호로 이어집니다.') + '</div>' +
        '<div class="row"><button class="btn sm" id="copyGs">📋 코드 복사</button><a class="btn sm" href="apps-script/biz-finance-sync.gs" download>⬇️ 코드 파일</a>' +
        (on ? '<button class="btn sm primary" id="doSync">☁️ 지금 동기화</button>' : '') + '</div>' +
        '<div style="margin-top:14px"><b style="font-size:12.5px">쉬운 3단계</b>' + steps +
        '<details style="margin-top:8px"><summary style="font-size:12px;color:var(--sub);cursor:pointer">코드 미리 보기</summary><pre id="gsCode" style="font-size:10.5px;line-height:1.4;max-height:180px;overflow:auto;background:#0f1c2e;color:#cfe0ff;padding:10px;border-radius:10px;margin-top:6px">불러오는 중…</pre></details></div>';
      var actions = [{ label: '닫기', cls: '' }];
      if (on) actions.push({ label: '연결 끊기', cls: 'danger', fn: function () { BF.Sync.disconnect(); self.renderSettings(); self.toast('연결을 끊었어요'); } });
      actions.push({
        label: on ? '저장' : '연결하기', cls: 'primary', fn: function (e, root) {
          var url = $('#syUrl', root).value.trim();
          var pw = $('#syPw', root).value;
          if (!url) { self.toast('주소를 넣어 주세요'); return false; }
          if (!pw && on) { self.toast('새 암호키를 넣어 주세요'); return false; }
          return BF.Sync.connect(url, pw).then(function () { return BF.Sync.syncNow(); })
            .then(function (res) {
              self.closeSheet(); self.renderAll();
              self.toast('동기화됐어요 · ' + res.count + '건');
            }).catch(function (err) { self.toast(err.message, 5000); return false; });
        }
      });
      this.openSheet('구글 시트 동기화', body, actions, function (root) {
        BF.Sync.loadScript().then(function (code) {
          var pre = $('#gsCode', root); if (pre) pre.textContent = code;
        }).catch(function () {});
        $('#copyGs', root).onclick = function () {
          BF.Sync.loadScript().then(function (code) { self.copy(code); }).catch(function () { self.toast('코드를 불러오지 못했어요'); });
        };
        var doSync = $('#doSync', root);
        if (doSync) doSync.onclick = function () {
          self.toast('동기화 중…');
          BF.Sync.syncNow().then(function (r) { self.closeSheet(); self.renderAll(); self.toast('동기화됐어요 · ' + r.count + '건'); })
            .catch(function (err) { self.toast(err.message, 5000); });
        };
      });
    },

    restoreFile(f) {
      var self = this;
      U.readJSONFile(f).then(function (st) {
        self.confirm('백업 파일의 장부(' + st.tx.length + '건)로 바꿀까요? 지금 장부는 사라집니다.', function () {
          BF.Store.state = st;
          BF.Store.saveNow().then(function () { self.renderAll(); self.toast('복원했어요'); });
        }, '복원');
      }).catch(function (err) { self.toast(err.message); });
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
    }
  };

  global.BF.UI = UI;
})(window);
