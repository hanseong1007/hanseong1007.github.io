/* ═══════════════════════════════════════════════════════════════════
   케어허브 — 뼈대 (자료 보관 · 로그인/PIN · 권한 · 화면 전환 · 공통 도구)
   이 파일은 모든 화면 파일보다 먼저 불립니다.
   ═══════════════════════════════════════════════════════════════════ */
window.Care = (function () {
  'use strict';

  const LS = 'carehub.v1';
  const LS_SESSION = 'carehub.session.v1';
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
  function stampDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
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
  function ageOf(birth) {
    if (!birth) return '';
    const b = new Date(birth + 'T00:00:00');
    if (isNaN(b)) return '';
    const n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
    return a >= 0 && a < 130 ? a : '';
  }
  function daysBetween(a, b) {
    const d1 = new Date(a + 'T00:00:00'), d2 = new Date(b + 'T00:00:00');
    if (isNaN(d1) || isNaN(d2)) return 0;
    return Math.round((d2 - d1) / 86400000);
  }

  /* ───────── 장기요양 2026 기준 (보건복지부 고시) ───────── */
  // 재가급여(복지용구 제외) 월 한도액 — 2026.1.1. 기준
  const GRADES = [
    { key: '1', label: '1등급', limit: 2512900, daily: 93070 },
    { key: '2', label: '2등급', limit: 2331200, daily: 86340 },
    { key: '3', label: '3등급', limit: 1528200, daily: 81540 },
    { key: '4', label: '4등급', limit: 1409700, daily: 81540 },
    { key: '5', label: '5등급', limit: 1208900, daily: 81540 },
    { key: 'cognitive', label: '인지지원', limit: 676320, daily: 0 }
  ];
  // 본인부담률 — 재가 일반 15% / 감경 40%→9% / 감경 60%→6% / 기초수급자 0% · 시설은 20/12/8/0
  const COPAY = [
    { v: 15, label: '일반 15%', facility: 20 },
    { v: 9, label: '감경 40% · 9%', facility: 12 },
    { v: 6, label: '감경 60% · 6%', facility: 8 },
    { v: 0, label: '기초수급자 · 0%', facility: 0 }
  ];
  function gradeOf(key) {
    const k = String(key == null ? '' : key);
    return GRADES.find(g => g.key === k || g.label === k) || GRADES[0];
  }
  function copayOf(v) {
    const n = Number(v);
    return COPAY.find(c => c.v === n) || COPAY[0];
  }
  /** 수급자의 월 한도액·본인부담금 계산 (모드에 따라 재가 / 시설 기준) */
  function calcBenefit(r, mode) {
    const g = gradeOf(r && r.grade);
    const c = copayOf(r && r.copay);
    const m = mode || state.mode;
    if (m === 'nursing' && g.key !== 'cognitive' && g.daily) {
      const month = g.daily * 30;
      const rate = c.facility;
      const copay = Math.round(month * rate / 100);
      return { kind: 'facility', grade: g, limit: month, daily: g.daily, copayRate: rate, copay: copay, insurer: month - copay, note: '2026년 노인요양시설 1일 수가 × 30일 기준 (식비 등 비급여 별도)' };
    }
    const rate = c.v;
    const copay = Math.round(g.limit * rate / 100);
    return { kind: 'home', grade: g, limit: g.limit, daily: 0, copayRate: rate, copay: copay, insurer: g.limit - copay, note: '2026년 재가급여 월 한도액 기준 (복지용구·비급여 별도)' };
  }

  /* ───────── 서비스 모드 3종 ───────── */
  const MODES = {
    visit: { key: 'visit', label: '방문요양', icon: '🏠', sub: '방문 일정과 업무수행일지', services: ['방문요양', '방문목욕', '방문간호'], visitWord: '방문', unit: '건' },
    daycare: { key: 'daycare', label: '주야간보호', icon: '☀️', sub: '등·하원과 일일 기록', services: ['주야간보호', '치매전담실'], visitWord: '등원', unit: '명' },
    nursing: { key: 'nursing', label: '요양원', icon: '🏥', sub: '재원 현황과 간호·요양 기록', services: ['요양원(시설)', '간호·요양', '치료실'], visitWord: '근무', unit: '명' }
  };
  function mode() { return MODES[state.mode] || MODES.visit; }

  /* ───────── 직원 역할 · 권한 ───────── */
  const ROLES = {
    manager: { key: 'manager', label: '관리자', icon: '👑' },
    social: { key: 'social', label: '사회복지사', icon: '🧑‍💼' },
    caregiver: { key: 'caregiver', label: '요양보호사', icon: '🧑‍⚕️' },
    viewer: { key: 'viewer', label: '조회 전용', icon: '👀' }
  };
  const PERMS = {
    writeLog: ['manager', 'social', 'caregiver'],
    writeVital: ['manager', 'social', 'caregiver'],
    manageResident: ['manager', 'social'],
    manageSchedule: ['manager', 'social', 'caregiver'],
    manageEval: ['manager', 'social'],
    manageMeeting: ['manager', 'social'],
    manageStaff: ['manager'],
    settings: ['manager']
  };

  /* ───────── 기관평가 체크리스트 기본 문항 ───────── */
  const EVAL_CATS = [
    { key: 'oper', name: '기관 운영·인력관리', items: [
      '장기요양기관 지정 기준과 시설·인력 기준을 갖추고 있다.',
      '종사자 채용·배치·자격 관리 대장을 최신으로 유지하고 있다.',
      '연간 사업계획과 예산을 수립하고 운영 결과를 점검하였다.',
      '기관 운영 규정(취업규칙·급여제공 지침 등)을 비치하고 있다.'
    ] },
    { key: 'rights', name: '수급자 권리·인권보호', items: [
      '수급자 권리 및 인권 보호 교육을 연 1회 이상 실시하였다.',
      '학대·방임 예방 점검을 정기적으로 실시하고 기록하였다.',
      '수급자·보호자의 고충 처리 절차를 마련하고 운영하였다.',
      '개인정보 보호 및 사진·영상 촬영 동의서를 받고 있다.'
    ] },
    { key: 'plan', name: '급여제공 계획·과정', items: [
      '수급자별 급여제공계획서를 기한 내에 수립·통보하였다.',
      '수급자 욕구와 기능 상태를 반영해 급여를 제공하고 있다.',
      '급여제공계획 변경 시 30일 이내 반영하고 기록하였다.',
      '보호자와 정기적으로 소통하고 상담 기록을 남기고 있다.'
    ] },
    { key: 'result', name: '급여제공 결과·질 관리', items: [
      '급여제공일지(업무수행일지)를 방문·등원일마다 작성하고 있다.',
      '급여제공기록지(요양·간호·식단·물리치료)를 빠짐없이 기록하고 있다.',
      '수급자별 위험도 평가(낙상·욕창)를 정기적으로 갱신하고 있다.',
      '서비스 만족도 조사를 실시하고 개선 계획을 세웠다.'
    ] },
    { key: 'safety', name: '안전·감염관리', items: [
      '낙상·화재 등 비상 상황 대응 매뉴얼을 갖추고 교육하였다.',
      '감염병 예방 및 소독·청결 관리 일지를 작성하고 있다.',
      '투약·응급상황 대처 절차를 숙지하고 있다.',
      '응급 연락망과 비상물품을 정기적으로 점검하였다.'
    ] },
    { key: 'hygiene', name: '영양·위생관리', items: [
      '식단표를 작성하고 식재료 원산지·보관을 관리하고 있다.',
      '조리실·식기 위생 점검을 정기적으로 실시하였다.',
      '수급자 식사량과 수분 섭취를 관찰하고 기록하였다.'
    ] },
    { key: 'record', name: '기록·정보관리', items: [
      '급여 제공 자료를 3년 이상 보관하고 있다.',
      '개인정보 및 민감정보를 안전하게 보관·파기하고 있다.',
      '급여비용 청구 자료를 점검하고 정확히 제출하였다.'
    ] },
    { key: 'staff', name: '종사자 교육·처우', items: [
      '종사자 연간 필수 교육(인권·감염·응급 등)을 이수하였다.',
      '종사자 건강검진과 인권 보호 서약을 받고 있다.',
      '직원 고충 처리 및 소통 창구를 운영하고 있다.'
    ] },
    { key: 'talk', name: '민원·소통', items: [
      '민원 접수·처리 대장을 운영하고 있다.',
      '수급자·보호자에게 기관 운영 정보를 공개하고 있다.',
      '정기 운영회의를 열고 회의록을 작성하였다.'
    ] },
    { key: 'facility', name: '시설·환경', items: [
      '실내·외 안전 점검(손잡이·미끄럼 방지·조명)을 실시하였다.',
      '냉·난방 및 환기 상태를 적정하게 유지하고 있다.',
      '비상구·소화기 위치를 표시하고 점검하였다.'
    ] }
  ];
  function defaultEvalItems() {
    const out = [];
    EVAL_CATS.forEach(c => {
      c.items.forEach((t, i) => out.push({ id: 'ev_' + c.key + '_' + i, cat: c.key, text: t, checked: false, note: '', upd: 1 }));
    });
    return out;
  }

  /* ───────── 자료 ───────── */
  function blank() {
    return {
      v: 1,
      org: { name: '우리 요양기관', code: '', owner: '', phone: '', address: '' },
      mode: 'visit',
      staff: [], residents: [], schedules: [], logs: [], records: [], vitals: [], plans: [], risks: [], meetings: [],
      eval: { date: '', items: defaultEvalItems() },
      settings: { demo: false, geminiKey: '', sign: true, sign1: '담당자', sign2: '시설장', lastBackup: 0 },
      trash: { staff: {}, resident: {}, schedule: {}, log: {}, record: {}, vital: {}, plan: {}, risk: {}, meeting: {} },
      savedAt: 0
    };
  }
  const ARRAYS = ['staff', 'residents', 'schedules', 'logs', 'records', 'vitals', 'plans', 'risks', 'meetings'];
  const TRASH_KEYS = ['staff', 'resident', 'schedule', 'log', 'record', 'vital', 'plan', 'risk', 'meeting'];

  function normalize(s) {
    const base = blank();
    const out = Object.assign({}, base, s || {});
    out.org = Object.assign({}, base.org, (s && s.org) || {});
    out.settings = Object.assign({}, base.settings, (s && s.settings) || {});
    out.mode = MODES[out.mode] ? out.mode : 'visit';
    ARRAYS.forEach(k => { if (!Array.isArray(out[k])) out[k] = []; });
    out.eval = out.eval && typeof out.eval === 'object' ? out.eval : base.eval;
    if (!Array.isArray(out.eval.items) || !out.eval.items.length) out.eval.items = defaultEvalItems();
    // 새 기본 문항이 추가됐으면 합친다
    const have = {};
    out.eval.items.forEach(it => { if (it && it.id) have[it.id] = true; });
    defaultEvalItems().forEach(it => { if (!have[it.id]) out.eval.items.push(it); });
    out.trash = out.trash && typeof out.trash === 'object' ? out.trash : {};
    TRASH_KEYS.forEach(k => { out.trash[k] = out.trash[k] && typeof out.trash[k] === 'object' ? out.trash[k] : {}; });
    return out;
  }

  let state = blank();
  function load() {
    try {
      const raw = localStorage.getItem(LS);
      if (!raw) { state = blank(); return false; }
      state = normalize(JSON.parse(raw));
      return true;
    } catch (e) { state = blank(); return false; }
  }
  function save(opts) {
    state.savedAt = Date.now();
    try { localStorage.setItem(LS, JSON.stringify(state)); }
    catch (e) { toast('이 기기에 저장하지 못했습니다 — 저장 공간을 확인해 주세요', 'err'); }
    if (window.CareSync && !(opts && opts.noSync)) window.CareSync.onLocalSave();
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
  /** 기록 하나를 지우면 trash 에 시각을 남긴다(기기끼리 합칠 때 지운 것이 되살아나지 않게) */
  function tomb(kind, id) {
    if (!state.trash[kind]) state.trash[kind] = {};
    state.trash[kind][id] = Date.now();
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
    if (modalOnOpen) { try { modalOnOpen(host); } catch (e) { console.warn(e); } }
    const first = $('input:not([type=checkbox]),textarea,select', host);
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
    root.innerHTML = html;
    setTimeout(() => {
      try { window.print(); }
      catch (e) { toast('인쇄 창을 열지 못했습니다', 'err'); }
    }, 60);
  }
  function sheet(inner) { return '<div class="sheet">' + inner + '</div>'; }
  function printHead(title, sub, right) {
    const o = state.org;
    return '<div class="p-head"><div><div class="ttl">' + esc(title) + '</div>'
      + '<div class="meta">' + (sub ? esc(sub) : '') + '</div></div>'
      + '<div class="right">' + (right || esc(o.name || '케어허브') + '<br>' + esc(o.phone || '')) + '</div></div>';
  }
  function printFoot(page) {
    return '<div class="p-foot"><span>' + esc(state.org.name || '케어허브') + (state.org.owner ? ' · ' + esc(state.org.owner) : '') + '</span><span>' + esc(page || '') + '</span></div>';
  }
  function signBoxes(a, b) {
    if (!state.settings.sign) return '';
    return '<div class="p-sign">'
      + '<div class="box"><span class="lb">' + esc(a || state.settings.sign1 || '담당자') + '</span><span class="sg">(서명)</span></div>'
      + '<div class="box"><span class="lb">' + esc(b || state.settings.sign2 || '시설장') + '</span><span class="sg">(서명)</span></div>'
      + '</div>';
  }

  /* ───────── 자료 조회 도구 ───────── */
  function resident(id) { return state.residents.find(r => r.id === id) || null; }
  function staffOf(id) { return state.staff.find(s => s.id === id) || null; }
  function activeResidents() { return state.residents.filter(r => r.status !== '종결'); }
  function activeStaff() { return state.staff.filter(s => s.active !== false); }
  function residentName(id) { const r = resident(id); return r ? r.name : '(삭제됨)'; }
  function staffName(id) { const s = staffOf(id); return s ? s.name : '(삭제됨)'; }
  function gradeLabel(r) { return gradeOf(r && r.grade).label; }
  function logOf(residentId, date) { return state.logs.find(l => l.residentId === residentId && l.date === date) || null; }
  function recordOf(residentId, date) { return state.records.find(l => l.residentId === residentId && l.date === date) || null; }
  function logsOf(residentId) { return state.logs.filter(l => l.residentId === residentId).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || '')))); }
  function vitalsOf(residentId) { return state.vitals.filter(v => v.residentId === residentId).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || '')))); }
  function schedulesOn(date) {
    return state.schedules.filter(s => s.date === date).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
  }
  function schedulesOfResident(residentId, date) {
    return state.schedules.filter(s => s.residentId === residentId && (!date || s.date === date));
  }
  function plansOf(residentId) { return state.plans.filter(p => p.residentId === residentId).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); }
  function latestPlan(residentId) { return plansOf(residentId)[0] || null; }
  function risksOf(residentId) { return state.risks.filter(p => p.residentId === residentId).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); }
  function latestRisk(residentId) { return risksOf(residentId)[0] || null; }

  /* ───────── 계정 · 로그인 (직원별 PIN) ───────── */
  let me = null;
  let authPick = '';
  let pinBuf = '';
  let pinMsg = '';
  let pinShake = false;

  function hashPin(pin) {
    let h = 5381;
    const s = 'carehub:' + String(pin || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return 'p' + h.toString(16);
  }
  function loadSession() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_SESSION) || '{}') || {};
      const s = staffOf(o.staffId);
      me = (s && s.active !== false) ? s : null;
    } catch (e) { me = null; }
  }
  function saveSession() {
    try { localStorage.setItem(LS_SESSION, JSON.stringify({ staffId: me ? me.id : '', at: Date.now() })); } catch (e) { }
  }
  function currentUser() { return me; }
  function loginAs(staff) {
    me = staff; saveSession();
    authPick = ''; pinBuf = ''; pinMsg = ''; pinShake = false;
    const auth = $('#authScreen'); if (auth) { auth.hidden = true; auth.innerHTML = ''; }
    const app = $('#app'); if (app) app.hidden = false;
    if (location.hash !== '#/home') location.hash = '#/home';
    render();
    if (window.CareSync && window.CareSync.onLogin) window.CareSync.onLogin();
  }
  function logout(msg) {
    me = null; authPick = ''; pinBuf = ''; pinMsg = '';
    try { localStorage.removeItem(LS_SESSION); } catch (e) { }
    closeModal();
    renderAuth();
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

  function renderAuth() {
    const auth = $('#authScreen'), app = $('#app');
    if (!auth || !app) return;
    if (me) { auth.hidden = true; auth.innerHTML = ''; app.hidden = false; return; }
    app.hidden = true; auth.hidden = false;

    /* 처음 설정 — 직원이 아무도 없을 때 */
    if (!state.staff.length) {
      auth.innerHTML = '<div class="auth-card" id="authCard">'
        + '<div class="a-logo">💚</div>'
        + '<h1>케어허브 시작하기</h1>'
        + '<p class="a-sub">방문요양·주야간보호·요양원 AI 관리<br>기관 이름과 관리자 PIN을 정해 주세요.</p>'
        + '<label class="field"><span>기관 이름</span><input id="obOrg" type="text" placeholder="예) 행복재가요양센터" value="' + esc(state.org.name === '우리 요양기관' ? '' : state.org.name) + '"></label>'
        + '<div class="form-grid" style="margin-bottom:10px">'
        + '<label class="field"><span>관리자 이름</span><input id="obName" type="text" placeholder="예) 김기관" autocomplete="off"></label>'
        + '<label class="field"><span>직함 (선택)</span><input id="obTitle" type="text" placeholder="예) 시설장" autocomplete="off"></label>'
        + '</div>'
        + '<div class="form-grid" style="margin-bottom:12px">'
        + '<label class="field"><span>PIN 4자리</span><input id="obPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
        + '<label class="field"><span>PIN 확인</span><input id="obPin2" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
        + '</div>'
        + '<button class="btn primary block" type="button" data-aact="onboard">시작하기</button>'
        + '<p class="hint" style="margin-top:10px; text-align:center">직원마다 PIN을 따로 만들 수 있고, 언제든 직원 관리에서 추가·변경할 수 있어요.<br>자료는 이 기기에 저장되고 구글 시트에는 암호로 잠가 올라갑니다.</p>'
        + '</div>';
      return;
    }

    /* 직원 선택 */
    if (!authPick) {
      const list = activeStaff();
      auth.innerHTML = '<div class="auth-card" id="authCard">'
        + '<div class="a-logo">💚</div>'
        + '<h1>' + esc(state.org.name || '케어허브') + '</h1>'
        + '<p class="a-sub">사용할 직원을 고르고 PIN을 입력해 주세요.</p>'
        + (list.length
          ? '<div class="staff-pick">' + list.map(s => {
            const rl = ROLES[s.role] || ROLES.caregiver;
            return '<button type="button" data-aact="pick" data-id="' + esc(s.id) + '"><span class="avatar">' + esc(initial(s.name)) + '</span><span><span class="nm">' + esc(s.name) + '</span><br><span class="rl">' + rl.icon + ' ' + esc(rl.label) + (s.pinHash ? '' : ' · PIN 미설정') + '</span></span></button>';
          }).join('') + '</div>'
          : '<div class="empty">등록된 직원이 없습니다</div>')
        + '<p class="hint" style="text-align:center">PIN을 잊었다면 관리자 계정에서 [직원] → 직원 수정 → PIN 재설정을 해 주세요.</p>'
        + '</div>';
      return;
    }

    /* PIN 입력 키패드 */
    const s = staffOf(authPick);
    if (!s) { authPick = ''; renderAuth(); return; }
    const rl = ROLES[s.role] || ROLES.caregiver;
    const dots = [0, 1, 2, 3].map(i => '<i class="' + (i < pinBuf.length ? 'f' : '') + '"></i>').join('');
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'clr'];
    auth.innerHTML = '<div class="auth-card' + (pinShake ? ' shake' : '') + '" id="authCard">'
      + '<div class="pin-head"><div class="a-logo" style="margin-bottom:8px">' + esc(initial(s.name)) + '</div>'
      + '<div class="who">' + esc(s.name) + '</div><div class="rl">' + rl.icon + ' ' + esc(rl.label) + '</div></div>'
      + '<div class="pin-dots" id="pinDots" aria-label="PIN 입력">' + dots + '</div>'
      + (s.pinHash ? '' : '<div class="alert err" style="justify-content:center">아직 PIN이 없어요. 관리자로 들어가 [관리 → 직원]에서 PIN을 만들어 주세요.</div>')
      + '<div class="pin-pad">' + keys.map(k =>
        k === 'back' ? '<button type="button" class="fn" data-aact="key" data-k="back" aria-label="지우기">⌫</button>'
          : k === 'clr' ? '<button type="button" class="fn" data-aact="key" data-k="clr">전체지움</button>'
            : '<button type="button" data-aact="key" data-k="' + k + '">' + k + '</button>').join('') + '</div>'
      + '<div class="pin-msg" id="pinMsg" aria-live="polite">' + esc(pinMsg) + '</div>'
      + '<button class="btn ghost block" type="button" data-aact="pickback">← 다른 직원 고르기</button>'
      + '</div>';
  }

  function authAct(action, el) {
    if (action === 'onboard') {
      const org = (($('#obOrg') || {}).value || '').trim() || '우리 요양기관';
      const name = (($('#obName') || {}).value || '').trim() || '관리자';
      const title = (($('#obTitle') || {}).value || '').trim();
      const pin = digits(($('#obPin') || {}).value || '');
      const pin2 = digits(($('#obPin2') || {}).value || '');
      if (pin.length !== 4) { toast('PIN 4자리를 숫자로 입력해 주세요', 'err'); return; }
      if (pin !== pin2) { toast('PIN이 서로 달라요. 다시 확인해 주세요', 'err'); return; }
      state.org.name = org;
      const staff = {
        id: uid('st'), name: name, title: title, role: 'manager', phone: '', cert: '',
        pinHash: hashPin(pin), active: true, demo: false, upd: Date.now()
      };
      state.staff.push(staff);
      save();
      loginAs(staff);
      toast('환영합니다! ' + name + ' 관리자님', 'ok');
      return;
    }
    if (action === 'pick') {
      authPick = el.getAttribute('data-id') || ''; pinBuf = ''; pinMsg = ''; pinShake = false; renderAuth(); return;
    }
    if (action === 'pickback') { authPick = ''; pinBuf = ''; pinMsg = ''; pinShake = false; renderAuth(); return; }
    if (action === 'key') {
      const k = el.getAttribute('data-k');
      if (k === 'back') pinBuf = pinBuf.slice(0, -1);
      else if (k === 'clr') pinBuf = '';
      else if (pinBuf.length < 4) pinBuf += k;
      pinMsg = '';
      const s = staffOf(authPick);
      if (pinBuf.length === 4) {
        if (s && s.pinHash === hashPin(pinBuf)) { loginAs(s); return; }
        pinMsg = 'PIN이 맞지 않아요'; pinBuf = ''; pinShake = true;
        setTimeout(() => { pinShake = false; }, 350);
      }
      renderAuth();
    }
  }

  /* ───────── 화면 전환 ───────── */
  const views = {};
  const acts = {};
  let current = 'home';
  const TITLES = { home: '홈', journal: '일지·서류', vitals: '바이탈', people: '수급자·직원·일정', eval: '기관평가·회의록', settings: '설정' };
  function parseHash() {
    const h = String(location.hash || '#/home').replace(/^#\/?/, '');
    const parts = h.split('?')[0].split('/').filter(Boolean);
    return { name: parts[0] || 'home', arg: decodeURIComponent(parts[1] || ''), query: Object.fromEntries(new URLSearchParams(h.split('?')[1] || '')) };
  }
  function render() {
    if (!me) { renderAuth(); return; }
    const r = parseHash();
    const name = views[r.name] ? r.name : 'home';
    current = name;
    const main = $('#main');
    if (!main) return;
    setNav(name);
    const brandSub = $('#brandSub');
    if (brandSub) {
      const parts = [state.org.name || '케어허브'];
      const cnt = activeResidents().length;
      if (cnt) parts.push('수급자 ' + cnt + '명');
      brandSub.textContent = parts.join(' · ');
    }
    const bs = $('#brandTitle'); if (bs) bs.textContent = '케어허브';
    $$('#modeSwitch button').forEach(b => {
      const on = b.getAttribute('data-mode') === state.mode;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    try {
      main.innerHTML = '<div class="view">' + views[name](r.arg, r.query) + '</div>';
      autoGrow(main);
      window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      main.innerHTML = '<div class="view"><div class="card"><div class="empty"><span class="big">😥</span>화면을 그리지 못했습니다.<br><span class="tiny">' + esc(e.message || e) + '</span></div><button class="btn primary block" data-act="app.reload">다시 불러오기</button></div></div>';
    }
    document.dispatchEvent(new CustomEvent('care:rendered', { detail: { name } }));
  }
  function go(path) {
    const h = '#' + (String(path).startsWith('/') ? path : '/' + path);
    if (location.hash === h) render(); else location.hash = h;
  }
  function setNav(name) {
    const group = name === 'settings' ? '' : name;
    $$('#tabbar a').forEach(a => a.classList.toggle('on', a.getAttribute('data-nav') === group));
  }

  /* ───────── 클릭 한 곳에서 처리 ───────── */
  function bindGlobal() {
    document.addEventListener('click', ev => {
      const ael = ev.target.closest && ev.target.closest('[data-aact]');
      if (ael) { authAct(ael.getAttribute('data-aact'), ael, ev); ev.preventDefault(); return; }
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
    document.addEventListener('input', ev => {
      const t = ev.target;
      if (t && t.tagName === 'TEXTAREA' && t.closest && t.closest('.doc-paper')) autoGrow(t);
    });
    document.addEventListener('change', ev => {
      const cel = ev.target.closest && ev.target.closest('[data-change]');
      if (cel) { const act = cel.getAttribute('data-change'); if (acts[act]) acts[act](cel, ev); }
    });
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        const host = $('#modalHost');
        if (host && !host.hidden) closeModal();
        return;
      }
      if (ev.key === 'Enter') {
        const f = document.activeElement;
        if (f && f.id === 'obPin2') { const b = document.querySelector('[data-aact="onboard"]'); if (b) b.click(); }
      }
      // PIN 화면에서 숫자 키 입력
      if (!me && authPick && /^[0-9]$/.test(ev.key)) {
        const btn = document.querySelector('[data-aact="key"][data-k="' + ev.key + '"]');
        if (btn) btn.click();
      }
      if (!me && authPick && ev.key === 'Backspace') {
        const btn = document.querySelector('[data-aact="key"][data-k="back"]');
        if (btn) { btn.click(); ev.preventDefault(); }
      }
    });
    window.addEventListener('hashchange', () => { closeModal(); render(); });
    const host = $('#modalHost');
    if (host) host.addEventListener('click', ev => { if (ev.target === host) closeModal(); });
    const lockBtn = $('#btnLock');
    if (lockBtn) lockBtn.addEventListener('click', () => logout('화면을 잠갔습니다'));
    const setBtn = $('#btnSettings');
    if (setBtn) setBtn.addEventListener('click', () => go('/settings'));
  }

  /* ───────── 공통 동작 ───────── */
  acts['modal.close'] = () => closeModal();
  acts['app.reload'] = () => location.reload();
  acts['app.settings'] = () => go('/settings');
  acts['mode.set'] = (el) => {
    const m = el.getAttribute('data-mode');
    if (!MODES[m] || state.mode === m) return;
    state.mode = m; save(); render();
    toast(MODES[m].icon + ' ' + MODES[m].label + ' 모드로 바꿨습니다');
  };

  /* ───────── 긴 글 상자 높이 자동 맞춤 ───────── */
  function autoGrow(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.doc-paper textarea').forEach(t => {
      try { t.style.height = 'auto'; t.style.height = Math.max(36, t.scrollHeight + 2) + 'px'; } catch (e) { }
    });
  }

  /* ───────── 앱 시작 ───────── */
  let started = false;
  function init() {
    if (started) return;
    started = true;
    load();
    bindGlobal();
    loadSession();
    if (me) { const app = $('#app'); if (app) app.hidden = false; const a = $('#authScreen'); if (a) a.hidden = true; render(); }
    else renderAuth();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return {
    LS, $, $$, esc, num, comma, money, uid, ymd, ym, hm, today, thisMonth, DOW, dow, dowNo,
    dateLabel, dateLong, dotDate, monthLabel, daysInMonth, addMonth, shiftDate, relDay, stamp, stampDate, pad2, digits,
    phoneDash, initial, clamp, ageOf, daysBetween,
    GRADES, COPAY, gradeOf, copayOf, calcBenefit, MODES, mode, ROLES, PERMS, EVAL_CATS, defaultEvalItems,
    get state() { return state; },
    set state(v) { state = v; },
    save, replaceState, clearAll, load, normalize, blank, tomb,
    toast, openModal, closeModal, confirmBox,
    printDoc, sheet, printHead, printFoot, signBoxes,
    resident, staffOf, activeResidents, activeStaff, residentName, staffName, gradeLabel,
    logOf, logsOf, recordOf, vitalsOf, schedulesOn, schedulesOfResident, plansOf, latestPlan, risksOf, latestRisk,
    currentUser, hashPin, loginAs, logout, can, need, renderAuth,
    views, acts, render, go, parseHash,
    get current() { return current; },
    titles: TITLES, init
  };
})();
