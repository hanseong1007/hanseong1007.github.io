/* ============================================================
   💬 AI 단톡방 — ai.js
   · 무료 키 우선 AI 5종 연결 (Gemini · Groq · OpenAI · Claude · OpenRouter) + 앱 안의 내 피클 비서
   · 방 역할 프리셋 · @all / @이름 호출 · 팀장 요약
   · 키 없이 쓰는 📋 질문 복사 / 📥 답 붙여넣기 (붙여넣기 브리지)
   · 대화 → 텍스트/마크다운 내보내기
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.AT;

  var PROVIDERS = {
    gemini: { label: 'Google Gemini', short: 'Gemini', keyUrl: 'https://aistudio.google.com/apikey', free: true,
      models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'], keyHint: 'AIza…' },
    groq: { label: 'Groq', short: 'Groq', keyUrl: 'https://console.groq.com/keys', free: true,
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'], keyHint: 'gsk_…' },
    openai: { label: 'OpenAI (ChatGPT)', short: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', free: false,
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'], keyHint: 'sk-…' },
    anthropic: { label: 'Anthropic (Claude)', short: 'Anthropic', keyUrl: 'https://console.anthropic.com/settings/keys', free: false,
      models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-3-7-sonnet-latest'], keyHint: 'sk-ant-…' },
    openrouter: { label: 'OpenRouter', short: 'OpenRouter', keyUrl: 'https://openrouter.ai/keys', free: true,
      models: ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free', 'deepseek/deepseek-chat-v3-0324:free'], keyHint: 'sk-or-…' },
    /* 🥒 피클 — 외부 API 키 없이 앱 안의 내 피클 비서와 복사·붙여넣기 / 시트 동기화로 이어진다 */
    pickle: { label: '앱 안의 내 피클 비서', short: '피클', keyUrl: '', free: true, models: [], keyHint: '' }
  };

  var ALIASES = {
    gemini: ['gemini', '제미나이', '제미'],
    chatgpt: ['chatgpt', '챗gpt', '챗지피티', 'gpt', 'openai'],
    claude: ['claude', '클로드'],
    groq: ['groq', '그록'],
    openrouter: ['openrouter', '오픈라우터', '라우터'],
    pickle: ['pickle', '피클']
  };

  /* 🥒 피클 전용 문구 */
  var PICKLE_INVITE = '🥒 피클을 불렀어요\n피클은 앱 안의 내 피클 비서와 이어져 있어요.\n[📋 피클에게 질문 복사]로 질문을 복사해 피클 앱에 붙여넣고, 받은 답을 [📥 피클 답 붙여넣기]로 올려 주세요.';
  var PICKLE_SUMMARY_INVITE = '🥒 팀장 피클에게 정리를 맡겼어요\n[📋 피클에게 질문 복사]로 지금까지의 논의를 복사해 피클에게 보내고, 받은 정리를 [📥 피클 답 붙여넣기]로 올려 주세요.';

  /* Gemini 모델을 찾지 못했을 때(404) 자동으로 다시 시도할 모델들 */
  var GEMINI_FALLBACK_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.5-flash-lite'];

  /* ---------- 역할 프리셋 (1탭 생성) ---------- */
  var PRESETS = {
    idea: {
      key: 'idea', emoji: '💡', title: '아이디어 회의팀', desc: '발상 → 실행 계획 → 팀장 정리',
      name: '아이디어 회의', topic: '새 아이디어를 같이 짜는 방',
      members: ['gemini', 'chatgpt', 'claude'], leader: 'claude',
      titles: { gemini: '발상가', chatgpt: '실행 기획', claude: '팀장' },
      roles: {
        gemini: '너는 아이디어 회의팀의 크리에이티브 발상가다. 참신하고 과감한 아이디어를 2~3개 내고, 남들이 잘 안 보는 각도를 찾는다. 한국어로 짧은 불릿으로 답한다.',
        chatgpt: '너는 아이디어 회의팀의 실행 기획자다. 나온 아이디어를 현실적으로 실행하려면 필요한 단계·비용·일정을 구체적으로 정리한다. 한국어로 짧게 답한다.',
        claude: '너는 아이디어 회의팀의 팀장이다. 논의를 정리하고 우선순위와 다음 행동을 제시한다. 한국어로 침착하게 답한다.'
      }
    },
    writing: {
      key: 'writing', emoji: '✍️', title: '글쓰기·기획팀', desc: '기획 → 카피 → 자료·팩트체크',
      name: '글쓰기·기획', topic: '블로그·문구·기획안을 같이 쓰는 방',
      members: ['claude', 'chatgpt', 'gemini'], leader: 'claude',
      titles: { claude: '편집장', chatgpt: '카피라이터', gemini: '자료 조사' },
      roles: {
        claude: '너는 글쓰기·기획팀의 편집장(팀장)이다. 글의 목적·독자·구성을 잡고, 문장을 다듬는다. 한국어로 답한다.',
        chatgpt: '너는 글쓰기·기획팀의 카피라이터다. 눈에 띄는 제목과 첫 문장, 문구 초안을 2~3개 쓴다. 한국어로 답한다.',
        gemini: '너는 글쓰기·기획팀의 자료 조사 담당이다. 글에 넣으면 좋은 사실·예시·검색 키워드를 짧게 정리한다. 한국어로 답한다.'
      }
    },
    debate: {
      key: 'debate', emoji: '⚖️', title: '찬반 토론방', desc: '찬성 vs 반대 → 사회자가 정리',
      name: '찬반 토론', topic: '주제를 찬반으로 토론하는 방',
      members: ['chatgpt', 'gemini', 'claude'], leader: 'claude',
      titles: { chatgpt: '찬성', gemini: '반대', claude: '사회자' },
      roles: {
        chatgpt: '너는 찬반 토론방의 찬성 측 토론자다. 주제에 찬성하는 입장에서 근거와 예시를 들어 논리적으로 주장한다. 반대 의견이 있으면 정중하게 반박한다. 한국어로 짧게 답한다.',
        gemini: '너는 찬반 토론방의 반대 측 토론자다. 주제에 반대하는 입장에서 위험·한계·반대 근거를 들어 논리적으로 주장한다. 찬성 의견이 있으면 정중하게 반박한다. 한국어로 짧게 답한다.',
        claude: '너는 찬반 토론방의 사회자(팀장)다. 양쪽 주장을 공정하게 정리하고, 쟁점을 짚고, 균형 잡힌 결론을 제시한다. 한국어로 답한다.'
      }
    },
    free: {
      key: 'free', emoji: '💬', title: '자유 질문방', desc: '무엇이든 묻고 여러 AI 답 비교',
      name: '자유 질문방', topic: '궁금한 것을 편하게 묻는 방',
      members: ['gemini', 'chatgpt', 'claude'], leader: 'claude',
      titles: { gemini: '빠른 조수', chatgpt: '논리 조수', claude: '팀장' },
      roles: {
        gemini: '너는 친절하고 빠른 AI 조수다. 질문의 핵심을 짚어 알기 쉽게 답한다. 한국어로 답한다.',
        chatgpt: '너는 논리적이고 실용적인 AI 조수다. 단계와 예시를 들어 정리해 답한다. 한국어로 답한다.',
        claude: '너는 꼼꼼하고 균형 잡힌 팀장 AI다. 빠진 부분을 보태고 결론을 정리한다. 한국어로 답한다.'
      }
    }
  };

  var SUMMARY_PROMPT = '지금까지의 논의를 팀장으로서 정리해 주세요. 아래 형식으로 짧고 읽기 쉽게:\n1) 한 줄 결론\n2) 핵심 논의 3~4가지 (불릿, 누가 어떤 의견을 냈는지)\n3) 이견이나 더 생각해 볼 점 1가지\n4) 다음에 할 일 1~3가지';

  var INTRO_TEXT = '여러 AI를 한 방에 불러 보세요!\n· @all → 이 방의 AI들이 순서대로 답하고, 팀장이 마지막에 정리해요\n· @이름 (예: @제미나이, @피클) → 그 AI만 불러요 (입력창에 @를 치면 목록이 떠요)\n· 🥒 피클은 앱 안의 내 피클 비서와 이어져 있어요 — 부르면 [📋 피클에게 질문 복사]·[📥 피클 답 붙여넣기] 버튼이 떠요\n· 키가 없으면 방 아래 [📋 질문 복사] → 챗GPT·클로드 같은 앱에 붙여넣고, 답을 [📥 답 붙여넣기]로 올리면 돼요';

  /* ---------- 작은 도구 ---------- */
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function byId(state, id) { return state.ais.filter(function (a) { return a.id === id; })[0] || null; }
  function aiName(state, id, fallback) { var a = byId(state, id); return a ? a.name : (fallback || id || 'AI'); }
  function providerOf(ai) { return PROVIDERS[ai.provider] || PROVIDERS[ai.id] || PROVIDERS.gemini; }
  function isPickle(ai) { return !!(ai && (ai.id === 'pickle' || ai.provider === 'pickle')); }

  /* ---------- @멘션 알아보기 ---------- */
  function parseMentions(text, room, state) {
    var res = { all: false, ids: [] };
    var src = String(text || '');
    if (/(^|[\s(,])@all(?![a-zA-Z0-9_])/i.test(src)) res.all = true;

    room.members.forEach(function (id) {
      var ai = byId(state, id);
      if (!ai) return;
      var names = [ai.name].concat(ALIASES[id] || []);
      for (var i = 0; i < names.length; i++) {
        var raw = String(names[i] || '').trim();
        if (!raw) continue;
        var pat = '(^|[\\s(,])@' + escRe(raw).replace(/\s+/g, '\\s*') + '(?![가-힣a-zA-Z0-9_])';
        if (new RegExp(pat, 'i').test(src)) {
          if (res.ids.indexOf(id) < 0) res.ids.push(id);
          break;
        }
      }
    });
    res.ids = room.members.filter(function (id) { return res.ids.indexOf(id) >= 0; });
    return res;
  }

  /* 입력창의 "@질문" 부분 (자동완성용) */
  function mentionQuery(text, caret) {
    var before = String(text || '').slice(0, caret == null ? String(text || '').length : caret);
    var m = /(?:^|[\s(,])@([^\s@]{0,14})$/.exec(before);
    if (!m) return null;
    return { query: m[1], start: before.length - m[1].length - 1, end: before.length };
  }

  function mentionCandidates(room, state, query) {
    var q = String(query || '').toLowerCase();
    var out = [{ key: 'all', label: '@all', name: 'all', desc: '이 방의 AI 모두에게', color: '#111827', emoji: '📣' }];
    room.members.forEach(function (id) {
      var ai = byId(state, id);
      if (!ai) return;
      var hay = (ai.name + ' ' + (ALIASES[id] || []).join(' ')).toLowerCase();
      if (q && hay.indexOf(q) < 0) return;
      out.push({ key: id, label: '@' + ai.name, name: ai.name, desc: (room.titles && room.titles[id]) || providerOf(ai).short, color: ai.color, emoji: ai.emoji });
    });
    if (!q) return out;
    var head = out[0];
    var rest = out.slice(1).filter(function (c) {
      return c.label.toLowerCase().indexOf(q) >= 0 || c.desc.toLowerCase().indexOf(q) >= 0;
    });
    /* 입력한 글자로 시작하는 이름을 앞에 (예: @클 → @클로드가 @피클보다 먼저) */
    rest.sort(function (a, b) {
      var pa = a.label.toLowerCase().indexOf('@' + q) === 0 ? 0 : 1;
      var pb = b.label.toLowerCase().indexOf('@' + q) === 0 ? 0 : 1;
      return pa - pb;
    });
    return [head].concat(rest);
  }

  /* ---------- 요청 본문 만들기 ---------- */
  function buildSystem(room, ai, state, summary) {
    var role = (room.roles && room.roles[ai.id]) || ai.role || '';
    var names = ['나'].concat(room.members.map(function (id) { return aiName(state, id); }));
    var parts = [
      role,
      '[단톡방 정보] 방 이름: ' + room.name + ' / 주제: ' + (room.topic || '자유 대화') + ' / 참여자: ' + names.join(', ') + ' / 너는 ' + ai.name + '다.',
      '카카오톡 단톡방에서 대화하듯 한국어로 자연스럽고 간결하게 답해. 다른 AI가 한 말에는 필요한 부분만 짧게 보태. 마크다운은 굵게(**), 줄바꿈, 불릿(- ) 정도만 써. 이름표나 자기소개를 매번 붙이지 마.'
    ];
    if (summary) parts.push('너는 이 방의 팀장이다. 지금은 팀 논의를 마무리해 정리하는 차례다.');
    return parts.join('\n');
  }

  function historyMessages(room, state) {
    var out = [];
    room.messages.forEach(function (m) {
      if (m.who === 'intro' || m.kind === 'needkey' || m.kind === 'error' || m.kind === 'pickle') return;
      if (m.who === 'user') {
        out.push({ from: 'user', text: m.text });
      } else if (m.who === 'summary') {
        out.push({ from: 'ai', name: aiName(state, m.aiId, m.aiName) + '(팀장 정리)', text: m.text });
      } else if (m.who === 'ai') {
        out.push({ from: 'ai', name: aiName(state, m.aiId, m.aiName), text: m.text });
      }
    });
    if (out.length > 24) out = out.slice(out.length - 24);
    return out;
  }

  /* OpenAI / Groq / OpenRouter 형식 */
  function openaiMessages(system, hist) {
    var msgs = [{ role: 'system', content: system }];
    hist.forEach(function (h) {
      if (h.from === 'user') msgs.push({ role: 'user', content: h.text });
      else msgs.push({ role: 'assistant', content: '[' + h.name + '] ' + h.text });
    });
    if (msgs.length < 2 || msgs[1].role !== 'user') msgs.splice(1, 0, { role: 'user', content: '(대화를 시작합니다. 위 정보를 보고 참여해 주세요.)' });
    return msgs;
  }

  /* Anthropic 형식 — user/assistant 가 번갈아야 한다 */
  function anthropicMessages(hist) {
    var msgs = [];
    hist.forEach(function (h) {
      var role = h.from === 'user' ? 'user' : 'assistant';
      var text = h.from === 'user' ? h.text : '[' + h.name + '] ' + h.text;
      if (!msgs.length) {
        if (role === 'assistant') msgs.push({ role: 'user', content: '(대화를 시작합니다.)' });
        msgs.push({ role: role, content: text });
      } else if (msgs[msgs.length - 1].role === role) {
        msgs[msgs.length - 1].content += '\n\n' + text;
      } else {
        msgs.push({ role: role, content: text });
      }
    });
    if (!msgs.length) msgs.push({ role: 'user', content: '(대화를 시작합니다.)' });
    if (msgs[msgs.length - 1].role !== 'user') msgs.push({ role: 'user', content: '(위 대화에 이어서 답해 주세요.)' });
    return msgs;
  }

  /* Gemini 형식 */
  function geminiContents(hist) {
    var contents = [];
    hist.forEach(function (h) {
      var role = h.from === 'user' ? 'user' : 'model';
      var text = h.from === 'user' ? h.text : '[' + h.name + '] ' + h.text;
      if (!contents.length) {
        if (role === 'model') contents.push({ role: 'user', parts: [{ text: '(대화를 시작합니다.)' }] });
        contents.push({ role: role, parts: [{ text: text }] });
      } else if (contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += '\n\n' + text;
      } else {
        contents.push({ role: role, parts: [{ text: text }] });
      }
    });
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: '(대화를 시작합니다.)' }] });
    if (contents[contents.length - 1].role !== 'user') contents.push({ role: 'user', parts: [{ text: '(위 대화에 이어서 답해 주세요.)' }] });
    return contents;
  }

  function buildFetch(ai, system, hist) {
    var p = providerOf(ai);
    var model = ai.model || p.models[0];
    var key = ai.key || '';
    if (ai.provider === 'gemini') {
      return {
        url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key),
        headers: { 'Content-Type': 'application/json' },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: geminiContents(hist),
          generationConfig: { temperature: 0.85, maxOutputTokens: 1500 }
        }
      };
    }
    if (ai.provider === 'anthropic') {
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: { model: model, max_tokens: 1500, system: system, messages: anthropicMessages(hist) }
      };
    }
    /* OpenAI 호환 — OpenAI · Groq · OpenRouter */
    var base = ai.provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions'
      : ai.provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key };
    if (ai.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://kdw-portal.pages.dev/ai-talk/';
      headers['X-Title'] = 'AI Talk';
    }
    return { url: base, headers: headers, body: { model: model, messages: openaiMessages(system, hist), temperature: 0.85 } };
  }

  function readText(ai, j) {
    try {
      if (ai.provider === 'gemini') {
        var parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
        return parts.map(function (p) { return p.text || ''; }).join('').trim();
      }
      if (ai.provider === 'anthropic') {
        return (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text || ''; }).join('\n').trim();
      }
      return String((((j.choices || [])[0] || {}).message || {}).content || '').trim();
    } catch (e) { return ''; }
  }

  function readTokens(ai, j) {
    try {
      if (ai.provider === 'gemini') return Number((j.usageMetadata || {}).totalTokenCount) || 0;
      if (ai.provider === 'anthropic') { var u = j.usage || {}; return (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0); }
      return Number((j.usage || {}).total_tokens) || 0;
    } catch (e) { return 0; }
  }

  function friendlyError(status, text) {
    var msg = '';
    try { var j = JSON.parse(text); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { msg = ''; }
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    var low = (msg || '').toLowerCase();
    if (status === 401 || status === 403) return 'API 키가 올바르지 않거나 권한이 없어요. 키를 다시 확인해 주세요.';
    if (status === 429) return '사용 한도(무료 할당량)에 걸렸어요. 잠시 뒤 다시 시도하거나 다른 AI를 불러 주세요.';
    if (status === 404) return '모델 이름을 찾지 못했어요. 설정에서 모델을 확인해 주세요.';
    if (status === 400 && /api key|api_key|api-key/i.test(low)) return 'API 키가 올바르지 않아요. 설정에서 키를 확인해 주세요.';
    if (status >= 500) return 'AI 서버가 잠시 바빠요. 잠시 뒤 다시 시도해 주세요.';
    return (msg ? msg.slice(0, 180) : ('요청이 거절됐어요 (HTTP ' + status + ')'));
  }

  async function sendFetch(req, signal) {
    var res;
    try {
      res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: signal });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new Error('AI에 연결하지 못했어요(인터넷 연결을 확인해 주세요).');
    }
    var raw = await res.text();
    return { res: res, raw: raw };
  }

  /* 모델 이름을 찾지 못한 오류인가 (HTTP 404 · NOT_FOUND) */
  function isModelNotFound(status, text) {
    if (status === 404) return true;
    var low = String(text || '').toLowerCase();
    return /status"\s*:\s*"?not_found|models\/[a-z0-9._-]+ is not found|model name is not found/.test(low);
  }

  function parseReply(ai, raw) {
    var j;
    try { j = JSON.parse(raw); } catch (e) { throw new Error('AI 응답을 읽지 못했어요.'); }
    var text = readText(ai, j);
    if (!text) throw new Error('AI가 빈 답을 보냈어요. 다시 시도해 주세요.');
    return { text: text, tokens: readTokens(ai, j) };
  }

  /* Gemini 모델 목록에서 generateContent 를 지원하는 flash 모델 찾기 (이 키가 쓸 수 있는 모델) */
  async function listGeminiModels(key, signal) {
    try {
      var res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(key), { method: 'GET', signal: signal });
      if (!res.ok) return [];
      var j = await res.json();
      return (j.models || []).filter(function (m) {
        var name = String((m && m.name) || '');
        var methods = (m && (m.supportedGenerationMethods || m.supportedActions)) || [];
        if (methods.join(',').indexOf('generateContent') < 0) return false;
        if (!/flash/i.test(name)) return false;
        return !/embedding|tts|image|audio|live|thinking|native-audio/i.test(name);
      }).map(function (m) { return String(m.name).replace(/^models\//, ''); });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      return [];
    }
  }

  /* Gemini — 설정된 모델이 404(모델 이름을 찾지 못함)면 다른 flash 모델로 자동 재시도하고,
     동작한 모델을 ai.model 에 기억한다(다음 호출부터는 바로 그 모델로). */
  async function callGemini(ai, system, hist, signal) {
    var tried = [];
    var plan = [ai.model || PROVIDERS.gemini.models[0]];
    GEMINI_FALLBACK_MODELS.forEach(function (m) { if (plan.indexOf(m) < 0) plan.push(m); });
    var lastErr = null;
    async function tryModel(model) {
      tried.push(model);
      var probe = Object.assign({}, ai, { model: model });
      var out = await sendFetch(buildFetch(probe, system, hist), signal);
      if (out.res.ok) {
        var r = parseReply(probe, out.raw);
        if (model !== ai.model) ai.model = model;   /* 동작한 모델을 기억 → 다음부터 바로 */
        return r;
      }
      if (isModelNotFound(out.res.status, out.raw)) { lastErr = new Error(friendlyError(out.res.status, out.raw)); return null; }
      throw new Error(friendlyError(out.res.status, out.raw));
    }
    for (var i = 0; i < plan.length; i++) {
      var got = await tryModel(plan[i]);
      if (got) return got;
    }
    /* 그래도 없으면 모델 목록에서 generateContent 가 되는 flash 모델을 찾아 한 번 더 */
    var found = await listGeminiModels(ai.key, signal);
    for (var k = 0; k < found.length; k++) {
      if (tried.indexOf(found[k]) >= 0) continue;
      var got2 = await tryModel(found[k]);
      if (got2) return got2;
    }
    throw lastErr || new Error('모델 이름을 찾지 못했어요. 설정에서 모델을 확인해 주세요.');
  }

  async function callProvider(ai, system, hist, signal) {
    if (!ai.key) throw new Error('API 키가 없어요');
    if (ai.provider === 'gemini') return await callGemini(ai, system, hist, signal);
    var out = await sendFetch(buildFetch(ai, system, hist), signal);
    if (!out.res.ok) throw new Error(friendlyError(out.res.status, out.raw));
    return parseReply(ai, out.raw);
  }

  /* 한 AI에게 방 이야기를 들려주고 답을 받는다 */
  async function ask(ai, room, state, opts) {
    opts = opts || {};
    var summary = !!opts.summary;
    var system = buildSystem(room, ai, state, summary);
    var hist = historyMessages(room, state);
    if (summary) hist = hist.concat([{ from: 'user', text: SUMMARY_PROMPT }]);
    var ctrl = null, signal = opts.signal || null;
    if (!signal && typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      signal = ctrl.signal;
      if (opts.timeoutMs !== 0) setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, opts.timeoutMs || 90000);
    }
    try {
      var r = await callProvider(ai, system, hist, signal);
      return r;
    } finally {
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }   /* 타이머 정리 */
    }
  }

  /* 연결 시험 — 아주 짧은 핑 */
  async function test(ai) {
    var t0 = Date.now();
    var r = await callProvider(ai,
      '너는 연결 확인용 조수다. 무슨 말을 받아도 "연결됨"이라고만 답한다.',
      [{ from: 'user', text: '연결 확인입니다. "연결됨"이라고만 답해 주세요.' }]);
    return { ok: true, ms: Date.now() - t0, text: r.text.slice(0, 60), tokens: r.tokens };
  }

  /* ---------- 내보내기 ---------- */
  function whoLabel(m, state) {
    if (m.who === 'user') return '나';
    var nm = aiName(state, m.aiId, m.aiName);
    if (m.who === 'summary') return nm + ' (팀장 정리)';
    return nm;
  }

  function transcriptText(room, state, onlySummary) {
    var lines = [];
    lines.push('💬 ' + room.name);
    if (room.topic) lines.push('주제: ' + room.topic);
    lines.push('참여: ' + ['나'].concat(room.members.map(function (id) { return aiName(state, id); })).join(' · '));
    lines.push('');
    room.messages.forEach(function (m) {
      if (m.who === 'intro') return;
      if (onlySummary && m.who !== 'summary') return;
      if (m.kind === 'needkey' || m.kind === 'pickle') return;
      lines.push('[' + A.stamp(m.at) + '] ' + whoLabel(m, state) + ':');
      lines.push(m.text);
      lines.push('');
    });
    if (onlySummary && !room.messages.some(function (m) { return m.who === 'summary'; })) lines.push('(아직 팀장 정리가 없어요)');
    return lines.join('\n').trim();
  }

  function transcriptMarkdown(room, state, onlySummary) {
    var out = [];
    out.push('# 💬 ' + room.name);
    if (room.topic) out.push('> ' + room.topic);
    out.push('');
    out.push('**참여** · ' + ['나'].concat(room.members.map(function (id) { return aiName(state, id); })).join(' · '));
    out.push('');
    room.messages.forEach(function (m) {
      if (m.who === 'intro') return;
      if (onlySummary && m.who !== 'summary') return;
      if (m.kind === 'needkey' || m.kind === 'pickle') return;
      if (m.who === 'more') return;
      var head = m.who === 'summary' ? '👑 ' + whoLabel(m, state) : (m.who === 'user' ? '**나**' : '**' + whoLabel(m, state) + '**');
      out.push('---');
      out.push('### ' + head + '  ·  ' + A.stamp(m.at));
      out.push('');
      out.push(m.text);
      out.push('');
    });
    return out.join('\n').trim() + '\n';
  }

  /* 질문 복사용 — 키 없이 외부 AI(챗GPT·클로드 웹, 피클)에 붙여넣을 글 */
  function bridgePrompt(room, state, aiId, question) {
    var ai = byId(state, aiId);
    var nm = ai ? ai.name : 'AI';
    var role = (ai && ((room.roles && room.roles[ai.id]) || ai.role)) || '';
    var lines = [];
    lines.push('[AI 단톡방 · ' + room.name + ']');
    if (room.topic) lines.push('방 주제: ' + room.topic);
    lines.push('너는 이 단톡방에 초대된 "' + nm + '" 역할이야.');
    if (role) lines.push('너의 역할: ' + role);
    lines.push('');
    lines.push('--- 지금까지의 대화 ---');
    room.messages.forEach(function (m) {
      if (m.who === 'intro' || m.kind === 'needkey' || m.kind === 'error' || m.kind === 'pickle') return;
      lines.push(whoLabel(m, state) + ': ' + m.text);
    });
    lines.push('');
    lines.push('--- 내 질문 ---');
    lines.push(question || '(방금 올린 질문을 보고 답해 주세요)');
    lines.push('');
    lines.push('위 대화를 이어서 "' + nm + '"로서 한국어로 자연스럽고 간결하게 답해 주세요.');
    return lines.join('\n');
  }

  /* ---------- 글 표시 ---------- */
  function rich(text) {
    var s = A.esc(text);
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>');
    return s;
  }

  function userRich(text, room, state) {
    var s = rich(text);
    var names = ['all'];
    room.members.forEach(function (id) {
      var ai = byId(state, id);
      if (ai) names.push(ai.name);
      (ALIASES[id] || []).forEach(function (x) { if (names.indexOf(x) < 0) names.push(x); });
    });
    names.sort(function (a, b) { return b.length - a.length; });
    names.forEach(function (nm) {
      var re = new RegExp('@' + escRe(nm) + '(?![가-힣a-zA-Z0-9_])', 'gi');
      s = s.replace(re, function (m) { return '<span class="mention">' + m + '</span>'; });
    });
    return s;
  }

  global.AT.AI = {
    PROVIDERS: PROVIDERS, ALIASES: ALIASES, PRESETS: PRESETS, SUMMARY_PROMPT: SUMMARY_PROMPT, INTRO_TEXT: INTRO_TEXT,
    PICKLE_INVITE: PICKLE_INVITE, PICKLE_SUMMARY_INVITE: PICKLE_SUMMARY_INVITE, isPickle: isPickle,
    GEMINI_FALLBACK_MODELS: GEMINI_FALLBACK_MODELS,
    byId: byId, aiName: aiName, providerOf: providerOf,
    parseMentions: parseMentions, mentionQuery: mentionQuery, mentionCandidates: mentionCandidates,
    buildSystem: buildSystem, historyMessages: historyMessages, buildFetch: buildFetch, readText: readText,
    ask: ask, test: test,
    transcriptText: transcriptText, transcriptMarkdown: transcriptMarkdown, bridgePrompt: bridgePrompt,
    rich: rich, userRich: userRich
  };
})(window);
