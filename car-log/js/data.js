/* ============================================================
   차량 운행일지 — data.js
   · 자료 모양(차량·즐겨찾기 구간·운행·주유·정비)과 계산(업무사용비율·실연비·유지비)
   · 예시 자료(차량 2대 + 한 달치 운행·주유·정비)
   · 기기 간 합치기(merge)
   ============================================================ */
(function (global) {
  'use strict';
  var CL = global.CL;

  var PURPOSE = {
    commute: { key: 'commute', label: '출퇴근용', short: '출퇴근', color: '#2563eb', work: true },
    work: { key: 'work', label: '일반업무용', short: '업무', color: '#0e7a63', work: true },
    personal: { key: 'personal', label: '개인(비업무)용', short: '개인', color: '#8b93a1', work: false }
  };
  var MAINT_KINDS = ['엔진오일', '타이어', '정기검사', '브레이크', '에어필터', '요소수', '세차', '보험', '기타'];

  function emptyState() {
    return {
      v: 1,
      vehicles: [],        /* {id,name,plate,kind,fuel,odo,driver,dept,memo,upd} */
      activeVehicle: '',
      favs: [],            /* {id,name,from,to,purpose,dist,vehicleId,upd} */
      trips: [],           /* {id,vehicleId,date,startTime,endTime,from,to,purpose,odoStart,odoEnd,dist,driver,dept,memo,gps,upd} */
      fuels: [],           /* {id,vehicleId,date,odo,liters,amount,station,memo,upd} */
      maint: [],           /* {id,vehicleId,date,kind,cost,odo,memo,nextOdo,nextDate,upd} */
      settings: { lastExport: 0 },
      tomb: {},            /* 삭제 표시 {id: 시각} */
      updatedAt: 0,
      sample: false
    };
  }

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d == null ? 0 : d); }
  function str(v) { return String(v == null ? '' : v).trim(); }

  function normalizeState(s) {
    var base = emptyState();
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.vehicles = (Array.isArray(s.vehicles) ? s.vehicles : []).filter(function (v) { return v && v.id; }).map(function (v) {
      return {
        id: String(v.id), name: str(v.name) || '내 차', plate: str(v.plate), kind: str(v.kind) || '승용',
        fuel: str(v.fuel) || '가솔린', odo: num(v.odo), driver: str(v.driver), dept: str(v.dept),
        memo: str(v.memo), upd: num(v.upd)
      };
    });
    var ids = {};
    out.vehicles.forEach(function (v) { ids[v.id] = true; });
    out.trips = (Array.isArray(s.trips) ? s.trips : []).filter(function (t) { return t && t.id && ids[t.vehicleId]; }).map(function (t) {
      var odoStart = t.odoStart === '' || t.odoStart == null ? null : num(t.odoStart, null);
      var odoEnd = t.odoEnd === '' || t.odoEnd == null ? null : num(t.odoEnd, null);
      var dist = t.dist === '' || t.dist == null ? null : num(t.dist, null);
      if ((dist == null || !isFinite(dist)) && odoStart != null && odoEnd != null) dist = CL.round(odoEnd - odoStart, 1);
      return {
        id: String(t.id), vehicleId: String(t.vehicleId), date: str(t.date), startTime: str(t.startTime), endTime: str(t.endTime),
        from: str(t.from), to: str(t.to),
        purpose: PURPOSE[t.purpose] ? t.purpose : 'work',
        odoStart: odoStart, odoEnd: odoEnd, dist: dist,
        driver: str(t.driver), dept: str(t.dept), memo: str(t.memo),
        gps: !!t.gps, upd: num(t.upd)
      };
    });
    out.favs = (Array.isArray(s.favs) ? s.favs : []).filter(function (f) { return f && f.id; }).map(function (f) {
      return {
        id: String(f.id), name: str(f.name) || (str(f.from) + ' → ' + str(f.to)),
        from: str(f.from), to: str(f.to), purpose: PURPOSE[f.purpose] ? f.purpose : 'commute',
        dist: f.dist === '' || f.dist == null ? null : num(f.dist), vehicleId: str(f.vehicleId) || '', upd: num(f.upd)
      };
    });
    out.fuels = (Array.isArray(s.fuels) ? s.fuels : []).filter(function (f) { return f && f.id && ids[f.vehicleId]; }).map(function (f) {
      return {
        id: String(f.id), vehicleId: String(f.vehicleId), date: str(f.date), odo: num(f.odo),
        liters: num(f.liters), amount: num(f.amount), station: str(f.station), memo: str(f.memo), upd: num(f.upd)
      };
    });
    out.maint = (Array.isArray(s.maint) ? s.maint : []).filter(function (m) { return m && m.id && ids[m.vehicleId]; }).map(function (m) {
      return {
        id: String(m.id), vehicleId: String(m.vehicleId), date: str(m.date), kind: str(m.kind) || '기타',
        cost: num(m.cost), odo: m.odo === '' || m.odo == null ? null : num(m.odo), memo: str(m.memo),
        nextOdo: m.nextOdo === '' || m.nextOdo == null ? null : num(m.nextOdo),
        nextDate: str(m.nextDate), upd: num(m.upd)
      };
    });
    out.favs = out.favs.map(function (f) { if (f.vehicleId && !ids[f.vehicleId]) f.vehicleId = ''; return f; });
    if (!ids[out.activeVehicle]) out.activeVehicle = out.vehicles[0] ? out.vehicles[0].id : '';
    out.settings = Object.assign({ lastExport: 0 }, s.settings || {});
    out.tomb = s.tomb && typeof s.tomb === 'object' ? s.tomb : {};
    return out;
  }

  /* ---------- 차량 ---------- */
  function vehicles() { return CL.Store.state.vehicles.filter(function (v) { return !CL.Store.state.tomb[v.id]; }); }
  function vehicle(id) {
    var s = CL.Store.state;
    for (var i = 0; i < s.vehicles.length; i++) if (s.vehicles[i].id === id) return s.vehicles[i];
    return null;
  }
  function activeVehicle() {
    var s = CL.Store.state;
    return vehicle(s.activeVehicle) || vehicles()[0] || null;
  }
  function goesBy(vehicleId) {
    var list = vehicles();
    return (vehicleId && vehicle(vehicleId)) ? vehicle(vehicleId) : (list[0] || null);
  }

  /* ---------- 운행 ---------- */
  function tripSort(a, b) {
    var k1 = (a.date || '') + ' ' + (a.startTime || '');
    var k2 = (b.date || '') + ' ' + (b.startTime || '');
    if (k1 < k2) return -1;
    if (k1 > k2) return 1;
    return 0;
  }
  function allTrips(vehicleId) {
    var s = CL.Store.state;
    return s.trips.filter(function (t) {
      if (s.tomb[t.id]) return false;
      if (vehicleId && t.vehicleId !== vehicleId) return false;
      return true;
    }).slice().sort(tripSort);
  }
  function monthTrips(vehicleId, month) {
    return allTrips(vehicleId).filter(function (t) { return CL.monthOf(t.date) === month; });
  }
  function tripDistance(t) { return num(t.dist); }
  function tripWorkDistance(t) { return PURPOSE[t.purpose] && PURPOSE[t.purpose].work ? num(t.dist) : 0; }

  /* 이전 운행의 '주행 후 계기판' — 다음 운행의 '주행 전'으로 자동 연결 */
  function lastOdoEnd(vehicleId) {
    var list = allTrips(vehicleId);
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].odoEnd != null && isFinite(list[i].odoEnd)) return list[i].odoEnd;
    }
    var v = vehicle(vehicleId);
    return v && isFinite(v.odo) ? v.odo : null;
  }
  function currentOdo(vehicleId) {
    var v = vehicle(vehicleId);
    var max = v ? num(v.odo) : 0;
    allTrips(vehicleId).forEach(function (t) { if (t.odoEnd != null && t.odoEnd > max) max = t.odoEnd; });
    CL.Store.state.fuels.forEach(function (f) {
      if (f.vehicleId === vehicleId && f.odo > max) max = f.odo;
    });
    return max;
  }
  function bumpOdo(vehicleId, odo) {
    var v = vehicle(vehicleId);
    if (!v) return;
    if (odo != null && isFinite(odo) && odo > num(v.odo)) { v.odo = CL.round(odo, 1); v.upd = Date.now(); }
  }

  /* ---------- 요약 ---------- */
  function summarize(vehicleId, month) {
    var list = month ? monthTrips(vehicleId, month) : allTrips(vehicleId);
    var out = { total: 0, commute: 0, work: 0, personal: 0, business: 0, ratio: 0, count: list.length, days: {} };
    list.forEach(function (t) {
      var d = tripDistance(t);
      out.total += d;
      if (t.purpose === 'commute') out.commute += d;
      else if (t.purpose === 'work') out.work += d;
      else out.personal += d;
      out.days[t.date] = true;
    });
    out.business = out.commute + out.work;
    out.ratio = out.total > 0 ? (out.business / out.total) * 100 : 0;
    out.total = CL.round(out.total, 1);
    out.commute = CL.round(out.commute, 1);
    out.work = CL.round(out.work, 1);
    out.personal = CL.round(out.personal, 1);
    out.business = CL.round(out.business, 1);
    out.ratio = CL.round(out.ratio, 1);
    out.dayCount = Object.keys(out.days).length;
    return out;
  }

  /* ---------- 주유·실연비 ---------- */
  /* 각 주유 건의 실연비 = (이번 주유 계기판 − 직전 주유 계기판) ÷ 이번 주유량 */
  function fuelList(vehicleId) {
    var s = CL.Store.state;
    var list = s.fuels.filter(function (f) {
      return !s.tomb[f.id] && (!vehicleId || f.vehicleId === vehicleId);
    }).slice().sort(function (a, b) {
      if (a.odo !== b.odo) return a.odo - b.odo;
      return String(a.date) < String(b.date) ? -1 : 1;
    });
    return list;
  }
  function fuelStats(vehicleId) {
    var byVehicle = {};
    var out = [];
    fuelList().forEach(function (f) {
      var prev = byVehicle[f.vehicleId] || null;
      var dist = prev && f.odo > prev.odo ? CL.round(f.odo - prev.odo, 1) : null;
      var eff = (dist && f.liters > 0) ? CL.round(dist / f.liters, 2) : null;
      if (!vehicleId || f.vehicleId === vehicleId) {
        out.push({ f: f, dist: dist, eff: eff, pricePerL: f.liters > 0 ? CL.round(f.amount / f.liters, 0) : null });
      }
      byVehicle[f.vehicleId] = f;
    });
    return out.reverse();   /* 최근 것부터 */
  }
  function avgEfficiency(vehicleId) {
    var rows = fuelStats(vehicleId).filter(function (r) { return r.eff != null; });
    if (!rows.length) return null;
    var sum = 0;
    rows.forEach(function (r) { sum += r.eff; });
    return CL.round(sum / rows.length, 2);
  }

  /* ---------- 정비·교체 알림 ---------- */
  function maintList(vehicleId) {
    var s = CL.Store.state;
    return s.maint.filter(function (m) {
      return !s.tomb[m.id] && (!vehicleId || m.vehicleId === vehicleId);
    }).slice().sort(function (a, b) { return String(b.date) < String(a.date) ? -1 : 1; });
  }
  function daysUntil(dateStr) {
    var d = CL.parseYmd(dateStr);
    if (!d) return null;
    var t = new Date();
    var a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var b = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((a - b) / 86400000);
  }
  /* 다음 교체·검사 알림 — 최근 기록의 nextOdo / nextDate 기준 */
  function maintAlerts(vehicleId) {
    var best = {};
    maintList().forEach(function (m) {
      if (!m.nextOdo && !m.nextDate) return;
      var prev = best[m.vehicleId + '|' + m.kind];
      if (!prev || String(m.date) > String(prev.date)) best[m.vehicleId + '|' + m.kind] = m;
    });
    var out = [];
    Object.keys(best).forEach(function (k) {
      var m = best[k];
      if (vehicleId && m.vehicleId !== vehicleId) return;
      var cur = currentOdo(m.vehicleId);
      var dLeft = m.nextDate ? daysUntil(m.nextDate) : null;
      var kmLeft = m.nextOdo ? CL.round(m.nextOdo - cur, 1) : null;
      var due = (kmLeft != null && kmLeft <= 500) || (dLeft != null && dLeft <= 30);
      out.push({ m: m, kmLeft: kmLeft, daysLeft: dLeft, due: due, vehicleId: m.vehicleId });
    });
    return out.sort(function (a, b) {
      if (a.due !== b.due) return a.due ? -1 : 1;
      return (a.daysLeft == null ? 9999 : a.daysLeft) - (b.daysLeft == null ? 9999 : b.daysLeft);
    });
  }

  /* ---------- 유지비 ---------- */
  function monthCost(vehicleId, month) {
    var s = CL.Store.state;
    var fuel = 0, repair = 0, liters = 0, fuelCount = 0;
    s.fuels.forEach(function (f) {
      if (s.tomb[f.id]) return;
      if (vehicleId && f.vehicleId !== vehicleId) return;
      if (month && CL.monthOf(f.date) !== month) return;
      fuel += num(f.amount); liters += num(f.liters); fuelCount++;
    });
    s.maint.forEach(function (m) {
      if (s.tomb[m.id]) return;
      if (vehicleId && m.vehicleId !== vehicleId) return;
      if (month && CL.monthOf(m.date) !== month) return;
      repair += num(m.cost);
    });
    return { fuel: fuel, repair: repair, total: fuel + repair, liters: CL.round(liters, 1), fuelCount: fuelCount };
  }

  /* ---------- 즐겨찾기 구간 ---------- */
  function favs(vehicleId) {
    var s = CL.Store.state;
    return s.favs.filter(function (f) {
      return !s.tomb[f.id] && (!vehicleId || !f.vehicleId || f.vehicleId === vehicleId);
    });
  }
  /* 최근 출발지·도착지 (입력 도움) */
  function recentPlaces(vehicleId, which) {
    var seen = {}, out = [];
    allTrips(vehicleId).slice().reverse().forEach(function (t) {
      var v = str(which === 'from' ? t.from : t.to);
      if (!v || seen[v]) return;
      seen[v] = true;
      out.push(v);
    });
    return out.slice(0, 12);
  }

  /* ---------- 삭제(표시만) ---------- */
  function remove(kind, id) {
    var s = CL.Store.state;
    var arr = s[kind];
    if (!Array.isArray(arr)) return;
    s.tomb[id] = Date.now();
    s[kind] = arr.filter(function (x) { return x.id !== id; });
    if (kind === 'vehicles') {
      if (s.activeVehicle === id) s.activeVehicle = (s.vehicles[0] || {}).id || '';
    }
    CL.Store.save();
  }

  /* ---------- 기기 간 합치기 ---------- */
  function mergeList(a, b) {
    var map = {};
    (a || []).forEach(function (x) { if (x && x.id) map[x.id] = x; });
    (b || []).forEach(function (x) {
      if (!x || !x.id) return;
      var cur = map[x.id];
      if (!cur || num(x.upd) > num(cur.upd)) map[x.id] = x;
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function mergeStates(local, remote) {
    var a = normalizeState(local), b = normalizeState(remote);
    var tomb = Object.assign({}, a.tomb, b.tomb);
    var out = emptyState();
    out.vehicles = mergeList(a.vehicles, b.vehicles);
    out.favs = mergeList(a.favs, b.favs);
    out.trips = mergeList(a.trips, b.trips);
    out.fuels = mergeList(a.fuels, b.fuels);
    out.maint = mergeList(a.maint, b.maint);
    ['vehicles', 'favs', 'trips', 'fuels', 'maint'].forEach(function (k) {
      out[k] = out[k].filter(function (x) {
        return !tomb[x.id] || num(tomb[x.id]) < num(x.upd);
      });
    });
    var ids = {};
    out.vehicles.forEach(function (v) { ids[v.id] = true; });
    out.trips = out.trips.filter(function (t) { return ids[t.vehicleId]; });
    out.fuels = out.fuels.filter(function (f) { return ids[f.vehicleId]; });
    out.maint = out.maint.filter(function (m) { return ids[m.vehicleId]; });
    out.tomb = tomb;
    out.activeVehicle = ids[a.activeVehicle] ? a.activeVehicle : (ids[b.activeVehicle] ? b.activeVehicle : (out.vehicles[0] ? out.vehicles[0].id : ''));
    out.settings = Object.assign({}, a.settings, b.settings);
    out.updatedAt = Math.max(num(a.updatedAt), num(b.updatedAt));
    out.sample = !!(a.sample && b.sample);
    return normalizeState(out);
  }

  /* ---------- 예시 자료 ---------- */
  /* 차량 2대 + 지난달 한 달 전체와 이번 달 오늘까지의 운행·주유·정비.
     날짜에 맞춰 만들기 때문에 언제 열어도 '지난달 완성본 + 이번 달 진행 중'으로 보인다. */
  function sampleMonth() {
    var now = new Date();
    if (now.getDate() <= 10) {
      var d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return d.getFullYear() + '-' + CL.pad(d.getMonth() + 1);
    }
    return CL.thisMonth();
  }

  function generateSample() {
    var s = emptyState();
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    var v1 = 'sm-v-avante', v2 = 'sm-v-porter';
    s.vehicles = [
      { id: v1, name: '아반떼 CN7', plate: '12가 3456', kind: '승용', fuel: '가솔린', odo: 48210, driver: '박한성', dept: '물류팀', memo: '출퇴근·업무 겸용', upd: 1 },
      { id: v2, name: '포터2 냉동탑', plate: '82바 1234', kind: '화물(1t)', fuel: '디젤', odo: 132480, driver: '박한성', dept: '물류팀', memo: '납품·배송 전용', upd: 1 }
    ];
    s.activeVehicle = v1;
    s.favs = [
      { id: 'sm-f1', name: '집 ↔ 회사', from: '순천 조례동', to: '순천 해룡면 (경덕농수산)', purpose: 'commute', dist: 18.6, vehicleId: v1, upd: 1 },
      { id: 'sm-f2', name: '회사 → 광양 도매시장', from: '순천 해룡면 (경덕농수산)', to: '광양 중마동 도매시장', purpose: 'work', dist: 32.4, vehicleId: v2, upd: 1 },
      { id: 'sm-f3', name: '회사 → 여수 거래처', from: '순천 해룡면 (경덕농수산)', to: '여수 소라면 거래처', purpose: 'work', dist: 27.8, vehicleId: v2, upd: 1 }
    ];
    var odo = {}; odo[v1] = 48210; odo[v2] = 132480;
    var sinceFuel = {}; sinceFuel[v1] = 0; sinceFuel[v2] = 0;
    var seq = 0;
    function addTrip(vehicleId, d, startHM, endHM, from, to, purpose, dist, memo, dept) {
      seq++;
      var o0 = CL.round(odo[vehicleId], 1);
      var o1 = CL.round(o0 + dist, 1);
      odo[vehicleId] = o1;
      sinceFuel[vehicleId] += dist;
      s.trips.push({
        id: 'smt' + seq, vehicleId: vehicleId, date: CL.ymd(d), startTime: startHM, endTime: endHM,
        from: from, to: to, purpose: purpose, odoStart: o0, odoEnd: o1, dist: CL.round(dist, 1),
        driver: '박한성', dept: dept || '물류팀', memo: memo || '', gps: seq % 3 === 0, upd: 1
      });
    }
    function addFuel(vehicleId, d, ltr, price, station) {
      var amount = Math.round(ltr * price / 10) * 10;
      sinceFuel[vehicleId] = 0;
      s.fuels.push({
        id: 'smfu' + (++seq), vehicleId: vehicleId, date: CL.ymd(d), odo: CL.round(odo[vehicleId], 1),
        liters: CL.round(ltr, 2), amount: amount, station: station, memo: '', upd: 1
      });
    }
    var commuteDist = [18.6, 18.9, 18.4, 19.2, 18.7, 18.5];
    var day = 0;
    for (var d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= now; d.setDate(d.getDate() + 1)) {
      var cur = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      var wd = cur.getDay();
      /* 승용차: 평일 출퇴근 + 가끔 외근 */
      if (wd >= 1 && wd <= 5) {
        day++;
        var dist = commuteDist[day % commuteDist.length];
        addTrip(v1, cur, '08:05', '08:42', '순천 조례동', '순천 해룡면 (경덕농수산)', 'commute', dist, '출근', '물류팀');
        if (day % 6 === 3) {
          addTrip(v1, cur, '10:20', '11:05', '순천 해룡면 (경덕농수산)', '광양 중마동 (거래처)', 'work', 31.7, '거래처 미팅', '물류팀');
          addTrip(v1, cur, '13:10', '13:55', '광양 중마동 (거래처)', '순천 해룡면 (경덕농수산)', 'work', 31.4, '복귀', '물류팀');
        }
        if (day % 9 === 5) {
          addTrip(v1, cur, '15:00', '15:40', '순천 해룡면 (경덕농수산)', '순천 제일대학교', 'work', 14.2, '서류 전달', '물류팀');
          addTrip(v1, cur, '16:10', '16:50', '순천 제일대학교', '순천 해룡면 (경덕농수산)', 'work', 14.5, '', '물류팀');
        }
        addTrip(v1, cur, '18:15', '18:52', '순천 해룡면 (경덕농수산)', '순천 조례동', 'commute', CL.round(dist + 0.3, 1), '퇴근', '물류팀');
      } else if (wd === 6 && day % 3 !== 0) {
        /* 주말 개인 사용 — 업무사용비율에서 빠지는 기록 */
        addTrip(v1, cur, '10:30', '11:20', '순천 조례동', '순천만국가정원', 'personal', 12.4, '가족 나들이', '');
        addTrip(v1, cur, '15:40', '16:30', '순천만국가정원', '순천 조례동', 'personal', 12.9, '', '');
      } else if (wd === 0 && day % 2 === 0) {
        addTrip(v1, cur, '11:00', '11:35', '순천 조례동', '순천 조례동 (장보기)', 'personal', 6.8, '장보기', '');
        addTrip(v1, cur, '13:10', '13:40', '순천 조례동 (장보기)', '순천 조례동', 'personal', 6.4, '', '');
      }
      /* 화물차: 평일 납품 */
      if (wd >= 1 && wd <= 5) {
        addTrip(v2, cur, '07:40', '08:35', '순천 해룡면 (경덕농수산)', '광양 중마동 도매시장', 'work', 32.4, '새벽 납품', '물류팀');
        addTrip(v2, cur, '09:20', '10:10', '광양 중마동 도매시장', '순천 해룡면 (경덕농수산)', 'work', 32.8, '', '물류팀');
        if (day % 3 === 1) {
          addTrip(v2, cur, '13:30', '14:25', '순천 해룡면 (경덕농수산)', '여수 소라면 거래처', 'work', 27.8, '거래처 납품', '물류팀');
          addTrip(v2, cur, '15:20', '16:15', '여수 소라면 거래처', '순천 해룡면 (경덕농수산)', 'work', 28.3, '', '물류팀');
        }
      }
      /* 주유: 승용 400km, 화물 320km 마다 */
      if (sinceFuel[v1] >= 400) addFuel(v1, cur, 33.2, 1650, 'GS칼텍스 조례점');
      if (sinceFuel[v2] >= 320) addFuel(v2, cur, 42.5, 1520, 'SK에너지 해룡점');
    }

    var mStart = new Date(start.getFullYear(), start.getMonth(), 1);
    function dayOf(base, n) { return new Date(base.getFullYear(), base.getMonth(), n); }
    s.maint = [
      { id: 'sm-m1', vehicleId: v1, date: CL.ymd(dayOf(mStart, 9)), kind: '엔진오일', cost: 89000, odo: 48210, memo: '엔진오일 + 필터', nextOdo: 53210, nextDate: '', upd: 1 },
      { id: 'sm-m2', vehicleId: v1, date: CL.ymd(dayOf(mStart, 17)), kind: '타이어', cost: 420000, odo: 48620, memo: '앞 타이어 2짝 교체', nextOdo: 88620, nextDate: '', upd: 1 },
      { id: 'sm-m3', vehicleId: v2, date: CL.ymd(dayOf(mStart, 5)), kind: '정기검사', cost: 52000, odo: 132980, memo: '화물차 정기검사', nextOdo: null, nextDate: CL.ymd(new Date(mStart.getFullYear() + 1, mStart.getMonth(), 5)), upd: 1 },
      { id: 'sm-m4', vehicleId: v2, date: CL.ymd(dayOf(mStart, 22)), kind: '요소수', cost: 21000, odo: 134100, memo: '요소수 10L', nextOdo: 138100, nextDate: '', upd: 1 }
    ];

    s.vehicles[0].odo = CL.round(odo[v1], 1);
    s.vehicles[1].odo = CL.round(odo[v2], 1);
    s.sample = true;
    s.updatedAt = Date.now();
    return normalizeState(s);
  }

  /* ---------- 숫자 적기 ---------- */
  function purposeLabel(k) { return (PURPOSE[k] || {}).label || '일반업무용'; }
  function purposeShort(k) { return (PURPOSE[k] || {}).short || '업무'; }

  global.CL.PURPOSE = PURPOSE;
  global.CL.Data = {
    PURPOSE: PURPOSE, MAINT_KINDS: MAINT_KINDS,
    emptyState: emptyState, normalizeState: normalizeState,
    vehicles: vehicles, vehicle: vehicle, activeVehicle: activeVehicle, goesBy: goesBy,
    allTrips: allTrips, monthTrips: monthTrips, tripDistance: tripDistance, tripWorkDistance: tripWorkDistance,
    lastOdoEnd: lastOdoEnd, currentOdo: currentOdo, bumpOdo: bumpOdo,
    summarize: summarize, fuelList: fuelList, fuelStats: fuelStats, avgEfficiency: avgEfficiency,
    maintList: maintList, maintAlerts: maintAlerts, daysUntil: daysUntil,
    monthCost: monthCost, favs: favs, recentPlaces: recentPlaces,
    remove: remove, mergeStates: mergeStates, generateSample: generateSample, sampleMonth: sampleMonth,
    purposeLabel: purposeLabel, purposeShort: purposeShort
  };
})(window);
