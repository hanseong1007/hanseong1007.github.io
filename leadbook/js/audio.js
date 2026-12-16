/* ============================================================
   리드북(LeadBook) — audio.js
   가이드 오디오: 멜로디 + 코드 반주 + 메트로놈 (Web Audio API)
   · 템포(BPM) · 메트로놈 ON/OFF · 음량 · 현재 마디/박 하이라이트
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory, M = LB.Model;

  var ctx = null, master = null, comp = null;
  var playing = false, timer = null;
  var S = null;      /* 재생 중 상태 */
  var cbTick = null, cbEnd = null;

  function ensureCtx() {
    if (ctx) return ctx;
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) throw new Error('이 브라우저에서는 소리를 낼 수 없어요');
    ctx = new AC();
    comp = ctx.createDynamicsCompressor ? ctx.createDynamicsCompressor() : null;
    master = ctx.createGain();
    master.gain.value = 0.8;
    if (comp) { master.connect(comp); comp.connect(ctx.destination); } else master.connect(ctx.destination);
    return ctx;
  }
  function setVolume(v) { ensureCtx(); master.gain.value = LB.clamp(Number(v), 0, 1); }

  function clickData(song) {
    /* 메트로놈 박 위치(박 단위) */
    var arr;
    if (song.timeSig === '6/8') arr = [[0, 1], [0.5, 0], [1, 0], [1.5, 1], [2, 0], [2.5, 0]];
    else if (song.timeSig === '3/4') arr = [[0, 1], [1, 0], [2, 0]];
    else arr = [[0, 1], [1, 0], [2, 0], [3, 0]];
    return arr;
  }

  function buildEvents(song, fromM) {
    var cap = M.capacity(song), evs = [];
    var ms = song.measures.slice(fromM);
    var carryChord = null;
    /* 앞 마디에서 이어지는 코드 찾기 */
    for (var p = 0; p < fromM; p++) {
      var pm = song.measures[p];
      if (pm.chords && pm.chords.length) carryChord = pm.chords[pm.chords.length - 1].sym;
    }
    ms.forEach(function (m, mi) {
      var base = mi * cap;
      var starts = [], acc = 0;
      (m.notes || []).forEach(function (n) {
        starts.push(acc);
        if (!n.rest) evs.push({ beat: base + acc, kind: 'note', midi: n.p, dur: M.noteLen(n) });
        acc += M.noteLen(n);
      });
      var cs = (m.chords || []).slice().sort(function (a, b) { return a.beat - b.beat; });
      if (cs.length && cs[0].beat > 0.001 && carryChord) evs.push({ beat: base, kind: 'chord', sym: carryChord, dur: cs[0].beat });
      cs.forEach(function (c, i) {
        var next = i + 1 < cs.length ? cs[i + 1].beat : cap;
        evs.push({ beat: base + c.beat, kind: 'chord', sym: c.sym, dur: Math.max(0.25, next - c.beat) });
      });
      if (cs.length) carryChord = cs[cs.length - 1].sym;
      else if (carryChord) evs.push({ beat: base, kind: 'chord', sym: carryChord, dur: cap });
      clickData(song).forEach(function (c) { evs.push({ beat: base + c[0], kind: 'click', accent: !!c[1] }); });
    });
    evs.sort(function (a, b) { return a.beat - b.beat; });
    return { events: evs, totalBeats: ms.length * cap, cap: cap };
  }

  function tone(t, freq, dur, vol, type, attack, release) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (attack || 0.012));
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.55), t + Math.max((attack || 0.012) + 0.03, dur * 0.5));
    g.gain.setValueAtTime(Math.max(0.0002, vol * 0.55), t + Math.max((attack || 0.012) + 0.04, dur - 0.04));
    g.gain.linearRampToValueAtTime(0.0001, t + dur + (release || 0.06));
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + (release || 0.06) + 0.02);
    return o;
  }
  function melody(t, midi, dur, vol) {
    var f = T.freqOf(midi);
    tone(t, f, dur, vol, 'triangle', 0.012, 0.06);
    tone(t, f * 2, dur, vol * 0.22, 'sine', 0.014, 0.05);
    tone(t, f * 0.5, dur, vol * 0.28, 'sine', 0.02, 0.06);
  }
  function harmony(t, sym, dur, vol) {
    var v = T.chordVoicing(sym);
    if (!v) return;
    v.tones.forEach(function (m, i) {
      tone(t + i * 0.018, T.freqOf(m), Math.max(0.2, dur - 0.03), vol * 0.34, 'sine', 0.05, 0.22);
    });
    if (v.bass != null) tone(t, T.freqOf(v.bass), Math.max(0.25, dur), vol * 0.55, 'triangle', 0.02, 0.15);
  }
  function click(t, accent, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * (accent ? 0.5 : 0.32), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.06);
  }

  function schedule(e, at, spb) {
    if (e.kind === 'note') melody(at, e.midi, Math.max(0.08, e.dur * spb * 0.94), 0.30);
    else if (e.kind === 'chord') harmony(at, e.sym, Math.max(0.12, e.dur * spb * 0.98), e.vol == null ? 0.22 : e.vol);
    else if (e.kind === 'click' && S.metronome) click(at, e.accent, 0.16);
  }

  function tick() {
    if (!playing || !S) return;
    var now = ctx.currentTime - S.t0;
    var horizon = now + 0.14;
    while (S.idx < S.events.length && S.events[S.idx].beat * S.spb < horizon) {
      var e = S.events[S.idx++];
      schedule(e, S.t0 + Math.max(0, e.beat * S.spb), S.spb);
    }
    var beat = LB.clamp(now / S.spb, 0, S.totalBeats);
    if (cbTick) {
      var mi = S.fromM + Math.floor(beat / S.cap + 1e-9);
      var local = beat - Math.floor(beat / S.cap + 1e-9) * S.cap;
      if (mi > S.lastM) mi = S.lastM;
      try { cbTick({ measure: mi, beat: local, absBeat: beat, total: S.totalBeats }); } catch (err) {}
    }
    if (S.idx >= S.events.length && now > S.totalBeats * S.spb + 0.25) { stop(true); }
  }

  function play(song, fromM, opts) {
    opts = opts || {};
    ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    stop(false);
    var data = buildEvents(song, fromM);
    if (!data.events.length) { if (cbEnd) cbEnd(); return false; }
    var bpm = LB.clamp(Number(song.bpm) || 84, 40, 220);
    S = {
      song: song, fromM: fromM, lastM: song.measures.length - 1,
      spb: 60 / bpm, events: data.events, idx: 0, totalBeats: data.totalBeats, cap: data.cap,
      t0: ctx.currentTime + 0.09, metronome: opts.metronome !== false
    };
    playing = true;
    clearInterval(timer);
    timer = setInterval(tick, 25);
    tick();
    return true;
  }
  function stop(natural) {
    playing = false;
    clearInterval(timer); timer = null;
    if (S) { S.idx = S.events.length; }
    S = playing ? S : null;
    if (natural && cbEnd) { try { cbEnd(); } catch (e) {} }
  }
  function setMetronome(on) { if (S) S.metronome = !!on; }
  function isPlaying() { return playing; }

  LB.Audio = {
    play: play, stop: stop, isPlaying: isPlaying, setVolume: setVolume, setMetronome: setMetronome,
    onTick: function (fn) { cbTick = fn; }, onEnd: function (fn) { cbEnd = fn; },
    _ctx: function () { return ctx; }
  };
})(window);
