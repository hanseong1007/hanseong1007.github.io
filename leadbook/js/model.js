/* ============================================================
   리드북(LeadBook) — model.js
   · 곡(리드시트) 자료 구조 · 마디/음표/코드 편집 · 조옮김
   · 샘플 3곡 · JSON/MusicXML 내보내기 · 기기 간 합치기
   ============================================================ */
(function (global) {
  'use strict';
  var LB = global.LB, T = LB.Theory;

  var DUR = { whole: 4, half: 2, quarter: 1, eighth: 0.5, sixteenth: 0.25 };
  var DUR_LABEL = { 4: '온음표', 2: '2분음표', 1: '4분음표', 0.5: '8분음표', 0.25: '16분음표' };

  function durLabel(d) {
    if (DUR_LABEL[d]) return DUR_LABEL[d];
    var best = 1, diff = 99;
    Object.keys(DUR_LABEL).forEach(function (k) { var v = Math.abs(Number(k) - d); if (v < diff) { diff = v; best = Number(k); } });
    return DUR_LABEL[best];
  }
  function noteLen(n) { return (Number(n.d) || 1) * (n.dot ? 1.5 : 1); }
  function measureLen(m) { return (m.notes || []).reduce(function (s, n) { return s + noteLen(n); }, 0); }
  function capacity(song) { return T.beatCapacity(song.timeSig); }

  function normNote(n) {
    return {
      p: LB.clamp(Math.round(Number(n.p) || 60), 24, 108),
      d: [4, 2, 1, 0.5, 0.25].indexOf(Number(n.d)) >= 0 ? Number(n.d) : 1,
      dot: !!n.dot, rest: !!n.rest
    };
  }
  function normMeasure(m) {
    var notes = (Array.isArray(m && m.notes) ? m.notes : []).map(normNote);
    var chords = (Array.isArray(m && m.chords) ? m.chords : []).filter(function (c) { return c && c.sym; })
      .map(function (c) { return { beat: Math.max(0, Number(c.beat) || 0), sym: T.cleanChord(c.sym) || String(c.sym) }; })
      .sort(function (a, b) { return a.beat - b.beat; });
    return { chords: chords, notes: notes };
  }

  function normalizeSong(s) {
    s = s || {};
    var key = T.keyNameOf(s.key || 'C');
    return {
      id: s.id || LB.uid('s'),
      title: String(s.title || '제목 없는 악보').slice(0, 80),
      artist: String(s.artist || '').slice(0, 60),
      key: key,
      origKey: T.keyNameOf(s.origKey || key),
      timeSig: ['4/4', '3/4', '6/8'].indexOf(s.timeSig) >= 0 ? s.timeSig : '4/4',
      clef: s.clef === 'bass' ? 'bass' : 'treble',
      bpm: LB.clamp(Math.round(Number(s.bpm) || 84), 40, 220),
      perLine: (s.perLine === 2 || s.perLine === 3 || s.perLine === 4) ? s.perLine : 'auto',
      spacing: ['beat', 'even', 'packed'].indexOf(s.spacing) >= 0 ? s.spacing : 'beat',
      measures: (Array.isArray(s.measures) && s.measures.length ? s.measures : [{ chords: [], notes: [] }]).map(normMeasure),
      bg: s.bg && Array.isArray(s.bg.pages) && s.bg.pages.length ? {
        pages: s.bg.pages.slice(0, 6).map(String),
        ratio: Number(s.bg.ratio) || 1.414,
        name: String(s.bg.name || '가져온 PDF'),
        pagesCount: Number(s.bg.pagesCount) || s.bg.pages.length
      } : null,
      overlays: (Array.isArray(s.overlays) ? s.overlays : []).filter(function (o) { return o && (o.type === 'chord' || o.type === 'memo'); }).map(function (o) {
        return {
          id: o.id || LB.uid('o'), type: o.type, page: Math.max(0, Math.round(Number(o.page) || 0)),
          x: LB.clamp(Number(o.x) || 0, 0, 1), y: LB.clamp(Number(o.y) || 0, 0, 1),
          sym: o.type === 'chord' ? (T.cleanChord(o.sym) || String(o.sym || 'C')) : '',
          text: o.type === 'memo' ? String(o.text || '').slice(0, 300) : ''
        };
      }),
      isSample: !!s.isSample,
      created: Number(s.created) || Date.now(),
      updatedAt: Number(s.updatedAt) || Date.now()
    };
  }

  function newSong(title, opts) {
    opts = opts || {};
    var now = Date.now();
    return normalizeSong({
      id: LB.uid('s'), title: title || '새 악보', key: opts.key || 'C', timeSig: opts.timeSig || '4/4',
      clef: opts.clef || 'treble', bpm: opts.bpm || 84, created: now, updatedAt: now,
      measures: opts.measures || [{ chords: [], notes: [] }, { chords: [], notes: [] }, { chords: [], notes: [] }, { chords: [], notes: [] }]
    });
  }

  function touch(song) { song.updatedAt = Date.now(); return song; }

  /* ─────────── 편집 연산 ─────────── */
  function insertNoteAt(song, mi, note, at) {
    mi = LB.clamp(mi, 0, song.measures.length - 1);
    var cap = capacity(song), n = normNote(note), m = song.measures[mi];
    if (at == null || at > m.notes.length) at = m.notes.length;
    m.notes.splice(at, 0, n);
    touch(song);
    /* 한 마디 박자를 넘치면 끝의 음표를 뒤 마디로 넘긴다 */
    var cur = mi;
    while (cur < song.measures.length) {
      var mm = song.measures[cur];
      if (measureLen(mm) <= cap + 0.001) break;
      var carry = [];
      while (mm.notes.length > 1 && measureLen(mm) > cap + 0.001) carry.unshift(mm.notes.pop());
      if (!carry.length) break;
      if (!song.measures[cur + 1]) song.measures.push({ chords: [], notes: [] });
      song.measures[cur + 1].notes = carry.concat(song.measures[cur + 1].notes || []);
      cur++;
    }
    return { mi: mi, idx: LB.clamp(at, 0, Math.max(0, m.notes.length - 1)) };
  }
  function deleteNote(song, mi, idx) {
    var m = song.measures[mi]; if (!m || !m.notes[idx]) return false;
    m.notes.splice(idx, 1); touch(song); return true;
  }
  function setChord(song, mi, beat, sym) {
    sym = T.cleanChord(sym);
    if (!sym || !song.measures[mi]) return null;
    var m = song.measures[mi];
    beat = Math.round((Number(beat) || 0) * 100) / 100;
    for (var i = 0; i < m.chords.length; i++) {
      if (Math.abs(m.chords[i].beat - beat) < 0.001) { m.chords[i].sym = sym; touch(song); return i; }
    }
    m.chords.push({ beat: beat, sym: sym });
    m.chords.sort(function (a, b) { return a.beat - b.beat; });
    touch(song);
    for (var j = 0; j < m.chords.length; j++) if (m.chords[j].sym === sym && Math.abs(m.chords[j].beat - beat) < 0.001) return j;
    return null;
  }
  function deleteChord(song, mi, ci) {
    var m = song.measures[mi]; if (!m || !m.chords[ci]) return false;
    m.chords.splice(ci, 1); touch(song); return true;
  }
  function addMeasure(song) {
    song.measures.push({ chords: [], notes: [] }); touch(song);
    return song.measures.length - 1;
  }
  function removeLastEmptyMeasure(song) {
    if (song.measures.length <= 1) return false;
    var m = song.measures[song.measures.length - 1];
    if (m.notes.length || m.chords.length) return false;
    song.measures.pop(); touch(song); return true;
  }
  function setTimeSig(song, ts) {
    if (['4/4', '3/4', '6/8'].indexOf(ts) < 0) return;
    song.timeSig = ts; touch(song);
  }
  function setPerLine(song, v) {
    song.perLine = (v === 2 || v === 3 || v === 4) ? v : 'auto'; touch(song);
  }
  function setSpacing(song, v) {
    song.spacing = ['beat', 'even', 'packed'].indexOf(v) >= 0 ? v : 'beat'; touch(song);
  }
  /* 조옮김 — 음표 높이와 코드 기호를 함께 옮긴다 */
  function transposeSong(song, semis) {
    semis = Math.round(Number(semis) || 0);
    if (!semis) return song;
    var newKey = T.transposeKeyName(song.key, semis);
    song.measures.forEach(function (m) {
      (m.notes || []).forEach(function (n) {
        if (!n.rest) n.p = LB.clamp(n.p + semis, 12, 120);
      });
      (m.chords || []).forEach(function (c) { c.sym = T.transposeChord(c.sym, semis, newKey); });
    });
    (song.overlays || []).forEach(function (o) { if (o.type === 'chord') o.sym = T.transposeChord(o.sym, semis, newKey); });
    song.key = newKey;
    touch(song);
    return song;
  }
  /* 목표 키로 바로 조옮김 */
  function transposeToKey(song, toKey) {
    var d = T.semisBetween(song.key, toKey);
    if (!d) return 0;
    transposeSong(song, d);
    return d;
  }

  /* ─────────── 합치기(기기 간) ─────────── */
  function mergeSongs(local, remote) {
    var byId = {}, out = [];
    (local || []).concat(remote || []).forEach(function (s) {
      if (!s || !s.id) return;
      if (!byId[s.id]) { byId[s.id] = s; out.push(s); return; }
      var cur = byId[s.id];
      if ((Number(s.updatedAt) || 0) > (Number(cur.updatedAt) || 0)) {
        byId[s.id] = s;
        out[out.indexOf(cur)] = s;
      }
    });
    return out;
  }
  function mergePayloads(a, b) {
    /* a·b: {songs, tomb} → 합친 {songs, tomb} */
    var tomb = Object.assign({}, (a && a.tomb) || {}, (b && b.tomb) || {});
    var merged = mergeSongs((a && a.songs) || [], (b && b.songs) || []);
    merged = merged.filter(function (s) {
      var dead = tomb[s.id];
      return !(dead && Number(dead) >= Number(s.updatedAt || 0));
    });
    merged.sort(function (x, y) { return (Number(y.updatedAt) || 0) - (Number(x.updatedAt) || 0); });
    return { songs: merged.map(normalizeSong), tomb: tomb };
  }

  /* ─────────── 샘플 3곡 (참고용 코드 진행·가락) ─────────── */
  function mk(song) {
    /* 샘플은 늘 같은 시각으로 — 새 기기에서 방금 만든 샘플이 다른 기기에서 고친 샘플을 덮어쓰지 않게 */
    var stamp = 1764547200000; /* 2026-12-01 09:00 KST */
    return normalizeSong(Object.assign({ created: stamp, updatedAt: stamp, isSample: true }, song));
  }
  function samples() {
    return [
      mk({
        id: 'sample-eunhye', title: '은혜 아니면 (스타일 샘플)', artist: '리드북 샘플', key: 'C', timeSig: '4/4', clef: 'treble', bpm: 72,
        measures: [
          { chords: [{ beat: 0, sym: 'C' }], notes: [{ p: 64, d: 1 }, { p: 67, d: 1 }, { p: 72, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G/B' }], notes: [{ p: 71, d: 1 }, { p: 69, d: 1 }, { p: 67, d: 2 }] },
          { chords: [{ beat: 0, sym: 'Am' }], notes: [{ p: 69, d: 1 }, { p: 72, d: 1 }, { p: 76, d: 2 }] },
          { chords: [{ beat: 0, sym: 'F' }], notes: [{ p: 74, d: 1 }, { p: 72, d: 1 }, { p: 69, d: 2 }] },
          { chords: [{ beat: 0, sym: 'C' }], notes: [{ p: 67, d: 1 }, { p: 64, d: 1 }, { p: 67, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 69, d: 1 }, { p: 71, d: 1 }, { p: 74, d: 2 }] },
          { chords: [{ beat: 0, sym: 'F' }, { beat: 2, sym: 'G' }], notes: [{ p: 72, d: 1 }, { p: 69, d: 1 }, { p: 71, d: 2 }] },
          { chords: [{ beat: 0, sym: 'C' }], notes: [{ p: 72, d: 4 }] }
        ]
      }),
      mk({
        id: 'sample-juman', title: '주만 바라볼찌라 (스타일 샘플)', artist: '리드북 샘플', key: 'G', timeSig: '4/4', clef: 'treble', bpm: 78,
        measures: [
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 67, d: 1 }, { p: 71, d: 1 }, { p: 74, d: 2 }] },
          { chords: [{ beat: 0, sym: 'D/F#' }], notes: [{ p: 74, d: 1 }, { p: 72, d: 1 }, { p: 69, d: 2 }] },
          { chords: [{ beat: 0, sym: 'Em' }], notes: [{ p: 71, d: 1 }, { p: 67, d: 1 }, { p: 64, d: 2 }] },
          { chords: [{ beat: 0, sym: 'C' }], notes: [{ p: 67, d: 1 }, { p: 69, d: 1 }, { p: 71, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 74, d: 1 }, { p: 71, d: 1 }, { p: 67, d: 2 }] },
          { chords: [{ beat: 0, sym: 'D' }], notes: [{ p: 69, d: 1 }, { p: 66, d: 1 }, { p: 69, d: 2 }] },
          { chords: [{ beat: 0, sym: 'C' }], notes: [{ p: 64, d: 1 }, { p: 67, d: 1 }, { p: 72, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 71, d: 1 }, { p: 69, d: 1 }, { p: 67, d: 2 }] }
        ]
      }),
      mk({
        id: 'sample-naro', title: '나로부터 시작되리 (스타일 샘플)', artist: '리드북 샘플', key: 'D', timeSig: '4/4', clef: 'treble', bpm: 126,
        measures: [
          { chords: [{ beat: 0, sym: 'D' }], notes: [{ p: 74, d: 0.5 }, { p: 74, d: 0.5 }, { p: 76, d: 0.5 }, { p: 74, d: 0.5 }, { p: 78, d: 1 }, { p: 76, d: 1 }] },
          { chords: [{ beat: 0, sym: 'A/C#' }], notes: [{ p: 76, d: 0.5 }, { p: 76, d: 0.5 }, { p: 74, d: 0.5 }, { p: 76, d: 0.5 }, { p: 73, d: 2 }] },
          { chords: [{ beat: 0, sym: 'Bm' }], notes: [{ p: 74, d: 0.5 }, { p: 74, d: 0.5 }, { p: 76, d: 0.5 }, { p: 74, d: 0.5 }, { p: 71, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 71, d: 0.5 }, { p: 74, d: 0.5 }, { p: 76, d: 0.5 }, { p: 79, d: 0.5 }, { p: 78, d: 2 }] },
          { chords: [{ beat: 0, sym: 'D' }], notes: [{ p: 81, d: 1 }, { p: 78, d: 1 }, { p: 74, d: 1 }, { p: 76, d: 1 }] },
          { chords: [{ beat: 0, sym: 'A' }], notes: [{ p: 76, d: 1 }, { p: 73, d: 1 }, { p: 69, d: 2 }] },
          { chords: [{ beat: 0, sym: 'G' }], notes: [{ p: 67, d: 1 }, { p: 71, d: 1 }, { p: 74, d: 1 }, { p: 79, d: 1 }] },
          { chords: [{ beat: 0, sym: 'A' }], notes: [{ p: 78, d: 1 }, { p: 76, d: 1 }, { p: 73, d: 2 }] }
        ]
      })
    ];
  }

  /* ─────────── 내보내기: JSON / MusicXML ─────────── */
  function exportJSON(songs) {
    return JSON.stringify({ app: 'leadbook', v: 1, exportedAt: new Date().toISOString(), songs: songs.map(normalizeSong) }, null, 2);
  }
  function importJSON(text) {
    var j = JSON.parse(text);
    var arr = Array.isArray(j) ? j : (j && Array.isArray(j.songs) ? j.songs : (j && j.title ? [j] : []));
    return arr.map(function (s) {
      var o = normalizeSong(s);
      o.id = s.id || LB.uid('s');
      o.isSample = false;
      return o;
    });
  }

  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    });
  }
  var TYPE = { 4: 'whole', 2: 'half', 1: 'quarter', 0.5: 'eighth', 0.25: '16th' };
  var KIND = { '': 'major', 'maj': 'major', 'm': 'minor', 'min': 'minor', '7': 'dominant', 'm7': 'minor-seventh', 'maj7': 'major-seventh', 'M7': 'major-seventh', '6': 'major-sixth', 'm6': 'minor-sixth', 'dim': 'diminished', 'dim7': 'diminished-seventh', 'aug': 'augmented', 'sus4': 'suspended-fourth', 'sus2': 'suspended-second', 'add9': 'major', '9': 'dominant-ninth', 'maj9': 'major-ninth', 'm9': 'minor-ninth' };
  function musicxml(song) {
    var cap = capacity(song), ts = song.timeSig === '6/8' ? { b: 6, t: 8 } : (song.timeSig === '3/4' ? { b: 3, t: 4 } : { b: 4, t: 4 });
    var div = 4; /* 16분음표 = 1 */
    var L = [];
    L.push('<?xml version="1.0" encoding="UTF-8"?>');
    L.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
    L.push('<score-partwise version="3.1">');
    L.push('  <work><work-title>' + xmlEsc(song.title) + '</work-title></work>');
    L.push('  <identification><encoding><software>LeadBook</software></encoding></identification>');
    L.push('  <part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>');
    L.push('  <part id="P1">');
    song.measures.forEach(function (m, mi) {
      L.push('    <measure number="' + (mi + 1) + '">');
      if (mi === 0) {
        L.push('      <attributes><divisions>' + div + '</divisions>');
        L.push('        <key><fifths>' + T.keyInfo(song.key).fifths + '</fifths></key>');
        L.push('        <time><beats>' + ts.b + '</beats><beat-type>' + ts.t + '</beat-type></time>');
        L.push('        <clef><sign>' + (song.clef === 'bass' ? 'F' : 'G') + '</sign><line>' + (song.clef === 'bass' ? 4 : 2) + '</line></clef>');
        L.push('      </attributes>');
        L.push('      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + song.bpm + '</per-minute></metronome></direction-type><sound tempo="' + song.bpm + '"/></direction>');
      }
      (m.chords || []).forEach(function (c) {
        var p = T.parseChord(c.sym); if (!p) return;
        var r = /^([A-G])([#b]?)$/.exec(p.root) || ['C', 'C', ''];
        L.push('      <harmony><root><root-step>' + r[1] + '</root-step>' + (r[2] ? '<root-alter>' + (r[2] === '#' ? 1 : -1) + '</root-alter>' : '') + '</root><kind text="' + xmlEsc(p.qual || '') + '">' + (KIND[p.qual] || 'other') + '</kind></harmony>');
      });
      var used = 0;
      (m.notes || []).forEach(function (n) {
        var len = noteLen(n); used += len;
        if (n.rest) {
          L.push('      <note><rest/><duration>' + Math.round(len * div) + '</duration><voice>1</voice><type>' + (TYPE[n.d] || 'quarter') + '</type>' + (n.dot ? '<dot/>' : '') + '</note>');
        } else {
          var info = T.midiInfo(n.p, song.key);
          L.push('      <note><pitch><step>' + T.LETTERS[info.letter] + '</step>' + (info.alt ? '<alter>' + info.alt + '</alter>' : '') + '<octave>' + info.octave + '</octave></pitch><duration>' + Math.round(len * div) + '</duration><voice>1</voice><type>' + (TYPE[n.d] || 'quarter') + '</type>' + (n.dot ? '<dot/>' : '') + '</note>');
        }
      });
      if (used + 0.001 < cap) {
        var rem = cap - used;
        L.push('      <note><rest measure="yes"/><duration>' + Math.round(rem * div) + '</duration><voice>1</voice></note>');
      }
      L.push('    </measure>');
    });
    L.push('  </part>');
    L.push('</score-partwise>');
    return L.join('\n');
  }

  LB.Model = {
    DUR: DUR, durLabel: durLabel, noteLen: noteLen, measureLen: measureLen, capacity: capacity,
    normalizeSong: normalizeSong, newSong: newSong, touch: touch,
    insertNoteAt: insertNoteAt, deleteNote: deleteNote, setChord: setChord, deleteChord: deleteChord,
    addMeasure: addMeasure, removeLastEmptyMeasure: removeLastEmptyMeasure, setTimeSig: setTimeSig,
    setPerLine: setPerLine, setSpacing: setSpacing, transposeSong: transposeSong, transposeToKey: transposeToKey,
    mergeSongs: mergeSongs, mergePayloads: mergePayloads, samples: samples,
    exportJSON: exportJSON, importJSON: importJSON, musicxml: musicxml
  };
})(window);
