/* 경덕농수산 상품단가표 — 원가 계산기 (자재·원물 마스터 · 제품 레시피 원가)
   · 자재 매입가(면세/과세)를 넣으면 부가세 제외 단가와 g·EA당 단가를 자동 환산
   · 제품 레시피에 자재·투입량을 넣으면 항목별 원가·비중·총원가·원가율·예상 마진 실시간 계산
   · 자재 매입가를 고치면 이 자재를 쓰는 모든 레시피가 바로 다시 계산됨 (계산은 저장값이 아니라 항상 마스터에서) */
(function () {
  'use strict';
  var C = window.PMCore;
  var $ = C.$, $$ = C.$$, esc = C.esc, nfmt = C.nfmt, pct = C.pct;

  var S = null, H = {};
  var CUR = { seg: 'mat', rec: null, mat: null };
  var PICK = { mode: null, opt: {} };
  var VAT = 1.1;

  /* ═════════ 유틸 ═════════ */
  function num(v) { var n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? null : n; }
  function money(v) { return (v == null || isNaN(v)) ? '-' : Math.round(v).toLocaleString('ko-KR'); }
  function dec(v, d) {
    if (v == null || isNaN(v)) return '-';
    var p = Math.pow(10, d == null ? 1 : d);
    return (Math.round(v * p) / p).toLocaleString('ko-KR');
  }
  function fx(v, d) { /* 소수 자릿수를 항상 채워 보여 준다 (74.0% · 15.00원/g) */
    if (v == null || isNaN(v)) return '-';
    return Number(v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(m, e) { if (H.toast) H.toast(m, e); }
  function ask(t, x, ok, bad) { return H.ask ? H.ask(t, x, ok, bad) : Promise.resolve(false); }
  function persist() { if (H.persist) H.persist(); }
  function moneyField(el) {
    if (!el) return;
    el.addEventListener('input', function () {
      var raw = this.value.replace(/[^0-9]/g, '');
      this.value = raw ? Number(raw).toLocaleString('en-US') : '';
    });
  }

  /* ═════════ 자료 ═════════ */
  function ensure() {
    if (!S.cost || typeof S.cost !== 'object') S.cost = { mats: {}, recipes: {} };
    if (!S.cost.mats || typeof S.cost.mats !== 'object') S.cost.mats = {};
    if (!S.cost.recipes || typeof S.cost.recipes !== 'object') S.cost.recipes = {};
    return S.cost;
  }
  function mats() { ensure(); return S.cost.mats; }
  function recipes() { ensure(); return S.cost.recipes; }
  function matGet(id) { var m = mats()[id]; return (m && !m._del) ? m : null; }
  function recGet(id) { var r = recipes()[id]; return (r && !r._del) ? r : null; }
  function matList() { var o = mats(); return Object.keys(o).map(function (k) { return o[k]; }).filter(function (m) { return m && !m._del; }); }
  function recList() { var o = recipes(); return Object.keys(o).map(function (k) { return o[k]; }).filter(function (r) { return r && !r._del; }); }

  /* ═════════ 자재 단가 계산 ═════════ */
  function matNet(m) { /* 부가세 제외 순수 매입단가 */
    if (!m || m.price == null) return null;
    return m.tax === '과세' ? m.price / VAT : m.price;
  }
  function matGrams(m) {
    if (!m || !m.qty) return null;
    if (m.unit === 'kg') return m.qty * 1000;
    if (m.unit === 'g') return m.qty;
    return null;
  }
  function matPerG(m) { var g = matGrams(m), n = matNet(m); return (g && n != null) ? n / g : null; }
  function matPerEA(m) { var n = matNet(m); return (m && m.unit === 'EA' && n != null && m.qty) ? n / m.qty : null; }
  function matUnitPrice(m) {
    if (!m) return '-';
    if (m.unit === 'EA') { var e = matPerEA(m); return e == null ? '-' : fx(e, 1) + '원/EA'; }
    var g = matPerG(m); return g == null ? '-' : fx(g, 2) + '원/g';
  }

  /* ═════════ 레시피 원가 계산 ═════════ */
  function lineGrams(line) { return line.u === 'kg' ? (line.v || 0) * 1000 : (line.v || 0); }
  function lineCost(line) {
    var m = matGet(line.matId);
    if (!m || line.v == null) return null;
    if (m.unit === 'EA') { var e = matPerEA(m); return e == null ? null : e * line.v; }
    var g = matPerG(m);
    return g == null ? null : g * lineGrams(line);
  }
  function calcRecipe(r) {
    r = r || {};
    var lines = [], total = 0, okAll = true;
    (r.lines || []).forEach(function (l) {
      var m = matGet(l.matId);
      var c = lineCost(l);
      if (c == null) okAll = false; else total += c;
      lines.push({ l: l, m: m, cost: c });
    });
    var outKg = null;
    if (r.outQty) outKg = r.outUnit === 'g' ? r.outQty / 1000 : (r.outUnit === 'kg' ? r.outQty : null);
    var net = (r.price == null) ? null : (r.vat === false ? r.price : r.price / VAT);
    var rate = (net && net > 0) ? total / net * 100 : null;
    var margin = net != null ? net - total : null;
    var marginRate = (net && net > 0 && margin != null) ? margin / net * 100 : null;
    lines.forEach(function (x) { x.share = total ? (x.cost || 0) / total * 100 : null; });
    return {
      lines: lines, total: total, complete: okAll && (r.lines || []).length > 0,
      outKg: outKg, costPerKg: outKg ? total / outKg : null,
      net: net, rate: rate, margin: margin, marginRate: marginRate
    };
  }
  function rateState(rate, margin) {
    if (rate == null || margin == null) return { k: 'warn', t: '계산 중' };
    if (margin < 0) return { k: 'bad', t: '적자' };
    if (rate > 85) return { k: 'bad', t: '위험' };
    if (rate > 70) return { k: 'warn', t: '주의' };
    return { k: 'ok', t: '적정' };
  }

  /* ═════════ 화면 — 자재 목록 ═════════ */
  function render() {
    ensure();
    if (!$('#v-cost')) return;
    setSeg(CUR.seg);
    renderMats();
    renderRecipes();
  }
  function setSeg(k) {
    CUR.seg = k;
    $$('#cost-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.cs === k); });
    if ($('#cs-mat')) $('#cs-mat').hidden = k !== 'mat';
    if ($('#cs-rec')) $('#cs-rec').hidden = k !== 'rec';
  }
  function renderMats() {
    var q = (($('#cs-q') && $('#cs-q').value) || '').trim().toLowerCase();
    var kind = $('#cs-kind') ? $('#cs-kind').value : '';
    var all = matList();
    var list = all.filter(function (m) {
      if (kind && m.kind !== kind) return false;
      if (!q) return true;
      return String(m.nm || '').toLowerCase().indexOf(q) >= 0 || String(m.note || '').toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) {
      return String(a.kind || '').localeCompare(String(b.kind || '')) || String(a.nm || '').localeCompare(String(b.nm || ''), 'ko');
    });
    $('#cs-stat').innerHTML = '자재 <b>' + nfmt(all.length) + '</b>종 · 레시피 <b>' + nfmt(recList().length) + '</b>개' +
      (list.length !== all.length ? ' · 검색 <b>' + nfmt(list.length) + '</b>종' : '');
    $('#cs-list').innerHTML = list.map(function (m) {
      return '<button class="mcard" data-m="' + esc(m.id) + '" type="button">' +
        '<span class="nm">' + esc(m.nm || '(이름 없음)') + '</span>' +
        '<span class="sub">' + esc(m.kind || '원물') + ' · 매입 ' + money(m.price) + '원 / ' + dec(m.qty, 2) + esc(m.unit || 'kg') +
        ' · ' + esc(m.tax || '면세') + '</span>' +
        '<span class="pr">' + esc(matUnitPrice(m)) + '</span></button>';
    }).join('') || '<p class="more">' + (all.length ? '찾는 자재가 없습니다'
      : '아직 등록한 자재가 없습니다.<br><b>＋ 자재 등록</b>으로 하나씩 넣거나 <b>✨ 예시 불러오기</b>로 바로 시작해 보세요.') + '</p>';
  }

  /* ═════════ 화면 — 레시피 목록 ═════════ */
  function renderRecipes() {
    var list = recList().sort(function (a, b) { return (Number(b._t) || 0) - (Number(a._t) || 0); });
    $('#cr-list').innerHTML = list.map(function (r) {
      var v = calcRecipe(r);
      var st = rateState(v.rate, v.margin);
      return '<button class="rcard" data-r="' + esc(r.id) + '" type="button">' +
        '<span class="rc-top"><b>' + esc(r.nm || '이름 없는 제품') + '</b><span class="st ' + st.k + '">' + st.t + '</span></span>' +
        '<span class="rc-sub">' + (r.outQty ? '산출 ' + dec(r.outQty, 2) + (r.outUnit === 'EA' ? '개' : esc(r.outUnit)) : '산출량 없음') +
        ' · 자재 ' + (r.lines || []).length + '가지 · 판매가 ' + money(r.price) + '원' + (r.vat === false ? ' (부가세 별도)' : ' (부가세 포함)') + '</span>' +
        '<span class="rc-nums"><span><i>총 원가</i><b>' + money(v.total) + '</b>원</span>' +
        '<span><i>원가율</i><b class="' + st.k + '">' + (v.rate == null ? '-' : fx(v.rate, 1) + '%') + '</b></span>' +
        '<span><i>마진</i><b class="' + (v.margin != null && v.margin < 0 ? 'bad' : '') + '">' + money(v.margin) + '</b>원</span></span></button>';
    }).join('') || '<p class="more">아직 제품 레시피가 없습니다.<br><b>＋ 제품 만들기</b>로 첫 제품을 만들거나 <b>✨ 예시(볶음땅콩 1kg)</b>를 눌러 보세요.</p>';
  }

  /* ═════════ 자재 등록·수정 ═════════ */
  function openMat(id) {
    ensure();
    CUR.mat = id || null;
    var m = id ? matGet(id) : null;
    $('#m-title').textContent = m ? m.nm : '자재 등록';
    $('#m-sub').textContent = m ? '매입가를 고치면 이 자재를 쓰는 레시피 원가가 바로 바뀝니다'
      : '매입가를 넣으면 g·EA당 단가를 자동으로 계산합니다';
    $('#m-kind').value = m ? (m.kind || '원물') : '원물';
    $('#m-nm').value = m ? (m.nm || '') : '';
    $('#m-qty').value = (m && m.qty != null) ? m.qty : '1';
    $('#m-unit').value = m ? (m.unit || 'kg') : 'kg';
    $('#m-price').value = (m && m.price != null) ? nfmt(m.price) : '';
    $('#m-tax').value = m ? (m.tax || '면세') : '면세';
    $('#m-note').value = m ? (m.note || '') : '';
    $('#m-del').hidden = !m;
    paintMatCalc();
    $('#msheet').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeMat() { $('#msheet').hidden = true; document.body.style.overflow = ''; CUR.mat = null; }
  function matFromForm() {
    return {
      kind: $('#m-kind').value, nm: ($('#m-nm').value || '').trim(),
      qty: num($('#m-qty').value), unit: $('#m-unit').value,
      price: num($('#m-price').value), tax: $('#m-tax').value, note: ($('#m-note').value || '').trim()
    };
  }
  function paintMatCalc() {
    var m = matFromForm();
    var el = $('#m-calc');
    if (!el) return;
    if (m.price == null || m.qty == null || !m.nm) {
      el.innerHTML = '품목명·매입 중량·매입가를 넣으면 <b>부가세 제외 단가</b>와 <b>g·EA당 단가</b>가 자동으로 나옵니다.';
      return;
    }
    var net = matNet(m);
    el.innerHTML = '부가세 제외 매입단가 <b>' + money(net) + '원</b>' +
      (m.tax === '과세' ? ' <span class="mut">(매입가 ÷ 1.1)</span>' : ' <span class="mut">(면세 그대로)</span>') + ' · ' +
      (m.unit === 'EA' ? '<b>' + fx(matPerEA(m), 1) + '원</b>/EA'
        : '<b>' + fx(matPerG(m), 2) + '원</b>/g <span class="mut">(총 ' + fx(matGrams(m), 0) + 'g)</span>');
  }
  function saveMat() {
    var f = matFromForm();
    if (!f.nm) return toast('품목명을 넣어 주세요', true);
    if (f.qty == null || f.qty <= 0) return toast('매입 중량(수량)을 넣어 주세요', true);
    if (f.price == null) return toast('매입가를 넣어 주세요', true);
    ensure();
    var id = CUR.mat;
    if (!id) { id = uid('m'); mats()[id] = { id: id }; }
    Object.assign(mats()[id], f, { _t: Date.now() });
    delete mats()[id]._del;
    persist();
    render(); closeMat();
    if (CUR.rec && $('#csheet') && !$('#csheet').hidden) { paintLines(); paintSummary(); }
    toast(f.nm + ' 자재를 저장했습니다');
  }
  function delMat() {
    var id = CUR.mat; if (!id) return;
    var m = matGet(id); if (!m) return;
    var used = recList().filter(function (r) { return (r.lines || []).some(function (l) { return l.matId === id; }); });
    ask('자재 삭제', '<b>' + esc(m.nm) + '</b> 을(를) 지울까요?' +
      (used.length ? '<br>이 자재를 쓰는 레시피 ' + used.length + '개에서도 빠집니다.' : ''), '삭제', true).then(function (ok) {
      if (!ok) return;
      mats()[id] = { id: id, _del: 1, _t: Date.now() };
      persist(); render(); closeMat();
      if (CUR.rec && !$('#csheet').hidden) { paintLines(); paintSummary(); }
      toast('삭제했습니다');
    });
  }

  /* ═════════ 레시피 상세 ═════════ */
  function openRec(id) {
    ensure();
    var r = id ? recGet(id) : null;
    if (!r) {
      var nid = uid('r');
      recipes()[nid] = { id: nid, nm: '', price: null, vat: true, outQty: 1000, outUnit: 'g', lines: [], _t: Date.now() };
      CUR.rec = nid;
      persist();
    } else {
      CUR.rec = id;
    }
    r = recGet(CUR.rec);
    $('#cr-title').textContent = r.nm || '새 제품';
    $('#cr-nm').value = r.nm || '';
    $('#cr-price').value = (r.price == null) ? '' : nfmt(r.price);
    $('#cr-vat').value = r.vat === false ? 'exc' : 'inc';
    $('#cr-out').value = (r.outQty == null) ? '' : r.outQty;
    $('#cr-unit').value = r.outUnit || 'g';
    $('#csheet').hidden = false;
    document.body.style.overflow = 'hidden';
    paintLines(); paintRecHead(); paintSummary();
  }
  function closeRec() {
    var r = recGet(CUR.rec);
    if (r && !String(r.nm || '').trim() && !(r.lines || []).length) {
      /* 이름도 자재도 없이 닫은 새 레시피는 남기지 않는다 */
      delete recipes()[CUR.rec];
      persist(); renderRecipes();
    }
    $('#csheet').hidden = true;
    document.body.style.overflow = '';
    CUR.rec = null;
  }
  function paintRecHead() {
    var r = recGet(CUR.rec); if (!r) return;
    $('#cr-title').textContent = r.nm || '새 제품';
    $('#cr-sub').textContent = '자재 ' + (r.lines || []).length + '가지 · 매입가가 바뀌면 원가도 바로 다시 계산됩니다';
    $('#cr-linecnt').textContent = (r.lines || []).length + '가지';
  }
  function paintLines() {
    var r = recGet(CUR.rec); if (!r) return;
    var v = calcRecipe(r);
    var html = (r.lines || []).map(function (l, i) {
      var row = v.lines[i] || {};
      var m = row.m;
      var unitSel;
      if (m && m.unit === 'EA') unitSel = '<span class="u">EA</span>';
      else unitSel = '<select data-u="' + i + '"><option value="g"' + (l.u !== 'kg' ? ' selected' : '') + '>g</option>' +
        '<option value="kg"' + (l.u === 'kg' ? ' selected' : '') + '>kg</option></select>';
      return '<div class="rline' + (m ? '' : ' miss') + '" data-i="' + i + '">' +
        '<div class="rl-top"><b>' + (m ? esc(m.nm) : (l.matId ? '지워진 자재 · 다시 골라 주세요' : '자재를 골라 주세요')) + '</b>' +
        (m ? '<span class="tag gray">' + esc(m.kind || '원물') + '</span>' : '') +
        '<button class="rm" type="button" data-rm="' + i + '" aria-label="빼기">✕</button></div>' +
        '<div class="rl-in"><input data-v="' + i + '" type="text" inputmode="decimal" value="' + (l.v == null ? '' : l.v) + '">' +
        unitSel +
        '<span class="c"><span data-c="' + i + '">' + (row.cost == null ? '-' : money(row.cost) + '원') + '</span>' +
        ' <em data-s="' + i + '">' + (row.share == null ? '-' : fx(row.share, 1) + '%') + '</em></span></div>' +
        '<div class="rl-bar"><i style="width:' + (row.share == null ? 0 : Math.max(0, Math.min(100, row.share))) + '%"></i></div></div>';
    }).join('');
    $('#cr-lines').innerHTML = html || '<p class="note">아직 자재가 없습니다. <b>＋ 자재 추가</b>를 눌러 원물·부자재·포장재를 넣어 주세요.</p>';
    paintRecHead();
  }
  function paintLineNums() {
    var r = recGet(CUR.rec); if (!r) return;
    var v = calcRecipe(r);
    v.lines.forEach(function (x, i) {
      var c = $('#cr-lines [data-c="' + i + '"]');
      if (c) c.textContent = x.cost == null ? '-' : money(x.cost) + '원';
      var s = $('#cr-lines [data-s="' + i + '"]');
      if (s) s.textContent = x.share == null ? '-' : fx(x.share, 1) + '%';
      var bar = $('#cr-lines .rline[data-i="' + i + '"] .rl-bar i');
      if (bar) bar.style.width = (x.share == null ? 0 : Math.max(0, Math.min(100, x.share))) + '%';
    });
    paintSummary();
  }
  function paintSummary() {
    var r = recGet(CUR.rec); if (!r) return;
    var v = calcRecipe(r);
    var st = rateState(v.rate, v.margin);
    var el = $('#cr-sum');
    if (!el) return;
    el.innerHTML = '<div class="sumgrid">' +
      '<div><span>총 원가</span><b>' + money(v.total) + '<small>원</small></b></div>' +
      '<div class="hl"><span>원가율</span><b class="' + st.k + '">' + (v.rate == null ? '-' : fx(v.rate, 1) + '<small>%</small>') + '</b>' +
      '<em class="st ' + st.k + '">' + st.t + '</em></div>' +
      '<div><span>예상 마진</span><b class="' + (v.margin != null && v.margin < 0 ? 'bad' : '') + '">' + money(v.margin) + '<small>원</small></b></div>' +
      '<div><span>마진율</span><b>' + (v.marginRate == null ? '-' : fx(v.marginRate, 1) + '<small>%</small>') + '</b></div>' +
      '</div><div class="sumline">' +
      (v.net != null ? '판매가(부가세 제외) <b>' + money(v.net) + '원</b>' : '목표 판매가를 넣어 주세요') +
      (v.costPerKg != null ? ' · kg당 원가 <b>' + money(v.costPerKg) + '원</b>' : '') +
      '</div>';
  }
  function delRec() {
    var id = CUR.rec; if (!id) return;
    var r = recGet(id); if (!r) return;
    ask('레시피 삭제', '<b>' + esc(r.nm || '이름 없는 제품') + '</b> 레시피를 지울까요?<br>자재 마스터는 그대로 남습니다.', '삭제', true).then(function (ok) {
      if (!ok) return;
      recipes()[id] = { id: id, _del: 1, _t: Date.now() };
      persist();
      $('#csheet').hidden = true;
      document.body.style.overflow = '';
      CUR.rec = null;
      renderRecipes(); renderMats();
      toast('레시피를 삭제했습니다');
    });
  }

  /* ═════════ 고르기 시트 (자재 / 단가표 원물 / 반영할 품목) ═════════ */
  function openPick(mode, opt) {
    PICK = { mode: mode, opt: opt || {} };
    $('#cp-title').textContent = mode === 'mat' ? '자재 고르기' : (mode === 'pull' ? '단가표 원물 가져오기' : '단가표에 반영할 곳');
    $('#cp-sub').textContent = mode === 'price'
      ? (PICK.opt.kg != null ? '계산된 원가 ' + money(PICK.opt.kg) + '원/kg 을(를) 매입원가로 넣습니다' : '')
      : (mode === 'pull' ? '원물을 고르면 1kg 기준 매입가로 자재 등록' : '레시피에 넣을 자재를 고르세요');
    $('#cp-q').value = ''; $('#cp-clr').hidden = true;
    $('#cp-actions').innerHTML = (mode === 'mat' || mode === 'pull')
      ? '<button class="btn soft" id="cp-new" type="button">＋ 새 자재 등록</button>' : '';
    renderPick();
    $('#cpick').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closePick() { $('#cpick').hidden = true; document.body.style.overflow = ''; }
  function renderPick() {
    var q = (($('#cp-q') && $('#cp-q').value) || '').trim().toLowerCase();
    var html = '';
    if (PICK.mode === 'mat') {
      var ml = matList().filter(function (m) {
        return !q || String(m.nm || '').toLowerCase().indexOf(q) >= 0 || String(m.kind || '').indexOf(q) >= 0;
      });
      html = ml.map(function (m) {
        return '<button class="irow" data-pm="' + esc(m.id) + '" type="button">' +
          '<span class="l1"><b>' + esc(m.nm) + '</b><span class="tag gray">' + esc(m.kind || '원물') + '</span></span>' +
          '<span class="l2">매입 ' + money(m.price) + '원 / ' + dec(m.qty, 2) + esc(m.unit || 'kg') + ' · ' +
          esc(m.tax || '면세') + ' · ' + esc(matUnitPrice(m)) + '</span></button>';
      }).join('') || '<p class="more">' + (matList().length ? '찾는 자재가 없습니다' : '등록된 자재가 없습니다.<br><b>＋ 새 자재 등록</b>으로 먼저 넣어 주세요.') + '</p>';
    } else if (PICK.mode === 'pull' || PICK.mode === 'price') {
      var gs = (H.groups ? H.groups() : []).filter(function (g) { return !q || String(g.base || '').toLowerCase().indexOf(q) >= 0; })
        .sort(function (a, b) { return String(a.base).localeCompare(String(b.base), 'ko'); });
      if (PICK.mode === 'pull') {
        html = gs.slice(0, 80).map(function (g) {
          return '<button class="irow" data-pg="' + esc(g.base) + '" type="button">' +
            '<span class="l1"><b>' + esc(g.base) + '</b><span class="tag gray">' + g.n + '개 품목</span></span>' +
            '<span class="l2">지금 매입원가 ' + (g.rep == null ? '없음' : money(g.rep) + '원/kg') +
            (g.cat ? ' · ' + esc(g.cat) : '') + '</span></button>';
        }).join('');
        if (gs.length > 80) html += '<p class="more">' + nfmt(gs.length) + '개 중 80개 표시 · 검색으로 좁혀 주세요</p>';
      } else {
        html = gs.slice(0, 60).map(function (g) {
          return '<button class="irow" data-pgroup="' + esc(g.base) + '" type="button">' +
            '<span class="l1"><b>' + esc(g.base) + '</b><span class="tag">원물 · ' + g.n + '개 품목 함께</span></span>' +
            '<span class="l2">지금 ' + (g.rep == null ? '단가없음' : money(g.rep) + '원/kg') +
            ' → <b>' + money(PICK.opt.kg) + '원/kg</b></span></button>';
        }).join('');
        if (gs.length > 60) html += '<p class="more">원물 ' + nfmt(gs.length) + '개 중 60개 표시 · 검색으로 좁혀 주세요</p>';
        var its = q ? (S.items || []).filter(function (o) { return String(o.nm || '').toLowerCase().indexOf(q) >= 0; }).slice(0, 30) : [];
        if (its.length) {
          html += '<div class="slisthead"><span>품목 하나만 바꾸기</span><span>' + its.length + '개</span></div>';
          html += its.map(function (o) {
            return '<button class="irow" data-pitem="' + esc(o.id) + '" type="button">' +
              '<span class="l1"><b>' + esc(o.nm) + '</b></span>' +
              '<span class="l2">지금 매입 ' + money(o.kg) + '원/kg → <b>' + money(PICK.opt.kg) + '원/kg</b></span></button>';
          }).join('');
        }
      }
      if (!html) html = '<p class="more">해당하는 원물이 없습니다</p>';
    }
    $('#cp-list').innerHTML = html;
  }
  function pickMat(id) {
    var r = recGet(CUR.rec); if (!r) return;
    var m = matGet(id); if (!m) return;
    r.lines = r.lines || [];
    r.lines.push({ matId: id, v: m.unit === 'EA' ? 1 : 100, u: m.unit === 'EA' ? 'EA' : 'g' });
    r._t = Date.now(); persist();
    closePick(); paintLines(); paintSummary();
    toast(m.nm + ' 을(를) 넣었습니다 · 투입량을 고쳐 주세요');
  }
  function pullGroup(base) {
    var g = (H.groups ? H.groups() : []).filter(function (x) { return x.base === base; })[0];
    if (!g) return;
    var src = g.items.filter(function (o) { return o.kg != null; })[0] || g.items[0] || {};
    var found = matList().filter(function (m) { return m.nm === base; })[0];
    var id = found ? found.id : uid('m');
    mats()[id] = Object.assign({ id: id }, found || {}, {
      nm: base, kind: '원물', qty: 1, unit: 'kg', price: g.rep,
      tax: src.tax === '과세' ? '과세' : '면세',
      note: (found && found.note) || '단가표에서 가져옴', _t: Date.now()
    });
    persist(); closePick(); render();
    toast(base + ' 을(를) 자재로 ' + (found ? '매입가를 새로 맞췄습니다' : '등록했습니다') + ' (' + money(g.rep) + '원/kg)');
    if (CUR.rec && !$('#csheet').hidden) { paintLines(); paintSummary(); }
  }
  function finishApply(res, label) {
    if (!res || !res.n) return toast('반영할 품목을 찾지 못했습니다', true);
    closePick();
    toast(label + ' ' + res.n + '개 품목의 매입원가를 ' + money(PICK.opt.kg) + '원/kg으로 바꿨습니다 · 설정에서 되돌릴 수 있습니다');
  }
  function applyGroup(base) {
    var g = (H.groups ? H.groups() : []).filter(function (x) { return x.base === base; })[0];
    if (!g || !H.applyCost) return;
    finishApply(H.applyCost({ base: base }, PICK.opt.kg, base, g.rep), base);
  }
  function applyItem(id) {
    var o = S.byId && S.byId[id]; if (!o || !H.applyCost) return;
    finishApply(H.applyCost({ id: id }, PICK.opt.kg, o.nm, o.kg), o.nm);
  }

  /* ═════════ 예시 자료 ═════════ */
  function loadSample() {
    ensure();
    function putMat(nm, kind, qty, unit, price, tax, note) {
      var found = matList().filter(function (m) { return m.nm === nm; })[0];
      var id = found ? found.id : uid('m');
      mats()[id] = Object.assign({ id: id }, found || {}, {
        nm: nm, kind: kind, qty: qty, unit: unit, price: price, tax: tax,
        note: note || '예시 · 실제 매입가로 고쳐 쓰세요', _t: Date.now()
      });
      return id;
    }
    var peanut = putMat('볶음땅콩', '원물', 1, 'kg', 12000, '면세');
    var bag = putMat('지퍼백 100매', '포장재', 100, 'EA', 3000, '과세');
    var label = putMat('라벨스티커 100매', '포장재', 100, 'EA', 2000, '과세');
    var found = recList().filter(function (r) { return r.nm === '볶음땅콩 1kg'; })[0];
    var rid = found ? found.id : uid('r');
    recipes()[rid] = Object.assign({ id: rid }, found || {}, {
      nm: '볶음땅콩 1kg', price: 17900, vat: true, outQty: 1000, outUnit: 'g',
      lines: [
        { matId: peanut, v: 1000, u: 'g' },
        { matId: bag, v: 1, u: 'EA' },
        { matId: label, v: 1, u: 'EA' }
      ],
      _t: Date.now()
    });
    persist();
    render();
    setSeg('rec');
    openRec(rid);
    toast('예시를 불러왔습니다 · 매입가를 실제 값으로 고쳐 쓰세요');
  }

  /* ═════════ A4 인쇄 ═════════ */
  function printBox(html) {
    var box = $('#cost-print');
    if (!box) return;
    box.innerHTML = html;
    document.body.classList.add('printing');
    var done = function () {
      document.body.classList.remove('printing');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); setTimeout(done, 5000); }, 80);
  }
  function printHead(sub) {
    var d = new Date();
    return '<div class="pr-head"><div class="pr-brand"><b>경덕농수산</b><span>' + esc(sub) + '</span></div>' +
      '<div class="pr-date">' + d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일</div></div>';
  }
  function printRecipe(id) {
    var r = recGet(id); if (!r) return toast('인쇄할 레시피가 없습니다', true);
    var v = calcRecipe(r);
    var st = rateState(v.rate, v.margin);
    var rows = v.lines.map(function (x, i) {
      var l = r.lines[i], m = x.m;
      return '<tr><td>' + esc(m ? m.nm : '자재 없음') + '</td><td>' + esc(m ? (m.kind || '') : '') + '</td>' +
        '<td class="r">' + (l.v == null ? '-' : dec(l.v, 2) + (m && m.unit === 'EA' ? ' EA' : ' ' + esc(l.u || 'g'))) + '</td>' +
        '<td class="r">' + (m ? esc(matUnitPrice(m)) : '-') + '</td>' +
        '<td class="r">' + (x.cost == null ? '-' : money(x.cost)) + '</td>' +
        '<td class="r">' + (x.share == null ? '-' : fx(x.share, 1) + '%') + '</td></tr>';
    }).join('');
    printBox(printHead('제품 원가 계산서') +
      '<h1>' + esc(r.nm || '(이름 없음)') + '</h1>' +
      '<table class="pr-info"><tr><th>목표 판매가</th><td>' + money(r.price) + '원 (' + (r.vat === false ? '부가세 제외' : '부가세 포함') + ')</td>' +
      '<th>산출량</th><td>' + (r.outQty ? dec(r.outQty, 2) + (r.outUnit === 'EA' ? '개' : esc(r.outUnit)) : '-') + '</td></tr></table>' +
      '<table class="pr-tbl"><thead><tr><th>자재</th><th>유형</th><th class="r">투입량</th><th class="r">매입 단가</th><th class="r">원가</th><th class="r">비중</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<table class="pr-sum">' +
      '<tr><th>총 원가</th><td>' + money(v.total) + '원</td><th>원가율</th><td>' + (v.rate == null ? '-' : fx(v.rate, 1) + '% (' + st.t + ')') + '</td></tr>' +
      '<tr><th>판매가(부가세 제외)</th><td>' + money(v.net) + '원</td><th>예상 마진</th><td>' + money(v.margin) + '원' +
      (v.marginRate == null ? '' : ' (' + fx(v.marginRate, 1) + '%)') + '</td></tr>' +
      '<tr><th>kg당 원가</th><td>' + money(v.costPerKg) + '원</td><th>자재</th><td>' + v.lines.length + '가지</td></tr>' +
      '</table>' +
      '<p class="pr-note">자재 매입가는 자재 마스터에 등록된 값으로 계산했습니다. 매입가가 바뀌면 원가도 함께 바뀝니다. · 경덕농수산 상품단가표</p>');
  }
  function printList() {
    var list = recList();
    if (!list.length) return toast('인쇄할 레시피가 없습니다', true);
    var rows = list.map(function (r) {
      var v = calcRecipe(r), st = rateState(v.rate, v.margin);
      return '<tr><td>' + esc(r.nm || '(이름 없음)') + '</td>' +
        '<td class="r">' + (r.outQty ? dec(r.outQty, 2) + (r.outUnit === 'EA' ? '개' : esc(r.outUnit)) : '-') + '</td>' +
        '<td class="r">' + money(r.price) + '</td><td class="r">' + money(v.total) + '</td>' +
        '<td class="r">' + (v.rate == null ? '-' : fx(v.rate, 1) + '%') + '</td>' +
        '<td class="r">' + money(v.margin) + '</td><td class="r">' + st.t + '</td></tr>';
    }).join('');
    printBox(printHead('제품 원가 요약') + '<h1>제품별 원가·마진 요약</h1>' +
      '<table class="pr-tbl"><thead><tr><th>제품</th><th class="r">산출량</th><th class="r">판매가</th><th class="r">총 원가</th><th class="r">원가율</th><th class="r">마진</th><th class="r">판정</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="pr-note">경덕농수산 상품단가표 · ' + list.length + '개 제품</p>');
  }

  /* ═════════ 이벤트 ═════════ */
  function wire() {
    if (!$('#v-cost')) return;
    $('#cost-seg').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      setSeg(b.dataset.cs);
    };

    /* 자재 */
    $('#cs-q').oninput = C.debounce(function () {
      $('#cs-clr').hidden = !$('#cs-q').value;
      renderMats();
    }, 140);
    $('#cs-clr').onclick = function () { $('#cs-q').value = ''; this.hidden = true; renderMats(); };
    $('#cs-kind').onchange = renderMats;
    $('#cs-list').onclick = function (e) {
      var b = e.target.closest('.mcard'); if (!b) return;
      openMat(b.dataset.m);
    };
    $('#cs-add').onclick = function () { openMat(null); };
    $('#cs-pull').onclick = function () { openPick('pull'); };
    $('#cs-sample').onclick = loadSample;

    /* 자재 시트 */
    $('#m-back').onclick = closeMat;
    $('#m-save').onclick = saveMat;
    $('#m-del').onclick = delMat;
    ['#m-kind', '#m-nm', '#m-qty', '#m-unit', '#m-price', '#m-tax'].forEach(function (s) {
      var el = $(s);
      el.addEventListener('input', paintMatCalc);
      el.addEventListener('change', paintMatCalc);
    });
    moneyField($('#m-price'));

    /* 레시피 */
    $('#cr-add').onclick = function () { openRec(null); };
    $('#cr-sample').onclick = loadSample;
    $('#cr-print').onclick = printList;
    $('#cr-list').onclick = function (e) {
      var b = e.target.closest('.rcard'); if (!b) return;
      openRec(b.dataset.r);
    };
    $('#cr-back').onclick = closeRec;
    $('#cr-del').onclick = delRec;
    $('#cr-print2').onclick = function () { if (CUR.rec) printRecipe(CUR.rec); };
    $('#cr-addline').onclick = function () { openPick('mat'); };
    $('#cr-apply').onclick = function () {
      var r = recGet(CUR.rec); if (!r) return;
      var v = calcRecipe(r);
      if (!v.complete) return toast('자재와 투입량을 먼저 채워 주세요', true);
      if (v.costPerKg == null) return toast('산출 중량을 g이나 kg으로 넣어야 kg당 원가를 반영할 수 있습니다', true);
      openPick('price', { kg: Math.round(v.costPerKg) });
    };
    moneyField($('#cr-price'));
    $('#cr-nm').oninput = function () {
      var r = recGet(CUR.rec); if (!r) return;
      r.nm = this.value; r._t = Date.now();
      $('#cr-title').textContent = r.nm || '새 제품';
      paintRecHead(); persist(); renderRecipes();
    };
    $('#cr-price').oninput = function () {
      var r = recGet(CUR.rec); if (!r) return;
      r.price = num(this.value); r._t = Date.now();
      paintSummary(); persist(); renderRecipes();
    };
    $('#cr-vat').onchange = function () {
      var r = recGet(CUR.rec); if (!r) return;
      r.vat = this.value !== 'exc'; r._t = Date.now();
      paintSummary(); persist(); renderRecipes();
    };
    $('#cr-out').oninput = function () {
      var r = recGet(CUR.rec); if (!r) return;
      r.outQty = num(this.value); r._t = Date.now();
      paintSummary(); persist(); renderRecipes();
    };
    $('#cr-unit').onchange = function () {
      var r = recGet(CUR.rec); if (!r) return;
      r.outUnit = this.value; r._t = Date.now();
      paintSummary(); persist(); renderRecipes();
    };
    $('#cr-lines').oninput = function (e) {
      var inp = e.target.closest('input[data-v]');
      if (!inp) return;
      var r = recGet(CUR.rec); if (!r) return;
      var i = +inp.dataset.v;
      if (!r.lines[i]) return;
      r.lines[i].v = num(inp.value);
      r._t = Date.now();
      paintLineNums(); persist(); renderRecipes();
    };
    $('#cr-lines').onchange = function (e) {
      var sel = e.target.closest('select[data-u]');
      if (!sel) return;
      var r = recGet(CUR.rec); if (!r) return;
      var i = +sel.dataset.u;
      if (!r.lines[i]) return;
      r.lines[i].u = sel.value;
      r._t = Date.now();
      paintLineNums(); persist(); renderRecipes();
    };
    $('#cr-lines').onclick = function (e) {
      var b = e.target.closest('button[data-rm]');
      if (!b) return;
      var r = recGet(CUR.rec); if (!r) return;
      r.lines.splice(+b.dataset.rm, 1);
      r._t = Date.now();
      paintLines(); paintSummary(); persist(); renderRecipes();
    };

    /* 고르기 시트 */
    $('#cp-back').onclick = closePick;
    $('#cp-q').oninput = C.debounce(function () {
      $('#cp-clr').hidden = !$('#cp-q').value;
      renderPick();
    }, 140);
    $('#cp-clr').onclick = function () { $('#cp-q').value = ''; this.hidden = true; renderPick(); };
    $('#cp-actions').onclick = function (e) {
      if (!e.target.closest('#cp-new')) return;
      closePick(); openMat(null);
    };
    $('#cp-list').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var d = b.dataset;
      if (d.pm) return pickMat(d.pm);
      if (d.pg) return pullGroup(d.pg);
      if (d.pgroup) return applyGroup(d.pgroup);
      if (d.pitem) return applyItem(d.pitem);
    };

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('#cpick') && !$('#cpick').hidden) { closePick(); return; }
      if ($('#msheet') && !$('#msheet').hidden) { closeMat(); return; }
      if ($('#csheet') && !$('#csheet').hidden) { closeRec(); }
    });
  }

  window.PMCost = {
    init: function (state, hooks) { S = state; H = hooks || {}; ensure(); },
    render: render,
    wire: wire,
    calcRecipe: calcRecipe,
    matPerG: matPerG,
    matPerEA: matPerEA,
    printRecipe: printRecipe
  };
})();
