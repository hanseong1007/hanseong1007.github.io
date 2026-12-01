/* 보육교사 업무 — 서버 동기화 클라이언트
   · 모든 요청은 로그인 토큰을 함께 보내고, 서버가 토큰 없이는 아무 자료도 주지 않는다.
   · 자료는 이 기기에 먼저 저장(localStorage)하고, 이어서 서버와 맞춘다(오프라인 임시저장).
   · 충돌(다른 기기가 먼저 고침)이면 조용히 덮어쓰지 않고 화면에 알린다. */

const API_URL = (function () {
  /* 배포 주소. 시험은 이 컴퓨터(localhost)에서만 ?api=... 로 바꿔 쓸 수 있다. */
  try {
    const dev = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    if (dev) {
      const q = new URLSearchParams(location.search).get("api");
      if (q) { sessionStorage.setItem("cc_api", q); return q; }
      const saved = sessionStorage.getItem("cc_api");
      if (saved) return saved;
    }
  } catch (e) {}
  return "https://script.google.com/macros/s/AKfycbzvBLnPCgrW3U2K_Euq9AupXffpX41AaaSMdgmCFppzNjO8g3hmj8VwoF3qQsjgGKUU/exec";
})();
const LS = {
  token: "cc_token_v1",
  user: "cc_user_v1",
  docs: "cc_docs_v1",
  queue: "cc_queue_v1",
  lastSync: "cc_last_sync_v1"
};

