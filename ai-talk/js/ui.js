/* ============================================================
   💬 AI 단톡방 — ui.js
   방 목록 · 대화 · 새 방 · 방 설정 · AI 연결 설정 · 붙여넣기 브리지 · 내보내기
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AT, AI = A.AI, Sync = A.Sync;

  var UI = {
    currentRoom: '',
    running: null,
    modal: null,
    draft: null,
    rsDraft: null,
    pasteDraft: null,
    confirmCb: null,
    _mentionList: [],
    _mentionIdx: 0,
    _mentionQuery: null,
    _toastTimer: null
  };

  function S() { return A.Store.state; }
  function $(s, r) { return A.$(s, r); }
  function esc(s) { return A.esc(s); }
  function isMobile() { try { return global.matchMedia('(max-width: 899px)').matches; } catch (e) { return false; } }
  function roomById(id) { return S().rooms.filter(function (r) { return r.id === id; })[0] || null; }
  function current() { return roomById(UI.currentRoom); }

  function toast(msg, isErr) {
    var el = $('#toast'); if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(UI._toastTimer);
    UI._toastTimer = setTimeout(function () { el.className = 'toast' + (isErr ? ' err' : ''); }, isErr ? 3600 : 2200);
  }

  function persist() { A.Store.save(); Sync.schedule(); }
  async function persistNow() { await A.Store.saveNow(); Sync.schedule(); }

  /* ───────── 화면 전환 ───────── */
  function setView(view) {
    var app = $('#app'); if (!app) return;
    app.classList.toggle('view-chat', view === 'chat');
    app.classList.toggle('view-list', view !== 'chat');
  }
  function selectRoom(id) {
    UI.currentRoom = id || '';
    A.writeJSON(A.LS.ui, { room: UI.currentRoom });
    renderAll();
    if (UI.currentRoom) setView('chat');
    scrollBottom();
  }
  function backToList() { setView('list'); renderRooms(); }

  function scrollBottom() {
    var el = $('#msgList'); if (el) el.scrollTop = el.scrollHeight;
  }

  /* ───────── 방 목록 ───────── */
  function lastActivity(room) {
    var last = room.messages.length ? room.messages[room.messages.length - 1] : null;
    return Math.max(room.updatedAt || 0, last ? last.at || 0 : 0, room.createdAt || 0);
  }
  function lastPreview(room) {
    var msgs = room.messages.filter(function (m) { return m.who !== 'intro'; });
    if (!msgs.length) return room.topic || '새 단톡방';
    var m = msgs[msgs.length - 1];
    var text = String(m.text || '').replace(/\s+/g, ' ').trim();
    if (m.who === 'user') return '나: ' + text;
    var nm = m.who === 'summary' ? '👑 팀장 정리' : AI.aiName(S(), m.aiId, m.aiName);
    return nm + ': ' + text;
  }
  function roomItemHtml(room) {
    var st = S();
    var on = room.id === UI.currentRoom;
    var dots = room.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      return '<span class="mdot" style="background:' + ai.color + '" title="' + esc(ai.name) + '">' + esc(ai.emoji) + '</span>';
    }).join('');
    var preview = lastPreview(room);
    return '<button type="button" class="room-item' + (on ? ' on' : '') + '" data-act="openRoom" data-id="' + esc(room.id) + '">' +
      '<span class="room-emoji" aria-hidden="true">' + esc(room.emoji) + '</span>' +
      '<span class="room-mid">' +
        '<span class="room-name-row"><span class="room-name">' + esc(room.name) + '</span>' + (room.archived ? '<span class="room-arch">보관</span>' : '') + '</span>' +
        '<span class="room-last">' + esc(preview.slice(0, 60)) + '</span>' +
      '</span>' +
      '<span class="room-side"><span class="room-time">' + A.hm(lastActivity(room)) + '</span><span class="room-dots">' + dots + '</span></span>' +
    '</button>';
  }
  function renderRooms() {
    var el = $('#roomList'); if (!el) return;
    var rooms = S().rooms.slice();
    if (!rooms.length) {
      el.innerHTML = '<div class="room-empty"><b>아직 단톡방이 없어요</b>＋ 새 단톡방 만들기로 AI 팀을 초대해 보세요.</div>';
      return;
    }
    var active = rooms.filter(function (r) { return !r.archived; }).sort(function (a, b) { return lastActivity(b) - lastActivity(a); });
    var archived = rooms.filter(function (r) { return r.archived; }).sort(function (a, b) { return lastActivity(b) - lastActivity(a); });
    var html = '';
    if (active.length) {
      html += '<div class="sb-sec">단톡방 <span class="cnt">' + active.length + '</span></div>';
      html += active.map(roomItemHtml).join('');
    }
    if (archived.length) {
      html += '<div class="sb-sec">📦 보관함 <span class="cnt">' + archived.length + '</span></div>';
      html += archived.map(roomItemHtml).join('');
    }
    el.innerHTML = html;
  }

  /* 🥒 피클 전용 말풍선 — 누르면 질문 복사 / 답 붙여넣기 버튼 */
  function pickleMsgHtml(m, room, ai) {
    var pk = ai || { name: m.aiName || '피클', color: '#7c3aed', emoji: '피' };
    var lines = String(m.text || '').split('\n');
    var head = lines[0] || '🥒 피클을 불렀어요';
    var rest = lines.slice(1).join('\n');
    var acts = '<div class="pk-acts">' +
      '<button type="button" class="btn sm" data-act="pickleCopy" data-id="' + esc(m.id) + '">📋 피클에게 질문 복사</button>' +
      '<button type="button" class="btn sm" data-act="picklePaste" data-id="' + esc(m.id) + '">📥 피클 답 붙여넣기</button></div>';
    if (m.who === 'summary') {
      return '<div class="msg summary" data-id="' + esc(m.id) + '">' +
        '<div class="summary-card picklecard"><div class="sum-head">' + AI.rich(head) + ' <span class="sum-ai">' + esc(pk.name) + '</span></div>' +
        '<div class="sum-body">' + AI.rich(rest) + '</div>' + acts + '</div></div>';
    }
    var ptitle = (room.titles && room.titles[m.aiId]) || (ai ? AI.providerOf(ai).short : '피클');
    var pbadges = '';
    if (room.leader === m.aiId) pbadges += '<span class="badge leader">👑 팀장</span>';
    if (ptitle) pbadges += '<span class="badge">' + esc(ptitle) + '</span>';
    return '<div class="msg ai pickle" data-id="' + esc(m.id) + '">' +
      '<div class="avatar" style="background:' + pk.color + '">' + esc(pk.emoji || '피') + '</div>' +
      '<div class="msg-body"><div class="who"><b style="color:' + pk.color + '">' + esc(pk.name) + '</b>' + pbadges + '</div>' +
      '<div class="bubble-row"><div class="pickle-card" data-act="pickleCopy" data-id="' + esc(m.id) + '">' +
      '<div class="pk-title">' + AI.rich(head) + '</div><div class="pk-body">' + AI.rich(rest) + '</div>' + acts + '</div>' +
      '<span class="msg-time">' + A.hm(m.at) + '</span></div></div></div>';
  }

  /* ───────── 대화 화면 ───────── */
  function msgHtml(m, room, st) {
    if (m.who === 'intro') {
      return '<div class="intro-card" data-id="' + esc(m.id) + '">' + AI.rich(m.text) + '</div>';
    }
    if (m.who === 'user') {
      return '<div class="msg user" data-id="' + esc(m.id) + '">' +
        '<div class="msg-body"><div class="bubble-row"><span class="msg-time">' + A.hm(m.at) + '</span>' +
        '<div class="bubble">' + AI.userRich(m.text, room, st) + '</div></div></div></div>';
    }
    var ai = AI.byId(st, m.aiId);
    var name = ai ? ai.name : (m.aiName || 'AI');
    var color = ai ? ai.color : '#64748b';
    var emoji = ai ? ai.emoji : '🤖';
    if (m.kind === 'pickle') return pickleMsgHtml(m, room, ai);
    if (m.who === 'summary') {
      if (m.kind) {
        var hc = m.kind === 'error' ? 'errcard' : 'hintcard';
        var hh = m.kind === 'error' ? '⚠️ 팀장 정리 오류' : '🔑 팀장 정리 안내';
        return '<div class="msg summary" data-id="' + esc(m.id) + '">' +
          '<div class="summary-card ' + hc + '"><div class="sum-head">' + hh + ' <span class="sum-ai">' + esc(name) + '</span></div>' +
          '<div class="sum-body">' + AI.rich(m.text) + '</div></div></div>';
      }
      return '<div class="msg summary" data-id="' + esc(m.id) + '">' +
        '<div class="summary-card"><div class="sum-head">👑 팀장 정리 <span class="sum-ai">' + esc(name) + '</span><span class="spacer"></span>' +
        '<button type="button" data-act="copyMsg" data-id="' + esc(m.id) + '">📋 복사</button>' +
        '</div><div class="sum-body">' + AI.rich(m.text) + '</div></div></div>';
    }
    var title = (room.titles && room.titles[m.aiId]) || (ai ? AI.providerOf(ai).short : '');
    var badges = '';
    if (room.leader === m.aiId && ai) badges += '<span class="badge leader">👑 팀장</span>';
    if (title && !(room.leader === m.aiId && title === '팀장')) badges += '<span class="badge">' + esc(title) + '</span>';
    if (m.kind === 'manual') badges += '<span class="badge ext">붙여넣음</span>';
    var cls2 = 'msg ai' + (m.kind === 'needkey' ? ' hint' : '') + (m.kind === 'error' ? ' error' : '');
    return '<div class="' + cls2 + '" data-id="' + esc(m.id) + '">' +
      '<div class="avatar" style="background:' + color + '">' + esc(emoji) + '</div>' +
      '<div class="msg-body"><div class="who"><b style="color:' + color + '">' + esc(name) + '</b>' + badges + '</div>' +
      '<div class="bubble-row"><div class="bubble">' + AI.rich(m.text) + '</div><span class="msg-time">' + A.hm(m.at) + '</span></div></div></div>';
  }

  function typingHtml(room, st) {
    var r = UI.running;
    if (!r || r.roomId !== room.id) return '';
    if (r.stage === 'summary') {
      var ld = AI.byId(st, room.leader) || { name: '팀장', color: '#D97757', emoji: '👑' };
      return '<div class="msg ai typing" data-typing="1"><div class="avatar" style="background:' + ld.color + '">' + esc(ld.emoji) + '</div>' +
        '<div class="msg-body"><div class="who"><b style="color:' + ld.color + '">' + esc(ld.name) + '</b><span class="badge leader">👑 팀장</span></div>' +
        '<div class="bubble-row"><div class="bubble"><span class="dots"><i></i><i></i><i></i></span>팀장이 논의를 정리하는 중…</div></div></div></div>';
    }
    var ai = AI.byId(st, r.aiId) || { name: 'AI', color: '#64748b', emoji: '🤖' };
    return '<div class="msg ai typing" data-typing="1"><div class="avatar" style="background:' + ai.color + '">' + esc(ai.emoji) + '</div>' +
      '<div class="msg-body"><div class="who"><b style="color:' + ai.color + '">' + esc(ai.name) + '</b></div>' +
      '<div class="bubble-row"><div class="bubble"><span class="dots"><i></i><i></i><i></i></span>' + esc(ai.name) + ' 답하는 중… (' + (r.idx + 1) + '/' + r.total + ')</div></div></div></div>';
  }

  function messagesHtml(room) {
    var st = S();
    var out = [];
    var lastDay = room.messages.length ? A.dayKey(room.messages[0].at) : A.dayKey(Date.now());
    room.messages.forEach(function (m) {
      if (m.who !== 'intro') {
        var dk = A.dayKey(m.at);
        if (dk !== lastDay) {
          out.push('<div class="day-divider"><span>' + A.dayLabel(m.at) + '</span></div>');
          lastDay = dk;
        }
      }
      out.push(msgHtml(m, room, st));
    });
    if (UI.running && UI.running.roomId === room.id) out.push(typingHtml(room, st));
    var talk = room.messages.filter(function (m) { return m.who !== 'intro'; });
    var hasIntro = room.messages.some(function (m) { return m.who === 'intro'; });
    if (!talk.length && !hasIntro && !(UI.running && UI.running.roomId === room.id)) {
      out.push('<div class="intro-card">아직 대화가 없어요. 아래에 질문을 적고 <b>@all</b>을 붙이거나 <b>📣 모두 부르기</b>를 눌러 보세요.</div>');
    }
    return out.join('');
  }

  function renderRunState() {
    var bar = $('#runBar'), txt = $('#runText'), btn = $('#btnSend');
    var room = current();
    var on = !!(UI.running && room && UI.running.roomId === room.id);
    if (bar) bar.hidden = !on;
    if (on && txt) {
      var r = UI.running;
      if (r.stage === 'summary') {
        var ld = AI.byId(S(), room.leader);
        txt.textContent = '👑 ' + (ld ? ld.name : '팀장') + '이(가) 논의를 정리하는 중…';
      } else {
        var ai = AI.byId(S(), r.aiId);
        txt.textContent = '💬 ' + (ai ? ai.name : 'AI') + ' 답하는 중… (' + (r.idx + 1) + '/' + r.total + ')';
      }
    }
    var busyAny = !!UI.running;
    if (btn) btn.disabled = busyAny;
    var ta = $('#msgInput'); if (ta) ta.placeholder = busyAny ? 'AI가 답하는 중…' : '@all · @이름으로 AI 부르기';
  }

  function renderChat() {
    var room = current();
    var view = $('#chatView'), empty = $('#emptyChat');
    if (!room) {
      if (view) view.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }
    if (view) view.hidden = false;
    if (empty) empty.hidden = true;
    var st = S();
    $('#chatEmoji').textContent = room.emoji;
    $('#chatName').textContent = room.name;
    var leader = AI.byId(st, room.leader);
    $('#chatTopic').textContent = (room.topic ? room.topic + ' · ' : '') + 'AI ' + room.members.length + '명 · 팀장 ' + (leader ? leader.name : '-');
    $('#chatMembers').innerHTML = room.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      return '<span class="cdot' + (room.leader === id ? ' leader' : '') + '" style="background:' + ai.color + '" title="' + esc(ai.name) + '">' + esc(ai.emoji) + '</span>';
    }).join('');
    $('#chatBanner').hidden = !room.archived;
    var list = $('#msgList');
    list.innerHTML = messagesHtml(room);
    renderRunState();
    var qb = $('#quickBar');
    if (qb) qb.querySelector('[data-act="callAll"]').disabled = !room.members.length;
  }

  function renderAll() { renderRooms(); renderChat(); }

  function renderPresetGrid() {
    var el = $('#presetGrid'); if (!el) return;
    el.innerHTML = Object.keys(AI.PRESETS).map(function (k) {
      var p = AI.PRESETS[k];
      return '<button type="button" class="preset-card" data-act="quickCreatePreset" data-key="' + k + '">' +
        '<span class="p-emoji" aria-hidden="true">' + p.emoji + '</span><span><b>' + esc(p.title) + '</b><span>' + esc(p.desc) + '</span></span></button>';
    }).join('');
  }

  /* ───────── 메시지 보내기 · AI 답 시퀀스 ───────── */
  function pushMsg(room, partial) {
    var m = Object.assign({ id: A.uid('m'), who: 'user', aiId: '', aiName: '', text: '', at: Date.now(), kind: '' }, partial);
    room.messages.push(m);
    room.seed = false;
    room.updatedAt = Date.now();
    return m;
  }
  function recordUsage(aiId, tokens) {
    var st = S();
    var u = st.usage[aiId] || (st.usage[aiId] = { calls: 0, tokens: 0, lastAt: 0, day: '', dayCalls: 0 });
    var today = A.ymd();
    if (u.day !== today) { u.day = today; u.dayCalls = 0; }
    u.dayCalls = (u.dayCalls || 0) + 1;
    u.calls = (u.calls || 0) + 1;
    u.tokens = (u.tokens || 0) + (tokens || 0);
    u.lastAt = Date.now();
  }
  function needKeyText(ai) {
    return '🔑 ' + ai.name + '의 API 키가 아직 없어서 대신 답하지 못했어요.\n방 아래 [📋 질문 복사]로 질문을 복사해 챗GPT·클로드 같은 앱에 붙여넣고, 답을 [📥 답 붙여넣기]로 이 방에 올려 주세요.\n(⚙️ 설정에서 무료 키를 넣으면 여기서 바로 답해요)';
  }

  async function runAI(roomId, targets) {
    var room0 = roomById(roomId); if (!room0) return;
    var seq = targets.all ? room0.members.slice() : targets.ids.filter(function (id) { return room0.members.indexOf(id) >= 0; });
    if (!seq.length && !targets.all) return;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var run = { roomId: roomId, stop: false, idx: 0, total: seq.length, aiId: seq[0], stage: 'ai', abort: ctrl };
    UI.running = run;
    renderRunState(); renderChat(); scrollBottom();

    for (var i = 0; i < seq.length; i++) {
      if (run.stop) break;
      run.idx = i; run.aiId = seq[i]; run.stage = 'ai';
      renderRunState(); renderChat(); scrollBottom();
      var ai = AI.byId(S(), seq[i]);
      var roomNow = roomById(roomId);
      if (!ai || !roomNow) continue;
      /* 🥒 피클 — API 대신 전용 말풍선(질문 복사·답 붙여넣기 버튼)으로 흐름을 잇는다 */
      if (AI.isPickle(ai)) {
        pushMsg(roomNow, { who: 'ai', aiId: ai.id, kind: 'pickle', text: AI.PICKLE_INVITE });
        await persistNow();
        renderAll(); scrollBottom();
        continue;
      }
      if (!ai.key) {
        pushMsg(roomNow, { who: 'ai', aiId: ai.id, kind: 'needkey', text: needKeyText(ai) });
        await persistNow();
        renderAll(); scrollBottom();
        continue;
      }
      try {
        var r = await AI.ask(ai, roomNow, S(), { signal: ctrl ? ctrl.signal : undefined, timeoutMs: 90000 });
        if (run.stop) break;
        var roomAfter = roomById(roomId);
        if (!roomAfter) break;
        pushMsg(roomAfter, { who: 'ai', aiId: ai.id, text: r.text, at: Date.now() });
        recordUsage(ai.id, r.tokens);
      } catch (e) {
        if ((e && e.name === 'AbortError') || run.stop) break;
        var rr = roomById(roomId); if (!rr) break;
        pushMsg(rr, { who: 'ai', aiId: ai.id, kind: 'error', text: '⚠️ ' + ai.name + ': ' + ((e && e.message) || '답을 받지 못했어요') });
      }
      await persistNow();
      renderAll(); scrollBottom();
    }

    if (targets.all && !run.stop) {
      var roomS = roomById(roomId);
      var leader = roomS ? AI.byId(S(), roomS.leader) : null;
      if (roomS && leader) {
        run.stage = 'summary'; run.aiId = leader.id; run.idx = seq.length;
        renderRunState(); renderChat(); scrollBottom();
        if (!leader.key) {
          if (AI.isPickle(leader)) {
            pushMsg(roomS, { who: 'summary', aiId: leader.id, kind: 'pickle', text: AI.PICKLE_SUMMARY_INVITE });
          } else {
            pushMsg(roomS, { who: 'summary', aiId: leader.id, kind: 'needkey', text: '🔑 팀장 ' + leader.name + '의 API 키가 없어 정리를 못 했어요. 설정에서 키를 넣거나, [📋 질문 복사]로 외부 AI에게 물어본 답을 [📥 답 붙여넣기]로 올려 주세요.' });
          }
        } else {
          try {
            var sr = await AI.ask(leader, roomById(roomId), S(), { summary: true, signal: ctrl ? ctrl.signal : undefined, timeoutMs: 90000 });
            if (!run.stop) {
              var rm = roomById(roomId);
              if (rm) {
                pushMsg(rm, { who: 'summary', aiId: leader.id, text: sr.text, at: Date.now() });
                recordUsage(leader.id, sr.tokens);
              }
            }
          } catch (e2) {
            if (!(e2 && e2.name === 'AbortError') && !run.stop) {
              var rm2 = roomById(roomId);
              if (rm2) pushMsg(rm2, { who: 'summary', aiId: leader.id, kind: 'error', text: '⚠️ 팀장 정리: ' + ((e2 && e2.message) || '정리를 받지 못했어요') });
            }
          }
        }
        await persistNow();
        renderAll(); scrollBottom();
      }
    }

    UI.running = null;
    renderRunState(); renderChat(); scrollBottom();
    if (run.stop) toast('답변을 멈췄어요');
  }

  function stopRun() {
    if (!UI.running) return;
    UI.running.stop = true;
    try { if (UI.running.abort) UI.running.abort.abort(); } catch (e) {}
  }

  async function sendCurrent() {
    var room = current(); if (!room) return;
    if (UI.running) { toast('AI가 답하고 있어요. 끝나거나 ■ 멈추기를 누른 뒤 보내 주세요'); return; }
    var ta = $('#msgInput'); if (!ta) return;
    var text = ta.value.trim(); if (!text) { ta.focus(); return; }
    $('#mentionPop').hidden = true; UI._mentionList = [];
    pushMsg(room, { who: 'user', text: text, at: Date.now() });
    ta.value = ''; autoGrow(ta);
    renderAll(); await persistNow(); scrollBottom();
    var targets = AI.parseMentions(text, room, S());
    if (targets.all || targets.ids.length) runAI(room.id, targets);
  }

  function callAll() {
    var room = current(); if (!room) return;
    if (UI.running) { toast('AI가 이미 답하고 있어요'); return; }
    var ta = $('#msgInput'); var text = ta.value.trim();
    if (!text) { toast('아래 입력창에 질문을 적은 뒤 눌러 주세요'); ta.focus(); return; }
    if (!/(^|[\s(,])@all(?![a-zA-Z0-9_])/i.test(text)) ta.value = '@all ' + text;
    sendCurrent();
  }

  /* ───────── @ 자동완성 ───────── */
  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 130) + 'px';
  }
  function hideMention() { var p = $('#mentionPop'); if (p) p.hidden = true; UI._mentionList = []; UI._mentionQuery = null; }
  function updateMention() {
    var room = current(); var ta = $('#msgInput'); var pop = $('#mentionPop');
    if (!room || !ta || !pop) return;
    var mq = AI.mentionQuery(ta.value, ta.selectionStart);
    if (!mq) { hideMention(); return; }
    var list = AI.mentionCandidates(room, S(), mq.query);
    UI._mentionList = list; UI._mentionIdx = 0; UI._mentionQuery = mq;
    if (!list.length) { pop.hidden = true; return; }
    pop.innerHTML = list.map(function (c, i) {
      return '<button type="button" class="mention-item' + (i === 0 ? ' sel' : '') + '" data-act="mentionPick" data-key="' + esc(c.key) + '" role="option">' +
        '<span class="m-av" style="background:' + c.color + '">' + esc(c.emoji || 'AI') + '</span>' +
        '<span><b>' + esc(c.label) + '</b><span>' + esc(c.desc || '') + '</span></span></button>';
    }).join('');
    pop.hidden = false;
  }
  function moveMention(dir) {
    var list = UI._mentionList; if (!list.length) return;
    UI._mentionIdx = (UI._mentionIdx + dir + list.length) % list.length;
    var items = A.$$('.mention-item', $('#mentionPop'));
    items.forEach(function (el, i) { el.classList.toggle('sel', i === UI._mentionIdx); });
  }
  function pickMention(key) {
    var room = current(); var ta = $('#msgInput'); var mq = UI._mentionQuery;
    if (!room || !ta || !mq) return;
    var c = (UI._mentionList || []).filter(function (x) { return x.key === key; })[0];
    if (!c) return;
    var v = ta.value;
    var insert = '@' + (c.key === 'all' ? 'all' : c.name) + ' ';
    ta.value = v.slice(0, mq.start) + insert + v.slice(mq.end);
    var pos = mq.start + insert.length;
    try { ta.setSelectionRange(pos, pos); } catch (e) {}
    ta.focus();
    hideMention(); autoGrow(ta);
  }

  /* ───────── 복사 · 저장 ───────── */
  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e2) { return false; }
  }
  function safeFile(s) { return String(s || '단톡방').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40); }
  function downloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} if (a.parentNode) a.parentNode.removeChild(a); }, 2000);
      return true;
    } catch (e) { return false; }
  }
  async function copyTranscript(mode) {
    var room = current(); if (!room) return;
    if (mode === 'summary' && !room.messages.some(function (m) { return m.who === 'summary'; })) { toast('아직 팀장 정리가 없어요. @all로 모두 불러 보세요'); return; }
    var text = AI.transcriptText(room, S(), mode === 'summary');
    var ok = await copyText(text);
    toast(ok ? (mode === 'summary' ? '👑 팀장 요약을 복사했어요' : '📋 대화 전체를 복사했어요') : '복사하지 못했어요', !ok);
  }
  function saveTranscript(mode) {
    var room = current(); if (!room) return;
    if (mode === 'summary' && !room.messages.some(function (m) { return m.who === 'summary'; })) { toast('아직 팀장 정리가 없어요. @all로 모두 불러 보세요'); return; }
    var md = AI.transcriptMarkdown(room, S(), mode === 'summary');
    var fn = 'AI단톡방_' + safeFile(room.name) + (mode === 'summary' ? '_팀장요약' : '') + '_' + A.ymd() + '.md';
    var ok = downloadText(fn, md, 'text/markdown;charset=utf-8');
    toast(ok ? ('💾 ' + fn + ' 저장을 시작했어요') : '저장하지 못했어요', !ok);
  }
  async function copyQuestion() {
    var room = current(); if (!room) return;
    var ta = $('#msgInput'); var draft = ta ? ta.value.trim() : '';
    var talk = room.messages.filter(function (m) { return m.who === 'user'; });
    var question = draft || (talk.length ? talk[talk.length - 1].text : '');
    if (!question) { toast('먼저 질문을 입력하거나 방에 질문을 올려 주세요'); if (ta) ta.focus(); return; }
    var targetId = room.leader || room.members[0];
    if (draft) {
      var tg = AI.parseMentions(draft, room, S());
      if (tg.ids.length) targetId = tg.ids[0];
    }
    var text = AI.bridgePrompt(room, S(), targetId, question);
    var ok = await copyText(text);
    toast(ok ? '📋 질문을 복사했어요 — 챗GPT·클로드 앱이나 피클에 붙여넣어 보세요' : '복사하지 못했어요', !ok);
  }

  /* 🥒 피클에게 보낼 말 복사 — 그 말풍선 앞의 사용자 질문을 피클용 프롬프트로 싸서 복사 */
  async function copyPickleQuestion(msgId) {
    var room = current();
    if (!room) { toast('먼저 단톡방을 열어 주세요', true); return; }
    var msgs = room.messages;
    var anchor = msgId ? msgs.filter(function (m) { return m.id === msgId; })[0] : null;
    var upto = anchor ? msgs.indexOf(anchor) : msgs.length;
    var question = '';
    for (var i = upto - 1; i >= 0; i--) {
      if (msgs[i].who === 'user') { question = msgs[i].text; break; }
    }
    var ta = $('#msgInput'); var draft = ta ? ta.value.trim() : '';
    if (!question && draft) question = draft;
    if (!question) { toast('먼저 질문을 입력하거나 방에 질문을 올려 주세요'); if (ta) ta.focus(); return; }
    var text = AI.bridgePrompt(room, S(), 'pickle', question);
    var ok = await copyText(text);
    toast(ok ? '📋 피클에게 보낼 말을 복사했어요 — 피클 앱에 붙여넣어 보세요' : '복사하지 못했어요', !ok);
  }

  /* ───────── 모달 공통 ───────── */
  function openModal(name, html) {
    UI.modal = name;
    var root = $('#modalRoot');
    root.innerHTML = html;
    var body = root.querySelector('.modal-body');
    if (body) body.scrollTop = 0;
  }
  function closeModal() {
    UI.modal = null; UI.confirmCb = null;
    $('#modalRoot').innerHTML = '';
  }
  function confirmModal(title, text, okLabel, danger, onOk) {
    UI.confirmCb = onOk;
    openModal('confirm',
      '<div class="modal-back" data-back="1"><div class="modal" role="dialog" aria-modal="true" style="max-width:400px">' +
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body"><p style="margin:4px 0 2px;color:var(--ink-2);font-size:14px;line-height:1.6">' + esc(text) + '</p></div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-act="closeModal">취소</button>' +
      '<button type="button" class="btn ' + (danger ? 'danger' : 'primary') + '" data-act="confirmOk">' + esc(okLabel) + '</button></div></div></div>');
  }

  /* ───────── 새 단톡방 ───────── */
  function applyPresetToDraft(key) {
    var p = AI.PRESETS[key]; if (!p) return;
    var d = UI.draft;
    d.preset = key; d.emoji = p.emoji; d.name = p.name; d.topic = p.topic;
    d.members = p.members.slice(); d.leader = p.leader;
    d.roles = Object.assign({}, p.roles); d.titles = Object.assign({}, p.titles);
  }
  function openNewRoom(presetKey) {
    UI.draft = { preset: '', emoji: '', name: '', topic: '', members: ['gemini', 'chatgpt', 'claude'], leader: 'claude', roles: {}, titles: {} };
    if (presetKey && AI.PRESETS[presetKey]) applyPresetToDraft(presetKey);
    renderNewRoomModal();
  }
  function syncDraftFromInputs() {
    var d = UI.draft; if (!d) return;
    var n = $('#nrName'), t = $('#nrTopic');
    if (n) d.name = n.value;
    if (t) d.topic = t.value;
  }
  function renderNewRoomModal() {
    var d = UI.draft, st = S();
    var presetHtml = Object.keys(AI.PRESETS).map(function (k) {
      var p = AI.PRESETS[k];
      return '<button type="button" class="rp-card' + (d.preset === k ? ' on' : '') + '" data-act="pickPreset" data-key="' + k + '">' +
        '<span class="p-emoji" aria-hidden="true">' + p.emoji + '</span><span><b>' + esc(p.title) + '</b><span>' + esc(p.desc) + '</span></span></button>';
    }).join('');
    var chips = st.ais.map(function (ai) {
      var on = d.members.indexOf(ai.id) >= 0;
      return '<button type="button" class="ai-chip' + (on ? ' on' : '') + '" data-act="toggleMember" data-ai="' + ai.id + '">' +
        '<span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' + esc(ai.name) +
        '<span class="keymark' + (ai.key ? ' has' : '') + '">' + (ai.key ? '키✓' : '키없음') + '</span></button>';
    }).join('');
    var leaders = d.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      return '<button type="button" class="leader-opt' + (d.leader === id ? ' on' : '') + '" data-act="pickLeader" data-ai="' + id + '">' +
        '<span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' + esc(ai.name) + (d.leader === id ? ' 👑' : '') + '</button>';
    }).join('');

    openModal('newroom',
      '<div class="modal-back" data-back="1"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
      '<div class="modal-head"><h3 id="mTitle">＋ 새 단톡방 만들기</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<div class="sec-title">역할 프리셋 — 1탭으로 팀 고르기</div>' +
        '<div class="rp-grid">' + presetHtml + '</div>' +
        '<div class="sec-title">방 정보</div>' +
        '<label class="field"><span class="flabel">방 이름</span><input id="nrName" class="inp" maxlength="40" value="' + esc(d.name) + '" placeholder="예: 아이디어 회의"></label>' +
        '<label class="field"><span class="flabel">주제 (한 줄)</span><input id="nrTopic" class="inp" maxlength="120" value="' + esc(d.topic) + '" placeholder="예: 이번 주 블로그 글 주제 정하기"></label>' +
        '<div class="sec-title">초대할 AI <span style="font-weight:600;color:var(--ink-3)">(' + d.members.length + '명)</span></div>' +
        '<div class="ai-chips" id="nrAis">' + chips + '</div>' +
        '<p class="hint-text">키가 없는 AI도 초대할 수 있어요. 그 AI를 부르면 [📋 질문 복사]·[📥 답 붙여넣기]로 대신 이어 갈 수 있어요.</p>' +
        '<div class="sec-title">👑 팀장 AI — 마지막에 결론을 정리해요</div>' +
        '<div class="leader-row" id="nrLeaders">' + leaders + '</div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-act="closeModal">취소</button>' +
      '<button type="button" class="btn primary" data-act="createRoom">단톡방 만들기</button></div></div></div>');
  }
  function toggleDraftMember(id) {
    syncDraftFromInputs();
    var d = UI.draft; var st = S();
    var i = d.members.indexOf(id);
    if (i >= 0) {
      if (d.members.length === 1) { toast('AI는 최소 한 명은 있어야 해요'); return; }
      d.members.splice(i, 1);
      if (d.leader === id) d.leader = d.members[0];
    } else {
      d.members.push(id);
    }
    renderNewRoomModal();
  }
  function pickDraftLeader(id) {
    syncDraftFromInputs();
    var d = UI.draft;
    if (d.members.indexOf(id) < 0) return;
    d.leader = id; renderNewRoomModal();
  }
  function buildRoomFromDraft() {
    var d = UI.draft; var st = S();
    var name = String(d.name || '').trim() || '새 단톡방';
    var members = d.members.filter(function (id, i, a) { return st.ais.some(function (x) { return x.id === id; }) && a.indexOf(id) === i; });
    if (!members.length) members = ['gemini'];
    var leader = members.indexOf(d.leader) >= 0 ? d.leader : members[0];
    var roles = {}, titles = {};
    members.forEach(function (id) {
      if (d.roles && d.roles[id]) roles[id] = d.roles[id];
      if (d.titles && d.titles[id]) titles[id] = d.titles[id];
    });
    var now = Date.now();
    return {
      id: A.uid('r'), name: name.slice(0, 40), emoji: d.emoji || '💬', topic: String(d.topic || '').trim().slice(0, 120),
      preset: d.preset || 'custom', members: members, roles: roles, titles: titles, leader: leader,
      archived: false, seed: false, createdAt: now, updatedAt: now,
      messages: [{ id: A.uid('m'), who: 'intro', text: AI.INTRO_TEXT, at: now }]
    };
  }
  function createRoomFromDraft() {
    syncDraftFromInputs();
    var room = buildRoomFromDraft();
    S().rooms.unshift(room);
    UI.draft = null;
    closeModal();
    selectRoom(room.id);
    toast('단톡방을 만들었어요 — 아래에 질문을 적어 보세요');
    persistNow();
  }
  function quickCreatePreset(key) {
    var p = AI.PRESETS[key]; if (!p) return;
    UI.draft = { preset: '', emoji: '', name: '', topic: '', members: ['gemini'], leader: 'claude', roles: {}, titles: {} };
    applyPresetToDraft(key);
    var room = buildRoomFromDraft();
    UI.draft = null;
    S().rooms.unshift(room);
    selectRoom(room.id);
    toast(p.emoji + ' ' + p.title + ' 단톡방을 만들었어요');
    persistNow();
  }

  /* ───────── 방 메뉴 ───────── */
  function openRoomMenu() {
    var room = current(); if (!room) return;
    openModal('roommenu',
      '<div class="modal-back" data-back="1"><div class="modal" role="dialog" aria-modal="true" style="max-width:420px">' +
      '<div class="modal-head"><h3>' + esc(room.emoji) + ' ' + esc(room.name) + '</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body"><div class="menu-list">' +
        '<button type="button" class="menu-item" data-act="openRoomSettings"><span class="mi">⚙️</span>방 설정 · 참여 AI · 역할</button>' +
        '<div class="menu-sep"></div>' +
        '<button type="button" class="menu-item" data-act="exportCopy" data-mode="all"><span class="mi">📋</span>대화 전체 복사</button>' +
        '<button type="button" class="menu-item" data-act="exportFile" data-mode="all"><span class="mi">💾</span>대화 전체 마크다운(.md) 저장</button>' +
        '<button type="button" class="menu-item" data-act="exportCopy" data-mode="summary"><span class="mi">👑</span>팀장 요약만 복사</button>' +
        '<button type="button" class="menu-item" data-act="exportFile" data-mode="summary"><span class="mi">📄</span>팀장 요약만 .md 저장</button>' +
        '<div class="menu-sep"></div>' +
        '<button type="button" class="menu-item" data-act="toggleArchive"><span class="mi">' + (room.archived ? '📂' : '📦') + '</span>' + (room.archived ? '보관함에서 꺼내기' : '보관하기') + '</button>' +
        '<button type="button" class="menu-item danger" data-act="askDeleteRoom"><span class="mi">🗑</span>단톡방 삭제</button>' +
      '</div></div></div></div>');
  }

  /* ───────── 방 설정 ───────── */
  function openRoomSettings() {
    var room = current(); if (!room) return;
    UI.rsDraft = {
      name: room.name, topic: room.topic, emoji: room.emoji, members: room.members.slice(), leader: room.leader,
      roles: Object.assign({}, room.roles), titles: Object.assign({}, room.titles)
    };
    renderRoomSettingsModal();
  }
  function readRoomSettingsInputs() {
    var d = UI.rsDraft; if (!d) return;
    var n = $('#rsName'), t = $('#rsTopic'), e = $('#rsEmoji');
    if (n) d.name = n.value;
    if (t) d.topic = t.value;
    if (e) d.emoji = e.value;
    d.members.forEach(function (id) {
      var rl = $('#rsRole_' + id), tt = $('#rsTitle_' + id);
      if (rl) d.roles[id] = rl.value;
      if (tt) d.titles[id] = tt.value;
    });
  }
  function renderRoomSettingsModal() {
    var d = UI.rsDraft, st = S();
    var chips = st.ais.map(function (ai) {
      var on = d.members.indexOf(ai.id) >= 0;
      return '<button type="button" class="ai-chip' + (on ? ' on' : '') + '" data-act="toggleMember" data-ai="' + ai.id + '">' +
        '<span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' + esc(ai.name) +
        '<span class="keymark' + (ai.key ? ' has' : '') + '">' + (ai.key ? '키✓' : '키없음') + '</span></button>';
    }).join('');
    var leaders = d.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      return '<button type="button" class="leader-opt' + (d.leader === id ? ' on' : '') + '" data-act="pickLeader" data-ai="' + id + '">' +
        '<span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' + esc(ai.name) + (d.leader === id ? ' 👑' : '') + '</button>';
    }).join('');
    var roleCards = d.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      var role = d.roles[id] || ai.role || '';
      var title = d.titles[id] || '';
      return '<div class="ai-card" data-aicard="' + id + '">' +
        '<div class="ai-card-head"><span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' +
        '<div class="ac-name"><b>' + esc(ai.name) + '</b><span>이 방에서의 역할 프롬프트</span></div>' +
        '<input class="inp" id="rsTitle_' + id + '" maxlength="24" value="' + esc(title) + '" placeholder="배지 (예: 발상가)" style="width:116px;padding:6px 8px;font-size:12px"></div>' +
        '<textarea class="inp" id="rsRole_' + id + '" rows="3">' + esc(role) + '</textarea></div>';
    }).join('');

    openModal('roomsettings',
      '<div class="modal-back" data-back="1"><div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
      '<div class="modal-head"><h3 id="mTitle">⚙️ 방 설정 — ' + esc(d.name || '단톡방') + '</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<div class="grid2" style="display:grid;grid-template-columns:64px 1fr;gap:8px">' +
          '<label class="field"><span class="flabel">이모지</span><input id="rsEmoji" class="inp" maxlength="4" value="' + esc(d.emoji) + '" style="text-align:center"></label>' +
          '<label class="field"><span class="flabel">방 이름</span><input id="rsName" class="inp" maxlength="40" value="' + esc(d.name) + '"></label>' +
        '</div>' +
        '<label class="field"><span class="flabel">주제 (한 줄)</span><input id="rsTopic" class="inp" maxlength="120" value="' + esc(d.topic) + '"></label>' +
        '<div class="sec-title">참여 AI <span style="font-weight:600;color:var(--ink-3)">(' + d.members.length + '명)</span></div>' +
        '<div class="ai-chips">' + chips + '</div>' +
        '<div class="sec-title">👑 팀장 AI</div>' +
        '<div class="leader-row">' + leaders + '</div>' +
        '<div class="sec-title">역할 프롬프트 · 배지</div>' +
        roleCards +
        '<p class="hint-text">AI 이름·API 키·모델은 왼쪽 위 ⚙️ 설정에서 바꿔요. 여기서 바꾼 역할은 이 방에서만 쓰여요.</p>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-act="closeModal">취소</button>' +
      '<button type="button" class="btn primary" data-act="saveRoomSettings">저장</button></div></div></div>');
  }
  function toggleRsMember(id) {
    readRoomSettingsInputs();
    var d = UI.rsDraft, st = S();
    var i = d.members.indexOf(id);
    if (i >= 0) {
      if (d.members.length === 1) { toast('AI는 최소 한 명은 있어야 해요'); return; }
      d.members.splice(i, 1);
      if (d.leader === id) d.leader = d.members[0];
    } else {
      d.members.push(id);
    }
    renderRoomSettingsModal();
  }
  function pickRsLeader(id) {
    readRoomSettingsInputs();
    var d = UI.rsDraft;
    if (d.members.indexOf(id) < 0) return;
    d.leader = id; renderRoomSettingsModal();
  }
  function saveRoomSettings() {
    readRoomSettingsInputs();
    var d = UI.rsDraft, room = current(), st = S();
    if (!room) { closeModal(); return; }
    room.name = String(d.name || '').trim().slice(0, 40) || room.name;
    room.topic = String(d.topic || '').trim().slice(0, 120);
    room.emoji = String(d.emoji || '').trim().slice(0, 4) || '💬';
    room.members = d.members.filter(function (id, i, a) { return st.ais.some(function (x) { return x.id === id; }) && a.indexOf(id) === i; });
    if (!room.members.length) room.members = ['gemini'];
    room.leader = room.members.indexOf(d.leader) >= 0 ? d.leader : room.members[0];
    room.roles = {}; room.titles = {};
    room.members.forEach(function (id) {
      var r = String(d.roles[id] || '').trim(); if (r) room.roles[id] = r.slice(0, 1200);
      var t = String(d.titles[id] || '').trim(); if (t) room.titles[id] = t.slice(0, 24);
    });
    room.updatedAt = Date.now();
    UI.rsDraft = null;
    closeModal(); renderAll(); persistNow(); toast('방 설정을 저장했어요');
  }
  function toggleArchive() {
    var room = current(); if (!room) return;
    room.archived = !room.archived; room.updatedAt = Date.now();
    closeModal(); renderAll(); persistNow();
    toast(room.archived ? '📦 보관함으로 옮겼어요' : '📂 보관함에서 꺼냈어요');
  }
  function askDeleteRoom() {
    var room = current(); if (!room) return;
    var rid = room.id, rname = room.name;
    confirmModal('단톡방을 삭제할까요?', '"' + rname + '" 방과 대화 ' + room.messages.length + '개가 이 기기와 동기화된 시트에서도 지워져요. 되돌릴 수 없어요.', '삭제', true, async function () {
      var st = S();
      st.tomb[rid] = Date.now();
      st.rooms = st.rooms.filter(function (r) { return r.id !== rid; });
      UI.running = null;
      if (UI.currentRoom === rid) {
        var next = st.rooms.filter(function (r) { return !r.archived; })[0] || st.rooms[0];
        UI.currentRoom = next ? next.id : '';
        A.writeJSON(A.LS.ui, { room: UI.currentRoom });
      }
      renderAll();
      setView(isMobile() ? 'list' : 'chat');
      await persistNow();
      toast('단톡방을 삭제했어요');
    });
  }

  /* ───────── 외부 AI 답 붙여넣기 ───────── */
  function openPasteModal(preselect) {
    var room = current(); if (!room) return;
    var hasPickle = room.members.indexOf('pickle') >= 0;
    var target = (typeof preselect === 'string' && preselect) ? preselect : (room.members[0] || '__ext');
    UI.pasteDraft = { target: target, name: (target === 'pickle' && !hasPickle) ? '피클' : '', text: '' };
    renderPasteModal();
  }
  function renderPasteModal() {
    var room = current(); if (!room) return;
    var d = UI.pasteDraft, st = S();
    var opts = room.members.map(function (id) {
      var ai = AI.byId(st, id); if (!ai) return '';
      return '<button type="button" class="leader-opt' + (d.target === id ? ' on' : '') + '" data-act="pickPasteTarget" data-ai="' + id + '">' +
        '<span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' + esc(ai.name) + '</button>';
    }).join('');
    if (room.members.indexOf('pickle') < 0) {
      var pk = AI.byId(st, 'pickle');
      if (pk) opts += '<button type="button" class="leader-opt' + (d.target === 'pickle' ? ' on' : '') + '" data-act="pickPasteTarget" data-ai="pickle">' +
        '<span class="c-av" style="background:' + pk.color + '">' + esc(pk.emoji) + '</span>' + esc(pk.name) + '</button>';
    }
    opts += '<button type="button" class="leader-opt' + (d.target === '__ext' ? ' on' : '') + '" data-act="pickPasteTarget" data-ai="__ext">' +
      '<span class="c-av" style="background:#64748b">🤖</span>외부 AI (이름 직접 입력)</button>';
    openModal('paste',
      '<div class="modal-back" data-back="1"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
      '<div class="modal-head"><h3 id="mTitle">📥 외부 AI 답 붙여넣기</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<p class="hint-text" style="margin:0 0 10px">챗GPT·클로드 같은 앱이나 피클에게 물어본 답을 여기에 붙여넣으면, 그 AI의 말풍선으로 이 방에 올라가요. 키가 없어도 단톡방이 이어져요.</p>' +
        '<div class="field"><span class="flabel">어느 AI의 답인가요?</span>' +
        '<div class="paste-targets">' + opts + '</div>' +
        (d.target === '__ext' ? '<input id="pasteName" class="inp" maxlength="20" placeholder="이름 (예: 피클)" value="' + esc(d.name) + '">' : '') +
        '</div>' +
        '<label class="field"><span class="flabel">붙여넣을 답</span><textarea id="pasteText" class="inp" rows="7" placeholder="외부 AI가 한 답을 여기에 붙여넣으세요">' + esc(d.text) + '</textarea></label>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-act="closeModal">취소</button>' +
      '<button type="button" class="btn primary" data-act="submitPaste">이 방에 올리기</button></div></div></div>');
  }
  function readPasteInputs() {
    var d = UI.pasteDraft; if (!d) return;
    var t = $('#pasteText'), n = $('#pasteName');
    if (t) d.text = t.value;
    if (n) d.name = n.value;
  }
  function pickPasteTarget(key) {
    readPasteInputs();
    UI.pasteDraft.target = key;
    renderPasteModal();
  }
  function submitPaste() {
    readPasteInputs();
    var room = current(), d = UI.pasteDraft, st = S();
    if (!room || !d) return;
    var text = String(d.text || '').trim();
    if (!text) { toast('붙여넣을 답을 입력해 주세요', true); return; }
    var msg;
    if (d.target === '__ext') {
      var nm = String(d.name || '').trim().slice(0, 20) || '외부 AI';
      msg = { who: 'ai', aiId: '__ext', aiName: nm, kind: 'manual', text: text, at: Date.now() };
    } else {
      var ai = AI.byId(st, d.target);
      if (!ai) { toast('AI를 골라 주세요', true); return; }
      msg = { who: 'ai', aiId: ai.id, kind: 'manual', text: text, at: Date.now() };
    }
    pushMsg(room, msg);
    UI.pasteDraft = null;
    closeModal(); renderAll(); scrollBottom(); persistNow();
    toast('답을 방에 올렸어요');
  }

  /* ───────── 설정 (AI 연결 + 구글 시트 동기화) ───────── */
  function aiUsageText(id) {
    var u = S().usage[id] || { calls: 0, tokens: 0, day: '', dayCalls: 0 };
    var todayCalls = u.day === A.ymd() ? (u.dayCalls || 0) : 0;
    return '오늘 ' + todayCalls + '회 · 누적 ' + (u.calls || 0) + '회 · ' + (u.tokens || 0).toLocaleString() + '토큰';
  }
  function pickleCardHtml(ai) {
    return '<div class="ai-card pickle connected" data-aicard="' + ai.id + '">' +
      '<div class="ai-card-head"><span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' +
        '<div class="ac-name"><b>' + esc(ai.name) + '</b><span>앱 안의 내 피클 비서 · API 키가 필요 없어요</span></div>' +
        '<span class="chip pk">내 피클</span></div>' +
      '<label class="field"><span class="flabel">이름 (부르는 말)</span><input class="inp" id="aiName_pickle" maxlength="20" value="' + esc(ai.name) + '"></label>' +
      '<div class="pickle-link">' +
        '<div class="pl-title">🥒 앱 안의 내 피클 비서와 연결</div>' +
        '<ol class="pl-steps">' +
          '<li><b>질문 복사 → 답 붙여넣기</b> — 방에서 <b>[📋 피클에게 질문 복사]</b>를 눌러 피클 앱에 붙여넣고, 받은 답을 <b>[📥 피클 답 붙여넣기]</b>로 올리면 이 방에 피클 답으로 남아요.</li>' +
          '<li><b>시트로 직접 연결</b> — 구글 시트 <b>동기화 암호</b>를 피클에게 알려주면, 피클이 시트를 읽고 답장을 직접 등록할 수 있어요.</li>' +
        '</ol>' +
        '<div class="pl-acts">' +
          '<button type="button" class="btn sm" data-act="pickleCopy">📋 피클에게 보낼 말 복사</button>' +
          '<button type="button" class="btn sm" data-act="picklePaste">📥 피클 답 붙여넣기</button>' +
        '</div>' +
      '</div>' +
      '<label class="field"><span class="flabel">역할 프롬프트 (시스템 지시)</span><textarea class="inp" id="aiRole_pickle" rows="2">' + esc(ai.role) + '</textarea></label>' +
      '<div class="ai-card-foot"><span class="ai-usage">앱 안의 피클과 직접 연결 · 사용량 제한 없음</span></div>' +
    '</div>';
  }
  function aiCardHtml(ai) {
    if (AI.isPickle(ai)) return pickleCardHtml(ai);
    var p = AI.providerOf(ai);
    var connected = !!ai.key;
    var dl = 'dl_models_' + ai.id;
    return '<div class="ai-card' + (connected ? ' connected' : '') + '" data-aicard="' + ai.id + '">' +
      '<div class="ai-card-head"><span class="c-av" style="background:' + ai.color + '">' + esc(ai.emoji) + '</span>' +
        '<div class="ac-name"><b>' + esc(ai.name) + '</b><span>' + esc(p.label) + (p.free ? ' · 무료 티어 있음' : '') + '</span></div>' +
        '<span class="chip' + (connected ? ' ok' : '') + '">' + (connected ? '연결됨' : '키 없음') + '</span></div>' +
      '<div class="grid2">' +
        '<label class="field"><span class="flabel">이름 (부르는 말)</span><input class="inp" id="aiName_' + ai.id + '" maxlength="20" value="' + esc(ai.name) + '"></label>' +
        '<label class="field"><span class="flabel">모델</span><input class="inp" id="aiModel_' + ai.id + '" list="' + dl + '" spellcheck="false" value="' + esc(ai.model) + '">' +
          '<datalist id="' + dl + '">' + p.models.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('') + '</datalist></label>' +
      '</div>' +
      '<label class="field"><span class="flabel">API 키' + (p.free ? ' (무료 발급 가능)' : '') + '</span>' +
        '<div class="key-wrap"><input class="inp" id="aiKey_' + ai.id + '" type="password" autocomplete="off" spellcheck="false" placeholder="' + esc(p.keyHint) + ' 붙여넣기" value="' + esc(ai.key) + '">' +
        '<button type="button" class="btn sm" data-act="toggleKey" data-ai="' + ai.id + '">보기</button></div></label>' +
      '<label class="field"><span class="flabel">역할 프롬프트 (시스템 지시)</span><textarea class="inp" id="aiRole_' + ai.id + '" rows="2">' + esc(ai.role) + '</textarea></label>' +
      '<div class="ai-card-foot"><button type="button" class="btn sm" data-act="aiTest" data-ai="' + ai.id + '">🔌 연결 시험</button>' +
        '<span class="test-result" id="aiTestRes_' + ai.id + '"></span>' +
        '<a href="' + p.keyUrl + '" target="_blank" rel="noopener">키 발급 ↗</a>' +
        '<span class="ai-usage" id="aiUsage_' + ai.id + '">' + aiUsageText(ai.id) + '</span></div>' +
    '</div>';
  }
  function syncStateText() {
    var inf = Sync.info();
    if (!Sync.isOn()) return '아직 연결하지 않았어요. 암호(6자 이상)를 정해 [연결하기]를 누르면 폰·PC가 이어져요.';
    return '연결됨 · 판 ' + (inf.rev || 0) + ' · 마지막 동기화 ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '-');
  }
  function syncBlockHtml() {
    var inf = Sync.info(); var on = Sync.isOn();
    return '<label class="field"><span class="flabel">동기화 주소 (Apps Script 웹앱 /exec)</span>' +
        '<input class="inp" id="syUrl" spellcheck="false" value="' + esc(inf.url || Sync.defaultUrl()) + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
      '<label class="field"><span class="flabel">동기화 암호 (6자 이상)' + (on ? ' · 바꿀 때만 새로 입력' : '') + '</span>' +
        '<div class="key-wrap"><input class="inp" id="syPw" type="password" autocomplete="off" placeholder="' + (on ? '연결됨 · 바꿀 때만 새로 입력' : '폰·PC에서 같은 암호') + '">' +
        '<button type="button" class="btn sm" data-act="syncGen">추천 암호</button></div></label>' +
      '<div class="row"><button type="button" class="btn primary sm" data-act="syncConnect">' + (on ? '암호 다시 연결' : '연결하기') + '</button>' +
        (on ? '<button type="button" class="btn sm" data-act="syncNow">지금 동기화</button>' : '') +
        '<button type="button" class="btn sm" data-act="syncHelp">코드·설치 방법</button></div>' +
      '<div class="sync-state' + (on ? ' on' : '') + '" id="syncState">' + esc(syncStateText()) + '</div>' +
      (on ? '<div class="row"><label class="switch"><input type="checkbox" id="syAuto"' + (inf.auto !== false ? ' checked' : '') + '> 자동 동기화(조용히, 점 표시만)</label>' +
        '<button type="button" class="btn sm danger" data-act="syncOff">연결 끊기</button></div>' : '') +
      '<p class="hint-text">🔒 방·대화·API 키는 AES-256-GCM으로 잠근 암호문만 시트에 올라가요. 동기화 암호는 이 기기 안에만 있어요.</p>';
  }
  function openSettings() {
    if (UI.running) { /* 답하는 중에도 열 수 있다 */ }
    openModal('settings',
      '<div class="modal-back" data-back="1"><div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
      '<div class="modal-head"><h3 id="mTitle">⚙️ AI 연결 · 설정</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<p class="hint-text" style="margin:0 0 8px">무료로 쓸 수 있는 <b>Gemini·Groq</b> 키부터 넣어 보세요. 키·대화는 이 기기와 구글 시트에 <b>AES-256 암호화</b>로만 저장되고, 시트에는 암호문만 올라가요.</p>' +
        '<div class="sec-title" style="margin-top:10px">🤖 AI 6종 연결 (API 5종 + 🥒 피클) <button type="button" class="btn sm primary" data-act="saveAis" style="margin-left:auto">💾 저장</button></div>' +
        '<div id="aiCards">' + S().ais.map(aiCardHtml).join('') + '</div>' +
        '<div class="sec-title" style="margin-top:18px">☁️ 구글 시트 동기화</div>' +
        '<div class="set-block" id="syncBlock">' + syncBlockHtml() + '</div>' +
        '<p class="hint-text">💡 키가 하나도 없어도 괜찮아요 — 방 아래 [📋 질문 복사]로 질문을 복사해 챗GPT·클로드 앱에 붙여넣고, 답을 [📥 답 붙여넣기]로 올리면 돼요. 🥒 피클은 API 키 없이 앱 안의 내 피클 비서와 바로 이어져요.</p>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-act="closeModal">닫기</button></div></div></div>');
  }
  function refreshSyncBlock() {
    var el = $('#syncBlock'); if (el) el.innerHTML = syncBlockHtml();
  }
  function saveAiField(id) {
    var ai = AI.byId(S(), id); if (!ai) return;
    if (AI.isPickle(ai)) {
      /* 피클은 API 키·모델이 없다 — 이름·역할만 저장 */
      var pkName = $('#aiName_' + id), pkRole = $('#aiRole_' + id);
      if (pkName && pkName.value.trim()) ai.name = pkName.value.trim().slice(0, 20);
      if (pkRole && pkRole.value.trim()) ai.role = pkRole.value.trim().slice(0, 1200);
      ai.upd = Date.now();
      persist(); renderRooms(); renderChat();
      return;
    }
    var nm = $('#aiName_' + id), ky = $('#aiKey_' + id), md = $('#aiModel_' + id), rl = $('#aiRole_' + id);
    if (nm && nm.value.trim()) ai.name = nm.value.trim().slice(0, 20);
    if (ky) ai.key = ky.value.trim().slice(0, 400);
    if (md) ai.model = md.value.trim().slice(0, 80) || ai.model;
    if (rl && rl.value.trim()) ai.role = rl.value.trim().slice(0, 1200);
    ai.upd = Date.now();
    var card = document.querySelector('[data-aicard="' + id + '"]');
    if (card) {
      var on = !!ai.key;
      card.classList.toggle('connected', on);
      var chip = card.querySelector('.chip');
      if (chip) { chip.className = 'chip' + (on ? ' ok' : ''); chip.textContent = on ? '연결됨' : '키 없음'; }
    }
    persist(); renderRooms(); renderChat();
  }
  function saveAllAiFields() {
    S().ais.forEach(function (ai) { saveAiField(ai.id); });
  }
  async function aiTest(btn, id) {
    saveAiField(id);
    var ai = AI.byId(S(), id); if (!ai) return;
    var res = $('#aiTestRes_' + id);
    if (!res) return;
    if (!ai.key) { res.textContent = 'API 키를 먼저 넣어 주세요'; res.className = 'test-result err'; return; }
    var old = btn.textContent; btn.disabled = true; btn.textContent = '시험 중…';
    res.textContent = ''; res.className = 'test-result';
    try {
      var r = await AI.test(ai);
      res.textContent = '✓ 연결됨 · ' + (r.ms / 1000).toFixed(1) + '초 · "' + String(r.text).replace(/\s+/g, ' ').slice(0, 18) + '"';
      res.className = 'test-result ok';
      recordUsage(id, r.tokens);
      var us = $('#aiUsage_' + id); if (us) us.textContent = aiUsageText(id);
      var card = document.querySelector('[data-aicard="' + id + '"]');
      if (card) { card.classList.add('connected'); var chip = card.querySelector('.chip'); if (chip) { chip.className = 'chip ok'; chip.textContent = '연결됨'; } }
      await persistNow();
    } catch (e) {
      res.textContent = '✗ ' + ((e && e.message) || '연결하지 못했어요');
      res.className = 'test-result err';
      var card2 = document.querySelector('[data-aicard="' + id + '"]');
      if (card2) { var chip2 = card2.querySelector('.chip'); if (chip2) { chip2.className = 'chip err'; chip2.textContent = '확인 필요'; } }
    }
    btn.disabled = false; btn.textContent = old;
  }

  async function syncConnect() {
    var url = ($('#syUrl') || {}).value || '';
    var pw = ($('#syPw') || {}).value || '';
    if (!url.trim()) { toast('동기화 주소를 넣어 주세요', true); return; }
    if (!pw.trim()) { toast('동기화 암호를 입력해 주세요 (6자 이상)', true); return; }
    var st = $('#syncState');
    try {
      Sync.setDot('wait');
      await Sync.connect(url.trim(), pw.trim());
      var r = await Sync.syncNow();
      Sync.setDot('ok', r.at);
      renderAll();
      scrollBottom();
      refreshSyncBlock();
      toast('☁️ 구글 시트에 연결했어요 (방 ' + r.rooms + '개)');
    } catch (e) {
      Sync.setDot(Sync.isOn() ? 'ok' : 'off');
      if (st) { st.textContent = '✗ ' + ((e && e.message) || '연결하지 못했어요'); st.className = 'sync-state'; }
      toast((e && e.message) || '연결하지 못했어요', true);
    }
  }
  async function doSyncNow() {
    try {
      Sync.setDot('wait');
      var r = await Sync.syncNow();
      Sync.setDot('ok', r.at);
      renderAll();
      scrollBottom();
      refreshSyncBlock();
      toast('☁️ 지금 동기화했어요');
      return r;
    } catch (e) {
      Sync.setDot('off');
      toast((e && e.message) || '동기화하지 못했어요', true);
    }
  }
  function syncOff() {
    confirmModal('동기화 연결을 끊을까요?', '이 기기에서만 연결을 끊어요. 시트에 올라간 암호문은 그대로 남고, 다시 같은 암호로 연결하면 이어집니다.', '연결 끊기', true, function () {
      Sync.disconnect(); Sync.setDot(''); refreshSyncBlock(); toast('동기화 연결을 끊었어요');
    });
  }
  async function syncHelp() {
    openModal('synchelp',
      '<div class="modal-back" data-back="1"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
      '<div class="modal-head"><h3 id="mTitle">☁️ 내 구글 시트로 직접 동기화하기</h3><button class="icon-btn" data-act="closeModal" aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<p class="hint-text" style="margin-top:0">기본 주소가 이미 들어 있어요. 내 시트를 따로 쓰고 싶을 때만 아래 순서대로 하세요.</p>' +
        '<ol style="padding-left:18px;margin:8px 0;font-size:13.5px;line-height:1.7;color:var(--ink-2)">' +
        '<li>구글 드라이브에서 새 스프레드시트를 만들고 이름을 <b>AI단톡방 동기화</b>로 정해요.</li>' +
        '<li>그 시트에서 <b>확장 프로그램 → Apps Script</b>를 열어요.</li>' +
        '<li>아래 [📋 코드 복사]로 복사한 코드를 붙여넣고 저장해요.</li>' +
        '<li><b>배포 → 새 배포 → 웹 앱</b> · 실행 <b>나</b> · 액세스 <b>모든 사용자</b> → 나온 <b>/exec</b> 주소를 위 동기화 주소에 붙여넣어요.</li>' +
        '</ol>' +
        '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
        '<button type="button" class="btn sm" data-act="copyGs">📋 코드 복사</button>' +
        '<button type="button" class="btn sm" data-act="downloadGs">💾 코드 파일(.gs) 저장</button></div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-act="closeModal">닫기</button></div></div></div>');
  }
  async function getGsText() {
    try { return await Sync.loadScript(); }
    catch (e) { toast('동기화 코드를 불러오지 못했어요', true); return ''; }
  }

  /* ───────── 클릭 · 입력 이벤트 ───────── */
  async function handleAction(act, el) {
    var id = el.getAttribute('data-id');
    var mode = el.getAttribute('data-mode');
    var aiId = el.getAttribute('data-ai');
    var key = el.getAttribute('data-key');
    switch (act) {
      case 'openRoom': selectRoom(id); break;
      case 'backList': backToList(); break;
      case 'openNewRoom': openNewRoom(''); break;
      case 'quickCreatePreset': quickCreatePreset(key); break;
      case 'pickPreset': syncDraftFromInputs(); applyPresetToDraft(key); renderNewRoomModal(); break;
      case 'toggleMember':
        if (UI.modal === 'newroom') toggleDraftMember(aiId);
        else if (UI.modal === 'roomsettings') toggleRsMember(aiId);
        break;
      case 'pickLeader':
        if (UI.modal === 'newroom') pickDraftLeader(aiId);
        else if (UI.modal === 'roomsettings') pickRsLeader(aiId);
        break;
      case 'createRoom': createRoomFromDraft(); break;
      case 'closeModal': closeModal(); break;
      case 'confirmOk': { var cb = UI.confirmCb; closeModal(); if (cb) cb(); break; }
      case 'openRoomMenu': openRoomMenu(); break;
      case 'openRoomSettings': openRoomSettings(); break;
      case 'saveRoomSettings': saveRoomSettings(); break;
      case 'toggleArchive': toggleArchive(); break;
      case 'askDeleteRoom': askDeleteRoom(); break;
      case 'exportCopy': closeModal(); copyTranscript(mode); break;
      case 'exportFile': closeModal(); saveTranscript(mode); break;
      case 'copyMsg': { var room = current(); var m = room && room.messages.filter(function (x) { return x.id === id; })[0]; if (m) { var ok = await copyText(m.text); toast(ok ? '복사했어요' : '복사하지 못했어요', !ok); } break; }
      case 'copyQuestion': copyQuestion(); break;
      case 'pickleCopy': copyPickleQuestion(id); break;
      case 'picklePaste': openPasteModal('pickle'); break;
      case 'openPasteAnswer': openPasteModal(); break;
      case 'pickPasteTarget': pickPasteTarget(aiId); break;
      case 'submitPaste': submitPaste(); break;
      case 'send': sendCurrent(); break;
      case 'callAll': callAll(); break;
      case 'stopRun': stopRun(); break;
      case 'mentionPick': pickMention(key); break;
      case 'openSettings': openSettings(); break;
      case 'saveAis': saveAllAiFields(); toast('저장했어요'); break;
      case 'toggleKey': { var inp = $('#aiKey_' + aiId); if (inp) { inp.type = inp.type === 'password' ? 'text' : 'password'; el.textContent = inp.type === 'password' ? '보기' : '숨기기'; } break; }
      case 'aiTest': aiTest(el, aiId); break;
      case 'syncConnect': syncConnect(); break;
      case 'syncNow': doSyncNow(); break;
      case 'syncGen': { var pw = $('#syPw'); if (pw) { pw.value = Sync.suggestPassword(); pw.type = 'text'; pw.focus(); } break; }
      case 'syncOff': syncOff(); break;
      case 'syncHelp': syncHelp(); break;
      case 'copyGs': { var gs = await getGsText(); if (gs) { var okg = await copyText(gs); toast(okg ? '동기화 코드를 복사했어요 — Apps Script에 붙여넣으세요' : '복사하지 못했어요', !okg); } break; }
      case 'downloadGs': { var gs2 = await getGsText(); if (gs2) { var okd = downloadText('ai-talk-sync.gs', gs2, 'text/plain;charset=utf-8'); toast(okd ? '코드 파일 저장을 시작했어요' : '저장하지 못했어요', !okd); } break; }
      default: break;
    }
  }

  function bindEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var el = t.closest('[data-act]');
      if (el) {
        var act = el.getAttribute('data-act');
        if (el.hasAttribute('disabled')) return;
        handleAction(act, el);
        return;
      }
      var back = t.closest('.modal-back');
      if (back && t === back) closeModal();
    });

    /* 입력칸 — change 되면 바로 저장 (성격 급한 사용자도 잃지 않게) */
    var modalRoot = $('#modalRoot');
    modalRoot.addEventListener('change', function (e) {
      var t = e.target; if (!t || !t.id) return;
      var m = /^ai(Name|Key|Model|Role)_(.+)$/.exec(t.id);
      if (m) { saveAiField(m[2]); return; }
      if (t.id === 'syAuto') {
        var inf = Sync.info(); inf.auto = !!t.checked; A.writeJSON(A.LS.sync, inf);
        toast(inf.auto ? '자동 동기화를 켰어요' : '자동 동기화를 껐어요');
      }
    });

    var ta = $('#msgInput');
    if (ta) {
      ta.addEventListener('input', function () { autoGrow(ta); updateMention(); });
      ta.addEventListener('click', function () { updateMention(); });
      ta.addEventListener('blur', function () { setTimeout(hideMention, 150); });
      ta.addEventListener('keydown', function (e) {
        var pop = $('#mentionPop');
        var open = pop && !pop.hidden;
        if (open) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveMention(e.key === 'ArrowDown' ? 1 : -1); return; }
          if (e.key === 'Enter' || e.key === 'Tab') {
            var mq = UI._mentionQuery; var q = mq ? String(mq.query || '').toLowerCase() : '';
            var exact = (UI._mentionList || []).filter(function (c) { return c.label.toLowerCase() === '@' + q || String(c.key).toLowerCase() === q || String(c.name || '').toLowerCase() === q; })[0];
            if (e.key === 'Enter' && exact) { hideMention(); e.preventDefault(); sendCurrent(); return; }   /* 이미 완성된 이름이면 바로 보내기 */
            e.preventDefault(); var sel = UI._mentionList[UI._mentionIdx]; if (sel) pickMention(sel.key); return;
          }
          if (e.key === 'Escape') { e.preventDefault(); hideMention(); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendCurrent(); }
      });
    }

    var popEl = $('#mentionPop');
    if (popEl) popEl.addEventListener('mousedown', function (e) { e.preventDefault(); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && UI.modal) closeModal();
    });

    var ro = null;
    try {
      ro = new ResizeObserver(function () { if (UI.currentRoom) scrollBottom(); });
      ro.observe($('#chatPane'));
    } catch (e) {}
  }

  UI.onSynced = function () {
    renderAll();
    if ($('#syncBlock')) refreshSyncBlock();
  };
  UI.mount = function () {
    var st = S();
    if (!st.seeded) {
      var now = Date.now();
      st.rooms.unshift({
        id: A.uid('r'), name: '우리끼리 단톡방', emoji: '💬', topic: '여러 AI와 수다 떠는 연습방', preset: 'free',
        members: ['gemini', 'chatgpt', 'claude', 'pickle'], leader: 'claude',
        roles: Object.assign({}, AI.PRESETS.free.roles), titles: Object.assign({ pickle: '피클 비서' }, AI.PRESETS.free.titles),
        archived: false, seed: true, createdAt: now, updatedAt: now,
        messages: [{ id: A.uid('m'), who: 'intro', text: AI.INTRO_TEXT, at: now }]
      });
      st.seeded = true;
      A.Store.saveNow();
    }
    var ui = A.readJSON(A.LS.ui, null) || {};
    var pick = ui.room && st.rooms.some(function (r) { return r.id === ui.room; }) ? ui.room : '';
    if (!pick) {
      var first = st.rooms.filter(function (r) { return !r.archived; }).sort(function (a, b) { return lastActivity(b) - lastActivity(a); })[0] || st.rooms[0];
      pick = first ? first.id : '';
    }
    UI.currentRoom = pick;
    bindEvents();
    renderPresetGrid();
    renderAll();
    setView(UI.currentRoom && !isMobile() ? 'chat' : 'list');
    scrollBottom();
  };

  UI.renderAll = renderAll;
  UI.toast = toast;
  UI.setView = setView;
  UI.selectRoom = selectRoom;
  UI.openSettings = openSettings;
  UI.openNewRoom = openNewRoom;
  global.AT.UI = UI;
})(window);
