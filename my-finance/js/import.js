/* ============================================================
   나의 가계부 — import.js
   카드사·은행 엑셀/CSV 읽기 · 중복 걸러내기 · 내보내기
   (SheetJS 는 vendor/xlsx.full.min.js · 없으면 CSV 만 직접 읽는다)
   ============================================================ */
(function (global) {
  'use strict';
  var MF = global.MF, D = MF.Data;
  var pad = MF.pad, won = MF.won;

  var H = {
    date: ['거래일자', '거래일시', '거래일', '이용일자', '이용일', '승인일자', '승인일', '날짜', '일자', '사용일', '거래날짜', '매출일자'],
    merchant: ['가맹점명', '가맹점', '이용처', '사용처', '상호명', '상호', '거래내용', '내용', '적요', '업체명', '사용내역', '이용내역'],
    out: ['출금액', '출금', '이용금액', '승인금액', '결제금액', '사용금액', '거래금액', '청구금액', '카드이용금액', '원화금액', '금액(원)'],
    in: ['입금액', '입금', '받은금액', '예금액', '수입금액'],
    amount: ['금액', '승인금액', '결제금액', '원화금액'],
    method: ['결제수단', '카드명', '카드종류', '매체', '이용구분', '카드번호', '승인구분', '결제방법'],
    type: ['구분', '거래구분', '입출금', '출입구분', '거래종류', '수입지출'],
    memo: ['비고', '메모', '상세내용', '가맹점주소', '할부개월']
  };

  function normHead(s) { return String(s == null ? '' : s).replace(/\s+/g, '').replace(/[()\[\]]/g, '').toLowerCase(); }

  function matches(label, list) {
    var l = normHead(label);
    if (!l) return 0;
    for (var i = 0; i < list.length; i++) {
      var k = normHead(list[i]);
      if (l === k) return 100 - i;
      if (l.indexOf(k) >= 0) return 60 - i;
      if (k.indexOf(l) >= 0 && l.length >= 2) return 40 - i;
    }
    return 0;
  }

  function detectHeader(rows) {
    var best = null;
    for (var r = 0; r < Math.min(rows.length, 25); r++) {
      var row = rows[r] || [];
      var cols = { date: -1, merchant: -1, out: -1, in: -1, amount: -1, method: -1, type: -1, memo: -1 };
      var score = 0;
      for (var c = 0; c < row.length; c++) {
        var cell = row[c];
        if (cell == null || String(cell).trim() === '') continue;
        ['date', 'merchant', 'out', 'in', 'amount', 'method', 'type', 'memo'].forEach(function (k) {
          var sc = matches(cell, H[k]);
          if (sc > 0 && (cols[k] < 0 || sc > matches(row[cols[k]], H[k]))) {
            if (cols[k] >= 0) score -= 20;
            cols[k] = c; score += sc;
          }
        });
      }
      var hit = ['date', 'merchant'].filter(function (k) { return cols[k] >= 0; }).length;
      if (hit >= 1 && (cols.out >= 0 || cols.in >= 0 || cols.amount >= 0)) score += 40;
      if (!best || score > best.score) best = { row: r, cols: cols, score: score };
    }
    if (best && best.score >= 60) return best;
    return fallbackHeader(rows);
  }

  /* 머리글을 못 찾으면: 값 모양으로 추정 */
  function fallbackHeader(rows) {
    var sample = rows.slice(0, 30);
    var width = Math.max.apply(null, sample.map(function (r) { return (r || []).length; }).concat([0]));
    var cols = { date: -1, merchant: -1, out: -1, in: -1, amount: -1, method: -1, type: -1, memo: -1 };
    var dateHits = [], numHits = [];
    for (var c = 0; c < width; c++) {
      var dOK = 0, nOK = 0, txt = 0;
      for (var r = 1; r < Math.min(rows.length, 40); r++) {
        var v = (rows[r] || [])[c];
        if (v == null || String(v).trim() === '') continue;
        if (/^\d{4}[-./년]\s?\d{1,2}/.test(String(v).trim()) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}/.test(String(v).trim())) dOK++;
        else if (/^[\d,.\-()]+$/.test(String(v).trim())) nOK++;
        else txt++;
      }
      if (dOK >= 2) dateHits.push({ c: c, n: dOK });
      if (nOK >= 2) numHits.push({ c: c, n: nOK, txt: txt });
    }
    dateHits.sort(function (a, b) { return b.n - a.n; });
    numHits.sort(function (a, b) { return b.n - a.n; });
    if (!dateHits.length && !numHits.length) return null;
    if (dateHits.length) cols.date = dateHits[0].c;
    var numCols = numHits.filter(function (x) { return x.c !== cols.date; });
    if (numCols.length >= 2) { cols.out = numCols[0].c; cols.in = numCols[1].c; }
    else if (numCols.length === 1) cols.out = numCols[0].c;
    cols.merchant = -1;
    for (var c2 = 0; c2 < width; c2++) {
      if (c2 === cols.date || c2 === cols.out || c2 === cols.in) continue;
      var good = 0;
      for (var r2 = 1; r2 < Math.min(rows.length, 40); r2++) {
        var v2 = (rows[r2] || [])[c2];
        if (v2 == null) continue;
        var s2 = String(v2).trim();
        if (s2 && !/^[\d,.\-()]+$/.test(s2) && s2.length >= 2) good++;
      }
      if (good >= 2) { cols.merchant = c2; break; }
    }
    return { row: 0, cols: cols, score: 50, guessed: true };
  }

  function parseDate(v) {
    if (v instanceof Date && !isNaN(v.getTime())) return MF.ymd(v);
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
    if (m) return MF.thisMonth().slice(0, 4) + '-' + pad(m[1]) + '-' + pad(m[2]);
    return '';
  }

  function parseAmount(v) {
    if (typeof v === 'number' && isFinite(v)) return Math.round(v);
    var raw = String(v == null ? '' : v).trim();
    if (!raw) return 0;
    var neg = /^\(.*\)$/.test(raw) || /^-/.test(raw) || /차감|취소/.test(raw);
    var s = raw.replace(/[^\d.]/g, '');
    if (!s) return 0;
    var n = Math.round(parseFloat(s));
    if (!isFinite(n)) return 0;
    return neg ? -Math.abs(n) : n;
  }

  function cleanMerchant(s, cols) {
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
    return String(t.date) + '|' + (t.type === 'income' ? 'in' : 'out') + '|' + Math.round(Number(t.amount) || 0) + '|' + String(t.merchant || '').toLowerCase().replace(/\s+/g, '');
  }

  function buildPreview(rows, cols, state) {
    var existing = {};
    state.tx.forEach(function (t) { existing[txKey(t)] = t; });
    var out = [];
    for (var r = (cols.row || 0) + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var date = parseDate(row[cols.date]);
      if (!date) continue;
      var merchant = cols.merchant >= 0 ? cleanMerchant(row[cols.merchant]) : '';
      var outAmt = cols.out >= 0 ? parseAmount(row[cols.out]) : 0;
      var inAmt = cols.in >= 0 ? parseAmount(row[cols.in]) : 0;
      var single = cols.amount >= 0 ? parseAmount(row[cols.amount]) : 0;
      var type = 'expense', amount = 0;
      var typeTxt = cols.type >= 0 ? String(row[cols.type] || '') : '';
      if (inAmt > 0 && !outAmt) { type = 'income'; amount = inAmt; }
      else if (outAmt) { type = outAmt < 0 ? 'income' : 'expense'; amount = Math.abs(outAmt); }
      else if (single) {
        if (/입금|수입|급여|이자|환급/.test(typeTxt)) { type = 'income'; amount = Math.abs(single); }
        else { type = single < 0 ? 'expense' : 'expense'; amount = Math.abs(single); }
      }
      if (!amount) continue;
      if (!merchant) merchant = typeTxt || '가맹점 미상';
      var t = {
        date: date, type: type, amount: amount, merchant: merchant,
        method: cols.method >= 0 ? (String(row[cols.method] || '').trim() || '카드') : '카드',
        memo: cols.memo >= 0 ? String(row[cols.memo] || '') : ''
      };
      t.cat = t.type === 'income' ? D.classifyIncome(merchant + ' ' + (t.memo || '')) : D.classify(merchant + ' ' + (t.memo || ''), state);
      t.dup = !!existing[txKey(t)];
      out.push(t);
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

  function commit(state, list) {
    var n = 0, dup = 0;
    list.forEach(function (t) {
      if (t.skip) return;
      if (t.dup) { dup++; return; }
      D.addTx(state, t, true);
      n++;
    });
    MF.Store.save();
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
  function txRows(state) {
    return state.tx.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
      .map(function (t) {
        return [t.date, t.type === 'income' ? '수입' : '지출', t.cat, t.merchant, t.amount, t.method, t.memo || ''];
      });
  }
  function subRows(state) {
    return state.subs.map(function (s) { return [s.name, s.cycle === 'yearly' ? '연' : '월', s.amount, s.day, s.cycle === 'yearly' ? (s.month || 1) : '', s.method, s.cat, s.active === false ? '해지' : '사용중', s.memo || '']; });
  }
  function exportXLSX(state) {
    if (!global.XLSX) { exportCSV(state); return; }
    var wb = XLSX.utils.book_new();
    var ws1 = XLSX.utils.aoa_to_sheet([['날짜', '구분', '분류', '가맹점', '금액', '결제수단', '메모']].concat(txRows(state)));
    ws1['!cols'] = [{ wch: 12 }, { wch: 6 }, { wch: 12 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws1, '거래내역');
    var ws2 = XLSX.utils.aoa_to_sheet([['서비스', '주기', '금액', '결제일', '결제월', '결제수단', '분류', '상태', '메모']].concat(subRows(state)));
    XLSX.utils.book_append_sheet(wb, ws2, '구독');
    var b = D.budgetOf(state, MF.thisMonth());
    var rows = [['월 예산', b.total], [''], ['분류', '예산']].concat(Object.keys(b.byCat).map(function (c) { return [c, b.byCat[c]]; }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '예산');
    XLSX.writeFile(wb, '나의가계부-' + stamp() + '.xlsx');
  }
  function exportCSV(state) {
    var lines = [['날짜', '구분', '분류', '가맹점', '금액', '결제수단', '메모']].concat(txRows(state)).map(function (r) {
      return r.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    });
    download(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), '나의가계부-' + stamp() + '.csv');
  }
  function exportJSON(state) {
    var out = { app: 'my-finance', v: 2, exportedAt: new Date().toISOString(), state: state };
    download(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), '나의가계부-백업-' + stamp() + '.json');
  }
  function readJSONFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = function () { reject(new Error('파일을 읽지 못했습니다')); };
      r.onload = function () {
        try {
          var j = JSON.parse(String(r.result));
          var s = j && j.state ? j.state : j;
          if (!s || !Array.isArray(s.tx)) throw new Error('가계부 백업 파일이 아닙니다');
          resolve(MF.normalizeState(s));
        } catch (e) { reject(e); }
      };
      r.readAsText(file, 'utf-8');
    });
  }

  global.MF.Import = {
    readRowsFromFile: readRowsFromFile, detectHeader: detectHeader, buildPreview: buildPreview,
    commit: commit, parseDate: parseDate, parseAmount: parseAmount, txKey: txKey,
    exportXLSX: exportXLSX, exportCSV: exportCSV, exportJSON: exportJSON, readJSONFile: readJSONFile,
    download: download
  };
})(window);
