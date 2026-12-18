/* ============================================================
   제품영양성분 — label.js
   영양성분 라벨을 SVG 로 그린다(미리보기·PNG·SVG·인쇄 모두 같은 그림)
   · 국문(식약처) / 영문(FDA) / 병기
   · 세로 표준형 · 가로형 · 콤팩트형
   · % 1일 영양성분 기준치 자동 계산
   · 글꼴 선택(고딕·나눔고딕·노토산스·바탕/명조·굵은 고딕) · 글자 크기 배율
   · 상하 균등 자동 정렬(opt.stretch) — 위·아래 여백 사이에 첫 줄과 각주를 맞추고
     행 높이·섹션 간격을 고르게 배분한다.
   · 감열 프린터(TSC TTP-244 Pro 등)는 순수 검정(#000000)만 또렷하게 찍는다 —
     회색(#444·#c9c9c9)·준검정(#111111)을 쓰면 하프톤 도트로 깨진다.
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data;
  var FONT_KO = "'Malgun Gothic','맑은 고딕','Noto Sans KR','Apple SD Gothic Neo',Arial,sans-serif";
  var FONT_EN = "'Arial','Helvetica','Malgun Gothic','Noto Sans KR',sans-serif";
  /* 글꼴 선택 — 앞쪽에 웹폰트(Google Fonts), 뒤쪽에 기기에 있는 글꼴을 차례로 둔다 */
  var FONT_OPTIONS = [
    { id: 'gothic', name: '고딕 (기본)', ko: FONT_KO, en: FONT_EN },
    { id: 'nanum', name: '나눔고딕', ko: "'Nanum Gothic','Malgun Gothic','Noto Sans KR','Apple SD Gothic Neo',sans-serif", en: "'Nanum Gothic','Arial','Helvetica',sans-serif" },
    { id: 'noto', name: '노토산스', ko: "'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif", en: "'Noto Sans KR','Arial','Helvetica',sans-serif" },
    { id: 'myeongjo', name: '바탕·명조', ko: "'Nanum Myeongjo','Batang','AppleMyungjo','Malgun Gothic',serif", en: "'Nanum Myeongjo','Georgia','Times New Roman',serif" },
    { id: 'black', name: '굵은 고딕', ko: "'Black Han Sans','Arial Black','Impact','Malgun Gothic',sans-serif", en: "'Black Han Sans','Arial Black','Impact',sans-serif" }
  ];
  function fontStack(key, lang) {
    for (var i = 0; i < FONT_OPTIONS.length; i++) if (FONT_OPTIONS[i].id === key) {
      return lang === 'en' ? FONT_OPTIONS[i].en : FONT_OPTIONS[i].ko;
    }
    return lang === 'en' ? FONT_EN : FONT_KO;
  }
  var INK = '#000000';
  var LINE_T = 0.18;            /* 표 구분선 두께(mm) — 203dpi 에서 끊기지 않는 최소 굵기 */
  /* 한글 글자 상자(line box) 기준 — Noto Sans KR 등 한글 글꼴은 글자 위로 1.18em, 아래로 0.28em 여유가 있어
     글자가 겹쳐 보이지 않아도 상자가 겹친다. 줄 사이는 상자 높이(1.46em) 이상으로 잡는다 */
  var KO_ASC = 1.18, KO_DESC = 0.28, KO_LH = KO_ASC + KO_DESC;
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
     geo.absent[key] = true 이면 값 자리에 '-' (값을 입력하지 않은 영양소).
     geo.scale 로 행 글자 배율을 따로 줄 수 있다(없으면 opt.scale). */
  function drawTable(rows, geo, lang, vals, opt) {
    var out = '';
    if (!rows.length) return out;
    var scaleF = geo.scale != null ? geo.scale : (opt.scale || 1);
    var rowH = geo.rowH || Math.min(geo.maxRow || 999, geo.avail / Math.max(1, rows.length));
    var font = Math.min(geo.font * scaleF, rowH * (geo.fontRatio || 0.68), rowH * 0.80);
    if (font < 1.2) font = 1.2;
    var dvFont = font * 0.94;
    var labelLeft = geo.x + geo.pad;
    var rightEdge = geo.x + geo.w - geo.pad;
    var dvRight = rightEdge;
    var slashX = geo.fda ? (rightEdge - geo.dvW + 1.6) : 0;
    var valueRight = geo.fda ? (slashX - 1.6) : (geo.dvW > 0 ? rightEdge - geo.dvW : rightEdge);
    var maxW = geo.w - geo.pad * 2;
    var fam = geo.fam || (lang === 'en' ? FONT_EN : FONT_KO);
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
      var indent = (row.indent || 0) * Math.max(1.4, font * 0.95);
      /* 행 높이가 커져도 글자가 행 가운데에 오도록 (기존 rowH*0.68 과 같은 자리) */
      var base = y + rowH * 0.5 + font * 0.27;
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
    var compact = opt.layout === 'compact';
    var pad = compact ? 2.6 : 3.4;
    var innerW = W - pad * 2;
    var av = D.valuesAt(p, opt.basis);
    var vals = av.values;
    var rows = D.rowsFor(p, 'ko').filter(function (r) { return !r.isKcal; });
    var scale = opt.scale || 1;
    var famKo = fontStack(opt.font, 'ko');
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
    var hasName = !!(opt.showName && p.koName);

    /* 가로형 — 왼쪽 안내 + 오른쪽 표 */
    if (opt.layout === 'horizontal') {
      var hs = Math.min(scale, 2.0);
      var leftW = 32, gap = 2.4;
      var lx = pad, cx = lx + leftW / 2;
      var y = pad;
      if (hasName) {
        var nFh = 2.5 * hs;
        out += T(cx, y + nFh * KO_ASC, fit(p.koName, leftW, nFh), nFh, { anchor: 'middle', bold: true, font: famKo });
        y += nFh * KO_LH + 0.25 * hs;
      }
      var hTitle = 4.4 * hs;
      out += T(cx, y + hTitle * KO_ASC, '영양정보', hTitle, { anchor: 'middle', bold: true, font: famKo });
      var hRuleY = y + hTitle * KO_LH + 0.2 * hs;
      out += rule(lx, hRuleY, leftW, 0.45);
      y = hRuleY + 0.5 + 1.8 * hs;
      var hSub = 1.8 * hs;
      subLines.forEach(function (s) {
        out += T(cx, y + hSub * KO_ASC, fit(s, leftW, hSub), hSub, { anchor: 'middle', font: famKo });
        y += hSub * 1.5;
      });
      var hFoot = 1.9 * hs;
      out += T(cx, H - pad - hFoot * KO_DESC - 0.1, fit(foot, leftW, hFoot), hFoot, { anchor: 'middle', fill: INK, font: famKo });
      var tx = lx + leftW + gap, tw = W - pad - tx; 
      var geoH = {
        top: pad + 0.6, avail: H - pad * 2 - 1.4, x: tx, w: tw, pad: 0, dvW: 10,
        rowLines: true, font: 3.0, maxRow: 8.2, scale: hs, fontRatio: 0.64, fam: famKo
      };
      out += drawTable(rows, geoH, 'ko', vals, opt);
      return { w: W, h: H, body: out, pad: pad, eff: hs };
    }

    /* 세로 표준형 · 콤팩트형 — 위에서 아래로 */
    /* 상하 균등 자동 정렬: 위·아래 여백 사이에 첫 줄(제품명/영양정보)부터 각주 끝까지 고르게 채운다 */
    if (opt.stretch && !compact) {
      function koMetrics(sc) {
        var nf = 2.6 * sc, tf = 4.8 * sc, sf = 2.1 * sc, ff = 1.9 * sc;
        var nameH = hasName ? nf * KO_LH + 0.35 : 0;
        var titleH = tf * KO_LH;
        var ruleGap = 0.25;
        var ruleToSub = Math.max(1.6, 2.2 * sc);
        var subH = subLines.length * sf * 1.5;
        var subGap = Math.max(1.0, 1.4 * sc);
        var footH = ff * KO_LH;
        var footGap = Math.max(1.0, 1.4 * sc);
        var above = nameH + titleH + ruleGap + 0.5 + ruleToSub + subH + subGap;
        var below = footH + footGap;
        return {
          nf: nf, tf: tf, sf: sf, ff: ff, nameH: nameH, titleH: titleH, ruleGap: ruleGap,
          ruleToSub: ruleToSub, subH: subH, subGap: subGap, footH: footH, footGap: footGap,
          above: above, below: below, table: H - above - below
        };
      }
      var nRowsK = Math.max(1, rows.length);
      /* 글자를 키우다 행 높이가 모자라면 표 글자가 오히려 작아진다 — 그 경계(최대 배율)를 찾는다 */
      var loK = 0.3, hiK = 3.2, peakK = 0.3, midK;
      for (var bK = 0; bK < 26; bK++) {
        midK = (loK + hiK) / 2;
        if (nRowsK * (3.0 * midK / 0.64) <= koMetrics(midK).table) { peakK = midK; loK = midK; } else hiK = midK;
      }
      var sK = Math.min(scale, Math.max(1, peakK));
      var mK = koMetrics(sK);
      var yk = 0;
      if (hasName) {
        out += T(W / 2, yk + mK.nf * KO_ASC, fit(p.koName, innerW, mK.nf), mK.nf, { anchor: 'middle', bold: true, font: famKo });
        yk += mK.nameH;
      }
      var titleBaseK = yk + mK.tf * KO_ASC;
      out += T(W / 2, titleBaseK, '영양정보', mK.tf, { anchor: 'middle', bold: true, font: famKo });
      var ruleYK = titleBaseK + mK.tf * KO_DESC + mK.ruleGap;
      out += rule(pad, ruleYK, innerW, 0.5);
      yk = ruleYK + 0.5 + mK.ruleToSub;
      subLines.forEach(function (s) {
        out += T(W / 2, yk + mK.sf * KO_ASC, fit(s, innerW, mK.sf), mK.sf, { anchor: 'middle', font: famKo });
        yk += mK.sf * 1.5;
      });
      yk += mK.subGap;
      /* 각주 — 글자 상자 아래끝을 아래 여백 선에 맞춘다 */
      out += T(W / 2, H - mK.ff * KO_DESC, fit(foot, innerW, mK.ff), mK.ff, { anchor: 'middle', fill: INK, font: famKo });
      var tableTopK = yk, tableBotK = H - mK.footH - mK.footGap;
      var rowHK = Math.max(0.5, (tableBotK - tableTopK) / nRowsK);
      var geoK = {
        top: tableTopK, x: pad, w: innerW, pad: 0, dvW: 10.5,
        rowLines: true, font: 3.0, rowH: rowHK, scale: sK, fontRatio: 0.64, fam: famKo
      };
      out += drawTable(rows, geoK, 'ko', vals, opt);
      return { w: W, h: H, body: out, pad: 0, eff: sK };
    }

    /* 일반 세로/콤팩트 — 글자 배율을 모든 글자에 고르게 적용하되 넘치지 않게 배율을 조절한다 */
    var sN = scale;
    if (compact && sN > 1) {
      var wsum0 = Math.max(1, rows.length);
      while (sN > 1) {
        var fT = 3.8 * sN, fS = 1.85 * sN, fF = 1.85 * sN, fN = 2.6 * sN;
        var yFix = pad + (hasName ? fN * 1.40 + 0.1 : 0) + fT * 1.46 + 0.15 + 0.5 + 2.0 + subLines.length * fS * 1.42 + 0.8;
        var footRes = pad + fF * 1.46 + 0.8;
        if (H - footRes - yFix - 0.8 >= wsum0 * 1.75) break;
        sN -= 0.05;
      }
    }
    var nameFn = 2.6 * sN, titleFn = (compact ? 3.8 : 4.8) * sN, subFn = (compact ? 1.85 : 2.1) * sN, footFn = (compact ? 1.85 : 1.9) * sN;
    /* 콤팩트형은 46mm 높이에 10줄을 넣어야 해서 위·아래 숨을 조금 줄인다 */
    var vLH = compact ? 1.40 : KO_LH;
    var vSub = compact ? 1.42 : 1.5;
    var vRuleGap = compact ? 0.15 : 0.25;
    var vRuleToSub = compact ? 2.0 : 2.4;
    var vSubGap = compact ? 0.8 : 1.4;
    var yy = pad;
    if (hasName) {
      out += T(W / 2, yy + nameFn * KO_ASC, fit(p.koName, innerW, nameFn), nameFn, { anchor: 'middle', bold: true, font: famKo });
      yy += nameFn * vLH + (compact ? 0.1 : 0.35 * sN);
    }
    var titleBaseN = yy + titleFn * KO_ASC;
    out += T(W / 2, titleBaseN, '영양정보', titleFn, { anchor: 'middle', bold: true, font: famKo });
    var ruleYN = titleBaseN + titleFn * KO_DESC + vRuleGap;
    out += rule(pad, ruleYN, innerW, 0.5);
    yy = ruleYN + 0.5 + vRuleToSub;

    subLines.forEach(function (s) {
      out += T(W / 2, yy + subFn * KO_ASC, fit(s, innerW, subFn), subFn, { anchor: 'middle', font: famKo });
      yy += subFn * vSub;
    });
    yy += vSubGap;

    var footTop = compact ? (H - pad - footFn * KO_LH - 0.8) : (H - pad - Math.max(footFn * 3.4, 5.0));
    var geo2 = {
      top: yy, avail: Math.max(2, footTop - yy - (compact ? 0.8 : 1.0)),
      font: compact ? 2.5 : 3.0, maxRow: compact ? 4.9 : 7.8,
      x: pad, w: innerW, pad: 0, dvW: compact ? 9 : 10.5,
      rowLines: true, scale: sN, fontRatio: compact ? 0.64 : 0.66, fam: famKo
    };
    out += drawTable(rows, geo2, 'ko', vals, opt);
    out += T(W / 2, H - pad - footFn * KO_DESC - (compact ? 0.2 : 0), fit(foot, innerW, footFn), footFn, { anchor: 'middle', fill: INK, font: famKo });
    return { w: W, h: H, body: out, pad: pad, eff: sN };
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
    var scale = opt.scale || 1;
    var famEn = fontStack(opt.font, 'en');
    var stretch = !!opt.stretch && !compact && !horiz;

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
    var fsN = D.servingsOf(p);
    var servingVal = fsN > 0 ? p.serving : p.total;
    var kcalStr = C.fmtInt(vals.kcal);
    var footText = compact
      ? '* Percent Daily Values are based on a 2,000 calorie diet.'
      : '* The % Daily Value (DV) tells you how much a nutrient in a serving of food contributes to a daily diet. 2,000 calories a day is used for general nutrition advice.';

    /* 위쪽 머리(제목 ~ % Daily Value*) — 배율 sc 로 그리고, 다음 y 를 돌려준다 */
    function enTop(sc) {
      var o = '';
      var y0 = stretch ? 0 : pad;

      /* 1. 제목 */
      var tFont = (compact ? 3.5 : (horiz ? 4.6 : Math.max(4.2, Math.min(5.6, H * 0.062)))) * sc;
      tFont = Math.min(tFont, innerW / txtW('Nutrition Facts', 1) * 0.96);
      o += T(W / 2, y0 + tFont * 0.90, 'Nutrition Facts', tFont, { anchor: 'middle', bold: true, font: famEn });
      y0 += tFont * 1.02;
      o += rule(pad, y0 - 0.35, innerW, LINE_T);       /* 제목 아래 얇은 선 */
      y0 += 0.5;

      /* 2. Servings Per Container · Serving Size */
      var sFont = (compact ? 1.75 : (horiz ? 2.0 : Math.max(1.9, Math.min(2.35, H * 0.028)))) * sc;
      if (compact) {
        var cLine = 'Serving Size ' + fmtTight(servingVal, p.unit);
        var cRight = fsN > 0 ? (Math.abs(fsN - 1) < 0.05 ? '1 serving' : ('About ' + Math.round(fsN) + ' servings')) : '';
        var cW = txtW(cLine, sFont * 1.04) + (cRight ? txtW(cRight, sFont) + 2 : 0);
        if (cW > innerW) sFont = Math.max(1.4, sFont * innerW / cW);
        o += T(pad, y0 + sFont, cLine, sFont * 1.04, { bold: true, font: famEn });
        if (cRight && txtW(cLine, sFont * 1.04) + txtW(cRight, sFont) + 2 <= innerW) {
          o += T(W - pad, y0 + sFont, cRight, sFont, { anchor: 'end', font: famEn });
        }
        y0 += sFont * 1.5;
      } else {
        if (fsN > 0) {
          var fsNn = Math.round(fsN * 10) / 10;
          var fsTxt = fsNn + (fsNn === 1 ? ' Serving Per Container' : ' Servings Per Container');
          var fsF = Math.min(sFont, innerW / txtW(fsTxt, 1) * 0.98);
          o += T(pad, y0 + fsF * 0.95, fsTxt, fsF, { font: famEn });
          y0 += fsF * 1.3;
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
        o += T(pad, y0 + sf2 * 1.0, sLabel, sf2 * 1.04, { bold: true, font: famEn });
        o += T(pad + txtW(sLabel, sf2 * 1.04) + 2.0, y0 + sf2 * 1.0, sVal, sf2 * 1.04, { font: famEn });
        y0 += sf2 * 1.42;
      }
      o += rule(pad, y0, innerW, thick); y0 += 0.8;

      /* 3. Amount Per Serving + Calories */
      var calFont = (compact ? 2.2 : (horiz ? 2.9 : Math.max(3.1, Math.min(4.2, H * 0.047)))) * sc;
      var numFont = calFont * 1.35;
      var calW = txtW('Calories', calFont * 0.92) + 2 + txtW(kcalStr, numFont);
      if (calW > innerW) { var ck = innerW / calW; calFont *= ck; numFont *= ck; }
      var aFont = sFont * (compact ? 0.95 : 1.0);
      /* 좁은 병기 라벨에서 ‘Amount Per Serving’ 이 칼로리 숫자와 겹치지 않게 */
      var amountAvail = innerW - txtW(kcalStr, numFont) - 1.5;
      var aNeed = txtW('Amount Per Serving', aFont);
      if (aNeed > amountAvail && amountAvail > 4) aFont = Math.max(1.4, aFont * amountAvail / aNeed);
      o += T(pad, y0 + aFont * 0.95, 'Amount Per Serving', aFont, { font: famEn, bold: true });
      y0 += aFont * 1.15;
      var calBase = y0 + numFont * 0.78;
      o += T(pad, calBase, 'Calories', calFont * 0.92, { bold: true, font: famEn });
      o += T(W - pad, calBase, kcalStr, numFont, { anchor: 'end', bold: true, font: famEn });
      y0 = calBase + numFont * 0.15 + 0.7;
      o += rule(pad, y0, innerW, thick); y0 += 0.8;

      /* 4. % Daily Value* */
      var dvHeaderFont = Math.min(sFont * 0.95, innerW / txtW('% Daily Value*', 1) * 0.98);
      o += T(W - pad, y0 + dvHeaderFont, '% Daily Value*', dvHeaderFont, { anchor: 'end', bold: true, font: famEn });
      y0 += dvHeaderFont * 1.25;
      o += rule(pad, y0, innerW, LINE_T);
      y0 += 0.5;
      return { out: o, y: y0 };
    }

    /* 각주 — 아래에서부터 자리 잡는다 */
    function enFoot(sc) {
      var footFont = 1.85 * sc;
      var footLines = wrapLines(footText, innerW, footFont);
      var footLineH = footFont * 1.2;
      return { font: footFont, lines: footLines, lineH: footLineH, h: footLines.length * footLineH };
    }

    var allCount = mainRows.length + microRows.length;
    var sEff = scale;
    if (stretch) {
      /* 배율을 키우다 표 글자가 행 높이에 눌려 오히려 작아지는 경계(최대 배율)를 찾는다.
         100% 아래로는 이 경계 때문에 줄이지 않는다(작게는 그대로 작게). */
      var loE = 0.3, hiE = 3.2, peakE = 0.3, midE;
      for (var bE = 0; bE < 26; bE++) {
        midE = (loE + hiE) / 2;
        var tbE = enTop(midE), fbE = enFoot(midE);
        var areaE = (H - fbE.h - 1.1) - tbE.y;
        if (areaE >= allCount * (2.8 * midE / 0.8)) { peakE = midE; loE = midE; } else hiE = midE;
      }
      sEff = Math.min(scale, Math.max(1, peakE));
    } else {
      /* 가로형·콤팩트형 등 — 넘치지 않을 만큼만 배율을 낮춘다 */
      for (var gi = 0; gi < 60; gi++) {
        var tb0 = enTop(sEff), fb0 = enFoot(sEff);
        var area0 = (H - pad - fb0.h - 1.1) - tb0.y - (compact || horiz ? 0 : 1.3);
        var need0 = (compact || horiz ? 7 : allCount) * 1.6;
        if (area0 >= need0 || sEff <= 0.45) break;
        sEff *= 0.97;
      }
    }

    var tb = enTop(sEff);
    var fb = enFoot(sEff);
    y = tb.y;
    var footFont = fb.font, footLines = fb.lines, footLineH = fb.lineH;
    var footTop = stretch ? (H - fb.h) : (H - pad - fb.h);
    var tableBottom = footTop - 1.1;
    out += tb.out;

    /* 5. 각주 */
    out += rule(pad, footTop - 0.7, innerW, compact ? 0.55 : 0.65);
    footLines.forEach(function (ln, i) {
      out += T(W / 2, footTop + footFont * 0.92 + i * footLineH, ln, footFont, { anchor: 'middle', font: famEn });
    });

    /* 6. 표 */
    if (compact || horiz) {
      /* 좁은 라벨은 두 칸으로 나눠 담는다 */
      var allRows = mainRows.concat(microRows);
      var gapC = 3.2, colW = (innerW - gapC) / 2;
      var cut = splitRows(allRows);
      var left = allRows.slice(0, cut), right = allRows.slice(cut);
      var rh = Math.max(0.8, Math.min(compact ? 5.0 : 6.6, (tableBottom - y) / Math.max(1, Math.max(left.length, right.length))));
      var dvWc = compact ? 6.8 : Math.min(9.2, colW * 0.30);
      var baseGeo = {
        top: y, pad: 0, dvW: dvWc, rowLines: true, fda: true, absent: absent,
        font: compact ? 1.85 : 2.4, maxRow: compact ? 4.8 : 7.0, scale: sEff,
        short: compact ? 'c' : 'h', rowH: rh, fontRatio: 0.74, fam: famEn
      };
      out += drawTable(left, Object.assign({}, baseGeo, { x: pad, w: colW }), 'en', vals, opt);
      out += drawTable(right, Object.assign({}, baseGeo, { x: pad + colW + gapC, w: colW }), 'en', vals, opt);
    } else if (stretch) {
      /* 세로형 + 상하 균등: 본문·굵은 선 자리·비타민 행 모두 같은 높이로 채운다(행 간격 균등) */
      var rowHs = Math.max(0.5, (tableBottom - y) / allCount);
      var dvW = Math.min(10.5, Math.max(7.0, innerW * 0.20));
      var geoM = {
        top: y, x: pad, w: innerW, pad: 0, dvW: dvW, rowLines: true, fda: true, absent: absent,
        font: 2.8, maxRow: 7.2, scale: sEff,
        rowH: rowHs, fontRatio: 0.80, fam: famEn
      };
      out += drawTable(mainRows, geoM, 'en', vals, opt);
      var y2s = y + rowHs * mainRows.length;
      out += rule(pad, y2s - 0.35, innerW, 0.7);
      var geoMicroS = Object.assign({}, geoM, { top: y2s });
      out += drawTable(microRows, geoMicroS, 'en', vals, opt);
    } else {
      /* 세로형 — 본문(10종) → 굵은 선 → 비타민·무기질(4종) */
      var secGap = 1.3;                               /* 굵은 선 + 위아래 숨 */
      var availH = Math.max(6, tableBottom - y - secGap);
      var rowH = Math.min(7.2, availH / Math.max(1, allCount));
      var dvWv = Math.min(10.5, Math.max(7.0, innerW * 0.20));
      var geoMv = {
        top: y, x: pad, w: innerW, pad: 0, dvW: dvWv, rowLines: true, fda: true, absent: absent,
        font: 2.8, maxRow: 7.2, scale: sEff,
        rowH: rowH, fontRatio: 0.80, fam: famEn
      };
      out += drawTable(mainRows, geoMv, 'en', vals, opt);
      var y2 = y + rowH * mainRows.length;
      out += rule(pad, y2 + 0.25, innerW, 0.6);
      var geoMicro = Object.assign({}, geoMv, { top: y2 + secGap });
      out += drawTable(microRows, geoMicro, 'en', vals, opt);
    }
    return { w: W, h: H, body: out, pad: stretch ? 0 : pad, eff: sEff };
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
    var eff = 1;
    if (opt.lang === 'both') {
      var a = single(p, opt, 'ko'), b = single(p, opt, 'en');
      W = a.w + gap + b.w;
      H = Math.max(a.h, b.h);
      parts.push({ g: a, x: 0, y: (H - a.h) / 2 });
      parts.push({ g: b, x: a.w + gap, y: (H - b.h) / 2 });
      eff = Math.min(a.eff != null ? a.eff : 1, b.eff != null ? b.eff : 1);
    } else {
      var one = single(p, opt, opt.lang === 'en' ? 'en' : 'ko');
      W = one.w; H = one.h;
      parts.push({ g: one, x: 0, y: 0 });
      eff = one.eff != null ? one.eff : 1;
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
    return { w: W, h: H, body: out, eff: eff };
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
    INK: INK, LINE_T: LINE_T, FONT_KO: FONT_KO, FONT_EN: FONT_EN,
    FONT_OPTIONS: FONT_OPTIONS, fontStack: fontStack
  };
})(window);
