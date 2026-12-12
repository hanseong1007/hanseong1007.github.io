/* 순천 우리동네 병원·약국 — 화면 로직 */
(function () {
  'use strict';

  var DATA = window.MEDI_DATA || { places: [] };
  var PLACES = DATA.places.slice();
  var HOME = { lat: 34.9641, lng: 127.5169, label: '조례동' };  // 기본 기준점 (순천 조례동)
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAYKO = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일', hol: '공휴일' };
  var ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', 'hol'];

  /* 공휴일 (2026년 확정일 + 2027년 양력 공휴일). 음력 명절은 해마다 확인해 넣는다. */
  var HOLIDAYS = {
    '2026-01-01': '신정', '2026-02-16': '설연휴', '2026-02-17': '설날', '2026-02-18': '설연휴',
    '2026-03-01': '삼일절', '2026-03-02': '대체공휴일', '2026-05-05': '어린이날',
    '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일', '2026-06-03': '지방선거일',
    '2026-06-06': '현충일', '2026-08-15': '광복절', '2026-08-17': '대체공휴일',
    '2026-09-24': '추석연휴', '2026-09-25': '추석', '2026-09-26': '추석연휴',
    '2026-10-03': '개천절', '2026-10-05': '대체공휴일', '2026-10-09': '한글날', '2026-12-25': '성탄절',
    '2027-01-01': '신정', '2027-03-01': '삼일절', '2027-05-05': '어린이날', '2027-06-06': '현충일',
    '2027-08-15': '광복절', '2027-10-03': '개천절', '2027-10-09': '한글날', '2027-12-25': '성탄절'
  };

  var FAV_KEY = 'medi-find-favs-v1';
  var favs = {};
  try { favs = JSON.parse(localStorage.getItem(FAV_KEY) || '{}') || {}; } catch (e) { favs = {}; }

  var state = {
    tab: 'all', q: '', dong: '', dept: '', openNow: false, favOnly: false,
    quick: '', sort: 'dist', pos: null, expanded: {}
  };

  /* ── 쉬운 말 검색 키워드 ──
   * 병원 이름을 몰라도 '달빛병원'·'응급실'·'심야약국'처럼 흔히 쓰는 말로 찾히게 합니다. */
  var KEYWORDS = {
    moon: ['달빛', '달빛병원', '달빛어린이', '달빛어린이병원', '소아야간', '야간소아'],
    er: ['응급실', '24시간응급실', '응급실24시간'],
    late: ['심야약국', '공공심야약국', '24시약국', '24시간약국', '밤약국']
  };
  var QUICK = [
    { key: 'moon', icon: '🌙', label: '달빛병원', test: function (p) { return !!p.moon; } },
    { key: 'er', icon: '🚑', label: '응급실', test: function (p) { return !!p.er; } },
    { key: 'late', icon: '🌃', label: '심야약국', test: function (p) { return !!p.late; } }
  ];

  function keywordsOf(p) {
    var out = [];
    if (p.moon) out = out.concat(KEYWORDS.moon);
    if (p.er) {
      out = out.concat(KEYWORDS.er);
      // '권역응급의료센터'·'지역응급의료기관'처럼 병원마다 다른 지정 구분은 그 병원에만 붙입니다.
      out.push(p.er);
    }
    if (p.late) out = out.concat(KEYWORDS.late);
    return out;
  }
  function quickCount(key) {
    var item = QUICK.filter(function (q) { return q.key === key; })[0];
    if (!item) return 0;
    return PLACES.filter(item.test).length;
  }
  function quickLabel(key) {
    var item = QUICK.filter(function (q) { return q.key === key; })[0];
    return item ? item.icon + ' ' + item.label : '';
  }

  /* ── 시간 도우미 ── */
  function nowKst() {
    var now = new Date();
    var y, m, d, hh, mm, wd;
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, weekday: 'short'
      }).formatToParts(now);
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      y = +o.year; m = +o.month; d = +o.day; hh = (+o.hour) % 24; mm = +o.minute;
      wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[o.weekday];
    } catch (e) {
      // 아주 오래된 웹뷰는 formatToParts 가 없습니다. 한국은 서머타임이 없어 +9시간으로 계산합니다.
      var k = new Date(now.getTime() + 9 * 3600 * 1000);
      y = k.getUTCFullYear(); m = k.getUTCMonth() + 1; d = k.getUTCDate();
      hh = k.getUTCHours(); mm = k.getUTCMinutes(); wd = k.getUTCDay();
    }
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return {
      y: y, m: m, d: d, hh: hh, mm: mm, wd: wd,
      iso: y + '-' + pad(m) + '-' + pad(d),
      mins: hh * 60 + mm
    };
  }
  var NOW = nowKst();

  function toMin(t) {
    if (!t) return NaN;
    var s = t.split(':');
    return (+s[0]) * 60 + (+s[1]);
  }
  function fmtRange(r) {
    if (!r) return '';
    return r[0] + '~' + r[1];
  }
  function isHoliday(iso) { return !!HOLIDAYS[iso]; }

  function dayRanges(p, key, holiday) {
    var out = [];
    var primary = holiday ? p.hours.hol : p.hours[key];
    if (primary) out.push(primary);
    if (p.night) {
      var n = holiday ? p.night.hol : p.night[key];
      if (n) out.push(n);
    }
    // 겹치는 구간 합치기
    out.sort(function (a, b) { return toMin(a[0]) - toMin(b[0]); });
    var merged = [];
    out.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && toMin(r[0]) <= toMin(last[1])) {
        if (toMin(r[1]) > toMin(last[1])) last[1] = r[1];
      } else merged.push([r[0], r[1]]);
    });
    return merged;
  }

  function todayRanges(p) {
    var key = DAYS[NOW.wd];
    return dayRanges(p, key, isHoliday(NOW.iso));
  }

  function statusOf(p) {
    if (p.er24) {
      return { cls: 'er', label: '응급실 24시간', open: true, mins: NOW.mins };
    }
    var rs = todayRanges(p);
    var noun = p.kind === 'pharmacy' ? '영업' : '진료';
    if (!rs.length) {
      return { cls: 'off', label: '오늘 휴무', open: false };
    }
    for (var i = 0; i < rs.length; i++) {
      var a = toMin(rs[i][0]), b = toMin(rs[i][1]);
      if (NOW.mins >= a && NOW.mins < b) {
        if (b - NOW.mins <= 30) return { cls: 'soon', label: '곧 마감', open: true, until: rs[i][1] };
        return { cls: 'open', label: noun + '중', open: true, until: rs[i][1] };
      }
    }
    if (NOW.mins < toMin(rs[0][0])) {
      return { cls: 'before', label: rs[0][0] + ' 시작', open: false };
    }
    return { cls: 'off', label: noun + ' 종료', open: false };
  }

  function nextOpen(p) {
    for (var i = 1; i <= 7; i++) {
      var dt = new Date(Date.UTC(NOW.y, NOW.m - 1, NOW.d + i));
      var iso = dt.toISOString().slice(0, 10);
      var key = DAYS[dt.getUTCDay()];
      var rs = dayRanges(p, key, isHoliday(iso));
      if (rs.length) {
        var label = i === 1 ? '내일' : DAYKO[key] + '요일';
        return label + ' ' + rs[0][0];
      }
    }
    return '';
  }

  function todayText(p) {
    var rs = todayRanges(p);
    if (!rs.length) {
      var hl = isHoliday(NOW.iso) ? '공휴일' : DAYKO[DAYS[NOW.wd]] + '요일';
      var nxt = nextOpen(p);
      if (p.er24) return '<span class="closed">외래 ' + hl + ' 휴무 · 응급실만 24시간</span>';
      return '<span class="closed">' + hl + ' 휴무' + (nxt ? ' · 다음 ' + nxt : '') + '</span>';
    }
    var s = rs.map(fmtRange).join(' · ');
    var extra = '';
    if (p.lunch) extra = ' <span class="closed">(점심 ' + p.lunch[0] + '~' + p.lunch[1] + ')</span>';
    return '<b>오늘 ' + s + '</b>' + extra;
  }

  /* ── 거리 ── */
  function haversine(a, b) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function distOf(p) {
    var base = state.pos || HOME;
    if (!p.lat || !p.lng) return null;
    return haversine(base, p);
  }
  function distText(p) {
    var d = distOf(p);
    if (d === null) return '';
    var km = d / 1000;
    var txt = km < 1 ? Math.round(d / 10) * 10 + 'm' : km.toFixed(1) + 'km';
    return txt + (state.pos ? '' : ' (' + HOME.label + ' 기준)');
  }

  /* ── 필터 ── */
  var DEPT_LIST = ['내과', '소아청소년과', '이비인후과', '정형외과', '안과', '피부과', '치과', '한의원',
    '산부인과', '비뇨의학과', '신경과', '정신건강의학과', '가정의학과', '약국'];

  function dongList() {
    var m = {};
    PLACES.forEach(function (p) { if (p.dong) m[p.dong] = (m[p.dong] || 0) + 1; });
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; });
  }

  function isNightPlace(p) {
    if (p.er || p.moon || p.late) return true;
    var wk = ['mon', 'tue', 'wed', 'thu', 'fri'].map(function (k) {
      var r = p.hours[k]; return r ? toMin(r[1]) : 0;
    });
    if (Math.max.apply(null, wk) >= 20 * 60) return true;
    if (p.hours.sat && toMin(p.hours.sat[1]) >= 18 * 60) return true;
    if (p.hours.sun || p.hours.hol) return true;
    return false;
  }

  function matches(p) {
    if (state.tab === 'clinic' && p.kind === 'pharmacy') return false;
    if (state.tab === 'pharmacy' && p.kind !== 'pharmacy') return false;
    if (state.tab === 'night' && !isNightPlace(p)) return false;
    if (state.favOnly && !favs[p.id]) return false;
    if (state.dong && p.dong !== state.dong) return false;
    if (state.dept) {
      if (state.dept === '약국') { if (p.kind !== 'pharmacy') return false; }
      else if ((p.depts || []).indexOf(state.dept) < 0) return false;
    }
    if (state.openNow && !statusOf(p).open) return false;
    if (state.quick) {
      var item = QUICK.filter(function (x) { return x.key === state.quick; })[0];
      if (!item || !item.test(p)) return false;
    }
    if (state.q) {
      var q = state.q.replace(/\s+/g, '');
      var hay = (p.name + (p.depts || []).join('') + (p.dong || '') + p.addr +
        keywordsOf(p).join('')).replace(/\s+/g, '');
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }

  function sortPlaces(arr) {
    arr.sort(function (a, b) {
      var fa = favs[a.id] ? 0 : 1, fb = favs[b.id] ? 0 : 1;
      if (fa !== fb) return fa - fb;
      if (state.sort === 'name') return a.name.localeCompare(b.name, 'ko');
      // 지금 문 연 곳을 먼저, 그 다음 가까운 순
      var oa = statusOf(a).open ? 0 : 1, ob = statusOf(b).open ? 0 : 1;
      if (oa !== ob) return oa - ob;
      var da = distOf(a), db = distOf(b);
      if (da === null) da = 1e12;
      if (db === null) db = 1e12;
      if (Math.abs(da - db) > 20) return da - db;
      return a.name.localeCompare(b.name, 'ko');
    });
    return arr;
  }

  /* ── 그리기 ── */
  var KIND_BADGE = { hospital: '병원', dental: '치과', oriental: '한의원', clinic: '의원', pharmacy: '약국' };

  function badgesHTML(p) {
    var out = [];
    if (p.er) out.push('<span class="badge er">🚑 응급실</span>');
    if (p.moon) out.push('<span class="badge moon">🌙 달빛어린이병원</span>');
    if (p.late) out.push('<span class="badge late">🌃 심야약국</span>');
    if (!p.er && !p.late && (p.tags || []).indexOf('야간') >= 0) out.push('<span class="badge night">야간</span>');
    if (p.kind === 'pharmacy') out.push('<span class="badge pharm">약국</span>');
    else if (p.kind === 'dental') out.push('<span class="badge dent">치과</span>');
    else if (p.kind === 'oriental') out.push('<span class="badge ori">한의원</span>');
    return out.join('');
  }

  function naverLink(p) {
    return 'https://map.naver.com/p/search/' + encodeURIComponent('순천시 ' + p.name);
  }
  function kakaoLink(p) {
    return 'https://map.kakao.com/link/map/' + encodeURIComponent(p.name) + ',' + p.lat + ',' + p.lng;
  }

  function weekHTML(p) {
    var rows = '';
    ORDER.forEach(function (k) {
      var r = (k === 'hol') ? p.hours.hol : p.hours[k];
      var isToday = (k === DAYS[NOW.wd] && !isHoliday(NOW.iso)) || (k === 'hol' && isHoliday(NOW.iso));
      var val = r ? fmtRange(r) : '휴무';
      rows += '<tr class="' + (isToday ? 'today' : '') + '"><th>' + DAYKO[k] + '</th><td class="' +
        (r ? '' : 'off') + '">' + val + '</td></tr>';
    });
    if (p.night) {
      var moonRows = ORDER.filter(function (k) { return p.night[k]; })
        .map(function (k) { return DAYKO[k] + ' ' + fmtRange(p.night[k]); }).join(' · ');
      if (moonRows) rows += '<tr><th>달빛</th><td>' + moonRows + '</td></tr>';
    }
    var notes = [];
    if (p.moon) notes.push('달빛어린이병원 — 순천시 지정, 야간·휴일에도 소아 진료');
    if (p.er) notes.push('응급실 ' + p.er + (p.erTel ? ' · ' + p.erTel : '') + ' (24시간 운영)');
    if (p.lateNote) notes.push(p.lateNote);
    if (p.lunch) notes.push('점심시간 ' + p.lunch[0] + '~' + p.lunch[1]);
    if (p.way) notes.push('찾아가는 길: ' + p.way);
    notes.push('출처: ' + (p.src || '심평원') + ' 신고 자료 · 방문 전 전화 확인');
    return '<table class="week"><tbody>' + rows + '</tbody></table>' +
      '<p class="notes">' + notes.join('<br>') + '</p>' +
      '<div class="maplinks">' +
      (p.phone ? '<a href="tel:' + p.phone + '">📞 ' + p.phone + '</a>' : '') +
      '<a href="' + naverLink(p) + '" target="_blank" rel="noopener">🗺️ 네이버지도</a>' +
      '<a href="' + kakaoLink(p) + '" target="_blank" rel="noopener">📍 카카오맵</a>' +
      (p.er ? '<a href="https://www.e-gen.or.kr/egen/search_hospital.do" target="_blank" rel="noopener">🏥 E-Gen 응급실</a>' : '') +
      '</div>';
  }

  function cardHTML(p) {
    var st = statusOf(p);
    var open = !!state.expanded[p.id];
    var dist = distText(p);
    var dept = (p.depts || []).filter(function (d) { return d !== '약국'; }).slice(0, 3).join(' · ');
    return '' +
      '<article class="card" data-id="' + p.id + '">' +
      '<div class="card-main">' +
      '<div class="card-top">' +
      '<div class="card-title">' +
      '<h3 class="card-name">' + (favs[p.id] ? '<span class="star">★</span>' : '') + p.name + '</h3>' +
      '<div class="badges">' + badgesHTML(p) + '</div>' +
      '</div>' +
      '<button type="button" class="fav ' + (favs[p.id] ? 'on' : '') + '" data-act="fav" aria-label="즐겨찾기">' +
      (favs[p.id] ? '★' : '☆') + '</button>' +
      '<span class="status ' + st.cls + '">' + st.label + '</span>' +
      '</div>' +
      '<div class="card-meta">' +
      (dept ? '<div class="row"><span class="k">진료과</span><span class="v dept">' + dept + '</span></div>' : '') +
      '<div class="row"><span class="k">주소</span><span class="v">' + p.addr + (p.detail ? ' ' + p.detail : '') +
      (p.dong ? ' · ' + p.dong : '') + (dist ? ' · <span class="dist">' + dist + '</span>' : '') + '</span></div>' +
      '<div class="row"><span class="k">시간</span><span class="v todayline">' + todayText(p) + '</span></div>' +
      '</div>' +
      '<div class="actions">' +
      (p.phone ? '<a class="act primary" href="tel:' + p.phone + '">📞 전화</a>' : '<span class="act">📞 전화 없음</span>') +
      '<a class="act" href="' + naverLink(p) + '" target="_blank" rel="noopener">🗺️ 네이버</a>' +
      '<a class="act" href="' + kakaoLink(p) + '" target="_blank" rel="noopener">📍 카카오</a>' +
      (p.er ? '<a class="act" href="https://www.e-gen.or.kr/egen/search_hospital.do" target="_blank" rel="noopener">🚑 E-Gen</a>' : '') +
      '</div>' +
      '</div>' +
      '<button type="button" class="detail-toggle" data-act="detail">' +
      (open ? '진료시간·지도 접기 ▲' : '진료시간·지도 자세히 <span>▼</span>') + '</button>' +
      '<div class="detail" ' + (open ? '' : 'hidden') + '><div class="detail-inner">' + (open ? weekHTML(p) : '') + '</div></div>' +
      '</article>';
  }

  function render() {
    var arr = sortPlaces(PLACES.filter(matches));
    var list = document.getElementById('list');
    list.innerHTML = arr.map(cardHTML).join('');
    document.getElementById('empty').hidden = arr.length > 0;
    var openCount = arr.filter(function (p) { return statusOf(p).open; }).length;
    document.getElementById('countLine').textContent =
      (state.quick ? quickLabel(state.quick) + ' ' : '') +
      arr.length + '곳 · 지금 문 연 ' + openCount + '곳';
    renderHeroStats();
    renderQuickChips();
    var favBtn = document.getElementById('favOnlyBtn');
    var anyFav = Object.keys(favs).some(function (k) { return favs[k]; });
    favBtn.hidden = !anyFav;
    favBtn.textContent = state.favOnly ? '⭐ 즐겨찾기만 보는 중' : '⭐ 즐겨찾기만';
    favBtn.style.fontWeight = state.favOnly ? '800' : '';
  }

  function renderHeroStats() {
    var openNow = PLACES.filter(function (p) { return statusOf(p).open; }).length;
    document.getElementById('heroStats').innerHTML =
      '<span>지금 문 연 <b>' + openNow + '</b>곳</span>' +
      '<span>🌙 달빛병원 <b>' + quickCount('moon') + '</b>곳</span>' +
      '<span>🌃 심야약국 <b>' + quickCount('late') + '</b>곳</span>';
  }

  /* 위쪽 원터치 칩 — 병원 이름을 몰라도 한 번에 모아 봅니다. */
  function renderQuickChips() {
    var box = document.getElementById('quickChips');
    if (!box) return;
    box.innerHTML = QUICK.map(function (q) {
      var on = state.quick === q.key;
      return '<button type="button" class="quickchip ' + (on ? 'on' : '') + '" data-quick="' + q.key + '">' +
        '<span class="qc-ico">' + q.icon + '</span>' +
        '<span class="qc-txt">' + q.label + ' <b>' + quickCount(q.key) + '곳</b></span></button>';
    }).join('') +
      (state.quick ? '<button type="button" class="quickclear" data-quick="">전체 보기 ✕</button>' : '');
  }

  function setTab(tab) {
    state.tab = tab;
    [].forEach.call(document.querySelectorAll('#tabs .tab'), function (x) {
      x.classList.toggle('on', x.dataset.tab === tab);
    });
  }

  function renderNowLine() {
    var ko = ['일', '월', '화', '수', '목', '금', '토'][NOW.wd];
    var ampm = NOW.hh < 12 ? '오전' : '오후';
    var h12 = NOW.hh % 12; if (h12 === 0) h12 = 12;
    var mm = NOW.mm < 10 ? '0' + NOW.mm : NOW.mm;
    var hol = isHoliday(NOW.iso) ? ' · ' + HOLIDAYS[NOW.iso] : '';
    var where = state.pos ? '내 위치 기준' : HOME.label + ' 기준';
    document.getElementById('nowLine').innerHTML =
      '<span class="dot"></span>' + NOW.y + '년 ' + NOW.m + '월 ' + NOW.d + '일 (' + ko + ')' + hol +
      ' ' + ampm + ' ' + h12 + ':' + mm + ' · ' + where;
  }

  function renderChips() {
    var dc = document.getElementById('dongChips');
    var dongs = dongList();
    dc.innerHTML = '<button type="button" class="chip ' + (state.dong === '' ? 'on' : '') + '" data-dong="">전체 동네</button>' +
      dongs.map(function (d) {
        return '<button type="button" class="chip ' + (state.dong === d ? 'on' : '') + '" data-dong="' + d + '">' + d + '</button>';
      }).join('');
    var pc = document.getElementById('deptChips');
    pc.innerHTML = '<button type="button" class="chip ' + (state.dept === '' ? 'on' : '') + '" data-dept="">전체 진료과</button>' +
      DEPT_LIST.map(function (d) {
        return '<button type="button" class="chip ' + (state.dept === d ? 'on' : '') + '" data-dept="' + d + '">' + d + '</button>';
      }).join('');
  }

  /* ── 이벤트 ── */
  document.getElementById('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('.tab');
    if (!b) return;
    // 분류를 고르면 원터치 칩은 풉니다(겹쳐서 결과가 0곳이 되는 일 방지).
    state.quick = '';
    setTab(b.dataset.tab);
    render();
  });

  document.getElementById('q').addEventListener('input', function (e) {
    state.q = e.target.value.trim();
    if (state.q) state.quick = '';   // 직접 검색하면 원터치 칩은 풀립니다
    document.getElementById('clearBtn').hidden = !state.q;
    render();
  });
  document.getElementById('clearBtn').addEventListener('click', function () {
    var q = document.getElementById('q');
    q.value = ''; state.q = ''; state.quick = ''; this.hidden = true; render(); q.focus();
  });

  document.getElementById('quickChips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-quick]');
    if (!b) return;
    var key = b.dataset.quick || '';
    state.quick = (state.quick === key) ? '' : key;
    if (state.quick) {
      // 한 번에 모아 보기 — 검색어·동네·진료과·분류를 모두 풀어 결과가 비지 않게 합니다.
      var q = document.getElementById('q');
      q.value = ''; state.q = '';
      document.getElementById('clearBtn').hidden = true;
      state.dong = ''; state.dept = '';
      setTab('all');
      renderChips();
    }
    render();
  });

  document.getElementById('openNow').addEventListener('change', function (e) {
    state.openNow = e.target.checked; render();
  });

  document.getElementById('sortBtn').addEventListener('click', function () {
    state.sort = state.sort === 'dist' ? 'name' : 'dist';
    this.textContent = state.sort === 'dist' ? '거리순 ▾' : '이름순 ▾';
    render();
  });

  document.getElementById('dongChips').addEventListener('click', function (e) {
    var b = e.target.closest('.chip'); if (!b) return;
    state.dong = b.dataset.dong; renderChips(); render();
  });
  document.getElementById('deptChips').addEventListener('click', function (e) {
    var b = e.target.closest('.chip'); if (!b) return;
    state.dept = b.dataset.dept; renderChips(); render();
  });

  document.getElementById('favOnlyBtn').addEventListener('click', function () {
    state.favOnly = !state.favOnly; render();
  });

  document.getElementById('list').addEventListener('click', function (e) {
    var card = e.target.closest('.card'); if (!card) return;
    var id = card.dataset.id;
    var act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'fav') {
      favs[id] = !favs[id];
      if (!favs[id]) delete favs[id];
      try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (err) {}
      render();
      return;
    }
    if (act && act.dataset.act === 'detail') {
      state.expanded[id] = !state.expanded[id];
      var p = PLACES.filter(function (x) { return x.id === id; })[0];
      var det = card.querySelector('.detail');
      var btn = card.querySelector('.detail-toggle');
      if (state.expanded[id]) {
        det.innerHTML = '<div class="detail-inner">' + weekHTML(p) + '</div>';
        det.hidden = false;
        btn.innerHTML = '진료시간·지도 접기 ▲';
      } else {
        det.hidden = true;
        det.innerHTML = '';
        btn.innerHTML = '진료시간·지도 자세히 <span>▼</span>';
      }
    }
  });

  document.getElementById('locBtn').addEventListener('click', function () {
    var btn = this;
    if (!navigator.geolocation) { alert('이 브라우저에서는 위치를 쓸 수 없어요.'); return; }
    btn.textContent = '📍 찾는 중…';
    navigator.geolocation.getCurrentPosition(function (pos) {
      state.pos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      btn.textContent = '📍 내 위치 기준';
      btn.classList.add('on');
      state.sort = 'dist';
      document.getElementById('sortBtn').textContent = '거리순 ▾';
      renderNowLine(); render();
    }, function () {
      btn.textContent = '📍 내 위치';
      alert('위치를 받지 못했어요. 조례동 기준으로 보여 드립니다.');
    }, { timeout: 8000, maximumAge: 60000 });
  });

  // 스크롤 시 그림자
  var sticky = document.querySelector('.sticky');
  window.addEventListener('scroll', function () {
    sticky.classList.toggle('stuck', window.scrollY > 40);
  }, { passive: true });

  // 초기화
  document.getElementById('totalCount').textContent = PLACES.length;
  renderChips();
  renderNowLine();
  render();

  // service worker
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
  // 시계 갱신 (1분)
  setInterval(function () {
    var n = nowKst();
    if (n.mins !== NOW.mins) { NOW = n; renderNowLine(); render(); }
  }, 30000);
})();
