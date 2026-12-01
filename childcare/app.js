/* 보육교사 업무 — 앱 본체 (로그인·라우터·홈·보육일지·관리자) */
const App = {
  view: "home",
  params: {},
  settings: {},
  children: [],
  journal: null,
  auth: null,
  offline: false,
  lastActive: Date.now(),
  lockTimer: null,
  locked: false
};

/* ------------------------------ 작은 도구 ------------------------------ */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function nl2br(s) { return esc(s).replace(/\n/g, "<br>"); }
let toastT = null;
function toast(msg, ms) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, ms || 2200);
}
function modal(title, bodyHtml, footHtml, opts) {
  const root = $("#modal-root");
  root.innerHTML = '<div class="modal" data-modal="1"><div class="modal-box" role="dialog" aria-modal="true">' +
    '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="icon-btn" data-act="modal-close" aria-label="닫기">✕</button></div>' +
    '<div class="modal-body">' + bodyHtml + '</div>' +
    (footHtml === null ? "" : '<div class="modal-foot">' + (footHtml || '<button class="btn" data-act="modal-close">닫기</button>') + '</div>') +
    '</div></div>';
  const box = root.querySelector(".modal");
  box.addEventListener("click", (e) => { if (e.target === box) closeModal(); });
  setTimeout(() => { const f = box.querySelector("input,textarea,select"); if (f) f.focus(); }, 60);
  if (opts && opts.after) opts.after(box);
  return box;
}
function closeModal() { $("#modal-root").innerHTML = ""; }
function confirmDlg(title, msg, okLabel) {
  return new Promise((resolve) => {
    const box = modal(title, '<p style="margin:0;white-space:pre-wrap">' + esc(msg) + "</p>",
      '<button class="btn" data-act="cf-no">취소</button><button class="btn primary" data-act="cf-yes">' + esc(okLabel || "확인") + "</button>");
    box.querySelector('[data-act="cf-yes"]').onclick = () => { closeModal(); resolve(true); };
    box.querySelector('[data-act="cf-no"]').onclick = () => { closeModal(); resolve(false); };
  });
}
function fmtDate(s) {
  if (!s) return "";
  const p = String(s).split("-");
  if (p.length < 3) return s;
  return p[0] + "." + p[1] + "." + p[2];
}
function fmtWhen(ts) {
  if (!ts) return "";
  const d = new Date(Number(ts));
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hh = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  return sameDay ? "오늘 " + hh : (d.getMonth() + 1) + "/" + d.getDate() + " " + hh;
}
function todayStr() { return ymd(new Date()); }

/* ------------------------------ 상태 표시 ------------------------------ */
function setSyncChip(state, text) {
  const chip = $("#sync-chip"), t = $("#sync-text");
  if (!chip) return;
  chip.className = "sync-chip" + (state === "err" ? " err" : state === "busy" ? " busy" : state === "pending" ? " warn" : "");
  t.textContent = text || (state === "ok" ? "동기화됨" : state === "busy" ? "동기화 중" : state === "pending" ? "저장 대기" : "오프라인");
}
function updateSyncLabel() {
  if (App.offline) setSyncChip("err", "오프라인 저장");
  else if (Sync.queue.length) setSyncChip("pending", "저장 대기 " + Sync.queue.length);
  else if (Sync.busy) setSyncChip("busy", "동기화 중");
  else setSyncChip(Sync.lastError ? "err" : "ok", Sync.lastError ? "동기화 지연" : "동기화됨");
}

/* ------------------------------ 설정 ------------------------------ */
function getSettings() {
  const s = Sync.getPayload("app:settings", null);
  return Object.assign({}, DEFAULT_SETTINGS, s || {});
}
function saveSettings(patch) {
  const next = Object.assign({}, getSettings(), patch || {});
  Sync.save("app:settings", "settings", next);
  App.settings = next;
  updateBrand();
  return next;
}
function updateBrand() {
  const s = App.settings || {};
  $("#brand-sub").textContent = (s.className || "달님반") + " · " + (s.ageLabel || "만1세");
  $("#login-sub").textContent = (s.className || "달님반") + " · " + (s.ageLabel || "만1세");
  document.title = "보육교사 업무 · " + (s.className || "달님반");
}

/* ------------------------------ 원아 ------------------------------ */
function getChildren() {
  const p = Sync.getPayload("app:children", null);
  return (p && Array.isArray(p.list)) ? p.list : [];
}
function saveChildren(list) {
  App.children = list;
  Sync.save("app:children", "children", { list: list });
}
function childById(id) { return getChildren().find((c) => c.id === id) || null; }
function childName(id, fallback) { const c = childById(id); return c ? c.name : (fallback || ""); }

