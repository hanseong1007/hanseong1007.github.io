/* ============================================================================
   rec.js — 녹음 · 받아쓰기 · 들으며 받아쓰기 (모두 무료)
   ----------------------------------------------------------------------------
   · 휴대폰은 마이크를 하나만 쓸 수 있습니다. 그래서 방식을 셋 중 하나로 고릅니다.
       🎙 녹음만          MediaRecorder 로 소리를 녹음
       📝 받아쓰기만      음성인식(웹: Web Speech / 앱: 안드로이드 음성인식)
       🔁 들으며 받아쓰기  저장된 녹음을 스피커로 들려주며 받아쓰기
   · 녹음 파일은 이 기기(IndexedDB)에만 둡니다. 서버로 보내지 않습니다.
   · WebM 은 audio.duration 이 Infinity 로 오므로, 녹음할 때 잰 시간을 먼저 씁니다.
   ========================================================================== */
(function (g) {
  'use strict';

  var MODE_KEY = 'vn.recMode';

  var st = {
    bound: false, note: null, opts: null,
    mode: 'stt', running: false,
    mr: null, chunks: [], stream: null,
    startedAt: 0, dur: 0, timer: null,
    sr: null, sttStop: true, sttFatal: false, sttErrRun: 0, restarts: 0,
    finals: '', level: 0, lastErr: '',
    interim: '', lastHeard: 0, wdN: 0, wd: null,
    /* 이어쓰기·재연결 상태 (2026-12-06) */
    segs: [], lastFinalAt: 0, lastSegAt: 0, lastSegFromInterim: false,
    srActive: false, nativeLive: false, netErrRun: 0,
    backoffT: null, overT: null, okT: null, statusOverride: '', nudgeAt: 0, visBound: false,
    audio: null, blob: null, url: '', replaying: false, pendingBmT: 0, wake: null
  };

  /* ── 이어쓰기 규칙 ───────────────────────────────────────────────────────
     · 말한 그대로 즉시 적는다. 1~2초 호흡마다 줄을 바꾸지 않는다.
     · 짧은 끊김·재연결 사이로 이어지는 말은 빈칸으로 붙여 한 흐름으로 잇고,
       5초 이상 조용했다가 다시 말할 때만 새 줄(문단)로 나눔다.
     ─────────────────────────────────────────────────────────────────────── */
  var PAUSE_NEWLINE = 5000;
  var WD_TICK = 6000;
  var WD_SILENT = 18000;
  var WD_LIVE = 45000;

  function cleanTxt(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }

  function buildFinals() {
    var out = '';
    for (var i = 0; i < st.segs.length; i++) {
      var s = st.segs[i];
      if (i) out += s.nl ? '\n' : ' ';
      out += s.t;
    }
    st.finals = out;
  }

  function nlFor(now) {
    if (st.segs.length) return (now - (st.lastFinalAt || now)) >= PAUSE_NEWLINE;
    return !!(st.note && String(st.note.text || '').trim());
  }

  /* 녹음 중에 화면이 꺼져 마이크가 멈추지 않도록 잠금(지원하는 브라우저만) */
  function keepAwake(on) {
    try {
      if (on) {
        if (navigator.wakeLock && navigator.wakeLock.request) {
          navigator.wakeLock.request('screen').then(function (s) { st.wake = s; }, function () {});
        }
      } else if (st.wake) {
        try { st.wake.release(); } catch (e) {}
        st.wake = null;
      }
    } catch (e) {}
  }

  function $(s, r) { return U.$(s, r); }
  function clock(sec) { return Clova.fmtClock(sec); }

  /* ── 쓸 수 있는 기능 ─────────────────────────────────────────────────── */
  function appBridge() { return g.VoiceNoteApp && g.VoiceNoteApp.startSpeech ? g.VoiceNoteApp : null; }
  function webSpeech() { return !!(g.SpeechRecognition || g.webkitSpeechRecognition); }
  function nativeSpeech() {
    var b = appBridge();
    if (!b) return false;
    try { return !b.speechSupported || !!b.speechSupported(); } catch (e) { return false; }
  }
  function caps() {
    var rec = !!(g.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    var stt = webSpeech() ? 'web' : (nativeSpeech() ? 'native' : null);
    var audio = !!(st.note && st.note.audio);
    return { rec: rec, stt: stt, listen: !!(stt && audio) };
  }
  function avail(mode, c, noteAudio) {
    c = c || caps();
    if (mode === 'rec') return c.rec;
    if (mode === 'stt') return !!c.stt;
    if (mode === 'listen') return !!(c.stt && (noteAudio != null ? noteAudio : !!(st.note && st.note.audio)));
    return false;
  }
  function hintFor(mode, c) {
    c = c || caps();
    if (mode === 'rec') {
      return c.rec ? '소리만 녹음합니다. 받아쓰기는 하지 않습니다.'
        : '이 기기에서는 녹음을 쓸 수 없습니다.';
    }
    if (mode === 'stt') {
      if (c.stt === 'web') return '말한 것을 글로 적습니다. 녹음은 하지 않습니다.';
      if (c.stt === 'native') return '말한 것을 글로 적습니다(안드로이드 음성인식). 녹음은 하지 않습니다.';
      return appBridge()
        ? '이 기기에 음성인식이 없습니다. 플레이스토어에서 Google 앱을 설치해 주세요.'
        : '이 브라우저에서는 받아쓰기를 쓸 수 없습니다. 크롬(안드로이드)이나 전용 앱에서 쓰실 수 있어요.';
    }
    if (!(st.note && st.note.audio)) return '먼저 [🎙 녹음만] 으로 한 번 녹음해 두면, 그 소리를 들려주며 받아쓸 수 있습니다.';
    return '저장된 녹음을 스피커로 들려주며 받아씁니다. 소리를 크게 해 주세요.';
  }
  function savedMode() {
    try { return localStorage.getItem(MODE_KEY) || ''; } catch (e) { return ''; }
  }

  /* ── 화면 연결 ───────────────────────────────────────────────────────── */
  function bind(note, opts) {
    opts = opts || {};
    unbind(true);
    st.note = note; st.opts = opts; st.bound = true;
    var c = caps();
    U.$$('.modebtn').forEach(function (b) {
      var m = b.getAttribute('data-mode');
      var ok = avail(m, c);
      b.classList.toggle('on', m === st.mode);
      b.disabled = !ok;
      b.title = ok ? '' : hintFor(m, c);
      b.onclick = function () {
        if (b.disabled) { U.toast(hintFor(m, c)); return; }
        setMode(m, c, true);
      };
    });
    paintHint(c);
    paintPlayer();
    paintBookmarks();
    paintStatus();
    var start = $('#recPlay');
    if (start) start.onclick = function () { st.running ? stop() : startRecFlow(); };
    var push = $('#recAttachPush'); if (push) push.onclick = pushToNote;
    var see = $('#recAttachSee'); if (see) see.onclick = seeNote;
    var bm = $('#recBm'); if (bm) bm.onclick = startBookmark;
    var bms = $('#recBmSave'); if (bms) bms.onclick = saveBookmark;
    var bmc = $('#recBmCancel'); if (bmc) bmc.onclick = hideBmEdit;
    var mem = $('#recBmMemo');
    if (mem) mem.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveBookmark(); } });
    var pp = $('#pPlay'); if (pp) pp.onclick = togglePlay;
    var pb = $('#pBack'); if (pb) pb.onclick = function () { seek(-10); };
    var pf = $('#pFwd'); if (pf) pf.onclick = function () { seek(10); };
    var ps = $('#pSeek');
    if (ps) {
      ps.oninput = function () {
        if (!st.audio) return;
        var d = durOf();
        if (d) { st.audio.currentTime = (this.value / 1000) * d; paintPlayer(); }
      };
    }
    U.$$('.rate').forEach(function (b) {
      b.onclick = function () { setRate(+b.getAttribute('data-rate')); };
    });
    var pd = $('#pDown'); if (pd) pd.onclick = downloadAudio;
    var pdict = $('#pDict'); if (pdict) pdict.onclick = startListenMode;
    loadAudio();
    selectMode(pickMode(c), c, true);
  }

  function unbind(silent) {
    if (st.running) stop();
    st.bound = false;
    st.segs = []; st.lastFinalAt = 0;
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (st.backoffT) { clearTimeout(st.backoffT); st.backoffT = null; }
    stopHealthy();
    if (st.audio) { try { st.audio.pause(); } catch (e) {} st.audio = null; }
    if (st.url) { try { URL.revokeObjectURL(st.url); } catch (e) {} st.url = ''; }
    st.blob = null; st.note = null; st.opts = null;
    st.finals = ''; st.interim = '';
    clearWatchdog();
    if (!silent) paintStatus();
  }

  function pickMode(c) {
    var m = savedMode();
    if (avail(m, c)) return m;
    if (c.stt) return 'stt';
    if (c.rec) return 'rec';
    return 'stt';
  }

  function selectMode(mode, c, quiet) {
    c = c || caps();
    st.mode = avail(mode, c) ? mode : pickMode(c);
    var on = st.mode;
    U.$$('.modebtn').forEach(function (b) {
      var m = b.getAttribute('data-mode');
      b.classList.toggle('on', m === on);
      b.disabled = !avail(m, c);
    });
    try { localStorage.setItem(MODE_KEY, st.mode); } catch (e) {}
    paintHint(c);
    updateAttach();
    if (!quiet && st.running) {
      stop();
      setStatus('idle', '방식을 바꿨습니다. 다시 시작해 주세요.');
    }
    /* 녹음만 고르면 '글 자동 입력' 안내가 필요 없다 */
    var live = $('#recLive');
    if (live && !st.running && !st.finals) paintLive('');
  }
  function setMode(mode, c, quiet) { selectMode(mode, c, quiet); }

  /* 녹음이 새로 생기면 「들으며 받아쓰기」가 열린다 — 단추 상태만 다시 칠한다 */
  function refreshModes() {
    var c = caps();
    U.$$('.modebtn').forEach(function (b) {
      var m = b.getAttribute('data-mode');
      var ok = avail(m, c);
      b.disabled = !ok;
      b.classList.toggle('on', m === st.mode);
      b.title = ok ? '' : hintFor(m, c);
    });
    paintHint(c);
  }

  function listeningText() {
    return st.mode === 'listen'
      ? '🔁 녹음을 들려주며 받아쓰는 중… (소리를 크게)'
      : '🎤 듣는 중… 말하면 글로 적습니다.';
  }

  /* ── 받아쓴 글이 노트에 들어갔는지 바로 보여 준다 ────────────────────── */
  function updateAttach() {
    var box = $('#recAttach');
    if (!box) return;
    box.hidden = (st.mode === 'rec');
    if (box.hidden) return;
    var info = $('#recAttachInfo');
    var n = st.note ? String(st.note.text || '').trim().length : 0;
    var pend = String(st.interim || '').trim().length;
    if (info) {
      info.innerHTML = (n ? '📝 노트에 <b>' + n.toLocaleString('ko-KR') + '자</b>' : '📝 아직 노트에 글이 없습니다') +
        (pend ? ' · 마지막 말 <b>' + pend + '자</b> 남음'
          : (st.running ? ' · 말한 내용이 바로 들어갑니다' : ''));
    }
    var push = $('#recAttachPush');
    if (push) push.classList.toggle('on', !!pend);
  }
  function pushToNote() {
    var t = String(st.interim || '').trim();
    if (t) {
      finalizeInterim();
      U.toast('📝 노트에 ' + t.length.toLocaleString('ko-KR') + '자를 넣었습니다');
      return;
    }
    var n = st.note ? String(st.note.text || '').trim().length : 0;
    U.toast(n ? '이미 노트에 ' + n.toLocaleString('ko-KR') + '자가 들어가 있습니다' : '아직 노트에 넣을 말이 없습니다');
    seeNote();
  }
  function seeNote() {
    if (st.opts && st.opts.onSee) { st.opts.onSee(); return; }
    var t = $('#nText');
    if (t) t.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function paintHint(c) {
    var h = $('#recHint');
    if (!h) return;
    c = c || caps();
    var t = hintFor(st.mode, c);
    if (st.mode === 'listen' && !(st.note && st.note.audio)) t = hintFor('listen', c);
    h.textContent = t;
  }

  /* ── 상태 · 시계 · 레벨 ─────────────────────────────────────────────── */
  function setStatus(kind, text) {
    var box = $('#recStatus'), t = $('#recStatusTxt');
    if (!box || !t) return;
    if (!text) { box.hidden = true; return; }
    box.hidden = false;
    box.classList.toggle('listening', kind === 'listening');
    box.classList.toggle('error', kind === 'error');
    t.textContent = text;
  }
  function paintStatus() { /* 화면이 새로 그려지면 상태줄은 시간이 지나 사라진다 */ }

  function setLevel(v) {
    var box = $('#recLvl'), i = box ? box.querySelector('i') : null;
    if (!box || !i) return;
    if (!isFinite(v) || v <= 0) { box.hidden = true; return; }
    box.hidden = false;
    i.style.width = Math.max(4, Math.min(100, v)) + '%';
  }

  function tick() {
    st.dur = Math.max(0, (Date.now() - st.startedAt) / 1000);
    var ck = $('#recClock'); if (ck) ck.textContent = clock(st.dur);
    var at = $('#recBmAt'); if (at) at.textContent = clock(bmPos());
  }

  function paintLive(interim) {
    var b = $('#recLive');
    if (!b) return;
    var f = st.finals ? U.esc(st.finals).replace(/\n/g, '<br>') : '';
    var t = interim ? '<span class="itm">' + U.esc(interim) + '</span>' : '';
    if (!f && !t) {
      b.innerHTML = '<span class="ph">' + (st.mode === 'rec'
        ? '녹음만 합니다. 소리는 이 기기에 저장됩니다.'
        : '‘시작’을 누르고 말하면 여기에 받아쓰기가 됩니다.') + '</span>';
      return;
    }
    b.innerHTML = f + (t ? (f ? ' ' : '') + t : '');
    b.scrollTop = b.scrollHeight;
  }

  /* ── 시작 / 멈춤 ─────────────────────────────────────────────────────── */
  function startRecFlow() {
    if (!st.note) return;
    if (st.running) return;
    var c = caps();
    if (!avail(st.mode, c)) {
      var fb = c.stt ? 'stt' : (c.rec ? 'rec' : null);
      if (!fb) { U.toast('이 기기에서는 녹음도 받아쓰기도 쓸 수 없습니다'); return; }
      U.toast('이 방식은 지금 쓸 수 없어 ' + (fb === 'stt' ? '받아쓰기' : '녹음') + '로 시작합니다');
      selectMode(fb, c, true);
    }
    var mode = st.mode;
    var recWanted = (mode === 'rec');
    var sttWanted = (mode === 'stt' || mode === 'listen');

    st.finals = ''; st.restarts = 0; st.sttErrRun = 0; st.sttFatal = false;
    st.sttStop = false; st.replaying = false; st.lastErr = '';
    st.segs = []; st.lastFinalAt = 0; st.lastSegAt = 0; st.lastSegFromInterim = false;
    st.srActive = false; st.nativeLive = false; st.netErrRun = 0;
    st.statusOverride = ''; st.nudgeAt = 0;
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (st.backoffT) { clearTimeout(st.backoffT); st.backoffT = null; }
    stopHealthy();
    if (!st.visBound && typeof document !== 'undefined' && document.addEventListener) {
      st.visBound = true;
      document.addEventListener('visibilitychange', onVisible);
    }
    st.running = true; st.startedAt = Date.now(); st.dur = 0;
    keepAwake(true);
    paintLive('');
    setLevel(0);
    updateAttach();
    /* 누르는 즉시 화면이 바뀌어야 '반응이 없다'고 느끼지 않습니다. */
    setStatus('listening', sttWanted ? '🎤 마이크 준비 중… 잠시만요' : '● 녹음 준비 중… 잠시만요');
    var btn = $('#recPlay');
    if (btn) { btn.classList.add('stop'); btn.textContent = '■'; btn.setAttribute('aria-label', '멈춤'); }
    if ($('#recClock')) $('#recClock').textContent = '0:00';
    if (st.timer) clearInterval(st.timer);
    st.timer = setInterval(tick, 500);
    tick();

    if (recWanted) {
      startMedia().catch(function (err) {
        var m = (err && (err.name || err.message)) || '';
        if (st.mr) return;
        setStatus('error', /NotAllowed|Permission/i.test(m)
          ? '마이크 권한을 허용해 주세요. (설정 > 앱 > 권한 > 마이크)'
          : '녹음을 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
        stop();
      });
      setStatus('listening', '● 녹음 중… 소리를 이 기기에 저장합니다.');
    } else {
      startStt();
      armWatchdog();
      if (mode === 'listen' && st.audio) {
        try { st.audio.currentTime = 0; st.audio.playbackRate = rate(); st.audio.play(); } catch (e) {}
        st.replaying = true;
        paintPlay(true);
      }
    }
    if (st.opts && st.opts.onState) st.opts.onState(true);
  }

  function stop() {
    if (!st.running && !st.mr) return;
    if (st.startedAt) st.dur = Math.max(st.dur, (Date.now() - st.startedAt) / 1000);
    st.running = false;
    st.sttStop = true;
    clearWatchdog();
    keepAwake(false);
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    stopStt();
    stopMedia();
    setLevel(0);
    var btn = $('#recPlay');
    if (btn) { btn.classList.remove('stop'); btn.textContent = '●'; btn.setAttribute('aria-label', '시작'); }
    if (st.audio && st.replaying) { try { st.audio.pause(); } catch (e) {} }
    st.replaying = false;
    paintPlay(false);
    if (st.opts && st.opts.onState) st.opts.onState(false);
    updateAttach();
    var nx = st.note ? String(st.note.text || '').trim().length : 0;
    setStatus('idle', '멈췄습니다. ' + clock(st.dur) + ' 동안 ' +
      (st.mode === 'rec' ? '녹음했습니다.' : '받아쓰기했습니다.') +
      (nx ? ' · 노트에 ' + nx.toLocaleString('ko-KR') + '자' : ''));
  }

  /* ── 녹음 ───────────────────────────────────────────────────────────── */
  function pickMime() {
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < list.length; i++) {
      try { if (!g.MediaRecorder.isTypeSupported || g.MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  function startMedia() {
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      st.stream = stream;
      var mime = pickMime();
      try { st.mr = new g.MediaRecorder(stream, mime ? { mimeType: mime } : {}); }
      catch (e) { st.mr = new g.MediaRecorder(stream); }
      st.chunks = [];
      st.mr.ondataavailable = function (e) { if (e.data && e.data.size) st.chunks.push(e.data); };
      st.mr.onstop = saveAudio;
      st.mr.start(1000);
    });
  }

  function stopMedia() {
    if (!st.mr) { releaseStream(); return; }
    try { st.mr.stop(); } catch (e) { st.mr = null; releaseStream(); }
  }

  function releaseStream() {
    if (st.stream) {
      try { st.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      st.stream = null;
    }
  }

  function saveAudio() {
    var mr = st.mr;
    st.mr = null;
    releaseStream();
    if (!st.chunks.length || !st.note) return;
    var mime = (mr && mr.mimeType) || 'audio/webm';
    var blob = new g.Blob(st.chunks, { type: mime });
    st.chunks = [];
    var dur = isFinite(st.dur) ? st.dur : 0;
    var id = st.note.id;
    DB.put('media', 'audio:' + id, blob).then(function () {
      if (!st.note || st.note.id !== id) return;
      st.note.audio = { mime: mime, size: blob.size, dur: Math.round(dur * 10) / 10, at: new Date().toISOString() };
      st.blob = blob;
      if (st.opts && st.opts.onSave) st.opts.onSave();
      loadAudio();
      refreshModes();
      U.toast('녹음 ' + clock(dur) + ' 저장 (이 기기)');
    });
  }

  /* ── 재생기 ─────────────────────────────────────────────────────────── */
  function durOf() {
    var d = st.audio ? st.audio.duration : 0;
    if (isFinite(d) && d > 0) return d;
    var saved = st.note && st.note.audio ? +st.note.audio.dur : 0;
    return (isFinite(saved) && saved > 0) ? saved : 0;
  }
  function curOf() {
    if (st.audio && isFinite(st.audio.currentTime)) return st.audio.currentTime;
    return 0;
  }
  function rate() {
    var b = U.$('.rate.on');
    return b ? +b.getAttribute('data-rate') : (st.audio ? st.audio.playbackRate : 1);
  }
  function setRate(r) {
    U.$$('.rate').forEach(function (b) { b.classList.toggle('on', +b.getAttribute('data-rate') === r); });
    if (st.audio) st.audio.playbackRate = r;
  }
  function paintPlay(on) {
    var b = $('#pPlay');
    if (b) { b.textContent = on ? '❚❚' : '▶'; b.setAttribute('aria-label', on ? '일시정지' : '재생'); }
  }

  function paintPlayer() {
    var box = $('#player');
    if (!box) return;
    var has = !!(st.note && st.note.audio);
    box.hidden = !has;
    if (!has) return;
    paintTime();
  }

  function paintTime() {
    var t = $('#pTime');
    if (t) t.textContent = clock(curOf()) + ' / ' + clock(durOf());
    var s = $('#pSeek');
    if (s) {
      var d = durOf();
      s.value = d ? Math.round((curOf() / d) * 1000) : 0;
    }
    var at = $('#recBmAt'); if (at) at.textContent = clock(bmPos());
  }

  function loadAudio() {
    if (!st.note) return;
    var id = st.note.id;
    if (!st.note.audio) {
      st.audio = null; st.blob = null;
      paintPlayer();
      return;
    }
    DB.get('media', 'audio:' + id).then(function (blob) {
      if (!st.note || st.note.id !== id) return;
      if (!blob) {
        /* 다른 기기에서 만든 기록이면 소리는 없다 */
        var info = $('#pInfo');
        if (info) info.textContent = '이 기기에 녹음 파일이 없습니다(소리는 기기 저장이라 다른 기기로 오지 않습니다).';
        paintPlayer();
        return;
      }
      st.blob = blob;
      if (st.url) { try { URL.revokeObjectURL(st.url); } catch (e) {} }
      st.url = URL.createObjectURL(blob);
      var wasPlaying = st.audio && !st.audio.paused;
      if (st.audio) { try { st.audio.pause(); } catch (e) {} }
      st.audio = new Audio(st.url);
      st.audio.preload = 'metadata';
      st.audio.playbackRate = rate();
      st.audio.addEventListener('loadedmetadata', paintTime);
      st.audio.addEventListener('durationchange', paintTime);
      st.audio.ontimeupdate = paintTime;
      st.audio.onended = function () {
        paintPlay(false);
        if (st.replaying) { st.replaying = false; stop(); }
      };
      if (wasPlaying) st.audio.play().catch(function () {});
      paintPlayer();
      refreshModes();
      var info = $('#pInfo');
      if (info && st.note.audio) {
        var sz = st.note.audio.size || blob.size || 0;
        info.textContent = '녹음 ' + clock(st.note.audio.dur || durOf()) + ' · ' +
          (sz > 1048576 ? (sz / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(sz / 1024)) + 'KB') +
          ' · 이 기기에만';
      }
    });
  }

  function togglePlay() {
    if (!st.audio) { U.toast('녹음 파일이 없습니다'); return; }
    if (st.audio.paused) {
      st.replaying = false;
      st.audio.playbackRate = rate();
      st.audio.play().then(function () { paintPlay(true); }, function () { U.toast('재생하지 못했습니다'); });
    } else {
      st.audio.pause();
      paintPlay(false);
    }
  }

  function seek(sec) {
    if (!st.audio) return;
    var d = durOf();
    st.audio.currentTime = U.clamp(curOf() + sec, 0, d || curOf() + sec);
    paintTime();
  }

  function downloadAudio() {
    if (!st.blob) { U.toast('내려받을 녹음이 없습니다'); return; }
    var ext = /mp4|m4a/.test(st.blob.type) ? 'm4a' : (/ogg/.test(st.blob.type) ? 'ogg' : 'webm');
    var base = (st.note.title || '녹음') + (st.note.date ? '_' + st.note.date : '');
    U.saveBlob(st.blob, U.fileNameSafe(base) + '.' + ext);
    U.toast('녹음 파일을 저장했습니다');
  }

  function startListenMode() {
    if (!st.note || !st.note.audio) { U.toast('먼저 녹음해 두어야 들으며 받아쓸 수 있습니다'); return; }
    if (st.running) { U.toast('지금 녹음·받아쓰기 중입니다. 먼저 멈춰 주세요'); return; }
    var c = caps();
    if (!c.stt) { U.toast(hintFor('stt', c)); return; }
    loadAudio();
    selectMode('listen', c, true);
    setTimeout(function () { if (!st.audio) { U.toast('녹음을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요'); return; } startRecFlow(); }, 350);
  }

  /* ── 받아쓰기 ───────────────────────────────────────────────────────── */
  var WEB_ERR = {
    'not-allowed': '마이크·음성인식 권한을 허용해 주세요.',
    'service-not-allowed': '이 브라우저에서는 음성인식을 쓸 수 없습니다. 크롬 최신 버전으로 열어 주세요.',
    'audio-capture': '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.',
    'network': '음성인식 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도합니다.',
    'language-not-supported': '한국어 음성인식을 쓸 수 없습니다.',
    'bad-grammar': '음성인식을 시작하지 못했습니다. 다시 시도해 주세요.',
    'aborted': ''
  };
  /* 안드로이드 오류 코드 — 9·12·13 만 정말 멈추는 오류 */
  var NATIVE_ERR = {
    1: '음성인식이 조용해서 잠시 멈췄습니다.', 2: '음성인식 서버에 연결하지 못했습니다.',
    3: '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.',
    4: '음성인식 서버에서 오류가 났습니다.', 5: '음성인식을 시작하지 못했습니다.',
    6: '음성인식이 조용해서 잠시 멈췄습니다.', 7: '말소리를 알아듣지 못했습니다.',
    8: '음성인식이 사용 중입니다. 잠시 뒤 다시 시작합니다.',
    9: '마이크 권한이 필요합니다. 설정 > 앱 > AI 보이스노트 > 권한에서 허용해 주세요.',
    10: '잠시 뒤 다시 시작합니다.', 11: '음성인식 연결이 끊겼습니다.',
    12: '이 기기에서 한국어 음성인식을 쓸 수 없습니다.',
    13: '한국어 음성인식 언어가 설치되어 있지 않습니다.',
    14: '말소리를 알아듣지 못했습니다.', 15: '너무 일찍 멈췄습니다.'
  };
  var NATIVE_FATAL = { 9: 1, 12: 1, 13: 1 };
  var NATIVE_NET = { 2: 1, 4: 1, 11: 1 };
  var NET_MSG = '🌐 인터넷 연결을 확인해 주세요. 연결되면 받아쓰기가 저절로 이어집니다.';

  function listenText() {
    if (st.mode === 'rec') return '● 녹음 중… 소리를 이 기기에 저장합니다.';
    return listeningText();
  }

  function paintListening() {
    if (!st.running || st.sttStop || st.sttFatal) return;
    if (st.statusOverride) { setStatus('listening', st.statusOverride); return; }
    setStatus('listening', listenText());
  }

  function setOverride(msg, ms) {
    st.statusOverride = msg || '';
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (msg && ms) st.overT = setTimeout(function () { st.statusOverride = ''; paintListening(); }, ms);
    paintListening();
  }

  function markHealthySoon() {
    if (st.okT) clearTimeout(st.okT);
    st.okT = setTimeout(function () {
      st.okT = null;
      st.netErrRun = 0; st.sttErrRun = 0; st.restarts = 0;
      if (st.running && !st.sttStop && !st.sttFatal) {
        st.lastErr = ''; st.statusOverride = '';
        if (st.overT) { clearTimeout(st.overT); st.overT = null; }
        paintListening();
      }
    }, 3000);
  }
  function stopHealthy() { if (st.okT) { clearTimeout(st.okT); st.okT = null; } }

  /* 실제로 다시 이어졌을 때 — 에러 배너를 즉시 지운다.
     세션이 새로 열린 것만으로는(연결이 아직 흔들리는 중) '연결 다시 잡는 중' 안내를
     지우지 않고, 실제로 글이 들어오거나 3초쯤 조용할 때 지운다. */
  function recovered(fromStart) {
    /* 5회 이상 이어진 네트워크 문제는 '새 세션이 열렸다'는 것만으로 지우지 않는다.
       실제로 글이 들어오거나 3초쯤 건강하면 그때 지운다. */
    if (fromStart && st.netErrRun >= 5) {
      st.lastErr = NET_MSG;
      setStatus('error', NET_MSG);
      return;
    }
    st.lastErr = '';
    if (!fromStart || !st.netErrRun) {
      st.statusOverride = '';
      if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    }
    paintListening();
  }

  function netFail() {
    st.netErrRun++;
    stopHealthy();
    st.lastErr = '';
    if (st.netErrRun >= 5) {
      st.lastErr = NET_MSG;
      setStatus('error', NET_MSG);
    } else {
      setOverride('🌐 연결 다시 잡는 중… (저절로 다시 연결합니다)', 0);
    }
  }

  function micFail(msg) {
    st.lastErr = msg || '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.';
    setStatus('error', st.lastErr);
  }

  function fatalErr(msg) {
    st.sttFatal = true;
    clearWatchdog(); stopHealthy();
    if (st.running) stop();
    st.lastErr = msg;
    setStatus('error', msg);
  }

  function restartDelay() {
    if (st.netErrRun > 0) return Math.min(2000, 400 * Math.pow(2, Math.min(3, st.netErrRun - 1)));
    if (st.sttErrRun > 2) return 500;
    return 140;
  }

  function scheduleRestart(fn) {
    st.restarts++;
    var wait = restartDelay();
    if (st.restarts >= 400) {          /* 아주 길게 붙였다 끊겼다 해도 멈추지 않는다 */
      st.restarts = 1;
      wait = 2500;
    }
    if (st.backoffT) clearTimeout(st.backoffT);
    st.backoffT = setTimeout(function () {
      st.backoffT = null;
      if (!st.sttStop && !st.sttFatal && st.running) fn();
    }, wait);
  }

  function startStt() {
    var c = caps();
    st.sttStop = false;
    st.sttFatal = false;
    st.netErrRun = 0;
    st.sttErrRun = 0;
    st.lastHeard = Date.now();
    if (c.stt === 'native') return startNativeStt();
    var SR = g.SpeechRecognition || g.webkitSpeechRecognition;
    if (!SR) {
      setStatus('error', '이 브라우저에서는 받아쓰기를 쓸 수 없습니다. 크롬(안드로이드)이나 전용 앱에서 쓰실 수 있어요.');
      return;
    }
    var sr = new SR();
    sr.lang = 'ko-KR';
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.onstart = function () {
      st.srActive = true;
      st.lastHeard = Date.now(); st.wdN = 0;
      if (st.sttStop) return;
      recovered(true);
      markHealthySoon();
    };
    sr.onaudiostart = function () {
      st.srActive = true;
      st.lastHeard = Date.now();
      if (!st.sttStop) paintListening();
    };
    sr.onspeechstart = function () { st.lastHeard = Date.now(); setLevel(65); };
    sr.onspeechend = function () { setLevel(0); };
    sr.onresult = function (e) {
      var inter = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) addFinal(r[0].transcript);
        else inter += r[0].transcript;
      }
      st.lastHeard = Date.now(); st.wdN = 0;
      st.interim = inter;
      recovered();
      st.restarts = 0; st.sttErrRun = 0;
      markHealthySoon();
      drawLive(inter);
    };
    sr.onerror = function (e) {
      if (st.sttStop) return;
      var err = (e && e.error) || '';
      st.sttErrRun++;
      st.lastHeard = Date.now();
      stopHealthy();
      if (err === 'aborted') return;
      if (err === 'no-speech') { paintListening(); return; }
      if (err === 'network') { netFail(); return; }
      if (err === 'audio-capture') { micFail(WEB_ERR['audio-capture']); return; }
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        fatalErr(WEB_ERR[err] || '마이크·음성인식 권한을 허용해 주세요.');
        return;
      }
      if (err === 'language-not-supported') {
        fatalErr('한국어 음성인식을 쓸 수 없습니다. 휴대폰의 음성인식 언어에 한국어를 추가해 주세요.');
        return;
      }
      paintListening();          /* 그 밖의 잠깐 오류는 조용히 다시 붙는다 */
    };
    sr.onend = function () {
      st.srActive = false;
      /* 끝나기 직전에 잡힌 임시 문장을 잃지 않게 확정한다 */
      if (st.interim) finalizeInterim();
      if (st.sttStop || st.sttFatal || !st.running) return;
      scheduleRestart(function () { try { sr.start(); } catch (e) {} });
    };
    st.sr = sr;
    try { sr.start(); } catch (e) {
      setStatus('error', '받아쓰기를 시작하지 못했습니다. 다시 시도해 주세요.');
    }
  }

  function stopStt() {
    /* 아직 final 이 안 된 임시 문장도 버리지 않고 노트로 넘긴다 */
    if (st.interim) finalizeInterim();
    st.sttStop = true;
    st.srActive = false;
    st.nativeLive = false;
    st.statusOverride = '';
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (st.backoffT) { clearTimeout(st.backoffT); st.backoffT = null; }
    stopHealthy();
    if (st.sr) {
      try { st.sr.stop(); } catch (e) {}
      try { st.sr.abort && st.sr.abort(); } catch (e) {}
      st.sr = null;
    }
    var b = appBridge();
    if (b && b.stopSpeech) { try { b.stopSpeech(); } catch (e) {} }
    setLevel(0);
  }

  function nativeErr(code, text) {
    var msg = text || NATIVE_ERR[code] || '';
    if (NATIVE_FATAL[code]) { fatalErr(msg); return; }
    if (NATIVE_NET[code]) { netFail(); return; }
    if (code === 3) { micFail(msg); return; }          /* 마이크 점유 — 안내만, 계속 다시 붙는다 */
    if (code === 8) { st.sttErrRun = Math.max(st.sttErrRun, 3); }
    paintListening();
  }

  function startNativeStt() {
    st.sttStop = false;
    st.nativeLive = false;
    g.__voiceNoteSpeech = function (payload) {
      var o = payload;
      if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return; } }
      if (!o || !o.type) return;
      if (o.type === 'start' || o.type === 'ready' || o.type === 'listening') {
        st.nativeLive = true;
        st.lastHeard = Date.now();
        if (!st.sttStop) { recovered(true); markHealthySoon(); }
        return;
      }
      if (o.type === 'partial') {
        st.nativeLive = true;
        st.lastHeard = Date.now(); st.wdN = 0;
        st.interim = o.text || '';
        recovered();
        st.restarts = 0; st.sttErrRun = 0;
        markHealthySoon();
        drawLive(o.text || '');
      } else if (o.type === 'final') {
        st.nativeLive = true;
        st.lastHeard = Date.now(); st.wdN = 0;
        recovered();
        st.restarts = 0; st.sttErrRun = 0;
        markHealthySoon();
        addFinal(o.text || '');
        drawLive('');
      } else if (o.type === 'level') {
        var v = +o.text;
        st.lastHeard = Date.now();
        setLevel(isFinite(v) ? Math.round(Math.max(0, Math.min(1, (v + 2) / 12)) * 100) : 0);
      } else if (o.type === 'error') {
        if (st.sttStop) return;
        st.lastHeard = Date.now();
        stopHealthy();
        nativeErr(+o.code || 0, o.text);
      } else if (o.type === 'end') {
        st.nativeLive = false;
        /* 세션이 끝나며 남은 임시 문장을 버리지 않는다 */
        if (st.interim) finalizeInterim();
        if (st.sttStop || st.sttFatal || !st.running) return;
        scheduleRestart(function () {
          try { appBridge().startSpeech(); st.nativeLive = true; } catch (e) {}
        });
      }
    };
    try { appBridge().startSpeech(); st.nativeLive = true; } catch (e) {
      setStatus('error', '음성인식을 시작하지 못했습니다. 앱을 다시 열어 보세요.');
    }
  }

  function drawLive(interim) {
    var b = $('#recLive');
    if (!b) return;
    var f = st.finals ? U.esc(st.finals).replace(/\n/g, '<br>') : '';
    var t = interim ? '<span class="itm">' + U.esc(interim) + '</span>' : '';
    if (!f && !t) { paintLive(''); return; }
    b.innerHTML = f + (t ? (f ? ' ' : '') + t : '');
    b.scrollTop = b.scrollHeight;
    updateAttach(); /* 아직 안 넣은 마지막 말도 바로 알려 준다 */
  }

  /* 확정된 문장 → 앱(노트)으로 넘긴다 — 말한 그대로, 흐름을 끊지 않고 */
  function addFinal(txt, fromInterim) {
    txt = cleanTxt(txt);
    if (!txt) return;
    var now = Date.now();
    var last = st.segs.length ? st.segs[st.segs.length - 1] : null;

    /* 재연결 직전에 확정한 임시 문장이 final 로 또 들어오는 중복을 막는다 */
    if (last && st.lastSegFromInterim && (now - st.lastSegAt) < 12000) {
      if (txt === last.t) { st.interim = ''; st.lastHeard = now; drawLive(''); return; }
      if (txt.length > last.t.length && txt.indexOf(last.t) === 0) {
        replaceTail(last, txt);
        st.interim = '';
        st.lastHeard = now;
        drawLive('');
        return;
      }
    }

    var nl = nlFor(now);
    var seg = { t: txt, nl: nl, applied: true };
    st.segs.push(seg);
    st.lastFinalAt = now; st.lastSegAt = now;
    st.lastSegFromInterim = !!fromInterim;
    st.interim = '';
    buildFinals();
    if (st.opts && st.opts.onText) st.opts.onText(txt, nl, '');
    updateAttach();
    drawLive('');
  }

  function replaceTail(seg, txt) {
    var old = seg.t;
    seg.t = txt;
    st.lastSegAt = Date.now();
    st.lastSegFromInterim = false;
    buildFinals();
    if (st.opts && st.opts.onText) st.opts.onText(txt, seg.nl, old);
    updateAttach();
  }

  /* 임시(interim) 문장을 확정해 노트로 넘긴다 — 세션이 끊겨도 마지막 말이 남는다 */
  function finalizeInterim() {
    var t = cleanTxt(st.interim);
    st.interim = '';
    if (!t) { updateAttach(); return; }
    addFinal(t, true);
    drawLive('');
  }

  /* ── 지킴이 ────────────────────────────────────────────────────────────
     살아 있는 세션은 건드리지 않는다. 엔진이 정말 죽었을 때만 조용히 다시 붙인다. */
  function clearWatchdog() { if (st.wd) { clearTimeout(st.wd); st.wd = null; } }
  function armWatchdog() {
    clearWatchdog();
    if (!st.running) return;
    st.lastHeard = Date.now();
    st.wd = setTimeout(watchdog, WD_TICK);
  }
  function watchdog() {
    st.wd = null;
    if (!st.running || st.sttStop || st.sttFatal || st.mode === 'rec') return;
    st.wd = setTimeout(watchdog, WD_TICK);
    var silent = Date.now() - (st.lastHeard || 0);
    if (silent < WD_SILENT) return;
    if (st.srActive) return;
    if (st.nativeLive && silent < WD_LIVE) return;
    if (Date.now() - (st.nudgeAt || 0) < 15000) return;
    st.nudgeAt = Date.now();
    st.lastHeard = Date.now();
    var b = appBridge();
    if (st.sr) { try { st.sr.start(); } catch (e) {} }
    else if (b && b.startSpeech) { try { b.startSpeech(); st.nativeLive = true; } catch (e) {} }
  }

  function onVisible() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!st.running || st.sttStop || st.sttFatal || st.mode === 'rec') return;
    st.lastHeard = 0;
    clearWatchdog();
    st.wd = setTimeout(watchdog, 900);
  }

  /* ── 🔖 북마크 ───────────────────────────────────────────────────────── */
  function bmPos() {
    if (st.running) return st.dur || 0;
    return curOf();
  }
  function startBookmark() {
    if (!st.note) return;
    st.pendingBmT = bmPos();
    var box = $('#recBmEdit');
    if (!box) return;
    if (!box.hidden) { saveBookmark(); return; }
    box.hidden = false;
    var t = $('#recBmT'); if (t) t.textContent = clock(st.pendingBmT);
    var m = $('#recBmMemo');
    if (m) { m.value = ''; try { m.focus(); } catch (e) {} }
  }
  function hideBmEdit() {
    var box = $('#recBmEdit');
    if (box) box.hidden = true;
  }
  function saveBookmark() {
    if (!st.note) return;
    var m = $('#recBmMemo');
    var memo = m ? m.value : '';
    hideBmEdit();
    st.note.bookmarks = Clova.addBookmark(st.note.bookmarks, st.pendingBmT, memo);
    if (st.opts && st.opts.onSave) st.opts.onSave();
    paintBookmarks();
    U.toast('🔖 ' + clock(st.pendingBmT) + (memo ? ' · ' + memo : '') + ' 북마크');
  }
  function paintBookmarks() {
    var box = $('#recBms');
    if (!box) return;
    var list = (st.note && Array.isArray(st.note.bookmarks)) ? st.note.bookmarks : [];
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="bm-head">🔖 북마크 ' + list.length + '개</div>' +
      list.map(function (b, i) {
        return '<div class="bm-row">' +
          '<button class="go" data-i="' + i + '">' + clock(b.t) + '</button>' +
          '<span class="memo" data-i="' + i + '">' + U.esc(b.memo || '(메모 없음)') + '</span>' +
          '<button class="del" data-i="' + i + '" aria-label="북마크 지우기">✕</button></div>';
      }).join('');
    U.$$('.go,.memo', box).forEach(function (el) {
      el.onclick = function () { jump(+el.getAttribute('data-i')); };
    });
    U.$$('.del', box).forEach(function (el) {
      el.onclick = function (e) {
        e.stopPropagation();
        st.note.bookmarks = Clova.removeBookmark(st.note.bookmarks, +el.getAttribute('data-i'));
        if (st.opts && st.opts.onSave) st.opts.onSave();
        paintBookmarks();
      };
    });
  }
  function jump(i) {
    var list = (st.note && st.note.bookmarks) || [];
    var b = list[i];
    if (!b) return;
    if (!st.audio) {
      if (!st.note.audio) { U.toast('이 녹음에 소리 파일이 없습니다'); return; }
      loadAudio();
      U.toast('녹음을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요');
      return;
    }
    try {
      st.audio.currentTime = Math.max(0, +b.t || 0);
      st.audio.playbackRate = rate();
      st.audio.play().catch(function () {});
      paintPlay(true);
      paintTime();
      U.toast('🔖 ' + clock(b.t) + ' 로 이동');
    } catch (e) { U.toast('그 위치로 이동하지 못했습니다'); }
  }

  function isRecording() { return st.running; }
  function currentTime() { return bmPos(); }

  g.Rec = {
    bind: bind, unbind: unbind, caps: caps,
    updateAttach: updateAttach, finalizeInterim: finalizeInterim,
    isRecording: isRecording, start: startRecFlow, stop: stop,
    setMode: function (m) { selectMode(m, caps(), true); },
    refreshModes: refreshModes,
    mode: function () { return st.mode; },
    paintBookmarks: paintBookmarks, paintPlayer: paintPlayer,
    loadAudio: loadAudio, position: currentTime
  };
})(window);
