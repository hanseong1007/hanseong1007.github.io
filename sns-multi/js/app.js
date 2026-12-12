/* ============================================================
   SNS 원소스 멀티유즈 — 화면·저장·일정
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'snsmulti.v2';
  var PHOTO_KEY = 'snsmulti.photos.v2';

  var CH = [
    { id: 'ig', icon: '📸', name: '인스타그램' },
    { id: 'fb', icon: '📘', name: '페이스북' },
    { id: 'yt', icon: '🎬', name: '유튜브·쇼츠' },
    { id: 'th', icon: '🧵', name: '스레드/X' },
    { id: 'blog', icon: '🟢', name: '블로그' },
    { id: 'kakao', icon: '💬', name: '카카오톡' }
  ];

  var state = {
    step: 1,
    source: { preset: 'shop', tone: 'friendly', title: '', memo: '', link: '' },
    cards: {},
    seed: 0,
    img: { mode: 'cover', caption: false, captionText: '', pick: 0 },
    sched: []
  };

  var photos = [];     // {name, src}
  var photoImgs = [];  // HTMLImageElement
  var rendered = {};   // ratio id -> canvas
  var calCursor = new Date();
  var calFilter = '';  // 'YYYY-MM-DD' | ''

  /* ---------- 작은 도우미 ---------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayYmd() { return ymd(new Date()); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.hidden = true; }, 260);
    }, 2200);
  }

  /* ---------- 저장 ---------- */

  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
      try {
        var small = photos.slice(0, 3).map(function (p) { return { name: p.name, src: p.small || p.src }; });
        localStorage.setItem(PHOTO_KEY, JSON.stringify(small));
      } catch (e2) {}
    }, 250);
  }

  function restore() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          state.source = s.source || state.source;
          state.cards = s.cards || {};
          state.seed = s.seed || 0;
          state.img = s.img || state.img;
          state.sched = s.sched || [];
        }
      }
    } catch (e) {}
    try {
      var pr = JSON.parse(localStorage.getItem(PHOTO_KEY) || '[]');
      pr.forEach(function (p) { addPhoto(p.name, p.src, true); });
    } catch (e2) {}
  }

  /* ---------- 단계 ---------- */

  function setStep(n) {
    state.step = n;
    $$('.step-btn').forEach(function (b) {
      b.classList.toggle('on', +b.getAttribute('data-step') === n);
    });
    $$('.panel').forEach(function (p) {
      p.classList.toggle('on', p.id === 'panel-' + n);
    });
    if (n === 2) renderCards();
    if (n === 3) renderPhotoPanel();
    if (n === 4) { renderCal(); renderSchedList(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    save();
  }

  /* ---------- 1단계: 입력 ---------- */

  function bindInputs() {
    $$('.step-btn').forEach(function (b) {
      b.addEventListener('click', function () { setStep(+b.getAttribute('data-step')); });
    });

    $$('#presetRow button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.source.preset = b.getAttribute('data-preset');
        $$('#presetRow button').forEach(function (x) { x.classList.toggle('on', x === b); });
        save();
      });
    });

    $$('#toneRow button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.source.tone = b.getAttribute('data-tone');
        $$('#toneRow button').forEach(function (x) { x.classList.toggle('on', x === b); });
        save();
      });
    });

    $('#title').addEventListener('input', function () { state.source.title = this.value; save(); });
    $('#memo').addEventListener('input', function () { state.source.memo = this.value; save(); });
    $('#link').addEventListener('input', function () { state.source.link = this.value; save(); });

    $$('[data-example]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ex = SNSWriter.EXAMPLES[+b.getAttribute('data-example')];
        if (!ex) return;
        state.source = { preset: ex.preset, tone: ex.tone, title: ex.title, memo: ex.memo, link: ex.link };
        syncForm();
        toast('예시를 불러왔어요. 바로 문구를 만들어 보세요');
        $('#generateBtn').focus();
      });
    });

    $('#generateBtn').addEventListener('click', generate);

    $('#pickBtn').addEventListener('click', function () { $('#fileInput').click(); });
    $('#fileInput').addEventListener('change', function () {
      var files = Array.prototype.slice.call(this.files || []);
      this.value = '';
      files.slice(0, 4).forEach(function (f) { readImage(f); });
    });

    $('#regenBtn').addEventListener('click', function () {
      state.seed = (state.seed + 1) % 6;
      runBuild('regen');
      toast('다른 표현으로 다시 만들었어요');
    });
    $('#copyAllBtn').addEventListener('click', function () {
      copyText(allText(), function (ok) {
        toast(ok ? '6개 채널 문구를 한 번에 복사했어요' : '복사가 막혀 있어요. 카드를 길게 눌러 복사해 주세요');
      });
    });
    $('#toPhotoBtn').addEventListener('click', function () { setStep(3); });
  }

  function syncForm() {
    $('#title').value = state.source.title || '';
    $('#memo').value = state.source.memo || '';
    $('#link').value = state.source.link || '';
    $$('#presetRow button').forEach(function (x) {
      x.classList.toggle('on', x.getAttribute('data-preset') === state.source.preset);
    });
    $$('#toneRow button').forEach(function (x) {
      x.classList.toggle('on', x.getAttribute('data-tone') === state.source.tone);
    });
  }

  /* ---------- 문구 만들기 ---------- */

  function generate() {
    var title = ($('#title').value || '').trim();
    if (!title) {
      toast('핵심 제목을 먼저 적어 주세요');
      $('#title').focus();
      return;
    }
    state.source.title = title;
    state.source.memo = $('#memo').value || '';
    state.source.link = $('#link').value || '';
    runBuild('new');
  }

  function runBuild(mode) {
    var res = SNSWriter.build(state.source, state.seed);
    var prev = state.cards || {};
    var cards = {};
    res.channels.forEach(function (c) {
      var keepText = mode === 'keep' && prev[c.id];
      cards[c.id] = {
        text: keepText ? prev[c.id].text : c.text,
        done: mode === 'new' ? false : !!(prev[c.id] && prev[c.id].done)
      };
    });
    state.cards = cards;
    state.lastBuild = res.channels.map(function (c) {
      return { id: c.id, icon: c.icon, label: c.label, hint: c.hint };
    });
    save();
    renderCards();
    setStep(2);
  }

  function meta() {
    if (state.lastBuild && state.lastBuild.length) return state.lastBuild;
    return CH.map(function (c) {
      return {
        id: c.id, icon: c.icon, label: c.name,
        hint: {
          ig: '후킹 첫 줄 · 해시태그 12~15개',
          fb: '상세 설명 · 링크 · 소통형 마무리',
          yt: '제목 40자 · 설명란 · 태그',
          th: '짧은 임팩트 · 280~500자',
          blog: '■ 소제목 구조 · 키워드 태그',
          kakao: '단톡방에 바로 보내는 요약'
        }[c.id]
      };
    });
  }

  function countNote(id, text) {
    var len = text.length;
    if (id === 'th') return (len > 500 ? '⚠️ ' : '') + len + '자 (280~500자 권장)';
    if (id === 'yt') {
      var t = text.split('\n')[0];
      return t.length + '자 제목 · 전체 ' + len + '자';
    }
    return len + '자';
  }

  function renderCards() {
    var wrap = $('#cards');
    var has = state.cards && Object.keys(state.cards).length;
    $('#step2Empty').hidden = !!has;
    $('#resultHead').hidden = !has;
    if (!has) {
      wrap.innerHTML = '';
      return;
    }
    var a = SNSWriter.analyze(state.source);
    var preset = SNSWriter.PRESETS[a.preset];
    $('#summary').textContent = preset.icon + ' ' + preset.label + ' · ' +
      SNSWriter.TONES[a.tone].label + ' · 특징 ' + a.feats.length + '개 · 사진 ' + photos.length + '장';

    wrap.innerHTML = meta().map(function (c) {
      var card = state.cards[c.id] || { text: '', done: false };
      return '' +
        '<article class="card chan' + (card.done ? ' done' : '') + '" data-id="' + c.id + '">' +
          '<header class="chan-head">' +
            '<span class="chan-ico">' + c.icon + '</span>' +
            '<div class="chan-ttl"><h3>' + esc(c.label) + '</h3><p>' + esc(c.hint) + '</p></div>' +
            '<span class="done-badge">발행 완료</span>' +
          '</header>' +
          '<textarea class="chan-text" spellcheck="false" rows="6">' + esc(card.text) + '</textarea>' +
          '<footer class="chan-foot">' +
            '<span class="count">' + countNote(c.id, card.text) + '</span>' +
            '<div class="chan-acts">' +
              '<button type="button" data-act="copy">📋 복사</button>' +
              '<button type="button" data-act="share">📤 공유</button>' +
              '<button type="button" data-act="done">' + (card.done ? '↩️ 완료 취소' : '✅ 발행 완료') + '</button>' +
            '</div>' +
          '</footer>' +
        '</article>';
    }).join('');

    $$('.chan', wrap).forEach(function (el) {
      var id = el.getAttribute('data-id');
      var ta = $('.chan-text', el);
      grow(ta);
      ta.addEventListener('input', function () {
        state.cards[id].text = ta.value;
        $('.count', el).textContent = countNote(id, ta.value);
        grow(ta);
        save();
      });
      $('[data-act="copy"]', el).addEventListener('click', function () {
        copyText(state.cards[id].text, function (ok) {
          toast(ok ? meta_label(id) + ' 문구를 복사했어요' : '복사가 막혀 있어요. 길게 눌러 복사해 주세요');
        });
      });
      $('[data-act="share"]', el).addEventListener('click', function () {
        shareText(state.cards[id].text, meta_label(id));
      });
      $('[data-act="done"]', el).addEventListener('click', function () {
        state.cards[id].done = !state.cards[id].done;
        el.classList.toggle('done', state.cards[id].done);
        this.textContent = state.cards[id].done ? '↩️ 완료 취소' : '✅ 발행 완료';
        if (state.cards[id].done) toast(meta_label(id) + ' 발행 완료로 표시했어요');
        save();
      });
    });
  }

  function meta_label(id) {
    var m = meta().filter(function (c) { return c.id === id; })[0];
    return m ? m.label : 'SNS';
  }

  function allText() {
    return meta().map(function (c) {
      var card = state.cards[c.id] || { text: '' };
      return '===== ' + c.icon + ' ' + c.label + ' =====\n' + card.text;
    }).join('\n\n\n');
  }

  function grow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight + 4, 720) + 'px';
  }

  /* ---------- 복사·공유 ---------- */

  function copyText(text, cb) {
    if (!text) { cb(false); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { cb(true); }, function () { cb(fallbackCopy(text)); });
    } else {
      cb(fallbackCopy(text));
    }
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function shareText(text, label) {
    if (navigator.share) {
      navigator.share({ title: label || 'SNS 문구', text: text }).catch(function () {});
    } else {
      copyText(text, function (ok) {
        toast(ok ? '공유 기능이 없어 문구를 복사했어요' : '복사가 막혀 있어요');
      });
    }
  }

  /* ---------- 3단계: 사진 ---------- */

  function readImage(file, restored) {
    var fr = new FileReader();
    fr.onload = function () { addPhoto(file.name, fr.result, restored); };
    fr.readAsDataURL(file);
  }

  function addPhoto(name, src, restored) {
    if (!src) return;
    var img = new Image();
    img.onload = function () {
      var item = { name: name || '사진', src: src, img: img };
      if (!restored) item.small = shrink(img);
      photos.push(item);
      photoImgs.push(img);
      if (photos.length === 1) state.img.pick = 0;
      renderThumbs();
      if (state.step === 3) renderPhotoPanel(); else renderPhotoEmptyOnly();
      save();
    };
    img.src = src;
  }

  function shrink(img) {
    try {
      var max = 1400;
      var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s);
      c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
    } catch (e) { return img.src; }
  }

  function renderThumbs() {
    var html = photos.map(function (p, i) {
      return '<button type="button" class="thumb' + (i === state.img.pick ? ' on' : '') + '" data-i="' + i + '">' +
        '<img src="' + p.src + '" alt="">' +
        '<span class="x" data-del="' + i + '">✕</span>' +
        '</button>';
    }).join('');

    ['#thumbs', '#photoPick'].forEach(function (sel) {
      var wrap = $(sel);
      if (!wrap) return;
      wrap.innerHTML = html;
      wrap.hidden = !photos.length;
      $$('.thumb', wrap).forEach(function (b) {
        b.addEventListener('click', function (ev) {
          if (ev.target && ev.target.getAttribute('data-del') != null) {
            var i = +ev.target.getAttribute('data-del');
            photos.splice(i, 1);
            photoImgs.splice(i, 1);
            if (state.img.pick >= photos.length) state.img.pick = 0;
            renderThumbs();
            renderPhotoPanel();
            save();
            return;
          }
          state.img.pick = +b.getAttribute('data-i');
          renderThumbs();
          renderPhotoPanel();
          save();
        });
      });
    });
  }

  function renderPhotoEmptyOnly() {
    var empty = $('#photoEmpty');
    var tool = $('#photoTool');
    if (!empty || !tool) return;
    empty.hidden = photos.length > 0;
    tool.hidden = photos.length === 0;
  }

  function renderPhotoPanel() {
    var empty = $('#photoEmpty');
    var tool = $('#photoTool');
    if (!empty || !tool) return;
    empty.hidden = photos.length > 0;
    tool.hidden = photos.length === 0;
    if (!photos.length) return;

    // 자막 기본값은 제목
    if (!$('#capText').value) {
      $('#capText').value = state.img.captionText || state.source.title || '';
    }

    var grid = $('#ratioGrid');
    if (!grid.children.length) {
      grid.innerHTML = SNSPhoto.RATIOS.map(function (r) {
        return '<article class="card ratio" data-r="' + r.id + '">' +
          '<header><b>' + r.label + '</b><span>' + r.w + '×' + r.h + '</span></header>' +
          '<p class="ratio-note">' + r.note + '</p>' +
          '<div class="ratio-preview"><span class="spin">만드는 중…</span></div>' +
          '<button type="button" class="btn ghost sm" data-act="dl">⬇️ 이미지 저장</button>' +
        '</article>';
      }).join('');
    }

    var img = photoImgs[state.img.pick] || photoImgs[0];
    if (!img) return;
    var opts = {
      mode: state.img.mode,
      caption: state.img.caption ? ($('#capText').value || state.source.title || '') : ''
    };

    grid.classList.add('working');
    setTimeout(function () {
      SNSPhoto.RATIOS.forEach(function (r) {
        var canvas = SNSPhoto.render(img, r, opts);
        rendered[r.id] = canvas;
        var card = $('.ratio[data-r="' + r.id + '"]', grid);
        if (!card) return;
        var box = $('.ratio-preview', card);
        box.innerHTML = '';
        var im = document.createElement('img');
        im.src = canvas.toDataURL('image/jpeg', 0.72);
        im.alt = r.label + ' 미리보기';
        box.appendChild(im);
      });
      grid.classList.remove('working');
    }, 30);
  }

  function bindPhotoPanel() {
    $('#pickBtn2').addEventListener('click', function () { $('#fileInput').click(); });

    $$('#modeRow button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.img.mode = b.getAttribute('data-mode');
        $$('#modeRow button').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderPhotoPanel();
        save();
      });
    });

    $('#capToggle').addEventListener('change', function () {
      state.img.caption = this.checked;
      renderPhotoPanel();
      save();
    });
    $('#capText').addEventListener('input', function () {
      state.img.captionText = this.value;
      if (state.img.caption) renderPhotoPanel();
      save();
    });

    $('#ratioGrid').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act="dl"]');
      if (!btn) return;
      var card = btn.closest('.ratio');
      var id = card.getAttribute('data-r');
      var canvas = rendered[id];
      if (!canvas) { toast('아직 이미지를 만드는 중이에요'); return; }
      var ratio = SNSPhoto.RATIOS.filter(function (r) { return r.id === id; })[0];
      SNSPhoto.toBlob(canvas, function (blob) {
        SNSPhoto.saveBlob(blob, SNSPhoto.fileName(ratio, 'jpg'));
        toast(ratio.label + ' 이미지를 저장했어요');
      });
    });

    $('#zipBtn').addEventListener('click', function () {
      var list = SNSPhoto.RATIOS.filter(function (r) { return rendered[r.id]; });
      if (!list.length) { toast('아직 이미지를 만드는 중이에요'); return; }
      var btn = this;
      btn.disabled = true;
      btn.textContent = '⏳ 4종 이미지 담는 중…';
      var files = [];
      var left = list.length;
      list.forEach(function (r) {
        SNSPhoto.toBlob(rendered[r.id], function (blob) {
          files.push({ name: SNSPhoto.fileName(r, 'jpg'), blob: blob });
          if (--left === 0) {
            SNSPhoto.zip(files, function (zipBlob) {
              if (zipBlob) {
                SNSPhoto.saveBlob(zipBlob, 'sns-4종-이미지.zip');
                toast('4종 이미지를 ZIP 하나로 저장했어요');
              } else {
                toast('압축을 만들지 못했어요. 하나씩 저장해 주세요');
              }
              btn.disabled = false;
              btn.textContent = '⬇️ 4종 전체 저장 (ZIP)';
            });
          }
        });
      });
    });
  }

  /* ---------- 4단계: 일정 ---------- */

  function bindSchedule() {
    $('#schDate').value = todayYmd();
    $('#schTime').value = '10:00';

    $('#schChannels').innerHTML = CH.map(function (c, i) {
      return '<button type="button" class="chip' + (i < 2 ? ' on' : '') + '" data-ch="' + c.id + '">' +
        c.icon + ' ' + c.name + '</button>';
    }).join('');
    $$('#schChannels .chip').forEach(function (b) {
      b.addEventListener('click', function () { b.classList.toggle('on'); });
    });

    $('#schSave').addEventListener('click', function () {
      var date = $('#schDate').value;
      if (!date) { toast('날짜를 먼저 골라 주세요'); return; }
      var chs = $$('#schChannels .chip.on').map(function (b) { return b.getAttribute('data-ch'); });
      if (!chs.length) { toast('올릴 채널을 하나 이상 골라 주세요'); return; }
      state.sched.push({
        id: 's' + Date.now(),
        date: date,
        time: $('#schTime').value || '10:00',
        channels: chs,
        memo: ($('#schMemo').value || '').trim() || state.source.title || 'SNS 발행',
        done: false
      });
      state.sched.sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
      $('#schMemo').value = '';
      save();
      calCursor = new Date(date + 'T00:00:00');
      renderCal();
      renderSchedList();
      toast('발행 일정을 저장했어요');
    });

    $('#gcalBtn').addEventListener('click', function () {
      var date = $('#schDate').value;
      if (!date) { toast('날짜를 먼저 골라 주세요'); return; }
      var chs = $$('#schChannels .chip.on').map(function (b) { return b.getAttribute('data-ch'); });
      window.open(gcalUrl({
        date: date,
        time: $('#schTime').value || '10:00',
        channels: chs.length ? chs : ['ig'],
        memo: ($('#schMemo').value || '').trim() || state.source.title || 'SNS 발행'
      }), '_blank', 'noopener');
    });

    $('#calPrev').addEventListener('click', function () {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1);
      renderCal();
    });
    $('#calNext').addEventListener('click', function () {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1);
      renderCal();
    });
  }

  function chInfo(id) {
    return CH.filter(function (c) { return c.id === id; })[0] || { icon: '📌', name: id };
  }

  function gcalUrl(entry) {
    var start = new Date(entry.date + 'T' + (entry.time || '10:00') + ':00');
    var end = new Date(start.getTime() + 30 * 60000);
    function fmt(d) {
      return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' +
        pad(d.getHours()) + pad(d.getMinutes()) + '00';
    }
    var names = entry.channels.map(function (c) { return chInfo(c).name; }).join('·');
    var title = '[SNS] ' + entry.memo + ' (' + names + ')';
    var ig = state.cards.ig && state.cards.ig.text ? state.cards.ig.text : '';
    var detail = (state.source.title ? state.source.title + '\n\n' : '') +
      (ig ? ig.slice(0, 300) + (ig.length > 300 ? '…' : '') + '\n\n' : '') +
      (state.source.link ? state.source.link : '') +
      '\n\n문구·이미지: https://hanseong1007.github.io/sns-multi/';
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(title.slice(0, 120)) +
      '&dates=' + fmt(start) + '/' + fmt(end) +
      '&details=' + encodeURIComponent(detail.slice(0, 1200)) +
      '&ctz=Asia/Seoul';
  }

  function renderCal() {
    var y = calCursor.getFullYear();
    var m = calCursor.getMonth();
    $('#calTitle').textContent = y + '년 ' + (m + 1) + '월';

    var first = new Date(y, m, 1);
    var startDow = first.getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var prevDays = new Date(y, m, 0).getDate();
    var cells = [];
    var byDate = {};
    state.sched.forEach(function (s) {
      (byDate[s.date] = byDate[s.date] || []).push(s);
    });

    for (var i = 0; i < startDow; i++) {
      cells.push({ out: true, d: prevDays - startDow + i + 1 });
    }
    for (var d = 1; d <= days; d++) {
      var key = y + '-' + pad(m + 1) + '-' + pad(d);
      cells.push({ out: false, d: d, key: key, list: byDate[key] || [] });
    }
    while (cells.length % 7 !== 0) cells.push({ out: true, d: '' });

    var today = todayYmd();
    $('#calGrid').innerHTML = cells.map(function (c) {
      if (c.out) return '<div class="calcell out"><span>' + (c.d || '') + '</span></div>';
      var dots = c.list.slice(0, 4).map(function (s) {
        return '<i class="dot c' + s.channels[0] + (s.done ? ' done' : '') + '"></i>';
      }).join('');
      return '<button type="button" class="calcell' + (c.key === today ? ' today' : '') +
        (c.key === calFilter ? ' sel' : '') + '" data-date="' + c.key + '">' +
        '<span>' + c.d + '</span><div class="dots">' + dots + '</div></button>';
    }).join('');

    $$('#calGrid .calcell[data-date]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-date');
        if (calFilter === key) {
          calFilter = '';
        } else {
          calFilter = key;
          $('#schDate').value = key;
        }
        renderCal();
        renderSchedList();
      });
    });
  }

  function renderSchedList() {
    var list = state.sched.slice();
    if (calFilter) list = list.filter(function (s) { return s.date === calFilter; });
    list.sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
    $('#schCount').textContent = list.length ? '(' + list.length + ')' : '';
    var wrap = $('#schList');

    if (!list.length) {
      wrap.innerHTML = '<p class="empty-line">' + (calFilter ? '이 날짜에 저장된 일정이 없어요.' : '아직 저장한 일정이 없어요. 위에서 날짜를 골라 저장해 보세요.') + '</p>';
      return;
    }

    wrap.innerHTML = list.map(function (s) {
      var dt = new Date(s.date + 'T' + s.time + ':00');
      var dow = '일월화수목금토'[dt.getDay()];
      var chips = s.channels.map(function (c) {
        var ci = chInfo(c);
        return '<span class="mini">' + ci.icon + ' ' + ci.name + '</span>';
      }).join('');
      return '<article class="schitem' + (s.done ? ' done' : '') + '" data-id="' + s.id + '">' +
        '<div class="schwhen"><b>' + (dt.getMonth() + 1) + '/' + dt.getDate() + ' (' + dow + ')</b><span>' + s.time + '</span></div>' +
        '<div class="schbody"><p class="schmemo">' + esc(s.memo) + '</p><div class="schch">' + chips + '</div></div>' +
        '<div class="schacts">' +
          '<a class="mini-btn" href="' + gcalUrl(s) + '" target="_blank" rel="noopener">🗓️ 캘린더</a>' +
          '<button type="button" data-act="done">' + (s.done ? '↩️' : '✅') + '</button>' +
          '<button type="button" data-act="del">🗑️</button>' +
        '</div>' +
      '</article>';
    }).join('');

    $$('.schitem', wrap).forEach(function (el) {
      var id = el.getAttribute('data-id');
      $('[data-act="done"]', el).addEventListener('click', function () {
        var s = state.sched.filter(function (x) { return x.id === id; })[0];
        if (!s) return;
        s.done = !s.done;
        save();
        renderSchedList();
        renderCal();
      });
      $('[data-act="del"]', el).addEventListener('click', function () {
        if (!confirm('이 일정을 지울까요?')) return;
        state.sched = state.sched.filter(function (x) { return x.id !== id; });
        save();
        renderSchedList();
        renderCal();
        toast('일정을 지웠어요');
      });
    });
  }

  /* ---------- 시작 ---------- */

  function init() {
    restore();
    bindInputs();
    bindPhotoPanel();
    bindSchedule();
    syncForm();
    $$('#modeRow button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === state.img.mode);
    });
    $('#capToggle').checked = !!state.img.caption;
    renderThumbs();
    renderCards();
    setStep(1);

    // 앱 첫 방문이면 예시로 바로 체험할 수 있게 안내
    if (!state.source.title && !photos.length) {
      $('#title').setAttribute('placeholder', '예) 반건조 참조기 (500g, 2~3마리) — 예시 불러오기를 눌러도 됩니다');
    }

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
