/* ============================================================
   사장님 세무·절세 계산기 — data.js
   보관함(저장한 계산)·절세 점검표·기기 간 합치기
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.TC, T = global.TaxCalcEngine;

  function st() { return C.Store.state; }

  /* 두 기기의 자료를 합친다 — 같은 id 는 더 최근(upd) 것을 쓰고, 지운 것은 tomb 로 남긴다 */
  function mergeStates(a, b) {
    a = C.normalizeState(a); b = C.normalizeState(b);
    var saves = {}, tomb = {};
    function putTomb(src) {
      Object.keys(src.tomb || {}).forEach(function (id) {
        var ts = Number(src.tomb[id]) || 0;
        if (!tomb[id] || ts > tomb[id]) tomb[id] = ts;
      });
    }
    putTomb(a); putTomb(b);
    function putSaves(src) {
      (src.saves || []).forEach(function (s) {
        if (tomb[s.id] && tomb[s.id] >= s.upd) return;
        if (!saves[s.id] || s.upd > saves[s.id].upd) saves[s.id] = s;
      });
    }
    putSaves(a); putSaves(b);
    var checklist = {};
    [a, b].forEach(function (src) {
      Object.keys(src.checklist || {}).forEach(function (k) {
        var cur = checklist[k], nxt = src.checklist[k];
        if (!cur || (nxt.upd || 0) > (cur.upd || 0)) checklist[k] = nxt;
      });
    });
    var out = C.emptyState();
    out.saves = Object.keys(saves).map(function (k) { return saves[k]; });
    out.checklist = checklist;
    out.tomb = tomb;
    out.settings = Object.assign({}, b.settings || {}, a.settings || {});
    out.updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0, Date.now());
    /* tomb 중 너무 오래된 것(1년)은 정리 */
    var cut = Date.now() - 365 * 24 * 3600 * 1000;
    Object.keys(out.tomb).forEach(function (k) { if ((out.tomb[k] || 0) < cut) delete out.tomb[k]; });
    return out;
  }

  /* 저장한 항목에 이름 붙이기 (기본 이름: 계산기 이름 + 날짜) */
  function defaultLabel(calc) {
    var d = new Date();
    return calc.title.replace(/ 계산기$/, '') + ' · ' + (d.getMonth() + 1) + '/' + d.getDate();
  }

  function addSave(calcId, label, memo, inputs) {
    var s = st();
    var calc = T.getCalc(calcId);
    if (!calc) return null;
    var now = Date.now();
    var item = {
      id: C.uid('s'), calcId: calcId,
      label: String(label || '').trim() || (calc ? defaultLabel(calc) : '계산 결과'),
      memo: String(memo || '').trim(),
      inputs: C.cleanInputs(inputs), upd: now
    };
    s.saves.push(item);
    return item;
  }

  function updateSave(id, patch) {
    var s = st();
    s.saves.forEach(function (x) {
      if (x.id === id) {
        if (patch.label != null) x.label = String(patch.label).slice(0, 80);
        if (patch.memo != null) x.memo = String(patch.memo).slice(0, 500);
        x.upd = Date.now();
      }
    });
  }

  function removeSave(id) {
    var s = st();
    s.saves = s.saves.filter(function (x) { return x.id !== id; });
    s.tomb[id] = Date.now();
  }

  function sortedSaves() {
    return st().saves.slice().sort(function (a, b) { return (b.upd || 0) - (a.upd || 0); });
  }

  /* 절세 점검표 */
  function checklistOn(id) { var c = st().checklist[id]; return !!(c && c.on); }
  function toggleChecklist(id) {
    var s = st();
    var cur = s.checklist[id] || { on: false, upd: 0 };
    s.checklist[id] = { on: !cur.on, upd: Date.now() };
    return s.checklist[id].on;
  }
  function checklistCount() {
    var n = 0;
    T.CHECKLIST.forEach(function (c) { if (checklistOn(c.id)) n++; });
    return n;
  }

  /* JSON 백업 (내보내기용 — 사용자가 직접 누를 때만 평문으로 만든다) */
  function exportJSON() {
    var s = st();
    return JSON.stringify({
      app: '사장님 세무·절세 계산기', v: 1, exportedAt: new Date().toISOString(),
      saves: s.saves, checklist: s.checklist
    }, null, 2);
  }
  function importJSON(text) {
    var j = JSON.parse(String(text || ''));
    if (!j || (!Array.isArray(j.saves) && !j.checklist)) throw new Error('사장님 세무계산기 백업 파일이 아니에요.');
    var incoming = C.normalizeState({ v: 1, saves: j.saves || [], checklist: j.checklist || {}, tomb: {} });
    var merged = mergeStates(st(), incoming);
    var cur = st();
    cur.saves = merged.saves; cur.checklist = merged.checklist; cur.tomb = merged.tomb;
    return { saves: cur.saves.length };
  }

  global.TC.Data = {
    st: st, mergeStates: mergeStates, defaultLabel: defaultLabel, addSave: addSave, updateSave: updateSave,
    removeSave: removeSave, sortedSaves: sortedSaves, checklistOn: checklistOn, toggleChecklist: toggleChecklist,
    checklistCount: checklistCount, exportJSON: exportJSON, importJSON: importJSON
  };
})(window);
