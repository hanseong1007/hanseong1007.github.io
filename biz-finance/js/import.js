/* ============================================================
   그랜터 비즈 — import.js
   은행·카드·홈택스 세금계산서 엑셀/CSV 읽기 · 텍스트 붙여넣기
   중복 걸러내기 · 세무사 전달용 내보내기
   (SheetJS 는 vendor/xlsx.full.min.js · 없으면 CSV 만 직접 읽는다)
   ============================================================ */
(function (global) {
  'use strict';
  var BF = global.BF, D = BF.Data;
  var pad = BF.pad, won = BF.won;

  var H = {
    date: ['작성일자', '거래일자', '거래일시', '거래일', '이용일자', '이용일', '승인일자', '승인일', '날짜', '일자', '사용일', '매출일자', '발행일자', '계산서일자', '공급일자'],
    vendor: ['상호명', '거래처명', '거래처', '가맹점명', '가맹점', '이용처', '사용처', '상호', '업체명', '거래내용', '내용', '적요', '사용내역', '이용내역', '공급받는자', '공급자'],
    out: ['출금액', '출금', '지출액', '지출', '이용금액', '승인금액', '결제금액', '사용금액', '거래금액', '청구금액', '카드이용금액', '원화금액'],
    in: ['입금액', '입금', '수입액', '수입', '받은금액', '예금액'],
    amount: ['합계금액', '총금액', '금액', '승인금액', '결제금액', '원화금액'],
    supply: ['공급가액', '공급가', '과세표준', '매출액(공급가액)', '매입액(공급가액)'],
    vat: ['세액', '부가세', '부가가치세', '세금'],
    method: ['결제수단', '카드명', '카드종류', '매체', '이용구분', '카드번호', '승인구분', '결제방법', '계좌명'],
    type: ['구분', '거래구분', '입출금', '출입구분', '거래종류', '수입지출', '매출매입', '전자세금계산서', '종류'],
    evidence: ['증빙', '증빙종류', '증빙구분', '전표종류', '세금계산서종류'],
    tag: ['지점', '사업부', '부서', '태그', '현장'],
    memo: ['비고', '메모', '상세내용', '가맹점주소', '할부개월', '품목', '품명']
  };

  function normHead(s) { return String(s == null ? '' : s).replace(/\s+/g, '').replace(/[()\[\]]/g, '').toLowerCase(); }

  function matches(label, list) {
    var l = normHead(label);
    if (!l) return 0;
    for (var i = 0; i < list.length; i++) {
      var k = normHead(list[i]);
      if (l === k) return 120 - i;
      if (l.indexOf(k) >= 0) return 70 - i;
      if (k.indexOf(l) >= 0 && l.length >= 2) return 45 - i;
    }
    return 0;
  }

  var KEYS = ['date', 'vendor', 'out', 'in', 'amount', 'supply', 'vat', 'method', 'type', 'evidence', 'tag', 'memo'];

  function detectHeader(rows) {
    var best = null;
    for (var r = 0; r < Math.min(rows.length, 25); r++) {
      var row = rows[r] || [];
      var cols = {};
      KEYS.forEach(function (k) { cols[k] = -1; });
      var score = 0;
      for (var c = 0; c < row.length; c++) {
        var cell = row[c];
        if (cell == null || String(cell).trim() === '') continue;
        KEYS.forEach(function (k) {
          var sc = matches(cell, H[k]);
          if (sc > 0 && (cols[k] < 0 || sc > matches(row[cols[k]], H[k]))) {
            if (cols[k] >= 0) score -= 25;
            cols[k] = c; score += sc;
          }
        });
      }
      var hit = ['date', 'vendor'].filter(function (k) { return cols[k] >= 0; }).length;
      if (hit >= 1 && (cols.out >= 0 || cols.in >= 0 || cols.amount >= 0 || cols.supply >= 0)) score += 45;
      if (cols.type >= 0) score += 15;
      if (!best || score > best.score) best = { row: r, cols: cols, score: score };
    }
    if (best && best.score >= 70) return best;
    return fallbackHeader(rows);
  }

  /* 머리글을 못 찾으면: 값 모양으로 추정 */
  function fallbackHeader(rows) {
    var sample = rows.slice(0, 30);
    var width = Math.max.apply(null, sample.map(function (r) { return (r || []).length; }).concat([0]));
    var cols = {};
    KEYS.forEach(function (k) { cols[k] = -1; });
    var dateHits = [], numHits = [];
    for (var c = 0; c < width; c++) {
      var dOK = 0, nOK = 0;
      for (var r = 0; r < Math.min(rows.length, 40); r++) {
        var v = (rows[r] || [])[c];
        if (v == null || String(v).trim() === '') continue;
        var s = String(v).trim();
        if (/^\d{4}[-./년]\s?\d{1,2}/.test(s) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}/.test(s)) dOK++;
        else if (/^[\d,.\-()]+$/.test(s)) nOK++;
      }
      if (dOK >= 2) dateHits.push({ c: c, n: dOK });
      if (nOK >= 2) numHits.push({ c: c, n: nOK });
    }
    dateHits.sort(function (a, b) { return b.n - a.n; });
    numHits.sort(function (a, b) { return b.n - a.n; });
    if (!dateHits.length && !numHits.length) return null;
    if (dateHits.length) cols.date = dateHits[0].c;
    var numCols = numHits.filter(function (x) { return x.c !== cols.date; });
    if (numCols.length >= 2) { cols.out = numCols[0].c; cols.in = numCols[1].c; }
    else if (numCols.length === 1) cols.amount = numCols[0].c;
    for (var c2 = 0; c2 < width; c2++) {
      if (c2 === cols.date || c2 === cols.out || c2 === cols.in || c2 === cols.amount) continue;
      var good = 0;
      for (var r2 = 0; r2 < Math.min(rows.length, 40); r2++) {
        var v2 = (rows[r2] || [])[c2];
        if (v2 == null) continue;
        var s2 = String(v2).trim();
        if (s2 && !/^[\d,.\-()]+$/.test(s2) && s2.length >= 2) good++;
      }
      if (good >= 2) { cols.vendor = c2; break; }
    }
    return { row: 0, cols: cols, score: 50, guessed: true };
  }

  function parseDate(v) {
    if (v instanceof Date && !isNaN(v.getTime())) return BF.ymd(v);
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^\d{5}$/.test(s) && Number(s) > 30000 && Number(s) < 60000) {
      var d0 = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
      return d0.getUTCFullYear() + '-' + pad(d0.getUTCMonth() + 1) + '-' + pad(d0.getUTCDate());
    }
    var m = s.match(/(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/(\d{4})(\d{2})(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (m) return '20' + m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/^(\d{1,2})[.\-\/](\d{1,2})$/);
    if (m) return BF.thisMonth().slice(0, 4) + '-' + pad(m[1]) + '-' + pad(m[2]);
    return '';
  }

  function parseAmount(v) {
    if (typeof v === 'number' && isFinite(v)) return Math.round(v);
    var raw = String(v == null ? '' : v).trim();
    if (!raw) return 0;
    var neg = /^\(.*\)$/.test(raw) || /^-/.test(raw);
    var s = raw.replace(/[^\d.]/g, '');
    if (!s) return 0;
    var n = Math.round(parseFloat(s));
    if (!isFinite(n)) return 0;
    return neg ? -Math.abs(n) : n;
  }

  function cleanVendor(s) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    t = t.replace(/^(카드|체크|현금|계좌|이체)\s*/, '');
    return t;
  }

  function readRowsFromFile(file) {
    return new Promise(function (resolve, reject) {
      var name = String(file.name || '').toLowerCase();
      var isCsv = /\.(csv|txt)$/.test(name);
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('파일을 읽지 못했습니다')); };
      reader.onload = function () {
        var buf = reader.result;
        try {
          /* CSV 는 우리가 직접 읽는다 — 한글 인코딩(UTF-8/EUC-KR)을 확실히 지키기 위해 */
          if (isCsv) {
            var bytes = new Uint8Array(buf);
            var text = new TextDecoder('utf-8').decode(bytes);
            if (text.indexOf('\uFFFD') >= 0) {
              try { text = new TextDecoder('euc-kr').decode(bytes); } catch (e) {}
            }
            resolve({ rows: parseCSV(text), sheet: 'CSV' });
            return;
          }
          if (global.XLSX) {
            var wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true, raw: false });
            var ws = wb.Sheets[wb.SheetNames[0]];
            var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
            resolve({ rows: rows, sheet: wb.SheetNames[0] });
            return;
          }
          reject(new Error('엑셀을 읽는 준비가 안 됐습니다. CSV 로 저장해 올려 주세요.'));
        } catch (e) { reject(e); }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function parseCSV(text) {
    var rows = [], row = [], cur = '', q = false;
    text = String(text).replace(/^\uFEFF/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  function txKey(t) {
    return String(t.date) + '|' + t.flow + '|' + Math.round(Number(t.amount) || 0) + '|' + D.vendorKey(t.vendor || '');
  }

  function guessEvidence(method, typeTxt) {
    var m = String(method || '') + ' ' + String(typeTxt || '');
    if (/세금계산서/.test(m)) return '세금계산서';
    if (/현금영수증/.test(m)) return '현금영수증';
    if (/카드/.test(m)) return '카드전표';
    if (/계산서/.test(m)) return '계산서';
    return '없음';
  }

  function makeRow(o, state) {
    var date = parseDate(o.date);
    if (!date) return null;
    var vendor = cleanVendor(o.vendor) || '거래처 미상';
    var amount = Math.abs(Math.round(Number(o.amount) || 0));
    if (!amount) return null;
    var vat = Math.abs(Math.round(Number(o.vat) || 0));
    if (vat > amount) vat = 0;
    var flow = o.flow === 'in' ? 'in' : 'out';
    var typeTxt = String(o.typeTxt || '');
    var tmp = { date: date, flow: flow, amount: amount, vat: vat, vendor: vendor, memo: o.memo || '' };
    var prop = D.propose(state, tmp);
    var cat = prop.cat;
    var kind = flow === 'in' ? (/기타|이자|환급/.test(typeTxt + ' ' + cat) ? '기타' : '매출')
      : (D.COGS.indexOf(cat) >= 0 ? '매입' : '비용');
    return {
      date: date, flow: flow, kind: kind, amount: amount, vat: vat, vendor: vendor,
      cat: cat, method: o.method || (flow === 'in' ? '계좌이체' : '사업용 카드'),
      tag: o.tag || '', memo: o.memo || '',
      settled: !/외상|미수|미지급|미결제/.test(typeTxt + ' ' + (o.memo || '')),
      evidence: { kind: o.evidence || guessEvidence(o.method, typeTxt), no: '' },
      matchId: '', status: 'pending', catSource: prop.source, basis: prop.basis
    };
  }

  function buildPreview(rows, head, state) {
    var cols = head.cols;
    var existing = {};
    state.tx.forEach(function (t) { existing[txKey(t)] = t; });
    var out = [];
    for (var r = (head.row || 0) + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var date = cols.date >= 0 ? parseDate(row[cols.date]) : '';
      if (!date) continue;
      var outAmt = cols.out >= 0 ? parseAmount(row[cols.out]) : 0;
      var inAmt = cols.in >= 0 ? parseAmount(row[cols.in]) : 0;
      var total = cols.amount >= 0 ? parseAmount(row[cols.amount]) : 0;
      var supply = cols.supply >= 0 ? parseAmount(row[cols.supply]) : 0;
      var vat = cols.vat >= 0 ? parseAmount(row[cols.vat]) : 0;
      var typeTxt = cols.type >= 0 ? String(row[cols.type] || '') : '';
      var flow = 'out', amount = 0;
      if (inAmt > 0 && !(outAmt > 0)) { flow = 'in'; amount = inAmt; }
      else if (outAmt) { flow = outAmt < 0 ? 'in' : 'out'; amount = Math.abs(outAmt); }
      else if (supply && vat) { amount = supply + vat; flow = /매출|입금|수입|판매/.test(typeTxt) ? 'in' : 'out'; }
      else if (total) {
        amount = Math.abs(total);
        flow = /매출|입금|수입|판매|수익/.test(typeTxt) ? 'in' : 'out';
      }
      if (!amount) continue;
      if (!vat) vat = supply && total ? Math.max(0, total - supply) : (amount - Math.round(amount / 1.1));
      var item = makeRow({
        date: date, flow: flow, amount: amount, vat: vat,
        vendor: cols.vendor >= 0 ? row[cols.vendor] : '',
        method: cols.method >= 0 ? String(row[cols.method] || '') : '',
        typeTxt: typeTxt,
        evidence: cols.evidence >= 0 ? String(row[cols.evidence] || '') : '',
        tag: cols.tag >= 0 ? String(row[cols.tag] || '') : '',
        memo: cols.memo >= 0 ? String(row[cols.memo] || '') : ''
      }, state);
      if (!item) continue;
      item.dup = !!existing[txKey(item)];
      out.push(item);
    }
    /* 파일 안에서 같은 건이 또 나오면 두 번째부터 중복 */
    var seen = {};
    out.forEach(function (t) {
      var k = txKey(t);
      if (seen[k]) t.dup = true;
      seen[k] = 1;
    });
    return out;
  }

  /* ---------- 텍스트 붙여넣기 ----------
     "2026-12-01  하나로마트  6,820,000" / "12/01,롯데택배,462000,출금" 줄을 읽는다 */
  function parseText(text, state) {
    var lines = String(text || '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    var out = [];
    lines.forEach(function (line) {
      var cells = line.indexOf('\t') >= 0 ? line.split('\t') : (line.split(',').length >= 2 ? line.split(',') : null);
      var date = '', amount = 0, vendor = '', typeTxt = '', vat = 0;
      if (cells) {
        date = parseDate(cells[0]);
        if (!date) return;
        var nums = [];
        for (var i = 1; i < cells.length; i++) {
          var c = String(cells[i]).trim();
          if (!c) continue;
          if (/^[\d,.\-()원₩\s]+$/.test(c)) nums.push(parseAmount(c));
          else if (!vendor) vendor = c;
          else typeTxt += ' ' + c;
        }
        /* 마지막 숫자를 금액으로, 앞의 숫자가 둘이면 세액으로 */
        if (nums.length >= 2) { amount = Math.abs(nums[nums.length - 1]); vat = Math.abs(nums[nums.length - 2]); }
        else if (nums.length === 1) amount = Math.abs(nums[0]);
        if (vat >= amount) { amount = Math.max(amount, vat); vat = 0; }
      } else {
        var m = line.match(/^(\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}|\d{1,2}[.\-\/]\d{1,2})\s+(.+?)\s+([\d,]{3,})\s*(원)?\s*(.*)$/);
        if (!m) return;
        date = parseDate(m[1]);
        vendor = m[2].trim();
        amount = parseAmount(m[3]);
        typeTxt = m[5] || '';
      }
      if (!date || !amount) return;
      var flow = /입금|매출|수입|판매|수익/.test(typeTxt) ? 'in' : 'out';
      var item = makeRow({ date: date, flow: flow, amount: amount, vat: vat, vendor: vendor, memo: '' }, state);
      if (!item) return;
      item.dup = !!state.tx.filter(function (t) { return txKey(t) === txKey(item); }).length;
      out.push(item);
    });
    var seen = {};
    out.forEach(function (t) { var k = txKey(t); if (seen[k]) t.dup = true; seen[k] = 1; });
    return out;
  }

  function commit(state, list) {
    var n = 0, dup = 0;
    list.forEach(function (t) {
      if (t.skip) return;
      if (t.dup) { dup++; return; }
      D.addTx(state, t, true);
      n++;
    });
    BF.Store.save();
    return { added: n, skipped: dup };
  }

  /* ---------- 내보내기 ---------- */
  function stamp() { var d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()); }
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  }
  function txRows(state, from, to) {
    return state.tx.filter(function (t) {
      if (t.status === 'rejected') return false;
      if (from && t.date < from) return false;
      if (to && t.date > to) return false;
      return true;
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function flatRows(state, from, to) {
    return txRows(state, from, to).map(function (t) {
      return [t.date, t.flow === 'in' ? '매출' : (t.kind === '매입' ? '매입' : '비용'), t.cat, t.vendor,
        D.supply(t), Number(t.vat) || 0, Number(t.amount) || 0, t.method,
        (t.evidence && t.evidence.kind) || '없음', t.tag || '', t.settled === false ? '외상' : '결제', t.memo || ''];
    });
  }
  var HEAD = ['날짜', '구분', '계정과목', '거래처', '공급가액', '부가세', '합계금액', '결제수단', '증빙', '지점', '결제상태', '메모'];

  function exportXLSX(state, from, to) {
    var rows = flatRows(state, from, to);
    if (!global.XLSX) { exportCSV(state, from, to); return; }
    var wb = XLSX.utils.book_new();
    var ws = XLSX.utils.aoa_to_sheet([HEAD].concat(rows));
    ws['!cols'] = [{ wch: 12 }, { wch: 6 }, { wch: 12 }, { wch: 24 }, { wch: 12 }, { wch: 8 }, { wch: 12 }, { wch: 11 }, { wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, '거래장');
    var p = D.pl(state, from || '2000-01-01', to || '2999-12-31');
    var sum = [
      ['손익 요약', p.from + ' ~ ' + p.to],
      ['매출', p.sales], ['매출원가', p.cogs], ['매출총이익', p.gross],
      ['판관비', p.sga], ['  고정비', p.fixed], ['  변동비', p.variable],
      ['영업이익', p.operating], ['영업외수익', p.nonOpIncome], ['영업외비용', p.nonOp], ['순이익', p.net],
      [], ['매출 부가세', p.vatSales], ['매입 부가세', p.vatPurchase], ['납부 예상', p.vatDue]
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), '손익요약');
    XLSX.writeFile(wb, '사업장부-' + stamp() + '.xlsx');
  }
  function exportCSV(state, from, to) {
    var lines = [HEAD].concat(flatRows(state, from, to)).map(function (r) {
      return r.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    });
    download(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), '사업장부-' + stamp() + '.csv');
  }
  /* 세무사 전달용 — 매출/매입·비용 두 장 */
  function exportTaxCSV(state, from, to) {
    var rows = flatRows(state, from, to);
    var mk = function (flow) {
      return [HEAD].concat(rows.filter(function (r) { return (r[1] === '매출') === (flow === 'in'); }))
        .map(function (r) { return r.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','); }).join('\r\n');
    };
    var text = '■ 매출\r\n' + mk('in') + '\r\n\r\n■ 매입·비용\r\n' + mk('out') + '\r\n';
    download(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }), '세무전달-' + stamp() + '.csv');
  }
  function exportJSON(state) {
    /* 백업 파일에는 AI 키를 넣지 않는다 */
    var copy = JSON.parse(JSON.stringify(state));
    if (copy.settings) copy.settings.geminiKey = '';
    var out = { app: 'biz-finance', v: 1, exportedAt: new Date().toISOString(), state: copy };
    download(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), '그랜터비즈-백업-' + stamp() + '.json');
  }
  function readJSONFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = function () { reject(new Error('파일을 읽지 못했습니다')); };
      r.onload = function () {
        try {
          var j = JSON.parse(String(r.result));
          var s = j && j.state ? j.state : j;
          if (!s || !Array.isArray(s.tx)) throw new Error('사업장부 백업 파일이 아닙니다');
          resolve(BF.normalizeState(s));
        } catch (e) { reject(e); }
      };
      r.readAsText(file, 'utf-8');
    });
  }

  global.BF.Import = {
    readRowsFromFile: readRowsFromFile, detectHeader: detectHeader, buildPreview: buildPreview,
    parseText: parseText, commit: commit, parseDate: parseDate, parseAmount: parseAmount,
    txKey: txKey, txRows: txRows, flatRows: flatRows,
    exportXLSX: exportXLSX, exportCSV: exportCSV, exportTaxCSV: exportTaxCSV,
    exportJSON: exportJSON, readJSONFile: readJSONFile, download: download
  };
})(window);
