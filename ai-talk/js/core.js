/* ============================================================
   💬 AI 단톡방 — core.js
   · 기기 저장: AES-256-GCM 암호문만 남긴다(평문 저장 없음)
     — 방·대화·AI 설정·API 키 모두 암호문 안에만 있다
   · 기기 열쇠는 이 기기 안에만, 동기화 열쇠는 '시트 주소 + 암호'로 만든다
   · 바깥 라이브러리 없이 동작
   ============================================================ */
(function (global) {
  'use strict';

  var LS = {
    data: 'at.data.v1',   /* 방·대화·AI 설정·API 키 (암호문) */
    dev: 'at.dev.v1',     /* 이 기기 열쇠 */
    sync: 'at.sync.v1',   /* 동기화 주소·rev·열쇠 */
    ui: 'at.ui.v1'        /* 화면 기억(마지막 방) — 개인 자료 아님 */
  };

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  /* ---------- 작은 도구 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hm(t) { var d = new Date(t || Date.now()); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayKey(t) { var d = new Date(t || Date.now()); return ymd(d); }
  function dayLabel(t) {
    var d = new Date(t || Date.now());
    var w = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + w + '요일';
  }
  function stamp(t) {
    var d = new Date(t || Date.now());
    return ymd(d) + ' ' + hm(t);
  }
  function uid(prefix) { return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function debounce(fn, ms) {
    var t = null;
    function d() { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 300); }
    d.flush = function () { clearTimeout(t); };
    return d;
  }
  function readJSON(k, dv) {
    try { var raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : (dv === undefined ? null : dv); } catch (e) { return dv === undefined ? null : dv; }
  }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function removeKey(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------- 암호 ---------- */
  function toB64(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(String(s || ''));
    var b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function aesKey(raw, usage) { return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usage || ['encrypt', 'decrypt']); }
  async function aesEnc(key, text) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(String(text)));
    return { iv: toB64(iv), ct: toB64(ct) };
  }
  async function aesDec(key, ivB64, ctB64) {
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64));
    return dec.decode(pt);
  }
  async function pbkdf2(pass, salt, iter) {
    var base = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter || 150000, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b)); }

  /* ---------- AI 기본값 ---------- */
  function defaultAIs() {
    return [
      { id: 'gemini', name: '제미나이', provider: 'gemini', model: 'gemini-2.5-flash', key: '',
        role: '너는 친절하고 빠른 AI 조수다. 질문의 핵심을 짚어 알기 쉽게, 짧은 불릿으로 답한다.',
        emoji: '제', color: '#4285F4', upd: 0 },
      { id: 'chatgpt', name: '챗GPT', provider: 'openai', model: 'gpt-4o-mini', key: '',
        role: '너는 논리적이고 실용적인 AI 조수다. 단계와 예시를 들어 차분하게 정리해 답한다.',
        emoji: '챗', color: '#10A37F', upd: 0 },
      { id: 'claude', name: '클로드', provider: 'anthropic', model: 'claude-sonnet-4-5', key: '',
        role: '너는 꼼꼼하고 균형 잡힌 팀장 AI다. 논의를 정리하고 결론과 다음 할 일을 제시한다.',
        emoji: '클', color: '#D97757', upd: 0 },
      { id: 'groq', name: '그록', provider: 'groq', model: 'llama-3.3-70b-versatile', key: '',
        role: '너는 빠르고 솔직한 AI 조수다. 군더더기 없이 핵심만 짧게 답한다.',
        emoji: '그', color: '#F55036', upd: 0 },
      { id: 'openrouter', name: '오픈라우터', provider: 'openrouter', model: 'meta-llama/llama-3.3-70b-instruct:free', key: '',
        role: '너는 여러 AI 모델을 잇는 조수다. 다른 각도에서 보태는 한마디를 답한다.',
        emoji: '오', color: '#6D5AE6', upd: 0 },
      { id: 'pickle', name: '피클', provider: 'pickle', model: '', key: '',
        role: '너는 이 단톡방에 함께 초대된 피클(Pickle) 비서다. 일정·조사·실행을 맡아 실용적으로 돕는다. 한국어로 짧고 명확하게 답한다.',
        emoji: '피', color: '#7c3aed', upd: 0 }
    ];
  }

  function emptyUsage() {
    var u = {};
    defaultAIs().forEach(function (a) { u[a.id] = { calls: 0, tokens: 0, lastAt: 0 }; });
    return u;
  }

  /* ---------- 기본 상태 ---------- */
  function emptyState() {
    return { v: 1, ais: defaultAIs(), rooms: [], usage: emptyUsage(), settings: { upd: 0 }, tomb: {}, seeded: false, updatedAt: 0 };
  }

  function cleanText(v, max) { return String(v == null ? '' : v).slice(0, max || 8000); }

  function normalizeMessage(m) {
    if (!m || !m.id) return null;
    var who = (m.who === 'ai' || m.who === 'summary' || m.who === 'intro') ? m.who : 'user';
    return {
      id: String(m.id),
      who: who,
      aiId: String(m.aiId || ''),
      aiName: String(m.aiName || '').slice(0, 40),
      text: cleanText(m.text, 20000),
      at: Number(m.at) || 0,
      kind: String(m.kind || '')
    };
  }

  function normalizeRoom(r, aiIds) {
    if (!r || !r.id) return null;
    var members = (Array.isArray(r.members) ? r.members : []).filter(function (x, i, a) { return aiIds.indexOf(x) >= 0 && a.indexOf(x) === i; });
    if (!members.length) members = ['gemini'];
    var roles = {};
    if (r.roles && typeof r.roles === 'object') {
      Object.keys(r.roles).forEach(function (k) { if (aiIds.indexOf(k) >= 0) roles[k] = cleanText(r.roles[k], 2000); });
    }
    var titles = {};
    if (r.titles && typeof r.titles === 'object') {
      Object.keys(r.titles).forEach(function (k) { if (aiIds.indexOf(k) >= 0) titles[k] = cleanText(r.titles[k], 24); });
    }
    var msgs = (Array.isArray(r.messages) ? r.messages : []).map(normalizeMessage).filter(Boolean);
    msgs.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var leader = aiIds.indexOf(r.leader) >= 0 && members.indexOf(r.leader) >= 0 ? r.leader : members[0];
    return {
      id: String(r.id),
      name: cleanText(r.name, 60).trim() || '단톡방',
      emoji: cleanText(r.emoji, 8) || '💬',
      topic: cleanText(r.topic, 200),
      preset: cleanText(r.preset, 20) || 'free',
      members: members,
      roles: roles,
      titles: titles,
      leader: leader,
      archived: !!r.archived,
      seed: !!r.seed,
      createdAt: Number(r.createdAt) || Date.now(),
      updatedAt: Number(r.updatedAt) || Date.now(),
      messages: msgs
    };
  }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = { v: 1 };

    /* AI 목록 — 기본 6종(API 5종 + 🥒 피클)을 항상 유지하고, 저장된 값으로 덮어쓴다
       → 기존 사용자도 새로고침·업데이트하면 피클이 자동으로 병합된다 */
    var defs = defaultAIs();
    var savedAis = Array.isArray(s.ais) ? s.ais : [];
    var byId = {};
    savedAis.forEach(function (a) { if (a && a.id) byId[a.id] = a; });
    out.ais = defs.map(function (d) {
      var x = byId[d.id];
      if (!x) return d;
      return {
        id: d.id,
        name: cleanText(x.name, 20).trim() || d.name,
        provider: d.provider,
        model: cleanText(x.model, 80).trim() || d.model,
        key: cleanText(x.key, 400).trim(),
        role: cleanText(x.role, 1200) || d.role,
        emoji: d.emoji,
        color: d.color,
        upd: Number(x.upd) || 0
      };
    });
    var aiIds = out.ais.map(function (a) { return a.id; });

    out.rooms = (Array.isArray(s.rooms) ? s.rooms : []).map(function (r) { return normalizeRoom(r, aiIds); }).filter(Boolean);

    /* 🥒 피클 멤버 마이그레이션 — 첫 실행 예시 방(우리끼리 단톡방)에는 피클이 함께 있어
       기존에 저장해 둔 방 중 건드리지 않은 예시 방에도 피클을 넣어 준다(사용자가 만든 방은 그대로). */
    out.rooms.forEach(function (r) {
      if (r.members.indexOf('pickle') >= 0) return;
      var isExampleSeed = r.seed || (r.preset === 'free' && r.name === '우리끼리 단톡방' && r.members.join(',') === 'gemini,chatgpt,claude');
      if (isExampleSeed) r.members.push('pickle');
    });

    out.usage = emptyUsage();
    if (s.usage && typeof s.usage === 'object') {
      Object.keys(out.usage).forEach(function (k) {
        var u = s.usage[k];
        if (u && typeof u === 'object') {
          out.usage[k] = { calls: Number(u.calls) || 0, tokens: Number(u.tokens) || 0, lastAt: Number(u.lastAt) || 0, day: String(u.day || ''), dayCalls: Number(u.dayCalls) || 0 };
        }
      });
    }
    out.settings = (s.settings && typeof s.settings === 'object') ? s.settings : { upd: 0 };
    out.tomb = {};
    if (s.tomb && typeof s.tomb === 'object') {
      Object.keys(s.tomb).forEach(function (k) { var v = Number(s.tomb[k]) || 0; if (v) out.tomb[k] = v; });
    }
    out.seeded = !!s.seeded;
    out.updatedAt = Number(s.updatedAt) || 0;
    return out;
  }

  /* ---------- 두 기기 상태 합치기 ---------- */
  function mergeStates(a, b) {
    a = normalizeState(a); b = normalizeState(b);

    /* 지운 방 — 더 늦게 지운 쪽을 따른다 */
    var tomb = {};
    [a.tomb, b.tomb].forEach(function (t) { Object.keys(t).forEach(function (k) { tomb[k] = Math.max(tomb[k] || 0, t[k] || 0); }); });

    /* AI 설정 — 더 최근에 고친 쪽 */
    var ais = a.ais.map(function (x) {
      var y = b.ais.filter(function (z) { return z.id === x.id; })[0];
      if (!y) return x;
      if ((x.upd || 0) === (y.upd || 0)) {
        /* 시각이 같으면 키가 있는 쪽을 남긴다(빈 키로 덮이지 않게) */
        return (x.key ? x : y);
      }
      return (y.upd || 0) > (x.upd || 0) ? y : x;
    });

    /* 방 — id 별로 합치고, 메시지는 id 로 합집합 */
    var map = {};
    function put(r) {
      var cur = map[r.id];
      if (!cur) { map[r.id] = r; return; }
      var msgs = {}, order = [];
      cur.messages.concat(r.messages).forEach(function (m) { if (!msgs[m.id]) { msgs[m.id] = m; order.push(m); } });
      order.sort(function (p, q) { return (p.at || 0) - (q.at || 0); });
      var newer = (r.updatedAt || 0) > (cur.updatedAt || 0) ? r : cur;
      map[r.id] = Object.assign({}, newer, {
        messages: order,
        updatedAt: Math.max(cur.updatedAt || 0, r.updatedAt || 0)
      });
    }
    a.rooms.forEach(put);
    b.rooms.forEach(put);

    var rooms = Object.keys(map).map(function (k) { return map[k]; }).filter(function (r) {
      return !(tomb[r.id] && tomb[r.id] >= (r.updatedAt || 0));
    });

    /* 첫 실행 예시 방(아직 대화가 없는 것)은 상대 기기에 진짜 방이 있으면 비켜 준다 */
    function isPristine(r) {
      return !!r.seed && !r.messages.some(function (m) { return m.who !== 'intro'; });
    }
    var realA = a.rooms.filter(function (r) { return !isPristine(r); }).length;
    var realB = b.rooms.filter(function (r) { return !isPristine(r); }).length;
    if (realA + realB > 0) {
      rooms = rooms.filter(function (r) { return !isPristine(r); });
    } else {
      /* 둘 다 첫 실행 예시 방뿐이면 더 최근 것 하나만 남긴다 */
      var pri = rooms.filter(isPristine);
      if (pri.length > 1) {
        pri.sort(function (x, y) { return (y.updatedAt || 0) - (x.updatedAt || 0); });
        var keepId = pri[0].id;
        rooms = rooms.filter(function (r) { return !isPristine(r) || r.id === keepId; });
      }
    }

    /* 사용량 — 호출 횟수는 합치지 않고 더 많이 쓴 쪽을 남긴다 */
    var usage = emptyUsage();
    Object.keys(usage).forEach(function (k) {
      var x = a.usage[k] || {}, y = b.usage[k] || {};
      usage[k] = (Number(x.calls) || 0) >= (Number(y.calls) || 0) ? Object.assign({}, x) : Object.assign({}, y);
    });

    return {
      v: 1, ais: ais, rooms: rooms, usage: usage, tomb: tomb,
      settings: (Number((b.settings || {}).upd) || 0) > (Number((a.settings || {}).upd) || 0) ? b.settings : a.settings,
      seeded: a.seeded || b.seeded,
      updatedAt: Date.now()
    };
  }

  /* ---------- 기기 저장소 ---------- */
  var Store = {
    key: null,
    rawKeyB64: '',
    state: null,
    fresh: false,
    _saveTimer: null,

    async init() {
      var dev = readJSON(LS.dev, null);
      if (!dev || !dev.k) {
        this.rawKeyB64 = toB64(crypto.getRandomValues(new Uint8Array(32)));
        writeJSON(LS.dev, { k: this.rawKeyB64, at: Date.now() });
        this.fresh = true;
      } else {
        this.rawKeyB64 = String(dev.k);
      }
      this.key = await aesKey(fromB64(this.rawKeyB64));
      await this.loadState();
    },

    async loadState() {
      var blob = readJSON(LS.data, null);
      if (!blob || !blob.ct) { this.state = emptyState(); this.fresh = true; return; }
      try {
        var json = await aesDec(this.key, blob.iv, blob.ct);
        this.state = normalizeState(JSON.parse(json));
      } catch (e) {
        console.warn('자료를 읽지 못했습니다', e);
        this.state = emptyState();
        this.fresh = true;
      }
    },

    async persist() {
      if (!this.key || !this.state) return;
      this.state.updatedAt = Date.now();
      var blob = await aesEnc(this.key, JSON.stringify(this.state));
      writeJSON(LS.data, { v: 1, iv: blob.iv, ct: blob.ct, at: Date.now() });
    },

    save() {
      var self = this;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(function () { self.persist(); }, 100);
    },

    async saveNow() {
      clearTimeout(this._saveTimer);
      await this.persist();
    }
  };

  /* 합쳐진 상태를 이 기기 상태에 반영 (동기화 뒤) */
  function applyMerged(merged) {
    var s = Store.state;
    var m = normalizeState(merged);
    s.ais = m.ais; s.rooms = m.rooms; s.usage = m.usage; s.settings = m.settings;
    s.tomb = m.tomb; s.seeded = m.seeded; s.updatedAt = m.updatedAt;
  }

  global.AT = global.AT || {};
  Object.assign(global.AT, {
    _applyMerged: applyMerged,
    LS: LS, Store: Store, emptyState: emptyState, emptyUsage: emptyUsage, defaultAIs: defaultAIs,
    normalizeState: normalizeState, normalizeRoom: normalizeRoom, mergeStates: mergeStates,
    $: $, $$: $$, esc: esc, pad: pad, ymd: ymd, hm: hm, dayKey: dayKey, dayLabel: dayLabel, stamp: stamp,
    uid: uid, debounce: debounce, readJSON: readJSON, writeJSON: writeJSON, removeKey: removeKey,
    toB64: toB64, fromB64: fromB64, aesKey: aesKey, aesEnc: aesEnc, aesDec: aesDec,
    pbkdf2: pbkdf2, sha256: sha256, enc: enc
  });
})(window);
