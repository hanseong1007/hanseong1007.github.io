/* ============================================================
   사장님 세무·절세 계산기 — ui.js
   화면 그리기 · 입력 · 보관함/비교 · A4 인쇄 · 설정
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.TC, T = global.TaxCalcEngine, D = C.Data, S = C.Sync;
  var $ = C.$, $$ = C.$$, esc = C.esc;

  var cur = {
    view: 'home', cat: '전체', calcId: null, values: {},
    compareSel: [], compareOpen: false, result: null
  };
  var scriptCache = null;

  /* ---------- 알림 ---------- */
  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('#toast'); if (!el) return;
    el.textContent = msg;
    el.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, isErr ? 3600 : 2200);
  }

  /* ---------- 모달 ---------- */
  function modal(opt) {
    var root = $('#modalRoot');
    var html = '<div class="backdrop"><div class="sheet" role="dialog" aria-modal="true">' +
      '<h2>' + esc(opt.title || '') + '</h2>' +
      (opt.sub ? '<p class="sub">' + esc(opt.sub) + '</p>' : '') +
      '<div>' + (opt.body || '') + '</div>' +
      '<div class="sheet-actions">' +
      '<button class="btn" type="button" id="mCancel">' + esc(opt.cancelText || '닫기') + '</button>' +
      (opt.onOk ? '<button class="btn primary" type="button" id="mOk">' + esc(opt.okText || '확인') + '</button>' : '') +
      '</div></div></div>';
    root.innerHTML = html;
    var bd = root.querySelector('.backdrop');
    function onKey(e) { if (e.key === 'Escape') close(); }
    function close() { root.innerHTML = ''; document.removeEventListener('keydown', onKey); }
    bd.addEventListener('click', function (e) { if (e.target === bd) close(); });
    root.querySelector('#mCancel').addEventListener('click', close);
    var ok = root.querySelector('#mOk');
    if (ok) ok.addEventListener('click', async function () {
      if (!opt.onOk) return close();
      ok.disabled = true;
      try { var r = await opt.onOk(root); if (r !== false) close(); }
      catch (e) { toast(e.message || '처리하지 못했습니다', true); }
      finally { try { ok.disabled = false; } catch (e) {} }
    });
    document.addEventListener('keydown', onKey);
    var first = root.querySelector('input, textarea');
    if (first) { try { first.focus(); } catch (e) {} }
    return { close: close, root: root };
  }

  /* ---------- 입력값 다루기 ---------- */
  function curDef() { return T.getCalc(cur.calcId); }
  function coerce(def, vals) {
    var out = {};
    def.fields.forEach(function (f) {
      var v = vals ? vals[f.id] : undefined;
      if (v === undefined || v === null || v === '') v = def.defaults[f.id];
      if (f.type === 'money' || f.type === 'number' || f.type === 'percent') {
        out[f.id] = (typeof v === 'number') ? v : (Number(String(v).replace(/[^0-9.\-]/g, '')) || 0);
      } else out[f.id] = String(v);
    });
    return out;
  }
  function fieldLabel(f, values) { return typeof f.label === 'function' ? f.label(values) : f.label; }
  function fieldText(f, v) {
    if (f.type === 'money' || f.type === 'number') return f.type === 'money' ? C.won(v) : String(v);
    if (f.type === 'percent') return (Number(v) || 0) + '%';
    if (f.type === 'seg' || f.type === 'select') {
      var opt = (f.options || []).filter(function (o) { return String(o.v) === String(v); })[0];
      return opt ? opt.t : String(v);
    }
    return String(v == null ? '' : v);
  }

  /* ---------- 분류·홈 ---------- */
  function renderCats() {
    var counts = {};
    T.CALCS.forEach(function (c) { counts[c.cat] = (counts[c.cat] || 0) + 1; });
    var nSaves = C.Store.state ? C.Store.state.saves.length : 0;
    $('#cats').innerHTML = T.CATS.map(function (cat) {
      if (cat === '보관함') {
        var onS = cur.view === 'saves';
        return '<button class="chip' + (onS ? ' on' : '') + '" role="tab" data-act="cat" data-cat="보관함">🗂 보관함 <span class="n">' + nSaves + '</span></button>';
      }
      var on = cur.view === 'home' && cur.cat === cat;
      var n = cat === '전체' ? T.CALCS.length : (counts[cat] || 0);
      return '<button class="chip' + (on ? ' on' : '') + '" role="tab" data-act="cat" data-cat="' + esc(cat) + '">' + esc(cat) + ' <span class="n">' + n + '</span></button>';
    }).join('');
  }

  function renderHome() {
    renderCats();
    var list = T.CALCS.filter(function (c) { return cur.cat === '전체' || c.cat === cur.cat; });
    $('#calcList').innerHTML = list.map(function (c) {
      return '<button class="calc-card" type="button" data-act="openCalc" data-id="' + c.id + '">' +
        '<span class="cc-ico">' + c.icon + '</span>' +
        '<span class="cc-body"><span class="cc-cat">' + esc(c.cat) + '</span><b>' + esc(c.title) + '</b><small>' + esc(c.desc) + '</small></span>' +
        '<span class="cc-arrow">›</span></button>';
    }).join('') || '<div class="empty"><span class="big">🧮</span>이 분류에는 계산기가 없어요.</div>';
  }

  function setCat(cat) {
    if (cat === '보관함') { go('saves'); return; }
    cur.cat = cat || '전체';
    go('home');
  }

  /* ---------- 화면 이동 ---------- */
  function go(view) {
    cur.view = view;
    $('#v-home').hidden = view !== 'home';
    $('#v-calc').hidden = view !== 'calc';
    $('#v-saves').hidden = view !== 'saves';
    $('#v-set').hidden = view !== 'set';
    $$('#tabs button').forEach(function (b) {
      var on = b.dataset.go === view || (view === 'calc' && b.dataset.go === 'home');
      b.classList.toggle('on', on);
    });
    try { C.writeJSON(C.LS.ui, { view: view, cat: cur.cat, calcId: cur.calcId }); } catch (e) {}
    if (view === 'home') renderHome();
    if (view === 'saves') renderSaves();
    if (view === 'set') renderSet();
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  /* ---------- 계산기 화면 ---------- */
  function openCalc(id, inputs) {
    var def = T.getCalc(id);
    if (!def) return;
    cur.calcId = id;
    cur.values = coerce(def, inputs || def.defaults);
    cur.compareOpen = false;
    $('#compareBox').hidden = true; $('#compareBox').innerHTML = '';
    renderCalc();
    go('calc');
  }

  function renderCalc() {
    var def = curDef(); if (!def) return;
    $('#calcIco').textContent = def.icon;
    $('#calcTitle').textContent = def.title;
    $('#calcDesc').textContent = def.desc;
    $('#calcCat').textContent = def.cat;
    $('#calcForm').innerHTML = buildForm(def);
    applyVis(def);
    updateResult();
  }

  function buildForm(def) {
    var h = '<div class="card form-card">';
    def.fields.forEach(function (f) {
      var v = cur.values[f.id];
      h += '<div class="field" data-fwrap="' + f.id + '">';
      h += '<span class="flabel">' + esc(fieldLabel(f, cur.values)) + '</span>';
      if (f.type === 'seg') {
        h += '<div class="seg" data-seg="' + f.id + '">' + f.options.map(function (o) {
          return '<button type="button" data-fid="' + f.id + '" data-val="' + esc(o.v) + '" class="' + (String(v) === String(o.v) ? 'on' : '') + '">' + esc(o.t) + '</button>';
        }).join('') + '</div>';
      } else if (f.type === 'select') {
        h += '<select data-fid="' + f.id + '" data-kind="select">' + f.options.map(function (o) {
          return '<option value="' + esc(o.v) + '"' + (String(v) === String(o.v) ? ' selected' : '') + '>' + esc(o.t) + '</option>';
        }).join('') + '</select>';
      } else if (f.type === 'date') {
        h += '<input type="date" data-fid="' + f.id + '" data-kind="date" value="' + esc(v || '') + '">';
      } else if (f.type === 'money') {
        h += '<input type="text" inputmode="numeric" autocomplete="off" data-fid="' + f.id + '" data-kind="money" value="' + esc(C.fmt(v)) + '" placeholder="0">';
      } else if (f.type === 'number') {
        h += '<input type="text" inputmode="numeric" autocomplete="off" data-fid="' + f.id + '" data-kind="number" value="' + esc(String(v)) + '" placeholder="0">';
      } else if (f.type === 'percent') {
        h += '<div class="unit-wrap"><input type="text" inputmode="decimal" autocomplete="off" data-fid="' + f.id + '" data-kind="percent" value="' + esc(String(v)) + '" placeholder="0"><span class="unit">%</span></div>';
      }
      if (f.hint) h += '<div class="hint">' + esc(f.hint) + '</div>';
      h += '</div>';
    });
    h += '</div>';
    return h;
  }

  function applyVis(def) {
    (def.fields || []).forEach(function (f) {
      var wrap = document.querySelector('[data-fwrap="' + f.id + '"]');
      if (!wrap) return;
      wrap.hidden = f.if ? !f.if(cur.values) : false;
      var lb = wrap.querySelector('.flabel');
      if (lb) lb.textContent = fieldLabel(f, cur.values);
    });
  }

  function updateResult() {
    var def = curDef(); if (!def) return;
    var vals = coerce(def, cur.values);
    var res;
    try { res = def.compute(vals); }
    catch (e) {
      console.error(e);
      res = { hero: { label: '계산할 수 없어요', value: '-', sub: '입력값을 확인해 주세요' }, kpis: [], rows: [], notes: ['입력값을 확인해 주세요.'], tips: [] };
    }
    cur.result = res;
    renderResult(res);
    if (def.id === 'bep') renderChecklist();
    else $('#calcExtra').innerHTML = '';
  }

  function renderResult(res) {
    var kp = (res.kpis || []).map(function (x) {
      return '<div><div class="k">' + esc(x.k) + '</div><div class="v">' + esc(x.v) + '</div></div>';
    }).join('');
    var rows = (res.rows || []).map(function (x) {
      if (x.sec) return '<div class="kv-sec">' + esc(x.sec) + '</div>';
      return '<div class="kv"><span class="k">' + esc(x.k) + '</span><span class="v ' + esc(x.cls || '') + '">' + esc(x.v) +
        (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span></div>';
    }).join('');
    var tips = (res.tips || []).length ? '<div class="card tip-card"><h2>💡 활용·절세 팁</h2><ul>' +
      res.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '';
    var notes = (res.notes || []).length ? '<div class="card note-card"><h2>📌 참고 · 꼭 확인하세요</h2><ul>' +
      res.notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '';
    $('#calcResult').innerHTML =
      '<div class="result-hero"><div class="lbl">' + esc(res.hero.label) + '</div>' +
      '<div class="big">' + esc(res.hero.value) + '</div>' +
      '<div class="chg">' + esc(res.hero.sub || '') + '</div>' +
      (kp ? '<div class="res-grid">' + kp + '</div>' : '') + '</div>' +
      (rows ? '<div class="card"><div class="card-head"><h2>📋 상세 내역</h2></div>' + rows + '</div>' : '') +
      tips + notes;
  }

  /* ---------- 절세 점검표 (BEP 계산기 안) ---------- */
  function renderChecklist() {
    var n = D.checklistCount(), total = T.CHECKLIST.length;
    var html = '<div class="card check-card">' +
      '<div class="card-head"><h2>✅ 절세 점검표</h2><span class="tiny" id="checkCount" style="margin-left:auto">' + n + ' / ' + total + ' 완료</span></div>' +
      '<div class="check-bar"><i style="width:' + Math.round(n / total * 100) + '%"></i></div>' +
      '<div class="check-list">' + T.CHECKLIST.map(function (c) {
        var on = D.checklistOn(c.id);
        return '<label class="check-item' + (on ? ' on' : '') + '"><input type="checkbox" data-act="check" data-id="' + c.id + '"' + (on ? ' checked' : '') + '><span>' + esc(c.t) + '</span></label>';
      }).join('') + '</div>' +
      '<p class="tiny" style="margin-top:8px">체크한 내용은 이 기기에 암호화 저장되고, 구글 시트 동기화가 연결되면 함께 동기화돼요.</p>' +
      '</div>';
    $('#calcExtra').innerHTML = html;
  }

  /* ---------- 보관함 ---------- */
  function computeItem(item) {
    var def = T.getCalc(item.calcId); if (!def) return null;
    var vals = coerce(def, item.inputs || {});
    try { return { item: item, def: def, vals: vals, res: def.compute(vals) }; }
    catch (e) { return null; }
  }

  function fmtDate(ts) {
    var d = new Date(ts || Date.now());
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
  }

  function renderSaves() {
    var all = D.sortedSaves();
    var ids = all.map(function (x) { return x.id; });
    cur.compareSel = cur.compareSel.filter(function (id) { return ids.indexOf(id) >= 0; });
    $('#saveCount').textContent = all.length + '개 저장됨';
    if (!all.length) {
      $('#saveList').innerHTML = '<div class="empty"><span class="big">🗂</span>아직 저장한 계산이 없어요.<br>계산기에서 <b>💾 보관함에 저장</b>을 눌러 보세요.</div>';
      $('#compareBox').hidden = true; $('#compareBox').innerHTML = ''; cur.compareOpen = false;
      return;
    }
    $('#saveList').innerHTML = all.map(function (it) {
      var ci = computeItem(it);
      if (!ci) return '';
      var sel = cur.compareSel.indexOf(it.id) >= 0;
      return '<div class="save-card' + (sel ? ' sel' : '') + '">' +
        '<div class="save-top">' +
        '<label class="scheck"><input type="checkbox" data-act="selSave" data-id="' + it.id + '"' + (sel ? ' checked' : '') + '><span>비교</span></label>' +
        '<span class="save-cat">' + ci.def.icon + ' ' + esc(ci.def.title) + '</span>' +
        '<span class="save-date">' + fmtDate(it.upd) + '</span></div>' +
        '<div class="save-label">' + esc(it.label) + '</div>' +
        '<div class="save-hero"><b>' + esc(ci.res.hero.value) + '</b><span>' + esc(ci.res.hero.label) + '</span></div>' +
        '<div class="save-sub">' + esc(ci.res.hero.sub || '') + '</div>' +
        (it.memo ? '<div class="save-memo">📝 ' + esc(it.memo) + '</div>' : '') +
        '<div class="save-actions">' +
        '<button class="btn sm" type="button" data-act="loadSave" data-id="' + it.id + '">계산기에서 열기</button>' +
        '<button class="btn sm" type="button" data-act="editSave" data-id="' + it.id + '">이름·메모</button>' +
        '<button class="btn sm danger" type="button" data-act="delSave" data-id="' + it.id + '">삭제</button>' +
        '</div></div>';
    }).join('');
    if (cur.compareOpen) renderCompare(); else { $('#compareBox').hidden = true; $('#compareBox').innerHTML = ''; }
  }

  function selectedItems() {
    var all = D.sortedSaves();
    return all.filter(function (x) { return cur.compareSel.indexOf(x.id) >= 0; });
  }

  function showCompare() {
    var items = selectedItems();
    if (items.length < 2) { toast('비교할 항목을 2개 이상 골라 주세요 (최대 4개)', true); return; }
    cur.compareOpen = true;
    renderCompare();
    try { $('#compareBox').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
  }

  function renderCompare() {
    var items = selectedItems();
    if (items.length < 2) { cur.compareOpen = false; $('#compareBox').hidden = true; $('#compareBox').innerHTML = ''; return; }
    var box = $('#compareBox');
    box.hidden = false;
    box.innerHTML = '<div class="cmp-card"><div class="cmp-head"><h2>📊 비교 결과 (' + items.length + '개)</h2>' +
      '<button class="x" type="button" data-act="closeCompare">닫기 ✕</button></div>' +
      '<div class="cmp-body">' + buildCompareInner(items) + '</div>' +
      '<div class="row no-print" style="margin:10px 0 0"><button class="btn sm" type="button" data-act="printCompare">🖨 비교표 A4 인쇄</button></div></div>';
  }

  function buildCompareInner(items) {
    var computed = items.map(computeItem).filter(Boolean);
    if (computed.length < 2) return '<p class="tiny">비교할 항목을 읽지 못했어요.</p>';
    var sameCalc = computed.every(function (c) { return c.def.id === computed[0].def.id; });
    if (sameCalc) {
      /* 같은 계산기 → 같은 항목끼리 표로 */
      var labels = [];
      computed[0].res.rows.forEach(function (x) { if (!x.sec && x.k && labels.indexOf(x.k) < 0) labels.push(x.k); });
      var h = '<div class="cmp-scroll"><table class="cmp-table"><colgroup><col style="width:34%"></colgroup>' +
        '<thead><tr><th>항목</th>' + computed.map(function (c) {
          return '<th><div>' + esc(c.item.label) + '</div><div class="cmp-meta">' + esc(c.def.title) + '</div></th>';
        }).join('') + '</tr>' +
        '<tr><th class="hero">핵심 결과</th>' + computed.map(function (c) {
          return '<td class="hero">' + esc(c.res.hero.value) + '<div class="cmp-meta">' + esc(c.res.hero.label) + '</div></td>';
        }).join('') + '</tr></thead><tbody>';
      labels.forEach(function (k) {
        h += '<tr><th>' + esc(k) + '</th>' + computed.map(function (c) {
          var row = c.res.rows.filter(function (x) { return x.k === k; })[0];
          return '<td>' + esc(row ? row.v : '-') + '</td>';
        }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
      return h;
    }
    /* 다른 계산기 → 카드 나란히 */
    return '<div class="cmp-cols">' + computed.map(function (c) {
      var kp = (c.res.kpis || []).map(function (x) {
        return '<div class="kv"><span class="k">' + esc(x.k) + '</span><span class="v">' + esc(x.v) + '</span></div>';
      }).join('');
      return '<div class="cmp-col"><div class="cmp-meta">' + c.def.icon + ' ' + esc(c.def.title) + '</div>' +
        '<div class="nm">' + esc(c.item.label) + '</div>' +
        '<div class="l">' + esc(c.res.hero.label) + '</div>' +
        '<div class="h">' + esc(c.res.hero.value) + '</div>' +
        '<div class="l">' + esc(c.res.hero.sub || '') + '</div>' + kp + '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 저장·수정·삭제 ---------- */
  function saveCurrent() {
    var def = curDef(); if (!def) return;
    var defLabel = D.defaultLabel(def);
    modal({
      title: '💾 보관함에 저장',
      sub: def.title + ' 결과를 이름·메모와 함께 저장해요.',
      body: '<label class="field"><span class="flabel">이름 (라벨)</span><input id="mLabel" type="text" maxlength="80" value="' + esc(defLabel) + '"></label>' +
        '<label class="field"><span class="flabel">메모 (선택)</span><textarea id="mMemo" maxlength="500" placeholder="예) 2026 경덕 대표 급여 시뮬 — 연말 정산 전 확인"></textarea></label>',
      okText: '저장하기', cancelText: '취소',
      onOk: async function () {
        var label = (($('#mLabel') && $('#mLabel').value) || '').trim() || defLabel;
        var memo = (($('#mMemo') && $('#mMemo').value) || '').trim();
        D.addSave(def.id, label, memo, cur.values);
        await C.Store.saveNow(); S.schedule();
        renderCats();
        toast('보관함에 저장했어요');
        return true;
      }
    });
  }

  function editSave(id) {
    var it = D.sortedSaves().filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    modal({
      title: '✏️ 이름·메모 바꾸기',
      body: '<label class="field"><span class="flabel">이름 (라벨)</span><input id="mLabel" type="text" maxlength="80" value="' + esc(it.label) + '"></label>' +
        '<label class="field"><span class="flabel">메모</span><textarea id="mMemo" maxlength="500">' + esc(it.memo || '') + '</textarea></label>',
      okText: '저장', cancelText: '취소',
      onOk: async function () {
        D.updateSave(id, {
          label: (($('#mLabel') && $('#mLabel').value) || '').trim() || it.label,
          memo: (($('#mMemo') && $('#mMemo').value) || '').trim()
        });
        await C.Store.saveNow(); S.schedule();
        renderSaves(); toast('바꿨어요');
        return true;
      }
    });
  }

  async function delSave(id) {
    var it = D.sortedSaves().filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    if (!confirm('「' + it.label + '」을(를) 보관함에서 지울까요?')) return;
    D.removeSave(id);
    cur.compareSel = cur.compareSel.filter(function (x) { return x !== id; });
    await C.Store.saveNow(); S.schedule();
    renderSaves(); renderCats(); toast('지웠어요');
  }

  function loadSave(id) {
    var it = D.sortedSaves().filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    openCalc(it.calcId, it.inputs);
  }

  /* ---------- A4 인쇄 ---------- */
  function printCalcHTML() {
    var def = curDef(); var res = cur.result;
    if (!def || !res) return '';
    var now = new Date();
    var sub = now.getFullYear() + '.' + (now.getMonth() + 1) + '.' + now.getDate() + ' ' + C.pad(now.getHours()) + ':' + C.pad(now.getMinutes()) + ' · 참고용 예상 금액 (2025·2026 세법 기준)';
    var inputs = '<table class="p-table p-kv"><colgroup><col><col></colgroup><thead><tr><th>입력 항목</th><th>입력값</th></tr></thead><tbody>' +
      def.fields.filter(function (f) { return !f.if || f.if(cur.values); }).map(function (f) {
        return '<tr><td>' + esc(fieldLabel(f, cur.values)) + '</td><td>' + esc(fieldText(f, cur.values[f.id])) + '</td></tr>';
      }).join('') + '</tbody></table>';
    var kpis = (res.kpis || []).length ? '<div class="p-kpis">' + res.kpis.map(function (x) {
      return '<div class="p-kpi"><div class="k">' + esc(x.k) + '</div><div class="v">' + esc(x.v) + '</div></div>';
    }).join('') + '</div>' : '';
    var rows = (res.rows || []).map(function (x) {
      if (x.sec) return '<tr><td colspan="2" style="text-align:left;background:#f5f5f0;font-weight:800">' + esc(x.sec) + '</td></tr>';
      return '<tr><td>' + esc(x.k) + '</td><td class="num">' + esc(x.v) + (x.sub ? ' <span style="font-weight:400;color:#666">' + esc(x.sub) + '</span>' : '') + '</td></tr>';
    }).join('');
    var notes = (res.notes || []).concat(res.tips || []);
    return '<div class="p-head"><div class="p-title">사장님 세무·절세 계산기</div><div class="p-sub">' + esc(sub) + '</div></div>' +
      '<div class="p-cal">' + def.icon + ' ' + esc(def.title) + '</div>' +
      '<div class="p-desc">' + esc(def.desc) + '</div>' +
      '<div class="p-hero"><div class="k">' + esc(res.hero.label) + '</div><div class="v">' + esc(res.hero.value) + '</div><div class="s">' + esc(res.hero.sub || '') + '</div></div>' +
      kpis +
      '<div class="p-sec">입력값</div>' + inputs +
      '<div class="p-sec">상세 내역</div><table class="p-table"><colgroup><col style="width:46%"><col style="width:54%"></colgroup><tbody>' + rows + '</tbody></table>' +
      (notes.length ? '<div class="p-sec">참고 · 확인할 것</div><ul class="p-note">' + notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="p-sign">본 계산 결과는 참고용 예상 금액이며 세법·요율은 매년 바뀔 수 있습니다.</div>';
  }

  function printSavesHTML() {
    var all = D.sortedSaves();
    var now = new Date();
    var rows = all.map(function (it, i) {
      var ci = computeItem(it); if (!ci) return '';
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(it.label) + '</td><td>' + esc(ci.def.title) + '</td><td class="num">' + esc(ci.res.hero.value) + '</td><td>' + esc(it.memo || '') + '</td><td>' + fmtDate(it.upd) + '</td></tr>';
    }).join('');
    return '<div class="p-head"><div class="p-title">사장님 세무·절세 계산기 — 보관함</div><div class="p-sub">' +
      now.getFullYear() + '.' + (now.getMonth() + 1) + '.' + now.getDate() + ' · 저장한 계산 ' + all.length + '개 · 참고용 예상 금액</div></div>' +
      (all.length ? '<table class="p-table"><colgroup><col style="width:6%"><col style="width:23%"><col style="width:20%"><col style="width:15%"><col style="width:24%"><col style="width:12%"></colgroup>' +
        '<thead><tr><th>#</th><th>이름</th><th>계산기</th><th>핵심 결과</th><th>메모</th><th>저장</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p class="p-note">저장한 계산이 없습니다.</p>') +
      '<div class="p-sign">사장님 세무·절세 계산기 · 참고용 예상 금액</div>';
  }

  function printCompareHTML() {
    var items = selectedItems();
    if (items.length < 2) { toast('비교할 항목을 2개 이상 골라 주세요', true); return ''; }
    var inner = buildCompareInner(items);
    return '<div class="p-head"><div class="p-title">사장님 세무·절세 계산기 — 비교표</div><div class="p-sub">' +
      new Date().getFullYear() + '.' + (new Date().getMonth() + 1) + '.' + new Date().getDate() + ' · ' + items.length + '개 비교 · 참고용 예상 금액</div></div>' +
      inner.replace(/class="cmp-table"/g, 'class="p-table"').replace(/class="cmp-scroll"/g, '');
  }

  function doPrint(which) {
    var root = $('#printRoot');
    var html = '';
    if (which === 'calc') html = printCalcHTML();
    else if (which === 'saves') html = printSavesHTML();
    else if (which === 'compare') html = printCompareHTML();
    if (!html) return;
    root.innerHTML = html;
    try { window.print(); } catch (e) { toast('인쇄 창을 열지 못했습니다', true); }
  }

  /* ---------- 설정 ---------- */
  function renderSet() {
    var inf = S.info(), on = S.isOn();
    var stt = C.Store.state;
    var urlVal = inf.url || S.defaultUrl() || '';
    var html = '';
    html += '<div class="card">' +
      '<div class="card-head"><h2>🔄 구글 시트 동기화</h2><span class="sync-state' + (on ? ' on' : '') + '">' + (on ? '연결됨' : '연결 안 됨') + '</span></div>' +
      '<p class="tiny" style="margin-bottom:10px">보관함과 절세 점검표를 <b>암호문(AES-256-GCM)으로만</b> 구글 시트에 저장해 폰·PC가 이어져요. 자동 동기화는 조용히(알림 없이) 돌아가요.</p>' +
      '<label class="field"><span class="flabel">동기화 주소 (Apps Script 웹앱 /exec)</span><input id="syncUrl" type="text" autocomplete="off" value="' + esc(urlVal) + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
      '<label class="field"><span class="flabel">동기화 암호 ' + (on ? '(바꿀 때만 새로 입력)' : '(6자 이상)') + '</span><input id="syncPw" type="password" autocomplete="off" placeholder="' + (on ? '바꿀 때만 새로 입력' : '예) 세무계산기2026') + '"></label>' +
      '<div class="row"><button class="btn sm" type="button" data-act="genPw">암호 만들어 주기</button>' +
      '<button class="btn sm" type="button" data-act="syncHelp">시트·코드 준비 방법</button></div>' +
      '<div class="row"><button class="btn primary wide" type="button" data-act="syncConnect">' + (on ? '암호·주소 다시 연결' : '연결하기') + '</button>' +
      (on ? '<button class="btn" type="button" data-act="syncNow">지금 동기화</button>' : '') + '</div>' +
      (on ? '<div class="tiny" style="margin-bottom:10px">마지막 저장: ' + new Date(inf.at || Date.now()).toLocaleString('ko-KR') + ' · rev ' + (inf.rev || 0) +
        '<br>자동 동기화 <label class="switch"><input type="checkbox" id="syncAuto"' + (inf.auto !== false ? ' checked' : '') + '><i></i></label></div>' +
        '<div class="row"><button class="btn sm danger" type="button" data-act="syncOff">동기화 끊기</button></div>' : '') +
      '</div>';
    html += '<div class="card">' +
      '<div class="card-head"><h2>💾 내 자료</h2><span class="tiny" style="margin-left:auto">' + stt.saves.length + '개 저장</span></div>' +
      '<div class="row"><button class="btn sm" type="button" data-act="exportJson">JSON 내보내기</button>' +
      '<button class="btn sm" type="button" data-act="importJson">JSON 가져오기</button></div>' +
      '<input type="file" id="importFile" accept=".json,application/json" hidden>' +
      '<div class="row"><button class="btn sm danger" type="button" data-act="wipeAll">저장한 계산 모두 지우기</button></div>' +
      '<p class="tiny">자료는 이 기기에 암호(AES-256-GCM)로 저장돼요. JSON 내보내기는 직접 누를 때만 평문 파일을 만들어요.</p>' +
      '</div>';
    html += '<div class="card">' +
      '<div class="card-head"><h2>ℹ️ 이 앱에 대해</h2></div>' +
      '<p class="tiny" style="line-height:1.6">사장님 세무·절세 계산기 12가지 — 2025·2026년 대한민국 세법·4대보험 요율 기준의 <b>참고용 예상 금액</b>이에요. 실제 신고·납부 금액은 세무사·회계사 또는 국세청·4대보험 기관 안내로 꼭 확인해 주세요.</p>' +
      '<p class="tiny" style="line-height:1.6;margin-top:6px">회원가입이 없고 계산기는 바로바로 계산돼요. 보관함·점검표만 이 기기에 암호화 저장되고, 연결하면 암호문만 구글 시트로 동기화돼요.</p>' +
      '</div>';
    $('#setBody').innerHTML = html;

    var sw = $('#syncAuto');
    if (sw) sw.addEventListener('change', function () {
      var i = S.info(); i.auto = sw.checked; C.writeJSON(C.LS.sync, i);
      toast(sw.checked ? '자동 동기화를 켰어요' : '자동 동기화를 껐어요');
    });
    var imp = $('#importFile');
    if (imp) imp.addEventListener('change', async function () {
      var f = imp.files && imp.files[0]; if (!f) return;
      try {
        var text = await f.text();
        var r = D.importJSON(text);
        await C.Store.saveNow(); S.schedule();
        renderAll(); renderSet();
        toast('백업에서 ' + r.saves + '개를 불러왔어요');
      } catch (e) { toast(e.message || '백업 파일을 읽지 못했어요', true); }
      imp.value = '';
    });
  }

  async function syncConnect() {
    var url = (($('#syncUrl') && $('#syncUrl').value) || '').trim() || S.defaultUrl();
    var pw = (($('#syncPw') && $('#syncPw').value) || '').trim();
    var btn = document.querySelector('[data-act="syncConnect"]');
    if (!pw && S.isOn()) {
      try { btn && (btn.disabled = true); var r0 = await S.syncNow(); S.setDot('ok', r0.at); toast('지금 동기화했어요 (보관함 ' + r0.saves + '개)'); renderSet(); }
      catch (e) { S.setDot('off'); toast(e.message || '동기화하지 못했어요', true); }
      finally { if (btn) btn.disabled = false; }
      return;
    }
    if (!pw) { toast('동기화 암호를 입력해 주세요 (6자 이상)', true); return; }
    if (!url) { toast('동기화 주소를 입력해 주세요', true); return; }
    if (btn) btn.disabled = true;
    try {
      await S.connect(url, pw);
      var r = await S.syncNow();
      S.setDot('ok', r.at);
      toast('구글 시트에 연결했어요 — 보관함 ' + r.saves + '개 동기화');
      renderSet();
      if (cur.view === 'saves') renderSaves();
      renderCats();
    } catch (e) {
      var msg = e.message || '연결하지 못했습니다';
      if (msg.indexOf('암호') >= 0 && msg.indexOf('열지 못했') >= 0) { S.disconnect(); S.setDot(''); }
      else S.setDot('off');
      toast(msg, true);
    } finally { if (btn) btn.disabled = false; }
  }

  async function syncNow() {
    var btn = document.querySelector('[data-act="syncNow"]');
    if (btn) btn.disabled = true;
    try {
      var r = await S.syncNow(); S.setDot('ok', r.at);
      toast(r.skipped ? '동기화할 자료가 없어요' : '동기화했어요 (보관함 ' + r.saves + '개)');
      renderSet();
      if (cur.view === 'saves') renderSaves();
    } catch (e) { S.setDot('off'); toast(e.message || '동기화하지 못했어요', true); }
    finally { if (btn) btn.disabled = false; }
  }

  async function syncHelp() {
    var code = '';
    try {
      if (scriptCache == null) scriptCache = await S.loadScript();
      code = scriptCache;
    } catch (e) { toast('동기화 코드를 불러오지 못했어요', true); return; }
    modal({
      title: '📗 구글 시트 동기화 준비 방법',
      sub: '이미 만들어 둔 시트 「사장님 세무계산기 동기화」에 연결돼 있어요. 새로 만들 때만 아래 순서대로 하세요.',
      body: '<div class="sheet-help"><ol>' +
        '<li>구글 드라이브에서 새 스프레드시트를 만들고 이름을 <b>사장님 세무계산기 동기화</b>로 정해요.</li>' +
        '<li>메뉴 <b>확장 프로그램 → Apps Script</b>를 열고, 기본 코드를 지운 뒤 아래 코드를 붙여넣어 저장해요.</li>' +
        '<li><b>배포 → 새 배포</b> → 유형 <b>웹앱</b> · 실행 <b>나</b> · 액세스 <b>모든 사용자</b>로 배포해요.</li>' +
        '<li>나온 <b>/exec</b> 주소를 복사해 설정의 「동기화 주소」에 붙여넣고 암호(6자 이상)를 정해 연결해요.</li>' +
        '</ol>' +
        '<div class="row"><button class="btn mint sm" type="button" data-act="copyCode">📋 코드 복사</button><span class="tiny">아래 코드는 암호문만 보관해요</span></div>' +
        '<pre class="code-box" id="codeBox">' + esc(code) + '</pre></div>',
      cancelText: '닫기'
    });
    var cp = document.querySelector('[data-act="copyCode"]');
    if (cp) cp.addEventListener('click', function () { copyText(code); });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); toast('복사했어요 — Apps Script 편집기에 붙여넣으세요'); return; }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      toast('복사했어요 — Apps Script 편집기에 붙여넣으세요');
    } catch (e2) { toast('복사하지 못했어요. 코드 상자를 길게 눌러 복사해 주세요', true); }
  }

  function exportJson() {
    try {
      var txt = D.exportJSON();
      var d = new Date();
      var name = '사장님세무계산기_백업_' + d.getFullYear() + C.pad(d.getMonth() + 1) + C.pad(d.getDate()) + '.json';
      var blob = new Blob([txt], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      toast('백업 파일을 내려받았어요');
    } catch (e) { toast('내보내지 못했어요', true); }
  }

  async function wipeAll() {
    if (!confirm('저장한 계산과 점검표 체크를 모두 지울까요? 되돌릴 수 없어요.')) return;
    var s = C.Store.state, now = Date.now();
    s.saves.forEach(function (x) { s.tomb[x.id] = now; });
    s.saves = [];
    Object.keys(s.checklist).forEach(function (k) { s.checklist[k] = { on: false, upd: now }; });
    await C.Store.saveNow(); S.schedule();
    cur.compareSel = []; cur.compareOpen = false;
    renderAll(); renderSet(); toast('모두 지웠어요');
  }

  /* ---------- 입력 이벤트 (app.js에서 위임 호출) ---------- */
  function onFormInput(e) {
    var el = e.target; if (!el || !el.dataset || !el.dataset.fid) return;
    var fid = el.dataset.fid, kind = el.dataset.kind;
    if (!kind || kind === 'date' || el.tagName === 'SELECT') return;
    var v = el.value;
    if (kind === 'money' || kind === 'number') {
      var digits = String(v).replace(/[^0-9]/g, '');
      cur.values[fid] = digits ? Number(digits) : 0;
      var out = digits ? Number(digits).toLocaleString('ko-KR') : '';
      if (el.value !== out) el.value = out;
    } else if (kind === 'percent') {
      var m = String(v).replace(',', '.').match(/^\d{0,3}(\.\d{0,2})?/);
      var raw = m ? m[0] : '';
      cur.values[fid] = raw === '' || raw === '.' ? 0 : Number(raw);
      if (el.value !== raw) el.value = raw;
    }
    updateResult();
  }

  function onFormChange(e) {
    var el = e.target; if (!el || !el.dataset || !el.dataset.fid) return;
    if (el.tagName === 'SELECT' || el.dataset.kind === 'date') {
      cur.values[el.dataset.fid] = el.value;
      updateResult();
    }
  }

  function onFormClick(e) {
    var b = e.target.closest ? e.target.closest('.seg button[data-fid]') : null;
    if (!b) return;
    var fid = b.dataset.fid;
    cur.values[fid] = b.dataset.val;
    $$('.seg button[data-fid="' + fid + '"]').forEach(function (x) { x.classList.toggle('on', x === b); });
    applyVis(curDef());
    updateResult();
  }

  /* ---------- 동작(click/change 위임) ---------- */
  async function act(el, e) {
    var a = el.dataset.act, id = el.dataset.id;
    if (a === 'cat') { setCat(el.dataset.cat); return; }
    if (a === 'openCalc') { openCalc(id); return; }
    if (a === 'loadSave') { loadSave(id); return; }
    if (a === 'editSave') { editSave(id); return; }
    if (a === 'delSave') { delSave(id); return; }
    if (a === 'selSave') {
      if (el.checked) {
        if (cur.compareSel.indexOf(id) < 0) {
          if (cur.compareSel.length >= 4) { el.checked = false; toast('한 번에 4개까지 비교할 수 있어요', true); return; }
          cur.compareSel.push(id);
        }
      } else cur.compareSel = cur.compareSel.filter(function (x) { return x !== id; });
      renderSaves();
      return;
    }
    if (a === 'closeCompare') { cur.compareOpen = false; renderSaves(); return; }
    if (a === 'printCompare') { doPrint('compare'); return; }
    if (a === 'check') {
      var c = C.Store.state.checklist[id] || { on: false, upd: 0 };
      c.on = !!el.checked; c.upd = Date.now();
      C.Store.state.checklist[id] = c;
      await C.Store.saveNow(); S.schedule();
      var n = D.checklistCount();
      var item = el.closest('.check-item'); if (item) item.classList.toggle('on', c.on);
      var cnt = $('#checkCount'); if (cnt) cnt.textContent = n + ' / ' + T.CHECKLIST.length + ' 완료';
      var bar = document.querySelector('.check-bar i'); if (bar) bar.style.width = Math.round(n / T.CHECKLIST.length * 100) + '%';
      return;
    }
    if (a === 'genPw') {
      var inp = $('#syncPw'); if (inp) { inp.value = S.suggestPassword(); inp.type = 'text'; }
      toast('암호를 만들었어요 — 적어 두고 연결하세요');
      return;
    }
    if (a === 'syncConnect') { syncConnect(); return; }
    if (a === 'syncNow') { syncNow(); return; }
    if (a === 'syncOff') {
      if (!confirm('이 기기에서 구글 시트 동기화 연결을 끊을까요? (시트의 암호문은 그대로 남아요)')) return;
      S.disconnect(); S.setDot(''); renderSet(); toast('동기화 연결을 끊었어요'); return;
    }
    if (a === 'syncHelp') { syncHelp(); return; }
    if (a === 'exportJson') { exportJson(); return; }
    if (a === 'importJson') { var f = $('#importFile'); if (f) f.click(); return; }
    if (a === 'wipeAll') { wipeAll(); return; }
  }

  function renderAll() {
    renderHome();
    if (cur.view === 'saves') renderSaves();
    if (cur.view === 'calc') renderCalc();
    if (cur.view === 'set') renderSet();
  }

  function onSynced() {
    if (cur.view === 'saves') renderSaves();
    if (cur.view === 'calc' && cur.calcId === 'bep') renderChecklist();
    renderCats();
  }

  global.TC.UI = {
    cur: cur, go: go, setCat: setCat, openCalc: openCalc, renderAll: renderAll, renderHome: renderHome,
    renderSaves: renderSaves, renderSet: renderSet, renderChecklist: renderChecklist, updateResult: updateResult,
    onFormInput: onFormInput, onFormChange: onFormChange, onFormClick: onFormClick, act: act,
    saveCurrent: saveCurrent, doPrint: doPrint, showCompare: showCompare, syncHelp: syncHelp,
    onSynced: onSynced, toast: toast, modal: modal, curValues: function () { return cur.values; }
  };
})(window);