const Sync = {
  token: "",
  user: null,
  docs: {},            /* key -> {key, kind, version, updatedAt, updatedBy, payload} */
  queue: [],           /* [{key, kind, payload, base}] */
  lastKey: {},         /* key -> 마지막으로 올린 payload 문자열(내 저장인지 구분) */
  busy: false,
  lastError: "",
  listeners: {},
  timer: null,

  on(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
  emit(ev, a, b) { (this.listeners[ev] || []).forEach((f) => { try { f(a, b); } catch (e) { console.warn(e); } }); },

  loadLocal() {
    try { this.token = localStorage.getItem(LS.token) || sessionStorage.getItem(LS.token) || ""; } catch (e) { this.token = ""; }
    try { this.user = JSON.parse(localStorage.getItem(LS.user) || sessionStorage.getItem(LS.user) || "null"); } catch (e) { this.user = null; }
    try { this.docs = JSON.parse(localStorage.getItem(LS.docs) || "{}") || {}; } catch (e) { this.docs = {}; }
    try { this.queue = JSON.parse(localStorage.getItem(LS.queue) || "[]") || []; } catch (e) { this.queue = []; }
    try { this.lastKey = JSON.parse(localStorage.getItem("cc_lastkey_v1") || "{}") || {}; } catch (e) { this.lastKey = {}; }
  },
  saveLocal() {
    try {
      localStorage.setItem(LS.docs, JSON.stringify(this.docs));
      localStorage.setItem(LS.queue, JSON.stringify(this.queue));
      localStorage.setItem("cc_lastkey_v1", JSON.stringify(this.lastKey || {}));
      if (this.token) localStorage.setItem(LS.lastSync, String(Date.now()));
    } catch (e) {
      /* 용량 초과면 문서 캐시만 줄인다 */
      try { localStorage.setItem(LS.docs, "{}"); } catch (e2) {}
    }
  },
  setSession(token, user, keep) {
    this.token = token || "";
    this.user = user || null;
    try {
      localStorage.removeItem(LS.token); localStorage.removeItem(LS.user);
      sessionStorage.removeItem(LS.token); sessionStorage.removeItem(LS.user);
      if (token) {
        const st = keep ? localStorage : sessionStorage;
        st.setItem(LS.token, token);
        st.setItem(LS.user, JSON.stringify(user || null));
      }
    } catch (e) {}
  },
  clearSession() {
    this.token = ""; this.user = null;
    try {
      localStorage.removeItem(LS.token); localStorage.removeItem(LS.user);
      sessionStorage.removeItem(LS.token); sessionStorage.removeItem(LS.user);
      localStorage.removeItem(LS.queue);
    } catch (e) {}
    this.queue = [];
  },

  async call(action, body, opts) {
    const payload = Object.assign({ action: action, token: this.token, ua: appDevice() }, body || {});
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || 25000);
    try {
      const res = await fetch(API_URL + "?action=" + encodeURIComponent(action), {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        redirect: "follow",
        signal: ctrl.signal,
        cache: "no-store"
      });
      const txt = await res.text();
      let j;
      try { j = JSON.parse(txt); } catch (e) { throw new Error("서버 응답을 읽지 못했습니다."); }
      return j;
    } finally { clearTimeout(to); }
  },

  /* ---------- 로그인 ---------- */
  async login(id, pw) {
    const r = await this.call("login", { id: id, pw: pw }, { timeout: 30000 });
    return r;
  },
  async me() {
    if (!this.token) return { ok: false, error: "no_token" };
    return this.call("me", {});
  },
  async changePassword(oldPw, newPw) {
    return this.call("change_password", { old: oldPw, new: newPw });
  },

  /* ---------- 자료 ---------- */
  getDoc(key) { return this.docs[key] || null; },
  getPayload(key, dflt) { const d = this.docs[key]; return d && d.payload ? d.payload : (typeof dflt === "function" ? dflt() : dflt); },

  async syncAll(silent) {
    if (!this.token) return { ok: false, error: "no_token" };
    this.busy = true; this.emit("status", "busy");
    try {
      const r = await this.call("sync_all", {});
      if (!r || r.ok !== true) {
        this.busy = false;
        if (r && (r.error === "unauthorized" || r.error === "invalid_token" || r.error === "expired")) {
          this.emit("auth", r);
        } else {
          this.lastError = (r && (r.message || r.error)) || "동기화 실패";
          this.emit("status", "err");
        }
        return r || { ok: false };
      }
      const merged = {};
      (r.docs || []).forEach((d) => {
        const local = this.docs[d.key];
        const pending = this.queue.find((q) => q.key === d.key);
        if (pending && local && (local.updatedAt || 0) > (d.updatedAt || 0)) { merged[d.key] = local; return; }
        merged[d.key] = d;
      });
      /* 서버에 없는 이 기기 문서 중 올릴 것이 남아 있으면 유지 */
      Object.keys(this.docs).forEach((k) => { if (!merged[k]) merged[k] = this.docs[k]; });
      this.docs = merged;
      this.saveLocal();
      this.busy = false;
      this.lastError = "";
      this.emit("status", "ok");
      this.emit("data", r);
      return r;
    } catch (e) {
      this.busy = false;
      this.lastError = String(e && e.message || e);
      this.emit("status", "err");
      return { ok: false, error: "network" };
    }
  },

  async pushQueue() {
    if (!this.token || !this.queue.length || this.busy) return { ok: true, sent: 0 };
    const items = this.queue.slice(0, 6);
    let sent = 0, conflict = null, rebased = false;
    for (const q of items) {
      let r;
      try { r = await this.call("save_doc", { key: q.key, kind: q.kind, payload: q.payload, base: q.base || 0, deleted: !!q.deleted }); }
      catch (e) { break; }
      if (r && r.ok) {
        sent++;
        this.queue = this.queue.filter((x) => !(x.key === q.key && x.at === q.at));
        const cur = this.docs[q.key] || {};
        this.docs[q.key] = Object.assign({}, cur, {
          key: q.key, kind: q.kind, payload: q.payload,
          version: r.version || (cur.version || 0) + 1,
          updatedAt: r.updatedAt || Date.now(), updatedBy: (this.user && this.user.name) || "",
          deleted: !!q.deleted
        });
        this.lastKey[q.key] = JSON.stringify(q.payload || null);
        /* 같은 문서의 남은 대기 항목은 방금 발급된 버전을 기준으로 다시 보낸다 */
        this.queue.forEach((x) => { if (x.key === q.key) x.base = r.version; });
        if (!q.deleted) this.emit("saved", q.key);
      } else if (r && r.conflict) {
        /* 내가 방금 올린 판이 서버에 있는 경우(연속 수정·응답 유실)는 조용히 다시 맞춰 보낸다 */
        const orig = JSON.stringify((r.doc && r.doc.payload) || null);
        const same = orig === JSON.stringify(q.payload || null);
        const mine = !!this.lastKey[q.key] && orig === this.lastKey[q.key];
        if (same || mine || (r.doc && r.doc.deleted)) {
          q.base = (r.doc && r.doc.version) || 0;
          const cur = this.docs[q.key] || {};
          this.docs[q.key] = Object.assign({}, cur, {
            key: q.key, kind: q.kind, payload: q.payload, version: q.base,
            updatedAt: (r.doc && r.doc.updatedAt) || cur.updatedAt || Date.now(),
            updatedBy: cur.updatedBy || (this.user && this.user.name) || ""
          });
          rebased = true;
          this.saveLocal();
          continue;
        }
        conflict = { key: q.key, doc: r.doc };
        break;
      } else if (r && (r.error === "unauthorized" || r.error === "invalid_token")) {
        this.emit("auth", r);
        break;
      } else {
        break;
      }
    }
    this.saveLocal();
    if (rebased) this.scheduleFlush(400);
    if (conflict) this.emit("conflict", conflict);
    return { ok: true, sent: sent, conflict: conflict };
  },

  /* 화면에서 부르는 저장 — 로컬 반영 후 서버로 */
  save(key, kind, payload, opts) {
    const cur = this.docs[key];
    const base = (cur && cur.version) || 0;
    const now = Date.now();
    this.docs[key] = {
      key: key, kind: kind, payload: payload,
      version: base, updatedAt: now, updatedBy: (this.user && this.user.name) || "",
      deleted: false, pending: true
    };
    this.queue = this.queue.filter((q) => q.key !== key);
    this.queue.push({ key: key, kind: kind, payload: payload, base: base, at: now });
    this.saveLocal();
    this.emit("status", this.queue.length ? "pending" : "ok");
    this.scheduleFlush();
    return true;
  },

  remove(key) {
    const cur = this.docs[key];
    delete this.docs[key];
    this.queue = this.queue.filter((q) => q.key !== key);
    if (cur) {
      this.queue.push({ key: key, kind: cur.kind || "", payload: null, base: cur.version || 0, at: Date.now(), deleted: true });
    }
    this.saveLocal();
    this.scheduleFlush();
  },

  scheduleFlush(delay) {
    clearTimeout(this._flushT);
    this._flushT = setTimeout(() => { this.flush(); }, delay || 900);
  },

  async flush() {
    if (!this.token || !this.queue.length) { this.emit("status", "ok"); return; }
    this.emit("status", "busy");
    const r = await this.pushQueue();
    if (this.queue.length) this.emit("status", "pending");
    else this.emit("status", "ok");
    return r;
  },

  startAuto() {
    clearInterval(this.timer);
    this.timer = setInterval(async () => {
      if (document.hidden) return;
      if (this.queue.length) { await this.flush(); }
      else { await this.syncAll(true); }
    }, 60000);
  }
};

function appDevice() {
  const ua = navigator.userAgent || "";
  const kind = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iOS" : /Mac/i.test(ua) ? "Mac" : /Windows/i.test(ua) ? "Windows" : "PC";
  const w = Math.round(window.innerWidth || 0);
  return kind + " " + w + "px";
}