/* ------------------------------ 라우터 ------------------------------ */
function parseHash() {
  const raw = (location.hash || "#/home").replace(/^#\/?/, "");
  const parts = raw.split("/").filter(Boolean);
  return { view: parts[0] || "home", params: parts.slice(1).map(decodeURIComponent) };
}
function go(path) { location.hash = path; }
function onRoute() {
  const r = parseHash();
  App.view = r.view;
  App.params = r.params;
  if (App.view === "admin" && !(App.auth && App.auth.role === "admin")) App.view = "home";
  render();
  window.scrollTo({ top: 0 });
  highlightNav();
}
function highlightNav() {
  $$(".nav-item,.tabbar a").forEach((a) => a.classList.toggle("active", a.dataset.nav === App.view));
}

function render() {
  const main = $("#main");
  if (!App.auth) return;
  Undo.detach();          /* 편집 화면이 스스로 다시 붙는다 */
  let html = "";
  try {
    switch (App.view) {
      case "journal": html = renderJournal(); break;
      case "monthly": html = renderMonthly(); break;
      case "consult": html = renderConsult(); break;
      case "observe": html = renderObserve(); break;
      case "health": html = renderHealth(); break;
      case "children": html = renderChildren(); break;
      case "search": html = renderSearch(); break;
      case "admin": html = renderAdmin(); break;
      default: html = renderHome();
    }
  } catch (e) {
    console.error(e);
    html = '<div class="card"><h3>화면을 그리지 못했습니다</h3><p class="muted">' + esc(String(e && e.message || e)) + "</p>" +
      '<button class="btn" data-act="reload">다시 열기</button></div>';
  }
  main.innerHTML = html;
  if (App.view === "journal") bindJournalEvents();  if (App.view === "monthly") bindMonthlyEvents();
  if (App.view === "health") bindHealthEvents();
  if (App.view === "consult" || App.view === "observe") bindDocFormEvents();
  if (App.view === "admin") bindAdminEvents();
  if (App.view === "children") bindChildrenEvents();
  if (App.view === "search") bindSearchEvents();
  if (App.view === "health") { if ((App.params[1] || "day") === "edu") bindEduEvents(); }
  if (App.pendingFocus) { focusField(App.pendingFocus); App.pendingFocus = null; }
  Undo.ui();
}

function focusField(f) {
  const el = $('[data-f="' + f + '"]');
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  setTimeout(() => {
    if (el.tagName === "TEXTAREA") { el.focus(); }
    else { el.focus(); const r = document.createRange(); r.selectNodeContents(el); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    const old = el.style.background;
    el.style.background = "#fff6d8";
    setTimeout(() => { el.style.background = old; }, 2200);
  }, 260);
}

/* 되돌리기·다시 실행 버튼 묶음 — 모든 편집 화면에서 같은 모양으로 쓴다 */
function undoButtons(size) {
  const s = size || "sm";
  return '<button type="button" class="btn ' + s + ' undo-btn ' + (Undo.canUndo() ? "" : "is-off") + '" data-act="undo"' +
      (Undo.canUndo() ? "" : " disabled") + ' title="되돌리기 · Ctrl+Z" aria-label="되돌리기">↩️ 되돌리기<span class="undo-n">' +
      (Undo.depth() ? String(Undo.depth()) : "") + '</span></button>' +
    '<button type="button" class="btn ' + s + ' undo-btn ' + (Undo.canRedo() ? "" : "is-off") + '" data-act="redo"' +
      (Undo.canRedo() ? "" : " disabled") + ' title="다시 실행 · Ctrl+Y" aria-label="다시 실행">↪️ 다시 실행<span class="undo-n">' +
      (Undo.ahead() ? String(Undo.ahead()) : "") + '</span></button>' +
    '<button type="button" class="btn ' + s + ' ghost undo-base ' + (Undo.canUndo() ? "" : "is-off") + '" data-act="undo-base"' +
      (Undo.canUndo() ? "" : " disabled") + ' title="이 문서를 열었을 때(수정 전 원본)로 한 번에 되돌립니다">⟲ 처음 상태로</button>';
}

/* ------------------------------ 홈 ------------------------------ */
function renderHome() {
  const s = getSettings();
  const kids = getChildren();
  const today = todayStr();
  const wi = weekInfo(today);
  const jkey = "journal:" + wi.key;
  const jdoc = Sync.getDoc(jkey);
  const monthKey = today.slice(0, 7);
  const consults = listDocs("consult");
  const observes = listDocs("observe");
  const meds = listDocs("health");
  const thisMonthConsults = consults.filter((x) => String(x.payload.date || "").slice(0, 7) === monthKey);
  const thisMonthObserves = observes.filter((x) => String(x.payload.date || "").slice(0, 7) === monthKey);
  const edu = Sync.getPayload("edu:" + wi.year, null) || {};
  const items = EDU_ITEMS.filter((it) => edu.items && edu.items[it.k] && edu.items[it.k].done);
  const birthdays = kids.filter((k) => k.birth && String(k.birth).slice(5, 7) === monthKey.slice(5, 7));
  const now = new Date();
  const hourKo = now.getHours() < 12 ? "오전" : now.getHours() < 18 ? "오후" : "저녁";

  let journalCard;
  if (!jdoc || !jdoc.payload) {
    journalCard = '<div class="row" style="margin-top:8px"><button class="btn primary" data-act="home-new-journal">이번 주 보육일지 시작</button>' +
      '<button class="btn" data-act="home-copy-journal">지난 주 틀 불러오기</button></div>';
  } else {
    const p = jdoc.payload;
    const filled = (p.slots || []).filter((x) => String(x || "").trim()).length;
    const evs = (p.eval || []).filter((x) => String(x || "").trim()).length;
    journalCard = '<div class="row" style="gap:16px;margin-top:6px">' +
      '<div><div class="muted" style="font-size:12px">주제</div><b>' + esc(p.subject || "—") + '</b></div>' +
      '<div><div class="muted" style="font-size:12px">소주제</div><b>' + esc(p.subSubject || "—") + '</b></div>' +
      '<div><div class="muted" style="font-size:12px">활동 기록</div><b>' + filled + '/10</b></div>' +
      '<div><div class="muted" style="font-size:12px">평가</div><b>' + evs + '/5</b></div></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn primary" data-act="home-open-journal">이어서 작성</button>' +
      '<button class="btn" data-act="home-print-journal">인쇄</button></div>';
  }

  return '' +
    '<div class="page-head"><div><h2>안녕하세요, ' + esc((App.auth && App.auth.name) || "") + ' 선생님 🌷</h2>' +
    '<div class="sub">' + esc(s.center || "덕신어린이집") + " · " + esc(s.className) + " · " + esc(s.ageLabel) +
    " · " + now.getFullYear() + "년 " + (now.getMonth() + 1) + "월 " + now.getDate() + "일 (" + DAY_KO[(now.getDay() + 6) % 7] + ") " + hourKo + '</div></div></div>' +

    '<div class="grid c4" style="margin-bottom:14px">' +
      '<div class="stat"><div class="k">원아</div><div class="v">' + kids.length + '<small>명</small></div></div>' +
      '<div class="stat"><div class="k">이번 달 상담</div><div class="v">' + thisMonthConsults.length + '<small>건</small></div></div>' +
      '<div class="stat"><div class="k">이번 달 관찰</div><div class="v">' + thisMonthObserves.length + '<small>건</small></div></div>' +
      '<div class="stat"><div class="k">법정의무교육</div><div class="v">' + items.length + '<small>/' + EDU_ITEMS.length + '</small></div></div>' +
    '</div>' +

    '<div class="card"><h3>📋 이번 주 보육일지 <span class="tag gray">' + wi.year + "년 " + wi.month + "월 " + wi.week + '주</span></h3>' +
      '<div class="muted" style="font-size:12.5px;margin-bottom:6px">' + esc(periodText(wi)) + '</div>' + journalCard + '</div>' +

    '<div class="grid c2" style="margin-top:14px">' +
      '<div class="card"><h3>💬 최근 상담일지</h3>' + recentList(consults, (p) => (p.childName || "원아") + " · " + fmtDate(p.date), (p) => p.type || "", "consult") + '</div>' +
      '<div class="card"><h3>🔍 최근 관찰일지</h3>' + recentList(observes, (p) => (p.childName || "원아") + " · " + fmtDate(p.date), (p) => p.area || "", "observe") + '</div>' +
    '</div>' +

    '<div class="card" style="margin-top:14px"><h3>🏅 법정의무교육 이수 현황 (' + wi.year + '년)</h3>' +
      '<div class="row">' + EDU_ITEMS.map((it) => {
        const d = edu.items && edu.items[it.k];
        const done = d && d.done;
        return '<span class="tag ' + (done ? "" : "peach") + '">' + (done ? "✅ " : "⬜ ") + esc(it.label) + (done && d.date ? " (" + esc(fmtDate(d.date)) + ")" : "") + '</span>';
      }).join("") + '</div>' +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="go-health">투약·건강 화면에서 이수 체크</button></div></div>' +

    (birthdays.length ? '<div class="card" style="margin-top:14px"><h3>🎂 이번 달 생일</h3><div class="row">' +
      birthdays.map((k) => '<span class="tag peach">' + esc(k.name) + " · " + esc(fmtDate(k.birth)) + "</span>").join("") + '</div></div>' : "") +

    '<div class="card" style="margin-top:14px"><h3>⚡ 바로 가기</h3><div class="row">' +
      '<button class="btn" data-act="go-journal">📋 보육일지</button>' +
      '<button class="btn" data-act="go-monthly">🗓️ 월간계획안</button>' +
      '<button class="btn" data-act="go-consult">💬 상담일지</button>' +
      '<button class="btn" data-act="go-observe">🔍 관찰일지</button>' +
      '<button class="btn" data-act="go-health">💊 투약·건강</button>' +
      '<button class="btn" data-act="go-children">🧒 원아 명단</button>' +
      '<button class="btn" data-act="go-search">🔎 통합 검색</button></div></div>';
}

function recentList(docs, titleFn, tagFn, view) {
  const list = docs.filter((d) => d.payload).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 5);
  if (!list.length) return '<div class="empty"><span class="big">🗒️</span>아직 작성한 문서가 없습니다.</div>';
  return '<div class="list">' + list.map((d) =>
    '<div class="list-row" data-go="' + view + '/' + encodeURIComponent(d.payload.id || "") + '">' +
      '<div class="grow"><div class="t clip">' + esc(titleFn(d.payload)) + '</div>' +
      '<div class="d">' + esc(tagFn(d.payload)) + ' · ' + esc(fmtWhen(d.updatedAt)) + '</div></div><span class="muted">›</span></div>').join("") + '</div>';
}

/* ------------------------------ 문서 목록 도우미 ------------------------------ */
function listDocs(kind) {
  const out = [];
  Object.keys(Sync.docs).forEach((k) => {
    const d = Sync.docs[k];
    if (!d || d.deleted) return;
    if (d.kind === kind) out.push(d);
    else if (kind === "consult" && k.indexOf("consult:") === 0) out.push(d);
  });
  return out;
}

/* ------------------------------ 보육일지 ------------------------------ */
function journalPayloadFor(dateStr) {
  const key = weekKeyOf(dateStr);
  const doc = Sync.getDoc("journal:" + key);
  if (doc && doc.payload) return { key: "journal:" + key, payload: doc.payload, exists: true };
  return { key: "journal:" + key, payload: blankJournal(dateStr, App.settings || DEFAULT_SETTINGS), exists: false };
}

function renderJournal() {
  const dateStr = App.params[0] || App.journalDate || todayStr();
  App.journalDate = dateStr;
  const wi = weekInfo(dateStr);
  const j = journalPayloadFor(dateStr);
  App.journal = { key: j.key, payload: j.payload, exists: j.exists, week: wi };
  const p = j.payload;
  const existed = j.exists;
  /* 되돌리기 — 이 주 일지의 지금 내용을 기준점으로 잡는다(처음 상태 = 연 순간의 원본) */
  Undo.bind(j.key, "journal", () => App.journal.payload,
    (np) => { App.journal.payload = np; App.journal.exists = true; },
    (np) => {
      if (!existed && Undo.atBaseline()) {
        delete Sync.docs[j.key];
        Sync.queue = Sync.queue.filter((q) => q.key !== j.key);
        Sync.saveLocal();
      } else Sync.save(j.key, "journal", np);
    }, "보육일지");
  const prevKey = (() => { const d = addDays(wi.start, -7); return "journal:" + weekKeyOf(ymd(d)); })();
  const prevDoc = Sync.getDoc(prevKey);
  const doc = Sync.getDoc(j.key);
  const statusTag = j.exists
    ? '<span class="tag">저장됨' + (doc && doc.pending ? " · 대기" : "") + '</span>' +
      (doc && doc.updatedBy ? '<span class="muted" style="font-size:11.5px;margin-left:6px">최종 수정 ' + esc(doc.updatedBy) + " · " + esc(fmtWhen(doc.updatedAt)) + '</span>' : '')
    : '<span class="tag peach">새로 작성</span>';

  return '' +
    '<div class="page-head"><div><h2>보육일지</h2><div class="sub">원본 한글 양식(1쪽 보육일지 · 2쪽 놀이 평가) 그대로, 내용만 채웁니다.</div></div>' +
      '<div class="spacer"></div><span id="j-status">' + statusTag + '</span></div>' +

    '<div class="toolbar">' +
      '<button class="btn sm" data-act="j-prev" title="이전 주">‹ 이전 주</button>' +
      '<input type="date" id="j-date" value="' + esc(dateStr) + '" aria-label="날짜 선택">' +
      '<button class="btn sm" data-act="j-next" title="다음 주">다음 주 ›</button>' +
      '<span class="muted" style="font-size:12.5px">' + esc(periodText(wi)) + '</span>' +
      '<span class="undo-group">' + undoButtons() + '</span>' +
      '<span class="spacer" style="flex:1"></span>' +
      (prevDoc ? '<button class="btn sm" data-act="j-copy-prev">지난 주 내용 불러오기</button>' : '') +
      '<button class="btn sm" data-act="j-from-monthly">월계획안에서 주제·행사 가져오기</button>' +
      '<button class="btn sm" data-act="j-print">🖨️ 인쇄 미리보기</button>' +
      '<button class="btn sm" data-act="j-hwpx">⬇️ HWPX 내려받기</button>' +
    '</div>' +

    (!j.exists ? '<div class="card" style="margin-bottom:12px;background:#fbfdfc"><div class="row">' +
      '<b>이 주에는 아직 보육일지가 없습니다.</b><span class="muted" style="font-size:12.5px">빈 양식으로 바로 쓰거나 지난 주 틀을 복사할 수 있어요.</span>' +
      (prevDoc ? '<button class="btn sm" data-act="j-copy-prev">지난 주 틀 복사</button>' : '') +
      '</div></div>' : '') +

    '<div class="doc-wrap"><div class="doc-table-host">' + journalTablesHtml(p, true) + '</div></div>' +
    '<div class="mobile-edit">' + journalMobileEditor(p) + '</div>' +
    '<p class="hint">✏️ 칸을 눌러 바로 고치면 자동으로 저장됩니다(이 기기 저장 → 서버 동기화). 표 구조·항목명·결재란은 원본 그대로입니다.<br>' +
      '↩️ <b>되돌리기</b>(Ctrl+Z) · ↪️ <b>다시 실행</b>(Ctrl+Y) — 잘못 지운 글자도, 다른 칸을 고친 뒤에도 순서대로 되돌릴 수 있어요.</p>';
}

function journalTablesHtml(p, editable) {
  const ce = (f, cls, text, ph, span) => '<td class="' + cls + '"' + (span ? ' colspan="' + span + '"' : '') + (editable ? ' contenteditable="plaintext-only" data-f="' + f + '"' : '') +
    (editable ? ' data-ph="' + esc(ph || "") + '"' : '') + '>' + esc(text || "") + '</td>';
  const lab = (t, extra) => '<td class="lab"' + (extra || "") + '>' + esc(t) + '</td>';
  const cols = '<colgroup><col style="width:10.98%">' + Array(10).fill('<col style="width:8.902%">').join("") + '</colgroup>';

  let t1 = '<table class="jtable">' + cols +
    '<tr><td colspan="6" class="title-cell">1세반 보육일지</td><td colspan="5" class="period-cell">' + esc(p.period) + '</td></tr>' +
    '<tr>' + lab("주제") + '<td colspan="4" class="subject-cell"' + (editable ? ' contenteditable="plaintext-only" data-f="meta:subject"' : '') + '>' + esc(p.subject) + '</td><td colspan="2" class="lab">담임</td><td colspan="2" class="lab">담임</td><td colspan="2" class="lab">원장</td></tr>' +
    '<tr>' + lab("소주제") + '<td colspan="4" class="subject-cell"' + (editable ? ' contenteditable="plaintext-only" data-f="meta:subSubject"' : '') + '>' + esc(p.subSubject) + '</td>' +
      '<td colspan="2" class="ctr sign">' + esc((p.teachers || [])[0] || "") + '</td>' +
      '<td colspan="2" class="ctr sign">' + esc((p.teachers || [])[1] || "") + '</td>' +
      '<td colspan="2" class="ctr sign">' + esc((p.teachers || [])[2] || "") + '</td></tr>' +
    '<tr>' + lab("활동목표") + '<td colspan="10" class="goal-cell"' + (editable ? ' contenteditable="plaintext-only" data-f="meta:goal"' : '') + '>' + esc(p.goal) + '</td></tr>' +
    '<tr>' + lab("요일\n활동") + (p.dayLabels || []).slice(0, 5).map((d) => '<td colspan="2" class="daycell">' + esc(d) + '</td>').join("") + '</tr>';

  const rows = [
    { i: 0 }, { i: 1 }, { i: 2 }, { i: 3 },
    { outdoor: true },
    { i: 5 }, { i: 6 }, { i: 7 }, { i: 8 }, { i: 9 }
  ];
  rows.forEach((row) => {
    if (row.outdoor) {
      t1 += '<tr>' + '<td class="lab" rowspan="2">' + esc(SLOT_LABELS[4]) + '</td>' +
        (editable ? ce("slot:4", "body-cell", (p.slots || [])[4], "바깥놀이 활동을 적어 주세요", 10)
          : '<td colspan="10" class="body-cell">' + esc((p.slots || [])[4]) + '</td>') + '</tr>';
      t1 += '<tr>' + (p.outdoorDays || []).slice(0, 5).map((d, i) => editable
        ? ce("outdoor:" + i, "daycell body-cell", d, "요일별 활동", 2)
        : '<td colspan="2" class="daycell body-cell">' + esc(d) + '</td>').join("") + '</tr>';
    } else {
      t1 += '<tr>' + '<td class="lab">' + esc(SLOT_LABELS[row.i]) + '</td>' +
        (editable ? ce("slot:" + row.i, "body-cell", (p.slots || [])[row.i], "활동 내용", 10)
          : '<td colspan="10" class="body-cell">' + esc((p.slots || [])[row.i]) + '</td>') + '</tr>';
    }
  });
  t1 += '</table>';

  let t2 = '<table class="jtable jtable2">' + cols;
  for (let i = 0; i < 5; i++) {
    t2 += '<tr>' + (i === 0 ? '<td class="eval-label" rowspan="5">놀이 평가\n및\n지원 계획</td>' : '') +
      '<td class="lab">(' + DAY_KO[i] + ')</td>' +
      (editable ? ce("eval:" + i, "body-cell", (p.eval || [])[i], "배움읽기 / 배움지원", 9)
        : '<td colspan="9" class="body-cell">' + esc((p.eval || [])[i]) + '</td>') + '</tr>';
  }
  t2 += '<tr><td class="eval-label">반영한\n특이사항</td>' +
    (p.notes || []).slice(0, 5).map((d, i) => editable
      ? ce("note:" + i, "daycell body-cell", d, "요일별 특이사항", 2)
      : '<td colspan="2" class="daycell body-cell">' + esc(d) + '</td>').join("") + '</tr>';
  t2 += '</table>';
  return t1 + '<div style="height:14px"></div>' + t2;
}

function journalMobileEditor(p) {
  const card = (f, label, text, rows) => '<div class="mcard"><div class="ml">' + esc(label) + '</div>' +
    '<textarea data-f="' + f + '" rows="' + (rows || 4) + '">' + esc(text || "") + '</textarea></div>';
  let out = "";
  out += card("meta:subject", "주제", p.subject, 2);
  out += card("meta:subSubject", "소주제", p.subSubject, 2);
  out += card("meta:goal", "활동목표", p.goal, 2);
  for (let i = 0; i < 5; i++) out += card("outdoor:" + i, "바깥놀이 · " + (p.dayLabels || [])[i], (p.outdoorDays || [])[i], 3);
  for (let i = 0; i < 10; i++) out += card("slot:" + i, SLOT_LABELS[i].replace(/\n/g, " "), (p.slots || [])[i], 5);
  for (let i = 0; i < 5; i++) out += card("eval:" + i, "놀이 평가 · (" + DAY_KO[i] + ")", (p.eval || [])[i], 5);
  for (let i = 0; i < 5; i++) out += card("note:" + i, "반영한 특이사항 · " + (p.dayLabels || [])[i], (p.notes || [])[i], 3);
  return out;
}

function bindJournalEvents() {
  const dateEl = $("#j-date");
  if (dateEl) dateEl.addEventListener("change", () => { if (dateEl.value) go("journal/" + dateEl.value); });

  $$('.doc-table-host [contenteditable], .mobile-edit textarea').forEach((elm) => {
    const handler = () => {
      const f = elm.dataset.f;
      const val = elm.tagName === "TEXTAREA" ? elm.value : elm.innerText.replace(/\n$/, "");
      applyJournalField(f, val);
    };
    elm.addEventListener(elm.tagName === "TEXTAREA" ? "input" : "input", handler);
    if (elm.tagName !== "TEXTAREA") {
      elm.addEventListener("paste", (e) => {
        e.preventDefault();
        const t = (e.clipboardData || window.clipboardData).getData("text/plain");
        document.execCommand("insertText", false, t);
      });
    }
  });
}

function applyJournalField(f, val) {
  const j = App.journal;
  if (!j) return;
  const p = j.payload;
  const [kind, idx] = f.split(":");
  if (kind === "meta") { p[idx] = val; }
  else if (kind === "slot") {
    if (!Array.isArray(p.slots)) p.slots = ["", "", "", "", "", "", "", "", "", ""];
    p.slots[Number(idx)] = val;
  } else if (kind === "outdoor") {
    if (!Array.isArray(p.outdoorDays)) p.outdoorDays = ["", "", "", "", ""];
    p.outdoorDays[Number(idx)] = val;
  } else if (kind === "eval") {
    if (!Array.isArray(p.eval)) p.eval = ["", "", "", "", ""];
    p.eval[Number(idx)] = val;
  } else if (kind === "note") {
    if (!Array.isArray(p.notes)) p.notes = ["", "", "", "", ""];
    p.notes[Number(idx)] = val;
  }
  j.exists = true;
  Undo.record('[data-f="' + f + '"]');
  scheduleJournalSave();
  /* 같은 값을 다른 모드(표/카드)에도 반영 */
  syncMirror(f, val);
}

function syncMirror(f, val) {
  const sel = '[data-f="' + f + '"]';
  $$(sel).forEach((elm) => {
    if (elm === document.activeElement) return;
    if (elm.tagName === "TEXTAREA") { if (elm.value !== val) elm.value = val; }
    else if (elm.innerText !== val) elm.innerText = val;
  });
}

let journalSaveT = null;
function scheduleJournalSave() {
  const st = $("#j-status");
  if (st) st.innerHTML = '<span class="tag peach">저장 중…</span>';
  clearTimeout(journalSaveT);
  journalSaveT = setTimeout(() => {
    const j = App.journal;
    if (!j) return;
    Sync.save(j.key, "journal", j.payload);
    if (st) st.innerHTML = '<span class="tag">저장됨 · ' + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) + '</span>';
    updateSyncLabel();
  }, 1200);
}

