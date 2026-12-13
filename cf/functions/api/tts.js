/* ============================================================
   무료 한국어 AI 성우 TTS — Cloudflare Pages Function
   POST /api/tts   { text, voice, rate, pitch, volume }
   GET  /api/tts?text=...&voice=...&rate=%2B0%25&pitch=%2B0Hz
   GET  /api/tts?probe=1     → 실제 생성이 되는지 확인(작은 문장)
   GET  /api/tts?voices=1    → 쓸 수 있는 한국어 성우 목록

   · Microsoft Edge 신경망 음성(읽기용 TTS 엔드포인트)을 WebSocket 으로 부른다.
     키·로그인·크레딧 없이 쓰는 공용 엔드포인트이며, Sec-MS-GEC v2 토큰을
     클라이언트에서 계산해 붙인다(edge-tts 7.4.2 와 같은 값).
   · Edge 가 막히면(403·차단·시간초과) 구글 번역 TTS 로 자동 대체해서
     그래도 한국어 음성을 돌려준다. 어느 엔진으로 만들었는지는
     X-TTS-Engine 헤더(edge|google)로 알린다.
   · 개인정보를 저장하지 않는다. 대본은 이 요청 안에서만 쓰인다.
   ============================================================ */

const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '2-143.0.3650.75';
const EDGE_URL = 'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';

const VOICES = [
  { id: 'ko-KR-SunHiNeural', name: '선희', gender: '여성', desc: '밝고 또렷한 기본 여성 성우 · 안내방송에 좋아요' },
  { id: 'ko-KR-InJoonNeural', name: '인준', gender: '남성', desc: '차분한 남성 성우 · 해설·다큐멘터리 톤' },
  { id: 'ko-KR-HyunsuMultilingualNeural', name: '현수', gender: '남성', desc: '부드러운 다국어 남성 성우 · 광고·내레이션' }
];
const VOICE_IDS = VOICES.map((v) => v.id);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-expose-headers': 'x-tts-engine, x-tts-chars',
  'access-control-max-age': '86400'
};

/* ---------- Sec-MS-GEC v2 토큰 (edge-tts drm.py 와 같은 값) ---------- */
const WIN_EPOCH = 11644473600;
const M = 0xFFFFFFFF;
const INITIAL = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
const STATE0 = [0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2];
const SCHEDULE = [0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
  0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564];
const ROUND = [0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2];
const ADJ = 0xC9DC06A7;
const SIG0_ADJ = 0x059C0B80;
const SIG1_ADJ = 0x000B92C0;
const BLOCK = [...ROUND.slice(0, 14), ADJ, ...ROUND.slice(15)];
const COEFF = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167]
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJ0 = 0xF2F90B1A;
const CS64_ADJ1 = 0x0B1A0000;

const u32 = (x) => x >>> 0;
const xor = (a, b) => (a ^ b) >>> 0;
const add = (...xs) => { let s = 0; for (const x of xs) s = (s + x) >>> 0; return s; };
const mul = (a, b) => Math.imul(a, b) >>> 0;
const rol16 = (v) => (((v << 16) | (v >>> 16)) & M) >>> 0;
const rotr = (x, n) => (((x >>> n) | (x << (32 - n))) & M) >>> 0;
const sig0 = (x) => xor(xor(rotr(x, 7), rotr(x, 18)), x >>> 3);
const sig1 = (x) => xor(xor(rotr(x, 17), rotr(x, 19)), x >>> 10);
const big0 = (x) => xor(xor(rotr(x, 2), rotr(x, 13)), rotr(x, 22));
const big1 = (x) => xor(xor(rotr(x, 6), rotr(x, 11)), rotr(x, 25));

function expand(w, from) {
  for (let i = from; i < 64; i++) w[i] = add(sig1(w[i - 2]), w[i - 7], sig0(w[i - 15]), w[i - 16]);
}

function rounds(state, w, first) {
  let [a, b, c, d, e, f, g, h] = state;
  const K = first === 14 ? BLOCK : ROUND;
  for (let i = first; i < 64; i++) {
    const t1 = add(h, big1(e), (g ^ (e & (f ^ g))) >>> 0, K[i], w[i]);
    const t2 = add(big0(a), ((a & b) | (c & (a | b))) >>> 0);
    h = g; g = f; f = e; e = add(d, t1); d = c; c = b; b = a; a = add(t1, t2);
  }
  return [a, b, c, d, e, f, g, h];
}

