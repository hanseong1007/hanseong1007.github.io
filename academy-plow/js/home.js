/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 홈(대시보드) + 출결(등원 키패드 · 월별 출석부)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money, comma, num } = P;

  /* ─────────────────────────── 홈 ─────────────────────────── */
  P.views.home = function () {
    const t = P.today();
    const m = P.thisMonth();
    const st = P.monthStats(m);
    const at = P.attendanceStats(t);
    const classes = P.todaysClasses();
    const students = P.activeStudents();
    const unpaid = P.billsInMonth(m).filter(b => b.status !== '취소' && b.status !== '환불' && P.billLeft(b) > 0);
    const empty = !P.state.students.length && !P.state.classes.length;

    let h = '';

    h += '<div class="hero">'
      + '<div class="label">' + esc(P.monthLabel(m)) + ' 실수납</div>'
      + '<div class="amount">' + comma(st.paid) + '<small>원</small></div>'
      + '<div class="sub">청구 ' + money(st.billed) + ' · 미납 ' + money(st.left) + ' · 수납률 ' + st.rate + '%</div>'
      + '<div class="hero-grid">'
      + '<div><div class="k">출석</div><div class="v ok">' + at.o + '명</div></div>'
      + '<div><div class="k">지각</div><div class="v">' + at.l + '명</div></div>'
      + '<div><div class="k">결석</div><div class="v no">' + at.x + '명</div></div>'
      + '</div></div>';

    h += '<div class="quick">'
      + '<button type="button" data-act="home.attend"><span class="em">⌨️</span>등원 키패드</button>'
      + '<button type="button" data-act="student.new"><span class="em">➕</span>새 학생</button>'
      + '<button type="button" data-act="billing.generateAll"><span class="em">🧾</span>청구서 발행</button>'
      + '<button type="button" data-act="home.report"><span class="em">📊</span>이번 달 결산</button>'
      + '</div>';

    if (empty) {
      h += '<div class="card"><div class="card-head"><h2>시작해 볼까요?</h2></div>'
        + '<div class="empty" style="padding-top:4px"><span class="big">🎓</span>아직 학생·반이 없습니다.<br>샘플로 화면을 먼저 둘러보거나, 학생을 한 명씩 등록해 보세요.</div>'
        + '<div class="grid2"><button class="btn line" type="button" data-act="home.sample">샘플 채우기</button>'
        + '<button class="btn primary" type="button" data-act="student.new">학생 등록</button></div></div>';
    }

    /* 오늘의 수업 */
    h += '<div class="card"><div class="card-head"><h2>오늘의 수업 <small class="tiny">' + esc(P.dateLabel(t)) + '</small></h2>'
      + '<button class="more" type="button" data-act="classes.new">+ 반 개설</button></div>';
    if (!classes.length) {
      h += '<div class="empty">오늘은 잡힌 수업이 없습니다.<br><span class="tiny">수업 탭에서 반과 요일을 정하면 여기에 나옵니다.</span></div>';
    } else {
      classes.forEach(c => {
        const cnt = P.classStudents(c.id).length;
        const tt = P.teacher(c.teacherId);
        h += '<div class="lesson-row" data-act="lesson.open" data-c="' + esc(c.id) + '" data-d="' + t + '" style="cursor:pointer">'
          + '<div class="time">' + esc(c.time || '--:--') + '</div>'
          + '<div class="body"><div class="n">' + esc(c.name) + '</div>'
          + '<div class="m">' + esc((tt && tt.name ? tt.name + ' 선생님 · ' : '') + (c.subject || '')) + '</div></div>'
          + '<div class="cnt">' + cnt + '명</div></div>';
      });
    }
    h += '</div>';

    /* 출결 요약 */
    const map = P.attByDate(t);
    const recent = Object.keys(map).map(k => map[k]).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 5);
    h += '<div class="card"><div class="card-head"><h2>오늘 등원 현황</h2>'
      + '<button class="more" type="button" data-act="home.attend">출석부 ›</button></div>';
    if (!recent.length) {
      h += '<div class="empty">아직 등원 기록이 없습니다.<br><span class="tiny">키패드에 학생 번호 뒤 4자리를 누르면 바로 기록됩니다.</span></div>';
    } else {
      recent.forEach(a => {
        const s = P.student(a.studentId);
        if (!s) return;
        h += '<div class="list-line" style="padding:7px 0">'
          + '<div class="ava" style="width:32px;height:32px;border-radius:10px;background:var(--brand-l);color:var(--brand);display:grid;place-items:center;font-weight:800;font-size:13px">' + esc(P.initial(s.name)) + '</div>'
          + '<div class="vl">' + esc(s.name) + '</div>'
          + '<span class="b ' + (a.status === 'O' ? 'ok' : a.status === 'L' ? 'late' : 'no') + '">' + P.attendStatusText(a.status) + ' ' + esc(P.hm(a.at || Date.now())) + '</span></div>';
      });
    }
    h += '</div>';

    /* 미납 */
    h += '<div class="card"><div class="card-head"><h2>미납 ' + unpaid.length + '건</h2>'
      + '<button class="more" type="button" data-act="billing.unpaid">모아보기 ›</button></div>';
    if (!unpaid.length) {
      h += '<div class="empty" style="padding:14px 6px">' + (st.billed ? '이번 달 미납이 없습니다 👍' : '아직 이번 달 청구서를 만들지 않았습니다.') + '</div>';
    } else {
      unpaid.slice(0, 4).forEach(b => {
        const s = P.student(b.studentId);
        h += '<div class="bill-row"><div class="body"><div class="n">' + esc(s ? s.name : '(퇴원생)') + '</div>'
          + '<div class="m">' + esc(P.monthLabel(b.month)) + ' · 납부 ' + money(b.paid || 0) + '</div></div>'
          + '<div class="am" style="color:var(--no)">' + money(P.billLeft(b)) + '<small>미납</small></div></div>';
      });
    }
    h += '</div>';

    if (students.length && !unpaid.length && st.billed) {
      h += '<div class="card" style="background:linear-gradient(160deg,#f4fdf8,#fff);border-color:#c9ecdb">'
        + '<div class="row"><div style="font-size:22px">🌿</div><div><b>' + esc(P.monthLabel(m)) + ' 수납이 모두 끝났습니다</b>'
        + '<div class="tiny" style="margin-top:2px">' + P.comma(st.paid) + '원 · ' + st.count + '건</div></div></div></div>';
    }

    return h;
  };

  P.acts['home.attend'] = () => P.go('/attend');
  P.acts['home.report'] = () => { P.go('/billing'); setTimeout(() => { const a = P.acts['billing.report']; if (a) a(); }, 120); };
  P.acts['home.sample'] = () => { if (window.PlowSeed) window.PlowSeed.fill(); };

  /* ─────────────────────── 출결: 키패드 ─────────────────────── */
  let mode = 'keypad';           // keypad | board
  let kp = '';                   // 지금 누른 번호
  let kpLast = null;             // 마지막 등원 처리 결과 { studentId, at, again }
  let boardMonth = P.thisMonth();
  let boardClass = '';

  function kpMatch() {
    const d = kp;
    if (d.length < 3) return [];
    return P.activeStudents().filter(s => {
      const ph = P.digits(s.phone) || P.digits(s.parentPhone);
      const no = P.digits(s.no);
      if (no && no === d) return true;
      if (!ph) return false;
      if (ph === d) return true;
      if (d.length >= 3 && ph.endsWith(d)) return true;
      if (d.length >= 7 && ph.indexOf(d) === 0) return true;
      return false;
    });
  }

  function kpPaint() {
    const el = P.$('#kpNum');
    if (el) {
      el.textContent = kp ? kp.replace(/(\d{3})(?=\d)/g, '$1 ') : '학생 번호 뒤 4자리';
      el.classList.toggle('empty', !kp);
    }
    const cnt = P.$('#kpCount');
    if (cnt) {
      const n = kpMatch().length;
      cnt.textContent = !kp ? '전체 ' + P.activeStudents().length + '명' : (n ? '맞는 학생 ' + n + '명' : '맞는 학생 없음');
    }
    const list = P.$('#kpMatch');
    if (list) {
      const ms = kpMatch();
      list.innerHTML = kp.length < 3 ? '' : ms.length
        ? ms.slice(0, 4).map(s => esc(s.name) + ' · ' + esc(P.phoneDash(s.phone || s.parentPhone || '') || '번호 없음')).join('<br>')
        : '등록된 번호와 맞지 않습니다. 학생 카드에서 번호를 확인해 주세요.';
    }
  }

  function doCheck(studentId, silent) {
    const s = P.student(studentId);
    if (!s) return;
    const t = P.today();
    const had = P.attOf(studentId, t);
    if (had && had.status === 'O') {
      kpLast = { studentId, at: had.at || Date.now(), again: true };
      kp = '';
      P.render();
      return;
    }
    let rec = had;
    if (rec) {
      rec.status = 'O'; rec.at = Date.now(); rec.upd = Date.now(); rec.method = 'keypad';
    } else {
      rec = { id: studentId + '_' + t, studentId, date: t, status: 'O', at: Date.now(), method: 'keypad', note: '', upd: Date.now() };
      P.state.attendance.push(rec);
    }
    P.save();
    kpLast = { studentId, at: rec.at, again: false };
    kp = '';
    P.render();
    if (!silent) P.toast(s.name + ' 등원 처리했습니다', 'ok');
  }

  function arriveText(s, at) {
    const tpl = (P.state.templates.find(x => x.key === 'arrive') || {}).body || '{이름} 학생이 {시간}에 등원했습니다.';
    return tpl
      .replace(/\{이름\}/g, s.name)
      .replace(/\{시간\}/g, P.hm(at || Date.now()))
      .replace(/\{학원\}/g, P.state.academy.name || '')
      .replace(/\{날짜\}/g, P.dateLabel(P.today()));
  }

  function keypadView() {
    let h = '';
    h += '<div class="page-head"><h2>등원 키패드</h2><div class="sub">' + esc(P.dateLabel(P.today())) + '</div></div>';

    if (kpLast) {
      const s = P.student(kpLast.studentId);
      if (s) {
        const txt = arriveText(s, kpLast.at);
        h += '<div class="done-card ' + (kpLast.again ? 'already' : 'ok') + '">'
          + '<div class="who"><div class="ava">' + esc(P.initial(s.name)) + '</div>'
          + '<div><div class="nm">' + esc(s.name) + '</div>'
          + '<div class="meta">' + esc((s.grade || '') + ' ' + (P.studentClassNames(s).join(' · ') || ''))
          + (s.parentPhone ? ' · 학부모 ' + esc(P.phoneDash(s.parentPhone)) : '') + '</div></div></div>'
          + '<div class="timebig">' + esc(P.hm(kpLast.at)) + (kpLast.again ? ' 이미 등원' : ' 등원 완료') + '</div>'
          + (kpLast.again ? '<div class="tiny">오늘 ' + esc(P.hm(kpLast.at)) + '에 이미 출석 처리되어 있습니다.</div>' : '<div class="tiny">출석으로 저장했습니다. 학부모님께 알려 주세요.</div>')
          + '<div class="msgbox">' + esc(txt) + '</div>'
          + '<div class="grid3" style="margin-top:10px">'
          + '<button class="btn sm line" type="button" data-act="attend.copy" data-s="' + esc(s.id) + '">📋 복사</button>'
          + '<button class="btn sm line" type="button" data-act="attend.sms" data-s="' + esc(s.id) + '">💬 문자</button>'
          + '<button class="btn sm primary" type="button" data-act="attend.share" data-s="' + esc(s.id) + '">📤 공유</button>'
          + '</div>'
          + '<div class="row" style="margin-top:8px">'
          + '<button class="btn xs ghost" type="button" data-act="attend.cancel" data-s="' + esc(s.id) + '">등원 기록 취소</button>'
          + '<div class="spacer"></div>'
          + '<button class="btn xs ghost" type="button" data-act="attend.reset">다음 학생 ›</button></div>'
          + '</div>';
      }
    }

    h += '<div class="kp-wrap">'
      + '<div class="kp-screen"><div class="kp-label" id="kpCount">전체 ' + P.activeStudents().length + '명</div>'
      + '<div class="kp-num' + (kp ? '' : ' empty') + '" id="kpNum">' + (kp ? kp : '학생 번호 뒤 4자리') + '</div>'
      + '<div class="kp-match" id="kpMatch"></div></div>'
      + '<div class="kp-keys">'
      + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => '<button type="button" data-act="attend.key" data-k="' + n + '">' + n + '</button>').join('')
      + '<button class="fn" type="button" data-act="attend.clear">지우기</button>'
      + '<button type="button" data-act="attend.key" data-k="0">0</button>'
      + '<button class="go" type="button" data-act="attend.ok">확인</button>'
      + '</div>'
      + '<div class="kp-hint">학부모·학생 번호 뒤 4자리를 누르면 바로 등원 처리됩니다.<br>같은 번호가 여러 명이면 이름을 보고 확인을 누르세요.</div>'
      + '</div>';

    h += '<div class="card" style="margin-top:11px"><div class="card-head"><h2>오늘 출석 ' + P.attendanceStats(P.today()).o + '명</h2>'
      + '<button class="more" type="button" data-act="attend.tab" data-tab="board">출석부 ›</button></div>'
      + boardRows(P.today().slice(0, 7), P.today()) + '</div>';

    return h;
  }

  function boardRows(month, onlyDate) {
    const list = P.activeStudents().filter(s => !boardClass || (s.classIds || []).indexOf(boardClass) >= 0);
    if (!list.length) return '<div class="empty">학생을 먼저 등록해 주세요.</div>';
    const map = onlyDate ? P.attByDate(onlyDate) : null;
    let h = '';
    list.forEach(s => {
      const a = map ? map[s.id] : null;
      h += '<div class="list-line" style="padding:7px 0">'
        + '<div style="width:30px;height:30px;border-radius:10px;background:var(--brand-l);color:var(--brand);display:grid;place-items:center;font-weight:800;font-size:12.5px">' + esc(P.initial(s.name)) + '</div>'
        + '<div class="vl">' + esc(s.name) + ' <span class="tiny">' + esc(P.studentClassNames(s).join(', ')) + '</span></div>'
        + (a ? '<span class="b ' + (a.status === 'O' ? 'ok' : a.status === 'L' ? 'late' : 'no') + '">' + P.attendStatusText(a.status) + '</span>'
          : '<button class="btn xs ghost" type="button" data-act="attend.mark" data-s="' + esc(s.id) + '">출석</button>')
        + '</div>';
    });
    return h;
  }

  function boardView() {
    const days = P.daysInMonth(boardMonth);
    const list = P.activeStudents().filter(s => !boardClass || (s.classIds || []).indexOf(boardClass) >= 0);
    const att = {};
    P.attInMonth(boardMonth).forEach(a => {
      if (!att[a.studentId]) att[a.studentId] = {};
      att[a.studentId][Number(a.date.slice(8, 10))] = a;
    });
    const todayStr = P.today();

    let h = '';
    h += '<div class="page-head"><h2>월별 출석부</h2><div class="sub">셀을 누르면 O → △ → X → 지움</div></div>';

    h += '<div class="seg" style="margin-bottom:10px">'
      + '<button type="button" class="' + (mode === 'keypad' ? 'on' : '') + '" data-act="attend.tab" data-tab="keypad">⌨️ 키패드 등원</button>'
      + '<button type="button" class="' + (mode === 'board' ? 'on' : '') + '" data-act="attend.tab" data-tab="board">🗓️ 월별 출석부</button>'
      + '</div>';

    h += '<div class="monthbar"><button type="button" data-act="attend.month" data-m="-1">‹</button>'
      + '<div class="label">' + esc(P.monthLabel(boardMonth)) + '</div>'
      + '<button type="button" data-act="attend.month" data-m="1">›</button>'
      + '<div class="spacer"></div>'
      + (boardMonth === P.thisMonth() ? '' : '<button class="today" type="button" data-act="attend.month" data-m="0">이번 달</button>')
      + '<button class="btn sm line" type="button" data-act="attend.print" data-m="' + esc(boardMonth) + '">🖨 A4</button></div>';

    h += '<div class="chips"><button class="chip ' + (boardClass ? '' : 'on') + '" type="button" data-act="attend.filter" data-c="">전체</button>';
    P.state.classes.forEach(c => {
      h += '<button class="chip ' + (boardClass === c.id ? 'on' : '') + '" type="button" data-act="attend.filter" data-c="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    });
    h += '</div>';

    if (!list.length) {
      return h + '<div class="card"><div class="empty"><span class="big">👩‍🎓</span>학생을 등록하면 출석부가 만들어집니다.</div></div>';
    }

    h += '<div class="board-scroll"><table class="board"><thead><tr><th class="name">학생</th>';
    for (let d = 1; d <= days; d++) {
      const ds = boardMonth + '-' + P.pad2(d);
      const w = P.dowNo(ds);
      h += '<th style="' + (w === 0 ? 'color:#dc3f3f' : w === 6 ? 'color:#3b4bc8' : '') + '">' + d + '</th>';
    }
    h += '<th class="sum">출석</th><th class="sum">결석</th></tr></thead><tbody>';

    list.forEach(s => {
      const row = att[s.id] || {};
      let o = 0, x = 0;
      h += '<tr><td class="name"><span data-act="student.open" data-s="' + esc(s.id) + '" style="cursor:pointer">' + esc(s.name) + '</span></td>';
      for (let d = 1; d <= days; d++) {
        const ds = boardMonth + '-' + P.pad2(d);
        const a = row[d];
        const st = a ? a.status : '';
        if (st === 'O') o++; else if (st === 'X') x++;
        const w = P.dowNo(ds);
        const cls = st === 'O' ? 'O' : st === 'L' ? 'L' : st === 'X' ? 'X' : '';
        h += '<td class="cell ' + cls + (w === 0 || w === 6 ? ' weekend' : '') + (ds === todayStr ? ' holiday' : '') + '"'
          + ' data-act="attend.cell" data-s="' + esc(s.id) + '" data-d="' + ds + '">'
          + (st === 'O' ? 'O' : st === 'L' ? '△' : st === 'X' ? 'X' : '') + '</td>';
      }
      h += '<td class="sum">' + o + '</td><td class="sum">' + x + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="legend-line"><span><b style="color:var(--ok)">O</b> 출석</span><span><b style="color:var(--late)">△</b> 지각</span><span><b style="color:var(--no)">X</b> 결석</span><span>빈칸: 미기록</span></div>';
    h += '<div class="row wrap" style="margin-top:10px">'
      + '<button class="btn sm line" type="button" data-act="attend.allPresent" data-d="' + todayStr + '">오늘 전원 출석</button>'
      + '<button class="btn sm line" type="button" data-act="attend.print" data-m="' + esc(boardMonth) + '">🖨 출석부 인쇄</button>'
      + '</div>';
    return h;
  }

  P.views.attend = function () {
    return mode === 'board' ? boardView() : keypadView();
  };

  /* 키패드 동작 */
  P.acts['attend.key'] = (el) => {
    const k = el.getAttribute('data-k');
    if (kp.length < 11) kp += k;
    kpPaint();
    const ms = kpMatch();
    if (kp.length >= 4 && ms.length === 1) {
      /* 뒤 4자리로 한 명만 맞으면 바로 등원 처리 */
      doCheck(ms[0].id);
    }
  };
  P.acts['attend.clear'] = () => { kp = ''; kpPaint(); };
  P.acts['attend.ok'] = () => {
    const ms = kpMatch();
    if (!ms.length) { P.toast('맞는 학생이 없습니다', 'err'); return; }
    if (ms.length > 1) {
      P.openModal({
        title: '학생 선택',
        body: ms.map(s => '<button class="person" type="button" data-act="attend.pick" data-s="' + esc(s.id) + '">'
          + '<div class="ava">' + esc(P.initial(s.name)) + '</div><div class="body"><div class="n">' + esc(s.name) + '</div>'
          + '<div class="m">' + esc(P.phoneDash(s.phone || s.parentPhone || '')) + ' · ' + esc(P.studentClassNames(s).join(', ')) + '</div></div></button>').join(''),
        actions: [{ label: '닫기', cls: 'ghost' }]
      });
      return;
    }
    doCheck(ms[0].id);
  };
  P.acts['attend.pick'] = (el) => { P.closeModal(); doCheck(el.getAttribute('data-s')); };
  P.acts['attend.reset'] = () => { kpLast = null; P.render(); };
  P.acts['attend.cancel'] = (el) => {
    const id = el.getAttribute('data-s');
    const t = P.today();
    const rec = P.attOf(id, t);
    if (!rec) { P.toast('오늘 기록이 없습니다', 'err'); return; }
    P.confirmBox('오늘 등원 기록을 지울까요?', '지우기', () => {
      P.state.attendance = P.state.attendance.filter(a => a !== rec);
      P.state.trash.attendance[rec.id] = Date.now();
      P.save();
      kpLast = null;
      P.render();
      P.toast('등원 기록을 지웠습니다');
    }, true);
  };
  P.acts['attend.copy'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    const txt = arriveText(s);
    copyText(txt);
  };
  P.acts['attend.sms'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    const to = P.digits(s.parentPhone || s.phone);
    if (!to) { P.toast('학부모 번호가 없습니다', 'err'); return; }
    const txt = arriveText(s);
    copyText(txt, false);
    location.href = 'sms:' + to + '?body=' + encodeURIComponent(txt);
  };
  P.acts['attend.share'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    shareText(arriveText(s));
  };

  function copyText(txt, announce) {
    const done = () => { if (announce !== false) P.toast('문구를 복사했습니다', 'ok'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
    } else fallbackCopy(txt, done);
  }
  function fallbackCopy(txt, done) {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { P.toast('복사하지 못했습니다 — 길게 눌러 복사해 주세요', 'err'); }
    ta.remove();
  }
  function shareText(txt) {
    if (navigator.share) {
      navigator.share({ text: txt }).catch(() => copyText(txt));
    } else copyText(txt);
  }

  P.acts['attend.tab'] = (el) => { mode = el.getAttribute('data-tab') === 'board' ? 'board' : 'keypad'; kp = ''; P.render(); };
  P.acts['attend.month'] = (el) => {
    const d = Number(el.getAttribute('data-m'));
    boardMonth = d === 0 ? P.thisMonth() : P.addMonth(boardMonth, d);
    P.render();
  };
  P.acts['attend.filter'] = (el) => { boardClass = el.getAttribute('data-c') || ''; P.render(); };
  P.acts['attend.cell'] = (el) => {
    const sid = el.getAttribute('data-s'), date = el.getAttribute('data-d');
    const rec = P.attOf(sid, date);
    const order = ['O', 'L', 'X', ''];
    const cur = rec ? rec.status : '';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    if (!next) {
      if (rec) {
        P.state.attendance = P.state.attendance.filter(a => a !== rec);
        P.state.trash.attendance[rec.id] = Date.now();
      }
      P.save();
      el.className = 'cell ' + (P.dowNo(date) === 0 || P.dowNo(date) === 6 ? 'weekend' : '') ;
      el.textContent = '';
      return;
    }
    if (rec) { rec.status = next; rec.upd = Date.now(); if (next !== 'X') rec.at = rec.at || Date.now(); }
    else P.state.attendance.push({ id: sid + '_' + date, studentId: sid, date, status: next, at: Date.now(), method: 'board', note: '', upd: Date.now() });
    P.save();
    el.className = 'cell ' + (next === 'O' ? 'O' : next === 'L' ? 'L' : 'X') + (P.dowNo(date) === 0 || P.dowNo(date) === 6 ? ' weekend' : '') + (date === P.today() ? ' holiday' : '');
    el.textContent = next === 'L' ? '△' : next;
  };
  P.acts['attend.mark'] = (el) => { doCheck(el.getAttribute('data-s')); };
  P.acts['attend.allPresent'] = (el) => {
    const date = el.getAttribute('data-d') || P.today();
    const list = P.activeStudents().filter(s => !boardClass || (s.classIds || []).indexOf(boardClass) >= 0);
    P.confirmBox(list.length + '명을 ' + esc(P.dateLabel(date)) + ' 출석으로 기록할까요?', '기록', () => {
      list.forEach(s => {
        let rec = P.attOf(s.id, date);
        if (rec) { if (rec.status !== 'O') { rec.status = 'O'; rec.upd = Date.now(); } }
        else P.state.attendance.push({ id: s.id + '_' + date, studentId: s.id, date, status: 'O', at: Date.now(), method: 'board', note: '', upd: Date.now() });
      });
      P.save(); P.render(); P.toast('출석으로 기록했습니다', 'ok');
    });
  };

  /* 출석부 A4 인쇄 */
  P.acts['attend.print'] = (el) => {
    const m = el.getAttribute('data-m') || boardMonth;
    const days = P.daysInMonth(m);
    const list = P.activeStudents().filter(s => !boardClass || (s.classIds || []).indexOf(boardClass) >= 0);
    const att = {};
    P.attInMonth(m).forEach(a => {
      if (!att[a.studentId]) att[a.studentId] = {};
      att[a.studentId][Number(a.date.slice(8, 10))] = a;
    });
    let rows = '';
    list.forEach(s => {
      const row = att[s.id] || {};
      let o = 0, l = 0, x = 0;
      let cells = '<td class="left">' + esc(s.name) + '</td><td class="left" style="font-size:7pt">' + esc(P.studentClassNames(s).join(', ')) + '</td>';
      for (let d = 1; d <= days; d++) {
        const a = row[d];
        const st = a ? a.status : '';
        if (st === 'O') o++; else if (st === 'L') l++; else if (st === 'X') x++;
        cells += '<td>' + (st === 'L' ? '△' : st) + '</td>';
      }
      rows += '<tr>' + cells + '<td>' + o + '</td><td>' + l + '</td><td>' + x + '</td></tr>';
    });
    let head = '<tr><th class="left" style="width:20mm">학생</th><th class="left" style="width:22mm">반</th>';
    for (let d = 1; d <= days; d++) {
      const w = P.dowNo(m + '-' + P.pad2(d));
      head += '<th style="' + (w === 0 ? 'color:#c00' : w === 6 ? 'color:#33c' : '') + '">' + d + '</th>';
    }
    head += '<th style="width:10mm">출석</th><th style="width:10mm">지각</th><th style="width:10mm">결석</th></tr>';

    const html = P.sheet(P.printHead(P.monthLabel(m) + ' 출석부', (boardClass ? P.className(boardClass) + ' · ' : '') + '재원 ' + list.length + '명', esc(P.state.academy.name || ''))
      + '<table class="p-table tight" style="table-layout:fixed">' + head + rows + '</table>'
      + '<div class="p-legend">O 출석 · △ 지각 · X 결석 · 빈칸 미기록</div>'
      + '<div class="p-note">※ 출결 확인 후 원장 확인을 받아 보관하세요.</div>'
      + P.signBoxes('확인')
      + P.printFoot(P.dateLabel(P.today()) + ' 인쇄'));
    P.printDoc(html);
  };
})();
