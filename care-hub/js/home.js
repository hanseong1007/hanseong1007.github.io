/* ══════════════════════════════════════════════════════════════════
   케어허브 — 🏠 홈 & 오늘 할 일
   · 모드 요약 · 오늘 일정/등원 · 기한·누락 알림 · 빠른 말/글 기록
   ══════════════════════════════════════════════════════════════════ */
window.CareSpeech = (function () {
  'use strict';
  let rec = null, activeBtn = null, cb = null;
  function supported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  function stop() {
    if (rec) { try { rec.stop(); } catch (e) { } }
    if (activeBtn) activeBtn.classList.remove('on');
    activeBtn = null; rec = null; cb = null;
  }
  function toggle(btn, onText) {
    if (rec && activeBtn === btn) { stop(); return; }
    stop();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { Care.toast('이 브라우저는 음성 인식을 지원하지 않아요. 키보드로 입력해 주세요.', 'err'); return; }
    rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false;
    activeBtn = btn; cb = onText; btn.classList.add('on');
    rec.onresult = ev => {
      let fin = '', interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) fin += r[0].transcript; else interim += r[0].transcript;
      }
      if (cb) cb(fin, interim);
    };
    rec.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') Care.toast('음성 인식 오류: ' + e.error, 'err'); };
    rec.onend = () => { if (activeBtn === btn) { btn.classList.remove('on'); activeBtn = null; rec = null; cb = null; } };
    try { rec.start(); Care.toast('🎙️ 말씀해 주세요…'); } catch (e) { stop(); }
  }
  return { supported, toggle, stop };
})();

