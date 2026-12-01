/*! AI 일정 스냅 — 한국어 일정 추출 파서
 *  외부 라이브러리 없음. 브라우저(window.ScheduleParser)와 노드(module.exports) 모두에서 동작.
 *  입력: 카톡 캡처·회의록·안내문에서 뽑은 글자(또는 OCR 결과)
 *  출력: { events: [...], warnings: [...] }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScheduleParser = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------------------------------------------------------------- 기본 도구 */
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  var WD_INDEX = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { var x = startOfDay(d); x.setDate(x.getDate() + n); return x; }
  function isoDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function hhmm(mins) { mins = ((mins % 1440) + 1440) % 1440; return pad2(Math.floor(mins / 60)) + ':' + pad2(mins % 60); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  /* ---------------------------------------------------------------- 정규화 */
  function normalizeText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/\r\n?/g, '\n');
    s = s.replace(/[\u00a0\u200b\u200c\u200d\ufeff]/g, ' ');
    s = s.replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
    s = s.replace(/[：]/g, ':').replace(/[～〜]/g, '~').replace(/[–—]/g, '-');
    s = s.replace(/[ \t]+/g, ' ');
    s = s.replace(/\n{3,}/g, '\n\n');
    return s;
  }

  /* OCR 이 자주 틀리는 글자 보정 (일정 문맥에서만 안전한 것) */
  function fixOcrTypos(text) {
    return String(text || '')
      .replace(/([0-9])\s*[시AIl]\s*(?=[0-9]|\s|$)/g, '$1시')      // "9AI" → "9시" 는 아래에서 처리
      .replace(/[“”«»]/g, '"')
      .replace(/[‘’]/g, "'");
  }

  function isNoiseLine(t) {
    if (!t) return true;
    if (/^(?:[-=_~·•\s]+)$/.test(t)) return true;
    if (/^(?:오전|오후)?\s*\d{1,2}\s*:\s*\d{2}$/.test(t)) return true;          /* 카톡 말풍선 시각 */
    if (/^(?:카카오톡|카톡|텔레그램|문자|메시지|이미지|사진|동영상|읽음|전송|답장|https?:\/\/\S+)$/i.test(t)) return true;
    if (/^\d{1,3}\s*%$/.test(t)) return true;
    if (/^[\s\d,.·:+-]+$/.test(t) && t.length <= 8) return true;
    if (/^(?:예약|주문|접수|승인|결제|회원)?\s*번호\s*[:：]?\s*[\dA-Za-z-]{4,}$/.test(t)) return true;
    if (t.length <= 18 && /^(?:네|예|넵|응|ㅇㅇ|알겠|감사|고맙|확인했|수고)/.test(t)) return true;
    if (/^(?:다음|이번)\s*주$/.test(t)) return true;
    /* 카톡 보낸 사람 이름표 (김집사, 박복심 본부장 …) */
    if (/^[가-힣]{1,5}\s*(?:부장|과장|차장|팀장|대리|사원|주임|실장|본부장|이사|대표|목사|전도사|장로|집사|권사|선생|원장|주무관|사모|성도|형제|자매|님)$/.test(t)) return true;
    if (/^(?:나|저|본인)$/.test(t)) return true;
    var compact = t.replace(/\s+/g, '');
    if (/^(?:발신일시|작성일시|등록일시|출력일시|접수일시)[:：]?[\d.\-\/]+$/.test(compact)) return true;
    return false;
  }

  /* ---------------------------------------------------------------- 날짜 */
  function pickYear(ctx, month, day) {
    var base = (ctx && ctx.year) ? ctx.year : (ctx && ctx.today ? ctx.today.getFullYear() : new Date().getFullYear());
    if (ctx && ctx.yearLocked) return base;
    var today = ctx && ctx.today ? ctx.today : new Date();
    var d = new Date(base, month - 1, day);
    /* 올해 날짜가 이미 두 달 넘게 지났으면 내년 일정으로 본다. */
    if ((today - d) > 60 * 86400000) d = new Date(base + 1, month - 1, day);
    return d.getFullYear();
  }

  function mondayOfWeek(d) {
    return addDays(startOfDay(d), -((d.getDay() + 6) % 7));
  }

  function collectDates(text, ctx) {
    var out = [];
    function addAll(re, build) {
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        var r = build(m);
        if (r && r.date && !isNaN(r.date)) {
          out.push({
            start: m.index,
            end: m.index + m[0].length,
            text: m[0],
            date: startOfDay(r.date),
            kind: r.kind || 'abs',
            guessed: !!r.guessed
          });
        }
        if (m[0].length === 0) re.lastIndex++;
      }
    }

    /* 2026년 12월 5일 / 2026.12.5 / 2026-12-05 */
    addAll(/(\d{4})\s*(?:년|[.\-\/])\s*(\d{1,2})\s*(?:월|[.\-\/])\s*(\d{1,2})\s*일?\s*(?:\(\s*(주일|주|[일월화수목금토])\s*\))?/g, function (m) {
      var y = +m[1], mo = +m[2], d = +m[3];
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      return { date: new Date(y, mo - 1, d), kind: 'abs' };
    });

    /* 12월 5일 (2026년 12월 5일에서 이미 잡힌 부분은 겹쳐서 버려진다) */
    addAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?\s*(?:\(\s*(주일|주|[일월화수목금토])\s*\))?/g, function (m) {
      var mo = +m[1], d = +m[2];
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      return { date: new Date(pickYear(ctx, mo, d), mo - 1, d), kind: 'md' };
    });

    /* 12/5, 12.5, 12/5(금) — 소수·단위 표기(3.5톤)는 제외 */
    addAll(/(\d{1,2})\s*([\/.])\s*(\d{1,2})(?!\d)\s*(?:\(\s*(주일|주|[일월화수목금토])\s*\))?/g, function (m) {
      var mo = +m[1], d = +m[3], sep = m[2];
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      var before = text.slice(Math.max(0, m.index - 1), m.index);
      var endPos = m.index + m[0].replace(/\s+$/, '').length;
      var after = text.slice(endPos, endPos + 2);
      if (sep === '.' && /[0-9가-힣A-Za-z]/.test(before)) return null;
      if (sep === '.' && /^(?:톤|배|kg|KG|명|개|시간|년|%|만|원|점)/.test(after)) return null;
      if (/^[0-9]/.test(after)) return null;
      return { date: new Date(pickYear(ctx, mo, d), mo - 1, d), kind: 'num' };
    });

    /* 상대 표현 */
    addAll(/(오늘|금일|당일|내일|명일|모레|글피|낼모레)/g, function (m) {
      var today = ctx.today;
      var delta = { '오늘': 0, '금일': 0, '당일': 0, '내일': 1, '명일': 1, '모레': 2, '낼모레': 2, '글피': 3 }[m[1]];
      if (delta == null) return null;
      return { date: addDays(today, delta), kind: 'rel' };
    });

    /* 다음 주 화요일 / 이번 주 금요일 / 담주 수 */
    addAll(/(다다음|다음|담|이번|이번주|금주)\s*(?:주|주일)\s*([일월화수목금토])\s*(?:요일)?/g, function (m) {
      var word = m[1], wd = WD_INDEX[m[2]];
      if (wd == null) return null;
      var today = ctx.today;
      var monday = mondayOfWeek(today);
      var weekOffset = (word === '다다음') ? 2 : (word === '다음' || word === '담') ? 1 : 0;
      return { date: addDays(monday, weekOffset * 7 + ((wd + 6) % 7)), kind: 'week' };
    });

    /* 숫자 + 뒤/후 : "3일 뒤", "2주 뒤" */
    addAll(/(\d{1,2})\s*(일|주)\s*(?:뒤|후|이따|있다가)/g, function (m) {
      var n = +m[1], unit = m[2];
      return { date: addDays(ctx.today, unit === '주' ? n * 7 : n), kind: 'rel' };
    });

    /* 요일만: 화요일 */
    addAll(/([일월화수목금토])\s*요일/g, function (m) {
      var wd = WD_INDEX[m[1]];
      if (wd == null) return null;
      var today = ctx.today;
      var delta = (wd - today.getDay() + 7) % 7;
      return { date: addDays(today, delta), kind: 'week' };
    });

    /* 앞 줄에서 "12월" 만 알려 준 경우: 5일 */
    if (ctx && ctx.month) {
      addAll(/(?:^|[^\d])(\d{1,2})\s*일(?!\s*(?:째|치|분|간|정도))/g, function (m) {
        var d = +m[1];
        if (d < 1 || d > 31) return null;
        var y = pickYear(ctx, ctx.month, d);
        return { date: new Date(y, ctx.month - 1, d), kind: 'dayOnly', guessed: true };
      });
    }

    return dropOverlaps(out);
  }

  /* 긴(구체적인) 표현을 남기고 겹치는 것은 버린다 */
  function dropOverlaps(list) {
    list.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });
    var kept = [];
    list.forEach(function (it) {
      for (var i = 0; i < kept.length; i++) {
        var k = kept[i];
        if (it.start < k.end && k.start < it.end) return;   /* 겹침 */
      }
      kept.push(it);
    });
    return kept.sort(function (a, b) { return a.start - b.start; });
  }

  /* 날짜 범위: 12.11~12.13 / 12월 11일~13일 / 12/11 ~ 12/13 */
  function findRange(text, dates) {
    for (var i = 0; i < dates.length - 1; i++) {
      var a = dates[i], b = dates[i + 1];
      var between = text.slice(a.end, b.start).replace(/\([^)]*\)/g, ' ');
      if (!/^\s*(?:~|-|부터|에서|에서부터)\s*$/.test(between)) continue;
      if (b.date < a.date) continue;
      return { start: a.date, end: b.date, from: a, to: b };
    }
    /* "12.11~13" 처럼 끝 날짜에 월이 없는 경우 */
    var m = text.match(/(\d{1,2})\s*(?:월|[\/.])\s*(\d{1,2})\s*일?\s*~\s*(\d{1,2})\s*일/);
    if (m) {
      var s = new Date(pickYear(ctxOf(dates), +m[1], +m[2]), +m[1] - 1, +m[2]);
      var e = new Date(s.getFullYear(), +m[1] - 1, +m[3]);
      if (e >= s) return { start: startOfDay(s), end: startOfDay(e), from: null, to: null };
    }
    return null;
  }
  function ctxOf() { return {}; }

  /* ---------------------------------------------------------------- 시간 */
  var AMPM_WORDS = { '오전': 'am', '오후': 'pm', '아침': 'am', '새벽': 'am', '점심': 'pm', '낮': 'pm', '저녁': 'pm', '밤': 'pm' };

  function collectTimes(text) {
    var out = [];
    function push(m, h, min, ampm) {
      var guessed = false;
      var dir = AMPM_WORDS[ampm] || null;
      if (dir === 'pm' && h < 12) h += 12;
      else if (dir === 'am' && h === 12) h = 0;
      else if (!dir && h >= 1 && h <= 6) { h += 12; guessed = true; }   /* "3시" → 오후 3시로 본다 */
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        text: m[0],
        h: clamp(h, 0, 23),
        m: clamp(min, 0, 59),
        ampm: ampm || null,
        guessed: guessed
      });
    }
    var m, re;
    /* 오후 3시 30분 / 저녁 7시 반 / 9시 */
    re = /(오전|오후|아침|새벽|점심|낮|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(?:(\d{1,2})\s*분|(반)))?(?:\s*(?:에|부터|까지|쯤|경))?/g;
    while ((m = re.exec(text)) !== null) {
      var h = +m[2];
      if (h > 24) continue;
      var min = m[3] ? +m[3] : (m[4] ? 30 : 0);
      if (min > 59) continue;
      push(m, h === 24 ? 0 : h, min, m[1] || null);
      if (m[0].length === 0) re.lastIndex++;
    }
    /* 17:30 / 오후 2:30 */
    re = /(오전|오후|아침|새벽|점심|낮|저녁|밤)?\s*(\d{1,2})\s*:\s*(\d{2})(?!\d)/g;
    while ((m = re.exec(text)) !== null) {
      var hh = +m[2], mm = +m[3];
      if (hh > 24 || mm > 59) continue;
      push(m, hh === 24 ? 0 : hh, mm, m[1] || null);
      if (m[0].length === 0) re.lastIndex++;
    }
    return dropOverlaps(out).sort(function (a, b) { return a.start - b.start; });
  }

  function timeRange(text, times) {
    if (!times.length) return null;
    var a = times[0];
    for (var i = 0; i < times.length - 1; i++) {
      var between = text.slice(times[i].end, times[i + 1].start);
      if (/^\s*(?:~|-|부터|에서)\s*$/.test(between) || /^\s*(?:부터\s*)?$/.test(between) && /까지/.test(text)) {
        var b = times[i + 1];
        var s = a.h * 60 + a.m, e = b.h * 60 + b.m;
        if (e <= s) e += 12 * 60;
        return { start: s, end: e };
      }
    }
    var s2 = a.h * 60 + a.m;
    return { start: s2, end: s2 + 60 };
  }

  /* ---------------------------------------------------------------- 장소 */
  var PLACE_SUFFIX = /(?:센터|회관|문화원|도서관|박물관|미술관|병원|의원|치과|한의원|약국|보건소|학교|대학교|대학|유치원|어린이집|학원|교회|성당|수도원|식당|음식점|카페|커피|베이커리|빵집|마트|슈퍼|편의점|백화점|아울렛|터미널|공항|공원|광장|스퀘어|빌딩|타워|호텔|모텔|리조트|펜션|체육관|수영장|경기장|회의실|강당|세미나실|사무실|본사|공장|창고|농수산|수산|시장|은행|주민센터|세무서|복지관|수련관|수련원|연수원|스튜디오|농장|하우스|현장|매장|지점|포차|술집|호프|치킨|국밥|정육|생선|과일|조합|아파트|빌라|주차장|정류장|국수|분식|횟집|갈비|노래방|당구장|볼링장|본당|예배당|성전|교실|강의실|친교실|소예배실|대예배실|점|대학교|대)$/;
  var REGION_SUFFIX = /(?:시|군|구|동|읍|면)$/;
  var ROOM_SUFFIX = /^\d{1,3}(?:층|호|번지)$/;
  var DATE_TOKEN = /^(?:\d{1,4}(?:년|월|일)?|\d{1,2}시|\d{1,2}분|\d{1,2}:\d{2}|\d{1,2}\((?:주일|주|[일월화수목금토])\)|\(?(?:주일|주|[일월화수목금토])\)?|오전|오후|아침|점심|저녁|밤|새벽|낮|종일|까지|부터|에|에서|요일)$/;
  var PLACE_STOP = /^(?:참석|참석자|문의|연락|주소|시간|일시|대상|준비물|회비|담당|주관|비고|메모|안건|내용|제목|일정|공지|알림)$/;

  function cleanPlace(s) {
    return String(s || '')
      .replace(/^[\s:·\-–—]+/, '')
      .replace(/[\s,·.\-–—]+$/, '')
      .replace(/\s*(?:에서요|에서|으로|로|에|입니다\.?|이요|요)$/, '')
      .trim();
  }

  /** 날짜·시간 낱말을 걸러 낸 장소 후보 */
  function scrubPlaceWords(cand, dates, times) {
    var s = String(cand || '');
    (dates || []).forEach(function (d) { s = s.split(d.text).join(' '); });
    (times || []).forEach(function (t) { s = s.split(t.text).join(' '); });
    var words = s.split(/\s+/).filter(function (w) {
      if (!w) return false;
      if (DATE_TOKEN.test(w)) return false;
      var bare = w.replace(/^[\(\[]+|[\)\]]+$/g, '');
      if (!bare) return false;
      if (DATE_TOKEN.test(bare)) return false;
      if (/^[\d\s:/.-]+$/.test(bare)) return false;
      return true;
    });
    if (words.length > 4) words = words.slice(-4);
    return cleanPlace(words.join(' '));
  }

  function refinePlaceValue(v) {
    var words = String(v || '').split(/\s+/);
    var idx = -1;
    for (var i = 0; i < words.length; i++) {
      if (/^(?:근처|부근|옆|앞|뒤|쪽|건너편|맞은편|근방)$/.test(words[i])) idx = i;
    }
    if (idx >= 0 && idx < words.length - 1) v = words.slice(idx + 1).join(' ');
    return cleanPlace(v);
  }

  function findPlace(text, dates, times) {
    var m;
    /* 1) 장소: OOO / 장소는 OOO */
    m = text.match(/(?:모임\s*장소|행사\s*장소|행사장|집결지|장\s*소|위\s*치)\s*(?:는|은|가|이)?\s*[:：]?\s*([^\n]{2,45})/);
    if (m) {
      var v = refinePlaceValue(m[1]);
      if (v && v.length >= 2 && !PLACE_STOP.test(v)) return { value: v, start: m.index, end: m.index + m[0].length, kind: 'explicit' };
    }
    /* 2) @장소 */
    m = text.match(/@\s*([가-힣A-Za-z0-9.·]{2,25}(?:\s[가-힣A-Za-z0-9.·]{1,6}){0,2})/);
    if (m) {
      var av = cleanPlace(m[1]);
      if (av) return { value: av, start: m.index, end: m.index + m[0].length, kind: 'explicit' };
    }

    /* 3) "OOO에서" */
    m = text.match(/([가-힣A-Za-z0-9()·]{2,20}(?:\s[가-힣A-Za-z0-9()·]{1,10}){0,3})\s*(?:에서요|에서|에서입니다)/);
    if (m) {
      var pv = scrubPlaceWords(m[1], dates, times);
      if (pv && pv.length >= 2 && (!PLACE_STOP.test(pv))) {
        return { value: pv, start: m.index, end: m.index + m[0].length, kind: 'from' };
      }
    }

    /* 4) 장소 이름처럼 생긴 낱말 (…센터, …교회, …층 회의실) */
    var tokens = [];
    var reTok = /[가-힣A-Za-z0-9·]+/g, tm;
    while ((tm = reTok.exec(text)) !== null) {
      tokens.push({ w: tm[0], start: tm.index, end: tm.index + tm[0].length });
    }
    var cands = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i].w;
      if (t.length < 2) continue;
      if (PLACE_STOP.test(t)) continue;
      if (DATE_TOKEN.test(t)) continue;
      if (!PLACE_SUFFIX.test(t) && !REGION_SUFFIX.test(t)) continue;
      var from = i, to = i;
      /* "문화건강센터 3층 회의실" 처럼 뒤에 층·실 이름이 붙는 경우 */
      while (to + 1 < tokens.length && tokens[to + 1].start - tokens[to].end <= 2 &&
             (PLACE_SUFFIX.test(tokens[to + 1].w) || ROOM_SUFFIX.test(tokens[to + 1].w))) to++;
      while (from > 0 && tokens[from].start - tokens[from - 1].end <= 1 && ROOM_SUFFIX.test(tokens[from - 1].w)) from--;
      var val = tokens.slice(from, to + 1).map(function (x) { return x.w; }).join(' ');
      if (val.length >= 2 && val.length <= 40) {
        cands.push({ value: val, start: tokens[from].start, end: tokens[to].end, kind: 'suffix' });
      }
    }
    if (cands.length) {
      /* 이름이 길고 자세한 쪽을 고른다(예: '덕신교회' 보다 '문화건강센터 3층 회의실') */
      cands.sort(function (a, b) { return (b.value.length - a.value.length) || (a.start - b.start); });
      return cands[0];
    }
    return null;
  }

  /* ---------------------------------------------------------------- 분류 */
  var CATEGORIES = ['개인', '가족', '업무·교회'];
  var CAT_WORDS = {
    '업무·교회': ['회의', '미팅', '발주', '납품', '거래처', '결재', '보고', '출장', '업무', '회사', '경덕', '농수산', '교육부서', '주일', '예배', '성경', '교회', '목사', '전도', '심방', '봉사', '기도', '교사', '수련회', '구역', '당회', '제직', '헌금', '회계', '성가대', '찬양', '선교', '부서', '주보', '월별계획', '달란트', '출석', '주일보고', '본부장', '대표', '팀장', '물류', '택배', '출고', '단가', '원물', '생산일지', '근태', '연차', '휴가', '거래명세서', '세금계산서', '입금', '정산', '영업', '견적', '주문', '배송', '조합', '총회', '노회', '임원', '워크숍', '세미나', '교육', '연수', '면접', '채용'],
    '가족': ['가족', '아내', '울여보야', '딸', '아들', '은서', '준하', '준서', '준희', '생일', '학부모', '학교', '송산초', '유치원', '어린이집', '가정통신문', '상담', '결혼식', '제사', '명절', '처가', '친정', '부모님', '엄마', '아빠', '장모', '장인', '등교', '하교', '개학', '방학', '수학여행', '운동회', '학예회', '입학', '졸업', '예치금', '수능', '학원비', '김장', '제삿날', '형제', '자매', '외할머니', '할머니', '할아버지']
  };

  function guessCategory(text) {
    var score = { '개인': 0, '가족': 0, '업무·교회': 0 };
    var compact = String(text || '');
    CATEGORIES.forEach(function (cat) {
      (CAT_WORDS[cat] || []).forEach(function (w) {
        if (compact.indexOf(w) !== -1) score[cat] += (w.length >= 3 ? 2 : 1);
      });
    });
    var best = '개인';
    if (score['업무·교회'] > score['개인']) best = '업무·교회';
    if (score['가족'] > score[best]) best = '가족';
    if (score['가족'] > 0 && score['가족'] === score['업무·교회'] && /생일|가족|아내|딸|아들/.test(compact)) best = '가족';
    return best;
  }

  /* ---------------------------------------------------------------- 제목 */
  var META_LABELS = '참석|참석자|문의|연락|연락처|주소|시간|일시|날짜|대상|준비물|회비|담당|주관|비고|메모|안건|첨부|링크|장소|위치|회의명|행사명|발신일시|작성일시|등록일시|인원|예약인원|참가비';
  function isMetaLine(line) {
    var t = String(line || '').replace(/\s+/g, '');
    var re = new RegExp('^(?:' + META_LABELS + ')(?:는|은|가|이)?[:：]');
    if (re.test(t)) return true;
    if (/^(?:인원|참가비|회비|준비물)\s*\d/.test(t)) return true;
    return false;
  }
  var META_LINE = { test: isMetaLine };

  function stripSpans(s, spans) {
    if (!spans || !spans.length) return s;
    var sorted = spans.slice().sort(function (a, b) { return b.start - a.start; });
    var out = s;
    sorted.forEach(function (sp) {
      if (sp.start >= 0 && sp.end <= out.length && sp.end > sp.start) {
        out = out.slice(0, sp.start) + ' ' + out.slice(sp.end);
      }
    });
    return out;
  }

  function tidyTitle(s) {
    var t = String(s || '');
    t = t.replace(/^\s*(?:[-\u2022\u00b7\u25aa\u25e6*\u203b\u25b6\u25c6\u25a0\u25a1>]|\d{1,2}[.)]|[\u2460-\u2473])\s*/, '');
    t = t.replace(/^\[[^\]]{1,16}\]\s*/, '');                    /* [\ubc15\ubcf5\uc2ec \ubcf8\ubd80\uc7a5] */
    t = t.replace(/^[\uac00-\ud7a3A-Za-z ]{1,14}\s*[:\uff1a]\s*/, '');          /* \uc774\ub984: */
    t = t.replace(/\s*\([^()]{1,25}\)\s*$/, '');                     /* \ub05d\uc758 (\ubcf8\ubd80\uc7a5\uc2e4) */
    t = t.replace(/\s*(?:\uc885\uc77c|\ud558\ub8e8\s*\uc885\uc77c)\s*$/, '');
    t = t.replace(/^\s*(?:\uc885\uc77c|\ud558\ub8e8\s*\uc885\uc77c)\s+/, '');
    t = t.replace(/[\s,\u00b7.\-\u2013\u2014~:;\"\u2019\u201d)\]}\u3000@(\[{]+$/, '');
    t = t.replace(/(?:\uc774|\uac00|\uc740|\ub294|\uc744|\ub97c|\uc5d0|\uc5d0\uc11c|\uc73c\ub85c|\ub85c|\uc640|\uacfc)?\s*(?:\uc788\uc2b5\ub2c8\ub2e4|\ud569\ub2c8\ub2e4|\uc785\ub2c8\ub2e4|\uc608\uc815\uc785\ub2c8\ub2e4|\uc608\uc815|\ub4dc\ub9bd\ub2c8\ub2e4|\uc8fc\uc138\uc694|\ubc14\ub78d\ub2c8\ub2e4|\ud569\ub2c8\ub2e4\.|\uc785\ub2c8\ub2e4\.|\uacf5\uc9c0\ud569\ub2c8\ub2e4|\uc548\ub0b4\ub4dc\ub9bd\ub2c8\ub2e4|\uc548\ub0b4\ud569\ub2c8\ub2e4)\s*$/, '');
    t = t.replace(/\s{2,}/g, ' ');
    t = t.replace(/^[\s,\u00b7.\-\u2013\u2014~:()\[{"'\u201c\u2018]+/, '');
    t = t.replace(/^[\s,()\]}"'\u201d\u2019]+$/, '');
    return t.trim();
  }

  function looksLikeHeader(line) {
    var t = line.replace(/\s+/g, '');
    if (t.length <= 18 && /(?:일정|안내|공지|알림|모음|정리|리스트|계획|내역|사항|업무|할일|목록)$/.test(t)) return true;
    if (/^\d{1,2}\s*월$/.test(line.trim())) return true;
    if (/^\d{4}\s*년$/.test(line.trim())) return true;
    return false;
  }

  /* ---------------------------------------------------------------- 레코드 나누기 */
  function parse(text, options) {
    var opts = options || {};
    var now = opts.now ? new Date(opts.now) : new Date();
    var today = startOfDay(now);
    var warnings = [];
    var src = fixOcrTypos(normalizeText(text));

    var ctx = { today: today, year: today.getFullYear(), month: null, yearLocked: false };
    var lines = [];
    src.split('\n').forEach(function (rawLine) {
      var t = rawLine.trim().replace(/^[■▶◆●○□▪◾◽·•\-–—]+\s*/, '');
      if (!t) { lines.push({ blank: true }); return; }
      var bare = t.replace(/^\s*\[[^\]]{0,12}\]\s*/, '');
      if (isNoiseLine(t) || (bare && isNoiseLine(bare))) return;

      /* "2026년 12월" / "12월 일정" 머리글 → 아래 날짜의 기준 */
      var head = t.match(/^(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월(?:\s*(?:일정|계획|달력|분))?$/);
      if (head) {
        if (!/\d{1,2}\s*일/.test(t)) {
          if (head[1]) { ctx.year = +head[1]; ctx.yearLocked = true; }
          var mo = +head[2];
          if (mo >= 1 && mo <= 12) ctx.month = mo;
          return;
        }
      }
      var yOnly = t.match(/^(\d{4})\s*년$/);
      if (yOnly) { ctx.year = +yOnly[1]; ctx.yearLocked = true; return; }

      lines.push({ text: t, ctx: { today: today, year: ctx.year, month: ctx.month, yearLocked: ctx.yearLocked } });
    });

    /* 레코드(한 일정 덩어리) 묶기 */
    var records = [];
    var cur = null;
    var pendingHeader = '';
    var i;
    for (i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.blank) continue;
      var dates = collectDates(line.text, line.ctx);
      var hasDate = dates.length > 0;
      if (!cur) {
        cur = newRecord(line.ctx, line.text, dates);
        continue;
      }
      var lineTimes = collectTimes(line.text);
      if (!hasDate && lineTimes.length && cur.hasTime && cur.dates.length && !/까지|부터/.test(line.text)) {
        records.push(cur);
        cur = { ctx: line.ctx, lines: [line.text], dates: cur.dates.slice(), hasTime: true };
        continue;
      }
      if (hasDate) {
        if (cur.dates.length === 0 && cur.lines.length === 1 && looksLikeHeader(cur.lines[0]) &&
            cur.lines[0].replace(/\s+/g, '').length <= 18) {
          /* 머리글 줄은 제목 후보로만 남기고 새 일정 시작 */
          pendingHeader = tidyTitle(cur.lines[0]).replace(/\s*(?:안내|공지|알림|일정|모음|정리|목록)$/, '').trim();
          cur = newRecord(line.ctx, line.text, dates);
          cur.headerTitle = pendingHeader;
          continue;
        }
        if (cur.dates.length === 0 && cur.lines.length === 1 &&
            cur.lines[0].replace(/\s+/g, '').length <= 24 && !looksLikeHeader(cur.lines[0])) {
          cur.dates = dates;                    /* 날짜 없는 제목줄 + 다음 줄 날짜 */
          cur.lines.push(line.text);
          continue;
        }
        if (cur.dates.length === 0 && !cur.hasTime) {
          var head = '';
          for (var hk = cur.lines.length - 1; hk >= 0; hk--) {
            var ht = tidyTitle(cur.lines[hk]);
            if (ht && ht.length >= 2 && !/^(?:일정|안내|공지|알림|주보)$/.test(ht)) { head = ht; break; }
          }
          records.push(cur);
          cur = newRecord(line.ctx, line.text, dates);
          if (head) cur.headerTitle = head;
          continue;
        }
        records.push(cur);
        cur = newRecord(line.ctx, line.text, dates);
        continue;
      }
      cur.lines.push(line.text);
      if (collectTimes(line.text).length) cur.hasTime = true;
    }
    if (cur) records.push(cur);

    var events = [];
    records.forEach(function (rec) {
      var ev = buildEvent(rec, today);
      if (ev) events.push(ev);
    });

    /* 일정이 여러 개면 시간 순 */
    events.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.start || '') < (b.start || '') ? -1 : 1;
    });

    if (!events.length) warnings.push('일정을 찾지 못했어요. 날짜(예: 12월 5일, 12/5)나 시간이 들어 있는지 확인해 주세요.');

    return { events: events, warnings: warnings, text: src };

    function newRecord(ctxSnap, firstLine, dates) {
      return { ctx: ctxSnap, lines: [firstLine], dates: dates || [], hasTime: collectTimes(firstLine).length > 0 };
    }
  }

  /* ---------------------------------------------------------------- 한 레코드 → 일정 */
  function buildEvent(rec, today) {
    var ctx = rec.ctx || { today: today, year: today.getFullYear(), month: null };
    var text = rec.lines.join('\n');
    var dates = collectDates(text, ctx);
    if (!dates.length && rec.dates && rec.dates.length) dates = rec.dates;
    var times = collectTimes(text);
    var place = findPlace(text, dates, times);

    var startDate = null, endDate = null, dateGuessed = false;
    if (dates.length) {
      var range = findRange(text, dates);
      if (range) {
        startDate = range.start;
        endDate = range.end;
      } else {
        startDate = dates[0].date;
        endDate = dates[0].date;
        dateGuessed = !!dates[0].guessed;
      }
    } else {
      if (!times.length) return null;         /* 날짜도 시간도 없으면 일정으로 보지 않는다 */
      startDate = endDate = today;
      dateGuessed = true;
    }

    var multiDay = endDate && isoDate(endDate) !== isoDate(startDate);
    var allDay = false;
    var startTime = '', endTime = '';
    if (/종일|하루\s*종일|전일|하루짜리/.test(text)) {
      allDay = true;
    } else if (times.length) {
      var tr = timeRange(text, times);
      var s = tr.start, e = tr.end;
      if (multiDay) { startTime = hhmm(s); endTime = hhmm(e); }
      else { startTime = hhmm(s); endTime = hhmm(e); }
    } else {
      allDay = true;
    }

    var title = buildTitle(rec.lines, ctx, dates, times, place);
    if (!title && rec.headerTitle) title = rec.headerTitle;
    var category = guessCategory(text + ' ' + title);

    /* 메모: 제목으로 쓰이지 않은 나머지 줄 */
    var memoLines = [];
    rec.lines.forEach(function (l) {
      if (!META_LINE.test(l)) return;
      var v = l.replace(/^([^:]{1,8})\s*:\s*/, '$1: ');
      if (title && l.replace(/^[^:：]{1,12}\s*[:：]\s*/, '').trim() === title) return;   /* 제목과 같은 줄은 빼기 */
      memoLines.push(v);
    });
    if (rec.lines.length > 2 && memoLines.length === 0) {
      /* 세 줄 이상이면 첫 줄·제목 줄을 뺀 나머지를 짧게 메모로 */
      var rest = rec.lines.slice(1).filter(function (l) {
        if (META_LINE.test(l)) return false;
        var v = tidyTitle(stripSpans(l, spansOf(dates, times, place)));
        return v.length > 0 && v !== title;
      });
      if (rest.length > 1) memoLines = rest.slice(1);
    }

    return {
      id: 'ev' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3),
      title: title || (place && place.value ? place.value : '일정'),
      category: category,
      date: isoDate(startDate),
      endDate: isoDate(endDate || startDate),
      allDay: allDay,
      multiDay: !!multiDay,
      start: startTime,
      end: endTime,
      location: place ? place.value : '',
      memo: memoLines.join('\n').slice(0, 400),
      dateGuessed: dateGuessed,
      timeGuessed: !!(times[0] && times[0].guessed),
      source: rec.lines.join('\n').slice(0, 500)
    };
  }

  function spansOf(dates, times, place) {
    var spans = [];
    (dates || []).forEach(function (d) { spans.push({ start: d.start, end: d.end }); });
    (times || []).forEach(function (t) { spans.push({ start: t.start, end: t.end }); });
    if (place) spans.push({ start: place.start, end: place.end });
    return spans;
  }

  var TITLE_SKIP = /^(?:장소|위치|일시|날짜|시간|대상|참석|참석자|문의|연락|연락처|회비|준비물|주소|담당|주관|비고|메모|안건)\s*(?:는|은|가|이|:)/;

  function buildTitle(lines, ctx, dates, times, place) {
    /* \uc81c\ubaa9: / \uc77c\uc815: / \uc548\uac74: \uc774 \uc788\uc73c\uba74 \ucd5c\uc6b0\uc120 */
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/(?:\uc81c\s*\ubaa9|\uc77c\uc815\s*\uba85|\ud589\uc0ac\s*\uba85|\uc548\s*\uac74|\ub0b4\s*\uc6a9|\ud68c\s*\uc758\s*\uba85)\s*[:\uff1a]\s*([^\n]{2,60})/);
      if (m) {
        var cand = tidyTitle(m[1]);
        if (cand.length >= 2) return cand;
      }
    }

    var best = '';
    var bestScore = -1;
    for (var j = 0; j < lines.length; j++) {
      var line = lines[j];
      if (META_LINE.test(line) || TITLE_SKIP.test(line)) continue;
      var spans = [];
      (dates || []).forEach(function (d) {
        var at = line.indexOf(d.text);
        if (at !== -1) spans.push({ start: at, end: at + d.text.length });
      });
      (times || []).forEach(function (t) {
        var at = line.indexOf(t.text);
        if (at !== -1) spans.push({ start: at, end: at + t.text.length });
      });
      var base = tidyTitle(stripSpans(line, spans));
      var keep = base;
      if (place && place.value) {
        var at2 = base.indexOf(place.value);
        if (at2 !== -1) {
          var after = base.slice(at2 + place.value.length).replace(/^\s*(?:에서|으로|로|에|까지)\s*/, '');
          var without = tidyTitle(base.slice(0, at2) + ' ' + after);
          if (without.length >= 4) keep = without;
          else if (without.length < 2) continue;                       /* \uc7a5\uc18c\ub9cc \uc788\ub294 \uc904 */
          else if (base.length - place.value.length >= 6) keep = without;
        }
      }
      keep = keep.replace(/^[\s()\[\],\u00b7.\-~:]+|[\s()\[\],\u00b7.\-~:]+$/g, '');
      if (keep.length < 2) continue;
      if (/^(?:\uc77c\uc815|\uc548\ub0b4|\uacf5\uc9c0|\uc54c\ub9bc|\ubaa8\uc784|\ud589\uc0ac|\uc885\uc77c|\ud558\ub8e8\uc885\uc77c)$/.test(keep)) continue;
      var score = Math.min(keep.length, 30);
      if (/^\s*(?:[-\u2022\u00b7\u25aa\u25e6*\u203b\u25b6\u25c6\u25a0\u25a1]|\d{1,2}[.)]|[\u2460-\u2473])/.test(line)) score += 3;
      if (j === 0) score += 1;
      if (score > bestScore) { bestScore = score; best = keep; }
    }
    return best;
  }

  /* ---------------------------------------------------------------- 내보내기 */
  return {
    parse: parse,
    guessCategory: guessCategory,
    CATEGORIES: CATEGORIES,
    /* 테스트용 내부 함수 */
    _internals: {
      collectDates: collectDates,
      collectTimes: collectTimes,
      findPlace: findPlace,
      findRange: findRange,
      normalizeText: normalizeText
    }
  };
});
