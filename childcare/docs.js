/* 보육교사 업무 — 월간계획안 · 상담일지 · 관찰일지 · 투약/건강 · 원아 명단 · 통합 검색 */

const EDU_ITEMS = [
  { k: "health", label: "건강·영양교육" },
  { k: "sexual", label: "성폭력 예방교육" },
  { k: "abuse", label: "아동학대 예방교육" },
  { k: "missing", label: "실종·유괴 예방교육" },
  { k: "traffic", label: "교통안전교육" },
  { k: "fire", label: "소방·재난대피훈련" }
];
const AREAS = ["기본생활", "신체운동", "의사소통", "사회관계", "예술경험", "자연탐구"];
const CONSULT_TYPES = ["정기", "수시", "입소", "학부모요청"];
const CONSULT_METHODS = ["대면", "전화", "키즈노트"];

function uid(prefix) {
  return (prefix || "d") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

/* ===================================================================
   월간 보육계획안
   =================================================================== */
function monthPayloadFor(monthStr) {
  const key = "monthly:" + monthStr;
  const d = Sync.getDoc(key);
  if (d && d.payload) return { key: key, payload: d.payload, exists: true };
  return { key: key, payload: blankMonthly(monthStr, App.settings || DEFAULT_SETTINGS), exists: false };
}

function renderMonthly() {
  const month = App.params[0] || App.monthDate || todayStr().slice(0, 7);
  App.monthDate = month;
  const m = monthPayloadFor(month);
  App.monthly = { key: m.key, payload: m.payload };
  const p = m.payload;
  Undo.bind(m.key, "monthly", () => App.monthly.payload,
    (np) => { App.monthly.payload = np; },
    (np) => {
      if (!m.exists && Undo.atBaseline()) {
        delete Sync.docs[m.key];
        Sync.queue = Sync.queue.filter((q) => q.key !== m.key);
        Sync.saveLocal();
      } else Sync.save(m.key, "monthly", np);
    }, "월간계획안");
  const row = (i, w) => {
    if (!w) return "";
    const f = (field, cls, ph, big) => '<td class="' + (cls || "") + '" contenteditable="plaintext-only" data-mf="weeks.' + i + '.' + field + '" data-ph="' + esc(ph || "") + '">' + esc(w[field] || "") + '</td>';
    return '<tr><td class="lab">' + esc(w.label) + '</td><td class="lab">' + esc(w.from + "~" + w.to) + '</td>' +
      f("subject", "subject-cell", "주제") + f("subSubject", "subject-cell", "소주제") +
      f("activities", "body-cell") + f("events", "body-cell") + f("safety", "body-cell") + f("health", "body-cell") + '</tr>';
  };
  return '' +
    '<div class="page-head"><div><h2>월간 보육계획안</h2><div class="sub">주차별 주제·활동·행사·안전/건강교육을 한 장으로. 보육일지와 서로 가져옵니다.</div></div></div>' +
    '<div class="toolbar">' +
      '<button class="btn sm" data-act="m-prev">‹ 지난 달</button>' +
      '<input type="month" id="m-month" value="' + esc(month) + '" aria-label="월 선택">' +
      '<button class="btn sm" data-act="m-next">다음 달 ›</button>' +
      '<span class="spacer" style="flex:1"></span>' +
      '<span class="undo-group">' + undoButtons() + '</span>' +
      '<button class="btn sm" data-act="m-from-journal">보육일지 주제 가져오기</button>' +
      '<button class="btn sm" data-act="m-print">🖨️ 인쇄 미리보기</button>' +
    '</div>' +
    '<div class="doc-wrap"><table class="jtable">' +
      '<colgroup><col style="width:8%"><col style="width:13%"><col style="width:14%"><col style="width:15%"><col style="width:20%"><col style="width:12%"><col style="width:9%"><col style="width:9%"></colgroup>' +
      '<tr><td colspan="8" class="title-cell">' + esc(p.title || "") + '</td></tr>' +
      '<tr><td class="lab">어린이집</td><td colspan="2" class="ctr">' + esc(p.center || "") + '</td><td class="lab">반</td><td class="ctr">' + esc(p.className || "") + '</td>' +
        '<td class="lab">담임</td><td colspan="2" class="ctr">' + esc(p.teacher || "") + '</td></tr>' +
      '<tr><td class="lab">월 주제</td><td colspan="3" contenteditable="plaintext-only" data-mf="theme">' + esc(p.theme || "") + '</td>' +
        '<td class="lab">이달의 목표</td><td colspan="3" contenteditable="plaintext-only" data-mf="monthlyGoal">' + esc(p.monthlyGoal || "") + '</td></tr>' +
      '<tr><td class="lab">주</td><td class="lab">기간</td><td class="lab">주제</td><td class="lab">소주제</td><td class="lab">주간 활동</td><td class="lab">행사</td><td class="lab">안전교육</td><td class="lab">건강교육</td></tr>' +
      (p.weeks || []).map((w, i) => row(i, w)).join("") +
      '<tr><td class="lab">이달의 행사</td><td colspan="7" class="body-cell" contenteditable="plaintext-only" data-mf="events">' + esc(p.events || "") + '</td></tr>' +
      '<tr><td class="lab">안전·건강 계획</td><td colspan="7" class="body-cell" contenteditable="plaintext-only" data-mf="safetyPlan">' + esc(p.safetyPlan || "") + '</td></tr>' +
      '</table></div>' +
    '<p class="hint">칸을 눌러 고치면 자동 저장됩니다. 주차 기간은 달력에서 자동으로 계산됩니다.</p>';
}

function bindMonthlyEvents() {
  const el = $("#m-month");
  if (el) el.addEventListener("change", () => { if (el.value) go("monthly/" + el.value); });
  $$('[data-mf]').forEach((td) => {
    td.addEventListener("input", () => {
      const f = td.dataset.mf;
      const val = td.innerText.replace(/\n$/, "");
      const p = App.monthly.payload;
      if (f.indexOf("weeks.") === 0) {
        const parts = f.split(".");
        p.weeks[Number(parts[1])][parts[2]] = val;
      } else p[f] = val;
      Undo.record('[data-mf="' + f + '"]');
      scheduleMonthlySave();
    });
    td.addEventListener("paste", (e) => {
      e.preventDefault();
      document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain"));
    });
  });
}
let monthSaveT = null;
function scheduleMonthlySave() {
  clearTimeout(monthSaveT);
  monthSaveT = setTimeout(() => {
    Sync.save(App.monthly.key, "monthly", App.monthly.payload);
    updateSyncLabel();
  }, 1100);
}

function monthlyPrintHtml(p) {
  const rows = (p.weeks || []).map((w) =>
    '<tr><td>' + esc(w.label) + '</td><td>' + esc(w.from + "~" + w.to) + '</td><td>' + esc(w.subject) + '</td><td>' + esc(w.subSubject) + '</td>' +
    '<td class="pre">' + esc(w.activities) + '</td><td class="pre">' + esc(w.events) + '</td><td class="pre">' + esc(w.safety) + '</td><td class="pre">' + esc(w.health) + '</td></tr>').join("");
  return '<div class="a4"><div class="doc-title">월 간 보 육 계 획 안</div>' +
    '<table class="form"><tr><th>어린이집</th><td>' + esc(p.center) + '</td><th>반</th><td>' + esc(p.className) + " (" + esc(p.ageLabel) + ')</td><th>담임</th><td>' + esc(p.teacher) + '</td><th>원장</th><td>' + esc(p.director) + '</td></tr>' +
    '<tr><th>월 주제</th><td colspan="3">' + esc(p.theme) + '</td><th>이달의 목표</th><td colspan="3">' + esc(p.monthlyGoal) + '</td></tr></table>' +
    '<table class="form" style="margin-top:6px"><tr><th style="width:9%">주</th><th style="width:12%">기간</th><th style="width:13%">주제</th><th style="width:14%">소주제</th><th style="width:20%">주간 활동</th><th style="width:12%">행사</th><th style="width:10%">안전교육</th><th style="width:10%">건강교육</th></tr>' + rows +
    '<tr><th>이달의 행사</th><td colspan="7" class="pre">' + esc(p.events) + '</td></tr>' +
    '<tr><th>안전·건강 계획</th><td colspan="7" class="pre">' + esc(p.safetyPlan) + '</td></tr></table>' +
    '<div class="foot"><span>' + esc(p.center) + " · " + esc(p.className) + '</span><span>' + esc(p.title) + '</span></div></div>';
}

function monthlyFromJournal() {
  const p = App.monthly.payload;
  const month = p.month;
  let n = 0;
  (p.weeks || []).forEach((w, i) => {
    const jd = Sync.getDoc("journal:" + month + "-" + (i + 1));
    if (!jd || !jd.payload) return;
    if (!w.subject && jd.payload.subject) { w.subject = jd.payload.subject; n++; }
    if (!w.subSubject && jd.payload.subSubject) w.subSubject = jd.payload.subSubject;
    if (!w.goal) w.goal = jd.payload.goal || "";
    const ev = (jd.payload.notes || []).map((t) => String(t || "").split("\n").slice(1).join(" ").trim()).filter(Boolean);
    if (!w.events && ev.length) w.events = ev.slice(0, 3).join(" / ");
  });
  Sync.save(App.monthly.key, "monthly", p);
  render();
  toast(n ? n + "개 주차의 주제를 보육일지에서 가져왔습니다." : "가져올 보육일지 내용이 없습니다.");
}

/* ===================================================================
   상담일지
   =================================================================== */
function renderConsult() {
  const id = App.params[0];
  if (id) return renderConsultEditor(id);
  const docs = listDocs("consult").filter((d) => d.payload).sort((a, b) => String(b.payload.date || "").localeCompare(String(a.payload.date || "")));
  const q = App.consultQ || "";
  const filtered = docs.filter((d) => !q || JSON.stringify(d.payload).indexOf(q) >= 0);
  return '' +
    '<div class="page-head"><div><h2>영유아 상담일지</h2><div class="sub">원아를 골라 상담 내용·지원·후속조치를 남기고 인쇄합니다.</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="c-new">＋ 새 상담일지</button></div>' +
    '<div class="toolbar"><input type="search" id="c-q" placeholder="원아·내용 검색" value="' + esc(q) + '" style="min-width:220px"></div>' +
    (filtered.length ? '<div class="card" style="padding:6px 12px"><div class="list">' + filtered.map((d) => {
      const p = d.payload;
      return '<div class="list-row" data-go="consult/' + encodeURIComponent(p.id) + '">' +
        '<span class="avatar">' + esc((p.childName || "?").slice(0, 1)) + '</span>' +
        '<div class="grow"><div class="t clip">' + esc(p.childName || "원아") + ' · ' + esc(p.type || "상담") + '</div>' +
        '<div class="d clip">' + esc(fmtDate(p.date)) + ' · ' + esc(p.method || "") + ' · ' + esc(String(p.content || "").slice(0, 40)) + '</div></div>' +
        '<span class="muted">›</span></div>';
    }).join("") + '</div></div>' : '<div class="card"><div class="empty"><span class="big">💬</span>상담일지가 없습니다. 오른쪽 위 <b>새 상담일지</b>로 시작하세요.</div></div>');
}

function newConsult() {
  const p = {
    id: uid("c"), date: todayStr(), childId: "", childName: "", className: (App.settings || {}).className || "",
    guardian: "", phone: "", type: "정기", method: "대면", place: "", reason: "",
    content: "", support: "", followup: "", teacher: ((App.settings || {}).homeroom || [])[0] || "", nextDate: "", status: "작성중"
  };
  /* 처음 고친 순간에 저장한다 — 열어만 보고 닫으면 빈 문서가 쌓이지 않는다 */
  App.draft = { key: "consult:" + p.id, kind: "consult", payload: p };
  go("consult/" + p.id);
}

function renderConsultEditor(id) {
  const d = Sync.getDoc("consult:" + id);
  const p = (d && d.payload) || (App.draft && App.draft.key === "consult:" + id ? App.draft.payload : null);
  if (!p) return '<div class="card"><div class="empty">상담일지를 찾지 못했습니다. <button class="btn sm" data-act="c-back">목록</button></div></div>';
  App.record = { key: "consult:" + id, kind: "consult", payload: p };
  const existed = !!d;
  Undo.bind(App.record.key, "consult", () => App.record.payload,
    (np) => { App.record.payload = np; if (App.draft && App.draft.key === App.record.key) App.draft.payload = np; },
    (np) => {
      if (!existed && Undo.atBaseline()) {
        delete Sync.docs[App.record.key];
        Sync.queue = Sync.queue.filter((q) => q.key !== App.record.key);
        Sync.saveLocal();
      } else Sync.save(App.record.key, "consult", np);
    }, "상담일지");
  const kids = getChildren();
  return '' +
    '<div class="page-head"><div><h2>상담일지</h2><div class="sub">' + esc(fmtDate(p.date)) + ' · ' + esc(p.childName || "원아 미선택") + '</div></div>' +
      '<div class="spacer"></div><span class="undo-group">' + undoButtons() + '</span>' +
      '<button class="btn sm" data-act="c-back">목록</button>' +
      '<button class="btn sm" data-act="c-print">🖨️ 인쇄</button>' +
      '<button class="btn sm danger" data-act="c-del">삭제</button></div>' +
    '<div class="card"><div class="grid c3">' +
      '<label class="field"><span>상담일</span><input type="date" data-rf="date" value="' + esc(p.date) + '"></label>' +
      '<label class="field"><span>원아</span><select data-rf="childId">' + childOptions(kids, p.childId) + '</select></label>' +
      '<label class="field"><span>상담유형</span><select data-rf="type">' + CONSULT_TYPES.map((t) => '<option' + (p.type === t ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>' +
      '<label class="field"><span>상담방법</span><select data-rf="method">' + CONSULT_METHODS.map((t) => '<option' + (p.method === t ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>' +
      '<label class="field"><span>보호자</span><input data-rf="guardian" value="' + esc(p.guardian) + '"></label>' +
      '<label class="field"><span>연락처</span><input data-rf="phone" value="' + esc(p.phone) + '" inputmode="tel"></label>' +
      '<label class="field"><span>상담 교사</span><input data-rf="teacher" value="' + esc(p.teacher) + '"></label>' +
      '<label class="field"><span>다음 상담일</span><input type="date" data-rf="nextDate" value="' + esc(p.nextDate) + '"></label>' +
      '<label class="field"><span>상태</span><select data-rf="status">' + ["작성중", "완료", "보류"].map((t) => '<option' + (p.status === t ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>' +
    '</div>' +
    '<label class="field"><span>상담 사유</span><input data-rf="reason" value="' + esc(p.reason) + '" placeholder="예: 또래 관계 적응 상담"></label>' +
    '<label class="field"><span>상담 내용</span><textarea data-rf="content" rows="7">' + esc(p.content) + '</textarea></label>' +
    '<label class="field"><span>교사 지원</span><textarea data-rf="support" rows="4">' + esc(p.support) + '</textarea></label>' +
    '<label class="field"><span>후속 조치</span><textarea data-rf="followup" rows="3">' + esc(p.followup) + '</textarea></label>' +
    '<div id="r-status" class="saved-flash">자동 저장됩니다</div></div>';
}

function childOptions(kids, sel) {
  return '<option value="">원아를 고르세요</option>' + kids.map((k) =>
    '<option value="' + esc(k.id) + '"' + (k.id === sel ? " selected" : "") + '>' + esc(k.name) + ' (' + esc(k.className || "") + ')</option>').join("");
}

function bindDocFormEvents() {
  const cq = document.querySelector("#c-q");
  if (cq) cq.addEventListener("input", () => {
    App.consultQ = cq.value;
    clearTimeout(window._cqT);
    window._cqT = setTimeout(() => { render(); const e = document.querySelector("#c-q"); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } }, 260);
  });
  $$("[data-rf]").forEach((el) => {
    const ev = (el.tagName === "SELECT" || el.type === "date") ? "change" : "input";
    el.addEventListener(ev, () => {
      const r = App.record;
      if (!r) return;
      const f = el.dataset.rf;
      r.payload[f] = el.value;
      if (f === "childId") {
        const c = childById(el.value);
        if (c) {
          r.payload.childName = c.name;
          r.payload.className = c.className || r.payload.className;
          r.payload.guardian = c.guardian || r.payload.guardian;
          r.payload.phone = c.phone || r.payload.phone;
        }
      }
      scheduleRecordSave();
      Undo.record('[data-rf="' + f + '"]');
    });
  });
}

let recSaveT = null;
function scheduleRecordSave() {
  const st = $("#r-status");
  if (st) st.textContent = "저장 중…";
  clearTimeout(recSaveT);
  recSaveT = setTimeout(() => {
    const r = App.record;
    if (!r) return;
    Sync.save(r.key, r.kind, r.payload);
    if (st) st.textContent = "저장됨 · " + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
    updateSyncLabel();
  }, 900);
}

function consultPrintHtml(p) {
  const row = (th, v, cls) => '<tr><th>' + esc(th) + '</th><td colspan="3" class="' + (cls || "") + '">' + nl2br(v) + '</td></tr>';
  return '<div class="a4"><div class="doc-title">영 유 아 상 담 일 지</div>' +
    '<table class="form"><tr><th>원아명</th><td>' + esc(p.childName) + '</td><th>반</th><td>' + esc(p.className) + '</td></tr>' +
    '<tr><th>상담일</th><td>' + esc(fmtDate(p.date)) + '</td><th>상담유형</th><td>' + esc(p.type) + '</td></tr>' +
    '<tr><th>보호자</th><td>' + esc(p.guardian) + '</td><th>연락처</th><td>' + esc(p.phone) + '</td></tr>' +
    '<tr><th>상담방법</th><td>' + esc(p.method) + '</td><th>담당교사</th><td>' + esc(p.teacher) + '</td></tr>' +
    '</table>' +
    '<table class="form" style="margin-top:6px">' +
    row("상담 사유", p.reason) + row("상담 내용", p.content) + row("교사 지원", p.support) + row("후속 조치", p.followup) +
    '<tr><th>다음 상담</th><td>' + esc(fmtDate(p.nextDate)) + '</td><th>상태</th><td>' + esc(p.status) + '</td></tr>' +
    '</table>' +
    '<table class="form" style="margin-top:10px"><tr><th style="width:33%">담임</th><th style="width:33%">원장</th><th>보호자 확인</th></tr>' +
    '<tr><td style="height:26mm;vertical-align:bottom;text-align:right">' + esc(p.teacher) + ' (서명)</td>' +
    '<td style="vertical-align:bottom;text-align:right">' + esc((getSettings() || {}).director || "") + ' (서명)</td>' +
    '<td style="vertical-align:bottom;text-align:right">(서명)</td></tr></table>' +
    '<div class="foot"><span>' + esc((getSettings() || {}).center || "") + " · " + esc((getSettings() || {}).className || "") + '</span><span>영유아 상담일지</span></div></div>';
}

/* ===================================================================
   관찰일지
   =================================================================== */
function renderObserve() {
  const id = App.params[0];
  if (id) return renderObserveEditor(id);
  const docs = listDocs("observe").filter((d) => d.payload).sort((a, b) => String(b.payload.date || "").localeCompare(String(a.payload.date || "")));
  return '' +
    '<div class="page-head"><div><h2>영유아 관찰일지</h2><div class="sub">표준보육과정 6개 영역으로 관찰·해석·지원계획을 남깁니다.</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="o-new">＋ 새 관찰일지</button></div>' +
    (docs.length ? '<div class="card" style="padding:6px 12px"><div class="list">' + docs.map((d) => {
      const p = d.payload;
      return '<div class="list-row" data-go="observe/' + encodeURIComponent(p.id) + '">' +
        '<span class="avatar mint">' + esc((p.childName || "?").slice(0, 1)) + '</span><div class="grow">' +
        '<div class="t clip">' + esc(p.childName || "원아") + ' · ' + esc(p.area || "영역") + '</div>' +
        '<div class="d clip">' + esc(fmtDate(p.date)) + ' · ' + esc(String(p.content || "").slice(0, 44)) + '</div></div><span class="muted">›</span></div>';
    }).join("") + '</div></div>' : '<div class="card"><div class="empty"><span class="big">🔍</span>관찰일지가 없습니다.</div></div>');
}

function newObserve() {
  const p = {
    id: uid("o"), date: todayStr(), childId: "", childName: "", className: (App.settings || {}).className || "",
    area: AREAS[0], content: "", interpret: "", plan: "", teacher: ((App.settings || {}).homeroom || [])[0] || "", term: ""
  };
  App.draft = { key: "observe:" + p.id, kind: "observe", payload: p };
  go("observe/" + p.id);
}

function renderObserveEditor(id) {
  const d = Sync.getDoc("observe:" + id);
  const p = (d && d.payload) || (App.draft && App.draft.key === "observe:" + id ? App.draft.payload : null);
  if (!p) return '<div class="card"><div class="empty">관찰일지를 찾지 못했습니다.</div></div>';
  App.record = { key: "observe:" + id, kind: "observe", payload: p };
  const existed = !!d;
  Undo.bind(App.record.key, "observe", () => App.record.payload,
    (np) => { App.record.payload = np; if (App.draft && App.draft.key === App.record.key) App.draft.payload = np; },
    (np) => {
      if (!existed && Undo.atBaseline()) {
        delete Sync.docs[App.record.key];
        Sync.queue = Sync.queue.filter((q) => q.key !== App.record.key);
        Sync.saveLocal();
      } else Sync.save(App.record.key, "observe", np);
    }, "관찰일지");
  return '' +
    '<div class="page-head"><div><h2>관찰일지</h2><div class="sub">' + esc(fmtDate(p.date)) + ' · ' + esc(p.childName || "원아 미선택") + '</div></div>' +
      '<div class="spacer"></div><span class="undo-group">' + undoButtons() + '</span>' +
      '<button class="btn sm" data-act="o-back">목록</button>' +
      '<button class="btn sm" data-act="o-print">🖨️ 인쇄</button>' +
      '<button class="btn sm danger" data-act="o-del">삭제</button></div>' +
    '<div class="card"><div class="grid c3">' +
      '<label class="field"><span>관찰일</span><input type="date" data-rf="date" value="' + esc(p.date) + '"></label>' +
      '<label class="field"><span>원아</span><select data-rf="childId">' + childOptions(getChildren(), p.childId) + '</select></label>' +
      '<label class="field"><span>영역</span><select data-rf="area">' + AREAS.map((a) => '<option' + (p.area === a ? " selected" : "") + '>' + a + '</option>').join("") + '</select></label>' +
    '</div>' +
    '<label class="field"><span>관찰 내용 (사실 그대로)</span><textarea data-rf="content" rows="6">' + esc(p.content) + '</textarea></label>' +
    '<label class="field"><span>해석 (발달적 의미)</span><textarea data-rf="interpret" rows="4">' + esc(p.interpret) + '</textarea></label>' +
    '<label class="field"><span>지원 계획</span><textarea data-rf="plan" rows="4">' + esc(p.plan) + '</textarea></label>' +
    '<label class="field"><span>관찰 교사</span><input data-rf="teacher" value="' + esc(p.teacher) + '"></label>' +
    '<div id="r-status" class="saved-flash">자동 저장됩니다</div></div>';
}

function observePrintHtml(p) {
  return '<div class="a4"><div class="doc-title">영 유 아 관 찰 일 지</div>' +
    '<table class="form"><tr><th>원아명</th><td>' + esc(p.childName) + '</td><th>반</th><td>' + esc(p.className) + '</td></tr>' +
    '<tr><th>관찰일</th><td>' + esc(fmtDate(p.date)) + '</td><th>관찰영역</th><td>' + esc(p.area) + '</td></tr></table>' +
    '<table class="form" style="margin-top:6px">' +
    '<tr><th>관찰 내용</th><td class="pre" style="height:55mm;vertical-align:top">' + nl2br(p.content) + '</td></tr>' +
    '<tr><th>해석</th><td class="pre" style="height:35mm;vertical-align:top">' + nl2br(p.interpret) + '</td></tr>' +
    '<tr><th>지원 계획</th><td class="pre" style="height:35mm;vertical-align:top">' + nl2br(p.plan) + '</td></tr></table>' +
    '<table class="form" style="margin-top:10px"><tr><th style="width:33%">관찰교사</th><th style="width:33%">담임</th><th>원장</th></tr>' +
    '<tr><td style="height:22mm;vertical-align:bottom;text-align:right">' + esc(p.teacher) + ' (서명)</td>' +
    '<td style="vertical-align:bottom;text-align:right">' + esc(((getSettings() || {}).homeroom || [])[0] || "") + ' (서명)</td>' +
    '<td style="vertical-align:bottom;text-align:right">' + esc((getSettings() || {}).director || "") + ' (서명)</td></tr></table>' +
    '<div class="foot"><span>' + esc((getSettings() || {}).center || "") + '</span><span>영유아 관찰일지</span></div></div>';
}

/* ===================================================================
   투약 · 등하원/건강 체크
   =================================================================== */
function healthPayloadFor(dateStr) {
  const key = "health:" + dateStr;
  const d = Sync.getDoc(key);
  if (d && d.payload) return { key: key, payload: d.payload, exists: true };
  return {
    key: key, exists: false,
    payload: { date: dateStr, teacher: ((App.settings || {}).homeroom || [])[0] || "", memo: "", rows: [] }
  };
}
function healthRowFor(child) {
  return {
    childId: child.id, name: child.name, attendIn: "", attendOut: "", temp: "", meal: "", sleep: "",
    diaper: "", note: "", medName: "", medTime: "", medDose: "", medConsent: false, allergy: child.note || ""
  };
}

function renderHealth() {
  const tab = App.params[1] || "day";
  const dateStr = App.params[0] || todayStr();
  App.healthDate = dateStr;
  const head = '<div class="page-head"><div><h2>투약 · 건강·안전 체크</h2><div class="sub">날짜별 투약·기저귀·수면·식사·체온과 법정의무교육 이수 현황</div></div>' +
    '<div class="spacer"></div><div class="row"><button class="btn sm ' + (tab === "day" ? "primary" : "") + '" data-act="h-tab-day">일일 체크</button>' +
    '<button class="btn sm ' + (tab === "edu" ? "primary" : "") + '" data-act="h-tab-edu">법정의무교육</button></div></div>';
  if (tab === "edu") return head + renderEdu();
  const h = healthPayloadFor(dateStr);
  if (!h.payload.rows || !h.payload.rows.length) {
    const kids = getChildren();
    h.payload.rows = kids.map(healthRowFor);
  }
  App.health = { key: h.key, payload: h.payload };
  const p = h.payload;
  Undo.bind(h.key, "health", () => App.health.payload,
    (np) => { App.health.payload = np; },
    (np) => {
      if (!h.exists && Undo.atBaseline()) {
        delete Sync.docs[h.key];
        Sync.queue = Sync.queue.filter((q) => q.key !== h.key);
        Sync.saveLocal();
      } else Sync.save(h.key, "health", np);
    }, "투약·건강");
  return head +
    '<div class="toolbar"><button class="btn sm" data-act="h-prev">‹ 이전 날</button>' +
      '<input type="date" id="h-date" value="' + esc(dateStr) + '">' +
      '<button class="btn sm" data-act="h-next">다음 날 ›</button>' +
      '<button class="btn sm" data-act="h-refresh">원아 명단으로 채우기</button>' +
      '<span class="undo-group">' + undoButtons() + '</span>' +
      '<span class="spacer" style="flex:1"></span>' +
      '<button class="btn sm" data-act="h-print">🖨️ 인쇄 미리보기</button></div>' +
    '<div class="card" style="padding:8px"><div class="table-scroll"><table class="data" id="h-table">' +
      '<thead><tr><th>원아</th><th>등원</th><th>하원</th><th>체온</th><th>식사</th><th>수면</th><th>기저귀</th><th>투약(약명·시간·용량)</th><th>보호자 동의</th><th>비고</th></tr></thead><tbody>' +
      (p.rows || []).map((r, i) => '<tr data-i="' + i + '">' +
        '<td><b>' + esc(r.name) + '</b>' + (r.allergy ? '<div class="muted" style="font-size:11px">' + esc(r.allergy) + '</div>' : '') + '</td>' +
        hcell(i, "attendIn", r.attendIn) + hcell(i, "attendOut", r.attendOut) +
        '<td><input data-hf="temp" data-i="' + i + '" value="' + esc(r.temp) + '" placeholder="36.5" style="width:60px"></td>' +
        hcell(i, "meal") + hcell(i, "sleep") + hcell(i, "diaper") +
        '<td style="min-width:170px"><input data-hf="medName" data-i="' + i + '" value="' + esc(r.medName) + '" placeholder="약명" style="width:70px"> ' +
        '<input data-hf="medTime" data-i="' + i + '" value="' + esc(r.medTime) + '" placeholder="시간" style="width:50px"> ' +
        '<input data-hf="medDose" data-i="' + i + '" value="' + esc(r.medDose) + '" placeholder="용량" style="width:46px"></td>' +
        '<td style="text-align:center"><input type="checkbox" data-hf="medConsent" data-i="' + i + '"' + (r.medConsent ? " checked" : "") + '></td>' +
        '<td><input data-hf="note" data-i="' + i + '" value="' + esc(r.note) + '" style="width:120px"></td></tr>').join("") +
      '</tbody></table></div>' +
      (p.rows && p.rows.length ? "" : '<div class="empty">원아 명단이 비어 있습니다. <b>원아 명단</b>에서 먼저 원아를 등록하거나 엑셀로 올려 주세요.</div>') +
      '</div>' +
    '<div class="card"><label class="field"><span>담임</span><input data-hmeta="teacher" value="' + esc(p.teacher) + '"></label>' +
      '<label class="field"><span>오늘의 특이사항 · 전달사항</span><textarea data-hmeta="memo" rows="3">' + esc(p.memo) + '</textarea></label>' +
      '<div id="r-status" class="saved-flash">자동 저장됩니다</div></div>';
}
function hcell(i, f, v) {
  return '<td><input data-hf="' + f + '" data-i="' + i + '" value="' + esc(v) + '" style="width:74px"></td>';
}

function bindHealthEvents() {
  const d = $("#h-date");
  if (d) d.addEventListener("change", () => { if (d.value) go("health/" + d.value); });
  $$("[data-hf]").forEach((el) => {
    el.addEventListener(el.type === "checkbox" ? "change" : "input", () => {
      const i = Number(el.dataset.i);
      const r = App.health.payload.rows[i];
      if (!r) return;
      r[el.dataset.hf] = el.type === "checkbox" ? el.checked : el.value;
      Undo.record('[data-hf="' + el.dataset.hf + '"][data-i="' + i + '"]');
      scheduleHealthSave();
    });
  });
  $$("[data-hmeta]").forEach((el) => {
    el.addEventListener("input", () => {
      App.health.payload[el.dataset.hmeta] = el.value;
      Undo.record('[data-hmeta="' + el.dataset.hmeta + '"]');
      scheduleHealthSave();
    });
  });
}
let healthSaveT = null;
function scheduleHealthSave() {
  const st = $("#r-status");
  if (st) st.textContent = "저장 중…";
  clearTimeout(healthSaveT);
  healthSaveT = setTimeout(() => {
    if (!App.health) return;
    Sync.save(App.health.key, "health", App.health.payload);
    if (st) st.textContent = "저장됨";
    updateSyncLabel();
  }, 900);
}

function renderEdu() {
  const year = String(new Date().getFullYear());
  const e = Sync.getPayload("edu:" + year, null) || { year: year, items: {} };
  App.edu = { key: "edu:" + year, year: year, payload: e };
  return '<div class="card"><h3>🏅 ' + year + '년 법정의무교육 이수 현황</h3>' +
    '<div class="table-scroll"><table class="data"><thead><tr><th>교육</th><th>이수</th><th>이수일</th><th>비고</th></tr></thead><tbody>' +
    EDU_ITEMS.map((it) => {
      const d = (e.items && e.items[it.k]) || {};
      return '<tr><td><b>' + esc(it.label) + '</b></td>' +
        '<td><input type="checkbox" data-ef="' + it.k + '.done"' + (d.done ? " checked" : "") + '></td>' +
        '<td><input type="date" data-ef="' + it.k + '.date" value="' + esc(d.date || "") + '"></td>' +
        '<td><input data-ef="' + it.k + '.note" value="' + esc(d.note || "") + '" placeholder="교육기관·시간" style="width:100%"></td></tr>';
    }).join("") + '</tbody></table></div>' +
    '<p class="hint">체크하면 홈 화면 배지에 바로 반영됩니다. 어린이집 평가·지도점검 때 이 표를 인쇄해 쓰세요.</p>' +
    '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="e-print">🖨️ 인쇄</button></div></div>';
}
function bindEduEvents() {
  $$("[data-ef]").forEach((el) => {
    el.addEventListener(el.type === "checkbox" ? "change" : "change", () => {
      const [k, f] = el.dataset.ef.split(".");
      const p = App.edu.payload;
      p.items = p.items || {};
      p.items[k] = p.items[k] || {};
      p.items[k][f] = el.type === "checkbox" ? el.checked : el.value;
      Sync.save(App.edu.key, "edu", p);
      updateSyncLabel();
    });
  });
}

function healthPrintHtml(p) {
  const rows = (p.rows || []).map((r) => '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.attendIn) + '</td><td>' + esc(r.attendOut) + '</td><td>' + esc(r.temp) + '</td>' +
    '<td>' + esc(r.meal) + '</td><td>' + esc(r.sleep) + '</td><td>' + esc(r.diaper) + '</td>' +
    '<td>' + esc([r.medName, r.medTime, r.medDose].filter(Boolean).join(" / ")) + '</td><td>' + (r.medConsent ? "☑" : "☐") + '</td><td>' + esc(r.note) + '</td></tr>').join("");
  return '<div class="a4"><div class="doc-title">투 약 · 건 강 관 리 기 록</div>' +
    '<table class="form"><tr><th>일자</th><td>' + esc(fmtDate(p.date)) + '</td><th>반</th><td>' + esc((getSettings() || {}).className || "") + '</td>' +
    '<th>담임</th><td>' + esc(p.teacher) + '</td></tr></table>' +
    '<table class="form" style="margin-top:6px"><tr><th>이름</th><th>등원</th><th>하원</th><th>체온</th><th>식사</th><th>수면</th><th>기저귀</th><th>투약(약명/시간/용량)</th><th>동의</th><th>비고</th></tr>' + rows + '</table>' +
    '<table class="form" style="margin-top:8px"><tr><th style="width:18%">특이사항</th><td class="pre" style="height:22mm">' + esc(p.memo) + '</td></tr></table>' +
    '<div class="foot"><span>' + esc((getSettings() || {}).center || "") + '</span><span>투약·건강 관리 기록</span></div></div>';
}

function eduPrintHtml(e) {
  const rows = EDU_ITEMS.map((it) => {
    const d = (e.items && e.items[it.k]) || {};
    return '<tr><td>' + esc(it.label) + '</td><td style="text-align:center">' + (d.done ? "O" : "") + '</td><td>' + esc(fmtDate(d.date)) + '</td><td>' + esc(d.note || "") + '</td></tr>';
  }).join("");
  return '<div class="a4"><div class="doc-title">법 정 의 무 교 육 이 수 현 황</div>' +
    '<table class="form"><tr><th>어린이집</th><td>' + esc((getSettings() || {}).center || "") + '</td><th>연도</th><td>' + esc(e.year) + '</td></tr></table>' +
    '<table class="form" style="margin-top:6px"><tr><th style="width:40%">교육명</th><th style="width:12%">이수</th><th style="width:20%">이수일</th><th>비고</th></tr>' + rows + '</table>' +
    '<div class="foot"><span>' + esc((getSettings() || {}).center || "") + '</span><span>' + esc(e.year) + '년</span></div></div>';
}

/* ===================================================================
   원아 명단
   =================================================================== */
function renderChildren() {
  const id = App.params[0];
  if (id) return renderChildDetail(id);
  const kids = getChildren();
  const q = (App.kidQ || "").trim();
  const list = kids.filter((k) => !q || (k.name + k.className + k.guardian + k.note).indexOf(q) >= 0);
  return '' +
    '<div class="page-head"><div><h2>원아 명단</h2><div class="sub">엑셀·CSV로 한 번에 올리거나 직접 추가합니다. 문서에서 클릭 한 번으로 연결됩니다.</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="k-add">＋ 원아 추가</button></div>' +
    '<div class="toolbar">' +
      '<input type="search" id="k-q" placeholder="이름·반·보호자 검색" value="' + esc(q) + '" style="min-width:200px">' +
      '<label class="btn sm" style="cursor:pointer">📎 엑셀·CSV 올리기<input type="file" id="k-file" accept=".xlsx,.xls,.csv" hidden></label>' +
      '<button class="btn sm" data-act="k-template">빈 양식 내려받기</button>' +
      '<span class="spacer" style="flex:1"></span><button class="btn sm" data-act="k-print">🖨️ 명단 인쇄</button></div>' +
    (list.length ? '<div class="card" style="padding:6px 10px"><div class="table-scroll"><table class="data">' +
      '<thead><tr><th>이름</th><th>반</th><th>생년월일</th><th>성별</th><th>보호자</th><th>연락처</th><th>특이사항·알레르기</th><th>입소일</th><th></th></tr></thead><tbody>' +
      list.map((k) => '<tr><td><b>' + esc(k.name) + '</b></td><td>' + esc(k.className || "") + '</td><td>' + esc(fmtDate(k.birth)) + '</td>' +
        '<td>' + esc(k.gender || "") + '</td><td>' + esc(k.guardian || "") + '</td><td>' + esc(k.phone || "") + '</td>' +
        '<td class="muted" style="max-width:220px">' + esc(k.note || "") + '</td><td>' + esc(fmtDate(k.joinDate)) + '</td>' +
        '<td class="num"><button class="btn sm" data-act="k-edit" data-id="' + esc(k.id) + '">편집</button> ' +
        '<button class="btn sm" data-go="children/' + encodeURIComponent(k.id) + '">모아보기</button></td></tr>').join("") +
      '</tbody></table></div></div>' : '<div class="card"><div class="empty"><span class="big">🧒</span>등록된 원아가 없습니다.<br>엑셀·CSV를 올리면 문서에서 바로 연결할 수 있어요.</div></div>') +
    '<p class="hint">엑셀 머리글 예: 이름 · 반 · 생년월일 · 성별 · 보호자 · 연락처 · 특이사항 · 입소일 (순서는 달라도 됩니다)</p>';
}

function bindChildrenEvents() {
  const q = $("#k-q");
  if (q) q.addEventListener("input", () => { App.kidQ = q.value; clearTimeout(window._kqT); window._kqT = setTimeout(() => { render(); const e = $("#k-q"); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } }, 260); });
  const f = $("#k-file");
  if (f) f.addEventListener("change", () => importChildren(f.files[0]));
}

function renderChildDetail(id) {
  const k = childById(id);
  if (!k) return '<div class="card"><div class="empty">원아를 찾지 못했습니다.</div></div>';
  const consults = listDocs("consult").filter((d) => d.payload && (d.payload.childId === id || d.payload.childName === k.name)).map((d) => ({ kind: "consult", d: d }));
  const observes = listDocs("observe").filter((d) => d.payload && (d.payload.childId === id || d.payload.childName === k.name)).map((d) => ({ kind: "observe", d: d }));
  const meds = [];
  listDocs("health").forEach((d) => {
    const p = d.payload || {};
    (p.rows || []).forEach((r) => {
      if (r.childId === id && (r.medName || r.note || r.temp)) meds.push({ kind: "health", date: p.date, r: r });
    });
  });
  const tl = consults.map((x) => ({ date: x.d.payload.date, cls: "c", t: "상담 · " + (x.d.payload.type || ""), x: x.d.payload.content, go: "consult/" + x.d.payload.id }))
    .concat(observes.map((x) => ({ date: x.d.payload.date, cls: "o", t: "관찰 · " + (x.d.payload.area || ""), x: x.d.payload.content, go: "observe/" + x.d.payload.id })))
    .concat(meds.map((x) => ({ date: x.date, cls: "m", t: "투약·건강", x: [x.r.medName && "약: " + x.r.medName, x.r.temp && "체온 " + x.r.temp, x.r.note].filter(Boolean).join(" · "), go: "health/" + x.date })))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  return '' +
    '<div class="page-head"><div><h2>' + esc(k.name) + '</h2><div class="sub">' + esc(k.className || "") + ' · ' + esc(fmtDate(k.birth)) + ' · ' + esc(k.gender || "") + '</div></div>' +
      '<div class="spacer"></div><button class="btn sm" data-act="k-back">원아 명단</button>' +
      '<button class="btn sm" data-act="k-edit" data-id="' + esc(k.id) + '">편집</button></div>' +
    '<div class="grid c2"><div class="card"><h3>기본 정보</h3>' +
      '<table class="data"><tbody><tr><th>보호자</th><td>' + esc(k.guardian || "—") + '</td></tr>' +
      '<tr><th>연락처</th><td>' + esc(k.phone || "—") + '</td></tr>' +
      '<tr><th>입소일</th><td>' + esc(fmtDate(k.joinDate) || "—") + '</td></tr>' +
      '<tr><th>특이사항</th><td style="white-space:pre-wrap">' + esc(k.note || "—") + '</td></tr></tbody></table></div>' +
    '<div class="card"><h3>요약</h3><div class="row"><span class="tag">상담 ' + consults.length + '</span><span class="tag gray">관찰 ' + observes.length + '</span><span class="tag peach">투약·건강 ' + meds.length + '</span></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="k-new-consult" data-id="' + esc(id) + '">＋ 상담일지</button>' +
      '<button class="btn sm" data-act="k-new-observe" data-id="' + esc(id) + '">＋ 관찰일지</button></div></div></div>' +
    '<div class="card" style="margin-top:14px"><h3>원아별 타임라인</h3>' +
      (tl.length ? '<div class="tl">' + tl.map((x) => '<div class="tl-item ' + x.cls + '"><div class="tl-d">' + esc(fmtDate(x.date)) + '</div>' +
        '<div class="tl-t"><a href="#/' + esc(x.go) + '">' + esc(x.t) + '</a></div><div class="tl-x">' + esc(String(x.x || "").slice(0, 160)) + '</div></div>').join("") + '</div>'
        : '<div class="empty">아직 기록이 없습니다.</div>') + '</div>';
}

function childForm(k) {
  return '<div class="grid c2">' +
    fieldInput("kf-name", "이름", k.name) + fieldInput("kf-class", "반", k.className || (App.settings || {}).className) +
    '<label class="field"><span>생년월일</span><input type="date" id="kf-birth" value="' + esc(k.birth || "") + '"></label>' +
    '<label class="field"><span>성별</span><select id="kf-gender"><option value="">선택</option>' +
      ["남", "여"].map((g) => '<option' + (k.gender === g ? " selected" : "") + '>' + g + '</option>').join("") + '</select></label>' +
    fieldInput("kf-guardian", "보호자명", k.guardian) + fieldInput("kf-phone", "연락처", k.phone) +
    '<label class="field"><span>입소일</span><input type="date" id="kf-join" value="' + esc(k.joinDate || "") + '"></label>' +
    '</div><label class="field"><span>특이사항 · 알레르기</span><textarea id="kf-note" rows="3">' + esc(k.note || "") + '</textarea></label>';
}
function childFormData() {
  return {
    name: $("#kf-name").value.trim(), className: $("#kf-class").value.trim(),
    birth: $("#kf-birth").value, gender: $("#kf-gender").value,
    guardian: $("#kf-guardian").value.trim(), phone: $("#kf-phone").value.trim(),
    joinDate: $("#kf-join").value, note: $("#kf-note").value.trim()
  };
}

async function importChildren(file) {
  if (!file) return;
  try {
    let wb;
    if (/\.csv$/i.test(file.name)) {
      const text = await file.text();
      wb = XLSX.read(text, { type: "string" });
    } else {
      const buf = await file.arrayBuffer();
      wb = XLSX.read(buf, { type: "array" });
    }
    const sh = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sh, { header: 1, raw: false, defval: "" });
    const parsed = parseChildRows(rows);
    if (!parsed.length) return toast("원아 이름을 찾지 못했습니다. 머리글에 '이름'이 있는지 확인해 주세요.", 4000);
    const kids = getChildren().slice();
    let added = 0, updated = 0;
    parsed.forEach((p) => {
      const found = kids.find((k) => k.name === p.name && String(k.birth || "") === String(p.birth || ""));
      if (found) { Object.assign(found, p, { id: found.id }); updated++; }
      else { kids.push(Object.assign({ id: uid("k") }, p)); added++; }
    });
    saveChildren(kids);
    render();
    toast("원아 " + added + "명 추가 · " + updated + "명 갱신했습니다.");
  } catch (e) {
    toast("파일을 읽지 못했습니다: " + (e && e.message || e), 4000);
  }
}

const CHILD_ALIAS = {
  name: ["이름", "성명", "원아명", "원아", "유아명", "아동명"],
  className: ["반", "반명", "학급", "소속반"],
  birth: ["생년월일", "생일", "출생일", "생년월일(8자리)"],
  gender: ["성별"],
  guardian: ["보호자", "보호자명", "부모", "모", "부", "학부모"],
  phone: ["연락처", "전화", "전화번호", "휴대폰", "보호자연락처", "핸드폰"],
  note: ["특이사항", "알레르기", "비고", "특이", "건강특이사항"],
  joinDate: ["입소일", "입학일", "등록일", "원입소일"]
};
function normKey(s) { return String(s || "").replace(/[\s()\-_]/g, "").toLowerCase(); }
function parseChildRows(rows) {
  if (!rows || !rows.length) return [];
  let hi = 0, best = -1;
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const score = rows[i].filter((c) => {
      const n = normKey(c);
      return Object.keys(CHILD_ALIAS).some((k) => CHILD_ALIAS[k].some((a) => normKey(a) === n));
    }).length;
    if (score > best) { best = score; hi = i; }
  }
  const header = rows[hi] || [];
  const map = {};
  header.forEach((c, i) => {
    const n = normKey(c);
    Object.keys(CHILD_ALIAS).forEach((k) => {
      if (map[k] == null && CHILD_ALIAS[k].some((a) => normKey(a) === n || (a.length > 1 && n.indexOf(normKey(a)) >= 0))) map[k] = i;
    });
  });
  const out = [];
  for (let r = hi + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = String(row[map.name] == null ? "" : row[map.name]).trim();
    if (!name) continue;
    const get = (k) => (map[k] == null ? "" : String(row[map[k]] == null ? "" : row[map[k]]).trim());
    let birth = get("birth").replace(/[^0-9]/g, "");
    if (birth.length === 8) birth = birth.slice(0, 4) + "-" + birth.slice(4, 6) + "-" + birth.slice(6, 8);
    else if (birth.length === 6) birth = "20" + birth.slice(0, 2) + "-" + birth.slice(2, 4) + "-" + birth.slice(4, 6);
    let join = get("joinDate").replace(/[^0-9]/g, "");
    if (join.length === 8) join = join.slice(0, 4) + "-" + join.slice(4, 6) + "-" + join.slice(6, 8);
    out.push({
      name: name, className: get("className") || (App.settings || {}).className || "",
      birth: birth, gender: get("gender"), guardian: get("guardian"), phone: get("phone"),
      note: get("note"), joinDate: join
    });
  }
  return out;
}

function childrenPrintHtml() {
  const kids = getChildren();
  const rows = kids.map((k, i) => '<tr><td style="text-align:center">' + (i + 1) + '</td><td>' + esc(k.name) + '</td><td>' + esc(fmtDate(k.birth)) + '</td><td>' + esc(k.gender || "") + '</td>' +
    '<td>' + esc(k.guardian || "") + '</td><td>' + esc(k.phone || "") + '</td><td>' + esc(k.note || "") + '</td></tr>').join("");
  return '<div class="a4"><div class="doc-title">원 아 명 단</div>' +
    '<table class="form"><tr><th>어린이집</th><td>' + esc((getSettings() || {}).center || "") + '</td><th>반</th><td>' + esc((getSettings() || {}).className || "") + '</td><th>인원</th><td>' + kids.length + '명</td></tr></table>' +
    '<table class="form" style="margin-top:6px"><tr><th style="width:6%">No</th><th style="width:12%">이름</th><th style="width:14%">생년월일</th><th style="width:7%">성별</th><th style="width:14%">보호자</th><th style="width:17%">연락처</th><th>특이사항·알레르기</th></tr>' + rows + '</table>' +
    '<div class="foot"><span>' + esc((getSettings() || {}).center || "") + '</span><span>원아 명단</span></div></div>';
}

/* ===================================================================
   통합 검색
   =================================================================== */
function renderSearch() {
  const q = App.searchQ || "";
  return '<div class="page-head"><div><h2>통합 검색</h2><div class="sub">보육일지·월계획안·상담·관찰·투약·원아 명단 전체에서 찾고, 결과를 눌러 바로 고칩니다.</div></div></div>' +
    '<div class="toolbar"><input type="search" id="s-q" placeholder="예: 응가, 김하늘, 기침" value="' + esc(q) + '" style="flex:1;min-width:220px">' +
    '<select id="s-kind"><option value="">문서 종류 전체</option>' + [["journal", "보육일지"], ["monthly", "월간계획안"], ["consult", "상담일지"], ["observe", "관찰일지"], ["health", "투약·건강"], ["children", "원아 명단"]].map((x) => '<option value="' + x[0] + '"' + (App.searchKind === x[0] ? " selected" : "") + '>' + x[1] + '</option>').join("") + '</select></div>' +
    '<div id="s-results">' + (q ? searchResultsHtml(q, App.searchKind) : '<div class="card"><div class="empty"><span class="big">🔎</span>검색어를 넣어 보세요. 모든 문서의 내용·원아 이름을 한 번에 찾습니다.</div></div>') + '</div>';
}

function bindSearchEvents() {
  const q = $("#s-q");
  if (q) {
    q.addEventListener("input", () => {
      App.searchQ = q.value;
      clearTimeout(window._sqT);
      window._sqT = setTimeout(() => {
        $("#s-results").innerHTML = App.searchQ ? searchResultsHtml(App.searchQ, App.searchKind) : '<div class="card"><div class="empty"><span class="big">🔎</span>검색어를 넣어 보세요.</div></div>';
      }, 220);
    });
  }
  const k = $("#s-kind");
  if (k) k.addEventListener("change", () => { App.searchKind = k.value; $("#s-results").innerHTML = searchResultsHtml(App.searchQ || "", App.searchKind); });
}

function mark(text, q) {
  const t = esc(text);
  if (!q) return t;
  try {
    const re = new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi");
    return t.replace(re, "<mark>$1</mark>");
  } catch (e) { return t; }
}

function searchResultsHtml(q, kind) {
  if (!q) return "";
  const out = [];
  const ql = q.toLowerCase();
  const hit = (s) => String(s || "").toLowerCase().indexOf(ql) >= 0;

  if (!kind || kind === "journal") {
    ["journal", "journal"].forEach(() => {});
    Object.keys(Sync.docs).forEach((key) => {
      const d = Sync.docs[key];
      if (!d || d.kind !== "journal" || !d.payload) return;
      const p = d.payload;
      const fields = [];
      if (hit(p.subject)) fields.push(["주제", p.subject, "meta:subject"]);
      if (hit(p.subSubject)) fields.push(["소주제", p.subSubject, "meta:subSubject"]);
      if (hit(p.goal)) fields.push(["활동목표", p.goal, "meta:goal"]);
      (p.slots || []).forEach((v, i) => { if (hit(v)) fields.push([SLOT_LABELS[i].split("\n")[0], v, "slot:" + i]); });
      (p.outdoorDays || []).forEach((v, i) => { if (hit(v)) fields.push(["바깥놀이 " + ((p.dayLabels || [])[i] || ""), v, "outdoor:" + i]); });
      (p.eval || []).forEach((v, i) => { if (hit(v)) fields.push(["평가 (" + DAY_KO[i] + ")", v, "eval:" + i]); });
      (p.notes || []).forEach((v, i) => { if (hit(v)) fields.push(["특이사항 (" + DAY_KO[i] + ")", v, "note:" + i]); });
      if (fields.length) {
        const wk = key.split(":")[1];
        const dateFor = (() => { const [y, m, w] = wk.split("-").map(Number); return ymd(new Date(y, m - 1, 1)); })();
        fields.slice(0, 4).forEach((f) => out.push({
          t: "보육일지 · " + (p.period || wk), tag: f[0], date: wk, go: "journal/" + dateFor, focus: f[2], snip: f[1]
        }));
      }
    });
  }
  if (!kind || kind === "monthly") {
    listDocs("monthly").forEach((d) => {
      const p = d.payload; if (!p) return;
      const hits = [];
      ["theme", "monthlyGoal", "events", "safetyPlan"].forEach((f) => { if (hit(p[f])) hits.push([f, p[f]]); });
      (p.weeks || []).forEach((w, i) => { ["subject", "subSubject", "activities", "events", "safety", "health"].forEach((f) => { if (hit(w[f])) hits.push([w.label + " " + f, w[f]]); }); });
      if (hits.length) out.push({ t: "월간계획안 · " + p.month, tag: hits[0][0], date: p.month, go: "monthly/" + p.month, snip: hits[0][1] });
    });
  }
  if (!kind || kind === "consult") {
    listDocs("consult").forEach((d) => {
      const p = d.payload; if (!p) return;
      const hay = [p.childName, p.content, p.support, p.followup, p.reason, p.guardian, p.phone].join("\n");
      if (hit(hay)) out.push({ t: "상담일지 · " + (p.childName || ""), tag: p.type || "", date: p.date, go: "consult/" + p.id, snip: p.content || p.reason || "" });
    });
  }
  if (!kind || kind === "observe") {
    listDocs("observe").forEach((d) => {
      const p = d.payload; if (!p) return;
      const hay = [p.childName, p.content, p.interpret, p.plan, p.area].join("\n");
      if (hit(hay)) out.push({ t: "관찰일지 · " + (p.childName || ""), tag: p.area || "", date: p.date, go: "observe/" + p.id, snip: p.content || "" });
    });
  }
  if (!kind || kind === "health") {
    listDocs("health").forEach((d) => {
      const p = d.payload; if (!p) return;
      (p.rows || []).forEach((r) => {
        const hay = [r.name, r.medName, r.note, r.temp].join(" ");
        if (hit(hay)) out.push({ t: "투약·건강 · " + (r.name || ""), tag: fmtDate(p.date), date: p.date, go: "health/" + p.date, snip: [r.medName, r.temp && "체온 " + r.temp, r.note].filter(Boolean).join(" · ") });
      });
      if (hit(p.memo)) out.push({ t: "투약·건강 · 특이사항", tag: fmtDate(p.date), date: p.date, go: "health/" + p.date, snip: p.memo });
    });
  }
  if (!kind || kind === "children") {
    getChildren().forEach((k) => {
      if (hit([k.name, k.guardian, k.note, k.className, k.phone].join(" "))) {
        out.push({ t: "원아 · " + k.name, tag: k.className || "", date: k.joinDate, go: "children/" + k.id, snip: [k.guardian, k.phone, k.note].filter(Boolean).join(" · ") });
      }
    });
  }
  if (!out.length) return '<div class="card"><div class="empty"><span class="big">🤔</span>"' + esc(q) + '"에 해당하는 내용이 없습니다.</div></div>';
  return '<div class="muted" style="font-size:12.5px;margin-bottom:8px">' + out.length + '건 찾았습니다. 누르면 그 문서의 그 칸으로 이동합니다.</div>' +
    out.map((x) => '<div class="sr" data-go="' + esc(x.go) + '"' + (x.focus ? ' data-focus="' + esc(x.focus) + '"' : '') + '>' +
      '<div class="sr-top"><span class="tag gray">' + esc(x.tag || "") + '</span><span>' + esc(String(x.date || "")) + '</span></div>' +
      '<div class="sr-t">' + mark(x.t, q) + '</div><div class="sr-s">' + mark(String(x.snip || "").slice(0, 300), q) + '</div></div>').join("");
}
