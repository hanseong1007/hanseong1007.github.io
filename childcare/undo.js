/* 보육교사 업무 — ↩️ 되돌리기 · ↪️ 다시 실행
   · 문서 하나(보육일지·월계획안·상담·관찰·투약)마다 스냅샷 스택을 따로 둔다(최근 80단계).
   · 글자를 칠 때마다 쌓지 않고, 같은 칸에서 이어 치는 동안(1.2초 안)은 한 단계로 묶는다.
     그래서 "한 칸 안에서 잘못 지운 글자"도, "다른 칸을 고친 직후의 직전 칸 수정"도 순서대로 되돌아간다.
   · 되돌리면 그 칸으로 화면을 옮기고 잠깐 노랗게 표시해 무엇이 복구됐는지 보여 준다.
   · 되돌린 내용도 자동 저장·서버 동기화에 그대로 반영한다. */

const Undo = {
  LIMIT: 80,            /* 최근 80단계 */
  COALESCE_MS: 1200,    /* 같은 칸에서 이 시간 안에 이어 치면 한 단계 */
  stacks: {},           /* key -> {states:[{p, field, at}], i, lastAt, lastField} */
  target: null,         /* {key, kind, get, set, save, name} */

  clone(p) {
    try { return p == null ? null : JSON.parse(JSON.stringify(p)); } catch (e) { return null; }
  },
  sig(p) {
    try { return JSON.stringify(p == null ? null : p); } catch (e) { return ""; }
  },

  /* 화면을 그릴 때마다 부른다. 다른 곳에서 내용이 바뀌었으면 스택을 새로 시작한다. */
  bind(key, kind, get, set, save, name) {
    if (!key) return null;
    const cur = get();
    const cs = this.sig(cur);
    const st = this.stacks[key];
    const same = st && st.states[st.i] && this.sig(st.states[st.i].p) === cs;
    if (!same) {
      this.stacks[key] = { states: [{ p: this.clone(cur), field: "", at: Date.now() }], i: 0, lastAt: 0, lastField: "" };
    }
    this.target = { key: key, kind: kind, get: get, set: set, save: save || null, name: name || key };
    this.ui();
    return this.stacks[key];
  },
  /* 편집 화면을 벗어나면 대상만 놓는다(스택은 남겨 두었다가 다시 열면 이어진다) */
  detach() { this.target = null; this.ui(); },

  stack() { return this.target ? this.stacks[this.target.key] : null; },
  canUndo() { const st = this.stack(); return !!st && st.i > 0; },
  canRedo() { const st = this.stack(); return !!st && st.i < st.states.length - 1; },
  depth() { const st = this.stack(); return st ? st.i : 0; },
  ahead() { const st = this.stack(); return st ? st.states.length - 1 - st.i : 0; },
  atBaseline() { const st = this.stack(); return !!st && st.i === 0; },

  /* 칸을 고친 뒤(입력 이벤트) 부른다. field = 그 칸의 CSS 선택자 */
  record(field) {
    const t = this.target;
    if (!t) return;
    const st = this.stacks[t.key];
    if (!st) return;
    const cur = t.get();
    const cs = this.sig(cur);
    if (cs === this.sig(st.states[st.i].p)) return;      /* 실제로 바뀐 것이 없으면 쌓지 않는다 */
    const now = Date.now();
    const burst = st.i === st.states.length - 1 && st.lastField === field && (now - st.lastAt) < this.COALESCE_MS;
    if (burst) {
      st.states[st.i].p = this.clone(cur);
      st.states[st.i].at = now;
    } else {
      if (st.i < st.states.length - 1) st.states = st.states.slice(0, st.i + 1);  /* 되돌린 뒤 새로 고치면 앞쪽은 버린다 */
      st.states.push({ p: this.clone(cur), field: field || "", at: now });
      while (st.states.length > this.LIMIT) st.states.shift();
      st.i = st.states.length - 1;
    }
    st.lastAt = now;
    st.lastField = field || "";
    this.ui();
  },

  undo() {
    const st = this.stack();
    if (!st || st.i <= 0) { this.ui(); return false; }
    const field = st.states[st.i].field;    /* 방금 되돌리는 수정이 있던 칸 */
    st.i -= 1;
    this.apply(st, field);
    return true;
  },
  redo() {
    const st = this.stack();
    if (!st || st.i >= st.states.length - 1) { this.ui(); return false; }
    st.i += 1;
    this.apply(st, st.states[st.i].field);
    return true;
  },
  /* 문서를 열었을 때(처음 불러온 원본)로 한 번에 — 부르는 쪽에서 확인 창을 띄운다 */
  baseline() {
    const st = this.stack();
    if (!st || st.i <= 0) { this.ui(); return false; }
    const field = st.states[st.i].field || st.lastField;
    st.i = 0;
    this.apply(st, field);
    return true;
  },

  apply(st, field) {
    const t = this.target;
    if (!t) return;
    const p = this.clone(st.states[st.i].p);
    t.set(p);
    try {
      if (t.save) t.save(p);
      else if (typeof Sync !== "undefined") Sync.save(t.key, t.kind, p);
    } catch (e) { console.warn("되돌리기 저장 실패", e); }
    if (typeof render === "function") render();
    this.ui();
    if (typeof updateSyncLabel === "function") updateSyncLabel();
    this.focus(field);
  },

  /* 되돌린 칸으로 이동 — 표 칸·카드 중 화면에 보이는 쪽을 고른다 */
  focus(sel) {
    if (!sel) return;
    let els = [];
    try { els = Array.prototype.slice.call(document.querySelectorAll(sel)); } catch (e) { return; }
    if (!els.length) return;
    const el = els.filter((x) => x.getClientRects().length)[0] || els[0];
    try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { el.scrollIntoView(); }
    setTimeout(() => {
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
      if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
        const v = el.value || "";
        try { el.setSelectionRange(v.length, v.length); } catch (e) {}
      } else {
        try {
          const r = document.createRange();
          r.selectNodeContents(el);
          r.collapse(false);            /* 글자를 다 잡지 않고 끝에 커서만 둔다 */
          const s = window.getSelection();
          s.removeAllRanges();
          s.addRange(r);
        } catch (e) {}
      }
      const old = el.style.background;
      el.style.background = "#fff6d8";
      setTimeout(() => { el.style.background = old; }, 1600);
    }, 220);
  },

  /* 버튼 상태·남은 단계 수 갱신 */
  ui() {
    const canU = this.canUndo(), canR = this.canRedo();
    const nU = this.depth(), nR = this.ahead();
    const st = this.stack();
    $$('[data-act="undo"]').forEach((b) => {
      b.disabled = !canU;
      b.classList.toggle("is-off", !canU);
      b.setAttribute("aria-disabled", canU ? "false" : "true");
      const n = b.querySelector(".undo-n");
      if (n) n.textContent = nU ? String(nU) : "";
      b.title = canU ? "되돌리기 (" + nU + "단계 남음) · Ctrl+Z" : "되돌릴 내용이 없습니다";
    });
    $$('[data-act="redo"]').forEach((b) => {
      b.disabled = !canR;
      b.classList.toggle("is-off", !canR);
      b.setAttribute("aria-disabled", canR ? "false" : "true");
      const n = b.querySelector(".undo-n");
      if (n) n.textContent = nR ? String(nR) : "";
      b.title = canR ? "다시 실행 (" + nR + "단계) · Ctrl+Y" : "다시 실행할 내용이 없습니다";
    });
    $$('[data-act="undo-base"]').forEach((b) => {
      const off = !st || st.i <= 0;
      b.disabled = off;
      b.classList.toggle("is-off", off);
    });
    const f = $("#undo-float");
    if (f) {
      /* 되돌릴 것도, 다시 실행할 것도 없으면 띄우지 않는다(화면 가림 방지) */
      const on = !!(this.target && this.target.key) && (canU || canR);
      f.hidden = !on;
      f.classList.toggle("show", on);
    }
  }
};
