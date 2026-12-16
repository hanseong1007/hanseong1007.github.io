/* ============================================================
   AI PPT 스튜디오 — ui.js
   · 1단계 입력 → 2단계 개요(목차) 편집 → 3단계 슬라이드 편집기
   · 보관함(검색·복제·삭제), 설정(AI 키·구글 시트 동기화·백업)
   ============================================================ */
(function (global) {
  'use strict';
  var AP = global.AP, E = AP.Engine, R = AP.Render, $ = AP.$, $$ = AP.$$, esc = AP.esc;
  var THUMB_W = 150;
  var VARIANTS = ['', 'inv', 'band', 'mono', 'frame'];
  var VARIANT_NAME = { '': '기본', inv: '색 반전', band: '컬러 밴드', mono: '미니멀', frame: '프레임' };

  var UI = { step: 1, idx: 0, panelTab: 'edit', formStyle: 'proposal', formRatio: '16:9', fromDeckId: null, libQ: '' };
  var stagePtsTimer = null;
  var _dirtySet = [];
  var flushSave = AP.debounce(function () {
    _dirtySet.forEach(function (d) { d.updatedAt = Date.now(); AP.Lib.touch(d); });
    _dirtySet = [];
    AP.Sync.schedule();
  }, 300);
  function touch(deck) {
    if (!deck) return;
    if (_dirtySet.indexOf(deck) < 0) _dirtySet.push(deck);
    flushSave();
  }
  function curDeck() { return AP.Lib.active(); }
  function curSlide() {
    var d = curDeck(); if (!d || !d.slides.length) return null;
    UI.idx = Math.max(0, Math.min(UI.idx, d.slides.length - 1));
    return d.slides[UI.idx];
  }
  function deckCtx(deck) {
    return { topic: deck.meta.topic, core: E.topicCore(deck.meta.topic), aud: deck.meta.audience, style: deck.meta.style, kws: E.keywords((deck.meta.notes || '') + ' ' + deck.meta.topic, 6) };
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var toastTimer = null;
  function toast(msg, ms) {
    var el = $('#toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2300);
  }

  /* ══════════════ 1단계: 입력 폼 ══════════════ */
  function updateCount() { $('#fCountOut').textContent = ($('#fCount').value || 8) + '장'; }
  function setFormStyle(style) {
    UI.formStyle = style;
    $$('#fStyle .style-chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-style') === style); });
  }
  function setFormRatio(ratio) {
    UI.formRatio = ratio === '4:3' ? '4:3' : '16:9';
    $$('#fRatio button').forEach(function (b) {
      var on = b.getAttribute('data-ratio') === UI.formRatio;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  function fillForm(meta) {
    meta = meta || {};
    $('#fTopic').value = meta.topic || '';
    $('#fAudience').value = meta.audience || '';
    $('#fNotes').value = meta.notes || '';
    $('#fCount').value = AP.clamp(meta.count || 8, 5, 15); updateCount();
    setFormStyle(E.STYLES[meta.style] ? meta.style : 'proposal');
    setFormRatio(meta.ratio === '4:3' ? '4:3' : '16:9');
  }
  function resetForm() { fillForm({ topic: '', audience: '', notes: '', count: 8, style: 'proposal', ratio: '16:9' }); }
  function readFormMeta() {
    return {
      topic: $('#fTopic').value.replace(/\s+/g, ' ').trim(), audience: $('#fAudience').value.replace(/\s+/g, ' ').trim(),
      style: UI.formStyle, count: AP.clamp($('#fCount').value, 5, 15), ratio: UI.formRatio,
      notes: $('#fNotes').value, brandName: ''
    };
  }
  function openStep1(deckId) {
    UI.fromDeckId = null;
    var d = deckId ? AP.Lib.get(deckId) : null;
    if (d) { UI.fromDeckId = d.id; fillForm(d.meta); } else { resetForm(); }
    openStep(1);
  }
  function applyExample(key) {
    var ex = E.EXAMPLES[key]; if (!ex) return;
    UI.fromDeckId = null;
    fillForm(ex);
    $$('#exRow .ex-chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-ex') === key); });
    toast('예시를 채웠어요 — ✨ 개요 만들기를 눌러 보세요');
    $('#btnMake').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function showBusy(title, steps) {
    var el = document.createElement('div');
    el.className = 'busy'; el.id = 'busyOverlay';
    el.innerHTML = '<div class="busy-card"><h4>' + esc(title) + '</h4>' + steps.map(function (n, i) {
      return '<div class="busy-step" data-i="' + i + '"><i>' + (i + 1) + '</i><span>' + esc(n) + '</span></div>';
    }).join('') + '</div>';
    document.body.appendChild(el);
    return {
      setStep: function (k) {
        $$('.busy-step', el).forEach(function (r) {
          var i = Number(r.getAttribute('data-i'));
          r.className = 'busy-step' + (i < k ? ' done' : i === k ? ' on' : '');
          if (i < k) r.querySelector('i').textContent = '✓';
        });
      },
      close: function () { try { el.remove(); } catch (e) {} }
    };
  }

  function newDeckWith(meta, slides) {
    var now = Date.now();
    var style = E.STYLES[meta.style] ? meta.style : 'proposal';
    return {
      id: AP.uid('dk'), title: meta.topic, createdAt: now, updatedAt: now, meta: meta,
      theme: E.STYLES[style].theme, custom: { brand: '', bg: '', font: '' }, slides: slides, step: 2
    };
  }

  async function onMake() {
    var meta = readFormMeta();
    if (!meta.topic) { toast('발표 주제를 먼저 적어 주세요'); $('#fTopic').focus(); return; }
    var useAi = E.aiReady();
    var b = showBusy(useAi ? 'AI가 발표 개요를 만들고 있어요' : '발표 개요를 만들고 있어요', ['주제·메모 분석', '핵심 포인트 정리', '장별 레이아웃 배치']);
    b.setStep(0); await sleep(170); b.setStep(1); await sleep(190); b.setStep(2);
    var t0 = Date.now(), slides = null, aiErr = null;
    if (useAi) {
      try { slides = await E.aiOutline(meta); }
      catch (err) { console.warn('AI 개요 실패', err); aiErr = err; }
    }
    if (!slides) {
      slides = E.smartOutline(meta);
      if (!useAi) { var w = 560 - (Date.now() - t0); if (w > 0) await sleep(w); }
    }
    b.close();
    var deck, existing = UI.fromDeckId ? AP.Lib.get(UI.fromDeckId) : null;
    if (existing) {
      var oldStyle = existing.meta.style;
      existing.meta = Object.assign({}, existing.meta, meta, { brandName: existing.meta.brandName || '' });
      existing.slides = slides.map(function (s) { return AP.normalizeSlide(s); });
      existing.title = meta.topic; existing.step = 2; existing.updatedAt = Date.now();
      var hasCustom = existing.custom && (existing.custom.brand || existing.custom.bg || existing.custom.font);
      if (oldStyle !== meta.style && !hasCustom) existing.theme = E.STYLES[meta.style].theme;
      AP.Lib.touch(existing); AP.Lib.setActive(existing.id);
      deck = existing;
      await AP.Store.saveNow();
    } else {
      deck = AP.Lib.add(newDeckWith(meta, slides.map(function (s) { return AP.normalizeSlide(s); })));
      await AP.Store.saveNow();
    }
    UI.fromDeckId = null; UI.idx = 0;
    AP.Sync.schedule();
    if (aiErr) toast('AI 연결이 안 돼 무료 엔진으로 만들었어요');
    else toast(useAi ? '✨ AI로 발표 개요를 만들었어요' : '✨ 개요 ' + deck.slides.length + '장을 만들었어요');
    openStep(2);
  }

  function renderRecent() {
    var decks = AP.Lib.all().slice(0, 4);
    var card = $('#recentCard'), list = $('#recentList');
    if (!decks.length) { card.hidden = true; return; }
    card.hidden = false;
    list.innerHTML = decks.map(function (d) {
      var t = AP.getTheme(d.theme);
      return '<button type="button" class="recent-item" data-id="' + d.id + '"><span class="sw" style="background:linear-gradient(135deg,' + t.bg + ',' + t.bg2 + ')"></span><span><b>' + esc(d.title) + '</b><small>' + d.slides.length + '장 · ' + esc(AP.timeAgo(d.updatedAt)) + '</small></span></button>';
    }).join('');
  }

  /* ══════════════ 2단계: 개요 ══════════════ */
  function outlineHint(s) {
    if (s.layout === 'compare') return '⚖️ 앞줄 → 왼쪽, 뒷줄 → 오른쪽으로 나눠 보여요. (디자인 단계에서 제목·칸을 더 고칠 수 있어요)';
    if (s.layout === 'cards') return '🃏 한 줄이 카드 한 장 — ‘제목: 설명’ 꼴이면 제목과 설명으로 나뉘어요. (최대 4장)';
    if (s.layout === 'table') return '📊 한 줄이 한 행 — 칸은 | 로 나눠요. 첫 줄은 열 머리글이에요.';
    if (s.layout === 'timeline') return '🛣️ 한 줄이 한 단계 — ‘1단계 제목: 설명’ 꼴로 쓰면 단계 이름이 따로 붙어요.';
    if (s.layout === 'toc') return '📑 목차 항목을 한 줄에 하나씩. 제목 줄을 바꾸면 목차는 자동으로 채워져요.';
    if (s.layout === 'cover') return '🎬 표지 — 제목은 발표 주제, 핵심 포인트 첫 줄은 부제로 쓰여요.';
    if (s.layout === 'closing') return '🙏 마무리 — 한 줄에 하나씩 강조 문구로 보여요.';
    return '';
  }
  function renderOutline() {
    var d = curDeck(); if (!d || !d.slides.length) return openStep1(null);
    d.meta.count = d.slides.length;
    var st = E.STYLES[d.meta.style] || E.STYLES.proposal;
    $('#v2Meta').innerHTML = [
      '<span class="hi">🎯 ' + esc(st.name) + '</span>',
      '<span>📐 ' + esc(d.meta.ratio) + '</span>',
      '<span>🖼 ' + d.slides.length + '장</span>',
      '<span>' + (d.meta.notes && d.meta.notes.trim() ? '📝 메모 ' + E.parseNotes(d.meta.notes).sentences.length + '문장 반영' : '📝 메모 없음 — 기본 구성') + '</span>',
      d.meta.audience ? '<span>👥 ' + esc(d.meta.audience) + '</span>' : ''
    ].join('');
    $('#outlineList').innerHTML = d.slides.map(function (s, i) {
      var hint = outlineHint(s);
      return '<div class="o-item" data-i="' + i + '">' +
        '<div class="o-head"><span class="o-num">' + AP.pad(i + 1) + '</span>' +
        '<select class="o-layout" data-i="' + i + '" aria-label="' + (i + 1) + '번 장 레이아웃">' +
        E.LAYOUTS.map(function (l) { return '<option value="' + l.id + '"' + (l.id === s.layout ? ' selected' : '') + '>' + l.icon + ' ' + esc(l.name) + '</option>'; }).join('') +
        '</select><div class="o-tools">' +
        '<button type="button" data-act="up" data-i="' + i + '" title="위로"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" data-act="down" data-i="' + i + '" title="아래로"' + (i === d.slides.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button type="button" data-act="del" data-i="' + i + '" title="삭제">🗑</button></div></div>' +
        '<input class="o-title" data-i="' + i + '" value="' + esc(s.title) + '" placeholder="장 제목" maxlength="80">' +
        '<textarea class="o-points" data-i="' + i + '" rows="' + Math.max(2, Math.min(9, (s.points || []).length + 1)) + '" placeholder="핵심 포인트를 한 줄에 하나씩">' + esc((s.points || []).join('\n')) + '</textarea>' +
        (hint ? '<div class="o-extra">' + hint + '</div>' : '') +
        '</div>';
    }).join('');
    autoGrowOutline();
  }
  function autoGrowOutline() {
    $$('#outlineList .o-points').forEach(function (t) {
      t.style.height = 'auto';
      t.style.height = Math.min(260, Math.max(58, t.scrollHeight + 4)) + 'px';
    });
  }
  function addOutlineSlide() {
    var d = curDeck(); if (!d) return;
    var ns = AP.normalizeSlide({ id: AP.uid('sl'), layout: 'bullets', title: '새 장', points: ['내용을 입력해 주세요'], _painted: false });
    var at = (d.slides.length && d.slides[d.slides.length - 1].layout === 'closing') ? d.slides.length - 1 : d.slides.length;
    d.slides.splice(at, 0, ns);
    touch(d); renderOutline();
    var items = $$('#outlineList .o-item');
    var el = items[at];
    if (el) {
      el.classList.add('flash');
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var inp = el.querySelector('.o-title'); if (inp) { inp.focus(); inp.select(); }
    }
  }
  function toDesign() {
    var d = curDeck(); if (!d) return;
    if (!d.slides.length) { toast('장이 없어요. 장을 먼저 추가해 주세요'); return; }
    E.composeDeck(d); UI.idx = Math.min(UI.idx || 0, d.slides.length - 1);
    AP.Lib.touch(d); AP.Store.saveNow(); AP.Sync.schedule();
    openStep(3);
  }

  /* ══════════════ 3단계: 편집기 ══════════════ */
  function fitStage() {
    var d = curDeck(); if (!d || UI.step !== 3) return;
    var box = $('#stageBox'), host = $('#stageHost'); if (!box || !host) return;
    var sw = d.meta.ratio === '4:3' ? 960 : 1280, sh = 720;
    var w = box.clientWidth; if (!w) return;
    var sc = w / sw;
    box.style.height = Math.round(sh * sc) + 'px';
    host.style.width = sw + 'px'; host.style.height = sh + 'px';
    host.style.transform = 'scale(' + sc + ')';
  }
  function renderStage() {
    var d = curDeck(); if (!d) return;
    var s = d.slides[UI.idx]; if (!s) return;
    var th = AP.resolveTheme(d);
    $('#stageHost').innerHTML = R.slideHTML(s, d, { editable: true, index: UI.idx, total: d.slides.length, theme: th });
    fitStage();
  }
  function renderThumbs() {
    var d = curDeck(); if (!d) return;
    var th = AP.resolveTheme(d);
    var sw = d.meta.ratio === '4:3' ? 960 : 1280, sc = THUMB_W / sw;
    var host = $('#edThumbs');
    host.innerHTML = d.slides.map(function (s, i) {
      return '<button type="button" class="thumb' + (i === UI.idx ? ' on' : '') + '" data-i="' + i + '" aria-label="' + (i + 1) + '번 장">' +
        '<span class="tn">' + (i + 1) + '</span><div class="thumb-fit" style="--sw:' + sw + 'px;--sh:720px;--sc:' + sc + '">' +
        R.slideHTML(s, d, { editable: false, index: i, total: d.slides.length, theme: th }) + '</div></button>';
    }).join('') + '<button type="button" class="thumb-add" data-act="add" title="장 추가" aria-label="장 추가">＋</button>';
    var on = host.querySelector('.thumb.on');
    if (on && host.scrollWidth > host.clientWidth + 4 && window.innerWidth < 860) {
      try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {}
    }
  }
  function tableToText(t) {
    t = t || {};
    return [(t.head || []).join(' | ')].concat((t.rows || []).map(function (r) { return r.join(' | '); })).join('\n');
  }
  function parseLines(v) { return String(v || '').split('\n').map(function (x) { return x.trim(); }); }
  function parseTableText(v) {
    var lines = String(v || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) return { head: [], rows: [] };
    function split(l) { return l.split(/\s*[|｜]\s*/).map(function (x) { return x.trim(); }); }
    var head = split(lines[0]), rows = lines.slice(1).map(split);
    var cols = head.length || 1;
    rows.forEach(function (r) { cols = Math.max(cols, r.length); });
    function pad(a) { a = a.slice(0, cols); while (a.length < cols) a.push(''); return a; }
    return { head: pad(head), rows: rows.map(pad) };
  }
  function syncPointsFromLayout(s) {
    if (!s) return;
    if (['compare', 'cards', 'table', 'timeline'].indexOf(s.layout) >= 0) s.points = E.pointsFromLayout(s);
  }
  function renderPanel() {
    var d = curDeck(); if (!d) return;
    var s = d.slides[UI.idx]; if (!s) return;
    var h = '<div class="layout-chips">' + E.LAYOUTS.map(function (l) {
      return '<button type="button" class="lchip' + (s.layout === l.id ? ' on' : '') + '" data-act="layout" data-layout="' + l.id + '">' + l.icon + ' ' + esc(l.name) + '</button>';
    }).join('') + '</div>';
    function pf(label, inner, hint) { return '<div class="pf"><label>' + label + '</label>' + inner + (hint ? '<div class="pf-hint">' + hint + '</div>' : '') + '</div>'; }
    function txt(path, val, ph) { return '<input type="text" data-f="' + path + '" data-kind="text" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '">'; }
    h += pf('장 제목', txt('title', s.title, '제목'));
    if (s.layout === 'cover') {
      h += pf('윗줄 (작은 글씨)', txt('eyebrow', s.eyebrow, '제안서 · 2026'));
      h += pf('부제 / 대상·목적', txt('subtitle', s.subtitle, '대상·목적을 한 줄로'));
      h += pf('아래줄 (발표자·브랜드)', txt('footer', s.footer, '예) 덕신교회'));
    } else if (s.layout === 'closing') {
      h += pf('윗줄', txt('eyebrow', s.eyebrow, 'THANK YOU'));
      h += pf('인사말 부제', txt('subtitle', s.subtitle, '한 줄 인사'));
      h += pf('강조 문구 (한 줄에 하나)', '<textarea data-f="points" data-kind="lines" rows="3" placeholder="한 줄에 하나씩">' + esc((s.points || []).join('\n')) + '</textarea>');
    } else if (s.layout === 'summary' || s.layout === 'bullets' || s.layout === 'toc') {
      h += pf('부제 (선택)', txt('subtitle', s.subtitle, '부제 (선택)'));
      var hint = s.layout === 'toc' ? '한 줄에 목차 항목 하나씩.' : '한 줄에 포인트 하나. ‘제목: 설명’ 꼴이면 제목(굵게)–설명으로 나뉘어 보여요.';
      h += pf('핵심 포인트 (한 줄에 하나)', '<textarea data-f="points" data-kind="lines" rows="6" placeholder="한 줄에 하나씩">' + esc((s.points || []).join('\n')) + '</textarea>', hint);
    } else if (s.layout === 'compare') {
      h += pf('부제 (선택)', txt('subtitle', s.subtitle, '부제 (선택)'));
      h += '<div class="pf-grid2"><div class="pf"><label>왼쪽 제목</label><input type="text" data-f="compare.lt" data-kind="text" value="' + esc(s.compare.lt) + '" placeholder="기존 방식"></div>' +
        '<div class="pf"><label>오른쪽 제목</label><input type="text" data-f="compare.rt" data-kind="text" value="' + esc(s.compare.rt) + '" placeholder="제안 방식"></div></div>';
      h += pf('왼쪽 항목 (한 줄에 하나)', '<textarea data-f="compare.li" data-kind="ci-lines" data-side="li" rows="4">' + esc((s.compare.li || []).join('\n')) + '</textarea>');
      h += pf('오른쪽 항목 (한 줄에 하나)', '<textarea data-f="compare.ri" data-kind="ci-lines" data-side="ri" rows="4">' + esc((s.compare.ri || []).join('\n')) + '</textarea>');
    } else if (s.layout === 'cards') {
      h += pf('부제 (선택)', txt('subtitle', s.subtitle, '부제 (선택)'));
      h += (s.cards || []).map(function (c, i) {
        return '<div class="sub-card"><div class="sub-card-head"><span>카드 ' + (i + 1) + '</span><button type="button" data-act="del-card" data-i="' + i + '">삭제</button></div>' +
          '<div class="pf"><input type="text" data-f="cards.' + i + '.h" data-kind="text" value="' + esc(c.h) + '" placeholder="카드 제목"></div>' +
          '<div class="pf" style="margin-bottom:0"><textarea data-f="cards.' + i + '.b" data-kind="text" rows="2" placeholder="설명">' + esc(c.b) + '</textarea></div></div>';
      }).join('');
      h += '<button type="button" class="add-row" data-act="add-card">＋ 카드 추가</button>';
    } else if (s.layout === 'table') {
      h += pf('부제 (선택)', txt('subtitle', s.subtitle, '부제 (선택)'));
      h += pf('표 내용', '<textarea data-f="table" data-kind="table" rows="7" placeholder="구분 | 내용 | 비고">' + esc(tableToText(s.table)) + '</textarea>', '첫 줄이 머리글(열 제목), 다음 줄부터 한 줄에 한 행. 칸은 | 로 나눠요.');
    } else if (s.layout === 'timeline') {
      h += pf('부제 (선택)', txt('subtitle', s.subtitle, '부제 (선택)'));
      h += (s.steps || []).map(function (st, i) {
        return '<div class="sub-card"><div class="sub-card-head"><span>단계 ' + (i + 1) + '</span><button type="button" data-act="del-step" data-i="' + i + '">삭제</button></div>' +
          '<div class="pf"><input type="text" data-f="steps.' + i + '.k" data-kind="text" value="' + esc(st.k) + '" placeholder="1단계 / 1분기"></div>' +
          '<div class="pf"><input type="text" data-f="steps.' + i + '.h" data-kind="text" value="' + esc(st.h) + '" placeholder="단계 제목"></div>' +
          '<div class="pf" style="margin-bottom:0"><textarea data-f="steps.' + i + '.b" data-kind="text" rows="2" placeholder="설명">' + esc(st.b) + '</textarea></div></div>';
      }).join('');
      h += '<button type="button" class="add-row" data-act="add-step">＋ 단계 추가</button>';
    }
    h += pf('발표자 메모 (선택)', '<textarea data-f="notes" data-kind="notes" rows="2" placeholder="PPTX 발표자 노트에 들어가요">' + esc(s.notes || '') + '</textarea>');
    $('#panelEdit').innerHTML = h;
  }
  function renderThemePanel() {
    var d = curDeck(); if (!d) return;
    var base = AP.getTheme(d.theme);
    var h = '<div class="theme-grid">' + AP.THEMES.map(function (t) {
      return '<button type="button" class="tcard' + (d.theme === t.id ? ' on' : '') + '" data-theme="' + t.id + '">' +
        '<div class="tsw" style="background:linear-gradient(135deg,' + t.bg + ',' + t.bg2 + ')"><i style="background:' + t.accent + '"></i><i style="background:' + t.ink + '"></i></div>' +
        '<span class="tname">' + esc(t.name) + '</span></button>';
    }).join('') + '</div>';
    h += '<div class="color-row">' +
      '<label class="color-box"><input type="color" id="cBrand" value="' + (AP.normHex(d.custom.brand) || base.accent) + '"><span>브랜드 컬러</span></label>' +
      '<label class="color-box"><input type="color" id="cBg" value="' + (AP.normHex(d.custom.bg) || base.bg) + '"><span>배경 색</span></label></div>';
    h += '<div class="pf"><label>글꼴</label><select id="cFont"><option value="">테마 기본 글꼴</option>' +
      Object.keys(AP.FONTS).map(function (k) { return '<option value="' + k + '"' + (d.custom.font === k ? ' selected' : '') + '>' + esc(AP.FONTS[k].name) + '</option>'; }).join('') + '</select></div>';
    h += '<button type="button" class="btn sm" id="btnThemeReset" style="width:100%">↺ 테마 기본값으로 되돌리기</button>';
    h += '<p class="pf-hint" style="margin-top:8px">테마를 바꾸면 브랜드 컬러·배경·글꼴 커스텀은 초기화돼요. 바꾼 테마는 모든 장에 바로 적용됩니다.</p>';
    $('#panelTheme').innerHTML = h;
  }
  function renderEditor() {
    var d = curDeck(); if (!d) return;
    if (!d.slides.length) { openStep(1, null); return; }
    UI.idx = Math.max(0, Math.min(UI.idx, d.slides.length - 1));
    var dt = $('#deckTitle');
    if (document.activeElement !== dt) dt.value = d.title;
    $('#edCount').textContent = (UI.idx + 1) + ' / ' + d.slides.length;
    $('#navPos').textContent = (UI.idx + 1) + ' / ' + d.slides.length;
    renderThumbs(); renderStage(); renderPanel(); renderThemePanel();
    $('#btnPrev').disabled = UI.idx === 0;
    $('#btnNext').disabled = UI.idx === d.slides.length - 1;
    $('#panelEdit').hidden = UI.panelTab !== 'edit';
    $('#panelTheme').hidden = UI.panelTab !== 'theme';
    $$('#panelTabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === UI.panelTab); });
  }
  var refreshStageSoon = AP.debounce(function () { if (UI.step === 3) renderStage(); }, 90);
  var refreshThumbsSoon = AP.debounce(function () { if (UI.step === 3) renderThumbs(); }, 200);

  function selectSlide(i) {
    var d = curDeck(); if (!d) return;
    UI.idx = Math.max(0, Math.min(i, d.slides.length - 1));
    renderEditor();
  }
  function addSlideAt(idx) {
    var d = curDeck(); if (!d) return;
    var ns = AP.normalizeSlide({ id: AP.uid('sl'), layout: 'bullets', title: '새 장', points: ['내용을 입력해 주세요'], _painted: false });
    var cur = d.slides[UI.idx];
    var at = idx != null ? idx : ((cur && cur.layout === 'closing') ? UI.idx : UI.idx + 1);
    d.slides.splice(at, 0, ns);
    UI.idx = at; touch(d); renderEditor(); toast('＋ 새 장을 추가했어요');
  }
  function dupSlide() {
    var d = curDeck(), s = curSlide(); if (!s) return;
    var copy = AP.normalizeSlide(JSON.parse(JSON.stringify(s)));
    copy.id = AP.uid('sl');
    d.slides.splice(UI.idx + 1, 0, copy);
    UI.idx = UI.idx + 1; touch(d); renderEditor(); toast('이 장을 복제했어요');
  }
  function delSlide() {
    var d = curDeck(); if (!d) return;
    if (d.slides.length <= 2) { toast('발표에는 두 장 이상이 필요해요'); return; }
    d.slides.splice(UI.idx, 1);
    UI.idx = Math.max(0, Math.min(UI.idx, d.slides.length - 1));
    touch(d); renderEditor(); toast('이 장을 삭제했어요');
  }
  function switchLayout(layout, opts) {
    opts = opts || {};
    var d = curDeck(), s = curSlide(); if (!s) return;
    if (s.layout === layout) { if (opts.close) $('#mRegen').hidden = true; return; }
    var titles = d.slides.filter(function (x) { return ['cover', 'toc', 'closing'].indexOf(x.layout) < 0; }).map(function (x) { return x.title; });
    var ctx = Object.assign(deckCtx(d), { titles: titles });
    var structural = ['compare', 'cards', 'table', 'timeline'].indexOf(s.layout) >= 0;
    var keep = structural ? E.pointsFromLayout(s) : (s.points || []);
    if (keep && keep.length) s.points = keep.slice();
    E.clearLayoutFields(s, layout);
    E.adaptLayout(s, layout, ctx);
    if (layout === 'cover' && (!s.eyebrow || s.eyebrow === 'THANK YOU')) s.eyebrow = E.eyebrowFor(deckCtx(d));
    s._painted = true; delete s._pointsDirty;
    touch(d);
    if (opts.close) $('#mRegen').hidden = true;
    renderEditor();
    toast('🔄 ' + E.LAYOUT_NAME[layout] + ' 레이아웃으로 바꿨어요');
  }
  function onMagic() {
    var d = curDeck(), s = curSlide(); if (!s) return;
    var i = VARIANTS.indexOf(s.variant || '');
    s.variant = VARIANTS[(i + 1) % VARIANTS.length];
    touch(d); renderStage(); renderThumbs();
    toast('✨ Magic 스타일: ' + VARIANT_NAME[s.variant]);
  }
  function openRegen() {
    var s = curSlide(); if (!s) return;
    $('#mRegen').hidden = false;
    $('#regenLayouts').innerHTML = E.LAYOUTS.map(function (l) {
      return '<button type="button" class="' + (l.id === s.layout ? 'on' : '') + '" data-rl="' + l.id + '"><span class="ri">' + l.icon + '</span>' + esc(l.name) + '</button>';
    }).join('');
  }
  async function onRewrite() {
    var d = curDeck(), s = curSlide(); if (!s) return;
    var btn = $('#btnRewriteText'); if (btn.disabled) return;
    var old = btn.textContent; btn.disabled = true; btn.textContent = '⏳ 쓰는 중…';
    var layout = s.layout, usedAi = false;
    try {
      if (E.aiReady() && layout !== 'cover' && layout !== 'closing') {
        try {
          var fresh = await E.aiRewriteSlide(d, s, layout);
          fresh.id = s.id; fresh.variant = s.variant; fresh._seed = (s._seed || 0) + 1; fresh._painted = true;
          d.slides[UI.idx] = fresh;
          usedAi = true;
        } catch (err) { console.warn('AI rewrite 실패', err); toast('AI 연결이 안 돼 내장 엔진으로 다시 썼어요'); }
      }
      if (!usedAi) E.rewriteSlide(d, s, { rewrite: true, layout: layout });
      touch(d); $('#mRegen').hidden = true; renderEditor();
      toast(usedAi ? '✨ AI로 이 장을 새로 썼어요' : '🎲 이 장을 새로 썼어요');
    } finally { btn.disabled = false; btn.textContent = old; }
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { a.remove(); } catch (e) {} try { URL.revokeObjectURL(url); } catch (e) {} }, 5000);
  }
  async function onPng() {
    var d = curDeck(), s = curSlide(); if (!s) return;
    var btn = $('#btnPng'); if (btn.disabled) return; btn.disabled = true;
    try {
      var blob = await R.slideToPngBlob(d, UI.idx);
      var name = AP.sanitizeFile(d.title) + '-' + AP.pad(UI.idx + 1) + '.png';
      downloadBlob(blob, name);
      toast('🖼 PNG로 저장했어요 — ' + name);
    } catch (e) { console.warn('PNG 실패', e); toast('PNG 저장을 못 했어요 — PDF·인쇄를 이용해 주세요'); }
    finally { btn.disabled = false; }
  }
  function onPrint() {
    var d = curDeck(); if (!d) return;
    R.buildPrint(d);
    setTimeout(function () { try { window.print(); } catch (e) {} }, 80);
  }
  async function onPptx() {
    var d = curDeck(); if (!d) return;
    var btn = $('#btnPptx'); if (btn.disabled) return;
    var old = btn.textContent; btn.disabled = true; btn.textContent = '⏳ PPTX 만드는 중…';
    try { var fn = await AP.Pptx.exportPptx(d); toast('⬇️ ' + fn + ' 내려받기 시작'); }
    catch (e) { console.warn('PPTX 실패', e); toast('PPTX를 만들지 못했어요: ' + (e && e.message ? e.message : e)); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  /* ══════════════ 보관함 ══════════════ */
  function openLib() { $('#mLib').hidden = false; UI.libQ = ''; $('#libSearch').value = ''; renderLib(); }
  function renderLib() {
    var q = (UI.libQ || '').trim().toLowerCase();
    var decks = AP.Lib.all().filter(function (d) {
      if (!q) return true;
      return (d.title + ' ' + (d.meta.topic || '') + ' ' + (d.meta.audience || '')).toLowerCase().indexOf(q) >= 0;
    });
    var host = $('#libList');
    if (!decks.length) {
      host.innerHTML = '<div class="lib-empty"><b>' + (q ? '검색 결과가 없어요' : '아직 보관한 발표가 없어요') + '</b>' + (q ? '다른 말로 찾아보세요.' : '주제를 넣고 첫 발표자료를 만들어 보세요!') + '</div>';
      return;
    }
    host.innerHTML = decks.map(function (d) {
      var t = AP.getTheme(d.theme), st = E.STYLES[d.meta.style] || E.STYLES.proposal;
      return '<div class="lib-item" data-id="' + d.id + '">' +
        '<div class="lsw" style="background:linear-gradient(135deg,' + t.bg + ',' + t.bg2 + ');color:' + t.ink + '">📊</div>' +
        '<div class="linfo"><b>' + esc(d.title) + '</b><small>' + d.slides.length + '장 · ' + esc(st.name) + ' · ' + esc(AP.timeAgo(d.updatedAt)) + (d.id === AP.Store.state.activeId ? ' · 현재' : '') + '</small></div>' +
        '<div class="lbtns"><button type="button" data-act="open">열기</button><button type="button" data-act="dup">복제</button><button type="button" data-act="del" class="del">삭제</button></div></div>';
    }).join('');
  }
  function openDeckById(id) {
    var d = AP.Lib.get(id); if (!d) return;
    AP.Lib.setActive(id); UI.idx = 0; UI.fromDeckId = null;
    closeModal('mLib');
    if (!d.slides.length) return openStep(1, id);
    if (d.step === 3) { if (!d.slides.some(function (s) { return s._painted; })) E.composeDeck(d); openStep(3); }
    else openStep(2);
  }

  /* ══════════════ 설정 ══════════════ */
  function openSettings() {
    var s = E.getSettings(), ai = s.ai;
    $$('input[name="aiProv"]').forEach(function (r) { r.checked = r.value === (ai.provider || 'gemini'); });
    $('#setAiKey').value = ai.key || '';
    $('#setAiModel').value = ai.model || '';
    $('#setAiOn').checked = !!ai.enabled;
    var msg = $('#aiMsg'); msg.textContent = ''; msg.className = 'set-msg';
    updateAiPlaceholders();
    var inf = AP.Sync.info();
    $('#setSyncUrl').value = inf.url || AP.Sync.DEFAULT_URL || '';
    $('#setSyncPw').value = '';
    $('#setSyncPw').placeholder = AP.Sync.isOn() ? '연결됨 — 바꾸려면 새 암호(6자 이상)' : '예) 발표2026';
    var sm = $('#syncMsg'); sm.textContent = ''; sm.className = 'set-msg';
    fillSyncInfo();
    $('#mSettings').hidden = false;
  }
  function updateAiPlaceholders() {
    var prov = ($$('input[name="aiProv"]').filter(function (r) { return r.checked; })[0] || { value: 'gemini' }).value;
    $('#setAiKey').placeholder = prov === 'openai' ? 'sk-…' : 'AIza… (Google AI Studio 무료 키)';
    var cur = $('#setAiModel').value;
    if (document.activeElement !== $('#setAiModel')) $('#setAiModel').placeholder = prov === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash';
  }
  function readAiForm() {
    var prov = ($$('input[name="aiProv"]').filter(function (r) { return r.checked; })[0] || { value: 'gemini' }).value;
    return { provider: prov, key: $('#setAiKey').value.trim(), model: $('#setAiModel').value.trim(), enabled: $('#setAiOn').checked };
  }
  function updateAiNote() {
    var el = $('#aiNote1'); if (!el) return;
    if (E.aiReady()) {
      var ai = E.getSettings().ai;
      el.innerHTML = '✨ <b>AI 사용 중</b> — ' + (ai.provider === 'openai' ? 'OpenAI' : 'Gemini') + (ai.model ? ' (' + esc(ai.model) + ')' : '') + '로 개요를 더 자연스럽게 만듭니다. ⚙ 설정에서 끌 수 있어요.';
    } else el.innerHTML = '무료 내장 엔진으로 바로 만들어요. ⚙ 설정에서 Gemini·OpenAI 키를 넣으면 AI가 문구를 더 다듬어 줍니다.';
  }
  function fillSyncInfo() {
    var inf = AP.Sync.info(), el = $('#syncInfo');
    if (AP.Sync.isOn()) el.textContent = '연결됨 · rev ' + (inf.rev || 0) + ' · 마지막 동기화 ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
    else el.textContent = '아직 연결하지 않았어요. 암호만 정하면 보관함이 폰·PC에서 이어집니다.';
  }
  function setMsg(id, text, cls) { var el = $(id); if (!el) return; el.textContent = text; el.className = 'set-msg' + (cls ? ' ' + cls : ''); }

  async function onAiTest() {
    var ai = readAiForm();
    if (!ai.key) { setMsg('#aiMsg', 'API 키를 먼저 넣어 주세요.', 'err'); return; }
    ai.enabled = true;
    var s = E.getSettings(); s.ai = ai; E.saveSettings(s);
    $('#setAiOn').checked = true;
    setMsg('#aiMsg', '연결 확인 중…', '');
    try {
      await E.aiCall('한국어로 {"ok":true,"msg":"연결 성공"} 형태의 JSON 하나만 출력하세요. 다른 말은 쓰지 마세요.');
      setMsg('#aiMsg', '✅ 연결 성공 — ' + (ai.provider === 'openai' ? 'OpenAI' : 'Gemini') + ' · AI를 사용할 수 있어요.', 'ok');
      updateAiNote();
    } catch (err) {
      ai.enabled = false; var s2 = E.getSettings(); s2.ai = ai; E.saveSettings(s2); $('#setAiOn').checked = false;
      setMsg('#aiMsg', '❌ ' + ((err && err.message) || '연결 실패'), 'err');
      updateAiNote();
    }
  }
  function onAiSave() {
    var ai = readAiForm();
    if (ai.enabled && !ai.key) { setMsg('#aiMsg', 'AI를 켜려면 API 키를 넣어 주세요.', 'err'); return; }
    var s = E.getSettings(); s.ai = ai; E.saveSettings(s);
    setMsg('#aiMsg', '✅ 저장했어요 — ' + (ai.enabled && ai.key ? 'AI 사용 중' : '무료 내장 엔진 사용'), 'ok');
    updateAiNote();
  }
  async function onSyncConnect() {
    var url = $('#setSyncUrl').value.trim() || AP.Sync.DEFAULT_URL;
    var pw = $('#setSyncPw').value.trim();
    if (!url) { setMsg('#syncMsg', 'Apps Script 주소를 넣어 주세요.', 'err'); return; }
    if (pw.length < 6) { setMsg('#syncMsg', '동기화 암호는 6자 이상으로 정해 주세요.', 'err'); return; }
    setMsg('#syncMsg', '연결하는 중…', '');
    try {
      await AP.Sync.connect(url, pw);
      AP.Sync.setDot('wait');
      var r = await AP.Sync.syncNow();
      AP.Sync.setDot('ok', r.at);
      $('#setSyncPw').value = ''; $('#setSyncPw').placeholder = '연결됨 — 바꾸려면 새 암호';
      setMsg('#syncMsg', '✅ 연결됐어요. 보관함 ' + r.decks + '개를 동기화했어요.', 'ok');
      fillSyncInfo(); refreshAfterSync();
    } catch (err) {
      AP.Sync.disconnect(); AP.Sync.setDot('');
      setMsg('#syncMsg', '❌ ' + ((err && err.message) || err), 'err');
      fillSyncInfo();
    }
  }
  async function onSyncNow() {
    if (!AP.Sync.isOn()) { setMsg('#syncMsg', '먼저 연결해 주세요.', 'err'); return; }
    setMsg('#syncMsg', '동기화 중…', ''); AP.Sync.setDot('wait');
    try {
      var r = await AP.Sync.syncNow();
      AP.Sync.setDot('ok', r.at);
      setMsg('#syncMsg', r.skipped ? '올릴 자료가 없어요.' : '☁️ 동기화 완료 — 보관함 ' + r.decks + '개 · rev ' + r.rev, 'ok');
      fillSyncInfo(); refreshAfterSync();
    } catch (e) { AP.Sync.setDot('off'); setMsg('#syncMsg', '❌ ' + ((e && e.message) || e), 'err'); }
  }
  function onSyncOff() {
    AP.Sync.disconnect(); AP.Sync.setDot('');
    $('#setSyncPw').value = ''; $('#setSyncPw').placeholder = '예) 발표2026';
    setMsg('#syncMsg', '연결을 해제했어요. (이 기기의 보관함은 그대로 남아 있어요)', 'ok');
    fillSyncInfo();
  }
  async function onCopyGs() {
    try {
      var text = await AP.Sync.loadScript();
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else throw new Error('클립보드를 쓸 수 없어요');
      toast('📋 동기화 코드를 복사했어요');
    } catch (e) { toast('복사하지 못했어요 — apps-script/ai-ppt-sync.gs 파일을 열어 주세요'); }
  }
  function onExportJson() {
    var st = AP.Store.state;
    var data = JSON.stringify({ app: 'ai-ppt', v: 1, at: Date.now(), decks: st.decks, tomb: st.tomb });
    var d = new Date();
    var name = 'AI-PPT-보관함-백업-' + d.getFullYear() + AP.pad(d.getMonth() + 1) + AP.pad(d.getDate()) + '.json';
    downloadBlob(new Blob([data], { type: 'application/json' }), name);
    toast('💾 JSON 백업을 저장했어요');
  }
  async function onImportJson(file) {
    try {
      var txt = await file.text();
      var j = JSON.parse(txt);
      var inc = { decks: Array.isArray(j.decks) ? j.decks : [], tomb: j.tomb || {} };
      if (!inc.decks.length) throw new Error('발표자료가 비어 있어요');
      var merged = AP.mergeStates(AP.Store.state, inc);
      AP.Store.state.decks = merged.decks; AP.Store.state.tomb = merged.tomb; AP.Store.state.updatedAt = Date.now();
      if (!AP.Store.state.decks.some(function (x) { return x.id === AP.Store.state.activeId; })) AP.Store.state.activeId = AP.Store.state.decks[0] ? AP.Store.state.decks[0].id : '';
      await AP.Store.saveNow(); AP.Sync.schedule();
      toast('📥 ' + inc.decks.length + '개 발표자료를 복원했어요');
      closeModal('mSettings'); refreshAfterSync();
    } catch (err) { toast('복원하지 못했어요: ' + ((err && err.message) || err)); }
  }
  async function onImportPptx(file) {
    toast('📥 PPT를 읽는 중…', 1200);
    try {
      var buf = await file.arrayBuffer();
      var data = await AP.Pptx.importPptx(buf);
      var deck = AP.Pptx.deckFromImport(data, file.name);
      var saved = AP.Lib.add(deck); touch(saved);
      await AP.Store.saveNow(); AP.Sync.schedule();
      UI.fromDeckId = null; UI.idx = 0;
      toast('📥 기존 PPT ' + saved.slides.length + '장을 불러왔어요 — 테마를 골라 새로 꾸며 보세요', 3000);
      openStep(2);
    } catch (err) { console.warn('PPT 불러오기 실패', err); toast('PPT를 불러오지 못했어요: ' + ((err && err.message) || err)); }
  }

  /* ══════════════ 단계 전환 ══════════════ */
  function openStep(n) {
    var d = curDeck();
    if (n === 2 && (!d || !d.slides.length)) n = 1;
    if (n === 3 && (!d || !d.slides.length)) n = 1;
    UI.step = n;
    $('#v1').hidden = n !== 1; $('#v2').hidden = n !== 2; $('#v3').hidden = n !== 3;
    $$('#stepBar .step').forEach(function (b) {
      var s = Number(b.getAttribute('data-step'));
      b.classList.toggle('on', s === n); b.classList.toggle('done', s < n);
      b.setAttribute('aria-current', s === n ? 'step' : 'false');
    });
    if (n === 1) renderRecent();
    if (n === 2) { var d2 = curDeck(); if (d2) { d2.step = 2; renderOutline(); } }
    if (n === 3) {
      var d3 = curDeck();
      if (!d3.slides.some(function (s) { return s._painted; })) E.composeDeck(d3);
      d3.step = 3;
      renderEditor();
      requestAnimationFrame(function () { fitStage(); });
    }
    try { window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' }); } catch (e) { window.scrollTo(0, 0); }
  }
  function closeModal(id) { var m = $('#' + id); if (m) m.hidden = true; }

  function isEditingField() {
    var ae = document.activeElement;
    return !!(ae && ae.closest && ae.closest('#stageHost, #panelEdit, #panelTheme, #outlineList, #deckTitle'));
  }
  function refreshAfterSync() {
    if (!$('#mLib').hidden) renderLib();
    if (!$('#mSettings').hidden) fillSyncInfo();
    if (UI.step === 1) { renderRecent(); return; }
    if (isEditingField()) return;
    var d = curDeck();
    if (UI.step === 2) { if (!d || !d.slides.length) return openStep(1, null); if ($('#v2').hidden === false) renderOutline(); }
    else if (UI.step === 3 && $('#v3').hidden === false) {
      if (!d) return openStep(1, null);
      if (!d.slides.some(function (s) { return s._painted; })) E.composeDeck(d);
      renderEditor();
    }
  }
  AP._onSyncApplied = refreshAfterSync;
  AP._onSyncAppliedSilent = function () {
    if (!$('#mLib').hidden) renderLib();
    if (!$('#mSettings').hidden) fillSyncInfo();
    if (UI.step === 1) renderRecent();
  };

  /* ══════════════ 이벤트 연결 ══════════════ */
  function bind() {
    /* 1단계 */
    $('#fCount').addEventListener('input', updateCount);
    $('#fRatio').addEventListener('click', function (e) { var b = e.target.closest('button[data-ratio]'); if (b) setFormRatio(b.getAttribute('data-ratio')); });
    $('#fStyle').addEventListener('click', function (e) { var b = e.target.closest('.style-chip'); if (b) setFormStyle(b.getAttribute('data-style')); });
    $('#exRow').addEventListener('click', function (e) { var b = e.target.closest('.ex-chip'); if (b) applyExample(b.getAttribute('data-ex')); });
    $('#btnMake').addEventListener('click', onMake);
    $('#fTopic').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); onMake(); } });
    $('#btnImport1').addEventListener('click', function () { $('#filePptx1').click(); });
    $('#filePptx1').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) onImportPptx(f); });
    $('#recentList').addEventListener('click', function (e) { var b = e.target.closest('.recent-item'); if (b) openDeckById(b.getAttribute('data-id')); });

    /* 2단계 */
    $('#btnBack1').addEventListener('click', function () { var d = curDeck(); openStep1(d ? d.id : null); });
    $('#btnToDesign').addEventListener('click', toDesign);
    $('#btnToDesign2').addEventListener('click', toDesign);
    $('#btnAddOutline').addEventListener('click', addOutlineSlide);
    var ol = $('#outlineList');
    ol.addEventListener('change', function (e) {
      var sel = e.target.closest('select.o-layout'); if (!sel) return;
      var d = curDeck(); if (!d) return;
      var i = Number(sel.getAttribute('data-i')); var s = d.slides[i]; if (!s) return;
      s.layout = sel.value; s._pointsDirty = true; s._painted = false;
      touch(d); renderOutline();
      var item = ol.querySelector('.o-item[data-i="' + i + '"]'); if (item) item.classList.add('flash');
    });
    ol.addEventListener('input', function (e) {
      var d = curDeck(); if (!d) return;
      var t = e.target;
      if (t.classList.contains('o-title')) {
        var i = Number(t.getAttribute('data-i')); var s = d.slides[i]; if (!s) return;
        s.title = t.value; touch(d);
      } else if (t.classList.contains('o-points')) {
        var j = Number(t.getAttribute('data-i')); var s2 = d.slides[j]; if (!s2) return;
        s2.points = parseLines(t.value); s2._pointsDirty = true; s2._painted = false;
        if (s2.layout === 'toc') s2._tocAuto = false;
        t.style.height = 'auto'; t.style.height = Math.min(260, Math.max(58, t.scrollHeight + 4)) + 'px';
        touch(d);
      }
    });
    ol.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]'); if (!btn) return;
      var d = curDeck(); if (!d) return;
      var i = Number(btn.getAttribute('data-i')), act = btn.getAttribute('data-act'), arr = d.slides;
      if (act === 'up' && i > 0) { var t = arr[i]; arr[i] = arr[i - 1]; arr[i - 1] = t; }
      else if (act === 'down' && i < arr.length - 1) { var t2 = arr[i]; arr[i] = arr[i + 1]; arr[i + 1] = t2; }
      else if (act === 'del') {
        if (arr.length <= 2) { toast('발표에는 두 장 이상이 필요해요'); return; }
        arr.splice(i, 1);
      } else return;
      touch(d); renderOutline();
      var ni = act === 'up' ? i - 1 : act === 'down' ? i + 1 : Math.min(i, arr.length - 1);
      var item = ol.querySelector('.o-item[data-i="' + ni + '"]'); if (item) { item.classList.add('flash'); if (act === 'del') item.scrollIntoView({ block: 'nearest' }); }
    });

    /* 3단계 상단 */
    $('#btnBack2').addEventListener('click', function () { var d = curDeck(); if (d) { d.step = 2; AP.Lib.touch(d); AP.Store.saveNow(); } openStep(2); });
    $('#deckTitle').addEventListener('input', function () {
      var d = curDeck(); if (!d) return;
      d.title = this.value.trim() || d.meta.topic || '발표';
      touch(d); refreshStageSoon(); refreshThumbsSoon();
    });
    $('#btnTheme').addEventListener('click', function () {
      UI.panelTab = 'theme'; renderEditor();
      $('#edPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('#panelTabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]'); if (!b) return;
      UI.panelTab = b.getAttribute('data-tab');
      $('#panelEdit').hidden = UI.panelTab !== 'edit';
      $('#panelTheme').hidden = UI.panelTab !== 'theme';
      $$('#panelTabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      if (UI.panelTab === 'theme') renderThemePanel();
    });
    $('#btnMagic').addEventListener('click', onMagic);
    $('#btnRegen').addEventListener('click', openRegen);
    $('#btnPng').addEventListener('click', onPng);
    $('#btnPrint').addEventListener('click', onPrint);
    $('#btnPptx').addEventListener('click', onPptx);
    $('#btnPrev').addEventListener('click', function () { selectSlide(UI.idx - 1); });
    $('#btnNext').addEventListener('click', function () { selectSlide(UI.idx + 1); });
    $('#btnAddSlide2').addEventListener('click', function () { addSlideAt(); });
    $('#btnDupSlide').addEventListener('click', dupSlide);
    $('#btnDelSlide').addEventListener('click', delSlide);
    $('#edThumbs').addEventListener('click', function (e) {
      var add = e.target.closest('.thumb-add'); if (add) { addSlideAt(); return; }
      var t = e.target.closest('.thumb'); if (t) selectSlide(Number(t.getAttribute('data-i')));
    });

    /* 슬라이드 직접 편집 */
    var host = $('#stageHost');
    host.addEventListener('input', function (e) {
      var el = e.target.closest('[data-edit]'); if (!el) return;
      var d = curDeck(), s = curSlide(); if (!d || !s) return;
      R.setPath(s, el.getAttribute('data-edit'), el.textContent);
      s._painted = true;
      touch(d); refreshThumbsSoon();
      if (['compare', 'cards', 'table', 'timeline'].indexOf(s.layout) >= 0) {
        clearTimeout(stagePtsTimer);
        stagePtsTimer = setTimeout(function () { syncPointsFromLayout(s); if (!isEditingField()) renderPanel(); }, 500);
      }
    });
    host.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { var el = e.target.closest('[data-edit]'); if (el) { e.preventDefault(); el.blur(); } }
      if (e.key === 'Escape') { var el2 = e.target.closest('[data-edit]'); if (el2) el2.blur(); }
    });
    host.addEventListener('focusout', function () {
      setTimeout(function () {
        if (UI.step !== 3) return;
        var ae = document.activeElement;
        if (ae && ae.closest && ae.closest('#stageHost')) return;
        var d = curDeck(), s = curSlide(); if (!d || !s) return;
        syncPointsFromLayout(s); touch(d);
        renderStage();
        if (!(ae && ae.closest && (ae.closest('#panelEdit') || ae.closest('#panelTheme')))) renderPanel();
      }, 90);
    });

    /* 편집 패널 */
    var pe = $('#panelEdit');
    pe.addEventListener('input', function (e) {
      var el = e.target.closest('[data-f]'); if (!el) return;
      var d = curDeck(), s = curSlide(); if (!d || !s) return;
      var kind = el.getAttribute('data-kind'), f = el.getAttribute('data-f'), val = el.value;
      if (kind === 'text') R.setPath(s, f, val);
      else if (kind === 'lines') { s.points = parseLines(val); if (s.layout === 'toc') s._tocAuto = false; }
      else if (kind === 'ci-lines') { var side = el.getAttribute('data-side'); s.compare[side] = parseLines(val); }
      else if (kind === 'table') { s.table = parseTableText(val); }
      else if (kind === 'notes') { s.notes = val; }
      s._painted = true;
      if (['compare', 'cards', 'table', 'timeline'].indexOf(s.layout) >= 0) syncPointsFromLayout(s);
      touch(d); refreshStageSoon(); refreshThumbsSoon();
    });
    pe.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var d = curDeck(), s = curSlide(); if (!d || !s) return;
      var act = b.getAttribute('data-act');
      if (act === 'layout') { switchLayout(b.getAttribute('data-layout')); return; }
      if (act === 'add-card') { if (s.cards.length >= 4) { toast('카드는 4장까지예요'); return; } s.cards.push({ h: '새 카드', b: '내용을 입력하세요' }); }
      else if (act === 'del-card') { var i = Number(b.getAttribute('data-i')); if (s.cards.length <= 1) { toast('카드는 최소 1장이에요'); return; } s.cards.splice(i, 1); }
      else if (act === 'add-step') { if (s.steps.length >= 5) { toast('단계는 5개까지예요'); return; } s.steps.push({ k: AP.pad(s.steps.length + 1), h: '새 단계', b: '내용을 입력하세요' }); }
      else if (act === 'del-step') { var j = Number(b.getAttribute('data-i')); if (s.steps.length <= 1) { toast('단계는 최소 1개예요'); return; } s.steps.splice(j, 1); }
      else return;
      s._painted = true; syncPointsFromLayout(s); touch(d); renderEditor();
    });
    $('#panelTheme').addEventListener('click', function (e) {
      var d = curDeck(); if (!d) return;
      var tc = e.target.closest('.tcard');
      if (tc) { d.theme = tc.getAttribute('data-theme'); d.custom = { brand: '', bg: '', font: '' }; touch(d); renderEditor(); toast('🎨 테마: ' + AP.getTheme(d.theme).name); return; }
      if (e.target.closest('#btnThemeReset')) { d.custom = { brand: '', bg: '', font: '' }; touch(d); renderEditor(); toast('테마 기본값으로 되돌렸어요'); }
    });
    $('#panelTheme').addEventListener('input', function (e) {
      var d = curDeck(); if (!d) return;
      if (e.target.id === 'cBrand') { d.custom.brand = e.target.value.toUpperCase(); touch(d); refreshStageSoon(); refreshThumbsSoon(); }
      else if (e.target.id === 'cBg') { d.custom.bg = e.target.value.toUpperCase(); touch(d); refreshStageSoon(); refreshThumbsSoon(); }
    });
    $('#panelTheme').addEventListener('change', function (e) {
      var d = curDeck(); if (!d) return;
      if (e.target.id === 'cFont') { d.custom.font = e.target.value; touch(d); refreshStageSoon(); refreshThumbsSoon(); }
    });

    /* 다시 만들기 모달 */
    $('#regenLayouts').addEventListener('click', function (e) { var b = e.target.closest('[data-rl]'); if (b) switchLayout(b.getAttribute('data-rl'), { close: true }); });
    $('#btnRewriteText').addEventListener('click', onRewrite);
    $('#btnRegenClose').addEventListener('click', function () { $('#mRegen').hidden = true; });

    /* 보관함 */
    $('#btnLib').addEventListener('click', openLib);
    $('#libSearch').addEventListener('input', function () { UI.libQ = this.value; renderLib(); });
    $('#btnNewDeck').addEventListener('click', function () { closeModal('mLib'); openStep1(null); });
    $('#libList').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]'); if (!btn) return;
      var item = btn.closest('.lib-item'); var id = item.getAttribute('data-id'); var act = btn.getAttribute('data-act');
      if (act === 'open') openDeckById(id);
      else if (act === 'dup') { var c = AP.Lib.duplicate(id); renderLib(); toast('📄 복제했어요' + (c ? ' — ' + c.title : '')); AP.Sync.schedule(); }
      else if (act === 'del') { AP.Lib.remove(id); renderLib(); toast('🗑 보관함에서 삭제했어요'); AP.Sync.schedule(); }
    });

    /* 설정 */
    $('#btnSettings').addEventListener('click', openSettings);
    $$('input[name="aiProv"]').forEach(function (r) { r.addEventListener('change', updateAiPlaceholders); });
    $('#btnAiSave').addEventListener('click', onAiSave);
    $('#btnAiTest').addEventListener('click', onAiTest);
    $('#btnSuggestPw').addEventListener('click', function () { $('#setSyncPw').value = AP.Sync.suggestPassword(); });
    $('#btnSyncConnect').addEventListener('click', onSyncConnect);
    $('#btnSyncNow').addEventListener('click', onSyncNow);
    $('#btnSyncOff').addEventListener('click', onSyncOff);
    $('#btnCopyGs').addEventListener('click', onCopyGs);
    $('#btnExportJson').addEventListener('click', onExportJson);
    $('#btnImportJson').addEventListener('click', function () { $('#fileJson').click(); });
    $('#fileJson').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) onImportJson(f); });

    /* 모달 닫기 */
    $$('.modal').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) closeM(m.id); });
    });
    $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { closeM(b.getAttribute('data-close')); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var open = $$('.modal').filter(function (m) { return !m.hidden; });
      if (open.length) closeM(open[open.length - 1].id);
    });

    /* 단계 막대 */
    $('#stepBar').addEventListener('click', function (e) {
      var b = e.target.closest('.step'); if (!b) return;
      var n = Number(b.getAttribute('data-step')), d = curDeck();
      if (n === 1) { openStep1(d ? d.id : null); return; }
      if (!d || !d.slides.length) { toast('먼저 주제를 넣고 개요를 만들어 주세요'); openStep1(null); return; }
      if (n === 2) { d.step = 2; AP.Lib.touch(d); openStep(2); return; }
      E.composeDeck(d); AP.Lib.touch(d); AP.Store.saveNow(); openStep(3);
    });

    window.addEventListener('resize', AP.debounce(function () { fitStage(); }, 80));
    if (window.ResizeObserver) {
      try { new ResizeObserver(AP.debounce(function () { fitStage(); }, 60)).observe($('#stageBox')); } catch (e) {}
    }
  }
  function closeM(id) {
    closeModal(id);
    if (id === 'mLib') refreshAfterSync();
  }

  function init() {
    bind();
    $('#app').hidden = false;
    var boot = $('#boot'); if (boot) boot.hidden = true;
    updateAiNote();
    var d = curDeck();
    if (d && d.slides && d.slides.length) {
      UI.idx = 0;
      if (d.step === 3) { if (!d.slides.some(function (s) { return s._painted; })) E.composeDeck(d); openStep(3); }
      else openStep(2);
    } else openStep(1, null);
    if (AP.Sync.isOn()) {
      AP.Sync.setDot('wait');
      AP.Sync.syncNow().then(function (r) { AP.Sync.setDot('ok', r.at); }).catch(function () { AP.Sync.setDot('off'); });
    }
  }

  UI.init = init;
  UI.openStep1 = openStep1;
  UI.openStep = openStep;
  UI.curDeck = curDeck;
  UI.curSlide = curSlide;
  UI.toast = toast;
  UI.refreshAfterSync = refreshAfterSync;
  global.AP.UI = UI;
})(window);
