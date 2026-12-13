/* AI 성우 TTS — Cloudflare Function(/api/tts) 호출 · 자막 · 합치기 */
(function () {
  const VS = window.VS;
  const T = VS.tts = {};

  T.base = (function () {
    const h = location.hostname;
    if (/\.pages\.dev$/.test(h)) return '';
    return 'https://kdw-portal.pages.dev';
  })();
  T.endpoint = T.base + '/api/tts';

  const cache = new Map();
  const key = (t, o) => [o.voice, o.rate, o.pitch, t].join('|');

  T.probe = async function () {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(T.endpoint + '?probe=1', { signal: ctrl.signal });
      const j = await r.json();
      return j;
    } finally {
      clearTimeout(timer);
    }
  };

  T.synth = async function (text, opt) {
    const o = { voice: opt.voice, rate: opt.rate || '+0%', pitch: opt.pitch || '+0Hz' };
    const k = key(text, o);
    if (cache.has(k)) return cache.get(k);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    try {
      const r = await fetch(T.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: text, voice: o.voice, rate: o.rate, pitch: o.pitch }),
        signal: ctrl.signal
      });
      if (!r.ok) {
        let msg = 'AI 성우 오류 (' + r.status + ')';
        try { const j = await r.json(); if (j && j.error) msg = 'AI 성우 오류: ' + j.error; } catch (e) {}
        throw new Error(msg);
      }
      const engine = r.headers.get('X-TTS-Engine') || 'edge';
      const blob = await r.blob();
      let buffer = null;
      try { buffer = await VS.audio.decode(blob); } catch (e) { buffer = null; }
      const out = { blob: blob, buffer: buffer, engine: engine };
      cache.set(k, out);
      return out;
    } finally {
      clearTimeout(timer);
    }
  };

  /* 문단을 문장 단위로 나눈다 (한 요청이 너무 길지 않게) */
  T.split = function (text, max) {
    const limit = max || 220;
    const clean = String(text).replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const parts = clean.match(/[^.!?。？！\n]+[.!?。？！]*/g) || [clean];
    const out = [];
    let cur = '';
    for (const raw of parts) {
      const p = raw.trim();
      if (!p) continue;
      if (!cur) cur = p;
      else if ((cur + ' ' + p).length <= limit) cur += ' ' + p;
      else { out.push(cur); cur = p; }
      while (cur.length > limit) {
        let cut = cur.lastIndexOf(' ', limit);
        if (cut < limit * 0.5) cut = limit;
        out.push(cur.slice(0, cut).trim());
        cur = cur.slice(cut).trim();
      }
    }
    if (cur) out.push(cur);
    return out;
  };

  T.paragraphsOf = function (script) {
    return String(script || '')
      .split(/\n\s*\n/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  };

  /* 문단 배열 → 결과(각 문단: 문장별 오디오) */
  T.generate = async function (paras, opt, onProgress) {
    const results = [];
    let done = 0;
    const chunks0 = paras.map((p) => T.split(p.text));
    const total = chunks0.reduce((a, c) => a + c.length, 0);
    const rate = opt.rate || '+0%';
    const pitch = opt.pitch || '+0Hz';
    let engineSeen = 'edge';
    for (let i = 0; i < paras.length; i++) {
      const voice = paras[i].voice || opt.voice;
      const chunks = [];
      for (const text of chunks0[i]) {
        const r = await T.synth(text, { voice: voice, rate: rate, pitch: pitch });
        engineSeen = r.engine;
        chunks.push({ text: text, blob: r.blob, buffer: r.buffer, engine: r.engine });
        done++;
        if (onProgress) onProgress(done, total, engineSeen);
      }
      results.push({ index: i, text: paras[i].text, voice: voice, chunks: chunks });
    }
    results.engine = engineSeen;
    return results;
  };

  T.chunkList = function (results) {
    const list = [];
    results.forEach((p, pi) => {
      p.chunks.forEach((c, ci) => {
        list.push({ para: pi, chunk: ci, text: c.text, buffer: c.buffer, blob: c.blob, voice: p.voice });
      });
    });
    return list;
  };

  T.duration = function (results, gapSec) {
    const gap = gapSec == null ? 0.24 : gapSec;
    const list = T.chunkList(results);
    return list.reduce((a, c) => a + (c.buffer ? c.buffer.duration : 0), 0) + gap * Math.max(0, list.length - 1);
  };

  T.merge = function (results, gapSec) {
    const list = T.chunkList(results).filter((c) => c.buffer);
    return VS.audio.concat(list.map((c) => c.buffer), gapSec == null ? 0.24 : gapSec);
  };

  function stamp(sec) {
    const ms = Math.round(sec * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + ',' + String(r).padStart(3, '0');
  }

  T.srt = function (results, gapSec) {
    const gap = gapSec == null ? 0.24 : gapSec;
    const list = T.chunkList(results).filter((c) => c.buffer);
    let t = 0;
    const lines = [];
    list.forEach((c, i) => {
      const dur = c.buffer.duration;
      lines.push(String(i + 1));
      lines.push(stamp(t) + ' --> ' + stamp(t + dur));
      lines.push(c.text.trim());
      lines.push('');
      t += dur + gap;
    });
    return lines.join('\n');
  };
})();
