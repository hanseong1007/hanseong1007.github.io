/* ============================================================================
   app.js — AI 보이스노트 (녹음 목록 · 녹음/받아쓰기 · 북마크 · AI 정리 · 내보내기)
   ========================================================================== */
(function (g) {
  'use strict';

  var VERSION = '1.1.0';
  var AI_LS = 'vn.aiMode';
  var RATE_LS = 'vn.rate';

  var NOTES = null;        /* 목록 캐시 */
  var cur = null;          /* 열려 있는 녹음 */
  var dirty = {};          /* 미저장 표시 */
  var saveTimer = null;

  function $(s, r) { return U.$(s, r); }
  function $$(s, r) { return U.$$(s, r); }

  /* ── 저장소 ─────────────────────────────────────────────────────────── */
  function listNotes(force) {
    if (NOTES && !force) return Promise.resolve(NOTES);
    return DB.all('notes').then(function (arr) {
      arr = (arr || []).filter(function (n) { return n && !n.deleted; });
      arr.sort(function (a, b) {
        var A = a.updatedAt || a.createdAt || a.date || '';
        var B = b.updatedAt || b.createdAt || b.date || '';
        return B.localeCompare(A);
      });
      NOTES = arr;
      return arr;
    });
  }

  function saveNote(note, now) {
    if (!note) return Promise.resolve();
    if (!note.title) {
      var first = String(note.text || '').split('\n').map(function (l) { return l.trim(); })
        .filter(function (l) { return l; })[0] || '';
      if (first) note.title = first.slice(0, 24) + (first.length > 24 ? '…' : '');
    }
    note.updatedAt = new Date().toISOString();
    NOTES = null;
    return DB.put('notes', note.id, note).then(function () { stamp(note); });
  }

  function stamp(note) {
    if (cur && note && cur.id === note.id) markSaved('저장했습니다 ' + hms());
  }

  function autosave() {
    if (!cur) return;
    markSaved('저장 중…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveNote(cur).then(function () { markSaved('저장했습니다 ' + hms()); });
    }, 500);
  }

  /* 화면을 떠나기 전에 밀린 저장을 바로 끝낸다 */
  function flushSave() {
    clearTimeout(saveTimer);
    if (!cur) return;
    var n = cur;
    saveNote(n);
  }

  function hms() {
    var d = new Date();
    return U.pad(d.getHours()) + ':' + U.pad(d.getMinutes()) + ':' + U.pad(d.getSeconds());
  }

  function markSaved(t) {
    var el = $('#nSaved');
    if (el) el.textContent = t;
  }

  function delNote(id) {
    return DB.del('notes', id).then(function () {
      return DB.del('media', 'audio:' + id);
    }).then(function () {
      NOTES = null;
      if (cur && cur.id === id) cur = null;
    });
  }

  /* ── 목록 화면 ──────────────────────────────────────────────────────── */
  function listView() {
    if (Rec.isRecording()) Rec.stop();
    flushSave();
    Rec.unbind(true);
    if (g.Pen && g.Pen.unbind) g.Pen.unbind();
    cur = null;
    setTab('list');
    var v = $('#view');
    v.innerHTML =
      '<h2 class="title">녹음 목록 <span class="n" id="nCount"></span></h2>' +
      '<div class="searchbox"><input class="input" id="q" placeholder="🔍 제목 · 받아쓴 글 · 북마크로 찾기" autocomplete="off"></div>' +
      '<div id="listBody"><div class="empty"><div class="big">⏳</div>불러오는 중…</div></div>';

    var q = '';
    function draw() {
      listNotes(true).then(function (arr) {
        var n = $('#nCount');
        if (n) n.textContent = arr.length ? arr.length + '개' : '';
        var body = $('#listBody');
        if (!body) return;
        var low = q.toLowerCase();
        var res = !low ? arr : arr.filter(function (it) {
          var hay = ((it.title || '') + ' ' + (it.text || '') + ' ' + (it.date || '') + ' ' +
            (it.bookmarks || []).map(function (b) { return b.memo || ''; }).join(' ')).toLowerCase();
          return hay.indexOf(low) >= 0;
        });
        if (!arr.length) {
          body.innerHTML = '<div class="empty"><div class="big">🎙️</div>' +
            '<b>아직 녹음이 없습니다</b><p class="small">아래 <b>＋ 새 녹음</b>을 눌러 바로 시작하세요.<br>' +
            '받아쓰기 · 북마크 · AI 정리까지 한 화면에서 됩니다.</p>' +
            '<button class="btn" id="emptyNew" style="margin-top:10px">➕ 새 녹음 시작</button></div>';
          var b = $('#emptyNew'); if (b) b.onclick = function () { newRecording(); };
          return;
        }
        if (!res.length) {
          body.innerHTML = '<div class="empty"><div class="big">🔍</div>‘' + U.esc(q) + '’ 로 찾은 녹음이 없습니다.</div>';
          return;
        }
        var groups = {}, order = [];
        res.forEach(function (it) {
          var k = it.date || U.dayKey(it.createdAt) || '';
          if (!groups[k]) { groups[k] = []; order.push(k); }
          groups[k].push(it);
        });
        body.innerHTML = order.map(function (k) {
          return '<div class="daygroup">' + U.esc(U.fmtDay(k)) + '</div><div class="list">' +
            groups[k].map(function (it) {
              var dur = it.audio && it.audio.dur ? Clova.fmtClock(it.audio.dur) : '';
              var chars = (it.text || '').trim().length;
              var bms = (it.bookmarks || []).length;
              var badges = '';
              if (dur) badges += '<span class="badge au">🎙 ' + dur + '</span>';
              if (chars) badges += '<span class="badge">✍️ ' + chars.toLocaleString('ko-KR') + '자</span>';
              if (bms) badges += '<span class="badge bm">🔖 ' + bms + '</span>';
              var ink = (it.pages || []).reduce(function (a, p) { return a + ((p && p.s) ? p.s.length : 0); }, 0);
              if (ink) badges += '<span class="badge pn">🖊 ' + (it.pages || []).length + '쪽</span>';
              if (it.ai && it.ai.text) badges += '<span class="badge ai">✨ AI</span>';
              var prev = (it.text || '').trim().split('\n').filter(function (l) { return l; })[0] || '아직 받아쓴 글이 없습니다';
              return '<div class="item" data-id="' + U.esc(it.id) + '">' +
                '<div class="ico">' + (it.audio ? '🎙️' : '📝') + '</div>' +
                '<div class="body"><div class="t">' + U.esc(it.title || '(제목 없음)') + '</div>' +
                '<div class="s">' + U.esc(U.fmtTime(it.createdAt || it.updatedAt)) + ' · ' + U.esc(prev.slice(0, 46)) + '</div>' +
                '<div class="badges">' + badges + '</div></div><span class="muted">›</span></div>';
            }).join('') + '</div>';
        }).join('');
        $$('.item', body).forEach(function (el) {
          el.onclick = function () { openRec(el.getAttribute('data-id')); };
        });
      });
    }
    $('#q').addEventListener('input', U.debounce(function () { q = this.value.trim(); draw(); }, 180));
    draw();
  }

  /* ── 녹음 화면 ──────────────────────────────────────────────────────── */
  function newRecording() {
    listNotes(true).then(function (arr) {
      var n = newNote(arr.length + 1);
      DB.put('notes', n.id, n).then(function () { NOTES = null; openRec(n.id); });
    });
  }

  function newNote(seq) {
    var d = new Date();
    var title = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 녹음';
    return {
      id: U.uid('v_'),
      title: title,
      date: U.today(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      text: '', bookmarks: [], audio: null, ai: null
    };
  }

  function openRec(id) {
    var target = '#/rec/' + id;
    setTab('rec');
    if (location.hash === target) { loadRec(id); return; }
    location.hash = target;
  }

  function loadRec(id) {
    setTab('rec');
    DB.get('notes', id).then(function (n) {
      if (!n) { U.toast('녹음을 찾을 수 없습니다'); location.hash = '#/list'; return; }
      cur = n;
      renderRec(n);
    });
  }

  function renderRec(n) {
    var v = $('#view');
    v.innerHTML =
      '<div class="rec-head">' +
      '<input class="input" id="nTitle" placeholder="제목 (예: 주일 설교 · 12월 회의)" value="' + U.esc(n.title || '') + '">' +
      '<button class="kb-mini" id="nMore" title="더보기">⋯</button>' +
      '</div>' +

      '<div class="card">' +
      '<div class="modes" role="radiogroup" aria-label="녹음 방식">' +
      '<button class="modebtn" data-mode="rec">🎙 녹음만</button>' +
      '<button class="modebtn" data-mode="stt">📝 받아쓰기만</button>' +
      '<button class="modebtn" data-mode="listen">🔁 들으며 받아쓰기</button>' +
      '</div>' +
      '<div class="hint" id="recHint"></div>' +
      '<div class="rec-status" id="recStatus" hidden><span class="dot"></span><span id="recStatusTxt"></span>' +
      '<span class="lvl" id="recLvl" hidden><i></i></span></div>' +
      '<div class="live" id="recLive"></div>' +
      '<div class="rec-attach" id="recAttach" hidden>' +
      '<span class="tiny" id="recAttachInfo">📝 아직 노트에 글이 없습니다</span>' +
      '<span class="ra-btns">' +
      '<button class="kb-mini" id="recAttachPush">📝 노트에 넣기</button>' +
      '<button class="kb-mini" id="recAttachSee">👀 보기</button></span>' +
      '</div>' +
      '<div class="recbar">' +
      '<button class="recbtn" id="recPlay" aria-label="시작">●</button>' +
      '<div class="clock" id="recClock">0:00</div>' +
      '<div class="grow tiny muted">' + (Rec.caps().stt ? '말한 것을 글로 적고, 필요한 곳에 🔖 북마크를 찍으세요.' : '이 기기에서는 받아쓰기를 쓸 수 없습니다.') + '</div>' +
      '</div>' +
      '<div class="bm-bar">' +
      '<button class="btn sm bm-add" id="recBm">🔖 북마크</button>' +
      '<span class="tiny muted" id="recBmAt">0:00</span>' +
      '<span class="grow"></span>' +
      '<button class="kb-mini" id="quickFix">✍️ 교정</button>' +
      '<button class="kb-mini" id="quickPara">¶ 문단</button>' +
      '</div>' +
      '<div class="bm-edit" id="recBmEdit" hidden>' +
      '<span class="t" id="recBmT">0:00</span>' +
      '<input class="input" id="recBmMemo" placeholder="한 줄 메모 (비워도 됩니다)" maxlength="90">' +
      '<button class="btn sm" id="recBmSave">저장</button>' +
      '<button class="kb-mini" id="recBmCancel">취소</button></div>' +
      '<div class="bm-list" id="recBms"></div>' +
      '</div>' +

      '<div class="player" id="player" hidden>' +
      '<div class="prow">' +
      '<button class="play" id="pPlay" aria-label="재생">▶</button>' +
      '<button class="kb-mini" id="pBack">−10초</button>' +
      '<button class="kb-mini" id="pFwd">+10초</button>' +
      '<span class="time" id="pTime">0:00 / 0:00</span>' +
      '<div class="rates">' +
      [0.8, 1, 1.2, 1.5, 2].map(function (r) {
        return '<button class="kb-mini rate" data-rate="' + r + '">' + r.toFixed(1) + 'x</button>';
      }).join('') +
      '</div></div>' +
      '<input type="range" class="seek" id="pSeek" min="0" max="1000" value="0" aria-label="재생 위치">' +
      '<div class="prow" style="margin-top:5px">' +
      '<button class="kb-mini" id="pDict">🔁 들으며 받아쓰기</button>' +
      '<button class="kb-mini" id="pDown">⬇ 녹음 파일 저장</button>' +
      '<span class="grow"></span><span class="tiny muted" id="pInfo"></span></div>' +
      '</div>' +

      '<div class="card" id="nCard">' +
      '<h3>✍️ 받아쓴 글</h3>' +
      '<textarea class="editor-ta" id="nText" placeholder="받아쓰기 결과가 여기에 쌓입니다. 직접 고쳐 쓸 수도 있습니다.">' + U.esc(n.text || '') + '</textarea>' +
      '<div class="foot"><span class="tiny muted" id="nCount">' + (n.text || '').trim().length.toLocaleString('ko-KR') + '자</span>' +
      '<span class="grow"></span><span class="tiny muted" id="nSaved">자동 저장</span></div>' +
      '<div class="tools">' +
      '<button class="kb-mini" id="tFix">✍️ 용어 교정</button>' +
      '<button class="kb-mini" id="tPara">¶ 문단 정리</button>' +
      '<button class="kb-mini" id="tCopy">📋 복사</button>' +
      '<button class="kb-mini" id="tTxt">⬇ .txt 저장</button>' +
      '<button class="kb-mini" id="tShare">🔗 공유</button>' +
      '</div></div>' +

      penCardHtml() +

      aiCardHtml(n) +

      '<div style="height:8px"></div>';

    /* 제목 */
    $('#nTitle').addEventListener('input', function () {
      cur.title = this.value; autosave();
    });
    $('#nMore').onclick = moreSheet;

    /* 본문 */
    var ta = $('#nText');
    ta.addEventListener('input', function () {
      cur.text = this.value;
      $('#nCount').textContent = this.value.trim().length.toLocaleString('ko-KR') + '자';
      syncPenText();
      autosave();
    });

    /* 도구 */
    $('#tFix').onclick = function () { fixText('terms'); };
    $('#tPara').onclick = function () { fixText('para'); };
    $('#quickFix').onclick = function () { fixText('terms'); };
    $('#quickPara').onclick = function () { fixText('para'); };
    $('#tCopy').onclick = function () {
      Clova.copy(cur.text || '').then(function (ok) { U.toast(ok ? '받아쓴 글을 복사했습니다' : '복사하지 못했습니다'); });
    };
    $('#tTxt').onclick = exportTxt;
    $('#tShare').onclick = shareNote;

    wireAi(n);

    /* 녹음 엔진 연결 */
    Rec.bind(n, {
      /* nl=true  → 새 줄(문단)로 시작
         nl=false → 빈칸으로 이어 붙인다(짧은 호흡·재연결 사이의 이어짐)
         replaceOld → 방금 넣은 토막을 더 긴 문장으로 바꿔 끼운다 */
      onText: function (txt, nl, replaceOld) {
        var curText = cur.text || '';
        if (replaceOld) {
          var i = curText.lastIndexOf(replaceOld);
          cur.text = (i >= 0 && i === curText.length - replaceOld.length)
            ? curText.slice(0, i) + txt
            : curText + (curText ? ' ' : '') + txt;
        } else {
          var sep = !curText ? '' : (nl === false ? ' ' : '\n');
          cur.text = curText + sep + txt;
        }
        var t = $('#nText');
        if (t) {
          t.value = cur.text;
          var box = t;
          box.scrollTop = box.scrollHeight;
        }
        var c = $('#nCount');
        if (c) c.textContent = cur.text.trim().length.toLocaleString('ko-KR') + '자';
        if (g.Pen && g.Pen.refreshText) g.Pen.refreshText();
        autosave();
      },
      onSave: function () { saveNote(cur).then(function () { markSaved('저장했습니다 ' + hms()); }); },
      onSee: scrollTextCard,
      onState: function () {}
    });

    /* 손글씨 필기 (쪽 추가 · 상하 이동) */
    if (g.Pen && g.Pen.bind) {
      g.Pen.bind(n, {
        onSave: function () { autosave(); }
      });
    }

    var savedRate = +(localStorage.getItem(RATE_LS) || 1);
    var rb = $('.rate[data-rate="' + savedRate + '"]');
    if (rb) {
      $$('.rate').forEach(function (x) { x.classList.toggle('on', x === rb); });
    } else {
      $$('.rate').forEach(function (x) { x.classList.toggle('on', +x.getAttribute('data-rate') === 1); });
    }
    $$('.rate').forEach(function (x) {
      x.addEventListener('click', function () {
        try { localStorage.setItem(RATE_LS, x.getAttribute('data-rate')); } catch (e) {}
      });
    });
    if (!n._savedOnce) { n._savedOnce = 1; }
  }

  /* ── 손글씨 필기 카드 ────────────────────────────────────────────────── */
  function penCardHtml() {
    return '<div class="card" id="penCard">' +
      '<div class="row"><h3 style="margin:0">🖊 손글씨 필기</h3><span class="grow"></span>' +
      '<span class="tiny muted" id="penPageLabel">1쪽 · 손글씨</span></div>' +
      '<div class="txt-note" id="penTxtNote">' +
      '<div class="txt-note-head"><span class="ttl">📝 받아쓴 글</span>' +
      '<span class="tiny muted" id="penTxtCount">0자</span><span class="grow"></span>' +
      '<button class="kb-mini" id="penTxtFold">접기</button></div>' +
      '<div class="txt-note-body" id="penTxtBody"></div>' +
      '<button class="linkbtn tiny mt8" id="penTxtGo">✍️ 받아쓴 글 쓰러 가기 ↑</button>' +
      '</div>' +
      '<div class="pen-tools">' +
      '<button class="kb-mini on" id="penPen" title="펜으로 쓰기">🖊 펜</button>' +
      '<button class="kb-mini" id="penErase" title="지우개">🩹 지우개</button>' +
      '<button class="kb-mini" id="penUndo" title="되돌리기" disabled>↶ 되돌리기</button>' +
      '<button class="kb-mini" id="penUp" title="위로">▲</button>' +
      '<button class="kb-mini" id="penDown" title="아래로">▼</button>' +
      '<button class="kb-mini" id="penPan" title="한 손가락으로 위아래 이동">✋ 이동</button>' +
      '</div>' +
      '<div class="pen-hint">두 손가락으로 위아래로 밀면 쪽이 넘어갑니다. [✋ 이동]을 켜도 됩니다.</div>' +
      '<div class="pen-pages" id="penPages"></div>' +
      '<div class="page-foot" id="penFoot">' +
      '<button class="kb-mini" id="penPrev">‹ 이전 쪽</button>' +
      '<span class="tiny muted" id="penPageNow">1 / 1</span>' +
      '<button class="kb-mini" id="penNext">다음 쪽 ›</button>' +
      '</div>' +
      '<button class="add-page-big" id="penAddPage">＋ 새 페이지 추가</button>' +
      '</div>';
  }

  function syncPenText() { if (g.Pen && g.Pen.refreshText) g.Pen.refreshText(); }

  function scrollTextCard() {
    var card = $('#nCard');
    if (!card) return;
    card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
  }

  /* ── 교정 · 문단 ─────────────────────────────────────────────────────── */
  function fixText(what) {
    if (!cur) return;
    var src = cur.text || '';
    if (!src.trim()) { U.toast('먼저 받아쓰기나 글이 있어야 합니다'); return; }
    var out, msg;
    if (what === 'terms') {
      var r = Clova.fixTerms(src);
      if (!r.count) { U.toast('고칠 낱말을 찾지 못했습니다 (이미 바른 표기입니다)'); return; }
      out = r.text;
      msg = '낱말 ' + r.count + '곳을 바르게 고칩니다.\n\n' +
        r.hits.slice(0, 6).map(function (h) { return '· ' + h.pair + ' (' + h.n + ')'; }).join('\n') +
        (r.hits.length > 6 ? '\n· …외 ' + (r.hits.length - 6) + '가지' : '') + '\n\n글을 바꿀까요?';
    } else {
      out = Clova.tidy(src);
      if (out === src) { U.toast('이미 문단이 잘 나뉘어 있습니다'); return; }
      msg = '끊긴 줄을 잇고 3문장씩 문단으로 나눕니다.\n\n글을 바꿀까요?';
    }
    if (!confirm(msg)) return;
    cur.text = out;
    var t = $('#nText');
    if (t) t.value = out;
    var c = $('#nCount');
    if (c) c.textContent = out.trim().length.toLocaleString('ko-KR') + '자';
    syncPenText();
    autosave();
    U.toast(what === 'terms' ? '✍️ 낱말을 바르게 고쳤습니다' : '¶ 문단을 정리했습니다');
  }

  /* ── AI 정리 ────────────────────────────────────────────────────────── */
  function aiMode() {
    try { return localStorage.getItem(AI_LS) || 'memo'; } catch (e) { return 'memo'; }
  }
  function aiCardHtml(n) {
    var mode = aiMode();
    var has = Clova.hasKey();
    return '<div class="card" id="aiCard">' +
      '<div class="row"><h3 style="margin:0">✨ AI 정리</h3><span class="grow"></span>' +
      '<span class="tiny ' + (has ? 'ai-keyon' : 'muted') + '" style="margin:0">' +
      (has ? '키 있음 · ' + U.esc(Clova.maskKey()) : '무료 키 없음') + '</span></div>' +
      '<div class="ai-modes" role="radiogroup" aria-label="AI 정리 용도">' +
      ['meeting', 'sermon', 'lecture', 'memo'].map(function (k) {
        var m = Clova.MODES[k];
        return '<button class="ai-mode' + (k === mode ? ' on' : '') + '" data-ai="' + k + '" role="radio" aria-checked="' + (k === mode) + '" title="' + U.esc(m.desc) + '">' + m.icon + ' ' + U.esc(m.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="tiny muted" id="aiHint">' + U.esc(Clova.modeInfo(mode).name) + ' 형식으로 정리합니다. ' +
      (has ? '단추 한 번으로 이 기기에서 만듭니다.' : '키가 없으면 프롬프트를 복사해 무료 웹에 붙여넣습니다.') + '</div>' +
      '<div class="tools">' +
      '<button class="btn sm" id="aiRun">✨ AI 정리</button>' +
      '<button class="btn sm line" id="aiChat">🌐 ChatGPT로</button>' +
      '<button class="btn sm line" id="aiGem">🌐 Gemini로</button>' +
      '</div>' +
      (has ? '' : '<div class="mt8"><button class="linkbtn tiny" id="aikey">🔑 Gemini 무료 키 넣기 (설정)</button></div>') +
      '<div class="ai-out" id="aiOut" hidden></div>' +
      '</div>';
  }

  function wireAi() {
    $$('.ai-mode').forEach(function (b) {
      b.onclick = function () {
        var m = b.getAttribute('data-ai');
        try { localStorage.setItem(AI_LS, m); } catch (e) {}
        $$('.ai-mode').forEach(function (x) { x.classList.toggle('on', x === b); });
        var h = $('#aiHint');
        if (h) h.innerHTML = U.esc(Clova.modeInfo(m).name) + ' 형식으로 정리합니다.';
      };
  });
    var goKey = $('#aikey');
    if (goKey) goKey.onclick = function () { location.hash = '#/set'; };
    $('#aiChat').onclick = function () { sendOut('chatgpt'); };
    $('#aiGem').onclick = function () { sendOut('gemini'); };
    $('#aiRun').onclick = runAi;
    if (cur && cur.ai && cur.ai.text) {
      paintAi(cur.ai.text, cur.ai.mode, cur.ai.model, false);
    }
  }

  function sendOut(which) {
    if (!cur || !String(cur.text || '').trim()) { U.toast('먼저 받아쓰기나 글을 적어 주세요'); return; }
    Clova.sendTo(which, cur.text, aiMode()).then(function (r) {
      U.toast(r.ok ? r.site + ' 창을 열었습니다. 붙여넣기만 누르세요' : '프롬프트를 복사하지 못했습니다');
    });
  }

  function paintAi(txt, mode, model, fresh) {
    var out = $('#aiOut');
    if (!out) return;
    out.hidden = false;
    out.innerHTML = '<div class="ai-head"><b>✨ AI 정리 결과</b><span class="tiny muted">' +
      U.esc(Clova.modeInfo(mode).name) + (model ? ' · ' + U.esc(model) : '') +
      (fresh ? ' · ' + U.fmtTime(new Date().toISOString()) : '') + '</span></div>' +
      '<div class="ai-body">' + Clova.renderHtml(txt) + '</div>' +
      '<div class="tools"><button class="kb-mini" id="aiCopy">📋 복사</button>' +
      '<button class="kb-mini" id="aiAppend">✍️ 글 끝에 넣기</button>' +
      '<button class="kb-mini" id="aiReplace">↺ 글을 AI 정리로 바꾸기</button></div>';
    $('#aiCopy').onclick = function () {
      Clova.copy(txt).then(function (ok) { U.toast(ok ? 'AI 정리를 복사했습니다' : '복사하지 못했습니다'); });
    };
    $('#aiAppend').onclick = function () {
      cur.text = (cur.text || '') + Clova.block(txt, mode);
      var t = $('#nText'); if (t) t.value = cur.text;
      syncPenText();
      autosave();
      U.toast('글 끝에 넣었습니다');
    };
    $('#aiReplace').onclick = function () {
      if (!confirm('받아쓴 글을 AI 정리 내용으로 바꿀까요? (원문은 사라집니다)')) return;
      cur.text = Clova.block(txt, mode).trim();
      var t = $('#nText'); if (t) t.value = cur.text;
      var c = $('#nCount'); if (c) c.textContent = cur.text.length.toLocaleString('ko-KR') + '자';
      syncPenText();
      autosave();
      U.toast('AI 정리로 바꿨습니다');
    };
  }

  function runAi() {
    if (!cur || !String(cur.text || '').trim()) { U.toast('먼저 받아쓰기나 글을 적어 주세요'); return; }
    var mode = aiMode();
    var out = $('#aiOut'), hint = $('#aiHint'), btn = $('#aiRun');
    if (!Clova.hasKey()) {
      if (hint) hint.textContent = 'Gemini 무료 키가 없습니다. 설정에서 키를 넣거나, 프롬프트를 복사해 Gemini 창에 붙여넣으세요.';
      sendOut('gemini');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 정리 중…'; }
    if (out) { out.hidden = false; out.innerHTML = '<div class="ai-wait">AI가 ' + U.esc(Clova.modeInfo(mode).name) + ' 형식으로 정리하고 있습니다…</div>'; }
    Clova.ai({
      text: cur.text, mode: mode,
      onTry: function (model) {
        if (out) out.innerHTML = '<div class="ai-wait">AI가 정리하고 있습니다… <span class="tiny">' + U.esc(model) + '</span></div>';
      }
    }).then(function (r) {
      if (btn) { btn.disabled = false; btn.textContent = '✨ AI 정리'; }
      if (!r.ok) {
        if (out) out.innerHTML = '<div class="tiny" style="color:#a12a2e;font-weight:700">' + U.esc(r.error || 'AI 정리에 실패했습니다') + '</div>' +
          '<button class="kb-mini" id="aiFb" style="margin-top:6px">그래도 ChatGPT로 보내기</button>';
        var fb = $('#aiFb');
        if (fb) fb.onclick = function () { sendOut('chatgpt'); };
        return;
      }
      cur.ai = { text: r.text, mode: mode, model: r.model, at: r.at };
      saveNote(cur);
      paintAi(r.text, mode, r.model, true);
      U.toast('✨ AI 정리를 만들었습니다');
    });
  }

  /* ── 내보내기 · 공유 · 지우기 ───────────────────────────────────────── */
  function noteMarkdown(n) {
    var lines = [];
    lines.push('# ' + (n.title || '녹음'));
    lines.push('');
    var meta = [];
    if (n.date) meta.push(n.date);
    if (n.audio && n.audio.dur) meta.push('녹음 ' + Clova.fmtClock(n.audio.dur));
    if ((n.bookmarks || []).length) meta.push('북마크 ' + n.bookmarks.length + '개');
    if (meta.length) lines.push('> ' + meta.join(' · '));
    lines.push('');
    if ((n.bookmarks || []).length) {
      lines.push('## 🔖 북마크');
      n.bookmarks.forEach(function (b) {
        lines.push('- ' + Clova.fmtClock(b.t) + (b.memo ? ' — ' + b.memo : ''));
      });
      lines.push('');
    }
    lines.push('## ✍️ 받아쓴 글');
    lines.push('');
    lines.push((n.text || '').trim() || '(내용 없음)');
    var inkPages = (n.pages || []).filter(function (p) { return p && p.s && p.s.length; });
    if (inkPages.length) {
      lines.push('');
      lines.push('## 🖊 손글씨 ' + (n.pages || []).length + '쪽');
      lines.push('');
      lines.push('(손글씨 그림은 앱 안에서만 보입니다 — 이 글에는 옮기지 않았습니다)');
    }
    return lines.join('\n');
  }

  function exportTxt() {
    if (!cur) return;
    var name = U.fileNameSafe((cur.title || '녹음') + (cur.date ? '_' + cur.date : '')) + '.txt';
    U.saveText(noteMarkdown(cur), name);
    saveNote(cur);
    U.toast('텍스트 파일로 저장했습니다');
  }

  function shareNote() {
    if (!cur) return;
    var text = noteMarkdown(cur);
    U.share({ title: cur.title || '녹음', text: text }).then(function (r) {
      if (r === 'copy') U.toast('공유 창이 없어 글을 복사했습니다');
      else if (r === 'fail') U.toast('공유하지 못했습니다');
      else if (r === 'app') U.toast('공유 창을 열었습니다');
    });
  }

  function moreSheet() {
    if (!cur) return;
    U.sheet('<h3>녹음 관리</h3>' +
      '<div class="list">' +
      '<button class="btn line block" id="mShare">🔗 공유 (글 전체)</button>' +
      '<button class="btn line block" id="mTxt">⬇ 텍스트(.txt) 저장</button>' +
      (cur.audio ? '<button class="btn line block" id="mAudio">🎧 녹음 파일 저장</button>' : '') +
      '<button class="btn line block" id="mDup">📄 복사본 만들기</button>' +
      '</div>' +
      '<div class="mt12"><button class="btn block" id="mDel" style="background:#e5484d;border-color:#e5484d">🗑 이 녹음 지우기</button></div>' +
      '<div class="center mt8"><button class="linkbtn" id="mClose">닫기</button></div>' +
      '<p class="tiny muted mt12">녹음 소리는 이 기기에만 저장됩니다. 다른 기기로 옮기려면 위 「녹음 파일 저장」으로 파일을 내려받아 보내세요.</p>');
    $('#mClose').onclick = U.closeSheet;
    $('#mShare').onclick = function () { U.closeSheet(); shareNote(); };
    $('#mTxt').onclick = function () { U.closeSheet(); exportTxt(); };
    var ma = $('#mAudio');
    if (ma) ma.onclick = function () {
      U.closeSheet();
      var btn = $('#pDown');
      if (btn) { btn.click(); return; }
      U.toast('녹음 파일을 준비하는 중입니다');
    };
    $('#mDup').onclick = function () {
      U.closeSheet();
      var copy = JSON.parse(JSON.stringify(cur));
      copy.id = U.uid('v_');
      copy.title = (cur.title || '녹음') + ' (복사)';
      copy.createdAt = new Date().toISOString();
      copy.bookmarks = [];
      copy.audio = null;
      copy.ai = null;
      DB.put('notes', copy.id, copy).then(function () {
        NOTES = null;
        U.toast('복사본을 만들었습니다 (소리·북마크 제외)');
        openRec(copy.id);
      });
    };
    $('#mDel').onclick = function () {
      if (!confirm('이 녹음과 받아쓴 글, 소리 파일을 지울까요?\n지우면 되돌릴 수 없습니다.')) return;
      var id = cur.id;
      delNote(id).then(function () {
        U.closeSheet();
        U.toast('녹음을 지웠습니다');
        location.hash = '#/list';
      });
    };
  }

  /* ── 설정 ───────────────────────────────────────────────────────────── */
  function setView() {
    if (Rec.isRecording()) Rec.stop();
    flushSave();
    Rec.unbind(true);
    if (g.Pen && g.Pen.unbind) g.Pen.unbind();
    cur = null;
    setTab('set');
    var has = Clova.hasKey();
    var mode = aiMode();
    var v = $('#view');
    v.innerHTML =
      '<h2 class="title">설정</h2>' +

      '<div class="card"><h3>✨ AI 정리 (Gemini 무료 키)</h3>' +
      '<div class="small muted">키를 넣으면 ✨ AI 정리 한 번으로 회의록·강의·설교·일반 메모를 앱 안에서 만듭니다.<br>' +
      'AI 스튜디오에서 새로 발급되는 <b>AQ.…</b> 키와 예전 <b>AIza…</b> 키 모두 됩니다.<br>' +
      '키는 <b>이 기기 브라우저에만</b> 저장되고, 서버·코드·공유 링크에는 들어가지 않습니다.</div>' +
      '<div class="field mt8"><label>Google Gemini API 키</label>' +
      '<input class="input" id="sKey" type="password" autocomplete="off" spellcheck="false" placeholder="' + U.esc(Clova.KEY_HINT) + '" value="' + U.esc(Clova.getKey()) + '"></div>' +
      '<div class="row"><button class="btn sm grow" id="sKeySave">키 저장</button>' +
      '<button class="btn sm line" id="sKeyDel">지우기</button></div>' +
      '<div class="tiny mt8" id="sKeyMsg">' + (has ? '저장됨: ' + U.esc(Clova.maskKey()) : '아직 키가 없습니다 — 없이도 무료 웹 보내기는 됩니다') + '</div>' +
      '<div class="mt8"><a class="linkbtn tiny" href="' + Clova.KEY_URL + '" target="_blank" rel="noopener">🔑 무료 키 발급 (aistudio.google.com/apikey)</a></div>' +
      '<div class="tiny muted mt8">구글 AI 스튜디오 <b>무료 등급</b>으로 개인 사용할 수 있습니다. 무료 한도가 넘으면 잠시 뒤·다음 날 다시 됩니다.<br>' +
      '키는 휴대폰 안에만 두시고, 남에게 보여 주거나 화면을 캡처해 공유하지 마세요.</div></div>' +

      '<div class="card"><h3>기본 AI 정리 용도</h3>' +
      '<div class="ai-modes" id="sModes">' +
      ['meeting', 'sermon', 'lecture', 'memo'].map(function (k) {
        var m = Clova.MODES[k];
        return '<button class="ai-mode' + (k === mode ? ' on' : '') + '" data-ai="' + k + '">' + m.icon + ' ' + U.esc(m.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="tiny muted" id="sModeDesc">' + U.esc(Clova.modeInfo(mode).desc) + '</div></div>' +

      '<div class="card"><h3>이 기기 저장소</h3>' +
      '<div class="small" id="sStorage">확인 중…</div>' +
      '<div class="row mt8"><button class="btn sm line grow" id="sPersist">지우지 않도록 고정</button></div>' +
      '<div class="tiny muted mt8">녹음 파일과 받아쓴 글은 이 브라우저(IndexedDB)에만 있습니다. 브라우저 기록을 지우면 함께 사라지니, 중요한 녹음은 .txt·녹음 파일로 내려받아 두세요.</div></div>' +

      '<div class="card"><h3>앱 정보</h3>' +
      '<div class="small muted" style="line-height:1.7">AI 보이스노트 v' + VERSION + '<br>' +
      '받아쓰기: 브라우저·기기의 음성인식(무료) · AI 정리: Google Gemini 무료 등급(선택)<br>' +
      '녹음·받아쓰기는 서버로 보내지 않습니다. AI 정리를 켤 때만 받아쓴 글이 구글에 전송됩니다.<br>' +
      '설교·회의·강의·일상 메모 어디에나 쓰세요.</div>' +
      '<div class="small muted" style="line-height:1.75;margin-top:8px;border-top:1px solid var(--line);padding-top:8px">' +
      '· <b>📝 받아쓰기 → 노트</b> — 확정된 말은 「받아쓴 글」에 바로 들어가고, 아직 안 들어간 마지막 말은 <b>[📝 노트에 넣기]</b>로 붙입니다.<br>' +
      '· <b>🖊 손글씨</b> — 손으로 쓰거나 밑줄을 긋고, <b>＋ 새 페이지 추가</b>로 쪽을 더합니다. 두 손가락·✋ 이동·▲▼로 위아래로 넘깁니다.<br>' +
      '· <b>앱(APK)은 새로 받지 않아도 됩니다</b> — 앱을 완전히 껐다 켜면 최신 웹앱이 그대로 열립니다.</div>' +
      '<button class="btn ghost block mt8" id="sInstall">📲 홈 화면에 앱으로 추가</button>' +
      '<a class="btn line block mt8" href="apk/voice-note-1.0.0.apk" download="AI-보이스노트-1.0.0.apk">📱 안드로이드 앱(APK) 내려받기</a></div>';

    $('#sKeySave').onclick = function () {
      var k = Clova.normKey($('#sKey').value || '');
      if (!k) { U.toast('키를 붙여넣어 주세요'); return; }
      if (!Clova.looksLikeKey(k)) { U.toast('키 모양이 아닙니다. AQ.… 또는 AIza… 로 시작하는 값을 넣어 주세요'); return; }
      Clova.setKey(k);
      $('#sKey').value = Clova.getKey();
      $('#sKeyMsg').textContent = '저장됨: ' + Clova.maskKey() + ' · 이 기기에만 저장됩니다';
      U.toast('Gemini 키를 이 기기에 저장했습니다');
    };
    $('#sKeyDel').onclick = function () {
      Clova.setKey('');
      $('#sKey').value = '';
      $('#sKeyMsg').textContent = '키를 지웠습니다 — 무료 웹 보내기는 그대로 쓸 수 있습니다';
    };
    $$('#sModes .ai-mode').forEach(function (b) {
      b.onclick = function () {
        var m = b.getAttribute('data-ai');
        try { localStorage.setItem(AI_LS, m); } catch (e) {}
        $$('#sModes .ai-mode').forEach(function (x) { x.classList.toggle('on', x === b); });
        $('#sModeDesc').textContent = Clova.modeInfo(m).desc;
      };
    });
    DB.storage().then(function (s) {
      var el = $('#sStorage');
      if (!el) return;
      if (!s) { el.textContent = '브라우저가 저장 공간 정보를 알려 주지 않습니다.'; return; }
      var mb = function (n) { return (n / 1024 / 1024).toFixed(1) + 'MB'; };
      el.innerHTML = '쓰는 중 <b>' + mb(s.usage || 0) + '</b> / 이 앱에 허용된 양 ' + (s.quota ? mb(s.quota) : '알 수 없음');
    });
    $('#sPersist').onclick = function () {
      DB.persist().then(function (ok) {
        U.toast(ok ? '저장 공간을 고정했습니다 — 브라우저가 함부로 지우지 않습니다' : '이 브라우저는 고정을 허용하지 않습니다(홈 화면 앱으로 설치하면 더 안전합니다)');
      });
    };
    $('#sInstall').onclick = function () {
      if (g.__vnInstallPrompt) { g.__vnInstallPrompt.prompt(); return; }
      U.sheet('<h3>홈 화면에 앱으로 추가</h3>' +
        '<p class="small">크롬(안드로이드): 오른쪽 위 <b>⋮</b> → <b>홈 화면에 추가</b><br>' +
        '삼성 인터넷: 아래 <b>≡</b> → <b>홈 화면에 추가</b><br>' +
        '아이폰 사파리: <b>공유</b> → <b>홈 화면에 추가</b></p>' +
        '<p class="tiny muted">전용 안드로이드 앱(APK)으로 설치하면 음성인식·파일 저장이 더 매끄럽습니다.</p>' +
        '<button class="btn block mt8" id="iClose">알겠습니다</button>');
      $('#iClose').onclick = U.closeSheet;
    };
  }

  /* ── 탭 · 라우팅 ─────────────────────────────────────────────────────── */
  function setTab(t) {
    $$('.tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === t); });
  }

  function route() {
    var h = (location.hash || '#/list').replace(/^#/, '');
    if (h.indexOf('/rec/') === 0) {
      var id = h.slice(5);
      if (!cur || cur.id !== id) loadRec(id);
      else setTab('rec');
      return;
    }
    if (h === '/set') { setView(); return; }
    listView();
  }

  function boot() {
    $$('.tab').forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute('data-tab');
        if (t === 'new') { newRecording(); return; }
        var target = t === 'set' ? '#/set' : '#/list';
        if (location.hash !== target) location.hash = target;
        else route();
      };
    });
    $('#btnGoSet').onclick = function () { location.hash = '#/set'; };
    $('#btnBack').onclick = function () { history.back(); };
    $('#sheet').addEventListener('click', function (e) {
      if (e.target.id === 'sheet') U.closeSheet();
    });
    window.addEventListener('hashchange', route);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && cur) saveNote(cur);
    });
    window.addEventListener('beforeunload', function () { if (cur) saveNote(cur); });
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      g.__vnInstallPrompt = e;
    });
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    DB.persist().catch(function () {});
    route();
  }

  document.addEventListener('DOMContentLoaded', boot);
  g.App = { route: route, version: VERSION };
})(window);