function journalPrintHtml(p) {
  /* 인쇄는 원본처럼 1쪽(보육일지) · 2쪽(놀이 평가) 두 장 */
  const one = journalTablesHtml(p, false);
  const cut = one.indexOf('<div style="height:14px"></div>');
  const page1 = cut > 0 ? one.slice(0, cut) : one;
  const page2 = cut > 0 ? one.slice(cut + '<div style="height:14px"></div>'.length) : "";
  return '<div class="a4">' + page1 + '</div><div class="a4">' + page2 + '</div>';
}

/* ------------------------------ 보육일지 동작 ------------------------------ */
async function journalCopyPrev() {
  const j = App.journal;
  const prevKey = "journal:" + weekKeyOf(ymd(addDays(j.week.start, -7)));
  const prev = Sync.getDoc(prevKey);
  if (!prev || !prev.payload) return toast("지난 주 보육일지가 없습니다.");
  const ok = await confirmDlg("지난 주 내용 불러오기",
    "지난 주(" + (prev.payload.period || "") + ")의 주제·활동·평가 내용을 이번 주 틀에 복사합니다.\n현재 칸에 쓴 내용은 덮어써집니다.", "복사하기");
  if (!ok) return;
  const next = copyJournalToWeek(prev.payload, App.journalDate, App.settings);
  App.journal.payload = next;
  App.journal.exists = true;
  Sync.save(App.journal.key, "journal", next);
  render();
  toast("지난 주 내용을 이번 주 틀로 복사했습니다. 날짜와 요일은 이번 주로 바뀌었어요.");
}

