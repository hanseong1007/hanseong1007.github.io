/* ============================================================
   제품영양성분 — label.js
   영양성분 라벨을 SVG 로 그린다(미리보기·PNG·SVG·인쇄 모두 같은 그림)
   · 국문(식약처) / 영문(FDA) / 병기
   · 세로 표준형 · 가로형 · 콤팩트형
   · % 1일 영양성분 기준치 자동 계산
   · 감열 프린터(TSC TTP-244 Pro 등)는 순수 검정(#000000)만 또렷하게 찍는다 —
     회색(#444·#c9c9c9)·준검정(#111111)을 쓰면 하프톤 도트로 깨진다.
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data;
  var FONT_KO = "'Malgun Gothic','맑은 고딕','Noto Sans KR','Apple SD Gothic Neo',Arial,sans-serif";
  var FONT_EN = "'Arial','Helvetica','Malgun Gothic','Noto Sans KR',sans-serif";
  var INK = '#000000';
  var LINE_T = 0.18;            /* 표 구분선 두께(mm) — 203dpi 에서 끊기지 않는 최소 굵기 */
  /* 콤팩트 영문 라벨은 좁아서 이름을 줄여 쓴다 */
  var EN_SHORT_H = { carb: 'Total Carb.', satFat: 'Sat. Fat' };
  var EN_SHORT_C = {
    fat: 'Fat', satFat: 'Sat Fat', transFat: 'Trans', cholesterol: 'Chol.',
    carb: 'Carb.', fiber: 'Fiber', sugar: 'Sugars', addedSugar: 'Added Sug.', protein: 'Protein',
    vitaminD: 'Vit. D', calcium: 'Calcium', iron: 'Iron', potassium: 'Potas.'
  };
  /* 사용자 원본(FDA 라벨) 본문 순서 — 국문 식약처 순서처럼 나트륨이 먼저다 */
  var EN_MAIN_ORDER = ['sodium', 'carb', 'fiber', 'sugar', 'addedSugar', 'fat', 'transFat', 'satFat', 'cholesterol', 'protein'];
  var EN_MICRO_ORDER = ['vitaminD', 'calcium', 'iron', 'potassium'];
  var EN_DISPLAY = { addedSugar: 'Added Sugars' };
  var EN_LABEL_INDENT = { fiber: 1, sugar: 1, addedSugar: 1, transFat: 1, satFat: 1 };

  /* 좁은 라벨은 값도 붙여 쓴다 — 1,500 mg → 1500mg */
  function fmtTight(v, unit) {
    var n = Number(v) || 0;
    var s = unit === 'mg' || unit === 'kcal' ? String(Math.round(n)) : (Math.abs(n) < 10 ? (Math.round(n * 10) / 10).toString().replace(/\.0$/, '') : String(Math.round(n)));
    return s + unit;
  }
  /* 영문(FDA) 값 표기 — 수치와 단위를 붙여 쓴다: 1,650mg · 0.4g · 1.5mcg */
  function enValText(v, unit) {
    var u = String(unit || 'g').replace(/㎍/g, 'mcg').replace(/µg/g, 'mcg');
    var n = Number(v) || 0;
    var s;
    if (Math.abs(n) < 10) {
      s = (Math.round(n * 10) / 10).toString();
      if (s.indexOf('.') > 0) s = s.replace(/\.0$/, '');
    } else if (Math.abs(n - Math.round(n)) > 0.001) {
      s = (Math.round(n * 10) / 10).toString();
    } else {
      s = C.fmtInt(Math.round(n));
    }
    return s + u;
  }

  function esc(s) { return C.esc(s); }
  function r2(v) { return Math.round(v * 1000) / 1000; }
  /* Arial/Liberation Sans 기준 글자 폭(em) — 줄바꿈·겹침 판단에 쓴다 */
  function charW(c) {
    if (c === 32) return 0.28;
    if (c >= 48 && c <= 57) return 0.56;
    if (c >= 65 && c <= 90) return 0.66;
    if (c >= 97 && c <= 122) return 0.50;
    if (c === 37) return 0.85;
    if (c === 46 || c === 44 || c === 39 || c === 58 || c === 59) return 0.28;
    if (c === 40 || c === 41) return 0.33;
    if (c === 45 || c === 47) return 0.33;
    if (c === 42) return 0.39;
    if (c < 128) return 0.55;
    return 0.99;
  }
  function txtW(str, font) {
    var w = 0;
    for (var i = 0; i < str.length; i++) w += font * charW(str.charCodeAt(i));
    return w;
  }
  function fit(str, maxMm, font) {
    str = String(str || '');
    if (txtW(str, font) <= maxMm) return str;
    while (str.length > 1 && txtW(str + '…', font) > maxMm) str = str.slice(0, -1);
    return str + '…';
  }
  function wrapLines(str, maxMm, font) {
    var words = String(str || '').split(' ');
    var lines = [], cur = '';
    words.forEach(function (w) {
      var test = cur ? (cur + ' ' + w) : w;
      if (!cur || txtW(test, font) <= maxMm) cur = test;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }
  function T(x, y, str, font, opts) {
    opts = opts || {};
    var anchor = opts.anchor || 'start';
    var weight = opts.bold ? '700' : '400';
    var fill = opts.fill || INK;
    var fam = opts.font || FONT_KO;
    return '<text x="' + r2(x) + '" y="' + r2(y) + '" font-family="' + fam + '" font-size="' + r2(font) +
      '" font-weight="' + weight + '" fill="' + fill + '" text-anchor="' + anchor + '">' + esc(str) + '</text>';
  }
  function rule(x, y, w, t, color) {
    return '<rect x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + r2(t) +
      '" fill="' + (color || INK) + '" shape-rendering="crispEdges"/>';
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

  /* ---------- 공통 표 ----------
     geo.fda = true 이면 영문 FDA 양식: 값(단위 붙임) / %(기준치 없으면 -) 컬럼.
     geo.absent[key] = true 이면 값 자리에 '-' (값을 입력하지 않은 영양소). */
  function drawTable(rows, geo, lang, vals, opt) {
    var out = '';
    if (!rows.length) return out;
    var weights = rows.map(function (r) { return r.indent ? 0.88 : 1; });
    var wsum = weights.reduce(function (a, b) { return a + b; }, 0);
    var rowH = geo.rowH || Math.min(geo.maxRow, geo.avail / wsum);
    var font = Math.min(geo.font, rowH * (geo.fontRatio || 0.68), rowH * 0.80) * (opt.scale || 1);
    if (font < 1.5) font = 1.5;
    var dvFont = font * 0.94;
    var labelLeft = geo.x + geo.pad;
    var rightEdge = geo.x + geo.w - geo.pad;
    var dvRight = rightEdge;
    var slashX = geo.fda ? (rightEdge - geo.dvW + 1.6) : 0;
    var valueRight = geo.fda ? (slashX - 1.6) : (geo.dvW > 0 ? rightEdge - geo.dvW : rightEdge);
    var maxW = geo.w - geo.pad * 2;
    var fam = lang === 'en' ? FONT_EN : FONT_KO;
    var tight = geo.tight;

    function labelOf(row) {
      if (lang === 'en') {
        if (geo.short === 'c' && EN_SHORT_C[row.key]) return EN_SHORT_C[row.key];
        if (geo.short === 'h' && EN_SHORT_H[row.key]) return EN_SHORT_H[row.key];
        return EN_DISPLAY[row.key] || row.en;
      }
      return row.ko;
    }
    function isAbsent(row) { return !!(geo.fda && geo.absent && geo.absent[row.key]); }
    function valOf(row) {
      if (geo.fda) return isAbsent(row) ? '-' : enValText(vals[row.key], row.unit);
      var v = vals[row.key] || 0;
      return tight ? fmtTight(v, row.unit) : fmtVal(v, row.unit);
    }
    function pctOf(row) {
      if (!(geo.dvW > 0)) return '';
      var v = vals[row.key] || 0, dv = D.dvOf(row, lang);
      if (geo.fda) return dv > 0 ? pctText(v, dv) : '-';
      return pctText(v, dv);
    }

    /* 좁은 라벨(병기 반쪽 등)에서 이름·값·% 가 서로 겹치지 않도록 한 번에 줄인다 */
    var availL = maxW - (geo.dvW > 0 ? geo.dvW : 0);
    var worstL = 0, worstR = 0;
    rows.forEach(function (row) {
      var ind = (row.indent || 0) * Math.max(1.4, font * 0.95);
      var pt = pctOf(row);
      var needL = ind + txtW(labelOf(row), font) + 1.0 + txtW(valOf(row), font) + (geo.fda ? 0 : (pt ? 1.0 + txtW(pt, dvFont) : 0));
      if (needL > worstL) worstL = needL;
      if (geo.fda && pt) {
        var needR = 0.33 * font + 0.9 + txtW(pt, dvFont);
        if (needR > worstR) worstR = needR;
      }
    });
    if (worstL > availL && worstL > 0) {
      var k = availL / worstL;
      if (k < 1) { font = Math.max(1.2, font * k); dvFont = font * 0.94; }
    }
    if (geo.fda && worstR > geo.dvW && worstR > 0) {
      var k2 = geo.dvW / worstR;
      if (k2 < 1) dvFont = Math.max(1.1, dvFont * k2);
    }

    var y = geo.top;
    rows.forEach(function (row, i) {
      var v = vals[row.key] || 0;
      var indent = (row.indent || 0) * Math.max(1.4, font * 0.95);
      var base = y + rowH * 0.68;
      var boldLabel = lang === 'en' ? !row.indent : false;
      var boldVal = geo.fda ? false : (lang === 'en' && !row.indent);
      out += T(labelLeft + indent, base, labelOf(row), font, { bold: boldLabel, font: fam });
      out += T(valueRight, base, valOf(row), font, { anchor: 'end', bold: boldVal, font: fam });
      if (geo.dvW > 0) {
        var pt = pctOf(row);
        if (geo.fda) {
          out += T(slashX, base, '/', font, { anchor: 'middle', font: fam });
          if (pt) out += T(dvRight, base, pt, dvFont, { anchor: 'end', font: fam });
        } else if (pt) {
          out += T(dvRight, base, pt, dvFont, { anchor: 'end', bold: lang === 'en', font: fam });
        }
      }
      if (geo.thickAfter && row.key === geo.thickAfter && i < rows.length - 1) {
        out += rule(geo.x + geo.pad, y + rowH - 0.3, geo.w - geo.pad * 2, 0.6, INK);
      } else if (i < rows.length - 1 && geo.rowLines) {
        out += rule(geo.x + geo.pad, y + rowH - LINE_T / 2, geo.w - geo.pad * 2, LINE_T, INK);
      }
      y += rowH;
    });
    return out;
  }

  function rowObj(key) {
    var d = D.N[key];
    return {
      key: key, ko: d.ko, en: EN_DISPLAY[key] || d.en, unit: d.unit,
      indent: EN_LABEL_INDENT[key] != null ? EN_LABEL_INDENT[key] : (d.indent || 0),
      koDv: d.koDv, enDv: d.enDv, isKcal: false
    };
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
    var footFont = opt.layout === 'compact' ? 1.85 : 1.9;

    /* 가로형 — 왼쪽 안내 + 오른쪽 표 */
    if (opt.layout === 'horizontal') {
      var leftW = 32, gap = 2.4;
      var lx = pad, cx = lx + leftW / 2;
      var y = pad;
      if (opt.showName && p.koName) {
        out += T(cx, y + 2.4, fit(p.koName, leftW, 2.5), 2.5, { anchor: 'middle', bold: true });
        y += 3.2;
      }
      out += T(cx, y + 4.0, '영양정보', 4.4, { anchor: 'middle', bold: true });
      y += 4.0 + 1.4;
      out += rule(lx, y, leftW, 0.45);
      y += 2.6;
      subLines.forEach(function (s) {
        out += T(cx, y + 1.85, fit(s, leftW, 1.8), 1.8, { anchor: 'middle' });
        y += 2.55;
      });
      out += T(cx, H - pad - 1.1, fit(foot, leftW, footFont), footFont, { anchor: 'middle', fill: INK });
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
    out += rule(pad, yy, innerW, 0.5);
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
    out += T(W / 2, H - pad - 0.2, fit(foot, innerW, footFont), footFont, { anchor: 'middle', fill: INK });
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

  /* ---------- 영문 라벨 (FDA Nutrition Facts) ----------
     사용자 원본 라벨 양식:
       Nutrition Facts (가운데) → 1 Serving Per Container
       → Serving Size 1 serving 3.527oz (100g) → 굵은 선
       → Amount Per Serving / Calories + 수치 → 굵은 선 → % Daily Value*
       → Sodium … Protein (수치 / %) → 굵은 선
       → Vitamin D · Calcium · Iron · Potassium (수치 / %) → 굵은 선 → 각주
     모든 글자·선은 순수 검정(#000000). */
  function enServingLine(v, unit) {
    if (unit === 'g') {
      var oz = Math.round(v / 28.3495 * 1000) / 1000;
      return '1 serving ' + oz + 'oz (' + fmtTight(v, unit) + ')';
    }
    return '1 serving ' + fmtVal(v, unit);
  }

  function enLabel(p, opt) {
    var L = D.LAYOUTS[opt.layout];
    var W = (opt.size && opt.size.w) || L.w, H = (opt.size && opt.size.h) || L.h;
    var compact = opt.layout === 'compact', horiz = opt.layout === 'horizontal';
    var pad = compact ? 2.6 : (horiz ? 3.2 : 2.6);
    var innerW = W - pad * 2;
    var av = D.valuesAt(p, opt.basis === '100g' ? '100g' : (D.servingsOf(p) > 0 ? 'serving' : 'total'));
    var vals = av.values;
    var out = '', y = pad;

    /* 값이 아예 없는 영양소는 '-' 로 표시한다 */
    var absent = {};
    EN_MAIN_ORDER.concat(EN_MICRO_ORDER).forEach(function (k) {
      absent[k] = (p.n[k] == null || p.n[k] === '');
    });

    /* 행 구성 — 본문 10종(고정) + 비타민·무기질 4종(고정) + 값이 있는 추가 영양소·직접 입력 */
    var mainRows = EN_MAIN_ORDER.map(rowObj);
    var microRows = EN_MICRO_ORDER.map(rowObj);
    D.rowsFor(p, 'en').forEach(function (r) {
      if (EN_MAIN_ORDER.indexOf(r.key) >= 0 || EN_MICRO_ORDER.indexOf(r.key) >= 0) return;
      if (r.key === 'kcal' || r.isKcal) return;
      microRows.push(r);
    });

    var thick = compact ? 0.75 : 1.0;
    var scale = opt.scale || 1;

    /* 1. 제목 — 가운데 정렬, 너무 두껍지 않게 */
    var tFont = compact ? 3.5 : (horiz ? 4.6 : Math.max(4.2, Math.min(5.6, H * 0.062)));
    tFont = Math.min(tFont, innerW / txtW('Nutrition Facts', 1) * 0.96);
    out += T(W / 2, y + tFont * 0.82, 'Nutrition Facts', tFont, { anchor: 'middle', bold: true, font: FONT_EN });
    y += tFont * 1.02;
    out += rule(pad, y - 0.35, innerW, LINE_T);       /* 제목 아래 얇은 선 */
    y += 0.5;

    /* 2. Servings Per Container · Serving Size */
    var sFont = compact ? 1.75 : (horiz ? 2.0 : Math.max(1.9, Math.min(2.35, H * 0.028)));
    var fs = D.servingsOf(p);
    var servingVal = fs > 0 ? p.serving : p.total;
    if (compact) {
      var cLine = 'Serving Size ' + fmtTight(servingVal, p.unit);
      var cRight = fs > 0 ? (Math.abs(fs - 1) < 0.05 ? '1 serving' : ('About ' + Math.round(fs) + ' servings')) : '';
      var cW = txtW(cLine, sFont * 1.04) + (cRight ? txtW(cRight, sFont) + 2 : 0);
      if (cW > innerW) sFont = Math.max(1.4, sFont * innerW / cW);
      out += T(pad, y + sFont, cLine, sFont * 1.04, { bold: true, font: FONT_EN });
      if (cRight && txtW(cLine, sFont * 1.04) + txtW(cRight, sFont) + 2 <= innerW) {
        out += T(W - pad, y + sFont, cRight, sFont, { anchor: 'end', font: FONT_EN });
      }
      y += sFont * 1.5;
    } else {
      if (fs > 0) {
        var fsN = Math.round(fs * 10) / 10;
        var fsTxt = fsN + (fsN === 1 ? ' Serving Per Container' : ' Servings Per Container');
        var fsF = Math.min(sFont, innerW / txtW(fsTxt, 1) * 0.98);
        out += T(pad, y + fsF * 0.95, fsTxt, fsF, { font: FONT_EN });
        y += fsF * 1.3;
      }
      var sLabel = 'Serving Size';
      var sLong = enServingLine(servingVal, p.unit);
      var sVal = sLong;
      var sW = txtW(sLabel, sFont * 1.04) + 2.0 + txtW(sVal, sFont * 1.04);
      if (sW > innerW) {
        sVal = fmtTight(servingVal, p.unit);
        sW = txtW(sLabel, sFont * 1.04) + 2.0 + txtW(sVal, sFont * 1.04);
      }
      var sf2 = sW > innerW ? Math.max(1.4, sFont * innerW / sW) : sFont;
      out += T(pad, y + sf2 * 1.0, sLabel, sf2 * 1.04, { bold: true, font: FONT_EN });
      out += T(pad + txtW(sLabel, sf2 * 1.04) + 2.0, y + sf2 * 1.0, sVal, sf2 * 1.04, { font: FONT_EN });
      y += sf2 * 1.42;
    }
    out += rule(pad, y, innerW, thick); y += 0.8;

    /* 3. Amount Per Serving + Calories */
    var calFont = compact ? 2.2 : (horiz ? 2.9 : Math.max(3.1, Math.min(4.2, H * 0.047)));
    var numFont = calFont * 1.35;
    var kcalStr = C.fmtInt(vals.kcal);
    var calW = txtW('Calories', calFont * 0.92) + 2 + txtW(kcalStr, numFont);
    if (calW > innerW) { var ck = innerW / calW; calFont *= ck; numFont *= ck; }
    var aFont = sFont * (compact ? 0.95 : 1.0);
    /* 좁은 병기 라벨에서 ‘Amount Per Serving’ 이 칼로리 숫자와 겹치지 않게 */
    var amountAvail = innerW - txtW(kcalStr, numFont) - 1.5;
    var aNeed = txtW('Amount Per Serving', aFont);
    if (aNeed > amountAvail && amountAvail > 4) aFont = Math.max(1.4, aFont * amountAvail / aNeed);
    out += T(pad, y + aFont * 0.95, 'Amount Per Serving', aFont, { font: FONT_EN, bold: true });
    y += aFont * 1.15;
    var calBase = y + numFont * 0.78;
    out += T(pad, calBase, 'Calories', calFont * 0.92, { bold: true, font: FONT_EN });
    out += T(W - pad, calBase, kcalStr, numFont, { anchor: 'end', bold: true, font: FONT_EN });
    y = calBase + numFont * 0.15 + 0.7;
    out += rule(pad, y, innerW, thick); y += 0.8;

    /* 4. % Daily Value* */
    var dvHeaderFont = Math.min(sFont * 0.95, innerW / txtW('% Daily Value*', 1) * 0.98);
    out += T(W - pad, y + dvHeaderFont, '% Daily Value*', dvHeaderFont, { anchor: 'end', bold: true, font: FONT_EN });
    y += dvHeaderFont * 1.25;
    out += rule(pad, y, innerW, LINE_T);
    y += 0.5;

    /* 5. 각주 — 아래에서부터 자리 잡는다 */
    var footFont = 1.85;
    var footText = compact
      ? '* Percent Daily Values are based on a 2,000 calorie diet.'
      : '* The % Daily Value (DV) tells you how much a nutrient in a serving of food contributes to a daily diet. 2,000 calories a day is used for general nutrition advice.';
    var footLines = wrapLines(footText, innerW, footFont);
    var footLineH = footFont * 1.2;
    var footH = footLines.length * footLineH;
    var footTop = H - pad - footH;
    var tableBottom = footTop - 1.1;
    out += rule(pad, footTop - 0.7, innerW, compact ? 0.55 : 0.65);
    footLines.forEach(function (ln, i) {
      out += T(W / 2, footTop + footFont * 0.95 + i * footLineH, ln, footFont, { anchor: 'middle', font: FONT_EN });
    });

    /* 6. 표 */
    if (compact || horiz) {
      /* 좁은 라벨은 두 칸으로 나눠 담는다 */
      var allRows = mainRows.concat(microRows);
      var gapC = 3.2, colW = (innerW - gapC) / 2;
      var cut = splitRows(allRows);
      var left = allRows.slice(0, cut), right = allRows.slice(cut);
      var rh = Math.min(compact ? 5.0 : 6.6, (tableBottom - y) / Math.max(1, Math.max(left.length, right.length)));
      var dvWc = compact ? 6.8 : Math.min(9.2, colW * 0.30);
      var base = {
        top: y, pad: 0, dvW: dvWc, rowLines: true, fda: true, absent: absent,
        font: compact ? 1.85 : 2.4, maxRow: compact ? 4.8 : 7.0, scale: scale,
        short: compact ? 'c' : 'h', rowH: rh, fontRatio: 0.74
      };
      out += drawTable(left, Object.assign({}, base, { x: pad, w: colW }), 'en', vals, opt);
      out += drawTable(right, Object.assign({}, base, { x: pad + colW + gapC, w: colW }), 'en', vals, opt);
    } else {
      /* 세로형 — 본문(10종) → 굵은 선 → 비타민·무기질(4종) */
      var secGap = 1.3;                               /* 굵은 선 + 위아래 숨 */
      var availH = Math.max(6, tableBottom - y - secGap);
      var rowH = Math.min(7.2, availH / Math.max(1, mainRows.length + microRows.length));
      var dvW = Math.min(compact ? 7.6 : 10.5, Math.max(7.0, innerW * 0.20));
      var geoM = {
        top: y, x: pad, w: innerW, pad: 0, dvW: dvW, rowLines: true, fda: true, absent: absent,
        font: compact ? 2.1 : 2.8, maxRow: compact ? 4.6 : 7.2, scale: scale,
        rowH: rowH, fontRatio: 0.80
      };
      out += drawTable(mainRows, geoM, 'en', vals, opt);
      var y2 = y + rowH * mainRows.length;
      out += rule(pad, y2 + 0.25, innerW, 0.6);
      var geoMicro = Object.assign({}, geoM, { top: y2 + secGap });
      out += drawTable(microRows, geoMicro, 'en', vals, opt);
    }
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

  global.NL.Label = {
    build: build, svg: svg, previewSvg: previewSvg, fmtVal: fmtVal, pctText: pctText, enValText: enValText,
    INK: INK, LINE_T: LINE_T, FONT_KO: FONT_KO, FONT_EN: FONT_EN
  };
})(window);
