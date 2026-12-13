/* ===== 스마트 악보 뷰어 · 자동 넘김 ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;

  var S = {
    open: false,
    score: null,
    ann: null,
    pdfDoc: null,
    urls: {},
    pageEls: [],
    pageCount: 0,
    cur: 0,
    mode: 'fit',
    auto: 'off',
    autoTimer: null,
    raf: null,
    queue: null,
    wake: null,
    invert: false,
    micTap: null,
    micRaf: null,
    micCount: 0,
    beatsTarget: 16,
    bpmTimerFn: null,
    scrollRaf: null,
    lastAutoTurn: 0,
    starting: false
  };

  /* ---------- 준비 ---------- */
  function pagesOf(score) {
    var n = score.pageCount || (score.pages ? score.pages.length : 1);
    var out = [];
    for (var i = 0; i < n; i++) out.push(i < (score.pages || []).length ? score.pages[i] : { type: 'pdf', n: i + 1 });
    return out;
  }

  function arrange() {
    var el = $('#vwPages');
    el.className = 'vw-pages ' + (S.mode === 'scroll' ? 'scroll' : S.mode === 'spread' ? 'spread' : 'fit') + (S.invert ? ' invert' : '');
    S.pageEls.forEach(function (w, i) { w.classList.remove('show'); });
    if (S.mode === 'scroll') {
      S.pageEls.forEach(function (w) { w.classList.add('show'); });
      renderRange(0, S.pageCount - 1);
    } else if (S.mode === 'spread') {
      [S.cur, S.cur + 1].forEach(function (i) {
        if (i >= 0 && i < S.pageCount) S.pageEls[i].classList.add('show');
      });
      renderRange(S.cur, Math.min(S.cur + 1, S.pageCount - 1));
    } else {
      if (S.pageEls[S.cur]) S.pageEls[S.cur].classList.add('show');
      renderRange(S.cur, Math.min(S.cur + 1, S.pageCount - 1));
    }
    setTimeout(function () { layoutVisible(); if (S.ann) S.ann.resizeAll(); }, 60);
  }

  function layoutPage(i) {
    var wrap = S.pageEls[i];
    if (!wrap) return;
    var inner = wrap.querySelector('.page-inner');
    var img = wrap.querySelector('.page-img');
    if (!inner || !img || !img.naturalWidth) return;
    var stage = $('#vwStage');
    var availW = stage.clientWidth;
    var availH = stage.clientHeight;
    var ar = img.naturalWidth / img.naturalHeight;
    if (S.mode === 'scroll') {
      var w = Math.min(availW - 8, 1400);
      inner.style.width = Math.round(w) + 'px';
      inner.style.height = 'auto';
      img.style.width = '100%';
      img.style.height = 'auto';
    } else {
      var maxW = (S.mode === 'spread' ? (availW - 10) / 2 : availW - 14);
      var maxH = availH - 10;
      var w2 = maxW;
      var h2 = w2 / ar;
      if (h2 > maxH) { h2 = maxH; w2 = h2 * ar; }
      inner.style.width = Math.round(w2) + 'px';
      inner.style.height = Math.round(h2) + 'px';
      img.style.width = '100%';
      img.style.height = '100%';
    }
    if (S.ann) S.ann.resize(i);
  }

  function layoutVisible() {
    if (S.mode === 'scroll') {
      S.pageEls.forEach(function (w, i) { if (w.dataset.ready === '1') layoutPage(i); });
    } else {
      if (S.pageEls[S.cur]) layoutPage(S.cur);
      if (S.mode === 'spread' && S.pageEls[S.cur + 1]) layoutPage(S.cur + 1);
    }
  }

  function renderRange(a, b) {
    for (var i = a; i <= b; i++) renderPage(i);
  }

  function renderPage(i) {
    var wrap = S.pageEls[i];
    if (!wrap || wrap.dataset.ready === '1' || wrap.dataset.busy === '1') return Promise.resolve();
    wrap.dataset.busy = '1';
    var img = wrap.querySelector('.page-img');
    var src;
    var page = S.score.pages && S.score.pages[i];
    var job;
    if (page && page.type === 'image' && page.blob) {
      if (!S.urls[i]) S.urls[i] = URL.createObjectURL(page.blob);
      job = Promise.resolve(S.urls[i]);
    } else if (S.pdfDoc) {
      job = S.pdfDoc.page(i + 1).then(function (r) {
        S.urls[i] = r.url;
        return r.url;
      });
    } else {
      job = Promise.reject(new Error('쪽을 준비할 수 없어요'));
    }
    return job.then(function (url) {
      return new Promise(function (resolve) {
        img.onload = function () {
          wrap.dataset.ready = '1';
          wrap.dataset.busy = '0';
          var ld = wrap.querySelector('.page-load');
          if (ld) ld.remove();
          layoutPage(i);
          if (S.ann) {
            var cv = wrap.querySelector('.page-pen');
            S.ann.attach(i, cv);
          }
          resolve();
        };
        img.onerror = function () {
          wrap.dataset.busy = '0';
          var ld = wrap.querySelector('.page-load');
          if (ld) ld.textContent = '이 쪽을 열 수 없어요';
          resolve();
        };
        img.src = url;
      });
    }).catch(function (e) {
      wrap.dataset.busy = '0';
      console.warn('page render', i, e);
    });
  }

  function setMeta() {
    var sc = S.score;
    if (!sc) return;
    $('#vwTitle').textContent = sc.title || '악보';
    var bits = [];
    if (sc.composer) bits.push(sc.composer);
    if (sc.key) bits.push(sc.key + ' key');
    if (sc.bpm) bits.push('♩=' + sc.bpm);
    if (S.queue) bits.push('콘티 ' + (S.queue.index + 1) + '/' + S.queue.ids.length + ' · ' + S.queue.name);
    $('#vwMeta').textContent = bits.join(' · ');
    $('#vwFav').textContent = sc.favorite ? '★' : '☆';
    $('#vwFav').classList.toggle('on', !!sc.favorite);
  }

  function updateBar() {
    var shown = S.mode === 'spread' ? Math.min(2, S.pageCount - S.cur) : 1;
    var label = (S.cur + 1) + (shown > 1 ? '–' + (S.cur + shown) : '') + ' / ' + S.pageCount;
    $('#vwPageBtn').textContent = label;
    $('#vwModeBtn').textContent = S.mode === 'fit' ? '1쪽' : S.mode === 'spread' ? '2쪽' : '↕ 스크롤';
    $('#vwAutoBtn').classList.toggle('on', S.auto !== 'off');
    $('#vwAutoBtn').textContent = S.auto === 'off' ? '자동' : (S.auto === 'mic' ? '🎙' : S.auto === 'bpm' ? '⏱' : '🦶');
    $('#vwWakeBtn').classList.toggle('on', !!S.wake);
    $('#vwPenBtn').classList.toggle('on', !!S.ann && S.ann.enabled);
    if (S.ann) S.ann.lastPage = S.cur;
  }

  function vwToast(msg, ms) {
    var t = $('#vwToast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('on'); }, ms || 1600);
  }

  /* ---------- 열기 / 닫기 ---------- */
  var _lastPdf = null;
  function buildPages() {
    var box = $('#vwPages');
    box.innerHTML = '';
    S.pageEls = [];
    if (S.ann) { try { S.ann.flushAll(); S.ann.destroy(); } catch (e) {} }
    S.ann = new MS.Annotator({
      scoreId: S.score.id,
      onChange: function () { if (S.ann) S.ann.lastPage = S.cur; }
    });
    S.ann.load().then(function () {
      Object.keys(S.ann.canvases).forEach(function (p) { S.ann.redraw(+p); });
    });
    $('#viewer').classList.remove('annotating');
    $('#vwPenBar').hidden = true;
    setPenEnabled(false);
    for (var i = 0; i < S.pageCount; i++) {
      var w = document.createElement('div');
      w.className = 'page-wrap';
      w.dataset.i = i;
      w.innerHTML =
        '<div class="page-inner">' +
        '<img class="page-img" alt="' + MS.esc(S.score.title || '악보') + ' ' + (i + 1) + '쪽">' +
        '<canvas class="page-pen"></canvas>' +
        '<span class="page-num">' + (i + 1) + '</span>' +
        '</div>' +
        '<div class="page-load">' + (i + 1) + '쪽 준비 중…</div>';
      box.appendChild(w);
      S.pageEls.push(w);
    }
    var sc = $('#vwScroll');
    sc.scrollTop = 0;
  }

  function goTo(i, smooth) {
    if (!S.open) return;
    var step = (S.mode === 'spread' && !smooth) ? 2 : 1;
    var max = S.pageCount - 1;
    i = MS.clamp(i, 0, max);
    if (S.mode === 'spread' && !smooth) i = MS.clamp(i - (i % 2), 0, max);
    if (i === S.cur) { updateBar(); return; }
    S.cur = i;
    if (S.ann) { S.ann.flush(S.ann.lastPage); S.ann.lastPage = i; }
    if (S.mode === 'scroll') {
      var el = S.pageEls[i];
      if (el) $('#vwScroll').scrollTo({ top: el.offsetTop - 6, behavior: 'smooth' });
    }
    arrange();
    updateBar();
    saveLastPage();
  }

  function next() {
    if (!S.open) return;
    var step = S.mode === 'spread' ? 2 : 1;
    if (S.cur + step > S.pageCount - 1) {
      if (S.queue && S.queue.index + 1 < S.queue.ids.length) {
        var q = S.queue;
        var nx = { name: q.name, ids: q.ids, index: q.index + 1 };
        MS.toast('다음 곡으로 넘어가요');
        open(q.ids[q.index + 1], { queue: nx });
        return;
      }
      vwToast(S.queue ? '콘티 마지막 곡이에요' : (S.pageCount === 1 ? '한 쪽짜리 악보예요' : '마지막 쪽이에요'));
      return;
    }
    goTo(S.cur + step);
    armBpm();
    S.lastAutoTurn = Date.now();
  }

  function prev() {
    if (!S.open) return;
    var step = S.mode === 'spread' ? 2 : 1;
    if (S.cur - step < 0) { vwToast('첫 쪽이에요'); return; }
    goTo(S.cur - step);
    armBpm();
  }

  function saveLastPage() {
    if (!S.score) return;
    S.score.lastPage = S.cur;
    S.score.lastOpened = Date.now();
    MS.pos.set(S.score.id, S.cur);
  }

  function closeViewer(silent) {
    if (!S.open) return;
    try { stopAuto(); } catch (e) {}
    releaseWake();
    if (MS.practice) MS.practice.end(S.score && S.score.id);
    if (S.ann) { S.ann.setEnabled(false); S.ann.flushAll(); S.ann.destroy(); }
    saveLastPage();
    $('#vwAutoBar').hidden = true;
    if (silent !== true) {
      $('#viewer').hidden = true;
      $('#viewer').setAttribute('aria-hidden', 'true');
      document.body.classList.remove('viewing');
      $('#viewer').classList.remove('annotating', 'zones');
    }
    S.open = false;
    if (S.pdfDoc) { try { S.pdfDoc.close(); } catch (e) {} }
    S.pdfDoc = null;
    Object.keys(S.urls).forEach(function (k) {
      var u = S.urls[k];
      if (u && u.indexOf('blob:') === 0) { try { URL.revokeObjectURL(u); } catch (e) {} }
    });
    S.urls = {};
    S.pageEls = [];
    S.score = null;
    S.ann = null;
    S.queue = null;
    if (MS.library) MS.library.refresh();
  }

  /* ---------- 화면 꺼짐 방지 ---------- */
  function requestWake(silent) {
    if (!('wakeLock' in navigator)) { if (!silent) vwToast('이 브라우저는 화면 꺼짐 방지를 지원하지 않아요'); return; }
    navigator.wakeLock.request('screen').then(function (s) {
      S.wake = s;
      s.addEventListener('release', function () { S.wake = null; updateBar(); });
      updateBar();
    }).catch(function () {
      S.wake = null;
      updateBar();
      if (!silent) vwToast('화면 꺼짐 방지를 켤 수 없어요');
    });
  }
  function releaseWake() {
    if (S.wake) { try { S.wake.release(); } catch (e) {} S.wake = null; }
  }

  /* ---------- 보기 모드 ---------- */
  function cycleMode() {
    S.mode = S.mode === 'fit' ? 'spread' : S.mode === 'spread' ? 'scroll' : 'fit';
    MS.saveSettings({ viewMode: S.mode });
    if (S.mode === 'spread' && S.cur % 2 === 1) S.cur -= 1;
    arrange();
    if (S.mode === 'scroll') {
      setTimeout(function () {
        var el = S.pageEls[S.cur];
        if (el) $('#vwScroll').scrollTo({ top: el.offsetTop - 6, behavior: 'auto' });
      }, 80);
    }
    updateBar();
    if (S.auto === 'bpm') armBpm();
    vwToast(S.mode === 'fit' ? '한 쪽씩 보기' : S.mode === 'spread' ? (window.innerHeight > window.innerWidth ? '두 쪽 펼쳐 보기 · 가로로 돌리면 더 커요' : '두 쪽 펼쳐 보기') : '세로 스크롤');
  }

  /* ---------- 필기 ---------- */
  function setPenEnabled(on) {
    if (!S.ann) return;
    S.ann.setEnabled(on);
    $('#viewer').classList.toggle('annotating', !!on);
    $('#vwPenBar').hidden = !on;
    $('#viewer').classList.toggle('pen-open', !!on);
    $('#vwPenBtn').classList.toggle('on', !!on);
    if (on) {
      S.ann.lastPage = S.cur;
      S.ann.resizeAll();
      $('#viewer').classList.remove('zones');
    }
    updateBar();
  }

  function buildPenBar() {
    var colors = $('#penColors');
    if (!colors.dataset.done) {
      colors.innerHTML = MS.PEN_COLORS.map(function (c, i) {
        return '<button class="pc' + (i === 0 ? ' on' : '') + '" data-color="' + c + '" style="background:' + c + '" aria-label="색"></button>';
      }).join('');
      colors.dataset.done = '1';
    }
  }

  function bindPenBar() {
    buildPenBar();
    $('#penColors').addEventListener('click', function (e) {
      var b = e.target.closest('[data-color]');
      if (!b) return;
      MS.$$('#penColors .pc').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      if (S.ann) S.ann.color = b.dataset.color;
    });
    MS.$$('#vwPenBar .pb[data-pen]').forEach(function (b) {
      b.addEventListener('click', function () {
        MS.$$('#vwPenBar .pb[data-pen]').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        if (S.ann) S.ann.tool = b.dataset.pen;
        if (b.dataset.pen === 'text') vwToast('악보를 눌러 메모를 넣어요');
      });
    });
    MS.$$('#penSizes .ps').forEach(function (b) {
      b.addEventListener('click', function () {
        MS.$$('#penSizes .ps').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        if (S.ann) S.ann.size = +b.dataset.size;
      });
    });
    $('#penDone').addEventListener('click', function () { setPenEnabled(false); });
    $('#penUndo').addEventListener('click', function () {
      if (!S.ann) return;
      S.ann.lastPage = S.cur;
      if (!S.ann.undo()) vwToast('되돌릴 필기가 없어요');
    });
    $('#penClear').addEventListener('click', function () {
      if (!S.ann) return;
      MS.ui.confirm('이 쪽에 쓴 필기를 모두 지울까요?', { danger: true, ok: '지우기' }).then(function (ok) {
        if (ok) { S.ann.lastPage = S.cur; S.ann.clearPage(S.cur); }
      });
    });
  }

  /* ---------- 자동 넘김 ---------- */
  function openAutoPanel() {
    var bar = $('#vwAutoBar');
    bar.hidden = !bar.hidden;
    if (bar.hidden) return;
    renderAutoOpts();
    if (S.auto !== 'off') startAuto(S.auto);
  }

  function renderAutoOpts() {
    var mode = S.auto;
    var s = MS.settings();
    var box = $('#autoOpts');
    MS.$$('#vwAutoBar .auto-modes button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.automode === mode);
    });
    $('#autoLive').hidden = mode !== 'mic';
    if (mode === 'mic') {
      box.innerHTML =
        '<label>감도 <input type="range" id="micSens" min="1" max="10" step="1" value="' + s.micSensitivity + '"></label>' +
        '<label>한 쪽당 <input type="number" id="micBeats" min="2" max="64" step="1" value="' + s.micBeats + '"> 소리</label>' +
        '<button class="pb" id="micRestart">다시 듣기</button>';
      $('#micSens').addEventListener('input', function () {
        MS.saveSettings({ micSensitivity: +this.value });
      });
      $('#micBeats').addEventListener('change', function () {
        var v = MS.clamp(+this.value || 16, 2, 64);
        this.value = v;
        S.beatsTarget = v;
        S.micCount = 0;
        MS.saveSettings({ micBeats: v });
        updateMicLive();
      });
      $('#micRestart').addEventListener('click', function () {
        S.micCount = 0; updateMicLive(); vwToast('다시 듣고 있어요');
      });
      S.beatsTarget = s.micBeats || 16;
      updateMicLive();
    } else if (mode === 'bpm') {
      box.innerHTML =
        '<label>BPM <input type="number" id="autoBpm" min="30" max="240" step="1" value="' + (S.score.bpm || s.bpm) + '"></label>' +
        '<label>박자 <select id="autoBeats">' +
        [2, 3, 4, 6].map(function (n) { return '<option value="' + n + '"' + ((S.score.beatsPerBar || s.beatsPerBar) === n ? ' selected' : '') + '>' + n + '/4</option>'; }).join('') +
        '</select></label>' +
        '<label>한 쪽당 <input type="number" id="autoBars" min="1" max="32" step="1" value="' + s.barsPerPage + '"> 마디</label>' +
        '<label>속도 <input type="range" id="autoSpeed" min="0.5" max="2" step="0.1" value="' + s.scrollSpeed + '"></label>' +
        '<span id="autoEta"></span>';
      ['autoBpm', 'autoBeats', 'autoBars'].forEach(function (id) {
        $('#' + id).addEventListener('change', function () {
          readBpmOpts();
          if (S.auto === 'bpm') startAuto('bpm');
        });
      });
      var sp = $('#autoSpeed');
      sp.addEventListener('input', function () { MS.saveSettings({ scrollSpeed: +this.value }); });
      readBpmOpts();
      showEta();
    } else if (mode === 'pedal') {
      box.innerHTML = '<span>화면 <b>왼쪽·오른쪽</b>을 누르거나, 블루투스 페달·키보드 <b>← → · PageUp/Down · Space</b> 로 넘기세요.</span>';
      $('#viewer').classList.add('zones');
    } else {
      box.innerHTML = '<span>자동 넘김을 쓰려면 위에서 방식을 골라 주세요. 손으로 넘길 때는 화면을 좌우로 밀어도 돼요.</span>';
      $('#viewer').classList.remove('zones');
    }
  }

  function readBpmOpts() {
    var bpm = MS.clamp(+$('#autoBpm').value || 84, 30, 240);
    var beats = +$('#autoBeats').value || 4;
    var bars = MS.clamp(+$('#autoBars').value || 4, 1, 32);
    MS.saveSettings({ bpm: bpm, beatsPerBar: beats, barsPerPage: bars });
    if (S.score) { S.score.bpm = bpm; S.score.beatsPerBar = beats; }
  }

  function pageDuration() {
    var s = MS.settings();
    var bpm = MS.clamp(+((S.score && S.score.bpm) || s.bpm), 30, 240);
    var beats = +(S.score && S.score.beatsPerBar) || s.beatsPerBar || 4;
    var bars = s.barsPerPage || 4;
    return (bars * beats * 60) / bpm;
  }

  function showEta() {
    var el = $('#autoEta');
    if (!el) return;
    var d = pageDuration();
    el.innerHTML = '한 쪽 <b>' + d.toFixed(1) + '초</b>';
  }

  function startAuto(mode) {
    stopAuto(true);
    S.auto = mode;
    $('#viewer').classList.toggle('zones', mode === 'pedal');
    if (mode === 'off') { updateBar(); renderAutoOpts(); return; }
    updateBar();
    renderAutoOpts();
    if (mode === 'mic') startMicTurn();
    if (mode === 'bpm') { armBpm(); if (S.mode === 'scroll') startScrollAuto(); }
    if (mode === 'pedal') vwToast('좌우를 누르거나 페달로 넘기세요');
  }

  function stopAuto(keepPanel) {
    S.auto = 'off';
    clearTimeout(S.autoTimer);
    S.autoTimer = null;
    cancelAnimationFrame(S.micRaf);
    S.micRaf = null;
    cancelAnimationFrame(S.scrollRaf);
    S.scrollRaf = null;
    if (S.micTap) { try { S.micTap.stop(); } catch (e) {} S.micTap = null; }
    if (keepPanel !== true) $('#autoLive').hidden = true;
    $('#viewer').classList.remove('zones');
    if (!keepPanel) updateBar();
    else updateBar();
  }

  function armBpm() {
    clearTimeout(S.autoTimer);
    if (S.auto !== 'bpm') return;
    if (S.mode === 'scroll') return;   /* 스크롤은 rAF 로 처리 */
    var d = pageDuration() * 1000;
    S.autoTimer = setTimeout(function () {
      if (S.auto !== 'bpm') return;
      if (S.cur >= S.pageCount - 1) {
        if (S.queue && S.queue.index + 1 < S.queue.ids.length) { next(); return; }
        vwToast('마지막 쪽 — 자동 넘김을 멈췄어요');
        stopAuto(true);
        renderAutoOpts();
        return;
      }
      goTo(S.cur + (S.mode === 'spread' ? 2 : 1));
      armBpm();
    }, d);
  }

  function startScrollAuto() {
    cancelAnimationFrame(S.scrollRaf);
    var last = performance.now();
    var sc = $('#vwScroll');
    function loop(now) {
      if (S.auto !== 'bpm' || S.mode !== 'scroll') return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      var pageH = S.pageEls[0] ? S.pageEls[0].getBoundingClientRect().height : 600;
      var speed = (pageH / Math.max(2, pageDuration())) * (MS.settings().scrollSpeed || 1);
      sc.scrollTop += speed * dt;
      /* 현재 보이는 쪽 표시 */
      var mid = sc.scrollTop + sc.clientHeight / 2;
      var idx = 0;
      for (var i = 0; i < S.pageEls.length; i++) {
        if (S.pageEls[i].offsetTop <= mid) idx = i;
      }
      if (idx !== S.cur) { S.cur = idx; updateBar(); }
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) {
        vwToast('끝까지 넘겼어요');
        stopAuto(true);
        renderAutoOpts();
        return;
      }
      S.scrollRaf = requestAnimationFrame(loop);
    }
    S.scrollRaf = requestAnimationFrame(loop);
  }

  function updateMicLive() {
    var c = $('#autoCount');
    if (c) c.textContent = S.micCount + ' / ' + (S.beatsTarget || 16);
  }

  function startMicTurn() {
    var s = MS.settings();
    S.beatsTarget = s.micBeats || 16;
    S.micCount = 0;
    updateMicLive();
    if (!MS.mic.available()) { vwToast('이 브라우저에서는 마이크를 쓸 수 없어요'); return; }
    MS.mic.tap().then(function (tap) {
      if (S.auto !== 'mic') { tap.stop(); return; }
      S.micTap = tap;
      var an = tap.analyser;
      var buf = new Float32Array(an.fftSize);
      var noise = 0.004;
      var last = 0;
      var meter = $('#autoMeter');
      function loop() {
        if (S.auto !== 'mic') return;
        an.getFloatTimeDomainData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        var rms = Math.sqrt(sum / buf.length);
        var sens = MS.settings().micSensitivity || 5;
        var th = 0.058 - (sens - 1) * 0.0058;   /* 민감할수록 낮은 문턱 */
        if (meter) meter.style.width = Math.min(100, rms * 1800) + '%';
        var now = performance.now();
        if (rms > Math.max(th, noise * 2.2) && now - last > 130) {
          last = now;
          S.micCount++;
          updateMicLive();
          if (S.micCount >= (S.beatsTarget || 16)) {
            S.micCount = 0;
            updateMicLive();
            if (S.cur >= S.pageCount - 1) {
              vwToast('마지막 쪽이에요');
              if (S.queue && S.queue.index + 1 < S.queue.ids.length) next();
            } else {
              next();
              vwToast('연주 소리에 맞춰 넘겼어요');
            }
          }
        } else if (rms < th * 0.6) {
          noise = noise * 0.97 + rms * 0.03;
        }
        S.micRaf = requestAnimationFrame(loop);
      }
      S.micRaf = requestAnimationFrame(loop);
      vwToast('🎙 연주 소리를 듣고 있어요');
    }).catch(function (e) {
      vwToast(e.message || '마이크를 열 수 없어요');
      S.auto = 'off';
      renderAutoOpts();
    });
  }

  /* ---------- 메뉴 ---------- */
  function openMenu() {
    var sc = S.score;
    if (!sc) return;
    var html =
      '<div class="sheet-list">' +
      '<button class="sheet-item" data-act="info"><span class="si">ℹ️</span>악보 정보 고치기</button>' +
      '<button class="sheet-item" data-act="pages"><span class="si">📄</span>쪽 골라 보기</button>' +
      '<button class="sheet-item" data-act="metro"><span class="si">🥁</span>메트로놈</button>' +
      '<button class="sheet-item" data-act="tuner"><span class="si">🎹</span>실시간 튜너</button>' +
      '<button class="sheet-item" data-act="transpose"><span class="si">🔁</span>이조 도우미</button>' +
      '<button class="sheet-item" data-act="setlist"><span class="si">📋</span>셋리스트에 담기</button>' +
      '<button class="sheet-item" data-act="invert"><span class="si">🌙</span>' + (S.invert ? '색 반전 끄기' : '색 반전 (어두운 무대)') + '</button>' +
      '<button class="sheet-item" data-act="clearpen"><span class="si">🧽</span>이 악보 필기 모두 지우기</button>' +
      '<button class="sheet-item danger" data-act="delete"><span class="si">🗑</span>악보 지우기</button>' +
      '</div>';
    MS.ui.openSheet(sc.title || '악보', html, function (body) {
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-act]');
        if (!b) return;
        var act = b.dataset.act;
        MS.ui.closeSheet();
        if (act === 'info') { MS.library.editInfo(sc.id); }
        else if (act === 'pages') { pagePicker(); }
        else if (act === 'metro') { MS.tools.openMetronome(); }
        else if (act === 'tuner') { MS.tools.openTuner(); }
        else if (act === 'transpose') { MS.tools.openTranspose(); }
        else if (act === 'setlist') { MS.setlist.pickToAdd(sc.id); }
        else if (act === 'invert') { toggleInvert(); }
        else if (act === 'clearpen') { clearAllPen(); }
        else if (act === 'delete') { MS.library.remove(sc.id, function () { closeViewer(); }); }
      });
    });
  }

  function toggleInvert() {
    S.invert = !S.invert;
    MS.saveSettings({ invert: S.invert });
    arrange();
    vwToast(S.invert ? '어두운 무대용으로 색을 반전했어요' : '원래 색으로 돌았어요');
  }

  function pagePicker() {
    var html = '<div class="page-pick">' + S.pageEls.map(function (w, i) {
      var img = w.querySelector('.page-img');
      var src = img && img.dataset.ready === '1' ? img.src : '';
      return '<button class="pp-item' + (i === S.cur ? ' on' : '') + '" data-page="' + i + '">' +
        (src ? '<img src="' + src + '" alt="">' : '<span>' + (i + 1) + '</span>') +
        '<em>' + (i + 1) + '</em></button>';
    }).join('') + '</div>';
    MS.ui.openSheet('쪽 골라 보기', html, function (body) {
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-page]');
        if (!b) return;
        MS.ui.closeSheet();
        goTo(+b.dataset.page);
      });
    });
  }

  function clearAllPen() {
    if (!S.ann) return;
    MS.ui.confirm('이 악보의 모든 쪽에 있는 필기를 지울까요?\n(되돌릴 수 없어요)', { danger: true, ok: '모두 지우기' }).then(function (ok) {
      if (!ok) return;
      var jobs = [];
      for (var i = 0; i < S.pageCount; i++) {
        S.ann.notes[i] = { strokes: [] };
        S.ann.redraw(i);
        jobs.push(S.ann._write(i));
      }
      Promise.all(jobs).then(function () { MS.toast('필기를 모두 지웠어요'); });
    });
  }

  /* ---------- 입력 이벤트 ---------- */
  function onKey(e) {
    if (!S.open) return;
    var tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (MS.ui.sheetOpen()) return;
    var k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Spacebar' || k === 'Enter') {
      e.preventDefault(); next();
    } else if (k === 'ArrowLeft' || k === 'PageUp') {
      e.preventDefault(); prev();
    } else if (k === 'Escape') {
      if (S.ann && S.ann.enabled) setPenEnabled(false);
      else closeViewer();
    } else if (k === 'p' || k === 'P') {
      setPenEnabled(!(S.ann && S.ann.enabled));
    } else if (k === 'f' || k === 'F') {
      cycleMode();
    } else if (k === 'w' || k === 'W') {
      if (S.wake) { releaseWake(); updateBar(); } else requestWake();
    }
  }

  var touchStart = null;
  function onTouchStart(e) {
    if (!S.open || (S.ann && S.ann.enabled)) return;
    if (e.touches.length === 1) touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }
  function onTouchEnd(e) {
    if (!touchStart || !S.open) { touchStart = null; return; }
    var t = e.changedTouches[0];
    var dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
    var dt = Date.now() - touchStart.t;
    touchStart = null;
    if (dt > 700) return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) next(); else prev();
    }
  }

  /* ---------- 화면 구성 ---------- */
  function bind() {
    $('#vwBack').addEventListener('click', function () { closeViewer(); });
    $('#vwPrev').addEventListener('click', prev);
    $('#vwNext').addEventListener('click', next);
    $('#vwPageBtn').addEventListener('click', pagePicker);
    $('#vwModeBtn').addEventListener('click', cycleMode);
    $('#vwAutoBtn').addEventListener('click', function () {
      $('#vwAutoBar').hidden = false;
      renderAutoOpts();
      if (S.auto === 'off') {
        var pref = MS.settings().autoMode || 'bpm';
        startAuto(pref === 'off' ? 'bpm' : pref);
      } else {
        startAuto(S.auto);
      }
    });
    $('#vwPenBtn').addEventListener('click', function () { setPenEnabled(!(S.ann && S.ann.enabled)); });
    $('#vwWakeBtn').addEventListener('click', function () {
      if (S.wake) { releaseWake(); vwToast('화면 꺼짐 방지를 껐어요'); }
      else { requestWake(); vwToast('연주하는 동안 화면이 꺼지지 않아요'); }
      updateBar();
    });
    $('#vwFav').addEventListener('click', function () {
      if (!S.score) return;
      S.score.favorite = !S.score.favorite;
      MS.saveScore(S.score).then(function () {
        setMeta();
        MS.toast(S.score.favorite ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
      });
    });
    $('#vwMore').addEventListener('click', openMenu);

    $('#vwAutoBar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-automode]');
      if (!b) return;
      var mode = b.dataset.automode;
      MS.saveSettings({ autoMode: mode });
      startAuto(mode);
    });

    $('#vwPrevZone').addEventListener('click', prev);
    $('#vwNextZone').addEventListener('click', next);

    var scroll = $('#vwScroll');
    scroll.addEventListener('touchstart', onTouchStart, { passive: true });
    scroll.addEventListener('touchend', onTouchEnd, { passive: true });
    scroll.addEventListener('scroll', function () {
      if (S.mode !== 'scroll') return;
      var mid = scroll.scrollTop + scroll.clientHeight / 2;
      var idx = 0;
      for (var i = 0; i < S.pageEls.length; i++) {
        if (S.pageEls[i].offsetTop <= mid) idx = i;
      }
      if (idx !== S.cur && !S.scrollRaf) { S.cur = idx; updateBar(); saveLastPage(); }
    }, { passive: true });

    window.addEventListener('resize', function () {
      if (!S.open) return;
      layoutVisible();
      if (S.ann) S.ann.resizeAll();
      if (S.auto === 'bpm' && S.mode === 'scroll') startScrollAuto();
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { if (S.open) layoutVisible(); }, 250);
    });
    document.addEventListener('visibilitychange', function () {
      if (!S.open) return;
      if (document.hidden) {
        if (MS.practice) MS.practice.pause();
        if (S.wake) { try { S.wake.release(); } catch (e) {} S.wake = null; updateBar(); }
      } else {
        if (MS.practice) MS.practice.resume();
        if (MS.settings().wakeLock) requestWake(true);
      }
    });
    document.addEventListener('keydown', onKey);
    bindPenBar();
  }

  MS.viewer = {
    bind: bind,
    open: function (id, opts) {
      opts = opts || {};
      /* PDF 는 문서 핸들을 먼저 연다 */
      if (S.open) closeViewer(true);
      S._pre = 0;
      return Promise.all([MS.getScore(id), MS.pos.all()]).then(function (res) {
        var score = res[0], pos = res[1] || {};
        if (!score) { MS.toast('악보를 찾을 수 없어요'); return; }
        if (pos[id] && !opts.page) { score.lastPage = pos[id].p; score.lastOpened = pos[id].at; }
        if (score.pdfBlob) {
          var doc = MS.pdf.open(score.pdfBlob, (score.pageCount || 1) + 2);
          doc.init().then(function (n) {
            _lastPdf = doc;
            S.pdfDoc = doc;
            S._pre = n;
            openScore(score, opts);
          }).catch(function (e) {
            console.error(e);
            MS.toast('PDF 를 열지 못했어요');
          });
        } else openScore(score, opts);
      });
    },
    close: closeViewer,
    isOpen: function () { return S.open; },
    current: function () { return S.score; }
  };

  /* open() 내부에서 PDF 핸들을 쓰도록 정리한 실제 진입점 */
  function openScore(score, opts) {
    opts = opts || {};
    S.score = score;
    S.pageCount = (score.pdfBlob && S._pre) || score.pageCount || (score.pages ? score.pages.length : 1);
    S.cur = MS.clamp(opts.page || score.lastPage || 0, 0, S.pageCount - 1);
    S.mode = MS.settings().viewMode || 'fit';
    S.invert = !!MS.settings().invert;
    S.auto = 'off';
    S.queue = opts.queue || null;
    S.urls = {};
    S.micCount = 0;
    buildPages();
    $('#vwAutoBar').hidden = true;
    $('#viewer').hidden = false;
    $('#viewer').setAttribute('aria-hidden', 'false');
    document.body.classList.add('viewing');
    setMeta();
    updateBar();
    arrange();
    updateBar();
    S.open = true;
    $('#vwLoading').hidden = true;
    if (MS.settings().wakeLock) requestWake(true);
    if (MS.practice) MS.practice.begin(score.id);
    setTimeout(function () { if (S.ann) S.ann.resizeAll(); }, 120);
  }
})();
