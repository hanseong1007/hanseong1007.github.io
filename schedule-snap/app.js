/*! AI 일정 스냅 — 화면 동작
 *  · 사진/캡처 → 브라우저 안에서만 OCR(Tesseract.js)
 *  · 글자 → 일정 뽑기(parser.js)
 *  · 구글 캘린더 링크 · .ics 파일 · 공유 · 최근 기록(localStorage)
 */
(function () {
  'use strict';

  var SAMPLE = [
    '2026년 12월 5일(금) 오후 3시 문화건강센터 3층 회의실',
    '- 2027학년도 교육부서 정기회의',
    '참석: 부장님, 교사 전원',
    '',
    '12/6(토) 오전 10시 고메스퀘어에서 발주 관련 미팅 있습니다.',
    '12월 8일 오후 2시 반 순천제일대 예치금 납부',
    '다음 주 화요일 오전 9시 30분 본부장 보고'
  ].join('\n');

  var HISTORY_KEY = 'schedule-snap.history.v1';
  var TZ = 'Asia/Seoul';

  var state = {
    tab: 'image',
    events: [],
    imageFile: null,
    ocrBusy: false,
    lastText: ''
  };

  /* ---------------------------------------------------------------- 도구 */
  function $(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 2600);
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parseISO(s) {
    var p = String(s || '').split('-');
    return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function prettyDate(iso) {
    var d = parseISO(iso);
    if (isNaN(d)) return iso;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')';
  }
  function prettyTime(t) {
    if (!t) return '';
    var h = +t.split(':')[0], m = +t.split(':')[1];
    var ampm = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return ampm + ' ' + hh + '시' + (m ? ' ' + m + '분' : '');
  }
  function uid() { return 'ev' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }

  /* ---------------------------------------------------------------- 탭 */
  var tabs = document.querySelectorAll('.tab');
  Array.prototype.forEach.call(tabs, function (btn) {
    btn.addEventListener('click', function () {
      state.tab = btn.dataset.tab;
      Array.prototype.forEach.call(tabs, function (b) {
        var on = b === btn;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $('pane-image').hidden = state.tab !== 'image';
      $('pane-text').hidden = state.tab !== 'text';
    });
  });

  /* ---------------------------------------------------------------- 샘플 */
  $('sampleBtn').addEventListener('click', function () {
    $('textInput').value = SAMPLE;
    doParse(SAMPLE);
  });

  /* ---------------------------------------------------------------- 사진 → 글자 */
  var fileInput = $('fileInput'), camInput = $('camInput');
  fileInput.addEventListener('change', function () { pick(fileInput.files[0]); });
  camInput.addEventListener('change', function () { pick(camInput.files[0]); });

  function pick(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('사진 파일이 아니에요'); return; }
    if (file.size > 18 * 1024 * 1024) { toast('사진이 너무 커요(18MB 이하로)'); return; }
    state.imageFile = file;
    var pv = $('preview');
    if (pv.dataset.url) URL.revokeObjectURL(pv.dataset.url);
    var url = URL.createObjectURL(file);
    pv.dataset.url = url;
    pv.src = url;
    $('previewWrap').hidden = false;
    $('ocrTools').hidden = false;
    runOcr();
  }

  $('ocrAgain').addEventListener('click', function () { runOcr(); });
  $('ocrClear').addEventListener('click', function () {
    state.imageFile = null;
    $('ocrText').value = '';
    $('previewWrap').hidden = true;
    $('ocrTools').hidden = true;
    $('ocrStatus').textContent = '';
    $('ocrProgress').hidden = true;
    $('fileInput').value = '';
    $('camInput').value = '';
  });

  /* 붙여넣기 · 끌어다 놓기 */
  document.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image/') === 0) {
        var f = items[i].getAsFile();
        if (f) { e.preventDefault(); pick(f); toast('붙여넣은 사진을 읽을게요'); }
        return;
      }
    }
    var active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    var txt = e.clipboardData && e.clipboardData.getData('text');
    if (txt && txt.trim()) {
      document.querySelector('.tab[data-tab="text"]').click();
      $('textInput').value = txt;
      toast('붙여넣은 글을 넣었어요 — "일정 뽑기"를 눌러 주세요');
    }
  });

  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
  });
  drop.addEventListener('drop', function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) pick(f);
  });

  /* ---------------------------------------------------------------- OCR 엔진 */
  var OCR_LABEL = {
    'loading tesseract core': '글자 인식 엔진 준비 중…',
    'initializing tesseract': '엔진 초기화 중…',
    'loading language traineddata': '한국어·영어 글자 데이터 받는 중…',
    'initializing api': '인식 준비 중…',
    'recognizing text': '사진에서 글자 읽는 중…'
  };
  var workerPromise = null;

  function ocrProgress(m) {
    var pct = Math.round((m.progress || 0) * 100);
    if (m.status === 'recognizing text') {
      $('ocrBar').style.width = Math.max(6, pct) + '%';
      $('ocrStatus').textContent = OCR_LABEL[m.status] + ' ' + pct + '%';
    } else {
      $('ocrStatus').textContent = OCR_LABEL[m.status] || '준비 중…';
    }
  }

  function getWorker() {
    if (workerPromise) return workerPromise;
    var localOpts = {
      workerPath: 'vendor/worker.min.js',
      corePath: 'vendor/',
      langPath: 'vendor/lang',
      gzip: false,
      logger: ocrProgress,
      errorHandler: function (e) { console.warn('[tesseract]', e); }
    };
    var make = function (opts) {
      return Tesseract.createWorker(['kor', 'eng'], 1, opts);
    };
    workerPromise = (function () {
      if (!window.Tesseract) return Promise.reject(new Error('Tesseract 를 불러오지 못했어요'));
      return make(localOpts).then(function (w) {
        return w.setParameters({ preserve_interword_spaces: '1' }).catch(function () {}).then(function () { return w; });
      }).catch(function (err) {
        console.warn('내장 엔진 실패 → 인터넷 엔진으로 다시 시도', err);
        if (!navigator.onLine) throw err;
        return make({ logger: ocrProgress });
      });
    })();
    workerPromise.catch(function () { workerPromise = null; });
    return workerPromise;
  }

  function prepImage(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        try {
          var targetW = Math.min(2200, Math.max(1200, img.width));
          var scale = targetW / img.width;
          if (scale < 1) scale = 1;
          if (img.width < 900) scale = Math.min(3, 1400 / img.width);
          var w = Math.round(img.width * scale), h = Math.round(img.height * scale);
          var pad = 24;
          var cv = document.createElement('canvas');
          cv.width = w + pad * 2; cv.height = h + pad * 2;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, pad, pad, w, h);
          /* 흑백 + 살짝 진하게: 캡처 글씨가 잘 읽히도록 */
          var imgData = ctx.getImageData(0, 0, cv.width, cv.height);
          var d = imgData.data;
          for (var i = 0; i < d.length; i += 4) {
            var g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            g = (g - 128) * 1.22 + 128;
            g = g < 0 ? 0 : (g > 255 ? 255 : g);
            d[i] = d[i + 1] = d[i + 2] = g;
          }
          ctx.putImageData(imgData, 0, 0);
          URL.revokeObjectURL(url);
          resolve(cv);
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 열 수 없어요')); };
      img.src = url;
    });
  }

  function runOcr() {
    if (!state.imageFile || state.ocrBusy) return;
    state.ocrBusy = true;
    var parseBtn = $('parseBtn');
    parseBtn.disabled = true;
    $('ocrProgress').hidden = false;
    $('ocrBar').style.width = '6%';
    $('ocrStatus').textContent = '사진 준비 중…';
    var slow = setTimeout(function () {
      if (state.ocrBusy) $('ocrStatus').textContent = '처음 한 번은 인식 엔진을 받느라 20~40초 걸려요. 잠시만요…';
    }, 7000);

    prepImage(state.imageFile).then(function (canvas) {
      return getWorker().then(function (w) { return w.recognize(canvas); });
    }).then(function (res) {
      var text = ((res && res.data && res.data.text) || '').replace(/\n{3,}/g, '\n\n').trim();
      $('ocrText').value = text;
      $('ocrBar').style.width = '100%';
      $('ocrStatus').textContent = text
        ? '글자를 읽었어요 (' + text.length + '자). 틀린 곳은 고친 뒤 "일정 뽑기"를 눌러 주세요.'
        : '글자를 찾지 못했어요. 더 밝고 선명한 사진으로 다시 해 보세요.';
      if (!text) toast('글자를 못 찾았어요 — 글자 붙여넣기도 됩니다');
    }).catch(function (err) {
      console.error(err);
      $('ocrStatus').textContent = '글자 인식에 실패했어요. 사진을 다시 올리거나 아래 "글자 붙여넣기"를 써 주세요.';
      toast('글자 인식 실패 — 붙여넣기로도 할 수 있어요');
    }).then(function () {
      clearTimeout(slow);
      state.ocrBusy = false;
      parseBtn.disabled = false;
    });
  }

  /* ---------------------------------------------------------------- 일정 뽑기 */
  $('parseBtn').addEventListener('click', function () {
    if (state.ocrBusy) { toast('아직 사진을 읽는 중이에요'); return; }
    var text = '';
    if (state.tab === 'text') text = $('textInput').value;
    else text = $('ocrText').value || $('textInput').value;
    if (!text.trim()) text = $('ocrText').value || $('textInput').value;
    if (!text.trim()) {
      toast('사진을 올리거나 일정이 적힌 글을 넣어 주세요');
      if (state.tab === 'image') document.querySelector('.tab[data-tab="text"]').click();
      return;
    }
    doParse(text);
  });

  function doParse(text) {
    var out = window.ScheduleParser.parse(text, { now: new Date() });
    state.events = out.events.map(function (e) {
      e.selected = true;
      if (!e.id) e.id = uid();
      return e;
    });
    state.lastText = text;
    renderResults(out.warnings || []);
    saveHistory();
    if (state.events.length) {
      $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast(state.events.length + '개 일정을 찾았어요');
    }
  }

  /* ---------------------------------------------------------------- 결과 그리기 */
  function renderResults(warnings) {
    var wrap = $('events');
    wrap.innerHTML = '';
    $('resultCard').hidden = false;

    var w = $('warn');
    if (warnings.length) { w.hidden = false; w.textContent = warnings.join(' '); }
    else if (!state.events.length) { w.hidden = false; w.textContent = '일정을 찾지 못했어요. 날짜(12월 5일, 12/5, 내일)와 시간이 들어 있는지 확인해 주세요.'; }
    else w.hidden = true;

    state.events.forEach(function (ev) { wrap.appendChild(cardFor(ev)); });

    $('selectAllWrap').hidden = !state.events.length;
    $('saveCard').hidden = !state.events.length;
    updateCount();
  }

  function cardFor(ev) {
    var el = document.createElement('div');
    el.className = 'ev' + (ev.selected ? '' : ' is-off');
    el.dataset.id = ev.id;

    var tags = [];
    if (ev.dateGuessed) tags.push('<span class="tag">날짜 확인 필요</span>');
    if (ev.timeGuessed) tags.push('<span class="tag">"3시"를 오후 3시로 봤어요</span>');
    if (ev.allDay && !ev.multiDay) tags.push('<span class="tag ok">시간 없음(종일)</span>');
    if (ev.multiDay) tags.push('<span class="tag ok">여러 날 일정</span>');

    el.innerHTML =
      '<div class="ev-top">' +
        '<input type="checkbox" class="ev-check" data-field="selected"' + (ev.selected ? ' checked' : '') + ' aria-label="이 일정 넣기">' +
        '<div class="ev-title"><input type="text" data-field="title" value="' + esc(ev.title) + '" aria-label="일정 제목"></div>' +
      '</div>' +
      '<div class="cats" role="group" aria-label="분류">' +
        ['개인', '가족', '업무·교회'].map(function (c) {
          return '<button type="button" class="cat' + (ev.category === c ? ' is-on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
        }).join('') +
      '</div>' +
      '<div class="ev-grid">' +
        '<label class="f"><span>시작일</span><input type="date" data-field="date" value="' + esc(ev.date) + '"></label>' +
        '<label class="f"><span>끝나는 날</span><input type="date" data-field="endDate" value="' + esc(ev.endDate || ev.date) + '"></label>' +
        '<label class="f" data-time-cell><span>시작 시간</span><input type="time" data-field="start" value="' + esc(ev.start || '') + '"' + (ev.allDay ? ' disabled' : '') + '></label>' +
        '<label class="f" data-time-cell><span>끝 시간</span><input type="time" data-field="end" value="' + esc(ev.end || '') + '"' + (ev.allDay ? ' disabled' : '') + '></label>' +
        '<label class="f full"><span>장소</span><input type="text" data-field="location" value="' + esc(ev.location || '') + '" placeholder="장소(없으면 비워 두세요)"></label>' +
      '</div>' +
      '<div class="ev-meta">' +
        '<label class="switch"><input type="checkbox" data-field="allDay"' + (ev.allDay ? ' checked' : '') + '> 종일</label>' +
      '</div>' +
      (tags.length ? '<div class="tagline">' + tags.join('') + '</div>' : '') +
      '<details class="ev-memo"><summary>메모' + (ev.memo ? ' (' + esc(ev.memo.slice(0, 20)) + (ev.memo.length > 20 ? '…' : '') + ')' : '') + '</summary>' +
        '<textarea rows="2" data-field="memo" placeholder="캘린더 설명에 들어갈 내용">' + esc(ev.memo || '') + '</textarea>' +
      '</details>' +
      '<div class="ev-actions">' +
        '<button type="button" class="btn primary" data-act="google">📅 구글 캘린더</button>' +
        '<button type="button" class="btn ghost" data-act="copy">복사</button>' +
        '<button type="button" class="btn ghost" data-act="del">삭제</button>' +
      '</div>';
    return el;
  }

  function findEvent(id) {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) return state.events[i];
    return null;
  }

  /* 카드 안 상호작용 */
  $('events').addEventListener('input', function (e) {
    var card = e.target.closest('.ev'); if (!card) return;
    var ev = findEvent(card.dataset.id); if (!ev) return;
    var f = e.target.dataset.field;
    if (!f) return;
    if (f === 'selected') {
      ev.selected = e.target.checked;
      card.classList.toggle('is-off', !ev.selected);
      updateCount();
      return;
    }
    if (f === 'date') {
      ev.date = e.target.value || ev.date;
      if (!ev.endDate || ev.endDate < ev.date) {
        ev.endDate = ev.date;
        var endInput = card.querySelector('[data-field="endDate"]');
        if (endInput) endInput.value = ev.endDate;
      }
      ev.dateGuessed = false;
      return;
    }
    if (f === 'allDay') {
      ev.allDay = e.target.checked;
      if (!ev.allDay && !ev.start) { ev.start = '09:00'; ev.end = '10:00'; }
      var times = card.querySelectorAll('[data-time-cell]');
      Array.prototype.forEach.call(times, function (cell) { cell.style.display = ev.allDay ? 'none' : ''; });
      var st = card.querySelector('[data-field="start"]'), en = card.querySelector('[data-field="end"]');
      if (st) { st.disabled = ev.allDay; st.value = ev.start || ''; }
      if (en) { en.disabled = ev.allDay; en.value = ev.end || ''; }
      var tl = card.querySelector('.tagline');
      if (tl) tl.innerHTML = ev.allDay ? '<span class="tag ok">시간 없음(종일)</span>' : '';
      return;
    }
    ev[f] = e.target.value;
    if (f === 'start' || f === 'end') ev.timeGuessed = false;
  });

  $('events').addEventListener('click', function (e) {
    var card = e.target.closest('.ev'); if (!card) return;
    var ev = findEvent(card.dataset.id); if (!ev) return;

    var catBtn = e.target.closest('.cat');
    if (catBtn) {
      ev.category = catBtn.dataset.cat;
      Array.prototype.forEach.call(card.querySelectorAll('.cat'), function (b) {
        b.classList.toggle('is-on', b.dataset.cat === ev.category);
      });
      return;
    }

    var act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'google') {
      var url = googleUrl(ev);
      if (!url) { toast('날짜를 먼저 넣어 주세요'); return; }
      window.open(url, '_blank', 'noopener');
      saveHistory();
      toast('구글 캘린더 저장 화면을 열었어요');
    } else if (act.dataset.act === 'copy') {
      copyText(summaryText(ev)).then(function (ok) {
        toast(ok ? '일정 내용을 복사했어요' : '복사가 안 됐어요');
      });
    } else if (act.dataset.act === 'del') {
      state.events = state.events.filter(function (x) { return x.id !== ev.id; });
      card.remove();
      updateCount();
      if (!state.events.length) { $('saveCard').hidden = true; $('selectAllWrap').hidden = true; }
    }
  });

  $('addBtn').addEventListener('click', function () {
    var ev = {
      id: uid(), title: '', category: '개인', date: todayISO(), endDate: todayISO(),
      allDay: false, multiDay: false, start: '09:00', end: '10:00',
      location: '', memo: '', selected: true
    };
    state.events.push(ev);
    $('events').appendChild(cardFor(ev));
    updateCount();
    var card = $('events').lastElementChild;
    var input = card && card.querySelector('[data-field="title"]');
    if (input) { card.scrollIntoView({ block: 'center' }); input.focus(); }
  });

  $('checkAll').addEventListener('change', function (e) {
    var on = e.target.checked;
    state.events.forEach(function (ev) { ev.selected = on; });
    Array.prototype.forEach.call($('events').querySelectorAll('.ev'), function (card) {
      card.classList.toggle('is-off', !on);
      var cb = card.querySelector('[data-field="selected"]');
      if (cb) cb.checked = on;
    });
    updateCount();
  });

  function updateCount() {
    var total = state.events.length;
    var sel = state.events.filter(function (e) { return e.selected; }).length;
    $('countChip').textContent = total + '개 중 ' + sel + '개';
  }

  function selectedEvents() {
    return state.events.filter(function (e) {
      return e.selected && e.date && e.title;
    });
  }

  /* ---------------------------------------------------------------- 날짜 계산 */
  function ymd(iso) { return String(iso).replace(/-/g, ''); }
  function addDaysISO(iso, n) {
    var d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function utcStamp(iso, time) {
    var p = iso.split('-').map(Number);
    var t = (time || '09:00').split(':').map(Number);
    var ms = Date.UTC(p[0], p[1] - 1, p[2], (t[0] || 0) - 9, t[1] || 0);
    var d = new Date(ms);
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
      'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + '00Z';
  }
  function localStamp(iso, time) {
    return ymd(iso) + 'T' + String(time || '09:00').replace(':', '') + '00';
  }

  /* ---------------------------------------------------------------- 구글 캘린더 */
  function googleUrl(ev) {
    if (!ev.date) return '';
    var dates;
    if (ev.allDay) {
      dates = ymd(ev.date) + '/' + ymd(addDaysISO(ev.endDate || ev.date, 1));
    } else {
      var st = ev.start || '09:00';
      var en = ev.end || st;
      dates = utcStamp(ev.date, st) + '/' + utcStamp(ev.endDate || ev.date, en);
    }
    var q = [
      'action=TEMPLATE',
      'text=' + encodeURIComponent('[' + ev.category + '] ' + ev.title),
      'dates=' + dates,
      'ctz=' + encodeURIComponent(TZ)
    ];
    if (ev.location) q.push('location=' + encodeURIComponent(ev.location));
    var details = (ev.memo || '') + (ev.memo ? '\n\n' : '') + 'AI 일정 스냅으로 만든 일정';
    q.push('details=' + encodeURIComponent(details));
    return 'https://calendar.google.com/calendar/render?' + q.join('&');
  }

  /* ---------------------------------------------------------------- .ics */
  function icsEscape(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }
  function foldLine(line) {
    var enc = new TextEncoder();
    var out = '', cur = '', bytes = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var b = enc.encode(ch).length;
      if (bytes + b > 72) { out += cur + '\r\n '; cur = ''; bytes = 0; }
      cur += ch; bytes += b;
    }
    return out + cur;
  }
  function buildIcs(events) {
    var now = new Date();
    var stamp = now.getUTCFullYear() + pad2(now.getUTCMonth() + 1) + pad2(now.getUTCDate()) +
      'T' + pad2(now.getUTCHours()) + pad2(now.getUTCMinutes()) + pad2(now.getUTCSeconds()) + 'Z';
    var L = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AI Schedule Snap//KO', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH', 'X-WR-CALNAME:AI 일정 스냅', 'X-WR-TIMEZONE:' + TZ,
      'BEGIN:VTIMEZONE', 'TZID:' + TZ, 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:KST', 'END:STANDARD', 'END:VTIMEZONE'
    ];
    events.forEach(function (ev, i) {
      L.push('BEGIN:VEVENT');
      L.push('UID:' + Date.now().toString(36) + '-' + i + '-' + Math.random().toString(36).slice(2, 7) + '@schedule-snap');
      L.push('DTSTAMP:' + stamp);
      if (ev.allDay) {
        L.push('DTSTART;VALUE=DATE:' + ymd(ev.date));
        L.push('DTEND;VALUE=DATE:' + ymd(addDaysISO(ev.endDate || ev.date, 1)));
      } else {
        L.push('DTSTART;TZID=' + TZ + ':' + localStamp(ev.date, ev.start || '09:00'));
        L.push('DTEND;TZID=' + TZ + ':' + localStamp(ev.endDate || ev.date, ev.end || ev.start || '10:00'));
      }
      L.push('SUMMARY:' + icsEscape('[' + ev.category + '] ' + ev.title));
      if (ev.location) L.push('LOCATION:' + icsEscape(ev.location));
      if (ev.memo) L.push('DESCRIPTION:' + icsEscape(ev.memo));
      L.push('STATUS:CONFIRMED');
      L.push('TRANSP:OPAQUE');
      L.push('END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.map(foldLine).join('\r\n') + '\r\n';
  }

  function icsBlob(events) {
    return new Blob([buildIcs(events)], { type: 'text/calendar;charset=utf-8' });
  }
  function icsName(events) {
    var d = events[0] && events[0].date ? events[0].date : todayISO();
    return '일정스냅_' + d + '.ics';
  }

  $('icsBtn').addEventListener('click', function () {
    var evs = selectedEvents();
    if (!evs.length) { toast('넣을 일정을 먼저 골라 주세요'); return; }
    var blob = icsBlob(evs);
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = icsName(evs);
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    saveHistory();
    toast(evs.length + '개 일정을 .ics 파일로 저장했어요');
  });

  $('shareBtn').addEventListener('click', function () {
    var evs = selectedEvents();
    if (!evs.length) { toast('공유할 일정을 먼저 골라 주세요'); return; }
    var file = new File([buildIcs(evs)], icsName(evs), { type: 'text/calendar' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'AI 일정 스냅', text: evs.length + '개 일정' })
        .then(function () { saveHistory(); })
        .catch(function () {});
    } else {
      copyText(evs.map(summaryText).join('\n\n')).then(function (ok) {
        toast(ok ? '이 기기에서는 파일 공유가 안 돼서 글로 복사했어요' : '공유를 지원하지 않는 브라우저예요');
      });
    }
  });

  function summaryText(ev) {
    var when = prettyDate(ev.date);
    if (ev.multiDay) when += ' ~ ' + prettyDate(ev.endDate);
    if (!ev.allDay && ev.start) when += ' ' + prettyTime(ev.start) + (ev.end ? '~' + prettyTime(ev.end) : '');
    var lines = ['[' + ev.category + '] ' + ev.title, when];
    if (ev.location) lines.push('장소: ' + ev.location);
    if (ev.memo) lines.push(ev.memo);
    return lines.join('\n');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ---------------------------------------------------------------- 최근 기록 */
  function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { return []; }
  }
  function saveHistory() {
    var evs = state.events;
    if (!evs.length) return;
    try {
      var list = loadHistory();
      var sig = JSON.stringify(evs.map(function (e) { return [e.title, e.date, e.start]; }));
      list = list.filter(function (it) {
        return JSON.stringify((it.events || []).map(function (e) { return [e.title, e.date, e.start]; })) !== sig;
      });
      list.unshift({
        at: Date.now(),
        text: (state.lastText || '').slice(0, 3000),
        events: evs.map(function (e) {
          return {
            title: e.title, category: e.category, date: e.date, endDate: e.endDate,
            allDay: e.allDay, multiDay: e.multiDay, start: e.start, end: e.end,
            location: e.location, memo: e.memo
          };
        })
      });
      var seen = {}, out = [];
      list.forEach(function (it) {
        var k = it.at + '|' + (it.events[0] && it.events[0].title);
        if (!seen[k]) { seen[k] = 1; out.push(it); }
      });
      localStorage.setItem(HISTORY_KEY, JSON.stringify(out.slice(0, 12)));
      renderHistory();
    } catch (e) { /* 저장 공간이 없어도 앱은 계속 쓴다 */ }
  }

  function renderHistory() {
    var list = loadHistory();
    var card = $('historyCard'), box = $('history');
    if (!list.length) { card.hidden = true; return; }
    card.hidden = false;
    box.innerHTML = '';
    list.forEach(function (it, idx) {
      var first = it.events[0] || {};
      var row = document.createElement('div');
      row.className = 'hrow';
      var when = first.date ? prettyDate(first.date) : '';
      row.innerHTML =
        '<div class="h-main">' +
          '<div class="h-t">' + esc((first.title || '일정') + (it.events.length > 1 ? ' 외 ' + (it.events.length - 1) + '개' : '')) + '</div>' +
          '<div class="h-s">' + esc(when + (first.start ? ' ' + prettyTime(first.start) : '') + ' · ' + it.events.length + '개') + '</div>' +
        '</div>' +
        '<button type="button" class="btn small" data-load="' + idx + '">불러오기</button>' +
        '<button type="button" class="btn small ghost" data-del="' + idx + '">삭제</button>';
      box.appendChild(row);
    });
  }

  $('history').addEventListener('click', function (e) {
    var loadBtn = e.target.closest('[data-load]');
    var delBtn = e.target.closest('[data-del]');
    var list = loadHistory();
    if (loadBtn) {
      var it = list[+loadBtn.dataset.load];
      if (!it) return;
      state.events = (it.events || []).map(function (e) {
        return Object.assign({ id: uid(), selected: true }, e);
      });
      state.lastText = it.text || '';
      renderResults([]);
      $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('저장해 둔 일정을 불러왔어요');
    } else if (delBtn) {
      list.splice(+delBtn.dataset.del, 1);
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch (err) {}
      renderHistory();
      toast('기록에서 지웠어요');
    }
  });

  /* ---------------------------------------------------------------- 시작 */
  $('inputNote').textContent = '사진은 이 기기 안에서만 읽어요. 인터넷에 올리지 않습니다.';
  renderHistory();

  /* 외부에서 테스트할 때 쓰도록 (앱 동작에는 영향 없음) */
  window.ScheduleSnap = {
    state: state,
    googleUrl: googleUrl,
    buildIcs: buildIcs,
    parse: function (t) { doParse(t); return state.events; }
  };
})();
