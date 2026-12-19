/* ============================================================
   ✂️ AI 영상편집기 — export.js
   · 미리보기용 자막 그리기(화면)
   · 캔버스에 영상 + 한 줄 자막을 찍고, 컷 구간을 건너뛰며 실시간 녹화(MediaRecorder)
     → MP4(브라우저가 지원하면) 또는 WebM 파일
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AVC;

  var FONT_STACK = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Nanum Gothic",system-ui,-apple-system,sans-serif';

  function hexToRgba(hex, alpha) {
    hex = String(hex || '#000000').replace('#', '');
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    var r = parseInt(hex.slice(0, 2), 16) || 0, g = parseInt(hex.slice(2, 4), 16) || 0, b = parseInt(hex.slice(4, 6), 16) || 0;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  /* ---------- 미리보기 자막(화면 DOM) ---------- */
  function paintOverlay(overlay, text, style, widthPx) {
    if (!overlay) return;
    style = A.normalizeStyle(style);
    var fs = Math.max(9, (style.size / 100) * Math.max(120, widthPx || 320));
    overlay.style.fontSize = fs.toFixed(1) + 'px';
    overlay.style.color = style.color;
    overlay.style.fontWeight = String(style.weight);
    overlay.style.fontFamily = FONT_STACK;
    overlay.dataset.pos = style.pos;
    overlay.dataset.box = style.box ? '1' : '0';
    if (style.box) {
      overlay.style.background = hexToRgba('#000000', style.boxOpacity);
      overlay.style.padding = (fs * 0.2).toFixed(1) + 'px ' + (fs * 0.42).toFixed(1) + 'px';
      overlay.style.borderRadius = Math.max(4, fs * 0.18).toFixed(1) + 'px';
    } else {
      overlay.style.background = 'transparent';
      overlay.style.padding = '0';
    }
    overlay.style.whiteSpace = 'nowrap';
    overlay.textContent = text || '';
    overlay.hidden = !text;
  }

  /* ---------- 캔버스 자막 그리기 ---------- */
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawSubtitle(ctx, W, H, text, style) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    style = A.normalizeStyle(style);
    var fs = Math.max(10, (style.size / 100) * W);
    var font = function (px) { return String(style.weight) + ' ' + px.toFixed(1) + 'px ' + FONT_STACK; };
    ctx.font = font(fs);
    var m = ctx.measureText(text);
    var maxW = W * 0.94;
    if (m.width > maxW) {
      fs = Math.max(10, fs * maxW / m.width);
      ctx.font = font(fs);
      m = ctx.measureText(text);
    }
    var tw = m.width;
    var padX = Math.round(fs * 0.42), padY = Math.round(fs * 0.2);
    var boxW = Math.min(W * 0.98, tw + padX * 2), boxH = fs + padY * 2;
    var cx = W / 2;
    var cy = style.pos === 'top' ? (H * 0.07 + boxH / 2) : style.pos === 'middle' ? H / 2 : (H * 0.93 - boxH / 2);
    cy = Math.max(boxH / 2 + 2, Math.min(H - boxH / 2 - 2, cy));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (style.box) {
      ctx.fillStyle = hexToRgba('#000000', style.boxOpacity);
      roundRect(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, Math.max(4, fs * 0.18));
      ctx.fill();
    } else {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, fs * 0.16);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(text, cx, cy);
    }
    ctx.fillStyle = style.color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /* ---------- 녹화 형식 고르기 ---------- */
  /* 앞에 있을수록 좋다: H.264+AAC MP4 → H.264+Opus MP4 → MP4 → WebM */
  function mimeCandidates() {
    return [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4;codecs=avc1,opus',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
  }
  function supportedMimes() {
    var MR = global.MediaRecorder;
    if (!MR) return [];
    var list = mimeCandidates();
    if (!MR.isTypeSupported) return list;
    return list.filter(function (t) { try { return MR.isTypeSupported(t); } catch (e) { return false; } });
  }
  function pickMime(prefer) {
    var ok = supportedMimes();
    if (!ok.length) return '';
    if (prefer) { for (var i = 0; i < ok.length; i++) if (ok[i].indexOf(prefer) === 0) return ok[i]; }
    return ok[0];
  }

  function seekTo(v, t) {
    return new Promise(function (resolve) {
      if (Math.abs(v.currentTime - t) < 0.03) { resolve(); return; }
      var done = false;
      var fin = function () { if (done) return; done = true; v.removeEventListener('seeked', fin); resolve(); };
      v.addEventListener('seeked', fin);
      v.currentTime = t;
      setTimeout(fin, 2500);
    });
  }
  function playVideo(v) {
    return new Promise(function (resolve, reject) {
      var p;
      try { p = v.play(); } catch (e) { reject(new Error('영상을 재생하지 못했어요.')); return; }
      if (p && p.then) p.then(function () { resolve(); }, function (e) { reject(new Error('영상을 재생하지 못했어요. ' + (e && e.message || ''))); });
      else resolve();
    });
  }

  /* ---------- 영상 내보내기 ----------
     opts: { project, videoUrl, quality('orig'|'1280'|'854'), onProgress(pct, doneSec, totalSec), signal(AbortSignal), preferMime } */
  async function exportVideo(opts) {
    var project = opts.project;
    var MR = global.MediaRecorder;
    if (!MR) throw new Error('이 브라우저는 영상 녹화(MediaRecorder)를 지원하지 않아요. 자막 .srt는 내려받을 수 있어요.');
    var okList = supportedMimes();
    if (opts.preferMime) okList = okList.filter(function (t) { return t.indexOf(opts.preferMime) === 0; });
    if (!okList.length) throw new Error('이 브라우저는 영상 녹화를 지원하지 않아요. 자막 .srt는 내려받을 수 있어요.');
    var ks = A.keepSegs(project);
    if (!ks.length) throw new Error('남길 구간이 없어요. ✂️ 컷 탭에서 구간을 확인해 주세요.');
    var total = ks.reduce(function (a, k) { return a + k.len; }, 0);
    if (!(total > 0.2)) throw new Error('남길 구간이 너무 짧아요.');

    var v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    await new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('영상 정보를 읽지 못했어요.')); }, 20000);
      v.onloadedmetadata = function () { clearTimeout(t); resolve(); };
      v.onerror = function () { clearTimeout(t); reject(new Error('영상을 열지 못했어요.')); };
      v.src = opts.videoUrl;
    });

    var vw = v.videoWidth || project.file.width || 720, vh = v.videoHeight || project.file.height || 1280;
    var q = opts.quality || project.quality || A.Store.state.settings.quality || '1280';
    var maxEdge = q === 'orig' ? Math.max(vw, vh) : (parseInt(q, 10) || 1280);
    var scale = Math.min(1, maxEdge / Math.max(vw, vh));
    var W = Math.max(2, Math.round(vw * scale / 2) * 2), H = Math.max(2, Math.round(vh * scale / 2) * 2);
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');

    var actx = A.Media.audioCtx();
    try { await actx.resume(); } catch (e) {}
    var srcNode = null, dest = null;
    try {
      srcNode = actx.createMediaElementSource(v);
      dest = actx.createMediaStreamDestination();
      srcNode.connect(dest);
    } catch (e) { srcNode = null; }

    var stream = canvas.captureStream(30);
    if (dest) {
      var atr = dest.stream.getAudioTracks()[0];
      if (atr) stream.addTrack(atr);
    }

    var rec = null, mime = '';
    for (var ci = 0; ci < okList.length && !rec; ci++) {
      try {
        rec = new MR(stream, { mimeType: okList[ci], videoBitsPerSecond: q === 'orig' ? 6000000 : 4000000, audioBitsPerSecond: 128000 });
        mime = okList[ci];
      } catch (e) {
        try {
          rec = new MR(stream, { mimeType: okList[ci] });
          mime = okList[ci];
        } catch (e2) { rec = null; }
      }
    }
    if (!rec) throw new Error('이 브라우저는 영상 녹화를 지원하지 않아요. 자막 .srt는 내려받을 수 있어요.');
    mime = rec.mimeType || mime;
    var chunks = [], recErr = null;
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onerror = function (e) { recErr = (e && e.error) || e || true; };
    var stopped = new Promise(function (resolve) { rec.onstop = resolve; });

    var cleanup = function () {
      try { v.pause(); } catch (e) {}
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      try { if (srcNode) srcNode.disconnect(); } catch (e) {}
      try { v.removeAttribute('src'); v.load(); } catch (e) {}
    };

    var draw = function () {
      try { ctx.drawImage(v, 0, 0, W, H); } catch (e) {}
      var cue = A.cueAt(project, v.currentTime);
      if (cue) drawSubtitle(ctx, W, H, cue.text, project.style);
    };

    rec.start(1000);
    var done = 0;
    try {
      for (var i = 0; i < ks.length; i++) {
        if (opts.signal && opts.signal.aborted) throw new Error('내보내기를 멈췄어요.');
        var k = ks[i];
        await seekTo(v, k.s);
        draw();
        await playVideo(v);
        await new Promise(function (resolve, reject) {
          var loop = function () {
            if (recErr) { reject(new Error('녹화 중 오류가 났어요.')); return; }
            if (opts.signal && opts.signal.aborted) { reject(new Error('내보내기를 멈췄어요.')); return; }
            draw();
            var t = v.currentTime;
            var cur = done + Math.max(0, Math.min(k.len, t - k.s));
            if (opts.onProgress) opts.onProgress(Math.min(100, cur / total * 100), cur, total);
            if (t >= k.e - 0.02 || v.ended) { resolve(); return; }
            requestAnimationFrame(loop);
          };
          requestAnimationFrame(loop);
        });
        v.pause();
        done += k.len;
      }
      /* 마지막 프레임이 녹화기에 들어가길 잠깐 기다린다 */
      await new Promise(function (r) { setTimeout(r, 150); });
      rec.stop();
      await stopped;
    } catch (err) {
      try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
      cleanup();
      throw err;
    }
    cleanup();
    if (recErr && !chunks.length) throw new Error('녹화에 실패했어요. 다른 브라우저에서 다시 해 보세요.');
    var type = mime.split(';')[0];
    var blob = new Blob(chunks, { type: type });
    return { blob: blob, mime: type, ext: type.indexOf('mp4') >= 0 ? 'mp4' : 'webm', duration: total, width: W, height: H };
  }

  global.AVC.Export = {
    paintOverlay: paintOverlay, drawSubtitle: drawSubtitle, supportedMimes: supportedMimes, pickMime: pickMime,
    exportVideo: exportVideo, hexToRgba: hexToRgba, FONT_STACK: FONT_STACK
  };
})(window);
