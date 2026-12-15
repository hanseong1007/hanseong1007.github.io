/* ============================================================
   병원 통합그룹웨어 — office.js
   🏢 총무 — 고정자산(감가상각) · 경비정산(영수증·전결) · 차량·배차 · 구매·재고 · 병상
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.office || 'asset'; }

  /* ---------------- 고정자산 ---------------- */
  function assetForm(a) {
    var s = st();
    HH.form({
      title: a ? '자산 수정' : '고정자산 등록',
      fields: [
        { k: 'name', label: '자산 이름', required: true, value: a ? a.name : '', ph: '예) 전동식 병상(10개)' },
        { k: 'cat', label: '분류', type: 'select', value: a ? a.cat : '의료장비', options: ['의료장비', '병동비품', '사무기기', '차량', '비품', '건물'] },
        { k: 'dept', label: '관리 부서', type: 'select', value: a ? a.dept : me().dept, options: D.depts(s) },
        { k: 'acquireDate', label: '취득일', type: 'date', value: a ? a.acquireDate : U.todayStr(), required: true, half: true },
        { k: 'cost', label: '취득가(원)', type: 'number', value: a ? a.cost : '', required: true, half: true },
        { k: 'life', label: '내용연수(년)', type: 'number', value: a ? a.life : 5, required: true, half: true },
        { k: 'salvage', label: '잔존가(원)', type: 'number', value: a ? a.salvage : 0, half: true },
        { k: 'note', label: '위치·비고', value: a ? a.note : '' }
      ],
      submitLabel: a ? '수정 저장' : '등록',
      onSubmit: async function (v) {
        if (a) {
          Object.assign(a, v, { updatedAt: Date.now() });
        } else {
          st().assets.push(Object.assign({ id: U.uid('as'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        }
        HH.Store.touch();
        await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  function assetPaste() {
    HH.modal({
      title: '엑셀에서 붙여넣기',
      wide: true,
      html: '<p class="intro">엑셀에서 <b>이름 · 분류 · 부서 · 취득일 · 취득가 · 내용연수 · 잔존가</b> 순서로 복사해 붙여넣으세요. 머리글 줄은 있어도 됩니다.</p>' +
        '<div class="fld"><textarea id="pasteBox" rows="7" placeholder="전동침대\t병동비품\t간호부\t2023-01-10\t2500000\t7\t100000"></textarea></div>' +
        '<div class="form-err" id="pasteErr"></div>',
      buttons: [
        { label: '취소', kind: 'ghost' },
        { label: '넣기', kind: 'primary', onClick: async function (wrap) {
          var txt = ($('#pasteBox', wrap) || {}).value || '';
          var rows = HH.parseTSV(txt);
          if (!rows.length) { $('#pasteErr', wrap).textContent = '붙여넣은 내용이 없습니다.'; return false; }
          var n = 0;
          rows.forEach(function (r) {
            if (!r[0] || /이름|자산명/.test(r[0])) return;
            var date = String(r[3] || '').replace(/[.\/]/g, '-').replace(/^(\d{4})-?(\d{1,2})-?(\d{1,2})$/, function (m, y, mo, d) { return y + '-' + U.pad(mo) + '-' + U.pad(d); });
            if (!U.parseYmd(date)) date = U.todayStr();
            st().assets.push({
              id: U.uid('as'), name: r[0], cat: r[1] || '비품', dept: r[2] || '원무팀',
              acquireDate: date, cost: U.int(r[4]), life: U.int(r[5]) || 5, salvage: U.int(r[6]) || 0,
              note: '', createdAt: Date.now(), updatedAt: Date.now()
            });
            n++;
          });
          await HH.Store.saveNow();
          HH.toast(n + '건을 넣었습니다', 'ok');
          UI.rerender();
        } }
      ]
    });
  }

  /* ---------------- 경비 ---------------- */
  function expenseForm() {
    var s = st(), u = me();
    HH.form({
      title: '경비 정산',
      intro: '영수증 사진을 붙이면 결재할 때 함께 보입니다. ' + U.won(s.settings.expenseThreshold) + ' 이상은 원장 결재가 더해집니다.',
      fields: [
        { k: 'date', label: '쓴 날', type: 'date', value: U.todayStr(), required: true, half: true },
        { k: 'cat', label: '항목', type: 'select', options: ['소모품', '식자재', '수선비', '교통비', '교육비', '의료소모품', '기타'], half: true },
        { k: 'item', label: '내용', required: true, ph: '예) 거즈·소독약' },
        { k: 'amount', label: '금액(원)', type: 'number', required: true, min: 0, half: true },
        { k: 'dept', label: '부서', type: 'select', value: u.dept, options: D.depts(s), half: true },
        { k: 'memo', label: '메모(선택)', type: 'textarea', rows: 2 },
        { k: 'receipt', label: '영수증 사진(선택)', type: 'file', accept: 'image/*' }
      ],
      submitLabel: '결재 올리기',
      onSubmit: async function (v) {
        var receipt = '';
        if (v.receipt) {
          try { receipt = await HH.readImage(v.receipt, 900); }
          catch (e) { return '영수증 사진을 읽지 못했습니다.'; }
        }
        var ex = {
          id: U.uid('ex'), userId: u.id, date: v.date, item: v.item, cat: v.cat, amount: U.int(v.amount),
          dept: v.dept, memo: v.memo, receipt: receipt, status: '진행', createdAt: Date.now(), updatedAt: Date.now()
        };
        st().expenses.push(ex);
        var ap = await HH.Appr.create({
          kind: 'expense', title: '경비 ' + v.item + ' ' + U.won(ex.amount),
          body: v.date + ' · ' + v.cat + (v.memo ? '\n' + v.memo : ''), amount: ex.amount, expenseId: ex.id
        });
        ex.approvalId = ap.id;
        if (ap.status === '승인') ex.status = '승인';
        await HH.Store.saveNow();
        HH.toast(ap.status === '승인' ? '경비가 바로 승인되었습니다' : '경비 결재를 올렸습니다', 'ok');
        UI.rerender();
      }
    });
  }

  function expenseDetail(ex) {
    var s = st();
    var html = '<div class="list"><div class="row"><div class="grow"><div class="s">내용</div><div class="t">' + esc(ex.item) + '</div></div>' +
      '<div class="aside"><span class="chip ' + (ex.status === '승인' ? 'ok' : ex.status === '반려' ? 'bad' : 'warn') + '">' + esc(ex.status) + '</span></div></div>' +
      '<div class="row"><div class="grow"><div class="s">금액</div><div class="t money">' + U.won(ex.amount) + '</div></div>' +
      '<div class="aside small muted">' + esc(ex.date) + '</div></div>' +
      '<div class="row"><div class="grow"><div class="s">신청</div><div class="t">' + esc(D.userName(s, ex.userId)) + ' · ' + esc(ex.dept) + '</div></div></div>' +
      (ex.memo ? '<div class="row" style="display:block"><div class="s">메모</div><div>' + esc(ex.memo) + '</div></div>' : '') + '</div>' +
      (ex.receipt ? '<div style="margin-top:10px"><img src="' + ex.receipt + '" alt="영수증" style="width:100%;border-radius:10px;border:1px solid var(--line)"></div>' : '<p class="small muted">영수증 사진이 없습니다.</p>');
    var ap = ex.approvalId ? s.approvals.filter(function (a) { return a.id === ex.approvalId; })[0] : null;
    HH.modal({
      title: '경비 상세', wide: true, html: html,
      buttons: ap ? [
        { label: '결재 문서 보기', kind: 'ghost', keep: true, onClick: function (w, close) { close(); HH.Appr.detail(ap); } },
        { label: '닫기', kind: 'primary' }
      ] : [{ label: '닫기', kind: 'primary' }]
    });
  }

  /* ---------------- 차량 ---------------- */
  function vehicleForm(v) {
    var s = st();
    HH.form({
      title: v ? '차량 수정' : '차량 등록',
      fields: [
        { k: 'name', label: '차량 이름', required: true, value: v ? v.name : '', ph: '예) 스타렉스' },
        { k: 'plate', label: '번호판', required: true, value: v ? v.plate : '', ph: '82머 1234', half: true },
        { k: 'kind', label: '용도', type: 'select', value: v ? v.kind : '업무용', options: ['업무용', '구급·이송', '방문', '기타'], half: true },
        { k: 'insExp', label: '보험 만기', type: 'date', value: v ? v.insExp : '', half: true },
        { k: 'inspectExp', label: '정기검사 만기', type: 'date', value: v ? v.inspectExp : '', half: true },
        { k: 'taxExp', label: '자동차세 납부', type: 'date', value: v ? v.taxExp : '', half: true },
        { k: 'note', label: '비고', value: v ? v.note : '' }
      ],
      submitLabel: '저장',
      onSubmit: async function (val) {
        if (v) Object.assign(v, val, { updatedAt: Date.now() });
        else st().vehicles.push(Object.assign({ id: U.uid('v'), createdAt: Date.now(), updatedAt: Date.now() }, val));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  function tripForm(dateDefault, vehicleDefault) {
    var s = st();
    if (!s.vehicles.length) { HH.toast('먼저 차량을 등록해 주세요', 'bad'); return; }
    HH.form({
      title: '배차 신청 / 운행일지',
      fields: [
        { k: 'vehicleId', label: '차량', type: 'select', value: vehicleDefault || s.vehicles[0].id, options: s.vehicles.map(function (v) { return { value: v.id, label: v.name + ' (' + v.plate + ')' }; }) },
        { k: 'date', label: '날짜', type: 'date', value: dateDefault || U.todayStr(), required: true },
        { k: 'start', label: '출발 시각', type: 'time', value: '09:00', required: true, half: true },
        { k: 'end', label: '돌아온 시각', type: 'time', value: '12:00', required: true, half: true },
        { k: 'purpose', label: '용도', required: true, ph: '예) 환자 이송' },
        { k: 'from', label: '출발지', value: s.org.name, half: true },
        { k: 'to', label: '도착지', ph: '예) 순천성가롤로병원', half: true },
        { k: 'km', label: '운행(km)', type: 'number', value: 0, half: true },
        { k: 'cost', label: '주유·통행료(원)', type: 'number', value: 0, half: true }
      ],
      submitLabel: '신청',
      onSubmit: async function (v) {
        var a = U.timeToMin(v.start), b = U.timeToMin(v.end);
        if (a == null || b == null || b <= a) return '돌아온 시각이 출발 시각보다 늦어야 합니다.';
        var clash = st().trips.filter(function (t) {
          return t.vehicleId === v.vehicleId && t.date === v.date;
        }).some(function (t) {
          var x = U.timeToMin(t.start || '00:00'), y = U.timeToMin(t.end || '23:59');
          return a < y && x < b;
        });
        if (clash) return '같은 시간에 이미 배차가 있습니다. 다른 차량이나 시간을 골라 주세요.';
        st().trips.push(Object.assign({ id: U.uid('t'), userId: me().id, createdAt: Date.now(), updatedAt: Date.now() }, v, { km: U.int(v.km), cost: U.int(v.cost) }));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('배차를 신청했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  /* ---------------- 재고 ---------------- */
  function itemForm(it) {
    var s = st();
    HH.form({
      title: it ? '품목 수정' : '품목 등록',
      fields: [
        { k: 'name', label: '품목 이름', required: true, value: it ? it.name : '' },
        { k: 'cat', label: '분류', type: 'select', value: it ? it.cat : '소모품', options: ['소모품', '소독', '의료소모품', '식자재', '사무용품'], half: true },
        { k: 'unit', label: '단위', value: it ? it.unit : '개', half: true },
        { k: 'qty', label: '지금 수량', type: 'number', value: it ? it.qty : 0, half: true },
        { k: 'minQty', label: '경고 수량', type: 'number', value: it ? it.minQty : 0, half: true },
        { k: 'price', label: '단가(원)', type: 'number', value: it ? it.price : 0, half: true },
        { k: 'place', label: '보관 장소', value: it ? it.place : '물품창고', half: true }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (it) Object.assign(it, v, { updatedAt: Date.now() });
        else st().inventory.push(Object.assign({ id: U.uid('i'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  function moveForm(it, type) {
    HH.form({
      title: it.name + ' ' + (type === 'in' ? '입고' : '출고'),
      intro: '지금 수량 <b>' + it.qty + it.unit + '</b>',
      fields: [
        { k: 'qty', label: '수량', type: 'number', required: true, min: 1, value: 1, half: true },
        { k: 'date', label: '날짜', type: 'date', value: U.todayStr(), required: true, half: true },
        { k: 'note', label: '메모', ph: '예) 병동 지급 / 거래처 입고' }
      ],
      submitLabel: '기록',
      onSubmit: async function (v) {
        var q = U.int(v.qty);
        if (q <= 0) return '수량을 1 이상으로 넣어 주세요.';
        if (type === 'out' && q > it.qty) return '지금 수량(' + it.qty + ')보다 많이 출고할 수 없습니다.';
        it.qty = it.qty + (type === 'in' ? q : -q);
        it.updatedAt = Date.now();
        st().moves.push({
          id: U.uid('mv'), itemId: it.id, type: type === 'in' ? '입고' : '출고', qty: q,
          date: v.date, userId: me().id, note: v.note, createdAt: Date.now(), updatedAt: Date.now()
        });
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast(type === 'in' ? '입고했습니다' : '출고했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  /* ---------------- 병상 ---------------- */
  function bedForm(b) {
    HH.form({
      title: b ? '병상 수정' : '병상 추가',
      intro: '환자 이름은 넣지 마세요. <b>이니셜</b>(예: 김O수)만 적습니다.',
      fields: [
        { k: 'no', label: '병상 번호', required: true, value: b ? b.no : '', ph: '301', half: true },
        { k: 'room', label: '병실', value: b ? b.room : '3인실', half: true },
        { k: 'state', label: '상태', type: 'select', value: b ? b.state : '빈 병상', options: ['입원', '빈 병상', '격리', '퇴원준비', '사용중지'] },
        { k: 'initials', label: '환자 이니셜(선택)', value: b ? b.initials : '', ph: '김O수' },
        { k: 'note', label: '비고', value: b ? b.note : '' }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (b) Object.assign(b, v, { updatedAt: Date.now() });
        else st().beds.push(Object.assign({ id: U.uid('b'), createdAt: Date.now(), updatedAt: Date.now() }, v));
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok'); UI.rerender();
      }
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.office = {};
  V.render = function () {
    var s = st(), u = me();
    var tabs = [['asset', '고정자산'], ['expense', '경비'], ['vehicle', '차량·배차'], ['stock', '재고'], ['bed', '병상']];
    var h = '<div class="page-head"><div><h2>🏢 총무</h2><div class="sub">자산·경비·차량·재고·병상을 한 곳에서</div></div></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    if (sub() === 'asset') return h + viewAsset();
    if (sub() === 'expense') return h + viewExpense();
    if (sub() === 'vehicle') return h + viewVehicle();
    if (sub() === 'bed') return h + viewBed();
    return h + viewStock();
  };

  function viewAsset() {
    var s = st(), u = me();
    var rows = s.assets.filter(function (a) { return D.inScope(u, a.dept); }).map(function (a) {
      var dp = D.depreciation(a);
      return Object.assign({}, a, { annual: dp.annual, acc: dp.acc, book: dp.book, months: dp.months });
    });
    var totalCost = U.sum(rows, function (r) { return r.cost; });
    var totalBook = U.sum(rows, function (r) { return r.book; });
    var h = '<div class="grid three"><div class="tile"><span class="t-l">자산 수</span><span class="t-n">' + rows.length + '</span></div>' +
      '<div class="tile"><span class="t-l">취득가 합계</span><span class="t-n" style="font-size:16px">' + U.won(totalCost) + '</span></div>' +
      '<div class="tile"><span class="t-l">장부가 합계</span><span class="t-n" style="font-size:16px;color:var(--brand)">' + U.won(totalBook) + '</span></div></div>';
    h += '<div class="card"><div class="card-h"><h3>고정자산 대장</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm ghost" id="assetPaste">엑셀 붙여넣기</button><button class="btn sm primary" id="assetAdd">+ 등록</button>' : '') +
      '<button class="btn sm ghost" id="assetCsv">CSV</button></div>';
    h += HH.table({
      cols: [
        { k: 'name', label: '자산', fmt: function (r) { return '<div class="strong">' + esc(r.name) + '</div><div class="tiny muted">' + esc(r.cat) + ' · ' + esc(r.dept) + '</div>'; }, raw: true },
        { k: 'acquireDate', label: '취득', fmt: function (r) { return '<span class="tiny">' + esc(r.acquireDate) + '</span>'; }, raw: true },
        { k: 'cost', label: '취득가', cls: 'num', fmt: function (r) { return U.fmt(r.cost); } },
        { k: 'life', label: '연수', cls: 'num' },
        { k: 'annual', label: '연 감가', cls: 'num', fmt: function (r) { return U.fmt(r.annual); } },
        { k: 'book', label: '장부가', cls: 'num', fmt: function (r) { return '<b>' + U.fmt(r.book) + '</b>'; }, raw: true }
      ],
      rows: rows, onRow: D.isManager(u) ? assetForm : null, key: 'assets', search: true, searchPlace: '자산·분류·부서 검색',
      empty: '등록된 고정자산이 없습니다', emptyIcon: '🏷️', emptyHint: D.isManager(u) ? '+ 등록 또는 엑셀 붙여넣기로 시작하세요.' : ''
    });
    h += '<p class="tiny muted" style="margin:8px 0 0">정액법으로 계산합니다: (취득가 − 잔존가) ÷ 내용연수. 오늘 기준 장부가입니다.</p></div>';
    return h;
  }

  function viewExpense() {
    var s = st(), u = me();
    var rows = s.expenses.filter(function (e) { return e.userId === u.id || D.inScope(u, e.dept); })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var myM = U.monthOf(U.todayStr());
    var monthSum = U.sum(rows.filter(function (r) { return U.monthOf(r.date) === myM && r.status === '승인'; }), function (r) { return r.amount; });
    var h = '<div class="grid two"><div class="tile"><span class="t-l">이번 달 승인 경비</span><span class="t-n" style="font-size:18px">' + U.won(monthSum) + '</span></div>' +
      '<div class="tile"><span class="t-l">결재 기다리는 경비</span><span class="t-n">' + rows.filter(function (r) { return r.status === '진행'; }).length + '</span></div></div>';
    h += '<div class="card"><div class="card-h"><h3>경비 정산</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="expenseAdd">+ 경비 올리기</button><button class="btn sm ghost" id="expenseCsv">CSV</button></div>' +
      HH.table({
        cols: [
          { k: 'date', label: '날짜', fmt: function (r) { return '<span class="tiny">' + esc(r.date) + '</span>'; }, raw: true },
          { k: 'item', label: '내용', fmt: function (r) { return '<div class="strong">' + esc(r.item) + '</div><div class="tiny muted">' + esc(r.cat) + ' · ' + esc(D.userName(s, r.userId)) + '</div>'; }, raw: true },
          { k: 'amount', label: '금액', cls: 'num', fmt: function (r) { return U.fmt(r.amount); } },
          { k: 'status', label: '상태', fmt: function (r) {
            var cls = r.status === '승인' ? 'ok' : r.status === '반려' ? 'bad' : 'warn';
            return '<span class="chip ' + cls + '">' + esc(r.status) + '</span>' + (r.receipt ? ' 📎' : '');
          }, raw: true }
        ],
        rows: rows, onRow: expenseDetail, key: 'expenses', search: true, searchPlace: '내용·항목·신청자 검색',
        empty: '경비 기록이 없습니다', emptyIcon: '🧾', emptyHint: '+ 경비 올리기로 시작하세요.'
      }) + '</div>';
    return h;
  }

  function viewVehicle() {
    var s = st(), u = me();
    var h = '<div class="card"><div class="card-h"><h3>차량</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm primary" id="vehAdd">+ 차량</button>' : '') + '</div>';
    h += s.vehicles.length ? '<div class="list">' + s.vehicles.map(function (v) {
      var ins = v.insExp ? U.dayDiff(U.todayStr(), v.insExp) : null;
      var insp = v.inspectExp ? U.dayDiff(U.todayStr(), v.inspectExp) : null;
      function chip(d) {
        if (d == null) return '';
        return d < 0 ? '<span class="chip bad">' + (v.insExp && d === ins ? '보험' : '검사') + ' 만료</span>'
          : '<span class="chip ' + (d <= 30 ? 'warn' : 'ok') + '">D-' + d + '</span>';
      }
      return '<div class="row"><div class="grow"><div class="t">' + esc(v.name) + ' <span class="tiny muted">' + esc(v.plate) + '</span></div>' +
        '<div class="s">' + esc(v.kind) + ' · 보험 ' + esc(v.insExp || '-') + ' · 검사 ' + esc(v.inspectExp || '-') + '</div></div>' +
        '<div class="aside">' + chip(ins) + ' ' + chip(insp) + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">🚐</div><div class="empty-t">등록된 차량이 없습니다</div></div>';
    h += '</div>';

    var trips = s.trips.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    h += '<div class="card"><div class="card-h"><h3>배차·운행일지</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="tripAdd">+ 배차 신청</button><button class="btn sm ghost" id="tripCsv">CSV</button></div>' +
      HH.table({
        cols: [
          { k: 'date', label: '날짜', fmt: function (r) { return '<span class="tiny">' + esc(r.date) + '</span>'; }, raw: true },
          { k: 'vehicle', label: '차량', fmt: function (r) { var v = s.vehicles.filter(function (x) { return x.id === r.vehicleId; })[0]; return v ? v.name : '-'; } },
          { k: 'time', label: '시간', fmt: function (r) { return (r.start || '') + '~' + (r.end || ''); } },
          { k: 'purpose', label: '용도', fmt: function (r) { return '<div class="strong">' + esc(r.purpose) + '</div><div class="tiny muted">' + esc(r.from || '') + ' → ' + esc(r.to || '') + '</div>'; }, raw: true },
          { k: 'km', label: 'km', cls: 'num' },
          { k: 'cost', label: '비용', cls: 'num', fmt: function (r) { return U.fmt(r.cost); } }
        ],
        rows: trips, key: 'trips', search: true, searchPlace: '용도·행선지·차량 검색', empty: '배차 기록이 없습니다', emptyIcon: '🚐'
      }) + '</div>';
    return h;
  }

  function viewStock() {
    var s = st(), u = me();
    var rows = s.inventory;
    var low = rows.filter(function (i) { return Number(i.qty) <= Number(i.minQty); });
    var h = '<div class="grid two"><div class="tile' + (low.length ? ' hot' : '') + '"><span class="t-l">수량 부족 품목</span><span class="t-n">' + low.length + '</span></div>' +
      '<div class="tile"><span class="t-l">품목 수</span><span class="t-n">' + rows.length + '</span></div></div>';
    h += '<div class="card"><div class="card-h"><h3>구매·재고</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="itemAdd">+ 품목</button><button class="btn sm ghost" id="stockCsv">CSV</button></div>';
    h += HH.table({
      cols: [
        { k: 'name', label: '품목', fmt: function (r) { return '<div class="strong">' + esc(r.name) + '</div><div class="tiny muted">' + esc(r.cat) + ' · ' + esc(r.place) + '</div>'; }, raw: true },
        { k: 'qty', label: '수량', cls: 'num', fmt: function (r) {
          var low2 = Number(r.qty) <= Number(r.minQty);
          return '<span class="chip ' + (low2 ? 'bad' : 'ok') + '">' + U.fmt(r.qty) + ' ' + esc(r.unit) + '</span>';
        }, raw: true },
        { k: 'minQty', label: '경고', cls: 'num' },
        { k: 'price', label: '단가', cls: 'num', fmt: function (r) { return U.fmt(r.price); } },
        { k: 'act', label: '', fmt: function (r) {
          return '<button class="btn sm ghost" data-in="' + r.id + '">입고</button> <button class="btn sm ghost" data-out="' + r.id + '">출고</button>';
        }, raw: true }
      ],
      rows: rows, key: 'stock', search: true, searchPlace: '품목·분류·장소 검색', empty: '품목이 없습니다', emptyIcon: '📦'
    });
    h += '</div>';
    var moves = s.moves.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 20);
    h += '<div class="card"><div class="card-h"><h3>최근 입출고</h3></div>' + HH.table({
      cols: [
        { k: 'date', label: '날짜', fmt: function (r) { return '<span class="tiny">' + esc(r.date) + '</span>'; }, raw: true },
        { k: 'item', label: '품목', fmt: function (r) { var i = s.inventory.filter(function (x) { return x.id === r.itemId; })[0]; return i ? i.name : '-'; } },
        { k: 'type', label: '구분', fmt: function (r) { return '<span class="chip ' + (r.type === '입고' ? 'ok' : 'warn') + '">' + esc(r.type) + '</span>'; }, raw: true },
        { k: 'qty', label: '수량', cls: 'num' },
        { k: 'note', label: '메모' }
      ], rows: moves, empty: '입출고 기록이 없습니다', emptyIcon: '🔁'
    }) + '</div>';
    return h;
  }

  function viewBed() {
    var s = st(), u = me();
    var byState = U.groupBy(s.beds, function (b) { return b.state; });
    var h = '<div class="card"><div class="card-h"><h3>병상 현황</h3><span class="spacer"></span>' +
      (D.isManager(u) ? '<button class="btn sm primary" id="bedAdd">+ 병상</button>' : '') + '</div>' +
      '<div class="btnrow" style="margin-bottom:10px">' +
      ['입원', '빈 병상', '격리', '퇴원준비', '사용중지'].map(function (k) {
        return '<span class="chip ' + (k === '입원' ? 'brand' : k === '격리' ? 'bad' : k === '퇴원준비' ? 'warn' : 'ok') + '">' + k + ' ' + ((byState[k] || []).length) + '</span>';
      }).join('') + '</div>';
    h += s.beds.length ? '<div class="beds">' + s.beds.map(function (b) {
      return '<button class="bed ' + esc(b.state) + '" data-bedid="' + b.id + '"><div class="no">' + esc(b.no) + '</div>' +
        '<div class="st">' + esc(b.state) + '</div><div class="ini">' + esc(b.initials || '') + '</div></button>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">🛏️</div><div class="empty-t">등록된 병상이 없습니다</div></div>';
    h += '<p class="tiny muted" style="margin:10px 0 0">환자 이름 대신 이니셜만 적습니다. 병상은 간단한 현황판입니다.</p></div>';
    return h;
  }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.office = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    var a = $('#assetAdd', el); if (a) a.onclick = function () { assetForm(); };
    var ap = $('#assetPaste', el); if (ap) ap.onclick = assetPaste;
    var ac = $('#assetCsv', el); if (ac) ac.onclick = function () {
      var rows = st().assets.map(function (x) {
        var dp = D.depreciation(x);
        return { name: x.name, cat: x.cat, dept: x.dept, acquireDate: x.acquireDate, cost: x.cost, life: x.life, salvage: x.salvage, book: Math.round(dp.book) };
      });
      HH.csv('고정자산', [{ k: 'name', label: '자산' }, { k: 'cat', label: '분류' }, { k: 'dept', label: '부서' }, { k: 'acquireDate', label: '취득일' }, { k: 'cost', label: '취득가' }, { k: 'life', label: '내용연수' }, { k: 'salvage', label: '잔존가' }, { k: 'book', label: '장부가' }], rows);
    };
    var ea = $('#expenseAdd', el); if (ea) ea.onclick = function () { expenseForm(); };
    var ec = $('#expenseCsv', el); if (ec) ec.onclick = function () {
      var s2 = st();
      HH.csv('경비', [{ k: 'date', label: '날짜' }, { k: 'item', label: '내용' }, { k: 'cat', label: '항목' }, { k: 'amount', label: '금액' }, { k: 'dept', label: '부서' }, { k: 'name', label: '신청자', csv: function (r) { return D.userName(s2, r.userId); } }, { k: 'status', label: '상태' }], s2.expenses);
    };
    var va = $('#vehAdd', el); if (va) va.onclick = function () { vehicleForm(); };
    var ta = $('#tripAdd', el); if (ta) ta.onclick = function () { tripForm(); };
    var tc = $('#tripCsv', el); if (tc) tc.onclick = function () {
      var s3 = st();
      HH.csv('운행일지', [{ k: 'date', label: '날짜' }, { k: 'vehicle', label: '차량', csv: function (r) { var v = s3.vehicles.filter(function (x) { return x.id === r.vehicleId; })[0]; return v ? v.name : ''; } },
        { k: 'start', label: '출발' }, { k: 'end', label: '도착' }, { k: 'purpose', label: '용도' }, { k: 'to', label: '행선지' }, { k: 'km', label: 'km' }, { k: 'cost', label: '비용' }], s3.trips);
    };
    var ia = $('#itemAdd', el); if (ia) ia.onclick = function () { itemForm(); };
    var sc = $('#stockCsv', el); if (sc) sc.onclick = function () { HH.csv('재고', [{ k: 'name', label: '품목' }, { k: 'cat', label: '분류' }, { k: 'qty', label: '수량' }, { k: 'unit', label: '단위' }, { k: 'minQty', label: '경고' }, { k: 'price', label: '단가' }, { k: 'place', label: '장소' }], st().inventory); };
    var ba = $('#bedAdd', el); if (ba) ba.onclick = function () { bedForm(); };
    $$('[data-in]', el).forEach(function (b) {
      b.onclick = function () { var it = st().inventory.filter(function (x) { return x.id === b.getAttribute('data-in'); })[0]; if (it) moveForm(it, 'in'); };
    });
    $$('[data-out]', el).forEach(function (b) {
      b.onclick = function () { var it = st().inventory.filter(function (x) { return x.id === b.getAttribute('data-out'); })[0]; if (it) moveForm(it, 'out'); };
    });
    $$('[data-bedid]', el).forEach(function (b) {
      b.onclick = function () {
        if (!D.isManager(me())) return;
        var bd = st().beds.filter(function (x) { return x.id === b.getAttribute('data-bedid'); })[0];
        if (bd) bedForm(bd);
      };
    });
  };

  HH.Office = {
    assetForm: assetForm, expenseForm: expenseForm, tripForm: tripForm,
    bedAdd: function () { bedForm(); }, bedEdit: function (id) { var b = st().beds.filter(function (x) { return x.id === id; })[0]; if (b) bedForm(b); },
    itemForm: itemForm, vehicleForm: vehicleForm
  };
  UI.open.expense = function () { expenseForm(); };
})(window);
