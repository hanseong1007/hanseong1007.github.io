/* 오디오 처리 — 디코딩·보정·무음 정리·WAV 저장·BGM 믹싱 (전부 브라우저 안에서) */
(function () {
  const VS = window.VS;
  const A = VS.audio = {};

  let actx = null;
  A.ctx = function () {
    if (!actx) {
      const C = window.AudioContext || window.webkitAudioContext;
      actx = new C();
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    return actx;
  };

  A.decode = async function (blob) {
    const ab = await blob.arrayBuffer();
    const ctx = A.ctx();
    return await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(ab.slice(0), resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
  };

  /* ---------- WAV 만들기 ---------- */
  A.toWav = function (buffer) {
    const chs = buffer.numberOfChannels;
    const rate = buffer.sampleRate;
    const len = buffer.length;
    const bytes = 44 + len * chs * 2;
    const ab = new ArrayBuffer(bytes);
    const view = new DataView(ab);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); view.setUint32(4, bytes - 8, true); str(8, 'WAVE');
    str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, chs, true); view.setUint32(24, rate, true);
    view.setUint32(28, rate * chs * 2, true); view.setUint16(32, chs * 2, true);
    view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, len * chs * 2, true);
    const data = [];
    for (let c = 0; c < chs; c++) data.push(buffer.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < chs; c++) {
        let s = data[c][i];
        s = s < -1 ? -1 : s > 1 ? 1 : s;
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  };

  A.playBuffer = function (buffer, el) {
    const blob = A.toWav(buffer);
    const url = URL.createObjectURL(blob);
    const a = el || VS.$('#player');
    a.src = url;
    a.hidden = false;
    a.play().catch(() => {});
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  /* 앞뒤 무음만 잘라내기 (녹음 파일의 빈 꼬리 정리) */
  A.trimEdges = function (buffer, opt) {
    opt = opt || {};
    const rate = buffer.sampleRate;
    const chs = buffer.numberOfChannels;
    const ch = [];
    for (let c = 0; c < chs; c++) ch.push(buffer.getChannelData(c));
    const thr = Math.pow(10, (opt.thresholdDb == null ? -46 : opt.thresholdDb) / 20);
    const win = 256;
    let first = -1, last = -1;
    for (let s = 0; s + win <= buffer.length; s += win) {
      let peak = 0;
      for (let i = 0; i < win; i += 4) {
        for (let c = 0; c < chs; c++) {
          const v = Math.abs(ch[c][s + i]);
          if (v > peak) peak = v;
        }
      }
      if (peak > thr) { if (first < 0) first = s; last = s + win; }
    }
    if (first < 0) return buffer;
    const head = Math.round((opt.head == null ? 0.08 : opt.head) * rate);
    const tail = Math.round((opt.tail == null ? 0.25 : opt.tail) * rate);
    const start = Math.max(0, first - head);
    const end = Math.min(buffer.length, last + tail);
    if (start <= 0 && end >= buffer.length) return buffer;
    const out = A.ctx().createBuffer(chs, Math.max(1, end - start), rate);
    for (let c = 0; c < chs; c++) out.getChannelData(c).set(ch[c].subarray(start, end));
    return out;
  };

  /* ---------- 무음 구간 줄이기 ---------- */
  A.trimSilence = function (buffer, opt) {
    opt = opt || {};
    const win = 512;
    const rate = buffer.sampleRate;
    const chs = buffer.numberOfChannels;
    const ch = [];
    for (let c = 0; c < chs; c++) ch.push(buffer.getChannelData(c));
    const thr = Math.pow(10, (opt.thresholdDb == null ? -43 : opt.thresholdDb) / 20);
    const nWin = Math.floor(buffer.length / win);
    if (nWin < 4) return buffer;
    const active = new Uint8Array(nWin);
    for (let w = 0; w < nWin; w++) {
      let peak = 0;
      const s = w * win;
      for (let i = 0; i < win; i += 4) {
        for (let c = 0; c < chs; c++) {
          const v = Math.abs(ch[c][s + i]);
          if (v > peak) peak = v;
        }
      }
      active[w] = peak > thr ? 1 : 0;
    }
    let first = -1, last = -1;
    for (let w = 0; w < nWin; w++) if (active[w]) { if (first < 0) first = w; last = w; }
    if (first < 0) return buffer;

    const maxGapWin = Math.max(1, Math.round((opt.maxGap == null ? 0.5 : opt.maxGap) * rate / win));
    const gapKeepWin = Math.max(0, Math.round((opt.gapKeep == null ? 0.3 : opt.gapKeep) * rate / win));
    const headWin = Math.round((opt.head == null ? 0.1 : opt.head) * rate / win);
    const tailWin = Math.round((opt.tail == null ? 0.2 : opt.tail) * rate / win);

    // 긴 침묵으로 나뉜 '소리 구간'만 모은다
    const groups = [];
    let w = first;
    while (w <= last) {
      while (w <= last && !active[w]) w++;
      if (w > last) break;
      const a = w;
      let b = w, silence = 0;
      while (w <= last) {
        if (active[w]) { b = w; silence = 0; }
        else {
          silence++;
          if (silence > maxGapWin) break;
        }
        w++;
      }
      groups.push([a, b]);
    }
    if (!groups.length) return buffer;

    const gapSamples = gapKeepWin * win;
    const segs = groups.map(([a, b], i) => {
      const s = Math.max(0, (a - (i === 0 ? headWin : 0)) * win);
      const e = Math.min(buffer.length, (b + (i === groups.length - 1 ? tailWin : 0) + 1) * win);
      return [s, Math.max(s, e)];
    });
    let total = 0;
    segs.forEach(([s, e], i) => { total += (e - s) + (i > 0 ? gapSamples : 0); });
    if (total < 512 || total > buffer.length * 1.1) return A.trimEdges(buffer, opt);

    const out = A.ctx().createBuffer(chs, total, rate);
    const oc = [];
    for (let c = 0; c < chs; c++) oc.push(out.getChannelData(c));
    let pos = 0;
    segs.forEach(([s, e], i) => {
      if (i > 0) pos += gapSamples;
      for (let k = s; k < e; k++) {
        for (let c = 0; c < chs; c++) oc[c][pos] = ch[c][k];
        pos++;
      }
    });
    return out;
  };

  /* ---------- 잔향(리버브) 임펄스 ---------- */
  function makeIR(ctx, sec, decay) {
    const len = Math.max(1, Math.ceil(sec * ctx.sampleRate));
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay || 2.8) * (c ? 0.92 : 1);
      }
      // 아주 짧은 초기 반사음을 조금 섞어 공간감을 준다
      const taps = c ? [0.017, 0.043, 0.081] : [0.012, 0.037, 0.093];
      taps.forEach((tp, k) => {
        const idx = Math.floor(tp * ctx.sampleRate);
        if (idx < len) d[idx] += (k % 2 ? -1 : 1) * (0.5 - k * 0.12);
      });
    }
    return ir;
  }

  const PRESETS = {
    none: { label: '원본', desc: '손대지 않은 그대로' },
    studio: { label: '스튜디오', reverb: { sec: 0.4, wet: 0.1, decay: 3.2 }, peak: { f: 3000, g: 2 }, comp: true },
    hall: { label: '예배당', reverb: { sec: 2.6, wet: 0.34, decay: 2.2 }, lowcut: 170 },
    radio: { label: '라디오', reverb: null, lowcut: 300, lowpass: 3400, comp: true, drive: 1.8 },
    warm: { label: '따뜻한 톤', reverb: { sec: 1.1, wet: 0.16, decay: 2.6 }, lowShelf: { f: 260, g: 3 }, highShelf: { f: 6200, g: -2 }, comp: true }
  };
  A.PRESETS = PRESETS;

  function driveCurve(amount) {
    const n = 1024;
    const curve = new Float32Array(n);
    const k = amount || 1;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * k) / Math.tanh(k);
    }
    return curve;
  }

  A.normalize = function (buffer, peakTarget) {
    const target = peakTarget || 0.93;
    let peak = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i += 3) {
        const v = Math.abs(d[i]);
        if (v > peak) peak = v;
      }
    }
    if (peak < 1e-4) return buffer;
    const g = target / peak;
    if (Math.abs(g - 1) < 0.02) return buffer;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= g;
    }
    return buffer;
  };

  /* ---------- 보정 체인 ---------- */
  A.process = async function (buffer, opt) {
    opt = opt || {};
    const preset = PRESETS[opt.preset] || PRESETS.none;
    const speed = Math.min(1.4, Math.max(0.6, opt.speed || 1));
    let src = buffer;
    if (opt.trim) src = A.trimSilence(src, {});
    const rate = src.sampleRate;
    const outDur = src.duration / speed + 0.8;
    const off = new OfflineAudioContext(1, Math.ceil(outDur * rate), rate);
    const s = off.createBufferSource();
    s.buffer = src;
    s.playbackRate.value = speed;
    let node = s;

    const link = (n) => { node.connect(n); node = n; return n; };

    if (preset.lowcut) {
      const f = off.createBiquadFilter();
      f.type = 'highpass'; f.frequency.value = preset.lowcut; f.Q.value = 0.7;
      link(f);
    }
    if (preset.lowpass) {
      const f = off.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = preset.lowpass; f.Q.value = 0.7;
      link(f);
    }
    if (preset.lowShelf) {
      const f = off.createBiquadFilter();
      f.type = 'lowshelf'; f.frequency.value = preset.lowShelf.f; f.gain.value = preset.lowShelf.g;
      link(f);
    }
    if (preset.highShelf) {
      const f = off.createBiquadFilter();
      f.type = 'highshelf'; f.frequency.value = preset.highShelf.f; f.gain.value = preset.highShelf.g;
      link(f);
    }
    if (preset.peak) {
      const f = off.createBiquadFilter();
      f.type = 'peaking'; f.frequency.value = preset.peak.f; f.Q.value = 1.1; f.gain.value = preset.peak.g;
      link(f);
    }
    // 톤 기울기 (어둡게 ↔ 밝게)
    const tone = Math.max(-1, Math.min(1, (opt.tone || 0) / 100));
    if (Math.abs(tone) > 0.02) {
      const ls = off.createBiquadFilter();
      ls.type = 'lowshelf'; ls.frequency.value = 320; ls.gain.value = tone < 0 ? -tone * 6 : -tone * 2;
      link(ls);
      const hs = off.createBiquadFilter();
      hs.type = 'highshelf'; hs.frequency.value = 3200; hs.gain.value = tone > 0 ? tone * 6 : tone * 2;
      link(hs);
    }
    if (preset.drive) {
      const ws = off.createWaveShaper();
      ws.curve = driveCurve(preset.drive);
      ws.oversample = '2x';
      link(ws);
    }
    if (preset.comp) {
      const c = off.createDynamicsCompressor();
      c.threshold.value = -20; c.knee.value = 24; c.ratio.value = 2.6;
      c.attack.value = 0.006; c.release.value = 0.22;
      link(c);
    }
    const dry = off.createGain();
    dry.gain.value = 1;
    node.connect(dry);
    dry.connect(off.destination);

    if (preset.reverb) {
      const conv = off.createConvolver();
      conv.buffer = makeIR(off, preset.reverb.sec, preset.reverb.decay);
      const wet = off.createGain();
      wet.gain.value = preset.reverb.wet;
      node.connect(conv);
      conv.connect(wet);
      wet.connect(off.destination);
    }
    s.start(0);
    const rendered = await off.startRendering();
    if (opt.normalize !== false) A.normalize(rendered, 0.93);
    return rendered;
  };

  /* ---------- 이어 붙이기 ---------- */
  A.concat = function (buffers, gapSec, sampleRate) {
    const list = buffers.filter(Boolean);
    if (!list.length) return null;
    const rate = sampleRate || list[0].sampleRate;
    const chs = list[0].numberOfChannels;
    const gap = Math.max(0, gapSec == null ? 0.24 : gapSec);
    const gapLen = Math.round(gap * rate);
    let total = 0;
    const scaled = list.map((b) => Math.round(b.duration * rate));
    scaled.forEach((n) => { total += n; });
    total += gapLen * (list.length - 1);
    const out = A.ctx().createBuffer(chs, Math.max(total, 1), rate);
    const oc = [];
    for (let c = 0; c < chs; c++) oc.push(out.getChannelData(c));
    let pos = 0;
    list.forEach((b, bi) => {
      const frames = scaled[bi];
      for (let c = 0; c < chs; c++) {
        const srcCh = b.getChannelData(Math.min(c, b.numberOfChannels - 1));
        const step = b.length / frames;
        for (let i = 0; i < frames; i++) {
          const idx = Math.min(b.length - 1, Math.floor(i * step));
          oc[c][pos + i] = srcCh[idx];
        }
      }
      pos += frames;
      if (bi < list.length - 1) pos += gapLen;
    });
    return out;
  };

  /* ---------- 목소리 활동량(덕킹용) ---------- */
  function activityOf(voice, winSec) {
    const win = Math.max(0.04, winSec || 0.08);
    const n = Math.ceil(voice.duration / win);
    const arr = new Float32Array(n);
    const ch = voice.getChannelData(0);
    const step = Math.max(1, Math.floor(win * voice.sampleRate / 64));
    for (let w = 0; w < n; w++) {
      const s = Math.floor(w * win * voice.sampleRate);
      const e = Math.min(voice.length, Math.floor((w + 1) * win * voice.sampleRate));
      let sum = 0, cnt = 0;
      for (let i = s; i < e; i += step) { sum += ch[i] * ch[i]; cnt++; }
      arr[w] = cnt ? Math.sqrt(sum / cnt) : 0;
    }
    // 부드럽게 (attack/release)
    for (let i = 1; i < n; i++) {
      const prev = arr[i - 1];
      arr[i] = arr[i] > prev ? Math.max(arr[i], prev * 0.5) : Math.max(arr[i], prev * 0.88);
    }
    return arr;
  }

  function scheduleBgm(param, opt, start, dur, activity, win) {
    const base = Math.max(0, Math.min(1.5, opt.bgmVol));
    const fadeIn = Math.min(opt.fadeIn || 0, dur * 0.45);
    const fadeOut = Math.min(opt.fadeOut || 0, dur * 0.45);
    const duckLevel = 0.3;
    param.setValueAtTime(0.0001, start);
    param.linearRampToValueAtTime(base, start + fadeIn);
    const end = start + dur - fadeOut;
    if (opt.duck && activity) {
      let t = start + fadeIn;
      let i = Math.floor((t - start) / win);
      let lastState = null;
      while (t < end) {
        const act = (activity[i] || 0) > 0.012;
        if (act !== lastState) {
          param.setTargetAtTime(act ? base * duckLevel : base, t, 0.12);
          lastState = act;
        }
        t += win;
        i++;
      }
    }
    param.setValueAtTime(base, Math.max(start + fadeIn, end));
    param.linearRampToValueAtTime(0.0001, start + dur);
  }

  A.duration = function (voice, bgm, opt) {
    const tail = Math.max(opt.fadeOut || 0, 1.2);
    return voice.duration + tail;
  };

  /* ---------- 미리듣기 (실시간) ---------- */
  A.previewMix = function (voice, bgm, opt) {
    const ctx = A.ctx();
    const t0 = ctx.currentTime + 0.08;
    const dur = A.duration(voice, bgm, opt);
    const v = ctx.createBufferSource();
    v.buffer = voice;
    const vg = ctx.createGain();
    vg.gain.value = opt.voiceVol;
    v.connect(vg); vg.connect(ctx.destination);
    const b = ctx.createBufferSource();
    b.buffer = bgm;
    b.loop = true;
    const bg = ctx.createGain();
    b.connect(bg); bg.connect(ctx.destination);
    const win = 0.08;
    scheduleBgm(bg.gain, opt, t0, dur, opt.duck ? activityOf(voice, win) : null, win);
    v.start(t0);
    b.start(t0, 0);
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      try { v.stop(); } catch (e) {}
      try { b.stop(); } catch (e) {}
    };
    setTimeout(stop, Math.ceil((dur + 0.3) * 1000));
    return { stop: stop, duration: dur };
  };

  /* ---------- 최종 믹스 (오프라인 렌더) ---------- */
  A.mix = async function (voice, bgm, opt) {
    const rate = 44100;
    const dur = A.duration(voice, bgm, opt);
    const off = new OfflineAudioContext(2, Math.ceil(dur * rate), rate);
    const v = off.createBufferSource();
    v.buffer = voice;
    const vg = off.createGain();
    vg.gain.value = opt.voiceVol;
    v.connect(vg); vg.connect(off.destination);
    const b = off.createBufferSource();
    b.buffer = bgm;
    b.loop = true;
    const bg = off.createGain();
    b.connect(bg); bg.connect(off.destination);
    const win = 0.08;
    scheduleBgm(bg.gain, opt, 0, dur, opt.duck ? activityOf(voice, win) : null, win);
    v.start(0);
    b.start(0, 0);
    const out = await off.startRendering();
    A.normalize(out, 0.95);
    return out;
  };
})();
