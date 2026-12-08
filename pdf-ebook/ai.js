/* ==========================================================================
   PDF 디지털 이북 — AI 도우미 (ai.js)

   · 문서 화면의 ✨ AI 버튼으로 옆/아래 패널을 연다.
   · 무료 Google Gemini 키를 넣으면 요약·문장 다듬기·맞춤법·번역·표 정리를
     그 키로 실행한다(키는 이 브라우저 localStorage 에만 저장, 서버 없음).
   · 키가 없어도 ‘요약’과 ‘문서 살펴보기’는 이 기기에서 바로 된다.
   · 결과는 복사하거나, 문서에 되돌리기 가능한 형태로 적용한다.
   ========================================================================== */
(function (global) {
  'use strict';

  var KEY_STORE = 'pdfebook.geminiKey';
  var ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var MODELS = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-1.5-flash'];

  function key() {
    try { return String(localStorage.getItem(KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function setKey(k) {
    try {
      if (k) localStorage.setItem(KEY_STORE, k);
      else localStorage.removeItem(KEY_STORE);
    } catch (e) {}
  }

  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ── 키 없이 하는 요약(추출 요약) ──────────────────────────────────── */
  function splitSentences(text) {
    return String(text || '')
      .replace(/\r/g, '')
      .split(/(?<=[.!?。？！])\s+|\n+/)
      .map(function (s) { return s.replace(/\s+/g, ' ').trim(); })
      .filter(function (s) { return s.length > 12; });
  }

  function localSummary(text, maxLines) {
    var sents = splitSentences(text);
    var chars = String(text || '').replace(/\s/g, '');
    if (!sents.length) {
      return '요약할 글이 거의 없습니다. (글자 ' + chars.length + '자)';
    }
    var freq = {};
    sents.forEach(function (s) {
      s.replace(/[^가-힣A-Za-z0-9]/g, ' ').split(/\s+/).forEach(function (w) {
        if (!w || w.length < 2) return;
        freq[w] = (freq[w] || 0) + 1;
      });
    });
    var scored = sents.map(function (s, i) {
      var words = s.replace(/[^가-힣A-Za-z0-9]/g, ' ').split(/\s+/);
      var score = 0;
      words.forEach(function (w) { score += freq[w] || 0; });
      score = score / Math.sqrt(words.length || 1);
      if (i === 0) score *= 1.25;                       /* 첫 문장은 살린다 */
      if (s.length > 160) score *= 0.85;
      return { i: i, s: s, score: score };
    });
    var pick = scored.slice().sort(function (a, b) { return b.score - a.score; })
      .slice(0, Math.max(3, maxLines || 5))
      .sort(function (a, b) { return a.i - b.i; });

    var head = '■ 이 기기에서 만든 요약 (키 없이)\n' +
      '· 전체 ' + chars.length + '자 · 문장 ' + sents.length + '개\n\n';
    return head + pick.map(function (p, i) { return (i + 1) + '. ' + p.s; }).join('\n\n') +
      '\n\n※ 더 자연스러운 요약·다듬기·번역은 무료 Gemini 키를 넣으면 됩니다.';
  }

  /* ── Gemini 호출 ───────────────────────────────────────────────────── */
  function gemini(prompt) {
    var k = key();
    if (!k) return Promise.reject(new Error('NO_KEY'));
    var body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 }
    });
    var tryModel = function (i) {
      if (i >= MODELS.length) return Promise.reject(new Error('AI 서버가 응답하지 않았습니다. 잠시 뒤 다시 해 보세요.'));
      return fetch(ENDPOINT + MODELS[i] + ':generateContent?key=' + encodeURIComponent(k), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body
      }).then(function (r) {
        if (r.status === 404) return tryModel(i + 1);          /* 이 모델이 없으면 다음 모델 */
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) {
            var msg = (j && j.error && j.error.message) || ('HTTP ' + r.status);
            if (r.status === 400 && /API key/i.test(msg)) throw new Error('키가 올바르지 않습니다. aistudio.google.com 에서 만든 키를 다시 확인해 주세요.');
            if (r.status === 429) throw new Error('무료 사용 한도를 넘었습니다. 조금 뒤에 다시 하거나 키 없이 요약을 써 주세요.');
            throw new Error('AI 응답 오류: ' + msg);
          }
          var parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
          var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
          if (!out) throw new Error('AI가 빈 답을 보냈습니다. 다시 시도해 주세요.');
          return out;
        });
      }).catch(function (err) {
        if (err && /Failed to fetch|NetworkError|Load failed/i.test(String(err.message))) {
          throw new Error('인터넷에 연결되지 않았거나 주소가 막혔습니다. 연결을 확인해 주세요.');
        }
        throw err;
      });
    };
    return tryModel(0);
  }

  var MODES = {
    summary: {
      label: '요약', em: '📝',
      prompt: function (t) {
        return '다음 문서를 한국어로 간결하게 요약해 주세요. 핵심 5~7가지를 번호 목록으로 쓰고, 마지막에 한 줄 결론을 붙이세요. 문서에 없는 내용은 지어내지 마세요.\n\n[문서]\n' + t;
      }
    },
    polish: {
      label: '문장 다듬기', em: '✨',
      prompt: function (t) {
        return '다음 문서의 문장을 뜻은 그대로 두고 자연스럽고 읽기 쉽게 다듬어 주세요. 고친 문장만 원래 순서대로 내놓고, 마지막에 무엇을 바꿨는지 3줄 이내로 적으세요.\n\n[문서]\n' + t;
      }
    },
    spell: {
      label: '맞춤법', em: '🔤',
      prompt: function (t) {
        return '다음 문서의 맞춤법·띄어쓰기 오류를 찾아 "틀린 표현 → 바른 표현" 형태로 목록으로 정리해 주세요. 오류가 없으면 "오류 없음"이라고 쓰세요. 없는 오류를 만들지 마세요.\n\n[문서]\n' + t;
      }
    },
    translate: {
      label: '영어로 번역', em: '🌐',
      prompt: function (t) {
        return '다음 문서를 자연스러운 영어로 번역해 주세요. 고유명사와 숫자는 그대로 두세요. 번역문만 내놓으세요.\n\n[문서]\n' + t;
      }
    },
    table: {
      label: '표·숫자 정리', em: '📊',
      prompt: function (t) {
        return '다음 문서에 있는 표·숫자·날짜를 찾아 마크다운 표로 정리해 주세요. 표가 없으면 "표 없음"이라고 하고, 문서의 숫자 요점을 3줄로 정리하세요.\n\n[문서]\n' + t;
      }
    }
  };

  var MAX_CHARS = 12000;

  /* ── 패널 ─────────────────────────────────────────────────────────── */
  var panelEl = null;

  function closePanel() {
    if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
    panelEl = null;
  }

  function openPanel(opts) {
    opts = opts || {};
    closePanel();
    var el = h('div', 'ai-panel');
    el.innerHTML =
      '<div class="ai-head">' +
        '<b>✨ AI 도우미</b>' +
        '<span class="ai-sub" data-sub></span>' +
        '<button class="ai-x" type="button" data-a="close" aria-label="닫기">✕</button>' +
      '</div>' +
      '<div class="ai-key">' +
        '<input type="password" data-k placeholder="무료 Gemini 키 (선택 · 이 브라우저에만 저장)" autocomplete="off">' +
        '<button class="ai-mini" type="button" data-a="savekey">저장</button>' +
        '<button class="ai-mini ghost" type="button" data-a="helpkey">발급</button>' +
      '</div>' +
      '<div class="ai-modes">' +
        Object.keys(MODES).map(function (k) {
          return '<button class="ai-chip" type="button" data-m="' + k + '">' + MODES[k].em + ' ' + MODES[k].label + '</button>';
        }).join('') +
      '</div>' +
      '<div class="ai-out" data-out>문서를 열어 두고 위 버튼을 누르면 결과가 여기에 나옵니다.<br>키 없이도 <b>📝 요약</b>은 이 기기에서 바로 됩니다.</div>' +
      '<div class="ai-acts">' +
        '<button class="ai-mini" type="button" data-a="copy">📋 복사</button>' +
        '<button class="ai-mini" type="button" data-a="apply" hidden>↩ 문서에 적용</button>' +
        '<button class="ai-mini ghost" type="button" data-a="undo" hidden>되돌리기</button>' +
      '</div>';
    document.body.appendChild(el);
    panelEl = el;

    var out = el.querySelector('[data-out]');
    var sub = el.querySelector('[data-sub]');
    var keyInput = el.querySelector('[data-k]');
    keyInput.value = key();
    sub.textContent = key() ? 'Gemini 키 연결됨' : '키 없이 요약 가능';

    var lastResult = '';
    var undoText = null;

    function say(html) { out.innerHTML = html; }

    function run(mode) {
      var text = '';
      try { text = String((opts.getText && opts.getText()) || ''); } catch (e) {}
      text = text.replace(/\n{3,}/g, '\n\n').trim();
      if (text.replace(/\s/g, '').length < 8) {
        say('요약할 글이 없습니다. 문서를 먼저 열어 주세요.');
        return;
      }
      var cut = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n…(앞부분만 보냅니다)' : text;
      if (mode === 'summary' && !key()) {
        lastResult = localSummary(text);
        say('<pre class="ai-pre">' + esc(lastResult) + '</pre>');
        el.querySelector('[data-a="copy"]').hidden = false;
        return;
      }
      if (!key()) {
        say('이 기능은 무료 Gemini 키가 필요합니다.<br>위 칸에 키를 넣고 <b>저장</b>을 누르거나, 키 없이 <b>📝 요약</b>을 눌러 주세요.<br><span class="ai-dim">키 발급: aistudio.google.com → Get API key (무료)</span>');
        return;
      }
      say('<span class="ai-spin"></span> AI가 ' + MODES[mode].label + ' 중… (문서 ' + cut.length + '자)');
      gemini(MODES[mode].prompt(cut)).then(function (res) {
        lastResult = res;
        say('<pre class="ai-pre">' + esc(res) + '</pre>');
        el.querySelector('[data-a="copy"]').hidden = false;
        if (opts.applyText) el.querySelector('[data-a="apply"]').hidden = false;
      }).catch(function (err) {
        if (err && err.message === 'NO_KEY') {
          say('키가 비어 있습니다.');
          return;
        }
        say('<span class="ai-err">' + esc(err && err.message ? err.message : 'AI를 쓰지 못했습니다') + '</span>');
      });
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a],[data-m]');
      if (!b) return;
      var a = b.getAttribute('data-a');
      var m = b.getAttribute('data-m');
      if (m) { run(m); return; }
      if (a === 'close') { closePanel(); return; }
      if (a === 'savekey') {
        setKey(keyInput.value.trim());
        sub.textContent = key() ? 'Gemini 키 연결됨' : '키 없이 요약 가능';
        say(key() ? '키를 저장했습니다. 이제 다듬기·번역도 됩니다.' : '키를 지웠습니다. 요약만 쓸 수 있습니다.');
        return;
      }
      if (a === 'helpkey') {
        say('무료 키 발급 방법<br>1) <b>aistudio.google.com</b> 접속 (구글 계정)<br>2) 왼쪽 <b>Get API key</b> → <b>Create API key</b><br>3) 만든 키(AIza… 로 시작)를 복사해 위 칸에 붙여넣고 <b>저장</b><br><br>키는 이 브라우저에만 저장되고, 문서는 구글 Gemini 로만 전송됩니다. 민감한 문서는 키 없이 요약을 쓰세요.');
        return;
      }
      if (a === 'copy') {
        if (!lastResult) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lastResult).then(function () { say('<span class="ai-ok">복사했습니다.</span><pre class="ai-pre">' + esc(lastResult) + '</pre>'); })
            .catch(function () { say('<span class="ai-err">복사하지 못했습니다. 길게 눌러 선택해 주세요.</span><pre class="ai-pre">' + esc(lastResult) + '</pre>'); });
        }
        return;
      }
      if (a === 'apply') {
        if (!lastResult || !opts.applyText) return;
        try {
          undoText = opts.getText ? String(opts.getText() || '') : null;
          opts.applyText(lastResult);
          el.querySelector('[data-a="undo"]').hidden = false;
          say('<span class="ai-ok">문서에 적용했습니다.</span> 필요하면 <b>되돌리기</b>를 누르세요.<pre class="ai-pre">' + esc(lastResult) + '</pre>');
        } catch (err) {
          say('<span class="ai-err">문서에 적용하지 못했습니다: ' + esc(err && err.message ? err.message : '') + '</span>');
        }
        return;
      }
      if (a === 'undo') {
        if (undoText == null && !opts.undo) return;
        try {
          if (opts.undo) opts.undo();
          else if (opts.applyText) opts.applyText(undoText);
          say('되돌렸습니다.');
        } catch (err) {}
        undoText = null;
        el.querySelector('[data-a="undo"]').hidden = true;
      }
    });

    return el;
  }

  global.AIDoc = {
    open: openPanel,
    close: closePanel,
    hasKey: function () { return !!key(); },
    localSummary: localSummary
  };
})(window);