async function journalFromMonthly() {
  const j = App.journal;
  const monthKey = App.journalDate.slice(0, 7);
  const m = Sync.getPayload("monthly:" + monthKey, null);
  if (!m || !m.weeks || !m.weeks.length) return toast("이 달의 월간계획안이 없습니다. 월간계획안을 먼저 작성해 주세요.");
  const idx = j.week.week - 1;
  const w = m.weeks[idx];
  if (!w) return toast("월간계획안에 " + j.week.week + "주차가 없습니다.");
  const ok = await confirmDlg("월계획안에서 가져오기",
    (w.label || "") + "의 주제·소주제·행사·안전교육을 보육일지에 넣습니다.", "가져오기");
  if (!ok) return;
  const p = j.payload;
  if (w.subject) p.subject = w.subject;
  if (w.subSubject) p.subSubject = w.subSubject;
  if (w.goal) p.goal = w.goal;
  const add = ["events", "safety", "health"].map((k) => String(w[k] || "").trim()).filter(Boolean);
  if (add.length) {
    p.slots[0] = (p.slots[0] || "") + "\n[월계획안] " + add.join(" · ");
  }
  App.journal.exists = true;
  Sync.save(j.key, "journal", p);
  render();
  toast("월계획안의 주제·행사·안전교육을 가져왔습니다.");
}

/* ------------------------------ 관리자 ------------------------------ */
function renderAdmin() {
  const s = getSettings();
  return '' +
    '<div class="page-head"><div><h2>관리자</h2><div class="sub">계정·권한, 반 정보, 보안 기록을 관리합니다.</div></div></div>' +
    '<div class="card"><h3>🏫 반·원 정보</h3><div class="grid c3">' +
      fieldInput("s-center", "어린이집", s.center) +
      fieldInput("s-class", "반 이름", s.className) +
      fieldInput("s-age", "연령", s.ageLabel) +
      fieldInput("s-t1", "담임 1", (s.homeroom || [])[0]) +
      fieldInput("s-t2", "담임 2", (s.homeroom || [])[1]) +
      fieldInput("s-dir", "원장", s.director) +
      fieldInput("s-lock", "자동 잠금(분)", String(s.autoLockMin || 30), "number") +
    '</div><div class="row" style="margin-top:12px"><button class="btn primary" data-act="admin-save-settings">저장</button>' +
      '<span class="muted" style="font-size:12px">바꾸면 이 기기와 서버에 함께 저장됩니다.</span></div></div>' +

    '<div class="card"><h3>👥 계정·권한 <span id="u-count" class="tag gray">…</span></h3>' +
      '<div class="row" style="margin-bottom:10px"><button class="btn sm primary" data-act="admin-add-user">＋ 새 계정</button>' +
      '<button class="btn sm" data-act="admin-reload-users">새로고침</button>' +
      '<span class="muted" style="font-size:12px">교사는 자기 반 문서만, 관리자는 전체를 봅니다.</span></div>' +
      '<div id="user-list" class="table-scroll"><div class="empty">불러오는 중…</div></div></div>' +

    '<div class="card"><h3>🛡️ 보안 기록</h3>' +
      '<div class="row" style="margin-bottom:10px"><button class="btn sm" data-act="admin-sec-log">로그 불러오기</button>' +
      '<span class="muted" style="font-size:12px">로그인·권한 변경·문서 수정 요청이 서버에 남습니다.</span></div>' +
      '<div id="sec-log" class="table-scroll"></div></div>' +

    '<div class="card"><h3>💾 이 기기 자료</h3>' +
      '<p class="muted" style="font-size:12.5px;margin:0 0 10px">서버와 마지막으로 맞춘 시각: <b id="last-sync">' +
      esc(localStorage.getItem("cc_last_sync_v1") ? new Date(Number(localStorage.getItem("cc_last_sync_v1"))).toLocaleString("ko-KR") : "없음") + '</b>' +
      ' · 이 기기에 저장된 문서 <b>' + Object.keys(Sync.docs).length + '</b>개 · 대기 중 <b>' + Sync.queue.length + '</b>건</p>' +
      '<div class="row"><button class="btn sm" data-act="admin-resync">지금 동기화</button>' +
      '<button class="btn sm danger" data-act="admin-clear-local">이 기기 캐시 비우기</button></div></div>';
}
function fieldInput(id, label, val, type) {
  return '<label class="field"><span>' + esc(label) + '</span><input id="' + id + '" type="' + (type || "text") + '" value="' + esc(val || "") + '"></label>';
}

async function loadUsers() {
  const box = $("#user-list");
  if (!box) return;
  box.innerHTML = '<div class="empty">불러오는 중…</div>';
  const r = await Sync.call("users_list", {});
  if (!r || !r.ok) { box.innerHTML = '<div class="empty">계정을 불러오지 못했습니다. ' + esc((r && (r.message || r.error)) || "") + '</div>'; return; }
  const users = r.users || [];
  $("#u-count").textContent = users.length + "명";
  App.users = users;
  box.innerHTML = '<table class="data"><thead><tr><th>아이디</th><th>이름</th><th>권한</th><th>상태</th><th>최근 로그인</th><th></th></tr></thead><tbody>' +
    users.map((u) => '<tr><td><b>' + esc(u.id) + '</b></td><td>' + esc(u.name) + '</td>' +
      '<td>' + (u.role === "admin" ? '<span class="tag">관리자</span>' : '<span class="tag gray">교사</span>') + '</td>' +
      '<td>' + (u.status === "A" ? '<span class="tag">사용</span>' : '<span class="tag rose">대기</span>') + '</td>' +
      '<td class="muted">' + esc(u.lastLogin ? fmtWhen(u.lastLogin) : "—") + '</td>' +
      '<td class="num"><button class="btn sm" data-act="admin-user-menu" data-id="' + esc(u.id) + '">관리</button></td></tr>').join("") +
    '</tbody></table>';
}

function bindAdminEvents() {
  loadUsers();
}

