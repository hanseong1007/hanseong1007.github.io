/* ============================================================
   ✂️ AI 영상편집기 — transcribe.js
   · 무료 Groq Whisper API 로 영상 소리를 받아쓴다
     (브라우저에서 바로 호출 · 키는 이 기기에만 암호화 저장 · 서버 없음)
   · 긴 영상은 5분씩 잘라 차례로 올린다 (Whisper 파일 크기 제한 25MB)
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AVC;
  var API = 'https://api.groq.com/openai/v1';

  function errMsg(j, status) {
    var m = j && (j.error && (j.error.message || j.error)) || '';
    if (typeof m !== 'string') { try { m = JSON.stringify(m); } catch (e) { m = ''; } }
    if (status === 401) return 'Groq 키가 올바르지 않아요. 설정에서 키를 다시 확인해 주세요.';
    if (status === 429) return 'Groq 무료 사용량 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.';
    if (status === 413) return '소리 파일이 너무 커요. 영상을 조금 나눠서 해 보세요.';
    return m ? ('Groq 오류(' + status + '): ' + m.slice(0, 160)) : ('Groq 오류(' + status + ')');
  }

  /* 키가 살아 있는지 + 받아쓰기 모델이 있는지 확인 */
  async function checkKey(key) {
    key = String(key || '').trim();
    if (!key) throw new Error('Groq API 키를 먼저 넣어 주세요.');
    if (!/^gsk_/.test(key)) throw new Error('Groq 키는 보통 gsk_ 로 시작해요. console.groq.com/keys 에서 복사한 키인지 확인해 주세요.');
    var res;
    try {
      res = await fetch(API + '/models', { headers: { 'Authorization': 'Bearer ' + key }, cache: 'no-store' });
    } catch (e) {
      throw new Error('Groq에 연결하지 못했어요. 인터넷을 확인해 주세요.');
    }
    var j = null;
    try { j = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(errMsg(j, res.status));
    var ids = (j && j.data || []).map(function (m) { return m.id; });
    var whisper = ids.filter(function (id) { return /whisper/i.test(id); });
    return { ok: true, whisper: whisper, total: ids.length };
  }

  /* pcm16k: Float32Array(16000Hz 모노) · totalSec: 영상 길이(초) */
  async function transcribe(pcm16k, totalSec, key, model, onProgress, signal) {
    key = String(key || '').trim();
    if (!key) throw new Error('Groq API 키가 없어요. ⚙️ 설정에서 넣어 주세요.');
    model = model || 'whisper-large-v3-turbo';
    var sec = Math.max(0.5, Number(totalSec) || (pcm16k.length / 16000));
    var CHUNK = 300;                       /* 5분 = 16kHz 모노 WAV 약 9.6MB */
    var total = Math.max(1, Math.ceil(sec / CHUNK));
    var lines = [];
    for (var p = 0; p < total; p++) {
      if (signal && signal.aborted) throw new Error('받아쓰기를 멈췄어요.');
      var s = p * CHUNK, e = Math.min(sec, (p + 1) * CHUNK);
      if (onProgress) onProgress({ part: p + 1, total: total, text: '소리를 올려 받아쓰는 중…' });
      var wav = A.Media.encodeWav(pcm16k, s, e);
      var blob = new Blob([wav], { type: 'audio/wav' });
      var fd = new FormData();
      fd.append('file', blob, 'audio.wav');
      fd.append('model', model);
      fd.append('language', 'ko');
      fd.append('response_format', 'verbose_json');
      fd.append('temperature', '0');
      fd.append('timestamp_granularities[]', 'segment');
      var res;
      try {
        res = await fetch(API + '/audio/transcriptions', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key },
          body: fd,
          cache: 'no-store',
          signal: signal
        });
      } catch (err) {
        if (err && err.name === 'AbortError') throw new Error('받아쓰기를 멈췄어요.');
        throw new Error('Groq에 연결하지 못했어요. 인터넷을 확인해 주세요.');
      }
      var j = null;
      try { j = await res.json(); } catch (e2) {}
      if (!res.ok) throw new Error(errMsg(j, res.status));
      var segs = j && Array.isArray(j.segments) ? j.segments : [];
      if (!segs.length && j && j.text) segs = [{ start: 0, end: e - s, text: j.text }];
      A.Text.segmentsToLines(segs, s).forEach(function (l) {
        if (l.s >= sec) return;
        lines.push({ s: Math.min(l.s, sec), e: Math.min(l.e, sec), text: l.text });
      });
      if (onProgress) onProgress({ part: p + 1, total: total, text: '받아쓰기 완료 (' + (p + 1) + '/' + total + ')' });
    }
    lines.sort(function (a, b) { return a.s - b.s; });
    return lines;
  }

  global.AVC.Transcribe = { checkKey: checkKey, transcribe: transcribe, MODELS: ['whisper-large-v3-turbo', 'whisper-large-v3'] };
})(window);
