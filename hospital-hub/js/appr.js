/* ============================================================
   병원 통합그룹웨어 — appr.js
   ✅ 전자결재 — 기안(연차·구매·경비·일반) · 결재선 자동 · 승인·반려
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.appr || 'todo'; }

  function docNo() {
    var s = st();
    s.settings.seqDoc = (Number(s.settings.seqDoc) || 0) + 1;
    return '결재-' + new Date().getFullYear() + '-' + String(s.settings.seqDoc).padStart(4, '0');
  }

  async function create(o) {
    var s = st(), u = me();
    var line = D.approvalLine(s, u, o.amount);
    var ap = {
      id: U.uid('ap'), docNo: docNo(), kind: o.kind || 'general', title: o.title, body: o.body || '',
      amount: Number(o.amount) || 0, userId: u.id, dept: u.dept, line: line,
      leaveId: o.leaveId || null, expenseId: o.expenseId || null,
      status: '진행', createdAt: Date.now(), updatedAt: Date.now()
    };
    if (!line.length) { ap.status = '승인'; ap.doneAt = Date.now(); }
    s.approvals.push(ap);
    HH.Auth.log('기안', { text: ap.docNo + ' ' + ap.title });
    HH.Store.touch();
    await HH.Store.saveNow();
    /* 결재선이 없으면 바로 승인된 것으로 보고 효과를 적용한다 */
    if (ap.status === '승인') await applyEffect(ap);
    return ap;
  }

  async function applyEffect(ap) {
    var s = st();
    if (ap.kind === 'leave' && ap.leaveId) {
      var l = s.leaves.filter(function (x) { return x.id === ap.leaveId; })[0];
      if (l) { l.status = '승인'; l.updatedAt = Date.now(); }
    }
    if (ap.kind === 'expense' && ap.expenseId) {
      var e = s.expenses.filter(function (x) { return x.id === ap.expenseId; })[0];
      if (e) { e.status = '승인'; e.updatedAt = Date.now(); }
    }
    await HH.Store.saveNow();
  }

  async function decide(ap, ok, comment) {
    var u = me();
    var i = D.currentStep(ap);
    if (i < 0) throw new Error('이미 끝난 결재입니다.');
    if (!D.canApprove(st(), ap, u)) throw new Error('내 차례가 아닙니다.');
    var step = ap.line[i];
    if (step.userId !== u.id && u.role === 'admin') {
      step = { userId: u.id, name: u.name, role: u.role, status: '승인', at: Date.now(), comment: comment || '(관리자 대리 결재)' };
      ap.line.splice(i, 1, step);
    } else {
      step.status = ok ? '승인' : '반려';
      step.at = Date.now();
      step.comment = comment || '';
    }
    if (!ok) {
      ap.status = '반려';
      ap.doneAt = Date.now();
      ap.updatedAt = Date.now();
      if (ap.kind === 'leave' && ap.leaveId) {
        var l = st().leaves.filter(function (x) { return x.id === ap.leaveId; })[0];
        if (l) { l.status = '반려'; l.updatedAt = Date.now(); }
      }
      if (ap.kind === 'expense' && ap.expenseId) {
        var e = st().expenses.filter(function (x) { return x.id === ap.expenseId; })[0];
        if (e) { e.status = '반려'; e.updatedAt = Date.now(); }
      }
      HH.Auth.log('반려', { text: ap.docNo + ' ' + ap.title });
      HH.Store.touch(); await HH.Store.saveNow();
      return ap;
    }
    var remain = D.currentStep(ap);
    if (remain < 0) {
      ap.status = '승인'; ap.doneAt = Date.now(); ap.updatedAt = Date.now();
      HH.Auth.log('최종 승인', { text: ap.docNo + ' ' + ap.title });
      HH.Store.touch();
      await applyEffect(ap);
    } else {
      ap.updatedAt = Date.now();
      HH.Auth.log('승인', { text: ap.docNo + ' → ' + ap.line[remain].name + ' 차례' });
      HH.Store.touch(); await HH.Store.saveNow();
    }
    return ap;
  }

  /* ---------------- 기안 작성 ---------------- */
  function newDoc(kindDefault) {
    var s = st(), u = me();
    var line = D.approvalLine(s, u, 0);
    var lineNames = line.length ? line.map(function (x) { return x.name + '(' + (D.ROLES[x.role] || {}).label + ')'; }).join(' → ') : '결재선 없음 (바로 승인)';
    HH.form({
      title: '기안 작성',
      intro: '결재선: <b>' + esc(lineNames) + '</b><br><span class="tiny muted">금액이 ' + U.won(s.settings.expenseThreshold) + ' 이상이면 원장 결재가 더해집니다.</span>',
      fields: [
        { k: 'kind', label: '기안 종류', type: 'select', value: kindDefault || 'general', options: [
          { value: 'general', label: '일반 기안' }, { value: 'purchase', label: '구매 요청' },
          { value: 'expense', label: '경비 지출' }
        ] },
        { k: 'title', label: '제목', required: true, ph: '예) 3층 병동 침구 교체' },
        { k: 'amount', label: '금액(원)', type: 'number', min: 0, ph: '0', half: true },
        { k: 'due', label: '희망일(선택)', type: 'date', half: true },
        { k: 'body', label: '내용', type: 'textarea', rows: 4, required: true, ph: '왜 필요한지 간단히 적어 주세요.' }
      ],
      submitLabel: '올리기',
      onSubmit: async function (v) {
        var ap = await create({
          kind: v.kind, title: v.title, body: v.body + (v.due ? '\n희망일: ' + v.due : ''), amount: v.amount
        });
        HH.toast(ap.status === '승인' ? '기안이 바로 승인되었습니다' : '기안을 올렸습니다 · ' + ap.docNo, 'ok');
        UI.go('appr');
      }
    });
  }

  /* ---------------- 상세 ---------------- */
  function detail(ap) {
    var s = st(), u = me();
    var kindLabel = { leave: '연차', purchase: '구매', expense: '경비', general: '일반' }[ap.kind] || ap.kind;
    var steps = ap.line.length ? ap.line.map(function (x, i) {
      var cls = x.status === '승인' ? 'ok' : x.status === '반려' ? 'bad' : (D.currentStep(ap) === i ? 'warn' : 'gray');
      return '<div class="row"><div class="grow"><div class="t">' + esc(x.name) +
        ' <span class="chip gray">' + esc((D.ROLES[x.role] || {}).label || '') + '</span></div>' +
        '<div class="s">' + (x.at ? new Date(x.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '기다리는 중') +
        (x.comment ? ' · ' + esc(x.comment) : '') + '</div></div>' +
        '<div class="aside"><span class="chip ' + cls + '">' + esc(x.status) + '</span></div></div>';
    }).join('') : '<p class="small muted">결재선이 없습니다(관리자 기안 — 바로 승인).</p>';
    var can = D.canApprove(s, ap, u);
    var html = '<div class="list" style="margin-bottom:10px">' +
      '<div class="row"><div class="grow"><div class="s">문서번호</div><div class="t">' + esc(ap.docNo) + '</div></div>' +
      '<div class="aside"><span class="chip ' + (ap.status === '승인' ? 'ok' : ap.status === '반려' ? 'bad' : 'warn') + '">' + esc(ap.status) + '</span></div></div>' +
      '<div class="row"><div class="grow"><div class="s">종류</div><div class="t">' + esc(kindLabel) + '</div></div>' +
      '<div class="aside small muted">' + esc(D.userName(s, ap.userId)) + ' · ' + esc(ap.dept) + '</div></div>' +
      (ap.amount ? '<div class="row"><div class="grow"><div class="s">금액</div><div class="t money">' + U.won(ap.amount) + '</div></div></div>' : '') +
      '<div class="row" style="display:block"><div class="s">내용</div><div style="white-space:pre-wrap;margin-top:2px">' + esc(ap.body || '') + '</div></div>' +
      '</div>' +
      '<h4 style="font-size:13px;margin:4px 0 2px">결재선</h4>' + steps +
      (can ? '<div class="fld" style="margin-top:10px"><label for="apComment">한마디(선택)</label><input id="apComment" placeholder="예) 확인했습니다" maxlength="60"></div>' : '');
    HH.modal({
      title: '결재 문서',
      wide: true,
      html: html,
      buttons: can ? [
        { label: '반려', kind: 'bad', onClick: async function (wrap) {
          var c = ($('#apComment', wrap) || {}).value || '';
          try { await decide(ap, false, c); HH.toast('반려했습니다'); UI.rerender(); }
          catch (e) { HH.toast(e.message, 'bad'); return false; }
        } },
        { label: '승인', kind: 'ok', onClick: async function (wrap) {
          var c = ($('#apComment', wrap) || {}).value || '';
          try { await decide(ap, true, c); HH.toast('승인했습니다', 'ok'); UI.rerender(); }
          catch (e) { HH.toast(e.message, 'bad'); return false; }
        } }
      ] : [{ label: '닫기', kind: 'ghost' }]
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.appr = {};
  V.render = function () {
    var s = st(), u = me();
    var tabs = [['todo', '내 결재'], ['mine', '내 기안'], ['all', '전체']];
    var h = '<div class="page-head"><div><h2>✅ 전자결재</h2><div class="sub">기안 → 부서장 → 원장 순서로 올라갑니다</div></div>' +
      '<div class="spacer"></div><button class="btn primary" id="btnNewDoc">✍️ 기안 작성</button></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    var rows;
    if (sub() === 'todo') {
      rows = D.pendingFor(s, u).sort(function (a, b) { return b.createdAt - a.createdAt; });
    } else if (sub() === 'mine') {
      rows = s.approvals.filter(function (a) { return a.userId === u.id; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    } else {
      rows = s.approvals.filter(function (a) { return D.inScope(u, a.dept); }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    }
    h += '<div class="card tight">' + HH.table({
      cols: [
        { k: 'docNo', label: '문서번호', fmt: function (r) { return '<span class="tiny">' + esc(r.docNo) + '</span>'; }, raw: true },
        { k: 'title', label: '제목', fmt: function (r) {
          return '<div class="strong">' + esc(r.title) + '</div><div class="tiny muted">' + esc(D.userName(s, r.userId)) + ' · ' + esc(kindLabel(r.kind)) + (r.amount ? ' · ' + U.won(r.amount) : '') + '</div>';
        }, raw: true },
        { k: 'step', label: '차례', fmt: function (r) {
          var i = D.currentStep(r);
          if (r.status !== '진행') return '<span class="chip ' + (r.status === '승인' ? 'ok' : r.status === '반려' ? 'bad' : 'gray') + '">' + esc(r.status) + '</span>';
          var nm = i >= 0 ? r.line[i].name : '';
          return '<span class="chip warn">' + esc(nm) + ' 차례</span>';
        }, raw: true },
        { k: 'createdAt', label: '올린 날', fmt: function (r) { return new Date(r.createdAt).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }); } },
        { k: 'go', label: '', fmt: function () { return '<button class="btn sm soft" data-open="1">열기</button>'; }, raw: true }
      ],
      rows: rows, onRow: detail, key: 'appr-' + sub(), search: true, searchPlace: '제목·기안자·문서번호 검색',
      empty: sub() === 'todo' ? '내가 결재할 문서가 없습니다' : '문서가 없습니다', emptyIcon: '✅',
      emptyHint: sub() === 'todo' ? '결재 차례가 되면 여기에 나타납니다.' : '오른쪽 위 [기안 작성]으로 시작하세요.'
    }) + '</div>';
    /* 요약 */
    var cnt = {
      진행: s.approvals.filter(function (a) { return a.status === '진행' && D.inScope(u, a.dept); }).length,
      승인: s.approvals.filter(function (a) { return a.status === '승인' && D.inScope(u, a.dept); }).length,
      반려: s.approvals.filter(function (a) { return a.status === '반려' && D.inScope(u, a.dept); }).length
    };
    h += '<div class="grid three">' +
      '<div class="tile"><span class="t-l">진행 중</span><span class="t-n">' + cnt['진행'] + '</span></div>' +
      '<div class="tile"><span class="t-l">승인</span><span class="t-n" style="color:var(--ok)">' + cnt['승인'] + '</span></div>' +
      '<div class="tile"><span class="t-l">반려</span><span class="t-n" style="color:var(--bad)">' + cnt['반려'] + '</span></div>' +
      '</div>';
    return h;
  };
  function kindLabel(k) { return { leave: '연차', purchase: '구매', expense: '경비', general: '일반' }[k] || k; }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.appr = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    var nd = $('#btnNewDoc', el);
    if (nd) nd.onclick = function () { newDoc(); };
  };

  HH.Appr = { create: create, decide: decide, newDoc: newDoc, detail: detail, kindLabel: kindLabel };
  UI.open.newdoc = function () { newDoc(); };
})(window);
