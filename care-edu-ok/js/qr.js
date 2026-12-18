/* ══════════════════════════════════════════════════════════════════
   교육원 출결OK — 작은 QR 코드 만들기 (외부 라이브러리 없이)
   · 바이트 모드(UTF-8) · 오류정정 M · 버전 1~6 (최대 106바이트)
   · 규격(ISO/IEC 18004)대로 만들고, 화면에는 canvas 로 그립니다.
   ══════════════════════════════════════════════════════════════════ */
window.EduQR = (function () {
  'use strict';

  /* 버전별 RS 블록 (오류정정 M): [블록 수, 전체 코드워드, 데이터 코드워드] */
  const RS = [
    null,
    [[1, 26, 16]],
    [[1, 44, 28]],
    [[1, 70, 44]],
    [[2, 50, 32]],
    [[2, 67, 43]],
    [[4, 43, 27]]
  ];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];
  const MAX_VER = 6;

  /* GF(256) — 0x11d */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function gmul(a, b) { return (a && b) ? EXP[LOG[a] + LOG[b]] : 0; }

  function rsGen(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= gmul(g[j], EXP[i]);
      }
      g = next;
    }
    return g; // 최고차항(=1)부터
  }
  function rsEncode(data, n) {
    const gen = rsGen(n);
    const res = new Array(n).fill(0);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.shift(); res.push(0);
      for (let j = 0; j < n; j++) res[j] ^= gmul(gen[j + 1], factor);
    }
    return res;
  }

  function bitLen(x) { let n = 0; while (x) { n++; x >>>= 1; } return n; }
  function bchTypeInfo(data) {
    let d = data << 10;
    while (bitLen(d) - bitLen(0x537) >= 0) d ^= 0x537 << (bitLen(d) - bitLen(0x537));
    return ((data << 10) | d) ^ 0x5412;
  }
  function maskFn(p) {
    switch (p) {
      case 0: return (i, j) => (i + j) % 2 === 0;
      case 1: return (i) => i % 2 === 0;
      case 2: return (i, j) => j % 3 === 0;
      case 3: return (i, j) => (i + j) % 3 === 0;
      case 4: return (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return (i, j) => (i * j) % 2 + (i * j) % 3 === 0;
      case 6: return (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0;
      default: return (i, j) => ((i * j) % 3 + (i + j) % 2) % 2 === 0;
    }
  }

  function capacity(v) { return RS[v].reduce((s, b) => s + b[0] * b[2], 0) * 8; }

  /* 데이터 코드워드 만들기 (바이트 모드) */
  function buildCodewords(text, v) {
    const bytes = new TextEncoder().encode(String(text == null ? '' : text));
    if (bytes.length > 255) throw new Error('QR 내용이 너무 깁니다');
    const limit = capacity(v);
    const bits = [];
    const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(4, 4);            // 바이트 모드
    put(bytes.length, 8); // 버전 1~9: 글자 수 8비트
    for (let i = 0; i < bytes.length; i++) put(bytes[i], 8);
    if (bits.length > limit) throw new Error('QR 용량 초과');
    for (let i = 0; i < 4 && bits.length < limit; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      out.push(b);
    }
    let pad = 0;
    while (out.length < limit / 8) { out.push(pad % 2 === 0 ? 0xEC : 0x11); pad++; }
    return out;
  }

  function interleave(data, v) {
    const blocks = RS[v];
    const dc = [], ec = [];
    let off = 0, maxDc = 0, maxEc = 0;
    blocks.forEach(b => {
      const [count, total, dcN] = b, ecN = total - dcN;
      for (let k = 0; k < count; k++) {
        const chunk = data.slice(off, off + dcN); off += dcN;
        dc.push(chunk); ec.push(rsEncode(chunk, ecN));
        if (dcN > maxDc) maxDc = dcN;
        if (ecN > maxEc) maxEc = ecN;
      }
    });
    const out = [];
    for (let i = 0; i < maxDc; i++) dc.forEach(d => { if (i < d.length) out.push(d[i]); });
    for (let i = 0; i < maxEc; i++) ec.forEach(e => { if (i < e.length) out.push(e[i]); });
    return out;
  }

  function lostPoint(m, n) {
    let p = 0;
    /* 1) 같은 색이 5칸 이상 이어지는 줄 */
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c <= n; c++) {
        if (c < n && m[r][c] === m[r][c - 1]) { run++; continue; }
        if (run >= 5) p += run - 2;
        run = 1;
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r <= n; r++) {
        if (r < n && m[r][c] === m[r - 1][c]) { run++; continue; }
        if (run >= 5) p += run - 2;
        run = 1;
      }
    }
    /* 2) 2×2 같은 색 블록 */
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
      const a = m[r][c];
      if (a === m[r][c + 1] && a === m[r + 1][c] && a === m[r + 1][c + 1]) p += 3;
    }
    /* 3) 1:1:3:1:1 찾기 패턴 모양 (양옆 4칸 밝음) */
    function hit(w, i) {
      return !w[i + 1] && w[i + 4] && !w[i + 5] && w[i + 6] && !w[i + 9] && (
        (w[i] && w[i + 2] && w[i + 3] && !w[i + 7] && !w[i + 8] && !w[i + 10]) ||
        (!w[i] && !w[i + 2] && !w[i + 3] && w[i + 7] && w[i + 8] && w[i + 10])
      );
    }
    for (let r = 0; r < n; r++) for (let c = 0; c <= n - 11; c++) if (hit(m[r], c)) p += 40;
    for (let c = 0; c < n; c++) {
      const col = []; for (let r = 0; r < n; r++) col.push(m[r][c]);
      for (let r = 0; r <= n - 11; r++) if (hit(col, r)) p += 40;
    }
    /* 4) 검은 칸 비율 */
    let dark = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) dark++;
    const percent = dark / (n * n);
    p += Math.floor(Math.abs(percent * 100 - 50) / 5) * 10;
    return p;
  }

  function buildMatrix(codewords, v, mask) {
    const n = v * 4 + 17;
    const m = [];
    for (let r = 0; r < n; r++) m.push(new Array(n).fill(null));

    function probe(row, col) {
      for (let r = -1; r < 8; r++) {
        if (row + r < 0 || row + r >= n) continue;
        for (let c = -1; c < 8; c++) {
          if (col + c < 0 || col + c >= n) continue;
          const on = ((r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
            (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          m[row + r][col + c] = on;
        }
      }
    }
    probe(0, 0); probe(n - 7, 0); probe(0, n - 7);

    const pos = ALIGN[v];
    for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
      const row = pos[i], col = pos[j];
      if (m[row][col] !== null) continue;
      for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
        m[row + r][col + c] = (r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0));
      }
    }

    for (let r = 8; r < n - 8; r++) if (m[r][6] === null) m[r][6] = (r % 2 === 0);
    for (let c = 8; c < n - 8; c++) if (m[6][c] === null) m[6][c] = (c % 2 === 0);

    /* 형식 정보 (오류정정 M = 00) */
    const bits = bchTypeInfo((0 << 3) | mask);
    for (let i = 0; i < 15; i++) {
      const on = ((bits >> i) & 1) === 1;
      if (i < 6) m[i][8] = on;
      else if (i < 8) m[i + 1][8] = on;
      else m[n - 15 + i][8] = on;
    }
    for (let i = 0; i < 15; i++) {
      const on = ((bits >> i) & 1) === 1;
      if (i < 8) m[8][n - i - 1] = on;
      else if (i < 9) m[8][15 - i - 1 + 1] = on;
      else m[8][15 - i - 1] = on;
    }
    m[n - 8][8] = true; /* 고정 검은 칸 */

    /* 데이터 채우기 (오른쪽 아래 → 위아래 지그재그) */
    const mf = maskFn(mask);
    let inc = -1, row = n - 1, bitIndex = 7, byteIndex = 0;
    for (let col0 = n - 1; col0 > 0; col0 -= 2) {
      const col = col0 <= 6 ? col0 - 1 : col0;
      const cols = [col, col - 1];
      for (;;) {
        for (let k = 0; k < 2; k++) {
          const c = cols[k];
          if (m[row][c] === null) {
            let dark = false;
            if (byteIndex < codewords.length) dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
            if (mf(row, c)) dark = !dark;
            m[row][c] = dark;
            bitIndex--;
            if (bitIndex < 0) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    /* 남은 null 은 false 로 */
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c] === null) m[r][c] = false;
    return m;
  }

  /** 글자 → { version, size, modules(bool 2차원) } */
  function encode(text) {
    const bytes = new TextEncoder().encode(String(text == null ? '' : text));
    let v = 0;
    for (let i = 1; i <= MAX_VER; i++) {
      if (4 + 8 + bytes.length * 8 <= capacity(i)) { v = i; break; }
    }
    if (!v) throw new Error('QR로 담기에는 내용이 너무 깁니다');
    const data = buildCodewords(text, v);
    const codewords = interleave(data, v);
    let best = null, bestP = 0;
    for (let mask = 0; mask < 8; mask++) {
      const m = buildMatrix(codewords, v, mask);
      const p = lostPoint(m, m.length);
      if (mask === 0 || p < bestP) { best = m; bestP = p; }
    }
    return { version: v, size: best.length, modules: best };
  }

  /** canvas 에 그리기 */
  function drawCanvas(canvas, text, opts) {
    const o = opts || {};
    const qr = encode(text);
    const quiet = o.quiet == null ? 4 : o.quiet;
    const total = qr.size + quiet * 2;
    const px = Math.max(2, Math.floor((o.size || 220) / total));
    const dim = px * total;
    canvas.width = dim; canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = o.bg || '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = o.fg || '#111111';
    for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) ctx.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
    }
    canvas.style.width = (o.css || 200) + 'px';
    canvas.style.height = (o.css || 200) + 'px';
    canvas.setAttribute('data-qr', '1');
    return qr;
  }

  return { encode, drawCanvas, _dbg: { buildCodewords: buildCodewords, interleave: interleave, rsEncode: rsEncode } };
})();
