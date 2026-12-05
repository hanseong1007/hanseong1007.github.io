/* ============================================================
   exec-dashboard — ui.js
   요약 KPI · 거래처 정산 · AI 비서 · A4 보고서 · 설정
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, D = global.KDExecData, Q = global.KDExecQuery;

  var U = {
    store: null, sync: null, month: KD.thisMonth(), view: 'summary',
    filter: 'all', search: '', chat: [], cap: { ok: false, docs: 0, charges: 0, orders: 0, skipped: 0 }, bound: false
  };

  function el(id) { return document.getElementById(id); }
  function state() { return U.store.get(); }
  function save() { U.store.save(); }
  function go(v) {
    U.view = v;
    ['summary', 'rec', 'ai', 'rep', 'set'].forEach(function (k) {
      var sec = el('v-' + k);
      if (sec) sec.hidden = k !== v;
    });
    KD.$$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === v); });
    if (v === 'summary') renderSummary();
    if (v === 'rec') renderRec();
    if (v === 'rep') renderReport();
    if (v === 'set') renderSettings();
    if (v === 'ai') renderChat();
    try { history.replaceState(null, '', '#' + v); } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ══════════ 요약 ══════════ */
  function kpiCard(k, v, s, cls, attrs) {
    return '<div class="kpi ' + (cls || '') + '" ' + (attrs || '') + '><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (s || '') + '</div></div>';
  }
  function renderMonthBar() {
    el('monthLabel').textContent = KD.monthLabel(U.month);
  }
  function renderSummary() {
    renderMonthBar();
    var st = state();
    var K = D.kpi(st, U.month);
    var L = D.ledger(st);
    el('heroRecv').innerHTML = KD.fmt(K.receivable) + '<small>원</small>';
    el('heroSales').textContent = KD.won(K.sales);
    el('heroRate').textContent = K.collectRate + '%';
    el('heroOver').textContent = K.overdueCount + '건';

    var grid = [
      kpiCard('💵 이번 달 매출', KD.won(K.sales), K.salesCount + '건 · 오늘 ' + KD.won(K.todaySales), ''),
      kpiCard('🏦 이번 달 입금', KD.won(K.paid), '입금률 ' + K.collectRate + '% · ' + K.payCount + '건', K.collectRate >= 80 ? 'good' : ''),
      kpiCard('📌 미수금', KD.won(K.receivable), K.partnerCount + '곳 거래 중', K.receivable > 0 ? '' : 'good'),
      kpiCard('⏰ 연체 D+3', K.overdueCount + '건', KD.won(K.overdueAmount), K.overdueCount ? 'alert' : 'good'),
      kpiCard('📦 발주', K.orders + '건', KD.won(K.orderAmount), 'gold'),
      kpiCard('⚖️ 원가율', K.costRate + '%', '매입 ÷ 매출', ''),
      kpiCard('✅ 결재 대기', K.approvals + '건', '업무일지 · ' + (K.approvals ? '확인 필요' : '없음'), K.approvals ? 'alert' : '', 'data-kpi="approval"'),
      kpiCard('🏷️ 소비기한 임박', K.expirySoon + '건', '7일 안에 끝남', K.expirySoon ? 'alert' : '', 'data-kpi="expiry"')
    ];
    el('kpiGrid').innerHTML = grid.join('');

    /* 추이 */
    var trend = D.monthlyTrend(st, 6, U.month);
    var max = Math.max.apply(null, trend.map(function (t) { return Math.max(t.sales, t.paid); }).concat([1]));
    if (!trend.some(function (t) { return t.sales || t.paid; })) {
      el('trendChart').innerHTML = '<div class="empty" style="margin:auto;padding:24px">아직 매출·입금 기록이 없습니다.<br>미수금 화면에서 청구를 등록해 보세요.</div>';
    } else el('trendChart').innerHTML = trend.map(function (t) {
      var hs = t.sales ? Math.max(4, Math.round(t.sales / max * 100)) : 2;
      var hp = t.paid ? Math.max(4, Math.round(t.paid / max * 100)) : 2;
      return '<div class="col"><div class="vl">' + (t.sales ? Math.round(t.sales / 10000) + '만' : '') + '</div>' +
        '<div class="pair">' +
        '<div class="bar" style="height:' + hs + '%" title="매출 ' + KD.won(t.sales) + '"></div>' +
        '<div class="bar paid" style="height:' + hp + '%" title="입금 ' + KD.won(t.paid) + '"></div>' +
        '</div>' +
        '<div class="lb">' + Number(t.month.slice(5)) + '월</div></div>';
    }).join('');
    el('trendNote').textContent = '최근 6개월';

    /* 미수금 상위 */
    var rank = L.partners.filter(function (p) { return p.balance > 0; }).slice(0, 5);
    el('topRecv').innerHTML = rank.length ? rank.map(function (p) {
      var ratio = p.chargeTotal ? Math.min(100, Math.round(p.payTotal / p.chargeTotal * 100)) : 0;
      return '<div style="padding:8px 0;border-bottom:1px solid #f1f4f8">' +
        '<div style="display:flex;align-items:center;gap:7px"><b style="font-size:13.5px">' + KD.esc(p.name) + '</b>' +
        '<span class="dday ' + (p.oldest >= 7 ? 'hot' : p.oldest >= 3 ? 'warm' : '') + '" style="margin-left:auto">' + (p.oldest ? 'D+' + p.oldest : '연체없음') + '</span>' +
        '<b style="font-size:14px;color:#1d4370;white-space:nowrap">' + KD.won(p.balance) + '</b></div>' +
        '<div class="bar2"><i style="width:' + ratio + '%"></i></div>' +
        '<div class="tiny" style="margin-top:3px">청구 ' + KD.won(p.chargeTotal) + ' · 입금 ' + KD.won(p.payTotal) + ' (' + ratio + '%)</div>' +
        '</div>';
    }).join('') : '<div class="empty">미수금이 없습니다.<br>모든 청구가 입금 완료입니다.</div>';

    /* 연체 목록 */
    var over = [];
    L.partners.forEach(function (p) { p.charges.forEach(function (c) { if (c.remain > 0 && c.past >= 3) over.push(c); }); });
    over.sort(function (a, b) { return b.past - a.past; });
    el('overList').innerHTML = over.length ? over.slice(0, 6).map(function (c) {
      return '<div style="display:flex;align-items:center;gap:7px;padding:7px 0;border-bottom:1px solid #f1f4f8;font-size:13px">' +
        '<b>' + KD.esc(c.partner) + '</b><span class="tiny">' + KD.dayLabel(c.date) + ' · 납기 ' + (c.due ? KD.dayLabel(c.due) : '-') + '</span>' +
        '<span class="dday hot" style="margin-left:auto">D+' + c.past + '</span>' +
        '<b style="color:#bf3b2b;white-space:nowrap">' + KD.won(c.remain) + '</b></div>';
    }).join('') : '<div class="empty">D+3 이상 연체가 없습니다. 👍</div>';

    /* AI 인식 */
    var capDocs = U.cap.ok ? U.cap : null;
    el('capBox').innerHTML = capDocs
      ? 'AI 발주 인식 문서 <b>' + capDocs.docs + '건</b>을 읽었습니다 · 이번 달 명세서 <b>' + K.salesCount + '건</b> 중 인식 ' +
        (st.charges || []).filter(function (c) { return c.src === 'capture' && KD.monthOf(c.date) === U.month; }).length + '건<br>' +
        '인식 문서는 저장과 동시에 미수금·발주에 잡힙니다.'
      : 'AI 발주 인식 자료를 아직 읽지 못했습니다.<br>같은 기기에서 <b>AI 발주 인식</b> 앱에 문서를 저장하면 자동으로 잡힙니다.';
    void capDocs;
  }

  /* ══════════ 미수금 ══════════ */
  function renderRec() {
    var st = state();
    var L = D.ledger(st);
    var q = U.search.trim().toLowerCase();
    var list = L.partners.filter(function (p) {
      if (!p.chargeTotal && !p.payTotal) return false;
      if (q && p.name.toLowerCase().indexOf(q) < 0) return false;
      if (U.filter === 'due' && p.balance <= 0) return false;
      if (U.filter === 'over' && !(p.oldest >= 3 && p.balance > 0)) return false;
      return true;
    });
    el('recNote').textContent = '미수 ' + KD.won(L.totals.balance) + ' · ' + L.partners.filter(function (p) { return p.balance > 0; }).length + '곳';
    el('recList').innerHTML = list.map(function (p) {
      var ratio = p.chargeTotal ? Math.min(100, Math.round(p.payTotal / p.chargeTotal * 100)) : 0;
      var phone = (D.partnerOf(st, p.name) || {}).phone || '';
      return '<div class="pcard" data-p="' + KD.esc(p.name) + '">' +
        '<div class="l1"><span class="nm">' + KD.esc(p.name) + '</span>' +
        '<span class="dday ' + (p.oldest >= 7 ? 'hot' : p.oldest >= 3 ? 'warm' : '') + '">' + (p.balance > 0 ? (p.oldest ? 'D+' + p.oldest : '미수') : '완납') + '</span>' +
        '<span class="amt">' + KD.won(p.balance) + '</span></div>' +
        '<div class="bar2"><i style="width:' + ratio + '%"></i></div>' +
        '<div class="l2"><span>청구 ' + KD.won(p.chargeTotal) + '</span><span>입금 ' + KD.won(p.payTotal) + '</span>' +
        '<span>미수 ' + p.unpaidCount + '건</span>' + (p.lastPay ? '<span>최근 입금 ' + KD.dayLabel(p.lastPay) + '</span>' : '') +
        (phone ? '<span>' + KD.esc(phone) + '</span>' : '') + '</div>' +
        '<div class="l3">' +
        (p.balance > 0 ? '<button class="btn xs ok" type="button" data-pay="' + KD.esc(p.name) + '">입금 확인</button>' : '') +
        '<button class="btn xs line" type="button" data-detail="' + KD.esc(p.name) + '">상세</button>' +
        '<button class="btn xs line" type="button" data-kakao="' + KD.esc(p.name) + '">정산 안내문 복사</button>' +
        '<button class="btn xs line" type="button" data-addcharge="' + KD.esc(p.name) + '">청구 추가</button>' +
        '</div></div>';
    }).join('') || '<div class="empty">' + (st.charges.length ? '조건에 맞는 거래처가 없습니다.' : '장부가 비어 있습니다.<br><b>＋ 매출(청구) 등록</b>으로 시작하거나 AI 발주 인식 앱에서 명세서를 저장하세요.') + '</div>';
  }

  function kakaoStatement(p) {
    var lines = [];
    lines.push('[경덕농수산 정산 안내] ' + p.name);
    lines.push('거래 기간: ' + (p.lastCharge || '-') + ' 기준');
    var unpaid = p.unpaid.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (unpaid.length) {
      lines.push('');
      lines.push('· 미수 내역');
      unpaid.slice(-6).forEach(function (c) {
        lines.push('  - ' + KD.dayLabel(c.date) + ' ' + KD.won(c.remain) + (c.due ? ' (납기 ' + KD.dayLabel(c.due) + ')' : '') + (c.past ? ' D+' + c.past : ''));
      });
    }
    lines.push('');
    lines.push('청구 합계: ' + KD.won(p.chargeTotal));
    lines.push('입금 합계: ' + KD.won(p.payTotal));
    lines.push('미수 잔액: ' + KD.won(p.balance));
    if (p.oldest >= 3) lines.push('(가장 오래된 미수 D+' + p.oldest + ')');
    lines.push('');
    lines.push('확인 부탁드립니다. 감사합니다.');
    lines.push('— (주)경덕농수산');
    return lines.join('\n');
  }

  function partnerSheet(name) {
    var st = state();
    var L = D.ledger(st);
    var p = null;
    L.partners.forEach(function (x) { if (x.name === name) p = x; });
    if (!p) return;
    var pt = D.partnerOf(st, name) || {};
    var ch = p.charges.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var py = p.payments.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var body =
      '<div class="grid2" style="margin-bottom:10px">' +
      '<div><div class="tiny">청구</div><b>' + KD.won(p.chargeTotal) + '</b></div>' +
      '<div><div class="tiny">입금</div><b>' + KD.won(p.payTotal) + '</b></div>' +
      '<div><div class="tiny">미수 잔액</div><b style="color:#1d4370">' + KD.won(p.balance) + '</b></div>' +
      '<div><div class="tiny">최장 경과</div><b>' + (p.oldest ? 'D+' + p.oldest : '-') + '</b></div>' +
      '</div>' +
      '<label class="fld">전화번호 (정산 연락용)</label>' +
      '<input class="inp" id="psPhone" value="' + KD.esc(pt.phone || '') + '" placeholder="010-0000-0000" inputmode="tel">' +
      '<div class="hr"></div><b style="font-size:12.5px">청구 내역</b>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px">' +
      ch.slice(0, 12).map(function (c) {
        return '<tr><td style="padding:5px 2px;border-bottom:1px solid #f1f4f8">' + KD.dayLabel(c.date) + '<div class="tiny">' + (c.memo || '') + KD.esc(c.memo ? '' : '') + '</div></td>' +
          '<td style="text-align:right;padding:5px 2px;border-bottom:1px solid #f1f4f8">' + KD.won(c.total) + '</td>' +
          '<td style="text-align:right;padding:5px 2px;border-bottom:1px solid #f1f4f8;color:' + (c.remain > 0 ? '#bf3b2b' : '#1a7f5a') + '">' +
          (c.remain > 0 ? '미수 ' + KD.won(c.remain) : '완납') + '</td></tr>';
      }).join('') + '</table>' +
      '<div class="hr"></div><b style="font-size:12.5px">입금 내역</b>' +
      (py.length ? '<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px">' +
        py.slice(0, 12).map(function (x) {
          return '<tr><td style="padding:5px 2px;border-bottom:1px solid #f1f4f8">' + KD.dayLabel(x.date) + '</td>' +
            '<td style="text-align:right;padding:5px 2px;border-bottom:1px solid #f1f4f8">' + KD.won(x.amount) + '</td>' +
            '<td style="padding:5px 2px;border-bottom:1px solid #f1f4f8;color:#5d6a77" class="tiny">' + KD.esc(x.memo || '') + '</td></tr>';
        }).join('') + '</table>' : '<div class="tiny" style="margin-top:6px">입금 기록이 없습니다.</div>');
    var m = KD.sheet({
      title: name + ' 상세',
      body: body,
      foot: '<button class="btn line" type="button" data-x="1">닫기</button>' +
        '<button class="btn ok" type="button" id="psPay">입금</button>' +
        '<button class="btn primary" type="button" id="psCharge">청구</button>'
    });
    m.$('#psPay').onclick = function () {
      var phone = m.$('#psPhone').value.trim();
      if (phone !== (pt.phone || '')) { var ptx = D.ensurePartner(st, name); if (ptx) ptx.phone = phone; ptx.upd = Date.now(); save(); }
      m.close(); paySheet(name, p.balance);
    };
    m.$('#psCharge').onclick = function () { m.close(); chargeSheet(name); };
  }

  function chargeSheet(name, edit) {
    var st = state();
    var c = edit || { date: KD.todayStr(), due: '', supply: null, vat: 0, total: 0, memo: '', partner: name || '' };
    var body =
      '<label class="fld">거래처</label><input class="inp" id="chPartner" list="ptList2" value="' + KD.esc(c.partner || '') + '" placeholder="거래처 이름">' +
      '<datalist id="ptList2">' + (st.partners || []).map(function (p) { return '<option value="' + KD.esc(p.name) + '"></option>'; }).join('') + '</datalist>' +
      '<div class="grid2" style="margin-top:9px">' +
      '<div><label class="fld">거래일</label><input class="inp" id="chDate" type="date" value="' + KD.esc(c.date) + '"></div>' +
      '<div><label class="fld">납기일 (선택)</label><input class="inp" id="chDue" type="date" value="' + KD.esc(c.due || '') + '"></div>' +
      '<div><label class="fld">공급가액</label><input class="inp" id="chSupply" inputmode="numeric" value="' + (c.supply == null ? '' : c.supply) + '"></div>' +
      '<div><label class="fld">부가세</label><input class="inp" id="chVat" inputmode="numeric" value="' + (c.vat || 0) + '"></div>' +
      '</div>' +
      '<label class="fld" style="margin-top:9px">합계</label><input class="inp" id="chTotal" inputmode="numeric" value="' + (c.total || '') + '">' +
      '<label class="fld" style="margin-top:9px">메모</label><input class="inp" id="chMemo" value="' + KD.esc(c.memo || '') + '" placeholder="예: 12월 1차">' +
      '<div class="tiny" style="margin-top:8px">공급가액을 넣으면 부가세 10%와 합계가 자동으로 채워집니다. 합계를 직접 고쳐도 됩니다.</div>';
    var m = KD.sheet({
      title: edit ? '청구 수정' : '매출(청구) 등록',
      body: body,
      foot: '<button class="btn line" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="chOk">저장</button>'
    });
    var auto = true;
    m.$('#chSupply').addEventListener('input', function () {
      if (!auto) return;
      var s = KD.int(this.value);
      var v = Math.round(s * 0.1);
      m.$('#chVat').value = v;
      m.$('#chTotal').value = s + v;
    });
    m.$('#chTotal').addEventListener('input', function () { auto = false; });
    m.$('#chDate').addEventListener('change', function () {
      if (!m.$('#chDue').value) {
        var d = KD.parseYmd(this.value);
        if (d) { d.setDate(d.getDate() + 7); m.$('#chDue').value = KD.ymd(d); }
      }
    });
    m.$('#chOk').onclick = function () {
      var partner = m.$('#chPartner').value.trim();
      if (!partner) { KD.toast('거래처를 넣어 주세요', true); return; }
      var supply = KD.int(m.$('#chSupply').value), vat = KD.int(m.$('#chVat').value);
      var total = KD.int(m.$('#chTotal').value) || (supply + vat);
      if (!total) { KD.toast('금액을 넣어 주세요', true); return; }
      var pt = D.ensurePartner(st, partner);
      if (edit) {
        edit.partner = partner; edit.date = m.$('#chDate').value || KD.todayStr();
        edit.due = m.$('#chDue').value || ''; edit.supply = supply; edit.vat = vat; edit.total = total;
        edit.memo = m.$('#chMemo').value.trim(); edit.upd = Date.now();
      } else {
        st.charges.push({
          id: KD.uid('ch'), partner: partner, partnerId: pt ? pt.id : '',
          date: m.$('#chDate').value || KD.todayStr(), due: m.$('#chDue').value || '',
          supply: supply, vat: vat, total: total, memo: m.$('#chMemo').value.trim(),
          docId: '', src: 'manual', upd: Date.now()
        });
      }
      save(); U.store.saveNow();
      m.close();
      KD.toast('저장했습니다');
      renderRec(); renderSummary();
    };
  }

  function paySheet(name, amount) {
    var st = state();
    var body =
      '<label class="fld">거래처</label><input class="inp" id="pyPartner" list="ptList3" value="' + KD.esc(name || '') + '" placeholder="거래처 이름">' +
      '<datalist id="ptList3">' + (st.partners || []).map(function (p) { return '<option value="' + KD.esc(p.name) + '"></option>'; }).join('') + '</datalist>' +
      '<div class="grid2" style="margin-top:9px">' +
      '<div><label class="fld">입금일</label><input class="inp" id="pyDate" type="date" value="' + KD.todayStr() + '"></div>' +
      '<div><label class="fld">금액</label><input class="inp" id="pyAmt" inputmode="numeric" value="' + (amount == null ? '' : amount) + '"></div>' +
      '</div>' +
      '<label class="fld" style="margin-top:9px">메모</label><input class="inp" id="pyMemo" placeholder="예: 계좌 입금">' +
      '<div class="tiny" style="margin-top:8px">입금은 날짜 순으로 오래된 청구부터 채웁니다.</div>';
    var m = KD.sheet({
      title: '입금 등록',
      body: body,
      foot: '<button class="btn line" type="button" data-x="1">취소</button><button class="btn ok" type="button" id="pyOk">입금 확인</button>'
    });
    m.$('#pyOk').onclick = function () {
      var partner = m.$('#pyPartner').value.trim();
      var amt = KD.int(m.$('#pyAmt').value);
      if (!partner) { KD.toast('거래처를 넣어 주세요', true); return; }
      if (!amt) { KD.toast('금액을 넣어 주세요', true); return; }
      var pt = D.ensurePartner(st, partner);
      st.payments.push({
        id: KD.uid('py'), partner: partner, partnerId: pt ? pt.id : '',
        date: m.$('#pyDate').value || KD.todayStr(), amount: amt,
        memo: m.$('#pyMemo').value.trim(), src: 'manual', upd: Date.now()
      });
      save(); U.store.saveNow();
      m.close();
      KD.toast('입금을 확인했습니다 · ' + KD.won(amt));
      renderRec(); renderSummary();
    };
  }

  /* ══════════ AI 비서 ══════════ */
  function pushMsg(who, html, src) {
    U.chat.push({ who: who, html: html, src: src || '' });
    if (U.chat.length > 40) U.chat = U.chat.slice(-40);
    renderChat();
  }
  function renderChat() {
    var log = el('chatLog');
    if (!log) return;
    log.innerHTML = U.chat.map(function (m) {
      return '<div class="msg ' + m.who + '">' + m.html + (m.src ? '<span class="src">' + KD.esc(m.src) + '</span>' : '') + '</div>';
    }).join('') || '<div class="msg bot">안녕하세요, 경영 비서입니다.\n미수금·매출·연체·원가를 장부에서 바로 계산해 답합니다. 아래 예시를 눌러 보세요.' +
      '<span class="src">무료 규칙 엔진</span></div>';
    log.scrollTop = log.scrollHeight;
    var hasKey = !!(state().settings && state().settings.geminiKey);
    el('aiMode').textContent = hasKey ? '규칙 + AI' : '무료 규칙 엔진';
  }
  function escText(t) {
    return KD.esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }
  function tableHtml(t) {
    if (!t || !t.rows || !t.rows.length) return '';
    return '<div class="twrap"><table><thead><tr>' + t.head.map(function (h) { return '<th>' + KD.esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      t.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + KD.esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }
  async function ask(q) {
    q = String(q || '').trim();
    if (!q) return;
    pushMsg('me', escText(q));
    var btn = document.querySelector('.chatbar button');
    if (btn) btn.disabled = true;
    try {
      var r = await Q.answer(state(), q, { today: KD.todayStr() });
      var src = r.via === 'ai' ? 'Gemini AI · 집계 요약만 전송' : (r.via === 'ai-err' ? 'AI 연결 실패' : '무료 규칙 엔진 · 이 기기에서 계산');
      var html = escText(r.text) + tableHtml(r.table) + (r.link ? '<br><a href="' + r.link.href + '">' + KD.esc(r.link.label) + ' ›</a>' : '');
      pushMsg('bot', html, src);
    } catch (e) {
      pushMsg('bot', '답을 만들지 못했습니다: ' + KD.esc(String((e && e.message) || e)), '');
    } finally { if (btn) btn.disabled = false; }
  }

  /* ══════════ 보고서 ══════════ */
  function reportData() {
    var st = state();
    var K = D.kpi(st, U.month);
    var L = D.ledger(st);
    var charges = (st.charges || []).filter(function (c) { return KD.monthOf(c.date) === U.month; });
    var payments = (st.payments || []).filter(function (p) { return KD.monthOf(p.date) === U.month; });
    var orders = (st.orders || []).filter(function (o) { return KD.monthOf(o.date) === U.month; });
    var ps = L.partners.filter(function (p) { return p.chargeTotal || p.payTotal || p.balance; });
    return { K: K, L: L, charges: charges, payments: payments, orders: orders, partners: ps };
  }
  function reportHtml(forPrint) {
    var R = reportData();
    var K = R.K, L = R.L;
    var head = '<div class="ph"><div><h1>경영 보고서</h1><div style="font-size:9.5pt">(주)경덕농수산 · ' + KD.monthLabel(U.month) + '</div></div>' +
      '<div class="meta">작성일: ' + KD.todayStr() + '<br>작성자: ' + KD.esc((KD.user() && (KD.user().name || KD.user().id)) || '-') + '</div></div>';
    var kpiTbl = '<div class="kv3">' +
      '<div><div class="k">매출</div><div class="v">' + KD.won(K.sales) + '</div></div>' +
      '<div><div class="k">입금</div><div class="v">' + KD.won(K.paid) + '</div></div>' +
      '<div><div class="k">입금률</div><div class="v">' + K.collectRate + '%</div></div>' +
      '<div><div class="k">미수금 총액</div><div class="v">' + KD.won(K.receivable) + '</div></div>' +
      '<div><div class="k">연체 D+3</div><div class="v">' + K.overdueCount + '건</div></div>' +
      '<div><div class="k">원가율</div><div class="v">' + K.costRate + '%</div></div>' +
      '</div>';
    var partnerRows = R.partners.map(function (p) {
      return '<tr><td>' + KD.esc(p.name) + '</td><td class="r">' + KD.fmt(p.chargeTotal) + '</td><td class="r">' + KD.fmt(p.payTotal) +
        '</td><td class="r">' + KD.fmt(p.balance) + '</td><td class="r">' + (p.oldest ? 'D+' + p.oldest : '-') + '</td></tr>';
    }).join('');
    var over = [];
    L.partners.forEach(function (p) { p.charges.forEach(function (c) { if (c.remain > 0 && c.past >= 3) over.push(c); }); });
    over.sort(function (a, b) { return b.past - a.past; });
    var overRows = over.slice(0, 20).map(function (c) {
      return '<tr><td>' + KD.esc(c.partner) + '</td><td>' + c.date + '</td><td>' + (c.due || '-') + '</td><td class="r">' + KD.fmt(c.remain) + '</td><td class="r">D+' + c.past + '</td></tr>';
    }).join('');
    var trend = D.monthlyTrend(state(), 6, U.month);
    var trendRows = trend.map(function (t) {
      return '<tr><td>' + KD.monthLabel(t.month) + '</td><td class="r">' + KD.fmt(t.sales) + '</td><td class="r">' + KD.fmt(t.paid) + '</td></tr>';
    }).join('');
    var body =
      head + kpiTbl +
      '<h2>거래처별 정산</h2>' +
      '<table><thead><tr><th>거래처</th><th class="r">청구</th><th class="r">입금</th><th class="r">미수</th><th class="r">최장경과</th></tr></thead><tbody>' +
      (partnerRows || '<tr><td colspan="5">자료 없음</td></tr>') +
      '<tr class="sum"><td>합계</td><td class="r">' + KD.fmt(L.totals.charge) + '</td><td class="r">' + KD.fmt(L.totals.pay) + '</td><td class="r">' + KD.fmt(L.totals.balance) + '</td><td class="r"></td></tr>' +
      '</tbody></table>' +
      (overRows ? '<h2>연체 (D+3 이상)</h2><table><thead><tr><th>거래처</th><th>거래일</th><th>납기</th><th class="r">미수</th><th class="r">경과</th></tr></thead><tbody>' + overRows + '</tbody></table>' : '') +
      '<h2>월별 매출·입금</h2><table><thead><tr><th>월</th><th class="r">매출</th><th class="r">입금</th></tr></thead><tbody>' + trendRows + '</tbody></table>' +
      '<h2>이번 달 요약</h2><table><tbody>' +
      '<tr><td>발주</td><td class="r">' + K.orders + '건 · ' + KD.won(K.orderAmount) + '</td><td>결재 대기</td><td class="r">' + K.approvals + '건</td></tr>' +
      '<tr><td>소비기한 임박(7일)</td><td class="r">' + K.expirySoon + '건</td><td>거래 거래처</td><td class="r">' + K.partnerCount + '곳</td></tr>' +
      '</tbody></table>' +
      '<div class="foot"><span>경덕농수산 통합포털 · 경영 대시보드</span><span>' + KD.todayStr() + '</span></div>' +
      '<div class="sign">대표: ______________ (인)</div>';
    return body;
  }
  function renderReport() {
    el('repPeriod').textContent = KD.monthLabel(U.month);
    el('repPreview').innerHTML = '<div class="rep">' + reportHtml(false) + '</div>';
  }
  function printReport() {
    KD.printHTML(reportHtml(true));
  }
  function exportReportXlsx() {
    var R = reportData();
    var sheets = [
      { name: '거래처 정산', rows: D.balanceRows(state()) },
      { name: '청구', rows: D.chargeRows(state()) },
      { name: '입금', rows: D.payRows(state()) },
      { name: '요약', rows: [['항목', '값'], ['월', KD.monthLabel(U.month)], ['매출', R.K.sales], ['입금', R.K.paid], ['입금률', R.K.collectRate + '%'], ['미수금', R.K.receivable], ['연체 D+3', R.K.overdueCount], ['발주', R.K.orders], ['원가율', R.K.costRate + '%']] }
    ];
    var ok = false;
    try { ok = KD.xlsxDownload(sheets, '경영보고서_' + U.month + '.xlsx'); } catch (e) { ok = false; }
    if (!ok) { KD.download('거래처정산_' + U.month + '.csv', KD.csvText(D.balanceRows(state())), 'text/csv;charset=utf-8'); KD.toast('CSV로 저장했습니다'); return; }
    KD.toast('엑셀 파일을 만들었습니다');
  }

  /* ══════════ 설정 ══════════ */
  function renderSettings() {
    var st = state(), s = st.settings || {};
    var key = String(s.geminiKey || '').trim();
    el('aiKeyLbl').textContent = key ? 'AI 켜짐' : '무료 모드';
    el('gemKey').value = '';
    el('gemKey').placeholder = key ? '저장됨 (' + KD.maskKey(key) + ') — 바꿀 때만 새로 넣으세요' : '자유 질문까지 답하게 하려면 키를 넣으세요';
    el('linkLbl').textContent = s.linkCapture === false ? '꺼짐' : '켜짐';
    el('swLink').classList.toggle('on', s.linkCapture !== false);
    el('impNote').textContent = U.cap.ok
      ? '읽은 문서 ' + U.cap.docs + '건 · 새로 잡은 청구 ' + U.cap.charges + '건 · 발주 ' + U.cap.orders + '건' + (U.cap.skipped ? ' · 건너뜀 ' + U.cap.skipped + '건' : '')
      : '같은 기기에 AI 발주 인식 자료가 없습니다. 두 앱을 같은 주소에서 열어 주세요.';
    var u = KD.user();
    el('whoName').textContent = u ? (u.name || u.id) : '포털 계정 없음';
    el('whoId').textContent = u ? u.id : '-';
    el('whoRole').textContent = u && String(u.role) === 'admin' ? '관리자' : '직원';
    el('setChN').textContent = (st.charges || []).length;
    el('setPyN').textContent = (st.payments || []).length;
    el('setPtN').textContent = (st.partners || []).length;
    el('lastSaved').textContent = st.updatedAt ? new Date(st.updatedAt).toLocaleString('ko-KR') : '-';
    el('apprLbl').textContent = (Number(st.approvals && st.approvals.pending) || 0) + '건';
    renderPartners();
    renderExpiry();
    renderSync();
  }
  function renderPartners() {
    var st = state();
    var q = (el('ptSearch').value || '').trim().toLowerCase();
    var L = D.ledger(st);
    var bal = {};
    L.partners.forEach(function (p) { bal[p.name] = p.balance; });
    var list = (st.partners || []).filter(function (p) { return !q || p.name.toLowerCase().indexOf(q) >= 0; });
    el('ptCount').textContent = (st.partners || []).length + '곳';
    el('ptList').innerHTML = list.slice(0, 200).map(function (p) {
      return '<div class="listrow"><span class="nm">' + KD.esc(p.name) + (p.phone ? ' <span class="tiny">' + KD.esc(p.phone) + '</span>' : '') + '</span>' +
        '<span class="pr">' + (bal[p.name] ? KD.won(bal[p.name]) : '0원') + '</span>' +
        '<button class="del" type="button" data-ptdel="' + KD.esc(p.id) + '" aria-label="거래처 지우기">✕</button></div>';
    }).join('') || '<div class="empty" style="padding:12px">거래처가 없습니다.</div>';
  }
  function renderExpiry() {
    var st = state(), today = KD.todayStr();
    var list = (st.expiry || []).slice().sort(function (a, b) { return (a.exp || '9999') < (b.exp || '9999') ? -1 : 1; });
    el('expList').innerHTML = list.map(function (x) {
      var d = x.exp ? KD.dayDiff(today, x.exp) : null;
      var cls = d == null ? '' : (d < 0 ? 'hot' : d <= 3 ? 'hot' : d <= 7 ? 'warm' : '');
      var lbl = d == null ? '-' : (d < 0 ? '지남 ' + (-d) + '일' : 'D-' + d);
      return '<div class="listrow"><span class="nm">' + KD.esc(x.name) + '</span><span class="tiny">' + KD.esc(x.exp || '') + '</span>' +
        '<span class="dday ' + cls + '">' + lbl + '</span>' +
        '<button class="del" type="button" data-expdel="' + KD.esc(x.id) + '" aria-label="지우기">✕</button></div>';
    }).join('') || '<div class="empty" style="padding:12px">등록된 원물이 없습니다.</div>';
  }
  function renderSync() {
    var inf = U.sync ? U.sync.info() : { url: '', key: '' };
    var on = !!(inf.url && inf.key);
    el('syncStateLbl').textContent = on ? '연결됨' : '꺼짐';
    var stt = U.sync ? U.sync.status() : { msg: '', at: 0 };
    el('syncStatus').innerHTML = on
      ? '연결됨 · rev ' + (inf.rev || 0) + (stt.at ? ' · ' + new Date(stt.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' ' + KD.esc(stt.msg || '') : '')
      : '연결되지 않았습니다 — 주소와 암호키를 넣고 연결을 누르세요';
    el('syncUrl').value = inf.url || '';
    el('syncKey').value = '';
    el('syncKey').placeholder = inf.key ? '저장됨 — 바꿀 때만 새로 넣으세요' : '나만 아는 암호키 (6자 이상)';
    var b = el('btnSync'); if (b) b.classList.toggle('on', on);
  }

  /* ══════════ ai-capture 불러오기 ══════════ */
  async function importCapture(silent) {
    var st = state();
    if (!st.settings || st.settings.linkCapture === false) { U.cap = { ok: false, docs: 0, charges: 0, orders: 0, skipped: 0 }; return U.cap; }
    var before = (st.charges || []).length + (st.orders || []).length;
    var r = await D.importCapture(st);
    U.cap = r;
    var after = (st.charges || []).length + (st.orders || []).length;
    if (after !== before) { save(); await U.store.saveNow(); }
    if (!silent) {
      KD.toast(r.ok ? ('AI 인식 문서 ' + r.docs + '건 확인 · 새로 ' + (r.charges + r.orders) + '건 잡음') : 'AI 발주 인식 자료가 없습니다', !r.ok);
      renderSummary(); if (U.view === 'rec') renderRec();
      if (U.view === 'set') renderSettings();
    }
    return r;
  }

  /* ══════════ 동기화 코드 ══════════ */
  function loadSyncCode() {
    return fetch('apps-script/exec-dashboard-sync.gs', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('코드 파일을 불러오지 못했습니다');
      return r.text();
    });
  }

  /* ══════════ 이벤트 ══════════ */
  function bind() {
    if (U.bound) return;
    U.bound = true;

    KD.$$('#tabs button').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    document.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-go]') : null;
      if (t && t.getAttribute('data-go')) { if (t.tagName !== 'BUTTON' || !t.closest('#tabs')) go(t.getAttribute('data-go')); }
    });

    /* 달 이동 */
    el('mPrev').addEventListener('click', function () { U.month = KD.addMonths(U.month, -1); renderSummary(); renderReport(); });
    el('mNext').addEventListener('click', function () { U.month = KD.addMonths(U.month, 1); renderSummary(); renderReport(); });
    el('mToday').addEventListener('click', function () { U.month = KD.thisMonth(); renderSummary(); renderReport(); });

    /* KPI 카드 */
    el('kpiGrid').addEventListener('click', function (e) {
      var c = e.target.closest ? e.target.closest('[data-kpi]') : null;
      if (!c) return;
      var k = c.getAttribute('data-kpi');
      if (k === 'approval') { location.href = '../worklog-app/'; return; }
      if (k === 'expiry') { go('set'); setTimeout(function () { el('expList').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 180); }
    });

    /* 미수금 */
    el('recSearch').addEventListener('input', KD.debounce(function () { U.search = el('recSearch').value; renderRec(); }, 180));
    ['fAll'].forEach(function (id) {
      if (!el(id)) return;
    });
    el('btnRecCsv').addEventListener('click', function () {
      KD.download('거래처정산_' + KD.stamp() + '.csv', KD.csvText(D.balanceRows(state())), 'text/csv;charset=utf-8');
      KD.toast('CSV 파일을 만들었습니다');
    });
    el('btnRecXlsx').addEventListener('click', function () {
      var ok = false;
      try { ok = KD.xlsxDownload([{ name: '거래처 정산', rows: D.balanceRows(state()) }, { name: '청구', rows: D.chargeRows(state()) }, { name: '입금', rows: D.payRows(state()) }], '거래처정산_' + KD.stamp() + '.xlsx'); } catch (e) { ok = false; }
      if (!ok) { KD.download('거래처정산_' + KD.stamp() + '.csv', KD.csvText(D.balanceRows(state())), 'text/csv;charset=utf-8'); KD.toast('CSV로 저장했습니다'); return; }
      KD.toast('엑셀 파일을 만들었습니다');
    });
    el('btnAddCharge').addEventListener('click', function () { chargeSheet(''); });
    el('btnAddPay').addEventListener('click', function () { paySheet('', null); });
    el('v-rec').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var nm = t.getAttribute('data-pay');
      if (nm) { paySheet(nm, null); return; }
      nm = t.getAttribute('data-detail');
      if (nm) { partnerSheet(nm); return; }
      nm = t.getAttribute('data-kakao');
      if (nm) {
        var L = D.ledger(state()), p = null;
        L.partners.forEach(function (x) { if (x.name === nm) p = x; });
        if (!p) return;
        KD.copyText(kakaoStatement(p)).then(function (ok) { KD.toast(ok ? '정산 안내문을 복사했습니다 · 카톡에 붙여넣으세요' : '복사하지 못했습니다', !ok); });
        return;
      }
      nm = t.getAttribute('data-addcharge');
      if (nm) { chargeSheet(nm); return; }
      var k = t.getAttribute('data-k');
      if (k) {
        U.filter = k;
        KD.$$('#v-rec .chip[data-k]').forEach(function (c) { c.classList.toggle('on', c === t); });
        renderRec();
      }
    });

    /* 비서 */
    el('chatForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = el('chatInput').value;
      el('chatInput').value = '';
      ask(v);
    });
    el('chatChips').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (b) ask(b.getAttribute('data-q'));
    });

    /* 보고서 */
    el('btnRepPrint').addEventListener('click', printReport);
    el('btnRepCsv').addEventListener('click', function () {
      KD.download('거래처정산_' + U.month + '.csv', KD.csvText(D.balanceRows(state())), 'text/csv;charset=utf-8');
      KD.toast('CSV 파일을 만들었습니다');
    });
    el('btnRepXlsx').addEventListener('click', exportReportXlsx);

    /* 설정 */
    el('btnSaveKey').addEventListener('click', function () {
      var v = String(el('gemKey').value || '').trim();
      if (!v) { KD.toast('키를 넣어 주세요', true); return; }
      if (!/^[A-Za-z0-9_.\-]{20,300}$/.test(v.replace(/\s/g, ''))) { KD.toast('키 모양이 아닙니다 (AQ.… 또는 AIza…)', true); return; }
      var st = state(); st.settings.geminiKey = v.replace(/\s/g, ''); save(); U.store.saveNow();
      renderSettings(); renderChat(); KD.toast('키를 저장했습니다');
    });
    el('btnClearKey').addEventListener('click', function () {
      var st = state(); st.settings.geminiKey = ''; save(); U.store.saveNow();
      renderSettings(); renderChat(); KD.toast('키를 지웠습니다 · 무료 규칙 모드');
    });
    el('btnTestKey').addEventListener('click', async function () {
      var st = state();
      var typed = String(el('gemKey').value || '').trim();
      if (typed) { st.settings.geminiKey = typed.replace(/\s/g, ''); save(); }
      if (!st.settings.geminiKey) { KD.toast('먼저 키를 넣어 주세요', true); return; }
      var b = el('btnTestKey'); b.disabled = true; b.textContent = '확인 중…';
      try {
        var r = await Q.answer(st, '이번 달 매출 알려줘');
        await U.store.saveNow();
        KD.toast('키를 저장했습니다 · 규칙 답변 정상');
        pushMsg('bot', escText(r.text), '연결 확인');
      } catch (e) { KD.toast(String((e && e.message) || e), true); }
      finally { b.disabled = false; b.textContent = '연결 확인'; }
    });
    el('swLink').addEventListener('click', async function () {
      var st = state();
      st.settings.linkCapture = st.settings.linkCapture === false;
      save(); await U.store.saveNow();
      renderSettings();
      if (st.settings.linkCapture) importCapture(false);
    });
    el('btnImport').addEventListener('click', function () { importCapture(false); });
    el('btnRefreshCap').addEventListener('click', function () { importCapture(false); });

    el('ptSearch').addEventListener('input', KD.debounce(renderPartners, 180));
    el('btnAddPartner').addEventListener('click', function () {
      var m = KD.sheet({
        title: '거래처 추가',
        body: '<label class="fld">이름</label><input class="inp" id="npName" placeholder="예: OO수산">' +
          '<label class="fld" style="margin-top:9px">전화번호</label><input class="inp" id="npPhone" placeholder="010-0000-0000" inputmode="tel">' +
          '<label class="fld" style="margin-top:9px">메모</label><input class="inp" id="npMemo" placeholder="예: 새벽 배송, 월말 정산">',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="npOk">추가</button>'
      });
      m.$('#npOk').onclick = function () {
        var nm = m.$('#npName').value.trim();
        if (!nm) { KD.toast('이름을 넣어 주세요', true); return; }
        var st = state();
        var p = D.ensurePartner(st, nm, m.$('#npPhone').value.trim());
        if (p && m.$('#npMemo').value.trim()) p.memo = m.$('#npMemo').value.trim();
        save(); m.close(); renderSettings(); renderRec();
      };
    });
    el('ptList').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var id = t.getAttribute('data-ptdel');
      if (!id) return;
      var st = state();
      st.tomb = st.tomb || {}; st.tomb[id] = Date.now();
      st.partners = (st.partners || []).filter(function (p) { return p.id !== id; });
      save(); renderSettings(); renderRec();
    });

    el('btnAddExp').addEventListener('click', function () {
      var m = KD.sheet({
        title: '소비기한 임박 원물 추가',
        body: '<label class="fld">품목</label><input class="inp" id="nxName" placeholder="예: 굴비">' +
          '<label class="fld" style="margin-top:9px">소비기한</label><input class="inp" id="nxExp" type="date">' +
          '<label class="fld" style="margin-top:9px">메모</label><input class="inp" id="nxMemo" placeholder="예: 냉동 2번">',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="nxOk">추가</button>'
      });
      m.$('#nxOk').onclick = function () {
        var nm = m.$('#nxName').value.trim();
        if (!nm) { KD.toast('품목을 넣어 주세요', true); return; }
        var st = state();
        st.expiry.push({ id: KD.uid('ex'), name: nm.slice(0, 40), exp: m.$('#nxExp').value || '', memo: m.$('#nxMemo').value.trim(), upd: Date.now() });
        save(); m.close(); renderExpiry(); renderSummary();
        KD.toast('추가했습니다');
      };
    });
    el('expList').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var id = t.getAttribute('data-expdel');
      if (!id) return;
      var st = state();
      st.tomb = st.tomb || {}; st.tomb[id] = Date.now();
      st.expiry = (st.expiry || []).filter(function (x) { return x.id !== id; });
      save(); renderExpiry(); renderSummary();
    });

    el('btnAppr').addEventListener('click', function () {
      var st = state();
      var m = KD.sheet({
        title: '업무일지 결재 대기 건수',
        body: '<label class="fld">대기 건수</label><input class="inp" id="apN" inputmode="numeric" value="' + (Number(st.approvals && st.approvals.pending) || 0) + '">' +
          '<div class="tiny" style="margin-top:8px">업무일지 앱 자료는 암호로 잠겨 있어 여기에 직접 적습니다. 결재가 끝나면 0으로 바꿔 주세요.</div>',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="apOk">저장</button>'
      });
      m.$('#apOk').onclick = function () {
        var st2 = state();
        st2.approvals = { pending: Math.max(0, KD.int(m.$('#apN').value)), updatedAt: Date.now() };
        save(); m.close(); renderSettings(); renderSummary();
        KD.toast('결재 대기 건수를 저장했습니다');
      };
    });

    el('btnSyncConnect').addEventListener('click', async function () {
      var url = el('syncUrl').value.trim();
      var key = el('syncKey').value.trim();
      var inf = U.sync.info();
      if (!key && inf.key) { KD.toast('새 암호키를 넣어 주세요(바꿀 때만)', true); return; }
      var b = el('btnSyncConnect'); b.disabled = true; b.textContent = '연결 중…';
      try {
        await U.sync.connect(url, key);
        await U.store.saveNow();
        renderSync(); KD.toast('구글 시트에 연결했습니다');
        U.sync.now().then(function () { renderSync(); renderSummary(); }).catch(function (e) { KD.toast(String(e.message || e), true); });
      } catch (e) { KD.toast(String((e && e.message) || e), true); }
      finally { b.disabled = false; b.textContent = '연결'; }
    });
    el('btnSyncNow').addEventListener('click', async function () {
      if (!U.sync.isOn()) { KD.toast('먼저 연결해 주세요', true); return; }
      var b = el('btnSyncNow'); b.disabled = true; b.textContent = '동기화 중…';
      try {
        await U.sync.now();
        renderSync(); renderSummary(); renderRec();
        KD.toast('동기화했습니다');
      } catch (e) { KD.toast(String((e && e.message) || e), true); }
      finally { b.disabled = false; b.textContent = '지금 동기화'; }
    });
    el('btnSyncOff').addEventListener('click', async function () {
      U.sync.disconnect(); await U.store.saveNow(); renderSync(); KD.toast('동기화를 해제했습니다');
    });
    el('btnSyncCode').addEventListener('click', function () {
      loadSyncCode().then(function (code) {
        return KD.copyText(code).then(function (ok) {
          KD.sheet({
            title: '구글 시트 동기화 코드',
            body: '<div style="font-size:12.5px;line-height:1.8">① 새 구글 시트 → <b>확장 프로그램 → Apps Script</b> 에 붙여넣습니다.<br>② <b>배포 → 새 배포 → 웹앱</b> (실행: 나, 액세스: 모든 사용자).<br>③ 나온 <b>/exec</b> 주소와 암호키로 연결합니다.</div>' +
              (ok ? '<p class="tiny" style="margin-top:8px">코드를 클립보드에 복사했습니다.</p>' : ''),
            foot: '<button class="btn primary" type="button" data-x="1">닫기</button>'
          });
        });
      }).catch(function (e) { KD.toast(String(e.message || e), true); });
    });
    el('btnSyncCodeDl').addEventListener('click', function () {
      loadSyncCode().then(function (code) {
        KD.download('exec-dashboard-sync.gs', code, 'text/plain;charset=utf-8');
        KD.toast('시트 코드 파일을 내려받았습니다');
      }).catch(function (e) { KD.toast(String(e.message || e), true); });
    });

    el('btnWipe').addEventListener('click', function () {
      var m = KD.sheet({
        title: '이 기기 장부를 모두 지울까요?',
        body: '<p style="font-size:13.5px;line-height:1.7">청구·입금·거래처·설정을 이 기기에서 지웁니다.<br><b>되돌릴 수 없습니다.</b> 시트에 올린 암호문은 그대로 남습니다.</p>',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn danger" type="button" id="wipeGo">모두 지우기</button>'
      });
      m.$('#wipeGo').onclick = async function () {
        m.close();
        U.store.reset();
        await U.store.saveNow();
        U.cap = { ok: false, docs: 0, charges: 0, orders: 0, skipped: 0 };
        renderAll(); go('summary');
        KD.toast('이 기기 장부를 지웠습니다');
      };
    });

    window.addEventListener('hashchange', function () {
      var v = (location.hash || '').replace('#', '');
      if (v && ['summary', 'rec', 'ai', 'rep', 'set'].indexOf(v) >= 0) go(v);
    });
  }

  function renderAll() {
    renderSummary();
    renderRec();
    renderChat();
    renderReport();
    renderSettings();
  }

  global.KDExecUI = {
    U: U, bind: bind, go: go, renderAll: renderAll, renderSummary: renderSummary, renderRec: renderRec,
    renderReport: renderReport, renderSettings: renderSettings, renderChat: renderChat,
    importCapture: importCapture, printReport: printReport, ask: ask, reportHtml: reportHtml,
    chargeSheet: chargeSheet, paySheet: paySheet, renderSync: renderSync
  };
})(window);
