/* ============================================================
   우리 가족 보험 보장분석 — ai.js
   · 선택 기능: 무료 Gemini API 키를 넣으면 스캔본·복잡한 증권을 더 정확히
   · 키는 이 기기 안에만 있고, 증권 내용은 그때 한 번 구글로 전송된다
   · 키가 없어도 무료 규칙 엔진 + 손으로 고치기로 100% 쓸 수 있다
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI;

  function key() {
    var s = (MI.Store.state && MI.Store.state.settings) || {};
    return String(s.geminiKey || '').trim();
  }
  function model() {
    var s = (MI.Store.state && MI.Store.state.settings) || {};
    return String(s.aiModel || '').trim() || 'gemini-2.5-flash';
  }
  function available() { return /^AQ\.|^AIza/.test(key()); }

  function pillarList() {
    return MI.PILLARS.filter(function (p) { return !p.summary; }).concat(MI.DRIVE_COVERS).map(function (p) {
      return p.key + '(' + p.name + ')';
    }).join(', ');
  }

  function prompt(text) {
    return [
      '너는 한국 보험증권을 읽고 보장내역을 정리하는 도우미다.',
      '아래 증권 글자(또는 사진)에서 다음 항목을 찾아 JSON 하나만 출력해라. 설명 금지.',
      '{',
      ' "insurer": "보험회사 이름",',
      ' "product": "상품명",',
      ' "monthly": 월 보험료 숫자(원, 단위 없이),',
      ' "startDate": "YYYY-MM-DD",',
      ' "policyNo": "증권번호",',
      ' "covers": [ {"key":"아래 키 중 하나","amount": 금액 숫자(원), "memo":"지급조건 메모"} ]',
      '}',
      '키 목록: ' + pillarList(),
      '규칙:',
      '- 담보 이름이 위 키에 정확히 없으면 가장 가까운 키로 보낸다. 억지로 만들지 말고 빼도 된다.',
      '- 금액은 원 단위 정수. "3천만원"=30000000, "1억5000만"=150000000.',
      '- 실손(실비)은 key "silbi", 금액은 가입금액(보통 5000만원).',
      '- 같은 담보가 여러 개면 가장 큰 금액 하나만.',
      '- 없는 값은 빈 문자열 또는 0.',
      '증권 글자:',
      '"""',
      String(text || '').slice(0, 12000),
      '"""'
    ].join('\n');
  }

  async function callGemini(parts) {
    var k = key();
    if (!available()) throw new Error('AI 키가 없습니다(AQ. 또는 AIza 로 시작).');
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model()) + ':generateContent';
    var res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': k },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 2048 }
      })
    });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || ('AI 응답 ' + res.status);
      if (res.status === 400 || res.status === 403) msg = 'AI 키가 맞지 않거나 사용할 수 없습니다. (' + msg + ')';
      if (res.status === 429) msg = '무료 사용량을 넘었어요. 잠시 뒤 다시 해 보세요.';
      throw new Error(msg);
    }
    var cand = data && data.candidates && data.candidates[0];
    var txt = cand && cand.content && cand.content.parts && cand.content.parts.map(function (p) { return p.text || ''; }).join('');
    if (!txt) throw new Error('AI가 답을 주지 않았습니다.');
    txt = String(txt).replace(/^```json/i, '').replace(/```$/, '').trim();
    var obj;
    try { obj = JSON.parse(txt); } catch (e) {
      var m = /\{[\s\S]*\}/.exec(txt);
      if (!m) throw new Error('AI 응답을 해석하지 못했습니다.');
      obj = JSON.parse(m[0]);
    }
    return obj;
  }

  async function extractText(text) {
    var obj = await callGemini([{ text: prompt(text) }]);
    return MI.Parse.fromAIJson(obj);
  }

  async function extractImage(dataUrl) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('사진을 읽지 못했습니다.');
    var obj = await callGemini([
      { text: prompt('(사진 속 보험증권 글자를 읽어라)') },
      { inline_data: { mime_type: m[1], data: m[2] } }
    ]);
    return MI.Parse.fromAIJson(obj);
  }

  async function testKey() {
    var obj = await callGemini([{ text: '{"ok":true} 라고만 답해라.' }]);
    return !!obj;
  }

  MI.AI = { key: key, model: model, available: available, extractText: extractText, extractImage: extractImage, testKey: testKey };
})(window);
