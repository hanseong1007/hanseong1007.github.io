/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 전자출결 (양성교육 / 대면 보수교육, 교시별 출석부 · 수업 편성 · 당일 기록)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc, num, digits } = E;

  function curTab() {
    const t = E.getUi('att.tab', '');
    if (t === '양성' || t === '보수') return t;
    const c = E.classOf(E.getUi('att.class', ''));
    return c && E.classType(c) === '보수' ? '보수' : '양성';
  }
  function curClass() {
    const tab = curTab();
    const list = E.activeClasses(tab);
    const want = E.getUi('att.class', '');
    let c = list.find(x => x.id === want);
    if (!c) c = list[0] || null;
    return c;
  }
  function curDate() { return E.getUi('att.date', '') || E.today(); }
  function shortArea(name) {
    const n = String(name || '');
    if (n.indexOf('인권') >= 0) return '인권';
    if (n.indexOf('건강') >= 0) return '건강';
    if (n.indexOf('생활') >= 0) return '생활';
    if (n.indexOf('상황') >= 0) return '상황';
    return n.slice(0, 4);
  }
  function lessonHead(les, isRet) {
    const kind = isRet ? shortArea(les.area || les.subject) : (les.kind || '이론');
    const sj = les.subject ? '<span class="sj">' + esc(les.subject) + '</span>' : '';
    return '<span class="k">' + les.no + '교시</span>' + esc(kind) + sj;
  }
  function timeChip(s) {
    if (!s) return '';
    return '<span class="badge gray" style="font-size:10px; padding:1px 6px">' + esc(s.replace('·', '·')) + '</span>';
  }

  E.views['/attend'] = function () {
    const tab = curTab();
    const cls = curClass();
    const date = curDate();
    const isRet = tab === '보수';

    let h = '<div class="page-head"><h2>전자출결</h2><div class="sub">교시별 출석부 · 입실·퇴실 · 외출</div></div>';
    h += '<div class="seg" role="tablist" aria-label="교육 구분">'
      + '<button type="button" class="' + (tab === '양성' ? 'on' : '') + '" data-act="att.tab" data-t="양성">📚 양성교육</button>'
      + '<button type="button" class="' + (tab === '보수' ? 'on' : '') + '" data-act="att.tab" data-t="보수">🧑‍🏫 대면 보수교육</button>'
      + '</div>';

    const list = E.activeClasses(tab);
    if (!list.length) {
      h += '<div class="card"><div class="empty"><span class="big">' + (isRet ? '🧑‍🏫' : '📚') + '</span>'
        + (isRet ? '등록된 대면 보수교육 과정이 없어요.<br>보수교육 과정(예: 8시간 대면)을 만들면 명단과 이수시간을 관리합니다.'
          : '등록된 양성교육 반(기수)이 없어요.<br>반을 만들면 교시별 출석부가 열립니다.') + '</div>'
        + '<button class="btn primary block" type="button" data-act="class.new">＋ ' + (isRet ? '보수교육 과정' : '반(기수)') + ' 만들기</button></div>';
      return h;
    }

    h += '<div class="datenav">'
      + '<button class="nav" type="button" data-act="att.date" data-d="-1" aria-label="이전 날">‹</button>'
      + '<div class="dtxt">' + esc(E.dateLabel(date)) + '<small>' + esc(cls ? cls.name : '') + ' · ' + esc(E.typeLabel(E.classType(cls))) + '</small></div>'
      + '<button class="nav" type="button" data-act="att.date" data-d="1" aria-label="다음 날">›</button>'
      + '<button class="btn sm line" type="button" data-act="att.today" style="flex:0 0 auto">오늘</button>'
      + '</div>';

    h += '<div class="inline-sel" style="margin-bottom:10px">'
      + '<select data-chg="att.class" aria-label="반 선택" style="flex:1 1 160px">'
      + list.map(c => '<option value="' + esc(c.id) + '"' + (cls && c.id === cls.id ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.courseType) + ')</option>').join('')
      + '</select>'
      + '<button class="btn sm line" type="button" data-act="class.new">＋ 반</button>'
      + (E.can('manageClasses') ? '<button class="btn sm ghost" type="button" data-act="class.edit" data-c="' + esc(cls.id) + '">반 정보</button>' : '')
      + '</div>';

    if (!cls) return h;
    const lessons = E.lessonsOf(cls.id, date);
    const students = E.studentsOfClass(cls.id);
    const ds = E.classDayStats(cls.id, date);

    /* 오늘 수업 편성 요약 */
    h += '<div class="card flat" style="padding:11px 12px">'
      + '<div class="card-head" style="margin-bottom:6px"><h3>🗓 ' + esc(E.dateLabel(date)) + ' 수업 편성</h3>'
      + '<button class="btn xs line" type="button" data-act="att.session">수업 편성</button></div>'
      + '<div style="display:flex; gap:5px; flex-wrap:wrap">';
    lessons.slice().sort((a, b) => a.no - b.no).forEach(l => {
      const t = (l.start ? l.start : '') + (l.end ? '~' + l.end : '');
      const kd = isRet ? '보수' : (l.kind || '이론');
      const badgeCls = kd === '실기' ? 'acc' : (kd === '실습' ? 'purple' : (kd === '보수' ? 'purple' : 'sky'));
      h += '<span class="badge ' + badgeCls + '" title="' + esc((l.subject || '') + ' ' + t + (l.teacherId && E.teacherOf(l.teacherId) ? ' · ' + E.teacherOf(l.teacherId).name : '')) + '">'
        + l.no + '교시 ' + esc(l.subject || (isRet ? shortArea(l.area) : kd)) + ' ' + esc(t) + '</span>';
    });
    h += '</div></div>';

    /* 통계 */
    h += '<div class="stat-strip" id="attStats">' + statsHtml(ds) + '</div>';

    if (!students.length) {
      h += '<div class="card"><div class="empty"><span class="big">👥</span>이 반에 등록된 교육생이 없어요.<br>교육생 탭에서 교육생을 등록해 주세요.</div>'
        + '<button class="btn primary block" type="button" data-act="student.new" data-c="' + esc(cls.id) + '">＋ 교육생 등록</button></div>';
      return h;
    }

    /* 교시별 출석부 표 */
    const sortedLessons = lessons.slice().sort((a, b) => a.no - b.no);
    h += '<div class="att-wrap" id="attWrap"><table class="att" aria-label="교시별 출석부">'
      + '<thead><tr><th class="c-no">번호</th><th class="c-nm">성명</th>'
      + sortedLessons.map(l => '<th title="' + esc((l.subject || '') + ' ' + (l.start || '') + '~' + (l.end || '')) + '">' + lessonHead(l, isRet) + '</th>').join('')
      + '</tr></thead><tbody>';
    students.forEach(st => {
      const a = E.attOf(cls.id, date, st.id);
      const marks = (a && a.marks) || {};
      const tm = a && (a.inAt || a.outAt) ? ((a.inAt || '—') + '~' + (a.outAt || '')) : '기록';
      const tmCls = a && a.outAt ? 'tm' : 'tm';
      h += '<tr data-s="' + esc(st.id) + '">'
        + '<td class="c-no">' + esc(st.no || '') + '</td>'
        + '<td class="c-nm" title="' + esc(st.name) + ' · 입실·퇴실·외출 기록"><button type="button" style="width:100%;text-align:left;display:block;padding:0;font:inherit" data-act="att.day" data-c="' + esc(cls.id) + '" data-d="' + esc(date) + '" data-s="' + esc(st.id) + '">'
        + esc(st.name) + '<span class="' + tmCls + '">' + esc(tm) + '</span></button></td>'
        + sortedLessons.map(l => {
          const m = marks[l.no] || '';
          return '<td class="cell' + (date === E.today() ? ' today' : '') + '"><button type="button" data-act="att.cell" data-c="' + esc(cls.id) + '" data-d="' + esc(date) + '" data-s="' + esc(st.id) + '" data-l="' + l.no + '" aria-label="' + esc(st.name + ' ' + l.no + '교시 ' + (m || '미기록')) + '"><span class="mk ' + (m || 'none') + '">' + (E.MARKS[m] || '·') + '</span></button></td>';
        }).join('')
        + '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="att-legend">'
      + E.STATUSES.map(m => '<span class="lg"><i class="mk ' + m + '">' + E.MARKS[m] + '</i>' + m + '</span>').join('')
      + '<span class="lg" style="color:var(--faint)"><i class="mk none">·</i>미기록</span>'
      + '</div>'
      + '<div class="tiny" style="margin:-4px 2px 10px; line-height:1.6">셀을 누르면 <b>출석 → 지각 → 외출 → 조퇴 → 결석 → 해제</b> 순서로 바뀝니다. 성명을 누르면 입실·퇴실·외출 시각을 적을 수 있습니다.</div>';

    h += '<div class="btn-row" style="margin-bottom:11px">'
      + '<button class="btn primary sm" type="button" data-act="att.present">✅ 미기록 전체 출석</button>'
      + '<button class="btn line sm" type="button" data-act="att.print">🖨 오늘 출석부</button>'
      + '<button class="btn line sm" type="button" data-act="att.cards">🪪 QR 카드</button>'
      + '<button class="btn line sm" type="button" data-act="att.checkin">📱 현장 체크</button>'
      + '</div>';

    /* 대면 보수교육: 영역별 이수 현황 */
    if (isRet) {
      const r = E.state.settings.rules.retrain;
      h += '<div class="card"><div class="card-head"><h2>🎯 대면 보수교육 이수 현황</h2><span class="more">기준 ' + num(r.field) + '시간 · 영역별 ' + num(r.areaMin || 2) + '시간</span></div>';
      students.forEach(st => {
        const c = E.completion(st.id);
        h += '<div style="padding:9px 0; border-top:1px dashed var(--line)">'
          + '<div style="display:flex; align-items:center; gap:8px">'
          + '<b style="font-size:13px">' + esc(st.name) + '</b><span class="tiny">' + esc(st.no || '') + '</span>'
          + '<span class="badge ' + (c.pass ? 'ok' : 'warn') + '" style="margin-left:auto">' + (c.pass ? '수료' : '대면 ' + E.fmtH(c.hours.retrain) + '/' + num(r.field) + '시간') + '</span></div>'
          + '<div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:5px">'
          + (c.areas || []).map(a => '<span class="badge ' + (a.ok ? 'ok' : 'gray') + '">' + (a.ok ? '✓ ' : '· ') + esc(shortArea(a.name)) + ' ' + E.fmtH(a.got) + '/' + E.fmtH(a.need) + 'h</span>').join('')
          + '</div></div>';
      });
      h += '</div>';
    }

    /* 학급 소개 카드 */
    h += '<div class="card flat" style="padding:11px 12px"><div class="card-head" style="margin-bottom:4px"><h3>📌 반 정보</h3>'
      + '<span class="tiny">코드 ' + esc(cls.code || '—') + '</span></div>'
      + '<div class="tiny" style="line-height:1.7">' + esc(cls.name) + ' · ' + esc(E.typeLabel(E.classType(cls))) + ' · ' + esc(cls.courseType)
      + (cls.license ? ' (' + esc(cls.license) + ')' : '') + ' · ' + esc(cls.startDate || '?') + ' ~ ' + esc(cls.endDate || '?')
      + ' · 정원 ' + esc(cls.capacity || '-') + '명' + (cls.room ? ' · ' + esc(cls.room) : '') + '</div></div>';
    return h;
  };

  function statsHtml(ds) {
    return '<div class="ss ok"><b>' + ds.출석 + '</b><span>출석</span></div>'
      + '<div class="ss warn"><b>' + ds.지각 + '</b><span>지각</span></div>'
      + '<div class="ss sky"><b>' + (ds.외출 + ds.조퇴) + '</b><span>외출·조퇴</span></div>'
      + '<div class="ss err"><b>' + ds.결석 + '</b><span>결석</span></div>'
      + '<div class="ss"><b>' + ds.none + '</b><span>미기록</span></div>';
  }
  function refreshStats(cid, date) {
    const el = document.getElementById('attStats');
    if (el) el.innerHTML = statsHtml(E.classDayStats(cid, date));
  }

  /* ───────── 동작 ───────── */
  E.acts['att.tab'] = (el) => { E.setUi('att.tab', el.getAttribute('data-t')); E.render(); };
  E.regChange('att.class', (el) => { E.setUi('att.class', el.value); const c = E.classOf(el.value); if (c) E.setUi('att.tab', E.classType(c)); E.render(); });
  E.acts['att.date'] = (el) => { const d = Number(el.getAttribute('data-d')) || 1; E.setUi('att.date', E.shiftDate(curDate(), d)); E.render(); };
  E.acts['att.today'] = () => { E.setUi('att.date', E.today()); E.render(); };

  E.acts['att.cell'] = (el) => {
    if (!E.need('writeAttend')) return;
    const cid = el.getAttribute('data-c'), date = el.getAttribute('data-d'), sid = el.getAttribute('data-s');
    const lno = el.getAttribute('data-l');
    E.ensureSession(cid, date, { quiet: true });
    const a = E.ensureAtt(cid, date, sid);
    const cur = a.marks[lno] || '';
    const idx = E.STATUSES.indexOf(cur);
    const next = idx < 0 ? E.STATUSES[0] : (idx + 1 < E.STATUSES.length ? E.STATUSES[idx + 1] : '');
    if (next) a.marks[lno] = next; else delete a.marks[lno];
    a.upd = Date.now();
    E.save();
    const span = el.querySelector('.mk');
    if (span) { span.className = 'mk ' + (next || 'none'); span.textContent = E.MARKS[next] || '·'; }
    el.setAttribute('aria-label', (E.studentOf(sid) || {}).name + ' ' + lno + '교시 ' + (next || '미기록'));
    refreshStats(cid, date);
  };

  E.acts['att.present'] = () => {
    if (!E.need('writeAttend')) return;
    const cls = curClass(); const date = curDate(); if (!cls) return;
    const students = E.studentsOfClass(cls.id);
    const lessons = E.lessonsOf(cls.id, date).slice().sort((a, b) => a.no - b.no);
    E.ensureSession(cls.id, date, { quiet: true });
    let filled = 0;
    students.forEach(st => {
      const a = E.ensureAtt(cls.id, date, st.id);
      let touched = false;
      lessons.forEach(l => { if (!a.marks[l.no]) { a.marks[l.no] = '출석'; filled++; touched = true; } });
      if (touched) a.upd = Date.now();
    });
    E.save();
    E.toast(filled ? '미기록 ' + filled + '칸을 출석으로 채웠습니다' : '이미 모두 기록되어 있습니다', filled ? 'ok' : undefined);
    E.render();
  };

  /* 당일 기록 모달 (입실·퇴실·외출) */
  let dayCtx = null;
  E.acts['att.day'] = (el) => {
    const cid = el.getAttribute('data-c'), date = el.getAttribute('data-d'), sid = el.getAttribute('data-s');
    const st = E.studentOf(sid), cls = E.classOf(cid); if (!st || !cls) return;
    const a = E.attOf(cid, date, sid) || { inAt: '', outAt: '', outs: [], marks: {}, note: '' };
    dayCtx = { cid, date, sid };
    const outs = (a.outs || []);
    let body = '<div class="alert info" style="margin-bottom:10px"><b>' + esc(st.name) + '</b> <span class="tiny">' + esc(st.no || '') + ' · ' + esc(cls.name) + ' · ' + esc(E.dateLabel(date)) + '</span></div>'
      + '<div class="row2">'
      + '<label class="field"><span>입실 시각</span><input id="adIn" type="time" value="' + esc(a.inAt || '') + '"></label>'
      + '<label class="field"><span>퇴실 시각</span><input id="adOut" type="time" value="' + esc(a.outAt || '') + '"></label>'
      + '</div>'
      + '<div class="field"><span>외출 기록 (외출 시작 ~ 외출 종료)</span><div id="adOuts">';
    if (!outs.length) body += '<div class="tiny" id="adOutsEmpty">외출 기록이 없습니다.</div>';
    outs.forEach((o, i) => {
      body += '<div class="row2" style="margin-bottom:6px" data-out="' + i + '">'
        + '<input type="time" id="adOutS' + i + '" value="' + esc(o.start || '') + '" aria-label="외출 시작">'
        + '<input type="time" id="adOutE' + i + '" value="' + esc(o.end || '') + '" aria-label="외출 종료">'
        + '</div>';
    });
    body += '</div></div>'
      + '<div class="btn-row" style="margin-bottom:10px">'
      + '<button class="btn xs line" type="button" data-act="att.dayAddOut">＋ 외출 추가</button>'
      + '<button class="btn xs line" type="button" data-act="att.dayNow" data-f="in">입실 시각 = 지금</button>'
      + '<button class="btn xs line" type="button" data-act="att.dayNow" data-f="out">퇴실 시각 = 지금</button>'
      + '</div>'
      + '<label class="field"><span>비고</span><input id="adNote" type="text" value="' + esc(a.note || '') + '" placeholder="예) 병원 진료로 외출"></label>'
      + '<p class="tiny" style="line-height:1.6">교시별 출석·지각·외출·조퇴·결석은 출석부 표의 칸을 눌러 바꿉니다. 외출 시작·종료 시각은 기록용으로 남습니다.</p>';
    E.openModal({
      title: '출입·외출 기록', body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '저장', cls: 'primary', run: () => saveDayRecord() }
      ]
    });
  };
  E.acts['att.dayNow'] = (el) => {
    const f = el.getAttribute('data-f') === 'in' ? '#adIn' : '#adOut';
    const inp = E.$(f); if (inp) inp.value = E.nowHM();
  };
  E.acts['att.dayAddOut'] = () => {
    const host = E.$('#adOuts'); if (!host) return;
    const empty = E.$('#adOutsEmpty'); if (empty) empty.remove();
    const i = host.querySelectorAll('[data-out]').length;
    const row = document.createElement('div');
    row.className = 'row2'; row.style.marginBottom = '6px'; row.setAttribute('data-out', String(i));
    row.innerHTML = '<input type="time" id="adOutS' + i + '" value="' + E.nowHM() + '" aria-label="외출 시작"><input type="time" id="adOutE' + i + '" value="" aria-label="외출 종료">';
    host.appendChild(row);
  };
  function saveDayRecord() {
    if (!dayCtx || !E.need('writeAttend')) return;
    const { cid, date, sid } = dayCtx;
    E.ensureSession(cid, date, { quiet: true });
    const a = E.ensureAtt(cid, date, sid);
    a.inAt = ((E.$('#adIn') || {}).value || '').slice(0, 5);
    a.outAt = ((E.$('#adOut') || {}).value || '').slice(0, 5);
    const outs = [];
    E.$$('#adOuts [data-out]').forEach(row => {
      const i = row.getAttribute('data-out');
      const s = ((E.$('#adOutS' + i) || {}).value || '').slice(0, 5);
      const e2 = ((E.$('#adOutE' + i) || {}).value || '').slice(0, 5);
      if (s || e2) outs.push({ start: s, end: e2 });
    });
    a.outs = outs;
    a.note = ((E.$('#adNote') || {}).value || '').trim();
    a.upd = Date.now();
    E.save();
    E.closeModal();
    E.toast('출입·외출 기록을 저장했습니다', 'ok');
    E.render();
  }

  /* 수업 편성 모달 */
  E.acts['att.session'] = () => {
    if (!E.need('writeAttend')) return;
    const cls = curClass(); const date = curDate(); if (!cls) return;
    const lessons = E.lessonsOf(cls.id, date).slice().sort((a, b) => a.no - b.no);
    const isRet = E.classType(cls) === '보수';
    const teachers = E.state.teachers;
    let body = '<p class="tiny" style="margin-bottom:9px; line-height:1.6">' + esc(E.dateLabel(date)) + ' 수업의 교시별 과목·구분·강사·시간입니다. 저장하면 이 날짜의 출석부와 이수시간 분류에 그대로 반영됩니다.</p>';
    lessons.forEach(l => {
      body += '<div class="card flat" style="padding:9px 10px; margin-bottom:7px" data-les="' + l.no + '">'
        + '<div style="font-size:11.5px; font-weight:800; color:var(--brand-d); margin-bottom:5px">' + l.no + '교시</div>'
        + '<label class="field" style="margin-bottom:6px"><span>과목</span><input type="text" data-lf="subject" value="' + esc(l.subject || '') + '" placeholder="' + (isRet ? '예) 장기요양 급여제공기준과 절차의 이해' : '예) 요양보호개론') + '"></label>'
        + '<div class="row2" style="margin-bottom:6px">'
        + (isRet
          ? '<label class="field" style="margin:0"><span>필수영역</span><select data-lf="area">' + E.AREA_NAMES.map(a => '<option value="' + esc(a) + '"' + (l.area === a ? ' selected' : '') + '>' + esc(shortArea(a)) + ' · ' + esc(a) + '</option>').join('') + '</select></label>'
          : '<label class="field" style="margin:0"><span>구분</span><select data-lf="kind">' + E.KINDS.map(k => '<option value="' + k + '"' + (l.kind === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label>')
        + '<label class="field" style="margin:0"><span>강사</span><select data-lf="teacherId"><option value="">(없음)</option>'
        + teachers.map(t => '<option value="' + esc(t.id) + '"' + (l.teacherId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('') + '</select></label>'
        + '</div>'
        + '<div class="row2"><label class="field" style="margin:0"><span>시작</span><input type="time" data-lf="start" value="' + esc(l.start || '') + '"></label>'
        + '<label class="field" style="margin:0"><span>종료</span><input type="time" data-lf="end" value="' + esc(l.end || '') + '"></label></div>'
        + '</div>';
    });
    E.openModal({
      title: '수업 편성 — ' + E.dateLabel(date), body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '저장', cls: 'primary', run: () => {
          const ses = E.ensureSession(cls.id, date, { quiet: true });
          E.$$('#modalHost [data-les]').forEach(box => {
            const no = Number(box.getAttribute('data-les'));
            const l = ses.lessons.find(x => x.no === no); if (!l) return;
            l.subject = ((box.querySelector('[data-lf="subject"]') || {}).value || '').trim();
            l.start = ((box.querySelector('[data-lf="start"]') || {}).value || '').slice(0, 5);
            l.end = ((box.querySelector('[data-lf="end"]') || {}).value || '').slice(0, 5);
            l.teacherId = ((box.querySelector('[data-lf="teacherId"]') || {}).value || '');
            const kd = box.querySelector('[data-lf="kind"]'); if (kd) l.kind = kd.value;
            const ar = box.querySelector('[data-lf="area"]'); if (ar) { l.area = ar.value; l.kind = '보수'; }
          });
          ses.upd = Date.now();
          E.save(); E.closeModal(); E.toast('수업 편성을 저장했습니다', 'ok'); E.render();
        } }
      ]
    });
  };

  /* 반(기수) 만들기 / 정보 */
  E.acts['class.new'] = () => {
    if (!E.need('manageClasses')) return;
    const tab = curTab();
    openClassModal(null, tab);
  };
  E.acts['class.edit'] = (el) => {
    if (!E.need('manageClasses')) return;
    openClassModal(E.classOf(el.getAttribute('data-c')), curTab());
  };
  function openClassModal(cls, tab) {
    const isNew = !cls;
    const c = cls || { name: '', courseType: tab === '보수' ? '보수교육' : '일반', license: '', code: E.classCodeGen(), startDate: E.today(), endDate: '', room: '', capacity: 40, teacherIds: [], memo: '' };
    const teachers = E.state.teachers;
    let body = ''
      + '<label class="field"><span>반(기수) 이름</span><input id="clName" type="text" value="' + esc(c.name) + '" placeholder="예) 2026년 1기 요양보호사 양성교육"></label>'
      + '<div class="row2">'
      + '<label class="field"><span>과정 구분</span><select id="clType">'
      + E.COURSE_TYPES.map(t => '<option value="' + t + '"' + (c.courseType === t ? ' selected' : '') + '>' + t + '</option>').join('')
      + '</select></label>'
      + '<label class="field"><span>반 코드 (QR·현장 체크용)</span><input id="clCode" type="text" maxlength="4" value="' + esc(c.code || '') + '" style="text-transform:uppercase"></label>'
      + '</div>'
      + '<label class="field" id="clLicWrap"' + (c.courseType === '자격증소지자' ? '' : ' hidden') + '><span>자격·면허 종류 (자격증소지자)</span><select id="clLicense">'
      + E.LICENSES.map(l => '<option value="' + esc(l) + '"' + (c.license === l ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>'
      + '<div class="row2">'
      + '<label class="field"><span>시작일</span><input id="clStart" type="date" value="' + esc(c.startDate || '') + '"></label>'
      + '<label class="field"><span>종료일</span><input id="clEnd" type="date" value="' + esc(c.endDate || '') + '"></label>'
      + '</div>'
      + '<div class="row2">'
      + '<label class="field"><span>강의실</span><input id="clRoom" type="text" value="' + esc(c.room || '') + '" placeholder="예) 201호"></label>'
      + '<label class="field"><span>정원</span><input id="clCap" type="number" inputmode="numeric" value="' + esc(c.capacity || 40) + '"></label>'
      + '</div>'
      + '<div class="field"><span>담당 강사</span><div style="display:flex; flex-wrap:wrap; gap:4px 0">'
      + (teachers.length ? teachers.map(t => '<label class="check"><input type="checkbox" data-clt value="' + esc(t.id) + '"' + ((c.teacherIds || []).indexOf(t.id) >= 0 ? ' checked' : '') + '>' + esc(t.name) + '</label>').join('') : '<span class="tiny">등록된 강사가 없습니다 (강사 탭에서 추가)</span>')
      + '</div></div>'
      + '<label class="field"><span>메모</span><input id="clMemo" type="text" value="' + esc(c.memo || '') + '"></label>'
      + (isNew ? '<p class="tiny" style="line-height:1.6">반을 만들면 기본 수업 편성(1~8교시)이 함께 만들어집니다. 과목·구분·강사는 출결 탭의 [수업 편성]에서 바꿀 수 있습니다.</p>' : '');
    E.openModal({
      title: isNew ? (tab === '보수' ? '보수교육 과정 만들기' : '반(기수) 만들기') : '반 정보',
      body: body,
      actions: [
        (isNew ? null : { label: '반 삭제', cls: 'danger', run: () => { E.closeModal(); E.confirmBox('이 반과 소속 교육생·출결·실습 기록을 함께 삭제할까요?', '삭제', () => { deleteClass(cls.id); }, true); } }),
        { label: '취소', cls: 'ghost' },
        { label: isNew ? '만들기' : '저장', cls: 'primary', run: () => { saveClass(cls, isNew); } }
      ].filter(Boolean),
      onOpen: (host) => {
        const sel = E.$('#clType', host);
        if (sel) sel.addEventListener('change', () => { const w = E.$('#clLicWrap', host); if (w) w.hidden = sel.value !== '자격증소지자'; });
      }
    });
  }
  function saveClass(cls, isNew) {
    const name = ((E.$('#clName') || {}).value || '').trim();
    const type = (E.$('#clType') || {}).value || '일반';
    const code = (((E.$('#clCode') || {}).value || '').trim().toUpperCase() || E.classCodeGen()).slice(0, 4);
    if (!name) { E.toast('반 이름을 넣어 주세요', 'err'); return; }
    if (E.state.classes.some(c => c.code === code && (!cls || c.id !== cls.id))) { E.toast('이미 쓰고 있는 반 코드입니다 — 다른 코드로 바꿔 주세요', 'err'); return; }
    const target = cls || { id: E.uid('cls'), template: E.defaultTemplate(type), upd: 0 };
    const prevType = target.courseType;
    target.name = name; target.courseType = type;
    target.license = type === '자격증소지자' ? ((E.$('#clLicense') || {}).value || E.LICENSES[0]) : '';
    target.code = code;
    target.startDate = (E.$('#clStart') || {}).value || '';
    target.endDate = (E.$('#clEnd') || {}).value || '';
    target.room = ((E.$('#clRoom') || {}).value || '').trim();
    target.capacity = num((E.$('#clCap') || {}).value) || 0;
    target.teacherIds = E.$$('#modalHost [data-clt]:checked').map(x => x.value);
    target.memo = ((E.$('#clMemo') || {}).value || '').trim();
    target.upd = Date.now();
    if (!Array.isArray(target.template) || !target.template.length) target.template = E.defaultTemplate(type);
    if (isNew) {
      E.state.classes.push(target);
      E.setUi('att.tab', E.classType(target));
      E.setUi('att.class', target.id);
      // 새 반의 과정 구분을 교육생에도 반영
    } else if (prevType !== type) {
      // 과정 구분이 바뀌면 소속 교육생의 과정 구분도 맞춘다
      E.state.students.forEach(s => { if (s.classId === target.id) { s.courseType = type; s.upd = Date.now(); } });
    }
    E.save(); E.closeModal(); E.toast(isNew ? '반을 만들었습니다' : '반 정보를 저장했습니다', 'ok'); E.render();
  }
  function deleteClass(cid) {
    const ids = E.state.students.filter(s => s.classId === cid).map(s => s.id);
    ids.forEach(sid => {
      E.state.students = E.state.students.filter(s => s.id !== sid); E.tomb('student', sid);
      E.state.practice.filter(p => p.studentId === sid).forEach(p => E.tomb('practice', p.id));
      E.state.practice = E.state.practice.filter(p => p.studentId !== sid);
      E.state.certs.filter(c => c.studentId === sid).forEach(c => E.tomb('cert', c.id));
    });
    E.state.classes = E.state.classes.filter(c => c.id !== cid); E.tomb('class', cid);
    E.state.sessions.filter(x => x.classId === cid).forEach(x => E.tomb('session', x.id)); E.state.sessions = E.state.sessions.filter(x => x.classId !== cid);
    E.state.att.filter(x => x.classId === cid).forEach(x => E.tomb('att', x.id)); E.state.att = E.state.att.filter(x => x.classId !== cid);
    E.state.practice = E.state.practice.filter(p => p.classId !== cid);
    E.save(); E.toast('반을 삭제했습니다'); E.render();
  }

  /* 현장 체크 · QR · 인쇄 바로가기 */
  E.acts['att.checkin'] = () => { const cls = curClass(); if (cls) E.setUi('ck.class', cls.id); location.hash = '#/checkin'; E.render(); };
  E.acts['att.print'] = () => { if (window.EduDocs) window.EduDocs.quick('daily', { classId: (curClass() || {}).id, date: curDate() }); };
  E.acts['att.cards'] = () => { if (window.EduDocs) window.EduDocs.quick('qrcards', { classId: (curClass() || {}).id }); };
})();
