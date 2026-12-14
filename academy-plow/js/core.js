/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 뼈대 (자료 보관 · 화면 전환 · 공통 도구)
   이 파일은 모든 화면 파일보다 먼저 불립니다.
   ═══════════════════════════════════════════════════════════════════ */
window.Plow = (function () {
  'use strict';

  const LS = 'academy.plow.v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* ───────── 글자 · 숫자 · 날짜 도구 ───────── */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function num(v) {
    const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function comma(n) { return Number(num(n) || 0).toLocaleString('ko-KR'); }
  function money(n) { return comma(n) + '원'; }
  function uid(p) {
    return (p || 'x') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  const pad2 = n => String(n).padStart(2, '0');
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function ym(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function hm(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function today() { return ymd(new Date()); }
  function thisMonth() { return ym(new Date()); }
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  function dow(dateStr) { const d = new Date(dateStr + 'T00:00:00'); return DOW[d.getDay()]; }
  function dowNo(dateStr) { return new Date(dateStr + 'T00:00:00').getDay(); }
  function dateLabel(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')';
  }
  function monthLabel(m) {
    if (!m) return '';
    const [y, mm] = String(m).split('-');
    return y + '년 ' + Number(mm) + '월';
  }
  function daysInMonth(m) {
    const [y, mm] = String(m).split('-').map(Number);
    return new Date(y, mm, 0).getDate();
  }
  function addMonth(m, delta) {
    const [y, mm] = String(m).split('-').map(Number);
    const d = new Date(y, mm - 1 + delta, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  function shiftDate(dateStr, delta) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    return ymd(d);
  }
  function relDay(ts) {
    if (!ts) return '—';
    const d = new Date(ts), n = new Date();
    const same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (same) return hm(ts);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm(ts);
  }
  function stamp(ts) {
    const d = new Date(ts || 0);
    if (!ts) return '—';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + hm(ts);
  }
  function digits(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function phoneDash(s) {
    const d = digits(s);
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return s || '';
  }
  function initial(name) { return String(name || '?').trim().slice(0, 1); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  /* ───────── 기본 템플릿 ───────── */
  function defaultTemplates() {
    return [
      { id: 'tp_arrive', key: 'arrive', title: '등원 알림', body: '{이름} 학생이 {시간}에 등원했습니다.\n오늘도 즐겁게 수업하겠습니다. - {학원}', upd: 1 },
      { id: 'tp_absent', key: 'absent', title: '결석 안내', body: '{학부모}님, {이름} 학생이 {날짜} 수업에 결석하였습니다.\n보강 일정은 따로 안내드리겠습니다. - {학원}', upd: 1 },
      { id: 'tp_fee', key: 'fee', title: '수강료 청구 안내', body: '{학부모}님, {월} 수강료 {금액} 안내드립니다.\n납부 기한은 {기한}입니다. {계좌}\n감사합니다. - {학원}', upd: 1 },
      { id: 'tp_report', key: 'report', title: '학습 리포트', body: '{학부모}님, {이름} 학생 {기간} 학습 리포트입니다.\n\n· 출석 {출석}\n· 과제·태도 {과제}\n· 이번 달 이야기\n{요약}\n\n- {학원}', upd: 1 }
    ];
  }

  /* ───────── 자료 ───────── */
  function blank() {
    return {
      v: 1,
      academy: { name: '플로우 학원', owner: '', phone: '', account: '', address: '', memo: '' },
      teachers: [], classes: [], students: [], attendance: [], lessons: [], tests: [],
      reports: [], bills: [], consults: [], messages: [],
      templates: defaultTemplates(),
      trash: {},
      settings: { sign: true, sign1: '담당', sign2: '원장', showTeacher: true, lastBackup: 0 },
      savedAt: 0
    };
  }
  let state = blank();

  function normalize(s) {
    const base = blank();
    const out = Object.assign(base, s || {});
    out.academy = Object.assign(base.academy, s && s.academy || {});
    out.settings = Object.assign(base.settings, s && s.settings || {});
    ['teachers', 'classes', 'students', 'attendance', 'lessons', 'tests', 'reports', 'bills', 'consults', 'messages', 'templates'].forEach(k => {
      if (!Array.isArray(out[k])) out[k] = [];
    });
    if (!out.templates.some(t => t.key === 'arrive')) out.templates = out.templates.concat(defaultTemplates());
    out.trash = out.trash && typeof out.trash === 'object' ? out.trash : {};
    ['class', 'student', 'attendance', 'lesson', 'test', 'report', 'bill', 'consult', 'message'].forEach(k => { out.trash[k] = out.trash[k] || {}; });
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(LS);
      if (!raw) { state = blank(); return false; }
      state = normalize(JSON.parse(raw));
      return true;
    } catch (e) { state = blank(); return false; }
  }
  let saveTimer = null;
  function save(opts) {
    state.savedAt = Date.now();
    try { localStorage.setItem(LS, JSON.stringify(state)); }
    catch (e) { toast('이 기기에 저장하지 못했습니다 — 저장 공간을 확인해 주세요', 'err'); }
    if (window.PlowSync && !(opts && opts.noSync)) window.PlowSync.onLocalSave();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { document.dispatchEvent(new CustomEvent('plow:saved')); }, 30);
  }
  function replaceState(next) {
    state = normalize(next);
    save();
    render();
  }
  function clearAll() {
    state = blank();
    save();
    render();
  }

  /* ───────── 토스트 · 모달 ───────── */
  function toast(msg, kind) {
    const host = $('#toastHost');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, kind === 'err' ? 3200 : 1900);
    setTimeout(() => el.remove(), kind === 'err' ? 3600 : 2300);
  }

  let modalOnOpen = null;
  function openModal(o) {
    const host = $('#modalHost');
    if (!host) return;
    host.hidden = false;
    host.innerHTML = '<div class="modal" role="dialog" aria-modal="true">'
      + '<div class="modal-head"><h2>' + esc(o.title || '') + '</h2><button class="x" type="button" data-act="modal.close" aria-label="닫기">✕</button></div>'
      + '<div class="modal-body">' + (o.body || '') + '</div>'
      + (o.footer === false ? '' :
        '<div class="modal-foot">'
        + (o.actions || [{ label: '닫기', cls: 'ghost' }]).map((a, i) =>
          '<button class="btn ' + (a.cls || '') + '" type="button" ' + (a.act ? 'data-act="' + a.act + '"' : 'data-mact="' + i + '"') + '>' + esc(a.label) + '</button>').join('')
        + '</div>')
      + '</div>';
    modalOnOpen = o.onOpen || null;
    const acts = o.actions || [];
    $$('[data-mact]', host).forEach(b => {
      b.addEventListener('click', () => {
        const a = acts[Number(b.getAttribute('data-mact'))];
        if (!a) return;
        if (a.run) a.run();
        else closeModal();
      });
    });
    if (o.footer === false) { /* 바닥 없음 */ }
    if (modalOnOpen) { try { modalOnOpen(host); } catch (e) { console.warn(e); } }
    const first = $('input,textarea,select', host);
    if (first && o.focus !== false) setTimeout(() => { try { first.focus(); } catch (e) { } }, 120);
  }
  function closeModal() {
    const host = $('#modalHost');
    if (!host) return;
    host.hidden = true;
    host.innerHTML = '';
    modalOnOpen = null;
  }
  function confirmBox(msg, okLabel, run, danger) {
    openModal({
      title: '확인',
      body: '<p class="muted" style="font-size:13.5px; line-height:1.7">' + msg + '</p>',
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: okLabel || '확인', cls: danger ? 'danger' : 'primary', run: () => { closeModal(); run(); } }
      ]
    });
  }

  /* ───────── 인쇄 ───────── */
  function printDoc(html) {
    const root = $('#printRoot');
    if (!root) return;
    root.innerHTML = '<div class="p-doc">' + html + '</div>';
    setTimeout(() => {
      try { window.print(); }
      catch (e) { toast('인쇄 창을 열지 못했습니다', 'err'); }
    }, 60);
  }
  function sheet(inner, opts) {
    const o = opts || {};
    return '<div class="sheet' + (o.land ? ' land' : '') + '">' + inner + '</div>';
  }
  function printHead(title, sub, right) {
    const a = state.academy;
    return '<div class="p-head"><div><div class="ttl">' + esc(title) + '</div>'
      + '<div class="meta">' + (sub ? esc(sub) : '') + '</div></div>'
      + '<div class="right">' + (right || esc(a.name || '') + '<br>' + esc(a.phone || '')) + '</div></div>';
  }
  function printFoot(page) {
    return '<div class="p-foot"><span>' + esc(state.academy.name || '학원관리 플로우') + (state.academy.owner ? ' · ' + esc(state.academy.owner) : '') + '</span><span>'
      + (page || '') + '</span></div>';
  }
  function signBoxes() {
    if (!state.settings.sign) return '';
    return '<div class="p-sign">'
      + '<div class="box"><span class="lb">' + esc(state.settings.sign1 || '담당') + '</span><span class="sg">(인)</span></div>'
      + '<div class="box"><span class="lb">' + esc(state.settings.sign2 || '원장') + '</span><span class="sg">(인)</span></div>'
      + '</div>';
  }

  /* ───────── 자료 조회 도구 ───────── */
  function student(id) { return state.students.find(s => s.id === id) || null; }
  function klass(id) { return state.classes.find(c => c.id === id) || null; }
  function teacher(id) { return state.teachers.find(t => t.id === id) || null; }
  function activeStudents() { return state.students.filter(s => s.status !== '퇴원'); }
  function className(id) { const c = klass(id); return c ? c.name : ''; }
  function studentClassNames(s) {
    return (s.classIds || []).map(id => className(id)).filter(Boolean);
  }
  function classStudents(id) {
    return activeStudents().filter(s => (s.classIds || []).indexOf(id) >= 0);
  }
  function studentFee(s) {
    let fee = num(s.fee);
    if (!fee) {
      (s.classIds || []).forEach(cid => { const c = klass(cid); if (c) fee += num(c.fee); });
    }
    return fee;
  }
  function attOf(studentId, date) {
    return state.attendance.find(a => a.studentId === studentId && a.date === date) || null;
  }
  function attByDate(date) {
    const map = {};
    state.attendance.forEach(a => { if (a.date === date) map[a.studentId] = a; });
    return map;
  }
  function attInMonth(m) { return state.attendance.filter(a => String(a.date || '').slice(0, 7) === m); }
  function billsInMonth(m) { return state.bills.filter(b => b.month === m); }
  function billOf(studentId, m) { return state.bills.find(b => b.studentId === studentId && b.month === m) || null; }
  function billPaid(b) { return !!b && (b.status === '완납' || b.status === '부분납'); }
  function billLeft(b) { return b ? Math.max(0, num(b.amount) - num(b.paid)) : 0; }

  function monthStats(m) {
    const list = billsInMonth(m).filter(b => b.status !== '취소' && b.status !== '환불');
    const billed = list.reduce((s, b) => s + num(b.amount), 0);
    const paid = list.reduce((s, b) => s + num(b.paid), 0);
    const count = list.length;
    const done = list.filter(b => num(b.amount) <= num(b.paid) && num(b.amount) > 0).length;
    return { billed, paid, left: Math.max(0, billed - paid), count, done, rate: billed ? Math.round(paid / billed * 100) : 0 };
  }

  function attendanceStats(date) {
    const map = attByDate(date);
    let o = 0, l = 0, x = 0;
    Object.keys(map).forEach(k => {
      const st = map[k].status;
      if (st === 'O') o++; else if (st === 'L') l++; else if (st === 'X') x++;
    });
    return { o, l, x, total: o + l + x, none: Math.max(0, activeStudents().length - (o + l + x)) };
  }

  function todaysClasses() {
    const d = new Date();
    const wd = d.getDay();
    return state.classes.filter(c => (c.days || []).indexOf(wd) >= 0)
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
  }

  function attendStatusText(st) { return st === 'O' ? '출석' : st === 'L' ? '지각' : st === 'X' ? '결석' : ''; }

  /* ───────── 화면 전환 ───────── */
  const views = {};
  const acts = {};
  let current = 'home';
  const TITLES = {
    home: '홈', attend: '출결', students: '학생·상담', student: '학생 카드',
    classes: '수업·과제·리포트', lesson: '수업일지', billing: '청구·수납',
    messages: '메시지·알림', settings: '설정·백업'
  };
  function parseHash() {
    const h = String(location.hash || '#/home').replace(/^#\/?/, '');
    const parts = h.split('?')[0].split('/').filter(Boolean);
    return { name: parts[0] || 'home', arg: parts[1] || '', query: Object.fromEntries(new URLSearchParams((h.split('?')[1] || ''))) };
  }
  function render() {
    const r = parseHash();
    const name = views[r.name] ? r.name : 'home';
    current = name;
    const main = $('#main');
    if (!main) return;
    setNav(name);
    const brandSub = $('#brandSub');
    if (brandSub) {
      const parts = [state.academy.name || '학원관리 플로우'];
      if (state.students.length) parts.push('재원 ' + activeStudents().length + '명');
      brandSub.textContent = parts.join(' · ');
    }
    try {
      main.innerHTML = '<div class="view">' + views[name](r.arg, r.query) + '</div>';
      main.scrollTop = 0;
      window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      main.innerHTML = '<div class="view"><div class="card"><div class="empty"><span class="big">😥</span>화면을 그리지 못했습니다.<br><span class="tiny">' + esc(e.message || e) + '</span></div><button class="btn primary block" data-act="app.reload">다시 불러오기</button></div></div>';
    }
    document.dispatchEvent(new CustomEvent('plow:rendered', { detail: { name } }));
  }
  function go(path) {
    location.hash = '#' + (String(path).startsWith('/') ? path : '/' + path);
  }
  function setNav(name) {
    const group = name === 'student' ? 'students' : name === 'lesson' ? 'classes' : name === 'settings' ? '' : name;
    $$('#tabbar a').forEach(a => a.classList.toggle('on', a.getAttribute('data-nav') === group));
  }

  /* ───────── 클릭 한 곳에서 처리 ───────── */
  function bindGlobal() {
    document.addEventListener('click', ev => {
      const na = ev.target.closest && ev.target.closest('[data-nav]');
      if (na && na.tagName === 'A') { /* 기본 hash 이동에 맡김 */ }
      const flat = ev.target.closest && ev.target.closest('[data-act]');
      if (flat) {
        const act = flat.getAttribute('data-act');
        if (acts[act]) {
          const stop = acts[act](flat, ev);
          if (stop !== false) ev.preventDefault();
          return;
        }
      }
    });
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        const host = $('#modalHost');
        if (host && !host.hidden) closeModal();
      }
    });
    window.addEventListener('hashchange', () => { closeModal(); render(); });
    const host = $('#modalHost');
    if (host) host.addEventListener('click', ev => { if (ev.target === host) closeModal(); });
  }

  /* ───────── 앱 시작 ───────── */
  let started = false;
  function init() {
    if (started) return;
    started = true;
    load();
    bindGlobal();
    acts['modal.close'] = () => closeModal();
    acts['app.reload'] = () => location.reload();
    acts['app.settings'] = () => go('/settings');
    render();
  }

  return {
    LS, $, $$, esc, num, comma, money, uid, ymd, ym, hm, today, thisMonth, DOW, dow, dowNo,
    dateLabel, monthLabel, daysInMonth, addMonth, shiftDate, relDay, stamp, pad2, digits,
    phoneDash, initial, clamp,
    get state() { return state; },
    set state(v) { state = v; },
    save, replaceState, clearAll, load, normalize, blank, defaultTemplates,
    toast, openModal, closeModal, confirmBox,
    printDoc, sheet, printHead, printFoot, signBoxes,
    student, klass, teacher, activeStudents, className, studentClassNames, classStudents,
    studentFee, attOf, attByDate, attInMonth, billsInMonth, billOf, billPaid, billLeft,
    monthStats, attendanceStats, todaysClasses, attendStatusText,
    views, acts, render, go, parseHash,
    get current() { return current; },
    titles: TITLES, init
  };
})();

document.addEventListener('DOMContentLoaded', function () {
  window.Plow.init();
});