function shaInitWords(prefix) {
  const w = new Uint32Array(64);
  w[14] = ((prefix[0] << 16) | (prefix[1] << 8) | prefix[2]) >>> 0;
  w[15] = ((prefix[3] << 24) | (prefix[4] << 16) | (prefix[5] << 8) | prefix[6]) >>> 0;
  for (let i = 16; i <= 29; i++) {
    let v = SCHEDULE[i - 16];
    if (i - 2 >= 14) v = add(v, i === 16 ? xor(sig1(w[i - 2]), SIG1_ADJ) : sig1(w[i - 2]));
    if (i - 7 >= 14) v = add(v, w[i - 7]);
    if (i - 15 >= 14) v = add(v, i === 29 ? xor(sig0(w[i - 15]), SIG0_ADJ) : sig0(w[i - 15]));
    w[i] = v;
  }
  w[30] = add(sig1(w[28]), w[23], sig0(w[15]), w[14], ADJ, u32(-ROUND[14]));
  expand(w, 31);
  return w;
}

function shaDigest(data) {
  const len = 57 + data.length;
  const padLen = ((55 - len) % 64 + 64) % 64;
  const tail = data.slice(7);
  const total = tail.length + 1 + padLen + 8;
  const buf = new Uint8Array(total);
  buf.set(tail, 0);
  buf[tail.length] = 0x80;
  const dv = new DataView(buf.buffer);
  const bits = len * 8;
  dv.setUint32(total - 8, Math.floor(bits / 4294967296));
  dv.setUint32(total - 4, bits >>> 0);
  let state = rounds(STATE0, shaInitWords(data.slice(0, 7)), 14).map((x, i) => add(x, INITIAL[i]));
  for (let off = 0; off < total; off += 64) {
    const w = new Uint32Array(64);
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    expand(w, 16);
    const work = rounds(state, w, 0);
    state = work.map((x, i) => add(x, state[i]));
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  state.forEach((x, i) => odv.setUint32(i * 4, x >>> 0));
  return out;
}

function wordsLe4Even(bytes) {
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  const dv = new DataView(padded.buffer);
  const words = [];
  for (let i = 0; i < padded.length; i += 4) words.push(dv.getUint32(i, true));
  if (words.length % 2) words.push(0);
  return words;
}

function cs64(data, digest) {
  const dv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = (dv.getUint32(0, true) | 1) >>> 0;
  const keyB = (dv.getUint32(4, true) | 1) >>> 0;
  const factors = [mul(keyA, CS64_FACTOR), mul(keyB, CS64_FACTOR)];
  const terms = COEFF.map((c, i) => mul(c[0], factors[i % 2]));
  const offsets = COEFF.map((c) => u32(c[1]));
  const bytes = new Uint8Array(data.length + 1);
  bytes.set(data, 1);
  wordsLe4Even(bytes).forEach((word, i) => {
    const even = i % 2 === 0;
    let term = mul(word, even ? keyA : keyB);
    let off = mul(rol16(word), even ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) { term = add(term, mul(CS64_ADJ0, factors[0])); off = add(off, CS64_ADJ1); }
    terms.push(term);
    offsets.push(off);
  });
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1] === undefined ? 0 : terms[i + 1];
    let t = rol16(add(offsets[i], x));
    let q = mul(t, 0x76F50F34);
    swapAcc = add(swapAcc, add(mul(rol16(q), 0xC3EFEA97), q));
    t = rol16(add(offsets[i + 1] === undefined ? 0 : offsets[i + 1], y));
    q = mul(t, 0x1881CE3C);
    swapLast = add(mul(rol16(q), 0x35BD1EC9), q);
    swapAcc = add(swapAcc, swapLast);

    state = add(mul(state, keyA), x);
    state = mul(rol16(state), 0xCF98B111);
    state = mul(rol16(state), 0x87085B9F);
    state = mul(rol16(state), 0x12CEB96D);
    state = mul(rol16(state), 0x257E1D83);
    acc = add(acc, state);
    t = add(mul(state, keyB), y);
    t = mul(rol16(t), 0xA27416F5);
    t = mul(rol16(t), 0xD38396FF);
    state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = add(acc, state);
  }
  return [xor(swapLast, state), xor(swapAcc, acc)];
}

const hexLE = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
  .map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();

