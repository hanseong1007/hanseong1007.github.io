/* ============================================================
   ✂️ AI 영상편집기 — ui.js
   화면 그리기 · 버튼 동작 · 미리보기(컷 건너뛰기 + 한 줄 자막) · 파일 고르기
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AVC;
  var $ = A.$, $$ = A.$$, esc = A.esc;

  var UI = {
    tab: 'video',
    playing: false,
    raf: 0,
    lastFrame: 0,
    cutPlayhead: null,
    exporting: false,
    exportAbort: null,
    transcribing: false,
    abortTrans: null,
    modalActs: null,
    repeatSel: {},       /* cue.id → false 면 체크 해제 */
    booted: false
  };

  function state() { return A.Store.state; }
  function proj() { return A.current(); }
  function S() { return state().settings; }

  /* ---------- 토스트 ---------- */
  var toastTimer = null;
  function toast(msg, ms) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2300);
  }

  /* ---------- 저장 (+ 조용한 자동 동기화 예약) ---------- */
  function save() {
    A.Store.save();
    try { A.Sync.schedule(); } catch (e) {}
  }
  function touchSave(p) {
    if (p) A.touch(p);
    save();
  }
  function saveUi() {
    A.writeJSON(A.LS.ui, { tab: UI.tab });
  }

  /* ---------- 모달 ---------- */
  function openModal(html, acts) {
    var root = $('#modalRoot');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    var back = root.firstChild;
    back.addEventListener('click', function (e) { if (e.target === back) { UI.modalActs = null; closeModal(); } });
    UI.modalActs = acts || null;
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    $('#modalRoot').innerHTML = '';
    UI.modalActs = null;
    document.body.style.overflow = '';
  }
  function promptModal(opts) {
    return new Promise(function (resolve) {
      openModal(
        '<h3>' + esc(opts.title || '') + '</h3>' +
        (opts.desc ? '<p>' + esc(opts.desc) + '</p>' : '') +
        '<label class="mlabel" for="mPromptInput">' + esc(opts.label || '') + '</label>' +
        '<input type="text" id="mPromptInput" autocomplete="off" value="' + esc(opts.value || '') + '" maxlength="' + (opts.max || 60) + '" placeholder="' + esc(opts.placeholder || '') + '">' +
        '<div class="modal-actions"><button type="button" class="btn" data-mact="cancel">취소</button>' +
        '<button type="button" class="btn primary" data-mact="ok">' + esc(opts.ok || '확인') + '</button></div>',
        {
          ok: function () {
            var v = $('#mPromptInput').value.trim();
            if (!v) { $('#mPromptInput').focus(); return; }
            closeModal(); resolve(v);
          },
          cancel: function () { closeModal(); resolve(null); }
        });
      setTimeout(function () {
        var i = $('#mPromptInput');
        if (i) { i.focus(); i.select(); }
      }, 50);
    });
  }
  function choiceModal(opts) {
    return new Promise(function (resolve) {
      var btns = opts.options.map(function (o) {
        return '<button type="button" class="btn' + (o.kind === 'primary' ? ' primary' : '') + '" data-mact="opt" data-key="' + esc(o.key) + '">' + esc(o.label) + '</button>';
      }).join('');
      var acts = { opt: function (el) { var k = el.getAttribute('data-key'); closeModal(); resolve(k); } };
      acts.cancel = function () { closeModal(); resolve(null); };
      openModal(
        '<h3>' + esc(opts.title || '') + '</h3>' +
        (opts.desc ? '<p>' + esc(opts.desc) + '</p>' : '') +
        '<div class="modal-actions" style="flex-wrap:wrap">' + btns + '</div>' +
        '<div class="modal-actions"><button type="button" class="btn" data-mact="cancel">취소</button></div>', acts);
    });
  }
  function confirmModal(title, desc, okLabel) {
    return choiceModal({
      title: title, desc: desc, options: [
        { key: 'ok', label: okLabel || '확인', kind: 'primary' },
        { key: 'no', label: '취소' }
      ]
    }).then(function (k) { return k === 'ok'; });
  }

  /* ---------- 헤더 ---------- */
  function renderHeader() {
    var p = proj();
    var el = $('#projNameBtn');
    if (el) el.textContent = p ? p.name : '프로젝트 없음';
    document.title = (p ? p.name + ' — ' : '') + 'AI 영상편집기';
  }

  /* ---------- 탭 ---------- */
  function switchTab(tab) {
    UI.tab = tab;
    saveUi();
    renderTab();
    var main = $('#main'); if (main) main.scrollTop = 0;
    var w = global.scrollY; if (w > 0) global.scrollTo(0, 0);
  }
  function renderTab() {
    $$('.tab-panel').forEach(function (el) { el.hidden = el.dataset.tab !== UI.tab; });
    $$('#tabbar button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === UI.tab); });
    if (UI.tab === 'video') renderVideoTab();
    else if (UI.tab === 'cut') renderCutTab();
    else if (UI.tab === 'sub') renderSubTab();
    else if (UI.tab === 'prev') renderPreviewTab();
    else if (UI.tab === 'set') renderSettingsTab();
  }

  /* ============================================================
     1. 영상 탭
     ============================================================ */
  function fmtMB(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB'; }
  function fileMetaText(p) {
    var f = p.file;
    return A.fmtClock(f.duration) + ' · ' + (f.width ? f.width + '×' + f.height + ' · ' : '') + '자막 ' + p.cues.length + '줄 · 컷 ' + A.cutRanges(p).length + '곳';
  }
  function renderVideoTab() {
    var st = state(), p = proj(), M = A.Media.M;
    var title = $('#importTitle'), desc = $('.import-desc'), label = $('#fileLabel'), fi = $('#fileInfo');
    if (M.file) {
      title.textContent = '영상 준비 완료';
      label.textContent = '🔄 다른 영상 선택';
      fi.hidden = false;
      var dec = M.rms ? '<span class="tag">🔊 소리 분석 완료</span>' : '<span class="tag">🔇 소리 분석 안 됨</span>';
      fi.innerHTML = '<span class="fi-name">🎞️ ' + esc(M.name) + '</span>' +
        '<div class="fi-tags"><span class="tag">' + A.fmtClock(M.duration) + '</span>' +
        (M.width ? '<span class="tag">' + M.width + '×' + M.height + '</span>' : '') +
        '<span class="tag">' + fmtMB(M.size) + '</span>' + dec + '</div>' +
        (M.decodeError ? '<div style="margin-top:6px;color:#ff9c9c">' + esc(M.decodeError) + '</div>' : '');
    } else {
      title.textContent = '영상을 불러와 주세요';
      label.textContent = '📹 영상 선택';
      fi.hidden = true; fi.innerHTML = '';
    }
    $('#projCount').textContent = st.projects.length ? '(' + st.projects.length + ')' : '';
    var list = $('#projectList');
    var arr = st.projects.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    if (!arr.length) {
      list.innerHTML = '<div class="proj-empty">아직 프로젝트가 없어요. 위에서 영상을 고르면 바로 첫 프로젝트가 만들어져요.</div>';
      return;
    }
    list.innerHTML = arr.map(function (x) {
      return '<div class="proj-item' + (x.id === st.activeId ? ' on' : '') + '" data-id="' + esc(x.id) + '">' +
        '<button type="button" class="proj-open" data-act="openProject" data-id="' + esc(x.id) + '">' +
        '<b>' + esc(x.name) + '</b><small>' + esc(x.file.name ? '🎞️ ' + x.file.name + ' · ' : '') + esc(fileMetaText(x)) + '</small></button>' +
        '<button type="button" class="proj-act" data-act="renProject" data-id="' + esc(x.id) + '" aria-label="이름 바꾸기" title="이름 바꾸기">✏️</button>' +
        '<button type="button" class="proj-act" data-act="delProject" data-id="' + esc(x.id) + '" aria-label="삭제" title="삭제">🗑</button>' +
        '</div>';
    }).join('');
  }

  /* ============================================================
     2. 컷 탭
     ============================================================ */
  function kindLabel(k) {
    return k === 'quiet' ? '무음' : k === 'repeat' ? '반복 정리' : k === 'manual' ? '직접 컷' : '말소리';
  }
  function cutSummary(p) {
    var cutSegs = p.seg.filter(function (g) { return g.cut; });
    var cutDur = cutSegs.reduce(function (a, g) { return a + (g.e - g.s); }, 0);
    var dur = p.file.duration || 0;
    var kept = Math.max(0, dur - cutDur);
    return { n: cutSegs.length, cutDur: cutDur, kept: kept, dur: dur };
  }
  function renderCutTab() {
    var p = proj(), M = A.Media.M;
    var has = !!(p && M.file);
    $('#cutEmpty').hidden = has;
    $('#cutBody').hidden = !has;
    if (!has) return;

    var a = p.analysis;
    var rThr = $('#rngThr'), rMin = $('#rngMin'), rPad = $('#rngPad');
    if (document.activeElement !== rThr) rThr.value = a.threshold;
    if (document.activeElement !== rMin) rMin.value = a.minSil;
    if (document.activeElement !== rPad) rPad.value = a.pad;
    $('#outThrTxt').textContent = Math.round(a.threshold) + ' dB';
    $('#outMinTxt').textContent = Number(a.minSil).toFixed(2).replace(/0$/, '') + '초';
    $('#outPadTxt').textContent = Number(a.pad).toFixed(2).replace(/0$/, '') + '초';

    var cs = cutSummary(p);
    var stats = $('#cutStats');
    if (!p.analyzed || !p.seg.length) {
      stats.innerHTML = M.rms
        ? '아직 분석하지 않았어요 — <b>[🔍 무음 다시 분석]</b>을 눌러 주세요.'
        : '<span class="warn-txt">⚠ 소리를 분석하지 못해 무음을 자동으로 찾을 수 없어요. ' + esc(M.decodeError || '') + '</span>';
    } else {
      stats.innerHTML = '무음 구간 <b>' + cs.n + '곳</b>을 잘라낼 수 있어요 · 줄어드는 시간 <b>' + cs.cutDur.toFixed(1) + '초</b> ' +
        '<span class="save">' + A.fmtClock(cs.dur) + ' → ' + A.fmtClock(cs.kept) + '</span>' +
        (cs.cutDur <= 0 ? ' · <span class="warn-txt">자르는 구간이 없어요</span>' : '');
    }
    $('#segCount').textContent = p.seg.length ? '(' + p.seg.length + '구간)' : '';
    var list = $('#segList');
    if (!p.seg.length) {
      list.innerHTML = '<div class="proj-empty">구간이 없어요. 무음을 분석하면 여기에 카드가 생겨요.</div>';
    } else {
      list.innerHTML = p.seg.map(function (g, i) {
        return '<button type="button" class="seg-card ' + (g.cut ? 'cut' : 'keep') + '" data-act="toggleSeg" data-id="' + esc(g.id) + '" aria-pressed="' + (g.cut ? 'true' : 'false') + '">' +
          '<span class="seg-num">' + (i + 1) + '</span>' +
          '<span class="seg-main"><b>' + A.fmtTime(g.s) + ' ~ ' + A.fmtTime(g.e) + '</b>' +
          '<small>' + (g.e - g.s).toFixed(1) + '초 · ' + kindLabel(g.kind) + '</small></span>' +
          '<span class="seg-tag">' + (g.cut ? '✂️ 자르기' : '유지') + '</span>' +
          '<span class="seg-switch" aria-hidden="true"></span>' +
          '</button>';
      }).join('');
    }
    drawCutTimeline();
  }
  function drawCutTimeline() {
    var p = proj(), M = A.Media.M;
    if (!p || !M.file) return;
    A.Media.drawTimeline($('#waveCut'), {
      duration: p.file.duration, peaks: M.peaks, seg: p.seg, cues: p.cues, playhead: UI.cutPlayhead,
      cutAt: function (t) { var g = A.segAt(p, t); return !!(g && g.cut); },
      emptyText: M.rms ? '파형 없음' : '소리 분석 안 됨'
    });
  }

  /* 무음 분석 다시 (슬라이더 바뀔 때도) */
  var analyzeTimer = null;
  function runAnalysis(silent) {
    var p = proj(), M = A.Media.M;
    if (!p || !M.file) return;
    if (!M.rms) { if (!silent) toast('이 영상은 소리를 분석하지 못했어요'); return; }
    var segs = A.Media.detectSegs(p.analysis, p.file.duration);
    if (!segs) return;
    p.seg = segs;
    p.analyzed = true;
    UI.cutPlayhead = null;
    touchSave(p);
    renderCutTab();
    if (!silent) {
      var cs = cutSummary(p);
      toast('🔍 무음 ' + cs.n + '곳 발견 — ' + cs.cutDur.toFixed(1) + '초를 줄일 수 있어요');
    }
  }
  function scheduleAnalysis() {
    clearTimeout(analyzeTimer);
    analyzeTimer = setTimeout(function () { runAnalysis(true); }, 90);
  }

  /* ============================================================
     3. 자막 탭
     ============================================================ */
  function currentStyle() { var p = proj(); return p ? p.style : S().style; }
  function allPresets() {
    return A.BUILTIN_PRESETS.concat(S().presets || []);
  }
  function presetById(id) {
    var arr = allPresets();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }

  function renderSubTab() {
    var p = proj(), M = A.Media.M, st = state();
    var has = !!(p && M.file);
    $('#subEmpty').hidden = has;
    $('#subBody').hidden = !has;
    if (!has) return;

    /* 키 배지 */
    var hasKey = !!(st.settings.groqKey || '').trim();
    var kb = $('#keyBadge');
    kb.textContent = hasKey ? '키 저장됨 🔑' : '키 없음';
    kb.className = 'badge ' + (hasKey ? 'ok' : 'off');
    var btn = $('#btnTranscribe');
    btn.disabled = !!UI.transcribing;
    btn.textContent = UI.transcribing ? '⏳ 받아쓰는 중…' : '🎙️ Groq Whisper로 받아쓰기';

    renderRepeats();
    renderCueList();
    renderStyleBox();
  }

  function renderRepeats() {
    var p = proj();
    var card = $('#repeatCard');
    var reps = A.Text.findRepeats(p.cues);
    var applied = p.cues.filter(function (c) { return c.repCut; }).length;
    if (!reps.length && !applied) { card.hidden = true; return; }
    card.hidden = false;
    $('#repeatCount').textContent = reps.length ? (reps.length + '곳 발견') : ('적용됨 ' + applied + '곳');
    var html = reps.map(function (r) {
      var on = UI.repeatSel[r.a.id] !== false;
      return '<label class="repeat-item' + (on ? ' checked' : '') + '">' +
        '<input type="checkbox" data-act="toggleRepeat" data-id="' + esc(r.a.id) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="rp-body"><span class="rp-a">앞: ' + esc(r.a.text) + '</span> <small>(' + A.fmtTime(r.a.s) + ')</small><br>' +
        '<span class="rp-b">뒤: ' + esc(r.b.text) + '</span> <small>(' + A.fmtTime(r.b.s) + ')</small>' +
        '<span class="rp-meta">비슷한 정도 <span class="rp-score">' + Math.round(r.score * 100) + '%</span> · 앞부분을 자르고 뒷부분만 남깁니다</span></span>' +
        '</label>';
    }).join('');
    if (!reps.length) html = '<div class="proj-empty">반복 문장 정리를 적용했어요. 컷 탭에서 되돌릴 수도 있어요.</div>';
    $('#repeatList').innerHTML = html;
    var undo = $('#btnUndoRepeats');
    undo.hidden = !applied;
    if (applied) undo.textContent = '↩ 되돌리기 (' + applied + '곳)';
  }

  function renderCueList() {
    var p = proj();
    $('#cueCount').textContent = p.cues.length ? '(' + p.cues.length + '줄)' : '';
    var list = $('#cueList');
    if (!p.cues.length) {
      list.innerHTML = '<div class="cue-empty">아직 자막이 없어요.<br>위에서 🎙️ 받아쓰기하거나 📋 대본·SRT를 붙여넣어 보세요.</div>';
      return;
    }
    list.innerHTML = p.cues.map(function (c, i) {
      return '<div class="cue-card' + (c.repCut ? ' cut' : '') + '" data-cid="' + esc(c.id) + '">' +
        '<div class="cue-top">' +
        '<span class="cue-n">' + (i + 1) + '</span>' +
        '<button type="button" class="cue-time" data-act="editCue" data-id="' + esc(c.id) + '" title="시간·문장 고치기">' + A.fmtTime(c.s) + ' → ' + A.fmtTime(c.e) + '</button>' +
        (c.repCut ? '<span class="cue-badge rep">✂️ 앞부분 잘림</span>' : '') +
        '<span class="cue-acts">' +
        '<button type="button" data-act="editCue" data-id="' + esc(c.id) + '" aria-label="고치기" title="고치기">✏️</button>' +
        '<button type="button" data-act="delCue" data-id="' + esc(c.id) + '" aria-label="지우기" title="지우기">🗑</button>' +
        '</span></div>' +
        '<input type="text" class="cue-input" data-cid="' + esc(c.id) + '" value="' + esc(c.text) + '" maxlength="120" aria-label="자막 ' + (i + 1) + '">' +
        '</div>';
    }).join('');
  }

  var sampleWidth = 300;
  function styleToSample(style, el) {
    style = A.normalizeStyle(style);
    var fs = (style.size / 100) * sampleWidth;
    el.style.fontSize = fs.toFixed(1) + 'px';
    el.style.color = style.color;
    el.style.fontWeight = String(style.weight);
    if (style.box) {
      el.style.background = A.Export.hexToRgba('#000000', style.boxOpacity);
      el.style.padding = (fs * 0.2).toFixed(1) + 'px ' + (fs * 0.42).toFixed(1) + 'px';
      el.style.borderRadius = Math.max(4, fs * 0.18).toFixed(1) + 'px';
      el.style.textShadow = 'none';
    } else {
      el.style.background = 'transparent';
      el.style.padding = '0';
      el.style.textShadow = '0 0 0.2em #000, 0 0.06em 0.18em rgba(0,0,0,.95)';
    }
  }

  function renderStyleBox() {
    var p = proj();
    if (!p) return;
    var style = A.normalizeStyle(p.style);
    var sample = $('#styleSample');
    if (sample) styleToSample(style, sample);

    /* 프리셋 칩 */
    var chips = allPresets().map(function (pr) {
      var custom = pr.id.indexOf('pr') === 0;
      var on = p.preset === pr.id;
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="applyPreset" data-id="' + esc(pr.id) + '">' + esc(pr.name) +
        (custom ? '<span class="x" data-act="delPreset" data-id="' + esc(pr.id) + '" title="프리셋 지우기">✕</span>' : '') + '</button>';
    }).join('');
    if (p.preset === 'custom' || !presetById(p.preset)) chips += '<span class="chip on">내 스타일</span>';
    $('#presetChips').innerHTML = chips;

    var rSize = $('#rngSize'), rOp = $('#rngOpacity'), chk = $('#chkBox');
    if (document.activeElement !== rSize) rSize.value = style.size;
    $('#outSizeTxt').textContent = Number(style.size).toFixed(1) + '%';
    $$('#posCtrl button').forEach(function (b) { b.classList.toggle('on', b.dataset.pos === style.pos); });
    chk.checked = style.box;
    rOp.disabled = !style.box;
    if (document.activeElement !== rOp) rOp.value = style.boxOpacity;
    $('#outOpacityTxt').textContent = Math.round(style.boxOpacity * 100) + '%';
    $('#colorRow').innerHTML = A.COLORS.map(function (c) {
      var dark = c.id === '#101418';
      return '<button type="button" class="color-dot' + (c.id === style.color ? ' on' : '') + '" data-act="setColor" data-color="' + c.id + '" ' +
        'style="background:' + (dark ? '#101418' : '#0e131c') + ';color:' + c.id + '" title="' + c.name + '">' + (c.id === style.color ? '✓' : '') + '</button>';
    }).join('');
  }

  function updateProjectStyle(patch) {
    var p = proj();
    if (!p) return;
    var st = A.normalizeStyle(Object.assign({}, p.style, patch));
    p.style = st;
    p.preset = 'custom';
    touchSave(p);
    renderStyleBox();
    if (UI.tab === 'prev') updatePreviewFrame();
  }

  /* ============================================================
     4. 미리보기
     ============================================================ */
  function attachPreviewSrc() {
    var v = $('#prevVideo'), M = A.Media.M;
    if (!v || !M.url) return;
    if (v.dataset.src !== M.url) {
      v.dataset.src = M.url;
      v.src = M.url;
      v.load();
    }
    var stage = $('#stage');
    if (M.width && M.height) stage.style.aspectRatio = M.width + ' / ' + M.height;
    v.muted = !!UI.muted;
    $('#btnMute').textContent = UI.muted ? '🔇' : '🔊';
  }

  function renderPreviewTab() {
    var p = proj(), M = A.Media.M;
    var has = !!(p && M.file);
    $('#prevEmpty').hidden = has;
    $('#prevBody').hidden = !has;
    if (!has) return;
    attachPreviewSrc();
    $('#tDur').textContent = A.fmtTime(p.file.duration);
    $('#tEdit').textContent = '편집 후 ' + A.fmtTime(A.keptDuration(p));
    $('#selQuality').value = S().quality;
    var mimes = A.Export.supportedMimes();
    var best = A.Export.pickMime();
    var kindTxt = best.indexOf('mp4') === 0 ? 'MP4' : 'WebM';
    $('#exportHint').innerHTML = '편집 후 길이 <b>' + A.fmtDurWords(A.keptDuration(p)) + '</b> · 내보내는 동안 <b>실시간(1배속)</b>으로 녹화돼요. 이 브라우저는 <b>' + kindTxt + '</b>로 저장해요' +
      (mimes.length ? '' : ' (영상 녹화를 지원하지 않아요 — .srt만 받을 수 있어요)') + '.';
    if (!UI.exporting) { $('#exportProg').hidden = true; }
    updatePreviewFrame();
  }

  function drawPrevTimeline() {
    var p = proj(), M = A.Media.M, v = $('#prevVideo');
    if (!p || !M.file) return;
    A.Media.drawTimeline($('#wavePrev'), {
      duration: p.file.duration, peaks: M.peaks, seg: p.seg, cues: p.cues, playhead: v ? (v.currentTime || 0) : 0,
      cutAt: function (t) { var g = A.segAt(p, t); return !!(g && g.cut); },
      emptyText: '소리 분석 안 됨'
    });
  }

  function updatePreviewFrame() {
    var p = proj(), M = A.Media.M, v = $('#prevVideo');
    if (!p || !M.file || !v) return;
    var t = v.currentTime || 0;
    var stage = $('#stage');
    var w = stage ? (stage.clientWidth || 320) : 320;
    var cue = A.cueAt(p, t);
    var text = cue && !cue.repCut ? cue.text : '';
    A.Export.paintOverlay($('#subOverlay'), text, p.style, w);
    $('#tCur').textContent = A.fmtTime(t);
    $('#tDur').textContent = A.fmtTime(p.file.duration);
    $('#tEdit').textContent = '편집 후 ' + A.fmtTime(A.keptDuration(p));
    drawPrevTimeline();
  }

  var skipTimer = null;
  function flashSkip() {
    var el = $('#stageSkip');
    if (!el) return;
    el.hidden = false;
    clearTimeout(skipTimer);
    skipTimer = setTimeout(function () { el.hidden = true; }, 650);
  }

  function startLoop() {
    cancelAnimationFrame(UI.raf);
    var loop = function () {
      var v = $('#prevVideo'), p = proj();
      if (!p || !UI.playing) return;
      var t = v.currentTime;
      var g = A.segAt(p, t);
      if (g && g.cut) {
        if (g.e >= p.file.duration - 0.06) {
          v.pause();
          try { v.currentTime = Math.max(0, g.s - 0.02); } catch (e) {}
          flashSkip();
          return;
        }
        v.currentTime = g.e + 0.004;
        flashSkip();
      }
      var now = performance.now ? performance.now() : Date.now();
      if (now - UI.lastFrame > 80) { UI.lastFrame = now; updatePreviewFrame(); }
      UI.raf = requestAnimationFrame(loop);
    };
    UI.raf = requestAnimationFrame(loop);
  }
  function onPlay() {
    UI.playing = true;
    var st = $('#stage'); if (st) st.classList.add('playing');
    $('#btnPlay').textContent = '❚❚';
    startLoop();
  }
  function onPause() {
    UI.playing = false;
    cancelAnimationFrame(UI.raf);
    var st = $('#stage'); if (st) st.classList.remove('playing');
    $('#btnPlay').textContent = '▶';
    updatePreviewFrame();
  }
  function togglePlay() {
    var v = $('#prevVideo'), p = proj();
    if (!p || !A.Media.M.url) { toast('먼저 영상을 불러와 주세요'); return; }
    if (v.paused) {
      /* 잘라낸 구간 안에서 재생을 누르면 건너뛴다 */
      var g = A.segAt(p, v.currentTime);
      if (g && g.cut) v.currentTime = Math.min(p.file.duration - 0.05, g.e + 0.004);
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function () { toast('재생할 수 없어요'); });
    } else v.pause();
  }
  function seekPreview(t) {
    var v = $('#prevVideo'), p = proj(), M = A.Media.M;
    if (!p || !M.file || !v) return;
    t = A.clamp(t, 0, Math.max(0, p.file.duration - 0.05));
    var g = A.segAt(p, t);
    if (g && g.cut) t = Math.min(Math.max(0, p.file.duration - 0.05), g.e + 0.004);
    try { v.currentTime = t; } catch (e) {}
    updatePreviewFrame();
  }

  /* ============================================================
     5. 설정 탭
     ============================================================ */
  function renderSettingsTab() {
    var st = state(), s = st.settings;
    var gk = $('#groqKey');
    if (gk && document.activeElement !== gk) gk.value = s.groqKey || '';
    var hasKey = !!(s.groqKey || '').trim();
    var kb = $('#keyBadge2');
    kb.textContent = hasKey ? '키 저장됨 🔑' : '키 없음';
    kb.className = 'badge ' + (hasKey ? 'ok' : 'off');
    if (document.activeElement !== $('#selModel')) $('#selModel').value = s.model;
    var rc = $('#rngChars');
    if (document.activeElement !== rc) rc.value = s.maxChars;
    $('#outCharsTxt').textContent = s.maxChars + '자';

    var sel = $('#selDefaultPreset');
    var opts = A.BUILTIN_PRESETS.concat(s.presets || []).map(function (pr) {
      return '<option value="' + esc(pr.id) + '">' + esc(pr.name) + '</option>';
    }).join('');
    sel.innerHTML = opts;

    var inf = A.Sync.info();
    var urlEl = $('#syUrl');
    if (urlEl && document.activeElement !== urlEl) urlEl.value = inf.url || A.Sync.defaultUrl() || '';
    var on = A.Sync.isOn();
    var sb = $('#syncBadge');
    sb.textContent = on ? '연결됨' : '연결 전';
    sb.className = 'badge ' + (on ? 'ok' : '');
    var ss = $('#syncState');
    if (on) {
      ss.className = 'key-state ok';
      ss.textContent = '연결됨 · 마지막 동기화 ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 없음') + ' · rev ' + (inf.rev || 0);
    } else if (!ss.dataset.msg) {
      ss.className = 'key-state';
      ss.textContent = '아직 연결하지 않았어요. 주소는 미리 채워져 있으니 암호(6자 이상)만 정해 [☁️ 연결하기]를 누르세요.';
    }
    $('#chkAutoSync').checked = inf.auto !== false;
  }
  function setSyncState(msg, cls) {
    var ss = $('#syncState');
    if (!ss) return;
    ss.dataset.msg = '1';
    ss.className = 'key-state ' + (cls || '');
    ss.textContent = msg;
  }

  /* ============================================================
     파일 고르기 · 영상 연결
     ============================================================ */
  function baseName(name) { return String(name || '').replace(/\.[^.]+$/, ''); }
  function newProject(name, withMedia) {
    var st = state();
    var np = A.emptyProject(name);
    np.style = JSON.parse(JSON.stringify(S().style));
    np.preset = S().preset || 'netflix';
    np.analysis = JSON.parse(JSON.stringify(S().analyze));
    st.projects.unshift(np);
    st.activeId = np.id;
    if (withMedia) {
      np.file = { name: A.Media.M.name, duration: Math.round(A.Media.M.duration * 1000) / 1000, width: A.Media.M.width, height: A.Media.M.height, size: A.Media.M.size };
    }
    A.touch(np);
    return np;
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^video\//.test(file.type || '') && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name || '')) {
      toast('영상 파일(MP4 · MOV · WebM)을 골라 주세요'); return;
    }
    var st = state(), p = proj(), label = $('#fileLabel');
    var prevLabel = label ? label.textContent : '';
    var onProg = function (msg) { if (label) label.textContent = '⏳ ' + msg; };

    var target = p;
    var sameFile = p && (!p.file.name || p.file.name === file.name);
    if (p && p.file.name && p.file.name !== file.name && (p.cues.length || p.seg.length)) {
      var ch = await choiceModal({
        title: '다른 영상이에요',
        desc: '지금 프로젝트 「' + p.name + '」에 이 영상을 바꿔 넣을까요? 자막·컷은 그대로 남아요.',
        options: [
          { key: 'new', label: '새 프로젝트로', kind: 'primary' },
          { key: 'replace', label: '이 프로젝트에 넣기' }
        ]
      });
      if (!ch) { if (label) label.textContent = prevLabel; return; }
      target = ch === 'new' ? null : p;
    }

    var info;
    try {
      onProg('영상 정보를 읽는 중…');
      info = await A.Media.load(file, onProg);
    } catch (e) {
      if (label) label.textContent = prevLabel;
      toast(e.message || '영상을 불러오지 못했어요');
      return;
    }
    if (label) label.textContent = prevLabel;

    var isNew = !target;
    if (isNew) target = newProject(baseName(file.name) || '내 영상', false);
    var oldName = target.file.name;
    target.file = { name: info.name, duration: Math.round(info.duration * 1000) / 1000, width: info.width || 0, height: info.height || 0, size: info.size || 0 };
    if (isNew) target.name = (baseName(info.name) || '내 영상').slice(0, 40);
    else if (oldName && target.name === baseName(oldName)) target.name = (baseName(info.name) || target.name).slice(0, 40);

    /* 구간이 없거나 새 프로젝트면 자동으로 무음 분석 */
    if (isNew || !target.seg.length || !target.analyzed) {
      target.analysis = isNew ? JSON.parse(JSON.stringify(S().analyze)) : target.analysis;
      var segs = A.Media.detectSegs(target.analysis, target.file.duration);
      target.seg = segs || [{ id: A.segId(), s: 0, e: target.file.duration, cut: false, kind: 'voice' }];
      target.analyzed = !!segs;
    }
    /* 길이가 바뀌었으면 자막·구간을 새 길이에 맞춰 정리 */
    var norm = A.normalizeProject(target, S());
    Object.assign(target, norm);
    A.touch(target);
    save();

    UI.cutPlayhead = null;
    attachPreviewSrc();
    renderHeader();

    if (!info.decoded || info.decodeError) toast('⚠ ' + (info.decodeError || '소리를 분석하지 못했어요'), 3600);
    else {
      var cs = cutSummary(target);
      if (isNew) toast('🔍 무음 ' + cs.n + '곳 발견 — ' + cs.cutDur.toFixed(1) + '초를 줄일 수 있어요');
      else toast('🎞️ 영상을 다시 연결했어요');
    }
    switchTab('cut');
  }

  /* ============================================================
     받아쓰기 (Groq Whisper)
     ============================================================ */
  function setTransStatus(html, cls, pct) {
    var el = $('#transStatus');
    if (!el) return;
    el.hidden = false;
    el.className = 'trans-status' + (cls ? ' ' + cls : '');
    el.innerHTML = html + (pct != null ? '<div class="bar"><i style="width:' + Math.round(pct) + '%"></i></div>' : '');
  }

  async function runTranscribe() {
    if (UI.transcribing) return;
    var p = proj(), M = A.Media.M, s = S();
    if (!p || !M.file) { toast('먼저 영상을 불러와 주세요'); return; }
    if (!(s.groqKey || '').trim()) {
      switchTab('set');
      toast('Groq API 키를 먼저 넣어 주세요 (무료 발급)');
      setTimeout(function () { var g = $('#groqKey'); if (g) g.focus(); }, 120);
      return;
    }
    if (!M.audio) { toast(M.decodeError || '이 영상은 소리를 분석하지 못해 받아쓰기를 할 수 없어요'); return; }
    if (p.cues.length) {
      var ok = await confirmModal('받아쓰기할까요?', '지금 자막 ' + p.cues.length + '줄이 받아쓰기 결과로 바뀌어요.', '받아쓰기 시작');
      if (!ok) return;
    }
    UI.transcribing = true;
    UI.abortTrans = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    renderSubTab();
    setTransStatus('🎧 소리를 준비하는 중… <button type="button" class="btn tiny" data-act="cancelTranscribe">■ 멈추기</button>', '', 2);
    try {
      var pcm = await A.Media.toWav16k(M.audio);
      var lines = await A.Transcribe.transcribe(pcm, p.file.duration, s.groqKey, s.model, function (pr) {
        var base = ((pr.part - 1) / pr.total) * 100;
        setTransStatus('🎙️ ' + esc(pr.text) + ' (' + pr.part + '/' + pr.total + '구간) <button type="button" class="btn tiny" data-act="cancelTranscribe">■ 멈추기</button>', '', base + (pr.text.indexOf('완료') >= 0 ? 100 / pr.total : 30 / pr.total));
      }, UI.abortTrans ? UI.abortTrans.signal : undefined);
      var built = A.Text.buildCues(lines, { maxChars: s.maxChars, duration: p.file.duration });
      if (!built.length) { setTransStatus('⚠ 알아듣기 어려운 소리였어요. 대본·SRT를 붙여넣어 보세요.', 'err'); return; }
      p.cues = built.map(function (c) { return { id: A.cueId(), s: Math.round(c.s * 1000) / 1000, e: Math.round(c.e * 1000) / 1000, text: c.text, repCut: false }; });
      p.transcriptFrom = 'groq';
      A.touch(p);
      save();
      UI.repeatSel = {};
      setTransStatus('✅ 받아쓰기 완료 — 한 줄 자막 <b>' + p.cues.length + '줄</b>을 만들었어요. 아래에서 오타·고유명사를 고치세요.', '', 100);
      renderSubTab();
      toast('🎙️ 받아쓰기 완료 — 자막 ' + p.cues.length + '줄');
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      setTransStatus('⚠ ' + esc(msg), 'err');
      if (/멈췄/.test(msg)) toast('받아쓰기를 멈췄어요');
      else toast(msg);
    } finally {
      UI.transcribing = false;
      UI.abortTrans = null;
      if (UI.tab === 'sub') renderSubTab();
    }
  }

  /* ============================================================
     대본·SRT 붙여넣기
     ============================================================ */
  var SAMPLE_PASTE = '00:00:01,500 --> 00:00:04,000\n안녕하세요 오늘은 영상 편집 앱을 테스트합니다\n\n00:00:06,900 --> 00:00:08,700\n오늘은 오늘\n\n00:00:09,200 --> 00:00:13,600\n오늘은 날씨가 아주 좋네요 자막이 잘 나오면 좋겠어요\n\n00:00:15,400 --> 00:00:18,200\n다음 문장도 테스트해 봅니다';

  async function runParsePaste() {
    var p = proj(), M = A.Media.M;
    if (!p || !M.file) { toast('먼저 영상을 불러와 주세요'); return; }
    var box = $('#pasteBox');
    var txt = (box.value || '').trim();
    if (!txt) { toast('붙여넣을 대본·SRT 내용이 없어요'); box.focus(); return; }
    var parsed = A.Text.parseScript(txt);
    if (!parsed.lines.length) { toast('읽을 수 있는 문장이 없어요'); return; }
    if (p.cues.length) {
      var ok = await confirmModal('자막을 바꿀까요?', '지금 자막 ' + p.cues.length + '줄이 붙여넣은 내용으로 바뀌어요.', '바꾸기');
      if (!ok) return;
    }
    var built = A.Text.buildCues(parsed.lines, { maxChars: S().maxChars, duration: p.file.duration });
    if (!built.length) { toast('자막으로 만들 내용이 없어요'); return; }
    p.cues = built.map(function (c) { return { id: A.cueId(), s: Math.round(c.s * 1000) / 1000, e: Math.round(c.e * 1000) / 1000, text: c.text, repCut: false }; });
    p.transcriptFrom = parsed.timed ? 'srt' : 'script';
    A.touch(p);
    save();
    UI.repeatSel = {};
    box.value = '';
    renderSubTab();
    toast('✨ 한 줄 자막 ' + built.length + '줄로 만들었어요' + (parsed.timed ? '' : ' · 시간은 영상 길이에 맞춰 배치'));
  }

  /* ============================================================
     반복 문장 정리
     ============================================================ */
  function applyRepeats() {
    var p = proj();
    if (!p) return;
    var reps = A.Text.findRepeats(p.cues);
    var chosen = reps.filter(function (r) { return UI.repeatSel[r.a.id] !== false; });
    if (!chosen.length) { toast('자를 곳을 하나 이상 체크해 주세요'); return; }
    var n = 0;
    chosen.forEach(function (r) {
      var a = r.a;
      n += A.addCutRange(p, a.s, a.e, 'repeat');
      a.repCut = true;
    });
    A.touch(p);
    save();
    renderSubTab();
    renderHeader();
    toast('✂️ 앞부분 ' + chosen.length + '곳을 잘랐어요 — 뒷부분만 남았어요 (컷 탭에서 확인)');
  }
  function undoRepeats() {
    var p = proj();
    if (!p) return;
    var n = A.undoRepeatCuts(p);
    A.touch(p);
    save();
    renderSubTab();
    toast('↩ 반복 정리 ' + n + '곳을 되돌렸어요');
  }

  /* ============================================================
     자막 고치기 모달
     ============================================================ */
  function openCueModal(cue, isNew) {
    var p = proj();
    if (!p) return;
    var id = cue ? cue.id : '';
    openModal(
      '<h3>' + (isNew ? '자막 추가' : '자막 고치기') + '</h3>' +
      '<label class="mlabel" for="mCueText">한 줄 자막</label>' +
      '<input type="text" id="mCueText" maxlength="120" value="' + esc(cue ? cue.text : '') + '" placeholder="자막 내용">' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<label class="mini-field" style="flex:1">시작 (초)<input type="number" id="mCueS" step="0.1" min="0" value="' + (cue ? cue.s.toFixed(1) : '0.0') + '"></label>' +
      '<label class="mini-field" style="flex:1">끝 (초)<input type="number" id="mCueE" step="0.1" min="0" value="' + (cue ? cue.e.toFixed(1) : '2.5') + '"></label>' +
      '</div>' +
      '<div class="modal-actions">' +
      (isNew ? '' : '<button type="button" class="btn" data-mact="del">🗑 지우기</button>') +
      '<button type="button" class="btn" data-mact="cancel">취소</button>' +
      '<button type="button" class="btn primary" data-mact="ok">저장</button></div>',
      {
        ok: function () {
          var text = $('#mCueText').value.trim();
          var s = parseFloat($('#mCueS').value), e = parseFloat($('#mCueE').value);
          if (!text) { $('#mCueText').focus(); return; }
          if (!isFinite(s)) s = cue ? cue.s : 0;
          if (!isFinite(e)) e = s + 2.5;
          s = A.clamp(s, 0, p.file.duration); e = A.clamp(e, 0, p.file.duration);
          if (e <= s + 0.05) e = Math.min(p.file.duration, s + 0.3);
          if (isNew) p.cues.push({ id: A.cueId(), s: s, e: e, text: text, repCut: false });
          else {
            var c = p.cues.filter(function (x) { return x.id === id; })[0];
            if (c) { c.text = text; c.s = s; c.e = e; }
          }
          p.cues.sort(function (a, b) { return a.s - b.s; });
          A.touch(p); save(); closeModal(); renderSubTab();
        },
        del: function () {
          p.cues = p.cues.filter(function (x) { return x.id !== id; });
          A.touch(p); save(); closeModal(); renderSubTab();
        },
        cancel: function () { closeModal(); }
      });
    setTimeout(function () { var el = $('#mCueText'); if (el) { el.focus(); el.select(); } }, 50);
  }

  /* ============================================================
     내보내기
     ============================================================ */
  function safeFile(name) {
    return String(name || '영상').replace(/[\\/:*?"<>|\n\r\t]/g, '_').trim().slice(0, 60) || '영상';
  }
  function downloadBlob(name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} try { a.remove(); } catch (e) {} }, 30000);
  }
  function downloadSrt() {
    var p = proj();
    if (!p) { toast('먼저 영상을 불러와 주세요'); return; }
    var txt = A.Text.buildSrt(p);
    if (!txt.trim()) { toast('내보낼 자막이 없어요. 먼저 자막을 만들어 주세요'); return; }
    var name = safeFile(p.name) + '.srt';
    downloadBlob(name, new Blob([txt], { type: 'application/x-subrip;charset=utf-8' }));
    toast('⬇️ ' + name + ' 내려받기 시작');
  }

  async function runExport() {
    if (UI.exporting) return;
    var p = proj(), M = A.Media.M;
    if (!p || !M.url) { toast('먼저 영상을 불러와 주세요'); return; }
    UI.exporting = true;
    UI.exportAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var btn = $('#btnExport'), prog = $('#exportProg'), bar = $('#exportBar'), msg = $('#exportMsg');
    prog.hidden = false; bar.style.width = '0%';
    msg.textContent = '준비 중…';
    btn.disabled = true; btn.textContent = '⏳ 내보내는 중…';
    try {
      var res = await A.Export.exportVideo({
        project: p, videoUrl: M.url, quality: S().quality,
        signal: UI.exportAbort ? UI.exportAbort.signal : undefined,
        onProgress: function (pct, done, total) {
          bar.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
          msg.textContent = '🎬 녹화 중 ' + Math.round(pct) + '% · 남은 시간 약 ' + Math.max(0, Math.ceil(total - done)) + '초';
        }
      });
      var name = safeFile(p.name) + '_편집.' + res.ext;
      downloadBlob(name, res.blob);
      bar.style.width = '100%';
      msg.textContent = '✅ 완료 — ' + name + ' (' + (res.blob.size / 1048576).toFixed(1) + 'MB · ' + res.width + '×' + res.height + ' · ' + A.fmtDurWords(res.duration) + ')';
      toast('🎬 영상 내보내기 완료 — ' + name, 3200);
    } catch (e) {
      var m = e && e.message ? e.message : String(e);
      msg.textContent = /멈췄/.test(m) ? '내보내기를 멈췄어요.' : ('⚠ ' + m);
      if (!/멈췄/.test(m)) toast(m, 3200);
    } finally {
      UI.exporting = false; UI.exportAbort = null;
      btn.disabled = false; btn.textContent = '🎬 영상 내보내기 (자막·컷 반영)';
    }
  }

  /* ============================================================
     설정 · 동기화 동작
     ============================================================ */
  async function saveKey() {
    var v = ($('#groqKey').value || '').trim();
    var s = S();
    s.groqKey = v;
    s.upd = Date.now();
    save();
    var st = $('#keyState');
    if (!v) { st.className = 'key-state'; st.textContent = '키를 지웠어요.'; toast('키를 지웠어요'); renderSettingsTab(); return; }
    st.className = 'key-state ok'; st.textContent = '💾 저장됨 — 이 기기에 AES-256 암호문으로만 저장했어요.';
    toast('💾 Groq 키를 암호화해 저장했어요');
    renderSettingsTab();
    if (UI.tab === 'sub') renderSubTab();
  }
  async function checkKey() {
    var v = ($('#groqKey').value || S().groqKey || '').trim();
    var st = $('#keyState');
    if (!v) { st.className = 'key-state err'; st.textContent = '키를 먼저 넣어 주세요.'; return; }
    st.className = 'key-state'; st.textContent = '🔌 Groq에 연결해 확인하는 중…';
    try {
      var r = await A.Transcribe.checkKey(v);
      st.className = 'key-state ok';
      st.textContent = '✅ 키 확인 완료 · 받아쓰기 모델: ' + (r.whisper.length ? r.whisper.join(', ') : 'whisper 모델을 찾지 못했어요');
      toast('✅ Groq 키가 잘 동작해요');
    } catch (e) {
      st.className = 'key-state err';
      st.textContent = '⚠ ' + e.message;
    }
  }

  async function syncConnect() {
    var url = ($('#syUrl').value || '').trim() || A.Sync.defaultUrl();
    var pw = ($('#syPw').value || '').trim();
    if (!url) { setSyncState('동기화 주소를 넣어 주세요.', 'err'); return; }
    if (pw.length < 6) { setSyncState('동기화 암호는 6자 이상으로 정해 주세요.', 'err'); return; }
    try {
      setSyncState('☁️ 연결하는 중…', '');
      await A.Sync.connect(url, pw);
      var r = await A.Sync.syncNow();
      A.Sync.setDot('ok', r.at);
      $('#syPw').value = '';
      renderSettingsTab();
      setSyncState('☁️ 연결됨 · rev ' + r.rev + ' · 프로젝트 ' + r.projects + '개', 'ok');
      toast('☁️ 구글 시트 동기화 연결 완료');
      onSynced();
    } catch (e) {
      A.Sync.setDot('off');
      setSyncState('⚠ ' + e.message, 'err');
      toast(e.message, 3200);
    }
  }
  async function syncNow() {
    if (!A.Sync.isOn()) { toast('먼저 [☁️ 연결하기]로 동기화를 연결해 주세요'); return; }
    try {
      setSyncState('🔄 동기화하는 중…', '');
      A.Sync.setDot('wait');
      var r = await A.Sync.syncNow();
      A.Sync.setDot('ok', r.at);
      setSyncState('☁️ 동기화 완료 · rev ' + r.rev + ' · 프로젝트 ' + r.projects + '개', 'ok');
      toast('🔄 구글 시트와 동기화했어요');
      onSynced();
    } catch (e) {
      A.Sync.setDot('off');
      setSyncState('⚠ ' + e.message, 'err');
      toast(e.message, 3200);
    }
  }
  function syncOff() {
    A.Sync.disconnect();
    A.Sync.setDot('');
    delete $('#syncState').dataset.msg;
    renderSettingsTab();
    toast('구글 시트 동기화 연결을 해제했어요 (시트의 자료는 그대로)');
  }

  async function showScriptModal() {
    openModal(
      '<h3>📄 구글 시트 동기화 설치 방법</h3>' +
      '<p>주소는 이미 채워져 있어요 — <b>동기화 암호만 정해서 [연결하기]</b>를 누르면 바로 씁니다.<br>내 구글 시트로 직접 쓰고 싶을 때만 아래 순서대로 하세요.</p>' +
      '<ol><li>새 구글 시트를 만들고 이름을 <b>AI영상편집기 동기화</b>로 정해요.</li>' +
      '<li>확장 프로그램 → <b>Apps Script</b> → 아래 코드를 붙여넣고 저장해요.</li>' +
      '<li><b>배포 → 새 배포 → 유형 웹 앱</b> · 실행: 나 · 액세스: 모든 사용자 → 배포해요.</li>' +
      '<li>나온 <b>/exec 주소</b>를 설정의 동기화 주소에 붙여넣고 암호를 정해 연결해요.</li></ol>' +
      '<pre id="mScriptCode">불러오는 중…</pre>' +
      '<div class="modal-actions"><button type="button" class="btn" data-mact="cancel">닫기</button>' +
      '<button type="button" class="btn primary" data-mact="copyCode">📋 코드 복사</button></div>',
      {
        cancel: function () { closeModal(); },
        copyCode: function () {
          var txt = $('#mScriptCode').textContent || '';
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(function () { toast('📋 코드를 복사했어요'); }, function () { toast('복사하지 못했어요 — 코드를 길게 눌러 복사해 주세요'); });
          } else toast('코드를 길게 눌러 복사해 주세요');
        }
      });
    try {
      var code = await A.Sync.loadScript();
      var el = $('#mScriptCode'); if (el) el.textContent = code;
    } catch (e) {
      var el2 = $('#mScriptCode'); if (el2) el2.textContent = '코드를 불러오지 못했어요: ' + e.message;
    }
  }

  function openProjMenu() {
    var p = proj();
    openModal(
      '<h3>⚙️ 프로젝트 메뉴</h3>' +
      '<div class="modal-actions" style="flex-direction:column;align-items:stretch">' +
      '<button type="button" class="btn" data-mact="rename">✏️ 프로젝트 이름 바꾸기</button>' +
      '<button type="button" class="btn" data-mact="dup">📋 프로젝트 복사</button>' +
      '<button type="button" class="btn" data-mact="srt">⬇️ 자막 .srt 내려받기</button>' +
      '<button type="button" class="btn" data-mact="del">🗑 프로젝트 삭제</button>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn" data-mact="cancel">닫기</button></div>',
      {
        rename: function () { closeModal(); renameProject(); },
        dup: function () {
          closeModal();
          if (!p) return;
          var copy = JSON.parse(JSON.stringify(p));
          copy.id = A.uid('p'); copy.name = (p.name + ' 복사본').slice(0, 60);
          copy.createdAt = Date.now(); copy.updatedAt = Date.now();
          copy.cues.forEach(function (c) { c.id = A.cueId(); });
          copy.seg.forEach(function (g) { g.id = A.segId(); });
          state().projects.unshift(copy); state().activeId = copy.id;
          save(); renderHeader(); renderTab();
          toast('📋 프로젝트를 복사했어요');
        },
        srt: function () { closeModal(); downloadSrt(); },
        del: function () { closeModal(); deleteCurrentProject(); },
        cancel: function () { closeModal(); }
      });
  }
  async function renameProject() {
    var p = proj();
    if (!p) { toast('먼저 영상을 불러와 프로젝트를 만들어 주세요'); return; }
    var v = await promptModal({ title: '프로젝트 이름', label: '이름', value: p.name, max: 60, ok: '저장' });
    if (v) { p.name = v.slice(0, 60); touchSave(p); renderHeader(); renderTab(); }
  }
  async function deleteCurrentProject() {
    var p = proj();
    if (!p) return;
    var ok = await confirmModal('프로젝트를 삭제할까요?', '「' + p.name + '」 프로젝트(자막·컷 구간)를 지워요. 영상 파일은 그대로예요.', '삭제');
    if (!ok) return;
    var st = state();
    st.tomb[p.id] = Date.now();
    st.projects = st.projects.filter(function (x) { return x.id !== p.id; });
    st.activeId = st.projects.length ? st.projects[0].id : '';
    save(); renderHeader(); renderTab(); renderVideoTab();
    toast('프로젝트를 삭제했어요');
  }

  /* ============================================================
     동기화 뒤 화면 갱신 (조용히)
     ============================================================ */
  function onSynced() {
    if (UI.exporting || UI.transcribing) return;
    renderHeader();
    /* 입력 중이면 그 칸을 건드리지 않도록 화면 다시 그리기를 잠시 미룬다 */
    var ae = document.activeElement;
    var typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (typing && (UI.tab === 'set' || UI.tab === 'sub')) return;
    renderTab();
  }

  /* ============================================================
     동작 한곳에서 받기
     ============================================================ */
  var ACTS = {
    pickFile: function () { var f = $('#fileInput'); if (f) f.click(); },
    newProject: async function () {
      var st = state();
      var v = await promptModal({ title: '새 프로젝트', label: '프로젝트 이름', value: '내 영상 ' + (st.projects.length + 1), max: 60, ok: '만들기' });
      if (!v) return;
      var np = newProject(v.slice(0, 60), false);
      save(); renderHeader(); switchTab('video');
      toast('📁 새 프로젝트를 만들었어요 — 영상을 골라 주세요');
    },
    openProject: function (el) {
      var st = state(), id = el.dataset.id;
      var x = st.projects.filter(function (q) { return q.id === id; })[0];
      if (!x) return;
      st.activeId = id;
      A.Media.M && A.Media.M.file && attachPreviewSrc();
      save();
      UI.cutPlayhead = null;
      renderHeader();
      if (x.file.duration > 0 && !A.Media.M.file) {
        renderTab();
        switchTab('video');
        toast('🎞️ 영상 파일을 다시 골라 주세요 — 「' + x.name + '」에 이어서 붙습니다');
      } else {
        renderTab();
        toast('📁 「' + x.name + '」 프로젝트를 열었어요');
      }
    },
    renProject: async function (el) {
      var id = el.dataset.id;
      var x = state().projects.filter(function (q) { return q.id === id; })[0];
      if (!x) return;
      var v = await promptModal({ title: '프로젝트 이름', label: '이름', value: x.name, max: 60, ok: '저장' });
      if (v) { x.name = v.slice(0, 60); touchSave(x); renderHeader(); renderTab(); }
    },
    delProject: async function (el) {
      var id = el.dataset.id;
      var x = state().projects.filter(function (q) { return q.id === id; })[0];
      if (!x) return;
      var ok = await confirmModal('프로젝트를 삭제할까요?', '「' + x.name + '」 프로젝트를 지워요. 영상 파일은 그대로예요.', '삭제');
      if (!ok) return;
      var st = state();
      st.tomb[id] = Date.now();
      st.projects = st.projects.filter(function (q) { return q.id !== id; });
      if (st.activeId === id) st.activeId = st.projects.length ? st.projects[0].id : '';
      save(); renderHeader(); renderTab();
      toast('프로젝트를 삭제했어요');
    },
    renameProject: renameProject,
    openProjMenu: openProjMenu,
    toggleSeg: function (el) {
      var p = proj(); if (!p) return;
      var g = p.seg.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!g) return;
      g.cut = !g.cut;
      if (!g.cut && (g.kind === 'quiet' || g.kind === 'repeat' || g.kind === 'manual')) g.kind = 'voice';
      touchSave(p);
      renderCutTab();
    },
    reanalyze: function () { runAnalysis(false); },
    keepAll: function () {
      var p = proj(); if (!p) return;
      p.seg.forEach(function (g) { g.cut = false; g.kind = 'voice'; });
      touchSave(p); renderCutTab(); toast('모든 구간을 유지로 바꿨어요');
    },
    cutAllSilence: function () { runAnalysis(false); },
    transcribe: function () { runTranscribe(); },
    cancelTranscribe: function () { if (UI.abortTrans) { UI.abortTrans.abort(); toast('멈추는 중…'); } },
    parsePaste: function () { runParsePaste(); },
    pasteSample: function () { var b = $('#pasteBox'); if (b) { b.value = SAMPLE_PASTE; b.focus(); } },
    toggleRepeat: function (el) {
      UI.repeatSel[el.dataset.id] = el.checked;
      var lab = el.closest('.repeat-item'); if (lab) lab.classList.toggle('checked', el.checked);
    },
    applyRepeats: applyRepeats,
    undoRepeats: undoRepeats,
    addCue: function () {
      var p = proj(); if (!p) return;
      var v = $('#prevVideo');
      var s = (v && v.currentTime) || 0;
      /* 마지막 자막 뒤를 기본으로 */
      if (p.cues.length) s = Math.min(p.file.duration - 0.5, Math.max(s || 0, p.cues[p.cues.length - 1].e));
      openCueModal({ s: Math.max(0, s), e: Math.min(p.file.duration, Math.max(0, s) + 2.5), text: '' }, true);
    },
    editCue: function (el) {
      var p = proj(); if (!p) return;
      var c = p.cues.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (c) openCueModal(c, false);
    },
    delCue: function (el) {
      var p = proj(); if (!p) return;
      p.cues = p.cues.filter(function (x) { return x.id !== el.dataset.id; });
      touchSave(p); renderSubTab(); toast('자막 한 줄을 지웠어요');
    },
    applyPreset: function (el) {
      var p = proj(); if (!p) return;
      var id = el.dataset.id; if (!id) return;
      var pr = presetById(id); if (!pr) return;
      p.style = JSON.parse(JSON.stringify(pr.style));
      p.preset = pr.id;
      touchSave(p); renderStyleBox();
      toast('🎨 「' + pr.name + '」 스타일을 적용했어요');
    },
    delPreset: function (el) {
      var id = el.dataset.id;
      var s = S();
      s.presets = (s.presets || []).filter(function (q) { return q.id !== id; });
      s.upd = Date.now();
      save(); renderStyleBox();
      toast('프리셋을 지웠어요');
    },
    savePreset: async function () {
      var p = proj(); if (!p) return;
      var v = await promptModal({ title: '자막 프리셋 저장', label: '프리셋 이름', value: '내 스타일', max: 24, ok: '저장' });
      if (!v) return;
      var s = S();
      var id = A.uid('pr');
      s.presets = (s.presets || []).concat([{ id: id, name: v.slice(0, 24), style: JSON.parse(JSON.stringify(p.style)) }]).slice(-20);
      s.upd = Date.now();
      p.preset = id;
      touchSave(p);
      renderStyleBox();
      toast('💾 프리셋 「' + v + '」을 저장했어요');
    },
    setPos: function (el) { updateProjectStyle({ pos: el.dataset.pos }); },
    setColor: function (el) { updateProjectStyle({ color: el.dataset.color }); },
    downloadSrt: downloadSrt,
    togglePlay: togglePlay,
    toggleMute: function () {
      UI.muted = !UI.muted;
      var v = $('#prevVideo'); if (v) v.muted = UI.muted;
      $('#btnMute').textContent = UI.muted ? '🔇' : '🔊';
    },
    exportVideo: function () { runExport(); },
    cancelExport: function () { if (UI.exportAbort) { UI.exportAbort.abort(); toast('내보내기를 멈추는 중…'); } },
    saveKey: saveKey,
    toggleKey: function () {
      var g = $('#groqKey'), b = $('#btnShowKey');
      var show = g.type === 'password';
      g.type = show ? 'text' : 'password';
      b.textContent = show ? '숨기기' : '보기';
    },
    checkKey: checkKey,
    clearKey: function () {
      var s = S(); s.groqKey = ''; s.upd = Date.now(); save();
      var g = $('#groqKey'); if (g) g.value = '';
      var st = $('#keyState'); st.className = 'key-state'; st.textContent = '키를 지웠어요.';
      renderSettingsTab(); toast('Groq 키를 지웠어요');
    },
    suggestPw: function () {
      var pw = A.Sync.suggestPassword();
      var el = $('#syPw');
      el.type = 'text'; el.value = pw; el.focus();
      toast('추천 암호를 넣었어요 — 다른 기기에도 같은 암호를 넣으세요');
    },
    syncConnect: syncConnect,
    syncNow: syncNow,
    syncOff: syncOff,
    showScript: showScriptModal
  };

  /* ---------- 이벤트 묶기 ---------- */
  function bind() {
    /* 한 번에 받는 클릭 */
    document.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (t) {
        var act = t.dataset.act;
        /* 프리셋 칩 안의 ✕ 는 delPreset 우선 */
        if (t.tagName === 'SPAN' && act === 'delPreset') { ev.stopPropagation(); ev.preventDefault(); }
        if (ACTS[act]) { ev.preventDefault(); ACTS[act](t, ev); return; }
      }
      var m = ev.target.closest ? ev.target.closest('[data-mact]') : null;
      if (m && UI.modalActs && UI.modalActs[m.dataset.mact]) { ev.preventDefault(); UI.modalActs[m.dataset.mact](m, ev); return; }
      var tb = ev.target.closest ? ev.target.closest('#tabbar button[data-tab]') : null;
      if (tb) { switchTab(tb.dataset.tab); }
    });

    /* 파일 고르기 */
    var fi = $('#fileInput');
    fi.addEventListener('change', function () {
      var f = fi.files && fi.files[0];
      fi.value = '';
      if (f) handleFile(f);
    });

    /* 컷 슬라이더 */
    function onCutSlider() {
      var p = proj(); if (!p) return;
      p.analysis.threshold = Number($('#rngThr').value);
      p.analysis.minSil = Number($('#rngMin').value);
      p.analysis.pad = Number($('#rngPad').value);
      $('#outThrTxt').textContent = Math.round(p.analysis.threshold) + ' dB';
      $('#outMinTxt').textContent = Number(p.analysis.minSil).toFixed(2).replace(/0$/, '') + '초';
      $('#outPadTxt').textContent = Number(p.analysis.pad).toFixed(2).replace(/0$/, '') + '초';
      scheduleAnalysis();
    }
    ['rngThr', 'rngMin', 'rngPad'].forEach(function (id) { $('#' + id).addEventListener('input', onCutSlider); });

    /* 자막 스타일 */
    $('#rngSize').addEventListener('input', function () {
      $('#outSizeTxt').textContent = Number(this.value).toFixed(1) + '%';
      updateProjectStyle({ size: Number(this.value) });
    });
    $('#rngOpacity').addEventListener('input', function () {
      $('#outOpacityTxt').textContent = Math.round(Number(this.value) * 100) + '%';
      updateProjectStyle({ boxOpacity: Number(this.value) });
    });
    $('#chkBox').addEventListener('change', function () { updateProjectStyle({ box: this.checked }); });

    /* 자막 입력칸 — 바로 저장 */
    var cueTimer = null;
    $('#cueList').addEventListener('input', function (ev) {
      var inp = ev.target.closest ? ev.target.closest('.cue-input') : null;
      if (!inp) return;
      var p = proj(); if (!p) return;
      var c = p.cues.filter(function (x) { return x.id === inp.dataset.cid; })[0];
      if (!c) return;
      c.text = inp.value.replace(/\s+/g, ' ').trimStart().slice(0, 120);
      A.touch(p);
      clearTimeout(cueTimer);
      cueTimer = setTimeout(function () { save(); }, 250);
    });
    $('#cueList').addEventListener('change', function (ev) {
      var inp = ev.target.closest ? ev.target.closest('.cue-input') : null;
      if (!inp) return;
      var p = proj(); if (!p) return;
      var c = p.cues.filter(function (x) { return x.id === inp.dataset.cid; })[0];
      if (c) { c.text = inp.value.replace(/\s+/g, ' ').trim().slice(0, 120); A.touch(p); save(); }
    });
    $('#cueList').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      var inp = ev.target.closest ? ev.target.closest('.cue-input') : null;
      if (!inp) return;
      ev.preventDefault();
      var all = $$('#cueList .cue-input');
      var i = all.indexOf(inp);
      if (i >= 0 && all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); }
      else inp.blur();
    });

    /* 설정 입력 */
    $('#groqKey').addEventListener('change', function () { /* 저장은 버튼으로 */ });
    $('#selModel').addEventListener('change', function () {
      var s = S(); s.model = this.value; s.upd = Date.now(); save(); toast('받아쓰기 모델을 바꿨어요');
    });
    $('#rngChars').addEventListener('input', function () {
      var s = S(); s.maxChars = Number(this.value); s.upd = Date.now();
      $('#outCharsTxt').textContent = s.maxChars + '자';
      save();
    });
    $('#selDefaultPreset').addEventListener('change', function () {
      var s = S(); var pr = presetById(this.value);
      if (pr) { s.preset = pr.id; s.style = JSON.parse(JSON.stringify(pr.style)); }
      s.upd = Date.now(); save();
      toast('기본 자막 스타일을 「' + (pr ? pr.name : '') + '」로 정했어요');
    });
    $('#chkAutoSync').addEventListener('change', function () {
      var inf = A.Sync.info(); inf.auto = this.checked; A.writeJSON(A.LS.sync, inf);
      toast(this.checked ? '조용한 자동 동기화를 켰어요 (15초 뒤)' : '자동 동기화를 껐어요 — [지금 동기화]로만 저장해요');
    });
    $('#selQuality').addEventListener('change', function () {
      var s = S(); s.quality = this.value; s.upd = Date.now(); save();
    });

    /* 미리보기 영상 */
    var v = $('#prevVideo');
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', onPause);
    v.addEventListener('loadedmetadata', function () { if (UI.tab === 'prev') updatePreviewFrame(); });
    v.addEventListener('seeked', function () { if (!UI.playing && UI.tab === 'prev') updatePreviewFrame(); });

    /* 타임라인 누르기 */
    $('#wavePrev').addEventListener('click', function (ev) {
      var p = proj(); if (!p) return;
      seekPreview(A.Media.timeFromEvent(this, ev, p.file.duration));
    });
    $('#waveCut').addEventListener('click', function (ev) {
      var p = proj(); if (!p) return;
      var t = A.Media.timeFromEvent(this, ev, p.file.duration);
      UI.cutPlayhead = t;
      drawCutTimeline();
      var vv = $('#prevVideo');
      if (vv && A.Media.M.url) {
        var g = A.segAt(p, t);
        var tt = g && g.cut ? Math.min(p.file.duration - 0.05, g.e + 0.004) : t;
        try { vv.currentTime = tt; } catch (e) {}
        var ov = $('#subOverlay'); var cue = A.cueAt(p, tt);
        if (ov && UI.tab !== 'prev') { /* 미리보기 탭이 아니면 자막은 그리지 않는다 */ }
      }
    });

    /* 창 크기 바뀌면 다시 그리기 */
    var rz = null;
    global.addEventListener('resize', function () {
      clearTimeout(rz);
      rz = setTimeout(function () {
        if (UI.tab === 'cut') drawCutTimeline();
        if (UI.tab === 'prev') updatePreviewFrame();
      }, 120);
    });
  }

  /* ---------- 시작 ---------- */
  function init() {
    if (UI.booted) return;
    UI.booted = true;
    bind();
    var u = A.readJSON(A.LS.ui, { tab: 'video' }) || { tab: 'video' };
    var tabs = ['video', 'cut', 'sub', 'prev', 'set'];
    UI.tab = tabs.indexOf(u.tab) >= 0 ? u.tab : 'video';
    if (!state().projects.length) UI.tab = 'video';
    /* 영상은 페이지를 새로 열면 다시 골라야 하므로, 영상이 필요한 탭은 첫 화면(영상)으로 */
    if (!A.Media.M.file && ['cut', 'sub', 'prev'].indexOf(UI.tab) >= 0) UI.tab = 'video';
    renderHeader();
    renderTab();
    A.Sync.setDot(A.Sync.isOn() ? '' : '');
  }

  global.AVC.UI = UI;
  UI.init = init;
  UI.onSynced = onSynced;
  UI.toast = toast;
  UI.switchTab = switchTab;
  UI.renderTab = renderTab;
  UI.attachPreviewSrc = attachPreviewSrc;
  UI.updatePreviewFrame = updatePreviewFrame;
  UI.ACTS = ACTS;
})(window);