function adminUserMenu(id) {
  const u = (App.users || []).find((x) => x.id === id);
  if (!u) return;
  modal("계정 관리 · " + u.name + " (" + u.id + ")",
    '<div class="grid c2">' + fieldInput("um-name", "이름", u.name) +
      '<label class="field"><span>권한</span><select id="um-role"><option value="user"' + (u.role === "user" ? " selected" : "") + '>교사</option>' +
      '<option value="admin"' + (u.role === "admin" ? " selected" : "") + '>관리자</option></select></label>' +
      '<label class="field"><span>상태</span><select id="um-status"><option value="A"' + (u.status === "A" ? " selected" : "") + '>사용</option>' +
      '<option value="P"' + (u.status !== "A" ? " selected" : "") + '>대기(로그인 불가)</option></select></label></div>' +
      '<p class="muted" style="font-size:12.5px">비밀번호를 잊었으면 아래에서 새 임시 비밀번호를 만들 수 있습니다. 임시 비밀번호는 한 번만 보여 줍니다.</p>',
    '<button class="btn danger" data-act="um-del">계정 삭제</button><span style="flex:1"></span>' +
    '<button class="btn" data-act="um-reset">임시 비밀번호</button>' +
    '<button class="btn primary" data-act="um-save">저장</button>', { after: (box) => {
      box.querySelector('[data-act="um-save"]').onclick = async () => {
        const r = await Sync.call("user_save", { id: id, name: $("#um-name").value.trim(), role: $("#um-role").value, status: $("#um-status").value });
        if (r && r.ok) { closeModal(); toast("저장했습니다."); loadUsers(); } else toast((r && (r.message || r.error)) || "저장 실패");
      };
      box.querySelector('[data-act="um-reset"]').onclick = async () => {
        const r = await Sync.call("user_reset", { id: id });
        if (r && r.ok) {
          modal("임시 비밀번호", '<p>아래 임시 비밀번호를 ' + esc(u.name) + ' 선생님께 전달해 주세요.<br>로그인하면 새 비밀번호로 바꾸게 됩니다.</p>' +
            '<p style="font-size:22px;font-weight:800;letter-spacing:.06em;background:#f2f6f5;padding:12px;border-radius:10px;text-align:center">' + esc(r.tempPw) + '</p>',
            '<button class="btn" data-act="modal-close">닫기</button>');
        } else toast((r && (r.message || r.error)) || "실패");
      };
      box.querySelector('[data-act="um-del"]').onclick = async () => {
        if (!(await confirmDlg("계정 삭제", u.name + " (" + u.id + ") 계정을 지웁니다. 작성한 문서는 남습니다.", "삭제"))) return;
        const r = await Sync.call("user_delete", { id: id });
        if (r && r.ok) { closeModal(); toast("삭제했습니다."); loadUsers(); } else toast((r && (r.message || r.error)) || "삭제 실패");
      };
    } });
}

function adminAddUser() {
  modal("새 계정 만들기",
    '<div class="grid c2">' + fieldInput("nu-id", "아이디", "") + fieldInput("nu-name", "이름", "") + '</div>' +
    '<label class="field"><span>권한</span><select id="nu-role"><option value="user">교사</option><option value="admin">관리자</option></select></label>' +
    '<p class="muted" style="font-size:12.5px">비밀번호를 비우면 임시 비밀번호를 만들어 보여 줍니다.</p>' +
    '<label class="field"><span>비밀번호 (선택)</span><input id="nu-pw" type="text" autocomplete="new-password"></label>',
    '<button class="btn" data-act="modal-close">취소</button><button class="btn primary" id="nu-ok">만들기</button>',
    { after: (box) => {
      box.querySelector("#nu-ok").onclick = async () => {
        const r = await Sync.call("user_save", { id: $("#nu-id").value.trim(), name: $("#nu-name").value.trim(), role: $("#nu-role").value, status: "A", pw: $("#nu-pw").value });
        if (r && r.ok) {
          closeModal();
          if (r.tempPw) modal("계정을 만들었습니다", '<p>' + esc($("#nu-id").value) + ' 계정이 만들어졌습니다. 아래 임시 비밀번호를 전달해 주세요.</p>' +
            '<p style="font-size:22px;font-weight:800;letter-spacing:.06em;background:#f2f6f5;padding:12px;border-radius:10px;text-align:center">' + esc(r.tempPw) + '</p>', '<button class="btn" data-act="modal-close">닫기</button>');
          else toast("계정을 만들었습니다.");
          loadUsers();
        } else toast((r && (r.message || r.error)) || "만들지 못했습니다");
      };
    } });
}

/* ------------------------------ 로그인·세션 ------------------------------ */
function showLogin(msg) {
  $("#login-screen").hidden = false;
  $("#app").hidden = true;
  $("#pw-screen").hidden = true;
  $("#lock-screen").hidden = true;
  if (msg) { const e = $("#login-err"); e.hidden = false; e.textContent = msg; }
  const keep = $("#login-keep");
  keep.checked = true;
  stopLockWatch();
}
function showApp() {
  $("#login-screen").hidden = true;
  $("#pw-screen").hidden = true;
  $("#app").hidden = false;
  $("#lock-screen").hidden = true;
  App.auth = Sync.user;
  updateBrand();
  $("#user-chip").innerHTML = '<b>' + esc(App.auth.name || App.auth.id) + '</b> · ' + (App.auth.role === "admin" ? "관리자" : "교사");
  $$(".admin-only").forEach((e) => { e.hidden = !(App.auth.role === "admin"); });
  startLockWatch();
  if (!location.hash || location.hash === "#") location.hash = "#/home";
  onRoute();
  updateSyncLabel();
}

async function doLogin(e) {
  if (e) e.preventDefault();
  const id = $("#login-id").value.trim();
  const pw = $("#login-pw").value;
  const btn = $("#login-btn");
  const err = $("#login-err");
  err.hidden = true;
  if (!id || !pw) { err.hidden = false; err.textContent = "아이디와 비밀번호를 넣어 주세요."; return; }
  btn.disabled = true; btn.textContent = "로그인 중…";
  try {
    const r = await Sync.login(id, pw);
    if (r && r.ok) {
      Sync.setSession(r.token, r.user, $("#login-keep").checked);
      App.offline = false;
      if (r.mustChange) { showPwChange(); return; }
      await bootAfterLogin();
    } else {
      err.hidden = false;
      err.textContent = r && r.error === "locked" ? (r.message || "로그인이 잠시 잠겼습니다. 잠시 뒤 다시 시도해 주세요.")
        : r && r.error === "network" ? "서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요."
          : (r && (r.message || "아이디 또는 비밀번호가 맞지 않습니다.")) || "로그인하지 못했습니다.";
    }
  } catch (er) {
    err.hidden = false;
    err.textContent = "서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.";
  } finally {
    btn.disabled = false; btn.textContent = "로그인";
  }
}

async function bootAfterLogin() {
  App.auth = Sync.user;
  App.settings = getSettings();
  $("#login-pw").value = "";
  showApp();
  setSyncChip("busy", "자료 받는 중");
  const r = await Sync.syncAll();
  if (r && r.ok) {
    App.offline = false;
    seedIfEmpty();
    App.settings = getSettings();
    updateBrand();
    if (Sync.queue.length) Sync.flush();
  } else {
    App.offline = true;
  }
  updateSyncLabel();
  render();
}

/* 처음 한 번만: 반 정보와 12월 1~5주 보육일지(원본 그대로)를 넣어 둔다.
   서버에 이미 설정이 있으면(다른 기기에서 먼저 시작했으면) 아무것도 하지 않는다. */
function seedIfEmpty() {
  if (Sync.getDoc("app:settings")) return;
  Sync.save("app:settings", "settings", Object.assign({}, DEFAULT_SETTINGS));
  Object.keys(SEED_JOURNAL).forEach((k) => {
    if (!Sync.getDoc("journal:" + k)) {
      Sync.save("journal:" + k, "journal", JSON.parse(JSON.stringify(SEED_JOURNAL[k])));
    }
  });
  Sync.saveLocal();
}

function showPwChange() {
  $("#login-screen").hidden = true;
  $("#app").hidden = true;
  $("#pw-screen").hidden = false;
  $("#pw-old").value = "";
  $("#pw-new").value = "";
  $("#pw-new2").value = "";
}

async function doPwChange(e) {
  e.preventDefault();
  const o = $("#pw-old").value, n = $("#pw-new").value, n2 = $("#pw-new2").value;
  const err = $("#pw-err");
  err.hidden = true;
  if (n.length < 8) { err.hidden = false; err.textContent = "새 비밀번호는 8자 이상으로 정해 주세요."; return; }
  if (n !== n2) { err.hidden = false; err.textContent = "새 비밀번호가 서로 다릅니다."; return; }
  const r = await Sync.changePassword(o, n);
  if (r && r.ok) {
    if (r.token) Sync.setSession(r.token, r.user, true);
    toast("비밀번호를 바꿨습니다.");
    await bootAfterLogin();
  } else {
    err.hidden = false;
    err.textContent = (r && (r.message || r.error)) || "비밀번호를 바꾸지 못했습니다.";
  }
}