function generateGec(seconds) {
  let ticks = (seconds === undefined ? Date.now() / 1000 : seconds) + WIN_EPOCH;
  ticks -= ticks % 300;
  ticks = Math.floor(ticks * 1e7);
  const data = new TextEncoder().encode(String(ticks) + TOKEN);
  const digest = shaDigest(data);
  const [a, b] = cs64(data, digest);
  const shaHex = [...digest].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return hexLE(a) + hexLE(b) + '-' + shaHex;
}

/* ---------- Edge Neural TTS ---------- */
function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function hex16() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function edgeSsml(text, voice, rate, pitch, volume) {
  return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ko-KR'>"
    + "<voice name='" + voice + "'><prosody pitch='" + pitch + "' rate='" + rate + "' volume='" + volume + "'>"
    + xmlEscape(text) + '</prosody></voice></speak>';
}

async function edgeTts(text, voice, rate, pitch, volume, timeoutMs) {
  const gec = generateGec();
  const connId = hex16().replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  const url = EDGE_URL + '?TrustedClientToken=' + TOKEN
    + '&Sec-MS-GEC=' + encodeURIComponent(gec)
    + '&Sec-MS-GEC-Version=' + SEC_MS_GEC_VERSION
    + '&ConnectionId=' + connId;
  const resp = await fetch(url, {
    headers: {
      Upgrade: 'websocket',
      Connection: 'Upgrade',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent': UA,
      'Accept-Encoding': 'gzip, deflate, br',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  if (resp.status !== 101 || !resp.webSocket) {
    throw new Error('edge_open_' + resp.status);
  }
  const ws = resp.webSocket;
  ws.accept();

  return await new Promise((resolve, reject) => {
    const frames = [];
    let binCount = 0, txtCount = 0, firstTxt = '', closeInfo = '', errInfo = '';
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      try { ws.close(); } catch (_) {}
      if (err) reject(err);
      else {
        const total = frames.reduce((a, f) => a + f.length, 0);
        if (!total) {
          return reject(new Error('edge_empty[bin=' + binCount + ',txt=' + txtCount
            + ',close=' + closeInfo + ',err=' + errInfo + ',first=' + firstTxt.slice(0, 120) + ']'));
        }
        const out = new Uint8Array(total);
        let o = 0;
        for (const f of frames) { out.set(f, o); o += f.length; }
        resolve(out);
      }
    };
    const timer = setTimeout(() => {
      finish(new Error('edge_timeout[bin=' + binCount + ',txt=' + txtCount + ',close=' + closeInfo + ']'));
    }, timeoutMs || 20000);

    ws.addEventListener('message', async (ev) => {
      if (typeof ev.data === 'string') {
        txtCount++;
        if (!firstTxt) firstTxt = ev.data.replace(/\s+/g, ' ');
        if (ev.data.indexOf('turn.end') >= 0) { clearTimeout(timer); finish(null); }
        return;
      }
      binCount++;
      let buf;
      try {
        if (ev.data instanceof ArrayBuffer) buf = new Uint8Array(ev.data);
        else if (ev.data && typeof ev.data.arrayBuffer === 'function') buf = new Uint8Array(await ev.data.arrayBuffer());
        else if (typeof ev.data.byteLength === 'number') buf = new Uint8Array(ev.data);
        else { errInfo = 'unknown_binary_' + typeof ev.data; return; }
      } catch (e) { errInfo = 'read_' + (e && e.message); return; }
      if (buf.length < 2) return;
      const hlen = (buf[0] << 8) | buf[1];
      const head = new TextDecoder().decode(buf.subarray(2, 2 + hlen));
      if (/Path:\s*audio/i.test(head)) frames.push(buf.slice(2 + hlen));
    });
    ws.addEventListener('close', (ev) => {
      closeInfo = (ev && ev.code) + ':' + String((ev && ev.reason) || '').slice(0, 40);
      clearTimeout(timer); finish(null);
    });
    ws.addEventListener('error', (ev) => {
      errInfo = 'ws:' + String((ev && ev.message) || '').slice(0, 40);
      clearTimeout(timer); finish(new Error('edge_ws_error[bin=' + binCount + ',txt=' + txtCount + ',close=' + closeInfo + ',err=' + errInfo + ']'));
    });

    const ts = new Date().toUTCString();
    const cfg = 'X-Timestamp:' + ts + '\r\n'
      + 'Content-Type:application/json; charset=utf-8\r\n'
      + 'Path:speech.config\r\n\r\n'
      + JSON.stringify({
        context: {
          synthesis: {
            audio: {
              metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
              outputFormat: 'audio-24khz-48kbitrate-mono-mp3'
            }
          }
        }
      });
    ws.send(cfg);
    const rid = hex16();
    const ssml = 'X-RequestId:' + rid
      + '\r\nContent-Type:application/ssml+xml'
      + '\r\nX-Timestamp:' + ts + 'Z'
      + '\r\nPath:ssml\r\n\r\n' + edgeSsml(text, voice, rate, pitch, volume);
    ws.send(ssml);
  });
}

/* ---------- 대체 엔진: 구글 번역 TTS (음성 1종·무료) ---------- */
function chunkText(text, size) {
  const out = [];
  let rest = String(text).replace(/\s+/g, ' ').trim();
  while (rest.length > size) {
    let cut = -1;
    const slice = rest.slice(0, size);
    const m = slice.match(/[.!?。？！,，、;；:：\n]\s*[^.!?。？！,，、;；:：\n]*$/);
    if (m) cut = m.index + m[0].length;
    if (cut < size * 0.4) cut = slice.lastIndexOf(' ');
    if (cut < size * 0.4) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

async function googleTts(text, timeoutMs) {
  const parts = chunkText(text, 170);
  const bufs = [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
  try {
    for (const p of parts) {
      const u = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ko&q=' + encodeURIComponent(p);
      const r = await fetch(u, {
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, Referer: 'https://translate.google.com/' }
      });
      if (!r.ok) throw new Error('google_' + r.status);
      bufs.push(new Uint8Array(await r.arrayBuffer()));
    }
  } finally {
    clearTimeout(timer);
  }
  const total = bufs.reduce((a, b) => a + b.length, 0);
  if (!total) throw new Error('google_empty');
  const out = new Uint8Array(total);
  let o = 0;
  for (const b of bufs) { out.set(b, o); o += b.length; }
  return out;
}

/* ---------- 요청 처리 ---------- */
function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, CORS)
  });
}

