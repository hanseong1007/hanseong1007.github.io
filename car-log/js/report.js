/* ============================================================
   차량 운행일지 — report.js
   국세청 업무용승용차 운행기록부 양식
   · 사용일자 / 부서·성명 / 주행 전·후 계기판 / 주행거리 / 출퇴근용 / 일반업무용 / 비고
   · 하단 요약: 총 주행거리 · 업무용 사용거리 · 업무사용비율(%)
   · A4 인쇄(PDF 저장) + CSV(엑셀에서 바로 열림)
   ============================================================ */
(function (global) {
  'use strict';
  var CL = global.CL, D = CL.Data;

  var COLS = [
    { key: 'date', label: '사용일자', w: 76 },
    { key: 'who', label: '부서/성명', w: 84 },
    { key: 'odoStart', label: '주행 전<br>계기판(km)', w: 66, num: true },
    { key: 'odoEnd', label: '주행 후<br>계기판(km)', w: 66, num: true },
    { key: 'dist', label: '주행거리<br>(km)', w: 50, num: true },
    { key: 'commute', label: '출퇴근용<br>(km)', w: 52, num: true },
    { key: 'work', label: '일반업무용<br>(km)', w: 56, num: true },
    { key: 'memo', label: '비고', w: 0 }
  ];

  function monthRange(month) {
    var p = String(month).split('-');
    var y = Number(p[0]), m = Number(p[1]);
    var last = new Date(y, m, 0).getDate();
    return { from: y + '-' + CL.pad(m) + '-01', to: y + '-' + CL.pad(m) + '-' + CL.pad(last) };
  }
  function monthTitle(month) {
    var p = String(month).split('-');
    return Number(p[0]) + '년 ' + Number(p[1]) + '월';
  }

  /* 표에 들어갈 한 줄 */
  function buildRow(t, v) {
    var who = [t.dept || (v && v.dept) || '', t.driver || (v && v.driver) || ''].filter(Boolean).join(' / ');
    var route = [t.from, t.to].filter(Boolean).join(' → ');
    var memoParts = [];
    if (t.purpose === 'personal') memoParts.push('개인(비업무)');
    if (route) memoParts.push(route);
    if (t.memo) memoParts.push(t.memo);
    if (t.gps) memoParts.push('GPS');
    return {
      id: t.id,
      date: t.date || '',
      who: who || '-',
      odoStart: t.odoStart,
      odoEnd: t.odoEnd,
      dist: t.dist,
      commute: t.purpose === 'commute' ? t.dist : null,
      work: t.purpose === 'work' ? t.dist : null,
      memo: memoParts.join(' · ')
    };
  }

  function build(vehicleId, month) {
    var v = D.goesBy(vehicleId);
    var vid = v ? v.id : '';
    var list = D.monthTrips(vid, month);
    var sum = D.summarize(vid, month);
    var rows = list.map(function (t) { return buildRow(t, v); });
    return {
      vehicle: v, vehicleId: vid, month: month,
      range: monthRange(month), rows: rows, sum: sum,
      avgEff: D.avgEfficiency(vid),
      cost: D.monthCost(vid, month)
    };
  }

  function fmtKm(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '-';
    var v = Math.round(Number(n) * 10) / 10;
    return (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
  }
  function fmtInt(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '-';
    return Math.round(Number(n)).toLocaleString('ko-KR');
  }

  /* ---------- 화면 미리보기 & 인쇄용 A4 시트 ---------- */
  function sheetHTML(m, forPrint) {
    var v = m.vehicle || {};
    var range = m.range || { from: '', to: '' };
    var head = '' +
      '<div class="rpt-title">업무용승용차 운행기록부</div>' +
      '<div class="rpt-sub">국세청 서식 · ' + CL.esc(monthTitle(m.month)) + '</div>' +
      '<table class="rpt-meta"><tbody><tr>' +
      '<th>차량번호</th><td>' + CL.esc(v.plate || '-') + '</td>' +
      '<th>차량명</th><td>' + CL.esc(v.name || '-') + '</td>' +
      '<th>차종</th><td>' + CL.esc(v.kind || '-') + '</td>' +
      '</tr><tr>' +
      '<th>사용기간</th><td colspan="3">' + CL.esc(range.from) + ' ~ ' + CL.esc(range.to) + '</td>' +
      '<th>운전자</th><td>' + CL.esc([v.dept, v.driver].filter(Boolean).join(' / ') || '-') + '</td>' +
      '</tr></tbody></table>';

    var cols = COLS.map(function (c) {
      return '<col style="width:' + (c.w ? c.w + 'px' : 'auto') + '">';
    }).join('');
    var ths = COLS.map(function (c) {
      return '<th' + (c.num ? ' class="num"' : '') + '>' + c.label + '</th>';
    }).join('');

    var body = m.rows.map(function (r) {
      return '<tr>' +
        '<td class="c">' + CL.esc(r.date) + '</td>' +
        '<td>' + CL.esc(r.who) + '</td>' +
        '<td class="num">' + fmtKm(r.odoStart) + '</td>' +
        '<td class="num">' + fmtKm(r.odoEnd) + '</td>' +
        '<td class="num b">' + fmtKm(r.dist) + '</td>' +
        '<td class="num">' + fmtKm(r.commute) + '</td>' +
        '<td class="num">' + fmtKm(r.work) + '</td>' +
        '<td class="memo">' + CL.esc(r.memo) + '</td>' +
        '</tr>';
    }).join('');

    if (!m.rows.length) {
      body = '<tr><td colspan="' + COLS.length + '" class="none">이 달에 기록된 운행이 없습니다.</td></tr>';
    }

    var sum = m.sum;
    var foot = '' +
      '<div class="rpt-sum">' +
      '<table class="rpt-sumtab"><tbody>' +
      '<tr><th>총 주행거리</th><td class="num">' + fmtKm(sum.total) + ' km</td>' +
      '<th>업무용 사용거리</th><td class="num">' + fmtKm(sum.business) + ' km</td>' +
      '<th>업무사용비율</th><td class="num b">' + (sum.total > 0 ? sum.ratio.toFixed(1) + ' %' : '0 %') + '</td></tr>' +
      '<tr><th>출퇴근용</th><td class="num">' + fmtKm(sum.commute) + ' km</td>' +
      '<th>일반업무용</th><td class="num">' + fmtKm(sum.work) + ' km</td>' +
      '<th>개인(비업무)용</th><td class="num">' + fmtKm(sum.personal) + ' km</td></tr>' +
      '</tbody></table>' +
      '<div class="rpt-note">※ 업무사용거리는 출퇴근용과 일반업무용을 합한 거리입니다. 위 금액은 국세청 업무용승용차 운행기록부 작성 요령에 따른 참고 기록입니다.</div>' +
      '<div class="rpt-sign">작성자 : ' + CL.esc(v.driver || '') + ' (인) &nbsp;&nbsp;&nbsp; 확인자 : ____________ (인)</div>' +
      '</div>';

    var note = forPrint ? '' : '<div class="rpt-tip no-print">🖨 인쇄하면 A4 한 장에 맞춰지고, 인쇄 창에서 ‘PDF로 저장’을 고르면 파일로 남길 수 있습니다.</div>';

    return '<div class="rpt-page">' + head +
      '<table class="rpt-table"><colgroup>' + cols + '</colgroup><thead><tr>' + ths + '</tr></thead><tbody>' + body + '</tbody></table>' +
      foot + '</div>' + note;
  }

  /* ---------- CSV ---------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvText(m) {
    var v = m.vehicle || {};
    var range = m.range || { from: '', to: '' };
    var lines = [];
    lines.push(['업무용승용차 운행기록부'].map(csvCell).join(','));
    lines.push(['사용기간', range.from + ' ~ ' + range.to].map(csvCell).join(','));
    lines.push(['차량번호', v.plate || '', '차량명', v.name || '', '차종', v.kind || ''].map(csvCell).join(','));
    lines.push(['운전자', [v.dept, v.driver].filter(Boolean).join(' / ')].map(csvCell).join(','));
    lines.push('');
    lines.push(COLS.map(function (c) { return csvCell(c.label.replace(/<br>/g, ' ')); }).join(','));
    m.rows.forEach(function (r) {
      lines.push([
        r.date, r.who,
        r.odoStart == null ? '' : fmtKm(r.odoStart),
        r.odoEnd == null ? '' : fmtKm(r.odoEnd),
        r.dist == null ? '' : fmtKm(r.dist),
        r.commute == null ? '' : fmtKm(r.commute),
        r.work == null ? '' : fmtKm(r.work),
        r.memo
      ].map(csvCell).join(','));
    });
    lines.push('');
    lines.push(['총 주행거리(km)', fmtKm(m.sum.total), '업무용 사용거리(km)', fmtKm(m.sum.business), '업무사용비율(%)', m.sum.total > 0 ? m.sum.ratio.toFixed(1) : '0'].map(csvCell).join(','));
    lines.push(['출퇴근용(km)', fmtKm(m.sum.commute), '일반업무용(km)', fmtKm(m.sum.work), '개인(비업무)용(km)', fmtKm(m.sum.personal)].map(csvCell).join(','));
    return lines.join('\r\n');
  }

  function download(name, text) {
    var blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function fileName(m) {
    var v = m.vehicle || {};
    var safe = function (s) { return String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ''); };
    return '운행기록부_' + String(m.month).replace('-', '') + '_' + (safe(v.name) || '내차') + (safe(v.plate) ? '_' + safe(v.plate) : '') + '.csv';
  }

  /* 인쇄 영역 채우기 */
  function paint(model) {
    var area = document.getElementById('printArea');
    if (area) area.innerHTML = sheetHTML(model || CL.Report.current(), true);
  }
  function current() {
    var v = D.activeVehicle();
    var month = CL.UI ? CL.UI.month() : CL.thisMonth();
    return build(v ? v.id : '', month);
  }
  function print(model) {
    paint(model || current());
    window.print();
  }

  global.CL.Report = {
    COLS: COLS, build: build, buildRow: buildRow, sheetHTML: sheetHTML, csvText: csvText,
    download: download, fileName: fileName, paint: paint, print: print, current: current,
    fmtKm: fmtKm, monthTitle: monthTitle, monthRange: monthRange
  };
})(window);
