/* ============================================================
   제품영양성분 — label.js
   영양성분 라벨을 SVG 로 그린다(미리보기·PNG·SVG·인쇄 모두 같은 그림)
   · 국문(식약처) / 영문(FDA) / 병기
   · 세로 표준형 · 가로형 · 콤팩트형
   · % 1일 영양성분 기준치 자동 계산
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data;
  var FONT = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR','Nanum Gothic',sans-serif";
  var INK = '#111111';
  /* 콤팩트 영문 라벨은 좁아서 이름을 줄여 쓴다 */
  var EN_SHORT_H = { carb: 'Total Carb.', satFat: 'Sat. Fat', addedSugar: 'Added Sugars' };
  var EN_SHORT_C = {
    fat: 'Fat', satFat: 'Sat Fat', transFat: 'Trans', cholesterol: 'Chol.',
    carb: 'Carb.', fiber: 'Fiber', sugar: 'Sugars', addedSugar: 'Added Sug.', protein: 'Protein'
  };
  /* 좁은 라벨은 값도 붙여 쓴다 — 1,500 mg → 1500mg */
  function fmtTight(v, unit) {
    var n = Number(v) || 0;
    var s = unit === 'mg' || unit === 'kcal' ? String(Math.round(n)) : (Math.abs(n) < 10 ? (Math.round(n * 10) / 10).toString().replace(/\.0$/, '') : String(Math.round(n)));
    return s + unit;
  }

  function esc(s) { return C.esc(s); }
  function r2(v) { return Math.round(v * 1000) / 1000; }
  function txtW(str, font) {
    var w = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 128) w += font * (c >= 48 && c <= 57 ? 0.56 : (c === 32 ? 0.30 : 0.53));
      else w += font * 0.99;
    }
    return w;
  }
  function fit(str, maxMm, font) {
    str = String(str || '');
    if (txtW(str, font) <= maxMm) return str;
    while (str.length > 1 && txtW(str + '…', font) > maxMm) str = str.slice(0, -1);
    return str + '…';
  }
  function T(x, y, str, font, opts) {
    opts = opts || {};
    var anchor = opts.anchor || 'start';
    var weight = opts.bold ? '700' : '400';
    var fill = opts.fill || INK;
    return '<text x="' + r2(x) + '" y="' + r2(y) + '" font-family="' + FONT + '" font-size="' + r2(font) +
      '" font-weight="' + weight + '" fill="' + fill + '" text-anchor="' + anchor + '">' + esc(str) + '</text>';
  }
  function rule(x, y, w, t, color) {
    return '<rect x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + r2(t) +
      '" fill="' + (color || INK) + '"/>';
  }
  function fillRect(x, y, w, h, color) {
    return '<rect x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + r2(h) + '" fill="' + color + '"/>';
  }

  function fmtVal(v, unit) {
    if (unit === 'kcal' || unit === 'mg') return C.fmtInt(v) + ' ' + unit;
    var n = Number(v) || 0;
    var s = (Math.abs(n) < 10) ? (Math.round(n * 10) / 10).toString().replace(/\.0$/, '') : C.fmtInt(n);
    return s + ' ' + unit;
  }
  function pctText(v, dv) {
    if (!(dv > 0)) return '';
    var p = Math.round((Number(v) || 0) / dv * 100);
    return (p > 0 ? p : 0) + '%';
  }

  /* ---------- 공통 표 ---------- */
  function drawTable(rows, geo, lang, vals, opt) {
    var out = '';
    if (!rows.length) return out;
    var weights = rows.map(function (r) { return r.indent ? 0.88 : 1; });
    var wsum = weights.reduce(function (a, b) { return a + b; }, 0);
    var rowH = geo.rowH || Math.min(geo.maxRow, geo.avail / wsum);
    var font = Math.min(geo.font, rowH * 0.52) * (opt.scale || 1);
    if (font < 1.5) font = 1.5;
    var dvFont = font * 0.94;
    var labelLeft = geo.x + geo.pad;
    var valueRight = geo.dvW > 0 ? (geo.x + geo.w - geo.pad - geo.dvW) : (geo.x + geo.w - geo.pad);
    var dvRight = geo.x + geo.w - geo.pad;
    var y = geo.top;
    rows.forEach(function (row, i) {
      var v = vals[row.key] || 0;
      var indent = (row.indent || 0) * Math.max(1.4, font * 0.95);
      var base = y + rowH * 0.68;
      var label = lang === 'en'
        ? (geo.short === 'c' ? (EN_SHORT_C[row.key] || row.en) : geo.short === 'h' ? (EN_SHORT_H[row.key] || row.en) : row.en)
        : row.ko;
      out += T(labelLeft + indent, base, label, font, { bold: lang === 'en' ? !row.indent : false });
      out += T(valueRight, base, geo.tight ? fmtTight(v, row.unit) : fmtVal(v, row.unit), font, { anchor: 'end', bold: lang === 'en' && !row.indent });
      if (geo.dvW > 0) {
        var dv = D.dvOf(row, lang);
        var pt = pctText(v, dv);
        if (pt) out += T(dvRight, base, pt, dvFont, { anchor: 'end', bold: lang === 'en' });
      }
      if (i < rows.length - 1 && geo.rowLines) {
        out += rule(geo.x + geo.pad, y + rowH, geo.w - geo.pad * 2, 0.1, '#c9c9c9');
      }
      y += rowH;
    });
    return out;
  }

  /* ---------- 국문 라벨 ---------- */
  function koLabel(p, opt) {
    var L = D.LAYOUTS[opt.layout];
    var W = (opt.size && opt.size.w) || L.w, H = (opt.size && opt.size.h) || L.h;
    var pad = opt.layout === 'compact' ? 2.6 : 3.4;
    var innerW = W - pad * 2;
    var av = D.valuesAt(p, opt.basis);
    var vals = av.values;
    var rows = D.rowsFor(p, 'ko').filter(function (r) { return !r.isKcal; });
    var scale = opt.scale || 1;
    var fs = D.servingsOf(p);
    var nServ = Math.max(1, Math.round(fs));
    var out = '';

    var subLines = [];
    if (av.mode === 'serving') {
      subLines.push('총 내용량 ' + fmtVal(p.total, p.unit) + ' · ' + nServ + '회 제공');
      subLines.push('1회 제공량 ' + fmtVal(p.serving, p.unit) + ' · 열량 ' + fmtVal(vals.kcal, 'kcal'));
    } else if (av.mode === '100g') {
      subLines.push('100 ' + p.unit + ' 당');
      subLines.push('열량 ' + fmtVal(vals.kcal, 'kcal'));
    } else {
      subLines.push('총 내용량 ' + fmtVal(p.total, p.unit));
      subLines.push('열량 ' + fmtVal(vals.kcal, 'kcal'));
    }
    var foot = '* % 영양성분 기준치에 대한 비율';
    var footFont = opt.layout === 'compact' ? 1.5 : 1.75;

    /* 가로형 — 왼쪽 안내 + 오른쪽 표 */
    if (opt.layout === 'horizontal') {
      var leftW = 30, gap = 2.4;
      var lx = pad, cx = lx + leftW / 2;
      var y = pad;
      if (opt.showName && p.koName) {
        out += T(cx, y + 2.4, fit(p.koName, leftW, 2.5), 2.5, { anchor: 'middle', bold: true });
        y += 3.2;
      }
      out += T(cx, y + 4.0, '영양정보', 4.4, { anchor: 'middle', bold: true });
      y += 4.0 + 1.4;
      out += rule(lx, y, leftW, 0.4);
      y += 2.6;
      subLines.forEach(function (s) {
        out += T(cx, y + 1.85, fit(s, leftW, 1.8), 1.8, { anchor: 'middle' });
        y += 2.55;
      });
      out += T(cx, H - pad - 1.1, fit(foot, leftW, footFont), footFont, { anchor: 'middle', fill: '#444' });
      var tx = lx + leftW + gap, tw = W - pad - tx;
      var geo = {
        top: pad + 0.6, avail: H - pad * 2 - 1.4, x: tx, w: tw, pad: 0, dvW: 10,
        rowLines: true, font: 3.0, maxRow: 8.2, scale: scale
      };
      out += drawTable(rows, geo, 'ko', vals, opt);
      return { w: W, h: H, body: out, pad: pad };
    }

    /* 세로 표준형 · 콤팩트형 — 위에서 아래로 */
    var yy = pad;
    if (opt.showName && p.koName) {
      out += T(W / 2, yy + 2.5, fit(p.koName, innerW, 2.6), 2.6, { anchor: 'middle', bold: true });
      yy += 3.3;
    }
    var titleFont = opt.layout === 'compact' ? 3.8 : 4.8;
    out += T(W / 2, yy + titleFont * 0.9, '영양정보', titleFont, { anchor: 'middle', bold: true });
    yy += titleFont * 0.9 + 1.4;
    out += rule(pad, yy, innerW, 0.42);
    yy += 2.4;

    var subFont = opt.layout === 'compact' ? 1.85 : 2.1;
    subLines.forEach(function (s) {
      out += T(W / 2, yy + subFont * 0.9, fit(s, innerW, subFont), subFont, { anchor: 'middle' });
      yy += subFont * 1.4;
    });
    yy += 1.4;

    var footTop = H - pad - Math.max(footFont * 3.4, 5.0);
    var geo2 = {
      top: yy, avail: footTop - yy - 1.0,
      font: opt.layout === 'compact' ? 2.5 : 3.0, maxRow: opt.layout === 'compact' ? 4.9 : 7.8,
      x: pad, w: innerW, pad: 0, dvW: opt.layout === 'compact' ? 9 : 10.5,
      rowLines: true, scale: scale
    };
    out += drawTable(rows, geo2, 'ko', vals, opt);
    out += T(W / 2, H - pad - 0.2, fit(foot, innerW, footFont), footFont, { anchor: 'middle', fill: '#444' });
    return { w: W, h: H, body: out, pad: pad };
  }

  function splitRows(rows) {
    var wsum = rows.reduce(function (a, r) { return a + (r.indent ? 0.88 : 1); }, 0);
    var acc = 0, best = Math.ceil(rows.length / 2), bestd = 1e9;
    rows.forEach(function (r, i) {
      acc += r.indent ? 0.88 : 1;
      if (!r.indent && i > 0) {
        var d = Math.abs(acc - wsum / 2);
        if (d < bestd) { bestd = d; best = i; }
      }
    });
    return best;
  }

  /* ---------- 영문 라벨 (FDA Nutrition Facts) ---------- */
  function enLabel(p, opt) {
    var L = D.LAYOUTS[opt.layout];
    var W = (opt.size && opt.size.w) || L.w, H = (opt.size && opt.size.h) || L.h;
    var pad = opt.layout === 'compact' ? 2.6 : 3.4;
    var innerW = W - pad * 2;
    var av = D.valuesAt(p, opt.basis === '100g' ? '100g' : (D.servingsOf(p) > 0 ? 'serving' : 'total'));
    var vals = av.values;
    var rows = D.rowsFor(p, 'en').filter(function (r) { return !r.isKcal; });
    var out = '', y = pad;

    var compact = opt.layout === 'compact', horiz = opt.layout === 'horizontal';
    var thick = compact ? 0.8 : 1.0, thin = 0.35;
    out += rule(pad, y, innerW, thick);
    y += compact ? 0.9 : 1.2;
    var tFont = compact ? 3.9 : (horiz ? 5.4 : 6.6);
    out += T(pad, y + tFont * 0.92, 'Nutrition Facts', tFont, { bold: true });
    y += tFont * 0.92 + (compact ? 0.9 : 1.2);
    out += rule(pad, y, innerW, thin);
    y += compact ? 1.7 : 2.2;

    var sFont = compact ? 1.7 : (horiz ? 2.0 : 2.15);
    var fs = D.servingsOf(p);
    var servingVal = fs > 0 ? p.serving : p.total;
    if (compact) {
      /* 좁은 라벨은 한 줄에 — Serving Size 15 g · About 13 servings */
      out += T(pad, y + sFont * 1.0, 'Serving Size ' + fmtVal(servingVal, p.unit), sFont * 1.02, { bold: true });
      if (fs > 0) out += T(W - pad, y + sFont * 1.0, 'About ' + Math.round(fs) + ' servings', sFont, { anchor: 'end' });
      y += sFont * 1.5;
    } else {
      if (fs > 0) {
        var fsTxt = fs >= 3 ? 'About ' + Math.round(fs) : C.fmt1(Math.round(fs * 10) / 10);
        out += T(pad, y + sFont * 0.9, 'Servings Per Container', sFont, {});
        out += T(W - pad, y + sFont * 0.9, fsTxt, sFont, { anchor: 'end', bold: true });
        y += sFont * 1.42;
      }
      out += T(pad, y + sFont * 1.05, 'Serving Size', sFont * 1.05, { bold: true });
      out += T(W - pad, y + sFont * 1.05, fmtVal(servingVal, p.unit), sFont * 1.05, { anchor: 'end', bold: true });
      y += sFont * 1.55;
    }
    out += rule(pad, y, innerW, thick);
    y += 2.0;

    var calFont = compact ? 2.4 : (horiz ? 3.0 : 3.8);
    out += T(pad, y + calFont * 0.95, 'Calories', calFont * 0.86, { bold: true });
    out += T(W - pad, y + calFont * 0.95, C.fmtInt(vals.kcal), calFont * 1.55, { anchor: 'end', bold: true });
    y += calFont * 1.7;
    out += rule(pad, y, innerW, thick);
    y += 0.9;

    var dvHeaderFont = sFont * 0.92;
    out += T(W - pad, y + dvHeaderFont, '% Daily Value*', dvHeaderFont, { anchor: 'end', bold: true });
    y += dvHeaderFont * 1.6;

    var footFont = compact ? 1.4 : 1.7;
    var foot1 = '* Percent Daily Values are based on a 2,000 calorie diet.';
    var footTop = H - pad - Math.max(footFont * 3.4, 5.2);
    var twoCol = compact || horiz;

    if (twoCol && rows.length > 4) {
      var gapC = 3.2, colW = (innerW - gapC) / 2;
      var cut = splitRows(rows);
      var wL = rows.slice(0, cut).reduce(function (a, r) { return a + (r.indent ? 0.88 : 1); }, 0);
      var wR = rows.slice(cut).reduce(function (a, r) { return a + (r.indent ? 0.88 : 1); }, 0);
      var rh = Math.min(compact ? 5.0 : 7.0, (footTop - y) / Math.max(wL, wR));
      var base = { top: y, avail: footTop - y, pad: 0, dvW: compact ? 7.6 : 9.2, rowLines: true,
        font: compact ? 1.85 : 2.5, maxRow: compact ? 4.8 : 7.0, scale: opt.scale || 1,
        short: compact ? 'c' : 'h', tight: compact, rowH: rh };
      out += drawTable(rows.slice(0, cut), Object.assign({}, base, { x: pad, w: colW }), 'en', vals, opt);
      out += drawTable(rows.slice(cut), Object.assign({}, base, { x: pad + colW + gapC, w: colW }), 'en', vals, opt);
    } else {
      var geo = {
        top: y, avail: footTop - y, x: pad, w: innerW, pad: 0, dvW: 10.5,
        font: compact ? 2.2 : 2.8, maxRow: compact ? 4.6 : 7.2,
        rowLines: true, scale: opt.scale || 1
      };
      out += drawTable(rows, geo, 'en', vals, opt);
    }
    out += T(W / 2, H - pad - footFont * 0.35, fit(foot1, innerW, footFont), footFont, { anchor: 'middle', fill: '#444' });
    return { w: W, h: H, body: out, pad: pad };
  }

  /* ---------- 한 장 조립 ---------- */
  function single(p, opt, lang) {
    return lang === 'en' ? enLabel(p, opt) : koLabel(p, opt);
  }

  function build(p, opt) {
    opt = Object.assign({ lang: 'ko', layout: 'vertical', scale: 1, bg: 'white', border: 2, basis: 'serving', showName: true }, opt || {});
    if (!D.LAYOUTS[opt.layout]) opt.layout = 'vertical';
    var out = '', W, H, gap = 4;
    var parts = [];
    if (opt.lang === 'both') {
      var a = single(p, opt, 'ko'), b = single(p, opt, 'en');
      W = a.w + gap + b.w;
      H = Math.max(a.h, b.h);
      parts.push({ g: a, x: 0, y: (H - a.h) / 2 });
      parts.push({ g: b, x: a.w + gap, y: (H - b.h) / 2 });
    } else {
      var one = single(p, opt, opt.lang === 'en' ? 'en' : 'ko');
      W = one.w; H = one.h;
      parts.push({ g: one, x: 0, y: 0 });
    }

    if (opt.bg !== 'transparent') out += fillRect(0, 0, W, H, '#ffffff');
    parts.forEach(function (pt) {
      out += '<g transform="translate(' + r2(pt.x) + ',' + r2(pt.y) + ')">' + pt.g.body + '</g>';
    });
    if (opt.border > 0) {
      var bw = [0, 0.2, 0.35, 0.6, 0.9][Math.min(4, Math.max(0, opt.border))];
      parts.forEach(function (pt) {
        out += '<rect x="' + r2(pt.x + bw / 2) + '" y="' + r2(pt.y + bw / 2) + '" width="' + r2(pt.g.w - bw) +
          '" height="' + r2(pt.g.h - bw) + '" fill="none" stroke="' + INK + '" stroke-width="' + bw + '"/>';
      });
    }
    return { w: W, h: H, body: out };
  }

  /** pxPerMm 를 주면 그 크기의 PNG/SVG 파일용 문자열 */
  function svg(p, opt, pxPerMm) {
    var b = build(p, opt);
    var wAttr = pxPerMm ? Math.round(b.w * pxPerMm) : null;
    var hAttr = pxPerMm ? Math.round(b.h * pxPerMm) : null;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + r2(b.w) + ' ' + r2(b.h) + '"' +
      (wAttr ? ' width="' + wAttr + '" height="' + hAttr + '"' : '') +
      ' preserveAspectRatio="xMidYMid meet">' + b.body + '</svg>';
  }

  /** 미리보기용 — 화면 폭에 맞춰 줄어드는 SVG */
  function previewSvg(p, opt) {
    var b = build(p, opt);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + r2(b.w) + ' ' + r2(b.h) +
      '" style="width:100%;height:auto;display:block" preserveAspectRatio="xMidYMid meet">' + b.body + '</svg>';
  }

  global.NL.Label = { build: build, svg: svg, previewSvg: previewSvg, fmtVal: fmtVal, pctText: pctText };
})(window);
