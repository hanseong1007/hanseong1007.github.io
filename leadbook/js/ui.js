/* ============================================================
   리드북(LeadBook) — ui.js
   화면 그리기 · 입력 패드 · 조옮김 · PDF 가져오기 · 인쇄 · 내보내기 · 설정
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory, M = LB.Model, R = LB.Render, Sk = LB.Sketch;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  var QUALS = [['', '메이저'], ['m', 'm'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['sus4', 'sus4'], ['add9', 'add9'], ['6', '6'], ['dim', 'dim'], ['aug', 'aug'], ['m7b5', 'm7b5'], ['sus2', 'sus2']];
  var PER_LABEL = { auto: '자동', 2: '2마디', 3: '3마디', 4: '4마디' };
  var SPACE_LABEL = { beat: '박자 비례', even: '균등', packed: '촘촘' };

  var S = null;       /* 화면 상태 */
  var PITCHES = [];
  (function () { for (var m = 60; m <= 84; m++) if ([0, 2, 4, 5, 7, 9, 11].indexOf(m % 12) >= 0) PITCHES.push(m); })();

  function song() { return S.song(); }
  function pushUndo() {
    var s = song(); if (!s) return;
    S.undo.push(JSON.stringify(s));
    if (S.undo.length > 50) S.undo.shift();
  }
  function undo() {
    if (!S.undo.length) { hint('되돌릴 내용이 없어요'); return; }
    var js = S.undo.pop();
    var old = JSON.parse(js);
    var cur = song();
    old.id = cur.id; old.updatedAt = Date.now();
    var st = LB.Store.state;
    var i = st.songs.indexOf(cur);
    var ns = M.normalizeSong(old);
    if (i >= 0) st.songs[i] = ns; else st.songs.push(ns);
    S.songId = ns.id;
    S.note = null; S.chord = null;
    commit();
  }

  /* ─────────── 상태/저장 ─────────── */
  function normalizeState(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return {
      v: 1,
      songs: (Array.isArray(raw.songs) ? raw.songs : []).map(M.normalizeSong),
      tomb: raw.tomb && typeof raw.tomb === 'object' ? raw.tomb : {},
      settings: Object.assign({ volume: 80, metronome: true }, raw.settings || {}),
      updatedAt: Number(raw.updatedAt) || 0
    };
  }
  function persist() { LB.Store.save(); LB.Sync.schedule(); flashSaved(); }
  function flashSaved() {
    var el = $('saveHint'); if (!el) return;
    el.textContent = '저장됨 ✓';
    el.classList.add('on');
    clearTimeout(flashSaved._t);
    flashSaved._t = setTimeout(function () { el.classList.remove('on'); }, 1200);
  }
  function commit(rerender) {
    if (rerender !== false) renderEditor();
    persist(); renderLibIfVisible();
  }

  /* ─────────── 공통 UI ─────────── */
  function hint(text) {
    var el = $('dockInfo'); if (!el) return;
    el.textContent = text;
    el.classList.add('flash');
    clearTimeout(hint._t);
    hint._t = setTimeout(function () { el.classList.remove('flash'); updateDockInfo(); }, 2600);
  }
  function setSketchMsg(t) {
    var el = $('pencilStatus'); if (el) el.textContent = t;
  }
  function openModal(html) {
    var m = $('modal'), sh = $('sheet');
    sh.innerHTML = html; m.hidden = false;
    requestAnimationFrame(function () { m.classList.add('on'); });
  }
  function closeModal() { var m = $('modal'); m.classList.remove('on'); m.hidden = true; }

  /* ─────────── 보기 전환 ─────────── */
  function setView(v) {
    S.view = v;
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('view-editor').hidden = v !== 'editor';
    $('view-library').hidden = v !== 'library';
    $('view-pdf').hidden = v !== 'pdf';
    if (v === 'library') renderLib();
    if (v === 'editor') { renderEditor(); requestAnimationFrame(function () { if (Sk.isOn()) Sk.resize(); }); }
    LB.writeJSON(LB.LS.ui, { view: v, songId: S.songId, mode: S.mode });
  }

  function openSong(id) {
    var st = LB.Store.state;
    var s = st.songs.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    S.songId = id; S.note = null; S.chord = null; S.undo = [];
    S.cur = { m: 0, beat: 0 };
    S.bgSel = null;
    stopPlay();
    setView('editor');
    renderEditor();
  }

  /* ─────────── 편집 화면 그리기 ─────────── */
  function renderEditor() {
    var s = song(); if (!s) return;
    S.cur.m = LB.clamp(S.cur.m, 0, s.measures.length - 1);
    $('songTitle').value = s.title;
    renderChips();
    $('view-editor').classList.toggle('bg-on', !!s.bg);
    if (s.bg) {
      $('scoreWrap').hidden = true;
      $('bgMode').hidden = false;
      renderBg();
    } else {
      $('scoreWrap').hidden = false;
      $('bgMode').hidden = true;
      renderScore();
    }
    updateDockInfo();
    updatePlayUI();
    updateChordPreview();
    renderPitchStrip();
  }

  function selView() {
    return {
      cur: { m: S.cur.m, beat: S.cur.beat },
      note: S.note, chord: S.chord,
      play: S.playingM != null ? { m: S.playingM } : null
    };
  }

  function renderScore() {
    var s = song(), host = $('scoreHost');
    if (!s || s.bg) return;
    var w = Math.max(280, host.clientWidth || $('scoreWrap').clientWidth || 350);
    var L = R.computeLayout(s, w, { title: false });
    host.innerHTML = R.buildSvg(s, L, selView(), { title: false });
    R.lastLayout = L;
    if (Sk.isOn()) Sk.resize();
  }

  function renderChips() {
    var s = song();
    $('chipKeyTxt').textContent = s.key;
    $('chipTime').textContent = s.timeSig;
    $('chipClef').textContent = s.clef === 'bass' ? '낮은음자리표' : '높은음자리표';
    $('chipPerLine').textContent = '마디 맞추기 · ' + PER_LABEL[s.perLine];
    $('chipSpace').textContent = '마디 간격 · ' + SPACE_LABEL[s.spacing];
    $('mCount').textContent = (S.cur.m + 1) + ' / ' + s.measures.length + '마디';
    $('bgNote') && (function () {
      if (!s.bg) return;
      var msg = '배경 악보 모드 · ' + s.bg.name + ' (' + s.bg.pagesCount + '쪽 중 ' + s.bg.pages.length + '쪽)';
      if (s.origKey !== s.key) msg += ' · 조옮김 메모: 원곡 ' + s.origKey + ' → ' + s.key + ' (' + (T.semisBetween(s.origKey, s.key) > 0 ? '+' : '') + T.semisBetween(s.origKey, s.key) + '반음)';
      $('bgNote').textContent = msg;
    })();
    $('chipKey').classList.toggle('accent', s.origKey !== s.key);
  }

  function updateDockInfo() {
    var s = song(); if (!s || !s.bg) {
      if (!s || s.bg) return;
    }
    if (!s || s.bg) {
      $('dockInfo').textContent = '배경 악보 — 페이지를 눌러 코드·메모를 얹으세요';
      return;
    }
    var info = '', m = s.measures[S.cur.m];
    if (S.note && m && m.notes[S.note.i]) {
      var n = m.notes[S.note.i];
      info = (n.rest ? '쉼표 ' : T.midiInfo(n.p, s.key).name + ' ') + M.durLabel(n.d) + (n.dot ? '·' : '');
    } else if (S.chord && m && m.chords[S.chord.ci]) {
      info = '코드 ' + m.chords[S.chord.ci].sym;
    } else {
      info = M.durLabel(S.dur) + (S.dot ? '·' : '') + ' · 다음 음 ' + T.midiInfo(S.pitch + S.acc, s.key).name;
    }
    var beat = Math.round((S.cur.beat || 0) * 100) / 100;
    $('dockInfo').textContent = info + ' · ' + (S.cur.m + 1) + '마디' + (beat ? ' ' + (beat + 1) + '박' : '');
  }

  function renderPitchStrip() {
    var s = song(), wrap = $('pitchStrip');
    if (!wrap) return;
    wrap.innerHTML = PITCHES.map(function (m) {
      var nm = T.midiInfo(m, s.key).name;
      var on = (!S.note && m === S.pitch);
      return '<button class="pk' + (on ? ' on' : '') + '" data-p="' + m + '">' + nm + '</button>';
    }).join('');
    var curPitch = S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i] ? s.measures[S.note.m].notes[S.note.i].p : S.pitch + S.acc;
    $('pitchNow').textContent = T.midiInfo(curPitch, s.key).name;
    $$('#durRow .kbtn[data-dur]').forEach(function (b) {
      var selD = S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i] ? s.measures[S.note.m].notes[S.note.i].d : S.dur;
      b.classList.toggle('on', Math.abs(Number(b.dataset.dur) - selD) < 0.001);
    });
    $('btnDot').classList.toggle('on', !!(S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i] ? s.measures[S.note.m].notes[S.note.i].dot : S.dot));
  }

  /* ─────────── 음표/코드 입력 ─────────── */
  function measureEndBeat(m) { return M.measureLen(m); }

  function insertNote(pitch, rest) {
    var s = song(); if (!s || s.bg) return;
    stopPlay();
    pushUndo();
    var note = rest ? { rest: true, d: S.dur, dot: S.dot, p: 60 }
      : { rest: false, d: S.dur, dot: S.dot, p: LB.clamp(pitch + S.acc, 24, 108) };
    var r = M.insertNoteAt(s, S.cur.m, note, null);
    S.note = null; S.chord = null;
    S.acc = 0;
    S.cur.beat = measureEndBeat(s.measures[S.cur.m]) - 0;
    /* 방금 넣은 음표 위치로 커서(박)를 옮긴다 */
    var mg = s.measures[r.mi], b = 0;
    for (var i = 0; i < r.idx; i++) b += M.noteLen(mg.notes[i]);
    S.cur.beat = b;
    $$('.kbtn.acc').forEach(function (b2) { b2.classList.remove('on'); });
    commit();
  }

  function deleteSelected() {
    var s = song(); if (!s || s.bg) return;
    stopPlay();
    if (S.note) {
      pushUndo(); M.deleteNote(s, S.note.m, S.note.i); S.note = null;
      S.cur.beat = measureEndBeat(s.measures[S.cur.m]); commit(); hint('음표를 지웠어요');
    } else if (S.chord) {
      pushUndo(); M.deleteChord(s, S.chord.m, S.chord.ci); S.chord = null; commit(); hint('코드를 지웠어요');
    } else {
      var m = s.measures[S.cur.m];
      if (m && m.notes.length) { pushUndo(); M.deleteNote(s, S.cur.m, m.notes.length - 1); S.cur.beat = measureEndBeat(m); commit(); hint('마지막 음표를 지웠어요'); }
      else hint('지울 음표가 없어요');
    }
  }

  function applyAcc(acc) {
    var s = song();
    if (S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i]) {
      var n = s.measures[S.note.m].notes[S.note.i];
      if (n.rest) return;
      pushUndo();
      if (acc === 0) n.p = T.naturalMidi(n.p, s.key);
      else n.p = LB.clamp(n.p + acc, 24, 108);
      M.touch(s); commit();
    } else {
      S.acc = acc; updateDockInfo();
      $$('.kbtn.acc').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.acc) === acc); });
    }
  }

  function placeChord(sym) {
    var s = song(); if (!s) return;
    sym = T.cleanChord(sym);
    if (!sym) { hint('코드를 읽지 못했어요 (예: C, Am7, G7, F/A)'); return; }
    stopPlay();
    pushUndo();
    if (s.bg) {
      var ov = { id: LB.uid('o'), type: 'chord', page: S.bgPage || 0, x: 0.5, y: 0.3, sym: sym, text: '' };
      s.overlays.push(ov); S.bgSel = ov.id; M.touch(s); commit(); hint('코드 ' + sym + '을(를) 가운데에 얹었어요 — 페이지를 눌러 위치를 정하세요');
      return;
    }
    var ci = M.setChord(s, S.cur.m, LB.clamp(S.cur.beat, 0, M.capacity(s)), sym);
    S.chord = { m: S.cur.m, ci: ci }; S.note = null;
    commit(); hint('코드 ' + sym + ' → ' + (S.cur.m + 1) + '마디');
  }

  function updateChordPreview() {
    var el = $('chordPreview'); if (!el) return;
    el.textContent = (S.chordRoot || 'C') + (S.chordQual || '');
  }

  /* ─────────── 조옮김 모달 ─────────── */
  function openTranspose() {
    var s = song();
    var need = T.semisBetween(s.key, s.key);
    var html = '<h2>🎹 조옮김 · 키 변경</h2>' +
      '<p class="mdesc">키를 고르면 <b>모든 음표와 코드 기호</b>가 한 번에 옮겨집니다. 지금 조: <b>' + s.key + '</b>' + (s.origKey !== s.key ? ' (원곡 ' + s.origKey + ')' : '') + '</p>' +
      '<div class="keygrid">' + T.KEYS.map(function (k) {
        var d = T.semisBetween(s.key, k.name);
        return '<button class="keybtn' + (k.name === s.key ? ' on' : '') + '" data-key="' + k.name + '">' + k.name + '<small>' + (d === 0 ? '지금' : (d > 0 ? '+' : '') + d) + '</small></button>';
      }).join('') + '</div>' +
      '<div class="step-row">' +
      '<button class="kbtn" data-semi="-12">−12</button><button class="kbtn" data-semi="-1">−1반음</button>' +
      '<button class="kbtn" data-semi="1">+1반음</button><button class="kbtn" data-semi="12">+12</button>' +
      '</div>' +
      '<div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>';
    openModal(html);
    $$('#sheet [data-key]').forEach(function (b) {
      b.onclick = function () {
        var ss = song(); var before = ss.key;
        if (b.dataset.key === ss.key) { closeModal(); return; }
        stopPlay(); pushUndo();
        var d = M.transposeToKey(ss, b.dataset.key);
        S.note = null;
        commit(); closeModal(); hint('조옮김: ' + before + ' → ' + ss.key + ' (' + (d > 0 ? '+' : '') + d + '반음)');
      };
    });
    $$('#sheet [data-semi]').forEach(function (b) {
      b.onclick = function () {
        var ss = song(); var semis = Number(b.dataset.semi);
        stopPlay(); pushUndo();
        M.transposeSong(ss, semis);
        S.note = null;
        commit(); closeModal(); hint('조옮김: ' + semis + '반음 → ' + ss.key);
      };
    });
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }

  function openTimeSig() {
    var s = song();
    openModal('<h2>🥁 박자표</h2><p class="mdesc">곡의 박자를 고르세요. 한 마디 길이가 바뀝니다.</p>' +
      '<div class="optgrid">' + [['4/4', '4/4 — 보통'], ['3/4', '3/4 — 왈츠'], ['6/8', '6/8 — 여섯 박']].map(function (o) {
        return '<button class="optbtn' + (s.timeSig === o[0] ? ' on' : '') + '" data-ts="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div><div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>');
    $$('#sheet [data-ts]').forEach(function (b) {
      b.onclick = function () {
        stopPlay(); pushUndo(); M.setTimeSig(song(), b.dataset.ts); commit(); closeModal(); hint('박자표: ' + b.dataset.ts);
      };
    });
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }
  function openPerLine() {
    var s = song();
    openModal('<h2>🎼 마디 맞추기</h2><p class="mdesc">한 줄에 들어갈 마디 수를 고르면 전체 줄바꿈이 바로 다시 그려집니다.</p>' +
      '<div class="optgrid">' + [['auto', '자동 (화면 폭에 맞춤)'], ['2', '2마디'], ['3', '3마디'], ['4', '4마디']].map(function (o) {
        var val = o[0] === 'auto' ? 'auto' : Number(o[0]);
        return '<button class="optbtn' + (String(s.perLine) === o[0] ? ' on' : '') + '" data-per="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div><div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>');
    $$('#sheet [data-per]').forEach(function (b) {
      b.onclick = function () {
        stopPlay(); pushUndo();
        M.setPerLine(song(), b.dataset.per === 'auto' ? 'auto' : Number(b.dataset.per));
        commit(); closeModal(); hint('마디 맞추기: ' + PER_LABEL[song().perLine]);
      };
    });
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }
  function openSpacing() {
    var s = song();
    openModal('<h2>↔ 마디 간격</h2><p class="mdesc">마디 안 음표의 가로 간격을 다시 맞춥니다.</p>' +
      '<div class="optgrid">' + [['beat', '박자 비례 — 박자 위치만큼 자연스럽게'], ['even', '균등 — 음표 개수대로 똑같이'], ['packed', '촘촘 — 음표를 모아서']].map(function (o) {
        return '<button class="optbtn' + (s.spacing === o[0] ? ' on' : '') + '" data-sp="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div><div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>');
    $$('#sheet [data-sp]').forEach(function (b) {
      b.onclick = function () {
        stopPlay(); pushUndo(); M.setSpacing(song(), b.dataset.sp); commit(); closeModal(); hint('마디 간격: ' + SPACE_LABEL[song().spacing]);
      };
    });
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }

  /* ─────────── 재생 ─────────── */
  function startPlay() {
    var s = song(); if (!s || s.bg) { hint('배경 악보 모드에서는 재생할 수 없어요'); return; }
    if (LB.Audio.isPlaying()) { stopPlay(); return; }
    stopPlay();
    S.playingM = S.cur.m;
    try {
      var ok = LB.Audio.play(s, S.cur.m, { metronome: S.metronome });
      if (!ok) { S.playingM = null; return; }
      S.playing = true;
      updatePlayUI(); patchPlaying(S.cur.m);
      hint('▶ ' + (S.cur.m + 1) + '마디부터 재생');
    } catch (e) { hint('소리를 낼 수 없어요: ' + (e.message || e)); }
  }
  function stopPlay() {
    if (LB.Audio.isPlaying()) LB.Audio.stop(false);
    S.playing = false; S.playingM = null;
    clearPlayClass();
    updatePlayUI();
  }
  function clearPlayClass() {
    $$('#scoreHost .mplay').forEach(function (e) { e.classList.remove('mplay'); });
    var ph = $('playHead'); if (ph) ph.remove();
  }
  function patchPlaying(mi) {
    $$('#scoreHost .mhit').forEach(function (r) { r.classList.toggle('mplay', Number(r.dataset.m) === mi); });
  }
  function onTick(t) {
    if (!S.playing) return;
    if (t.measure !== S.playingM) { S.playingM = t.measure; patchPlaying(t.measure); }
  }
  function onEnd() { S.playing = false; S.playingM = null; clearPlayClass(); updatePlayUI(); }
  function updatePlayUI() {
    var s = song(); if (!s) return;
    var btn = $('btnPlay'); if (!btn) return;
    btn.textContent = S.playing ? '⏸ 멈춤' : '▶ 재생';
    btn.classList.toggle('on', !!S.playing);
    $('bpmVal').textContent = s.bpm;
    $('bpmRange').value = s.bpm;
    $('playFrom').textContent = (S.cur.m + 1) + '마디부터';
    $('btnMetro').textContent = S.metronome ? '🥁 메트로놈 ON' : '🥁 메트로놈 OFF';
    $('btnMetro').classList.toggle('on', S.metronome);
    var vr = $('volRange'); if (vr && document.activeElement !== vr) vr.value = S.volume;
  }
  function setBpm(v) {
    var s = song(); v = LB.clamp(Math.round(Number(v) || 84), 40, 220);
    if (s.bpm === v) return;
    var wasPlaying = S.playing;
    if (wasPlaying) { stopPlay(); }
    s.bpm = v; M.touch(s);
    commit(false);
    if (wasPlaying) startPlay();
  }

  /* ─────────── 배경 악보 모드 ─────────── */
  function renderBg() {
    var s = song(); if (!s || !s.bg) return;
    var host = $('bgPages');
    var html = s.bg.pages.map(function (pg, pi) {
      var ovs = s.overlays.filter(function (o) { return o.page === pi; }).map(function (o) {
        if (o.type === 'chord') {
          return '<button class="ov ov-chord' + (S.bgSel === o.id ? ' sel' : '') + '" data-ov="' + o.id + '" style="left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%">' + LB.esc(o.sym) + '</button>';
        }
        return '<button class="ov ov-memo' + (S.bgSel === o.id ? ' sel' : '') + '" data-ov="' + o.id + '" style="left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%">' + LB.esc(o.text) + '</button>';
      }).join('');
      return '<div class="bg-page" data-page="' + pi + '" style="aspect-ratio:' + (1 / (s.bg.ratio || 1.414)).toFixed(4) + '">' +
        '<img src="' + pg + '" alt="PDF 배경 ' + (pi + 1) + '쪽" draggable="false">' + ovs + '</div>';
    }).join('');
    host.innerHTML = html;
    $$('#bgPages .bg-page').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        var ovb = ev.target.closest('[data-ov]');
        var pi = Number(el.dataset.page);
        if (ovb) {
          S.bgSel = ovb.dataset.ov;
          renderBg(); return;
        }
        if (S.bgTool === 'select') { S.bgSel = null; renderBg(); return; }
        var r = el.getBoundingClientRect();
        var x = LB.clamp((ev.clientX - r.left) / r.width, 0.02, 0.9), y = LB.clamp((ev.clientY - r.top) / r.height, 0.02, 0.97);
        if (S.bgTool === 'chord') {
          var sym = T.cleanChord($('chordInput').value || ((S.chordRoot || 'C') + (S.chordQual || '')));
          if (!sym) { hint('코드를 먼저 골라 주세요'); return; }
          pushUndo();
          var ov = { id: LB.uid('o'), type: 'chord', page: pi, x: x, y: y, sym: sym, text: '' };
          s.overlays.push(ov); S.bgSel = ov.id; M.touch(s); commit(); hint('코드 ' + sym + '을(를) 얹었어요');
        } else if (S.bgTool === 'memo') {
          var txt = $('bgMemoText').value.trim();
          if (!txt) { hint('메모 내용을 먼저 입력해 주세요'); $('bgMemoText').focus(); return; }
          pushUndo();
          var ov2 = { id: LB.uid('o'), type: 'memo', page: pi, x: x, y: y, sym: '', text: txt.slice(0, 200) };
          s.overlays.push(ov2); S.bgSel = ov2.id; M.touch(s); commit(); hint('메모를 얹었어요');
        }
      });
    });
    $('bgToolChord').classList.toggle('on', S.bgTool === 'chord');
    $('bgToolMemo').classList.toggle('on', S.bgTool === 'memo');
    $('bgToolSelect').classList.toggle('on', S.bgTool === 'select');
    $('bgMemoBox').hidden = S.bgTool !== 'memo';
  }
  function deleteBgSel() {
    var s = song(); if (!s || !s.bg || !S.bgSel) { hint('먼저 얹은 코드·메모를 눌러 고르세요'); return; }
    pushUndo();
    s.overlays = s.overlays.filter(function (o) { return o.id !== S.bgSel; });
    S.bgSel = null; M.touch(s); commit(); hint('고른 표시를 지웠어요');
  }

  /* ─────────── 보관함 ─────────── */
  function renderLibIfVisible() { if (S.view === 'library') renderLib(); }
  function renderLib() {
    var st = LB.Store.state, q = ($('libSearch').value || '').trim().toLowerCase();
    var list = st.songs.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); })
      .filter(function (s) { return !q || (s.title + ' ' + s.artist).toLowerCase().indexOf(q) >= 0; });
    $('libEmpty').hidden = list.length > 0;
    $('libList').innerHTML = list.map(function (s) {
      var meta = T.keyInfo(s.key).name + ' 조 · ' + s.timeSig + ' · ♩=' + s.bpm + ' · ' + s.measures.length + '마디' + (s.clef === 'bass' ? ' · 낮은음자리표' : '');
      if (s.bg) meta += ' · PDF 배경';
      return '<article class="lib-card' + (s.id === S.songId ? ' cur' : '') + '" data-id="' + s.id + '">' +
        '<div class="lc-main"><h3>' + LB.esc(s.title) + (s.isSample ? ' <span class="badge">샘플</span>' : '') + '</h3>' +
        '<p class="lc-meta">' + LB.esc(meta) + '</p>' +
        '<p class="lc-sub">' + LB.esc(s.artist || '') + (s.artist ? ' · ' : '') + LB.ago(s.updatedAt) + ' 수정</p></div>' +
        '<div class="lc-btns"><button class="kbtn primary" data-act="open" data-id="' + s.id + '">열기</button>' +
        '<button class="kbtn" data-act="dup" data-id="' + s.id + '">복제</button>' +
        '<button class="kbtn danger" data-act="del" data-id="' + s.id + '">삭제</button></div></article>';
    }).join('');
  }
  function dupSong(id) {
    var st = LB.Store.state, src = st.songs.filter(function (x) { return x.id === id; })[0];
    if (!src) return;
    var cp = JSON.parse(JSON.stringify(src));
    cp.id = LB.uid('s'); cp.title = (src.title + ' 복사본').slice(0, 80); cp.isSample = false; cp.created = Date.now(); cp.updatedAt = Date.now();
    st.songs.push(M.normalizeSong(cp)); commit(false); persist(); renderLib(); hint('복제했어요');
  }
  function delSong(id) {
    var st = LB.Store.state, src = st.songs.filter(function (x) { return x.id === id; })[0];
    if (!src) return;
    openModal('<h2>🗑 악보를 지울까요?</h2><p class="mdesc"><b>' + LB.esc(src.title) + '</b><br>이 기기와 구글 시트(동기화 중이면)에서도 지워집니다.</p>' +
      '<div class="mfoot"><button class="kbtn" data-close="1">취소</button><button class="kbtn danger" id="mDelOk">삭제</button></div>');
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
    $('mDelOk').onclick = function () {
      stopPlay();
      st.songs = st.songs.filter(function (x) { return x.id !== id; });
      st.tomb[id] = Date.now();
      if (S.songId === id) { S.songId = st.songs.length ? st.songs[0].id : null; S.cur = { m: 0, beat: 0 }; S.note = null; S.chord = null; }
      closeModal(); commit(false); persist(); renderLib();
      if (S.view === 'editor') renderEditor();
      hint('삭제했어요');
    };
  }
  function newSongFlow() {
    var s = M.newSong('새 악보 ' + (LB.Store.state.songs.length + 1), { key: 'C', timeSig: '4/4', bpm: 84 });
    LB.Store.state.songs.push(s);
    S.songId = s.id; S.cur = { m: 0, beat: 0 }; S.note = null; S.chord = null; S.undo = [];
    commit(false); setView('editor'); hint('새 악보를 만들었어요');
  }

  /* ─────────── PDF 가져오기 ─────────── */
  var pdfInfo = null;
  async function handlePdfFile(file) {
    if (!file) return;
    var box = $('pdfResult');
    box.hidden = false; box.innerHTML = '<div class="pdf-loading">📄 PDF를 읽는 중…</div>';
    try {
      var info = await LB.PdfImport.analyze(file);
      pdfInfo = info;
      var chords = info.chords.slice(0, 24).map(function (c) { return c.sym; }).join('  ');
      var head = info.digital
        ? '<div class="pdf-badge ok">🟢 디지털 악보로 보여요 — 글자에서 코드 ' + info.chords.length + '개를 찾았어요</div>'
        : '<div class="pdf-badge scan">🟡 글자를 찾지 못했어요 — 스캔·사진 PDF예요</div>';
      var desc = info.digital
        ? '<p class="pdf-desc">찾은 코드: <b>' + LB.esc(chords) + '</b>' + (info.chords.length > 24 ? ' …' : '') + '</p><p class="pdf-desc small">PDF 글자 층의 코드 기호를 순서대로 읽어 4/4 리드시트로 바꿉니다. 오선 위 음표 모양은 옮기지 못해요.</p>'
        : '<p class="pdf-desc">이 PDF에는 글자 층이 없어요(스캔·사진). <b>배경 악보</b>로 열면 PDF 페이지 위에 코드·메모를 얹고, 조옮김 메모(원곡 키 → 바뀐 키)를 남길 수 있어요.</p>';
      box.innerHTML = '<div class="pdf-res-card">' +
        (info.thumb ? '<img class="pdf-thumb" src="' + info.thumb + '" alt="PDF 첫 쪽 미리보기">' : '') +
        '<div class="pdf-res-main">' + head + desc +
        '<p class="pdf-desc small">쪽 수: ' + info.pageCount + ' · 글자 ' + info.textLen + '자</p>' +
        '<div class="pdf-btns">' +
        (info.digital ? '<button class="kbtn primary" id="pdfToScore">🎼 코드 리드시트로 열기</button>' : '') +
        '<button class="kbtn' + (info.digital ? '' : ' primary') + '" id="pdfToBg">📄 배경 악보로 열기 (코드·메모 얹기)</button>' +
        '</div></div></div>';
      if ($('pdfToScore')) $('pdfToScore').onclick = function () { openPdfAsScore(info); };
      $('pdfToBg').onclick = function () { openPdfAsBg(info); };
    } catch (e) {
      box.innerHTML = '<div class="pdf-badge scan">PDF를 열지 못했어요: ' + LB.esc(e.message || String(e)) + '</div>';
    }
  }
  function addSongAndOpen(s) {
    LB.Store.state.songs.push(s);
    S.songId = s.id; S.cur = { m: 0, beat: 0 }; S.note = null; S.chord = null; S.undo = [];
    commit(false); setView('editor'); renderEditor();
  }
  function openPdfAsScore(info) {
    var s = LB.PdfImport.songFromChords(info);
    addSongAndOpen(s); hint('PDF 코드로 리드시트를 만들었어요 (' + s.measures.length + '마디)');
  }
  async function openPdfAsBg(info) {
    try {
      var box = $('pdfResult'); box.insertAdjacentHTML('beforeend', '<div class="pdf-loading">배경 악보로 여는 중…</div>');
      var s = await LB.PdfImport.bgSong(info, 4);
      addSongAndOpen(s); S.bgTool = 'chord'; switchMode('chord'); renderEditor();
      hint('배경 악보로 열었어요 — 페이지를 눌러 코드를 얹어 보세요');
    } catch (e) { hint('배경 악보를 만들지 못했어요: ' + (e.message || e)); }
  }

  /* ─────────── 인쇄 · 내보내기 ─────────── */
  function doPrint() {
    var s = song(); if (!s) return;
    if (s.bg) {
      $('printArea').innerHTML = s.bg.pages.map(function (pg, pi) {
        var ovs = s.overlays.filter(function (o) { return o.page === pi; }).map(function (o) {
          return o.type === 'chord'
            ? '<span class="ov ov-chord" style="left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%">' + LB.esc(o.sym) + '</span>'
            : '<span class="ov ov-memo" style="left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%">' + LB.esc(o.text) + '</span>';
        }).join('');
        return '<div class="ppage bgprint"><img src="' + pg + '" alt=""><div class="bgo">' + ovs + '</div></div>';
      }).join('');
      setTimeout(function () { window.print(); }, 80);
      return;
    }
    $('printArea').innerHTML = R.buildPrintPages(s, null).map(function (svg) { return '<div class="ppage">' + svg + '</div>'; }).join('');
    setTimeout(function () { window.print(); }, 60);
  }
  function downloadBlob(name, blob) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  function safeName(t) { return String(t || '리드북').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 50) || '리드북'; }

  function exportJson() {
    var s = song();
    downloadBlob(safeName(s.title) + '.json', new Blob([M.exportJSON([s])], { type: 'application/json' }));
    closeModal(); hint('JSON으로 내보냈어요');
  }
  function exportAllJson() {
    downloadBlob('리드북-보관함-전체.json', new Blob([M.exportJSON(LB.Store.state.songs)], { type: 'application/json' }));
    closeModal(); hint('보관함 전체를 JSON으로 내보냈어요');
  }
  function exportXml() {
    var s = song();
    downloadBlob(safeName(s.title) + '.musicxml', new Blob([M.musicxml(s)], { type: 'application/xml' }));
    closeModal(); hint('MusicXML로 내보냈어요');
  }
  async function exportPng() {
    var s = song(); if (!s || s.bg) { hint('PNG는 오선보 악보에서만 저장할 수 있어요'); return; }
    try {
      closeModal();
      var svg = await R.standaloneSvg(s);
      var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var img = new Image();
      await new Promise(function (res, rej) { img.onload = res; img.onerror = function () { rej(new Error('그림을 만들지 못했어요')); }; img.src = url; });
      var L = R.computeLayout(s, 860, { sp: 11, margin: 26, title: true });
      var scale = 2;
      var cv = document.createElement('canvas');
      cv.width = Math.round(860 * scale); cv.height = Math.round(L.height * scale);
      var g = cv.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      cv.toBlob(function (b) { if (!b) { hint('PNG를 만들지 못했어요'); return; } downloadBlob(safeName(s.title) + '.png', b); hint('PNG로 저장했어요'); }, 'image/png');
    } catch (e) { hint('PNG 저장 실패: ' + (e.message || e)); }
  }
  function importJsonFile(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var songs = M.importJSON(String(fr.result));
        if (!songs.length) { hint('가져올 악보가 없어요'); return; }
        var st = LB.Store.state;
        songs.forEach(function (s) { st.songs.push(s); });
        S.songId = songs[0].id; S.cur = { m: 0, beat: 0 }; S.note = null; S.chord = null;
        closeModal(); commit(false); setView('editor'); renderEditor();
        hint(songs.length + '곡을 가져왔어요');
      } catch (e) { hint('JSON을 읽지 못했어요: ' + (e.message || e)); }
    };
    fr.readAsText(file);
  }

  function openExport() {
    openModal('<h2>⤓ 내보내기 · 인쇄</h2><p class="mdesc">지금 곡을 다른 앱에서도 쓸 수 있게 저장합니다.</p>' +
      '<div class="exp-grid">' +
      '<button class="optbtn" id="exPrint">🖨 A4 악보 인쇄 (PDF 저장)</button>' +
      '<button class="optbtn" id="exPng">🖼 PNG 그림으로 저장</button>' +
      '<button class="optbtn" id="exJson">📦 JSON (이 곡)</button>' +
      '<button class="optbtn" id="exXml">🎵 MusicXML (멜로디·코드)</button>' +
      '<button class="optbtn" id="exAll">📚 보관함 전체 JSON</button>' +
      '<label class="optbtn">📥 JSON 가져오기<input type="file" id="exImport" accept=".json,application/json" hidden></label>' +
      '</div><div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>');
    $('exPrint').onclick = function () { closeModal(); doPrint(); };
    $('exPng').onclick = exportPng;
    $('exJson').onclick = exportJson;
    $('exXml').onclick = exportXml;
    $('exAll').onclick = exportAllJson;
    $('exImport').onchange = function (e) { importJsonFile(e.target.files[0]); };
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }

  /* ─────────── 설정 · 동기화 ─────────── */
  function syncStatusText() {
    var inf = LB.Sync.info();
    if (!LB.Sync.isConnected()) return '아직 연결 안 함 — 아래에서 암호만 정하면 바로 연결돼요.';
    var t = inf.at ? new Date(inf.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    return '연결됨 · 마지막 동기화 ' + (t || '-') + ' · 시트 rev ' + (inf.rev || 0);
  }
  function openSettings() {
    var inf = LB.Sync.info();
    var html = '<h2>⚙ 설정</h2>' +
      '<section class="set-sec"><h3>☁️ 구글 시트 동기화</h3>' +
      '<p class="mdesc" id="syncStatusTxt">' + LB.esc(syncStatusText()) + '</p>' +
      '<p class="mdesc small">악보는 이 기기에서 AES-256-GCM으로 잠근 뒤 <b>암호문만</b> 구글 시트에 오릅니다. 동기화 암호는 이 기기 밖으로 나가지 않아요. 자동 동기화는 조용히(알림 없이) 돕니다.</p>' +
      '<div class="sync-form"><input type="text" id="syncPw" placeholder="동기화 암호 (6자 이상, 다른 기기와 같은 암호)" autocomplete="off">' +
      '<button class="kbtn" id="syncSuggest">제안</button></div>' +
      '<div class="sync-btns"><button class="kbtn primary" id="syncConnect">연결하기</button>' +
      '<button class="kbtn" id="syncNow">지금 동기화</button>' +
      '<button class="kbtn danger" id="syncOff">연결 해제</button></div>' +
      '<details class="adv"><summary>고급 — 동기화 주소</summary><input type="text" id="syncUrl" value="' + LB.esc(inf.url || LB.Sync.DEFAULT_URL) + '"></details>' +
      '</section>' +
      '<section class="set-sec"><h3>📦 자료</h3>' +
      '<div class="sync-btns"><button class="kbtn" id="setReseed">샘플 3곡 다시 넣기</button>' +
      '<button class="kbtn danger" id="setWipe">전체 지우기</button></div></section>' +
      '<section class="set-sec about"><h3>🎼 리드북 1.0</h3><p class="mdesc small">리드북 2.0 스타일 사보 · 리드시트 · PDF 가져오기 · 가이드 오디오 · 조옮김 · 손글씨 스케치. 만든 악보는 이 기기에만(암호문) 저장됩니다.</p></section>' +
      '<div class="mfoot"><button class="kbtn" data-close="1">닫기</button></div>';
    openModal(html);
    var pw = $('syncPw');
    $('syncSuggest').onclick = function () { pw.value = LB.Sync.suggestPassword(); };
    $('syncConnect').onclick = async function () {
      var url = ($('syncUrl').value || LB.Sync.DEFAULT_URL).trim();
      try {
        $('syncStatusTxt').textContent = '연결하는 중…';
        await LB.Sync.connect(url, pw.value);
        $('syncStatusTxt').textContent = '연결됐어요. 첫 동기화를 합니다…';
        var r = await LB.Sync.syncNow();
        LB.Sync.setDot('ok', r.at);
        $('syncStatusTxt').textContent = syncStatusText() + ' · 곡 ' + r.songs + '개';
        hint('☁️ 구글 시트와 동기화를 연결했어요');
      } catch (e) { $('syncStatusTxt').textContent = '연결 실패: ' + (e.message || e); LB.Sync.setDot('off'); }
    };
    $('syncNow').onclick = async function () {
      try {
        $('syncStatusTxt').textContent = '동기화 중…';
        var r = await LB.Sync.syncNow(); LB.Sync.setDot('ok', r.at);
        $('syncStatusTxt').textContent = syncStatusText() + ' · 곡 ' + r.songs + '개';
        renderEditor(); hint('☁️ 동기화 완료');
      } catch (e) { $('syncStatusTxt').textContent = '동기화 실패: ' + (e.message || e); LB.Sync.setDot('off'); }
    };
    $('syncOff').onclick = function () { LB.Sync.disconnect(); LB.Sync.setDot(''); $('syncStatusTxt').textContent = syncStatusText(); hint('동기화 연결을 풀었어요(시트의 암호문은 그대로)'); };
    $('setReseed').onclick = function () {
      var st = LB.Store.state;
      M.samples().forEach(function (s) {
        if (!st.songs.some(function (x) { return x.id === s.id; })) st.songs.push(s);
      });
      commit(false); hint('샘플 3곡을 넣었어요');
    };
    $('setWipe').onclick = function () {
      openModal('<h2>⚠ 전체 지우기</h2><p class="mdesc">이 기기의 악보 보관함을 모두 비우고 샘플 3곡만 남깁니다. 구글 시트의 암호문은 그대로 남아요.</p>' +
        '<div class="mfoot"><button class="kbtn" data-close="1">취소</button><button class="kbtn danger" id="wipeOk">지우기</button></div>');
      $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
      $('wipeOk').onclick = function () {
        stopPlay(); LB.Audio.stop(false);
        var st = LB.Store.state;
        st.songs = M.samples(); st.tomb = {};
        S.songId = st.songs[0].id; S.cur = { m: 0, beat: 0 }; S.note = null; S.chord = null; S.undo = [];
        closeModal(); commit(false); persist(); setView('editor'); renderEditor(); hint('비웠어요 — 샘플 3곡만 남았어요');
      };
    };
    $$('#sheet [data-close]').forEach(function (b) { b.onclick = closeModal; });
  }

  /* ─────────── 이벤트 연결 ─────────── */
  function bind() {
    /* 탭 */
    $$('#tabs button').forEach(function (b) { b.onclick = function () { setView(b.dataset.view); }; });
    $('btnLib').onclick = function () { setView('library'); };
    $('btnSettings').onclick = openSettings;

    /* 곡 제목 */
    $('songTitle').addEventListener('input', function () {
      var s = song(); if (!s) return;
      s.title = $('songTitle').value.slice(0, 80); M.touch(s);
      clearTimeout(bind._tt); bind._tt = setTimeout(function () { persist(); }, 400);
    });

    /* 칩 */
    $('chipKey').onclick = openTranspose;
    $('chipTime').onclick = openTimeSig;
    $('chipClef').onclick = function () {
      var s = song(); stopPlay(); pushUndo();
      s.clef = s.clef === 'bass' ? 'treble' : 'bass'; M.touch(s); commit(); hint('음자리표: ' + (s.clef === 'bass' ? '낮은음자리표' : '높은음자리표'));
    };
    $('chipPerLine').onclick = openPerLine;
    $('chipSpace').onclick = openSpacing;

    /* 도구 줄 */
    $('btnPrevM').onclick = function () { var s = song(); S.cur.m = LB.clamp(S.cur.m - 1, 0, s.measures.length - 1); S.cur.beat = measureEndBeat(s.measures[S.cur.m]); S.note = null; S.chord = null; renderEditor(); };
    $('btnNextM').onclick = function () { var s = song(); S.cur.m = LB.clamp(S.cur.m + 1, 0, s.measures.length - 1); S.cur.beat = measureEndBeat(s.measures[S.cur.m]); S.note = null; S.chord = null; renderEditor(); };
    $('btnAddMeasure').onclick = function () { stopPlay(); pushUndo(); var s = song(); var mi = M.addMeasure(s); S.cur.m = mi; S.cur.beat = 0; S.note = null; S.chord = null; commit(); };
    $('btnUndo').onclick = undo;
    $('btnPrint').onclick = doPrint;
    $('btnExport').onclick = openExport;

    /* 악보 탭(클릭) */
    $('scoreHost').addEventListener('click', function (ev) {
      var s = song(); if (!s || s.bg) return;
      var t = ev.target.closest ? ev.target.closest('[data-i],[data-c],.mhit') : null;
      if (!t) return;
      if (t.hasAttribute('data-i')) {
        var mi = Number(t.dataset.m), ni = Number(t.dataset.i);
        S.note = { m: mi, i: ni }; S.chord = null; S.cur.m = mi;
        var b = 0, m = s.measures[mi];
        for (var k = 0; k < ni; k++) b += M.noteLen(m.notes[k]);
        S.cur.beat = b;
      } else if (t.hasAttribute('data-c')) {
        var cm = Number(t.dataset.m), ci = Number(t.dataset.c);
        S.chord = { m: cm, ci: ci }; S.note = null; S.cur.m = cm;
        S.cur.beat = s.measures[cm].chords[ci] ? s.measures[cm].chords[ci].beat : 0;
        var cc = T.parseChord(s.measures[cm].chords[ci] && s.measures[cm].chords[ci].sym);
        if (cc) { S.chordRoot = cc.root; S.chordQual = cc.qual; }
      } else if (t.classList.contains('mhit')) {
        var mm = Number(t.dataset.m);
        var r = t.getBoundingClientRect();
        var frac = LB.clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
        S.cur.m = mm;
        S.cur.beat = Math.round(frac * M.capacity(s) * 2) / 2;
        S.note = null; S.chord = null;
      }
      renderEditor();
    });

    /* 도크 탭 */
    $$('#dockTabs button').forEach(function (b) {
      b.onclick = function () { switchMode(b.dataset.mode); };
    });

    /* 음표 패드 */
    $('durRow').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-dur]'); if (!b) return;
      var d = Number(b.dataset.dur); var s = song();
      S.dur = d;
      if (S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i]) {
        pushUndo(); s.measures[S.note.m].notes[S.note.i].d = d; M.touch(s); commit();
      } else { renderPitchStrip(); updateDockInfo(); }
    });
    $('btnDot').onclick = function () {
      var s = song();
      if (S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i]) {
        pushUndo(); var n = s.measures[S.note.m].notes[S.note.i]; n.dot = !n.dot; M.touch(s); commit();
      } else { S.dot = !S.dot; renderPitchStrip(); updateDockInfo(); }
    };
    $('btnRest').onclick = function () { insertNote(60, true); };
    $$('.kbtn.acc').forEach(function (b) { b.onclick = function () { applyAcc(Number(b.dataset.acc)); }; });
    $('btnDelNote').onclick = deleteSelected;

    $('pitchStrip').addEventListener('click', function (ev) {
      var b = ev.target.closest('.pk'); if (!b) return;
      var p = Number(b.dataset.p); S.pitch = p; insertNote(p, false);
    });
    $('btnPitchUp').onclick = function () { stepPitch(1); };
    $('btnPitchDown').onclick = function () { stepPitch(-1); };

    /* 코드 패드 */
    $('quickChords').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sym]'); if (!b) return;
      placeChord(b.dataset.sym);
    });
    $('rootRow').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-root]'); if (!b) return;
      S.chordRoot = b.dataset.root;
      renderChordPad(); updateChordPreview();
    });
    $('qualRow').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-qual]'); if (!b) return;
      S.chordQual = b.dataset.qual;
      renderChordPad(); updateChordPreview();
      placeChord((S.chordRoot || 'C') + S.chordQual);
    });
    $('chordInput').addEventListener('input', function () {
      var v = T.cleanChord($('chordInput').value);
      if (v) { var p = T.parseChord(v); if (p) { S.chordRoot = p.root; S.chordQual = p.qual; renderChordPad(); } }
      updateChordPreview();
    });
    $('chordInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('btnPlaceChord').click(); }
    });
    $('btnPlaceChord').onclick = function () {
      var raw = $('chordInput').value.trim();
      if (raw) {
        var v = T.cleanChord(raw);
        if (!v) { hint('코드를 읽지 못했어요 (예: C, Am7, G7, F/A)'); return; }
        placeChord(v);
      } else {
        placeChord((S.chordRoot || 'C') + (S.chordQual || ''));
      }
      $('chordInput').value = '';
    };
    $('btnDelChord').onclick = deleteSelected;

    /* 펜 패드 */
    $('btnPen').onclick = function () { Sk.setTool('pen'); $('btnPen').classList.add('on'); $('btnEraser').classList.remove('on'); };
    $('btnEraser').onclick = function () { Sk.setTool('eraser'); $('btnEraser').classList.add('on'); $('btnPen').classList.remove('on'); };
    $('btnSketchUndo').onclick = function () { Sk.undoStroke(); };
    $('btnSketchClear').onclick = function () { Sk.clearAll(); };

    /* 재생 패드 */
    $('btnPlay').onclick = startPlay;
    $('btnStop').onclick = function () { stopPlay(); hint('정지했어요'); };
    $('btnMetro').onclick = function () { S.metronome = !S.metronome; LB.Audio.setMetronome(S.metronome); LB.Store.state.settings.metronome = S.metronome; persist(); updatePlayUI(); };
    $('btnBpmUp').onclick = function () { setBpm(song().bpm + 1); };
    $('btnBpmDown').onclick = function () { setBpm(song().bpm - 1); };
    $('bpmRange').addEventListener('input', function () { $('bpmVal').textContent = $('bpmRange').value; });
    $('bpmRange').addEventListener('change', function () { setBpm($('bpmRange').value); });
    $('volRange').addEventListener('input', function () { S.volume = Number($('volRange').value); LB.Store.state.settings.volume = S.volume; try { LB.Audio.setVolume(S.volume / 100); } catch (e) {} persist(); });

    /* 배경 모드 도구 */
    $('bgToolChord').onclick = function () { S.bgTool = 'chord'; renderBg(); };
    $('bgToolMemo').onclick = function () { S.bgTool = 'memo'; renderBg(); };
    $('bgToolSelect').onclick = function () { S.bgTool = 'select'; renderBg(); };
    $('bgDelete').onclick = deleteBgSel;

    /* 보관함 */
    $('libSearch').addEventListener('input', renderLib);
    $('btnNewSong').onclick = newSongFlow;
    $('libList').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-act]'); if (!b) return;
      var id = b.dataset.id;
      if (b.dataset.act === 'open') openSong(id);
      else if (b.dataset.act === 'dup') dupSong(id);
      else if (b.dataset.act === 'del') delSong(id);
    });

    /* PDF */
    $('pdfFile').addEventListener('change', function (e) {
      var f = e.target.files[0]; e.target.value = '';
      if (f) handlePdfFile(f);
    });

    /* 모달 바깥 클릭 닫기 */
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });

    /* 창 크기 바뀌면 다시 그리기 */
    global.addEventListener('resize', LB.debounce(function () {
      if (S.view === 'editor' && !song().bg) renderScore();
      if (Sk.isOn()) Sk.resize();
    }, 150));

    /* 펜슬 스케치 */
    Sk.attach($('sketchCanvas'), {
      getSong: song,
      pushUndo: pushUndo,
      commit: function () { commit(); },
      selectNote: function (n) { S.note = n; S.chord = null; S.cur.m = n.m; var m = song().measures[n.m]; var b = 0; for (var i = 0; i < n.i; i++) b += M.noteLen(m.notes[i]); S.cur.beat = b; },
      onMsg: setSketchMsg,
      onCands: function (info) {
        var box = $('chordCands');
        if (!info.cands || !info.cands.length) { box.hidden = true; return; }
        box.hidden = false;
        box.innerHTML = '<span class="cand-lbl">인식한 코드' + (info.placed ? ' (' + LB.esc(info.placed) + ')' : '') + ':</span>' +
          info.cands.map(function (c) { return '<button class="kbtn cand" data-cand="' + c + '">' + LB.esc(c) + '</button>'; }).join('');
        $$('#chordCands [data-cand]').forEach(function (b) { b.onclick = function () { Sk.applyCandidate(b.dataset.cand); }; });
      }
    });
    // 피치 스텝 버튼 클릭은 bind 안에서 정의했음
  }

  function stepPitch(dir) {
    var s = song(); if (!s) return;
    var n = S.note && s.measures[S.note.m] && s.measures[S.note.m].notes[S.note.i];
    var curP = n && !n.rest ? n.p : (S.pitch + S.acc);
    /* 가까운 온음계 음 찾기 */
    var idx = 0, bd = 1e9;
    PITCHES.forEach(function (p, i) { var d = Math.abs(p - curP); if (d < bd) { bd = d; idx = i; } });
    var ni = LB.clamp(idx + dir, 0, PITCHES.length - 1);
    var np = PITCHES[ni];
    if (n && !n.rest) { pushUndo(); n.p = np; M.touch(s); commit(); }
    else { S.pitch = np; S.acc = 0; renderPitchStrip(); updateDockInfo(); }
  }

  function switchMode(mode) {
    var s = song();
    if (S.playing && mode !== 'play') stopPlay();
    if (mode === 'pencil' && s && s.bg) { hint('배경 악보에서는 코드·메모를 얹어요'); }
    S.mode = mode;
    $$('#dockTabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
    ['Note', 'Chord', 'Pencil', 'Play'].forEach(function (k) {
      $('pad' + k).hidden = k.toLowerCase() !== mode;
    });
    if (mode === 'pencil' && s && !s.bg) {
      Sk.enable(true); Sk.setTool('pen'); $('btnPen').classList.add('on'); $('btnEraser').classList.remove('on');
      setSketchMsg('동그라미=4분음표 · 동그라미+기둥=2분음표 · 기둥+깃발=8분음표 · 지그재그=쉼표 · 오선 위 A~G 글씨=코드');
    } else {
      Sk.enable(false); Sk.clearStrokes();
    }
    if (mode === 'chord') renderChordPad();
    LB.writeJSON(LB.LS.ui, { view: S.view, songId: S.songId, mode: S.mode });
  }

  function renderChordPad() {
    var s = song(); if (!s) return;
    var dia = T.diatonicChords(s.key);
    $('quickChords').innerHTML = dia.map(function (c, i) { return '<button class="kbtn qc" data-sym="' + c + '">' + c + '</button>'; }).join('') +
      '<button class="kbtn qc alt" data-sym="' + dia[0] + 'add9">' + dia[0] + 'add9</button>';
    $('rootRow').innerHTML = ROOTS.map(function (r) { return '<button class="kbtn root' + (S.chordRoot === r ? ' on' : '') + '" data-root="' + r + '">' + r + '</button>'; }).join('');
    $('qualRow').innerHTML = QUALS.map(function (q) { return '<button class="kbtn qual' + ((S.chordQual || '') === q[0] ? ' on' : '') + '" data-qual="' + q[0] + '">' + q[1] + '</button>'; }).join('');
    updateChordPreview();
  }

  /* ─────────── 시작 ─────────── */
  async function init() {
    await LB.Store.init();
    var st = LB.Store.state ? normalizeState(LB.Store.state) : null;
    if (!st || !st.songs || !st.songs.length) {
      st = normalizeState({ songs: M.samples(), tomb: {}, settings: { volume: 80, metronome: true }, updatedAt: Date.now() });
      LB.Store.state = st;
      LB.Store.saveNow();
    } else {
      LB.Store.state = st;
    }
    var ui = LB.readJSON(LB.LS.ui, {}) || {};
    S = {
      view: 'editor', songId: null, mode: ui.mode || 'note',
      cur: { m: 0, beat: 0 }, note: null, chord: null,
      dur: 1, dot: false, acc: 0, pitch: 64,
      chordRoot: 'C', chordQual: '',
      volume: Number(st.settings.volume != null ? st.settings.volume : 80),
      metronome: st.settings.metronome !== false,
      playing: false, playingM: null, undo: [],
      bgTool: 'chord', bgSel: null, bgPage: 0,
      song: function () {
        var stt = LB.Store.state;
        var s = stt.songs.filter(function (x) { return x.id === S.songId; })[0];
        if (!s) { s = stt.songs[0]; S.songId = s ? s.id : null; }
        return s;
      }
    };
    var want = ui.songId && st.songs.some(function (s) { return s.id === ui.songId; }) ? ui.songId : (st.songs[0] && st.songs[0].id);
    S.songId = want;
    bind();
    LB.Audio.onTick(onTick);
    LB.Audio.onEnd(onEnd);
    LB.Audio.setVolume(S.volume / 100);
    LB.Sync.setDot(LB.Sync.isConnected() ? 'on' : '');
    renderLib();
    setView(ui.view === 'library' || ui.view === 'pdf' ? ui.view : 'editor');
    renderEditor();
    switchMode(S.mode);
    if (document.fonts && document.fonts.load) {
      try { await document.fonts.load('32px LeadBookMusic'); } catch (e) {}
    }
    renderScore();
    if (LB.Sync.isConnected()) { LB.Sync.syncNow().then(function (r) { LB.Sync.setDot('ok', r.at); }).catch(function () { LB.Sync.setDot('off'); }); }
  }

  LB.UI = {
    init: init, onSynced: function () { if (S && S.view === 'editor') renderEditor(); renderLibIfVisible(); },
    state: function () { return S; }, song: song, renderEditor: renderEditor, renderScore: renderScore, setView: setView, openSong: openSong,
    doPrint: doPrint, exportPng: exportPng, startPlay: startPlay, stopPlay: stopPlay
  };
})(window);
