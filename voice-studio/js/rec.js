/* 마이크 녹음 + 프롬프터 자동 스크롤
 * 일시정지는 녹음을 끊었다가 새로 시작하는 방식(구간 이어붙이기)이라
 * 크롬의 MediaRecorder.pause() 시간 어긋남 문제가 없다.
 */
(function () {
  const VS = window.VS;
  const R = VS.rec = {};

  let stream = null, rec = null;
  let segments = [];
  let ac = null, analyser = null, dataArr = null, rafId = 0;
  let startedAt = 0, pausedTotal = 0, pauseStart = 0, tickId = 0;
  let state = 'idle'; // idle | rec | paused | stopping
  let cb = {};
  let mime = '';

  R.state = () => state;
  R.isBusy = () => state !== 'idle';

  R.setCallbacks = function (c) { cb = c || {}; };

  function pickMime() {
    const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/mpeg'];
    for (const m of list) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
    }
    return '';
  }

  async function ensureStream() {
    if (stream && stream.active) return stream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('이 브라우저에서는 녹음을 지원하지 않아요.');
    }
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 }
    });
    return stream;
  }

  function newRecorder() {
    const local = [];
    let r;
    try {
      r = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 }) : new MediaRecorder(stream);
    } catch (e) {
      r = new MediaRecorder(stream);
    }
    r.ondataavailable = (e) => { if (e.data && e.data.size) local.push(e.data); };
    r.__chunks = local;
    r.start(200);
    return r;
  }

  function collect(r) {
    if (!r) return;
    try { if (r.state !== 'inactive') r.stop(); } catch (e) {}
    const blob = new Blob(r.__chunks, { type: (r.__chunks[0] && r.__chunks[0].type) || mime || 'audio/webm' });
    if (blob.size) segments.push(blob);
  }

  function startMeter() {
    const ctx = VS.audio.ctx();
    if (!ac) ac = ctx;
    if (!analyser) {
      analyser = ac.createAnalyser();
      analyser.fftSize = 1024;
      dataArr = new Uint8Array(analyser.fftSize);
    }
    try {
      const src = ac.createMediaStreamSource(stream);
      src.connect(analyser);
    } catch (e) { return; }
    const loop = () => {
      if (state === 'idle' || state === 'stopping') return;
      analyser.getByteTimeDomainData(dataArr);
      let sum = 0;
      for (let i = 0; i < dataArr.length; i++) {
        const v = (dataArr[i] - 128) / 128;
        sum += v * v;
      }
      if (cb.onLevel) cb.onLevel(Math.min(1, Math.sqrt(sum / dataArr.length) * 3.2));
      rafId = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function elapsed() {
    if (!startedAt) return 0;
    const now = state === 'paused' ? pauseStart : Date.now();
    return Math.max(0, (now - startedAt - pausedTotal) / 1000);
  }

  function startTick() {
    clearInterval(tickId);
    tickId = setInterval(() => { if (cb.onTick) cb.onTick(elapsed()); }, 200);
  }

  R.start = async function () {
    if (state !== 'idle') return false;
    await ensureStream();
    mime = pickMime();
    segments = [];
    rec = newRecorder();
    startedAt = Date.now();
    pausedTotal = 0;
    state = 'rec';
    startMeter();
    startTick();
    if (cb.onState) cb.onState(state);
    if (cb.onTick) cb.onTick(0);
    return true;
  };

  R.pause = function () {
    if (state !== 'rec') return;
    state = 'paused';
    pauseStart = Date.now();
    if (rec) { collect(rec); rec = null; }
    if (cb.onState) cb.onState(state);
    if (cb.onTick) cb.onTick(elapsed());
  };

  R.resume = function () {
    if (state !== 'paused') return;
    pausedTotal += Date.now() - pauseStart;
    rec = newRecorder();
    state = 'rec';
    if (cb.onState) cb.onState(state);
  };

  R.stop = function () {
    return new Promise((resolve) => {
      if (state === 'idle') return resolve([]);
      state = 'stopping';
      clearInterval(tickId);
      cancelAnimationFrame(rafId);
      if (cb.onLevel) cb.onLevel(0);
      if (rec) { collect(rec); rec = null; }
      const out = segments.slice();
      segments = [];
      state = 'idle';
      startedAt = 0;
      if (cb.onState) cb.onState('idle');
      resolve(out);
    });
  };

  R.release = function () {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  };

  /* ---------- 프롬프터 ---------- */
  let scrollSpeed = 3, scrollId = 0, lastT = 0, autoOn = false;
  const box = () => VS.$('#prompter');

  R.setPrompt = function (text) {
    const el = VS.$('#prompterText');
    if (!el) return;
    el.innerHTML = VS.esc(text || '').replace(/\n/g, '<br>') || '대본이 비어 있어요.';
    const b = box();
    if (b) b.scrollTop = 0;
  };

  R.setSpeed = function (v) { scrollSpeed = Number(v) || 0; };
  R.setFont = function (px) {
    const el = VS.$('#prompterText');
    if (el) el.style.fontSize = Math.max(18, Math.min(64, px)) + 'px';
  };

  R.startScroll = function () {
    if (autoOn) return;
    autoOn = true;
    lastT = performance.now();
    const step = (t) => {
      if (!autoOn) return;
      const dt = (t - lastT) / 1000;
      lastT = t;
      const b = box();
      if (b && scrollSpeed > 0) {
        b.scrollTop += scrollSpeed * 9 * dt;
        if (b.scrollTop + b.clientHeight >= b.scrollHeight - 2) { autoOn = false; return; }
      }
      scrollId = requestAnimationFrame(step);
    };
    scrollId = requestAnimationFrame(step);
  };

  R.stopScroll = function () {
    autoOn = false;
    cancelAnimationFrame(scrollId);
  };

  R.resetScroll = function () {
    const b = box();
    if (b) b.scrollTop = 0;
  };
})();
