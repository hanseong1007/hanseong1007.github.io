/* ============================================================
   제품영양성분 — lookup.js
   🔍 인터넷 조회 — 제품명을 넣으면 인터넷 식품영양성분 DB에서
   100 g(ml)당 값을 찾아 입력 칸을 채웁니다.

   서버: /api/nutrition-search (Cloudflare Pages Function)
        GitHub Pages 에서 열면 kdw-portal.pages.dev 의 같은 API 를 부릅니다.
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data;

  var API_HOST = 'https://kdw-portal.pages.dev';
  var CORE = ['kcal', 'sodium', 'carb', 'sugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'];

  var LK = { q: '', items: [], busy: false, error: '', at: 0, seq: 0, last: null };

  function apiBase() {
    var h = location.hostname || '';
    if (/(^|\.)pages\.dev$/i.test(h) || h === 'localhost' || h === '127.0.0.1' || h === '') return '';
    return API_HOST;
  }
  function $(s) { return document.querySelector(s); }
  function esc(s) { return C.esc(s); }

  function panel() {
    var root = $('#lkResults');
    return root || null;
  }

  function hint(msg, kind) {
    var h = $('#lkHint');
    if (!h) return;
    h.innerHTML = msg;
    h.style.color = kind === 'err' ? '#b3261e' : kind === 'ok' ? '#0a5340' : '';
  }

  /* ─────────── 조회 ─────────── */
  async function search(q) {
    q = String(q || '').replace(/\s+/g, ' ').trim();
    if (!q) { hint('제품명을 먼저 넣어 주세요. 예) 재래김 · 신라면 · 아몬드', 'err'); return; }
    if (LK.busy) return;
    LK.busy = true;
    LK.error = '';
    LK.q = q;
    var seq = ++LK.seq;
    var btn = $('#lkGo'), box = panel();
    if (btn) { btn.disabled = true; btn.textContent = '찾는 중…'; }
    hint('인터넷 식품영양성분 DB에서 <b>' + esc(q) + '</b> 을(를) 찾는 중…');
    if (box) box.innerHTML = '<div class="lk-load"><span class="lk-spin"></span> 잠시만요…</div>';

    var url = apiBase() + '/api/nutrition-search?q=' + encodeURIComponent(q) + '&limit=6';
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 20000) : null;
    try {
      var res = await fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      var j = null;
      try { j = await res.json(); } catch (e2) { j = null; }
      if (!res.ok || !j) throw new Error((j && j.error) || ('조회 서버 응답 ' + res.status));
      if (j.ok === false) throw new Error(j.error || '조회하지 못했어요');
      if (seq !== LK.seq) return;
      LK.items = j.items || [];
      LK.at = Date.now();
      render(j);
    } catch (e) {
      if (seq !== LK.seq) return;
      LK.items = [];
      var msg = (e && e.name === 'AbortError')
        ? '인터넷 조회가 오래 걸려 멈췄어요.'
        : '인터넷 조회 서버에 연결하지 못했어요.';
      if (box) box.innerHTML = '<div class="lk-empty">😶 ' + esc(msg) +
        '<br><span>잠시 뒤 다시 눌러 보세요. 직접 입력해도 그대로 저장됩니다.</span>' +
        '<br><button class="btn sm" id="lkRetry">다시 조회</button></div>';
      var rt = $('#lkRetry');
      if (rt) rt.onclick = function () { search(LK.q); };
      hint('인터넷에서 찾지 못했어요. 값을 직접 넣어도 됩니다.', 'err');
    } finally {
      if (timer) clearTimeout(timer);
      LK.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = '🔍 조회'; }
    }
  }

  function summary(n) {
    var parts = [];
    if (n.kcal != null) parts.push(C.fmtInt(n.kcal) + ' kcal');
    if (n.carb != null) parts.push('탄 ' + C.fmt1(n.carb) + 'g');
    if (n.protein != null) parts.push('단 ' + C.fmt1(n.protein) + 'g');
    if (n.fat != null) parts.push('지 ' + C.fmt1(n.fat) + 'g');
    return parts;
  }

  function render(j) {
    var box = panel();
    if (!box) return;
    var items = j.items || [];
    if (!items.length) {
      box.innerHTML = '<div class="lk-empty">🔎 <b>' + esc(j.q || LK.q) + '</b> 로 찾은 값이 없어요.' +
        '<br><span>이름을 조금 바꿔 보세요(예: ‘김’ → ‘재래김’, ‘멸치’ → ‘볶음멸치’). 직접 입력도 그대로 됩니다.</span></div>';
      hint('찾은 값이 없어요. 직접 입력해 주세요.', 'err');
      return;
    }
    box.innerHTML = items.map(function (it, i) {
      var parts = summary(it.n || {});
      var per = ('100 ' + (it.basisUnit || 'g') + ' 당');
      var sub = [];
      if (it.brand) sub.push(it.brand);
      if (it.category) sub.push(it.category);
      if (Number(it.serving) > 0) sub.push('1회 참고 ' + C.fmt1(it.serving) + (it.servingUnit || 'g'));
      var db = it.db ? '<em class="lk-db">' + esc(it.db) + '</em>' : '';
      return '<button class="lk-item" data-lk="' + i + '">' +
        '<span class="lk-top"><b>' + esc(it.name || '(이름 없음)') + '</b>' + db + '</span>' +
        (sub.length ? '<span class="lk-sub">' + esc(sub.join(' · ')) + '</span>' : '') +
        '<span class="lk-vals"><i>' + esc(per) + '</i>' + parts.map(function (p) { return '<i>' + esc(p) + '</i>'; }).join('') + '</span>' +
        '</button>';
    }).join('');

    var src = j.sourceName || '식약처 K-FIND 식품영양성분 DB';
    LK.last = { q: j.q || LK.q, total: j.total || items.length, sourceName: src, items: items };
    hint('<b>' + items.length + '개</b>를 찾았어요 · ' + esc(src) + (j.total > items.length ? ' · 전체 ' + C.fmtInt(j.total) + '건' : '') +
      '<br>값을 누르면 100 ' + esc((items[0].basisUnit) || 'g') + '당 값이 입력 칸에 채워집니다.');
  }

  /* ─────────── 채우기 ─────────── */
  function hasValues(d) {
    return CORE.some(function (k) { return Number(d.n && d.n[k]) > 0; });
  }

  async function applyIndex(i) {
    var it = LK.items[i];
    if (!it) return;
    var UI = C.UI;
    var d = UI.draft;
    if (!d) return;

    if (hasValues(d)) {
      var ok = await UI.confirmBox('인터넷 값으로 바꿀까요?',
        '<b>' + esc(it.name) + '</b> 의 값을 채웁니다. 지금 적어 둔 영양성분은 인터넷 값으로 바뀝니다.', '채우기');
      if (!ok) return;
    }

    var per = Number(it.basis) || 100;
    var scale = per > 0 ? 100 / per : 1;          /* 100 g/ml 기준으로 맞춘다 */
    var n = it.n || {};

    UI.applyDraft(function (dr) {
      if (!dr.koName) dr.koName = it.name || '';
      if (it.nameEn && !dr.enName) dr.enName = it.nameEn;
      if (!dr.category && it.category) dr.category = it.category;
      if ((it.basisUnit === 'ml') && dr.unit !== 'ml') dr.unit = 'ml';

      dr.basis = '100g';
      CORE.forEach(function (k) {
        var v = n[k] != null ? Number(n[k]) * scale : 0;
        dr.n[k] = Math.round(v * 100) / 100;
      });

      /* 선택 영양소 — 찾은 것은 넣고, 못 찾은 표준 항목은 지운다(직접 만든 항목은 그대로) */
      D.OPTIONAL_KEYS.forEach(function (k) {
        var v = n[k] != null ? Number(n[k]) * scale : null;
        var i2 = (dr.optional || []).indexOf(k);
        if (v != null && v > 0) {
          dr.n[k] = Math.round(v * 100) / 100;
          if (i2 < 0) dr.optional = (dr.optional || []).concat([k]);
        } else {
          if (i2 >= 0) dr.optional = dr.optional.filter(function (x) { return x !== k; });
          delete dr.n[k];
        }
      });

      /* 1회 제공량은 건드리지 않는다 — 남의 제품 기준량이라 우리 제품과 다르다(카드에 참고로만 보여 줌) */
    });

    global.NL.UI.toast('‘' + (it.name || LK.q) + '’ 값을 채웠어요');
    hint('채웠어요 · 출처 ' + esc(it.source || '식약처 K-FIND') +
      ' · 100 ' + esc(it.basisUnit || 'g') + '당 값입니다. <b>총 내용량·1회 제공량</b>은 우리 제품 기준으로 넣어 주세요.' +
      (it.url ? '<br><a href="' + esc(it.url) + '" target="_blank" rel="noopener">공식 자료 보기 ↗</a>' : ''),
      'ok');

    /* 채운 뒤에는 결과 목록을 접어 영양성분 칸이 바로 보이게 한다 */
    var box = panel();
    if (box) {
      box.innerHTML = '<div class="lk-done">✅ <b>' + esc(it.name || LK.q) + '</b> 값을 입력 칸에 채웠어요.' +
        (LK.items.length > 1 ? '<button class="btn sm" id="lkAgain" type="button">다른 결과 보기</button>' : '') + '</div>';
      var again = $('#lkAgain');
      if (again) again.onclick = function () {
        if (LK.last) render({ q: LK.last.q, items: LK.last.items, total: LK.last.total, sourceName: LK.last.sourceName });
      };
    }
    var nut = $('#nutInputs');
    if (nut && nut.scrollIntoView) {
      try { nut.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { nut.scrollIntoView(); }
    }
  }

  /* ─────────── 연결 ─────────── */
  function reset(d) {
    LK.items = []; LK.error = ''; LK.seq++;
    var q = $('#lkQ');
    if (q) { q.value = (d && d.koName) || ''; }
    LK.last = null;
    var box = panel();
    if (box) box.innerHTML = '';
    hint('제품명을 넣고 조회를 누르면 식약처 식품영양성분 DB(K-FIND)에서 <b>100 g 당 값</b>을 찾아 채웁니다.');
  }

  function bind() {
    var q = $('#lkQ'), go = $('#lkGo'), box = $('#lkResults');
    if (!q || !go) return;
    go.addEventListener('click', function () {
      var name = q.value.trim() || ($('#fKoName') ? $('#fKoName').value.trim() : '');
      if (!name) { hint('제품명을 먼저 넣어 주세요. 예) 재래김 · 신라면 · 아몬드', 'err'); q.focus(); return; }
      q.value = name;
      search(name);
    });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); go.click(); }
    });
    if (box) {
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-lk]');
        if (b) applyIndex(Number(b.dataset.lk));
      });
    }
    /* 제품명 칸에서 바로 조회(엔터) — 이름을 적고 엔터를 치면 찾아 준다 */
    var ko = $('#fKoName');
    if (ko) {
      ko.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        var name = ko.value.trim();
        if (!name) return;
        q.value = name;
        search(name);
      });
    }
  }

  global.NL.Lookup = { search: search, reset: reset, applyIndex: applyIndex, state: LK };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})(window);
