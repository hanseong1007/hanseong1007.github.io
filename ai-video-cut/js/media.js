/* ============================================================
   ✂️ AI 영상편집기 — media.js
   · 고른 영상 파일을 브라우저 안에서만 읽는다(서버 업로드 없음)
   · Web Audio API 로 소리를 풀어 20ms 마다 음량(dB)을 잰다
   · 음량이 작은 구간(임계값 이하 · 최소 길이 이상)을 무음으로 찾아 구간 목록을 만든다
   · 파형 타임라인 그리기
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AVC;

  var M = {
    file: null,
    name: '',
    size: 0,
    url: '',
    duration: 0,
    width: 0,
    height: 0,
    audio: null,      /* AudioBuffer */
    rms: null,        /* Float32Array — 20ms 프레임별 dB */
    frameSec: 0.02,
    peaks: null,      /* Float32Array 0..1 — 파형 막대 */
    decoded: false,
    decoding: false,
    decodeError: '',
    analyzing: false
  };

  function revoke() {
    if (M.url) { try { URL.revokeObjectURL(M.url); } catch (e) {} }
    M.url = '';
  }

  function probe(url) {
    return new Promise(function (resolve, reject) {
      var v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.playsInline = true;
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('영상 정보를 읽지 못했어요. MP4·MOV·WebM 파일인지 확인해 주세요.')); } }, 20000);
      v.onloadedmetadata = function () {
        if (done) return; done = true; clearTimeout(t);
        var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        resolve({ duration: dur, width: v.videoWidth || 0, height: v.videoHeight || 0 });
      };
      v.onerror = function () { if (!done) { done = true; clearTimeout(t); reject(new Error('이 영상 형식은 브라우저에서 열 수 없어요. MP4(H.264)로 다시 저장해 주세요.')); } };
      v.src = url;
    });
  }

  var actx = null;
  function audioCtx() {
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!actx || actx.state === 'closed') actx = new AC();
    return actx;
  }

  function mixMono(audio) {
    var ch = audio.numberOfChannels, len = audio.length;
    if (ch === 1) return audio.getChannelData(0);
    var out = new Float32Array(len);
    for (var c = 0; c < ch; c++) {
      var d = audio.getChannelData(c);
      for (var i = 0; i < len; i++) out[i] += d[i];
    }
    for (var j = 0; j < len; j++) out[j] /= ch;
    return out;
  }

  function computeRms(audio) {
    var mono = mixMono(audio);
    var sr = audio.sampleRate;
    var frameLen = Math.max(1, Math.round(sr * 0.02));
    var nFrames = Math.floor(mono.length / frameLen);
    var rms = new Float32Array(nFrames);
    for (var f = 0; f < nFrames; f++) {
      var sum = 0, base = f * frameLen;
      for (var i = 0; i < frameLen; i++) { var x = mono[base + i]; sum += x * x; }
      var r = Math.sqrt(sum / frameLen);
      rms[f] = 20 * Math.log10(r + 1e-8);
    }
    M.frameSec = frameLen / sr;
    M.rms = rms;

    /* 파형 막대 — 1400칸에 각 칸의 가장 큰 진폭 */
    var buckets = Math.min(1400, Math.max(60, nFrames));
    var peaks = new Float32Array(buckets);
    var per = mono.length / buckets;
    var maxPeak = 1e-6;
    for (var b = 0; b < buckets; b++) {
      var s = Math.floor(b * per), e = Math.min(mono.length, Math.floor((b + 1) * per));
      var mx = 0;
      for (var k = s; k < e; k++) { var a = Math.abs(mono[k]); if (a > mx) mx = a; }
      peaks[b] = mx;
      if (mx > maxPeak) maxPeak = mx;
    }
    for (var q = 0; q < buckets; q++) peaks[q] = Math.min(1, peaks[q] / maxPeak);
    M.peaks = peaks;
  }

  async function decode(file) {
    M.decoded = false; M.decoding = true; M.decodeError = '';
    try {
      var buf = await file.arrayBuffer();
      var audio = await audioCtx().decodeAudioData(buf);
      M.audio = audio;
      computeRms(audio);
      M.decoded = true;
    } catch (e) {
      console.warn('오디오를 풀지 못했습니다', e);
      M.audio = null; M.rms = null; M.peaks = null;
      M.decodeError = '이 영상의 소리를 분석하지 못했어요. 소리가 없는 영상이거나 이 브라우저가 코덱을 지원하지 않아요(대부분 MP4(H.264/AAC)는 됩니다).';
      M.decoded = true;
    } finally { M.decoding = false; }
  }

  /* 영상 파일 불러오기: 정보 읽기 → 소리 분석 */
  async function load(file, onProgress) {
    revoke();
    M.file = file; M.name = file.name || 'video'; M.size = file.size || 0;
    M.url = URL.createObjectURL(file);
    M.audio = null; M.rms = null; M.peaks = null; M.decoded = false; M.decodeError = '';
    if (onProgress) onProgress('영상 정보를 읽는 중…');
    var info = await probe(M.url);
    M.duration = info.duration; M.width = info.width; M.height = info.height;
    if (onProgress) onProgress('소리(음량)를 분석하는 중…');
    await decode(file);
    return { url: M.url, duration: M.duration, width: M.width, height: M.height, name: M.name, size: M.size, decoded: M.decoded, decodeError: M.decodeError };
  }

  /* 무음 구간 찾기 → 영상 전체를 나눈 구간 목록(유지/자르기) */
  function detectSegs(analysis, duration) {
    var rms = M.rms;
    if (!rms || !rms.length || !(duration > 0)) return null;
    var fs = M.frameSec;
    var thr = Number(analysis.threshold), minSil = Number(analysis.minSil), pad = Number(analysis.pad);
    var runs = [], i = 0, n = rms.length;
    while (i < n) {
      if (rms[i] < thr) {
        var j = i;
        while (j < n && rms[j] < thr) j++;
        var s = i * fs, e = Math.min(duration, j * fs);
        if (e - s >= minSil) runs.push([s, e]);
        i = j;
      } else i++;
    }
    var cuts = [];
    runs.forEach(function (r) {
      var cs = r[0] <= 0.02 ? 0 : r[0] + pad;
      var ce = r[1] >= duration - 0.02 ? duration : r[1] - pad;
      if (ce - cs >= 0.12) cuts.push([cs, Math.min(duration, ce)]);
    });

    var seg = [], cur = 0;
    cuts.forEach(function (c) {
      if (c[0] > cur + 0.002) seg.push({ id: A.segId(), s: cur, e: c[0], cut: false, kind: 'voice' });
      if (c[1] > Math.max(cur, c[0]) + 0.002) seg.push({ id: A.segId(), s: Math.max(cur, c[0]), e: c[1], cut: true, kind: 'quiet' });
      cur = Math.max(cur, c[1]);
    });
    if (cur < duration - 0.002) seg.push({ id: A.segId(), s: cur, e: duration, cut: false, kind: 'voice' });
    if (!seg.length) seg = [{ id: A.segId(), s: 0, e: duration, cut: false, kind: 'voice' }];
    return seg;
  }

  /* ---------- 파형 타임라인 ---------- */
  var _cvsCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function drawTimeline(canvas, opts) {
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var W = Math.max(120, Math.round(rect.width || canvas.clientWidth || 320));
    var H = Math.max(48, Math.round(rect.height || canvas.clientHeight || 96));
    var dpr = Math.min(2.5, global.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var dur = Number(opts.duration) || 0;
    if (!(dur > 0)) return;
    var x = function (t) { return Math.max(0, Math.min(W, (t / dur) * W)); };

    /* 배경 */
    ctx.fillStyle = '#12151d';
    roundRect(ctx, 0, 0, W, H, 10); ctx.fill();

    /* 파형 */
    var peaks = opts.peaks;
    if (peaks && peaks.length) {
      var grad = ctx.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, '#8b7cff');
      grad.addColorStop(1, '#2dd4e8');
      var bars = Math.max(30, Math.floor(W / 3));
      var barW = W / bars;
      for (var i = 0; i < bars; i++) {
        var b0 = Math.floor(i / bars * peaks.length), b1 = Math.max(b0 + 1, Math.floor((i + 1) / bars * peaks.length));
        var mx = 0;
        for (var b = b0; b < b1 && b < peaks.length; b++) if (peaks[b] > mx) mx = peaks[b];
        var t = (i + 0.5) / bars * dur;
        var isCut = opts.cutAt ? opts.cutAt(t) : false;
        var h = Math.max(1.5, mx * (H - 14) * 0.82);
        ctx.fillStyle = isCut ? '#4b5563' : grad;
        ctx.globalAlpha = isCut ? 0.75 : 1;
        ctx.fillRect(i * barW + barW * 0.18, H / 2 - h / 2, Math.max(1, barW * 0.64), h);
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#7c8598';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(opts.emptyText || '소리 파형 없음', W / 2, H / 2 + 4);
    }

    /* 잘라낼 구간 표시(붉은 기둥) */
    if (opts.seg) {
      opts.seg.forEach(function (g) {
        if (!g.cut) return;
        var x0 = x(g.s), x1 = x(g.e);
        ctx.fillStyle = 'rgba(255, 99, 99, 0.16)';
        ctx.fillRect(x0, 0, Math.max(1.5, x1 - x0), H);
        ctx.fillStyle = 'rgba(255, 99, 99, 0.75)';
        ctx.fillRect(x0, 0, Math.max(1.5, x1 - x0), 2);
      });
    }
    /* 자막 위치 표시(아래쪽 청록 눈금) */
    if (opts.cues && opts.cues.length) {
      ctx.fillStyle = 'rgba(45, 212, 232, 0.9)';
      opts.cues.forEach(function (c) {
        if (c.repCut) return;
        var x0 = x(c.s), x1 = x(c.e);
        ctx.fillRect(x0, H - 4, Math.max(1.5, x1 - x0), 3);
      });
    }
    /* 재생 위치 */
    if (opts.playhead != null && opts.playhead >= 0) {
      var px = x(opts.playhead);
      ctx.fillStyle = '#fff';
      ctx.fillRect(px - 1, 0, 2, H);
      ctx.beginPath(); ctx.arc(px, 6, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    _cvsCache = _cvsCache;
  }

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

  /* 캔버스에서 누른 x 위치 → 영상 시각 */
  function timeFromEvent(canvas, ev, duration) {
    var rect = canvas.getBoundingClientRect();
    var cx = ev.touches && ev.touches[0] ? ev.touches[0].clientX : (ev.changedTouches && ev.changedTouches[0] ? ev.changedTouches[0].clientX : ev.clientX);
    var ratio = rect.width ? (cx - rect.left) / rect.width : 0;
    ratio = Math.max(0, Math.min(1, ratio));
    var dur = Number(duration) || M.duration || 0;
    return ratio * dur;
  }

  function rmsAt(t) {
    if (!M.rms || !M.rms.length) return null;
    var i = Math.floor(t / M.frameSec);
    if (i < 0) i = 0; if (i >= M.rms.length) i = M.rms.length - 1;
    return M.rms[i];
  }

  /* 미리듣기용: 16kHz 모노 PCM(WAV) 만들기 — 받아쓰기에 올린다 */
  async function toWav16k(audio) {
    var sr = 16000;
    var OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    var len = Math.max(1, Math.ceil(audio.duration * sr));
    var oac = new OAC(1, len, sr);
    var src = oac.createBufferSource();
    src.buffer = audio;
    src.connect(oac.destination);
    src.start(0);
    var rendered = await oac.startRendering();
    return rendered.getChannelData(0);
  }

  function encodeWav(pcm16k, startSec, endSec) {
    var sr = 16000;
    var s = Math.max(0, Math.floor(startSec * sr));
    var e = Math.min(pcm16k.length, Math.floor(endSec * sr));
    var n = Math.max(0, e - s);
    var buf = new ArrayBuffer(44 + n * 2);
    var dv = new DataView(buf);
    function str(o, x) { for (var i = 0; i < x.length; i++) dv.setUint8(o + i, x.charCodeAt(i)); }
    str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, n * 2, true);
    var o = 44;
    for (var i = s; i < e; i++) {
      var v = Math.max(-1, Math.min(1, pcm16k[i]));
      dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
    return new Uint8Array(buf);
  }

  global.AVC.Media = {
    M: M, load: load, detectSegs: detectSegs, drawTimeline: drawTimeline, timeFromEvent: timeFromEvent,
    rmsAt: rmsAt, toWav16k: toWav16k, encodeWav: encodeWav, audioCtx: audioCtx, revoke: revoke, probe: probe
  };
})(window);
