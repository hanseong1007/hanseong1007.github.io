/* ============================================================
   ai-capture — data.js
   문서(발주서·명세서) 보관 · 품목 사전 · 중복 확인 · 내보내기
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, P = global.KDParse;

  function empty() {
    return {
      v: 1,
      docs: [],
      draft: null,
      catalog: [],
      partners: [],
      settings: { geminiKey: '', aiModel: '', autoAi: true, linkDash: true, vatMode: 'included' },
      tomb: {},
      updatedAt: 0
    };
  }

  function str(v, max) { var s = String(v == null ? '' : v).trim(); return s.slice(0, max || 80); }
  function numOrNull(v) {
    if (v == null || v === '') return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }

  function normalizeItem(it) {
    if (!it || !it.name) return null;
    var qty = numOrNull(it.qty);
    var price = numOrNull(it.price);
    var amount = numOrNull(it.amount);
    return {
      name: str(it.name, 40), spec: str(it.spec, 20),
      qty: qty == null ? 1 : qty,
      unit: str(it.unit || '개', 8) || '개',
      price: price,
      amount: amount == null ? Math.round((price || 0) * (qty == null ? 1 : qty)) : amount,
      guess: str(it.guess, 20)
    };
  }

  function recalc(doc) {
    if (!doc) return doc;
    var supply = 0;
    (doc.items || []).forEach(function (it) {
      if (it.amount == null && it.price != null) it.amount = Math.round(it.price * (it.qty || 1));
      supply += Number(it.amount) || 0;
    });
    doc.supply = supply;
    if (doc.vatMode === 'excluded') {
      doc.vat = Math.round(supply * 0.1);
      doc.total = supply + doc.vat;
    } else {
      doc.vat = 0;
      doc.total = supply;
    }
    return doc;
  }

  function normalizeDoc(d) {
    if (!d || typeof d !== 'object') return null;
    var items = (Array.isArray(d.items) ? d.items : []).map(normalizeItem).filter(Boolean);
    var out = {
      id: str(d.id, 40) || KD.uid('doc'),
      kind: d.kind === 'statement' ? 'statement' : 'order',
      partner: str(d.partner, 40),
      partnerId: str(d.partnerId, 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? d.date : KD.todayStr(),
      due: /^\d{4}-\d{2}-\d{2}$/.test(String(d.due || '')) ? d.due : '',
      items: items,
      vatMode: d.vatMode === 'excluded' ? 'excluded' : 'included',
      notes: Array.isArray(d.notes) ? d.notes.map(function (s) { return str(s, 80); }).filter(Boolean).slice(0, 6) : [],
      raw: String(d.raw || '').slice(0, 8000),
      source: str(d.source || 'text', 20),
      ai: !!d.ai,
      warnings: Array.isArray(d.warnings) ? d.warnings.slice(0, 6) : [],
      fp: str(d.fp, 32),
      savedAt: Number(d.savedAt) || 0,
      upd: Number(d.upd) || Date.now(),
      memo: str(d.memo, 120)
    };
    recalc(out);
    if (!out.fp) out.fp = P.fingerprint(out);
    return out;
  }

  function normalize(s) {
    var base = empty();
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.docs = (Array.isArray(s.docs) ? s.docs : []).map(normalizeDoc).filter(Boolean)
      .sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    out.catalog = (Array.isArray(s.catalog) ? s.catalog : []).map(function (c) {
      if (!c || !c.name) return null;
      return {
        id: str(c.id, 40) || KD.uid('it'), name: str(c.name, 40), spec: str(c.spec, 20),
        unit: str(c.unit || '개', 8), price: numOrNull(c.price),
        src: str(c.src || 'manual', 12), upd: Number(c.upd) || Date.now()
      };
    }).filter(Boolean);
    out.partners = (Array.isArray(s.partners) ? s.partners : []).map(function (p) {
      if (!p || !p.name) return null;
      return { id: str(p.id, 40) || KD.uid('pt'), name: str(p.name, 40), phone: str(p.phone, 24), memo: str(p.memo, 80), upd: Number(p.upd) || Date.now() };
    }).filter(Boolean);
    out.draft = s.draft ? normalizeDoc(s.draft) : null;
    out.settings = Object.assign(base.settings, s.settings || {});
    out.settings.sync = s.settings && s.settings.sync ? s.settings.sync : undefined;
    out.tomb = (s.tomb && typeof s.tomb === 'object') ? s.tomb : {};
    out.docs = out.docs.filter(function (d) { return !(out.tomb[d.id] && out.tomb[d.id] >= (d.upd || 0)); });
    out.updatedAt = Number(s.updatedAt) || 0;
    return out;
  }

  /* ---------- 품목 사전 ---------- */
  function keyOfName(name) { return String(name || '').replace(/\s+/g, '').toLowerCase(); }
  function matchCatalog(catalog, name, spec) {
    var best = null;
    var target = keyOfName(name);
    if (!target) return null;
    (catalog || []).forEach(function (c) {
      var s = KD.similar(target, keyOfName(c.name));
      if (spec && c.spec && spec === c.spec) s += 0.08;
      if (!best || s > best.sim) best = { item: c, sim: s };
    });
    if (best && best.sim >= 0.5) return best;
    return null;
  }
  function learnItems(state, items, src) {
    var n = 0;
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var k = keyOfName(it.name);
      var hit = null;
      (state.catalog || []).forEach(function (c) { if (keyOfName(c.name) === k) hit = c; });
      if (hit) {
        if (it.price != null) { hit.price = it.price; }
        if (it.unit) hit.unit = it.unit;
        if (it.spec) hit.spec = it.spec;
        hit.upd = Date.now();
      } else {
        state.catalog.push({
          id: KD.uid('it'), name: str(it.name, 40), spec: str(it.spec, 20), unit: str(it.unit || '개', 8),
          price: it.price == null ? null : it.price, src: src || 'history', upd: Date.now()
        });
        n++;
      }
    });
    return n;
  }
  function upsertPartner(state, name) {
    var nm = str(name, 40);
    if (!nm) return null;
    var hit = null;
    (state.partners || []).forEach(function (p) { if (p.name === nm) hit = p; });
    if (hit) return hit;
    hit = { id: KD.uid('pt'), name: nm, phone: '', memo: '', upd: Date.now() };
    state.partners.push(hit);
    return hit;
  }

  /* ---------- 저장 ---------- */
  function saveDoc(state, draft, force) {
    var doc = normalizeDoc(Object.assign({}, draft));
    doc.upd = Date.now();
    var dup = P.findDuplicate((state.docs || []).filter(function (d) { return d.id !== doc.id; }), doc);
    if (dup && !force) return { dup: dup, doc: doc };
    var i = -1;
    (state.docs || []).forEach(function (d, idx) { if (d.id === doc.id) i = idx; });
    if (i >= 0) state.docs[i] = doc;
    else { doc.id = doc.id || KD.uid('doc'); doc.savedAt = Date.now(); state.docs.unshift(doc); }
    if (!doc.savedAt) doc.savedAt = Date.now();
    learnItems(state, doc.items, 'history');
    upsertPartner(state, doc.partner);
    return { dup: null, doc: doc };
  }
  function deleteDoc(state, id) {
    state.tomb = state.tomb || {};
    state.tomb[id] = Date.now();
    state.docs = (state.docs || []).filter(function (d) { return d.id !== id; });
  }

  /* ---------- 내보내기 ---------- */
  function docRows(doc) {
    var rows = [['품명', '규격', '수량', '단위', '단가', '금액']];
    (doc.items || []).forEach(function (it) {
      rows.push([it.name, it.spec || '', it.qty, it.unit, it.price == null ? '' : it.price, it.amount]);
    });
    rows.push(['공급가액', '', '', '', '', doc.supply]);
    if (doc.vatMode === 'excluded') rows.push(['부가세', '', '', '', '', doc.vat]);
    rows.push(['합계', '', '', '', '', doc.total]);
    return rows;
  }
  function allRows(docs) {
    var rows = [['거래일', '종류', '거래처', '품명', '규격', '수량', '단위', '단가', '금액', '문서합계', '납기', '출처']];
    docs.forEach(function (d) {
      (d.items || []).forEach(function (it) {
        rows.push([d.date, d.kind === 'statement' ? '거래명세서' : '발주서', d.partner, it.name, it.spec || '',
          it.qty, it.unit, it.price == null ? '' : it.price, it.amount, d.total, d.due || '',
          d.source === 'ai-image' || d.source === 'ai-text' ? 'AI' : (d.source === 'image' ? '사진' : '글')]);
      });
    });
    return rows;
  }

  function stats(state) {
    var docs = state.docs || [];
    var m = KD.thisMonth(), today = KD.todayStr();
    var out = { total: docs.length, month: 0, today: 0, monthAmount: 0, todayAmount: 0, partners: {} };
    docs.forEach(function (d) {
      if (KD.monthOf(d.date) === m) { out.month++; out.monthAmount += Number(d.total) || 0; }
      if (d.date === today) { out.today++; out.todayAmount += Number(d.total) || 0; }
      if (d.partner) out.partners[d.partner] = (out.partners[d.partner] || 0) + 1;
    });
    return out;
  }

  /* ---------- 기기 간 합치기 ---------- */
  function merge(local, remote) {
    var a = normalize(local), b = normalize(remote);
    var tomb = Object.assign({}, a.tomb || {}, b.tomb || {});
    Object.keys(tomb).forEach(function (k) {
      var x = Number(a.tomb[k]) || 0, y = Number(b.tomb[k]) || 0;
      tomb[k] = Math.max(x, y);
    });
    var docs = KD.mergeList(a.docs, b.docs, a.tomb, b.tomb).filter(function (d) { return !(tomb[d.id] && tomb[d.id] >= (d.upd || 0)); });
    var catById = {};
    KD.mergeList(a.catalog, b.catalog, a.tomb, b.tomb).forEach(function (c) {
      var k = keyOfName(c.name) + '|' + (c.spec || '');
      var prev = catById[k];
      if (!prev || (c.upd || 0) >= (prev.upd || 0)) catById[k] = c;
    });
    var partners = {};
    KD.mergeList(a.partners, b.partners, a.tomb, b.tomb).forEach(function (p) {
      var prev = partners[p.name];
      if (!prev || (p.upd || 0) >= (prev.upd || 0)) partners[p.name] = p;
    });
    var out = {
      v: 1, docs: docs,
      catalog: Object.keys(catById).map(function (k) { return catById[k]; }),
      partners: Object.keys(partners).map(function (k) { return partners[k]; }),
      settings: a.settings, draft: a.draft, tomb: tomb,
      updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0)
    };
    out.docs.sort(function (x, y) { return (y.savedAt || 0) - (x.savedAt || 0); });
    return normalize(out);
  }

  global.KDCapData = {
    empty: empty, normalize: normalize, normalizeDoc: normalizeDoc, recalc: recalc,
    matchCatalog: matchCatalog, learnItems: learnItems, upsertPartner: upsertPartner,
    saveDoc: saveDoc, deleteDoc: deleteDoc, docRows: docRows, allRows: allRows,
    stats: stats, merge: merge, keyOfName: keyOfName
  };
})(window);
