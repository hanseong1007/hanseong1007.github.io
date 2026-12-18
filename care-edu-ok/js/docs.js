/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 법정·관리 서식 (A4 인쇄 · 미리보기 · 엑셀 .xlsx · CSV)
     ① 출석부(교시별·월간)  ② 교육수료자 명부  ③ 교육수료증명서
     ④ 대면 보수교육 이수증 & 발급대장   + QR 카드
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  window.EduDocs = {};
  const E = window.Edu;
  const { esc, num, fmtH } = E;

  function opt(k, d) { return E.getUi('doc.' + k, d); }
  function setOpt(k, v) { E.setUi('doc.' + k, v); }

  function sortedLessons(cid, date) { return E.lessonsOf(cid, date).slice().sort((a, b) => a.no - b.no); }
  function students(cid) { return E.studentsOfClass(cid); }
  function certOf(sid, kind) { return E.state.certs.find(c => c.studentId === sid && c.kind === kind) || null; }
  function certKindFor(sid) { const c = E.completion(sid); return c && c.isRet ? '보수교육이수증' : '수료증명서'; }
  function pad4(n) { return String(n).padStart(4, '0'); }
  function nextCertNo(kind, issuedAt) {
    const yr = String(issuedAt || E.today()).slice(0, 4);
    let max = 0;
    E.state.certs.forEach(c => {
      if (c.kind !== kind) return;
      const m = /^제(\d{4})-(\d+)/.exec(String(c.no || ''));
      if (m && m[1] === yr) max = Math.max(max, Number(m[2]));
    });
    return '제' + yr + '-' + pad4(max + 1) + '호';
  }
  function qrImg(text, cssPx) {
    const cv = document.createElement('canvas');
    try { window.EduQR.drawCanvas(cv, text, { size: cssPx || 180, css: cssPx || 180, quiet: 3 }); }
    catch (e) { return ''; }
    return cv.toDataURL('image/png');
  }
  function orgRight() {
    const o = E.state.org;
    return esc(o.name || '요양보호사 교육원') + (o.chief ? '<br>원장 ' + esc(o.chief) : '') + (o.phone ? '<br>' + esc(o.phone) : '');
  }
  function signRow(a, b) {
    return '<div style="display:flex; justify-content:space-between; margin-top:6mm; font-size:10.5px">'
      + '<span>' + esc(a || '담당 강사') + ': (서명)</span><span>' + esc(b || '확인자(원장)') + ': (서명)</span></div>';
  }

  /* ───────── ① 출석부 (교시별 · 일일) ───────── */
  function dailyHtml(classId, date) {
    const cls = E.classOf(classId); if (!cls) return '';
    const list = students(classId); const lessons = sortedLessons(classId, date);
    const isRet = E.classType(cls) === '보수';
    let inner = E.printHead('출석부 (교시별)', E.dateLong(date) + ' · ' + cls.name + ' · ' + E.typeLabel(isRet ? '보수' : '양성'), orgRight());
    inner += '<table class="p-tbl"><thead><tr><th style="width:7mm">번호</th><th style="width:17mm">성명</th>';
    lessons.forEach(l => { inner += '<th>' + l.no + '교시<br><span style="font-weight:400;font-size:8.5px">' + esc(isRet ? (l.area || l.subject) : (l.subject || l.kind)) + '</span></th>'; });
    inner += '<th>입실</th><th>퇴실</th><th>외출</th><th style="white-space:nowrap">인정<br>시간</th></tr></thead><tbody>';
    if (!list.length) inner += '<tr><td colspan="' + (lessons.length + 7) + '" style="padding:8mm;color:#666">등록된 교육생이 없습니다.</td></tr>';
    list.forEach(st => {
      const a = E.attOf(classId, date, st.id) || {};
      const marks = a.marks || {};
      const outs = (a.outs || []).map(o => (o.start || '') + (o.end ? '~' + o.end : '')).filter(Boolean).join(', ');
      const ds = E.daySummary(classId, date, st.id);
      inner += '<tr><td>' + esc(st.no || '') + '</td><td class="l"><b>' + esc(st.name) + '</b></td>';
      lessons.forEach(l => {
        const m = marks[l.no] || '';
        inner += '<td style="font-size:13px;font-weight:800">' + (E.MARKS[m] || '') + '</td>';
      });
      inner += '<td>' + esc(a.inAt || '') + '</td><td>' + esc(a.outAt || '') + '</td><td class="s">' + esc(outs) + '</td><td><b>' + (ds.count ? fmtH(ds.hours) : '') + '</b></td></tr>';
    });
    inner += '</tbody></table>';
    inner += '<div class="p-note">○ 출석 &nbsp; △ 지각 &nbsp; ◐ 외출 &nbsp; ⊗ 조퇴 &nbsp; × 결석 &nbsp;&nbsp;|&nbsp;&nbsp; 인정 시간: ' + weightNote() + '</div>';
    inner += signRow('담당 강사', '확인자(원장)');
    inner += E.printFoot('1/1');
    return E.sheet(inner);

    function weightNote() {
      const w = E.weights();
      return E.STATUSES.map(m => m + ' ' + fmtH(w[m] == null ? 0 : w[m]) + 'h').join(' · ') + ' (교시당 1시간 기준)';
    }
  }
  function dailyAoa(classId, date) {
    const cls = E.classOf(classId) || {}; const list = students(classId); const lessons = sortedLessons(classId, date);
    const aoa = [['출석부 (교시별)'], [cls.name || ''], [E.dateLong(date)], []];
    const head = ['번호', '성명']; lessons.forEach(l => head.push(l.no + '교시 ' + (l.subject || l.kind || '')));
    head.push('입실', '퇴실', '외출', '인정시간', '비고');
    aoa.push(head);
    list.forEach(st => {
      const a = E.attOf(classId, date, st.id) || {}; const marks = a.marks || {};
      const outs = (a.outs || []).map(o => (o.start || '') + (o.end ? '~' + o.end : '')).filter(Boolean).join(', ');
      const ds = E.daySummary(classId, date, st.id);
      const row = [st.no || '', st.name]; lessons.forEach(l => row.push(marks[l.no] || ''));
      row.push(a.inAt || '', a.outAt || '', outs, ds.count ? ds.hours : '', a.note || '');
      aoa.push(row);
    });
    return aoa;
  }

  /* ───────── ① 출석부 (월간) ───────── */
  function monthlyHtml(classId, month) {
    const cls = E.classOf(classId); if (!cls) return '';
    const list = students(classId); const days = E.daysInMonth(month);
    const isRet = E.classType(cls) === '보수';
    let inner = E.printHead('월간 출석부', E.monthLabel(month) + ' · ' + cls.name + ' · ' + E.typeLabel(isRet ? '보수' : '양성'), orgRight());
    inner += '<table class="p-tbl small"><thead><tr><th style="width:7mm">번호</th><th style="width:16mm">성명</th>';
    for (let d = 1; d <= days; d++) inner += '<th>' + d + '</th>';
    inner += '<th>출석<br>일수</th><th style="white-space:nowrap">인정<br>시간</th></tr></thead><tbody>';
    if (!list.length) inner += '<tr><td colspan="' + (days + 4) + '" style="padding:8mm;color:#666">등록된 교육생이 없습니다.</td></tr>';
    list.forEach(st => {
      let attDays = 0, hours = 0;
      let row = '<tr><td>' + esc(st.no || '') + '</td><td class="l"><b>' + esc(st.name) + '</b></td>';
      for (let d = 1; d <= days; d++) {
        const ds = String(d).padStart(2, '0'); const date = month + '-' + ds;
        const sm = E.daySummary(classId, date, st.id);
        if (sm.count) { attDays++; hours += sm.hours; }
        row += '<td style="font-size:9.5px;font-weight:800">' + (E.MARKS[sm.mark] || '') + '</td>';
      }
      row += '<td><b>' + attDays + '</b></td><td><b>' + fmtH(hours) + '</b></td></tr>';
      inner += row;
    });
    inner += '</tbody></table>';
    inner += '<div class="p-note">○ 출석 &nbsp; △ 지각 &nbsp; ◐ 외출 &nbsp; ⊗ 조퇴 &nbsp; × 결석 &nbsp;&nbsp;|&nbsp;&nbsp; 칸의 기호는 그날 교시 기록 중 가장 무거운 상태(결석 &gt; 조퇴 &gt; 외출 &gt; 지각 &gt; 출석)를 나타냅니다.</div>';
    inner += signRow('담당 강사', '확인자(원장)');
    inner += E.printFoot('1/1');
    return E.sheet(inner, 'landscape');
  }
  function monthlyAoa(classId, month) {
    const cls = E.classOf(classId) || {}; const list = students(classId); const days = E.daysInMonth(month);
    const aoa = [['월간 출석부'], [cls.name || ''], [E.monthLabel(month)], []];
    const head = ['번호', '성명']; for (let d = 1; d <= days; d++) head.push(String(d));
    head.push('출석일수', '인정시간');
    aoa.push(head);
    list.forEach(st => {
      const row = [st.no || '', st.name]; let days2 = 0, hours = 0;
      for (let d = 1; d <= days; d++) {
        const date = month + '-' + String(d).padStart(2, '0');
        const sm = E.daySummary(classId, date, st.id);
        if (sm.count) { days2++; hours += sm.hours; }
        row.push(sm.count ? sm.mark : '');
      }
      row.push(days2, hours); aoa.push(row);
    });
    return aoa;
  }

  /* ───────── ② 교육수료자 명부 ───────── */
  function rosterHtml(classId) {
    const cls = E.classOf(classId); if (!cls) return '';
    const list = students(classId); const isRet = E.classType(cls) === '보수';
    let inner = E.printHead('교육수료자 명부', cls.name + ' · ' + cls.courseType + (cls.license ? ' (' + cls.license + ')' : '') + ' · ' + (cls.startDate || '') + ' ~ ' + (cls.endDate || ''), orgRight());
    inner += '<table class="p-tbl"><thead><tr><th>연번</th><th>성명</th><th>생년월일</th><th>연락처</th><th>' + (isRet ? '교육일' : '등록일') + '</th>';
    if (isRet) inner += '<th>대면<br>시간</th><th>영역 충족<br>(4개 영역)</th>';
    else inner += '<th>이론</th><th>실기</th><th>실습</th><th>합계</th>';
    inner += '<th>수료 여부</th><th>수료일</th><th>증명서 번호</th></tr></thead><tbody>';
    if (!list.length) inner += '<tr><td colspan="11" style="padding:8mm;color:#666">등록된 교육생이 없습니다.</td></tr>';
    let done = 0;
    list.forEach((st, i) => {
      const c = E.completion(st.id);
      const cert = certOf(st.id, isRet ? '보수교육이수증' : '수료증명서');
      if (c.pass) done++;
      inner += '<tr><td>' + (i + 1) + '</td><td class="l"><b>' + esc(st.name) + '</b></td><td>' + esc(st.birth || '') + '</td><td>' + esc(E.phoneDash(st.phone) || '') + '</td><td>' + esc(isRet ? (cls.startDate || '') : (st.regDate || '')) + '</td>';
      if (isRet) inner += '<td>' + fmtH(c.hours.retrain) + ' / ' + fmtH(c.rule.field) + '</td><td>' + (c.areaOk ? '충족' : '미흡') + '</td>';
      else inner += '<td>' + fmtH(c.hours.theory) + ' / ' + fmtH(c.rule.theory) + '</td><td>' + fmtH(c.hours.practice) + ' / ' + fmtH(c.rule.practice) + '</td><td>' + fmtH(c.hours.field) + ' / ' + fmtH(c.rule.field) + '</td><td><b>' + fmtH(c.totalGot) + '</b></td>';
      inner += '<td><b>' + (c.pass ? '수료' : '미수료') + '</b>' + (c.pass ? '' : '<br><span class="s">부족 ' + fmtH(c.remaining) + 'h</span>') + '</td>'
        + '<td>' + esc(cert ? cert.issuedAt : (c.pass ? '—' : '')) + '</td><td class="s">' + esc(cert ? cert.no : '') + '</td></tr>';
    });
    inner += '</tbody></table>';
    inner += '<div class="p-note">총 ' + list.length + '명 (수료 기준 충족 ' + done + '명) · 수료 기준: '
      + (isRet ? '대면 ' + num(E.state.settings.rules.retrain.field) + '시간 이상 및 4개 필수영역 각 ' + num(E.state.settings.rules.retrain.areaMin || 2) + '시간 이상'
        : '이론·실기·실습 각 기준시간의 ' + num(E.state.settings.rules.general.minRatio) + '% 이상 출석') + '</div>';
    inner += signRow('담당자', '확인자(원장)');
    inner += E.printFoot('1/1');
    return E.sheet(inner);
  }
  function rosterAoa(classId) {
    const cls = E.classOf(classId) || {}; const list = students(classId); const isRet = E.classType(cls) === '보수';
    const aoa = [['교육수료자 명부'], [cls.name || ''], [(cls.startDate || '') + ' ~ ' + (cls.endDate || '')], []];
    const head = ['연번', '성명', '생년월일', '연락처', isRet ? '교육일' : '등록일'];
    if (isRet) head.push('대면시간', '기준시간', '영역충족', '수료여부', '수료일', '증명서번호');
    else head.push('이론(이수)', '이론(기준)', '실기(이수)', '실기(기준)', '실습(이수)', '실습(기준)', '합계', '달성률%', '부족시간', '수료여부', '수료일', '증명서번호');
    aoa.push(head);
    list.forEach((st, i) => {
      const c = E.completion(st.id); const cert = certOf(st.id, isRet ? '보수교육이수증' : '수료증명서');
      const row = [i + 1, st.name, st.birth || '', E.phoneDash(st.phone) || '', isRet ? (cls.startDate || '') : (st.regDate || '')];
      if (isRet) row.push(c.hours.retrain, num(c.rule.field), c.areaOk ? '충족' : '미흡', c.pass ? '수료' : '미수료', cert ? cert.issuedAt : '', cert ? cert.no : '');
      else row.push(c.hours.theory, num(c.rule.theory), c.hours.practice, num(c.rule.practice), c.hours.field, num(c.rule.field), c.totalGot, c.ratio, c.remaining, c.pass ? '수료' : '미수료', cert ? cert.issuedAt : '', cert ? cert.no : '');
      aoa.push(row);
    });
    return aoa;
  }

  /* ───────── ③ 교육수료증명서 · ④ 대면 보수교육 이수증 ───────── */
  function certHoursOf(sid, isRet) {
    const c = E.completion(sid); const cert = certOf(sid, isRet ? '보수교육이수증' : '수료증명서');
    return { c, cert };
  }
  function certHtml(sid) {
    const st = E.studentOf(sid); if (!st) return '';
    const c = E.completion(sid); const cls = E.classOf(st.classId) || {};
    const isRet = c.isRet;
    const cert = certOf(sid, isRet ? '보수교육이수증' : '수료증명서');
    const no = cert ? cert.no : nextCertNo(isRet ? '보수교육이수증' : '수료증명서', E.today()) + ' (미발급)';
    const issued = cert ? cert.issuedAt : E.today();
    const d = new Date(issued + 'T00:00:00');
    const dateStr = isNaN(d) ? issued : d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    const chief = E.state.org.chief || '원장';
    const org = E.state.org.name || '요양보호사교육원';

    if (!isRet) {
      let inner = '<div class="p-cert">'
        + '<div class="cno"><span>' + esc(no) + '</span><span>발급일: ' + esc(E.dotDate(issued)) + '</span></div>'
        + '<div class="ctitle">교육수료증명서</div>'
        + '<div class="csub">요양보호사 양성교육</div>'
        + '<div class="cbody">'
        + '<table class="p-tbl">'
        + '<tr><th style="width:28mm">성 명</th><td>' + esc(st.name) + '</td><th style="width:28mm">생년월일</th><td>' + esc(st.birth || '') + '</td></tr>'
        + '<tr><th>교육과정</th><td colspan="3">' + esc(cls.name || '') + ' (' + esc(st.courseType || '일반') + (st.license ? ' · ' + esc(st.license) : '') + ')</td></tr>'
        + '<tr><th>교육기간</th><td colspan="3">' + esc((cls.startDate || '') + ' ~ ' + (cls.endDate || '')) + ' (총 ' + fmtH(c.totalNeed) + '시간)</td></tr>'
        + '</table>'
        + '<div class="p-h">이수 내역</div>'
        + '<table class="p-tbl"><thead><tr><th>구분</th><th>기준 시간</th><th>이수 시간</th><th>이수율</th><th>판정</th></tr></thead><tbody>';
      c.parts.forEach(p => {
        inner += '<tr><td><b>' + p.label + '</b></td><td>' + fmtH(p.need) + '시간</td><td><b>' + fmtH(p.got) + '시간</b></td><td>' + p.pct + '%</td><td>' + (p.ok ? '충족' : '미달') + '</td></tr>';
      });
      inner += '<tr class="total"><td>총 계</td><td>' + fmtH(c.totalNeed) + '시간</td><td>' + fmtH(c.totalGot) + '시간</td><td>' + Math.round(c.totalGot / Math.max(1, c.totalNeed) * 1000) / 10 + '%</td><td>' + (c.pass ? '수료' : '미달') + '</td></tr>'
        + '</tbody></table>'
        + '</div>'
        + '<div class="ctext">위 사람은 「노인복지법 시행규칙」 제29조의2 및 같은 규칙 별표 10의2에 따른<br>요양보호사 양성교육 과정을 위와 같이 이수하였기에 이 증명서를 발급합니다.</div>'
        + '<div class="csig"><div class="d">' + esc(dateStr) + '</div>'
        + '<div class="nm">' + esc(org) + ' 원장 ' + esc(chief) + ' <span class="stamp">직인</span></div></div>'
        + '</div>';
      return E.sheet(inner);
    }

    /* 대면 보수교육 이수증 */
    const areas = c.areas || [];
    let subjByArea = {};
    E.state.sessions.filter(x => x.classId === st.classId).forEach(x => (x.lessons || []).forEach(l => {
      if (!l.area) return;
      if (!subjByArea[l.area]) subjByArea[l.area] = [];
      if (l.subject && subjByArea[l.area].indexOf(l.subject) < 0) subjByArea[l.area].push(l.subject);
    }));
    let inner = '<div class="p-cert">'
      + '<div class="cno"><span>' + esc(no) + '</span><span>발급일: ' + esc(E.dotDate(issued)) + '</span></div>'
      + '<div class="ctitle">대면 보수교육 이수증</div>'
      + '<div class="csub">노인장기요양보험법 시행령 제11조의2 · 요양보호사 보수교육</div>'
      + '<div class="cbody">'
      + '<table class="p-tbl">'
      + '<tr><th style="width:28mm">성 명</th><td>' + esc(st.name) + '</td><th style="width:28mm">생년월일</th><td>' + esc(st.birth || '') + '</td></tr>'
      + '<tr><th>교육과정</th><td colspan="3">' + esc(cls.name || '') + '</td></tr>'
      + '<tr><th>교육일자</th><td>' + esc(cls.startDate || '') + '</td><th>교육장소</th><td>' + esc(cls.room || org) + '</td></tr>'
      + '</table>'
      + '<div class="p-h">대면교육 이수 내역</div>'
      + '<table class="p-tbl"><thead><tr><th style="width:44mm">필수영역</th><th>강의명</th><th style="width:20mm">이수시간</th><th style="width:16mm">판정</th></tr></thead><tbody>';
    (areas.length ? areas : E.AREA_NAMES.map(a => ({ name: a, got: 0, need: num(E.state.settings.rules.retrain.areaMin || 2), ok: false }))).forEach(a => {
      const subs = subjByArea[a.name] || [];
      inner += '<tr><td class="l"><b>' + esc(a.name) + '</b></td><td class="l s">' + esc(subs.join(', ') || a.name) + '</td><td><b>' + fmtH(a.got) + '시간</b> (기준 ' + fmtH(a.need) + 'h)</td><td>' + (a.ok ? '충족' : '미흡') + '</td></tr>';
    });
    inner += '<tr class="total"><td colspan="2">총 대면 이수시간</td><td>' + fmtH(c.hours.retrain) + '시간</td><td>' + (c.pass ? '이수' : '미이수') + '</td></tr>'
      + '</tbody></table></div>'
      + '<div class="ctext">위 사람은 「노인장기요양보험법 시행령」 제11조의2 및 보건복지부 「요양보호사 보수교육 운영지침」에 따른<br>요양보호사 대면 보수교육(' + fmtH(num(E.state.settings.rules.retrain.field)) + '시간)을 이수하였기에 이 이수증을 발급합니다.</div>'
      + '<div class="csig"><div class="d">' + esc(dateStr) + '</div>'
      + '<div class="nm">' + esc(org) + ' 원장 ' + esc(chief) + ' <span class="stamp">직인</span></div></div>'
      + '</div>';
    return E.sheet(inner);
  }

  /* ───────── ④ 발급대장 ───────── */
  function ledgerHtml(kind) {
    const list = E.state.certs.filter(c => !kind || c.kind === kind).slice().sort((a, b) => String(a.issuedAt || '').localeCompare(String(b.issuedAt || '')) || String(a.no || '').localeCompare(String(b.no || '')));
    const title = kind === '보수교육이수증' ? '대면 보수교육 이수증 발급대장' : (kind === '수료증명서' ? '교육수료증명서 발급대장' : '수료증명서 · 이수증 발급대장');
    let inner = E.printHead(title, '교육원 출결OK · ' + E.dateLong(E.today()), orgRight());
    inner += '<table class="p-tbl"><thead><tr><th>연번</th><th>발급번호</th><th>발급일</th><th>구분</th><th>성명</th><th>과정명</th><th>이수시간</th><th>발급자</th><th>수령 확인</th></tr></thead><tbody>';
    if (!list.length) inner += '<tr><td colspan="9" style="padding:8mm;color:#666">발급 내역이 없습니다.</td></tr>';
    list.forEach((c, i) => {
      inner += '<tr><td>' + (i + 1) + '</td><td>' + esc(c.no) + '</td><td>' + esc(c.issuedAt || '') + '</td><td>' + esc(c.kind) + '</td><td class="l"><b>' + esc(c.studentName || '') + '</b></td><td class="l s">' + esc(c.className || '') + '</td>'
        + '<td>' + (c.kind === '보수교육이수증' ? '대면 ' + fmtH(c.hours.total) + 'h' : '이론 ' + fmtH(c.hours.theory) + ' · 실기 ' + fmtH(c.hours.practice) + ' · 실습 ' + fmtH(c.hours.field)) + '</td>'
        + '<td>' + esc(c.issuer || '원장') + '</td><td></td></tr>';
    });
    inner += '</tbody></table>';
    inner += '<div class="p-note">총 ' + list.length + '건 · 위와 같이 발급하였음을 확인합니다.</div>';
    inner += signRow('담당자', '확인자(원장)');
    inner += E.printFoot('1/1');
    return E.sheet(inner);
  }
  function ledgerAoa(kind) {
    const list = E.state.certs.filter(c => !kind || c.kind === kind).slice().sort((a, b) => String(a.issuedAt || '').localeCompare(String(b.issuedAt || '')));
    const aoa = [['발급대장'], [], ['연번', '발급번호', '발급일', '구분', '성명', '과정명', '이론', '실기', '실습', '대면', '합계', '발급자']];
    list.forEach((c, i) => aoa.push([i + 1, c.no, c.issuedAt, c.kind, c.studentName, c.className, c.hours.theory || 0, c.hours.practice || 0, c.hours.field || 0, c.kind === '보수교육이수증' ? c.hours.total : 0, c.hours.total || 0, c.issuer || '']));
    return aoa;
  }

  /* ───────── QR 카드 ───────── */
  function qrCardInner(st, cls) {
    const data = E.qrPayload(st); const img = qrImg(data, 170);
    return '<div class="qr-card">' + (img ? '<img src="' + img + '" alt="QR">' : '') + '<div class="qn">' + esc(st.name) + '</div><div class="qm">' + esc(st.no || '') + ' · ' + esc((cls && cls.name) || '') + '</div></div>';
  }
  function qrCardHtml(sid) {
    const st = E.studentOf(sid); if (!st) return '';
    const cls = E.classOf(st.classId);
    let inner = E.printHead('교육생 QR 카드', '현장 체크 화면에서 QR을 스캔하면 입실·외출·복귀·퇴실을 바로 기록합니다', orgRight());
    inner += '<div style="margin-top:6mm; text-align:center">' + qrCardInner(st, cls) + '</div>';
    inner += '<div class="p-note" style="text-align:center">번호 ' + esc(st.no) + ' · PIN은 교육생에게 따로 알려 주세요 · 카드는 교육생 본인에게만 나누어 주세요.</div>';
    inner += E.printFoot('1/1');
    return E.sheet(inner);
  }
  function qrCardsHtml(classId) {
    const cls = E.classOf(classId); if (!cls) return '';
    const list = students(classId);
    let inner = E.printHead('교육생 QR 카드 — ' + cls.name, '반 코드 ' + (cls.code || '') + ' · ' + list.length + '명 · 잘라서 교육생에게 나누어 주세요', orgRight());
    inner += '<div style="margin-top:5mm">';
    if (!list.length) inner += '<div class="p-note">등록된 교육생이 없습니다.</div>';
    list.forEach(st => { inner += qrCardInner(st, cls); });
    inner += '</div>';
    inner += E.printFoot('1/1');
    return E.sheet(inner);
  }

  /* ───────── 발급 ───────── */
  function issueCert(sid, kind) {
    const existing = certOf(sid, kind);
    if (existing) return existing;
    const c = E.completion(sid); const s = c.student; const cls = E.classOf(s.classId) || {};
    const issuedAt = E.today();
    const cert = {
      id: E.uid('cert'), kind: kind, no: nextCertNo(kind, issuedAt), studentId: sid, classId: s.classId,
      studentName: s.name, className: cls.name || '', period: (cls.startDate || '') + (cls.endDate ? ' ~ ' + cls.endDate : ''),
      hours: { theory: c.isRet ? 0 : c.hours.theory, practice: c.isRet ? 0 : c.hours.practice, field: c.isRet ? c.hours.retrain : c.hours.field, total: c.totalGot, need: c.totalNeed },
      issuedAt: issuedAt, issuer: E.state.org.chief || '원장', upd: Date.now()
    };
    E.state.certs.push(cert);
    s.status = '수료'; s.upd = Date.now();
    E.save();
    return cert;
  }
  window.EduDocs.issueCert = issueCert;
  window.EduDocs.nextCertNo = nextCertNo;

  /* ───────── 화면 ───────── */
  E.views['/docs'] = function () {
    const classes = E.state.classes;
    const clsId = opt('aClass', '') || (classes[0] && classes[0].id) || '';
    const cls = E.classOf(clsId);
    const mode = opt('aMode', 'daily');
    const date = opt('aDate', '') || E.today();
    const month = opt('aMonth', '') || E.thisMonth();
    const rClass = opt('rClass', '') || clsId;
    const stuList = E.state.students.slice().sort((a, b) => String(a.classId).localeCompare(String(b.classId)) || String(a.no).localeCompare(String(b.no)));
    const cStu = opt('cStu', '') || ((cls && students(cls.id)[0]) || {}).id || (stuList[0] || {}).id || '';
    const retClasses = classes.filter(c => c.courseType === '보수교육');
    const bClass = opt('bClass', '') || (retClasses[0] ? retClasses[0].id : '');
    const bStus = students(bClass);
    const bStu = opt('bStu', '') || (bStus[0] || {}).id || '';
    const ledgerKind = opt('ledgerKind', '');

    let h = '<div class="page-head"><h2>서식 · 인쇄 · 엑셀</h2><div class="sub">A4 인쇄 · 미리보기 · .xlsx / .csv</div></div>';
    if (!classes.length) {
      h += '<div class="card"><div class="empty"><span class="big">📄</span>반과 교육생을 먼저 등록하면 출석부·수료자 명부·증명서를 만들 수 있습니다.</div>'
        + '<div class="btn-row"><button class="btn primary" type="button" data-act="go" data-to="/attend">반 만들기</button>'
        + '<button class="btn line" type="button" data-act="seed.fill">예시 자료 넣기</button></div></div>';
      return h;
    }

    h += '<div class="docgrid">';

    /* ① 출석부 */
    h += '<div class="doc-card">'
      + '<div class="dc-h"><div class="ico">📋</div><div><h3>① 출석부 (교시별 · 월간)</h3>'
      + '<p>하루 교시별 출석부와 한 달 출석 현황(○ △ ◐ ⊗ ×)을 법정 서식으로 인쇄합니다.</p></div></div>'
      + '<div class="dc-opt">'
      + '<select data-chg="doc.aClass" aria-label="출석부 반">' + classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === clsId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>'
      + '<select data-chg="doc.aMode" aria-label="출석부 구분"><option value="daily"' + (mode === 'daily' ? ' selected' : '') + '>교시별 (하루)</option><option value="monthly"' + (mode === 'monthly' ? ' selected' : '') + '>월간 출석부</option></select>'
      + (mode === 'daily'
        ? '<input type="date" data-chg="doc.aDate" value="' + esc(date) + '" aria-label="출석부 날짜">'
        : '<input type="month" data-chg="doc.aMonth" value="' + esc(month) + '" aria-label="출석부 월">')
      + '</div>'
      + '<div class="dc-act">'
      + '<button class="btn sm line" type="button" data-act="doc.preview" data-k="att">미리보기</button>'
      + '<button class="btn sm primary" type="button" data-act="doc.print" data-k="att">🖨 A4 인쇄</button>'
      + '<button class="btn sm line" type="button" data-act="doc.xlsx" data-k="att">엑셀</button>'
      + '<button class="btn sm line" type="button" data-act="doc.csv" data-k="att">CSV</button>'
      + '</div></div>';

    /* ② 수료자 명부 */
    h += '<div class="doc-card">'
      + '<div class="dc-h"><div class="ico">🎓</div><div><h3>② 교육수료자 명부</h3>'
      + '<p>반별 교육생의 이론·실기·실습 이수시간, 수료 여부, 수료일, 증명서 번호를 한 표로 정리합니다.</p></div></div>'
      + '<div class="dc-opt"><select data-chg="doc.rClass" aria-label="수료자 명부 반">' + classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === rClass ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>'
      + '<div class="dc-act">'
      + '<button class="btn sm line" type="button" data-act="doc.preview" data-k="roster">미리보기</button>'
      + '<button class="btn sm primary" type="button" data-act="doc.print" data-k="roster">🖨 A4 인쇄</button>'
      + '<button class="btn sm line" type="button" data-act="doc.xlsx" data-k="roster">엑셀</button>'
      + '<button class="btn sm line" type="button" data-act="doc.csv" data-k="roster">CSV</button>'
      + '</div></div>';

    /* ③ 교육수료증명서 */
    h += '<div class="doc-card">'
      + '<div class="dc-h"><div class="ico">📜</div><div><h3>③ 교육수료증명서</h3>'
      + '<p>이론·실기·실습 이수 내역을 담은 양성교육 수료증명서를 발급·인쇄하고 발급대장에 남깁니다.</p></div></div>'
      + '<div class="dc-opt"><select data-chg="doc.cStu" aria-label="수료증명서 교육생">'
      + (stuList.length ? stuList.map(s => '<option value="' + esc(s.id) + '"' + (s.id === cStu ? ' selected' : '') + '>' + esc((E.classOf(s.classId) || {}).name || '') + ' · ' + esc(s.name) + ' (' + esc(s.courseType || '') + ')</option>').join('') : '<option value="">교육생 없음</option>')
      + '</select></div>'
      + '<div class="dc-act">'
      + '<button class="btn sm line" type="button" data-act="doc.preview" data-k="cert">미리보기</button>'
      + '<button class="btn sm primary" type="button" data-act="doc.print" data-k="cert">🖨 A4 인쇄</button>'
      + '<button class="btn sm line" type="button" data-act="doc.issue" data-k="cert">발급대장 등록</button>'
      + '</div></div>';

    /* ④ 대면 보수교육 이수증 & 발급대장 */
    h += '<div class="doc-card">'
      + '<div class="dc-h"><div class="ico">🧑‍🏫</div><div><h3>④ 대면 보수교육 이수증 &amp; 발급대장</h3>'
      + '<p>대면 8시간·4개 필수영역 이수 내역을 담은 이수증과 발급대장을 인쇄합니다.</p></div></div>'
      + '<div class="dc-opt">'
      + '<select data-chg="doc.bClass" aria-label="보수교육 과정">' + (retClasses.length ? retClasses.map(c => '<option value="' + esc(c.id) + '"' + (c.id === bClass ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') : '<option value="">보수교육 과정 없음</option>') + '</select>'
      + '<select data-chg="doc.bStu" aria-label="보수교육 교육생">' + (bStus.length ? bStus.map(s => '<option value="' + esc(s.id) + '"' + (s.id === bStu ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.no) + ')</option>').join('') : '<option value="">교육생 없음</option>') + '</select>'
      + '</div>'
      + '<div class="dc-act">'
      + '<button class="btn sm line" type="button" data-act="doc.preview" data-k="retrain">이수증 미리보기</button>'
      + '<button class="btn sm primary" type="button" data-act="doc.print" data-k="retrain">🖨 A4 인쇄</button>'
      + '<button class="btn sm line" type="button" data-act="doc.issue" data-k="retrain">발급대장 등록</button>'
      + '</div>'
      + '<div class="dc-act" style="border-top:1px dashed var(--line); padding-top:8px">'
      + '<select data-chg="doc.ledgerKind" aria-label="발급대장 구분" style="flex:1 1 120px; min-width:0; height:36px; border:1px solid var(--line); border-radius:10px; padding:0 8px; font-size:12.5px; font-weight:700; background:#fff">'
      + '<option value=""' + (ledgerKind === '' ? ' selected' : '') + '>전체 발급대장</option>'
      + '<option value="수료증명서"' + (ledgerKind === '수료증명서' ? ' selected' : '') + '>교육수료증명서</option>'
      + '<option value="보수교육이수증"' + (ledgerKind === '보수교육이수증' ? ' selected' : '') + '>대면 보수교육 이수증</option></select>'
      + '<button class="btn sm line" type="button" data-act="doc.preview" data-k="ledger">대장 미리보기</button>'
      + '<button class="btn sm primary" type="button" data-act="doc.print" data-k="ledger">🖨 대장 인쇄</button>'
      + '<button class="btn sm line" type="button" data-act="doc.xlsx" data-k="ledger">엑셀</button>'
      + '</div></div>';

    h += '</div>';

    /* 한 파일로 전체 내보내기 */
    h += '<div class="card flat" style="margin-top:11px"><div class="card-head" style="margin-bottom:6px"><h3>📦 전체 서식 한 파일로 내보내기</h3></div>'
      + '<p class="tiny" style="line-height:1.6; margin-bottom:8px">선택한 반의 오늘 교시별 출석부 · 월간 출석부 · 수료자 명부 · 발급대장 · QR 카드 번호를 시트별로 묶어 엑셀 파일 하나로 내보냅니다.</p>'
      + '<div class="btn-row"><button class="btn sm primary" type="button" data-act="doc.allxlsx">📦 전체 엑셀(.xlsx)</button>'
      + '<button class="btn sm line" type="button" data-act="doc.qrcards">🪪 QR 카드 인쇄(반 전체)</button></div></div>';

    /* 발급대장 목록 */
    const certs = E.state.certs.slice().sort((a, b) => String(b.issuedAt || '').localeCompare(String(a.issuedAt || '')) || String(b.no || '').localeCompare(String(a.no || '')));
    h += '<div class="card" style="margin-top:11px"><div class="card-head"><h2>📚 발급대장</h2><span class="more">' + certs.length + '건</span></div>';
    if (!certs.length) h += '<div class="empty" style="padding:12px 4px">아직 발급한 증명서·이수증이 없습니다.</div>';
    certs.forEach(c => {
      h += '<div class="cert-row"><div style="min-width:0; flex:1"><div class="nm"><span class="no">' + esc(c.no) + '</span> ' + esc(c.studentName) + ' <span class="badge ' + (c.kind === '보수교육이수증' ? 'purple' : 'sky') + '">' + esc(c.kind) + '</span></div>'
        + '<div class="mt">' + esc(c.issuedAt || '') + ' · ' + esc(c.className || '') + ' · ' + (c.kind === '보수교육이수증' ? '대면 ' + fmtH(c.hours.total) + 'h' : '이론 ' + fmtH(c.hours.theory) + ' · 실기 ' + fmtH(c.hours.practice) + ' · 실습 ' + fmtH(c.hours.field)) + '</div></div>'
        + '<div class="btns"><button class="btn xs line" type="button" data-act="doc.certOne" data-id="' + esc(c.id) + '">🖨</button>'
        + '<button class="btn xs ghost" type="button" data-act="doc.certDel" data-id="' + esc(c.id) + '">삭제</button></div></div>';
    });
    h += '</div>';
    return h;
  };

  /* ───────── 화면 선택값 ───────── */
  E.regChange('doc.aClass', (el) => { setOpt('aClass', el.value); E.render(); });
  E.regChange('doc.aMode', (el) => { setOpt('aMode', el.value); E.render(); });
  E.regChange('doc.aDate', (el) => { setOpt('aDate', el.value); });
  E.regChange('doc.aMonth', (el) => { setOpt('aMonth', el.value); });
  E.regChange('doc.rClass', (el) => { setOpt('rClass', el.value); E.render(); });
  E.regChange('doc.cStu', (el) => { setOpt('cStu', el.value); });
  E.regChange('doc.bClass', (el) => { setOpt('bClass', el.value); setOpt('bStu', ''); E.render(); });
  E.regChange('doc.bStu', (el) => { setOpt('bStu', el.value); });
  E.regChange('doc.ledgerKind', (el) => { setOpt('ledgerKind', el.value); });

  /* ───────── 문서 만들기 (공통) ───────── */
  function build(kind) {
    const classes = E.state.classes;
    const aClass = opt('aClass', '') || (classes[0] && classes[0].id) || '';
    const aMode = opt('aMode', 'daily');
    const aDate = opt('aDate', '') || E.today();
    const aMonth = opt('aMonth', '') || E.thisMonth();
    const rClass = opt('rClass', '') || aClass;
    const cStu = opt('cStu', '') || (E.state.students[0] && E.state.students[0].id) || '';
    const retClasses = classes.filter(c => c.courseType === '보수교육');
    const bClass = opt('bClass', '') || (retClasses[0] ? retClasses[0].id : '');
    const bStus = students(bClass);
    const bStu = opt('bStu', '') || (bStus[0] && bStus[0].id) || '';
    const ledgerKind = opt('ledgerKind', '');

    if (kind === 'att') {
      if (aMode === 'monthly') return { title: '월간 출석부 미리보기', html: monthlyHtml(aClass, aMonth), aoa: monthlyAoa(aClass, aMonth), file: '월간출석부_' + (E.classOf(aClass) || {}).name + '_' + aMonth + '.xlsx' };
      return { title: '출석부 미리보기', html: dailyHtml(aClass, aDate), aoa: dailyAoa(aClass, aDate), file: '출석부_' + (E.classOf(aClass) || {}).name + '_' + aDate + '.xlsx' };
    }
    if (kind === 'roster') return { title: '교육수료자 명부 미리보기', html: rosterHtml(rClass), aoa: rosterAoa(rClass), file: '교육수료자명부_' + (E.classOf(rClass) || {}).name + '.xlsx' };
    if (kind === 'cert') return { title: '교육수료증명서 미리보기', html: certHtml(cStu), aoa: null, file: '' , stu: cStu };
    if (kind === 'retrain') return { title: '대면 보수교육 이수증 미리보기', html: certHtml(bStu), aoa: null, file: '', stu: bStu };
    if (kind === 'ledger') return { title: '발급대장 미리보기', html: ledgerHtml(ledgerKind), aoa: ledgerAoa(ledgerKind), file: '발급대장.xlsx' };
    if (kind === 'qrcards') return { title: 'QR 카드 미리보기', html: qrCardsHtml(rClass), aoa: null, file: '' };
    return null;
  }

  E.acts['doc.preview'] = (el) => { const b = build(el.getAttribute('data-k')); if (!b || !b.html) { E.toast('먼저 반과 교육생을 등록해 주세요', 'err'); return; } E.openPreview(b.html, b.title, certExtra(el.getAttribute('data-k'))); };
  E.acts['doc.print'] = (el) => { const b = build(el.getAttribute('data-k')); if (!b || !b.html) { E.toast('먼저 반과 교육생을 등록해 주세요', 'err'); return; } E.printDoc(b.html); E.toast('A4 인쇄 창을 엽니다', 'ok'); };
  E.acts['doc.xlsx'] = (el) => {
    const k = el.getAttribute('data-k'); const b = build(k);
    if (!b || !b.aoa) { E.toast('내보낼 자료가 없습니다', 'err'); return; }
    const name = k === 'att' ? (opt('aMode', 'daily') === 'monthly' ? '월간출석부' : '출석부') : (k === 'roster' ? '교육수료자명부' : '발급대장');
    E.exportXlsx(b.file, [{ name: name, aoa: b.aoa, cols: b.aoa[0].map(() => 14) }]);
    E.toast('엑셀 파일을 내려받습니다', 'ok');
  };
  E.acts['doc.csv'] = (el) => {
    const k = el.getAttribute('data-k'); const b = build(k);
    if (!b || !b.aoa) { E.toast('내보낼 자료가 없습니다', 'err'); return; }
    E.exportCsv(b.file.replace(/\.xlsx$/, '.csv'), b.aoa);
    E.toast('CSV 파일을 내려받습니다', 'ok');
  };
  E.acts['doc.allxlsx'] = () => {
    const classes = E.state.classes;
    const aClass = opt('aClass', '') || (classes[0] && classes[0].id) || '';
    const aDate = opt('aDate', '') || E.today();
    const aMonth = opt('aMonth', '') || E.thisMonth();
    E.exportXlsx('교육원출결OK_전체서식.xlsx', [
      { name: '교시별출석부', aoa: dailyAoa(aClass, aDate) },
      { name: '월간출석부', aoa: monthlyAoa(aClass, aMonth) },
      { name: '수료자명부', aoa: rosterAoa(aClass) },
      { name: '발급대장', aoa: ledgerAoa('') }
    ]);
    E.toast('전체 서식을 엑셀 한 파일로 내려받습니다', 'ok');
  };
  function certExtra(kind) {
    if (kind !== 'cert' && kind !== 'retrain') return null;
    return [{ label: '발급대장 등록', cls: 'line', run: () => {
      E.closeModal();
      const b = document.createElement('button'); b.setAttribute('data-k', kind);
      E.acts['doc.issue'](b);
    } }];
  }

  /* 발급대장 등록 */
  E.acts['doc.issue'] = (el) => {
    if (!E.need('issueCert')) return;
    const k = el && el.getAttribute ? el.getAttribute('data-k') : 'cert';
    const classes = E.state.classes;
    let sid = '';
    if (k === 'retrain') {
      const retClasses = classes.filter(c => c.courseType === '보수교육');
      const bClass = opt('bClass', '') || (retClasses[0] ? retClasses[0].id : '');
      sid = opt('bStu', '') || (students(bClass)[0] || {}).id || '';
    } else {
      sid = opt('cStu', '') || (E.state.students[0] || {}).id || '';
    }
    const st = E.studentOf(sid); if (!st) { E.toast('교육생을 먼저 골라 주세요', 'err'); return; }
    const kind = certKindFor(sid);
    if (k === 'retrain' && kind !== '보수교육이수증') { E.toast('보수교육 과정의 교육생을 골라 주세요', 'err'); return; }
    if (k === 'cert' && kind === '보수교육이수증') { E.toast('대면 보수교육 교육생은 [대면 보수교육 이수증]에서 발급해 주세요', 'err'); return; }
    const c = E.completion(sid);
    const go = () => {
      const cert = issueCert(sid, kind);
      E.toast(cert.studentName + ' 님 ' + cert.kind + ' ' + cert.no + ' 발급대장에 등록', 'ok');
      E.render();
    };
    if (certOf(sid, kind)) { E.toast('이미 발급대장에 있는 교육생입니다 — 같은 번호로 다시 인쇄됩니다'); go(); return; }
    if (!c.pass) {
      E.confirmBox('<b>' + esc(st.name) + '</b> 님은 아직 수료 기준을 채우지 못했습니다 (달성률 ' + c.ratio + '% · 부족 ' + fmtH(c.remaining) + '시간).<br>그래도 발급대장에 등록할까요?', '등록', go, true);
      return;
    }
    go();
  };
  E.acts['doc.certOne'] = (el) => {
    const c = E.state.certs.find(x => x.id === el.getAttribute('data-id')); if (!c) return;
    const html = certHtml(c.studentId);
    E.openPreview(html, c.kind + ' ' + c.no);
  };
  E.acts['doc.certDel'] = (el) => {
    if (!E.need('issueCert')) return;
    const id = el.getAttribute('data-id'); const c = E.state.certs.find(x => x.id === id); if (!c) return;
    E.confirmBox('<b>' + esc(c.studentName) + '</b> 님의 ' + esc(c.kind) + ' ' + esc(c.no) + ' 기록을 발급대장에서 삭제할까요?', '삭제', () => {
      E.state.certs = E.state.certs.filter(x => x.id !== id); E.tomb('cert', id);
      E.save(); E.closeModal(); E.toast('발급대장에서 삭제했습니다'); E.render();
    }, true);
  };
  E.acts['doc.qrcards'] = () => {
    const classes = E.state.classes;
    const aClass = opt('aClass', '') || (classes[0] && classes[0].id) || '';
    const html = qrCardsHtml(aClass);
    if (!html) { E.toast('먼저 반을 만들어 주세요', 'err'); return; }
    E.openPreview(html, 'QR 카드 미리보기');
  };

  /* 다른 화면에서 바로 열기: quick(kind, opts) */
  window.EduDocs.quick = function (kind, opts) {
    const o = opts || {};
    if (kind === 'daily') { E.openPreview(dailyHtml(o.classId, o.date || E.today()), '출석부 미리보기'); return; }
    if (kind === 'roster') { E.openPreview(rosterHtml(o.classId), '교육수료자 명부 미리보기'); return; }
    if (kind === 'qrcard') { E.openPreview(qrCardHtml(o.studentId), 'QR 카드'); return; }
    if (kind === 'qrcards') { E.openPreview(qrCardsHtml(o.classId), 'QR 카드 — 반 전체'); return; }
    if (kind === 'cert') {
      const sid = o.studentId; const st = E.studentOf(sid); if (!st) return;
      const kind2 = certKindFor(sid); const c = E.completion(sid);
      const extra = [{ label: certOf(sid, kind2) ? '발급대장에 있음' : '발급대장 등록', cls: 'line', run: () => {
        if (E.need('issueCert')) { const cert = issueCert(sid, kind2); E.toast(cert.kind + ' ' + cert.no + ' 발급대장에 등록', 'ok'); E.closeModal(); }
      } }];
      E.openPreview(certHtml(sid), (kind2 === '보수교육이수증' ? '대면 보수교육 이수증' : '교육수료증명서') + ' 미리보기', extra);
      return;
    }
    if (kind === 'ledger') { E.openPreview(ledgerHtml(o.kind || ''), '발급대장 미리보기'); return; }
  };
})();
