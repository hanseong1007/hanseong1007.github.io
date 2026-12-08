/* ==========================================================================
   PDF 디지털 이북 — 책장 넘기기 뷰어 엔진 (book.js)
   앱(/pdf-ebook/)과 "단일 HTML 이북" 파일 양쪽에서 똑같이 씁니다.

   사용법
     FlipBook.mount(document.getElementById('book'), book, opts)
   book = { title, subtitle, pages:[dataURL...], aspect:0.7071,
            contact:{phone,kakao,home}, outline:[{title,page}], bookmarks:[{page,name}] }
   opts = { standalone, onClose, onShare, menu:[{em,label,run}], onBookmark }
   ========================================================================== */
(function (global) {
  'use strict';

  var SVG = {
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5 8 12l7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    zoomIn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2M11 8.5v5M8.5 11h5"/></svg>',
    zoomOut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2M8.5 11h5"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>'
  };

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

  function mount(root, book, opts) {
    opts = opts || {};
    var pages = book.pages || [];
    var n = pages.length;
    if (!n) { if (opts.onClose) opts.onClose(); return null; }

    var aspect = book.aspect || 0.7071;
    var narrow = function () { return global.innerWidth < 760; };
    var mode = opts.mode || (narrow() ? 'single' : 'spread');
    if (n === 1) mode = 'single';

    var state = { spread: 0, page: 0, zoom: 1, panX: 0, panY: 0, busy: false };

    /* ── 뼈대 ─────────────────────────────────────────────────────── */
    var wrap = h('div', 'fb');
    wrap.innerHTML =
      '<div class="fb-head">' +
        '<button class="fb-btn" data-a="close" aria-label="닫기">' + SVG.close + '</button>' +
        '<div class="fb-title"><b></b><span></span></div>' +
        '<button class="fb-btn" data-a="mode" title="1쪽 / 2쪽 보기"><span class="lb">2쪽</span></button>' +
        '<button class="fb-btn" data-a="toc" aria-label="목차">' + SVG.list + '</button>' +
        '<button class="fb-btn" data-a="thumbs" aria-label="쪽 미리보기">' + SVG.grid + '</button>' +
        '<button class="fb-btn only-pc" data-a="zoomOut" aria-label="축소">' + SVG.zoomOut + '</button>' +
        '<button class="fb-btn only-pc" data-a="zoomIn" aria-label="확대">' + SVG.zoomIn + '</button>' +
        '<button class="fb-btn" data-a="full" aria-label="전체 화면">' + SVG.expand + '</button>' +
        '<button class="fb-btn" data-a="more" aria-label="더 보기">' + SVG.more + '</button>' +
      '</div>' +
      '<div class="fb-stage">' +
        '<button class="fb-arrow prev" data-a="prev" aria-label="이전 쪽">' + SVG.prev + '</button>' +
        '<div class="fb-book">' +
          '<div class="fb-page fb-left"></div>' +
          '<div class="fb-page fb-right"></div>' +
          '<div class="fb-spine"></div>' +
          '<div class="fb-leaf"><div class="fb-face front"></div><div class="fb-face back"></div></div>' +
          '<div class="fb-single"></div>' +
        '</div>' +
        '<button class="fb-arrow next" data-a="next" aria-label="다음 쪽">' + SVG.next + '</button>' +
        '<div class="fb-toast"></div>' +
      '</div>' +
      '<div class="fb-foot"><div class="fb-row">' +
        '<input class="fb-range" type="range" min="1" value="1" step="1" aria-label="쪽 이동">' +
        '<div class="fb-count"><b>1</b> / ' + n + '</div>' +
        '<input class="fb-jump" type="number" min="1" max="' + n + '" inputmode="numeric" aria-label="쪽 번호">' +
      '</div></div>' +
      '<div class="fb-drawer" data-dw="thumbs"><div class="fb-dw-head"><b>쪽 미리보기</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"><div class="fb-thumbs"></div></div></div>' +
      '<div class="fb-drawer" data-dw="toc"><div class="fb-dw-head"><b>목차 · 책갈피</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"></div></div>' +
      '<div class="fb-drawer" data-dw="more"><div class="fb-dw-head"><b>더 보기</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"><div class="fb-list"></div></div></div>' +
      '<div class="fb-drawer" data-dw="info"><div class="fb-dw-head"><b>이북 정보</b>' +
        '<button class="fb-btn" data-a="dwClose" aria-label="닫기">' + SVG.close + '</button></div>' +
        '<div class="fb-dw-body"></div></div>';

    root.innerHTML = '';
    root.appendChild(wrap);

    var $ = function (sel) { return wrap.querySelector(sel); };
    var stage = $('.fb-stage');
    var bookEl = $('.fb-book');
    var leftEl = $('.fb-left');
    var rightEl = $('.fb-right');
    var leaf = $('.fb-leaf');
    var singleEl = $('.fb-single');
    var range = $('.fb-range');
    var countEl = $('.fb-count');
    var jumpEl = $('.fb-jump');
    var toastEl = $('.fb-toast');
    var titleEl = $('.fb-title b');
    var subEl = $('.fb-title span');

    titleEl.textContent = book.title || '나의 이북';
    subEl.textContent = book.subtitle || (n + '쪽');
    if (opts.standalone) {
      var cb = $('[data-a="close"]');
      if (cb) cb.style.display = 'none';
    }

    /* ── 쪽 계산 ──────────────────────────────────────────────────── */
    function totalSpreads() { return 1 + Math.ceil((n - 1) / 2); }
    function leftOf(s) { return s === 0 ? -1 : 2 * s - 1; }
    function rightOf(s) { return 2 * s; }
    function srcOf(i) { return (i >= 0 && i < n) ? pages[i] : null; }
    function spreadOfPage(p) { return p <= 0 ? 0 : Math.ceil(p / 2); }

    /* ── 화면 배치 ────────────────────────────────────────────────── */
    function isSpread() { return mode === 'spread' && n > 1; }

    function layout() {
      var r = stage.getBoundingClientRect();
      var cols = isSpread() ? 2 : 1;
      var narrowPx = global.innerWidth < 760;
      var maxW = r.width - (narrowPx ? 20 : 96);
      var maxH = r.height - (narrowPx ? 12 : 24);
      if (maxW < 60 || maxH < 60) return;
      var pageW = Math.min(maxW / cols, maxH * aspect);
      var pageH = pageW / aspect;
      bookEl.style.width = Math.round(pageW * cols) + 'px';
      bookEl.style.height = Math.round(pageH) + 'px';
      bookEl.classList.toggle('single', !isSpread());
      applyZoom();
    }

    function applyZoom() {
      bookEl.style.transform =
        'scale(' + state.zoom + ') translate(' + state.panX + 'px,' + state.panY + 'px)';
      bookEl.classList.toggle('zoomed', state.zoom > 1.01);
    }

    function setSide(which, src) {
      var el = which === 'left' ? leftEl : rightEl;
      var img = el.querySelector('img');
      if (!src) {
        el.style.visibility = isSpread() ? 'visible' : 'hidden';
        el.style.background = '#e9e2d4';
        if (img) img.style.display = 'none';
        return;
      }
      el.style.visibility = 'visible';
      el.style.background = '#fff';
      if (!img) { img = document.createElement('img'); img.alt = ''; el.appendChild(img); }
      img.style.display = 'block';
      if (img.getAttribute('src') !== src) img.src = src;
    }

    var aShot = null;
    function paintSingle(page) {
      aShot = h('div', 'shot');
      aShot.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1), opacity .34s';
      aShot.style.backgroundImage = 'url("' + pages[page] + '")';
      aShot.style.backgroundSize = 'contain';
      aShot.style.backgroundPosition = 'center';
      aShot.style.backgroundRepeat = 'no-repeat';
      aShot.style.backgroundColor = '#fff';
      singleEl.innerHTML = '';
      singleEl.appendChild(aShot);
    }

    function paint(page) {
      state.page = Math.max(0, Math.min(n - 1, page));
      if (isSpread()) {
        state.spread = spreadOfPage(state.page);
        setSide('left', srcOf(leftOf(state.spread)));
        setSide('right', srcOf(rightOf(state.spread)));
        leftEl.style.display = '';
        rightEl.style.display = '';
        leaf.classList.remove('on', 'moving');
      } else {
        if (!aShot) paintSingle(state.page);
        leftEl.style.display = 'none';
        rightEl.style.display = 'none';
      }
      range.value = String(state.page + 1);
      countEl.innerHTML = '<b>' + (state.page + 1) + '</b> / ' + n;
      jumpEl.value = '';
      jumpEl.placeholder = String(state.page + 1);
      var cur = wrap.querySelector('.fb-thumb.cur');
      if (cur) cur.classList.remove('cur');
      var th = wrap.querySelector('.fb-thumb[data-p="' + state.page + '"]');
      if (th) { th.classList.add('cur'); }
      wrap.querySelector('[data-a="prev"]').disabled = state.page <= 0;
      wrap.querySelector('[data-a="next"]').disabled = state.page >= n - 1;
      if (isSpread()) updateArrows();
    }

    function updateArrows() {
      var p = wrap.querySelector('[data-a="prev"]');
      var q = wrap.querySelector('[data-a="next"]');
      p.disabled = state.spread <= 0;
      q.disabled = state.spread >= totalSpreads() - 1;
    }

    /* ── 넘기기 ──────────────────────────────────────────────────── */
    function next() {
      if (state.busy) return;
      if (isSpread() && state.spread < totalSpreads() - 1) return flip(1);
      if (!isSpread() && state.page < n - 1) return slide(1);
      if (state.page < n - 1) { state.page = n - 1; paint(state.page); }
    }
    function prev() {
      if (state.busy) return;
      if (isSpread() && state.spread > 0) return flip(-1);
      if (!isSpread() && state.page > 0) return slide(-1);
      if (state.page > 0) { state.page = 0; paint(0); }
    }

    function flip(dir) {
      state.busy = true;
      var ns = state.spread + dir;
      var front = dir > 0 ? srcOf(rightOf(state.spread)) : srcOf(rightOf(ns));
      var back = dir > 0 ? srcOf(leftOf(ns)) : srcOf(leftOf(state.spread));
      var underLeft = dir > 0 ? srcOf(leftOf(state.spread)) : srcOf(leftOf(ns));
      var underRight = dir > 0 ? srcOf(rightOf(ns)) : srcOf(rightOf(state.spread));

      setSide('left', underLeft);
      setSide('right', underRight);
      var f = leaf.querySelector('.front');
      var b = leaf.querySelector('.back');
      f.innerHTML = front ? '<img alt="" src="' + front + '">' : '';
      b.innerHTML = back ? '<img alt="" src="' + back + '">' : '';
      f.style.background = front ? '#fff' : '#e9e2d4';
      b.style.background = back ? '#fff' : '#e9e2d4';

      leaf.classList.add('on', 'moving');
      leaf.style.transition = 'none';
      leaf.style.transform = 'rotateY(' + (dir > 0 ? '0deg' : '-180deg') + ')';
      void leaf.offsetWidth;
      leaf.style.transition = 'transform .68s cubic-bezier(.42,.05,.3,1)';
      leaf.style.transform = 'rotateY(' + (dir > 0 ? '-180deg' : '0deg') + ')';

      var done = function () {
        leaf.removeEventListener('transitionend', done);
        state.spread = ns;
        state.page = Math.min(n - 1, Math.max(0, dir > 0 ? rightOf(ns) : rightOf(ns)));
        setSide('left', srcOf(leftOf(ns)));
        setSide('right', srcOf(rightOf(ns)));
        leaf.classList.remove('on', 'moving');
        leaf.style.transition = 'none';
        leaf.style.transform = 'rotateY(0deg)';
        state.busy = false;
        paint(state.page);
      };
      leaf.addEventListener('transitionend', done);
      setTimeout(function () { if (state.busy) done(); }, 900);
    }

    function slide(dir) {
      state.busy = true;
      var to = state.page + dir;
      if (to < 0 || to >= n) { state.busy = false; return; }
      var cur = aShot;
      var nx = h('div', 'shot');
      nx.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1)';
      nx.style.backgroundImage = 'url("' + pages[to] + '")';
      nx.style.backgroundSize = 'contain';
      nx.style.backgroundPosition = 'center';
      nx.style.backgroundRepeat = 'no-repeat';
      nx.style.backgroundColor = '#fff';
      nx.style.transform = 'translateX(' + (dir > 0 ? '100%' : '-100%') + ')';
      singleEl.appendChild(nx);
      void nx.offsetWidth;
      if (cur) cur.style.transition = 'transform .34s cubic-bezier(.3,.7,.3,1)';
      if (cur) cur.style.transform = 'translateX(' + (dir > 0 ? '-100%' : '100%') + ')';
      nx.style.transform = 'translateX(0)';
      var done = function () {
        setTimeout(function () {
          state.page = to;
          singleEl.innerHTML = '';
          aShot = nx;
          nx.style.transition = 'none';
          nx.style.transform = 'none';
          singleEl.appendChild(nx);
          state.busy = false;
          paint(to);
        }, 20);
      };
      nx.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 500);
    }

    function jump(page) {
      if (state.busy) return;
      state.page = Math.max(0, Math.min(n - 1, page));
      if (isSpread()) {
        state.spread = spreadOfPage(state.page);
        setSide('left', srcOf(leftOf(state.spread)));
        setSide('right', srcOf(rightOf(state.spread)));
      } else {
        singleEl.innerHTML = '';
        aShot = null;
        paintSingle(state.page);
      }
      paint(state.page);
    }

    /* ── 확대 / 이동 ──────────────────────────────────────────────── */
    function setZoom(z) {
      state.zoom = Math.max(1, Math.min(3, Math.round(z * 100) / 100));
      if (state.zoom === 1) { state.panX = 0; state.panY = 0; }
      applyZoom();
    }

    /* ── 서랍 ────────────────────────────────────────────────────── */
    function closeDrawers() {
      Array.prototype.forEach.call(wrap.querySelectorAll('.fb-drawer'), function (d) {
        d.classList.remove('on');
      });
    }
    function openDrawer(name) {
      var d = wrap.querySelector('.fb-drawer[data-dw="' + name + '"]');
      if (!d) return;
      var on = d.classList.contains('on');
      closeDrawers();
      if (!on) d.classList.add('on');
    }

    function buildThumbs() {
      var box = wrap.querySelector('.fb-thumbs');
      if (box.getAttribute('data-built') === '1') return;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < n; i++) {
        var b = h('button', 'fb-thumb');
        b.setAttribute('data-p', String(i));
        b.innerHTML = '<img loading="lazy" alt="' + (i + 1) + '쪽" src="' + pages[i] + '"><i>' + (i + 1) + '</i>';
        frag.appendChild(b);
      }
      box.appendChild(frag);
      box.setAttribute('data-built', '1');
    }

    function buildToc() {
      var body = wrap.querySelector('.fb-drawer[data-dw="toc"] .fb-dw-body');
      var outline = book.outline || [];
      var marks = book.bookmarks || [];
      var html = '';
      if (outline.length) {
        html += '<div class="fb-sec">PDF 목차</div><div class="fb-list">';
        outline.forEach(function (o) {
          html += '<button class="fb-item" data-go="' + (o.page || 0) + '">' +
            '<span class="em">📄</span><span class="nm">' + esc(o.title) + '</span>' +
            '<small>p.' + ((o.page || 0) + 1) + '</small></button>';
        });
        html += '</div>';
      }
      html += '<div class="fb-sec">책갈피</div><div class="fb-list" data-marks>';
      if (!marks.length) {
        html += '<div class="fb-empty">아직 책갈피가 없습니다. ‘더 보기 → 책갈피’로 지금 보는 쪽을 저장해 두세요.</div>';
      } else {
        marks.slice().sort(function (a, b) { return a.page - b.page; }).forEach(function (m) {
          html += '<button class="fb-item" data-go="' + m.page + '">' +
            '<span class="em">🔖</span><span class="nm">' + esc(m.name) + '</span>' +
            '<small>p.' + (m.page + 1) + '</small></button>';
        });
      }
      html += '</div>';
      body.innerHTML = html;
    }

    function buildInfo() {
      var body = wrap.querySelector('.fb-drawer[data-dw="info"] .fb-dw-body');
      var c = book.contact || {};
      var html = '<div class="fb-kv"><span class="k">제목</span><span class="v">' + esc(book.title || '-') + '</span></div>';
      if (book.subtitle) html += '<div class="fb-kv"><span class="k">부제</span><span class="v">' + esc(book.subtitle) + '</span></div>';
      html += '<div class="fb-kv"><span class="k">쪽수</span><span class="v">' + n + '쪽</span></div>';
      if (book.date) html += '<div class="fb-kv"><span class="k">만든 날</span><span class="v">' + esc(book.date) + '</span></div>';
      if (c.phone) html += '<div class="fb-kv"><span class="k">전화</span><span class="v"><a href="tel:' + esc(String(c.phone).replace(/[^0-9+]/g, '')) + '">' + esc(c.phone) + '</a></span></div>';
      if (c.home) html += '<div class="fb-kv"><span class="k">홈페이지</span><span class="v"><a href="' + esc(c.home) + '" target="_blank" rel="noopener">' + esc(c.home) + '</a></span></div>';
      if (c.kakao) html += '<div class="fb-kv"><span class="k">카톡</span><span class="v"><a href="' + esc(c.kakao) + '" target="_blank" rel="noopener">' + esc(c.kakao) + '</a></span></div>';
      var btns = '';
      if (c.phone) btns += '<a href="tel:' + esc(String(c.phone).replace(/[^0-9+]/g, '')) + '">📞 전화 걸기</a>';
      if (c.kakao) btns += '<a href="' + esc(c.kakao) + '" target="_blank" rel="noopener">💬 카카오톡</a>';
      if (c.home) btns += '<a href="' + esc(c.home) + '" target="_blank" rel="noopener">🌐 홈페이지</a>';
      if (btns) html += '<div class="fb-contact">' + btns + '</div>';
      body.innerHTML = html;
    }

    function buildMore() {
      var box = wrap.querySelector('.fb-drawer[data-dw="more"] .fb-list');
      var items = [];
      items.push({
        em: '🔖', label: '이 쪽 책갈피',
        run: function () { toggleBookmark(); }
      });
      items.push({
        em: '🖨️', label: '인쇄 · PDF로 저장',
        run: function () { printBook(); }
      });
      (opts.menu || []).forEach(function (m) { items.push(m); });
      items.push({
        em: 'ℹ️', label: '이북 정보',
        run: function () { buildInfo(); openDrawer('info'); }
      });
      box.innerHTML = items.map(function (m, i) {
        return '<button class="fb-item" data-mi="' + i + '"><span class="em">' + m.em +
          '</span><span class="nm">' + esc(m.label) + '</span></button>';
      }).join('');
      box.onclick = function (e) {
        var b = e.target.closest('[data-mi]');
        if (!b) return;
        var m = items[Number(b.getAttribute('data-mi'))];
        closeDrawers();
        if (m && m.run) setTimeout(function () { m.run(); }, 60);
      };
    }

    function toggleBookmark() {
      book.bookmarks = book.bookmarks || [];
      var page = state.page;
      var body = wrap.querySelector('.fb-drawer[data-dw="toc"] .fb-dw-body');
      var idx = -1;
      book.bookmarks.forEach(function (m, i) { if (m.page === page) idx = i; });
      if (idx >= 0) {
        book.bookmarks.splice(idx, 1);
        if (opts.onBookmark) opts.onBookmark(book.bookmarks);
        buildToc();
        toast((page + 1) + '쪽 책갈피를 지웠습니다');
        return;
      }
      var def = (page + 1) + '쪽';
      askText('책갈피 이름', def, function (name) {
        if (name == null) return;
        name = String(name).trim() || def;
        book.bookmarks.push({ page: page, name: name });
        if (opts.onBookmark) opts.onBookmark(book.bookmarks);
        buildToc();
        toast('‘' + name + '’ 책갈피를 저장했습니다');
      });
    }

    /* 안드로이드 WebView에는 window.prompt 가 없어 직접 입력창을 띄웁니다 */
    function askText(title, value, cb) {
      var old = wrap.querySelector('.fb-ask');
      if (old) old.parentNode.removeChild(old);
      var box = h('div', 'fb-ask');
      box.innerHTML = '<div class="fb-ask-card"><b>' + esc(title) + '</b>' +
        '<input type="text" maxlength="40" value="' + esc(value) + '">' +
        '<div class="fb-ask-row"><button class="fb-btn" data-x="no">취소</button>' +
        '<button class="fb-btn on" data-x="ok">저장</button></div></div>';
      wrap.appendChild(box);
      var input = box.querySelector('input');
      setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 30);
      var close = function (ok) {
        var v = ok ? input.value : null;
        box.parentNode && box.parentNode.removeChild(box);
        cb(v);
      };
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-x]');
        if (b) close(b.getAttribute('data-x') === 'ok');
        else if (e.target === box) close(false);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); close(true); }
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
      });
    }

    function printBook() {
      var old = document.getElementById('fb-print');
      if (old) old.parentNode.removeChild(old);
      var box = h('div', '');
      box.id = 'fb-print';
      for (var i = 0; i < n; i++) {
        var p = h('div', 'pp');
        var im = document.createElement('img');
        im.src = pages[i];
        im.alt = (i + 1) + '쪽';
        p.appendChild(im);
        box.appendChild(p);
      }
      document.body.appendChild(box);
      var clean = function () {
        var b = document.getElementById('fb-print');
        if (b) b.parentNode.removeChild(b);
      };
      global.addEventListener('afterprint', clean, { once: true });
      setTimeout(function () { global.print(); }, 200);
      setTimeout(clean, 60000);
    }

    var toastTimer = 0;
    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 2200);
    }

    /* ── 버튼 연결 ────────────────────────────────────────────────── */
    wrap.addEventListener('click', function (e) {
      var t = e.target.closest('[data-a]');
      if (t) {
        var a = t.getAttribute('data-a');
        if (a === 'close') { if (opts.onClose) opts.onClose(); return; }
        if (a === 'next') { next(); return; }
        if (a === 'prev') { prev(); return; }
        if (a === 'mode') {
          mode = isSpread() ? 'single' : 'spread';
          t.querySelector('.lb').textContent = mode === 'spread' ? '2쪽' : '1쪽';
          t.classList.toggle('on', mode === 'single');
          if (mode === 'single') {
            singleEl.innerHTML = '';
            aShot = null;
          }
          layout();
          paint(state.page);
          return;
        }
        if (a === 'toc') { buildToc(); openDrawer('toc'); return; }
        if (a === 'thumbs') { buildThumbs(); openDrawer('thumbs'); return; }
        if (a === 'dwClose') { closeDrawers(); return; }
        if (a === 'more') { buildMore(); openDrawer('more'); return; }
        if (a === 'zoomIn') { setZoom(state.zoom + 0.25); return; }
        if (a === 'zoomOut') { setZoom(state.zoom - 0.25); return; }
        if (a === 'full') {
          try {
            if (!document.fullscreenElement) {
              var pr = wrap.requestFullscreen ? wrap.requestFullscreen() : null;
              if (pr && pr.catch) pr.catch(function () {});
            } else {
              document.exitFullscreen();
            }
          } catch (err) {
            toast('전체 화면을 켤 수 없는 화면입니다');
          }
          return;
        }
      }
      var th = e.target.closest('.fb-thumb');
      if (th) {
        closeDrawers();
        jump(Number(th.getAttribute('data-p')));
        return;
      }
      var go = e.target.closest('[data-go]');
      if (go) {
        closeDrawers();
        jump(Number(go.getAttribute('data-go')));
        return;
      }
      var dw = e.target.closest('.fb-drawer');
      if (dw) return;
      /* 무대 좌우 클릭으로 넘기기 (마우스가 있는 화면에서만 — 휴대폰은 밀어서 넘김) */
      var fine = global.matchMedia ? global.matchMedia('(pointer: fine)').matches : true;
      if (fine && e.target.closest('.fb-book') && state.zoom < 1.01) {
        var r = bookEl.getBoundingClientRect();
        var x = e.clientX - r.left;
        if (x > r.width * 0.62) next();
        else if (x < r.width * 0.38) prev();
      }
    });

    range.addEventListener('input', function () {
      countEl.innerHTML = '<b>' + range.value + '</b> / ' + n;
    });
    range.addEventListener('change', function () {
      jump(Number(range.value) - 1);
    });
    jumpEl.addEventListener('change', function () {
      var v = parseInt(jumpEl.value, 10);
      if (!isNaN(v)) jump(v - 1);
      jumpEl.value = '';
    });

    document.addEventListener('keydown', onKey);
    function onKey(e) {
      if (!wrap.isConnected) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
      else if (e.key === 'Home') { jump(0); }
      else if (e.key === 'End') { jump(n - 1); }
      else if (e.key === 'Escape') { if (opts.onClose) opts.onClose(); }
    }

    /* 터치·마우스 밀기 */
    var down = null;
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      down = { x: e.clientX, y: e.clientY, t: Date.now() };
      if (state.zoom > 1.01) {
        down.pan = true;
        down.px = state.panX; down.py = state.panY;
        bookEl.classList.add('zoomed');
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!down || !down.pan) return;
      state.panX = down.px + (e.clientX - down.x);
      state.panY = down.py + (e.clientY - down.y);
      applyZoom();
    });
    stage.addEventListener('pointerup', function (e) {
      if (!down) return;
      var dx = e.clientX - down.x;
      var dy = e.clientY - down.y;
      var dt = Date.now() - down.t;
      if (down.pan) { down = null; return; }
      down = null;
      if (state.busy) return;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 800) {
        if (dx < 0) next(); else prev();
      }
    });
    stage.addEventListener('pointercancel', function () { down = null; });

    /* 두 번 두드리면 확대/원래대로 */
    var lastTap = 0;
    stage.addEventListener('dblclick', function (e) {
      if (e.target.closest('button')) return;
      setZoom(state.zoom > 1.01 ? 1 : 2);
    });
    stage.addEventListener('touchend', function (e) {
      if (e.target.closest('button')) return;
      var now = Date.now();
      if (now - lastTap < 320) {
        setZoom(state.zoom > 1.01 ? 1 : 2);
        lastTap = 0;
      } else lastTap = now;
    }, { passive: true });

    var resizeTimer = 0;
    global.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        layout();
        if (isSpread()) paint(state.page);
      }, 120);
    });

    /* ── 시작 ────────────────────────────────────────────────────── */
    if (n === 1) $('[data-a="mode"]').style.display = 'none';
    $('[data-a="mode"] .lb').textContent = isSpread() ? '2쪽' : '1쪽';
    jumpEl.placeholder = '1';
    if (mode === 'single') paintSingle(0);
    layout();
    paint(opts.startPage ? Math.min(n - 1, Math.max(0, opts.startPage)) : 0);

    return {
      el: wrap,
      goToPage: jump,
      next: next,
      prev: prev,
      destroy: function () {
        document.removeEventListener('keydown', onKey);
        wrap.parentNode && wrap.parentNode.removeChild(wrap);
      }
    };
  }

  global.FlipBook = { mount: mount };
})(window);
