/* ============================================================
   제품영양성분 — ui.js
   화면 그리기 · 입력 · 라벨 미리보기 · 내려받기 · 인쇄
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data, L = C.Label, S = C.Sync, Store = C.Store;
  var $ = C.$, $$ = C.$$;

  var UI = {
    view: 'list',
    curId: null,
    draft: null,
    selId: null,
    lang: 'ko',
    basis: 'serving',
    search: '',
    print: { cols: 2, rows: 4, qty: 8, gap: 3, cut: true, lang: 'ko', id: null, auto: true,
             paper: 'a4', lqty: 1,
             font: 'gothic', fontPct: 100, even: true,
             /* 라벨지별 인쇄 여백(mm) — 택배주소출력처럼 위 여백을 따로 둔다(라벨지 상단에 미리 인쇄된 회사 로고 자리) */
             lp: { label73: { mx: 3.5, top: 15, bottom: 3, border: false },
                   label100: { mx: 3.5, top: 3, bottom: 3, border: false } } },
    _saveTimer: null,
    draftBase: 0,     /* 편집을 시작한 시점의 updatedAt */
    dirty: false      /* 사용자가 고친 뒤 아직 저장 전 */
  };

  /* ─────────── 작은 도구 ─────────── */
  function toast(msg, ms) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('on'); }, ms || 2200);
  }
  function confirmBox(title, msg, okLabel, danger) {
    return new Promise(function (resolve) {
      var root = $('#modalRoot');
      root.innerHTML = '<div class="modal-bg"><div class="modal"><h3>' + C.esc(title) + '</h3><p>' + msg +
        '</p><div class="row"><button class="btn" id="mNo">취소</button><button class="btn ' +
        (danger ? 'danger' : 'primary') + '" id="mYes">' + C.esc(okLabel || '확인') + '</button></div></div></div>';
      function close(v) { root.innerHTML = ''; resolve(v); }
      $('#mNo').onclick = function () { close(false); };
      $('#mYes').onclick = function () { close(true); };
      root.querySelector('.modal-bg').addEventListener('click', function (e) {
        if (e.target === e.currentTarget) close(false);
      });
    });
  }
  function productName(p) { return (p.koName || p.enName || '(이름 없음)'); }
  function safeName(s) { return String(s || 'label').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40); }
  function byId(id) {
    return (Store.state.products || []).filter(function (p) { return p.id === id; })[0] || null;
  }
  function sorted() {
    return (Store.state.products || []).slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  }

  /* ─────────── 화면 전환 ─────────── */
  function go(view) {
    UI.view = view;
    $$('.view').forEach(function (v) { v.hidden = (v.id !== 'v-' + view); });
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.go === view || (view === 'edit' && b.dataset.go === 'list')); });
    var ui = C.readJSON(C.LS.ui, null) || {};
    ui.view = view; ui.selId = UI.selId; ui.lang = UI.lang; ui.basis = UI.basis;
    C.writeJSON(C.LS.ui, ui);
    if (view === 'list') renderList();
    if (view === 'label') renderLabel();
    if (view === 'print') renderPrint();
    if (view === 'set') renderSettings();
    window.scrollTo(0, 0);
  }

  /* ─────────── 제품 목록 ─────────── */
  function renderList() {
    var list = sorted();
    var q = UI.search.trim().toLowerCase();
    if (q) {
      list = list.filter(function (p) {
        return (p.koName + ' ' + p.enName + ' ' + p.category).toLowerCase().indexOf(q) >= 0;
      });
    }
    var box = $('#prodList');
    box.innerHTML = list.map(function (p) {
      var v = D.valuesAt(p, 'total').values;
      var meta = [];
      meta.push('총 ' + L.fmtVal(p.total, p.unit));
      if (p.serving > 0) meta.push('1회 ' + L.fmtVal(p.serving, p.unit));
      meta.push('열량 ' + C.fmtInt(v.kcal) + ' kcal');
      var initial = (p.koName || p.enName || '?').slice(0, 1);
      return '<div class="prod" data-open="' + p.id + '">' +
        '<div class="ico">' + C.esc(initial) + '</div>' +
        '<div class="body">' +
        '<div class="nm">' + C.esc(productName(p)) + '</div>' +
        (p.enName ? '<div class="en">' + C.esc(p.enName) + '</div>' : '') +
        '<div class="meta">' + meta.map(function (m) { return '<i>' + C.esc(m) + '</i>'; }).join('') + '</div>' +
        '</div>' +
        '<div class="acts">' +
        '<button class="icon-btn" data-copy="' + p.id + '" title="복사">⧉</button>' +
        '<button class="icon-btn" data-del="' + p.id + '" title="삭제">🗑</button>' +
        '</div></div>';
    }).join('');
    $('#listEmpty').hidden = !(sorted().length === 0);
    if (q && list.length === 0) {
      $('#prodList').innerHTML = '<p class="hint center">“' + C.esc(UI.search) + '” 로 찾은 제품이 없어요.</p>';
    }
  }

  function newProduct() {
    var p = D.normalizeProduct({
      koName: '', enName: '', category: '',
      total: 100, unit: 'g', serving: 0, basis: '100g',
      n: { kcal: 0, sodium: 0, carb: 0, sugar: 0, addedSugar: 0, fat: 0, transFat: 0, satFat: 0, cholesterol: 0, protein: 0 },
      custom: [], optional: [],
      style: { layout: 'vertical', scale: 1, bg: 'white', border: 2, showName: true }
    });
    p.id = C.uid('p');
    p.updatedAt = Date.now();
    Store.state.products.unshift(p);
    Store.save();
    openEditor(p.id);
    setTimeout(function () { $('#fKoName').focus(); }, 120);
  }

  function copyProduct(id) {
    var src = byId(id);
    if (!src) return;
    var p = JSON.parse(JSON.stringify(src));
    p.id = C.uid('p');
    p.koName = src.koName ? src.koName + ' 사본' : '';
    p.enName = src.enName ? src.enName + ' copy' : '';
    p.updatedAt = Date.now();
    Store.state.products.unshift(p);
    Store.save();
    S.schedule();
    renderList();
    toast('복사했어요');
  }

  async function deleteProduct(id) {
    var p = byId(id);
    if (!p) return;
    var ok = await confirmBox('제품을 지울까요?', '<b>' + C.esc(productName(p)) + '</b> 을(를) 지웁니다. 되돌릴 수 없어요.',
      '지우기', true);
    if (!ok) return;
    Store.state.products = Store.state.products.filter(function (x) { return x.id !== id; });
    Store.state.tomb[id] = Date.now();
    if (UI.curId === id) UI.curId = null;
    if (UI.selId === id) UI.selId = null;
    S.cancel();                       /* 예약된 자동 동기화를 먼저 멈춘다(지우기 전 상태가 올라가지 않게) */
    await Store.saveNow();
    S.schedule(800);
    renderList();
    toast('지웠어요');
  }

  /* ─────────── 편집 ─────────── */
  var FIELDS = {
    fKoName: 'koName', fEnName: 'enName', fCat: 'category',
    fIngKo: 'ingredientsKo', fIngEn: 'ingredientsEn',
    fAllKo: 'allergenKo', fAllEn: 'allergenEn',
    fStoKo: 'storageKo', fStoEn: 'storageEn',
    fMakKo: 'makerKo', fMakEn: 'makerEn'
  };

  function openEditor(id) {
    var p = byId(id);
    if (!p) return;
    UI.curId = id;
    UI.draft = JSON.parse(JSON.stringify(p));
    UI.draftBase = p.updatedAt;
    UI.dirty = false;
    go('edit');
    fillEditor();
    if (global.NL.Lookup) global.NL.Lookup.reset(UI.draft);
    if (global.NL.ParseAI) global.NL.ParseAI.reset();
  }

  function fillEditor() {
    var d = UI.draft;
    if (!d) return;
    Object.keys(FIELDS).forEach(function (fid) { $('#' + fid).value = d[FIELDS[fid]] || ''; });
    $('#fTotal').value = d.total || '';
    $('#fUnit').value = d.unit;
    $('#fServing').value = d.serving > 0 ? d.serving : '';
    $$('#basisSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.basis === d.basis); });
    $('#basisTag').textContent = d.basis === '100g' ? ('100 ' + d.unit + '/ml 당') : '총 내용량 기준';
    $('#fShowName').checked = d.style.showName !== false;
    $$('#scaleSeg button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.scale) === d.style.scale); });
    $$('#bgSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.bg === d.style.bg); });
    $$('#borderSeg button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.border) === d.style.border); });
    renderLayoutGrid();
    renderNutInputs();
    updateHints();
    updateMini();
    setSaveState('저장됨');
  }

  function renderLayoutGrid() {
    var d = UI.draft;
    $('#layoutGrid').innerHTML = Object.keys(D.LAYOUTS).map(function (k) {
      var l = D.LAYOUTS[k];
      return '<div class="lay' + (d.style.layout === k ? ' on' : '') + '" data-lay="' + k + '">' +
        '<div class="bar"></div><div class="nm">' + C.esc(l.name) + '</div><div class="ds">' + C.esc(l.desc) + '</div></div>';
    }).join('');
  }

  function renderNutInputs() {
    var d = UI.draft;
    $('#nutInputs').innerHTML = D.INPUT_KEYS.map(function (k) {
      var n = D.N[k];
      return '<div class="nut"><div class="lb"><span>' + C.esc(n.ko) + '</span><em>' + C.esc(n.unit) + '</em></div>' +
        '<input data-nut="' + k + '" inputmode="decimal" value="' + (d.n[k] != null ? C.fmt1(d.n[k]) : '') + '" placeholder="0"></div>';
    }).join('');

    var rows = [];
    (d.optional || []).forEach(function (k) {
      var n = D.N[k];
      if (!n) return;
      rows.push('<div class="opt-row"><span class="nm">' + C.esc(n.ko) + ' <em style="font-style:normal;color:#5d6f66;font-weight:500">(' + C.esc(n.unit) + ')</em></span>' +
        '<input data-opt="' + k + '" inputmode="decimal" value="' + (d.n[k] != null ? C.fmt1(d.n[k]) : '') + '" placeholder="0">' +
        '<button class="del" data-delopt="' + k + '" title="빼기">✕</button></div>');
    });
    (d.custom || []).forEach(function (c) {
      rows.push('<div class="opt-row"><span class="nm">' + C.esc(c.ko || c.en) + ' <em style="font-style:normal;color:#5d6f66;font-weight:500">(' + C.esc(c.unit) + ')</em></span>' +
        '<input data-cust="' + c.id + '" inputmode="decimal" value="' + (d.n['c_' + c.id] != null ? C.fmt1(d.n['c_' + c.id]) : '') + '" placeholder="0">' +
        '<button class="del" data-delcust="' + c.id + '" title="빼기">✕</button></div>');
    });
    $('#optBox').innerHTML = rows.join('');
  }

  function updateHints() {
    var d = UI.draft;
    var fs = D.servingsOf(d);
    $('#hintServing').innerHTML = d.serving > 0 && fs > 0
      ? '총 <b>' + C.fmt1(Math.round(fs * 10) / 10) + '회</b> 제공 · 1회 제공량 ' + L.fmtVal(d.serving, d.unit)
      : '1회 제공량을 비우면 라벨은 <b>총 내용량</b> 기준으로 표시돼요.';

    var v = D.valuesAt(d, 'total').values;
    var per = D.valuesAt(d, '100g').values;
    var srv = fs > 0 ? D.valuesAt(d, 'serving').values : null;
    var basics = ['kcal', 'sodium', 'carb', 'fat', 'protein'];
    var lines = basics.map(function (k) {
      var u = D.N[k].unit;
      if (fs > 0) return D.N[k].ko + ' ' + L.fmtVal(per[k], u) + ' → 1회 ' + L.fmtVal(srv[k], u);
      return D.N[k].ko + ' ' + L.fmtVal(per[k], u) + ' → 총 ' + L.fmtVal(v[k], u);
    });
    $('#hintConvert').innerHTML = (d.basis === '100g'
      ? '<b>100 ' + d.unit + ' 당</b> 값이에요. '
      : '<b>총 내용량(' + C.fmt1(d.total) + ' ' + d.unit + ')</b> 값이에요. ') + lines.slice(0, 4).join(' · ');
  }

  function setSaveState(txt) { $('#saveState').textContent = txt; }

  function readEditor(soft) {
    var d = UI.draft;
    if (!d) return;
    Object.keys(FIELDS).forEach(function (fid) {
      var el = $('#' + fid);
      if (el) d[FIELDS[fid]] = el.value;
    });
    d.total = C.num($('#fTotal').value) || 0;
    d.unit = $('#fUnit').value === 'ml' ? 'ml' : 'g';
    d.serving = C.num($('#fServing').value) || 0;
    d.style.showName = $('#fShowName').checked;
    $$('#nutInputs input[data-nut]').forEach(function (el) { d.n[el.dataset.nut] = C.num(el.value); });
    $$('#optBox input[data-opt]').forEach(function (el) { d.n[el.dataset.opt] = C.num(el.value); });
    $$('#optBox input[data-cust]').forEach(function (el) { d.n['c_' + el.dataset.cust] = C.num(el.value); });
    d.updatedAt = Date.now();
    if (soft === 'name') { /* 이름은 그대로 */ }
  }

  function touch() {
    var d0 = UI.draft;
    var p0 = d0 ? byId(d0.id) : null;
    /* 다른 기기에서 더 최근에 고친 내용이 있는데 내가 아직 안 고쳤다면 — 내 오래된 화면으로 덮지 않는다 */
    if (p0 && p0.updatedAt > UI.draftBase && !UI.dirty) {
      UI.draft = JSON.parse(JSON.stringify(p0));
      UI.draftBase = p0.updatedAt;
      fillEditor();
      return;
    }
    UI.dirty = true;
    readEditor();
    var d = UI.draft;
    var p = byId(d.id);
    if (!p) return;
    var idx = Store.state.products.indexOf(p);
    Store.state.products[idx] = JSON.parse(JSON.stringify(d));
    UI.draftBase = d.updatedAt;
    UI.dirty = false;
    setSaveState('저장 중…');
    Store.save();
    S.schedule(1500);
    clearTimeout(UI._saveTimer);
    UI._saveTimer = setTimeout(function () {
      Store.saveNow().then(function () { setSaveState('저장됨'); });
    }, 600);
    updateHints();
    updateMini();
  }

  /** draft 를 고치고 입력 칸·미리보기·저장을 한 번에 맞춘다 (인터넷 조회 채우기 등) */
  function applyDraft(fn) {
    if (!UI.draft || typeof fn !== 'function') return;
    fn(UI.draft);
    fillEditor();
    touch();
  }

  function updateMini() {
    var d = UI.draft;
    if (!d) return;
    var box = $('#editPreview');
    if (!box) return;
    var opt = labelOpt(d, UI.lang);
    box.className = 'mini-sheet' + (opt.bg === 'transparent' ? ' transparent' : '');
    box.style.width = (opt.layout === 'horizontal' ? 230 : opt.layout === 'compact' ? 150 : 150) + 'px';
    box.innerHTML = L.previewSvg(d, opt);
  }

  function setBasis(basis) {
    var d = UI.draft;
    if (!d || d.basis === basis) return;
    Object.keys(D.N).forEach(function (k) {
      if (d.n[k] == null) return;
      d.n[k] = Math.round(D.convert(d.n[k], d.basis, basis, d.total) * 100) / 100;
    });
    (d.custom || []).forEach(function (c) {
      var key = 'c_' + c.id;
      if (d.n[key] == null) return;
      d.n[key] = Math.round(D.convert(d.n[key], d.basis, basis, d.total) * 100) / 100;
    });
    d.basis = basis;
    $$('#basisSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.basis === basis); });
    $('#basisTag').textContent = basis === '100g' ? ('100 ' + d.unit + '/ml 당') : '총 내용량 기준';
    renderNutInputs();
    touch();
  }

  /* ─────────── 선택 영양소 추가 ─────────── */
  function openAddNutrient() {
    var d = UI.draft;
    var free = D.OPTIONAL_KEYS.filter(function (k) { return (d.optional || []).indexOf(k) < 0; });
    var root = $('#modalRoot');
    root.innerHTML = '<div class="modal-bg"><div class="modal"><h3>선택 영양소 추가</h3>' +
      '<p>값이 있는 영양소만 라벨에 표시돼요.</p>' +
      '<div class="presets" id="pickNut">' + free.map(function (k) {
        return '<button data-pick="' + k + '">' + C.esc(D.N[k].ko) + '</button>';
      }).join('') + '<button data-pick="__custom">＋ 직접 입력</button></div>' +
      '<div id="customForm" hidden>' +
      '<div class="grid2"><div><label>국문 이름</label><input id="cKo" class="in" placeholder="예) 오메가3"></div>' +
      '<div><label>영문 이름</label><input id="cEn" class="in" placeholder="e.g. Omega-3"></div></div>' +
      '<div class="grid3"><div><label>단위</label><input id="cUnit" class="in" value="mg"></div>' +
      '<div><label>국문 기준치</label><input id="cKoDv" class="in num" placeholder="0"></div>' +
      '<div><label>영문 기준치</label><input id="cEnDv" class="in num" placeholder="0"></div></div>' +
      '<button class="btn primary wide" id="cAdd" style="margin-top:10px">추가</button></div>' +
      '<div class="row"><button class="btn wide" id="mClose">닫기</button></div></div></div>';

    function close() { root.innerHTML = ''; }
    $('#mClose').onclick = close;
    root.querySelector('.modal-bg').addEventListener('click', function (e) { if (e.target === e.currentTarget) close(); });
    $('#pickNut').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pick]');
      if (!b) return;
      if (b.dataset.pick === '__custom') { $('#customForm').hidden = false; return; }
      d.optional = (d.optional || []).concat([b.dataset.pick]);
      close(); renderNutInputs(); touch();
    });
    $('#cAdd').onclick = function () {
      var c = {
        id: C.uid('c'), ko: $('#cKo').value.trim(), en: $('#cEn').value.trim(),
        unit: $('#cUnit').value.trim() || 'g', koDv: C.num($('#cKoDv').value), enDv: C.num($('#cEnDv').value)
      };
      if (!c.ko && !c.en) { toast('이름을 넣어 주세요'); return; }
      d.custom = (d.custom || []).concat([c]);
      close(); renderNutInputs(); touch();
    };
  }

  /* ─────────── 라벨 옵션 ─────────── */
  function labelOpt(p, lang) {
    var st = (p && p.style) || {};
    return {
      lang: lang || UI.lang,
      layout: st.layout || 'vertical',
      scale: st.scale || 1,
      bg: st.bg || 'white',
      border: st.border == null ? 2 : st.border,
      basis: UI.basis,
      showName: st.showName !== false
    };
  }

  function currentForLabel() {
    var p = byId(UI.selId) || sorted()[0] || null;
    if (p && !UI.selId) UI.selId = p.id;
    return p;
  }

  /* ─────────── 라벨 화면 ─────────── */
  function renderLabel() {
    var list = sorted();
    var sel = $('#selProduct');
    sel.innerHTML = list.length
      ? list.map(function (p) { return '<option value="' + p.id + '">' + C.esc(productName(p)) + (p.enName ? ' · ' + C.esc(p.enName) : '') + '</option>'; }).join('')
      : '<option value="">제품이 없어요</option>';
    var p = currentForLabel();
    if (!p) {
      $('#labelPreview').innerHTML = '<p class="hint center" style="padding:36px 10px">먼저 <b>제품</b> 탭에서 제품을 만들어 주세요.</p>';
      $('#labelMeta').textContent = '';
      return;
    }
    sel.value = p.id;
    $$('#langSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.lang === UI.lang); });
    var opt = labelOpt(p, UI.lang);
    var stage = $('#labelPreview');
    stage.className = 'sheet' + (opt.bg === 'transparent' ? ' transparent' : '');
    stage.style.maxWidth = (opt.w || 0) + 'px';
    stage.innerHTML = L.previewSvg(p, opt);
    var b = L.build(p, opt);
    stage.style.maxWidth = Math.min(520, Math.round(b.w * 4.6)) + 'px';

    var fs = D.servingsOf(p);
    var meta = [];
    meta.push(D.LAYOUTS[opt.layout].name);
    meta.push('국문 ' + p.total + ' ' + p.unit);
    if (fs > 0) meta.push('1회 ' + p.serving + ' ' + p.unit + ' · ' + C.fmt1(Math.round(fs * 10) / 10) + '회');
    meta.push(UI.basis === 'serving' && fs > 0 ? '1회 제공량 기준' : UI.basis === '100g' ? '100 ' + p.unit + ' 기준' : '총 내용량 기준');
    $('#labelMeta').textContent = meta.join(' · ');
    $('#pngBg').value = opt.bg;
    $('#selBasis').value = UI.basis;
  }

  /* ─────────── 내려받기 ─────────── */
  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }

  function svgDataUrl(svgStr) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
  }

  function exportPng() {
    var p = byId(UI.selId);
    if (!p) { toast('제품을 먼저 골라 주세요'); return; }
    var mult = Number($('#pngScale').value) || 3;
    var bg = $('#pngBg').value;
    var opt = Object.assign(labelOpt(p, UI.lang), { bg: bg });
    var box = L.build(p, opt);
    var pxPerMm = (96 / 25.4) * mult;
    var W = Math.round(box.w * pxPerMm), H = Math.round(box.h * pxPerMm);
    var svgStr = L.svg(p, opt, pxPerMm);
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var ctx = cv.getContext('2d');
      if (bg !== 'transparent') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); }
      ctx.drawImage(img, 0, 0, W, H);
      cv.toBlob(function (blob) {
        if (!blob) { toast('PNG를 만들지 못했어요'); return; }
        triggerDownload(blob, safeName(productName(p)) + '_' + (UI.lang === 'both' ? '국영문' : UI.lang === 'en' ? '영문' : '국문') + '_' + W + 'x' + H + '.png');
        toast('PNG를 저장했어요 · ' + W + '×' + H);
      }, 'image/png');
    };
    img.onerror = function () { toast('PNG를 만들지 못했어요'); };
    img.src = svgDataUrl(svgStr);
  }

  function exportSvg() {
    var p = byId(UI.selId);
    if (!p) { toast('제품을 먼저 골라 주세요'); return; }
    var opt = labelOpt(p, UI.lang);
    var box = L.build(p, opt);
    var svgStr = L.svg(p, opt, 0).replace('<svg ', '<svg width="' + C.fmt1(Math.round(box.w * 10) / 10) + 'mm" height="' + C.fmt1(Math.round(box.h * 10) / 10) + 'mm" ');
    var blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, safeName(productName(p)) + '_' + (UI.lang === 'both' ? '국영문' : UI.lang === 'en' ? '영문' : '국문') + '.svg');
    toast('SVG를 저장했어요');
  }

  function exportXlsx() {
    var p = byId(UI.selId) || currentForLabel();
    if (!p) { toast('제품을 먼저 골라 주세요'); return; }
    var scope = $('#xlsxScope').value === 'all' ? sorted() : [p];
    var basis = $('#xlsxBasis').value || 'serving';
    try {
      var blob = NL.Export.xlsxBlob(scope, basis);
      var name = scope.length === 1 ? safeName(productName(p)) : '제품영양성분_전체';
      triggerDownload(blob, name + '_영양성분_' + new Date().toISOString().slice(0, 10) + '.xlsx');
      toast('엑셀 파일을 저장했어요 · ' + scope.length + '개 제품');
    } catch (e) {
      console.error(e);
      toast('엑셀 파일을 만들지 못했어요');
    }
  }

  function exportTxt() {
    var p = byId(UI.selId) || currentForLabel();
    if (!p) { toast('제품을 먼저 골라 주세요'); return; }
    var opt = labelOpt(p, UI.lang);
    var blob = NL.Export.textBlob(p, opt);
    triggerDownload(blob, safeName(productName(p)) + '_' + (UI.lang === 'both' ? '국영문' : UI.lang === 'en' ? '영문' : '국문') + '_영양성분.txt');
    toast('텍스트 파일을 저장했어요');
  }

  function exportJson() {
    var data = { app: 'nutrition-label', v: 1, exportedAt: new Date().toISOString(), products: Store.state.products };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    triggerDownload(blob, '제품영양성분_백업_' + new Date().toISOString().slice(0, 10) + '.json');
    toast('백업 파일을 저장했어요');
  }

  async function importJson(file) {
    if (!file) return;
    try {
      var txt = await file.text();
      var j = JSON.parse(txt);
      var arr = Array.isArray(j) ? j : (j.products || []);
      if (!arr.length) { toast('불러올 제품이 없어요'); return; }
      var ok = await confirmBox('불러올까요?', '제품 <b>' + arr.length + '개</b>를 지금 목록에 합칩니다. 같은 제품은 더 최근 것이 남아요.', '불러오기');
      if (!ok) return;
      var inc = { v: 1, products: arr.map(function (x) { return D.normalizeProduct(x); }), tomb: {}, updatedAt: Date.now() };
      /* 파일에서 불러온 제품은 지운 기록(tomb)보다 우선한다 — 백업 복원이 지워지지 않게 */
      inc.products.forEach(function (x) { delete Store.state.tomb[x.id]; });
      var merged = D.mergeStates(Store.state, inc);
      Store.state.products = merged.products;
      Store.state.tomb = merged.tomb;
      await Store.saveNow();
      S.schedule();
      renderList();
      toast(arr.length + '개 제품을 불러왔어요');
    } catch (e) { toast('파일을 읽지 못했어요'); }
  }

  /* ─────────── 인쇄 ─────────── */
  var PAPERS = {
    a4: { name: 'A4 시트', w: 210, h: 297, areaW: 194, areaH: 281, multi: true },
    label73: { name: '라벨 73×90mm', w: 73, h: 90, multi: false },
    label100: { name: '100×150mm', w: 100, h: 150, multi: false }
  };
  /* 라벨지별 인쇄 여백 기본값 — 73×90 은 라벨지 위쪽 회사 로고 자리를 비우도록 위 15mm */
  var LP_DEF = {
    label73: { mx: 3.5, top: 15, bottom: 3, border: false },
    label100: { mx: 3.5, top: 3, bottom: 3, border: false }
  };
  function lpKey(paper) { return paper === 'label100' ? 'label100' : 'label73'; }
  function clampMm(v, dv) {
    var n = Number(v);
    if (v === '' || v == null || !isFinite(n)) n = dv;
    return Math.round(Math.max(0, Math.min(35, n)) * 10) / 10;
  }
  /* 글자 크기 배율(%) — 70~140%, 5% 단위 */
  function clampPct(v) {
    var n = Number(v);
    if (!isFinite(n)) n = 100;
    return Math.max(70, Math.min(140, Math.round(n / 5) * 5));
  }
  function fontKeys() {
    return (L.FONT_OPTIONS || []).map(function (f) { return f.id; });
  }
  function fontName(key) {
    var a = L.FONT_OPTIONS || [];
    for (var i = 0; i < a.length; i++) if (a[i].id === key) return a[i].name;
    return a[0] ? a[0].name : '고딕 (기본)';
  }
  /* 인쇄용 라벨 옵션 — 제품 디자인에 인쇄 글꼴·글자 크기 배율(%)을 얹는다 */
  function printLabelOpt(p, lang) {
    var o = labelOpt(p, lang);
    o.font = UI.print.font || 'gothic';
    o.scale = (o.scale || 1) * (clampPct(UI.print.fontPct) / 100);
    return o;
  }
  function lpCfg(paper) {
    var k = lpKey(paper);
    if (!UI.print.lp[k]) UI.print.lp[k] = Object.assign({}, LP_DEF[k]);
    return UI.print.lp[k];
  }
  function saveUiPrint() {
    var ui = C.readJSON(C.LS.ui, null) || {};
    ui.print = {
      paper: UI.print.paper, lang: UI.print.lang, lqty: UI.print.lqty,
      font: UI.print.font, fontPct: UI.print.fontPct, even: UI.print.even !== false,
      lp: UI.print.lp
    };
    C.writeJSON(C.LS.ui, ui);
  }

  /** A4 여러 칸 */
  function pagesHtml(p, opt, cols, rows, qty, gap, cut) {
    var box = L.build(p, opt);
    var per = Math.max(1, cols * rows);
    var pages = Math.max(1, Math.ceil(qty / per));
    var svgStr = L.svg(p, opt, 0);
    var html = '';
    var made = 0;
    for (var pg = 0; pg < pages; pg++) {
      var cells = '';
      for (var i = 0; i < per && made < qty; i++, made++) {
        cells += '<div class="cell' + (cut ? ' cut' : '') + '" style="width:' + box.w + 'mm;height:' + box.h + 'mm">' + svgStr + '</div>';
      }
      html += '<div class="sheet-page" style="grid-template-columns:repeat(' + cols + ',' + box.w + 'mm);grid-auto-rows:' + box.h + 'mm;gap:' + gap + 'mm;padding:0">' + cells + '</div>';
    }
    return { html: html, box: box, pages: pages, perPage: per };
  }

  /** 라벨 프린터 한 장(73×90 등) — 위·아래·좌우 여백 안쪽에 맞춰 다시 그린다 */
  function paperPage(p, opt, paper, cfg, qty, preview) {
    var pa = PAPERS[paper];
    var mx = cfg.mx, top = cfg.top, bottom = cfg.bottom;
    var availW = Math.max(10, pa.w - mx * 2);
    var availH = Math.max(10, pa.h - top - bottom);
    /* 라벨지 외곽선 — 기본 꺼짐(라벨지에 이미 빨간 테두리가 있음). 켜면 라벨 테두리 설정을 쓴다 */
    var baseBorder = opt.border == null ? 2 : opt.border;
    var printOpt = Object.assign({}, opt, { border: cfg.border ? (baseBorder > 0 ? baseBorder : 1) : 0 });
    var box = L.build(p, printOpt);
    var useOpt = printOpt, w, h, offX, offY, eff = box.eff;
    if (opt.layout === 'vertical') {
      /* 세로형은 여백 안쪽에 꽉 차게 다시 그린다(글자도 그만큼 커진다).
         국·영문 병기는 두 라벨이 같은 폭 안에 반씩 들어가게 한다.
         상하 균등 자동 정렬(기본 켜짐)이면 위·아래 여백 사이에 내용을 고르게 채운다 */
      var bothW = opt.lang === 'both' ? Math.max(18, (availW - 4) / 2) : availW;
      useOpt = Object.assign({}, printOpt, { size: { w: bothW, h: availH }, stretch: UI.print.even !== false });
      var b2 = L.build(p, useOpt);
      w = b2.w; h = b2.h; eff = b2.eff;
      offX = mx + (availW - w) / 2; offY = top + (availH - h) / 2;
    } else {
      /* 가로형·콤팩트형은 비율 그대로 가운데 */
      var k = Math.min(availW / box.w, availH / box.h, 3);
      w = box.w * k; h = box.h * k;
      offX = mx + (availW - w) / 2; offY = top + (availH - h) / 2;
    }
    var svgStr = L.svg(p, useOpt, 0);
    /* 화면 미리보기 전용 빨간 점선 — 위·아래 여백 경계. 인쇄물에는 넣지 않는다 */
    var guide = '';
    if (preview) {
      if (paper === 'label73' && top > 0) {
        guide += '<div class="lp-guide ' + (top < 4 ? 'below' : 'above') + '" style="top:' + C.fmt1(top) +
          'mm"><span>이 위쪽은 회사 로고 자리 · 인쇄 안 됨</span></div>';
      } else if (paper !== 'label73' && top > 0) {
        guide += '<div class="lp-guide-top ' + (top < 4 ? 'below' : 'above') + '" style="top:' + C.fmt1(top) +
          'mm"><span>위 여백 ' + C.fmt1(top) + 'mm · 인쇄 안 됨</span></div>';
      }
      if (bottom > 0) {
        guide += '<div class="lp-guide-bot ' + (bottom < 3 ? 'above' : 'below') + '" style="top:' + C.fmt1(pa.h - bottom) +
          'mm"><span>아래 여백 ' + C.fmt1(bottom) + 'mm · 인쇄 안 됨</span></div>';
      }
    }
    var one = '<div class="paper-page" style="width:' + pa.w + 'mm;height:' + pa.h + 'mm">' + guide +
      '<div class="paper-label" style="left:' + C.fmt1(Math.round(offX * 100) / 100) + 'mm;top:' + C.fmt1(Math.round(offY * 100) / 100) +
      'mm;width:' + C.fmt1(Math.round(w * 100) / 100) + 'mm;height:' + C.fmt1(Math.round(h * 100) / 100) + 'mm">' + svgStr + '</div></div>';
    var n = Math.max(1, Math.min(100, qty || 1));
    return { html: new Array(n + 1).join(one), pages: n, perPage: 1, box: { w: w, h: h }, paper: pa, offX: offX, offY: offY, eff: eff };
  }

  function setInputVal(id, v) {
    var el = $('#' + id);
    if (el && document.activeElement !== el) el.value = v;
  }
  /* 여백 −/+ 버튼 — 위·아래 1mm, 좌우 0.5mm 씩 */
  function stepLp(id, dir) {
    if (UI.print.paper === 'a4') return;
    var el = $('#' + id);
    if (!el) return;
    var cfg = lpCfg(UI.print.paper);
    var key = id === 'lpMx' ? 'mx' : (id === 'lpTop' ? 'top' : 'bottom');
    var cur = (el.value === '' ? cfg[key] : clampMm(el.value, cfg[key]));
    var step = id === 'lpMx' ? 0.5 : 1;
    el.value = clampMm(cur + dir * step, 0);
    readPrintCfg();
  }
  function stepFontPct(dir) {
    UI.print.fontPct = clampPct(clampPct(UI.print.fontPct) + dir * 5);
    saveUiPrint();
    renderPrint();
  }

  function renderPrint() {
    var list = sorted();
    var sel = $('#prProduct');
    sel.innerHTML = list.length
      ? list.map(function (p) { return '<option value="' + p.id + '">' + C.esc(productName(p)) + '</option>'; }).join('')
      : '<option value="">제품이 없어요</option>';
    var p = byId(UI.print.id) || currentForLabel();
    if (!p) {
      $('#printPreview').innerHTML = '<p class="hint center">먼저 제품을 만들어 주세요.</p>';
      $('#printInfo').textContent = '';
      return;
    }
    UI.print.id = p.id;
    sel.value = p.id;
    $$('#prLang button').forEach(function (b) { b.classList.toggle('on', b.dataset.lang === UI.print.lang); });
    $$('#paperSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.paper === UI.print.paper); });
    var isA4 = UI.print.paper === 'a4';
    $('#a4Opts').hidden = !isA4;
    $('#lpOpts').hidden = isA4;
    var cfg = lpCfg(UI.print.paper);
    if (!isA4) {
      setInputVal('lpMx', cfg.mx);
      setInputVal('lpTop', cfg.top);
      setInputVal('lpBottom', cfg.bottom);
      setInputVal('lpQty', UI.print.lqty);
      $('#lpBorder').checked = !!cfg.border;
      $('#lpEven').checked = UI.print.even !== false;
    }
    /* 글꼴 · 글자 크기 */
    var fsel = $('#prFont');
    if (fsel) fsel.value = UI.print.font || 'gothic';
    var pct = clampPct(UI.print.fontPct);
    UI.print.fontPct = pct;
    $('#prFontPct').textContent = pct + '%';
    $('#prFontMinus').disabled = pct <= 70;
    $('#prFontPlus').disabled = pct >= 140;

    var opt = printLabelOpt(p, UI.print.lang);
    var r, pageW, pageH, info;

    if (isA4) {
      if (UI.print.auto) {
        var f = fitCount(p, opt);
        UI.print.cols = f.cols; UI.print.rows = f.rows; UI.print.qty = f.cols * f.rows;
      }
      $('#prCols').value = UI.print.cols;
      $('#prRows').value = UI.print.rows;
      $('#prQty').value = UI.print.qty;
      $('#prGap').value = UI.print.gap;
      $('#prCut').checked = UI.print.cut;
      r = pagesHtml(p, opt, UI.print.cols, UI.print.rows, UI.print.qty, UI.print.gap, UI.print.cut);
      pageW = 194 * 96 / 25.4; pageH = 281 * 96 / 25.4;
      var fits = r.box.w * UI.print.cols + UI.print.gap * (UI.print.cols - 1) <= 194 && r.box.h * UI.print.rows + UI.print.gap * (UI.print.rows - 1) <= 281;
      info = 'A4 한 장에 <b>' + r.perPage + '개</b> · 총 <b>' + r.pages + '장</b> (' + UI.print.qty + '개)' +
        (fits ? '' : '<br><span style="color:#b3261e">라벨이 A4보다 커서 잘릴 수 있어요. 개수를 줄이거나 ‘A4 맞춤’을 눌러 주세요.</span>');
      $$('#prPresets button').forEach(function (b) { b.classList.toggle('on', b.dataset.preset === UI.print.cols + ',' + UI.print.rows); });
    } else {
      r = paperPage(p, opt, UI.print.paper, cfg, UI.print.lqty, true);
      pageW = r.paper.w * 96 / 25.4; pageH = r.paper.h * 96 / 25.4;
      var ratio = r.box.w / (L.build(p, opt).w || 1);
      info = r.paper.name + ' · <b>' + r.pages + '장</b> · 라벨 <b>' + C.fmt1(Math.round(r.box.w * 10) / 10) + '×' + C.fmt1(Math.round(r.box.h * 10) / 10) + 'mm</b>' +
        ' (여백 좌우 ' + C.fmt1(cfg.mx) + ' · 위 ' + C.fmt1(cfg.top) + ' · 아래 ' + C.fmt1(cfg.bottom) + 'mm' +
        (cfg.border ? ' · 테두리 켬' : '') + ')' +
        (opt.layout !== 'vertical' && ratio < 0.85
          ? '<br><span style="color:#b9761a">가로형·병기 라벨은 이 용지에 맞추느라 ' + Math.round(ratio * 100) + '%로 줄어요. 세로형을 쓰면 꽉 차게 나옵니다.</span>'
          : '');
    }
    info += ' · 글꼴 <b>' + C.esc(fontName(UI.print.font)) + '</b> · 글자 <b>' + pct + '%</b>' +
      (!isA4 && opt.layout === 'vertical' ? (UI.print.even !== false ? ' · 상하 균등' : ' · 상하 균등 꺼짐') : '');
    /* 라벨 높이가 모자라 글자를 요청한 크기까지 못 키웠으면 얼마까지 들어갔는지 알려 준다 */
    if (!isA4 && r.eff != null) {
      var baseScale = labelOpt(p, UI.print.lang).scale || 1;
      var effPct = Math.round((r.eff / baseScale) * 100);
      if (effPct < pct - 1) {
        info += ' <span style="color:#b9761a">· 이 라벨 높이에 들어가는 최대 <b>' + effPct + '%</b>로 맞췄어요</span>';
      }
    }

    var contW = $('#printPreview').clientWidth || 340;
    var k = Math.min(1, (contW - 4) / pageW);
    $('#printPreview').innerHTML = '<div class="pp-page" style="width:' + Math.round(pageW * k) + 'px;height:' + Math.round(pageH * k) + 'px">' +
      '<div class="pp-inner" style="width:' + Math.round(pageW) + 'px;height:' + Math.round(pageH) + 'px;transform:scale(' + k + ')">' + r.html + '</div></div>';
    $('#printInfo').innerHTML = info;
  }

  function doPrint() {
    var p = byId(UI.print.id);
    if (!p) { toast('제품을 먼저 골라 주세요'); return; }
    readPrintCfg();
    var opt = printLabelOpt(p, UI.print.lang);
    var r, style = '';
    if (UI.print.paper === 'a4') {
      if (UI.print.auto) {
        var f = fitCount(p, opt);
        UI.print.cols = f.cols; UI.print.rows = f.rows; UI.print.qty = f.cols * f.rows;
      }
      r = pagesHtml(p, opt, UI.print.cols, UI.print.rows, UI.print.qty, UI.print.gap, UI.print.cut);
    } else {
      r = paperPage(p, opt, UI.print.paper, lpCfg(UI.print.paper), UI.print.lqty, false);
      var pa = r.paper;
      style = '<style>@media print{@page{size:' + pa.w + 'mm ' + pa.h + 'mm;margin:0}}</style>';
    }
    $('#printRoot').innerHTML = style + r.html;
    setTimeout(function () { window.print(); }, 140);
  }

  /** A4(194×281mm)에 들어가는 최대 개수 */
  function fitCount(p, opt) {
    var box = L.build(p, opt), gap = UI.print.gap;
    var cols = Math.max(1, Math.min(6, Math.floor((194 + gap) / (box.w + gap))));
    var rows = Math.max(1, Math.min(12, Math.floor((281 + gap) / (box.h + gap))));
    return { cols: cols, rows: rows };
  }

  function applyPreset(preset) {
    var p = byId(UI.print.id) || currentForLabel();
    if (!p) return;
    var opt = printLabelOpt(p, UI.print.lang);
    UI.print.paper = 'a4';
    if (preset === 'fit') {
      var f = fitCount(p, opt);
      UI.print.cols = f.cols; UI.print.rows = f.rows; UI.print.qty = f.cols * f.rows;
      UI.print.auto = true;
    } else {
      var parts = preset.split(',');
      UI.print.cols = Number(parts[0]); UI.print.rows = Number(parts[1]);
      UI.print.qty = UI.print.cols * UI.print.rows;
      UI.print.auto = false;
    }
    renderPrint();
  }

  function readPrintCfg() {
    UI.print.auto = false;
    UI.print.paper = UI.print.paper || 'a4';
    if (UI.print.paper !== 'a4') {
      var k = lpKey(UI.print.paper), df = LP_DEF[k], cfg = lpCfg(UI.print.paper);
      cfg.mx = clampMm($('#lpMx').value, df.mx);
      cfg.top = clampMm($('#lpTop').value, df.top);
      cfg.bottom = clampMm($('#lpBottom').value, df.bottom);
      cfg.border = !!$('#lpBorder').checked;
      UI.print.even = $('#lpEven').checked;
      UI.print.lqty = Math.min(100, Math.max(1, Math.round(C.num($('#lpQty').value) || 1)));
    }
    var fsel0 = $('#prFont');
    if (fsel0 && fsel0.value) UI.print.font = fsel0.value;
    if (UI.print.paper === 'a4') {
      UI.print.cols = Math.min(6, Math.max(1, Math.round(C.num($('#prCols').value) || 1)));
      UI.print.rows = Math.min(12, Math.max(1, Math.round(C.num($('#prRows').value) || 1)));
      UI.print.qty = Math.min(200, Math.max(1, Math.round(C.num($('#prQty').value) || 1)));
      UI.print.gap = Math.max(0, Math.min(20, C.num($('#prGap').value)));
      UI.print.cut = $('#prCut').checked;
    }
    saveUiPrint();
    renderPrint();
  }

  /* ─────────── 설정 ─────────── */
  function renderSettings() {
    var inf = S.info();
    var on = S.isOn();
    $('#syncTag').textContent = on ? '연결됨' : '꺼짐';
    $('#setUrl').value = inf.url || '';
    $('#setPw').value = '';
    $('#setPw').placeholder = on ? '바꿀 때만 입력' : '기본: ' + S.defaultPw();
    var st = [];
    st.push(on ? '구글 시트와 연결돼 있어요.' : '아직 연결되지 않았어요.');
    if (inf.at) st.push('마지막 동기화 ' + new Date(inf.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    if (inf.rev) st.push('판 ' + inf.rev);
    st.push('제품 ' + Store.state.products.length + '개');
    $('#syncState').textContent = st.join(' · ');
  }

  async function doConnect() {
    var url = $('#setUrl').value.trim() || S.defaultUrl();
    var pw = $('#setPw').value.trim() || S.defaultPw();
    $('#syncMsg').textContent = '연결하는 중…';
    try {
      await S.connect(url, pw);
      var r = await S.syncNow();
      $('#syncMsg').textContent = '연결됐어요 · 제품 ' + r.products + '개';
      S.setDot('ok', r.at);
      renderSettings(); renderList();
      toast('구글 시트에 연결했어요');
    } catch (e) {
      $('#syncMsg').textContent = e.message || '연결하지 못했어요';
      S.setDot('off');
    }
  }

  async function doSyncNow() {
    $('#syncMsg').textContent = '동기화하는 중…';
    try {
      var r = await S.syncNow();
      $('#syncMsg').textContent = '동기화 완료 · 제품 ' + r.products + '개';
      S.setDot('ok', r.at);
      renderSettings(); renderList(); if (UI.view === 'label') renderLabel();
      toast('동기화했어요');
    } catch (e) {
      $('#syncMsg').textContent = e.message || '동기화하지 못했어요';
      S.setDot('off');
    }
  }

  /* ─────────── 동기화 후 ─────────── */
  function onSynced() {
    if (UI.view === 'list') renderList();
    if (UI.view === 'set') renderSettings();
    if (UI.view === 'label') renderLabel();
    if (UI.view === 'edit' && UI.curId) {
      /* 편집 중에 다른 기기에서 고친 내용이 내려오면 — 내가 아직 안 고쳤을 때만 바꿔 끼운다 */
      var p = byId(UI.curId);
      if (!p) { UI.curId = null; go('list'); toast('다른 기기에서 이 제품을 지웠어요'); return; }
      if (p.updatedAt > UI.draftBase && !UI.dirty) {
        UI.draft = JSON.parse(JSON.stringify(p));
        UI.draftBase = p.updatedAt;
        fillEditor();
      }
    }
  }

  /* ─────────── 연결 ─────────── */
  function bind() {
    $$('#tabs button').forEach(function (b) { b.addEventListener('click', function () { go(b.dataset.go); }); });

    /* 목록 */
    $('#btnNew').addEventListener('click', newProduct);
    $('#fSearch').addEventListener('input', function () { UI.search = this.value; renderList(); });
    $('#prodList').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { e.stopPropagation(); deleteProduct(del.dataset.del); return; }
      var cp = e.target.closest('[data-copy]');
      if (cp) { e.stopPropagation(); copyProduct(cp.dataset.copy); return; }
      var open = e.target.closest('[data-open]');
      if (open) openEditor(open.dataset.open);
    });

    /* 편집 */
    $('#btnBackList').addEventListener('click', function () { go('list'); });
    $('#v-edit').addEventListener('input', function (e) {
      var t = e.target;
      if (t.matches('input[data-nut],input[data-opt],input[data-cust],input.num,#fShowName')) { touch(); return; }
      if (t.matches('#fKoName')) { readEditor(); touch(); return; }
      touch();
    });
    $('#v-edit').addEventListener('change', function (e) {
      if (e.target.id === 'fUnit') { touch(); renderNutInputs(); return; }
      touch();
    });
    $('#basisSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-basis]');
      if (b) setBasis(b.dataset.basis);
    });
    $('#layoutGrid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lay]');
      if (!b) return;
      UI.draft.style.layout = b.dataset.lay;
      renderLayoutGrid(); touch();
    });
    $('#scaleSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-scale]');
      if (!b) return;
      UI.draft.style.scale = Number(b.dataset.scale);
      $$('#scaleSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      touch();
    });
    $('#bgSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-bg]');
      if (!b) return;
      UI.draft.style.bg = b.dataset.bg;
      $$('#bgSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      touch();
    });
    $('#borderSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-border]');
      if (!b) return;
      UI.draft.style.border = Number(b.dataset.border);
      $$('#borderSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      touch();
    });
    $('#fShowName').addEventListener('change', function () { touch(); });
    $('#optBox').addEventListener('click', function (e) {
      var d = e.target.closest('[data-delopt]');
      if (d) {
        var k = d.dataset.delopt;
        UI.draft.optional = (UI.draft.optional || []).filter(function (x) { return x !== k; });
        delete UI.draft.n[k];
        renderNutInputs(); touch(); return;
      }
      var c = e.target.closest('[data-delcust]');
      if (c) {
        var id = c.dataset.delcust;
        UI.draft.custom = (UI.draft.custom || []).filter(function (x) { return x.id !== id; });
        delete UI.draft.n['c_' + id];
        renderNutInputs(); touch();
      }
    });
    $('#btnAddOpt').addEventListener('click', openAddNutrient);
    $('#btnPreview').addEventListener('click', function () {
      readEditor(); UI.selId = UI.draft.id; go('label');
    });

    /* 라벨 */
    $('#selProduct').addEventListener('change', function () { UI.selId = this.value; renderLabel(); });
    $('#langSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]');
      if (!b) return;
      UI.lang = b.dataset.lang; renderLabel();
    });
    $('#selBasis').addEventListener('change', function () { UI.basis = this.value; renderLabel(); });
    $('#btnPng').addEventListener('click', exportPng);
    $('#btnSvg').addEventListener('click', exportSvg);
    $('#btnXlsx').addEventListener('click', exportXlsx);
    $('#btnTxt').addEventListener('click', exportTxt);
    $('#btnGoPrint').addEventListener('click', function () {
      UI.print.id = UI.selId; UI.print.lang = UI.lang === 'both' ? 'both' : UI.lang; go('print');
    });

    /* 인쇄 */
    $('#prProduct').addEventListener('change', function () { UI.print.id = this.value; renderPrint(); });
    $('#prLang').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]');
      if (!b) return;
      UI.print.lang = b.dataset.lang; saveUiPrint(); renderPrint();
    });
    ['prCols', 'prRows', 'prQty', 'prGap', 'prCut', 'lpMx', 'lpTop', 'lpBottom', 'lpQty', 'lpBorder', 'lpEven'].forEach(function (id) {
      $('#' + id).addEventListener('change', function () { readPrintCfg(); });
    });
    /* 여백 숫자칸 — 입력하는 즉시 미리보기 반영 */
    ['lpMx', 'lpTop', 'lpBottom', 'lpQty'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () { readPrintCfg(); });
    });
    /* 여백 − / + 버튼 */
    $('#lpOpts').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lp]');
      if (!b) return;
      e.preventDefault();
      stepLp(b.dataset.lp, Number(b.dataset.dir));
    });
    /* 글꼴 · 글자 크기 */
    $('#prFont').addEventListener('change', function () {
      UI.print.font = this.value;
      saveUiPrint();
      renderPrint();
      refreshPreviewWhenFontsLoad();
    });
    $('#prFontMinus').addEventListener('click', function () { stepFontPct(-1); });
    $('#prFontPlus').addEventListener('click', function () { stepFontPct(1); });
    $('#paperSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-paper]');
      if (!b) return;
      UI.print.paper = b.dataset.paper;
      saveUiPrint();
      renderPrint();
    });
    $('#prPresets').addEventListener('click', function (e) {
      var b = e.target.closest('[data-preset]');
      if (b) applyPreset(b.dataset.preset);
    });
    $('#btnDoPrint').addEventListener('click', doPrint);

    /* 설정 */
    $('#btnConnect').addEventListener('click', doConnect);
    $('#btnSyncNow').addEventListener('click', doSyncNow);
    $('#btnDisconnect').addEventListener('click', async function () {
      var ok = await confirmBox('동기화를 끊을까요?', '이 기기에서만 끊깁니다. 시트의 자료는 그대로 남아요.', '끊기', true);
      if (!ok) return;
      S.disconnect(); S.setDot(''); renderSettings(); toast('동기화를 끊었어요');
    });
    $('#btnExportJson').addEventListener('click', exportJson);
    $('#btnImportJson').addEventListener('click', function () { $('#fileJson').click(); });
    $('#fileJson').addEventListener('change', function () { importJson(this.files[0]); this.value = ''; });
    $('#btnWipe').addEventListener('click', async function () {
      var ok = await confirmBox('모든 제품을 지울까요?', '이 기기의 제품 ' + Store.state.products.length + '개가 지워집니다. 되돌릴 수 없어요.', '모두 지우기', true);
      if (!ok) return;
      Store.state.products.forEach(function (p) { Store.state.tomb[p.id] = Date.now(); });
      Store.state.products = [];
      await Store.saveNow();
      S.schedule(500);
      renderList(); toast('모두 지웠어요');
    });

    window.addEventListener('resize', C.debounce(function () {
      if (UI.view === 'print') renderPrint();
    }, 250));
  }

  /* 글꼴을 새로 고르면 웹폰트가 내려받아진 뒤 미리보기를 한 번 더 그려 준다 */
  function refreshPreviewWhenFontsLoad() {
    try {
      if (!global.document || !document.fonts || !document.fonts.load) return;
      var st = L.fontStack(UI.print.font || 'gothic', 'ko');
      var fam = st.split(',')[0].replace(/['"]/g, '').trim();
      if (!fam) return;
      var jobs = [document.fonts.load('400 16px "' + fam + '"'), document.fonts.load('700 16px "' + fam + '"')];
      Promise.all(jobs).then(function () {
        if (UI.view === 'print') renderPrint();
      }).catch(function () {});
    } catch (e) { /* 글꼴 로딩 실패해도 기본 글꼴로 그대로 그린다 */ }
  }

  /* ─────────── 시작 ─────────── */
  async function boot() {
    await Store.init();
    if (!Store.state.products.length) {
      /* 처음 열면 수산·건어물 예시 3종을 넣어 둔다 — 지운 기록(tomb)이 있으면 넣지 않는다 */
      var seeded = D.mergeStates(Store.state, { v: 1, products: D.seedProducts(), tomb: {}, updatedAt: 0 });
      Store.state.products = seeded.products;
      Store.state.tomb = seeded.tomb;
      await Store.saveNow();
    }
    var ui = C.readJSON(C.LS.ui, null) || {};
    UI.lang = ui.lang === 'en' || ui.lang === 'both' ? ui.lang : 'ko';
    UI.basis = ['serving', 'total', '100g'].indexOf(ui.basis) >= 0 ? ui.basis : 'serving';
    UI.selId = ui.selId || null;
    /* 인쇄 설정(용지·여백) 복원 — 없으면 위 15mm 기본값 */
    var sp = ui.print;
    if (sp && typeof sp === 'object') {
      if (sp.lp && typeof sp.lp === 'object') {
        ['label73', 'label100'].forEach(function (k) {
          var s = sp.lp[k], d = LP_DEF[k];
          if (!s) return;
          UI.print.lp[k] = {
            mx: clampMm(s.mx, d.mx), top: clampMm(s.top, d.top), bottom: clampMm(s.bottom, d.bottom),
            border: !!s.border
          };
        });
      }
      if (sp.paper && PAPERS[sp.paper]) UI.print.paper = sp.paper;
      if (sp.lang === 'ko' || sp.lang === 'en' || sp.lang === 'both') UI.print.lang = sp.lang;
      if (sp.lqty >= 1) UI.print.lqty = Math.min(100, Math.round(sp.lqty));
      if (sp.font && fontKeys().indexOf(sp.font) >= 0) UI.print.font = sp.font;
      if (sp.fontPct != null) UI.print.fontPct = clampPct(sp.fontPct);
      if (sp.even != null) UI.print.even = sp.even !== false;
    }
    $('#app').hidden = false;
    bind();
    go(ui.view && ['list', 'label', 'print', 'set'].indexOf(ui.view) >= 0 ? ui.view : 'list');

    S.setDot(S.isOn() ? 'ok' : '');
    if (!S.isOn()) { await S.ensure(); }
    S.setDot(S.isOn() ? 'ok' : '');
    if (S.isOn()) {
      S.syncNow().then(function (r) { renderList(); S.setDot('ok', r.at); if (UI.view !== 'list') onSynced(); })
        .catch(function () { S.setDot('off'); });
    }
    /* 60초마다 조용히 — 토스트 없이 상태 점만 */
    setInterval(function () {
      if (document.hidden || !S.isOn()) return;
      S.syncNow().then(function (r) { S.setDot('ok', r.at); onSynced(); }).catch(function () { S.setDot('off'); });
    }, 60000);

    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) {}
    }
  }

  UI.go = go; UI.renderList = renderList; UI.renderLabel = renderLabel; UI.onSynced = onSynced;
  UI.openEditor = openEditor; UI.toast = toast; UI.confirmBox = confirmBox; UI.applyDraft = applyDraft;
  global.NL.UI = UI;
  global.NL.boot = boot;
})(window);
