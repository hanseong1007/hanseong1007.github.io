/* ============================================================
   exec-dashboard — data.js
   장부(청구·입금·발주) · 거래처별 미수금 계산 · ai-capture 연동 · 내보내기
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD;

  function str(v, n) { return String(v == null ? '' : v).trim().slice(0, n || 60); }
  function nn(v) {
    if (v == null || v === '') return null;
    var x = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(x) ? null : Math.round(x);
  }
  function empty() {
    return {
      v: 1,
      partners: [],
      charges: [],
      payments: [],
      orders: [],
      expiry: [],
      approvals: { pending: 0, updatedAt: 0 },
      settings: { geminiKey: '', aiModel: '', linkCapture: true },
      tomb: {},
      updatedAt: 0
    };
  }

  function normalize(s) {
    var base = empty();
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.partners = (Array.isArray(s.partners) ? s.partners : []).map(function (p) {
      if (!p || !p.name) return null;
      return {
        id: str(p.id, 40) || KD.uid('pt'), name: str(p.name, 40), phone: str(p.phone, 24),
        memo: str(p.memo, 80), terms: Number(p.terms) || 0, upd: Number(p.upd) || Date.now()
      };
    }).filter(Boolean);
    out.charges = (Array.isArray(s.charges) ? s.charges : []).map(function (c) {
      if (!c || !c.date) return null;
      var supply = nn(c.supply), vat = nn(c.vat), total = nn(c.total);
      if (total == null) total = (supply || 0) + (vat || 0);
      return {
        id: str(c.id, 48) || KD.uid('ch'), partner: str(c.partner, 40), partnerId: str(c.partnerId, 40),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(c.date)) ? c.date : KD.todayStr(),
        due: /^\d{4}-\d{2}-\d{2}$/.test(String(c.due || '')) ? c.due : '',
        supply: supply == null ? total : supply, vat: vat == null ? 0 : vat, total: total || 0,
        memo: str(c.memo, 120), docId: str(c.docId, 60), src: str(c.src || 'manual', 12),
        upd: Number(c.upd) || Date.now()
      };
    }).filter(Boolean);
    out.payments = (Array.isArray(s.payments) ? s.payments : []).map(function (p) {
      if (!p || !p.date) return null;
      return {
        id: str(p.id, 48) || KD.uid('py'), partner: str(p.partner, 40), partnerId: str(p.partnerId, 40),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(p.date)) ? p.date : KD.todayStr(),
        amount: nn(p.amount) || 0, memo: str(p.memo, 120), src: str(p.src || 'manual', 12),
        upd: Number(p.upd) || Date.now()
      };
    }).filter(Boolean);
    out.orders = (Array.isArray(s.orders) ? s.orders : []).map(function (o) {
      if (!o || !o.date) return null;
      return {
        id: str(o.id, 48) || KD.uid('or'), partner: str(o.partner, 40),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.date)) ? o.date : KD.todayStr(),
        total: nn(o.total) || 0, items: Number(o.items) || 0, docId: str(o.docId, 60),
        src: str(o.src || 'manual', 12), upd: Number(o.upd) || Date.now()
      };
    }).filter(Boolean);
    out.expiry = (Array.isArray(s.expiry) ? s.expiry : []).map(function (x) {
      if (!x || !x.name) return null;
      return { id: str(x.id, 40) || KD.uid('ex'), name: str(x.name, 40), exp: /^\d{4}-\d{2}-\d{2}$/.test(String(x.exp || '')) ? x.exp : '', memo: str(x.memo, 60), upd: Number(x.upd) || Date.now() };
    }).filter(Boolean);
    out.approvals = { pending: Number(s.approvals && s.approvals.pending) || 0, updatedAt: Number(s.approvals && s.approvals.updatedAt) || 0 };
    out.settings = Object.assign(base.settings, s.settings || {});
    out.tomb = (s.tomb && typeof s.tomb === 'object') ? s.tomb : {};
    function alive(list) { return list.filter(function (x) { return !(out.tomb[x.id] && out.tomb[x.id] >= (x.upd || 0)); }); }
    out.charges = alive(out.charges);
    out.payments = alive(out.payments);
    out.orders = alive(out.orders);
    out.expiry = alive(out.expiry);
    out.partners = alive(out.partners);
    out.updatedAt = Number(s.updatedAt) || 0;
    return out;
  }

  /* ---------- 거래처 ---------- */
  function partnerOf(state, name) {
    var nm = str(name, 40);
    var hit = null;
    (state.partners || []).forEach(function (p) { if (p.name === nm) hit = p; });
    return hit;
  }
  function ensurePartner(state, name, phone) {
    var nm = str(name, 40);
    if (!nm) return null;
    var hit = partnerOf(state, nm);
    if (hit) {
      if (phone) hit.phone = str(phone, 24);
      return hit;
    }
    hit = { id: KD.uid('pt'), name: nm, phone: str(phone, 24), memo: '', terms: 0, upd: Date.now() };
    state.partners.push(hit);
    return hit;
  }

  /* ---------- 장부 계산 ---------- */
  function chargeDue(c) { return c.due || c.date; }
  /* 거래처별로 청구를 날짜 순으로 놓고 입금을 앞에서부터 채운다 (FIFO) */
  function ledger(state, today) {
    today = today || KD.todayStr();
    var byName = {};
    function slot(name) {
      var k = name || '(거래처 없음)';
      if (!byName[k]) byName[k] = { name: k, charges: [], payments: [], chargeTotal: 0, payTotal: 0, balance: 0, unpaidCount: 0, overdueAmount: 0, oldest: 0, lastPay: '', lastCharge: '' };
      return byName[k];
    }
    (state.charges || []).forEach(function (c) {
      var p = slot(c.partner);
      p.charges.push(Object.assign({}, c, { paid: 0, remain: c.total, status: 'unpaid', past: 0 }));
      p.chargeTotal += c.total;
      if (!p.lastCharge || c.date > p.lastCharge) p.lastCharge = c.date;
    });
    (state.payments || []).forEach(function (x) {
      var p = slot(x.partner);
      p.payments.push(x);
      p.payTotal += x.amount;
      if (!p.lastPay || x.date > p.lastPay) p.lastPay = x.date;
    });
    var list = Object.keys(byName).map(function (k) { return byName[k]; });
    list.forEach(function (p) {
      p.charges.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      p.payments.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      var pool = 0, pi = 0;
      p.charges.forEach(function (c) {
        while (pi < p.payments.length && pool <= 0) { pool += p.payments[pi].amount; pi++; }
        var take = Math.min(pool, c.remain);
        if (take > 0) { c.paid = take; c.remain -= take; pool -= take; }
      });
      /* 남은 입금이 있으면 마지막 청구에 더한다(선입금) */
      if (pool > 0 && p.charges.length) p.charges[p.charges.length - 1].paid += pool;
      p.charges.forEach(function (c) {
        c.status = c.remain <= 0 ? 'paid' : (c.paid > 0 ? 'partial' : 'unpaid');
        c.past = c.remain > 0 ? Math.max(0, KD.dayDiff(chargeDue(c), today)) : 0;
        if (c.remain > 0) {
          p.unpaidCount++;
          if (c.past > 0) p.overdueAmount += c.remain;
          if (c.past > p.oldest) p.oldest = c.past;
        }
      });
      p.balance = p.chargeTotal - p.payTotal;
      p.unpaid = p.charges.filter(function (c) { return c.remain > 0; });
    });
    list.sort(function (a, b) { return b.balance - a.balance; });
    var totals = { charge: 0, pay: 0, balance: 0, overdueAmount: 0, overdueCount: 0, overduePartners: 0 };
    list.forEach(function (p) {
      totals.charge += p.chargeTotal;
      totals.pay += p.payTotal;
      totals.balance += p.balance;
      totals.overdueAmount += p.overdueAmount;
      p.charges.forEach(function (c) { if (c.remain > 0 && c.past >= 3) totals.overdueCount++; });
      if (p.oldest >= 3 && p.balance > 0) totals.overduePartners++;
    });
    return { partners: list, totals: totals };
  }

  function sumOf(list, f) { return list.reduce(function (a, x) { return a + (Number(f(x)) || 0); }, 0); }

  function kpi(state, month, today) {
    today = today || KD.todayStr();
    month = month || KD.monthOf(today);
    var inMonth = function (d) { return KD.monthOf(d) === month; };
    var charges = (state.charges || []).filter(function (c) { return inMonth(c.date); });
    var payments = (state.payments || []).filter(function (p) { return inMonth(p.date); });
    var orders = (state.orders || []).filter(function (o) { return inMonth(o.date); });
    var L = ledger(state, today);
    var sales = sumOf(charges, function (c) { return c.total; });
    var paid = sumOf(payments, function (p) { return p.amount; });
    var orderAmt = sumOf(orders, function (o) { return o.total; });
    var over = 0;
    (state.expiry || []).forEach(function (x) {
      var d = KD.dayDiff(today, x.exp);
      if (x.exp && d >= 0 && d <= 7) over++;
    });
    return {
      month: month, today: today,
      sales: sales, salesCount: charges.length,
      todaySales: sumOf((state.charges || []).filter(function (c) { return c.date === today; }), function (c) { return c.total; }),
      paid: paid, payCount: payments.length,
      collectRate: sales ? Math.round(paid / sales * 1000) / 10 : 0,
      receivable: L.totals.balance, overdueAmount: L.totals.overdueAmount, overdueCount: L.totals.overdueCount,
      overduePartners: L.totals.overduePartners,
      orders: orders.length, orderAmount: orderAmt,
      costRate: sales ? Math.round(orderAmt / sales * 1000) / 10 : 0,
      approvals: Number(state.approvals && state.approvals.pending) || 0,
      expirySoon: over,
      partnerCount: L.partners.filter(function (p) { return p.chargeTotal || p.payTotal; }).length
    };
  }

  function monthlyTrend(state, n, fromMonth) {
    var out = [];
    var m = fromMonth || KD.thisMonth();
    for (var i = n - 1; i >= 0; i--) {
      var mm = KD.addMonths(m, -i);
      var sales = sumOf((state.charges || []).filter(function (c) { return KD.monthOf(c.date) === mm; }), function (c) { return c.total; });
      var paid = sumOf((state.payments || []).filter(function (p) { return KD.monthOf(p.date) === mm; }), function (p) { return p.amount; });
      out.push({ month: mm, sales: sales, paid: paid });
    }
    return out;
  }

  /* ---------- ai-capture 연동 ---------- */
  async function importCapture(state) {
    var res = { ok: false, docs: 0, charges: 0, orders: 0, skipped: 0 };
    var cap;
    try { cap = await KD.readSibling('ai-capture'); } catch (e) { cap = null; }
    if (!cap || !Array.isArray(cap.docs)) return res;
    if (cap.settings && cap.settings.linkDash === false) return res;
    res.ok = true;
    res.docs = cap.docs.length;
    var today = KD.todayStr();
    cap.docs.forEach(function (d) {
      if (!d || !d.id) return;
      var pid = 'cap:' + d.id;
      if (state.tomb[pid]) { res.skipped++; return; }
      var partner = str(d.partner, 40);
      if (!partner) { res.skipped++; return; }
      ensurePartner(state, partner);
      if (d.kind === 'statement') {
        var exists = null;
        (state.charges || []).forEach(function (c) { if (c.docId === pid) exists = c; });
        if (exists) {
          if (exists.src !== 'capture') return;      /* 손으로 고친 장부는 건드리지 않는다 */
          var ch = false;
          if (exists.partner !== partner) { exists.partner = partner; ch = true; }
          if (exists.total !== (Number(d.total) || 0)) { exists.total = Number(d.total) || 0; ch = true; }
          if (exists.supply !== (Number(d.supply) || exists.total)) { exists.supply = Number(d.supply) || exists.total; ch = true; }
          if (exists.vat !== (Number(d.vat) || 0)) { exists.vat = Number(d.vat) || 0; ch = true; }
          if (d.date && exists.date !== d.date) { exists.date = d.date; ch = true; }
          if (d.due && exists.due !== d.due) { exists.due = d.due; ch = true; }
          if (ch) exists.upd = Date.now();
          return;
        }
        state.charges.push({
          id: KD.uid('ch'), partner: partner, partnerId: (partnerOf(state, partner) || {}).id || '',
          date: d.date || today, due: d.due || '', supply: Number(d.supply) || 0, vat: Number(d.vat) || 0,
          total: Number(d.total) || 0, memo: 'AI 인식 명세서' + (d.memo ? ' · ' + d.memo : ''),
          docId: pid, src: 'capture', upd: Date.now()
        });
        res.charges++;
      } else {
        var has = null;
        (state.orders || []).forEach(function (o) { if (o.docId === pid) has = o; });
        if (has) {
          if (has.total !== (Number(d.total) || 0)) { has.total = Number(d.total) || 0; has.upd = Date.now(); }
          return;
        }
        state.orders.push({
          id: KD.uid('or'), partner: partner, date: d.date || today, total: Number(d.total) || 0,
          items: (d.items || []).length, docId: pid, src: 'capture', upd: Date.now()
        });
        res.orders++;
      }
    });
    return res;
  }

  /* ---------- 내보내기 ---------- */
  function balanceRows(state) {
    var L = ledger(state);
    var rows = [['거래처', '청구 합계', '입금 합계', '미수 잔액', '미수 건수', '최장 경과일', '최근 입금', '연락처']];
    L.partners.forEach(function (p) {
      if (!p.chargeTotal && !p.payTotal) return;
      rows.push([p.name, p.chargeTotal, p.payTotal, p.balance, p.unpaidCount, p.oldest || '', p.lastPay || '', (partnerOf(state, p.name) || {}).phone || '']);
    });
    rows.push(['합계', L.totals.charge, L.totals.pay, L.totals.balance, '', '', '', '']);
    return rows;
  }
  function chargeRows(state) {
    var rows = [['거래일', '거래처', '납기', '공급가액', '부가세', '합계', '메모', '출처']];
    (state.charges || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (c) {
      rows.push([c.date, c.partner, c.due || '', c.supply, c.vat, c.total, c.memo || '', c.src === 'capture' ? 'AI 인식' : '직접 입력']);
    });
    return rows;
  }
  function payRows(state) {
    var rows = [['입금일', '거래처', '금액', '메모', '출처']];
    (state.payments || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (p) {
      rows.push([p.date, p.partner, p.amount, p.memo || '', p.src === 'capture' ? 'AI 인식' : '직접 입력']);
    });
    return rows;
  }

  /* ---------- 기기 간 합치기 ---------- */
  function merge(local, remote) {
    var a = normalize(local), b = normalize(remote);
    var tomb = {};
    [a.tomb, b.tomb].forEach(function (t) {
      Object.keys(t || {}).forEach(function (k) { tomb[k] = Math.max(tomb[k] || 0, Number(t[k]) || 0); });
    });
    var partners = {};
    KD.mergeList(a.partners, b.partners, a.tomb, b.tomb).forEach(function (p) {
      var prev = partners[p.name];
      if (!prev || (p.upd || 0) >= (prev.upd || 0)) partners[p.name] = p;
    });
    var out = {
      v: 1,
      partners: Object.keys(partners).map(function (k) { return partners[k]; }),
      charges: KD.mergeList(a.charges, b.charges, a.tomb, b.tomb),
      payments: KD.mergeList(a.payments, b.payments, a.tomb, b.tomb),
      orders: KD.mergeList(a.orders, b.orders, a.tomb, b.tomb),
      expiry: KD.mergeList(a.expiry, b.expiry, a.tomb, b.tomb),
      approvals: { pending: (Number(a.approvals && a.approvals.pending) || 0), updatedAt: Math.max(Number(a.approvals && a.approvals.updatedAt) || 0, Number(b.approvals && b.approvals.updatedAt) || 0) },
      settings: a.settings,
      tomb: tomb,
      updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0)
    };
    return normalize(out);
  }

  global.KDExecData = {
    empty: empty, normalize: normalize, partnerOf: partnerOf, ensurePartner: ensurePartner,
    ledger: ledger, kpi: kpi, monthlyTrend: monthlyTrend, importCapture: importCapture,
    balanceRows: balanceRows, chargeRows: chargeRows, payRows: payRows, merge: merge, sumOf: sumOf,
    chargeDue: chargeDue
  };
})(window);
