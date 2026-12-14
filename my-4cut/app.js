/* ============================================================
   나만의 네컷 — app.js
   태블릿·스마트폰 4컷 포토부스
   촬영(WebRTC) → 꾸미기(프레임·필터·스티커) → PNG·A4 인쇄·갤러리·키오스크
   사진은 이 기기 안(IndexedDB)에만 저장하고 서버로 보내지 않습니다.
   ============================================================ */
(function () {
  'use strict';

  /* ────────── 작은 도구 ────────── */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var FONT = '"Pretendard","Apple SD Gothic Neo","Noto Sans KR",system-ui,-apple-system,"Malgun Gothic",sans-serif';
  var EMOJI_FONT = '"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji",' + FONT;

  function toast(msg, ms) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('on'); }, ms || 2200);
  }

  /* ────────── 테마·필터·모양 ────────── */
  var THEMES = {
    classic: { name: '클래식 화이트', bg: '#ffffff', ink: '#1b1b1b', accent: '#ff5a5f', deco: 'line', cellBorder: 'rgba(0,0,0,.14)' },
    black:   { name: '클래식 블랙', bg: '#151515', ink: '#f7f2ec', accent: '#e2b76b', deco: 'line', cellBorder: 'rgba(255,255,255,.22)' },
    pastel:  { name: '파스텔', bg: '#ffeaf1', ink: '#7a4a5e', accent: '#ff9ec0', deco: 'dots', cellBorder: 'rgba(122,74,94,.18)' },
    xmas:    { name: '크리스마스', bg: '#0e3b2e', ink: '#fff6e4', accent: '#e63946', deco: 'snow', cellBorder: 'rgba(255,246,228,.28)' },
    birthday:{ name: '생일파티', bg: '#fff4d9', ink: '#7a4a10', accent: '#ff7a59', deco: 'confetti', cellBorder: 'rgba(122,74,16,.18)' },
    church:  { name: '교회·행사', bg: '#f6f1e5', ink: '#3d3423', accent: '#b08d57', deco: 'gold', cellBorder: 'rgba(61,52,35,.2)' }
  };
  var THEME_ORDER = ['classic', 'black', 'pastel', 'xmas', 'birthday', 'church'];

  var FILTERS = {
    none:  { name: '원본', css: 'none' },
    bw:    { name: '흑백', css: 'grayscale(1) contrast(1.06)' },
    warm:  { name: '따뜻함', css: 'sepia(.32) saturate(1.18) brightness(1.04)' },
    cool:  { name: '쿨톤', css: 'saturate(.92) brightness(1.03) hue-rotate(-10deg) contrast(1.03)' },
    sepia: { name: '세피아', css: 'sepia(.82) contrast(.98) brightness(1.02)' }
  };
  var FILTER_ORDER = ['none', 'bw', 'warm', 'cool', 'sepia'];

  var SHAPES = { rect: '직각', round: '둥근', circle: '원형' };
  var STICKERS = ['❤️', '⭐', '🎀', '🎉', '🎂', '✨', '🌸', '🍀', '😊', '📸', '🕊️', '🌿'];

  /* ────────── 저장 (설정·프리셋) ────────── */
  var LS_SET = 'm4c.settings.v1';
  var LS_PRE = 'm4c.presets.v1';
  var DEF = {
    theme: 'classic', layout: 'strip', timer: 3, mirror: true, facing: 'user',
    quality: 'high', copies: 2, topText: '', bottomText: '', showDate: true,
    shape: 'round', filter: 'none', bgOverride: '', inkOverride: '',
    pin: null, autoSync: true, updatedAt: 0
  };
  var S = loadSettings();

  function loadSettings() {
    var out = {};
    for (var k in DEF) out[k] = DEF[k];
    try {
      var raw = JSON.parse(localStorage.getItem(LS_SET) || '{}') || {};
      for (var j in raw) if (j in out) out[j] = raw[j];
    } catch (e) {}
    return out;
  }
  function saveSettings() {
    S.updatedAt = Date.now();
    try { localStorage.setItem(LS_SET, JSON.stringify(S)); } catch (e) {}
    if (window.M4CSync && window.M4CSync.schedule) { try { window.M4CSync.schedule(); } catch (e) {} }
  }
  function loadPresets() {
    try { var a = JSON.parse(localStorage.getItem(LS_PRE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function savePresets(list) {
    try { localStorage.setItem(LS_PRE, JSON.stringify(list)); } catch (e) {}
    if (window.M4CSync && window.M4CSync.schedule) { try { window.M4CSync.schedule(); } catch (e) {} }
  }

  /* ────────── 갤러리 (IndexedDB) ────────── */
  var DB = (function () {
    var p = null;
    function open() {
      if (p) return p;
      p = new Promise(function (res, rej) {
        if (!window.indexedDB) { rej(new Error('no-idb')); return; }
        var r = indexedDB.open('my4cut', 1);
        r.onupgradeneeded = function () {
          var db = r.result;
          if (!db.objectStoreNames.contains('cuts')) db.createObjectStore('cuts', { keyPath: 'id' });
        };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      return p;
    }
    function tx(mode, fn) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction('cuts', mode);
          var store = t.objectStore('cuts');
          var out = fn(store);
          t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
          t.onerror = function () { rej(t.error); };
          t.onabort = function () { rej(t.error); };
        });
      });
    }
    return {
      put: function (rec) { return tx('readwrite', function (s) { return s.put(rec); }); },
      all: function () { return tx('readonly', function (s) { return s.getAll(); }).then(function (v) { return v || []; }); },
      get: function (id) { return tx('readonly', function (s) { return s.get(id); }); },
      del: function (id) { return tx('readwrite', function (s) { return s.delete(id); }); },
      clear: function () { return tx('readwrite', function (s) { return s.clear(); }); }
    };
  })();

  /* ────────── 세션 상태 ────────── */
  var session = { photos: [], logo: '', stickers: [], cutId: null, presets: loadPresets() };
  var imgCache = {};
  var stream = null;

  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { rej(new Error('img')); };
      im.src = src;
    });
  }
  function cachedImg(src) {
    if (!src) return null;
    var im = imgCache[src];
    if (im && im.complete && im.naturalWidth) return im;
    if (!im) {
      im = new Image();
      im.onload = function () { if ($('#view-studio').classList.contains('on')) drawPreview(); };
      im.src = src;
      imgCache[src] = im;
    }
    return im.complete && im.naturalWidth ? im : null;
  }

  function currentState() {
    return {
      layout: S.layout, theme: S.theme, filter: S.filter, shape: S.shape,
      bg: S.bgOverride || '', ink: S.inkOverride || '',
      topText: S.topText || '', bottomText: S.bottomText || '',
      showDate: !!S.showDate, logo: session.logo || '',
      stickers: session.stickers.map(function (s) { return { e: s.e, x: s.x, y: s.y, s: s.s }; })
    };
  }

  /* ────────── 그리기 ────────── */
  function canvasW() { return S.quality === 'normal' ? 720 : 1000; }

  function roundPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function cellPath(ctx, x, y, w, h, shape) {
    if (shape === 'circle') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); return; }
    if (shape === 'round') { roundPath(ctx, x, y, w, h, Math.min(w, h) * 0.075); return; }
    ctx.beginPath(); ctx.rect(x, y, w, h);
  }
  function drawCover(ctx, img, x, y, w, h) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    var ir = iw / ih, br = w / h, sw, sh, sx, sy;
    if (ir > br) { sh = ih; sw = sh * br; sx = (iw - sw) / 2; sy = 0; }
    else { sw = iw; sh = sw / br; sx = 0; sy = (ih - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
  function fitText(ctx, text, maxW, size, weight, x, y, font) {
    var s = size;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    font = font || FONT;
    for (;;) {
      ctx.font = weight + ' ' + s + 'px ' + font;
      if (ctx.measureText(text).width <= maxW || s <= 8) break;
      s -= Math.max(1, Math.round(size * 0.03));
    }
    ctx.fillText(text, x, y);
    return s;
  }
  function rnd(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function drawDeco(ctx, kind, W, H, m, ink, accent, headH, footH) {
    if (kind === 'line') {
      ctx.strokeStyle = 'rgba(128,128,128,.28)';
      ctx.lineWidth = Math.max(1.5, W * 0.0022);
      var ins = Math.round(m * 0.5);
      ctx.strokeRect(ins, ins, W - ins * 2, H - ins * 2);
      return;
    }
    if (kind === 'dots') {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.32;
      var r = W * 0.0055, step = W * 0.035;
      for (var y = m * 0.55; y < m + headH * 0.9; y += step) {
        for (var x = m * 0.7; x < W - m * 0.4; x += step) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      }
      for (var y2 = H - m - footH * 0.9; y2 < H - m * 0.4; y2 += step) {
        for (var x2 = m * 0.7; x2 < W - m * 0.4; x2 += step) { ctx.beginPath(); ctx.arc(x2, y2, r, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (kind === 'snow') {
      var R = rnd(7);
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = Math.max(1.2, W * 0.002);
      var spots = 26;
      for (var i = 0; i < spots; i++) {
        var sx = R() * W;
        var inHead = i % 2 === 0;
        var sy = inHead ? m * 0.4 + R() * (headH * 0.92) : H - m - footH * 0.92 + R() * (footH * 0.92);
        var s = W * (0.006 + R() * 0.008);
        for (var a = 0; a < 3; a++) {
          var ang = (Math.PI / 3) * a;
          ctx.beginPath();
          ctx.moveTo(sx - Math.cos(ang) * s, sy - Math.sin(ang) * s);
          ctx.lineTo(sx + Math.cos(ang) * s, sy + Math.sin(ang) * s);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (kind === 'confetti') {
      var C = ['#ff7a59', '#ffd166', '#5fc4c0', '#ff9ec0', '#8b7bd8'];
      var R2 = rnd(19);
      for (var k = 0; k < 40; k++) {
        var cx = R2() * W;
        var inH = k % 2 === 0;
        var cy = inH ? m * 0.4 + R2() * (headH * 0.9) : H - m - footH * 0.9 + R2() * (footH * 0.9);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(R2() * Math.PI);
        ctx.fillStyle = C[k % C.length];
        ctx.globalAlpha = 0.75;
        ctx.fillRect(-W * 0.006, -W * 0.0022, W * 0.012, W * 0.0044);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (kind === 'gold') {
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = Math.max(1.4, W * 0.0022);
      var g = Math.round(m * 0.65);
      ctx.beginPath(); ctx.moveTo(g, g); ctx.lineTo(W - g, g); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.moveTo(g, g + W * 0.012); ctx.lineTo(W - g, g + W * 0.012); ctx.stroke();
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(g, H - g); ctx.lineTo(W - g, H - g); ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.moveTo(g, H - g - W * 0.012); ctx.lineTo(W - g, H - g - W * 0.012); ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
  }

  function renderCard(canvas, st, photos) {
    var W = canvasW();
    var t = THEMES[st.theme] || THEMES.classic;
    var bg = st.bg || t.bg;
    var ink = st.ink || t.ink;
    var m = Math.round(W * 0.043);
    var gap = Math.round(W * 0.021);
    var layout = st.layout === 'grid' ? 'grid' : 'strip';
    var cellW = layout === 'grid' ? Math.floor((W - 2 * m - gap) / 2) : W - 2 * m;
    var cellH = layout === 'grid' ? cellW : Math.round(cellW * 0.75);
    var headH = Math.round(W * 0.105);
    var footH = Math.round(W * 0.175);
    var blockH = layout === 'grid' ? cellH * 2 + gap : cellH * 4 + gap * 3;
    var H = m + headH + blockH + footH + m;

    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    drawDeco(ctx, t.deco, W, H, m, ink, t.accent, headH, footH);

    /* 위쪽 문구 */
    var headY = m + headH * 0.52;
    if (st.topText) {
      ctx.fillStyle = ink;
      fitText(ctx, st.topText, W * 0.84, W * 0.056, '900', W / 2, headY);
    } else {
      ctx.fillStyle = t.accent;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(W / 2 - W * 0.045, headY - W * 0.004, W * 0.09, Math.max(2, W * 0.005));
      ctx.globalAlpha = 1;
    }

    /* 사진 4칸 */
    var startY = m + headH;
    var filterCss = (FILTERS[st.filter] || FILTERS.none).css;
    for (var i = 0; i < 4; i++) {
      var row = Math.floor(i / 2), col = i % 2;
      var x = layout === 'grid' ? m + col * (cellW + gap) : m;
      var y = layout === 'grid' ? startY + row * (cellH + gap) : startY + i * (cellH + gap);
      var ph = photos && photos[i];
      ctx.save();
      cellPath(ctx, x, y, cellW, cellH, st.shape);
      ctx.clip();
      if (ph && ph.img) {
        try { ctx.filter = filterCss; } catch (e) {}
        drawCover(ctx, ph.img, x, y, cellW, cellH);
        try { ctx.filter = 'none'; } catch (e) {}
      } else {
        ctx.fillStyle = 'rgba(140,120,130,.10)';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.fillStyle = 'rgba(120,100,110,.35)';
        ctx.font = '700 ' + Math.round(W * 0.035) + 'px ' + FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x + cellW / 2, y + cellH / 2);
      }
      ctx.restore();
      ctx.save();
      cellPath(ctx, x, y, cellW, cellH, st.shape);
      ctx.strokeStyle = t.cellBorder || 'rgba(0,0,0,.12)';
      ctx.lineWidth = Math.max(2, W * 0.0045);
      ctx.stroke();
      ctx.restore();
    }

    /* 아래쪽 문구·날짜·로고 */
    var fy = startY + blockH;
    var cy = fy + footH * 0.30;
    if (st.bottomText) {
      ctx.fillStyle = ink;
      fitText(ctx, st.bottomText, W * 0.8, W * 0.045, '800', W / 2, cy);
      cy += footH * 0.24;
    }
    if (st.showDate) {
      ctx.fillStyle = ink;
      ctx.globalAlpha = st.bottomText ? 0.72 : 0.85;
      ctx.font = '700 ' + Math.round(W * 0.032) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dateText(), W / 2, cy);
      ctx.globalAlpha = 1;
      cy += footH * 0.2;
    }
    var logoImg = cachedImg(st.logo);
    if (logoImg) {
      var lh = footH * 0.34;
      var lw = Math.min(W * 0.34, lh * (logoImg.naturalWidth / logoImg.naturalHeight || 1));
      ctx.drawImage(logoImg, (W - lw) / 2, Math.min(fy + footH - lh - m * 0.25, cy), lw, lh);
    } else if (!st.bottomText && !st.showDate) {
      ctx.fillStyle = t.accent;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(W / 2 - W * 0.045, fy + footH * 0.5, W * 0.09, Math.max(2, W * 0.005));
      ctx.globalAlpha = 1;
    }

    /* 스티커 */
    (st.stickers || []).forEach(function (s) {
      var size = (s.s || 0.13) * W;
      ctx.save();
      ctx.font = Math.round(size) + 'px ' + EMOJI_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.e, s.x * W, s.y * H);
      ctx.restore();
    });

    return { W: W, H: H };
  }

  function dateText() {
    var d = new Date();
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  /* ────────── 소리 ────────── */
  var AC = null;
  function audio() {
    if (!AC) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { AC = new C(); } catch (e) { return null; }
    }
    if (AC.state === 'suspended') { try { AC.resume(); } catch (e) {} }
    return AC;
  }
  function tick(freq, dur, vol) {
    var c = audio(); if (!c) return;
    try {
      var t = c.currentTime;
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = freq || 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.12));
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + (dur || 0.12) + 0.02);
    } catch (e) {}
  }
  function shutterSound() {
    var c = audio(); if (!c) return;
    try {
      [0, 0.075].forEach(function (delay, idx) {
        var len = 0.075;
        var buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < d.length; i++) {
          var p = i / d.length;
          d[i] = (Math.random() * 2 - 1) * Math.pow(1 - p, 5) * (idx ? 0.55 : 0.95);
        }
        var src = c.createBufferSource(); src.buffer = buf;
        var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900 + idx * 500;
        var g = c.createGain(); g.gain.value = 0.5;
        src.connect(hp); hp.connect(g); g.connect(c.destination);
        src.start(c.currentTime + delay);
      });
      tick(1568, 0.05, 0.08);
    } catch (e) {}
  }

  /* ────────── 카메라 ────────── */
  var camMsg = function (msg, retry) {
    $('#camMsg').textContent = msg;
    $('#camVeil').classList.remove('off');
    $('#camRetry').hidden = !retry;
  };
  function camReady(on) {
    if (on) $('#camVeil').classList.add('off');
    else $('#camVeil').classList.remove('off');
  }

  async function startCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camMsg('이 브라우저에서는 카메라를 열 수 없어요. 아래 ‘앨범에서 4장’으로 사진을 골라 주세요.', false);
      return false;
    }
    stopCam();
    camMsg('카메라를 준비하고 있어요…', false);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: S.facing === 'environment' ? { ideal: 'environment' } : { ideal: 'user' },
          width: { ideal: 1280 },
          height: { ideal: 960 }
        }
      });
      var v = $('#cam');
      v.srcObject = stream;
      v.classList.toggle('mirror', !!S.mirror);
      try { await v.play(); } catch (e) {}
      camReady(true);
      return true;
    } catch (e) {
      var name = (e && e.name) || '';
      var msg = '카메라를 열지 못했어요. 아래 ‘앨범에서 4장’으로 사진을 골라도 네컷을 만들 수 있어요.';
      if (name === 'NotAllowedError' || name === 'SecurityError') msg = '카메라 권한이 꺼져 있어요. 브라우저 주소창의 자물쇠에서 카메라를 허용하거나, 앨범에서 사진을 골라 주세요.';
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') msg = '카메라를 찾지 못했어요. 앨범에서 사진 4장을 골라 주세요.';
      else if (name === 'NotReadableError') msg = '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
      camMsg(msg, true);
      return false;
    }
  }
  function stopCam() {
    if (stream) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      stream = null;
    }
    var v = $('#cam');
    if (v) { try { v.srcObject = null; } catch (e) {} }
  }

  /* ────────── 촬영 ────────── */
  var capturing = false;

  function countdownUi(cdEl, numEl, secs) {
    return new Promise(function (resolve) {
      cdEl.hidden = false;
      var n = secs;
      numEl.textContent = n;
      bump(numEl);
      tick(n <= 3 ? 1046 : 880, 0.09, 0.14);
      var iv = setInterval(function () {
        n--;
        if (n <= 0) { clearInterval(iv); cdEl.hidden = true; return resolve(); }
        numEl.textContent = n;
        bump(numEl);
        tick(n <= 3 ? 1046 : 880, 0.09, 0.14);
      }, 1000);
    });
  }
  function bump(el) {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  function doFlash(el) {
    el.classList.remove('go');
    void el.offsetWidth;
    el.classList.add('go');
    setTimeout(function () { el.classList.remove('go'); }, 420);
  }

  function grabFrame(video) {
    var vw = video.videoWidth || 1280, vh = video.videoHeight || 960;
    var maxSide = S.quality === 'normal' ? 900 : 1400;
    var sc = Math.min(1, maxSide / Math.max(vw, vh));
    var w = Math.round(vw * sc), h = Math.round(vh * sc);
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var x = c.getContext('2d');
    if (S.mirror) { x.translate(w, 0); x.scale(-1, 1); }
    x.drawImage(video, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.92);
  }

  async function captureFour(opts) {
    var video = opts.video;
    var out = [];
    for (var i = 0; i < 4; i++) {
      var secs = i === 0 ? S.timer : 3;
      await countdownUi(opts.cd, opts.num, secs);
      doFlash(opts.flash);
      shutterSound();
      var url = grabFrame(video);
      var img = await loadImg(url);
      out.push({ dataUrl: url, img: img });
      if (opts.onPhoto) opts.onPhoto(out);
      if (opts.onShot) opts.onShot(out.length);
      await sleep(280);
    }
    return out;
  }

  async function shoot() {
    if (capturing) return;
    if (!stream) {
      var ok = await startCam();
      if (!ok) { toast('카메라 없이도 앨범에서 4장을 고를 수 있어요'); return; }
    }
    capturing = true;
    var btn = $('#btnShoot');
    btn.disabled = true;
    session.photos = [];
    session.stickers = [];
    session.logo = '';
    session.cutId = null;
    renderShots();
    $('#shotBadge').hidden = false;
    $('#shotBadge').textContent = '1 / 4';
    try {
      var photos = await captureFour({
        video: $('#cam'), cd: $('#countdown'), num: $('#countNum'), flash: $('#flash'),
        onPhoto: function (list) {
          session.photos = list.slice();
          renderShots();
          $('#shotBadge').textContent = Math.min(list.length, 4) + ' / 4';
        }
      });
      session.photos = photos;
      renderShots();
      $('#shotBadge').hidden = true;
      toast('4컷 완성! 꾸미기로 이동합니다');
      openStudio(false);
    } catch (e) {
      toast('촬영 중 문제가 생겼어요. 다시 시도해 주세요');
    } finally {
      capturing = false;
      btn.disabled = false;
    }
  }

  function renderShots() {
    var host = $('#shots');
    host.innerHTML = '';
    for (var i = 0; i < 4; i++) {
      var d = document.createElement('div');
      d.className = 'shot' + (session.photos[i] ? ' filled' : '');
      var n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(i + 1);
      d.appendChild(n);
      if (session.photos[i]) {
        var im = document.createElement('img');
        im.src = session.photos[i].dataUrl;
        im.alt = (i + 1) + '번째 사진';
        d.appendChild(im);
      }
      host.appendChild(d);
    }
    $('#btnGoStudio').disabled = session.photos.length < 1;
  }

  /* ────────── 앨범에서 4장 ────────── */
  async function albumPicked(files) {
    var list = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); }).slice(0, 4);
    if (!list.length) return;
    if (list.length < 4) toast('4장을 고르면 좋아요. 고른 ' + list.length + '장으로 채웁니다');
    try {
      var photos = [];
      for (var i = 0; i < list.length; i++) photos.push(await fileToPhoto(list[i]));
      while (photos.length < 4) photos.push(photos[photos.length - 1]);
      session.photos = photos.slice(0, 4);
      session.stickers = [];
      session.cutId = null;
      renderShots();
      toast('앨범 사진으로 4컷을 만들었어요');
      openStudio(false);
    } catch (e) {
      toast('사진을 읽지 못했어요. 다른 사진으로 해 보세요');
    }
  }
  function fileToPhoto(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        loadImg(String(fr.result)).then(function (img) {
          var maxSide = 1400;
          var w = img.naturalWidth, h = img.naturalHeight;
          var sc = Math.min(1, maxSide / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.round(w * sc); c.height = Math.round(h * sc);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          var url = c.toDataURL('image/jpeg', 0.9);
          loadImg(url).then(function (im2) { res({ dataUrl: url, img: im2 }); }, rej);
        }, rej);
      };
      fr.onerror = function () { rej(new Error('read')); };
      fr.readAsDataURL(file);
    });
  }

  /* ────────── 꾸미기 ────────── */
  function drawPreview() {
    var canvas = $('#preview');
    if (!session.photos.length) {
      canvas.classList.add('hide');
      $('#studioEmpty').hidden = false;
      return;
    }
    canvas.classList.remove('hide');
    $('#studioEmpty').hidden = true;
    renderCard(canvas, currentState(), session.photos);
  }

  function openStudio(announce) {
    drawPreview();
    go('studio');
    if (session.photos.length) {
      if (!session.cutId) session.cutId = 'c' + Date.now().toString(36);
      scheduleCutSave();
    }
    if (announce) setTimeout(function () { toast('테마와 스티커로 꾸며 보세요'); }, 400);
  }

  /* 화면의 입력값을 설정으로 모은다 */
  function syncControlsFromSettings() {
    $$('#segLayout button, #chipsLayout .chip').forEach(function (b) { b.classList.toggle('on', b.dataset.layout === S.layout); });
    $$('#segTimer button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.timer) === Number(S.timer)); });
    $('#inpTop').value = S.topText || '';
    $('#inpBottom').value = S.bottomText || '';
    $('#chkDate').checked = !!S.showDate;
    $('#colBg').value = S.bgOverride || (THEMES[S.theme] || THEMES.classic).bg;
    $('#colInk').value = S.inkOverride || (THEMES[S.theme] || THEMES.classic).ink;
    $('#btnMirror').classList.toggle('on', !!S.mirror);
    $('#btnLogoClear').hidden = !session.logo;
    $('#selCopies').value = String(S.copies);
    $('#selQuality').value = S.quality;
    $('#chkAutoSync').checked = S.autoSync !== false;
    renderChips();
  }

  function chip(label, cls, on, attrs) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (cls ? ' ' + cls : '') + (on ? ' on' : '');
    b.innerHTML = label;
    if (attrs) for (var k in attrs) b.setAttribute(k, attrs[k]);
    return b;
  }

  function renderChips() {
    /* 테마 */
    var tc = $('#themeChips');
    tc.innerHTML = '';
    THEME_ORDER.forEach(function (id) {
      var t = THEMES[id];
      var b = chip('<span class="sw" style="background:' + t.bg + ';border-color:' + t.accent + '"></span>' + t.name, 'theme', S.theme === id);
      b.dataset.theme = id;
      b.onclick = function () {
        S.theme = id;
        S.bgOverride = '';
        S.inkOverride = '';
        saveSettings();
        syncControlsFromSettings();
        drawPreview();
        scheduleCutSave();
      };
      tc.appendChild(b);
    });

    /* 필터 */
    var fc = $('#filterChips');
    fc.innerHTML = '';
    FILTER_ORDER.forEach(function (id) {
      var b = chip(FILTERS[id].name, '', S.filter === id);
      b.dataset.filter = id;
      b.onclick = function () { S.filter = id; saveSettings(); renderChips(); drawPreview(); scheduleCutSave(); };
      fc.appendChild(b);
    });

    /* 모양 */
    var sc = $('#shapeChips');
    sc.innerHTML = '';
    Object.keys(SHAPES).forEach(function (id) {
      var b = chip(SHAPES[id], '', S.shape === id);
      b.dataset.shape = id;
      b.onclick = function () { S.shape = id; saveSettings(); renderChips(); drawPreview(); scheduleCutSave(); };
      sc.appendChild(b);
    });

    /* 스티커 */
    var kc = $('#stickerChips');
    if (!kc.dataset.done) {
      STICKERS.forEach(function (e) {
        var b = chip(e, '', false);
        b.onclick = function () {
          if (!session.photos.length) { toast('먼저 사진을 찍어 주세요'); return; }
          var size = 0.12 + Math.random() * 0.02;
          session.stickers.push({ e: e, x: 0.18 + Math.random() * 0.64, y: 0.72 + Math.random() * 0.18, s: size });
          drawPreview();
          scheduleCutSave();
          toast(e + ' 스티커를 붙였어요 — 끌어서 옮길 수 있어요');
        };
        kc.appendChild(b);
      });
      kc.dataset.done = '1';
    }

    renderPresets();
  }

  function renderPresets() {
    var host = $('#presetChips');
    host.innerHTML = '';
    if (!session.presets.length) {
      var p = document.createElement('span');
      p.className = 'hint';
      p.textContent = '저장한 프리셋이 없어요. 지금 설정을 저장해 두면 다음에 한 번에 불러옵니다.';
      host.appendChild(p);
      return;
    }
    session.presets.slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).forEach(function (pre) {
      var b = chip(pre.name, '', false);
      b.onclick = function () { applyPreset(pre); };
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'linkbtn';
      del.style.marginLeft = '6px';
      del.textContent = '×';
      del.title = '프리셋 지우기';
      del.onclick = function (ev) {
        ev.stopPropagation();
        session.presets = session.presets.filter(function (x) { return x.id !== pre.id; });
        savePresets(session.presets);
        renderPresets();
        toast('프리셋을 지웠어요');
      };
      var wrapEl = document.createElement('span');
      wrapEl.style.display = 'inline-flex';
      wrapEl.style.alignItems = 'center';
      wrapEl.appendChild(b);
      wrapEl.appendChild(del);
      host.appendChild(wrapEl);
    });
  }

  function applyPreset(pre) {
    ['theme', 'layout', 'filter', 'shape', 'bgOverride', 'inkOverride', 'topText', 'bottomText'].forEach(function (k) {
      if (pre[k] !== undefined) S[k] = pre[k];
    });
    if (pre.showDate !== undefined) S.showDate = !!pre.showDate;
    if (pre.logo) { session.logo = pre.logo; }
    saveSettings();
    syncControlsFromSettings();
    drawPreview();
    scheduleCutSave();
    toast('‘' + pre.name + '’ 프리셋을 불러왔어요');
  }

  function savePreset() {
    var name = ($('#inpPresetName').value || '').trim();
    if (!name) { toast('프리셋 이름을 적어 주세요'); $('#inpPresetName').focus(); return; }
    var pre = {
      id: 'p' + Date.now().toString(36), name: name, at: Date.now(),
      theme: S.theme, layout: S.layout, filter: S.filter, shape: S.shape,
      bgOverride: S.bgOverride, inkOverride: S.inkOverride,
      topText: S.topText, bottomText: S.bottomText, showDate: S.showDate,
      logo: session.logo || ''
    };
    session.presets = session.presets.filter(function (p) { return p.name !== name; });
    session.presets.push(pre);
    savePresets(session.presets);
    $('#inpPresetName').value = '';
    renderPresets();
    toast('‘' + name + '’ 프리셋을 저장했어요');
  }

  /* 스티커 끌기 */
  function bindStickerDrag() {
    var canvas = $('#preview');
    var drag = null;
    function pos(ev) {
      var r = canvas.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width;
      var y = (ev.clientY - r.top) / r.height;
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }
    canvas.addEventListener('pointerdown', function (ev) {
      if (!session.stickers.length) return;
      var p = pos(ev);
      for (var i = session.stickers.length - 1; i >= 0; i--) {
        var s = session.stickers[i];
        var dx = Math.abs(p.x - s.x), dy = Math.abs(p.y - s.y);
        if (dx < 0.09 && dy < 0.05) {
          drag = { i: i };
          canvas.setPointerCapture(ev.pointerId);
          ev.preventDefault();
          return;
        }
      }
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var p = pos(ev);
      var s = session.stickers[drag.i];
      s.x = p.x; s.y = p.y;
      drawPreview();
    });
    canvas.addEventListener('pointerup', function () {
      if (!drag) return;
      drag = null;
      scheduleCutSave();
    });
    canvas.addEventListener('pointercancel', function () { drag = null; });
  }

  /* ────────── 갤러리 저장 ────────── */
  var cutTimer = null;
  function scheduleCutSave() {
    clearTimeout(cutTimer);
    cutTimer = setTimeout(function () { saveCutNow(); }, 900);
  }
  function makeThumb() {
    return new Promise(function (res) {
      var st = currentState();
      var c = document.createElement('canvas');
      var keep = S.quality;
      S.quality = 'normal';
      /* 썸네일은 작게 그린다 */
      renderCard(c, st, session.photos);
      S.quality = keep;
      var t = document.createElement('canvas');
      var w = 360, h = Math.round(c.height * (360 / c.width));
      t.width = w; t.height = h;
      t.getContext('2d').drawImage(c, 0, 0, w, h);
      res(t.toDataURL('image/jpeg', 0.72));
    });
  }
  async function saveCutNow() {
    if (!session.photos.length || !session.cutId) return;
    try {
      var thumb = await makeThumb();
      var rec = {
        id: session.cutId,
        at: Date.now(),
        layout: S.layout,
        state: currentState(),
        photos: session.photos.map(function (p) { return p.dataUrl; }),
        thumb: thumb
      };
      await DB.put(rec);
      renderGallery();
    } catch (e) {}
  }

  async function renderGallery() {
    var grid = $('#galGrid');
    var cuts = [];
    try { cuts = await DB.all(); } catch (e) { cuts = []; }
    cuts.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    grid.innerHTML = '';
    $('#galCount').textContent = cuts.length ? cuts.length + '장' : '';
    $('#galEmpty').hidden = cuts.length > 0;
    cuts.forEach(function (c) {
      var card = document.createElement('div');
      card.className = 'card';
      var im = document.createElement('img');
      im.src = c.thumb || '';
      im.alt = '네컷 사진';
      im.loading = 'lazy';
      var meta = document.createElement('div');
      meta.className = 'meta';
      var d = new Date(c.at || Date.now());
      meta.textContent = (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      card.appendChild(im);
      card.appendChild(meta);
      card.onclick = function () { openCutActions(c); };
      grid.appendChild(card);
    });
  }

  function openCutActions(cut) {
    showModal(
      '<h3>저장한 네컷</h3><p class="mdesc">' + new Date(cut.at).toLocaleString('ko-KR') + '</p>' +
      '<div class="mbtns">' +
      '<button type="button" class="btn primary" data-act="edit">🎨 다시 꾸미기</button>' +
      '<button type="button" class="btn" data-act="save">💾 PNG 저장</button>' +
      '<button type="button" class="btn" data-act="print">🖨️ A4 인쇄</button>' +
      '<button type="button" class="btn danger" data-act="del">🗑️ 삭제</button>' +
      '<button type="button" class="btn" data-act="close">닫기</button>' +
      '</div>',
      function (root, close) {
        root.querySelector('[data-act="close"]').onclick = close;
        root.querySelector('[data-act="edit"]').onclick = async function () {
          close();
          await loadCut(cut, true);
        };
        root.querySelector('[data-act="save"]').onclick = async function () {
          var canvas = await renderCutCanvas(cut);
          canvas.toBlob(function (b) { downloadBlob(b, fileName()); }, 'image/png');
          close();
          toast('PNG로 저장했어요');
        };
        root.querySelector('[data-act="print"]').onclick = async function () {
          var canvas = await renderCutCanvas(cut);
          close();
          printCard(canvas);
        };
        root.querySelector('[data-act="del"]').onclick = async function () {
          close();
          if (!confirm('이 네컷을 갤러리에서 지울까요? 되돌릴 수 없어요.')) return;
          try { await DB.del(cut.id); } catch (e) {}
          if (session.cutId === cut.id) session.cutId = null;
          renderGallery();
          toast('지웠어요');
        };
      }
    );
  }

  async function loadCut(cut, autosave) {
    try {
      var photos = [];
      for (var i = 0; i < cut.photos.length; i++) {
        var img = await loadImg(cut.photos[i]);
        photos.push({ dataUrl: cut.photos[i], img: img });
      }
      session.photos = photos;
      session.cutId = cut.id;
      var st = cut.state || {};
      ['theme', 'layout', 'filter', 'shape', 'bgOverride', 'inkOverride', 'topText', 'bottomText'].forEach(function (k) {
        if (st[k] !== undefined) S[k] = st[k];
      });
      if (st.showDate !== undefined) S.showDate = !!st.showDate;
      session.logo = st.logo || '';
      session.stickers = (st.stickers || []).map(function (s) { return { e: s.e, x: s.x, y: s.y, s: s.s }; });
      saveSettings();
      syncControlsFromSettings();
      drawPreview();
      go('studio');
      if (autosave) toast('사진을 불러왔어요. 다시 꾸며 보세요');
    } catch (e) {
      toast('이 네컷을 불러오지 못했어요');
    }
  }

  async function renderCutCanvas(cut) {
    var photos = [];
    for (var i = 0; i < (cut.photos || []).length; i++) {
      photos.push({ dataUrl: cut.photos[i], img: await loadImg(cut.photos[i]) });
    }
    var c = document.createElement('canvas');
    renderCard(c, cut.state || {}, photos);
    return c;
  }

  /* ────────── 저장·공유·인쇄 ────────── */
  function fileName() {
    var d = new Date();
    return '나만의네컷_' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '.png';
  }
  function downloadBlob(blob, name) {
    if (!blob) { toast('사진을 만들지 못했어요'); return; }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 12000);
  }
  function previewCanvas() { return $('#preview'); }
  function needPhotos() {
    if (!session.photos.length) { toast('먼저 사진을 찍어 주세요'); return false; }
    return true;
  }

  function savePng() {
    if (!needPhotos()) return;
    var canvas = previewCanvas();
    if (!canvas.toBlob) { toast('이 브라우저에서는 저장이 어려워요'); return; }
    canvas.toBlob(function (b) {
      downloadBlob(b, fileName());
      toast('PNG로 저장했어요 — 다운로드 폴더를 확인해 주세요');
    }, 'image/png');
  }

  async function sharePng() {
    if (!needPhotos()) return;
    var canvas = previewCanvas();
    var name = fileName();
    try {
      var blob = await new Promise(function (res) { canvas.toBlob(res, 'image/png'); });
      var file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: '나만의 네컷' });
        return;
      }
      downloadBlob(blob, name);
      toast('공유를 지원하지 않아 PNG로 저장했어요');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('공유하지 못했어요. PNG로 저장해 주세요');
    }
  }

  function printCard(canvas) {
    var url = canvas.toDataURL('image/jpeg', 0.94);
    var copies = Math.max(2, Math.min(6, Number(S.copies) || 2));
    var rows = Math.ceil(copies / 2);
    var ph = ((281 - (rows - 1) * 6) / rows).toFixed(1);
    var img = '<img alt="네컷" src="' + url + '">';
    var imgs = '';
    for (var i = 0; i < copies; i++) imgs += img;
    $('#printRoot').innerHTML = '<div class="sheet" style="--ph:' + ph + 'mm">' + imgs + '</div>';
    setTimeout(function () {
      try { window.print(); }
      catch (e) { toast('인쇄 창을 열지 못했어요'); }
    }, 80);
  }

  /* ────────── 설정 · PIN ────────── */
  function b64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function randHex(n) {
    var a = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  async function hashPin(pin, salt) {
    var data = new TextEncoder().encode((salt || '') + '|' + pin);
    if (window.crypto && crypto.subtle) {
      var buf = await crypto.subtle.digest('SHA-256', data);
      return b64(new Uint8Array(buf));
    }
    /* 아주 오래된 브라우저용 간단 해시 (보안 경고: PIN은 기기 잠금용) */
    var h = 5381;
    for (var i = 0; i < data.length; i++) h = ((h * 33) ^ data[i]) >>> 0;
    return 'w' + h.toString(16);
  }
  async function checkPin(pin) {
    if (!S.pin || !S.pin.hash) return true;
    var h = await hashPin(pin, S.pin.salt);
    return h === S.pin.hash;
  }
  async function setPin(pin) {
    var salt = randHex(8);
    S.pin = { salt: salt, hash: await hashPin(pin, salt) };
    saveSettings();
  }

  let unlocked = false;
  function openSettings() {
    if (S.pin && !unlocked) {
      $('#setLock').hidden = false;
      $('#setBody').hidden = true;
      $('#setPin').value = '';
      $('#setPinMsg').textContent = '';
      setTimeout(function () { $('#setPin').focus(); }, 120);
    } else {
      showSetBody();
    }
  }
  function showSetBody() {
    $('#setLock').hidden = true;
    $('#setBody').hidden = false;
    refreshSettingsUi();
  }
  function refreshSettingsUi() {
    $('#pinState').textContent = S.pin ? 'PIN 설정됨 — 키오스크를 나갈 때 PIN을 묻습니다.' : '아직 없음 — 키오스크에서 나갈 때 PIN을 묻습니다.';
    $('#btnPinSet').textContent = S.pin ? 'PIN 바꾸기' : 'PIN 정하기';
    var info = window.M4CSync ? window.M4CSync.info() : null;
    var st = $('#syncState');
    if (info && info.url) {
      st.textContent = '연결됨 · rev ' + (info.rev || 0);
      st.classList.remove('off');
      $('#inpSyncUrl').value = info.url;
      $('#btnSyncOff').hidden = false;
    } else {
      st.textContent = '연결 안 됨';
      st.classList.add('off');
      $('#btnSyncOff').hidden = true;
    }
    $('#chkAutoSync').checked = S.autoSync !== false;
  }

  /* ────────── 모달 ────────── */
  function showModal(html, bind) {
    var m = $('#modal');
    var card = $('#modalCard');
    card.innerHTML = html;
    m.hidden = false;
    var close = function () { m.hidden = true; card.innerHTML = ''; };
    var bg = card.parentNode.querySelector('.modalbg');
    bg.onclick = close;
    if (bind) bind(card, close);
    return close;
  }
  function askPin(title, desc, cb) {
    showModal(
      '<h3>' + title + '</h3><p class="mdesc">' + desc + '</p>' +
      '<div class="inps"><input class="inp pin" id="askPin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="••••"></div>' +
      '<p class="authmsg" id="askPinMsg"></p>' +
      '<div class="mbtns"><button type="button" class="btn primary" data-ok="1">확인</button><button type="button" class="btn" data-cancel="1">취소</button></div>',
      function (root, close) {
        var inp = root.querySelector('#askPin');
        var msg = root.querySelector('#askPinMsg');
        setTimeout(function () { inp.focus(); }, 120);
        var go = async function () {
          var v = inp.value.trim();
          if (!v) { msg.textContent = 'PIN을 넣어 주세요'; return; }
          var ok = await checkPin(v);
          if (!ok) { msg.textContent = 'PIN이 맞지 않아요'; inp.value = ''; return; }
          close();
          cb();
        };
        root.querySelector('[data-ok="1"]').onclick = go;
        root.querySelector('[data-cancel="1"]').onclick = close;
        inp.onkeydown = function (ev) { if (ev.key === 'Enter') go(); };
      }
    );
  }
  function askNewPin() {
    showModal(
      '<h3>' + (S.pin ? 'PIN 바꾸기' : '관리자 PIN 정하기') + '</h3>' +
      '<p class="mdesc">숫자 4자리 이상으로 정해 주세요. 잊으면 앱을 지우기 전에는 풀 수 없어요.</p>' +
      '<div class="inps">' +
      '<input class="inp pin" id="np1" type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="새 PIN">' +
      '<input class="inp pin" id="np2" type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="한 번 더">' +
      '</div><p class="authmsg" id="npMsg"></p>' +
      '<div class="mbtns"><button type="button" class="btn primary" data-ok="1">저장</button>' +
      (S.pin ? '<button type="button" class="btn danger" data-del="1">PIN 없애기</button>' : '') +
      '<button type="button" class="btn" data-cancel="1">취소</button></div>',
      function (root, close) {
        var a = root.querySelector('#np1'), b = root.querySelector('#np2'), msg = root.querySelector('#npMsg');
        root.querySelector('[data-cancel="1"]').onclick = close;
        var del = root.querySelector('[data-del="1"]');
        if (del) del.onclick = async function () {
          if (!confirm('PIN을 없애면 누구나 키오스크에서 나갈 수 있어요. 없앨까요?')) return;
          S.pin = null; saveSettings(); close(); refreshSettingsUi(); toast('PIN을 없앴어요');
        };
        root.querySelector('[data-ok="1"]').onclick = async function () {
          var v1 = a.value.trim(), v2 = b.value.trim();
          if (v1.length < 4) { msg.textContent = '4자리 이상으로 정해 주세요'; return; }
          if (v1 !== v2) { msg.textContent = '두 번 넣은 PIN이 달라요'; return; }
          await setPin(v1);
          close();
          refreshSettingsUi();
          toast('PIN을 저장했어요');
        };
      }
    );
  }

  /* ────────── 라우팅 ────────── */
  function go(tab) {
    document.body.dataset.view = tab;
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + tab); });
    $$('.tabbar .tab').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    if (tab === 'capture') {
      if (!stream) startCam();
    } else if (!K.on) {
      stopCam();
    }
    if (tab === 'gallery') renderGallery();
    if (tab === 'settings') openSettings();
    if (tab === 'studio') drawPreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ────────── 키오스크 ────────── */
  var K = { on: false, photos: [], theme: '', timer: null, auto: null, autoLeft: 0 };

  function kStep(n) {
    [1, 2, 3].forEach(function (i) { $('#kStep' + i).classList.toggle('on', i === n); });
  }
  async function kioskOpen() {
    K.on = true;
    K.photos = [];
    K.theme = S.theme;
    $('#kiosk').hidden = false;
    document.body.style.overflow = 'hidden';
    kStep(1);
    try { if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); } catch (e) {}
    var ok = await startCam();
    if (ok && stream) {
      var kv = $('#kcam');
      kv.srcObject = stream;
      kv.classList.toggle('mirror', !!S.mirror);
      try { await kv.play(); } catch (e) {}
    }
  }
  function kioskClose() {
    K.on = false;
    K.photos = [];
    clearInterval(K.auto);
    $('#kiosk').hidden = true;
    document.body.style.overflow = '';
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (e) {}
    if ($('#view-capture').classList.contains('on')) startCam(); else stopCam();
  }
  async function kioskStart() {
    if (!stream) {
      var ok = await startCam();
      if (!ok) { toast('카메라를 열지 못했어요. 관리자에게 알려 주세요'); return; }
      var kv = $('#kcam');
      kv.srcObject = stream;
      kv.classList.toggle('mirror', !!S.mirror);
      try { await kv.play(); } catch (e) {}
    }
    kStep(2);
    $('#kMsg').textContent = '화면을 봐 주세요';
    $('#kShotBadge').hidden = false;
    $('#kShotBadge').textContent = '1 / 4';
    try {
      var photos = await captureFour({
        video: $('#kcam'), cd: $('#kCount'), num: $('#kCountNum'), flash: $('#kFlash'),
        onShot: function (n) { $('#kShotBadge').textContent = Math.min(n + 1, 4) + ' / 4'; }
      });
      K.photos = photos;
      $('#kShotBadge').hidden = true;
      session.photos = photos;
      session.stickers = [];
      session.cutId = 'c' + Date.now().toString(36);
      kioskResult();
    } catch (e) {
      toast('촬영에 문제가 생겼어요');
      kStep(1);
    }
  }
  function kioskResult() {
    kStep(3);
    renderKioskThemes();
    drawKiosk();
    startKioskAuto(30);
  }
  function renderKioskThemes() {
    var host = $('#kThemes');
    host.innerHTML = '';
    THEME_ORDER.forEach(function (id) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (K.theme === id ? ' on' : '');
      b.textContent = THEMES[id].name;
      b.onclick = function () { K.theme = id; renderKioskThemes(); drawKiosk(); };
      host.appendChild(b);
    });
  }
  function drawKiosk() {
    var st = currentState();
    st.theme = K.theme || st.theme;
    st.bg = ''; st.ink = '';
    st.stickers = [];
    st.topText = S.topText || '';
    st.bottomText = S.bottomText || '';
    renderCard($('#kcanvas'), st, K.photos);
  }
  function startKioskAuto(secs) {
    clearInterval(K.auto);
    K.autoLeft = secs;
    $('#kAuto').textContent = secs + '초 뒤 처음 화면으로 돌아갑니다';
    K.auto = setInterval(function () {
      K.autoLeft--;
      if (K.autoLeft <= 0) { clearInterval(K.auto); kioskReset(); return; }
      $('#kAuto').textContent = K.autoLeft + '초 뒤 처음 화면으로 돌아갑니다';
    }, 1000);
  }
  function kioskReset() {
    clearInterval(K.auto);
    K.photos = [];
    kStep(1);
  }
  function kioskSave() {
    var c = $('#kcanvas');
    c.toBlob(function (b) {
      downloadBlob(b, fileName());
      toast('손님 사진을 저장했어요');
      startKioskAuto(15);
    }, 'image/png');
  }

  /* ────────── 이벤트 연결 ────────── */
  function bind() {
    /* 탭 */
    $$('.tabbar .tab').forEach(function (b) {
      b.onclick = function () { go(b.dataset.tab); };
    });
    $$('[data-goto]').forEach(function (b) {
      b.onclick = function () { go(b.dataset.goto); };
    });

    /* 촬영 */
    $('#btnShoot').onclick = function () { audio(); shoot(); };
    $('#btnAlbum').onclick = function () { $('#inpAlbum').click(); };
    $('#inpAlbum').onchange = function (e) { albumPicked(e.target.files); e.target.value = ''; };
    $('#btnGoStudio').onclick = function () { openStudio(false); };
    $('#camRetry').onclick = function () { startCam(); };
    $('#btnFlip').onclick = function () {
      S.facing = S.facing === 'user' ? 'environment' : 'user';
      saveSettings();
      startCam();
      toast(S.facing === 'user' ? '전면 카메라' : '후면 카메라');
    };
    $('#btnMirror').onclick = function () {
      S.mirror = !S.mirror;
      saveSettings();
      $('#btnMirror').classList.toggle('on', S.mirror);
      $('#cam').classList.toggle('mirror', !!S.mirror);
      $('#camHint').textContent = S.mirror ? '거울처럼 보여요 · 사진도 거울처럼 저장' : '카메라 화면 그대로 저장';
      if (K.on) $('#kcam').classList.toggle('mirror', !!S.mirror);
    };
    $$('#segLayout button').forEach(function (b) {
      b.onclick = function () {
        S.layout = b.dataset.layout;
        saveSettings();
        $$('#segLayout button').forEach(function (x) { x.classList.toggle('on', x === b); });
        $$('#chipsLayout .chip').forEach(function (x) { x.classList.toggle('on', x.dataset.layout === S.layout); });
        drawPreview();
        scheduleCutSave();
      };
    });
    $$('#segTimer button').forEach(function (b) {
      b.onclick = function () {
        S.timer = Number(b.dataset.timer);
        saveSettings();
        $$('#segTimer button').forEach(function (x) { x.classList.toggle('on', x === b); });
        $('#kSecs').textContent = String(S.timer + 9);
      };
    });

    /* 꾸미기 */
    $$('#chipsLayout .chip').forEach(function (b) {
      b.onclick = function () {
        S.layout = b.dataset.layout;
        saveSettings();
        $$('#chipsLayout .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
        $$('#segLayout button').forEach(function (x) { x.classList.toggle('on', x.dataset.layout === S.layout); });
        drawPreview();
        scheduleCutSave();
      };
    });
    var textTimer = null;
    function textChange() {
      S.topText = $('#inpTop').value.trim();
      S.bottomText = $('#inpBottom').value.trim();
      saveSettings();
      clearTimeout(textTimer);
      textTimer = setTimeout(function () { drawPreview(); scheduleCutSave(); }, 220);
    }
    $('#inpTop').oninput = textChange;
    $('#inpBottom').oninput = textChange;
    $('#chkDate').onchange = function () { S.showDate = $('#chkDate').checked; saveSettings(); drawPreview(); scheduleCutSave(); };
    $('#colBg').oninput = function () { S.bgOverride = $('#colBg').value; saveSettings(); drawPreview(); scheduleCutSave(); };
    $('#colInk').oninput = function () { S.inkOverride = $('#colInk').value; saveSettings(); drawPreview(); scheduleCutSave(); };
    $('#btnColReset').onclick = function () {
      S.bgOverride = ''; S.inkOverride = '';
      saveSettings();
      syncControlsFromSettings();
      drawPreview();
      scheduleCutSave();
    };
    $('#inpLogo').onchange = async function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        var p = await fileToPhoto(f);
        /* 로고는 작게 줄여 둔다 */
        var img = p.img;
        var maxSide = 420;
        var sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * sc));
        c.height = Math.max(1, Math.round(img.naturalHeight * sc));
        var cx = c.getContext('2d');
        cx.drawImage(img, 0, 0, c.width, c.height);
        var url = c.toDataURL('image/png');
        session.logo = url;
        imgCache[url] = null;
        await loadImg(url).then(function (im) { imgCache[url] = im; });
        $('#btnLogoClear').hidden = false;
        drawPreview();
        scheduleCutSave();
        toast('로고를 넣었어요');
      } catch (err) { toast('이미지를 읽지 못했어요'); }
    };
    $('#btnLogoClear').onclick = function () {
      session.logo = '';
      $('#btnLogoClear').hidden = true;
      drawPreview();
      scheduleCutSave();
    };
    $('#btnStickerUndo').onclick = function () {
      if (!session.stickers.length) { toast('지울 스티커가 없어요'); return; }
      session.stickers.pop();
      drawPreview();
      scheduleCutSave();
    };
    $('#btnPresetSave').onclick = savePreset;

    /* 저장·공유·인쇄 */
    $('#btnSavePng').onclick = savePng;
    $('#btnShare').onclick = sharePng;
    $('#btnPrint').onclick = function () {
      if (!needPhotos()) return;
      printCard(previewCanvas());
    };

    /* 설정 */
    $('#btnSetUnlock').onclick = async function () {
      var v = $('#setPin').value.trim();
      if (!v) { $('#setPinMsg').textContent = 'PIN을 넣어 주세요'; return; }
      if (await checkPin(v)) { unlocked = true; showSetBody(); }
      else { $('#setPinMsg').textContent = 'PIN이 맞지 않아요'; $('#setPin').value = ''; }
    };
    $('#setPin').onkeydown = function (ev) { if (ev.key === 'Enter') $('#btnSetUnlock').click(); };
    $('#btnPinSet').onclick = askNewPin;
    $('#selCopies').onchange = function () { S.copies = Number($('#selCopies').value) || 2; saveSettings(); };
    $('#selQuality').onchange = function () { S.quality = $('#selQuality').value === 'normal' ? 'normal' : 'high'; saveSettings(); drawPreview(); scheduleCutSave(); };
    $('#chkAutoSync').onchange = function () {
      S.autoSync = $('#chkAutoSync').checked;
      saveSettings();
      if (window.M4CSync) window.M4CSync.setAuto(S.autoSync);
    };
    $('#btnSyncConnect').onclick = async function () {
      if (!window.M4CSync) { $('#syncMsg').textContent = '동기화 모듈을 불러오지 못했어요'; return; }
      var url = $('#inpSyncUrl').value.trim();
      var key = $('#inpSyncKey').value;
      $('#syncMsg').textContent = '연결하는 중…';
      try {
        await window.M4CSync.connect(url, key);
        $('#inpSyncKey').value = '';
        $('#syncMsg').textContent = '연결됐어요. 설정과 프리셋을 맞추는 중…';
        await window.M4CSync.syncNow();
        $('#syncMsg').textContent = '동기화 완료';
        refreshSettingsUi();
      } catch (e) {
        $('#syncMsg').textContent = (e && e.message) || '연결하지 못했어요';
      }
    };
    $('#btnSyncNow').onclick = async function () {
      if (!window.M4CSync || !window.M4CSync.isOn()) { $('#syncMsg').textContent = '먼저 연결해 주세요'; return; }
      $('#syncMsg').textContent = '동기화하는 중…';
      try {
        var r = await window.M4CSync.syncNow();
        $('#syncMsg').textContent = '동기화 완료 · ' + new Date(r.at).toLocaleTimeString('ko-KR');
        refreshSettingsUi();
      } catch (e) { $('#syncMsg').textContent = (e && e.message) || '동기화하지 못했어요'; }
    };
    $('#btnSyncOff').onclick = function () {
      if (!window.M4CSync) return;
      if (!confirm('이 기기에서 동기화 연결을 끊을까요? 시트에 있는 암호문은 그대로 남습니다.')) return;
      window.M4CSync.disconnect();
      refreshSettingsUi();
      $('#syncMsg').textContent = '연결을 끊었어요';
    };

    /* 키오스크 */
    $('#btnKiosk').onclick = kioskOpen;
    $('#btnKioskStart2').onclick = kioskOpen;
    $('#kStart').onclick = function () { audio(); kioskStart(); };
    $('#kAgain').onclick = function () { K.photos = []; kioskStart(); };
    $('#kSave').onclick = kioskSave;
    $('#kPrint').onclick = function () { printCard($('#kcanvas')); };
    $('#kExit').onclick = function () {
      if (S.pin) askPin('관리자 PIN', '키오스크를 나가려면 PIN을 넣어 주세요.', kioskClose);
      else kioskClose();
    };
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && K.on && !$('#modal').hidden) return;
      if (ev.key === 'Escape' && K.on) {
        if (S.pin) askPin('관리자 PIN', '키오스크를 나가려면 PIN을 넣어 주세요.', kioskClose);
        else kioskClose();
      }
    });

    /* 창을 벗어나면 카메라를 잠시 끈다 */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && stream && !K.on && capturing === false) {
        /* 화면이 꺼지면 카메라 사용 표시가 남지 않게 정리 */
        stopCam();
      } else if (!document.hidden && $('#view-capture').classList.contains('on') && !stream) {
        startCam();
      }
    });
  }

  /* ────────── 동기화 연결 ────────── */
  function setupSync() {
    if (!window.M4CSync) return;
    window.M4CSync.configure({
      getState: function () {
        return {
          settings: {
            theme: S.theme, layout: S.layout, timer: S.timer, mirror: S.mirror,
            quality: S.quality, copies: S.copies, topText: S.topText, bottomText: S.bottomText,
            showDate: S.showDate, shape: S.shape, filter: S.filter,
            bgOverride: S.bgOverride, inkOverride: S.inkOverride, updatedAt: S.updatedAt || 0
          },
          presets: session.presets
        };
      },
      applyState: function (st) {
        if (st.settings) {
          var x = st.settings;
          ['theme', 'layout', 'timer', 'mirror', 'quality', 'copies', 'topText', 'bottomText',
            'showDate', 'shape', 'filter', 'bgOverride', 'inkOverride'].forEach(function (k) {
            if (x[k] !== undefined && x[k] !== null) S[k] = x[k];
          });
        }
        if (st.presets) { session.presets = st.presets; }
        savePresets(session.presets);
        try { localStorage.setItem(LS_SET, JSON.stringify(S)); } catch (e) {}
        syncControlsFromSettings();
        drawPreview();
      },
      onStatus: function (txt) {
        var el = $('#syncMsg');
        if (el && !$('#setBody').hidden) el.textContent = txt;
      }
    });
    window.M4CSync.setAuto(S.autoSync !== false);
    if (window.M4CSync.isOn()) {
      setTimeout(function () { window.M4CSync.syncNow().catch(function () {}); }, 2500);
    }
  }

  /* ────────── 시작 ────────── */
  function boot() {
    bind();
    bindStickerDrag();
    session.presets = loadPresets();
    syncControlsFromSettings();
    renderShots();
    drawPreview();
    $('#kSecs').textContent = String(S.timer + 9);
    $('#camHint').textContent = S.mirror ? '거울처럼 보여요 · 사진도 거울처럼 저장' : '카메라 화면 그대로 저장';
    setupSync();
    renderGallery();
    if ($('#view-capture').classList.contains('on')) startCam();
    $('#boot').classList.add('off');
    window.__m4c = {
      ready: true,
      state: function () { return { settings: S, photos: session.photos.length, cut: session.cutId, kiosk: K.on }; },
      shoot: shoot, go: go, drawPreview: drawPreview, savePng: savePng, printCard: printCard,
      loadPhotos: function (urls) {
        return Promise.all(urls.map(function (u) { return loadImg(u).then(function (img) { return { dataUrl: u, img: img }; }); }))
          .then(function (ps) { session.photos = ps; session.stickers = []; session.cutId = 'c' + Date.now().toString(36); renderShots(); openStudio(false); return ps.length; });
      },
      renderCard: renderCard, currentState: currentState
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
