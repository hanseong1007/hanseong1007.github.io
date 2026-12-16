/* ══════════════════════════════════════════════════════════════════
   케어허브 — 📝 일지·서류 (특이사항 → AI 초안 → 수정 → A4 인쇄)
   탭: 업무수행일지 · 급여제공기록지 · 급여제공계획서·결과평가 · 낙상·욕창 위험도 · 보관함
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const AI = window.CareAI;
  const esc = C.esc, $ = C.$;

  let jtab = 'write';
  let jform = { rid: '', date: '', tags: [], memo: '', time: '' };
  let jdraft = null;
  let rform = { rid: '', date: '' };
  let rdraft = null;
  let pform = { rid: '' };
  let pdraft = null;
  let kform = { rid: '' };
  let kdraft = null;

  const FALL_FACTORS = [
    { key: 'age', text: '연령 75세 이상', w: 10 },
    { key: 'func', text: '신체·인지 기능 저하 (1·2등급·인지지원)', w: 15 },
    { key: 'gait', text: '보행 불안정·보조기구 사용', w: 20 },
    { key: 'history', text: '낙상 병력', w: 25 },
    { key: 'pain', text: '통증·관절 질환', w: 10 },
    { key: 'bp', text: '혈압 상승·어지럼', w: 10 },
    { key: 'sleep', text: '수면 부족·수면제 복용', w: 15 },
    { key: 'cog', text: '인지·정서 상태 저하', w: 10 }
  ];
  const PLAN_REASONS = ['1. 신규', '2. 기능상태 변화', '3. 급여 종류·내용 변경', '4. 급여 시간·횟수 변경', '5. 재계약', '6. 모니터링 결과 반영'];

  function resOptions(sel) {
    return '<option value="">— 수급자 선택 —</option>' + C.activeResidents().map(r =>
      '<option value="' + esc(r.id) + '"' + (sel === r.id ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(C.gradeLabel(r)) + ')</option>').join('');
  }
  function gradeBadge(r) { return window.Care.home ? window.Care.home.gradeBadge(r) : ''; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function levelCls(lv) { return lv === '악화' ? 'bad' : lv === '호전' ? 'good' : ''; }

  /* ══════════════ 화면 ══════════════ */
  C.views.journal = function (arg, query) {
    if (query && query.tab) jtab = query.tab;
    if (!jform.date) jform.date = C.today();
    if (!rform.date) rform.date = C.today();
    // 다른 화면에서 넘어온 미리 채우기
    if (C.prefill) {
      const pf = C.prefill; C.prefill = null;
      jform = { rid: pf.rid || '', date: pf.date || C.today(), tags: (pf.tags || []).slice(0, 3), memo: pf.memo || '', time: pf.time || '' };
      jdraft = null; jtab = 'write';
      // 같은 수급자·날짜에 이미 일지가 있으면 불러온다
      if (pf.rid && pf.date) {
        const ex = C.logOf(pf.rid, pf.date);
        if (ex && !pf.force) jdraft = clone(ex);
      }
    }
    if (C.prefillRecord) { const pf = C.prefillRecord; C.prefillRecord = null; rform = { rid: pf.rid || '', date: pf.date || C.today() }; rdraft = null; jtab = 'record'; }
    if (C.prefillPlan) { const pf = C.prefillPlan; C.prefillPlan = null; pform = { rid: pf.rid || '' }; pdraft = null; jtab = 'plan'; }
    if (C.prefillRisk) { const pf = C.prefillRisk; C.prefillRisk = null; kform = { rid: pf.rid || '' }; kdraft = null; jtab = 'risk'; }

    const tabs = [['write', '📝 업무수행일지'], ['record', '📋 급여제공기록지'], ['plan', '🗂️ 급여계획·평가'], ['risk', '⚠️ 위험도 평가'], ['saved', '📁 보관함']];
    let html = '<div class="page-head"><h2>📝 일지·서류</h2><span class="sub">특이사항만 고르면 AI가 초안을 씁니다</span></div>'
      + '<div class="subtab" role="tablist">' + tabs.map(t => '<button type="button" class="' + (jtab === t[0] ? 'on' : '') + '" data-act="journal.tab" data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';

    if (!C.activeResidents().length) {
      return html + '<div class="card"><div class="empty"><span class="big">👵</span>먼저 수급자를 등록해 주세요.<br>등록하면 일지·기록지·계획서를 만들 수 있어요.</div><div class="btn-row" style="justify-content:center"><button class="btn accent" type="button" data-act="demo.fill">🌱 샘플 데이터로 둘러보기</button>' + (C.can('manageResident') ? '<button class="btn line" type="button" data-act="resident.new">수급자 등록</button>' : '') + '</div></div>';
    }
    if (jtab === 'write') html += viewWrite();
    else if (jtab === 'saved') html += viewSaved();
    else if (jtab === 'record') html += viewRecord();
    else if (jtab === 'plan') html += viewPlan();
    else if (jtab === 'risk') html += viewRisk();
    return html;
  };

  /* ───────── 업무수행일지 ───────── */
  function viewWrite() {
    if (!jdraft) {
      const tags = AI.TAGS;
      return '<div class="card">'
        + '<div class="form-grid" style="margin-bottom:8px">'
        + '<label class="field"><span>수급자</span><select id="jResident">' + resOptions(jform.rid) + '</select></label>'
        + '<label class="field"><span>방문일</span><input id="jDate" type="date" value="' + esc(jform.date) + '"></label>'
        + '</div>'
        + '<div class="card-head" style="margin-top:4px"><h3>특이사항을 1~3개 골라 주세요</h3><span class="more" id="jTagCount">' + jform.tags.length + '/3</span></div>'
        + '<div class="tags">' + tags.map(t => '<button type="button" class="tag' + (jform.tags.indexOf(t.id) >= 0 ? ' on' : '') + '" data-act="journal.tag" data-id="' + t.id + '"><span class="em">' + t.emoji + '</span>' + esc(t.label) + '</button>').join('') + '</div>'
        + '<div class="field" style="margin-top:12px"><span>짧은 메모 · 말로 기록 (선택)</span>'
        + '<div class="quickbox"><textarea id="jMemo" placeholder="예) 오른쪽 무릎이 아프다고 하셔서 계단 이동 때 부축함. 점심은 절반 드심.">' + esc(jform.memo) + '</textarea>'
        + '<button class="mic-btn" type="button" data-act="journal.mic" title="말로 기록" aria-label="말로 기록">🎙️</button></div></div>'
        + '<div class="btn-row" style="margin-top:10px">'
        + '<button class="btn primary" type="button" data-act="journal.generate">✨ AI 초안 만들기</button>'
        + '<button class="btn line" type="button" data-act="journal.pastePrev">🕘 지난 일지 불러오기</button>'
        + '</div>'
        + '<p class="hint" style="margin-top:8px">고른 특이사항과 메모로 ③심신상태 판단근거 · ④급여제공 내용 · ⑤인지활동 · ⑥상담 · ⑦향후계획을 채운 초안을 만듭니다. 초안은 언제든 고칠 수 있어요.</p>'
        + '</div>';
    }
    const j = jdraft;
    const r = C.resident(j.residentId);
    const me = C.currentUser();
    let h = '<div class="card">';
    h += '<div class="doc-paper">'
      + '<div class="dtitle">업무수행일지</div>'
      + '<div class="doc-kv">'
      + '<span class="k">수급자</span><span class="v">' + esc(r ? r.name : '') + '</span><span class="k">등급</span><span class="v">' + esc(r ? C.gradeLabel(r) : '') + '</span>'
      + '<span class="k">방문일</span><span class="v">' + esc(C.dotDate(j.date)) + ' (' + esc(C.dow(j.date)) + ')</span><span class="k">작성자</span><span class="v">' + esc(j.staffName || me.name) + '</span>'
      + '<span class="k">급여종류</span><span class="v">' + esc(j.serviceType || C.mode().services[0]) + '</span><span class="k">방문시간</span><span class="v">' + esc(j.time || '—') + '</span>'
      + '</div>';

    h += '<div class="sec-title">③ 심신상태 판단근거</div>';
    j.areas.forEach(a => {
      h += '<div class="area-row"><div class="an">' + esc(a.label) + '</div><div>'
        + '<div class="lv">' + AI.LEVELS.map(lv => '<button type="button" class="' + (a.level === lv ? 'on ' + levelCls(lv) : '') + '" data-act="journal.level" data-k="' + a.key + '" data-v="' + lv + '">' + lv + '</button>').join('') + '</div>'
        + '<textarea data-area="' + a.key + '">' + esc(a.reason) + '</textarea></div></div>';
    });

    h += '<div class="sec-title">④ 급여제공 내용</div>';
    AI.DOMAINS.forEach(dm => {
      const list = j.services[dm.key] || [];
      h += '<div class="svc-box"><div class="dh"><span class="dot"></span>' + dm.icon + ' ' + esc(dm.label) + (list.length ? '' : ' <span class="tiny">— 해당 없음</span>') + '</div>';
      list.forEach((it, i) => {
        h += '<div style="display:flex; gap:5px; margin-bottom:4px"><input class="inp" style="flex:0 0 110px; padding:5px 7px; font-size:12px; font-weight:700" data-svc-item="' + dm.key + '" data-i="' + i + '" value="' + esc(it.item) + '">'
          + '<textarea data-svc-detail="' + dm.key + '" data-i="' + i + '" style="flex:1">' + esc(it.detail) + '</textarea></div>';
      });
      h += '<button class="btn xs ghost" type="button" data-act="journal.svcAdd" data-k="' + dm.key + '">＋ ' + esc(dm.label.split(' ')[0]) + ' 항목 추가</button></div>';
    });

    h += '<div class="sec-title">⑤ 인지활동형 프로그램</div><textarea class="inp" data-f="program" style="min-height:52px; font-size:12.5px; line-height:1.6">' + esc(j.program) + '</textarea>';
    h += '<div class="sec-title">⑥ 수급자(보호자) 상담</div><textarea class="inp" data-f="consult" style="min-height:52px; font-size:12.5px; line-height:1.6">' + esc(j.consult) + '</textarea>';
    h += '<div class="sec-title">⑦ 향후계획</div><textarea class="inp" data-f="plan" style="min-height:52px; font-size:12.5px; line-height:1.6">' + esc(j.plan) + '</textarea>';
    if (j.tags && j.tags.length) h += '<div class="vmeta" style="margin-top:8px">' + j.tags.map(id => { const t = AI.tag(id); return t ? '<span class="m">' + t.emoji + ' ' + esc(t.label) + '</span>' : ''; }).join('') + '</div>';
    h += '</div>';

    h += '<div class="btn-row" style="margin-top:11px">'
      + '<button class="btn primary" type="button" data-act="journal.save">💾 저장' + (j.id ? ' (다시 저장)' : '') + '</button>'
      + '<button class="btn accent" type="button" data-act="journal.print">🖨️ A4 인쇄</button>'
      + (AI.geminiAvailable() ? '<button class="btn line" type="button" data-act="journal.polish">✨ AI 문장 다듬기</button>' : '')
      + '<button class="btn line" type="button" data-act="journal.savedPrint">📋 급여제공기록지 인쇄</button>'
      + '<button class="btn ghost" type="button" data-act="journal.back">← 새로 쓰기</button>'
      + '</div>';
    if (j.id) h += '<p class="hint" style="margin-top:7px">✓ 저장된 일지입니다 (수정 후 다시 저장하면 반영됩니다).</p>';
    h += '</div>';
    return h;
  }

  function collectJournal() {
    if (!jdraft) return null;
    if (jtab === 'write' && $('.doc-paper')) {
      const root = $('.doc-paper');
      root.querySelectorAll('[data-area]').forEach(t => { const a = jdraft.areas.find(x => x.key === t.getAttribute('data-area')); if (a) a.reason = t.value; });
      AI.DOMAINS.forEach(dm => {
        const list = jdraft.services[dm.key] || [];
        list.forEach((it, i) => {
          const itEl = root.querySelector('[data-svc-item="' + dm.key + '"][data-i="' + i + '"]');
          const dtEl = root.querySelector('[data-svc-detail="' + dm.key + '"][data-i="' + i + '"]');
          if (itEl) it.item = itEl.value; if (dtEl) it.detail = dtEl.value;
        });
      });
      root.querySelectorAll('[data-f]').forEach(t => { jdraft[t.getAttribute('data-f')] = t.value; });
    }
    return jdraft;
  }

  C.acts['journal.tab'] = function (el) { jtab = el.getAttribute('data-tab'); C.render(); };
  C.acts['journal.tag'] = function (el) {
    const m = $('#jMemo'); if (m) jform.memo = m.value;
    const id = el.getAttribute('data-id');
    const i = jform.tags.indexOf(id);
    if (i >= 0) jform.tags.splice(i, 1);
    else { if (jform.tags.length >= 3) { C.toast('특이사항은 3개까지 고를 수 있어요'); return; } jform.tags.push(id); }
    el.classList.toggle('on', i < 0);
    const cnt = $('#jTagCount'); if (cnt) cnt.textContent = jform.tags.length + '/3';
  };
  C.acts['journal.mic'] = function (el) {
    const ta = $('#jMemo'); if (!ta) return;
    CareSpeech.toggle(el, (fin) => { if (!fin) return; ta.value = (ta.value + (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + fin).trim(); jform.memo = ta.value; });
  };
  C.acts['journal.generate'] = function () {
    if (!C.need('writeLog')) return;
    const rid = ($('#jResident') || {}).value || '';
    const date = ($('#jDate') || {}).value || C.today();
    const memo = (($('#jMemo') || {}).value || '').trim();
    if (!rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    if (!jform.tags.length && !memo) { C.toast('특이사항을 1개 이상 고르거나 메모를 적어 주세요', 'err'); return; }
    const r = C.resident(rid);
    const me = C.currentUser();
    const sd = C.state.schedules.find(x => x.residentId === rid && x.date === date);
    jdraft = AI.generateJournal({
      residentId: rid, residentName: r ? r.name : '', date: date, time: sd ? (sd.start || '') : '',
      staffId: me.id, staffName: me.name, serviceType: sd ? (sd.service || C.mode().services[0]) : C.mode().services[0],
      tags: jform.tags.slice(), memo: memo
    });
    jdraft.demo = false;
    C.render();
    C.toast('✨ AI 초안을 만들었어요 — 확인하고 고쳐 주세요', 'ok');
  };
  C.acts['journal.pastePrev'] = function () {
    const rid = ($('#jResident') || {}).value || jform.rid;
    if (!rid) { C.toast('수급자를 먼저 골라 주세요', 'err'); return; }
    const prev = C.logsOf(rid)[0];
    if (!prev) { C.toast('이 수급자의 지난 일지가 아직 없어요', 'err'); return; }
    jform.tags = (prev.tags || []).slice(0, 3);
    jform.memo = prev.memo || '';
    jform.rid = rid;
    jdraft = AI.generateJournal({
      residentId: rid, residentName: C.residentName(rid), date: jform.date || C.today(), time: (prev.time || ''),
      staffId: C.currentUser().id, staffName: C.currentUser().name, serviceType: prev.serviceType || C.mode().services[0],
      tags: jform.tags, memo: jform.memo
    });
    jdraft.demo = false;
    C.render();
    C.toast('지난 일지(' + prev.date + ')의 특이사항을 불러왔어요', 'ok');
  };
  C.acts['journal.level'] = function (el) {
    collectJournal();
    const k = el.getAttribute('data-k'), v = el.getAttribute('data-v');
    const a = jdraft.areas.find(x => x.key === k); if (a) a.level = v;
    C.render();
  };
  C.acts['journal.svcAdd'] = function (el) {
    collectJournal();
    const k = el.getAttribute('data-k');
    jdraft.services[k] = jdraft.services[k] || [];
    jdraft.services[k].push({ item: '', detail: '' });
    C.render();
  };
  C.acts['journal.back'] = function () { jdraft = null; C.render(); };

  function saveJournal(quiet) {
    if (!C.need('writeLog')) return null;
    const j = collectJournal(); if (!j) return null;
    const now = Date.now();
    if (j.id) {
      const ex = C.state.logs.find(x => x.id === j.id);
      if (ex) Object.assign(ex, clone(j), { upd: now }); else C.state.logs.push(Object.assign(clone(j), { upd: now }));
    } else {
      j.id = C.uid('log'); j.upd = now;
      j.createdAt = now;
      C.state.logs.push(clone(j));
    }
    C.save();
    if (!quiet) C.toast('💾 업무수행일지를 저장했습니다', 'ok');
    return j;
  }
  C.acts['journal.save'] = function () { if (saveJournal()) C.render(); };
  C.acts['journal.print'] = function () { const j = collectJournal(); if (j) printJournal(j); };
  C.acts['journal.savedPrint'] = function () {
    const j = collectJournal(); if (!j) return;
    const rec = AI.generateCareRecord({ residentId: j.residentId, date: j.date, staffId: j.staffId, staffName: j.staffName, serviceType: j.serviceType, log: j });
    printRecord(rec);
  };
  C.acts['journal.polish'] = function () {
    const j = collectJournal(); if (!j) return;
    if (!AI.geminiAvailable()) { C.toast('설정에서 Gemini 키를 넣으면 AI가 문장을 다듬어 드립니다'); return; }
    C.toast('✨ AI가 문장을 다듬는 중…');
    const prompt = '너는 한국 장기요양기관의 사회복지사야. 아래 업무수행일지 초안의 판단근거를 어르신과 보호자에게 정중하고 따뜻한 행정 문체로 각 항목 1~2문장씩 다듬어 줘. 사실을 바꾸거나 새 내용을 지어내지 마. JSON만 답해: {"areas":{"meal":"...","physical":"...","daily":"...","cognitive":"..."},"program":"...","consult":"...","plan":"..."}\n\n'
      + JSON.stringify({ resident: C.residentName(j.residentId), tags: j.tags.map(AI.tagLabel), memo: j.memo, areas: j.areas, program: j.program, consult: j.consult, plan: j.plan });
    AI.geminiText(prompt).then(txt => {
      let out = txt.replace(/```json|```/g, '').trim();
      const m = out.match(/\{[\s\S]*\}/); if (m) out = m[0];
      const o = JSON.parse(out);
      if (o.areas) j.areas.forEach(a => { if (o.areas[a.key]) a.reason = o.areas[a.key]; });
      ['program', 'consult', 'plan'].forEach(k => { if (o[k]) j[k] = o[k]; });
      C.render(); C.toast('✨ AI가 문장을 다듬었습니다', 'ok');
    }).catch(e => C.toast('AI 다듬기 실패: ' + (e.message || e), 'err'));
  };

  /* ───────── 보관함 ───────── */
  function viewSaved() {
    const logs = C.state.logs.slice().sort((a, b) => String(b.date + (b.createdAt || 0)).localeCompare(String(a.date + (a.createdAt || 0))));
    if (!logs.length) return '<div class="card"><div class="empty"><span class="big">📁</span>저장된 일지가 아직 없어요.<br>업무수행일지 탭에서 첫 일지를 써 보세요.</div></div>';
    return '<div class="card"><div class="card-head"><h2>저장된 업무수행일지</h2><span class="more">' + logs.length + '건</span></div><div class="list">'
      + logs.map(l => {
        const r = C.resident(l.residentId);
        return '<div class="rowcard" style="flex-wrap:wrap">'
          + '<div class="avatar">' + esc(C.initial(C.residentName(l.residentId))) + '</div>'
          + '<div class="main-info"><div class="nm">' + esc(C.residentName(l.residentId)) + ' ' + (r ? gradeBadge(r) : '') + ' <span class="tiny">' + esc(C.dotDate(l.date)) + ' (' + esc(C.dow(l.date)) + ')</span></div>'
          + '<div class="sub">' + esc((l.tags || []).map(AI.tagLabel).join(', ') || '특이사항 없음') + ' · ' + esc(l.staffName || C.staffName(l.staffId)) + '</div></div>'
          + '<div class="btn-row" style="width:100%; margin-top:5px">'
          + '<button class="btn xs line" type="button" data-act="journal.load" data-id="' + esc(l.id) + '">열기</button>'
          + '<button class="btn xs line" type="button" data-act="journal.printSaved" data-id="' + esc(l.id) + '">🖨️ 일지</button>'
          + '<button class="btn xs line" type="button" data-act="journal.recFromLog" data-id="' + esc(l.id) + '">🖨️ 급여기록지</button>'
          + (C.can('writeLog') ? '<button class="btn xs ghost" type="button" data-act="journal.del" data-id="' + esc(l.id) + '">삭제</button>' : '')
          + '</div></div>';
      }).join('') + '</div></div>';
  }
  C.acts['journal.load'] = function (el) {
    const l = C.state.logs.find(x => x.id === el.getAttribute('data-id')); if (!l) return;
    jdraft = clone(l); jtab = 'write'; C.render();
  };
  C.acts['journal.printSaved'] = function (el) { const l = C.state.logs.find(x => x.id === el.getAttribute('data-id')); if (l) printJournal(l); };
  C.acts['journal.recFromLog'] = function (el) {
    const l = C.state.logs.find(x => x.id === el.getAttribute('data-id')); if (!l) return;
    const rec = AI.generateCareRecord({ residentId: l.residentId, date: l.date, staffId: l.staffId, staffName: l.staffName, serviceType: l.serviceType, log: l });
    printRecord(rec);
  };
  C.acts['journal.del'] = function (el) {
    if (!C.need('writeLog')) return;
    const id = el.getAttribute('data-id');
    C.confirmBox('이 일지를 삭제할까요? 다른 기기에서도 지워집니다.', '삭제', () => {
      C.state.logs = C.state.logs.filter(x => x.id !== id); C.tomb('log', id);
      if (jdraft && jdraft.id === id) jdraft = null;
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ───────── 급여제공기록지 ───────── */
  function viewRecord() {
    let h = '<div class="card">'
      + '<div class="card-head"><h2>📋 급여제공기록지 <span class="tiny">요양·간호·식단·물리치료</span></h2></div>'
      + '<div class="form-grid" style="margin-bottom:8px">'
      + '<label class="field"><span>수급자</span><select id="rResident">' + resOptions(rform.rid) + '</select></label>'
      + '<label class="field"><span>제공일</span><input id="rDate" type="date" value="' + esc(rform.date) + '"></label>'
      + '</div>'
      + '<div class="btn-row">'
      + '<button class="btn primary" type="button" data-act="record.generate">✨ 기록지 초안 만들기</button>'
      + (rform.rid ? '<button class="btn line" type="button" data-act="record.existing">📂 이 날짜 일지·기록 불러오기</button>' : '')
      + '</div>';

    if (rdraft) {
      const r = C.resident(rdraft.residentId);
      h += '<div class="doc-paper" style="margin-top:11px"><div class="dtitle">급여제공기록지</div>'
        + '<div class="doc-kv"><span class="k">수급자</span><span class="v">' + esc(r ? r.name : '') + '</span><span class="k">등급</span><span class="v">' + esc(r ? C.gradeLabel(r) : '') + '</span>'
        + '<span class="k">제공일</span><span class="v">' + esc(C.dotDate(rdraft.date)) + ' (' + esc(C.dow(rdraft.date)) + ')</span><span class="k">작성자</span><span class="v">' + esc(rdraft.staffName || C.currentUser().name) + '</span></div>';
      AI.DOMAINS.forEach(dm => {
        const rows = rdraft.rows.filter(x => x.domain === dm.key);
        h += '<div class="sec-title">' + dm.icon + ' ' + esc(dm.label) + '</div>';
        rows.forEach((row, idx) => {
          const i = rdraft.rows.indexOf(row);
          h += '<div style="display:flex; gap:6px; align-items:flex-start; margin-bottom:5px">'
            + '<label style="display:flex; align-items:center; gap:5px; flex:0 0 118px; font-size:12px; font-weight:700; padding-top:6px"><input type="checkbox" data-rec-chk="' + i + '"' + (row.provided ? ' checked' : '') + ' style="width:17px;height:17px;accent-color:var(--brand)">' + esc(row.item) + '</label>'
            + '<textarea data-rec-detail="' + i + '" style="flex:1; border:1px solid var(--line); border-radius:9px; padding:5px 7px; font-size:12px; min-height:34px; background:#fff" placeholder="제공 내용">' + esc(row.detail || '') + '</textarea></div>';
        });
      });
      h += '<div class="sec-title">특이사항 메모</div><textarea class="inp" data-rec-memo style="min-height:44px; font-size:12.5px">' + esc(rdraft.memo || '') + '</textarea>';
      h += '</div>'
        + '<div class="btn-row" style="margin-top:11px">'
        + '<button class="btn primary" type="button" data-act="record.save">💾 기록지 저장</button>'
        + '<button class="btn accent" type="button" data-act="record.print">🖨️ A4 인쇄</button>'
        + '<button class="btn ghost" type="button" data-act="record.back">← 새로 만들기</button></div>';
    }
    h += '</div>';

    const recs = C.state.records.slice().sort((a, b) => String(b.date + (b.createdAt || 0)).localeCompare(String(a.date + (a.createdAt || 0))));
    if (recs.length) {
      h += '<div class="card"><div class="card-head"><h2>저장된 급여제공기록지</h2><span class="more">' + recs.length + '건</span></div><div class="list">'
        + recs.slice(0, 30).map(rc => {
          const done = rc.rows.filter(x => x.provided).length;
          return '<div class="rowcard" style="flex-wrap:wrap"><div class="avatar warm">📋</div><div class="main-info"><div class="nm">' + esc(C.residentName(rc.residentId)) + ' <span class="tiny">' + esc(C.dotDate(rc.date)) + '</span></div><div class="sub">제공 ' + done + '항목 · ' + esc(rc.staffName || C.staffName(rc.staffId)) + '</div></div>'
            + '<div class="btn-row" style="width:100%; margin-top:5px"><button class="btn xs line" type="button" data-act="record.load" data-id="' + esc(rc.id) + '">열기</button><button class="btn xs line" type="button" data-act="record.printSaved" data-id="' + esc(rc.id) + '">🖨️ 인쇄</button>' + (C.can('writeLog') ? '<button class="btn xs ghost" type="button" data-act="record.del" data-id="' + esc(rc.id) + '">삭제</button>' : '') + '</div></div>';
        }).join('') + '</div></div>';
    }
    return h;
  }
  function collectRecord() {
    if (!rdraft) return null;
    if (jtab === 'record' && $('.doc-paper')) {
      const root = $('.doc-paper');
      rdraft.rows.forEach((row, i) => {
        const chk = root.querySelector('[data-rec-chk="' + i + '"]');
        const dt = root.querySelector('[data-rec-detail="' + i + '"]');
        if (chk) row.provided = chk.checked;
        if (dt) row.detail = dt.value;
      });
      const mm = root.querySelector('[data-rec-memo]'); if (mm) rdraft.memo = mm.value;
    }
    return rdraft;
  }
  C.acts['record.generate'] = function () {
    if (!C.need('writeLog')) return;
    const rid = ($('#rResident') || {}).value || ''; const date = ($('#rDate') || {}).value || C.today();
    if (!rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    const log = C.logOf(rid, date);
    const vital = C.vitalsOf(rid).find(v => v.date === date) || C.vitalsOf(rid)[0] || null;
    const me = C.currentUser();
    rdraft = AI.generateCareRecord({ residentId: rid, date: date, staffId: me.id, staffName: me.name, serviceType: C.mode().services[0], log: log, vital: vital });
    rform = { rid: rid, date: date };
    const ex = C.recordOf(rid, date);
    if (ex) rdraft.id = ex.id;
    rdraft.demo = false;
    C.render(); C.toast('✨ 급여제공기록지 초안을 만들었어요', 'ok');
  };
  C.acts['record.existing'] = function () {
    const rid = ($('#rResident') || {}).value || ''; const date = ($('#rDate') || {}).value || C.today();
    if (!rid) { C.toast('수급자를 먼저 골라 주세요', 'err'); return; }
    const ex = C.recordOf(rid, date); const log = C.logOf(rid, date);
    if (!ex && !log) { C.toast('이 날짜에 저장된 일지·기록이 없어요', 'err'); return; }
    rdraft = ex ? clone(ex) : AI.generateCareRecord({ residentId: rid, date: date, staffId: C.currentUser().id, staffName: C.currentUser().name, serviceType: C.mode().services[0], log: log });
    rform = { rid: rid, date: date }; C.render(); C.toast('불러왔어요', 'ok');
  };
  C.acts['record.load'] = function (el) { const rc = C.state.records.find(x => x.id === el.getAttribute('data-id')); if (!rc) return; rdraft = clone(rc); rform = { rid: rc.residentId, date: rc.date }; C.render(); };
  C.acts['record.back'] = function () { rdraft = null; C.render(); };
  C.acts['record.save'] = function () {
    if (!C.need('writeLog')) return;
    const rc = collectRecord(); if (!rc) return;
    const now = Date.now();
    if (rc.id) { const ex = C.state.records.find(x => x.id === rc.id); if (ex) Object.assign(ex, clone(rc), { upd: now }); }
    else { rc.id = C.uid('rec'); rc.upd = now; rc.createdAt = now; C.state.records.push(clone(rc)); }
    C.save(); C.render(); C.toast('💾 급여제공기록지를 저장했습니다', 'ok');
  };
  C.acts['record.print'] = function () { const rc = collectRecord(); if (rc) printRecord(rc); };
  C.acts['record.printSaved'] = function (el) { const rc = C.state.records.find(x => x.id === el.getAttribute('data-id')); if (rc) printRecord(rc); };
  C.acts['record.del'] = function (el) {
    if (!C.need('writeLog')) return;
    const id = el.getAttribute('data-id');
    C.confirmBox('이 급여제공기록지를 삭제할까요?', '삭제', () => {
      C.state.records = C.state.records.filter(x => x.id !== id); C.tomb('record', id);
      if (rdraft && rdraft.id === id) rdraft = null;
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ───────── 급여제공계획서 · 결과평가 ───────── */
  function viewPlan() {
    let h = '<div class="card">'
      + '<div class="card-head"><h2>🗂️ 급여제공계획서 · 결과평가</h2></div>'
      + '<label class="field"><span>수급자</span><select id="pResident">' + resOptions(pform.rid) + '</select></label>'
      + '<div class="btn-row"><button class="btn primary" type="button" data-act="plan.generate">✨ AI 계획서·결과평가 초안 만들기</button>'
      + (pform.rid ? '<button class="btn line" type="button" data-act="plan.latest">📂 최근 계획서 열기</button>' : '') + '</div>';

    if (pdraft) {
      const r = C.resident(pdraft.residentId);
      h += '<div class="doc-paper" style="margin-top:11px"><div class="dtitle">급여제공계획서</div>'
        + '<div class="doc-kv"><span class="k">수급자</span><span class="v">' + esc(r ? r.name : '') + '</span><span class="k">등급</span><span class="v">' + esc(r ? C.gradeLabel(r) : '') + '</span>'
        + '<span class="k">작성일</span><span class="v">' + esc(C.dotDate(pdraft.date)) + '</span><span class="k">적용기간</span><span class="v">' + esc(C.dotDate(pdraft.periodFrom)) + ' ~ ' + esc(C.dotDate(pdraft.periodTo)) + '</span></div>'
        + '<label class="field" style="margin-top:6px"><span>작성 사유</span><select id="pReason">' + PLAN_REASONS.map(x => '<option' + (pdraft.reason === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>'
        + '<div class="sec-title">필요내용 · 세부내용</div>';
      (pdraft.needs || []).forEach((n, i) => {
        h += '<div style="display:flex; gap:5px; margin-bottom:5px; align-items:center"><input class="inp" style="flex:0 0 96px; padding:5px 6px; font-size:11.5px" data-need-area="' + i + '" value="' + esc(n.area || '') + '">'
          + '<input class="inp" style="flex:0 0 104px; padding:5px 6px; font-size:11.5px; font-weight:700" data-need-item="' + i + '" value="' + esc(n.item || '') + '">'
          + '<input class="inp" style="flex:1; padding:5px 6px; font-size:11.5px" data-need-detail="' + i + '" value="' + esc(n.detail || '') + '">'
          + '<button class="btn xs ghost" type="button" data-act="plan.needDel" data-i="' + i + '">✕</button></div>';
      });
      h += '<button class="btn xs ghost" type="button" data-act="plan.needAdd">＋ 필요내용 추가</button>'
        + '<div class="sec-title">목표 (주기 포함)</div>';
      (pdraft.goals || []).forEach((g, i) => {
        h += '<div style="display:flex; gap:5px; margin-bottom:5px"><textarea data-goal="' + i + '" style="flex:1; border:1px solid var(--line); border-radius:9px; padding:5px 7px; font-size:12px; min-height:36px; background:#fff">' + esc(g) + '</textarea>'
          + '<button class="btn xs ghost" type="button" data-act="plan.goalDel" data-i="' + i + '">✕</button></div>';
      });
      h += '<button class="btn xs ghost" type="button" data-act="plan.goalAdd">＋ 목표 추가</button>'
        + '<div class="sec-title">종합소견</div><textarea class="inp" data-plan-f="summary" style="min-height:60px; font-size:12.5px; line-height:1.6">' + esc(pdraft.summary || '') + '</textarea>';

      if (pdraft.eval) {
        h += '<div class="sec-title">결과평가</div>'
          + '<div class="doc-kv" style="grid-template-columns:auto 1fr"><span class="k">평가일</span><span class="v">' + esc(C.dotDate(pdraft.eval.date)) + '</span></div>'
          + '<table class="doc-table"><tr><th>필요내용</th><th>제공 확인 내용</th><th class="c" style="width:52px">달성률</th></tr>'
          + (pdraft.eval.items || []).map((it, i) => '<tr><td>' + esc(it.item) + '</td><td><textarea data-ev-confirm="' + i + '" style="width:100%; border:0; background:transparent; font-size:11.5px; min-height:30px">' + esc(it.confirm || '') + '</textarea></td><td class="c"><input data-ev-rate="' + i + '" inputmode="numeric" value="' + esc(it.rate) + '" style="width:40px; text-align:center; border:1px solid var(--line); border-radius:6px; padding:3px; font-size:11.5px">%</td></tr>').join('')
          + '</table>'
          + '<div class="tiny" style="margin:2px 0 4px">평균 달성률 <b>' + esc(pdraft.eval.avg || 0) + '%</b></div>'
          + '<textarea class="inp" data-ev-comment style="min-height:56px; font-size:12.5px; line-height:1.6">' + esc(pdraft.eval.comment || '') + '</textarea>';
      }
      h += '</div>'
        + '<div class="btn-row" style="margin-top:11px">'
        + '<button class="btn primary" type="button" data-act="plan.save">💾 계획서 저장</button>'
        + '<button class="btn accent" type="button" data-act="plan.print">🖨️ 계획서 인쇄</button>'
        + '<button class="btn line" type="button" data-act="plan.printEval">🖨️ 결과평가 인쇄</button>'
        + '<button class="btn ghost" type="button" data-act="plan.back">← 새로 만들기</button></div>';
    }
    h += '</div>';

    const plans = C.state.plans.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (plans.length) {
      h += '<div class="card"><div class="card-head"><h2>저장된 급여제공계획서</h2><span class="more">' + plans.length + '건</span></div><div class="list">'
        + plans.slice(0, 30).map(p => '<div class="rowcard" style="flex-wrap:wrap"><div class="avatar warm">🗂️</div><div class="main-info"><div class="nm">' + esc(C.residentName(p.residentId)) + ' <span class="tiny">' + esc(C.dotDate(p.date)) + ' · ' + esc(p.reason || '') + '</span></div><div class="sub">' + esc(C.dotDate(p.periodFrom)) + ' ~ ' + esc(C.dotDate(p.periodTo)) + (p.eval ? ' · 결과평가 달성률 ' + esc(p.eval.avg) + '%' : '') + '</div></div>'
          + '<div class="btn-row" style="width:100%; margin-top:5px"><button class="btn xs line" type="button" data-act="plan.load" data-id="' + esc(p.id) + '">열기</button><button class="btn xs line" type="button" data-act="plan.printSaved" data-id="' + esc(p.id) + '">🖨️ 계획서</button><button class="btn xs line" type="button" data-act="plan.printEvalSaved" data-id="' + esc(p.id) + '">🖨️ 결과평가</button>' + (C.can('writeLog') ? '<button class="btn xs ghost" type="button" data-act="plan.del" data-id="' + esc(p.id) + '">삭제</button>' : '') + '</div></div>').join('')
        + '</div></div>';
    }
    return h;
  }
  function collectPlan() {
    if (!pdraft) return null;
    if (jtab === 'plan' && $('.doc-paper')) {
      const root = $('.doc-paper');
      const rs = root.querySelector('#pReason'); if (rs) pdraft.reason = rs.value;
      (pdraft.needs || []).forEach((n, i) => {
        const a = root.querySelector('[data-need-area="' + i + '"]'), it = root.querySelector('[data-need-item="' + i + '"]'), d = root.querySelector('[data-need-detail="' + i + '"]');
        if (a) n.area = a.value; if (it) n.item = it.value; if (d) n.detail = d.value;
      });
      (pdraft.goals || []).forEach((g, i) => { const el = root.querySelector('[data-goal="' + i + '"]'); if (el) pdraft.goals[i] = el.value; });
      const sm = root.querySelector('[data-plan-f="summary"]'); if (sm) pdraft.summary = sm.value;
      if (pdraft.eval) {
        (pdraft.eval.items || []).forEach((it, i) => {
          const c = root.querySelector('[data-ev-confirm="' + i + '"]'), r = root.querySelector('[data-ev-rate="' + i + '"]');
          if (c) it.confirm = c.value; if (r) it.rate = Number(String(r.value).replace(/[^\d]/g, '')) || 0;
        });
        const cm = root.querySelector('[data-ev-comment]'); if (cm) pdraft.eval.comment = cm.value;
        const its = pdraft.eval.items || [];
        pdraft.eval.avg = its.length ? Math.round(its.reduce((s, x) => s + (Number(x.rate) || 0), 0) / its.length) : 0;
      }
    }
    return pdraft;
  }
  C.acts['plan.generate'] = function () {
    if (!C.need('writeLog')) return;
    const rid = ($('#pResident') || {}).value || '';
    if (!rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    const r = C.resident(rid);
    pdraft = AI.generatePlanDraft(r, { logs: C.logsOf(rid), risks: C.risksOf(rid), date: C.today() });
    pdraft.demo = false; pform = { rid: rid };
    C.render(); C.toast('✨ 급여제공계획서와 결과평가 초안을 만들었어요', 'ok');
  };
  C.acts['plan.latest'] = function () {
    const rid = ($('#pResident') || {}).value || ''; const p = C.latestPlan(rid);
    if (!p) { C.toast('저장된 계획서가 없어요', 'err'); return; }
    pdraft = clone(p); pform = { rid: rid }; C.render();
  };
  C.acts['plan.load'] = function (el) { const p = C.state.plans.find(x => x.id === el.getAttribute('data-id')); if (!p) return; pdraft = clone(p); pform = { rid: p.residentId }; C.render(); };
  C.acts['plan.back'] = function () { pdraft = null; C.render(); };
  C.acts['plan.needAdd'] = function () { collectPlan(); pdraft.needs.push({ area: '신체활동지원', item: '', detail: '' }); C.render(); };
  C.acts['plan.needDel'] = function (el) { collectPlan(); pdraft.needs.splice(Number(el.getAttribute('data-i')), 1); C.render(); };
  C.acts['plan.goalAdd'] = function () { collectPlan(); pdraft.goals.push(''); C.render(); };
  C.acts['plan.goalDel'] = function (el) { collectPlan(); pdraft.goals.splice(Number(el.getAttribute('data-i')), 1); C.render(); };
  C.acts['plan.save'] = function () {
    if (!C.need('writeLog')) return;
    const p = collectPlan(); if (!p) return;
    const now = Date.now();
    if (p.id) { const ex = C.state.plans.find(x => x.id === p.id); if (ex) Object.assign(ex, clone(p), { upd: now }); }
    else { p.id = C.uid('plan'); p.upd = now; p.createdAt = now; C.state.plans.push(clone(p)); }
    C.save(); C.render(); C.toast('💾 급여제공계획서를 저장했습니다', 'ok');
  };
  C.acts['plan.print'] = function () { const p = collectPlan(); if (p) printPlan(p); };
  C.acts['plan.printEval'] = function () { const p = collectPlan(); if (p) printEval(p); };
  C.acts['plan.printSaved'] = function (el) { const p = C.state.plans.find(x => x.id === el.getAttribute('data-id')); if (p) printPlan(p); };
  C.acts['plan.printEvalSaved'] = function (el) { const p = C.state.plans.find(x => x.id === el.getAttribute('data-id')); if (p) printEval(p); };
  C.acts['plan.del'] = function (el) {
    if (!C.need('writeLog')) return;
    const id = el.getAttribute('data-id');
    C.confirmBox('이 급여제공계획서를 삭제할까요?', '삭제', () => {
      C.state.plans = C.state.plans.filter(x => x.id !== id); C.tomb('plan', id);
      if (pdraft && pdraft.id === id) pdraft = null;
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ───────── 낙상 · 욕창 위험도 평가 ───────── */
  function viewRisk() {
    let h = '<div class="card">'
      + '<div class="card-head"><h2>⚠️ 낙상 · 욕창 위험도 평가</h2></div>'
      + '<label class="field"><span>수급자</span><select id="kResident">' + resOptions(kform.rid) + '</select></label>'
      + '<div class="btn-row"><button class="btn primary" type="button" data-act="risk.generate">✨ AI 위험도 초안 만들기</button>'
      + (kform.rid ? '<button class="btn line" type="button" data-act="risk.latest">📂 최근 평가 열기</button>' : '') + '</div>';

    if (kdraft) {
      const r = C.resident(kdraft.residentId);
      const score = kdraft.fall.score || 0, lv = AI.fallLevel(score);
      const total = kdraft.bedsore.total || 0, bl = AI.bedsoreLevel(total);
      h += '<div class="doc-paper" style="margin-top:11px"><div class="dtitle">낙상 · 욕창 위험도 평가</div>'
        + '<div class="doc-kv"><span class="k">수급자</span><span class="v">' + esc(r ? r.name : '') + '</span><span class="k">등급</span><span class="v">' + esc(r ? C.gradeLabel(r) : '') + '</span>'
        + '<span class="k">평가일</span><span class="v">' + esc(C.dotDate(kdraft.date)) + '</span><span class="k">평가자</span><span class="v">' + esc(C.currentUser().name) + '</span></div>'
        + '<div class="sec-title">낙상 위험도 <span class="badge ' + (lv === '높음' ? 'err' : lv === '보통' ? 'warn' : 'ok') + '">' + lv + ' · ' + score + '점</span></div>';
      FALL_FACTORS.forEach(f => {
        const on = (kdraft.fall.keys || []).indexOf(f.key) >= 0;
        h += '<label class="chkline"><input type="checkbox" data-fall="' + f.key + '"' + (on ? ' checked' : '') + '> ' + esc(f.text) + ' <span class="tiny">+' + f.w + '</span></label>';
      });
      h += '<textarea class="inp" data-risk-f="fallNote" style="min-height:44px; font-size:12.5px; margin-top:4px">' + esc(kdraft.fall.note || '') + '</textarea>';
      h += '<div class="sec-title">욕창 위험도 (브래든) <span class="badge ' + (bl === '낮음' ? 'ok' : bl === '중간 위험' ? 'warn' : 'err') + '">' + bl + ' · ' + total + '점</span></div>'
        + '<div class="tiny" style="margin-bottom:6px">' + esc(AI.BRADEN_HINT) + '</div>'
        + '<div class="form-grid">';
      (kdraft.bedsore.items || []).forEach(it => {
        h += '<label class="field"><span>' + esc(it.label) + '</span><select data-braden="' + it.key + '">' + [1, 2, 3, 4].map(n => '<option value="' + n + '"' + (Number(it.score) === n ? ' selected' : '') + '>' + n + '점</option>').join('') + '</select></label>';
      });
      h += '</div><textarea class="inp" data-risk-f="bedNote" style="min-height:44px; font-size:12.5px; margin-top:8px">' + esc(kdraft.bedsore.note || '') + '</textarea>';
      h += '<div class="sec-title">총평</div><textarea class="inp" data-risk-f="summary" style="min-height:58px; font-size:12.5px; line-height:1.6">' + esc(kdraft.summary || '') + '</textarea>';
      h += '</div>'
        + '<div class="btn-row" style="margin-top:11px">'
        + '<button class="btn primary" type="button" data-act="risk.save">💾 평가 저장</button>'
        + '<button class="btn accent" type="button" data-act="risk.print">🖨️ A4 인쇄</button>'
        + '<button class="btn ghost" type="button" data-act="risk.back">← 새로 만들기</button></div>';
    }
    h += '</div>';

    const risks = C.state.risks.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (risks.length) {
      h += '<div class="card"><div class="card-head"><h2>저장된 위험도 평가</h2><span class="more">' + risks.length + '건</span></div><div class="list">'
        + risks.slice(0, 30).map(k => '<div class="rowcard" style="flex-wrap:wrap"><div class="avatar warm">⚠️</div><div class="main-info"><div class="nm">' + esc(C.residentName(k.residentId)) + ' <span class="tiny">' + esc(C.dotDate(k.date)) + '</span></div><div class="sub">낙상 ' + esc(k.fall ? k.fall.level + ' ' + k.fall.score + '점' : '-') + ' · 욕창 ' + esc(k.bedsore ? k.bedsore.level + ' ' + k.bedsore.total + '점' : '-') + '</div></div>'
          + '<div class="btn-row" style="width:100%; margin-top:5px"><button class="btn xs line" type="button" data-act="risk.load" data-id="' + esc(k.id) + '">열기</button><button class="btn xs line" type="button" data-act="risk.printSaved" data-id="' + esc(k.id) + '">🖨️ 인쇄</button>' + (C.can('writeLog') ? '<button class="btn xs ghost" type="button" data-act="risk.del" data-id="' + esc(k.id) + '">삭제</button>' : '') + '</div></div>').join('')
        + '</div></div>';
    }
    return h;
  }
  function collectRisk() {
    if (!kdraft) return null;
    if (jtab === 'risk' && $('.doc-paper')) {
      const root = $('.doc-paper');
      const keys = [];
      root.querySelectorAll('[data-fall]').forEach(c => { if (c.checked) keys.push(c.getAttribute('data-fall')); });
      kdraft.fall.keys = keys;
      kdraft.fall.score = FALL_FACTORS.reduce((s, f) => s + (keys.indexOf(f.key) >= 0 ? f.w : 0), 0);
      kdraft.fall.level = AI.fallLevel(kdraft.fall.score);
      kdraft.fall.factors = FALL_FACTORS.filter(f => keys.indexOf(f.key) >= 0).map(f => f.text + ' (+' + f.w + ')');
      const fn = root.querySelector('[data-risk-f="fallNote"]'); if (fn) kdraft.fall.note = fn.value;
      let total = 0;
      (kdraft.bedsore.items || []).forEach(it => {
        const sel = root.querySelector('[data-braden="' + it.key + '"]'); if (sel) it.score = Number(sel.value) || 0; total += it.score;
      });
      kdraft.bedsore.total = total; kdraft.bedsore.level = AI.bedsoreLevel(total);
      const bn = root.querySelector('[data-risk-f="bedNote"]'); if (bn) kdraft.bedsore.note = bn.value;
      const sm = root.querySelector('[data-risk-f="summary"]'); if (sm) kdraft.summary = sm.value;
    }
    return kdraft;
  }
  C.acts['risk.generate'] = function () {
    if (!C.need('writeLog')) return;
    const rid = ($('#kResident') || {}).value || '';
    if (!rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    const r = C.resident(rid);
    kdraft = AI.generateRiskDraft(r, C.logsOf(rid), C.vitalsOf(rid));
    kdraft.demo = false; kform = { rid: rid };
    C.render(); C.toast('✨ 낙상·욕창 위험도 초안을 만들었어요', 'ok');
  };
  C.acts['risk.latest'] = function () {
    const rid = ($('#kResident') || {}).value || ''; const k = C.latestRisk(rid);
    if (!k) { C.toast('저장된 평가가 없어요', 'err'); return; }
    kdraft = clone(k); kform = { rid: rid }; C.render();
  };
  C.acts['risk.load'] = function (el) { const k = C.state.risks.find(x => x.id === el.getAttribute('data-id')); if (!k) return; kdraft = clone(k); kform = { rid: k.residentId }; C.render(); };
  C.acts['risk.back'] = function () { kdraft = null; C.render(); };
  C.acts['risk.save'] = function () {
    if (!C.need('writeLog')) return;
    const k = collectRisk(); if (!k) return;
    const now = Date.now();
    if (k.id) { const ex = C.state.risks.find(x => x.id === k.id); if (ex) Object.assign(ex, clone(k), { upd: now }); }
    else { k.id = C.uid('risk'); k.upd = now; k.createdAt = now; C.state.risks.push(clone(k)); }
    C.save(); C.render(); C.toast('💾 위험도 평가를 저장했습니다', 'ok');
  };
  C.acts['risk.print'] = function () { const k = collectRisk(); if (k) printRisk(k); };
  C.acts['risk.printSaved'] = function (el) { const k = C.state.risks.find(x => x.id === el.getAttribute('data-id')); if (k) printRisk(k); };
  C.acts['risk.del'] = function (el) {
    if (!C.need('writeLog')) return;
    const id = el.getAttribute('data-id');
    C.confirmBox('이 위험도 평가를 삭제할까요?', '삭제', () => {
      C.state.risks = C.state.risks.filter(x => x.id !== id); C.tomb('risk', id);
      if (kdraft && kdraft.id === id) kdraft = null;
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ══════════════ A4 인쇄 문서 ══════════════ */
  function residentKv(r) {
    if (!r) return '';
    const age = C.ageOf(r.birth);
    return '<tr><th>수급자</th><td>' + esc(r.name) + '</td><th>생년월일(연령)</th><td>' + esc(r.birth ? r.birth + (age ? ' (' + age + '세)' : '') : '—') + '</td><th>등급</th><td>' + esc(C.gradeLabel(r)) + '</td></tr>';
  }

  function printJournal(j) {
    const r = C.resident(j.residentId);
    const org = C.state.org;
    let rows = '';
    AI.DOMAINS.forEach(dm => {
      (j.services[dm.key] || []).forEach(it => {
        rows += '<tr><td>' + esc(dm.label.split(' ')[0]) + '</td><td style="white-space:nowrap">' + esc(it.item) + '</td><td class="left">' + esc(it.detail) + '</td></tr>';
      });
    });
    let h = C.sheet(
      C.printHead('업무수행일지', C.dateLong(j.date) + ' · ' + (j.serviceType || C.mode().services[0]), org.name)
      + '<div class="p-sec"><table class="p-table">'
      + residentKv(r)
      + '<tr><th>방문일</th><td>' + esc(C.dotDate(j.date)) + ' (' + esc(C.dow(j.date)) + ')</td><th>방문시간</th><td>' + esc(j.time || '—') + '</td><th>작성자</th><td>' + esc(j.staffName || C.staffName(j.staffId)) + ' · ' + esc(org.name) + '</td></tr>'
      + '</table></div>'
      + '<div class="p-sec"><h4>1. 특이사항</h4><div class="p-note">' + esc((j.tags || []).map(AI.tagLabel).join(', ') || '특이사항 없음') + (j.memo ? '\n' + esc(j.memo) : '') + '</div></div>'
      + '<div class="p-sec"><h4>3. 심신상태 판단근거</h4><table class="p-table"><tr><th style="width:28mm">영역</th><th style="width:16mm">상태</th><th>판단근거</th></tr>'
      + (j.areas || []).map(a => '<tr><td>' + esc(a.label) + '</td><td>' + esc(a.level) + '</td><td class="left">' + esc(a.reason) + '</td></tr>').join('')
      + '</table></div>'
      + '<div class="p-sec"><h4>4. 급여제공 내용</h4><table class="p-table"><tr><th style="width:20mm">구분</th><th style="width:30mm">항목</th><th>제공 내용</th></tr>' + rows + '</table></div>'
      + '<div class="p-sec"><h4>5. 인지활동형 프로그램</h4><div class="p-note">' + esc(j.program || '—') + '</div></div>'
      + '<div class="p-sec"><h4>6. 수급자(보호자) 상담</h4><div class="p-note">' + esc(j.consult || '—') + '</div></div>'
      + '<div class="p-sec"><h4>7. 향후계획</h4><div class="p-note">' + esc(j.plan || '—') + '</div></div>'
      + C.signBoxes('작성자', '수급자(보호자) 확인')
      + C.printFoot('업무수행일지 · 1/1')
    );
    C.printDoc(h);
  }

  function printRecord(rc) {
    const r = C.resident(rc.residentId);
    const org = C.state.org;
    let rows = '';
    AI.DOMAINS.forEach(dm => {
      const list = rc.rows.filter(x => x.domain === dm.key);
      list.forEach((x, i) => {
        rows += '<tr><td>' + (i === 0 ? esc(dm.label.split(' ')[0]) : '') + '</td><td class="left">' + esc(x.item) + '</td><td>' + (x.provided ? '제공' : '—') + '</td><td class="left">' + esc(x.provided ? (x.detail || '제공함') : '') + '</td></tr>';
      });
    });
    const h = C.sheet(
      C.printHead('급여제공기록지', C.dateLong(rc.date) + ' · ' + (rc.serviceType || C.mode().services[0]), org.name)
      + '<div class="p-sec"><table class="p-table">' + residentKv(r)
      + '<tr><th>제공일</th><td>' + esc(C.dotDate(rc.date)) + ' (' + esc(C.dow(rc.date)) + ')</td><th>작성자</th><td>' + esc(rc.staffName || C.staffName(rc.staffId)) + '</td><th>급여종류</th><td>' + esc(rc.serviceType || C.mode().services[0]) + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>급여제공 내역 (요양 · 간호 · 식단 · 물리치료)</h4>'
      + '<table class="p-table"><tr><th style="width:16mm">구분</th><th style="width:44mm">제공 항목</th><th style="width:14mm">제공</th><th>제공 내용</th></tr>' + rows + '</table></div>'
      + '<div class="p-sec"><h4>특이사항 메모</h4><div class="p-note">' + esc(rc.memo || '—') + '</div></div>'
      + C.signBoxes('작성자', '수급자(보호자) 확인')
      + C.printFoot('급여제공기록지 · 1/1')
    );
    C.printDoc(h);
  }

  function printPlan(p) {
    const r = C.resident(p.residentId);
    const org = C.state.org;
    let needRows = '';
    (p.needs || []).forEach(n => { needRows += '<tr><td>' + esc(n.area || '') + '</td><td>' + esc(n.item || '') + '</td><td class="left">' + esc(n.detail || '') + '</td></tr>'; });
    let goalRows = '';
    (p.goals || []).forEach((g, i) => { goalRows += '<tr><td class="center" style="width:10mm">' + (i + 1) + '</td><td class="left">' + esc(g) + '</td></tr>'; });
    const h = C.sheet(
      C.printHead('급여제공계획서', C.dateLong(p.date) + ' · ' + (p.reason || ''), org.name)
      + '<div class="p-sec"><table class="p-table">' + residentKv(r)
      + '<tr><th>작성일</th><td>' + esc(C.dotDate(p.date)) + '</td><th>적용기간</th><td>' + esc(C.dotDate(p.periodFrom)) + ' ~ ' + esc(C.dotDate(p.periodTo)) + '</td><th>작성 사유</th><td>' + esc(p.reason || '') + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>1. 필요내용 및 세부내용</h4><table class="p-table"><tr><th style="width:30mm">필요영역</th><th style="width:38mm">필요내용</th><th>세부내용</th></tr>' + needRows + '</table></div>'
      + '<div class="p-sec"><h4>2. 목표 (주기 포함)</h4><table class="p-table"><tr><th style="width:10mm">번호</th><th>목표</th></tr>' + goalRows + '</table></div>'
      + '<div class="p-sec"><h4>3. 종합소견</h4><div class="p-note">' + esc(p.summary || '—') + '</div></div>'
      + C.signBoxes('작성자', '수급자(보호자) 확인')
      + C.printFoot('급여제공계획서 · 1/1')
    );
    C.printDoc(h);
  }

  function printEval(p) {
    const r = C.resident(p.residentId);
    const org = C.state.org;
    const ev = p.eval || { date: '', items: [], avg: 0, comment: '' };
    let rows = '';
    (ev.items || []).forEach(it => { rows += '<tr><td class="left">' + esc(it.item) + '</td><td>' + esc(it.need || '') + '</td><td class="left">' + esc(it.confirm || '') + '</td><td>' + esc(it.rate) + '%</td></tr>'; });
    const h = C.sheet(
      C.printHead('급여제공계획 결과평가', '평가일 ' + C.dotDate(ev.date) + ' · 평균 달성률 ' + (ev.avg || 0) + '%', org.name)
      + '<div class="p-sec"><table class="p-table">' + residentKv(r)
      + '<tr><th>계획 작성일</th><td>' + esc(C.dotDate(p.date)) + '</td><th>적용기간</th><td>' + esc(C.dotDate(p.periodFrom)) + ' ~ ' + esc(C.dotDate(p.periodTo)) + '</td><th>평가일</th><td>' + esc(C.dotDate(ev.date)) + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>1. 필요내용별 제공 확인 및 달성률</h4><table class="p-table"><tr><th style="width:34mm">필요내용</th><th style="width:30mm">세부내용</th><th>제공 확인 내용</th><th style="width:16mm">달성률</th></tr>' + rows + '</table></div>'
      + '<div class="p-sec"><h4>2. 종합의견 및 향후계획</h4><div class="p-note">' + esc(ev.comment || '—') + '</div></div>'
      + '<div class="p-sec"><div class="p-note">※ 결과평가 후 30일 이내에 급여제공계획을 변경·반영합니다.</div></div>'
      + C.signBoxes('작성자', '수급자(보호자) 확인')
      + C.printFoot('급여제공계획 결과평가 · 1/1')
    );
    C.printDoc(h);
  }

  function printRisk(k) {
    const r = C.resident(k.residentId);
    const org = C.state.org;
    const fallRows = (k.fall.keys || []).map(key => { const f = FALL_FACTORS.find(x => x.key === key); return f ? (f.text + ' (+' + f.w + ')') : key; });
    const bradenRows = (k.bedsore.items || []).map(it => '<tr><td>' + esc(it.label) + '</td><td>' + esc(it.score) + '점</td></tr>').join('');
    const h = C.sheet(
      C.printHead('낙상 · 욕창 위험도 평가', C.dateLong(k.date), org.name)
      + '<div class="p-sec"><table class="p-table">' + residentKv(r)
      + '<tr><th>평가일</th><td>' + esc(C.dotDate(k.date)) + '</td><th>평가자</th><td>' + esc(C.currentUser() ? C.currentUser().name : '') + '</td><th>기관</th><td>' + esc(org.name) + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>1. 낙상 위험도 — ' + esc(k.fall.level) + ' (' + esc(k.fall.score) + '점)</h4>'
      + '<table class="p-table"><tr><th style="width:40mm">위험 요인</th><th class="left">해당 여부</th></tr>'
      + FALL_FACTORS.map(f => '<tr><td>' + esc(f.text) + '</td><td class="left">' + ((k.fall.keys || []).indexOf(f.key) >= 0 ? '☑ 해당 (+' + f.w + ')' : '☐ 해당 없음') + '</td></tr>').join('')
      + '<tr><td><b>합계</b></td><td class="left"><b>' + esc(k.fall.score) + '점 · ' + esc(k.fall.level) + ' 위험</b></td></tr></table>'
      + '<div class="p-note">' + esc(k.fall.note || '') + '</div></div>'
      + '<div class="p-sec"><h4>2. 욕창 위험도 (브래든 척도) — ' + esc(k.bedsore.level) + ' (' + esc(k.bedsore.total) + '점)</h4>'
      + '<table class="p-table"><tr><th style="width:34mm">평가 항목</th><th style="width:20mm">점수</th><th class="left">평가 기준</th></tr>'
      + (k.bedsore.items || []).map(it => '<tr><td>' + esc(it.label) + '</td><td>' + esc(it.score) + '점</td><td class="left">' + (Number(it.score) <= 2 ? '주의 필요' : '양호') + '</td></tr>').join('')
      + '<tr><td><b>합계</b></td><td><b>' + esc(k.bedsore.total) + '점</b></td><td class="left"><b>' + esc(k.bedsore.level) + '</b> — ' + esc(AI.BRADEN_HINT) + '</td></tr></table>'
      + '<div class="p-note">' + esc(k.bedsore.note || '') + '</div></div>'
      + '<div class="p-sec"><h4>3. 총평 및 향후 계획</h4><div class="p-note">' + esc(k.summary || '') + '</div></div>'
      + C.signBoxes('평가자', '시설장 확인')
      + C.printFoot('낙상·욕창 위험도 평가 · 1/1')
    );
    C.printDoc(h);
  }

  C.journal = { printJournal, printRecord, printPlan, printEval, printRisk };
})();
