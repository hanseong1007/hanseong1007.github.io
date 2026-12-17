/* ============================================================
   제품영양성분 — export.js
   · 엑셀(.xlsx) 내려받기 — 제품 목록을 표로 (BarTender 데이터 원본용)
   · 텍스트(.txt) 내려받기 — 쇼핑몰 상세페이지·라벨에 붙여넣기 좋은 영양성분표
   바깥 라이브러리 없이 xlsx(zip) 를 직접 만든다.
   ============================================================ */
(function (global) {
  'use strict';
  var C = global.NL, D = C.Data, L = C.Label;

  /* ─────────── ZIP (무압축 저장) ─────────── */
  var CRCT = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) c = CRCT[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  function u16(n) { return new Uint8Array([n & 255, (n >>> 8) & 255]); }
  function u32(n) { return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]); }
  function cat(list) {
    var len = 0, i;
    for (i = 0; i < list.length; i++) len += list[i].length;
    var out = new Uint8Array(len), p = 0;
    for (i = 0; i < list.length; i++) { out.set(list[i], p); p += list[i].length; }
    return out;
  }
  function zip(files) {
    var parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8(f.name), data = f.data, crc = crc32(data);
      var local = cat([u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), name, data]);
      parts.push(local);
      central.push(cat([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
        u16(0), u16(0), u32(0), u32(offset), name]));
      offset += local.length;
    });
    var cd = cat(central);
    var end = cat([u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(cd.length), u32(offset), u16(0)]);
    return cat([cat(parts), cd, end]);
  }

  /* ─────────── XLSX ─────────── */
  function xesc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    });
  }
  function colName(i) {
    var s = '';
    i = i + 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function cellXml(ref, v, styleIdx) {
    var st = styleIdx ? ' s="' + styleIdx + '"' : '';
    if (v == null || v === '') return '<c r="' + ref + '"' + st + '/>';
    if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
    return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + xesc(v) + '</t></is></c>';
  }
  function sheetXml(rows, widths) {
    var cols = '';
    if (widths && widths.length) {
      cols = '<cols>' + widths.map(function (w, i) {
        return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
      }).join('') + '</cols>';
    }
    var body = rows.map(function (row, r) {
      var cells = row.map(function (v, c) { return cellXml(colName(c) + (r + 1), v, r === 0 ? 1 : 0); }).join('');
      return '<row r="' + (r + 1) + '">' + cells + '</row>';
    }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<dimension ref="A1"/>' + cols + '<sheetViews><sheetView workbookViewId="0" tabSelected="1">' +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetData>' + body + '</sheetData></worksheet>';
  }
  function xlsx(rows, widths, sheetName) {
    var files = [
      { name: '[Content_Types].xml', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>') },
      { name: '_rels/.rels', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>') },
      { name: 'xl/workbook.xml', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + xesc(sheetName || '영양성분') + '" sheetId="1" r:id="rId1"/></sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>') },
      { name: 'xl/styles.xml', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font>' +
        '<font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FFE6F3EE"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="2"><border/><border><left style="thin"><color rgb="FFBFD8CC"/></left>' +
        '<right style="thin"><color rgb="FFBFD8CC"/></right><top style="thin"><color rgb="FFBFD8CC"/></top>' +
        '<bottom style="thin"><color rgb="FFBFD8CC"/></bottom></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs>' +
        '</styleSheet>') },
      { name: 'xl/worksheets/sheet1.xml', data: utf8(sheetXml(rows, widths)) }
    ];
    return zip(files);
  }

  /* ─────────── 표 만들기 ─────────── */
  var CORE_COLS = [
    ['sodium', 'mg'], ['carb', 'g'], ['sugar', 'g'], ['fat', 'g'], ['transFat', 'g'],
    ['satFat', 'g'], ['cholesterol', 'mg'], ['protein', 'g']
  ];
  var OPT_COLS = ['fiber', 'calcium', 'iron', 'potassium', 'vitaminA', 'vitaminC', 'vitaminD', 'zinc', 'magnesium', 'phosphorus'];

  function num(v) { var n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }
  function pct(v, dv) { return dv > 0 ? Math.round((Number(v) || 0) / dv * 100) : ''; }

  function rowsFor(products, basis) {
    var head = ['제품명(국문)', '제품명(영문)', '분류', '총 내용량', '단위', '1회 제공량', '총 제공 횟수', '기준',
      '열량(kcal)', '열량 %'];
    CORE_COLS.forEach(function (c) {
      var n = D.N[c[0]];
      head.push(n.ko + '(' + c[1] + ')', n.ko + ' %');
    });
    head.push('첨가당(g)', '첨가당 %');
    OPT_COLS.forEach(function (k) {
      var n = D.N[k];
      head.push(n.ko + '(' + n.unit + ')', n.ko + ' %');
    });
    head.push('직접 입력 영양소', '원재료명(국문)', '원재료명(영문)', '알레르기(국문)', '알레르기(영문)',
      '보관방법(국문)', '보관방법(영문)', '제조원(국문)', '제조원(영문)', '최종 수정');

    var rows = [head];
    products.forEach(function (p) {
      var av = D.valuesAt(p, basis === 'serving' && !(D.servingsOf(p) > 0) ? 'total' : basis);
      var v = av.values, fs = D.servingsOf(p);
      var row = [
        p.koName, p.enName, p.category,
        num(p.total), p.unit, p.serving > 0 ? num(p.serving) : '',
        fs > 0 ? Math.round(fs * 10) / 10 : '',
        av.mode === 'serving' ? '1회 제공량' : av.mode === '100g' ? '100 ' + p.unit + ' 당' : '총 내용량',
        num(v.kcal), ''
      ];
      CORE_COLS.forEach(function (c) {
        row.push(num(v[c[0]]), pct(v[c[0]], D.N[c[0]].koDv));
      });
      row.push(num(p.n.addedSugar), pct(p.n.addedSugar, 50));
      OPT_COLS.forEach(function (k) {
        var val = num(p.n[k]);
        row.push(val || '', val ? pct(val, D.N[k].koDv) : '');
      });
      var custom = (p.custom || []).filter(function (c) { return (p.n['c_' + c.id] || 0) > 0; })
        .map(function (c) { return (c.ko || c.en) + ' ' + C.fmt1(p.n['c_' + c.id]) + (c.unit || 'g'); }).join(', ');
      row.push(custom, p.ingredientsKo, p.ingredientsEn, p.allergenKo, p.allergenEn,
        p.storageKo, p.storageEn, p.makerKo, p.makerEn,
        new Date(p.updatedAt || Date.now()).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
      rows.push(row);
    });
    return rows;
  }

  function widthsFor(rows) {
    var head = rows[0], w = [];
    for (var i = 0; i < head.length; i++) {
      var len = String(head[i]).length * 1.9;
      for (var r = 1; r < rows.length; r++) {
        var v = rows[r][i];
        if (v == null || v === '') continue;
        var s = String(v);
        var l = 0;
        for (var c = 0; c < s.length; c++) l += s.charCodeAt(c) > 127 ? 2 : 1;
        len = Math.max(len, l * 1.05);
      }
      w.push(Math.min(46, Math.max(9, Math.round(len))));
    }
    return w;
  }

  function xlsxBlob(products, basis) {
    var rows = rowsFor(products, basis || 'serving');
    var bytes = xlsx(rows, widthsFor(rows), '영양성분');
    return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ─────────── 텍스트(붙여넣기용) ─────────── */
  function pad(s, width) {
    s = String(s == null ? '' : s);
    var w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 127 ? 2 : 1;
    var out = s;
    while (w < width) { out += ' '; w++; }
    return out;
  }
  function padLeft(s, width) {
    s = String(s == null ? '' : s);
    var w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 127 ? 2 : 1;
    return w >= width ? s : new Array(width - w + 1).join(' ') + s;
  }

  function koBlock(p, opt) {
    var av = D.valuesAt(p, opt.basis === 'serving' && !(D.servingsOf(p) > 0) ? 'total' : opt.basis);
    var v = av.values, fs = D.servingsOf(p);
    var lines = [];
    if (opt.showName !== false && p.koName) lines.push(p.koName);
    lines.push('[영양정보]');
    if (av.mode === 'serving') {
      lines.push('총 내용량 ' + L.fmtVal(p.total, p.unit) + ' · ' + Math.max(1, Math.round(fs)) + '회 제공');
      lines.push('1회 제공량 ' + L.fmtVal(p.serving, p.unit) + ' · 열량 ' + L.fmtVal(v.kcal, 'kcal'));
    } else if (av.mode === '100g') {
      lines.push('100 ' + p.unit + ' 당 · 열량 ' + L.fmtVal(v.kcal, 'kcal'));
    } else {
      lines.push('총 내용량 ' + L.fmtVal(p.total, p.unit));
      lines.push('열량 ' + L.fmtVal(v.kcal, 'kcal'));
    }
    lines.push('');
    D.rowsFor(p, 'ko').filter(function (r) { return !r.isKcal; }).forEach(function (r) {
      var name = (r.indent ? ' ' : '') + r.ko;
      var pt = L.pctText(v[r.key], D.dvOf(r, 'ko'));
      lines.push(pad(name, 16) + padLeft(L.fmtVal(v[r.key], r.unit), 11) + (pt ? padLeft(pt, 8) : ''));
    });
    lines.push('');
    lines.push('* % 영양성분 기준치에 대한 비율');
    if (p.ingredientsKo) lines.push('원재료명: ' + p.ingredientsKo);
    if (p.allergenKo) lines.push('알레르기 유발물질: ' + p.allergenKo);
    if (p.storageKo) lines.push('보관방법: ' + p.storageKo);
    if (p.makerKo) lines.push('제조원: ' + p.makerKo);
    return lines.join('\n');
  }

  function enBlock(p, opt) {
    var av = D.valuesAt(p, opt.basis === '100g' ? '100g' : (D.servingsOf(p) > 0 ? 'serving' : 'total'));
    var v = av.values, fs = D.servingsOf(p);
    var lines = ['Nutrition Facts'];
    if (p.enName && opt.showName !== false) lines.splice(0, 0, p.enName);
    if (fs > 0) lines.push('Servings Per Container: About ' + Math.round(fs));
    lines.push('Serving Size: ' + L.fmtVal(fs > 0 ? p.serving : p.total, p.unit));
    lines.push('Calories: ' + C.fmtInt(v.kcal));
    lines.push('');
    lines.push(pad('', 26) + padLeft('% Daily Value*', 12));
    D.rowsFor(p, 'en').filter(function (r) { return !r.isKcal; }).forEach(function (r) {
      var name = (r.indent ? new Array(r.indent * 2 + 1).join(' ') : '') + r.en;
      var pt = L.pctText(v[r.key], D.dvOf(r, 'en'));
      lines.push(pad(name, 26) + padLeft(L.fmtVal(v[r.key], r.unit), 12) + (pt ? padLeft(pt, 8) : ''));
    });
    lines.push('');
    lines.push('* Percent Daily Values are based on a 2,000 calorie diet.');
    if (p.ingredientsEn) lines.push('Ingredients: ' + p.ingredientsEn);
    if (p.allergenEn) lines.push('Contains: ' + p.allergenEn);
    if (p.storageEn) lines.push('Storage: ' + p.storageEn);
    if (p.makerEn) lines.push('Manufacturer: ' + p.makerEn);
    return lines.join('\n');
  }

  function textFor(p, opt) {
    var lang = opt.lang || 'ko';
    if (lang === 'en') return enBlock(p, opt);
    if (lang === 'both') return koBlock(p, opt) + '\n\n' + new Array(31).join('-') + '\n\n' + enBlock(p, opt);
    return koBlock(p, opt);
  }

  function textBlob(p, opt) {
    return new Blob(['\ufeff' + textFor(p, opt) + '\n'], { type: 'text/plain;charset=utf-8' });
  }

  global.NL.Export = {
    xlsxBlob: xlsxBlob, rowsFor: rowsFor, textBlob: textBlob, textFor: textFor
  };
})(window);