/* ------------------------------ 잠금 ------------------------------ */
function startLockWatch() {
  stopLockWatch();
  const mins = Number(getSettings().autoLockMin || 30);
  App.lastActive = Date.now();
  App.lockTimer = setInterval(() => {
    if (!App.auth || App.locked) return;
    if (Date.now() - App.lastActive > mins * 60000) lockNow("오랫동안 사용하지 않아 자동으로 잠갔습니다.");
  }, 20000);
  ["click", "keydown", "touchstart", "scroll"].forEach((ev) => {
    document.addEventListener(ev, () => { App.lastActive = Date.now(); }, { passive: true });
  });
}
function stopLockWatch() { if (App.lockTimer) clearInterval(App.lockTimer); App.lockTimer = null; }
function lockNow(why) {
  if (!App.auth) return;
  App.locked = true;
  $("#lock-why").textContent = why || "잠금 버튼을 눌러 잠갔습니다.";
  $("#lock-screen").hidden = false;
  $("#unlock-pw").value = "";
  $("#unlock-err").hidden = true;
  setTimeout(() => $("#unlock-pw").focus(), 80);
}
async function doUnlock(e) {
  e.preventDefault();
  const pw = $("#unlock-pw").value;
  const err = $("#unlock-err");
  err.hidden = true;
  if (!pw) return;
  const r = await Sync.login((App.auth && App.auth.id) || "", pw);
  if (r && r.ok) {
    Sync.setSession(r.token, r.user, true);
    App.auth = r.user;
    App.locked = false;
    App.lastActive = Date.now();
    $("#lock-screen").hidden = true;
    $("#unlock-pw").value = "";
    Sync.syncAll().then(() => { render(); });
  } else {
    err.hidden = false;
    err.textContent = (r && (r.message || "비밀번호가 맞지 않습니다.")) || "비밀번호가 맞지 않습니다.";
  }
}
async function doLogout() {
  try { await Sync.call("logout", {}); } catch (e) {}
  Sync.clearSession();
  App.auth = null; App.locked = false;
  $("#lock-screen").hidden = true;
  $("#login-id").value = "";
  $("#login-pw").value = "";
  showLogin("");
}

/* ------------------------------ 인쇄 ------------------------------ */
/* 미리보기 화면 배율 — 인쇄(#print-root/@media print)에는 절대 영향을 주지 않는다 */
const PV_ZOOMS = [25, 50, 75, 100, 125, 150, 200];
const Pv = {
  scale: 1, mode: "fitw", baseW: 794, baseH: 1123,
  body: null, stage: null, host: null, pn: null, lastTap: null, dbl: null,

  init() {
    this.body = $("#pv-body"); this.stage = $("#pv-stage"); this.host = $("#pv-host");
    if (!this.body || !this.host) return;
    this.measure();
    this.fitWidth();
    const sel = $("#pv-zoom-sel");
    if (sel) sel.addEventListener("change", () => {
      if (sel.value === "fit") this.fitAll();
      else if (sel.value === "custom") this.set(this.scale, "zoom");
      else if (sel.value) this.set(Number(sel.value) / 100, "zoom");
    });
    this.body.addEventListener("touchstart", (e) => this.onTouchStart(e), { passive: true });
    this.body.addEventListener("touchmove", (e) => this.onTouchMove(e), { passive: false });
    this.body.addEventListener("touchend", (e) => this.onTouchEnd(e), { passive: true });
    window.addEventListener("resize", this.onResize = () => {
      const keep = this.scale;
      this.measure();
      if (this.mode === "fitw") this.fitWidth();
      else if (this.mode === "fit") this.fitAll();
      else this.set(keep, "zoom");
    });
  },
  close() {
    if (this.onResize) { window.removeEventListener("resize", this.onResize); this.onResize = null; }
    this.body = this.stage = this.host = this.pn = this.lastTap = this.dbl = null;
  },
  measure() {
    const h = this.host; if (!h) return;
    h.style.transform = "none";
    const pages = h.querySelectorAll(".a4");
    const first = pages[0];
    const w = first ? first.offsetWidth : (h.offsetWidth || 794);
    let total = 0;
    pages.forEach((a, i) => { total += a.offsetHeight + (i ? 14 : 0); });
    this.baseW = w || 794;
    this.baseH = total || (h.offsetHeight || 1123);
    h.style.width = this.baseW + "px";      /* 변환 기준 상자를 종이와 같게 */
  },
  dist(t) {
    const dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  },
  set(s, mode) {
    s = Math.min(3, Math.max(0.2, Math.round(s * 1000) / 1000));
    this.scale = s; this.mode = mode || "zoom";
    this.host.style.transformOrigin = "top left";
    this.host.style.transform = "scale(" + s + ")";
    this.stage.style.width = (this.baseW * s) + "px";
    this.stage.style.height = (this.baseH * s) + "px";
    const pct = Math.round(s * 100);
    const lab = $("#pv-pct");
    if (lab) lab.textContent = pct + "%" + (this.mode === "fitw" ? " (너비)" : this.mode === "fit" ? " (전체)" : "");
    const sel = $("#pv-zoom-sel");
    if (sel) {
      const opt = sel.querySelector('option[value="custom"]');
      const listed = this.mode === "zoom" && PV_ZOOMS.indexOf(pct) >= 0;
      if (opt) { opt.textContent = pct + "%"; opt.hidden = listed; }
      if (this.mode === "fit") sel.value = "fit";
      else if (listed) sel.value = String(pct);
      else if (opt) sel.value = "custom";
    }
  },
  fitWidth() {
    const avail = (this.body.clientWidth || 800) - 26;
    this.set(Math.min(1, Math.max(0.2, avail / (this.baseW || 794))), "fitw");
  },
  fitAll() {
    const availW = (this.body.clientWidth || 800) - 26;
    const availH = (this.body.clientHeight || 600) - 24;
    const s = Math.min(availW / (this.baseW || 794), availH / (this.baseH || 1123));
    this.set(s, "fit");
    this.body.scrollTo({ top: 0, left: 0 });
  },
  step(dir) {
    const cur = Math.round(this.scale * 100);
    if (dir > 0) {
      const next = PV_ZOOMS.filter((z) => z > cur + 1)[0];
      this.set((next || Math.min(300, cur * 1.25)) / 100, "zoom");
    } else {
      const lower = PV_ZOOMS.filter((z) => z < cur - 1);
      const prev = lower.length ? lower[lower.length - 1] : Math.max(20, Math.round(cur * 0.8));
      this.set(prev / 100, "zoom");
    }
  },
  /* 손가락 두 개로 벌리기·오므리기 (화면 배율만 바꾸고 페이지 확대는 막는다) */
  onTouchStart(e) {
    if (!this.body) return;
    if (e.touches.length === 2) {
      this.pn = {
        d: this.dist(e.touches), s: this.scale,
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        sl: this.body.scrollLeft, st: this.body.scrollTop
      };
      this.dbl = null; this.lastTap = null;
    } else if (e.touches.length === 1) {
      const t = e.touches[0], now = Date.now();
      if (this.lastTap && now - this.lastTap.t < 330 && Math.abs(t.clientX - this.lastTap.x) < 30 && Math.abs(t.clientY - this.lastTap.y) < 30) {
        this.dbl = { x: t.clientX, y: t.clientY };
        this.lastTap = null;
      } else this.lastTap = { t: now, x: t.clientX, y: t.clientY };
    }
  },
  onTouchMove(e) {
    if (!this.body || e.touches.length !== 2 || !this.pn) return;
    e.preventDefault();
    const s = Math.min(3, Math.max(0.2, this.pn.s * (this.dist(e.touches) / this.pn.d)));
    const b = this.body.getBoundingClientRect();
    const fx = this.pn.x - b.left, fy = this.pn.y - b.top;
    const cx = (this.pn.sl + fx) / this.pn.s, cy = (this.pn.st + fy) / this.pn.s;
    this.set(s, "zoom");
    this.body.scrollLeft = cx * s - fx;
    this.body.scrollTop = cy * s - fy;
  },
  onTouchEnd(e) {
    if (e.touches.length < 2) this.pn = null;
    if (e.touches.length === 0 && this.dbl && this.body) {
      const pt = this.dbl; this.dbl = null;
      if (this.scale < 1.15) {
        const b = this.body.getBoundingClientRect();
        const fx = pt.x - b.left, fy = pt.y - b.top;
        const cx = (this.body.scrollLeft + fx) / this.scale, cy = (this.body.scrollTop + fy) / this.scale;
        this.set(1.5, "zoom");
        this.body.scrollLeft = cx * 1.5 - fx;
        this.body.scrollTop = cy * 1.5 - fy;
        toast("두 번 탭 · 150%로 확대했어요. 다시 두 번 탭하면 맞춤으로 돌아갑니다.");
      } else {
        this.fitWidth();
        toast("맞춤으로 돌아갔습니다.");
      }
    }
  }
};

function printPreview(html, opts) {
  const landscape = !!(opts && opts.landscape);
  const root = $("#modal-root");
  root.innerHTML = '<div class="preview-modal">' +
    '<div class="preview-bar">' +
      '<strong class="pv-title">' + esc((opts && opts.title) || "인쇄 미리보기") + '</strong>' +
      '<span class="muted pv-note">A4 ' + (landscape ? "가로" : "세로") + ' · 화면의 머리글·메뉴는 인쇄되지 않습니다</span>' +
      '<span class="sp"></span>' +
      '<div class="pv-zoom" role="group" aria-label="미리보기 확대·축소">' +
        '<button type="button" class="btn sm pv-ic" data-act="pv-out" aria-label="축소" title="축소">➖</button>' +
        '<select id="pv-zoom-sel" aria-label="미리보기 배율">' +
          '<option value="fit">화면 맞춤</option>' +
          PV_ZOOMS.filter((z) => [50, 75, 100, 125, 150, 200].indexOf(z) >= 0).map((z) => '<option value="' + z + '">' + z + '%</option>').join("") +
          '<option value="custom" hidden>맞춤</option>' +
        '</select>' +
        '<span class="pv-pct" id="pv-pct" aria-live="polite">100%</span>' +
        '<button type="button" class="btn sm pv-ic" data-act="pv-in" aria-label="확대" title="확대">➕</button>' +
        '<button type="button" class="btn sm pv-fit" data-act="pv-fit" title="두 쪽 전체가 한눈에 들어오도록 맞춥니다">⤢ <span class="fit-txt">화면 맞춤</span></button>' +
      '</div>' +
      '<button type="button" class="btn sm" data-act="print-close">닫기</button>' +
      '<button type="button" class="btn sm primary" data-act="print-go">🖨️ 인쇄</button>' +
    '</div>' +
    '<div class="preview-body" id="pv-body">' +
      '<div class="pv-stage" id="pv-stage"><div id="pv-host" class="pv-host' + (landscape ? " landscape" : "") + '">' + html + '</div></div>' +
    '</div></div>';
  const go = root.querySelector('[data-act="print-go"]');
  go.onclick = () => doPrint(html, landscape);
  root.querySelector('[data-act="print-close"]').onclick = () => { Pv.close(); root.innerHTML = ""; };
  Pv.init();
}

