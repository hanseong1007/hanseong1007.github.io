/* ============================================================
   설계사 보험 워크스페이스 — hira.js
   심평원(HIRA) 진료내역 PDF 글자 → 진료 기록 정리 → 고지대상 판정
   · 파일은 브라우저 안에서만 읽고 어디로도 보내지 않는다
   · 판정은 표준 청약서 질문(3개월·1년·5년) 기준
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP, H = IP.Data.HIRA;

  var DATE_RE = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/;
  var TEN_RE = new RegExp(H.TEN.join('|'));
  var CRIT_RE = new RegExp(H.CRITICAL.join('|'));
  var RE_RE = new RegExp(H.RECHECK.join('|'));
  var SURG_RE = new RegExp(H.SURGERY.join('|'));
  var MED_RE = /(투약|처방|복약|조제|약품|일수|일분)/;
  var OUT_RE = /(외래|통원)/;

  function normLine(s) {
    return String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]{2,}/g, '   ').trim();
  }
  function parseDate(line) {
    var m = DATE_RE.exec(String(line || ''));
    if (!m) return '';
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + IP.pad(mo) + '-' + IP.pad(d);
  }
  var HOSP_RE = /(?:^|[\s|])([가-힣][가-힣A-Za-z0-9·()]{1,20}(?:대학교병원|종합병원|병원|의료원|보건소|의원|한의원|약국|의료재단|센터))/;
  function hospitalOf(line) {
    var m = HOSP_RE.exec(line);
    return m ? m[1].replace(/^[\s\d.\-]+/, '').trim() : '';
  }
  function deptOf(line) {
    var m = /(?:^|\s)([가-힣]{1,7}과)(?:\s|$)/.exec(line);
    return m ? m[1] : '';
  }
  function daysOf(line) {
    var out = [];
    var re = /(\d{1,3})\s*일/g, m;
    while ((m = re.exec(line))) {
      var n = Number(m[1]);
      if (n > 0 && n < 400) out.push(n);
    }
    return out;
  }
  function medDaysOf(line) {
    var d = daysOf(line);
    return d.length ? d[d.length - 1] : 0;
  }
  var SKIP_LINE = /조회\s*기간|진료일자|요양기관명|상병명|진료형태|처방내역|진료내역|환자명|주민등록번호|건강보험심사평가원|발급일|출력일/;
  function dxOf(line) {
    var m = /(?:주요?\s*상병(?:명)?|상병명|진단명|병명)\s*[:：]?\s*([^\s].{1,40})/.exec(line);
    if (m) return m[1].trim();
    return '';
  }

  /* 글자 → 기록 배열 */
  /* 한 줄에서 날짜·기관·진료과·구분을 걷어내고 남은 글자에서 상병명을 뽑는다 */
  function dxFromLine(line, hospital, dept) {
    var s = String(line);
    s = s.replace(DATE_RE, ' ');
    if (hospital) s = s.replace(hospital, ' ');
    if (dept) s = s.replace(dept, ' ');
    s = s.replace(/\([^)]{0,20}\)/g, ' ');
    s = s.replace(/(입원|퇴원|외래|통원|투약|처방|조제|복약|재원)/g, ' ');
    s = s.replace(/(?:처방|투약)?\s*일\s*수\s*\d{1,3}/g, ' ');
    s = s.replace(/\d{1,3}\s*(?:일분|일)/g, ' ');
    s = s.replace(/\b\d{1,3}\s*(?:회|건)\b/g, ' ');
    s = s.replace(/(^|\s)일(?=\s|$)/g, ' ');
    s = s.replace(/[|:：·\-–~]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    s = s.replace(/^[\s\d.]+/, '').trim();
    return s.slice(0, 40);
  }

  function parse(raw) {
    var lines = String(raw || '').split(/\r?\n/).map(normLine).filter(function (l) { return l.length > 1; });
    var records = [];
    var last = null;
    lines.forEach(function (line) {
      if (SKIP_LINE.test(line)) return;
      var date = parseDate(line);
      var hosp = hospitalOf(line);
      var hasMed = MED_RE.test(line) || /정\b|캡슐|주사액|시럽|연고|패치/.test(line);
      var isIn = /입원/.test(line) && !/입원\s*(필요|소견|여부)/.test(line);
      var isOut = OUT_RE.test(line);
      if (date) {
        var dept = '';
        var rest = line.replace(DATE_RE, ' ').replace(hosp || '\u0000', ' ');
        dept = deptOf(rest);
        var kind = isIn ? 'in' : (isOut ? 'out' : (hasMed ? 'med' : 'out'));
        var nums = daysOf(line);
        var medDays = 0;
        if (hasMed) medDays = nums.length ? nums[nums.length - 1] : 0;
        else if (nums.length >= 2) medDays = nums[nums.length - 1];
        var rec = {
          id: IP.uid('h'),
          date: date,
          kind: kind,
          hospital: hosp,
          dept: dept,
          dx: dxOf(line) || dxFromLine(line, hosp, dept),
          medDays: medDays,
          treatDays: kind === 'in' ? (nums[0] || 0) : 0,
          surgery: SURG_RE.test(line) && !/수술\s*(여부|없|미실시)/.test(line),
          recheck: RE_RE.test(line),
          critical: CRIT_RE.test(line),
          auto: true,
          raw: line
        };
        if (!rec.hospital) {
          var prevH = '';
          for (var i = records.length - 1; i >= 0 && i > records.length - 4; i--) { if (records[i].hospital) { prevH = records[i].hospital; break; } }
          rec.hospital = prevH;
        }
        records.push(rec);
        last = rec;
        return;
      }
      /* 날짜 없는 줄: 직전 기록에 붙인다 */
      if (last) {
        if (hasMed && !last.medDays) last.medDays = medDaysOf(line);
        if (!last.dx) last.dx = dxOf(line) || dxFromLine(line, hosp, '');
        if (!last.dept) last.dept = deptOf(line);
        if (SURG_RE.test(line) && !/수술\s*(여부|없|미실시)/.test(line)) last.surgery = true;
        if (RE_RE.test(line)) last.recheck = true;
        if (CRIT_RE.test(line)) last.critical = true;
        if (!last.hospital && hosp) last.hospital = hosp;
        last.raw += ' / ' + line;
      }
    });
    /* 날짜 없는 약 처방만 있는 경우도 기록으로 */
    if (!records.length) {
      lines.forEach(function (line) {
        if (!MED_RE.test(line)) return;
        records.push({
          id: IP.uid('h'), date: '', kind: 'med', hospital: hospitalOf(line), dept: '', dx: dxOf(line),
          medDays: medDaysOf(line), surgery: false, recheck: RE_RE.test(line), critical: CRIT_RE.test(line),
          auto: true, raw: line
        });
      });
    }
    return records;
  }

  /* 표준 청약서 질문 */
  var QUESTIONS = [
    { key: 'q3', months: 3, type: 'visit', text: '최근 3개월 이내에 의사로부터 진찰·검사로 질병확정진단·질병의심소견·치료·입원·수술·투약을 받은 사실이 있습니까?' },
    { key: 'q3drug', months: 3, type: 'drug', text: '최근 3개월 이내에 마약, 혈압강하제·신경안정제·수면제·각성제·진통제 등 약물을 상시 복용한 사실이 있습니까?' },
    { key: 'q1', months: 12, type: 'recheck', text: '최근 1년 이내에 의사로부터 진찰·검사로 추가검사(재검사)를 받은 사실이 있습니까?' },
    { key: 'q5', months: 60, type: 'longcare', text: '최근 5년 이내에 입원, 수술(제왕절개 포함), 계속하여 7일 이상 치료, 계속하여 30일 이상 투약을 받은 사실이 있습니까?' },
    { key: 'q5disease', months: 60, type: 'ten', text: '최근 5년 이내에 10대 질병(암·백혈병·고혈압·협심증·심근경색·심장판막증·간경화증·뇌졸중증·당뇨병·에이즈)으로 진단·치료·입원·수술·투약을 받은 사실이 있습니까?' }
  ];

  function withinMonths(dateStr, months, base) {
    var d = IP.ymdToDate(dateStr);
    if (!d) return false;
    var from = IP.addMonths(base, -months);
    return d.getTime() >= from.getTime() && d.getTime() <= base.getTime() + 86400000;
  }

  /* 기록 분류: 고지대상 + 기간별 목록 */
  function classify(records, baseStr) {
    var base = IP.ymdToDate(baseStr) || new Date();
    var out = { base: IP.ymd(base), answers: {}, hits: {}, stats: { out: 0, med: 0, in: 0, surgery: 0, medDays: 0, recheck: 0 } };

    var q3 = [], q1 = [], q5 = [], q5d = [], q3drug = [];
    records.forEach(function (r) {
      var in3 = r.date && withinMonths(r.date, 3, base);
      var in12 = r.date && withinMonths(r.date, 12, base);
      var in60 = r.date && withinMonths(r.date, 60, base);
      if (r.kind === 'out') out.stats.out++;
      if (r.kind === 'in') out.stats.in++;
      if (r.kind === 'med' || r.medDays) { out.stats.med++; out.stats.medDays += Number(r.medDays) || 0; }
      if (r.surgery) out.stats.surgery++;
      if (r.recheck) out.stats.recheck++;

      if (in3) q3.push(r.id);
      if (in12 && r.recheck) q1.push(r.id);
      if (in60) {
        if (r.kind === 'in' || r.surgery || (Number(r.medDays) || 0) >= 7 || (Number(r.treatDays) || 0) >= 7) q5.push(r.id);
      }
      if (in60 && r.kind !== 'med' && TEN_RE.test(r.dx || '')) q5d.push(r.id);
      if (in3 && (Number(r.medDays) || 0) >= 30) q3drug.push(r.id);
    });
    out.hits = { q3: q3, q3drug: q3drug, q1: q1, q5: q5, q5disease: q5d };
    QUESTIONS.forEach(function (q) {
      out[q.key === 'q5disease' ? 'q5diseaseText' : q.key] = q.text;
    });
    out.answers = {
      q3: q3.length ? 'yes' : 'no',
      /* 상시 복용은 기록만으로 단정할 수 없다 — 장기 처방이 있으면 확인 필요로 둔다 */
      q3drug: q3drug.length ? 'unknown' : 'no',
      q1: q1.length ? 'yes' : 'no',
      q5: q5.length ? 'yes' : 'no',
      q5disease: q5d.length ? 'yes' : 'no'
    };
    return out;
  }

  var IMPORTANT = [
    { key: '', label: '위 5개 질문 답변' },
    { key: '', label: '최근 3개월 이내 추가검사(재검사)' },
    { key: '', label: '재검사·치료에 대한 경과' }
  ];

  function labelOf(r) {
    var parts = [];
    if (r.date) parts.push(IP.kdate(r.date));
    if (r.hospital) parts.push(r.hospital);
    if (r.kind === 'in') parts.push('입원');
    else if (r.kind === 'med') parts.push('투약');
    else parts.push('통원');
    if (r.dept) parts.push(r.dept);
    if (r.dx) parts.push(r.dx);
    if (r.medDays) parts.push(r.medDays + '일분');
    if (r.surgery) parts.push('수술');
    if (r.recheck) parts.push('재검사');
    return parts.join(' · ');
  }

  /* 샘플 텍스트 (바로 시험) */
  var SAMPLE = [
    '내 진료정보 열람(건강보험심사평가원)',
    '환자명: 홍길동   주민등록번호: 750101-1******   조회기간: 2021.01.01 ~ 2026.12.11',
    '',
    '[진료내역]',
    '진료일자      요양기관명            진료과     주요상병명            진료형태   투약일수',
    '2026.11.03    순천중앙병원          내과       급성 위염            외래       3일',
    '2026.09.18    조례튼튼의원          정형외과   요추 염좌            외래       7일',
    '2026.06.02    순천성심병원          정형외과   무릎 관절증          입원 8일  30일',
    '2026.05.14    조례튼튼의원          내과       고혈압               외래       30일',
    '2025.12.09    순천중앙병원          외과       급성 충수염          입원 5일  10일',
    '2025.11.20    순천중앙병원          외과       급성 충수염 수술(복강경)   외래   5일',
    '2025.04.11    하나내과의원          내과       갑상선 결절 재검사   외래       0일',
    '2024.08.23    순천기독병원          신경외과   추간판 탈출증        입원 12일 30일',
    '2023.02.07    조례튼튼의원          내과       당뇨병               외래       30일',
    '',
    '[처방내역]',
    '2026.11.03    암로디핀정 5mg         처방일수 30일      건강약국',
    '2026.05.14    메트포르민정 500mg     처방일수 30일      조례약국',
    '2024.08.23    세레브렉스캡슐 200mg   처방일수 14일      조례약국'
  ].join('\n');

  function criticalOf(r) {
    if (!r || r.kind === 'med') return false;
    return CRIT_RE.test((r.dx || '') + ' ' + (r.raw || ''));
  }

  IP.Hira = { parse: parse, classify: classify, criticalOf: criticalOf, QUESTIONS: QUESTIONS, SAMPLE: SAMPLE, labelOf: labelOf, IMPORTANT: IMPORTANT, hospitalOf: hospitalOf };
})(window);
