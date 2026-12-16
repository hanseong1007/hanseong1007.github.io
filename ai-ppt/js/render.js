/* ============================================================
   AI PPT 스튜디오 — render.js
   · 슬라이드 HTML 렌더링(미리보기·썸네일·인쇄·PNG 공용)
   · contenteditable 경로 읽기/쓰기 (getPath / setPath)
   · PNG 저장(외부 라이브러리 없이 SVG foreignObject → canvas)
   · 인쇄/PDF용 페이지 만들기
   ============================================================ */
(function (global) {
  'use strict';
  var AP = global.AP;
  var E = AP.Engine;
  var esc = AP.esc;

  var KICKER = { toc: 'CONTENTS', summary: 'KEY SUMMARY', compare: 'COMPARE', cards: 'KEY POINTS', table: 'DATA & PLAN', timeline: 'ROADMAP', bullets: 'KEY POINTS' };
  var MAXPTS = { summary: 6, bullets: 6, toc: 8, closing: 6 };

  function isDense(slide) {
    var l = slide.layout;
    if (l === 'cover') return (slide.title || '').length > 24 || (slide.subtitle || '').length > 54;
    if (l === 'closing') return (slide.title || '').length > 18 || (slide.points || []).join('').length > 70;
    if (l === 'summary' || l === 'bullets') { var j = (slide.points || []).join(''); return slide.points.length >= 5 || j.length > 200 || (slide.title || '').length > 28; }
    if (l === 'toc') return slide.points.length >= 7 || slide.points.join('').length > 120;
    if (l === 'cards') return slide.cards.length >= 4 || slide.cards.some(function (c) { return (c.b || '').length > 44 || (c.h || '').length > 20; });
    if (l === 'compare') { var tot = (slide.compare.li || []).concat(slide.compare.ri || []); return tot.length >= 7 || tot.join('').length > 230 || (slide.compare.lt || '').length > 16 || (slide.compare.rt || '').length > 16; }
    if (l === 'table') { var rs = slide.table.rows || []; return rs.length >= 5 || rs.some(function (r) { return r.join('').length > 54; }) || (slide.table.head || []).join('').length > 30; }
    if (l === 'timeline') { return slide.steps.length >= 5 || slide.steps.some(function (s) { return (s.b || '').length > 34 || (s.h || '').length > 14; }); }
    return false;
  }

  function inlineEdit(path, editable, ph) {
    return ' data-edit="' + esc(path) + '"' + (editable ? ' contenteditable="true" spellcheck="false"' : '') + ' data-ph="' + esc(ph || '') + '"';
  }

  function head(slide, editable) {
    var l = slide.layout;
    if (l === 'cover' || l === 'closing') return '';
    var h = '<div class="s-head">' +
      '<span class="s-kicker">' + esc(KICKER[l] || 'SLIDE') + '</span>' +
      '<h2 class="s-title"' + inlineEdit('title', editable, '제목') + '>' + esc(slide.title) + '</h2>';
    if (slide.subtitle || editable) h += '<p class="s-sub"' + inlineEdit('subtitle', editable, '부제 (선택)') + '>' + esc(slide.subtitle || '') + '</p>';
    h += '</div>';
    return h;
  }

  function pointInner(slide, i, editable, variant) {
    var p = slide.points[i] || '';
    var parts = E.pointParts(p);
    if (parts.b) {
      return '<b' + inlineEdit('ptspl.' + i + '.h', editable, '제목') + '>' + esc(parts.h) + '</b>' +
        '<span' + inlineEdit('ptspl.' + i + '.b', editable, '설명') + '>' + esc(parts.b) + '</span>';
    }
    return '<b' + inlineEdit('points.' + i, editable, '내용') + '>' + esc(p) + '</b>';
  }

  function bodyOf(slide, editable) {
    var l = slide.layout;
    var i, html;
    if (l === 'cover') {
      html = '<div class="s-cover">' +
        '<div class="cover-top"><span class="cover-eyebrow"' + inlineEdit('eyebrow', editable, '제안서 · 2026') + '>' + esc(slide.eyebrow) + '</span></div>' +
        '<div class="cover-mid">' +
        '<h1 class="cover-title"' + inlineEdit('title', editable, '발표 주제') + '>' + esc(slide.title) + '</h1>' +
        '<div class="cover-rule"></div>' +
        '<p class="cover-sub"' + inlineEdit('subtitle', editable, '대상 · 목적을 한 줄로') + '>' + esc(slide.subtitle) + '</p>' +
        '</div>' +
        ((slide.footer || editable) ? '<div class="cover-foot"' + inlineEdit('footer', editable, '발표자 · 브랜드') + '>' + esc(slide.footer || '') + '</div>' : '') +
        '</div>';
      return html;
    }
    if (l === 'closing') {
      html = '<div class="s-closing">' +
        '<span class="close-eyebrow"' + inlineEdit('eyebrow', editable, 'THANK YOU') + '>' + esc(slide.eyebrow) + '</span>' +
        '<h1 class="close-title"' + inlineEdit('title', editable, '감사합니다') + '>' + esc(slide.title) + '</h1>' +
        '<div class="close-rule"></div>' +
        '<p class="close-sub"' + inlineEdit('subtitle', editable, '한 줄 인사') + '>' + esc(slide.subtitle) + '</p>' +
        '<div class="close-points">' + (slide.points || []).map(function (p, k) {
          return '<span class="close-chip"' + inlineEdit('points.' + k, editable, '내용') + '>' + esc(p) + '</span>';
        }).join('') + '</div></div>';
      return html;
    }
    if (l === 'toc') {
      html = head(slide, editable) + '<div class="toc-grid' + (slide.points.length <= 4 ? ' cols-1' : '') + '">' +
        slide.points.map(function (p, k) {
          return '<div class="toc-item"><span class="toc-n">' + AP.pad(k + 1) + '</span><span class="toc-t"' + inlineEdit('points.' + k, editable, '항목') + '>' + esc(p) + '</span></div>';
        }).join('') + '</div>';
      return html;
    }
    if (l === 'summary') {
      html = head(slide, editable) + '<div class="sum-list">' + slide.points.map(function (p, k) {
        return '<div class="sum-item"><span class="sum-n">' + AP.pad(k + 1) + '</span><div class="sum-txt">' + pointInner(slide, k, editable) + '</div></div>';
      }).join('') + '</div>';
      return html;
    }
    if (l === 'bullets') {
      html = head(slide, editable) + '<div class="bul-list">' + slide.points.map(function (p, k) {
        return '<div class="bul-item"><span class="bul-mark"></span><div class="bul-txt">' + pointInner(slide, k, editable) + '</div></div>';
      }).join('') + '</div>';
      return html;
    }
    if (l === 'compare') {
      var c = slide.compare;
      html = head(slide, editable) + '<div class="cmp-wrap">' +
        '<div class="cmp-col cmp-l"><h3' + inlineEdit('compare.lt', editable, '왼쪽 제목') + '>' + esc(c.lt) + '</h3><ul>' +
        c.li.map(function (t, k) { return '<li' + inlineEdit('compare.li.' + k, editable, '내용') + '>' + esc(t) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="cmp-vs">VS</div>' +
        '<div class="cmp-col cmp-r"><h3' + inlineEdit('compare.rt', editable, '오른쪽 제목') + '>' + esc(c.rt) + '</h3><ul>' +
        c.ri.map(function (t, k) { return '<li' + inlineEdit('compare.ri.' + k, editable, '내용') + '>' + esc(t) + '</li>'; }).join('') + '</ul></div>' +
        '</div>';
      return html;
    }
    if (l === 'cards') {
      var n = Math.min(4, Math.max(1, slide.cards.length));
      html = head(slide, editable) + '<div class="cards-grid n-' + n + '">' + slide.cards.map(function (c, k) {
        return '<div class="kcard"><span class="kcard-n">' + AP.pad(k + 1) + '</span>' +
          '<h3' + inlineEdit('cards.' + k + '.h', editable, '제목') + '>' + esc(c.h) + '</h3>' +
          ((c.b || editable) ? '<p' + inlineEdit('cards.' + k + '.b', editable, '설명') + '>' + esc(c.b || '') + '</p>' : '') + '</div>';
      }).join('') + '</div>';
      return html;
    }
    if (l === 'table') {
      var tb = slide.table;
      html = head(slide, editable) + '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
        tb.head.map(function (h, k) { return '<th' + inlineEdit('table.head.' + k, editable, '열 제목') + '>' + esc(h) + '</th>'; }).join('') +
        '</tr></thead><tbody>' + tb.rows.slice(0, 7).map(function (r, ri) {
          return '<tr>' + r.map(function (cell, ci) { return '<td' + inlineEdit('table.rows.' + ri + '.' + ci, editable, '내용') + '>' + esc(cell) + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
      return html;
    }
    if (l === 'timeline') {
      html = head(slide, editable) + '<div class="tl-wrap">' + slide.steps.slice(0, 5).map(function (s, k) {
        return '<div class="tl-step"><span class="tl-dot">' + AP.pad(k + 1) + '</span>' +
          '<span class="tl-k"' + inlineEdit('steps.' + k + '.k', editable, '단계') + '>' + esc(s.k) + '</span>' +
          '<h3' + inlineEdit('steps.' + k + '.h', editable, '제목') + '>' + esc(s.h) + '</h3>' +
          '<p' + inlineEdit('steps.' + k + '.b', editable, '설명') + '>' + esc(s.b) + '</p></div>';
      }).join('') + '</div>';
      return html;
    }
    return head(slide, editable);
  }

  function slideHTML(slide, deck, opts) {
    opts = opts || {};
    var th = opts.theme || AP.resolveTheme(deck);
    var index = opts.index || 0, total = opts.total || ((deck.slides && deck.slides.length) || 1);
    var editable = !!opts.editable;
    var ratio = deck.meta.ratio === '4:3' ? '4:3' : '16:9';
    var cls = ['slide', 'l-' + slide.layout, 'ratio-' + (ratio === '4:3' ? '4-3' : '16-9'), 'deco-' + th.deco];
    if (slide.variant) cls.push('v-' + slide.variant);
    if (isDense(slide)) cls.push('dense');
    if (editable) cls.push('editable');
    var brand = (deck.meta && deck.meta.brandName) || deck.title || '';
    if (brand.length > 28) brand = brand.slice(0, 27) + '…';
    return '<div class="' + cls.join(' ') + '" style="' + AP.themeVars(th) + '" data-layout="' + slide.layout + '">' +
      '<div class="slide-deco"></div>' +
      '<div class="slide-inner">' + bodyOf(slide, editable) + '</div>' +
      '<div class="slide-foot"><span>' + esc(brand) + '</span><span>' + (index + 1) + ' / ' + total + '</span></div>' +
      '</div>';
  }

  /* ---------- contenteditable 경로 ---------- */
  function getPath(slide, path) {
    var segs = String(path || '').split('.');
    if (segs[0] === 'ptspl') {
      var p = E.pointParts((slide.points || [])[Number(segs[1])] || '');
      return segs[2] === 'h' ? p.h : p.b;
    }
    var o = slide;
    for (var i = 0; i < segs.length; i++) {
      if (o == null) return '';
      var k = segs[i];
      o = Array.isArray(o) ? o[Number(k)] : o[k];
    }
    return o == null ? '' : String(o);
  }
  function setPath(slide, path, value) {
    var segs = String(path || '').split('.');
    value = String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').replace(/^\s+|\s+$/g, '');
    if (segs[0] === 'ptspl') {
      var idx = Number(segs[1]);
      if (!Array.isArray(slide.points)) slide.points = [];
      while (slide.points.length <= idx) slide.points.push('');
      var old = E.pointParts(slide.points[idx] || '');
      slide.points[idx] = segs[2] === 'h' ? E.joinPoint(value, old.b) : E.joinPoint(old.h, value);
      return true;
    }
    var o = slide;
    for (var i = 0; i < segs.length - 1; i++) {
      var k = segs[i];
      if (o[k] == null) o[k] = /^\d+$/.test(segs[i + 1]) ? [] : {};
      o = o[k];
    }
    var last = segs[segs.length - 1];
    if (Array.isArray(o)) o[Number(last)] = value; else o[last] = value;
    return true;
  }

  /* ---------- PNG (SVG foreignObject → canvas) ---------- */
  var cssPromise = null;
  function getCssText() {
    if (!cssPromise) cssPromise = fetch('app.css', { cache: 'force-cache' }).then(function (r) { return r.ok ? r.text() : ''; }).catch(function () { return ''; });
    return cssPromise;
  }
  async function slideToPngBlob(deck, index) {
    var slide = deck.slides[index];
    var th = AP.resolveTheme(deck);
    var sw = deck.meta.ratio === '4:3' ? 960 : 1280, sh = 720, scale = 2;
    var css = await getCssText();
    if (!css) throw new Error('스타일을 불러오지 못했습니다');
    var html = slideHTML(slide, deck, { editable: false, index: index, total: deck.slides.length, theme: th });
    var holder = document.createElement('div');
    holder.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    holder.setAttribute('style', 'width:' + sw + 'px;height:' + sh + 'px;');
    holder.innerHTML = html;
    var xhtml = new XMLSerializer().serializeToString(holder);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + sw + '" height="' + sh + '" viewBox="0 0 ' + sw + ' ' + sh + '">' +
      '<foreignObject x="0" y="0" width="' + sw + '" height="' + sh + '">' +
      '<style><![CDATA[' + css + ']]></style>' + xhtml +
      '</foreignObject></svg>';
    var url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var img = new Image();
    await new Promise(function (res, rej) {
      img.onload = function () { res(); };
      img.onerror = function () { rej(new Error('슬라이드를 그림으로 바꾸지 못했습니다')); };
      img.src = url;
    });
    var canvas = document.createElement('canvas');
    canvas.width = sw * scale; canvas.height = sh * scale;
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, sw, sh);
    var blob = await new Promise(function (res) { try { canvas.toBlob(res, 'image/png'); } catch (e) { res(null); } });
    if (!blob) throw new Error('PNG 변환에 실패했습니다');
    return blob;
  }

  /* ---------- 인쇄/PDF ---------- */
  function buildPrint(deck) {
    var th = AP.resolveTheme(deck);
    var area = document.getElementById('printArea');
    var ratio = deck.meta.ratio === '4:3' ? '4:3' : '16:9';
    var sw = ratio === '4:3' ? 960 : 1280, sh = 720;
    area.innerHTML = deck.slides.map(function (s, i) {
      return '<div class="print-page" style="width:' + sw + 'px;height:' + sh + 'px">' +
        slideHTML(s, deck, { editable: false, index: i, total: deck.slides.length, theme: th }) + '</div>';
    }).join('');
    var st = document.getElementById('printPageStyle');
    if (!st) { st = document.createElement('style'); st.id = 'printPageStyle'; document.head.appendChild(st); }
    st.textContent = '@page { size: ' + (ratio === '4:3' ? '10in 7.5in' : '13.333in 7.5in') + '; margin: 0; }';
    return area;
  }

  global.AP.Render = {
    slideHTML: slideHTML, getPath: getPath, setPath: setPath, isDense: isDense,
    slideToPngBlob: slideToPngBlob, buildPrint: buildPrint
  };
})(window);
