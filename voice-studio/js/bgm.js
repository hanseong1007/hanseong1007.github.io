/* 배경음악 만들기 — 저작권 걱정 없는 내장 루프를 브라우저에서 직접 합성한다 */
(function () {
  const VS = window.VS;
  const B = VS.bgm = {};
  const RATE = 44100;
  const DUR = 24;      // 루프 길이(초)
  const FADE = 0.6;    // 이음매 크로스페이드

  const NOTE = (name) => {
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
    if (!m) return 440;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    const oct = parseInt(m[3], 10);
    const midi = 12 * (oct + 1) + base + acc;
    return 440 * Math.pow(2, (midi - 69) / 12);
  };

  function addTone(L, R, start, dur, freq, amp, opt) {
    opt = opt || {};
    const s0 = Math.floor(start * RATE);
    const n = Math.floor(dur * RATE);
    const atk = Math.max(1, Math.floor((opt.attack || 0.008) * RATE));
    const dec = opt.decay || 1.8;
    const harm = opt.harm || [1, 0.32, 0.14, 0.05];
    const pan = opt.pan || 0;
    const gl = amp * (1 - Math.max(0, pan)) * 0.5;
    const gr = amp * (1 + Math.min(0, pan)) * 0.5;
    const vib = opt.vibrato || 0;
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx < 0 || idx >= L.length) continue;
      const t = i / RATE;
      const env = (i < atk ? i / atk : 1) * Math.exp(-t * dec) * (opt.sustain ? Math.min(1, 0.35 + t / 2) : 1);
      let v = 0;
      let f = freq;
      if (vib) f = freq * (1 + vib * Math.sin(2 * Math.PI * 5.2 * t));
      for (let h = 0; h < harm.length; h++) {
        v += harm[h] * Math.sin(2 * Math.PI * f * (h + 1) * t);
      }
      const s = v * env;
      L[idx] += s * gl;
      R[idx] += s * gr;
    }
  }

  function addNoise(L, R, amp, lpCoef) {
    let yL = 0, yR = 0;
    for (let i = 0; i < L.length; i++) {
      yL += lpCoef * ((Math.random() * 2 - 1) - yL);
      yR += lpCoef * ((Math.random() * 2 - 1) - yR);
      const lfo = 0.6 + 0.4 * Math.sin(2 * Math.PI * 0.07 * i / RATE);
      L[i] += yL * amp * lfo;
      R[i] += yR * amp * lfo;
    }
  }

  function lowpass(arr, coef) {
    let y = 0;
    for (let i = 0; i < arr.length; i++) { y += coef * (arr[i] - y); arr[i] = y; }
  }

  /* ---------- 1. 잔잔한 피아노 ---------- */
  function piano(L, R) {
    const prog = [
      { bass: 'A2', chord: ['A3', 'C4', 'E4'] },
      { bass: 'F2', chord: ['F3', 'A3', 'C4'] },
      { bass: 'C3', chord: ['C4', 'E4', 'G4'] },
      { bass: 'G2', chord: ['G3', 'B3', 'D4'] }
    ];
    const bar = DUR / prog.length;
    prog.forEach((p, bi) => {
      const t0 = bi * bar;
      addTone(L, R, t0, 3.2, NOTE(p.bass), 0.3, { decay: 0.9, harm: [1, 0.22, 0.08], attack: 0.01 });
      addTone(L, R, t0 + bar * 0.55, 2.6, NOTE(p.bass) * 2, 0.12, { decay: 1.2, harm: [1, 0.18] });
      const steps = 6;
      for (let k = 0; k < steps; k++) {
        const note = p.chord[k % p.chord.length];
        const t = t0 + (bar / steps) * k + 0.01;
        const amp = k === 0 ? 0.2 : 0.14 + 0.04 * Math.sin(k);
        addTone(L, R, t, 2.2, NOTE(note), amp, {
          decay: 1.5, harm: [1, 0.3, 0.12, 0.04], attack: 0.006,
          pan: (k % 2 ? 0.22 : -0.22)
        });
        if (k === 3) addTone(L, R, t + 0.02, 2.4, NOTE(note) * 2, 0.07, { decay: 1.6, harm: [1, 0.2], pan: 0.1 });
      }
    });
  }

  /* ---------- 2. 따뜻한 패드 ---------- */
  function pad(L, R) {
    const prog = [
      ['A2', 'E3', 'A3', 'C4'],
      ['F2', 'C3', 'F3', 'A3'],
      ['C3', 'G3', 'C4', 'E4'],
      ['G2', 'D3', 'G3', 'B3']
    ];
    const bar = DUR / prog.length;
    prog.forEach((ch, bi) => {
      const t0 = bi * bar;
      ch.forEach((n, i) => {
        const f = NOTE(n);
        addTone(L, R, t0 - 0.2, bar + 1.6, f, 0.085, {
          attack: 1.1, decay: 0.22, harm: [1, 0.14, 0.05], sustain: true,
          vibrato: 0.0016, pan: i % 2 ? 0.3 : -0.3
        });
        addTone(L, R, t0 - 0.2, bar + 1.6, f * 1.0025, 0.05, { attack: 1.4, decay: 0.22, harm: [1, 0.1], sustain: true, pan: i % 2 ? -0.25 : 0.25 });
      });
    });
    lowpass(L, 0.22);
    lowpass(R, 0.22);
    addNoise(L, R, 0.012, 0.05);
  }

  /* ---------- 3. 차분한 앰비언트 ---------- */
  function ambient(L, R) {
    addTone(L, R, -0.5, DUR + 2, NOTE('A2'), 0.13, { attack: 2.4, decay: 0.06, harm: [1, 0.2, 0.06], sustain: true, vibrato: 0.0012 });
    addTone(L, R, -0.5, DUR + 2, NOTE('E3'), 0.07, { attack: 3.2, decay: 0.06, harm: [1, 0.1], sustain: true, pan: 0.3 });
    addTone(L, R, -0.5, DUR + 2, NOTE('A1'), 0.1, { attack: 2.0, decay: 0.05, harm: [1, 0.15], sustain: true, pan: -0.3 });
    const bells = ['A4', 'C5', 'E5', 'G4', 'B4', 'E4', 'D5', 'C5'];
    bells.forEach((n, i) => {
      const t = (DUR / bells.length) * i + 0.7;
      addTone(L, R, t, 4.2, NOTE(n), 0.075, {
        attack: 0.02, decay: 1.1, harm: [1, 0.22, 0.08], pan: i % 2 ? 0.4 : -0.4
      });
    });
    addNoise(L, R, 0.02, 0.02);
    lowpass(L, 0.5);
    lowpass(R, 0.5);
  }

  function seamless(L, R) {
    const N = Math.floor(DUR * RATE);
    const F = Math.floor(FADE * RATE);
    const outL = new Float32Array(N);
    const outR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (i < F) {
        const w = i / F;
        outL[i] = L[i] * w + L[N + i] * (1 - w);
        outR[i] = R[i] * w + R[N + i] * (1 - w);
      } else {
        outL[i] = L[i];
        outR[i] = R[i];
      }
    }
    return [outL, outR];
  }

  B.KINDS = [
    { id: 'piano', name: '잔잔한 피아노', desc: '기도·묵상·안내' },
    { id: 'pad', name: '따뜻한 패드', desc: '광고·소개 영상' },
    { id: 'ambient', name: '차분한 앰비언트', desc: '다큐·배경' }
  ];

  const cache = {};
  B.make = async function (kind) {
    if (cache[kind]) return cache[kind];
    const ctx = VS.audio.ctx();
    const N = Math.floor(DUR * RATE) + Math.floor(FADE * RATE);
    const L = new Float32Array(N);
    const R = new Float32Array(N);
    if (kind === 'pad') pad(L, R);
    else if (kind === 'ambient') ambient(L, R);
    else piano(L, R);
    const [l, r] = seamless(L, R);
    const buf = ctx.createBuffer(2, l.length, RATE);
    buf.copyToChannel(l, 0);
    buf.copyToChannel(r, 1);
    VS.audio.normalize(buf, 0.7);
    cache[kind] = buf;
    return buf;
  };
})();
