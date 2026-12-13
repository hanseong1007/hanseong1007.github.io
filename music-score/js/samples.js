/* ===== 기본 샘플 악보 (캔버스로 그려 PNG 페이지 생성) ===== */
(function () {
  'use strict';
  var MS = window.MS;

  var W = 1240, H = 1754;      /* A4 비율 (약 150dpi) */

  var LETTER = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

  function stepOf(p) { /* 'G4' → diatonic step */
    var m = String(p).match(/^([A-G])(\d)$/);
    if (!m) return 32;
    return parseInt(m[2], 10) * 7 + LETTER[m[1]];
  }

  var SONGS = [
    {
      title: '놀라운 은혜',
      sub: 'Amazing Grace',
      composer: '전통 찬송가 · arr. 마이뮤직',
      category: '찬양·CCM',
      key: 'G', sig: '3/4', bpm: 72, beatsPerBar: 3,
      lyricLines: [
        ['놀라운 은혜, 놀라운 사랑', '나를 부르네 — 잃었던 나를 찾으사'],
        ['눈 먼 자였지만 이제 보게 되었네', '나 이제 놀라운 은혜 안에 살아']
      ],
      pages: [
        [
          { lyrics: true, chords: ['G', 'G7', 'C'], notes: [
            ['D4', 1, '놀'], ['G4', 2, '라'], ['B4', 1, '운'], ['G4', 1, '은'], ['B4', 2, '혜'], ['A4', 2, ''],
            ['G4', 2, '놀'], ['E4', 1, '라'], ['D4', 3, '운']
          ] },
          { lyrics: true, chords: ['G', 'C', 'G'], notes: [
            ['D4', 1, '사'], ['G4', 2, '랑'], ['B4', 1, '나'], ['A4', 2, '를'], ['G4', 1, '부'], ['E4', 2, '르'], ['D4', 3, '네']
          ] },
          { lyrics: true, chords: ['D', 'D7', 'G'], notes: [
            ['B4', 1, '잃'], ['D5', 2, '었'], ['B4', 1, '던'], ['G4', 1, '나'], ['B4', 1, '를'], ['A4', 1, '찾'], ['G4', 2, '으'], ['E4', 1, '사'], ['D4', 2, '']
          ] }
        ],
        [
          { lyrics: true, chords: ['G', 'Em', 'C'], notes: [
            ['G4', 1, '눈'], ['B4', 2, '먼'], ['D5', 1, '자'], ['B4', 1, '였'], ['A4', 2, '지'], ['G4', 2, '만'], ['E4', 1, '이'], ['D4', 2, '제']
          ] },
          { lyrics: true, chords: ['D', 'G', 'D7'], notes: [
            ['B4', 1, '보'], ['D5', 2, '게'], ['B4', 1, '되'], ['G4', 1, '었'], ['B4', 2, '네'], ['A4', 2, '나'], ['D5', 1, '이'], ['B4', 2, '제']
          ] },
          { lyrics: true, chords: ['G', 'C', 'G'], notes: [
            ['G4', 1, '놀'], ['B4', 1, '라'], ['D5', 1, '운'], ['B4', 2, '은'], ['A4', 1, '혜'], ['G4', 2, '놀'], ['E4', 1, '라'], ['D4', 3, '운']
          ] }
        ]
      ]
    },
    {
      title: '예수 사랑하심은',
      sub: 'Jesus Loves Me',
      composer: 'W. B. Bradbury',
      category: '찬양·CCM',
      key: 'C', sig: '4/4', bpm: 92, beatsPerBar: 4,
      lyricLines: [
        ['예수 사랑하심은 성경에 말씀같이 참되시네', '우리 약하게 하시고 참 좋으시다'],
        ['예수 사랑하심은 참 좋으시다', '나를 사랑하시니 우리도 사랑하세']
      ],
      pages: [
        [
          { lyrics: true, chords: ['C', 'F', 'C'], notes: [
            ['E4', 1, '예'], ['E4', 1, '수'], ['G4', 2, '사'], ['G4', 1, '랑'], ['A4', 1, '하'], ['G4', 2, '심'], ['F4', 1, '은'], ['E4', 1, ''],
            ['D4', 1, '성'], ['E4', 1, '경'], ['F4', 2, '에'], ['D4', 2, '말']
          ] },
          { lyrics: true, chords: ['G7', 'C', 'G7'], notes: [
            ['E4', 1, '씀'], ['G4', 1, '같'], ['A4', 1, '이'], ['G4', 1, '참'], ['F4', 2, '되'], ['E4', 1, '시'], ['D4', 1, '네'], ['G4', 2, ''], ['F4', 2, '']
          ] },
          { lyrics: true, chords: ['C', 'F', 'C'], notes: [
            ['E4', 1, '우'], ['E4', 1, '리'], ['G4', 2, '약'], ['G4', 1, '하'], ['A4', 1, '게'], ['G4', 2, '하'], ['F4', 1, '시'], ['E4', 1, '고'], ['D4', 1, ''], ['E4', 1, ''], ['F4', 2, ''], ['D4', 2, '']
          ] }
        ],
        [
          { lyrics: true, chords: ['C', 'G', 'C'], notes: [
            ['E4', 1, '예'], ['E4', 1, '수'], ['G4', 2, '사'], ['G4', 1, '랑'], ['A4', 1, '하'], ['G4', 2, '심'], ['F4', 1, '은'], ['E4', 1, ''],
            ['D4', 1, '참'], ['E4', 1, '좋'], ['F4', 1, '으'], ['D4', 1, '시'], ['C4', 2, '다']
          ] },
          { lyrics: true, chords: ['F', 'C', 'G7'], notes: [
            ['A4', 1, '나'], ['A4', 1, '를'], ['G4', 2, '사'], ['G4', 1, '랑'], ['F4', 1, '하'], ['E4', 2, '시'], ['D4', 1, '니'], ['D4', 1, ''], ['E4', 2, ''], ['C4', 2, '']
          ] },
          { lyrics: true, chords: ['C', 'F', 'C'], notes: [
            ['E4', 1, '우'], ['E4', 1, '리'], ['G4', 2, '도'], ['G4', 1, '사'], ['A4', 1, '랑'], ['G4', 2, '하'], ['F4', 1, '세'], ['E4', 1, ''], ['D4', 2, ''], ['C4', 2, '']
          ] }
        ]
      ]
    },
    {
      title: '환희의 송가',
      sub: 'Ode to Joy — 교향곡 9번 4악장',
      composer: 'L. van Beethoven',
      category: '클래식',
      key: 'D', sig: '4/4', bpm: 112, beatsPerBar: 4,
      notes1: '♩=112 로 시작해 4마디씩 끊어 연습한 뒤 이어서 연주해 보세요.',
      notes2: '붙임줄과 8분음표가 많은 부분은 오른손만 따로 천천히 익히면 좋아요.',
      pages: [
        [
          { lyrics: false, chords: ['D', 'A', 'D'], notes: [
            ['F#4', 1, ''], ['F#4', 1, ''], ['G4', 1, ''], ['A4', 1, ''], ['A4', 1, ''], ['G4', 1, ''], ['F#4', 1, ''], ['E4', 1, ''],
            ['D4', 1, ''], ['D4', 1, ''], ['E4', 1, ''], ['F#4', 1, ''], ['F#4', 1.5, ''], ['E4', 0.5, ''], ['E4', 2, '']
          ] },
          { lyrics: false, chords: ['A', 'D', 'A'], notes: [
            ['F#4', 1, ''], ['F#4', 1, ''], ['G4', 1, ''], ['A4', 1, ''], ['A4', 1, ''], ['G4', 1, ''], ['F#4', 1, ''], ['E4', 1, ''],
            ['D4', 1, ''], ['D4', 1, ''], ['E4', 1, ''], ['F#4', 1, ''], ['E4', 1.5, ''], ['D4', 0.5, ''], ['D4', 2, '']
          ] },
          { lyrics: false, chords: ['D', 'G', 'D'], notes: [
            ['E4', 1, ''], ['E4', 1, ''], ['F#4', 1, ''], ['D4', 1, ''], ['E4', 1, ''], ['F#4', 0.5, ''], ['G4', 0.5, ''], ['F#4', 1, ''], ['D4', 1, ''],
            ['E4', 1, ''], ['F#4', 0.5, ''], ['G4', 0.5, ''], ['F#4', 1, ''], ['E4', 1, ''], ['D4', 1, ''], ['E4', 1, '']
          ] }
        ],
        [
          { lyrics: false, chords: ['A', 'D', 'A7'], notes: [
            ['F#4', 1, ''], ['F#4', 1, ''], ['G4', 1, ''], ['A4', 1, ''], ['A4', 1, ''], ['G4', 1, ''], ['F#4', 1, ''], ['E4', 1, ''],
            ['D4', 1, ''], ['D4', 1, ''], ['E4', 1, ''], ['F#4', 1, ''], ['E4', 1.5, ''], ['D4', 0.5, ''], ['D4', 2, '']
          ] },
          { lyrics: false, chords: ['D', 'G', 'A7'], notes: [
            ['A4', 1, ''], ['B4', 1, ''], ['A4', 1, ''], ['G4', 1, ''], ['F#4', 1, ''], ['G4', 1, ''], ['A4', 1, ''], ['F#4', 1, ''],
            ['G4', 1, ''], ['A4', 1, ''], ['B4', 1, ''], ['A4', 1, ''], ['G4', 2, ''], ['F#4', 2, '']
          ] },
          { lyrics: false, chords: ['D', 'A7', 'D'], notes: [
            ['D4', 1, ''], ['F#4', 1, ''], ['A4', 1, ''], ['D5', 1, ''], ['C#5', 1, ''], ['B4', 1, ''], ['A4', 1, ''], ['G4', 1, ''],
            ['F#4', 1, ''], ['E4', 1, ''], ['D4', 2, ''], ['D4', 2, '']
          ] }
        ]
      ]
    },
    {
      title: 'C 장조 아르페지오 연습',
      sub: '반주 기본형 — 4/4 아르페지오',
      composer: '연습용 패턴',
      category: '연습곡',
      key: 'C', sig: '4/4', bpm: 80, beatsPerBar: 4,
      notes1: '60 BPM 부터 시작해 80 → 100 BPM 으로 천천히 올려 보세요.',
      notes2: '왼손 근음 → 오른손 아르페지오 순서로 익히고, 코드 전환은 미리 준비하세요.',
      pages: [
        [
          { lyrics: false, chords: ['C', 'Am'], notes: [
            ['C4', 1, ''], ['E4', 1, ''], ['G4', 1, ''], ['E4', 1, ''], ['A4', 1, ''], ['C5', 1, ''], ['E5', 1, ''], ['C5', 1, '']
          ] },
          { lyrics: false, chords: ['F', 'G'], notes: [
            ['F4', 1, ''], ['A4', 1, ''], ['C5', 1, ''], ['A4', 1, ''], ['G4', 1, ''], ['B4', 1, ''], ['D5', 1, ''], ['B4', 1, '']
          ] },
          { lyrics: false, chords: ['C', 'G7'], notes: [
            ['C4', 1, ''], ['G4', 1, ''], ['E4', 1, ''], ['G4', 1, ''], ['C4', 1, ''], ['G4', 1, ''], ['E4', 1, ''], ['G4', 1, '']
          ] }
        ],
        [
          { lyrics: false, chords: ['C', 'Am'], notes: [
            ['G3', 1, ''], ['C4', 1, ''], ['E4', 1, ''], ['C4', 1, ''], ['A4', 1, ''], ['E4', 1, ''], ['C5', 1, ''], ['E4', 1, '']
          ] },
          { lyrics: false, chords: ['Dm', 'G7'], notes: [
            ['D4', 1, ''], ['F4', 1, ''], ['A4', 1, ''], ['F4', 1, ''], ['G4', 1, ''], ['B4', 1, ''], ['D5', 1, ''], ['F5', 1, '']
          ] },
          { lyrics: false, chords: ['C', 'C'], notes: [
            ['C4', 1, ''], ['E4', 1, ''], ['G4', 1, ''], ['C5', 2, ''], ['G4', 1, ''], ['C5', 2, '']
          ] }
        ]
      ]
    }
  ];

  var SERIF = '"Noto Serif KR","Noto Serif CJK KR","Nanum Myeongjo",serif';
  var SANS = '"Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif';

  var CLEF_PATH = 'M 2002,7851 C 1941,7868 1886,7906 1835,7964 C 1784,8023 1759,8088 1759,8158 C 1759,8202 1774,8252 1803,8305 C 1832,8359 1876,8398 1933,8423 C 1952,8427 1961,8437 1961,8451 C 1961,8456 1954,8461 1937,8465 C 1846,8442 1771,8393 1713,8320 C 1655,8246 1625,8162 1623,8066 C 1626,7963 1657,7867 1716,7779 C 1776,7690 1853,7627 1947,7590 L 1878,7235 C 1724,7363 1599,7496 1502,7636 C 1405,7775 1355,7926 1351,8089 C 1353,8162 1368,8233 1396,8301 C 1424,8370 1466,8432 1522,8489 C 1635,8602 1782,8661 1961,8667 C 2022,8663 2087,8652 2157,8634 L 2002,7851 z M 2074,7841 L 2230,8610 C 2384,8548 2461,8413 2461,8207 C 2452,8138 2432,8076 2398,8021 C 2365,7965 2321,7921 2265,7889 C 2209,7857 2146,7841 2074,7841 z M 1869,6801 C 1902,6781 1940,6746 1981,6697 C 2022,6649 2062,6592 2100,6528 C 2139,6463 2170,6397 2193,6330 C 2216,6264 2227,6201 2227,6143 C 2227,6118 2225,6093 2220,6071 C 2216,6035 2205,6007 2186,5988 C 2167,5970 2143,5960 2113,5960 C 2053,5960 1999,5997 1951,6071 C 1914,6135 1883,6211 1861,6297 C 1838,6384 1825,6470 1823,6557 C 1828,6656 1844,6737 1869,6801 z M 1806,6859 C 1761,6697 1736,6532 1731,6364 C 1732,6256 1743,6155 1764,6061 C 1784,5967 1813,5886 1851,5816 C 1888,5746 1931,5693 1979,5657 C 2022,5625 2053,5608 2070,5608 C 2083,5608 2094,5613 2104,5622 C 2114,5631 2127,5646 2143,5666 C 2262,5835 2322,6039 2322,6277 C 2322,6390 2307,6500 2277,6610 C 2248,6719 2205,6823 2148,6920 C 2090,7018 2022,7103 1943,7176 L 2024,7570 C 2068,7565 2098,7561 2115,7561 C 2191,7561 2259,7577 2322,7609 C 2385,7641 2439,7684 2483,7739 C 2527,7793 2561,7855 2585,7925 C 2608,7995 2621,8068 2621,8144 C 2621,8262 2590,8370 2528,8467 C 2466,8564 2373,8635 2248,8681 C 2256,8730 2270,8801 2291,8892 C 2311,8984 2326,9057 2336,9111 C 2346,9165 2350,9217 2350,9268 C 2350,9347 2331,9417 2293,9479 C 2254,9541 2202,9589 2136,9623 C 2071,9657 1999,9674 1921,9674 C 1811,9674 1715,9643 1633,9582 C 1551,9520 1507,9437 1503,9331 C 1506,9284 1517,9240 1537,9198 C 1557,9156 1584,9122 1619,9096 C 1653,9069 1694,9055 1741,9052 C 1780,9052 1817,9063 1852,9084 C 1886,9106 1914,9135 1935,9172 C 1955,9209 1966,9250 1966,9294 C 1966,9353 1946,9403 1906,9444 C 1866,9485 1815,9506 1754,9506 L 1731,9506 C 1770,9566 1834,9597 1923,9597 C 1968,9597 2014,9587 2060,9569 C 2107,9550 2146,9525 2179,9493 C 2212,9461 2234,9427 2243,9391 C 2260,9350 2268,9293 2268,9222 C 2268,9174 2263,9126 2254,9078 C 2245,9031 2231,8968 2212,8890 C 2193,8813 2179,8753 2171,8712 C 2111,8727 2049,8735 1984,8735 C 1875,8735 1772,8713 1675,8668 C 1578,8623 1493,8561 1419,8481 C 1346,8401 1289,8311 1248,8209 C 1208,8108 1187,8002 1186,7892 C 1190,7790 1209,7692 1245,7600 C 1281,7507 1327,7419 1384,7337 C 1441,7255 1500,7180 1561,7113 C 1623,7047 1704,6962 1806,6859 z';

  function drawTrebleClef(ctx, x, staffTop, space) {
    /* 실제 음자리표 모양 (Path2D) — 오선에 맞춰 크기·위치를 잡는다 */
    try {
      var path = new Path2D(CLEF_PATH);
      var h = space * 6.9;
      var k = h / (9674 - 5608);
      var top = staffTop - space * 1.45;
      ctx.save();
      ctx.translate(x - 1186 * k, top - 5608 * k);
      ctx.scale(k, k);
      ctx.fillStyle = '#1b1e25';
      ctx.fill(path);
      ctx.restore();
    } catch (e) {
      ctx.save();
      ctx.strokeStyle = '#1b1e25';
      ctx.lineWidth = space * 0.18;
      ctx.beginPath();
      ctx.moveTo(x + space * 1.1, staffTop + space * 4.4);
      ctx.bezierCurveTo(x - space * 1.2, staffTop + space * 4.6, x - space * 0.6, staffTop + space * 2.4, x + space * 0.6, staffTop + space * 2.6);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawNote(ctx, x, y, dur, space, up) {
    var rx = space * 0.78, ry = space * 0.56;
    var open = dur >= 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.36);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    if (open) { ctx.lineWidth = Math.max(1.4, space * 0.15); ctx.strokeStyle = '#1b1e25'; ctx.stroke(); }
    else { ctx.fillStyle = '#1b1e25'; ctx.fill(); }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#1b1e25';
    ctx.lineWidth = Math.max(1.3, space * 0.13);
    ctx.lineCap = 'round';
    var sx = up ? x + rx * 0.9 : x - rx * 0.9;
    var len = space * 3.3;
    var ey = up ? y - len : y + len;
    ctx.beginPath();
    ctx.moveTo(sx, y);
    ctx.lineTo(sx, ey);
    ctx.stroke();
    if (dur <= 0.6) {
      ctx.beginPath();
      if (up) {
        ctx.moveTo(sx, ey);
        ctx.quadraticCurveTo(sx + space * 1.0, ey + space * 0.7, sx + space * 0.55, ey + space * 1.9);
      } else {
        ctx.moveTo(sx, ey);
        ctx.quadraticCurveTo(sx - space * 1.0, ey - space * 0.7, sx - space * 0.55, ey - space * 1.9);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSystem(ctx, sys, song, top, pageNo, mark) {
    var M = 74, right = W - M, space = 20, staffH = space * 4;
    var left = M + 128;
    var staffW = right - left;
    var total = 0;
    sys.notes.forEach(function (n) { total += n[1]; });
    total = Math.max(total, 1);

    /* 오선 */
    ctx.save();
    ctx.strokeStyle = '#2f343c';
    ctx.lineWidth = 1.35;
    for (var i = 0; i < 5; i++) {
      var y = top + i * space;
      ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(right, y); ctx.stroke();
    }

    /* 왼쪽 세로선 · 음자리표 · 박자표 */
    ctx.beginPath(); ctx.moveTo(M, top); ctx.lineTo(M, top + staffH); ctx.lineWidth = 1.5; ctx.stroke();
    drawTrebleClef(ctx, M + 14, top, space);

    ctx.fillStyle = '#20232a';
    ctx.font = '700 ' + Math.round(space * 1.9) + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var sig = song.sig.split('/');
    ctx.fillText(sig[0], M + 108, top + space * 1.05);
    ctx.fillText(sig[1], M + 108, top + space * 3.0);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    if (mark) {
      ctx.fillStyle = '#6b7280';
      ctx.font = '700 15px ' + SANS;
      ctx.fillText(mark, M - 2, top - space * 1.2);
    }

    /* 코드 — 마디 첫 박에 */
    var bpb = song.beatsPerBar || 4;
    var chords = sys.chords || [];
    ctx.textAlign = 'left';
    ctx.font = '700 ' + Math.round(space * 1.35) + 'px ' + SANS;
    chords.forEach(function (ch, ci) {
      var x = left + (ci * bpb / total) * staffW + 4;
      ctx.fillStyle = '#3b4150';
      ctx.fillText(ch, x, top - space * 1.15);
    });

    /* 마디선 */
    ctx.strokeStyle = '#2f343c';
    ctx.lineWidth = 1.3;
    for (var b = bpb; b < total - 0.01; b += bpb) {
      var bx = left + (b / total) * staffW;
      ctx.beginPath(); ctx.moveTo(bx, top); ctx.lineTo(bx, top + staffH); ctx.stroke();
    }
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(right, top); ctx.lineTo(right, top + staffH); ctx.stroke();

    /* 음표 */
    var t = 0;
    var bottomStep = 30;       /* E4 — 첫째 줄 */
    sys.notes.forEach(function (n) {
      var p = n[0], dur = n[1], lyric = n[2] || '';
      var st = stepOf(p);
      var x = left + 12 + (t / total) * (staffW - 26);
      var y = top + staffH - (st - bottomStep) * (space / 2);
      if (st < bottomStep) {
        for (var s1 = bottomStep - 2; s1 >= st; s1 -= 2) {
          var ly = top + staffH - (s1 - bottomStep) * (space / 2);
          ctx.beginPath(); ctx.moveTo(x - space * 1.05, ly); ctx.lineTo(x + space * 1.05, ly); ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
      if (st > bottomStep + 8) {
        for (var s2 = bottomStep + 10; s2 <= st; s2 += 2) {
          var ly2 = top + staffH - (s2 - bottomStep) * (space / 2);
          ctx.beginPath(); ctx.moveTo(x - space * 1.05, ly2); ctx.lineTo(x + space * 1.05, ly2); ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
      if (p.indexOf('#') > 0) {
        ctx.fillStyle = '#20232a';
        ctx.font = '400 ' + Math.round(space * 1.5) + 'px ' + SERIF;
        ctx.fillText('♯', x - space * 1.9, y + space * 0.55);
      }
      drawNote(ctx, x, y, dur, space, st <= 34);
      if (lyric) {
        ctx.fillStyle = '#20232a';
        ctx.font = '400 ' + Math.round(space * 1.1) + 'px ' + SANS;
        ctx.textAlign = 'center';
        ctx.fillText(lyric, x, top + staffH + space * 2.7);
        ctx.textAlign = 'left';
      }
      t += dur;
    });
    ctx.restore();
  }

  function drawPage(ctx, song, pageIndex) {
    ctx.fillStyle = '#fdfcf8';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#e8e2d2';
    ctx.fillRect(0, 0, W, 10);

    ctx.fillStyle = '#1b1e25';
    ctx.textAlign = 'center';
    ctx.font = '700 52px ' + SERIF;
    ctx.fillText(song.title, W / 2, 112);

    ctx.font = '400 23px ' + SANS;
    ctx.fillStyle = '#5c6270';
    ctx.fillText(song.sub, W / 2, 150);

    ctx.font = '400 17px ' + SANS;
    ctx.fillStyle = '#6b7280';
    ctx.fillText(song.composer + '   ·   ' + song.key + ' key   ·   ' + song.sig + '   ·   ♩= ' + song.bpm, W / 2, 188);

    ctx.strokeStyle = '#e2dccb';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(74, 208); ctx.lineTo(W - 74, 208); ctx.stroke();
    ctx.textAlign = 'left';

    var systems = (song.pages[pageIndex] || []).slice();
    systems.forEach(function (sys, i) {
      drawSystem(ctx, sys, song, 330 + i * 355, pageIndex + 1, '');
    });

    /* 가사 블록 */
    var lines = (song.lyricLines && song.lyricLines[pageIndex]) || null;
    if (lines) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#8d8577';
      ctx.font = '700 15px ' + SANS;
      ctx.fillText('가사', 150, 1276);
      ctx.strokeStyle = '#e2dccb';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(188, 1271); ctx.lineTo(W - 150, 1271); ctx.stroke();
      ctx.fillStyle = '#3f4650';
      ctx.font = '400 20px ' + SANS;
      lines.forEach(function (ln, i) {
        ctx.fillText(ln, 150, 1316 + i * 36);
      });
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#8d8577';
      ctx.font = '700 15px ' + SANS;
      ctx.fillText('연주 안내', 150, 1276);
      ctx.strokeStyle = '#e2dccb';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(224, 1271); ctx.lineTo(W - 150, 1271); ctx.stroke();
      ctx.fillStyle = '#3f4650';
      ctx.font = '400 19px ' + SANS;
      ctx.fillText(song.notes1 || '60 BPM 부터 시작해 80 → 100 BPM 으로 천천히 올려 보세요.', 150, 1316);
      ctx.fillStyle = '#6b7280';
      ctx.font = '400 17px ' + SANS;
      ctx.fillText(song.notes2 || '마디 첫 박을 세며, 왼손 근음 → 오른손 아르페지오 순서로 익혀 보세요.', 150, 1352);
    }

    ctx.fillStyle = '#8a8578';
    ctx.textAlign = 'center';
    ctx.font = '400 15px ' + SANS;
    ctx.fillText('— ' + (pageIndex + 1) + ' / ' + song.pages.length + ' —', W / 2, H - 46);
    ctx.font = '400 13px ' + SANS;
    ctx.fillStyle = '#aaa495';
    ctx.fillText('마이뮤직 스코어 샘플 악보', W / 2, H - 24);
    ctx.textAlign = 'left';
  }

  function makePageBlob(song, pageIndex) {
    return new Promise(function (resolve, reject) {
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var ctx = c.getContext('2d');
      try { drawPage(ctx, song, pageIndex); } catch (e) { reject(e); return; }
      if (c.toBlob) c.toBlob(function (b) { b ? resolve(b) : reject(new Error('샘플 그림을 만들 수 없어요')); }, 'image/png', 0.94);
      else resolve(MS.dataURLToBlob(c.toDataURL('image/png')));
    });
  }

  MS.samples = {
    list: SONGS,
    build: function () {
      var out = [];
      var chain = Promise.resolve();
      SONGS.forEach(function (song) {
        chain = chain.then(function () {
          var blobs = [];
          var seq = Promise.resolve();
          song.pages.forEach(function (_, i) {
            seq = seq.then(function () {
              return makePageBlob(song, i).then(function (b) { blobs.push(b); });
            });
          });
          return seq.then(function () {
            return MS.blobToDataURL(blobs[0]).then(function (thumb) {
              out.push({
                id: 'sample-' + Math.random().toString(36).slice(2, 8),
                title: song.title,
                composer: song.composer,
                category: song.category,
                favorite: false,
                sample: true,
                pages: blobs.map(function (b) { return { type: 'image', blob: b }; }),
                pageCount: blobs.length,
                thumb: thumb,
                bpm: song.bpm,
                beatsPerBar: song.beatsPerBar,
                key: song.key,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                practiceMs: 0
              });
            });
          });
        });
      });
      return chain.then(function () { return out; });
    }
  };
})();
