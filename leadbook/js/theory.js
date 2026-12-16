/* ============================================================
   리드북(LeadBook) — theory.js
   · 12개 장조(조표) · 음이름 표기 · 코드 기호 읽기/조옮김 · 반주 음 구성
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB;

  var LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var NAT = [0, 2, 4, 5, 7, 9, 11];            /* C D E F G A B 의 반음 위치 */
  var SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  var FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

  /* 12개 장조 — 이름, 으뜸음 반음번호, 조표(샵은 +, 플랫은 -) */
  var KEYS = [
    { name: 'C', pc: 0, fifths: 0 },
    { name: 'Db', pc: 1, fifths: -5 },
    { name: 'D', pc: 2, fifths: 2 },
    { name: 'Eb', pc: 3, fifths: -3 },
    { name: 'E', pc: 4, fifths: 4 },
    { name: 'F', pc: 5, fifths: -1 },
    { name: 'F#', pc: 6, fifths: 6 },
    { name: 'G', pc: 7, fifths: 1 },
    { name: 'Ab', pc: 8, fifths: -4 },
    { name: 'A', pc: 9, fifths: 3 },
    { name: 'Bb', pc: 10, fifths: -2 },
    { name: 'B', pc: 11, fifths: 5 }
  ];

  function keyInfo(name) {
    var n = String(name || 'C').replace('♯', '#').replace('♭', 'b');
    for (var i = 0; i < KEYS.length; i++) if (KEYS[i].name === n) return KEYS[i];
    return KEYS[0];
  }

  /* 조표: 7개 글자(C D E F G A B)마다 반음 올림/내림 값 */
  function sigAlt(keyName) {
    var k = keyInfo(keyName);
    var sig = [0, 0, 0, 0, 0, 0, 0];
    if (k.fifths > 0) for (var i = 0; i < k.fifths; i++) sig[LETTERS.indexOf(SHARP_ORDER[i])] = 1;
    else for (var j = 0; j < -k.fifths; j++) sig[LETTERS.indexOf(FLAT_ORDER[j])] = -1;
    return sig;
  }
  function isFlatKey(keyName) { return keyInfo(keyName).fifths < 0; }

  /* 반음번호 → 음이름(글자 + 임시표) — 그 조(키)에서 자연스러운 표기로 */
  function spell(pc, keyName) {
    pc = ((Number(pc) % 12) + 12) % 12;
    var sig = sigAlt(keyName);
    for (var l = 0; l < 7; l++) {
      if (((NAT[l] + sig[l]) % 12 + 12) % 12 === pc) return { letter: l, alt: sig[l] };
    }
    var flat = isFlatKey(keyName);
    var l2;
    /* 조표에 있던 음을 제자리로 되돌린 경우(예: G조의 F♮, F조의 B♮)를 먼저 */
    for (l2 = 0; l2 < 7; l2++) {
      if (sig[l2] !== 0 && ((NAT[l2]) % 12 + 12) % 12 === pc) return { letter: l2, alt: 0 };
    }
    if (flat) {
      /* 플랫 조: 조표에 없는 글자를 내린다 (예: F조의 G♭) */
      for (l2 = 0; l2 < 7; l2++) if (sig[l2] === 0 && ((NAT[l2] - 1 + 12) % 12) === pc) return { letter: l2, alt: -1 };
      for (l2 = 0; l2 < 7; l2++) if (((NAT[l2] + 1) % 12) === pc) return { letter: l2, alt: 1 };
    } else {
      /* 샵 조: 조표에 없는 글자를 올린다 (예: G조의 D♯) */
      for (l2 = 0; l2 < 7; l2++) if (sig[l2] === 0 && ((NAT[l2] + 1) % 12) === pc) return { letter: l2, alt: 1 };
      for (l2 = 0; l2 < 7; l2++) if (((NAT[l2] - 1 + 12) % 12) === pc) return { letter: l2, alt: -1 };
    }
    return { letter: 0, alt: 0 };
  }
  function accStr(alt) { return alt === 1 ? '#' : alt === -1 ? 'b' : ''; }
  function pcName(pc, keyName) {
    var s = spell(pc, keyName);
    return LETTERS[s.letter] + accStr(s.alt);
  }
  function nameToPc(name) {
    var m = /^([A-Ga-g])([#b]?)/.exec(String(name || 'C'));
    if (!m) return 0;
    var l = LETTERS.indexOf(m[1].toUpperCase());
    var a = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return ((NAT[l] + a) % 12 + 12) % 12;
  }

  /* MIDI 번호(60=C4) → 표기 정보 */
  function midiInfo(midi, keyName) {
    midi = Math.round(Number(midi) || 60);
    var pc = ((midi % 12) + 12) % 12;
    var oct = Math.floor(midi / 12) - 1;
    var s = spell(pc, keyName);
    var sig = sigAlt(keyName);
    return {
      midi: midi, pc: pc, octave: oct, letter: s.letter, alt: s.alt,
      name: LETTERS[s.letter] + accStr(s.alt) + oct,
      /* 이 음에 임시표가 붙어야 하는가 — 조표와 다르면 */
      needsAcc: s.alt !== sig[s.letter],
      d: oct * 7 + s.letter      /* 오선 위 칸 번호(온음계 순번) */
    };
  }
  function nameToMidi(name) {
    var m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(name || '').trim());
    if (!m) return null;
    var l = LETTERS.indexOf(m[1].toUpperCase());
    var a = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return (Number(m[3]) + 1) * 12 + NAT[l] + a;
  }
  /* 임시표를 뺀 '자연음' 기준의 MIDI — ♮ 표시에 쓴다 */
  function naturalMidi(midi, keyName) {
    var info = midiInfo(midi, keyName);
    return info.midi - info.alt;
  }
  function freqOf(midi) { return 440 * Math.pow(2, ((Number(midi) || 60) - 69) / 12); }

  /* ─────────── 코드 기호 ─────────── */
  function parseChord(sym) {
    var s = String(sym == null ? '' : sym).trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    if (!s || s.length > 12) return null;
    var m = /^([A-Ga-g])([#b]?)(.*)$/.exec(s);
    if (!m) return null;
    var rest = m[3] || '', bass = null;
    var m2 = /^(.*)\/([A-Ga-g][#b]?)$/.exec(rest);
    if (m2) { rest = m2[1]; bass = m2[2].charAt(0).toUpperCase() + m2[2].slice(1); }
    if (/\//.test(rest)) return null;
    if (!/^[A-Za-z0-9#b()+\-°]*$/.test(rest)) return null;
    return { root: m[1].toUpperCase() + m[2], qual: rest, bass: bass };
  }
  function cleanChord(sym) {
    var p = parseChord(sym);
    if (!p) return '';
    return p.root + p.qual + (p.bass ? '/' + p.bass : '');
  }
  function transposeName(rootName, semis, keyName) {
    var pc = nameToPc(rootName) + (Number(semis) || 0);
    return pcName(pc, keyName);
  }
  function transposeChord(sym, semis, keyName) {
    var p = parseChord(sym);
    if (!p) return sym;
    var out = transposeName(p.root, semis, keyName) + p.qual;
    if (p.bass) out += '/' + transposeName(p.bass, semis, keyName);
    return out;
  }

  var INTERVALS = {
    '': [0, 4, 7], 'maj': [0, 4, 7], 'M': [0, 4, 7],
    'm': [0, 3, 7], 'min': [0, 3, 7], '-': [0, 3, 7],
    '5': [0, 7], '6': [0, 4, 7, 9], 'm6': [0, 3, 7, 9],
    '7': [0, 4, 7, 10], 'm7': [0, 3, 7, 10], 'maj7': [0, 4, 7, 11], 'M7': [0, 4, 7, 11],
    'add9': [0, 4, 7, 14], 'madd9': [0, 3, 7, 14], 'add2': [0, 2, 4, 7],
    '9': [0, 4, 7, 10, 14], 'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14],
    '11': [0, 4, 7, 10, 14, 17], '13': [0, 4, 7, 10, 14, 21],
    'sus4': [0, 5, 7], 'sus2': [0, 2, 7], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 14],
    'dim': [0, 3, 6], 'dim7': [0, 3, 6, 9], 'm7b5': [0, 3, 6, 10], 'aug': [0, 4, 8], '+': [0, 4, 8],
    'aug7': [0, 4, 8, 10], 'maj7#11': [0, 4, 7, 11, 18]
  };
  function chordIntervals(qual) {
    var q = String(qual || '').replace(/\s+/g, '');
    if (INTERVALS[q]) return INTERVALS[q];
    /* 흔한 변형을 규칙으로 풀어 본다 (예: Cadd9, Am7(9), G7sus4) */
    var minor = /^m(?!aj)/.test(q) || /^min/.test(q);
    var out = minor ? [0, 3, 7] : [0, 4, 7];
    if (/sus4/.test(q)) out = [0, 5, 7];
    else if (/sus2/.test(q)) out = [0, 2, 7];
    else if (/dim/.test(q)) out = [0, 3, 6];
    else if (/aug/.test(q) || q === '+') out = [0, 4, 8];
    if (/maj7/.test(q) || /M7/.test(q)) out.push(11);
    else if (/m7/.test(q) || /maj7/.test(q)) out.push(10);
    else if (/7/.test(q)) out.push(10);
    else if (/6/.test(q)) out.push(9);
    if (/9/.test(q)) out.push(14);
    if (/11/.test(q)) out.push(17);
    if (/13/.test(q)) out.push(21);
    return out;
  }

  /* 반주에 쓸 음들 — 코드 이름 → MIDI 배열(가운데 음역) */
  function chordVoicing(sym) {
    var p = parseChord(sym);
    if (!p) return null;
    var rootPc = nameToPc(p.root);
    var rootMidi = 48 + rootPc;                      /* C3 ~ B3 */
    var tones = chordIntervals(p.qual).map(function (iv) { return rootMidi + iv; });
    var bassMidi = null;
    if (p.bass) { bassMidi = 36 + nameToPc(p.bass); }
    return { tones: tones, bass: bassMidi != null ? bassMidi : (rootMidi - 12) };
  }

  /* 그 조의 7개 기본 코드 (I ii iii IV V vi V7) */
  function diatonicChords(keyName) {
    var k = keyInfo(keyName);
    var sig = sigAlt(keyName);
    var scale = [];
    for (var l = 0; l < 7; l++) scale.push(LETTERS[l] + accStr(sig[l]));
    /* 으뜸음 글자 기준으로 순서를 돌린다 */
    var tonicLetter = LETTERS.indexOf(keyName.charAt(0).toUpperCase());
    var deg = [];
    for (var d = 1; d <= 7; d++) deg.push(scale[(tonicLetter + d - 1) % 7]);
    return [deg[0], deg[1] + 'm', deg[2] + 'm', deg[3], deg[4], deg[5] + 'm', deg[4] + '7'];
  }
  function keyNameFromPc(pc) {
    pc = ((pc % 12) + 12) % 12;
    for (var i = 0; i < KEYS.length; i++) if (KEYS[i].pc === pc) return KEYS[i].name;
    return 'C';
  }
  function keyNameOf(keyName) { return keyInfo(keyName).name; }

  /* 조옮김: 반음 수(semis) 만큼 — 새 키 이름은 현재 키 으뜸음 + semis */
  function transposeKeyName(keyName, semis) {
    return keyNameFromPc(keyInfo(keyName).pc + (Number(semis) || 0));
  }
  /* 현재 키에서 목표 키로 가는 반음 수(최단) */
  function semisBetween(fromKey, toKey) {
    var d = keyInfo(toKey).pc - keyInfo(fromKey).pc;
    d = ((d % 12) + 12) % 12;
    if (d > 6) d -= 12;
    return d;
  }

  function beatCapacity(timeSig) {
    var ts = String(timeSig || '4/4');
    if (ts === '3/4') return 3;
    if (ts === '6/8') return 3;      /* 8분음표 6개 = 4분음표 3개 길이 */
    return 4;
  }
  function beatUnitLabel(timeSig) { return timeSig === '6/8' ? '♪(8분)' : '♩(4분)'; }

  LB.Theory = {
    LETTERS: LETTERS, NAT: NAT, KEYS: KEYS, INTERVALS: INTERVALS,
    keyInfo: keyInfo, sigAlt: sigAlt, spell: spell, pcName: pcName, nameToPc: nameToPc,
    midiInfo: midiInfo, nameToMidi: nameToMidi, naturalMidi: naturalMidi, freqOf: freqOf,
    parseChord: parseChord, cleanChord: cleanChord, transposeChord: transposeChord,
    chordIntervals: chordIntervals, chordVoicing: chordVoicing, diatonicChords: diatonicChords,
    keyNameFromPc: keyNameFromPc, keyNameOf: keyNameOf, transposeKeyName: transposeKeyName,
    semisBetween: semisBetween, beatCapacity: beatCapacity, beatUnitLabel: beatUnitLabel
  };
})(window);