function doPrint(html, landscape) {
  const pr = $("#print-root");
  pr.className = "print-root" + (landscape ? "" : "");
  pr.innerHTML = html;
  pr.setAttribute("aria-hidden", "false");
  const st = document.createElement("style");
  st.id = "print-orient";
  st.textContent = "@page{size:A4 " + (landscape ? "landscape" : "portrait") + ";margin:9mm}";
  document.head.appendChild(st);
  const cleanup = () => {
    pr.innerHTML = "";
    pr.setAttribute("aria-hidden", "true");
    const s = document.getElementById("print-orient");
    if (s) s.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  setTimeout(() => { window.print(); }, 120);
}

/* ------------------------------ 동작 위임 ------------------------------ */
const ACTIONS = {
  "modal-close": () => closeModal(),
  undo: () => { if (!Undo.undo()) toast("되돌릴 내용이 없습니다."); },
  redo: () => { if (!Undo.redo()) toast("다시 실행할 내용이 없습니다."); },
  "undo-base": async () => {
    if (!Undo.canUndo()) return toast("되돌릴 내용이 없습니다.");
    const n = Undo.depth();
    const ok = await confirmDlg("처음 상태로 되돌리기",
      "이 문서를 처음 연 순간(수정 전 원본) 상태로 한 번에 되돌립니다.\n" +
      "지금까지 고친 " + n + "단계가 모두 사라지니, 한 단계씩 되돌리려면 ↩️ 되돌리기를 쓰세요.", "원본으로 되돌리기");
    if (!ok) return;
    Undo.baseline();
    toast("수정 전 원본으로 되돌렸습니다.");
  },
  "pv-in": () => Pv.step(1),
  "pv-out": () => Pv.step(-1),
  "pv-fit": () => Pv.fitAll(),
  reload: () => location.reload(),
  "go-journal": () => go("journal/" + todayStr()),
  "go-monthly": () => go("monthly/" + todayStr().slice(0, 7)),
  "go-consult": () => go("consult"),
  "go-observe": () => go("observe"),
  "go-health": () => go("health/" + todayStr()),
  "go-children": () => go("children"),
  "go-search": () => go("search"),

  "home-new-journal": () => go("journal/" + todayStr()),
  "home-open-journal": () => go("journal/" + todayStr()),
  "home-print-journal": () => {
    const wi = weekInfo(todayStr());
    const d = Sync.getDoc("journal:" + wi.key);
    if (d && d.payload) printPreview(journalPrintHtml(d.payload), { title: "보육일지 인쇄" });
  },
  "home-copy-journal": async () => {
    const wi = weekInfo(todayStr());
    const key = "journal:" + weekKeyOf(todayStr());
    go("journal/" + todayStr());
    setTimeout(() => journalCopyPrev(), 120);
  },

  "j-prev": () => go("journal/" + ymd(addDays(App.journal.week.start, -7))),
  "j-next": () => go("journal/" + ymd(addDays(App.journal.week.start, 7))),
  "j-copy-prev": () => journalCopyPrev(),
  "j-from-monthly": () => journalFromMonthly(),
  "j-print": () => printPreview(journalPrintHtml(App.journal.payload), { title: "보육일지 인쇄 (1쪽 보육일지 · 2쪽 놀이 평가)" }),
  "m-prev": () => go("monthly/" + shiftMonth(App.monthly.payload.month, -1)),
  "m-next": () => go("monthly/" + shiftMonth(App.monthly.payload.month, 1)),
  "m-from-journal": () => monthlyFromJournal(),
  "m-print": () => printPreview(monthlyPrintHtml(App.monthly.payload), { title: "월간 보육계획안 인쇄", landscape: true }),

  "c-new": () => newConsult(),
  "c-back": () => go("consult"),
  "c-print": () => printPreview(consultPrintHtml(App.record.payload), { title: "영유아 상담일지 인쇄" }),
  "c-del": async () => {
    if (!(await confirmDlg("상담일지 삭제", "이 상담일지를 지웁니다. 되돌릴 수 없습니다.", "삭제"))) return;
    if (Sync.getDoc(App.record.key)) Sync.remove(App.record.key);
    App.draft = null;
    go("consult");
    toast("삭제했습니다.");
  },

  "o-new": () => newObserve(),
  "o-back": () => go("observe"),
  "o-print": () => printPreview(observePrintHtml(App.record.payload), { title: "영유아 관찰일지 인쇄" }),
  "o-del": async () => {
    if (!(await confirmDlg("관찰일지 삭제", "이 관찰일지를 지웁니다. 되돌릴 수 없습니다.", "삭제"))) return;
    if (Sync.getDoc(App.record.key)) Sync.remove(App.record.key);
    App.draft = null;
    go("observe");
    toast("삭제했습니다.");
  },

  "h-tab-day": () => go("health/" + (App.healthDate || todayStr())),
  "h-tab-edu": () => go("health/" + (App.healthDate || todayStr()) + "/edu"),
  "h-prev": () => go("health/" + ymd(addDays(parseYmd(App.healthDate), -1))),
  "h-next": () => go("health/" + ymd(addDays(parseYmd(App.healthDate), 1))),
  "h-refresh": async () => {
    const kids = getChildren();
    const p = App.health.payload;
    const rows = p.rows || [];
    kids.forEach((k) => { if (!rows.find((r) => r.childId === k.id)) rows.push(healthRowFor(k)); });
    const keepIds = kids.map((k) => k.id);
    p.rows = rows.filter((r) => !keepIds.length || keepIds.indexOf(r.childId) >= 0);
    Sync.save(App.health.key, "health", p);
    render();
    toast("원아 명단으로 표를 채웠습니다.");
  },
  "h-print": () => printPreview(healthPrintHtml(App.health.payload), { title: "투약·건강 관리 기록 인쇄", landscape: true }),
  "e-print": () => printPreview(eduPrintHtml(App.edu.payload), { title: "법정의무교육 이수 현황 인쇄" }),

  "k-add": () => openChildForm({ id: "", name: "", className: (App.settings || {}).className, birth: "", gender: "", guardian: "", phone: "", joinDate: "", note: "" }, true),
  "k-edit": (elm) => openChildForm(childById(elm.dataset.id) || {}, false),
  "k-back": () => go("children"),
  "k-template": () => downloadChildTemplate(),
  "k-print": () => printPreview(childrenPrintHtml(), { title: "원아 명단 인쇄" }),
  "k-new-consult": (elm) => { newConsult(); setTimeout(() => prefillChild(elm.dataset.id), 150); },
  "k-new-observe": (elm) => { newObserve(); setTimeout(() => prefillChild(elm.dataset.id), 150); },

  "j-hwpx": async () => {
    try {
      toast("한글 파일을 만드는 중…");
      await hwpxDownload(App.journal.payload, "보육일지_" + App.journal.payload.period.replace(/[^\d]/g, "").slice(0, 6) + ".hwpx");
      toast("HWPX 파일을 내려받았습니다. 한컴오피스에서 바로 열립니다.");
    } catch (e) {
      toast("한글 파일을 만들지 못했습니다: " + (e && e.message || e), 4200);
    }
  },

  "admin-save-settings": () => {
    const patch = {
      center: $("#s-center").value.trim(),
      className: $("#s-class").value.trim(),
      ageLabel: $("#s-age").value.trim(),
      homeroom: [$("#s-t1").value.trim(), $("#s-t2").value.trim()],
      director: $("#s-dir").value.trim(),
      autoLockMin: Math.max(5, Number($("#s-lock").value) || 30)
    };
    saveSettings(patch);
    toast("반 정보를 저장했습니다.");
    startLockWatch();
  },
  "admin-add-user": () => adminAddUser(),
  "admin-reload-users": () => loadUsers(),
  "admin-user-menu": (elm) => adminUserMenu(elm.dataset.id),
  "admin-sec-log": async () => {
    const box = $("#sec-log");
    box.innerHTML = '<div class="empty">불러오는 중…</div>';
    const r = await Sync.call("sec_log", {});
    if (!r || !r.ok) { box.innerHTML = '<div class="empty">기록을 불러오지 못했습니다.</div>'; return; }
    const rows = r.logs || [];
    box.innerHTML = rows.length ? '<table class="data"><thead><tr><th>시각</th><th>아이디</th><th>작업</th><th>결과</th><th>기기</th><th>비고</th></tr></thead><tbody>' +
      rows.map((x) => '<tr><td class="muted">' + esc(fmtWhen(x.t)) + '</td><td>' + esc(x.id) + '</td><td>' + esc(x.act) + '</td>' +
        '<td>' + esc(x.result) + '</td><td class="muted">' + esc(x.ua || "") + '</td><td class="muted">' + esc(x.note || "") + '</td></tr>').join("") +
      '</tbody></table>' : '<div class="empty">기록이 없습니다.</div>';
  },
  "admin-resync": async () => { toast("동기화하는 중…"); await Sync.syncAll(); updateSyncLabel(); render(); toast("동기화했습니다."); },
  "admin-clear-local": async () => {
    if (!(await confirmDlg("이 기기 캐시 비우기", "이 기기에 저장된 문서 사본과 대기 중인 저장을 지웁니다. 서버 자료는 그대로입니다.", "비우기"))) return;
    localStorage.removeItem(LS.docs);
    localStorage.removeItem(LS.queue);
    Sync.docs = {}; Sync.queue = [];
    await Sync.syncAll();
    render();
  },

  "print-close": () => { $("#modal-root").innerHTML = ""; },
  "print-go": () => { const b = $('[data-act="print-go"]'); if (b && b.dataset.html) doPrint(b.dataset.html, b.dataset.landscape === "1"); },
  "print-generic": (elm) => printPreview(elm.dataset.html, { title: elm.dataset.title || "인쇄 미리보기", landscape: elm.dataset.landscape === "1" })
};

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (t) {
    const fn = ACTIONS[t.dataset.act];
    if (fn) { e.preventDefault(); fn(t, e); }
    return;
  }
  const g = e.target.closest("[data-go]");
  if (g) {
    e.preventDefault();
    if (g.dataset.focus) App.pendingFocus = g.dataset.focus;
    go(g.dataset.go);
  }
});

