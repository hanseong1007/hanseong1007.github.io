/* ===== 메트로놈 · 튜너 · 이조 도우미 ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;

  /* ---------------- 메트로놈 ---------------- */
  var mt = {
    ac: null, running: false, beat: 0, next: 0, timer: null, flashTimer: null,
    bpm: 84, sig: '4/4', accent: true, taps: []
  };

  function beatsOf(sig) { return +sig.split('/')[0]; }

  function metroClick(ac, time, accent) {
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square';
    o.frequency.value = accent ? 1560 : 1040;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.28, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
    o.connect(g); g.connect(ac.destination);
    o.start(time); o.stop(time + 0.08);
  }

  function metroTick() {
    var ac = mt.ac;
    if (!ac || !mt.running) return;
    var look = 0.12;
    while (mt.next < ac.currentTime + look) {
      var beats = beatsOf(mt.sig);
      var accent = mt.accent && (mt.beat % beats === 0);
      metroClick(ac, mt.next, accent);
      (function (beat, at) {
        var delay = Math.max(0, (at - ac.currentTime) * 1000);
        setTimeout(function () { flashBeat(beat % beatsOf(mt.sig)); }, delay);
      })(mt.beat, mt.next);
      mt.next += 60 / mt.bpm;
      mt.beat++;
    }
  }

  function flashBeat(i) {
    var dots = MS.$$('#mBeats .beat');
    dots.forEach(function (d, k) {
      d.classList.toggle('on', k === i);
      d.classList.toggle('accent', k === 0);
    });
  }

  function metroStart() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { MS.toast('이 브라우저에서는 소리를 낼 수 없어요'); return; }
    if (!mt.ac) mt.ac = new AC();
    if (mt.ac.state === 'suspended') mt.ac.resume();
    mt.running = true;
    mt.beat = 0;
    mt.next = mt.ac.currentTime + 0.12;
    clearInterval(mt.timer);
    mt.timer = setInterval(metroTick, 25);
    var b = $('#mbStart');
    if (b) { b.textContent = '■ 멈춤'; b.classList.add('primary'); }
  }

  function metroStop() {
    mt.running = false;
    clearInterval(mt.timer);
    mt.timer = null;
    MS.$$('#mBeats .beat').forEach(function (d) { d.classList.remove('on'); d.classList.remove('accent'); });
    var b = $('#mbStart');
    if (b) { b.textContent = '▶ 시작'; b.classList.remove('primary'); }
  }

  function renderBeats(container, n) {
    container.innerHTML = '';
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'beat' + (i === 0 ? ' accent' : '');
      container.appendChild(d);
    }
  }

  function openMetronome() {
    var s = MS.settings().metro;
    mt.bpm = s.bpm || 84; mt.sig = s.sig || '4/4'; mt.accent = s.accent !== false;
    var html =
      '<div class="metro">' +
      '<div class="metro-bpm"><span id="mbBpm">' + mt.bpm + '</span><small>BPM</small></div>' +
      '<div class="beats" id="mBeats"></div>' +
      '<div class="sig-row" id="mSigs">' +
      ['2/4', '3/4', '4/4', '6/8'].map(function (x) {
        return '<button data-sig="' + x + '"' + (x === mt.sig ? ' class="on"' : '') + '>' + x + '</button>';
      }).join('') + '</div>' +
      '<div class="bpm-ctrl">' +
      '<button id="mbMinus" aria-label="줄이기">−</button>' +
      '<input id="mbRange" type="range" min="40" max="220" step="1" value="' + mt.bpm + '">' +
      '<button id="mbPlus" aria-label="늘리기">＋</button>' +
      '</div>' +
      '<div class="metro-acts">' +
      '<button class="btn" id="mbStart">▶ 시작</button>' +
      '<button class="btn" id="mbTap">👆 탭 템포</button>' +
      '</div>' +
      '<label style="display:flex;align-items:center;gap:7px;justify-content:center;margin-top:14px;font-size:12px;color:#93a0b4">' +
      '<input type="checkbox" id="mbAccent"' + (mt.accent ? ' checked' : '') + '> 강박 소리 다르게</label>' +
      '</div>';
    MS.ui.openSheet('메트로놈', html, function (body) {
      renderBeats($('#mBeats'), beatsOf(mt.sig));
      function setBpm(v) {
        mt.bpm = MS.clamp(Math.round(v), 40, 220);
        $('#mbBpm').textContent = mt.bpm;
        $('#mbRange').value = mt.bpm;
        MS.saveSettings({ metro: { bpm: mt.bpm } });
      }
      $('#mbRange').addEventListener('input', function () { setBpm(+this.value); });
      $('#mbMinus').addEventListener('click', function () { setBpm(mt.bpm - 1); });
      $('#mbPlus').addEventListener('click', function () { setBpm(mt.bpm + 1); });
      $('#mSigs').addEventListener('click', function (e) {
        var b = e.target.closest('[data-sig]');
        if (!b) return;
        MS.$$('#mSigs button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        mt.sig = b.dataset.sig;
        mt.beat = 0;
        renderBeats($('#mBeats'), beatsOf(mt.sig));
        MS.saveSettings({ metro: { sig: mt.sig } });
      });
      $('#mbAccent').addEventListener('change', function () {
        mt.accent = this.checked;
        MS.saveSettings({ metro: { accent: mt.accent } });
      });
      $('#mbStart').addEventListener('click', function () {
        if (mt.running) metroStop(); else metroStart();
      });
      $('#mbTap').addEventListener('click', function () {
        var now = performance.now();
        mt.taps = mt.taps.filter(function (t) { return now - t < 2200; });
        mt.taps.push(now);
        if (mt.taps.length >= 2) {
          var gaps = [];
          for (var i = 1; i < mt.taps.length; i++) gaps.push(mt.taps[i] - mt.taps[i - 1]);
          var avg = gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length;
          if (avg > 200) setBpm(60000 / avg);
        }
        this.textContent = '👆 탭 (' + mt.taps.length + ')';
        var self = this;
        clearTimeout(this._t);
        this._t = setTimeout(function () { self.textContent = '👆 탭 템포'; mt.taps = []; }, 2300);
      });
    });
    MS.ui.onSheetClose(metroStop);
  }

  /* ---------------- 튜너 ---------------- */
  var tn = { tap: null, raf: null, running: false };
  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var SOLFEGE = { C: '도', D: '레', E: '미', F: '파', G: '솔', A: '라', B: '시' };

  function autoCorrelate(buf, sampleRate) {
    var SIZE = buf.length;
    var rms = 0;
    for (var i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / SIZE);
    if (rms < 0.008) return -1;
    var r1 = 0, r2 = SIZE - 1, thres = 0.2;
    for (var i2 = 0; i2 < SIZE / 2; i2++) if (Math.abs(buf[i2]) < thres) { r1 = i2; break; }
    for (var i3 = 1; i3 < SIZE / 2; i3++) if (Math.abs(buf[SIZE - i3]) < thres) { r2 = SIZE - i3; break; }
    buf = buf.slice(r1, r2);
    SIZE = buf.length;
    var c = new Float32Array(SIZE);
    for (var i4 = 0; i4 < SIZE; i4++) {
      for (var j = i4; j < SIZE; j++) c[i4] += buf[j] * buf[j - i4];
    }
    var d = 0;
    while (c[d] > c[d + 1]) d++;
    var maxval = -1, maxpos = -1;
    for (var i5 = d; i5 < SIZE; i5++) {
      if (c[i5] > maxval) { maxval = c[i5]; maxpos = i5; }
    }
    var T0 = maxpos;
    var x1 = c[T0 - 1], x2 = c[T0], x3 = c[T0 + 1];
    var a = (x1 + x3 - 2 * x2) / 2;
    var b = (x3 - x1) / 2;
    if (a) T0 = T0 - b / (2 * a);
    return sampleRate / T0;
  }

  function openTuner() {
    var html =
      '<div class="tuner">' +
      '<div class="tuner-note"><div class="tn" id="tNote">—</div><div class="td" id="tInfo">마이크를 켜고 소리를 내 보세요</div></div>' +
      '<div class="tuner-gauge"><div class="center"></div><div class="needle" id="tNeedle" style="left:50%"></div></div>' +
      '<div class="tuner-cents" id="tCents">0 cents</div>' +
      '<div class="metro-acts"><button class="btn primary" id="tStart">🎤 튜너 켜기</button></div>' +
      '<div class="tuner-strings"><span>A4 = 440Hz</span><span>기타 E A D G B E</span><span>바이올린 G D A E</span></div>' +
      '<div class="tr-note">소리가 너무 작으면 마이크 가까이에서 한 음씩 길게 내 주세요. 계이름(도·레·미)과 음이름(C·D·E)을 함께 보여 줘요.</div>' +
      '</div>';
    MS.ui.openSheet('실시간 튜너', html);
    MS.ui.onSheetClose(tunerStop);
    $('#tStart').addEventListener('click', function () {
      if (tn.running) { tunerStop(); return; }
      tunerStart();
    });
  }

  function tunerStart() {
    if (!MS.mic.available()) { MS.toast('이 브라우저에서는 마이크를 쓸 수 없어요'); return; }
    MS.mic.tap().then(function (tap) {
      tn.tap = tap;
      tn.running = true;
      var an = tap.analyser;
      var buf = new Float32Array(an.fftSize);
      var startBtn = $('#tStart');
      if (startBtn) startBtn.textContent = '■ 튜너 끄기';
      function loop() {
        if (!tn.running) return;
        an.getFloatTimeDomainData(buf);
        var f = autoCorrelate(buf, tap.ctx.sampleRate);
        if (f > 40 && f < 2000) {
          var noteNum = 69 + 12 * Math.log2(f / 440);
          var nearest = Math.round(noteNum);
          var cents = Math.round((noteNum - nearest) * 100);
          var name = NOTE_NAMES[((nearest % 12) + 12) % 12];
          var oct = Math.floor(nearest / 12) - 1;
          var tnEl = $('#tNote'), tiEl = $('#tInfo');
          if (tnEl) {
            tnEl.textContent = SOLFEGE[name.charAt(0)] + (name.indexOf('#') > 0 ? '♯' : '') + ' ' + name + oct;
            tnEl.style.color = Math.abs(cents) <= 5 ? '#5ad19a' : Math.abs(cents) <= 15 ? '#f0b64b' : '#ef6b6b';
          }
          if (tiEl) tiEl.textContent = Math.round(f) + ' Hz · ' + (cents === 0 ? '정확해요' : (cents > 0 ? cents + '센트 높음' : Math.abs(cents) + '센트 낮음'));
          var needle = $('#tNeedle');
          if (needle) needle.style.left = MS.clamp(50 + cents * 2.2, 2, 98) + '%';
          var centsEl = $('#tCents');
          if (centsEl) centsEl.textContent = (cents > 0 ? '+' : '') + cents + ' cents';
        }
        tn.raf = requestAnimationFrame(loop);
      }
      tn.raf = requestAnimationFrame(loop);
    }).catch(function (e) { MS.toast(e.message || '마이크를 열 수 없어요'); });
  }

  function tunerStop() {
    tn.running = false;
    cancelAnimationFrame(tn.raf);
    tn.raf = null;
    if (tn.tap) { try { tn.tap.stop(); } catch (e) {} tn.tap = null; }
    var b = $('#tStart');
    if (b) b.textContent = '🎤 튜너 켜기';
  }

  /* ---------------- 이조 도우미 ---------------- */
  var KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  var SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  var DEGREES = [
    { deg: 'I', semi: 0, suf: '' }, { deg: 'ii', semi: 2, suf: 'm' }, { deg: 'iii', semi: 4, suf: 'm' },
    { deg: 'IV', semi: 5, suf: '' }, { deg: 'V', semi: 7, suf: '' }, { deg: 'vi', semi: 9, suf: 'm' },
    { deg: 'IV7', semi: 5, suf: '7' }, { deg: 'V7', semi: 7, suf: '7' }, { deg: 'ii7', semi: 2, suf: 'm7' },
    { deg: 'Imaj7', semi: 0, suf: 'maj7' }
  ];
  var trState = { from: 'G', offset: 0, custom: '' };

  function keyIndex(k) {
    k = String(k || 'C').replace('♭', 'b').replace('♯', '#');
    var i = SHARP.indexOf(k);
    if (i >= 0) return i;
    i = FLAT.indexOf(k);
    return i >= 0 ? i : 0;
  }
  function keyName(idx, preferFlat) {
    idx = ((idx % 12) + 12) % 12;
    return (preferFlat ? FLAT : SHARP)[idx];
  }
  function useFlat(idx) { return [1, 3, 5, 8, 10].indexOf(idx) >= 0; }

  function transChord(chord, offset, flat) {
    if (!chord) return '';
    return String(chord).replace(/([A-G])([#b]?)([^\/\s]*)(\/[A-G][#b]?)?/g, function (m, root, acc, rest, bass) {
      var idx = keyIndex(root + (acc || ''));
      var n = ((idx + offset) % 12 + 12) % 12;
      var flatMode = useFlat(n);
      var out = (flatMode ? FLAT : SHARP)[n] + (rest || '');
      if (bass) {
        var bidx = keyIndex(bass.slice(1));
        var bn = ((bidx + offset) % 12 + 12) % 12;
        out += '/' + (useFlat(bn) ? FLAT : SHARP)[bn];
      }
      return out;
    });
  }

  function renderTranspose() {
    var box = $('#trOut');
    if (!box) return;
    var fromIdx = keyIndex(trState.from);
    var toIdx = ((fromIdx + trState.offset) % 12 + 12) % 12;
    var flat = useFlat(toIdx);
    var rows = DEGREES.map(function (d) {
      var src = keyName((fromIdx + d.semi) % 12, useFlat((fromIdx + d.semi) % 12)) + d.suf;
      var dst = keyName((fromIdx + d.semi + trState.offset) % 12, flat) + d.suf;
      return '<div class="tr-line"><span>' + d.deg + ' <span style="opacity:.75">' + src + '</span></span><b>' + dst + '</b></div>';
    }).join('');
    var customRows = String(trState.custom || '').split(/[\s,·|]+/).filter(Boolean).map(function (c) {
      return '<div class="tr-line"><span>' + MS.esc(c) + '</span><b>' + MS.esc(transChord(c, trState.offset, flat)) + '</b></div>';
    }).join('');
    box.innerHTML =
      '<div class="tr-line"><span>원곡 키</span><b>' + trState.from + '</b></div>' +
      '<div class="tr-line"><span>연주 키 (' + (trState.offset > 0 ? '+' : '') + trState.offset + '반음)</span><b>' + keyName(toIdx, flat) + '</b></div>' +
      rows + customRows +
      '<div class="tr-note">' +
      (trState.offset === 0 ? '키를 그대로 두면 코드가 바뀌지 않아요.' : '기타 카포를 쓴다면 <b>' + (trState.offset > 0 ? trState.offset + '프렛' : (12 + trState.offset) + '프렛(한 옥타브 위)') + '</b>에 끼우고 원곡 키로 잡아도 같은 소리가 나요.') +
      '</div>';
    $('#trKeyOut').textContent = keyName(toIdx, flat);
  }

  function openTranspose(presetKey) {
    trState.from = presetKey || trState.from || 'G';
    var keyOpts = KEYS.map(function (k) {
      return '<option' + (k === trState.from ? ' selected' : '') + '>' + k + '</option>';
    }).join('');
    var html =
      '<div class="tr-grid">' +
      '<label class="field"><span>원곡 키</span><select id="trFrom">' + keyOpts + '</select></label>' +
      '<label class="field"><span>목표 키</span><select id="trTo"></select></label>' +
      '</div>' +
      '<div class="tr-grid" style="margin-top:9px"><span style="font-size:12px;color:#93a0b4">반음 조절</span>' +
      '<button class="btn small" id="trMinus">− 반음</button>' +
      '<span id="trShift" style="font-weight:700;color:#f0b64b">0</span>' +
      '<button class="btn small" id="trPlus">＋ 반음</button>' +
      '<button class="btn small" id="trReset">초기화</button></div>' +
      '<div class="tr-out" id="trOut"></div>' +
      '<div class="tr-custom"><input id="trCustom" type="text" placeholder="내 코드 넣기: C G Am F Dm7 G7" value="' + MS.esc(trState.custom) + '"><button id="trApply">변환</button></div>' +
      '<div class="about">연주 키: <b id="trKeyOut">-</b></div>';
    MS.ui.openSheet('이조(Transpose) 도우미', html, function () {
      function fillTo() {
        var fromIdx = keyIndex($('#trFrom').value);
        var toIdx = ((fromIdx + trState.offset) % 12 + 12) % 12;
        var flat = useFlat(toIdx);
        $('#trTo').innerHTML = Array.from({ length: 12 }).map(function (_, i) {
          var n = (fromIdx + i) % 12;
          var name = keyName(n, useFlat(n));
          return '<option value="' + i + '"' + (i === ((trState.offset % 12) + 12) % 12 ? ' selected' : '') + '>' +
            (name === keyName(fromIdx, useFlat(fromIdx)) ? name + ' (원곡)' : name) + '</option>';
        }).join('');
        $('#trShift').textContent = (trState.offset > 0 ? '+' : '') + trState.offset;
        $('#trKeyOut').textContent = keyName(toIdx, flat);
      }
      fillTo();
      renderTranspose();
      $('#trFrom').addEventListener('change', function () {
        trState.from = this.value;
        fillTo();
        renderTranspose();
      });
      $('#trTo').addEventListener('change', function () {
        trState.offset = +this.value > 6 ? +this.value - 12 : +this.value;
        $('#trShift').textContent = (trState.offset > 0 ? '+' : '') + trState.offset;
        renderTranspose();
      });
      $('#trPlus').addEventListener('click', function () {
        trState.offset = MS.clamp(trState.offset + 1, -6, 6);
        fillTo(); renderTranspose();
      });
      $('#trMinus').addEventListener('click', function () {
        trState.offset = MS.clamp(trState.offset - 1, -6, 6);
        fillTo(); renderTranspose();
      });
      $('#trReset').addEventListener('click', function () {
        trState.offset = 0; fillTo(); renderTranspose();
      });
      $('#trApply').addEventListener('click', function () {
        trState.custom = $('#trCustom').value;
        renderTranspose();
      });
    });
  }

  /* ---------------- 사용법 ---------------- */
  function openHelp() {
    var html =
      '<div class="help">' +
      '<h3>1. 악보 담기</h3>' +
      '<p>PDF·사진을 올리거나 <b>📷 종이 악보 스캔</b>으로 찍으면 자동으로 흑백 보정해 한 곡으로 묶어 저장해요. 모두 이 기기 안에만 저장돼요.</p>' +
      '<h3>2. 자동 넘김 3가지</h3>' +
      '<ul>' +
      '<li><b>🎙 연주 소리</b> — 마이크가 연주음을 세어, 정한 소리 수만큼 지나면 다음 쪽으로 넘겨요. 감도는 조용한 방 기준으로 맞춰 주세요.</li>' +
      '<li><b>⏱ BPM</b> — 곡 템포와 한 쪽당 마디 수로 시간을 계산해 부드럽게 넘기거나 스크롤해요.</li>' +
      '<li><b>🦶 페달·터치</b> — 블루투스 페달은 대부분 방향키나 PageUp/PageDown 을 보내요. 화면 좌우를 눌러도 넘어가요.</li>' +
      '</ul>' +
      '<h3>3. 필기</h3>' +
      '<p><b>✏️</b> 버튼으로 펜·형광펜·메모·지우개를 쓰고, 쪽마다 자동 저장돼요. 손가락으로 긋던 중에는 넘김이 잠깐 멈춰요.</p>' +
      '<h3>4. 셋리스트</h3>' +
      '<p>예배 순서대로 곡을 담아 두고 <b>▶ 연주 시작</b>을 누르면, 마지막 쪽에서 넘길 때 다음 곡으로 이어져요.</p>' +
      '<h3>5. 연습 기록</h3>' +
      '<p>악보를 열어 둔 시간이 곡별로 쌓이고, 하루 목표와 연속 연습일을 보여 줘요. 백업 파일로 다른 기기에 옮길 수 있어요.</p>' +
      '<h3>단축키</h3>' +
      '<p><span class="kbd">←</span> <span class="kbd">→</span> <span class="kbd">PageUp</span> <span class="kbd">PageDown</span> <span class="kbd">Space</span> 넘김 · <span class="kbd">P</span> 펜 · <span class="kbd">F</span> 보기 방식 · <span class="kbd">W</span> 화면 켜 둠</p>' +
      '<div class="about">마이뮤직 스코어 · 무료 · 브라우저 안에서만 동작 · 외부로 보내지 않음</div>' +
      '</div>';
    MS.ui.openSheet('사용법', html);
  }

  function bind() {
    MS.$$('[data-tool]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.tool;
        if (t === 'metronome') openMetronome();
        else if (t === 'tuner') openTuner();
        else if (t === 'transpose') openTranspose();
        else if (t === 'help') openHelp();
      });
    });
  }

  MS.tools = {
    bind: bind,
    openMetronome: openMetronome,
    openTuner: openTuner,
    openTranspose: openTranspose,
    openHelp: openHelp,
    stopMetronome: metroStop,
    stopTuner: tunerStop
  };
})();
