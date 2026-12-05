/* ============================================================
   ai-capture — ui.js
   화면 그리기 · 검수 표 편집 · 내역 · 설정
   ============================================================ */
(function (global) {
  'use strict';
  var KD = global.KD, P = global.KDParse, D = global.KDCapData, AI = global.KDAI, OCR = global.KDOCR;

  var U = {
    store: null, sync: null, draft: null, lastImage: null, lastImageUrl: '',
    view: 'capture', filter: 'all', search: '', ocrBusy: false, bound: false
  };

  function el(id) { return document.getElementById(id); }
  function state() { return U.store.get(); }
  function save() { U.store.save(); }
  function go(v) {
    U.view = v;
    ['capture', 'review', 'docs', 'set'].forEach(function (k) {
      var sec = el('v-' + k);
      if (sec) sec.hidden = k !== v;
    });
    KD.$$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === v); });
    if (v === 'docs') renderDocs();
    if (v === 'set') renderSettings();
    if (v === 'review') renderReview();
    if (v === 'capture') renderStatline();
    try { history.replaceState(null, '', '#' + v); } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ══════════ 통계줄 · AI 상태 ══════════ */
  function hasKey() { return !!AI.keyOf(state()); }
  function renderStatline() {
    var st = D.stats(state());
    el('stMonth').textContent = '이번 달 ' + st.month + '건 · ' + KD.won(st.monthAmount);
    el('stTotal').textContent = '저장 ' + st.total + '건';
    el('stMode').textContent = hasKey() ? '✨ AI 정밀 인식 켜짐' : '무료 모드';
    var ai = el('aiNoteText');
    if (ai) ai.innerHTML = hasKey()
      ? '글은 이 기기 안에서 분석합니다. <b>AI 정밀 분석</b>을 누르면 내 Gemini 키로 한 번 더 정확하게 읽습니다.'
      : '글은 이 기기 안에서만 분석됩니다. AI 키가 없어도 무료 분석은 그대로 됩니다.';
    var b = el('btnSync');
    if (b) b.classList.toggle('sync-on', !!(U.sync && U.sync.isOn()));
  }

  /* ══════════ 인식 ══════════ */
  var SAMPLE = '안녕하세요 사장님~\n이번 주 금요일까지 부탁드려요.\n\n굴비(특) 10박스 45,000\n김 5속 12,000원\n오징어 3kg 2만원\n멸치 20봉 8,000\n\n배송은 새벽에 부탁드립니다.\n- OO수산 드림';

  function setProgress(p, text) {
    var box = el('ocrProg');
    if (!box) return;
    box.hidden = false;
    el('ocrBar').style.width = Math.round((p || 0) * 100) + '%';
    el('ocrTxt').textContent = text || '읽는 중…';
  }
  function hideProgress() { var b = el('ocrProg'); if (b) setTimeout(function () { b.hidden = true; }, 700); }

  async function handleImage(file) {
    if (!file || U.ocrBusy) return;
    if (!/^image\//.test(file.type)) { KD.toast('사진 파일만 올릴 수 있습니다', true); return; }
    U.ocrBusy = true;
    var url = '';
    try {
      var reader = new FileReader();
      var dataUrl = await new Promise(function (res, rej) {
        reader.onload = function () { res(String(reader.result || '')); };
        reader.onerror = rej;
        reader.readAsDataURL(file);
      });
      U.lastImageUrl = dataUrl;
      U.lastImage = file;
      var prev = el('imgPreview');
      if (prev) {
        prev.hidden = false;
        prev.innerHTML = '<img src="' + dataUrl + '" alt="올린 사진" style="width:100%;max-height:180px;object-fit:contain;border-radius:10px;border:1px solid var(--line);background:#fff">';
      }
      var aiBtn = el('btnAiImage');
      if (aiBtn) aiBtn.hidden = !hasKey();
      setProgress(0.02, '사진 준비 중…');
      var text = await OCR.recognize(file, function (status, p) { setProgress(Math.max(0.03, Math.min(0.98, p)), status + '…'); });
      setProgress(1, '글자를 다 읽었습니다');
      if (!text || text.replace(/\s/g, '').length < 4) {
        KD.toast('사진에서 글자를 찾지 못했습니다 · 더 밝게 다시 찍어 주세요', true);
        setProgress(1, '글자를 찾지 못했습니다');
        hideProgress();
        return;
      }
      el('rawText').value = text;
      U.lastOcr = text;
      hideProgress();
      if (hasKey() && state().settings.autoAi) {
        await aiFromImage();
      } else {
        var doc = await P.parse(text, { source: 'image' });
        startDraft(doc, '사진에서 ' + doc.items.length + '개 품목을 읽었습니다');
      }
    } catch (e) {
      KD.toast(String((e && e.message) || e), true);
      setProgress(1, '읽지 못했습니다');
      hideProgress();
    } finally {
      U.ocrBusy = false;
    }
  }

  async function aiFromText() {
    if (!hasKey()) { KD.toast('설정에서 Gemini 무료 키를 먼저 넣어 주세요'); go('set'); return; }
    var text = el('rawText').value.trim();
    if (!text) { KD.toast('주문 글을 먼저 붙여넣어 주세요', true); return; }
    var btn = el('btnAiText');
    btn.disabled = true; btn.textContent = '✨ AI가 읽는 중…';
    try {
      var doc = await AI.fromText(state(), text);
      startDraft(doc, 'AI가 ' + doc.items.length + '개 품목을 읽었습니다');
    } catch (e) {
      KD.toast(String((e && e.message) || e), true);
      /* AI가 안 되면 무료 파서로 그대로 정리한다 */
      var fb = P.parse(text, { source: 'text' });
      if (fb.items.length) startDraft(fb, 'AI 대신 무료 분석으로 ' + fb.items.length + '개 품목을 정리했습니다');
    } finally {
      btn.disabled = false; btn.textContent = '✨ AI로 정밀 분석';
    }
  }

  async function aiFromImage() {
    if (!hasKey()) { KD.toast('설정에서 Gemini 무료 키를 먼저 넣어 주세요'); go('set'); return; }
    if (!U.lastImageUrl) { KD.toast('사진을 먼저 올려 주세요', true); return; }
    var btn = el('btnAiImage');
    btn.disabled = true; btn.textContent = '✨ AI가 사진을 읽는 중…';
    var hint = el('rawText').value.trim().slice(0, 1500);
    try {
      var doc = await AI.fromImage(state(), U.lastImageUrl, hint);
      startDraft(doc, 'AI가 사진에서 ' + doc.items.length + '개 품목을 읽었습니다');
    } catch (e) {
      KD.toast(String((e && e.message) || e), true);
      if (hint) {
        var fb = P.parse(hint, { source: 'image' });
        if (fb.items.length) startDraft(fb, 'AI 대신 OCR 글자로 ' + fb.items.length + '개 품목을 정리했습니다');
      }
    } finally {
      btn.disabled = false; btn.textContent = '✨ AI로 사진 정밀 판독 (Gemini 키)';
    }
  }

  function parseText() {
    var text = el('rawText').value.trim();
    if (!text) { KD.toast('주문 글을 먼저 붙여넣어 주세요', true); return; }
    if (hasKey() && state().settings.autoAi) { aiFromText(); return; }
    var doc = P.parse(text, { source: 'text' });
    if (!doc.items.length) { KD.toast('품목을 찾지 못했습니다 · AI 정밀 분석을 눌러 보세요', true); }
    startDraft(doc, doc.items.length + '개 품목을 읽었습니다');
  }

  /* ══════════ 검수 ══════════ */
  function startDraft(doc, msg) {
    var d = D.normalizeDoc(Object.assign({}, doc, { id: KD.uid('doc'), savedAt: 0, upd: Date.now() }));
    U.draft = d;
    state().draft = d;
    save();
    renderReview();
    go('review');
    if (msg) KD.toast(msg);
  }

  function ensureDraft() {
    if (U.draft) return U.draft;
    var st = state();
    if (st.draft) { U.draft = st.draft; return U.draft; }
    U.draft = D.normalizeDoc({ id: KD.uid('doc'), kind: 'order', partner: '', date: KD.todayStr(), items: [], vatMode: 'included' });
    return U.draft;
  }

  function recalcDraft() {
    var d = U.draft;
    if (!d) return;
    D.recalc(d);
    d.fp = P.fingerprint(d);
    state().draft = d;
  }

  function matchOf(it) {
    return D.matchCatalog(state().catalog, it.name, it.spec);
  }

  function rowMatchHtml(i) {
    var it = U.draft.items[i];
    var m = matchOf(it);
    if (!m || m.sim < 0.5) {
      var hasCat = (state().catalog || []).length > 0;
      return hasCat ? '<span class="matchline low">사전에 비슷한 품목 없음</span>' : '';
    }
    var pr = m.item.price != null ? KD.won(m.item.price) : '단가 없음';
    return '<span class="matchline">사전 ' + Math.round(m.sim * 100) + '% · ' + KD.esc(m.item.name) + ' ' + pr +
      ' <button type="button" data-apply="' + i + '" data-cat="' + KD.esc(m.item.id) + '">적용</button></span>';
  }

  function renderRows() {
    var d = U.draft;
    var body = el('revBody');
    if (!body) return;
    body.innerHTML = (d.items || []).map(function (it, i) {
      return '<div class="item" data-i="' + i + '">' +
        '<div class="ihead"><span class="no">' + (i + 1) + '</span>' +
        '<input class="name" data-f="name" data-i="' + i + '" value="' + KD.esc(it.name) + '" placeholder="품명" autocomplete="off">' +
        '<button class="del" type="button" data-del="' + i + '" aria-label="이 줄 지우기">✕</button></div>' +
        '<div class="igrid">' +
        '<label>규격<input class="spec" data-f="spec" data-i="' + i + '" value="' + KD.esc(it.spec || '') + '" placeholder="특/중"></label>' +
        '<label>수량<input class="qty" data-f="qty" data-i="' + i + '" value="' + KD.esc(String(it.qty == null ? '' : it.qty)) + '" inputmode="decimal"></label>' +
        '<label>단위<input class="unit" data-f="unit" data-i="' + i + '" value="' + KD.esc(it.unit || '') + '" placeholder="박스"></label>' +
        '</div>' +
        '<div class="igrid2">' +
        '<label>단가<input class="price" data-f="price" data-i="' + i + '" value="' + (it.price == null ? '' : it.price) + '" inputmode="numeric" placeholder="0"></label>' +
        '<label>금액<input class="amt" data-f="amount" data-i="' + i + '" value="' + (it.amount == null ? '' : it.amount) + '" inputmode="numeric" placeholder="0"></label>' +
        '<button class="flip" type="button" data-flip="' + i + '" title="단가와 금액을 서로 바꿈">↔</button>' +
        '</div>' +
        rowMatchHtml(i) +
      '</div>';
    }).join('') || '<div class="empty" style="padding:14px">품목이 없습니다. 아래 <b>＋ 품목 줄 추가</b>를 눌러 주세요.</div>';
    renderTotals();
  }

  function renderTotals() {
    var d = U.draft;
    if (!d) return;
    D.recalc(d);
    el('revSupply').textContent = KD.won(d.supply);
    el('revVatAmt').textContent = KD.won(d.vat);
    el('revTotal').textContent = KD.won(d.total);
    el('revVatLine').style.display = d.vatMode === 'excluded' ? '' : 'none';
    var f = el('revVat');
    if (f && f.value !== d.vatMode) f.value = d.vatMode;
  }

  function renderBanners() {
    var d = U.draft;
    var box = el('revBanners');
    if (!box) return;
    var html = '';
    if (d.warnings && d.warnings.length) {
      html += '<div class="warnbox"><b>확인이 필요합니다</b><ul>' +
        d.warnings.map(function (w) { return '<li>' + KD.esc(w) + '</li>'; }).join('') + '</ul></div>';
    }
    var dup = P.findDuplicate((state().docs || []).filter(function (x) { return x.id !== d.id; }), d);
    if (dup) {
      html += '<div class="dupbox">⚠️ <b>' + KD.esc(dup.partner || '같은 거래처') + '</b> ' + KD.dayLabel(dup.date) +
        ' · ' + KD.won(dup.total) + ' 문서와 같아 보입니다. <button class="btn xs line" type="button" data-dup="' + KD.esc(dup.id) + '">그 문서 열기</button></div>';
    }
    box.innerHTML = html;
  }

  function renderReview() {
    var d = ensureDraft();
    renderBanners();
    var st = state();
    el('revKind').value = d.kind;
    el('revPartner').value = d.partner || '';
    el('revDate').value = d.date || '';
    el('revDue').value = d.due || '';
    el('revVat').value = d.vatMode;
    el('revMemo').value = d.memo || '';
    el('revTitle').textContent = (d.savedAt ? '📝 저장된 문서' : '📝 검수') + (d.partner ? ' · ' + d.partner : '');
    var dl = el('partnerList');
    if (dl) {
      var names = {};
      (st.partners || []).forEach(function (p) { names[p.name] = 1; });
      (st.docs || []).forEach(function (x) { if (x.partner) names[x.partner] = 1; });
      dl.innerHTML = Object.keys(names).map(function (n) { return '<option value="' + KD.esc(n) + '"></option>'; }).join('');
    }
    el('revRaw').textContent = d.raw || '(원문 없음 — 직접 입력)';
    renderRows();
    renderStatline();
  }

  function updateRow(i, f, val) {
    var d = U.draft, it = d.items[i];
    if (!it) return;
    if (f === 'qty' || f === 'price' || f === 'amount') {
      var n = KD.num(val);
      it[f] = n;
      if (f === 'price') {
        it.amount = Math.round((n || 0) * (it.qty || 1));
      } else if (f === 'amount') {
        it.price = it.qty ? Math.round((n || 0) / it.qty) : n;
      } else if (f === 'qty') {
        if (it.price != null) it.amount = Math.round(it.price * (n || 1));
      }
      it.guess = '';
    } else {
      it[f] = String(val || '');
    }
    recalcDraft();
    renderTotals();
    /* 금액 칸만 새로 그린다 */
    var tr = document.querySelector('#revBody [data-i="' + i + '"]');
    if (tr) {
      var amt = tr.querySelector('[data-f="amount"]');
      if (amt && document.activeElement !== amt) amt.value = it.amount == null ? '' : it.amount;
      var pr = tr.querySelector('[data-f="price"]');
      if (pr && document.activeElement !== pr) pr.value = it.price == null ? '' : it.price;
    }
  }

  function updateMatchLine(i) {
    var tr = document.querySelector('#revBody .item[data-i="' + i + '"]');
    if (!tr) return;
    var line = tr.querySelector('.matchline');
    if (!line) return;
    var tmp = document.createElement('span');
    tmp.innerHTML = rowMatchHtml(i);
    line.replaceWith(tmp.firstChild);
  }

  function addRow() {
    var d = ensureDraft();
    d.items.push({ name: '', spec: '', qty: 1, unit: '개', price: null, amount: 0, guess: '' });
    recalcDraft();
    renderRows();
    var rows = document.querySelectorAll('#revBody .item');
    var last = rows[rows.length - 1];
    if (last) { var inp = last.querySelector('[data-f="name"]'); if (inp) inp.focus(); }
  }

  function flipRow(i) {
    var it = U.draft.items[i];
    if (!it) return;
    var q = it.qty || 1;
    var amt = it.amount;
    it.amount = it.price;
    it.price = amt == null ? null : Math.round(amt / q);
    it.guess = '';
    recalcDraft();
    renderRows();
    updateMatchLine(i);
    save();
  }

  /* ══════════ 저장 · 내보내기 ══════════ */
  function saveDoc(force) {
    var d = ensureDraft();
    recalcDraft();
    if (!d.items.length) { KD.toast('품목이 없습니다 · 품목 줄을 추가해 주세요', true); return; }
    if (!d.partner) { KD.toast('거래처 이름을 넣어 주세요', true); el('revPartner').focus(); return; }
    d.partner = String(d.partner).trim();
    var r = D.saveDoc(state(), d, force);
    if (r.dup) {
      var m = KD.sheet({
        title: '같은 문서가 이미 있습니다',
        body: '<p style="font-size:13.5px;line-height:1.7">' + KD.esc(r.dup.partner) + ' · ' + KD.dayLabel(r.dup.date) + ' · <b>' + KD.won(r.dup.total) + '</b>' +
          '<br><span style="color:#5f6c79;font-size:12px">같은 날 같은 금액의 문서가 이미 저장돼 있습니다. 사진을 두 번 올렸다면 취소하세요.</span></p>',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="dupGo">그래도 저장</button>'
      });
      m.$('#dupGo').onclick = function () { m.close(); reallySave(); };
      return;
    }
    reallySave();
  }
  function reallySave() {
    var d = U.draft;
    d.savedAt = Date.now();
    D.saveDoc(state(), d, true);
    state().draft = null;
    save();
    U.store.saveNow();
    KD.toast('저장했습니다 · 경영 대시보드 미수금 장부에 반영됩니다');
    U.draft = null;
    go('docs');
    renderStatline();
    if (U.sync && U.sync.isOn()) U.sync.auto();
  }

  function docFileBase(d) {
    return (d.kind === 'statement' ? '거래명세서' : '발주서') + '_' + (d.partner || '거래처') + '_' + (d.date || KD.todayStr());
  }
  function exportCsv(d) {
    KD.download(docFileBase(d) + '.csv', KD.csvText(D.docRows(d)), 'text/csv;charset=utf-8');
    KD.toast('CSV 파일을 만들었습니다');
  }
  function exportXlsx(d) {
    var ok = false;
    try {
      ok = KD.xlsxDownload([{ name: d.kind === 'statement' ? '거래명세서' : '발주서', rows: D.docRows(d) }], docFileBase(d) + '.xlsx');
    } catch (e) { ok = false; }
    if (!ok) { KD.toast('엑셀 도구를 불러오지 못해 CSV로 저장합니다'); exportCsv(d); return; }
    KD.toast('엑셀 파일을 만들었습니다');
  }
  function exportDocsXlsx(docs) {
    var ok = false;
    try { ok = KD.xlsxDownload([{ name: '문서별 품목', rows: D.allRows(docs) }], '발주명세서_모음_' + KD.stamp() + '.xlsx'); } catch (e) { ok = false; }
    if (!ok) { KD.download('발주명세서_모음_' + KD.stamp() + '.csv', KD.csvText(D.allRows(docs)), 'text/csv;charset=utf-8'); KD.toast('CSV로 저장했습니다'); return; }
    KD.toast('엑셀 파일을 만들었습니다');
  }

  function printDoc(d) {
    var rows = (d.items || []).map(function (it, i) {
      return '<tr><td style="text-align:center">' + (i + 1) + '</td><td>' + KD.esc(it.name) + '</td><td style="text-align:center">' + KD.esc(it.spec || '') + '</td>' +
        '<td class="r">' + KD.fmt(it.qty) + '</td><td style="text-align:center">' + KD.esc(it.unit || '') + '</td>' +
        '<td class="r">' + (it.price == null ? '' : KD.fmt(it.price)) + '</td><td class="r">' + KD.fmt(it.amount) + '</td></tr>';
    }).join('');
    var html =
      '<div class="ph"><div><h1>' + (d.kind === 'statement' ? '거래명세서' : '발주서') + '</h1>' +
      '<div style="font-size:9.5pt">(주)경덕농수산 · 수산물 도매</div></div>' +
      '<div class="meta">거래처: <b>' + KD.esc(d.partner || '') + '</b><br>거래일: ' + KD.esc(d.date || '') +
      (d.due ? '<br>납기일: ' + KD.esc(d.due) : '') + '</div></div>' +
      '<table><thead><tr><th style="width:8mm">No</th><th>품명</th><th style="width:16mm">규격</th><th style="width:14mm">수량</th>' +
      '<th style="width:12mm">단위</th><th style="width:22mm">단가</th><th style="width:26mm">금액</th></tr></thead><tbody>' + rows +
      '<tr class="sum"><td colspan="6" style="text-align:right">공급가액</td><td class="r">' + KD.fmt(d.supply) + '</td></tr>' +
      (d.vatMode === 'excluded' ? '<tr class="sum"><td colspan="6" style="text-align:right">부가세</td><td class="r">' + KD.fmt(d.vat) + '</td></tr>' : '') +
      '<tr class="sum"><td colspan="6" style="text-align:right">합계</td><td class="r">' + KD.fmt(d.total) + '</td></tr>' +
      '</tbody></table>' +
      (d.memo ? '<div class="note">메모: ' + KD.esc(d.memo) + '</div>' : '') +
      '<div class="signbox">공급자: (주)경덕농수산<br>인수자: ______________ (인)</div>' +
      '<div class="foot"><span>출력일 ' + KD.todayStr() + '</span><span>경덕농수산 통합포털 · AI 발주 인식</span></div>';
    KD.printHTML(html);
  }

  /* ══════════ 내역 ══════════ */
  function filteredDocs() {
    var st = state(), q = U.search.trim().toLowerCase(), m = KD.thisMonth();
    return (st.docs || []).filter(function (d) {
      if (U.filter === 'order' && d.kind !== 'order') return false;
      if (U.filter === 'statement' && d.kind !== 'statement') return false;
      if (U.filter === 'month' && KD.monthOf(d.date) !== m) return false;
      if (q) {
        var hay = [d.partner, d.memo, (d.items || []).map(function (it) { return it.name; }).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function renderDocs() {
    var list = filteredDocs();
    var st = state();
    el('docsCount').textContent = list.length + ' / ' + (st.docs || []).length + '건';
    el('docList').innerHTML = list.map(function (d) {
      var names = (d.items || []).map(function (it) { return it.name; }).slice(0, 4).join(' · ');
      var dup = P.findDuplicate((st.docs || []).filter(function (x) { return x.id !== d.id; }), d);
      return '<div class="doc" data-doc="' + KD.esc(d.id) + '">' +
        '<div class="l1"><span class="tagbadge ' + (d.kind === 'statement' ? 'st' : '') + '">' + (d.kind === 'statement' ? '명세서' : '발주') + '</span>' +
        '<span class="nm">' + KD.esc(d.partner || '(거래처 없음)') + '</span>' +
        '<span class="amt">' + KD.won(d.total) + '</span></div>' +
        '<div class="l2"><span>' + KD.dayLabel(d.date) + '</span><span>' + (d.items || []).length + '개 품목</span>' +
        (d.due ? '<span>납기 ' + KD.dayLabel(d.due) + '</span>' : '') +
        (d.source === 'ai-image' || d.source === 'ai-text' ? '<span class="tagbadge ai">AI</span>' : '') +
        (dup ? '<span style="color:#b45309">⚠️ 비슷한 문서</span>' : '') + '</div>' +
        '<div class="l2" style="margin-top:3px"><span>' + KD.esc(names) + '</span></div>' +
        '<div class="l3">' +
        '<button class="btn xs line" type="button" data-open="' + KD.esc(d.id) + '">열기·수정</button>' +
        '<button class="btn xs line" type="button" data-kakao="' + KD.esc(d.id) + '">카톡 복사</button>' +
        '<button class="btn xs line" type="button" data-csv="' + KD.esc(d.id) + '">CSV</button>' +
        '<button class="btn xs line" type="button" data-print="' + KD.esc(d.id) + '">인쇄</button>' +
        '<button class="btn xs danger" type="button" data-rm="' + KD.esc(d.id) + '">삭제</button>' +
        '</div></div>';
    }).join('') || '<div class="empty">아직 저장한 문서가 없습니다.<br>인식 화면에서 카톡 글을 붙여넣어 보세요.</div>';
  }

  function findDoc(id) {
    var hit = null;
    (state().docs || []).forEach(function (d) { if (d.id === id) hit = d; });
    return hit;
  }

  /* ══════════ 설정 ══════════ */
  function renderSettings() {
    var st = state(), s = st.settings || {};
    var key = AI.keyOf(st);
    el('aiStateLbl').textContent = key ? '정밀 인식 켜짐' : '무료 모드';
    var ki = el('gemKey');
    ki.value = '';
    ki.placeholder = key ? '저장됨 (' + KD.maskKey(key) + ') — 바꿀 때만 새로 넣으세요' : '키를 넣으면 손글씨·복잡한 표도 정밀 인식';
    el('gemModel').value = s.aiModel || '';
    el('autoAiLbl').textContent = s.autoAi ? '켜짐' : '꺼짐';
    el('swAutoAi').classList.toggle('on', !!s.autoAi);
    el('linkLbl').textContent = s.linkDash === false ? '꺼짐' : '켜짐';
    el('swLink').classList.toggle('on', s.linkDash !== false);
    var u = KD.user();
    el('whoName').textContent = u ? (u.name || u.id) : '포털 계정 없음';
    el('whoId').textContent = u ? u.id : '-';
    el('whoRole').textContent = u && String(u.role) === 'admin' ? '관리자' : '직원';
    el('setDocN').textContent = (st.docs || []).length;
    el('setCatN').textContent = (st.catalog || []).length;
    el('lastSaved').textContent = st.updatedAt ? new Date(st.updatedAt).toLocaleString('ko-KR') : '-';
    renderCatalog();
    renderSync();
  }

  function renderCatalog() {
    var st = state();
    var q = (el('catSearch').value || '').trim().toLowerCase();
    var list = (st.catalog || []).filter(function (c) { return !q || (c.name + ' ' + (c.spec || '')).toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return (b.upd || 0) - (a.upd || 0); });
    el('catCount').textContent = (st.catalog || []).length + '개';
    el('catList').innerHTML = list.slice(0, 200).map(function (c) {
      return '<div class="catrow"><span class="nm">' + KD.esc(c.name) + (c.spec ? ' <span class="tiny">(' + KD.esc(c.spec) + ')</span>' : '') +
        '</span><span class="pr">' + (c.price == null ? '-' : KD.won(c.price)) + ' / ' + KD.esc(c.unit || '') + '</span>' +
        '<button class="del" type="button" data-catdel="' + KD.esc(c.id) + '" aria-label="품목 지우기">✕</button></div>';
    }).join('') || '<div class="empty" style="padding:12px">품목이 없습니다. 저장하거나 붙여넣어 주세요.</div>';
  }

  function renderSync() {
    var inf = U.sync ? U.sync.info() : { url: '', key: '' };
    var on = !!(inf.url && inf.key);
    el('syncStateLbl').textContent = on ? '연결됨' : '꺼짐';
    var stt = U.sync ? U.sync.status() : { state: 'off', msg: '', at: 0 };
    el('syncStatus').innerHTML = on
      ? '연결됨 · rev ' + (inf.rev || 0) + (stt.at ? ' · ' + new Date(stt.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' ' + KD.esc(stt.msg || '') : '')
      : '연결되지 않았습니다 — 주소와 암호키를 넣고 연결을 누르세요';
    el('syncUrl').value = inf.url || '';
    el('syncKey').value = '';
    el('syncKey').placeholder = inf.key ? '저장됨 — 바꿀 때만 새로 넣으세요' : '나만 아는 암호키 (6자 이상)';
    var b = el('btnSync'); if (b) b.classList.toggle('sync-on', on);
  }

  function importCatalogText(text) {
    var st = state();
    var n = 0;
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var parts = t.split(/\s*[,;\t]\s*/);
      var name = (parts[0] || '').trim();
      if (!name || /^품명|^품목$|^name$/i.test(name)) return;
      var price = KD.num(parts[1]);
      var unit = (parts[2] || '개').trim();
      var hit = null;
      (st.catalog || []).forEach(function (c) { if (D.keyOfName(c.name) === D.keyOfName(name)) hit = c; });
      if (hit) { if (price != null) hit.price = price; hit.unit = unit; hit.upd = Date.now(); }
      else { st.catalog.push({ id: KD.uid('it'), name: name.slice(0, 40), spec: '', unit: unit.slice(0, 8), price: price, src: 'import', upd: Date.now() }); }
      n++;
    });
    save();
    renderCatalog();
    return n;
  }

  /* ══════════ 동기화 코드 ══════════ */
  function loadSyncCode() {
    return fetch('apps-script/ai-capture-sync.gs', { cache: 'no-store' }).then(function (r) {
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

    el('btnSample').addEventListener('click', function () { el('rawText').value = SAMPLE; el('rawText').focus(); });
    el('btnParse').addEventListener('click', parseText);
    el('btnAiText').addEventListener('click', aiFromText);
    el('btnAiImage').addEventListener('click', aiFromImage);
    el('btnOcrHelp').addEventListener('click', function () {
      KD.sheet({
        title: '사진은 이렇게 읽습니다',
        body: '<div style="font-size:13px;line-height:1.8">' +
          '① 발주서·명세서를 <b>밝은 곳에서 반듯하게</b> 찍습니다.<br>' +
          '② <b>브라우저 OCR</b>이 이 기기 안에서 글자를 뽑습니다(무료, 사진은 밖으로 나가지 않음).<br>' +
          '③ 같은 파서가 품명·수량·단가·금액을 표로 정리합니다.<br>' +
          '④ 손글씨거나 표가 복잡하면 <b>AI로 사진 정밀 판독</b>(Gemini 무료 키)을 누르세요.<br><br>' +
          '<span style="color:#5f6c79;font-size:12px">사진 한 장은 보통 5~15초 걸립니다. 처음 한 번은 한국어 글자 파일(1.5MB)을 이 기기에 받습니다.</span></div>',
        foot: '<button class="btn primary" type="button" data-x="1">알겠습니다</button>'
      });
    });

    ['fileCam', 'filePic'].forEach(function (id) {
      el(id).addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) handleImage(f);
      });
    });
    var drop = el('drop');
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('hot'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('hot'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleImage(f);
    });

    /* 검수 입력 */
    ['revKind', 'revPartner', 'revDate', 'revDue', 'revVat', 'revMemo'].forEach(function (id) {
      el(id).addEventListener('change', syncReviewFields);
      el(id).addEventListener('input', syncReviewFields);
    });
    function syncReviewFields() {
      var d = ensureDraft();
      var prevKind = d.kind;
      d.kind = el('revKind').value;
      /* 문서 종류를 바꾸면 부가세 방식도 그 종류의 기본값으로 */
      if (d.kind !== prevKind) {
        d.vatMode = d.kind === 'statement' ? 'excluded' : 'included';
        el('revVat').value = d.vatMode;
      }
      d.partner = el('revPartner').value.trim();
      d.date = el('revDate').value || KD.todayStr();
      d.due = el('revDue').value || '';
      d.vatMode = el('revVat').value;
      d.memo = el('revMemo').value;
      recalcDraft();
      renderTotals();
      save();
    }

    var body = el('revBody');
    body.addEventListener('input', function (e) {
      var t = e.target;
      var f = t.getAttribute('data-f');
      if (!f) return;
      var i = Number(t.getAttribute('data-i'));
      updateRow(i, f, t.value);
      save();
      if (f === 'name') updateMatchLine(i);
    });
    body.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var flip = t.getAttribute('data-flip');
      if (flip != null) { flipRow(Number(flip)); return; }
      var del = t.getAttribute('data-del');
      if (del != null) {
        var d = U.draft;
        d.items.splice(Number(del), 1);
        recalcDraft(); renderRows(); save();
        return;
      }
      var ap = t.getAttribute('data-apply');
      if (ap != null) {
        var it = U.draft.items[Number(ap)];
        var cid = t.getAttribute('data-cat');
        var c = null;
        (state().catalog || []).forEach(function (x) { if (x.id === cid) c = x; });
        if (it && c) {
          if (c.name) it.name = c.name;
          if (c.spec) it.spec = c.spec;
          if (c.unit) it.unit = c.unit;
          if (c.price != null) { it.price = c.price; it.amount = Math.round(c.price * (it.qty || 1)); }
          recalcDraft(); renderRows(); save();
          KD.toast('사전 품목·단가를 넣었습니다');
        }
      }
    });
    el('revBanners').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var dup = t.getAttribute('data-dup');
      if (dup) openDoc(dup);
    });

    el('btnAddRow').addEventListener('click', addRow);
    el('btnSaveDoc').addEventListener('click', function () { saveDoc(false); });
    el('btnCopyKakao').addEventListener('click', function () {
      var d = ensureDraft(); recalcDraft();
      KD.copyText(P.kakaoText(d, el('revPartner').value.trim())).then(function (ok) {
        KD.toast(ok ? '카톡 정리본을 복사했습니다 · 카톡에 붙여넣으세요' : '복사하지 못했습니다', !ok);
      });
    });
    el('btnCsvDoc').addEventListener('click', function () { var d = ensureDraft(); recalcDraft(); exportCsv(d); });
    el('btnXlsxDoc').addEventListener('click', function () { var d = ensureDraft(); recalcDraft(); exportXlsx(d); });
    el('btnPrintDoc').addEventListener('click', function () { var d = ensureDraft(); recalcDraft(); printDoc(d); });
    el('btnCopyRaw').addEventListener('click', function () {
      KD.copyText(ensureDraft().raw || '').then(function (ok) { KD.toast(ok ? '원문을 복사했습니다' : '복사하지 못했습니다', !ok); });
    });
    el('btnFresh').addEventListener('click', function () {
      U.draft = D.normalizeDoc({ id: KD.uid('doc'), kind: 'order', partner: '', date: KD.todayStr(), items: [], vatMode: 'included' });
      state().draft = U.draft; save(); renderReview();
      KD.toast('새 문서를 열었습니다');
    });

    /* 내역 */
    el('docSearch').addEventListener('input', KD.debounce(function () { U.search = el('docSearch').value; renderDocs(); }, 200));
    el('docFilters').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      U.filter = b.getAttribute('data-k');
      KD.$$('#docFilters .chip').forEach(function (c) { c.classList.toggle('on', c === b); });
      renderDocs();
    });
    el('btnDocsCsv').addEventListener('click', function () {
      var docs = filteredDocs();
      if (!docs.length) { KD.toast('내려받을 문서가 없습니다', true); return; }
      KD.download('발주명세서_모음_' + KD.stamp() + '.csv', KD.csvText(D.allRows(docs)), 'text/csv;charset=utf-8');
      KD.toast('CSV 파일을 만들었습니다');
    });
    el('btnDocsXlsx').addEventListener('click', function () {
      var docs = filteredDocs();
      if (!docs.length) { KD.toast('내려받을 문서가 없습니다', true); return; }
      exportDocsXlsx(docs);
    });
    el('docList').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var d;
      if ((d = t.getAttribute('data-open'))) { openDoc(d); return; }
      if ((d = t.getAttribute('data-kakao'))) {
        var doc = findDoc(d);
        if (doc) KD.copyText(P.kakaoText(doc, doc.partner)).then(function (ok) { KD.toast(ok ? '카톡 정리본을 복사했습니다' : '복사하지 못했습니다', !ok); });
        return;
      }
      if ((d = t.getAttribute('data-csv'))) { var x = findDoc(d); if (x) exportCsv(x); return; }
      if ((d = t.getAttribute('data-print'))) { var y = findDoc(d); if (y) printDoc(y); return; }
      if ((d = t.getAttribute('data-rm'))) {
        var z = findDoc(d);
        if (!z) return;
        var m = KD.sheet({
          title: '문서를 지울까요?',
          body: '<p style="font-size:13.5px">' + KD.esc(z.partner || '') + ' · ' + KD.dayLabel(z.date) + ' · <b>' + KD.won(z.total) + '</b><br><span style="font-size:12px;color:#5f6c79">지우면 되돌릴 수 없습니다. (다른 기기에도 지운 것으로 표시됩니다)</span></p>',
          foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn danger" type="button" id="rmGo">지우기</button>'
        });
        m.$('#rmGo').onclick = function () {
          D.deleteDoc(state(), z.id); save(); U.store.saveNow(); m.close(); renderDocs(); renderStatline();
          KD.toast('지웠습니다');
        };
      }
    });

    /* 설정 */
    el('btnSaveKey').addEventListener('click', function () {
      var v = AI.normKey(el('gemKey').value);
      if (!v) { KD.toast('키를 넣어 주세요', true); return; }
      if (!AI.looksLikeKey(v)) { KD.toast('키 모양이 아닙니다 (AQ.… 또는 AIza…)', true); return; }
      var st = state();
      st.settings.geminiKey = v;
      save(); U.store.saveNow();
      renderSettings(); renderStatline();
      KD.toast('키를 저장했습니다 (' + (AI.keyKind(v) || '기타') + ')');
    });
    el('btnClearKey').addEventListener('click', function () {
      var st = state(); st.settings.geminiKey = ''; save(); U.store.saveNow();
      renderSettings(); renderStatline(); KD.toast('키를 지웠습니다 · 무료 모드로 돌아갑니다');
    });
    el('btnTestKey').addEventListener('click', async function () {
      var st = state();
      var typed = AI.normKey(el('gemKey').value);
      if (typed) { st.settings.geminiKey = typed; save(); }
      if (!AI.keyOf(st)) { KD.toast('먼저 키를 넣어 주세요', true); return; }
      var b = el('btnTestKey');
      b.disabled = true; b.textContent = '확인 중…';
      try {
        await AI.testKey(st);
        await U.store.saveNow();
        KD.toast('AI 연결이 정상입니다');
        renderSettings(); renderStatline();
      } catch (e) {
        KD.toast(String((e && e.message) || e), true);
      } finally { b.disabled = false; b.textContent = '연결 확인'; }
    });
    el('gemModel').addEventListener('change', function () {
      var st = state(); st.settings.aiModel = el('gemModel').value; save();
      KD.toast('모델을 바꿨습니다');
    });
    el('swAutoAi').addEventListener('click', function () {
      var st = state(); st.settings.autoAi = !st.settings.autoAi; save(); renderSettings();
    });
    el('swLink').addEventListener('click', function () {
      var st = state(); st.settings.linkDash = st.settings.linkDash === false; save(); renderSettings();
    });
    el('btnPushDash').addEventListener('click', async function () {
      await U.store.saveNow();
      KD.toast('대시보드를 열면 바로 반영됩니다');
      setTimeout(function () { location.href = '../exec-dashboard/?stay=1'; }, 500);
    });

    el('catSearch').addEventListener('input', KD.debounce(renderCatalog, 180));
    el('btnCatAdd').addEventListener('click', function () {
      var m = KD.sheet({
        title: '품목 추가',
        body: '<label class="fld">품명</label><input class="inp" id="ncName" placeholder="예: 굴비">' +
          '<div class="grid2" style="margin-top:9px"><div><label class="fld">단가(원)</label><input class="inp" id="ncPrice" inputmode="numeric" placeholder="45000"></div>' +
          '<div><label class="fld">단위</label><input class="inp" id="ncUnit" placeholder="박스"></div></div>',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn primary" type="button" id="ncOk">추가</button>'
      });
      m.$('#ncOk').onclick = function () {
        var nm = m.$('#ncName').value.trim();
        if (!nm) { KD.toast('품명을 넣어 주세요', true); return; }
        var st = state();
        st.catalog.push({ id: KD.uid('it'), name: nm.slice(0, 40), spec: '', unit: (m.$('#ncUnit').value || '개').trim(), price: KD.num(m.$('#ncPrice').value), src: 'manual', upd: Date.now() });
        save(); m.close(); renderCatalog(); renderSettings();
      };
    });
    el('btnCatImport').addEventListener('click', function () {
      var n = importCatalogText(el('catBulk').value);
      el('catBulk').value = '';
      KD.toast(n + '개 품목을 넣었습니다');
      renderSettings();
    });
    el('catFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var txt = String(r.result || '');
        try { txt = new TextDecoder('utf-8').decode(new Uint8Array(r.result)); } catch (er) {}
        var n = importCatalogText(txt.replace(/^\uFEFF/, ''));
        KD.toast(n + '개 품목을 넣었습니다'); renderSettings();
      };
      r.readAsArrayBuffer(f);
    });
    el('catList').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var id = t.getAttribute('data-catdel');
      if (!id) return;
      var st = state();
      st.catalog = (st.catalog || []).filter(function (c) { return c.id !== id; });
      st.tomb = st.tomb || {}; st.tomb[id] = Date.now();
      save(); renderCatalog(); renderSettings();
    });

    el('btnSyncConnect').addEventListener('click', async function () {
      var url = el('syncUrl').value.trim();
      var key = el('syncKey').value.trim();
      var inf = U.sync.info();
      if (!key && inf.key) { KD.toast('새 암호키를 넣어 주세요(바꿀 때만)', true); return; }
      var b = el('btnSyncConnect');
      b.disabled = true; b.textContent = '연결 중…';
      try {
        await U.sync.connect(url, key);
        await U.store.saveNow();
        renderSync(); KD.toast('구글 시트에 연결했습니다');
        U.sync.now().then(function () { renderSync(); renderStatline(); }).catch(function (e) { KD.toast(String(e.message || e), true); });
      } catch (e) {
        KD.toast(String((e && e.message) || e), true);
      } finally { b.disabled = false; b.textContent = '연결'; }
    });
    el('btnSyncNow').addEventListener('click', async function () {
      if (!U.sync.isOn()) { KD.toast('먼저 연결해 주세요', true); return; }
      var b = el('btnSyncNow');
      b.disabled = true; b.textContent = '동기화 중…';
      try {
        await U.sync.now();
        renderSync(); renderStatline(); renderReview(); KD.toast('동기화했습니다');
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
            body: '<div style="font-size:12.5px;line-height:1.8">① 새 구글 시트를 만듭니다.<br>② 메뉴 <b>확장 프로그램 → Apps Script</b> 에 붙여넣습니다.<br>③ <b>배포 → 새 배포 → 웹앱</b> (실행: 나, 액세스: 모든 사용자) 로 배포합니다.<br>④ 나온 <b>/exec</b> 주소를 위 칸에 넣고 암호키를 정해 연결합니다.</div>' +
              (ok ? '<p class="tiny" style="margin-top:8px">코드를 클립보드에 복사했습니다.</p>' : ''),
            foot: '<button class="btn primary" type="button" data-x="1">닫기</button>'
          });
        });
      }).catch(function (e) { KD.toast(String(e.message || e), true); });
    });
    el('btnSyncCodeDl').addEventListener('click', function () {
      loadSyncCode().then(function (code) {
        KD.download('ai-capture-sync.gs', code, 'text/plain;charset=utf-8');
        KD.toast('시트 코드 파일을 내려받았습니다');
      }).catch(function (e) { KD.toast(String(e.message || e), true); });
    });

    el('btnWipe').addEventListener('click', function () {
      var m = KD.sheet({
        title: '이 기기 자료를 모두 지울까요?',
        body: '<p style="font-size:13.5px;line-height:1.7">문서·품목 사전·동기화 설정을 이 기기에서 지웁니다.<br><b>되돌릴 수 없습니다.</b> 시트에 올린 암호문은 그대로 남습니다.</p>',
        foot: '<button class="btn" type="button" data-x="1">취소</button><button class="btn danger" type="button" id="wipeGo">모두 지우기</button>'
      });
      m.$('#wipeGo').onclick = async function () {
        m.close();
        U.store.reset();
        U.draft = null;
        await U.store.saveNow();
        renderAll(); go('capture');
        KD.toast('이 기기 자료를 지웠습니다');
      };
    });

    window.addEventListener('hashchange', function () {
      var v = (location.hash || '').replace('#', '');
      if (v && ['capture', 'review', 'docs', 'set'].indexOf(v) >= 0) go(v);
    });
  }

  function openDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    U.draft = D.normalizeDoc(Object.assign({}, d));
    state().draft = U.draft;
    save();
    renderReview();
    go('review');
  }

  function renderAll() {
    renderStatline();
    if (U.view === 'review') renderReview();
    if (U.view === 'docs') renderDocs();
    if (U.view === 'set') renderSettings();
  }

  global.KDCapUI = {
    U: U, bind: bind, go: go, renderAll: renderAll, renderReview: renderReview, renderDocs: renderDocs,
    renderSettings: renderSettings, renderStatline: renderStatline, renderSync: renderSync,
    startDraft: startDraft, saveDoc: saveDoc, printDoc: printDoc, SAMPLE: SAMPLE, openDoc: openDoc
  };
})(window);
