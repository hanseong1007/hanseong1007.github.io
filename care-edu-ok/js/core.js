/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 뼈대 (자료 보관 · 계정/로그인 · 화면 전환 · 공통 도구 · 이수 계산)
   이 파일은 모든 화면 파일보다 먼저 불립니다.
   ═══════════════════════════════════════════════════════════════════ */
window.Edu = (function () {
  'use strict';

  const LS = 'careedu.v1';
  const LS_SESSION = 'careedu.session.v1';
  const LS_UI = 'careedu.ui.v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ───────── 글자 · 숫자 · 날짜 도구 ───────── */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function num(v) {
    const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function uid(p) { return (p || 'x') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  const pad2 = n => String(n).padStart(2, '0');
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function ym(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function hm(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function nowHM() { return hm(Date.now()); }
  function today() { return ymd(new Date()); }
  function thisMonth() { return ym(new Date()); }
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  function dow(dateStr) { const d = new Date(dateStr + 'T00:00:00'); return DOW[d.getDay()]; }
  function dowNo(dateStr) { return new Date(dateStr + 'T00:00:00').getDay(); }
  function dateLabel(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr || '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')';
  }
  function dateLong(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr || '';
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')';
  }
  function dotDate(dateStr) { return String(dateStr || '').replace(/-/g, '.'); }
  function monthLabel(m) {
    if (!m) return '';
    const [y, mm] = String(m).split('-');
    return y + '년 ' + Number(mm) + '월';
  }
  function daysInMonth(m) { const [y, mm] = String(m).split('-').map(Number); return new Date(y, mm, 0).getDate(); }
  function addMonth(m, delta) { const [y, mm] = String(m).split('-').map(Number); const d = new Date(y, mm - 1 + delta, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function shiftDate(dateStr, delta) { const d = new Date(dateStr + 'T00:00:00'); d.setDate(d.getDate() + delta); return ymd(d); }
  function digits(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function phoneDash(s) {
    const d = digits(s);
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return s || '';
  }
  function initial(name) { return String(name || '?').trim().slice(0, 1); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function round1(n) { return Math.round(Number(n || 0) * 10) / 10; }
  function fmtH(n) { const v = Math.round(Number(n || 0) * 10) / 10; return (Number.isInteger(v) ? v : v.toFixed(1)) + ''; }
  function hmToMin(s) { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function minToHm(min) { return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60); }
  function timeDiff(a, b) { // b - a (분)
    const x = hmToMin(a), y = hmToMin(b);
    if (x == null || y == null) return null;
    return y - x;
  }

  /* ───────── 과정 · 출석 기준 (기본값 — 설정에서 바꿀 수 있음) ───────── */
  const STATUSES = ['출석', '지각', '외출', '조퇴', '결석'];
  const MARKS = { '출석': '○', '지각': '△', '외출': '◐', '조퇴': '⊗', '결석': '×' };
  const ORDER = { '출석': 1, '지각': 2, '외출': 3, '조퇴': 4, '결석': 5 };
  const KINDS = ['이론', '실기', '실습'];
  const COURSE_TYPES = ['일반', '자격증소지자', '보수교육'];
  const LICENSES = ['간호사', '사회복지사', '간호조무사·물리치료사·작업치료사'];
  const STUDENT_STATES = ['수강중', '수료', '중도포기'];
  const AREA_NAMES = ['요양보호와 인권', '노화와 건강증진', '요양보호와 생활지원', '상황별 요양보호기술'];
  const LESSON_TIMES = [['09:00', '09:50'], ['10:00', '10:50'], ['11:00', '11:50'], ['12:00', '12:50'], ['13:40', '14:30'], ['14:40', '15:30'], ['15:40', '16:30'], ['16:40', '17:30']];

  function defaultRules() {
    return {
      general: { label: '일반 (양성교육)', type: '양성', theory: 126, practice: 114, field: 80, minRatio: 80 },
      nurse: { label: '간호사', type: '양성', theory: 26, practice: 6, field: 8, minRatio: 80 },
      welfare: { label: '사회복지사', type: '양성', theory: 32, practice: 10, field: 8, minRatio: 80 },
      health: { label: '간호조무사·물리·작업치료사', type: '양성', theory: 31, practice: 11, field: 8, minRatio: 80 },
      retrain: { label: '대면 보수교육', type: '보수', theory: 0, practice: 0, field: 8, minRatio: 100, areaMin: 2 }
    };
  }
  function defaultWeights() { return { '출석': 1, '지각': 0.5, '외출': 0.5, '조퇴': 0.5, '결석': 0 }; }

  function classType(c) { return (c && c.courseType === '보수교육') ? '보수' : '양성'; }
  function typeLabel(t) { return t === '보수' ? '대면 보수교육' : '양성교육'; }

  /* ───────── 자료 ───────── */
  let state = blank();
  function blank() {
    return {
      v: 1,
      org: { name: '', chief: '', licenseNo: '', phone: '', address: '' },
      settings: { rules: defaultRules(), weights: defaultWeights(), updatedAt: 0 },
      accounts: [], classes: [], students: [], sessions: [], att: [], practice: [], teachers: [], work: [], certs: [],
      trash: {}, savedAt: 0
    };
  }
  const COLLS = ['accounts', 'classes', 'students', 'sessions', 'att', 'practice', 'teachers', 'work', 'certs'];
  const TOMB = { accounts: 'account', classes: 'class', students: 'student', sessions: 'session', att: 'att', practice: 'practice', teachers: 'teacher', work: 'work', certs: 'cert' };

  function normalize(s) {
    const b = blank();
    if (!s || typeof s !== 'object') return b;
    const out = Object.assign(b, s);
    COLLS.forEach(k => { if (!Array.isArray(out[k])) out[k] = []; });
    out.org = Object.assign(blank().org, s.org || {});
    const st = Object.assign({ rules: defaultRules(), weights: defaultWeights(), updatedAt: 0 }, s.settings || {});
    const rules = defaultRules();
    Object.keys(rules).forEach(k => { rules[k] = Object.assign(rules[k], (st.rules && st.rules[k]) || {}); });
    st.rules = rules;
    st.weights = Object.assign(defaultWeights(), st.weights || {});
    out.settings = st;
    out.trash = (out.trash && typeof out.trash === 'object') ? out.trash : {};
    return out;
  }
  function load() {
    try {
      const raw = localStorage.getItem(LS);
      state = normalize(raw ? JSON.parse(raw) : null);
      return true;
    } catch (e) { state = blank(); return false; }
  }
  function save(opts) {
    state.savedAt = Date.now();
    try { localStorage.setItem(LS, JSON.stringify(state)); }
    catch (e) { toast('이 기기에 저장하지 못했습니다 — 저장 공간을 확인해 주세요', 'err'); }
    if (window.EduSync && !(opts && opts.noSync)) window.EduSync.onLocalSave();
  }
  function replaceState(next) { state = normalize(next); save(); render(); }
  function tomb(kind, id) { if (!state.trash[kind]) state.trash[kind] = {}; state.trash[kind][id] = Date.now(); }

  /* ───────── 화면 선택값 (기기마다 기억) ───────── */
  let ui = {};
  try { ui = JSON.parse(localStorage.getItem(LS_UI) || '{}') || {}; } catch (e) { ui = {}; }
  function saveUi() { try { localStorage.setItem(LS_UI, JSON.stringify(ui)); } catch (e) { } }
  function setUi(k, v) { ui[k] = v; saveUi(); }
  function getUi(k, d) { return ui[k] === undefined ? d : ui[k]; }

  /* ───────── 토스트 · 모달 ───────── */
  function toast(msg, kind) {
    const host = $('#toastHost'); if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, kind === 'err' ? 3200 : 1900);
    setTimeout(() => el.remove(), kind === 'err' ? 3600 : 2300);
  }
  let modalOnOpen = null;
  function openModal(o) {
    const host = $('#modalHost'); if (!host) return;
    host.hidden = false;
    const actsHtml = (o.actions || [{ label: '닫기', cls: 'ghost' }]).map((a, i) =>
      '<button class="btn ' + (a.cls || '') + '" type="button" ' + (a.act ? 'data-act="' + a.act + '"' : 'data-mact="' + i + '"') + '>' + esc(a.label) + '</button>').join('');
    host.innerHTML = '<div class="modal' + (o.cls ? ' ' + o.cls : '') + '" role="dialog" aria-modal="true">'
      + '<div class="modal-head"><h2>' + esc(o.title || '') + '</h2><button class="x" type="button" data-act="modal.close" aria-label="닫기">✕</button></div>'
      + '<div class="modal-body' + (o.wide ? ' wide' : '') + '">' + (o.body || '') + '</div>'
      + (o.footer === false ? '' : '<div class="modal-foot">' + actsHtml + '</div>')
      + '</div>';
    modalOnOpen = o.onOpen || null;
    const acts = o.actions || [];
    $$('[data-mact]', host).forEach(b => b.addEventListener('click', () => {
      const a = acts[Number(b.getAttribute('data-mact'))];
      if (!a) return;
      if (a.run) a.run(); else closeModal();
    }));
    if (modalOnOpen) { try { modalOnOpen(host); } catch (e) { console.warn(e); } }
    if (!o.noFocus) {
      const first = $('input:not([type=checkbox]):not([type=hidden]),textarea,select', host);
      if (first && o.focus !== false) setTimeout(() => { try { first.focus(); } catch (e) { } }, 120);
    }
  }
  function closeModal() { const host = $('#modalHost'); if (!host) return; host.hidden = true; host.innerHTML = ''; modalOnOpen = null; }
  function confirmBox(msg, okLabel, run, danger) {
    openModal({
      title: '확인',
      body: '<p class="muted" style="font-size:13.5px; line-height:1.7">' + msg + '</p>',
      actions: [{ label: '취소', cls: 'ghost' }, { label: okLabel || '확인', cls: danger ? 'danger' : 'primary', run: () => { closeModal(); run(); } }]
    });
  }

  /* ───────── 인쇄 · 미리보기 ───────── */
  function printDoc(html) {
    const root = $('#printRoot'); if (!root) return;
    root.innerHTML = html;
    setTimeout(() => { try { window.print(); } catch (e) { toast('인쇄 창을 열지 못했습니다', 'err'); } }, 60);
  }
  function sheet(inner, cls) { return '<div class="sheet' + (cls ? ' ' + cls : '') + '">' + inner + '</div>'; }
  function printHead(title, sub, right) {
    const o = state.org;
    return '<div class="p-head"><div><div class="ttl">' + esc(title) + '</div>'
      + '<div class="meta">' + (sub ? esc(sub) : '') + '</div></div>'
      + '<div class="right">' + (right || (esc(o.name || '교육원 출결OK') + (o.chief ? '<br>원장 ' + esc(o.chief) : '') + (o.phone ? '<br>' + esc(o.phone) : ''))) + '</div></div>';
  }
  function printFoot(page) {
    return '<div class="p-foot"><span>' + esc(state.org.name || '교육원 출결OK') + (state.org.licenseNo ? ' · 지정번호 ' + esc(state.org.licenseNo) : '') + '</span><span>' + esc(page || '') + '</span></div>';
  }
  function openPreview(html, title, extraActions) {
    const trail = [{ label: '🖨 A4 인쇄', cls: 'primary', run: () => { closeModal(); printDoc(html); } }];
    openModal({
      title: title || '미리보기', cls: 'preview', noFocus: true,
      body: '<div class="pv-wrap" id="pvWrap">' + html + '</div>',
      actions: [{ label: '닫기', cls: 'ghost' }].concat(extraActions || []).concat(trail),
      onOpen: (host) => {
        const wrap = $('#pvWrap', host); const sh = wrap && wrap.querySelector('.sheet');
        if (!wrap || !sh) return;
        const fit = () => {
          const avail = wrap.clientWidth - 24;
          const w = sh.classList.contains('landscape') ? 1123 : 794;
          const s = Math.min(1, avail / w);
          sh.style.zoom = s < 1 ? s.toFixed(3) : '';
        };
        fit();
      }
    });
  }

  /* ───────── 내보내기 (엑셀 · CSV) ───────── */
  function exportXlsx(filename, sheets) {
    if (!window.XLSX) { toast('엑셀 도구를 불러오지 못했습니다', 'err'); return; }
    try {
      const wb = XLSX.utils.book_new();
      sheets.forEach(s => {
        const ws = XLSX.utils.aoa_to_sheet(s.aoa);
        if (s.cols) ws['!cols'] = s.cols.map(w => ({ wch: w }));
        if (s.merges) ws['!merges'] = s.merges;
        XLSX.utils.book_append_sheet(wb, ws, String(s.name || '시트1').slice(0, 31));
      });
      XLSX.writeFile(wb, filename);
    } catch (e) { toast('엑셀 파일을 만들지 못했습니다', 'err'); }
  }
  function csvText(aoa) {
    return aoa.map(row => (row || []).map(v => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join('\r\n');
  }
  function exportCsv(filename, aoa) {
    try {
      const blob = new Blob(['\ufeff' + csvText(aoa)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast('CSV 파일을 만들지 못했습니다', 'err'); }
  }

  /* ───────── 자료 조회 도구 ───────── */
  function classOf(id) { return state.classes.find(c => c.id === id) || null; }
  function studentOf(id) { return state.students.find(s => s.id === id) || null; }
  function teacherOf(id) { return state.teachers.find(t => t.id === id) || null; }
  function activeClasses(type) {
    return state.classes.filter(c => !type || classType(c) === type).slice().sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')) || String(a.name).localeCompare(String(b.name), 'ko'));
  }
  function studentsOfClass(cid, includeAll) {
    return state.students.filter(s => s.classId === cid && (includeAll || s.status !== '중도포기'))
      .slice().sort((a, b) => String(a.no || '').localeCompare(String(b.no || '')) || String(a.name).localeCompare(String(b.name), 'ko'));
  }
  function classLabel(c) {
    if (!c) return '(반 없음)';
    return c.name;
  }
  function classCodeGen() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 50; attempt++) {
      let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
      if (!state.classes.some(c => c.code === s)) return s;
    }
    return 'C' + String(Date.now()).slice(-3);
  }
  function nextStudentNo() {
    let n = 1001;
    state.students.forEach(s => { const v = parseInt(String(s.no || '').replace(/\D/g, ''), 10); if (v >= n) n = v + 1; });
    return String(n);
  }
  function qrToken() { return Math.random().toString(36).slice(2, 10).padEnd(8, '0').slice(0, 8); }
  function qrPayload(st) {
    if (!st) return '';
    const c = classOf(st.classId);
    return 'EDUOK|' + ((c && c.code) || '') + '|' + (st.no || '') + '|' + (st.qr || '');
  }
  function parseQr(text) {
    const p = String(text || '').trim().split('|');
    if (p.length !== 4 || p[0] !== 'EDUOK') return null;
    const cls = state.classes.find(c => c.code === p[1]);
    if (!cls) return null;
    const st = state.students.find(s => s.classId === cls.id && String(s.no) === p[2] && s.qr === p[3]);
    return st ? { cls, student: st } : null;
  }

  /* ───────── 수업일 · 교시 ───────── */
  function defaultTemplate(courseType) {
    if (courseType === '보수교육') {
      return [0, 0, 1, 1, 2, 2, 3, 3].map((ai, i) => ({
        no: i + 1, subject: AREA_NAMES[ai], area: AREA_NAMES[ai], kind: '보수', teacherId: '', start: LESSON_TIMES[i][0], end: LESSON_TIMES[i][1]
      }));
    }
    return [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({
      no: i + 1, subject: i < 4 ? '이론강의' : '실기연습', area: '', kind: i < 4 ? '이론' : '실기', teacherId: '', start: LESSON_TIMES[i][0], end: LESSON_TIMES[i][1]
    }));
  }
  function sessionOf(cid, date) { return state.sessions.find(s => s.classId === cid && s.date === date) || null; }
  function lessonsOf(cid, date) {
    const ses = sessionOf(cid, date);
    if (ses && Array.isArray(ses.lessons) && ses.lessons.length) return ses.lessons;
    const c = classOf(cid);
    return (c && Array.isArray(c.template) && c.template.length) ? c.template : defaultTemplate(c && c.courseType);
  }
  /** 그 날짜의 수업을 실제 세션으로 만든다(없으면 class.template 복사) */
  function ensureSession(cid, date, opts) {
    let ses = sessionOf(cid, date);
    if (ses) return ses;
    const c = classOf(cid); if (!c) return null;
    ses = { id: 'ses_' + cid + '_' + date, classId: cid, date: date, lessons: clone((c.template && c.template.length) ? c.template : defaultTemplate(c.courseType)), memo: '', upd: Date.now() };
    state.sessions.push(ses);
    if (!(opts && opts.quiet)) save();
    return ses;
  }
  function attId(cid, date, sid) { return 'att_' + cid + '_' + date + '_' + sid; }
  function attOf(cid, date, sid) { return state.att.find(a => a.classId === cid && a.date === date && a.studentId === sid) || null; }
  function ensureAtt(cid, date, sid) {
    let a = attOf(cid, date, sid);
    if (!a) {
      a = { id: attId(cid, date, sid), classId: cid, date: date, studentId: sid, inAt: '', outAt: '', outs: [], marks: {}, note: '', upd: Date.now() };
      state.att.push(a);
    }
    return a;
  }

  /* ───────── 이수시간 계산 ───────── */
  function weights() { return state.settings.weights || defaultWeights(); }
  function weightOf(mark) { const w = weights(); const v = w[mark]; return v === undefined ? 0 : num(v); }
  function ruleFor(s) {
    const r = state.settings.rules || defaultRules();
    if (!s) return r.general;
    if (s.courseType === '보수교육' || (classOf(s.classId) && classOf(s.classId).courseType === '보수교육')) return r.retrain;
    if (s.courseType === '자격증소지자') {
      if (s.license === '간호사') return r.nurse;
      if (s.license === '사회복지사') return r.welfare;
      return r.health;
    }
    return r.general;
  }
  function blankHours() { return { theory: 0, practice: 0, field: 0, retrain: 0, byArea: {}, counts: {}, days: 0, attDays: 0, practiceHours: 0 }; }
  /** 출석부 교시 기록 + 실습일지 시간을 합쳐 이수시간을 계산 */
  function studentHours(sid) {
    const s = studentOf(sid); const out = blankHours();
    if (!s) return out;
    state.att.forEach(a => {
      if (a.studentId !== sid) return;
      const cls = classOf(a.classId); const isRet = cls ? cls.courseType === '보수교육' : false;
      const lm = {}; lessonsOf(a.classId, a.date).forEach(l => { lm[l.no] = l; });
      let dayH = 0;
      Object.keys(a.marks || {}).forEach(no => {
        const mark = a.marks[no]; if (!STATUSES.includes(mark)) return;
        const wt = weightOf(mark);
        const les = lm[no] || {};
        dayH += wt;
        out.counts[mark] = (out.counts[mark] || 0) + 1;
        if (isRet) {
          out.retrain += wt;
          if (les.area) out.byArea[les.area] = (out.byArea[les.area] || 0) + wt;
        } else {
          if (les.kind === '실기') out.practice += wt;
          else if (les.kind === '실습') out.field += wt;
          else out.theory += wt;
        }
      });
      if (Object.keys(a.marks || {}).length) { out.days++; if (dayH > 0) out.attDays++; }
    });
    state.practice.forEach(p => {
      if (p.studentId !== sid) return;
      const h = num(p.hours); out.field += h; out.practiceHours += h;
    });
    ['theory', 'practice', 'field', 'retrain'].forEach(k => { out[k] = round1(out[k]); });
    Object.keys(out.byArea).forEach(k => { out.byArea[k] = round1(out.byArea[k]); });
    return out;
  }
  /** 수료 판정 — parts(영역별 got/need), 달성률, 부족 시간, 통과 여부 */
  function completion(sid) {
    const s = studentOf(sid);
    if (!s) return null;
    const r = ruleFor(s); const h = studentHours(sid);
    const isRet = r.type === '보수';
    const parts = [];
    if (isRet) {
      parts.push({ key: 'retrain', label: '대면 이수', got: h.retrain, need: num(r.field) });
    } else {
      parts.push({ key: 'theory', label: '이론', got: h.theory, need: num(r.theory) });
      parts.push({ key: 'practice', label: '실기', got: h.practice, need: num(r.practice) });
      parts.push({ key: 'field', label: '실습', got: h.field, need: num(r.field) });
    }
    let ratio = 100, remaining = 0;
    parts.forEach(p => {
      p.pct = p.need > 0 ? Math.min(100, Math.round(p.got / p.need * 1000) / 10) : 100;
      if (p.need > 0) ratio = Math.min(ratio, p.got / p.need * 100);
      remaining += Math.max(0, round1(p.need - p.got));
      p.ok = p.need <= 0 || p.got >= p.need * (num(r.minRatio || 80) / 100) - 1e-9;
      p.full = p.need <= 0 || p.got >= p.need - 1e-9;
    });
    let areaOk = true, areas = null;
    if (isRet) {
      const needMin = num(r.areaMin || 2);
      const anyArea = Object.keys(h.byArea).length > 0;
      areas = AREA_NAMES.map(a => ({ name: a, got: round1(h.byArea[a] || 0), need: needMin, ok: round1(h.byArea[a] || 0) >= needMin - 1e-9 }));
      if (anyArea) areaOk = areas.every(x => x.ok);
    }
    const ratioR = Math.round(ratio * 10) / 10;
    let pass = parts.every(p => p.ok);
    if (isRet && !areaOk) pass = false;
    return {
      student: s, rule: r, isRet: isRet, hours: h, parts: parts, areas: areas, areaOk: areaOk,
      ratio: ratioR, remaining: round1(remaining), minRatio: num(r.minRatio || 80), pass: pass,
      totalGot: isRet ? h.retrain : round1(h.theory + h.practice + h.field),
      totalNeed: isRet ? num(r.field) : round1(num(r.theory) + num(r.practice) + num(r.field))
    };
  }
  function classSummary(cid) {
    const list = studentsOfClass(cid);
    let ok = 0, sum = 0; const rows = list.map(s => { const c = completion(s.id); sum += c.ratio; if (c.pass) ok++; return c; });
    return { count: list.length, pass: ok, avg: list.length ? Math.round(sum / list.length) : 0, rows: rows };
  }
  /** 하루 상태 요약 (학생별): 가장 무거운 상태 + 인정 시간 */
  function daySummary(cid, date, sid) {
    const a = attOf(cid, date, sid);
    if (!a || !a.marks || !Object.keys(a.marks).length) return { mark: '', hours: 0, count: 0, att: a };
    let worst = '출석', hours = 0, count = 0;
    Object.keys(a.marks).forEach(no => {
      const m = a.marks[no]; if (!STATUSES.includes(m)) return;
      count++; hours += weightOf(m);
      if (ORDER[m] > ORDER[worst]) worst = m;
    });
    return { mark: count ? worst : '', hours: round1(hours), count: count, att: a };
  }
  function classDayStats(cid, date) {
    const out = { 출석: 0, 지각: 0, 외출: 0, 조퇴: 0, 결석: 0, none: 0, total: 0 };
    studentsOfClass(cid).forEach(s => {
      const d = daySummary(cid, date, s.id);
      out.total++;
      if (d.mark) out[d.mark]++; else out.none++;
    });
    return out;
  }

  /* ───────── 계정 · 로그인 (PIN) ───────── */
  const ROLES = {
    manager: { key: 'manager', label: '관리자', icon: '👑' },
    teacher: { key: 'teacher', label: '강사', icon: '🧑‍🏫' }
  };
  const PERMS = {
    manageStudents: ['manager'],
    manageClasses: ['manager'],
    manageTeachers: ['manager'],
    manageAccounts: ['manager'],
    settings: ['manager'],
    writeAttend: ['manager', 'teacher'],
    writePractice: ['manager', 'teacher'],
    writeWork: ['manager', 'teacher'],
    issueCert: ['manager', 'teacher'],
    docs: ['manager', 'teacher'],
    checkin: ['manager', 'teacher']
  };

  let me = null;
  let authPick = '';
  let authPin = '';
  let authMsg = '';
  let authShake = false;

  function hashPin(pin) {
    let h = 5381;
    const s = 'careedu:' + String(pin || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return 'p' + h.toString(16);
  }
  function accounts() { return state.accounts || []; }
  function loadSession() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_SESSION) || '{}') || {};
      const a = accounts().find(x => x.id === o.accountId);
      me = a || null;
    } catch (e) { me = null; }
  }
  function saveSession() { try { localStorage.setItem(LS_SESSION, JSON.stringify({ accountId: me ? me.id : '', at: Date.now() })); } catch (e) { } }
  function currentUser() { return me; }
  function loginAs(acc) {
    me = acc; saveSession();
    authPick = ''; authPin = ''; authMsg = ''; authShake = false;
    const auth = $('#authScreen'); if (auth) { auth.hidden = true; auth.innerHTML = ''; }
    const app = $('#app'); if (app) app.hidden = false;
    if (!TITLES[parseHash().path]) location.hash = '#/home';
    render();
    if (window.EduSync && window.EduSync.onLogin) window.EduSync.onLogin();
  }
  function logout(msg) {
    me = null; authPick = ''; authPin = ''; authMsg = '';
    try { localStorage.removeItem(LS_SESSION); } catch (e) { }
    closeModal();
    if (window.EduSync && window.EduSync.onLogout) window.EduSync.onLogout();
    if (parseHash().path === '/checkin') { location.hash = '#/home'; return; }
    render();
    if (msg) toast(msg);
  }
  function can(perm) {
    if (!me) return false;
    if (me.role === 'manager') return true;
    return (PERMS[perm] || []).indexOf(me.role) >= 0;
  }
  function need(perm) {
    if (can(perm)) return true;
    toast('이 계정(' + (me ? ROLES[me.role].label : '') + ')으로는 할 수 없는 작업이에요', 'err');
    return false;
  }

  let aacts = {};
  function renderAuth() {
    const auth = $('#authScreen'), app = $('#app');
    if (!auth || !app) return;
    if (me) { auth.hidden = true; auth.innerHTML = ''; app.hidden = false; return; }
    app.hidden = true; auth.hidden = false;

    /* 처음 설정 — 관리자 계정이 아직 없을 때 */
    if (!accounts().length) {
      auth.innerHTML = '<div class="auth-box">'
        + '<div class="auth-brand"><div class="lg">🎓</div><h1>교육원 출결OK</h1><p>요양보호사 교육원 전자출결 · 이수시간 · 수료 서식</p></div>'
        + '<div class="auth-card">'
        + '<h2>처음 설정 — 우리 교육원 정보를 넣어 주세요</h2>'
        + '<label class="field"><span>교육원 이름</span><input id="obOrg" type="text" placeholder="예) 순천요양보호사교육원" autocomplete="off"></label>'
        + '<div class="row2">'
        + '<label class="field"><span>원장 성명</span><input id="obChief" type="text" placeholder="홍길동" autocomplete="off"></label>'
        + '<label class="field"><span>관리자 이름</span><input id="obName" type="text" placeholder="담당자 이름" autocomplete="off"></label>'
        + '</div>'
        + '<div class="row2">'
        + '<label class="field"><span>관리자 PIN 4자리</span><input id="obPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
        + '<label class="field"><span>PIN 확인</span><input id="obPin2" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
        + '</div>'
        + '<button class="btn primary block" type="button" data-aact="onboard">시작하기</button>'
        + '<p class="tiny" style="margin-top:9px; line-height:1.6">입력한 PIN으로 관리자가 로그인합니다. 이 기기(브라우저)에만 저장되고, 나중에 [설정 → 계정]에서 강사 계정을 더할 수 있습니다.</p>'
        + '</div>'
        + '<div class="auth-links"><button type="button" data-aact="openCheck">📱 교육생 현장 체크 화면 열기</button></div>'
        + '<div class="auth-note">교육원 출결OK — 전자출결 · 이수시간 · 강사 근태 · 수료 서식 · 구글 시트 암호화 동기화</div>'
        + '</div>';
      return;
    }

    /* 로그인 — 계정 선택 + PIN 키패드 */
    const list = accounts();
    if (!authPick || !list.some(a => a.id === authPick)) authPick = list[0].id;
    const acc = list.find(a => a.id === authPick);
    auth.innerHTML = '<div class="auth-box">'
      + '<div class="auth-brand"><div class="lg">🎓</div><h1>교육원 출결OK</h1><p>' + esc(state.org.name || '요양보호사 교육원 전자출결') + '</p></div>'
      + '<div class="auth-card">'
      + '<h2>계정을 고르고 PIN을 눌러 주세요</h2>'
      + '<div class="auth-accts">'
      + list.map(a => '<button class="auth-acct' + (a.id === authPick ? ' on' : '') + '" type="button" data-aact="pick" data-id="' + esc(a.id) + '"><i>' + esc(ROLES[a.role] ? ROLES[a.role].icon : '👤') + '</i>' + esc(a.name) + ' · ' + esc(ROLES[a.role] ? ROLES[a.role].label : '') + '</button>').join('')
      + '</div>'
      + '<div class="pin-dots' + (authShake ? ' err' : '') + '" aria-label="PIN 입력">'
      + [0, 1, 2, 3].map(i => '<i class="' + (i < authPin.length ? 'on' : '') + '"></i>').join('')
      + '</div>'
      + '<div class="pin-msg" id="pinMsg">' + esc(authMsg) + '</div>'
      + '<div class="keypad">'
      + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => '<button type="button" data-aact="key" data-k="' + k + '">' + k + '</button>').join('')
      + '<button type="button" class="fn" data-aact="key" data-k="clear">지우기</button>'
      + '<button type="button" data-aact="key" data-k="0">0</button>'
      + '<button type="button" class="fn" data-aact="key" data-k="back">⌫</button>'
      + '</div>'
      + '</div>'
      + '<div class="auth-links">'
      + '<button type="button" data-aact="openCheck">📱 교육생 현장 체크 화면</button>'
      + '<button type="button" data-aact="resetTip">처음부터 다시 설정</button>'
      + '</div>'
      + '<div class="auth-note">계정 ' + list.length + '개 · ' + esc(state.org.name || '교육원') + '</div>'
      + '</div>';
  }
  aacts['pick'] = (el) => { authPick = el.getAttribute('data-id'); authPin = ''; authMsg = ''; authShake = false; renderAuth(); };
  aacts['key'] = (el) => {
    const k = el.getAttribute('data-k');
    if (k === 'clear') { authPin = ''; authMsg = ''; }
    else if (k === 'back') { authPin = authPin.slice(0, -1); authMsg = ''; }
    else if (authPin.length < 4) authPin += k;
    authShake = false;
    if (authPin.length === 4) {
      const acc = accounts().find(a => a.id === authPick);
      if (acc && acc.pinHash === hashPin(authPin)) { loginAs(acc); return; }
      authMsg = 'PIN이 맞지 않습니다'; authShake = true; authPin = '';
      setUi('authPick', authPick); renderAuth();
      return;
    }
    renderAuth();
  };
  aacts['openCheck'] = () => { location.hash = '#/checkin'; render(); };
  aacts['resetTip'] = () => {
    if (!window.confirm('이 브라우저에 저장된 교육원 자료를 모두 지우고 처음 설정으로 돌아갈까요?\n(구글 시트에 올린 자료는 그대로 남습니다)')) return;
    try { localStorage.removeItem(LS); localStorage.removeItem(LS_SESSION); } catch (e) { }
    state = blank(); me = null; renderAuth();
  };
  aacts['onboard'] = () => {
    const org = (($('#obOrg') || {}).value || '').trim();
    const chief = (($('#obChief') || {}).value || '').trim();
    const name = (($('#obName') || {}).value || '').trim();
    const pin = digits(($('#obPin') || {}).value || '');
    const pin2 = digits(($('#obPin2') || {}).value || '');
    if (!org) { toast('교육원 이름을 넣어 주세요', 'err'); return; }
    if (!name) { toast('관리자 이름을 넣어 주세요', 'err'); return; }
    if (!/^\d{4}$/.test(pin)) { toast('PIN은 숫자 4자리로 정해 주세요', 'err'); return; }
    if (pin !== pin2) { toast('PIN 확인이 다릅니다', 'err'); return; }
    state.org.name = org; state.org.chief = chief;
    const acc = { id: uid('acc'), name: name, role: 'manager', teacherId: '', pinHash: hashPin(pin), upd: Date.now() };
    state.accounts.push(acc);
    state.settings.updatedAt = Date.now();
    save();
    loginAs(acc);
    toast(org + ' 설정을 마쳤습니다', 'ok');
  };

  /* ───────── 화면 전환 ───────── */
  const views = {};
  const afterRender = {};
  const acts = {};
  let changes = {};
  let inputs = {};
  const TITLES = {
    '/home': { nav: 'home', title: '홈' },
    '/attend': { nav: 'attend', title: '전자출결' },
    '/students': { nav: 'students', title: '교육생 관리' },
    '/teachers': { nav: 'teachers', title: '강사 근태' },
    '/docs': { nav: 'docs', title: '서식 · 인쇄' },
    '/settings': { nav: '', title: '설정' }
  };
  function parseHash() {
    const h = (location.hash || '#/home').replace(/^#/, '');
    const parts = h.split('/').filter(Boolean);
    return { path: '/' + (parts[0] || 'home'), parts: parts };
  }
  function go(path) {
    if (('#' + path) === location.hash) { render(); return; }
    location.hash = '#' + path;
  }
  let current = '';
  function render() {
    const r = parseHash();
    if (r.path === '/checkin') {
      if (window.EduCheck) window.EduCheck.open(); else { location.hash = '#/home'; }
      return;
    }
    if (window.EduCheck && window.EduCheck.isOpen && window.EduCheck.isOpen()) window.EduCheck.close();
    if (!me) { renderAuth(); return; }
    const auth = $('#authScreen'); if (auth) { auth.hidden = true; auth.innerHTML = ''; }
    const app = $('#app'); if (app) app.hidden = false;
    const v = views[r.path] || views['/home'];
    current = r.path;
    const main = $('#main');
    main.scrollTop = 0;
    main.innerHTML = '<div class="view">' + v(r) + '</div>';
    const nav = (TITLES[r.path] || {}).nav || '';
    $$('#tabbar a').forEach(a => a.classList.toggle('on', a.getAttribute('data-nav') === nav));
    if (afterRender[r.path]) { try { afterRender[r.path](r); } catch (e) { console.warn(e); } }
    document.dispatchEvent(new CustomEvent('edu:rendered', { detail: { path: r.path } }));
    try { window.scrollTo(0, 0); } catch (e) { }
  }
  function rerender() { render(); }
  function regChange(name, fn) { changes[name] = fn; }
  function regInput(name, fn) { inputs[name] = fn; }

  function bindGlobal() {
    document.addEventListener('click', ev => {
      const el = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (el) { const fn = acts[el.getAttribute('data-act')]; if (fn) { if (el.tagName !== 'A' || el.getAttribute('href') === '#') ev.preventDefault(); fn(el, ev); } return; }
      const a = ev.target.closest ? ev.target.closest('[data-aact]') : null;
      if (a) { const fn = aacts[a.getAttribute('data-aact')]; if (fn) { ev.preventDefault(); fn(a, ev); } }
    });
    document.addEventListener('change', ev => {
      const el = ev.target.closest ? ev.target.closest('[data-chg]') : null;
      if (el) { const fn = changes[el.getAttribute('data-chg')]; if (fn) fn(el, ev); }
    });
    document.addEventListener('input', ev => {
      const el = ev.target.closest ? ev.target.closest('[data-inp]') : null;
      if (el) { const fn = inputs[el.getAttribute('data-inp')]; if (fn) fn(el, ev); }
    });
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        const host = $('#modalHost');
        if (host && !host.hidden) { closeModal(); return; }
      }
      if (!me && accounts().length && ev.key && /^[0-9]$/.test(ev.key)) {
        const tgt = document.activeElement;
        if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
        const btn = document.querySelector('[data-aact="key"][data-k="' + ev.key + '"]');
        if (btn) { btn.click(); ev.preventDefault(); }
      }
      if (!me && accounts().length && ev.key === 'Backspace') {
        const tgt = document.activeElement;
        if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
        const btn = document.querySelector('[data-aact="key"][data-k="back"]');
        if (btn) { btn.click(); ev.preventDefault(); }
      }
    });
    window.addEventListener('hashchange', () => { closeModal(); render(); });
    const host = $('#modalHost');
    if (host) host.addEventListener('click', ev => { if (ev.target === host) closeModal(); });
    const lockBtn = $('#btnLock'); if (lockBtn) lockBtn.addEventListener('click', () => logout('화면을 잠갔습니다'));
    const setBtn = $('#btnSettings'); if (setBtn) setBtn.addEventListener('click', () => go('/settings'));
    const ckBtn = $('#btnCheckinTop'); if (ckBtn) ckBtn.addEventListener('click', () => { location.hash = '#/checkin'; render(); });
  }

  /* ───────── 공통 동작 ───────── */
  acts['modal.close'] = () => closeModal();
  acts['app.settings'] = () => go('/settings');
  acts['go'] = (el) => { const p = el.getAttribute('data-to'); if (p) go(p); };

  /* ───────── 앱 시작 ───────── */
  let started = false;
  function init() {
    if (started) return; started = true;
    load(); bindGlobal(); loadSession();
    if (me) { const app = $('#app'); if (app) app.hidden = false; render(); }
    else { render(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return {
    LS, $, $$, clone, esc, num, uid, pad2, ymd, ym, hm, nowHM, today, thisMonth, DOW, dow, dowNo, dateLabel, dateLong, dotDate,
    monthLabel, daysInMonth, addMonth, shiftDate, digits, phoneDash, initial, clamp, round1, fmtH, hmToMin, minToHm, timeDiff,
    STATUSES, MARKS, ORDER, KINDS, COURSE_TYPES, LICENSES, STUDENT_STATES, AREA_NAMES, LESSON_TIMES, ROLES, PERMS,
    defaultRules, defaultWeights, classType, typeLabel,
    get state() { return state; },
    set state(v) { state = normalize(v); },
    normalize, blank, load, save, replaceState, tomb, COLLS, TOMB,
    getUi, setUi, saveUi,
    toast, openModal, closeModal, confirmBox, printDoc, sheet, printHead, printFoot, openPreview, exportXlsx, exportCsv, csvText,
    classOf, studentOf, teacherOf, activeClasses, studentsOfClass, classLabel, classCodeGen, nextStudentNo, qrToken, qrPayload, parseQr,
    defaultTemplate, sessionOf, lessonsOf, ensureSession, attId, attOf, ensureAtt,
    weights, weightOf, ruleFor, studentHours, completion, classSummary, daySummary, classDayStats,
    accounts, currentUser, hashPin, loginAs, logout, can, need, renderAuth,
    views, afterRender, acts, aacts, changes, inputs, regChange, regInput, TITLES,
    render, rerender, go, parseHash, get current() { return current; }, init
  };
})();
