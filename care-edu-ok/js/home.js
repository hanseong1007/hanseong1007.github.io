/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 홈 (오늘 출결 현황 · 수료 현황 · 바로가기)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc, studentOf, classOf, activeClasses, studentsOfClass, classType } = E;

  function todayClasses() {
    const t = E.today();
    const all = activeClasses();
    const withToday = all.filter(c => E.sessionOf(c.id, t) || (c.startDate && c.endDate && c.startDate <= t && t <= c.endDate));
    return withToday.length ? withToday : all;
  }
  function teacherHoursThisMonth() {
    const m = E.thisMonth(); let total = 0;
    E.state.work.forEach(w => {
      if (String(w.date || '').slice(0, 7) !== m) return;
      const d = E.timeDiff(w.inAt, w.outAt);
      if (d != null && d > 0) total += Math.max(0, d - E.num(w.breakMin)) / 60;
    });
    return Math.round(total * 10) / 10;
  }

  E.views['/home'] = function () {
    const s = E.state, me = E.currentUser(), t = E.today();
    const students = s.students.filter(x => x.status !== '중도포기');
    const comps = students.map(x => E.completion(x.id));
    const passOk = comps.filter(c => c.pass).length;
    const tcls = todayClasses();
    const todayDate = E.dateLong(t);

    let h = '';
    const mainCls = tcls[0];
    const st = mainCls ? E.classDayStats(mainCls.id, t) : null;
    h += '<div class="hero">'
      + '<div class="hi">' + esc(todayDate) + '</div>'
      + '<div class="hello">' + esc(me ? me.name : '') + '님, 오늘 출결을 챙겨 볼까요</div>'
      + '<div class="line">' + esc(s.org.name || '교육원 출결OK') + (s.org.chief ? ' · 원장 ' + esc(s.org.chief) : '') + '</div>'
      + '<div class="hero-stats">'
      + '<div class="hs"><b>' + (mainCls && st ? (st.total ? Math.round((st.total - st.none) / st.total * 100) + '%' : '—') : '—') + '</b><span>' + (mainCls ? esc(shortCls(mainCls.name)) + ' 기록률' : '오늘 수업 없음') + '</span></div>'
      + '<div class="hs"><b>' + passOk + '<small style="font-size:11px;font-weight:700;opacity:.8">/' + students.length + '</small></b><span>수료 가능</span></div>'
      + '<div class="hs"><b>' + s.classes.length + '</b><span>운영 과정</span></div>'
      + '</div>'
      + '</div>';

    h += '<div class="tiles">'
      + '<div class="tile"><div class="lb">양성교육 반</div><div class="val">' + activeClasses('양성').length + '<small>개</small></div></div>'
      + '<div class="tile"><div class="lb">대면 보수과정</div><div class="val">' + activeClasses('보수').length + '<small>개</small></div></div>'
      + '<div class="tile' + (students.length ? '' : ' warn') + '"><div class="lb">교육생</div><div class="val">' + students.length + '<small>명</small></div></div>'
      + '<div class="tile"><div class="lb">이번 달 강사 근무</div><div class="val">' + E.fmtH(teacherHoursThisMonth()) + '<small>시간</small></div></div>'
      + '</div>';

    if (!s.classes.length) {
      h += '<div class="card"><div class="empty"><span class="big">🎓</span>아직 등록된 반(기수)이 없어요.<br>양성교육 반이나 대면 보수교육 과정을 먼저 만들어 주세요.</div>'
        + '<div class="btn-row"><button class="btn primary" type="button" data-act="go" data-to="/attend">반(기수) 만들기</button>'
        + '<button class="btn line" type="button" data-act="seed.fill">예시 자료로 둘러보기</button></div></div>';
      return h;
    }

    /* 오늘 수업 카드 */
    h += '<div class="card"><div class="card-head"><h2>📋 오늘의 출결</h2><span class="more">' + esc(t) + ' ' + E.dow(t) + '요일</span></div>';
    if (!tcls.length) {
      h += '<div class="empty">오늘 진행하는 반이 없어요.</div>';
    } else {
      tcls.slice(0, 3).forEach(c => {
        const cnt = studentsOfClass(c.id).length;
        const ds = E.classDayStats(c.id, t);
        const isRet = classType(c) === '보수';
        h += '<div style="padding:10px 0; border-top:1px dashed var(--line)">'
          + '<div class="card-head" style="margin-bottom:6px"><h3>' + esc(c.name) + '</h3>'
          + '<span class="badge ' + (isRet ? 'purple' : 'sky') + '">' + esc(c.courseType) + '</span></div>'
          + '<div class="stat-strip">'
          + '<div class="ss ok"><b>' + ds.출석 + '</b><span>출석</span></div>'
          + '<div class="ss warn"><b>' + ds.지각 + '</b><span>지각</span></div>'
          + '<div class="ss sky"><b>' + (ds.외출 + ds.조퇴) + '</b><span>외출·조퇴</span></div>'
          + '<div class="ss err"><b>' + ds.결석 + '</b><span>결석</span></div>'
          + '<div class="ss"><b>' + ds.none + '</b><span>미기록</span></div>'
          + '</div>'
          + '<div class="btn-row"><button class="btn primary sm" type="button" data-act="home.openAttend" data-c="' + esc(c.id) + '">출석부 열기</button>'
          + '<button class="btn line sm" type="button" data-act="home.openCheck" data-c="' + esc(c.id) + '">📱 현장 체크</button>'
          + '<span class="tiny" style="align-self:center">' + cnt + '명 · ' + esc(shortTpl(c)) + '</span></div>'
          + '</div>';
      });
    }
    h += '</div>';

    /* 알림 */
    const lacking = comps.filter(c => !c.pass && studentsOfClass(c.student.classId).length);
    const alerts = [];
    if (lacking.length) {
      const minRem = lacking.slice().sort((a, b) => a.remaining - b.remaining)[0];
      alerts.push('<div class="alert"><b>⏳ 수료 기준 미달 ' + lacking.length + '명</b> — 가장 가까운 교육생은 ' + esc(minRem.student.name) + ' (' + minRem.ratio + '%, 부족 ' + E.fmtH(minRem.remaining) + '시간)</div>');
    }
    if (passOk) alerts.push('<div class="alert ok"><b>✅ 수료 가능 ' + passOk + '명</b> — 서식 탭에서 교육수료증명서를 발급할 수 있습니다.</div>');
    if (alerts.length) h += '<div style="margin-bottom:11px">' + alerts.join('') + '</div>';

    /* 수료 현황 */
    h += '<div class="card"><div class="card-head"><h2>🎓 수료 현황</h2><button class="more" type="button" data-act="go" data-to="/students" style="color:var(--brand)">전체 보기 ›</button></div>';
    if (!students.length) {
      h += '<div class="empty">교육생을 등록하면 이수시간과 수료 여부가 여기에 나타납니다.<br>교육생 탭에서 추가해 주세요.</div>'
        + '<div class="btn-row"><button class="btn primary" type="button" data-act="go" data-to="/students">교육생 등록하러 가기</button>'
        + '<button class="btn line" type="button" data-act="seed.fill">예시 자료 넣기</button></div>';
    } else {
      const shown = comps.slice().sort((a, b) => b.ratio - a.ratio).slice(0, 6);
      shown.forEach(c => {
        const st2 = c.student; const cls = classOf(st2.classId);
        h += '<div style="display:flex; align-items:center; gap:9px; padding:7px 0; border-top:1px dashed var(--line)">'
          + '<div style="flex:1; min-width:0">'
          + '<div style="font-size:13px; font-weight:800">' + esc(st2.name) + ' <span class="tiny">' + esc(st2.no || '') + ' · ' + esc(cls ? cls.name : '반 없음') + '</span></div>'
          + '<div class="pbar ' + (c.pass ? 'ok' : 'warn') + '" style="margin-top:5px"><i style="width:' + Math.max(2, Math.min(100, c.ratio)) + '%"></i></div>'
          + '</div>'
          + '<span class="badge ' + (c.pass ? 'ok' : 'warn') + '">' + (c.pass ? '수료 가능' : c.ratio + '%') + '</span>'
          + '</div>';
      });
    }
    h += '</div>';

    h += '<div class="card flat"><div class="btn-row">'
      + '<button class="btn line sm" type="button" data-act="home.openCheck">📱 현장 체크</button>'
      + '<button class="btn line sm" type="button" data-act="go" data-to="/teachers">🧑‍🏫 강사 근태</button>'
      + '<button class="btn line sm" type="button" data-act="go" data-to="/docs">📄 서식 · 인쇄</button>'
      + '</div></div>';
    return h;
  };

  function shortCls(name) { const n = String(name || ''); return n.length > 12 ? n.slice(0, 11) + '…' : n; }
  function shortTpl(c) {
    const t = c.template || [];
    const kinds = []; t.forEach(l => { const k = l.kind === '보수' ? (l.area || l.subject || '보수') : l.kind; if (k && kinds.indexOf(k) < 0) kinds.push(k); });
    return kinds.slice(0, 3).join(' · ');
  }

  E.acts['home.openAttend'] = (el) => { E.setUi('att.class', el.getAttribute('data-c')); E.go('/attend'); };
  E.acts['home.openCheck'] = (el) => { const c = el.getAttribute('data-c'); if (c) E.setUi('ck.class', c); location.hash = '#/checkin'; E.render(); };
  E.acts['seed.fill'] = () => { if (window.EduSeed) window.EduSeed.fill(true); };
})();
