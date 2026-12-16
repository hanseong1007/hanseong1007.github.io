/* ============================================================
   AI PPT 스튜디오 — themes.js
   · 7종 테마 + 브랜드 컬러·배경·폰트 커스텀
   · 미리보기(HTML)와 .pptx(색 HEX)가 같은 값을 쓴다
   ============================================================ */
(function (global) {
  'use strict';

  var FONTS = {
    sans: { name: '고딕 (산세리프)', css: "'Pretendard','Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif", ppt: '맑은 고딕' },
    serif: { name: '명조 (세리프)', css: "'Noto Serif KR','Nanum Myeongjo','Batang',Georgia,serif", ppt: '바탕' },
    display: { name: '굵은 제목 (블랙)', css: "'Black Han Sans','Noto Sans KR','Malgun Gothic',sans-serif", ppt: '맑은 고딕' },
    round: { name: '둥근 고딕', css: "'Gowun Dodum','Noto Sans KR','Malgun Gothic',sans-serif", ppt: '맑은 고딕' }
  };

  var THEMES = [
    {
      id: 'navy', name: '네이비 프로', desc: '신뢰감 있는 비즈니스', dark: true, deco: 'glow',
      bg: '#0C1E38', bg2: '#183C6B', ink: '#F5F9FF', muted: '#A2B9D6', accent: '#58B0FF', accent2: '#FFC15E',
      panel: 'rgba(255,255,255,.065)', panelb: 'rgba(255,255,255,.15)', line: 'rgba(255,255,255,.17)',
      font: 'sans', display: 'sans'
    },
    {
      id: 'paper', name: '모던 웜페이퍼', desc: '따뜻한 종이 감성', dark: false, deco: 'dots',
      bg: '#F8F2E7', bg2: '#EEE2CE', ink: '#2B241B', muted: '#7C6B56', accent: '#C25B34', accent2: '#3C7C6C',
      panel: 'rgba(255,255,255,.66)', panelb: 'rgba(43,36,27,.13)', line: 'rgba(43,36,27,.14)',
      font: 'sans', display: 'serif'
    },
    {
      id: 'emerald', name: '에메랄드 클린', desc: '깔끔한 보고서', dark: false, deco: 'ring',
      bg: '#F3FAF6', bg2: '#DEF2E8', ink: '#0E2A22', muted: '#567569', accent: '#0E8A63', accent2: '#F09B2D',
      panel: 'rgba(255,255,255,.78)', panelb: 'rgba(14,42,34,.12)', line: 'rgba(14,42,34,.12)',
      font: 'sans', display: 'sans'
    },
    {
      id: 'purple', name: '딥 퍼플 키노트', desc: '임팩트 있는 발표', dark: true, deco: 'glow',
      bg: '#150E36', bg2: '#3A2378', ink: '#F7F3FF', muted: '#B7A9DC', accent: '#B79CFF', accent2: '#FF8AC4',
      panel: 'rgba(255,255,255,.07)', panelb: 'rgba(255,255,255,.16)', line: 'rgba(255,255,255,.17)',
      font: 'sans', display: 'display'
    },
    {
      id: 'gold', name: '교회 웜골드', desc: '차분한 감사·예배', dark: true, deco: 'arch',
      bg: '#2A1712', bg2: '#4E2B1D', ink: '#FFF6E8', muted: '#D5BBA3', accent: '#E4B55A', accent2: '#F08A6C',
      panel: 'rgba(255,255,255,.065)', panelb: 'rgba(228,181,90,.3)', line: 'rgba(255,246,232,.17)',
      font: 'serif', display: 'serif'
    },
    {
      id: 'mono', name: '미니멀 블랙', desc: '과감한 흑백+형광', dark: true, deco: 'grid',
      bg: '#0B0B0D', bg2: '#1A1A20', ink: '#F6F6F4', muted: '#A6A6AD', accent: '#D6FF3D', accent2: '#FFFFFF',
      panel: 'rgba(255,255,255,.05)', panelb: 'rgba(255,255,255,.15)', line: 'rgba(255,255,255,.14)',
      font: 'sans', display: 'display'
    },
    {
      id: 'ocean', name: '오션 블루', desc: '시원한 여름·여행', dark: true, deco: 'bars',
      bg: '#062B3E', bg2: '#0C6072', ink: '#F1FBFF', muted: '#9FC5D2', accent: '#FFD166', accent2: '#6EE7D8',
      panel: 'rgba(255,255,255,.07)', panelb: 'rgba(255,255,255,.16)', line: 'rgba(255,255,255,.18)',
      font: 'sans', display: 'round'
    }
  ];

  /* ---------- 색 계산 ---------- */
  function normHex(c) {
    c = String(c || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(c)) return ('#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]).toUpperCase();
    return '';
  }
  function hexToRgb(hex) {
    hex = normHex(hex) || '#000000';
    return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) };
  }
  function rgbToHex(r, g, b) {
    function h(v) { v = Math.max(0, Math.min(255, Math.round(v))); return ('0' + v.toString(16)).slice(-2); }
    return ('#' + h(r) + h(g) + h(b)).toUpperCase();
  }
  function mix(a, b, t) {
    var A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex(A.r + (B.r - A.r) * t, A.g + (B.g - A.g) * t, A.b + (B.b - A.b) * t);
  }
  function luminance(hex) {
    var c = hexToRgb(hex);
    function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }
  function onColor(hex) { return luminance(hex) > 0.40 ? '#0B1020' : '#FFFFFF'; }

  function getTheme(id) { return THEMES.filter(function (t) { return t.id === id; })[0] || THEMES[0]; }

  /* 덱의 테마 + 커스텀(브랜드 컬러·배경·폰트)을 반영한 실제 색 */
  function resolveTheme(deck) {
    var base = getTheme(deck && deck.theme);
    var th = Object.assign({}, base);
    var c = (deck && deck.custom) || {};
    var brand = normHex(c.brand);
    var bg = normHex(c.bg);
    if (brand) th.accent = brand;
    if (bg) {
      var dark = luminance(bg) < 0.42;
      th.bg = bg;
      th.bg2 = mix(bg, dark ? '#FFFFFF' : '#000000', dark ? 0.10 : 0.055);
      th.dark = dark;
      if (dark) {
        th.ink = '#F7F9FF'; th.muted = mix(bg, '#FFFFFF', 0.64);
        th.panel = 'rgba(255,255,255,.065)'; th.panelb = 'rgba(255,255,255,.15)'; th.line = 'rgba(255,255,255,.17)';
      } else {
        th.ink = '#191C2C'; th.muted = mix(bg, '#101322', 0.6);
        th.panel = 'rgba(255,255,255,.64)'; th.panelb = 'rgba(20,24,40,.12)'; th.line = 'rgba(20,24,40,.13)';
      }
    }
    if (c.font && FONTS[c.font]) { th.font = c.font; th.display = c.font; }
    th.on = onColor(th.accent);
    th.fontCss = (FONTS[th.font] || FONTS.sans).css;
    th.displayCss = (FONTS[th.display] || FONTS.sans).css;
    th.pptxFont = (FONTS[th.font] || FONTS.sans).ppt;
    th.pptxDisplayFont = (FONTS[th.display] || FONTS.sans).ppt;
    return th;
  }

  function themeVars(th) {
    return '--c-bg:' + th.bg + ';--c-bg2:' + th.bg2 + ';--c-ink:' + th.ink + ';--c-muted:' + th.muted +
      ';--c-accent:' + th.accent + ';--c-accent2:' + th.accent2 + ';--c-on:' + th.on +
      ';--c-panel:' + th.panel + ';--c-panelb:' + th.panelb + ';--c-line:' + th.line +
      ';--c-font:' + th.fontCss + ';--c-dfont:' + th.displayCss + ';';
  }

  global.AP = global.AP || {};
  Object.assign(global.AP, {
    FONTS: FONTS, THEMES: THEMES, getTheme: getTheme, resolveTheme: resolveTheme, themeVars: themeVars,
    normHex: normHex, hexToRgb: hexToRgb, rgbToHex: rgbToHex, mix: mix, luminance: luminance, onColor: onColor
  });
})(window);