/* ------------------------------ 원아 입력 도우미 ------------------------------ */
function shiftMonth(m, delta) {
  const [y, mm] = String(m).split("-").map(Number);
  const d = new Date(y, mm - 1 + delta, 1);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
}

function openChildForm(k, isNew) {
  modal(isNew ? "원아 추가" : "원아 정보 수정", childForm(k),
    '<button class="btn" data-act="modal-close">취소</button><button class="btn primary" id="kf-ok">저장</button>',
    { after: (box) => {
      box.querySelector("#kf-ok").onclick = () => {
        const data = childFormData();
        if (!data.name) return toast("이름을 넣어 주세요.");
        const kids = getChildren().slice();
        if (isNew) kids.push(Object.assign({ id: uid("k") }, data));
        else {
          const i = kids.findIndex((x) => x.id === k.id);
          if (i >= 0) kids[i] = Object.assign({}, kids[i], data);
        }
        saveChildren(kids);
        closeModal();
        render();
        toast(isNew ? "원아를 추가했습니다." : "저장했습니다.");
      };
    } });
}

function downloadChildTemplate() {
  const rows = [["이름", "반", "생년월일", "성별", "보호자", "연락처", "특이사항", "입소일"],
    ["예시) 김하늘", (App.settings || {}).className || "달님반", "2025-03-12", "여", "김보호", "010-0000-0000", "땅콩 알레르기", "2026-03-02"]];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 13 }, { wch: 6 }, { wch: 12 }, { wch: 15 }, { wch: 24 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "원아명단");
  XLSX.writeFile(wb, "원아명단_양식.xlsx");
}

function newConsultFor(childId) {
  newConsult();
  setTimeout(() => prefillChild(childId), 200);
}

function prefillChild(childId) {
  const r = App.record;
  const c = childById(childId);
  if (!r || !c) return;
  Object.assign(r.payload, { childId: c.id, childName: c.name, className: c.className || r.payload.className, guardian: c.guardian || r.payload.guardian, phone: c.phone || r.payload.phone });
  Sync.save(r.key, r.kind, r.payload);
  render();
}


/* ------------------------------ 시작 ------------------------------ */
function boot() {
  Sync.loadLocal();
  App.settings = getSettings();
  App.children = getChildren();
  updateBrand();
  setSyncChip("busy", "확인 중");

  $("#login-form").addEventListener("submit", doLogin);
  $("#pw-form").addEventListener("submit", doPwChange);
  $("#unlock-form").addEventListener("submit", doUnlock);
  $("#logout-btn").addEventListener("click", doLogout);
  $("#lock-btn").addEventListener("click", () => lockNow("잠금 버튼을 눌러 잠갔습니다."));
  $("#menu-btn").addEventListener("click", () => { const s = $("#more-sheet"); s.hidden = false; });
  $("#more-btn").addEventListener("click", () => { $("#more-sheet").hidden = false; });
  $("#sheet-close").addEventListener("click", () => { $("#more-sheet").hidden = true; });
  $("#sheet-lock").addEventListener("click", () => { $("#more-sheet").hidden = true; lockNow("잠금 버튼을 눌러 잠갔습니다."); });
  $("#more-sheet").addEventListener("click", (e) => { if (e.target.id === "more-sheet") $("#more-sheet").hidden = true; });
  $$(".sheet-grid a, .tabbar a, .nav-item").forEach((a) => a.addEventListener("click", () => { $("#more-sheet").hidden = true; }));

  Sync.on("status", () => updateSyncLabel());
  Sync.on("saved", () => updateSyncLabel());
  Sync.on("data", () => { App.settings = getSettings(); updateBrand(); if (App.view === "home") render(); });
  Sync.on("auth", () => { lockNow("로그인이 만료되었습니다. 비밀번호를 다시 넣어 주세요."); });
  Sync.on("conflict", (c) => {
    modal("다른 기기에서 먼저 고쳤습니다",
      '<p style="margin:0 0 8px">이 문서를 다른 기기에서 먼저 저장했습니다. 어느 것으로 할까요?</p>' +
      '<p class="muted" style="font-size:12px">내 것으로 덮어쓰면 그 기기의 최근 수정이 사라집니다.</p>',
      '<button class="btn" data-act="cf-keep-server">다른 기기 것으로 보기</button>' +
      '<button class="btn primary" data-act="cf-keep-mine">내 것으로 덮어쓰기</button>', { after: (box) => {
        box.querySelector('[data-act="cf-keep-server"]').onclick = () => {
          Sync.docs[c.key] = c.doc;
          Sync.queue = Sync.queue.filter((q) => q.key !== c.key);
          Sync.saveLocal();
          closeModal(); render(); toast("다른 기기의 최신 내용을 불러왔습니다.");
        };
        box.querySelector('[data-act="cf-keep-mine"]').onclick = async () => {
          const local = Sync.docs[c.key];
          closeModal();
          const r = await Sync.call("save_doc", { key: c.key, kind: local.kind, payload: local.payload, base: c.doc.version || 0, force: true });
          if (r && r.ok) { local.version = r.version; local.pending = false; Sync.saveLocal(); toast("내 것으로 저장했습니다."); }
          else toast("저장하지 못했습니다.");
        };
      } });
  });

  window.addEventListener("hashchange", () => { if (App.auth) onRoute(); });
  /* 되돌리기 단축키 — Ctrl+Z / Ctrl+Y(또는 Ctrl+Shift+Z) */
  document.addEventListener("keydown", (e) => {
    if (!App.auth || App.locked) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = String(e.key || "").toLowerCase();
    const pvOpen = !!$("#pv-body");
    if (pvOpen) {
      if (k === "+" || k === "=") { e.preventDefault(); Pv.step(1); }
      else if (k === "-" || k === "_") { e.preventDefault(); Pv.step(-1); }
      else if (k === "0") { e.preventDefault(); Pv.fitAll(); }
      return;
    }
    if ($("#modal-root").children.length) return;
    if (k === "z" && !e.shiftKey) {
      if (Undo.canUndo()) { e.preventDefault(); Undo.undo(); }
    } else if (k === "y" || (k === "z" && e.shiftKey)) {
      if (Undo.canRedo()) { e.preventDefault(); Undo.redo(); }
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && App.auth && !App.locked) {
      App.lastActive = Date.now();
      if (Sync.queue.length) Sync.flush();
      else Sync.syncAll(true);
    } else if (document.visibilityState === "hidden") {
      if (Sync.queue.length) Sync.flush();
    }
  });
  window.addEventListener("beforeunload", () => { if (Sync.queue.length) Sync.flush(); });

  (async () => {
    if (!Sync.token) { showLogin(""); return; }
    try {
      const r = await Sync.me();
      if (r && r.ok) {
        App.auth = Object.assign({}, Sync.user, r.user || {});
        await bootAfterLogin();
      } else if (r && (r.error === "unauthorized" || r.error === "invalid_token" || r.error === "expired")) {
        Sync.clearSession();
        showLogin("로그인이 만료되었습니다. 다시 로그인해 주세요.");
      } else {
        /* 서버에 닿지 않음 — 이 기기에 저장된 자료로 오프라인 동작 */
        App.auth = Sync.user;
        App.offline = true;
        showApp();
        updateSyncLabel();
        toast("인터넷에 연결되지 않아 이 기기에 저장된 자료로 엽니다. 연결되면 자동으로 맞춥니다.", 4000);
      }
    } catch (e) {
      App.auth = Sync.user;
      App.offline = true;
      showApp();
      toast("인터넷에 연결되지 않아 이 기기에 저장된 자료로 엽니다.", 4000);
    }
  })();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
}
document.addEventListener("DOMContentLoaded", boot);