(function () {
  'use strict';
  const C = window.Care;
  const AI = window.CareAI;
  const esc = C.esc, $ = C.$;

  let qTags = [];
  let qText = '';

  /* ───────── 기한·누락 알림 계산 ───────── */
  function computeAlerts() {
    const s = C.state, today = C.today();
    const out = [];
    const act = C.activeResidents();

    // 오늘 완료된 일정 중 일지 미작성
    const doneToday = C.schedulesOn(today).filter(x => x.status === '완료');
    const noLog = doneToday.filter(x => !C.logOf(x.residentId, today));
    if (noLog.length) out.push({ kind: 'warn', icon: '📝', text: '<b>오늘 완료된 일정 ' + noLog.length + '건</b>의 업무수행일지가 아직 없어요.', act: 'home.alert.journal', label: '일지 쓰기' });

    // 일지가 오래 없는 수급자
    const staleLog = act.filter(r => {
      const ls = C.logsOf(r.id);
      return !ls.length || C.daysBetween(ls[0].date, today) > 14;
    });
    if (staleLog.length && act.length) out.push({ kind: 'info', icon: '🗓️', text: '<b>' + staleLog.length + '명</b>은 최근 2주간 일지가 없어요 · ' + staleLog.slice(0, 4).map(r => esc(r.name)).join(', ') + (staleLog.length > 4 ? ' 외' : '') });

    // 위험도 평가 없음 / 6개월 경과
    const riskDue = act.filter(r => { const x = C.latestRisk(r.id); return !x || C.daysBetween(x.date, today) > 180; });
    if (riskDue.length) out.push({ kind: 'warn', icon: '⚠️', text: '<b>' + riskDue.length + '명</b>의 낙상·욕창 위험도 평가가 없거나 6개월이 지났어요 · ' + riskDue.slice(0, 4).map(r => esc(r.name)).join(', ') + (riskDue.length > 4 ? ' 외' : '') });

    //급여제공계획서 없음 / 기간 만료
    const planDue = act.filter(r => { const p = C.latestPlan(r.id); return !p || (p.periodTo && p.periodTo < today); });
    if (planDue.length) out.push({ kind: 'info', icon: '📋', text: '<b>' + planDue.length + '명</b>의 급여제공계획서가 없거나 기간이 끝났어요 · ' + planDue.slice(0, 4).map(r => esc(r.name)).join(', ') + (planDue.length > 4 ? ' 외' : '') });

    // 이번 달 회의록
    const m = C.thisMonth();
    if (!s.meetings.some(x => String(x.date || '').slice(0, 7) === m)) out.push({ kind: 'info', icon: '🤝', text: '이번 달 운영회의 회의록이 아직 없어요.' });

    // 기관평가 자가점검
    const items = s.eval.items || [];
    const done = items.filter(i => i.checked).length;
    if (items.length && !done) out.push({ kind: 'info', icon: '📋', text: '기관평가 자가점검을 아직 하지 않았어요. 항목은 <b>' + items.length + '개</b>예요.' });
    else if (items.length && done < items.length) out.push({ kind: 'info', icon: '📋', text: '기관평가 자가점검 <b>' + done + '/' + items.length + '</b> 항목 완료 — 남은 항목을 점검해 보세요.' });

    return out;
  }

  function statusClass(st) { return st === '완료' ? 'done' : st === '예정' ? 'wait' : st === '결석' ? 'miss' : 'off'; }
  function gradeBadge(r) {
    const g = C.gradeOf(r.grade);
    const cls = g.key === '1' ? 'g1' : g.key === '2' ? 'g2' : g.key === '3' ? 'g3' : g.key === '4' ? 'g4' : g.key === '5' ? 'g5' : 'gc';
    return '<span class="badge ' + cls + '">' + esc(g.label) + '</span>';
  }

  function scheduleRow(x, showDate) {
    const r = C.resident(x.residentId);
    const st = x.status || '예정';
    const canWrite = C.can('writeLog');
    const canSched = C.can('manageSchedule');
    return '<div class="rowcard" data-sid="' + esc(x.id) + '">'
      + '<div class="avatar' + (st === '완료' ? '' : ' warm') + '">' + esc(C.initial(C.residentName(x.residentId))) + '</div>'
      + '<div class="main-info"><div class="nm">' + esc(C.residentName(x.residentId)) + ' ' + (r ? gradeBadge(r) : '') + '</div>'
      + '<div class="sub">' + (showDate ? C.dateLabel(x.date) + ' · ' : '') + esc(x.start || '') + (x.end ? '~' + esc(x.end) : '') + ' · ' + esc(x.service || C.mode().services[0]) + ' · ' + esc(C.staffName(x.staffId)) + '</div></div>'
      + '<div class="right"><div class="tm">' + esc(x.start || '—') + '</div><div class="st ' + statusClass(st) + '">' + esc(st) + '</div></div>'
      + '<div class="tools">'
      + (st === '예정' && canSched ? '<button class="btn xs primary" type="button" data-act="sched.done" data-id="' + esc(x.id) + '">✓ 완료</button>' : '')
      + (canWrite ? '<button class="btn xs line" type="button" data-act="sched.journal" data-id="' + esc(x.id) + '">일지</button>' : '')
      + '</div></div>';
  }

  C.views.home = function () {
    const s = C.state, today = C.today(), m = C.thisMonth();
    const md = C.mode();
    const me = C.currentUser();
    const act = C.activeResidents();
    const todays = C.schedulesOn(today);
    const doneN = todays.filter(x => x.status === '완료').length;
    const planN = todays.filter(x => (x.status || '예정') === '예정').length;
    const pct = todays.length ? Math.round(doneN / todays.length * 100) : 0;
    const alerts = computeAlerts();

    const logsThisMonth = s.logs.filter(l => String(l.date || '').slice(0, 7) === m).length;
    const vitalsToday = s.vitals.filter(v => v.date === today).length;
    const evalItems = s.eval.items || [];
    const evalDone = evalItems.filter(i => i.checked).length;
    const evalPct = evalItems.length ? Math.round(evalDone / evalItems.length * 100) : 0;

    let html = '';
    /* 히어로 */
    html += '<div class="hero">'
      + '<div class="hi">' + esc(C.dateLong(today)) + ' · ' + md.icon + ' ' + esc(md.label) + ' 모드</div>'
      + '<div class="hello">' + esc(me.name) + '님, 오늘도 안전한 돌봄 되세요</div>'
      + '<div class="line">' + esc(s.org.name || '우리 요양기관') + ' · ' + (md.key === 'visit' ? '오늘 방문' : md.key === 'daycare' ? '오늘 등원' : '재원') + ' ' + todays.length + md.unit + ' (완료 ' + doneN + ' · 예정 ' + planN + ')</div>'
      + '<div class="progress"><i style="width:' + pct + '%"></i></div>'
      + '<div class="hero-stats">'
      + '<div class="hs"><b>' + todays.length + '</b><span>오늘 일정</span></div>'
      + '<div class="hs"><b>' + logsThisMonth + '</b><span>이번 달 일지</span></div>'
      + '<div class="hs"><b>' + act.length + '</b><span>이용 수급자</span></div>'
      + '</div></div>';

    /* 비어 있는 처음 화면 */
    if (!act.length && !s.schedules.length) {
      html += '<div class="card"><div class="empty"><span class="big">🌱</span>아직 등록된 수급자가 없어요.<br>샘플 데이터로 둘러보거나 수급자를 등록해 시작해 보세요.</div>'
        + '<div class="btn-row" style="justify-content:center">'
        + '<button class="btn accent" type="button" data-act="demo.fill">🌱 샘플 데이터로 둘러보기</button>'
        + (C.can('manageResident') ? '<button class="btn line" type="button" data-act="resident.new">👵 수급자 등록</button>' : '')
        + '</div></div>';
    }

    /* 빠른 기록 */
    if (act.length) {
      const quickTags = ['meal_down', 'meal_good', 'walk_unstable', 'fall_risk', 'bath', 'bp_up', 'bp_ok', 'med', 'cog_join', 'sleep_bad', 'pain', 'mood_low'];
      html += '<div class="card">'
        + '<div class="card-head"><h2>✨ 말하거나 적으면 기록이 됩니다</h2><span class="more">AI 초안</span></div>'
        + '<div class="form-grid" style="margin-bottom:8px">'
        + '<label class="field"><span>수급자</span><select id="quickResident"><option value="">— 선택 —</option>'
        + act.map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + ' (' + esc(C.gradeLabel(r)) + ')</option>').join('') + '</select></label>'
        + '<label class="field"><span>날짜</span><input id="quickDate" type="date" value="' + today + '"></label>'
        + '</div>'
        + '<div class="quickbox"><textarea id="quickText" placeholder="예) 오늘 밥을 반 공기만 드시고 무릎이 아프다고 하셔서 이동할 때 부축함. 혈압 138 86 맥박 76 체온 36.6">' + esc(qText) + '</textarea>'
        + '<button class="mic-btn" type="button" id="quickMic" data-act="quick.mic" title="말로 기록" aria-label="말로 기록">🎙️</button></div>'
        + '<div class="tags" style="margin-top:9px">' + quickTags.map(id => { const t = AI.tag(id); return '<button type="button" class="tag' + (qTags.indexOf(id) >= 0 ? ' on' : '') + '" data-act="quick.tag" data-id="' + id + '"><span class="em">' + t.emoji + '</span>' + esc(t.label) + '</button>'; }).join('') + '</div>'
        + '<div class="btn-row" style="margin-top:10px">'
        + '<button class="btn primary" type="button" data-act="quick.go">✨ 기록 만들기</button>'
        + '<button class="btn line" type="button" data-act="quick.vital">🩺 바이탈로 정리</button>'
        + '</div></div>';
    }

    /* 알림 */
    if (alerts.length) {
      html += '<div class="card"><div class="card-head"><h2>🔔 기한·누락 알림</h2><span class="more">' + alerts.length + '건</span></div>'
        + alerts.map(a => '<div class="alert ' + a.kind + '"><span>' + a.icon + '</span><div style="flex:1">' + a.text
          + (a.act ? ' <button class="btn xs line" type="button" data-act="' + a.act + '" style="margin-left:4px">' + esc(a.label || '보기') + '</button>' : '')
          + '</div></div>').join('')
        + '</div>';
    }

    /* 오늘 일정 */
    html += '<div class="card"><div class="card-head"><h2>' + (md.key === 'visit' ? '🏠 오늘 방문 일정' : md.key === 'daycare' ? '☀️ 오늘 등원 현황' : '🏥 오늘 근무·기록') + '</h2>'
      + '<span class="more">' + doneN + '/' + todays.length + ' 완료</span></div>';
    if (todays.length) html += '<div class="list">' + todays.map(x => scheduleRow(x, false)).join('') + '</div>';
    else html += '<div class="empty"><span class="big">📭</span>오늘 ' + esc(md.visitWord) + ' 일정이 없어요.</div>';
    if (C.can('manageSchedule')) html += '<div class="btn-row" style="margin-top:10px"><button class="btn line sm" type="button" data-act="sched.new">＋ ' + esc(md.visitWord) + ' 일정 추가</button><button class="btn line sm" type="button" data-act="sched.printDay">🖨️ 오늘 일정표 인쇄</button></div>';
    html += '</div>';

    /* 이번 달 요약 타일 */
    html += '<div class="tiles">'
      + '<div class="tile"><div class="lb">오늘 바이탈 기록</div><div class="val">' + vitalsToday + '<small>건</small></div></div>'
      + '<div class="tile"><div class="lb">이번 달 일지</div><div class="val">' + logsThisMonth + '<small>건</small></div></div>'
      + '<div class="tile' + (evalPct >= 80 ? ' ok' : '') + '"><div class="lb">기관평가 자가점검</div><div class="val">' + evalPct + '<small>%</small></div></div>'
      + '<div class="tile"><div class="lb">다가오는 일정(7일)</div><div class="val">' + s.schedules.filter(x => x.date > today && x.date <= C.shiftDate(today, 7)).length + '<small>건</small></div></div>'
      + '</div>';

    return html;
  };

  C.acts['demo.fill'] = function () {
    if (window.CareSeed) window.CareSeed.fill();
  };
  C.acts['home.alert.journal'] = function () {
    const today = C.today();
    const done = C.schedulesOn(today).filter(x => x.status === '완료');
    const nx = done.find(x => !C.logOf(x.residentId, today));
    C.prefill = { rid: nx ? nx.residentId : '', date: today, sid: nx ? nx.id : '' };
    C.go('/journal');
  };
  C.acts['quick.tag'] = function (el) {
    const id = el.getAttribute('data-id');
    const i = qTags.indexOf(id);
    if (i >= 0) qTags.splice(i, 1); else { if (qTags.length >= 3) { C.toast('특이사항은 3개까지 고를 수 있어요'); return; } qTags.push(id); }
    el.classList.toggle('on', i < 0);
  };
  C.acts['quick.mic'] = function (el) {
    const ta = $('#quickText');
    CareSpeech.toggle(el, (fin, interim) => { ta.value = (ta.value + (ta.value && fin ? ' ' : '') + fin); qText = ta.value; ta.scrollTop = ta.scrollHeight; });
  };
  function quickCollect() {
    const ta = $('#quickText'); qText = ta ? ta.value.trim() : '';
    return { rid: ($('#quickResident') || {}).value || '', date: ($('#quickDate') || {}).value || C.today(), text: qText, tags: qTags.slice() };
  }
  C.acts['quick.go'] = function () {
    const q = quickCollect();
    if (!q.text && !q.tags.length) { C.toast('특이사항을 고르거나 짧게라도 적어 주세요', 'err'); return; }
    const looksVital = /(혈압|맥박|체온|혈당|산소|식사|배변|수면)/.test(q.text) && /\d/.test(q.text) && !q.tags.length;
    if (looksVital) { C.prefillVital = { rid: q.rid, date: q.date, text: q.text }; qTags = []; qText = ''; C.go('/vitals'); return; }
    const inferred = q.tags.length ? q.tags : AI.inferTags(q.text);
    C.prefill = { rid: q.rid, date: q.date, tags: inferred, memo: q.text, auto: true };
    qTags = []; qText = '';
    C.go('/journal');
  };
  C.acts['quick.vital'] = function () {
    const q = quickCollect();
    C.prefillVital = { rid: q.rid, date: q.date, text: q.text };
    qTags = []; qText = '';
    C.go('/vitals');
  };

  /* 일정 관련 공통 동작 (홈·관리 화면 같이 사용) */
  C.acts['sched.done'] = function (el) {
    if (!C.can('manageSchedule')) return;
    const id = el.getAttribute('data-id');
    const x = C.state.schedules.find(v => v.id === id);
    if (!x) return;
    x.status = '완료'; x.upd = Date.now();
    C.save(); C.render();
    C.toast(x.residentId ? C.residentName(x.residentId) + ' 완료 처리했습니다' : '완료 처리했습니다', 'ok');
  };
  C.acts['sched.journal'] = function (el) {
    const id = el.getAttribute('data-id');
    const x = C.state.schedules.find(v => v.id === id);
    if (!x) return;
    C.prefill = { rid: x.residentId, date: x.date, sid: x.id };
    C.go('/journal');
  };
  C.acts['sched.vital'] = function (el) {
    const id = el.getAttribute('data-id');
    const x = C.state.schedules.find(v => v.id === id);
    if (!x) return;
    C.prefillVital = { rid: x.residentId, date: x.date };
    C.go('/vitals');
  };

  C.home = { computeAlerts, scheduleRow, gradeBadge };
})();
