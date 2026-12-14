/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 청구·수납·통계 (청구서·영수증·매출보고서 인쇄)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money, comma, num } = P;

  let billMonth = P.thisMonth();
  let billFilter = 'all';   // all | unpaid | paid

  function baseAmount(s) {
    return Math.max(0, P.studentFee(s) - num(s.sibling));
  }

  function statusOf(b, s) {
    if (b.status === '취소' || b.status === '환불') return b.status;
    return num(b.paid) >= num(b.amount) ? '완납' : (num(b.paid) > 0 ? '부분납' : '청구');
  }

  /* ─────────────────────── 청구·수납 화면 ─────────────────────── */
  P.views.billing = function () {
    const st = P.monthStats(billMonth);
    const list = P.billsInMonth(billMonth).filter(b => {
      if (billFilter === 'unpaid') return b.status !== '취소' && b.status !== '환불' && P.billLeft(b) > 0;
      if (billFilter === 'paid') return b.status !== '취소' && b.status !== '환불' && num(b.amount) > 0 && P.billLeft(b) <= 0;
      return true;
    }).sort((a, b) => {
      const la = P.billLeft(a) > 0 ? 0 : 1, lb = P.billLeft(b) > 0 ? 0 : 1;
      if (la !== lb) return la - lb;
      const sa = P.student(a.studentId), sb = P.student(b.studentId);
      return String(sa ? sa.name : '').localeCompare(String(sb ? sb.name : ''), 'ko');
    });

    let h = '';
    h += '<div class="page-head"><h2>청구·수납</h2><div class="sub">' + esc(P.monthLabel(billMonth)) + '</div></div>';

    h += '<div class="monthbar"><button type="button" data-act="billing.month" data-m="-1">‹</button>'
      + '<div class="label">' + esc(P.monthLabel(billMonth)) + '</div>'
      + '<button type="button" data-act="billing.month" data-m="1">›</button>'
      + '<div class="spacer"></div>'
      + (billMonth === P.thisMonth() ? '' : '<button class="today" type="button" data-act="billing.month" data-m="0">이번 달</button>')
      + '</div>';

    h += '<div class="sum-cards">'
      + '<div><div class="k">청구</div><div class="v">' + comma(st.billed) + '</div></div>'
      + '<div><div class="k">수납</div><div class="v ok">' + comma(st.paid) + '</div></div>'
      + '<div><div class="k">미납</div><div class="v no">' + comma(st.left) + '</div></div>'
      + '</div>';

    h += '<div class="card" style="padding:13px 15px"><div class="line-between"><span>수납률 <b>' + st.rate + '%</b> · ' + st.done + '/' + st.count + '건 완납</span>'
      + '<span>' + (st.left ? '미납 ' + (st.count - st.done) + '건' : '전부 수납') + '</span></div>'
      + '<div class="gauge" style="margin-top:8px"><i style="width:' + Math.min(100, st.rate) + '%"></i></div></div>';

    h += '<div class="row wrap" style="margin-bottom:10px">'
      + '<button class="btn primary sm" type="button" data-act="billing.generateAll">🧾 ' + esc(P.monthLabel(billMonth)) + ' 일괄 청구</button>'
      + '<button class="btn line sm" type="button" data-act="billing.new">＋ 개별 청구</button>'
      + '<div class="spacer"></div>'
      + '<button class="btn line sm" type="button" data-act="billing.printMenu">🖨 인쇄</button></div>';

    h += '<div class="chips">'
      + [['all', '전체'], ['unpaid', '미납'], ['paid', '완납']].map(([v, n]) =>
        '<button class="chip ' + (billFilter === v ? 'on' : '') + '" type="button" data-act="billing.filter" data-v="' + v + '">' + n + '</button>').join('')
      + '</div>';

    if (!list.length) {
      h += '<div class="card"><div class="empty"><span class="big">💳</span>'
        + (billFilter === 'unpaid' ? '이 달 미납이 없습니다 👍' : '이 달 청구서가 없습니다.<br><span class="tiny">일괄 청구를 누르면 반 수강료로 한 번에 만듭니다.</span>') + '</div>'
        + (billFilter === 'all' ? '<button class="btn primary block" type="button" data-act="billing.generateAll">일괄 청구 만들기</button>' : '')
        + '</div>';
    } else {
      h += '<div class="card">';
      list.forEach(b => {
        const s = P.student(b.studentId);
        const stat = statusOf(b, s);
        const left = P.billLeft(b);
        h += '<div class="bill-row">'
          + '<div class="body"><div class="n">' + esc(s ? s.name : '(퇴원생)') + ' <span class="b ' + (stat === '완납' ? 'ok' : stat === '부분납' ? 'late' : stat === '청구' ? 'no' : 'mute') + '" style="font-size:10px">' + esc(stat) + '</span></div>'
          + '<div class="m">' + money(b.amount) + (num(b.paid) ? ' · 납부 ' + money(b.paid) + (b.method ? ' (' + esc(b.method) + ')' : '') : '') + '</div></div>'
          + '<div class="am">' + (left > 0 ? comma(left) + '<small>남음</small>' : '<small style="color:var(--ok);font-size:11.5px">완납</small>') + '</div>'
          + '<button class="iconmini" type="button" data-act="billing.open" data-b="' + esc(b.id) + '" aria-label="청구 상세">›</button>'
          + '</div>';
      });
      h += '</div>';
    }

    /* 월별 추이 */
    h += '<div class="card"><div class="card-head"><h2>최근 6개월</h2><button class="more" type="button" data-act="billing.report">매출 보고서 ›</button></div>'
      + trendBars() + '</div>';

    return h;
  };

  function trendBars() {
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(P.addMonth(P.thisMonth(), -i));
    const vals = months.map(m => P.monthStats(m));
    const max = Math.max(1, ...vals.map(v => v.billed));
    let h = '<div class="bars">';
    months.forEach((m, i) => {
      const v = vals[i];
      const hBilled = Math.round(v.billed / max * 100);
      const hPaid = Math.round(v.paid / max * 100);
      h += '<div class="bar' + (m === P.thisMonth() ? ' cur' : '') + '" title="' + esc(P.monthLabel(m)) + ' 청구 ' + money(v.billed) + ' / 수납 ' + money(v.paid) + '">'
        + '<div class="track"><i style="height:' + hPaid + '%"></i><u style="height:' + Math.max(0, hBilled - hPaid) + '%"></u></div>'
        + '<span>' + Number(m.slice(5)) + '월</span></div>';
    });
    h += '</div><div class="legend-line"><span><b style="color:var(--brand)">■</b> 수납</span><span><b style="color:var(--brand-l2)">■</b> 미납</span></div>';
    return h;
  }

  P.acts['billing.month'] = (el) => {
    const d = Number(el.getAttribute('data-m'));
    billMonth = d === 0 ? P.thisMonth() : P.addMonth(billMonth, d);
    P.render();
  };
  P.acts['billing.filter'] = (el) => { billFilter = el.getAttribute('data-v'); P.render(); };
  P.acts['billing.unpaid'] = () => { billFilter = 'unpaid'; billMonth = P.thisMonth(); P.go('/billing'); P.render(); };

  /* ─────────────────────── 일괄 청구 ─────────────────────── */
  P.acts['billing.generateAll'] = () => {
    const m = billMonth;
    const targets = P.activeStudents().filter(s => baseAmount(s) > 0);
    if (!targets.length) {
      P.toast('수강료가 정해진 학생이 없습니다 — 반 수강료나 학생 수강료를 먼저 넣어 주세요', 'err');
      return;
    }
    const existing = P.billsInMonth(m);
    const todo = targets.filter(s => !existing.some(b => b.studentId === s.id));
    const total = todo.reduce((sum, s) => sum + baseAmount(s), 0);
    P.openModal({
      title: P.monthLabel(m) + ' 일괄 청구',
      body: '<p class="muted" style="font-size:13px;line-height:1.7">' + esc(P.monthLabel(m)) + ' 청구서를 <b>' + todo.length + '명</b> 분 만들까요?'
        + (existing.length ? '<br><span class="tiny">이미 청구서가 있는 ' + existing.length + '명은 건드리지 않습니다.</span>' : '')
        + '</p>'
        + '<div class="card" style="box-shadow:none;background:var(--surface2)"><div class="line-between"><span>청구 합계</span><b>' + money(total) + '</b></div>'
        + '<div class="line-between" style="margin-top:4px"><span>대상</span><b>' + todo.length + '명</b></div></div>'
        + '<div class="card" style="box-shadow:none;border:1px solid var(--line);padding:8px 10px;max-height:200px;overflow:auto">'
        + (todo.length ? todo.map(s => '<div class="list-line" style="padding:5px 0"><span class="vl">' + esc(s.name) + '</span><b style="font-size:12.5px">' + money(baseAmount(s)) + '</b></div>').join('')
          : '<div class="empty" style="padding:10px">새로 만들 청구서가 없습니다 (모두 이미 청구됨).</div>')
        + '</div>',
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: todo.length + '명 청구', cls: 'primary', run: () => {
            const now = Date.now();
            todo.forEach(s => {
              P.state.bills.push({
                id: P.uid('b'), studentId: s.id, month: m, amount: baseAmount(s), paid: 0,
                items: [{ name: '수강료', amount: P.studentFee(s) }].concat(num(s.sibling) ? [{ name: '형제할인', amount: -num(s.sibling) }] : []),
                discount: num(s.sibling), method: '', paidAt: '', status: '청구', memo: '', upd: now
              });
            });
            P.save(); P.closeModal(); P.render();
            P.toast(todo.length + '명 청구서를 만들었습니다', 'ok');
          }
        }
      ]
    });
  };

  /* 개별 청구 */
  P.acts['billing.new'] = (el) => {
    const preset = el && el.getAttribute('data-s');
    const can = P.activeStudents();
    if (!can.length) { P.toast('학생을 먼저 등록해 주세요', 'err'); return; }
    P.openModal({
      title: '개별 청구서',
      body: '<div class="form-grid">'
        + '<label class="field"><span>학생</span><select id="nb_stu">' + can.map(s => '<option value="' + esc(s.id) + '"' + (preset === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select></label>'
        + '<label class="field"><span>청구 월</span><input id="nb_month" type="month" value="' + esc(billMonth) + '"></label>'
        + '<label class="field"><span>청구 항목</span><input id="nb_item" value="수강료"></label>'
        + '<label class="field"><span>금액 (원)</span><input id="nb_amount" inputmode="numeric" placeholder="학생 수강료"></label>'
        + '<label class="field full"><span>메모</span><input id="nb_memo" placeholder="교재비 포함 등"></label>'
        + '</div><p class="tiny" style="margin-top:8px">금액을 비우면 학생 수강료(형제할인 반영)로 채웁니다.</p>',
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '청구서 만들기', cls: 'primary', run: () => {
            const sid = P.$('#nb_stu').value;
            const s = P.student(sid);
            const m = P.$('#nb_month').value || billMonth;
            if (P.billOf(sid, m)) { P.toast(s.name + ' 학생은 ' + P.monthLabel(m) + ' 청구서가 이미 있습니다', 'err'); return; }
            const amount = num(P.$('#nb_amount').value) || baseAmount(s);
            P.state.bills.push({
              id: P.uid('b'), studentId: sid, month: m, amount, paid: 0,
              items: [{ name: P.$('#nb_item').value.trim() || '수강료', amount }],
              discount: num(P.$('#nb_amount').value) ? 0 : num(s.sibling),
              method: '', paidAt: '', status: '청구', memo: P.$('#nb_memo').value.trim(), upd: Date.now()
            });
            P.save(); P.closeModal(); P.render(); P.toast('청구서를 만들었습니다', 'ok');
          }
        }
      ]
    });
  };

  /* 청구 상세 · 수납 */
  P.acts['billing.open'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    const s = P.student(b.studentId);
    const stat = statusOf(b);
    const left = P.billLeft(b);
    const body = '<div class="card" style="box-shadow:none;border:1px solid var(--line)">'
      + '<div class="row"><div><div style="font-size:16px;font-weight:800">' + esc(s ? s.name : '(퇴원생)') + '</div>'
      + '<div class="tiny">' + esc(P.monthLabel(b.month)) + ' · ' + esc(stat) + '</div></div>'
      + '<div class="spacer"></div><div style="text-align:right"><div style="font-size:17px;font-weight:800">' + money(b.amount) + '</div>'
      + '<div class="tiny">' + (left ? '남음 ' + money(left) : '완납') + '</div></div></div>'
      + (b.items && b.items.length ? '<div style="margin-top:8px">' + b.items.map(it => '<div class="line-between" style="font-size:12.5px"><span>' + esc(it.name || '항목') + '</span><span>' + money(it.amount) + '</span></div>').join('') + '</div>' : '')
      + '</div>'
      + '<div class="form-grid" style="margin-top:10px">'
      + '<label class="field"><span>납부 금액 (원)</span><input id="pay_amount" inputmode="numeric" value="' + (left || num(b.amount)) + '"></label>'
      + '<label class="field"><span>납부 방법</span><select id="pay_method"><option>계좌이체</option><option>단말기(카드)</option><option>카드</option><option>현금</option><option>온라인</option><option>기타</option></select></label>'
      + '<label class="field"><span>납부일</span><input id="pay_date" type="date" value="' + P.today() + '"></label>'
      + '<label class="field"><span>메모</span><input id="pay_memo" value="' + esc(b.memo || '') + '" placeholder="분납·교재비 등"></label>'
      + '</div>'
      + '<div class="row wrap" style="margin-top:10px">'
      + '<button class="btn sm primary" type="button" data-act="billing.pay" data-b="' + esc(b.id) + '">💰 수납 처리</button>'
      + '<button class="btn sm line" type="button" data-act="billing.printBill" data-b="' + esc(b.id) + '">🖨 청구서</button>'
      + '<button class="btn sm line" type="button" data-act="billing.printReceipt" data-b="' + esc(b.id) + '">🧾 영수증</button>'
      + '</div>'
      + '<div class="row wrap" style="margin-top:8px">'
      + '<button class="btn xs ghost" type="button" data-act="billing.reset" data-b="' + esc(b.id) + '">수납 취소</button>'
      + '<button class="btn xs ghost" type="button" data-act="billing.refund" data-b="' + esc(b.id) + '">환불 처리</button>'
      + '<button class="btn xs ghost" type="button" data-act="billing.cancelBill" data-b="' + esc(b.id) + '">청구 취소</button>'
      + '<div class="spacer"></div><button class="btn xs danger" type="button" data-act="billing.remove" data-b="' + esc(b.id) + '">청구 삭제</button></div>';

    P.openModal({ title: '청구 상세', body, actions: [{ label: '닫기', cls: 'ghost' }] });
  };

  P.acts['billing.pay'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    const amount = num(P.$('#pay_amount').value);
    if (amount <= 0) { P.toast('납부 금액을 넣어 주세요', 'err'); return; }
    b.paid = num(b.paid) + amount;
    b.method = P.$('#pay_method').value;
    b.paidAt = P.$('#pay_date').value || P.today();
    b.memo = P.$('#pay_memo').value.trim();
    b.status = num(b.paid) >= num(b.amount) ? '완납' : '부분납';
    b.upd = Date.now();
    P.save(); P.closeModal(); P.render();
    P.toast(money(amount) + ' 수납했습니다', 'ok');
    const sname = (P.student(b.studentId) || {}).name || '';
    P.openModal({
      title: '수납 완료',
      body: '<div class="done-card ok" style="box-shadow:none"><div class="nm">' + esc(sname) + '</div>'
        + '<div class="timebig" style="font-size:20px">' + money(amount) + '</div>'
        + '<div class="meta">' + esc(P.monthLabel(b.month)) + ' · ' + esc(b.method) + ' · ' + (P.billLeft(b) ? '남음 ' + money(P.billLeft(b)) : '완납') + '</div></div>',
      actions: [
        { label: '닫기', cls: 'ghost' },
        { label: '🧾 영수증 인쇄', cls: 'line', run: () => { P.closeModal(); printReceipt(b); } }
      ]
    });
  };

  P.acts['billing.reset'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.confirmBox('이 청구서의 수납 기록을 지울까요? (청구는 남습니다)', '수납 취소', () => {
      b.paid = 0; b.method = ''; b.paidAt = ''; b.status = '청구'; b.upd = Date.now();
      P.save(); P.closeModal(); P.render(); P.toast('수납을 취소했습니다');
    }, true);
  };

  P.acts['billing.refund'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.confirmBox('환불 처리하면 청구가 <b>환불</b>로 바뀌고 수납 합계에서 빠집니다.<br>납부한 ' + money(b.paid || 0) + '은 환불된 것으로 기록합니다.', '환불 처리', () => {
      b.status = '환불'; b.paid = 0; b.refundedAt = P.today(); b.upd = Date.now();
      P.save(); P.closeModal(); P.render(); P.toast('환불로 기록했습니다');
    }, true);
  };

  P.acts['billing.cancelBill'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.confirmBox('이 청구를 <b>취소</b>할까요?<br>기록은 남고 청구·수납 합계에서 빠집니다.', '청구 취소', () => {
      b.status = '취소'; b.paid = 0; b.canceledAt = P.today(); b.upd = Date.now();
      P.save(); P.closeModal(); P.render(); P.toast('청구를 취소했습니다');
    }, true);
  };

  P.acts['billing.remove'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.confirmBox('이 청구서를 지울까요? 되돌릴 수 없습니다.', '삭제', () => {
      P.state.bills = P.state.bills.filter(x => x !== b);
      P.state.trash.bill[b.id] = Date.now();
      P.save(); P.closeModal(); P.render(); P.toast('청구서를 지웠습니다');
    }, true);
  };

  /* ─────────────────────── 인쇄 ─────────────────────── */
  P.acts['billing.printMenu'] = () => {
    P.openModal({
      title: '인쇄',
      body: '<button class="person" type="button" data-act="billing.printAll"><div class="ava g2">🧾</div>'
        + '<div class="body"><div class="n">' + esc(P.monthLabel(billMonth)) + ' 청구서 모아 인쇄</div><div class="m">청구서가 있는 학생 전부</div></div></button>'
        + '<button class="person" type="button" data-act="billing.report"><div class="ava g3">📊</div>'
        + '<div class="body"><div class="n">매출 보고서</div><div class="m">청구·수납·미납 요약 (전자결재란 포함)</div></div></button>'
        + '<button class="person" type="button" data-act="billing.printUnpaid"><div class="ava">📋</div>'
        + '<div class="body"><div class="n">미납자 명단</div><div class="m">독촉·안내용</div></div></button>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
  };

  function billSheetOf(b, copyLabel) {
    const s = P.student(b.studentId);
    const a = P.state.academy;
    const items = (b.items && b.items.length ? b.items : [{ name: '수강료', amount: b.amount }]);
    const rows = items.map(it => '<tr><td class="left">' + esc(it.name || '항목') + '</td><td class="right">' + comma(it.amount) + '</td></tr>').join('');
    return P.sheet(P.printHead('수강료 청구서', P.monthLabel(b.month) + ' · ' + esc(s ? s.name : ''),
      esc(a.name || '') + '<br>' + esc(a.phone || ''))
      + '<div class="p-sec"><div class="p-kv">'
      + '<span class="k">학생</span><span class="v">' + esc(s ? s.name : '') + ' (' + esc(s ? [s.school, s.grade].filter(Boolean).join(' ') : '') + ')</span>'
      + '<span class="k">수강반</span><span class="v">' + esc(s ? P.studentClassNames(s).join(', ') : '') + '</span>'
      + '<span class="k">학부모</span><span class="v">' + esc(s ? (s.parent || '') + ' ' + P.phoneDash(s.parentPhone || '') : '') + '</span>'
      + '<span class="k">청구월</span><span class="v">' + esc(P.monthLabel(b.month)) + '</span>'
      + '</div></div>'
      + '<div class="p-sec"><h4>청구 내역</h4><table class="p-table"><thead><tr><th class="left">항목</th><th class="right">금액 (원)</th></tr></thead><tbody>'
      + rows + '<tr class="total"><td class="left">합계</td><td class="right">' + comma(b.amount) + '</td></tr></tbody></table></div>'
      + (a.account ? '<div class="p-note">입금 계좌: ' + esc(a.account) + '</div>' : '')
      + '<div class="p-note">납부 기한: ' + esc(P.monthLabel(b.month)) + ' 10일까지 · 문의 ' + esc(a.phone || '') + '</div>'
      + signBoxesIfNeeded() + P.printFoot(copyLabel || ''));
  }

  function signBoxesIfNeeded() { return P.state.settings.sign ? P.signBoxes('결재') : ''; }

  P.acts['billing.printBill'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.closeModal();
    P.printDoc(billSheetOf(b, '청구서'));
  };
  P.acts['billing.printAll'] = () => {
    const list = P.billsInMonth(billMonth).filter(b => b.status !== '취소');
    if (!list.length) { P.toast('이 달 청구서가 없습니다', 'err'); return; }
    P.closeModal();
    P.printDoc(list.map(b => billSheetOf(b, '청구서')).join(''));
  };

  function receiptSheet(b) {
    const s = P.student(b.studentId);
    const a = P.state.academy;
    return P.sheet(P.printHead('수납 영수증', P.monthLabel(b.month) + ' · ' + esc(s ? s.name : ''), esc(a.name || '') + '<br>' + esc(a.phone || ''))
      + '<div class="p-sec"><div class="p-kv">'
      + '<span class="k">학생</span><span class="v">' + esc(s ? s.name : '') + '</span>'
      + '<span class="k">청구액</span><span class="v">' + money(b.amount) + '</span>'
      + '<span class="k">납부액</span><span class="v">' + money(b.paid) + '</span>'
      + '<span class="k">납부일</span><span class="v">' + esc(b.paidAt || '') + '</span>'
      + '<span class="k">방법</span><span class="v">' + esc(b.method || '') + '</span>'
      + '<span class="k">남은 금액</span><span class="v">' + (P.billLeft(b) ? money(P.billLeft(b)) : '없음') + '</span>'
      + '</div></div>'
      + '<div class="p-note">위 금액을 정히 수납하였습니다.</div>'
      + '<div class="p-sign" style="margin-top:10mm"><div class="box" style="width:60mm;height:24mm"><span class="lb">영수자</span><span class="sg">' + esc(a.name || '') + ' (인)</span></div></div>'
      + P.printFoot(P.dateLabel(P.today())));
  }
  function printReceipt(b) { P.printDoc(receiptSheet(b)); }
  P.acts['billing.printReceipt'] = (el) => {
    const b = P.state.bills.find(x => x.id === el.getAttribute('data-b'));
    if (!b) return;
    P.closeModal();
    printReceipt(b);
  };

  P.acts['billing.printUnpaid'] = () => {
    const list = P.billsInMonth(billMonth).filter(b => b.status !== '취소' && b.status !== '환불' && P.billLeft(b) > 0);
    const rows = list.length ? list.map((b, i) => {
      const s = P.student(b.studentId);
      return '<tr><td>' + (i + 1) + '</td><td class="left">' + esc(s ? s.name : '') + '</td><td class="left">' + esc(s ? (s.parent || '') + ' ' + P.phoneDash(s.parentPhone || '') : '') + '</td>'
        + '<td class="right">' + comma(b.amount) + '</td><td class="right">' + comma(b.paid || 0) + '</td><td class="right">' + comma(P.billLeft(b)) + '</td></tr>';
    }).join('') : '<tr><td colspan="6">미납 없음</td></tr>';
    P.closeModal();
    P.printDoc(P.sheet(P.printHead(P.monthLabel(billMonth) + ' 미납자 명단', '총 ' + list.length + '명')
      + '<table class="p-table"><thead><tr><th>#</th><th class="left">학생</th><th class="left">학부모 연락처</th><th class="right">청구</th><th class="right">납부</th><th class="right">미납</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<div class="p-note">※ 위 금액은 ' + P.dateLabel(P.today()) + ' 기준입니다.</div>'
      + P.printFoot(P.dateLabel(P.today()))));
  };

  /* 매출 보고서 */
  P.acts['billing.report'] = () => {
    const m = billMonth;
    const st = P.monthStats(m);
    const list = P.billsInMonth(m).filter(b => b.status !== '취소' && b.status !== '환불');
    const refunds = P.billsInMonth(m).filter(b => b.status === '환불');
    const rows = list.map((b, i) => {
      const s = P.student(b.studentId);
      return '<tr><td>' + (i + 1) + '</td><td class="left">' + esc(s ? s.name : '') + '</td><td class="left">' + esc(s ? P.studentClassNames(s).join(', ') : '') + '</td>'
        + '<td class="right">' + comma(b.amount) + '</td><td class="right">' + comma(b.paid || 0) + '</td><td>' + esc(statusOf(b)) + '</td><td class="right">' + comma(P.billLeft(b)) + '</td></tr>';
    }).join('') || '<tr><td colspan="7">청구 없음</td></tr>';
    const html = P.sheet(P.printHead(P.monthLabel(m) + ' 매출 보고서', '작성 ' + P.dateLabel(P.today()))
      + '<div class="p-sec"><table class="p-table"><thead><tr><th>구분</th><th>금액 (원)</th></tr></thead><tbody>'
      + '<tr><td>청구 총액 (' + st.count + '건)</td><td class="right">' + comma(st.billed) + '</td></tr>'
      + '<tr><td>실수납</td><td class="right">' + comma(st.paid) + '</td></tr>'
      + '<tr><td>미납</td><td class="right">' + comma(st.left) + '</td></tr>'
      + '<tr><td>수납률</td><td class="right">' + st.rate + '%</td></tr>'
      + (refunds.length ? '<tr><td>환불 (' + refunds.length + '건)</td><td class="right">' + comma(refunds.reduce((a, b) => a + num(b.amount), 0)) + '</td></tr>' : '')
      + '</tbody></table></div>'
      + '<div class="p-sec"><h4>학생별 내역</h4><table class="p-table"><thead><tr><th>#</th><th class="left">학생</th><th class="left">반</th><th class="right">청구</th><th class="right">납부</th><th>상태</th><th class="right">미납</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + signBoxesIfNeeded() + P.printFoot(''));
    P.printDoc(html);
  };

  /* 학생 카드에서 부르는 개별 청구 */
  P.acts['student.bill'] = (el) => {
    const sid = el.getAttribute('data-s');
    P.acts['billing.new'](el);
  };
})();