function audio(bytes, engine) {
  return new Response(bytes, {
    status: 200,
    headers: Object.assign({
      'content-type': 'audio/mpeg',
      'content-length': String(bytes.length),
      'cache-control': 'no-store',
      'x-tts-engine': engine
    }, CORS)
  });
}

function cleanParam(v, def, re) {
  const s = String(v == null ? '' : v).trim();
  return re.test(s) ? s : def;
}

async function synth(text, voice, rate, pitch, volume) {
  const clean = String(text || '').slice(0, 1500);
  if (!clean.trim()) throw new Error('empty_text');
  try {
    const bytes = await edgeTts(clean, voice, rate, pitch, volume, 20000);
    return { bytes, engine: 'edge' };
  } catch (e) {
    const bytes = await googleTts(clean, 18000);
    return { bytes, engine: 'google', fallbackReason: String(e && e.message || e) };
  }
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  let params;
  if (request.method === 'POST') {
    try { params = await request.json(); } catch (_) { params = {}; }
  } else {
    params = Object.fromEntries(new URL(request.url).searchParams.entries());
  }

  if (params.voices === '1' || params.voices === 1) {
    return json({ ok: true, voices: VOICES, engine: 'edge' });
  }

  const voice = VOICE_IDS.includes(params.voice) ? params.voice : VOICE_IDS[0];
  const rate = cleanParam(params.rate, '+0%', /^[+-]\d{1,3}%$/);
  const pitch = cleanParam(params.pitch, '+0Hz', /^[+-]\d{1,3}Hz$/);
  const volume = cleanParam(params.volume, '+0%', /^[+-]\d{1,3}%$/);

  if (params.probe === '1' || params.probe === 1) {
    const t0 = Date.now();
    try {
      const r = await synth('안녕하세요. AI 성우 연결 확인입니다.', voice, rate, pitch, volume);
      return json({
        ok: true, engine: r.engine, bytes: r.bytes.length, ms: Date.now() - t0,
        fallbackReason: r.fallbackReason || null, voices: VOICES
      });
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e), ms: Date.now() - t0 }, 502);
    }
  }

  const text = params.text || '';
  if (!String(text).trim()) return json({ ok: false, error: 'empty_text' }, 400);

  try {
    const r = await synth(text, voice, rate, pitch, volume);
    const res = audio(r.bytes, r.engine);
    if (r.fallbackReason) res.headers.set('x-tts-fallback', r.fallbackReason.slice(0, 120));
    return res;
  } catch (e) {
    return json({ ok: false, error: String(e && e.message || e) }, 502);
  }
}
