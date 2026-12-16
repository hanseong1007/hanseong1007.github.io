/* 경덕농수산 상품단가표 — 📋 견적서 (quote.js · 2026-12-15)
   ─────────────────────────────────────────────────────────────
   · 경덕 시트 품목을 이름·규격·바코드로 찾거나, 카메라·사진으로 바코드를 찍어 견적서에 담습니다.
   · 품목마다 단가표 계산식 그대로 원가 · 마트납품가 · 농협납품가를 보여 주고, 수량을 바꾸면 합계가 바로 바뀝니다.
   · 거래처·일자·비고를 적어 A4 견적서로 인쇄하고, 작성 중인 견적서는 암호화 시트(S.quote)로 저장·동기화합니다.
   ─────────────────────────────────────────────────────────────
   금액 기준 (단가표 core.js calc 와 같은 식)
     원가       = 매입원가(kg) × 중량 + 포장비(케이스 500 · 박스 1,000 · 팩 500)
     마트납품가 = 경덕 시트 '납품가'   (원가 × 이율 → 10원 단위 올림)
     농협납품가 = 경덕 시트 '농협판매가' (마트납품가 ÷ 0.77 → 10원 단위 올림)
*/
(function () {
  'use strict';
  var C = window.PMCore;
  var $ = C.$, $$ = C.$$, esc = C.esc, nfmt = C.nfmt, wfmt = C.wfmt;

  var S = null, H = {};
  var Q = null;
  var SCAN = {
    on: false, stream: null, timer: null, detector: null, engine: 'none',
    canvas: null, zxLoading: null, zxReader: null, zxHints: null,
    busy: false, code: '', at: 0, cameraErr: ''
  };
  var BC_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
  var ZX_FORMATS = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'ITF', 'QR_CODE'];

  /* ═════════ 작은 도구 ═════════ */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
  function toast(m, e) { if (H.toast) H.toast(m, e); }
  function ask(t, x, ok, bad) { return H.ask ? H.ask(t, x, ok, bad) : Promise.resolve(false); }
  function persist() { if (H.persist) H.persist(); }
  function items() { return (S && S.items) || []; }
  function byId(id) { return S && S.byId ? S.byId[id] : null; }
  function money(v) { return (v == null || isNaN(v)) ? '-' : nfmt(v); }

  /* ═════════ 견적서 한 장 (S.quote) ═════════ */
  /* 금액 기준 세 가지 — 사용자가 체크한 것만 화면·A4 견적서에 나온다 */
  var COLS = {
    cost: { k: 'cost', short: '원가', full: '원가', unit: '원가', amt: '원가금액', cls: 'c', key: 'costT', one: 'cost' },
    mart: { k: 'mart', short: '마트', full: '마트납품가', unit: '마트단가', amt: '마트금액', cls: 'm', key: 'martT', one: 'mart' },
    nh: { k: 'nh', short: '농협', full: '농협납품가', unit: '농협단가', amt: '농협금액', cls: 'n', key: 'nhT', one: 'nh' }
  };
  var COL_ORDER = ['cost', 'mart', 'nh'];
  /* 예전 인쇄 기준(print: cust-mart · cust-nh · all)을 체크 조합으로 옮긴다 */
  function legacyCols(p) {
    if (p === 'all') return ['cost', 'mart', 'nh'];
    if (p === 'cust-nh') return ['nh'];
    if (p === 'cust-cost') return ['cost'];
    return ['mart'];
  }
  function colsOf(doc) {
    var c = doc && doc.cols;
    var out = [];
    if (Array.isArray(c)) COL_ORDER.forEach(function (k) { if (c.indexOf(k) >= 0) out.push(k); });
    if (!out.length) out = legacyCols(doc && doc.print);
    return out;
  }
  function setCols(list) {
    ensure();
    var clean = [];
    COL_ORDER.forEach(function (k) { if (list.indexOf(k) >= 0) clean.push(k); });
    if (!clean.length) clean = ['mart'];   /* 하나도 안 남게는 두지 않는다 */
    if (clean.join() === colsOf(Q.cur).join()) return;
    Q.cur.cols = clean;
    Q.cur.print = clean.length === 3 ? 'all' : clean[0] === 'nh' ? 'cust-nh' : clean[0] === 'cost' ? 'cust-cost' : 'cust-mart';
    touch(); render();
  }
  function newDoc() {
    /* _t 는 '이 견적서를 마지막으로 고친 시각'. 한 번도 안 쓴 빈 장은 0 으로 두어,
       다른 기기에서 올라온 견적서가 있으면 그쪽을 받아들인다 */
    return { id: uid('q'), no: nextNo(), cust: '', date: today(), note: '', print: 'cust-mart', cols: ['mart'], lines: [], _t: 0 };
  }
  function nextNo() {
    var base = today().replace(/-/g, ''), pre = 'Q-' + base + '-', n = 0;
    function look(o) {
      if (!o || !o.no) return;
      var s = String(o.no);
      if (s.indexOf(pre) !== 0) return;
      var x = parseInt(s.slice(pre.length), 10);
      if (x > n) n = x;
    }
    var saved = (S && S.quote && S.quote.saved) || {};
    Object.keys(saved).forEach(function (k) { look(saved[k]); });
    if (S && S.quote) look(S.quote.cur);
    return pre + pad(n + 1);
  }
  function ensure() {
    if (!S) return null;
    if (!S.quote || typeof S.quote !== 'object') S.quote = { cur: null, saved: {} };
    if (!S.quote.saved || typeof S.quote.saved !== 'object') S.quote.saved = {};
    if (!S.quote.cur || typeof S.quote.cur !== 'object') S.quote.cur = newDoc();
    var cur = S.quote.cur;
    if (!Array.isArray(cur.lines)) cur.lines = [];
    if (!cur.no) cur.no = nextNo();
    if (!cur.date) cur.date = today();
    if (!cur.print) cur.print = 'cust-mart';
    if (!Array.isArray(cur.cols) || !colsOf(cur).length) cur.cols = colsOf(cur);
    Q = S.quote;
    return Q;
  }
  function touch() { if (Q && Q.cur) Q.cur._t = Date.now(); persist(); paintState(); }
  function paintState() {
    var el = $('#q-state');
    if (!el) return;
    var d = new Date();
    el.textContent = '저장 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* ═════════ 금액 ═════════ */
  /* 품목 하나의 단가(원가·마트납품가·농협납품가) — 단가표 계산식을 그대로 쓴다 */
  function unitOf(line) {
    var o = byId(line.id);
    var v = o && H.price ? H.price(o) : null;
    if (v) return { o: o, cost: v.cost, mart: v.q, nh: v.r, live: true };
    var s = line.snap || {};
    return { o: o, cost: s.cost, mart: s.mart, nh: s.nh, live: false };
  }
  function lineNums(line) {
    var u = unitOf(line);
    var q = Math.max(0, Number(line.qty) || 0);
    return {
      o: u.o, cost: u.cost, mart: u.mart, nh: u.nh, live: u.live, qty: q,
      costT: u.cost == null ? null : Math.round(u.cost * q),
      martT: u.mart == null ? null : Math.round(u.mart * q),
      nhT: u.nh == null ? null : Math.round(u.nh * q)
    };
  }
  function totals() {
    var t = { n: 0, qty: 0, cost: 0, mart: 0, nh: 0, miss: 0 };
    ((Q && Q.cur && Q.cur.lines) || []).forEach(function (l) {
      var x = lineNums(l);
      t.n++; t.qty += x.qty;
      if (x.costT == null || x.martT == null) t.miss++;
      t.cost += x.costT || 0;
      t.mart += x.martT || 0;
      t.nh += x.nhT || 0;
    });
    return t;
  }
  function nameOf(x, line) { var o = x.o; return o ? o.nm : (line.nm || '품목 없음'); }
  function specOf(x, line) {
    var o = x.o, out = [];
    var wt = o ? o.wt : line.wt;
    var pack = o ? o.pack : line.pack;
    var spec = o ? o.spec : line.spec;
    if (wt != null) out.push(wfmt(wt));
    if (pack) out.push(pack);
    if (spec) out.push(spec);
    return out.join(' · ');
  }

  /* ═════════ 담기 ═════════ */
  function snapshot(o) {
    var v = H.price ? H.price(o) : null;
    return {
      nm: o.nm, spec: o.spec || '', wt: o.wt == null ? null : o.wt, pack: o.pack || '',
      bc: o.bc || '', unit: o.unit || '', base: o.base || '',
      snap: { cost: v ? v.cost : null, mart: v ? v.q : null, nh: v ? v.r : null }
    };
  }
  function addItem(o, n) {
    if (!o) return false;
    ensure();
    hidePick();
    var qty = Math.max(1, Math.round(n || 1));
    var line = Q.cur.lines.filter(function (l) { return l.id === o.id; })[0];
    if (line) {
      line.qty = (Number(line.qty) || 0) + qty;
      touch(); render();
      toast(o.nm + ' 수량 ' + line.qty + '개');
      return true;
    }
    var s = snapshot(o);
    s.id = o.id; s.qty = qty;
    Q.cur.lines.push(s);
    touch(); render();
    toast(o.nm + ' 담았습니다');
    return true;
  }
  function addById(id, n) {
    var o = byId(id);
    if (!o) return toast('단가표에서 품목을 찾지 못했습니다', true);
    return addItem(o, n);
  }
  /* 바코드 하나로 담기 — 같은 바코드 품목이 여럿이면 고르게 한다 */
  function hitsByCode(code) {
    var c = digits(code);
    if (!c) return [];
    var exact = [], loose = [];
    items().forEach(function (o) {
      var b = digits(o.bc);
      if (!b) return;
      if (b === c) exact.push(o);
      else if (b.replace(/^0+/, '') === c.replace(/^0+/, '')) loose.push(o);
    });
    return exact.length ? exact : loose;
  }
  function addByCode(code) {
    var c = digits(code);
    if (!c) return toast('바코드 번호를 넣어 주세요', true);
    var hits = hitsByCode(c);
    if (!hits.length) {
      toast('이 바코드(' + c + ') 품목이 단가표에 없습니다', true);
      pickInline(c, []);
      return false;
    }
    if (hits.length === 1) {
      addItem(hits[0], 1);
      closeScan();
      hidePick();
      return true;
    }
    pickInline(c, hits);
    return false;
  }
  /* 바코드 하나에 품목이 여럿일 때 — 화면 안에서 고르기 */
  function hidePick() { var b = $('#q-pick'); if (b) { b.hidden = true; b.innerHTML = ''; } }
  function hitsListHTML(hits) {
    return '<div class="qp-list">' + hits.map(function (o) {
      var v = H.price ? H.price(o) : null;
      return '<button type="button" data-hit="' + esc(o.id) + '"><b>' + esc(o.nm) + '</b><span>' +
        esc([o.wt == null ? '' : wfmt(o.wt), o.pack || '', o.spec || ''].filter(Boolean).join(' · ')) +
        (v ? ' · 원가 ' + money(v.cost) + ' · 마트 ' + money(v.q) + ' · 농협 ' + money(v.r) : '') + '</span></button>';
    }).join('') + '</div>';
  }
  function pickInline(code, hits) {
    var box = $('#q-pick');
    if (!box) return;
    if ($('#q-sug')) $('#q-sug').hidden = true;
    if (!hits.length) {
      box.innerHTML = '<div class="qp-head">바코드 <b>' + esc(code) + '</b></div>' +
        '<p class="note">단가표에 이 바코드 품목이 없습니다 · 이름으로 검색해 담아 주세요.</p>';
      box.hidden = false;
      return;
    }
    box.innerHTML = '<div class="qp-head">바코드 <b>' + esc(code) + '</b> · 품목 ' + hits.length + '개 중 고르기</div>' +
      hitsListHTML(hits);
    box.hidden = false;
  }

  /* ═════════ 화면 ═════════ */
  function render() {
    if (!ensure()) return;
    if (!$('#v-quote')) return;
    var cur = Q.cur;
    if ($('#q-no')) $('#q-no').textContent = cur.no || '-';
    var c = $('#q-cust'); if (c && document.activeElement !== c) c.value = cur.cust || '';
    var d = $('#q-date'); if (d && document.activeElement !== d) d.value = cur.date || '';
    var n = $('#q-note'); if (n && document.activeElement !== n) n.value = cur.note || '';
    var cols = colsOf(cur);
    $$('#q-cols input[data-col]').forEach(function (i) { i.checked = cols.indexOf(i.dataset.col) >= 0; });
    var tip = $('#q-cols-note');
    if (tip) tip.textContent = cols.length > 1 ? cols.length + '가지 금액' : COLS[cols[0]].full + ' 기준';
    paintState();
    renderSum();
    renderList();
  }
  function renderSum() {
    var box = $('#q-sum');
    if (!box) return;
    var t = totals(), cols = colsOf(Q.cur);
    var html =
      '<div class="s1"><span>품목 </span><b>' + nfmt(t.n) + '</b>종</div>' +
      '<div class="s1"><span>총 수량 </span><b>' + nfmt(t.qty) + '</b>개</div>';
    cols.forEach(function (k) {
      var c = COLS[k];
      html += '<div class="wide ' + c.cls + '"><span>' + c.full + ' 합계</span><b>' + money(t[k]) + '</b><em>원</em></div>';
    });
    if (cols.indexOf('mart') >= 0) {
      var mMart = t.mart - t.cost;
      html += '<div class="wide mg"><span>예상 마진 · 마트</span><b>' + (t.mart ? money(mMart) : '-') + '</b><em>' +
        (t.mart ? '원 · ' + (Math.round(mMart / t.mart * 1000) / 10) + '%' : '') + '</em></div>';
    }
    if (cols.indexOf('nh') >= 0) {
      var mNh = t.nh - t.cost;
      html += '<div class="wide mg2"><span>예상 마진 · 농협</span><b>' + (t.nh ? money(mNh) : '-') + '</b><em>' +
        (t.nh ? '원 · ' + (Math.round(mNh / t.nh * 1000) / 10) + '%' : '') + '</em></div>';
    }
    if (t.miss) html += '<div class="wide bad">단가표에서 빠진 품목 <b>' + t.miss + '</b>개는 담을 때 금액으로 계산합니다</div>';
    box.innerHTML = html;
  }
  function rowHTML(l, i) {
    var x = lineNums(l);
    var nm = nameOf(x, l), sub = specOf(x, l);
    var bc = (x.o ? x.o.bc : l.bc) || '';
    var tags = (x.live ? '' : '<span class="tag red">단가표 없음</span>');
    var cols = colsOf(Q.cur);
    var nums = cols.map(function (k) {
      var c = COLS[k];
      return '<span class="' + c.cls + '"><i>' + c.short + '</i><b data-' + c.k + '="' + i + '">' +
        money(x[c.key]) + '</b><em data-' + c.k + '1="' + i + '">' + money(x[k]) + '</em></span>';
    }).join('');
    return '<div class="qline" data-i="' + i + '">' +
      '<div class="qt"><div class="qn"><b>' + esc(nm) + '</b> ' + tags +
      '<span>' + esc(sub) + (bc ? ' · ' + esc(bc) : '') + '</span></div>' +
      '<button class="qrm" type="button" data-rm="' + i + '" aria-label="' + esc(nm) + ' 빼기">✕</button></div>' +
      '<div class="qctl">' +
      '<div class="qty"><button type="button" data-dec="' + i + '" aria-label="수량 줄이기">−</button>' +
      '<input type="text" inputmode="numeric" value="' + x.qty + '" data-qty="' + i + '" aria-label="' + esc(nm) + ' 수량">' +
      '<button type="button" data-inc="' + i + '" aria-label="수량 늘리기">＋</button></div>' +
      '<div class="qmul">× ' + (x.qty || 0) + '</div>' +
      '</div>' +
      '<div class="nums" style="grid-template-columns:repeat(' + cols.length + ',1fr)">' + nums + '</div></div>';
  }
  function renderList() {
    var box = $('#q-list');
    if (!box) return;
    var lines = (Q.cur.lines || []);
    box.innerHTML = lines.length
      ? lines.map(rowHTML).join('')
      : '<p class="more">검색이나 바코드 스캔으로 상품을 담으면 여기에 견적서가 만들어집니다.</p>';
    if ($('#q-lines')) $('#q-lines').textContent = lines.length + '종';
  }
  /* 수량을 바꾼 줄만 다시 그린다 (입력 중 포커스 유지) */
  function paintRow(i) {
    var box = $('#q-list'), row = box && box.querySelector('.qline[data-i="' + i + '"]');
    var l = Q.cur.lines[i];
    if (!row || !l) return;
    var x = lineNums(l);
    function set(sel, v) { var el = row.querySelector('[' + sel + '="' + i + '"]'); if (el) el.textContent = money(v); }
    colsOf(Q.cur).forEach(function (k) {
      var c = COLS[k];
      set('data-' + c.k, x[c.key]); set('data-' + c.k + '1', x[k]);
    });
    var mul = row.querySelector('.qmul'); if (mul) mul.textContent = '× ' + x.qty;
    var inp = row.querySelector('input[data-qty="' + i + '"]');
    if (inp && document.activeElement !== inp) inp.value = x.qty;
    renderSum();
  }

  /* ═════════ 검색 ═════════ */
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s_()\[\]\/·\-]/g, ''); }
  function searchList(q) {
    var raw = String(q || '').trim();
    q = norm(raw);
    if (!q) return [];
    var qd = digits(raw);
    var toks = raw.toLowerCase().split(/\s+/).filter(Boolean);
    var out = [];
    items().forEach(function (o) {
      var nm = String(o.nm || '').toLowerCase();
      var sp = String(o.spec || '').toLowerCase();
      var bs = String(o.base || '').toLowerCase();
      var bc = String(o.bc || '');
      var hit = norm(o.nm).indexOf(q) >= 0 || norm(o.spec).indexOf(q) >= 0 || norm(o.base).indexOf(q) >= 0;
      if (!hit) hit = bc.indexOf(q) >= 0;
      if (!hit && qd && qd.length >= 4) hit = bc.indexOf(qd) >= 0;
      if (!hit && toks.length > 1) {
        hit = toks.every(function (t) {
          return nm.indexOf(t) >= 0 || sp.indexOf(t) >= 0 || bs.indexOf(t) >= 0 || bc.indexOf(t) >= 0;
        });
      }
      if (hit) out.push(o);
    });
    out.sort(function (a, b) { return String(a.nm).localeCompare(String(b.nm), 'ko'); });
    return out.slice(0, 30);
  }
  function sugHTML(o) {
    var v = H.price ? H.price(o) : null;
    var sub = [];
    if (o.wt != null) sub.push(wfmt(o.wt));
    if (o.pack) sub.push(o.pack);
    if (o.spec) sub.push(o.spec);
    if (o.bc) sub.push(o.bc);
    return '<button type="button" data-add="' + esc(o.id) + '"><b>' + esc(o.nm) + '</b><span>' + esc(sub.join(' · ')) +
      (v ? ' · 원가 ' + money(v.cost) + ' · 마트 ' + money(v.q) + ' · 농협 ' + money(v.r) : '') + '</span></button>';
  }
  function renderSuggest() {
    var box = $('#q-sug'), q = ($('#q-q') || {}).value || '';
    if (!box) return;
    var list = searchList(q);
    if (!q.trim() || !list.length) { box.hidden = true; return; }
    hidePick();
    box.innerHTML = list.map(sugHTML).join('');
    box.hidden = false;
  }

  /* ═════════ 저장 · 보관함 ═════════ */
  function saveDoc() {
    if (!ensure()) return;
    if (!Q.cur.lines.length) return toast('담긴 품목이 없습니다', true);
    Q.cur._t = Date.now();
    Q.saved[Q.cur.id] = JSON.parse(JSON.stringify(Q.cur));
    persist();
    toast('견적서 ' + (Q.cur.no || '') + '을(를) 보관함에 저장했습니다');
  }
  function renderSaved() {
    var box = $('#qsv-list');
    if (!box) return;
    var list = Object.keys(Q.saved || {}).map(function (k) { return Q.saved[k]; })
      .filter(function (s) { return s && !s._del; })
      .sort(function (a, b) { return (Number(b._t) || 0) - (Number(a._t) || 0); });
    if ($('#qsv-sub')) $('#qsv-sub').textContent = list.length + '장 · 불러오면 지금 견적서를 바꿉니다';
    if (!list.length) { box.innerHTML = '<p class="more">아직 저장한 견적서가 없습니다.<br>〈💾 견적서 저장〉을 누르면 여기에 쌓입니다.</p>'; return; }
    box.innerHTML = list.map(function (s) {
      var t = { n: (s.lines || []).length, qty: 0, mart: 0, nh: 0 };
      (s.lines || []).forEach(function (l) { var x = lineNums(l); t.qty += x.qty; t.mart += x.martT || 0; t.nh += x.nhT || 0; });
      var d = s._t ? new Date(s._t) : null;
      return '<div class="qsv" data-sv="' + esc(s.id) + '">' +
        '<div class="qs-t"><b>' + esc(s.no || '(번호 없음)') + '</b><span>' + esc(s.cust || '거래처 없음') + '</span></div>' +
        '<div class="qs-s">' + esc(s.date || '') + ' · 품목 ' + t.n + '종 · 수량 ' + t.qty +
        ' · 마트 ' + money(t.mart) + '원 · 농협 ' + money(t.nh) + '원' +
        (d ? ' · <span class="dim">' + d.toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</span>' : '') + '</div>' +
        '<div class="qs-a"><button type="button" class="btn soft sm" data-load="' + esc(s.id) + '">불러오기</button>' +
        '<button type="button" class="btn soft sm danger" data-del="' + esc(s.id) + '">삭제</button></div>' +
        '</div>';
    }).join('');
  }
  function loadDoc(id) {
    var s = Q.saved[id];
    if (!s) return;
    Q.cur = JSON.parse(JSON.stringify(s));
    Q.cur._t = Date.now();
    persist(); render(); closeSaved();
    toast(s.no + ' 을(를) 불러왔습니다');
  }
  function delDoc(id) {
    var s = Q.saved[id];
    if (!s) return;
    ask('견적서 삭제', '<b>' + esc(s.no || '') + '</b> 견적서를 보관함에서 지울까요?', '삭제', true).then(function (ok) {
      if (!ok) return;
      Q.saved[id] = { id: id, _del: 1, _t: Date.now() };
      persist(); renderSaved();
      toast('보관함에서 지웠습니다');
    });
  }
  function newQuote() {
    ensure();
    ask('새 견적서', '지금 작성 중인 견적서를 비우고 새로 시작할까요?' +
      (Q.cur.lines.length ? '<br>보관함에 저장하지 않은 품목은 사라집니다.' : ''), '새로 시작', true).then(function (ok) {
      if (!ok) return;
      var keep = { date: Q.cur.date, print: Q.cur.print, cols: colsOf(Q.cur) };
      Q.cur = newDoc();
      Q.cur.date = keep.date || today();
      Q.cur.print = keep.print || 'cust-mart';
      Q.cur.cols = keep.cols && keep.cols.length ? keep.cols : ['mart'];
      Q.cur._t = Date.now();   /* 일부러 비운 것이라, 이 상태가 가장 최근이다 */
      persist(); render();
      if ($('#q-q')) { $('#q-q').value = ''; }
      if ($('#q-bc')) $('#q-bc').value = '';
      toast('새 견적서를 시작합니다');
    });
  }

  /* ═════════ A4 인쇄 ═════════ */
  var PRINT_SEQ = 0;
  function printBox(html) {
    var box = $('#cost-print');
    if (!box) return;
    box.innerHTML = html;
    var my = ++PRINT_SEQ;   /* 인쇄를 다시 걸면 앞서 건 정리 타이머는 일을 그만둔다 */
    document.body.classList.add('printing');
    var done = function () {
      if (my !== PRINT_SEQ) return;
      document.body.classList.remove('printing');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    setTimeout(function () {
      if (my !== PRINT_SEQ) return;
      window.print();
      setTimeout(done, 5000);
    }, 80);
  }
  function printQuote() {
    ensure();
    var cols = colsOf(Q.cur);
    var lines = Q.cur.lines || [];
    if (!lines.length) return toast('견적서에 담긴 품목이 없습니다', true);
    var t = totals();
    var d = new Date(Q.cur.date || today());
    var dtxt = isNaN(d.getTime()) ? (Q.cur.date || '') :
      d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    var head = '<div class="pr-head"><div class="pr-brand"><b>경덕농수산</b><span>상품 견적서</span></div>' +
      '<div class="pr-date">' + esc(Q.cur.no || '') + ' · ' + esc(dtxt) + '</div></div>';
    var info = '<table class="pr-info"><tr><th>거래처</th><td>' + esc(Q.cur.cust || '-') + '</td>' +
      '<th>견적일자</th><td>' + esc(dtxt) + '</td></tr>' +
      '<tr><th>품목</th><td>' + t.n + '종 · 수량 ' + nfmt(t.qty) + '</td>' +
      '<th>비고</th><td>' + esc(Q.cur.note || '-') + '</td></tr></table>';
    var body, sum, multi = cols.length > 1;

    if (multi) {
      /* 2~3가지 금액 — 품명·규격·수량 뒤에 체크한 금액 열을 나란히 (금액 아래 작은 단가) */
      body = '<table class="pr-tbl multi"><thead><tr><th>품명</th><th>규격</th><th class="r">수량</th>' +
        cols.map(function (k) { return '<th class="r">' + COLS[k].amt + '</th>'; }).join('') + '</tr></thead><tbody>' +
        lines.map(function (l) {
          var x = lineNums(l);
          return '<tr><td>' + esc(nameOf(x, l)) + '</td><td>' + esc(specOf(x, l)) + '</td>' +
            '<td class="r">' + nfmt(x.qty) + '</td>' +
            cols.map(function (k) {
              var c = COLS[k], amt = x[c.key], unit = x[k];
              return '<td class="r"><b>' + money(amt) + '</b>' +
                (unit == null ? '' : '<i>단가 ' + money(unit) + '</i>') + '</td>';
            }).join('') + '</tr>';
        }).join('') +
        '<tr class="prlast"><th>합계 (' + t.n + '종 · 수량 ' + nfmt(t.qty) + ')</th><td></td><td></td>' +
        cols.map(function (k) { return '<td class="r"><b>' + money(t[k]) + '원</b></td>'; }).join('') +
        '</tr></tbody></table>';
      sum = '<p class="pr-note">금액은 ' + cols.map(function (k) { return COLS[k].full; }).join(' · ') +
        ' 기준입니다. 금액은 부가세 별도입니다.</p>';
    } else {
      var c0 = COLS[cols[0]];
      body = '<table class="pr-tbl"><thead><tr><th>품명</th><th>규격</th><th class="r">수량</th>' +
        '<th class="r">' + c0.unit + '</th><th class="r">' + c0.amt + '</th></tr></thead><tbody>' +
        lines.map(function (l) {
          var x = lineNums(l);
          return '<tr><td>' + esc(nameOf(x, l)) + '</td><td>' + esc(specOf(x, l)) + '</td>' +
            '<td class="r">' + nfmt(x.qty) + '</td><td class="r">' + money(x[cols[0]]) + '</td>' +
            '<td class="r">' + money(x[c0.key]) + '</td></tr>';
        }).join('') +
        '<tr class="prlast"><th>합계 (' + t.n + '종 · 수량 ' + nfmt(t.qty) + ')</th><td></td><td></td>' +
        '<th class="r">' + money(t[cols[0]]) + '원</th></tr></tbody></table>';
      sum = '<p class="pr-note">단가는 ' + c0.full + ' 기준입니다. 금액은 부가세 별도입니다.</p>';
    }

    /* 원가와 납품가를 함께 냈을 때만 예상 마진을 참고로 적는다 (원가를 감춘 견적서에는 넣지 않음) */
    if (cols.indexOf('cost') >= 0) {
      var mrows = [];
      if (cols.indexOf('mart') >= 0) mrows.push('마트 ' + money(t.mart - t.cost) + '원');
      if (cols.indexOf('nh') >= 0) mrows.push('농협 ' + money(t.nh - t.cost) + '원');
      if (mrows.length) sum += '<p class="pr-note">예상 마진(참고) — ' + mrows.join(' · ') + '</p>';
    }

    printBox(head + '<h1>' + (esc(Q.cur.cust || '') ? esc(Q.cur.cust) + ' 견적서' : '상품 견적서') + '</h1>' + info + body + sum +
      '<p class="pr-note">단가는 경덕농수산 상품단가표(경덕 시트)로 계산했습니다 — 원가 = 매입원가×중량+포장비, ' +
      '마트납품가 · 농협납품가. 매입원가가 바뀌면 같은 견적서의 금액도 함께 바뀝니다.</p>');
  }

  /* ═════════ 바코드 스캔 ═════════ */
  function scanEl(id) { return document.getElementById(id); }
  function scanMsg(txt) { var m = scanEl('qs-msg'); if (m) m.textContent = txt || ''; }
  function scanHits(code, hits) {
    var head = scanEl('qs-hitshead'), box = scanEl('qs-hits');
    if (!box) return;
    if (!hits.length) {
      head.hidden = true;
      box.innerHTML = '<p class="note">바코드 <b>' + esc(code) + '</b> 품목이 단가표에 없습니다.<br>' +
        '전체품목 탭에서 먼저 확인하거나, 가까운 품명으로 검색해 담아 주세요.</p>';
      if (scanEl('qscan').hidden) {
        $('#q-q').value = code;
        renderSuggest();
        closeScan();
      }
      return;
    }
    head.hidden = false;
    box.innerHTML = hits.slice ? hitsListHTML(hits) : '';
    if (scanEl('qscan').hidden) { $('#qscan').hidden = false; document.body.style.overflow = 'hidden'; }
    scanMsg('품목을 고르면 견적서에 담깁니다');
  }
  /* ZXing 파일 — 끝 슬래시가 없어도 같은 폴더에서 찾는다 */
  function zxSrcs() {
    var out = [];
    try {
      var p = String(location.pathname || '/').replace(/index\.html?$/i, '');
      if (p.charAt(p.length - 1) !== '/') p += '/';
      out.push(p + 'vendor/zxing.min.js');
    } catch (e) {}
    out.push('/price-manager/vendor/zxing.min.js');
    out.push('https://hanseong1007.github.io/price-manager/vendor/zxing.min.js');
    var uniq = [];
    for (var i = 0; i < out.length; i++) if (out[i] && uniq.indexOf(out[i]) === -1) uniq.push(out[i]);
    return uniq;
  }
  function zxReady() { return !!(window.ZXing && window.ZXing.MultiFormatReader); }
  function ensureZX() {
    if (zxReady()) return Promise.resolve(true);
    if (SCAN.zxLoading) return SCAN.zxLoading;
    SCAN.zxLoading = new Promise(function (res) {
      var srcs = zxSrcs(), i = 0;
      function done(ok) { SCAN.zxLoading = null; res(ok); }
      function next() {
        if (i >= srcs.length) return done(zxReady());
        var s = document.createElement('script');
        s.src = srcs[i++];
        s.async = true;
        s.onload = function () { if (zxReady()) return done(true); next(); };
        s.onerror = function () { next(); };
        document.head.appendChild(s);
      }
      next();
    });
    return SCAN.zxLoading;
  }
  function zxReader() {
    if (SCAN.zxReader) return SCAN.zxReader;
    var Z = window.ZXing;
    if (!Z || !Z.MultiFormatReader) return null;
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, ZX_FORMATS.map(function (n) { return Z.BarcodeFormat[n]; })
      .filter(function (v) { return v != null; }));
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    var r = new Z.MultiFormatReader();
    r.setHints(hints);
    SCAN.zxReader = r; SCAN.zxHints = hints;
    return r;
  }
  function zxDecodeCanvas(cv) {
    var Z = window.ZXing, r = zxReader();
    if (!Z || !r || !cv) return '';
    try {
      var lum = new Z.HTMLCanvasElementLuminanceSource(cv);
      var bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(lum));
      var res = r.decode(bmp, SCAN.zxHints);
      return res ? String(res.getText() || '').replace(/\s+/g, '') : '';
    } catch (e) { return ''; }
  }
  function grab(v, max) {
    var cv = SCAN.canvas;
    if (!cv) cv = SCAN.canvas = document.createElement('canvas');
    var sc = Math.min(1, (max || 1100) / Math.max(v.videoWidth || 1, v.videoHeight || 1));
    cv.width = Math.max(1, Math.round((v.videoWidth || 1) * sc));
    cv.height = Math.max(1, Math.round((v.videoHeight || 1) * sc));
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try { ctx.drawImage(v, 0, 0, cv.width, cv.height); } catch (e) { return null; }
    return cv;
  }
  function prepEngine() {
    if (SCAN.detector) return Promise.resolve('native');
    if (SCAN.engine === 'zx' && zxReady()) return Promise.resolve('zx');
    if (window.BarcodeDetector) {
      try {
        SCAN.detector = new window.BarcodeDetector({ formats: BC_FORMATS });
        return Promise.resolve('native');
      } catch (e) {
        try { SCAN.detector = new window.BarcodeDetector(); } catch (e2) { SCAN.detector = null; }
        if (SCAN.detector) return Promise.resolve('native');
      }
    }
    scanMsg('바코드 인식기를 준비하는 중…');
    return ensureZX().then(function (ok) {
      SCAN.engine = ok ? 'zx' : 'none';
      return SCAN.engine;
    });
  }
  function detectFromVideo(v) {
    if (SCAN.detector) {
      return Promise.resolve(SCAN.detector.detect(v)).then(function (codes) {
        return (codes && codes.length && codes[0].rawValue) ? String(codes[0].rawValue) : '';
      }, function () { return ''; });
    }
    if (zxReady()) {
      var cv = grab(v, 1100);
      return Promise.resolve(cv ? zxDecodeCanvas(cv) : '');
    }
    return Promise.resolve('');
  }
  function loop() {
    if (!SCAN.on) return;
    var v = scanEl('qs-video');
    if (v && v.readyState >= 2 && !SCAN.busy) {
      SCAN.busy = true;
      detectFromVideo(v).then(function (code) {
        SCAN.busy = false;
        if (code) onCode(code);
      }, function () { SCAN.busy = false; });
    }
    SCAN.timer = setTimeout(loop, 280);
  }
  function onCode(code) {
    var c = digits(code);
    var now = Date.now();
    if (!c) return;
    if (c === SCAN.code && now - SCAN.at < 2600) return;
    SCAN.code = c; SCAN.at = now;
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
    var hits = hitsByCode(c);
    if (hits.length === 1) {
      addItem(hits[0], 1);
      scanMsg('담았습니다 · ' + hits[0].nm);
      return;
    }
    scanHits(c, hits);
  }
  function openScan() {
    var sheet = $('#qscan');
    if (!sheet) return;
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
    SCAN.code = ''; SCAN.at = 0;
    if (scanEl('qs-hits')) scanEl('qs-hits').innerHTML = '';
    if (scanEl('qs-hitshead')) scanEl('qs-hitshead').hidden = true;
    SCAN.on = true;
    scanMsg('카메라를 켜는 중…');
    prepEngine().then(function (engine) {
      if (engine === 'none') {
        scanMsg('이 브라우저에서는 카메라 바코드 인식을 쓸 수 없습니다 · 사진으로 읽기나 번호 입력을 써 주세요');
        return;
      }
      startCamera();
    });
  }
  function startCamera() {
    var v = scanEl('qs-video');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanMsg('이 브라우저는 카메라를 열 수 없습니다 · 사진으로 읽기나 번호 입력을 써 주세요');
      return;
    }
    var req;
    try {
      req = navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch (e) { scanMsg('카메라를 열지 못했습니다 · 사진으로 읽기나 번호 입력을 써 주세요'); return; }
    req.then(function (stream) {
      SCAN.stream = stream;
      if (v) {
        v.srcObject = stream;
        var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
      }
      scanMsg('바코드를 네모 안에 맞춰 주세요');
      if (SCAN.timer) clearTimeout(SCAN.timer);
      loop();
    }, function (err) {
      var n = (err && err.name) || '';
      var msg = '카메라를 열지 못했습니다 · 사진으로 읽기나 번호 입력을 써 주세요';
      if (n === 'NotAllowedError' || n === 'SecurityError') msg = '카메라 권한이 꺼져 있습니다 · 주소창의 자물쇠에서 카메라를 허용해 주세요';
      else if (n === 'NotFoundError' || n === 'OverconstrainedError') msg = '이 기기에서 카메라를 찾지 못했습니다 · 사진으로 읽기를 써 주세요';
      else if (n === 'NotReadableError') msg = '다른 앱이 카메라를 쓰고 있습니다 · 그 앱을 닫고 다시 열어 주세요';
      scanMsg(msg);
    });
  }
  function closeScan() {
    SCAN.on = false;
    if (SCAN.timer) { clearTimeout(SCAN.timer); SCAN.timer = null; }
    if (SCAN.stream) {
      try { SCAN.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      SCAN.stream = null;
    }
    var v = scanEl('qs-video');
    if (v) { try { v.pause(); } catch (e) {} v.srcObject = null; }
    var sheet = $('#qscan');
    if (sheet && !sheet.hidden) { sheet.hidden = true; document.body.style.overflow = ''; }
  }
  /* 사진 한 장에서 바코드 읽기 */
  function readPhoto(file) {
    if (!file) return;
    scanMsg('사진에서 바코드를 찾는 중…');
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas');
      var sc = Math.min(1, 1400 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      cv.width = Math.max(1, Math.round((img.naturalWidth || 1) * sc));
      cv.height = Math.max(1, Math.round((img.naturalHeight || 1) * sc));
      var ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) { scanMsg('사진을 읽지 못했습니다'); URL.revokeObjectURL(url); return; }
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var step = SCAN.detector
        ? SCAN.detector.detect(cv).then(function (codes) {
            return (codes && codes.length && codes[0].rawValue) ? String(codes[0].rawValue) : '';
          }, function () { return zxReady() ? zxDecodeCanvas(cv) : ''; })
        : Promise.resolve(zxReady() ? zxDecodeCanvas(cv) : '');
      step.then(function (code) {
        if (!code) { scanMsg('사진에서 바코드를 읽지 못했습니다 · 바코드가 크게 보이게 다시 찍어 주세요'); return; }
        scanMsg('바코드 ' + digits(code));
        onCode(code);
      });
    };
    img.onerror = function () { scanMsg('사진을 열지 못했습니다'); URL.revokeObjectURL(url); };
    img.src = url;
  }

  /* ═════════ 이벤트 ═════════ */
  function wire() {
    if (!$('#v-quote')) return;

    /* 견적서 머리 (거래처·일자·비고) */
    if ($('#q-cust')) $('#q-cust').addEventListener('input', function () {
      ensure(); Q.cur.cust = this.value; touch(); renderSum();
    });
    if ($('#q-date')) $('#q-date').addEventListener('change', function () {
      ensure(); Q.cur.date = this.value || today(); touch();
    });
    if ($('#q-note')) $('#q-note').addEventListener('input', function () {
      ensure(); Q.cur.note = this.value; touch();
    });
    if ($('#q-printmode')) $('#q-printmode').addEventListener('change', function () {
      ensure(); Q.cur.print = this.value; touch();
    });

    /* 금액 기준 체크박스 (원가 · 마트 · 농협) — 여러 개 켜도 되고, 다 끄지는 않는다 */
    if ($('#q-cols')) $('#q-cols').addEventListener('change', function (e) {
      var inp = e.target.closest('input[data-col]');
      if (!inp) return;
      ensure();
      if (!inp.checked && colsOf(Q.cur).length <= 1) {
        inp.checked = true;
        toast('금액 기준은 한 가지 이상 켜 두세요', true);
        return;
      }
      var box = $('#q-cols');
      var on = [];
      COL_ORDER.forEach(function (k) {
        var el = box.querySelector('input[data-col="' + k + '"]');
        if (el && el.checked) on.push(k);
      });
      setCols(on);
    });

    /* 검색 */
    if ($('#q-q')) $('#q-q').addEventListener('input', C.debounce(function () {
      if ($('#q-clr')) $('#q-clr').hidden = !this.value;
      renderSuggest();
    }, 130));
    if ($('#q-clr')) $('#q-clr').onclick = function () {
      $('#q-q').value = ''; this.hidden = true; $('#q-sug').hidden = true;
    };
    if ($('#q-sug')) $('#q-sug').onclick = function (e) {
      var b = e.target.closest('button[data-add]');
      if (!b) return;
      addById(b.dataset.add, 1);
      $('#q-sug').hidden = true;
      $('#q-q').value = '';
      if ($('#q-clr')) $('#q-clr').hidden = true;
    };
    document.addEventListener('click', function (e) {
      if ($('#q-sug') && !e.target.closest('#q-sug') && !e.target.closest('#q-q')) $('#q-sug').hidden = true;
    });

    /* 바코드 번호 입력 */
    var bcIn = $('#q-bc');
    function bcSubmit() {
      if (!bcIn) return;
      var v = bcIn.value;
      if (!digits(v)) return toast('바코드 번호를 넣어 주세요', true);
      var ok = addByCode(v);
      if (ok) bcIn.value = '';
      bcIn.select();
    }
    if (bcIn) bcIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); bcSubmit(); }
    });
    if ($('#q-bc-add')) $('#q-bc-add').onclick = bcSubmit;

    /* 목록 조작 (수량·삭제) */
    if ($('#q-list')) {
      $('#q-list').addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var d = b.dataset;
        if (d.inc != null) { var i = +d.inc; if (Q.cur.lines[i]) { Q.cur.lines[i].qty = (Number(Q.cur.lines[i].qty) || 0) + 1; touch(); paintRow(i); } return; }
        if (d.dec != null) {
          var j = +d.dec; var l = Q.cur.lines[j];
          if (!l) return;
          l.qty = Math.max(0, (Number(l.qty) || 0) - 1);
          touch(); paintRow(j);
          return;
        }
        if (d.rm != null) {
          var k = +d.rm;
          if (!Q.cur.lines[k]) return;
          Q.cur.lines.splice(k, 1);
          touch(); render();
        }
      });
      $('#q-list').addEventListener('input', function (e) {
        var inp = e.target.closest('input[data-qty]');
        if (!inp) return;
        var i = +inp.dataset.qty, l = Q.cur.lines[i];
        if (!l) return;
        var v = parseInt(String(inp.value).replace(/[^0-9]/g, ''), 10);
        l.qty = isNaN(v) ? 0 : v;
        touch(); paintRow(i);
      });
      $('#q-list').addEventListener('change', function (e) {
        var inp = e.target.closest('input[data-qty]');
        if (!inp) return;
        var i = +inp.dataset.qty, l = Q.cur.lines[i];
        if (!l) return;
        if (!(Number(l.qty) > 0)) l.qty = 1;
        inp.value = l.qty;
        touch(); paintRow(i);
      });
    }

    /* 인쇄 · 저장 */
    if ($('#q-print')) $('#q-print').onclick = printQuote;
    if ($('#q-save')) $('#q-save').onclick = saveDoc;
    if ($('#q-new')) $('#q-new').onclick = newQuote;
    if ($('#q-open')) $('#q-open').onclick = function () {
      ensure(); renderSaved();
      $('#qsaved').hidden = false; document.body.style.overflow = 'hidden';
    };
    if ($('#qsv-back')) $('#qsv-back').onclick = closeSaved;
    if ($('#qsv-list')) $('#qsv-list').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.load) loadDoc(b.dataset.load);
      else if (b.dataset.del) delDoc(b.dataset.del);
    });

    /* 스캔 */
    if ($('#q-scan')) $('#q-scan').onclick = openScan;
    if ($('#qs-back')) $('#qs-back').onclick = closeScan;
    if ($('#qs-photo')) $('#qs-photo').onclick = function () {
      var f = scanEl('qs-file'); if (f) { f.value = ''; f.click(); }
    };
    if ($('#qs-file')) $('#qs-file').onchange = function () {
      var f = this.files && this.files[0];
      if (f) readPhoto(f);
    };
    if ($('#qs-type')) $('#qs-type').onclick = function () {
      closeScan();
      if ($('#q-bc')) { $('#q-bc').focus(); $('#q-bc').select(); }
    };
    if ($('#qs-hits')) $('#qs-hits').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-hit]');
      if (!b) return;
      addById(b.dataset.hit, 1);
      closeScan();
    });
    if ($('#q-pick')) $('#q-pick').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-hit]');
      if (!b) return;
      addById(b.dataset.hit, 1);
      hidePick();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('#qscan') && !$('#qscan').hidden) { closeScan(); return; }
      if ($('#qsaved') && !$('#qsaved').hidden) closeSaved();
    });
  }
  function closeSaved() {
    var s = $('#qsaved');
    if (s && !s.hidden) { s.hidden = true; document.body.style.overflow = ''; }
  }

  window.PMQuote = {
    init: function (state, hooks) { S = state; H = hooks || {}; ensure(); },
    render: render,
    wire: wire,
    addById: addById,
    addByCode: addByCode,
    state: function () { return S && S.quote; },
    totals: totals,
    lineNums: lineNums,
    cols: function () { return (Q && Q.cur) ? colsOf(Q.cur) : ['mart']; },
    setCols: setCols,
    print: printQuote,
    stopScan: closeScan
  };
})();
