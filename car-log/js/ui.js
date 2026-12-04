/* ============================================================
   차량 운행일지 — ui.js
   화면: 운행(홈) · 일지 · 주유·정비 · 보고서 · 차량
   시트: 운행 기록 · 주유 · 정비 · 차량 · 즐겨찾기 · 설정 · 동기화 · PIN
   ============================================================ */
(function (global) {
  'use strict';
  var CL = global.CL, D = CL.Data;

  var st = { view: 'home', month: CL.thisMonth(), filter: 'all', live: null, liveTimer: null, liveWatch: null, sheet: null };
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------- 작은 도구 ---------- */
  function toast(msg, actLabel, actFn) {
    var t = document.getElementById('toast');
    t.innerHTML = CL.esc(msg) + (actLabel ? ' <button type="button" id="toastAct">' + CL.esc(actLabel) + '</button>' : '');
    t.classList.add('on');
    clearTimeout(toast._t);
    if (actLabel && actFn) {
      var b = document.getElementById('toastAct');
      if (b) b.onclick = function () { t.classList.remove('on'); actFn(); };
    }
    toast._t = setTimeout(function () { t.classList.remove('on'); }, actLabel ? 6000 : 2600);
  }
  function syncBadge(text) {
    var el = document.getElementById('syncState');
    if (el) el.textContent = text;
  }
  function dayLabel(dateStr) {
    var d = CL.parseYmd(dateStr);
    if (!d) return dateStr || '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')';
  }
  function shortDate(dateStr) {
    var d = CL.parseYmd(dateStr);
    if (!d) return dateStr || '-';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function dayOfWeek(dateStr) {
    var d = CL.parseYmd(dateStr);
    return d ? WD[d.getDay()] : '';
  }
  function numOrNull(v) {
    if (v === '' || v == null) return null;
    var n = Number(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : null;
  }

  /* ---------- 시트(모달) ---------- */
  function openSheet(o) {
    closeSheet();
    var root = document.getElementById('modalRoot');
    var wrap = document.createElement('div');
    wrap.className = 'backdrop';
    wrap.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><h3>' + CL.esc(o.title) + '</h3><button class="x-btn" type="button" data-x>✕</button></div>' +
      '<div class="sheet-body">' + o.body + '</div>' +
      (o.foot ? '<div class="sheet-foot">' + o.foot + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    st.sheet = wrap;
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.closest('[data-x]')) closeSheet();
    });
    document.body.style.overflow = 'hidden';
    if (o.onMount) o.onMount(wrap);
    return wrap;
  }
  function closeSheet() {
    var root = document.getElementById('modalRoot');
    if (root) root.innerHTML = '';
    st.sheet = null;
    document.body.style.overflow = '';
  }
  function confirmSheet(title, msg, okLabel, onOk, danger) {
    openSheet({
      title: title,
      body: '<p style="font-size:13.5px;color:var(--sub);line-height:1.7;padding:2px 0 10px">' + msg + '</p>',
      foot: '<button class="btn" data-x>취소</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" id="cfOk">' + CL.esc(okLabel) + '</button>',
      onMount: function (w) {
        w.querySelector('#cfOk').onclick = function () { closeSheet(); onOk(); };
      }
    });
  }

  /* ---------- 머리 ---------- */
  function renderTop() {
    var vs = D.vehicles();
    var act = D.activeVehicle();
    var chips = vs.map(function (v) {
      return '<button class="vchip' + (act && act.id === v.id ? ' on' : '') + '" type="button" data-veh="' + CL.esc(v.id) + '">' +
        '<b>' + CL.esc(v.name) + '</b>' + (v.plate ? '<small>' + CL.esc(v.plate) + '</small>' : '') + '</button>';
    }).join('');
    chips += '<button class="vchip add" type="button" data-act="addVehicle">＋ 차량</button>';
    var box = document.getElementById('vChips');
    box.innerHTML = chips;
    /* 머리의 차량 칩도 여기서 바로 연결한다(화면 밖이라 bindActions 범위에 없다) */
    CL.$$('[data-veh]', box).forEach(function (b) {
      b.onclick = function () {
        CL.Store.state.activeVehicle = b.dataset.veh;
        CL.Store.save();
        renderAll();
      };
    });
    var addV = box.querySelector('[data-act="addVehicle"]');
    if (addV) addV.onclick = function () { vehicleSheet(null); };

    var mb = document.getElementById('monthbar');
    mb.hidden = !(st.view === 'trips' || st.view === 'cost' || st.view === 'report');
    document.getElementById('monthLabel').textContent = CL.monthLabel(st.month);

    var sub = document.getElementById('subTitle');
    if (act) {
      sub.textContent = [act.plate, act.kind, act.fuel].filter(Boolean).join(' · ') || '업무사용비율 자동 · 국세청 양식';
    } else {
      sub.textContent = '업무사용비율 자동 · 국세청 양식';
    }
  }

  function renderView() {
    var box = document.getElementById('viewBox');
    box.className = 'view view-' + st.view;
    if (st.view === 'home') renderHome(box);
    else if (st.view === 'trips') renderTrips(box);
    else if (st.view === 'cost') renderCost(box);
    else if (st.view === 'report') renderReport(box);
    else renderVehicles(box);

    CL.$$('#tabs button[data-go]').forEach(function (b) { b.classList.toggle('on', b.dataset.go === st.view); });
    var fab = document.getElementById('fab');
    fab.hidden = !(st.view === 'home' || st.view === 'trips');
    renderTop();
  }

  function renderAll() {
    if (CL.Store.locked) return;
    renderView();
  }
  function go(view) {
    st.view = view;
    var box = document.getElementById('viewBox');
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function month(n) {
    st.month = n === undefined ? st.month : n;
    return st.month;
  }

  /* ---------- 홈 ---------- */
  function onboardHTML() {
    return '' +
      '<div class="card" style="text-align:center;padding:22px 18px">' +
      '<div style="font-size:40px">🚗</div>' +
      '<h2 style="font-size:16.5px;font-weight:800;margin-top:8px">차량 운행일지에 오신 것을 환영합니다</h2>' +
      '<p class="tiny" style="margin-top:6px;line-height:1.7">운행 한 번 누르고 시작하면 거리를 재고, 계기판은 지난 운행에 이어 채워 드려요.<br>연말에 몰아 쓰지 않도록 매일 조금씩 쌓입니다.</p>' +
      '<div class="row" style="justify-content:center;margin-top:14px">' +
      '<button class="btn primary" data-act="addVehicle">＋ 내 차 등록</button>' +
      '<button class="btn sub" data-act="sample">✨ 예시 불러오기</button>' +
      '</div>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-head"><h2>이렇게 씁니다</h2></div>' +
      '<ol class="steps" style="padding-left:0">' +
      '<li>차량을 한 번 등록합니다 (차량명·번호·연료·누적 주행거리).</li>' +
      '<li>출발할 때 <b>운행 시작</b>, 도착하면 <b>운행 종료</b> — GPS로 거리를 잽니다.</li>' +
      '<li>출퇴근·업무·개인만 골라 두면 <b>업무사용비율</b>이 자동으로 계산됩니다.</li>' +
      '<li>연말에는 <b>국세청 양식 운행기록부</b>를 A4로 인쇄하거나 CSV로 넘깁니다.</li>' +
      '</ol>' +
      '</div>';
  }

  function renderHome(box) {
    var vs = D.vehicles();
    if (!vs.length) {
      box.innerHTML = onboardHTML();
      bindActions(box);
      return;
    }
    var v = D.activeVehicle();
    var sum = D.summarize(v.id, st.month);
    var cost = D.monthCost(v.id, st.month);
    var alerts = D.maintAlerts(v.id).filter(function (a) { return a.due; });
    var recent = D.allTrips(v.id).slice(-6).reverse();
    var live = st.live;   /* 다른 차량으로 운행 중이어도 여기서 끝낼 수 있게 한다 */
    var eff = D.avgEfficiency(v.id);

    var html = '';
    html += '<div class="hero">' +
      '<div class="vh">🚗 ' + CL.esc(v.name) + (v.plate ? ' · ' + CL.esc(v.plate) : '') + '<span class="badge" style="background:rgba(255,255,255,.18);color:#fff">' + CL.monthLabel(st.month) + '</span></div>' +
      '<div class="label">업무사용비율</div>' +
      '<div class="ratio"><b id="hRatio">' + (sum.total > 0 ? sum.ratio.toFixed(1) : '0') + '</b><span>%</span></div>' +
      '<div class="bar"><i style="width:' + Math.min(100, Math.max(0, sum.ratio)) + '%"></i></div>' +
      '<div class="hero-grid">' +
      '<div><div class="k">총 주행거리</div><div class="v">' + CL.fmtNum(sum.total, 1) + ' km</div></div>' +
      '<div><div class="k">업무용 사용거리</div><div class="v">' + CL.fmtNum(sum.business, 1) + ' km</div></div>' +
      '<div><div class="k">운행일수</div><div class="v">' + sum.dayCount + '일</div></div>' +
      '</div></div>';

    /* 운행 시작/종료 */
    if (live) {
      html += '<div class="drive-card run" id="driveCard">' +
        '<div class="dtitle"><span class="pulse"></span> 운행 중 · ' + CL.esc((D.vehicle(live.vehicleId) || {}).name || '내 차') + ' · ' + CL.esc(live.startTime) + ' 시작</div>' +
        '<div class="dsub" id="liveNote">' + (live.error ? CL.esc(live.error) : 'GPS로 이동 거리를 재는 중입니다') + '</div>' +
        '<div class="live-row">' +
        '<div><div class="k">지난 시간</div><div class="v" id="liveTime">00:00</div></div>' +
        '<div><div class="k">GPS 거리</div><div class="v" id="liveDist">0.0 km</div></div>' +
        '<div><div class="k">정확도</div><div class="v" id="liveAcc">' + (live.acc ? '±' + Math.round(live.acc) + 'm' : '-') + '</div></div>' +
        '</div>' +
        '<button class="btn-big stop" type="button" id="btnEndDrive">■ 운행 종료</button>' +
        '<div class="row" style="margin-top:8px"><button class="btn ghost sm" type="button" id="btnCancelDrive" style="color:rgba(255,255,255,.75)">기록하지 않고 취소</button></div>' +
        '</div>';
    } else {
      html += '<div class="drive-card" id="driveCard">' +
        '<div class="dtitle">운행 한 번 누르고 시작</div>' +
        '<div class="dsub">GPS로 거리를 재고, 계기판은 ' + (D.lastOdoEnd(v.id) != null ? CL.fmtNum(D.lastOdoEnd(v.id), 1) + ' km' : '직접 입력') + '에서 이어집니다</div>' +
        '<button class="btn-big" type="button" id="btnStartDrive">▶ 운행 시작</button>' +
        '<div class="row" style="margin-top:8px"><button class="btn ghost sm" type="button" data-act="addTrip">직접 입력으로 기록</button></div>' +
        '</div>';
    }

    /* 즐겨찾기 1탭 */
    var favs = D.favs(v.id);
    if (favs.length) {
      html += '<div class="card"><div class="card-head"><h2>자주 가는 구간 · 1탭 기록</h2><button class="more" data-go="vehicles">관리 ›</button></div>' +
        '<div class="chips" style="flex-wrap:wrap;overflow:visible">' +
        favs.map(function (f) {
          return '<button class="chip fav" type="button" data-fav="' + CL.esc(f.id) + '">⭐ <b>' + CL.esc(f.name || (f.from + ' → ' + f.to)) + '</b>' +
            (f.dist ? '<small>' + CL.fmtNum(f.dist, 1) + 'km</small>' : '') + '</button>';
        }).join('') +
        '</div><div class="tiny" style="margin-top:8px">누르면 지금 시각으로 바로 한 건 기록돼요. 잘못 눌렀으면 아래 ‘실행취소’를 누르세요.</div></div>';
    }

    /* 알림 */
    if (alerts.length) {
      html += '<div class="card"><div class="card-head"><h2>🔧 교체·검사 알림</h2><button class="more" data-go="cost">주유·정비 ›</button></div>' +
        '<div class="row tight">' + alerts.slice(0, 3).map(function (a) {
          var txt = a.m.kind;
          if (a.kmLeft != null && a.kmLeft <= 500) txt += ' · ' + (a.kmLeft <= 0 ? '교체 시기 지남' : CL.fmtNum(a.kmLeft) + 'km 남음');
          if (a.daysLeft != null && a.daysLeft <= 30) txt += ' · ' + (a.daysLeft <= 0 ? '기한 지남' : a.daysLeft + '일 남음');
          return '<span class="badge due">' + CL.esc(txt) + '</span>';
        }).join('') + '</div></div>';
    }

    /* 이번 달 요약 */
    html += '<div class="card"><div class="card-head"><h2>이번 달 모습</h2><button class="more" data-go="report">운행기록부 ›</button></div>' +
      '<div class="kpis">' +
      '<div class="kpi"><div class="k">출퇴근</div><div class="v">' + CL.fmtNum(sum.commute, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi"><div class="k">일반업무</div><div class="v">' + CL.fmtNum(sum.work, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi"><div class="k">개인</div><div class="v">' + CL.fmtNum(sum.personal, 1) + ' <small>km</small></div></div>' +
      '</div>' +
      '<div class="sum-line" style="margin-top:10px">' +
      '<span>유지비 <b>' + CL.won(cost.total) + '</b></span>' +
      '<span>주유 <b>' + CL.won(cost.fuel) + '</b></span>' +
      '<span>정비 <b>' + CL.won(cost.repair) + '</b></span>' +
      (eff ? '<span>평균 연비 <b>' + eff.toFixed(1) + ' km/L</b></span>' : '') +
      '</div></div>';

    /* 최근 운행 */
    html += '<div class="card"><div class="card-head"><h2>최근 운행</h2><button class="more" data-go="trips">전체 보기 ›</button></div>' +
      '<div class="list">' + (recent.length ? recent.map(tripRow).join('') : '<div class="empty">아직 기록이 없어요. 위의 <b>운행 시작</b>을 눌러 보세요.</div>') + '</div></div>';

    box.innerHTML = html;
    bindActions(box);
    paintLive();
  }

  function tripRow(t) {
    var p = D.PURPOSE[t.purpose] || D.PURPOSE.work;
    var route = [t.from, t.to].filter(Boolean).join(' → ');
    var meta = [];
    if (t.odoStart != null && t.odoEnd != null) meta.push('계기판 ' + CL.fmtNum(t.odoStart, 1) + ' → ' + CL.fmtNum(t.odoEnd, 1));
    else if (t.odoEnd != null) meta.push('계기판 ' + CL.fmtNum(t.odoEnd, 1));
    if (t.driver) meta.push(t.driver);
    return '<div class="item tap" data-trip="' + CL.esc(t.id) + '">' +
      '<div class="main">' +
      '<div class="l1"><span class="badge ' + p.key + '">' + p.short + '</span><b>' + CL.fmtNum(t.dist, 1) + ' km</b>' +
      '<span class="t">' + CL.esc(t.startTime || '') + (t.endTime ? ' → ' + CL.esc(t.endTime) : '') + (t.gps ? ' · GPS' : '') + '</span></div>' +
      '<div class="l2">' + (route ? CL.esc(route) : '경로 없음') + '</div>' +
      '<div class="l3">' + CL.esc(meta.join(' · ')) + '</div>' +
      '</div></div>';
  }

  /* ---------- 일지 ---------- */
  function renderTrips(box) {
    var v = D.activeVehicle();
    if (!v) { box.innerHTML = onboardHTML(); bindActions(box); return; }
    var list = D.monthTrips(v.id, st.month);
    var filtered = list.filter(function (t) { return st.filter === 'all' || t.purpose === st.filter; });
    var sum = D.summarize(v.id, st.month);
    var fsum = filtered.reduce(function (a, t) { return a + (t.dist || 0); }, 0);

    var html = '';
    html += '<div class="card"><div class="card-head"><h2>' + CL.monthLabel(st.month) + ' 요약</h2>' +
      '<button class="more" data-act="addTrip">＋ 운행 기록</button></div>' +
      '<div class="kpis">' +
      '<div class="kpi"><div class="k">총 주행</div><div class="v">' + CL.fmtNum(sum.total, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi hi"><div class="k">업무용</div><div class="v">' + CL.fmtNum(sum.business, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi"><div class="k">업무사용비율</div><div class="v">' + (sum.total > 0 ? sum.ratio.toFixed(1) : '0') + ' <small>%</small></div></div>' +
      '</div></div>';

    html += '<div class="chips" id="tripFilter">' +
      '<button class="chip' + (st.filter === 'all' ? ' on' : '') + '" data-f="all">전체 ' + list.length + '</button>' +
      '<button class="chip' + (st.filter === 'commute' ? ' on' : '') + '" data-f="commute">출퇴근</button>' +
      '<button class="chip' + (st.filter === 'work' ? ' on' : '') + '" data-f="work">일반업무</button>' +
      '<button class="chip' + (st.filter === 'personal' ? ' on' : '') + '" data-f="personal">개인</button>' +
      '<span class="tiny" style="align-self:center;margin-left:4px">' + filtered.length + '건 · ' + CL.fmtNum(fsum, 1) + ' km</span>' +
      '</div>';

    var htmlList = '';
    var lastDate = '';
    filtered.slice().reverse().forEach(function (t) {
      if (t.date !== lastDate) {
        lastDate = t.date;
        htmlList += '<div class="date-sep">' + dayLabel(t.date) + '</div>';
      }
      htmlList += tripRow(t);
    });
    html += '<div class="card"><div class="list">' + (htmlList || '<div class="empty">이 달에는 기록이 없어요.<br>운행을 시작하거나 <b>＋ 운행 기록</b>으로 직접 넣을 수 있어요.</div>') + '</div></div>';

    box.innerHTML = html;
    bindActions(box);
    CL.$$('#tripFilter .chip').forEach(function (b) {
      b.onclick = function () { st.filter = b.dataset.f; renderView(); };
    });
  }

  /* ---------- 주유 · 정비 ---------- */
  function renderCost(box) {
    var v = D.activeVehicle();
    if (!v) { box.innerHTML = onboardHTML(); bindActions(box); return; }
    var cost = D.monthCost(v.id, st.month);
    var fuels = D.fuelStats(v.id);
    var avg = D.avgEfficiency(v.id);
    var alerts = D.maintAlerts(v.id);
    var maints = D.maintList(v.id).slice(0, 10);
    var maxCost = Math.max(cost.fuel, cost.repair, 1);

    var html = '';
    html += '<div class="hero"><div class="vh">⛽ ' + CL.monthLabel(st.month) + ' 차량 유지비</div>' +
      '<div class="ratio"><b>' + CL.fmtNum(cost.total) + '</b><span>원</span></div>' +
      '<div class="bar"><i style="width:' + (cost.total > 0 ? Math.round(cost.fuel / cost.total * 100) : 0) + '%"></i></div>' +
      '<div class="hero-grid">' +
      '<div><div class="k">주유</div><div class="v">' + CL.fmtNum(cost.fuel) + '원</div></div>' +
      '<div><div class="k">정비</div><div class="v">' + CL.fmtNum(cost.repair) + '원</div></div>' +
      '<div><div class="k">주유량</div><div class="v">' + CL.fmtNum(cost.liters, 1) + ' L</div></div>' +
      '</div></div>';

    /* 연비 */
    html += '<div class="card"><div class="card-head"><h2>실연비</h2><button class="more" data-act="addFuel">＋ 주유</button></div>' +
      '<div class="kpis" style="grid-template-columns:1fr 1fr">' +
      '<div class="kpi hi"><div class="k">평균 연비</div><div class="v">' + (avg ? avg.toFixed(2) : '-') + ' <small>km/L</small></div></div>' +
      '<div class="kpi"><div class="k">이번 달 주유</div><div class="v">' + cost.fuelCount + ' <small>회</small></div></div>' +
      '</div>' +
      '<div class="list" style="margin-top:10px">' +
      (fuels.length ? fuels.slice(0, 8).map(function (r) {
        return '<div class="item tap" data-fuel="' + CL.esc(r.f.id) + '">' +
          '<div class="main"><div class="l1"><b>' + shortDate(r.f.date) + '</b>' +
          '<span class="badge ' + (r.eff ? 'ok' : 'personal') + '">' + (r.eff ? r.eff.toFixed(1) + ' km/L' : '첫 주유') + '</span>' +
          '<span class="t">' + CL.fmtNum(r.f.liters, 2) + ' L</span></div>' +
          '<div class="l2">' + CL.esc(r.f.station || '주유소 미기록') + ' · 계기판 ' + CL.fmtNum(r.f.odo, 0) + ' km</div>' +
          '<div class="l3">' + (r.dist != null ? '주행 ' + CL.fmtNum(r.dist, 1) + ' km' : '이전 주유 기록 없음') + (r.pricePerL ? ' · ' + CL.fmtNum(r.pricePerL) + '원/L' : '') + '</div>' +
          '</div><div class="amt">' + CL.won(r.f.amount) + '</div></div>';
      }).join('') : '<div class="empty">주유를 기록하면 <b>실연비(km/L)</b>가 자동으로 계산됩니다.</div>') +
      '</div></div>';

    /* 정비 */
    html += '<div class="card"><div class="card-head"><h2>정비 · 소모품</h2><button class="more" data-act="addMaint">＋ 정비</button></div>';
    if (alerts.length) {
      html += '<div class="row tight" style="margin-bottom:8px">' + alerts.map(function (a) {
        var txt = a.m.kind;
        if (a.kmLeft != null) txt += ' ' + (a.kmLeft <= 0 ? '교체 시기' : CL.fmtNum(a.kmLeft) + 'km 뒤');
        if (a.daysLeft != null) txt += (a.kmLeft != null ? ' · ' : ' ') + (a.daysLeft <= 0 ? '기한 지남' : a.daysLeft + '일 뒤');
        return '<span class="badge ' + (a.due ? 'due' : 'personal') + '">' + (a.due ? '🔧 ' : '') + CL.esc(txt) + '</span>';
      }).join('') + '</div>';
    }
    html += '<div class="list">' + (maints.length ? maints.map(function (m) {
      return '<div class="item tap" data-maint="' + CL.esc(m.id) + '">' +
        '<div class="main"><div class="l1"><b>' + CL.esc(m.kind) + '</b><span class="t">' + shortDate(m.date) + '</span></div>' +
        '<div class="l2">' + CL.esc(m.memo || '메모 없음') + (m.odo != null ? ' · 계기판 ' + CL.fmtNum(m.odo, 0) + ' km' : '') + '</div>' +
        (m.nextOdo || m.nextDate ? '<div class="l3">다음: ' + [m.nextOdo ? CL.fmtNum(m.nextOdo, 0) + ' km' : '', m.nextDate ? m.nextDate : ''].filter(Boolean).join(' · ') + '</div>' : '') +
        '</div><div class="amt">' + CL.won(m.cost) + '</div></div>';
    }).join('') : '<div class="empty">엔진오일·타이어·정기검사 비용을 남겨 두면<br>다음 교체 시기를 알려 드려요.</div>') + '</div></div>';

    /* 월별 비교 */
    html += '<div class="card"><div class="card-head"><h2>최근 6개월 유지비</h2></div>' +
      monthBars(v.id) + '</div>';

    box.innerHTML = html;
    bindActions(box);
  }

  function monthBars(vehicleId) {
    var months = [];
    for (var i = 5; i >= 0; i--) months.push(CL.addMonths(st.month, -i));
    var rows = months.map(function (m) { return { m: m, c: D.monthCost(vehicleId, m) }; });
    var max = Math.max.apply(null, rows.map(function (r) { return r.c.total; }).concat([1]));
    return '<div style="display:flex;align-items:flex-end;gap:8px;height:110px;padding:4px 2px">' + rows.map(function (r) {
      var h = Math.round((r.c.total / max) * 84);
      return '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px">' +
        '<div style="font-size:9.5px;color:var(--sub);font-weight:700">' + (r.c.total ? Math.round(r.c.total / 10000) + '만' : '-') + '</div>' +
        '<div style="width:100%;height:' + Math.max(3, h) + 'px;border-radius:7px 7px 3px 3px;background:linear-gradient(180deg,#5b8fc4,#245a8a)"></div>' +
        '<div style="font-size:10px;color:var(--faint);font-weight:700">' + Number(r.m.split('-')[1]) + '월</div>' +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 보고서 ---------- */
  function renderReport(box) {
    var v = D.activeVehicle();
    if (!v) { box.innerHTML = onboardHTML(); bindActions(box); return; }
    var model = CL.Report.build(v.id, st.month);
    var sum = model.sum;
    var html = '<div class="rpt-bar">' +
      '<button class="btn primary" type="button" id="btnPrint">🖨 인쇄 / PDF 저장</button>' +
      '<button class="btn" type="button" id="btnCsv">⬇ CSV 다운로드</button>' +
      '<button class="btn" type="button" id="btnAddTrip">＋ 운행 추가</button>' +
      '</div>' +
      '<div class="card" style="padding:13px 15px">' +
      '<div class="card-head" style="margin-bottom:8px"><h2>' + CL.monthLabel(st.month) + ' 업무사용비율</h2>' +
      '<span class="tiny">' + CL.esc(v.name) + '</span></div>' +
      '<div class="kpis">' +
      '<div class="kpi"><div class="k">총 주행거리</div><div class="v" id="rptTotal">' + CL.fmtNum(sum.total, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi hi"><div class="k">업무용 사용거리</div><div class="v" id="rptBusiness">' + CL.fmtNum(sum.business, 1) + ' <small>km</small></div></div>' +
      '<div class="kpi"><div class="k">업무사용비율</div><div class="v" id="rptRatio">' + (sum.total > 0 ? sum.ratio.toFixed(1) : '0') + ' <small>%</small></div></div>' +
      '</div></div>' +
      '<div class="rpt-hint">👈 옆으로 밀면 오른쪽 열까지 볼 수 있어요 · 인쇄하면 A4 한 장 너비에 맞춰집니다</div>' +
      '<div class="rpt-wrap" id="reportSheet">' + CL.Report.sheetHTML(model, false) + '</div>' +
      '<div class="card" style="margin-top:12px;padding:13px 15px">' +
      '<div class="tiny" style="line-height:1.75">· 국세청 <b>업무용승용차 운행기록부</b> 표준 열로 만들었습니다.<br>' +
      '· <b>출퇴근용 + 일반업무용 = 업무용 사용거리</b>, 업무사용비율은 총 주행거리 대비입니다.<br>' +
      '· 개인(비업무) 운행은 비고에 표시되고 업무 거리에서는 빠집니다.<br>' +
      '· 인쇄 창에서 프린터 대신 <b>‘PDF로 저장’</b>을 고르면 파일로 남습니다.<br>' +
      '· CSV는 엑셀에서 열면 한글이 깨지지 않도록 만들어 두었습니다.</div></div>';

    box.innerHTML = html;
    bindActions(box);
    document.getElementById('btnPrint').onclick = function () {
      CL.Report.print(model);
      toast('인쇄 창에서 ‘PDF로 저장’을 고르면 파일로 남아요');
    };
    document.getElementById('btnCsv').onclick = function () {
      CL.Report.download(CL.Report.fileName(model), CL.Report.csvText(model));
      toast('CSV 파일을 내려받았어요');
    };
  }

  /* ---------- 차량 ---------- */
  function renderVehicles(box) {
    var vs = D.vehicles();
    var act = D.activeVehicle();
    var html = '';
    if (!vs.length) {
      html += '<div class="card" style="text-align:center;padding:20px"><div style="font-size:34px">🚙</div>' +
        '<p class="tiny" style="margin:8px 0 12px">먼저 차량을 한 대 등록해 주세요.</p>' +
        '<div class="row" style="justify-content:center"><button class="btn primary" data-act="addVehicle">＋ 차량 등록</button>' +
        '<button class="btn sub" data-act="sample">✨ 예시 불러오기</button></div></div>';
    } else {
      html += '<div class="card"><div class="card-head"><h2>내 차량 ' + vs.length + '대</h2>' +
        '<button class="more" data-act="addVehicle">＋ 차량 추가</button></div><div class="list">' +
        vs.map(function (v) {
          var sum = D.summarize(v.id, st.month);
          return '<div class="item">' +
            '<div class="main tap" data-veh-go="' + CL.esc(v.id) + '">' +
            '<div class="l1"><b>' + CL.esc(v.name) + '</b>' + (act && act.id === v.id ? '<span class="badge work">사용 중</span>' : '') + '</div>' +
            '<div class="l2">' + CL.esc([v.plate, v.kind, v.fuel].filter(Boolean).join(' · ')) + '</div>' +
            '<div class="l3">누적 ' + CL.fmtNum(D.currentOdo(v.id), 1) + ' km · 이번 달 ' + CL.fmtNum(sum.total, 1) + ' km · 업무 ' + (sum.total > 0 ? sum.ratio.toFixed(0) : '0') + '%</div>' +
            '</div>' +
            '<div class="row tight" style="flex:none"><button class="btn sm" data-veh-edit="' + CL.esc(v.id) + '">수정</button>' +
            '<button class="btn sm danger" data-veh-del="' + CL.esc(v.id) + '">삭제</button></div>' +
            '</div>';
        }).join('') + '</div></div>';
    }

    var favs = D.favs();
    html += '<div class="card"><div class="card-head"><h2>즐겨찾기 구간</h2><button class="more" data-act="addFav">＋ 구간 추가</button></div>' +
      '<div class="list">' + (favs.length ? favs.map(function (f) {
        var vv = D.vehicle(f.vehicleId);
        return '<div class="item"><div class="main">' +
          '<div class="l1"><b>' + CL.esc(f.name || (f.from + ' → ' + f.to)) + '</b>' +
          '<span class="badge ' + (D.PURPOSE[f.purpose] || D.PURPOSE.work).key + '">' + D.purposeShort(f.purpose) + '</span></div>' +
          '<div class="l2">' + CL.esc([f.from, f.to].filter(Boolean).join(' → ')) + '</div>' +
          '<div class="l3">' + (f.dist ? CL.fmtNum(f.dist, 1) + ' km' : '거리 미지정') + (vv ? ' · ' + CL.esc(vv.name) : ' · 모든 차량') + '</div>' +
          '</div><div class="row tight" style="flex:none">' +
          '<button class="btn sm" data-fav-edit="' + CL.esc(f.id) + '">수정</button>' +
          '<button class="btn sm danger" data-fav-del="' + CL.esc(f.id) + '">삭제</button></div></div>';
      }).join('') : '<div class="empty">자주 가는 구간을 저장해 두면 홈에서 <b>한 번만 눌러</b> 기록할 수 있어요.<br>예) 집 ↔ 회사 18.6km</div>') +
      '</div></div>';

    html += '<div class="card"><div class="card-head"><h2>자료</h2></div>' +
      '<div class="row">' +
      '<button class="btn" data-act="sample">✨ 예시 불러오기</button>' +
      (CL.Store.state.sample ? '<button class="btn danger" data-act="clearSample">예시 지우기</button>' : '') +
      '<button class="btn" data-act="sync">☁️ 구글 시트 동기화</button>' +
      '<button class="btn" data-act="pin">🔒 PIN 잠금</button>' +
      '</div>' +
      '<div class="tiny" style="margin-top:10px;line-height:1.7">모든 기록은 이 기기 안에서 <b>AES-256-GCM</b>으로 잠가 저장합니다. 구글 시트에는 암호문만 올라가고, 암호키는 이 기기에만 있습니다.</div>' +
      '</div>';

    box.innerHTML = html;
    bindActions(box);
  }

  /* ---------- 공통 이벤트 ---------- */
  function bindActions(scope) {
    CL.$$('[data-go]', scope).forEach(function (b) {
      b.onclick = function () { go(b.dataset.go); };
    });
    CL.$$('[data-veh]', scope).forEach(function (b) {
      b.onclick = function () {
        CL.Store.state.activeVehicle = b.dataset.veh;
        CL.Store.save();
        renderAll();
      };
    });
    CL.$$('[data-veh-go]', scope).forEach(function (b) {
      b.onclick = function () {
        CL.Store.state.activeVehicle = b.dataset.vehGo;
        CL.Store.save();
        go('home');
      };
    });
    CL.$$('[data-veh-edit]', scope).forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); vehicleSheet(D.vehicle(b.dataset.vehEdit)); };
    });
    CL.$$('[data-veh-del]', scope).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var v = D.vehicle(b.dataset.vehDel);
        confirmSheet('차량을 지울까요?', '<b>' + CL.esc(v ? v.name : '') + '</b> 차량을 지웁니다. 이 차량의 운행·주유 기록도 함께 숨겨집니다.', '지우기', function () {
          D.remove('vehicles', b.dataset.vehDel);
          renderAll();
          toast('차량을 지웠어요');
        }, true);
      };
    });
    CL.$$('[data-fav]', scope).forEach(function (b) {
      b.onclick = function () { quickFav(b.dataset.fav); };
    });
    CL.$$('[data-fav-edit]', scope).forEach(function (b) {
      b.onclick = function () { favSheet(D.favs().filter(function (f) { return f.id === b.dataset.favEdit; })[0]); };
    });
    CL.$$('[data-fav-del]', scope).forEach(function (b) {
      b.onclick = function () {
        confirmSheet('구간을 지울까요?', '즐겨찾기 구간을 지웁니다.', '지우기', function () {
          D.remove('favs', b.dataset.favDel); renderAll(); toast('구간을 지웠어요');
        }, true);
      };
    });
    CL.$$('[data-trip]', scope).forEach(function (b) {
      b.onclick = function () { tripSheet(D.allTrips().filter(function (t) { return t.id === b.dataset.trip; })[0]); };
    });
    CL.$$('[data-fuel]', scope).forEach(function (b) {
      b.onclick = function () {
        var f = CL.Store.state.fuels.filter(function (x) { return x.id === b.dataset.fuel; })[0];
        fuelSheet(f);
      };
    });
    CL.$$('[data-maint]', scope).forEach(function (b) {
      b.onclick = function () {
        var m = CL.Store.state.maint.filter(function (x) { return x.id === b.dataset.maint; })[0];
        maintSheet(m);
      };
    });
    var start = scope.querySelector('#btnStartDrive');
    if (start) start.onclick = startDrive;
    var end = scope.querySelector('#btnEndDrive');
    if (end) end.onclick = function () { stopDrive(true); };
    var cancel = scope.querySelector('#btnCancelDrive');
    if (cancel) cancel.onclick = function () {
      confirmSheet('운행을 취소할까요?', '지금 재고 있는 거리와 시간은 저장되지 않습니다.', '취소하고 끝내기', function () {
        stopDrive(false); toast('운행 기록을 버렸어요');
      }, true);
    };
    CL.$$('[data-act]', scope).forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.act;
        if (a === 'addTrip') tripSheet(null);
        else if (a === 'addVehicle') vehicleSheet(null);
        else if (a === 'addFav') favSheet(null);
        else if (a === 'addFuel') fuelSheet(null);
        else if (a === 'addMaint') maintSheet(null);
        else if (a === 'sample') loadSample();
        else if (a === 'clearSample') clearSample();
        else if (a === 'sync') syncSheet();
        else if (a === 'pin') pinSheet();
      };
    });
  }

  /* ---------- 즐겨찾기 1탭 ---------- */
  function quickFav(favId) {
    var f = D.favs().filter(function (x) { return x.id === favId; })[0];
    if (!f) return;
    var v = D.goesBy(f.vehicleId || (D.activeVehicle() || {}).id);
    if (!v) { toast('먼저 차량을 등록해 주세요'); return; }
    var now = CL.nowHM();
    var dist = f.dist != null ? f.dist : null;
    var odoStart = D.lastOdoEnd(v.id);
    var t = {
      id: CL.uid('t'), vehicleId: v.id, date: CL.todayStr(), startTime: now, endTime: CL.addMinutesHM(now, dist ? Math.max(5, Math.round(dist * 1.9)) : 20),
      from: f.from, to: f.to, purpose: f.purpose || 'commute',
      odoStart: odoStart, odoEnd: (odoStart != null && dist != null) ? CL.round(odoStart + dist, 1) : null,
      dist: dist, driver: v.driver, dept: v.dept, memo: '즐겨찾기', gps: false, upd: Date.now()
    };
    CL.Store.state.trips.push(t);
    if (t.odoEnd != null) D.bumpOdo(v.id, t.odoEnd);
    CL.Store.saveNow().then(function () { renderAll(); });
    toast('1건 기록했어요 · ' + (f.name || (f.from + ' → ' + f.to)), '실행취소', function () {
      D.remove('trips', t.id);
      renderAll();
      toast('방금 기록을 지웠어요');
    });
  }

  /* ---------- 운행 시트 ---------- */
  function purposeSeg(cur, id) {
    return '<div class="seg" id="' + id + '">' +
      ['commute', 'work', 'personal'].map(function (k) {
        return '<button type="button" data-p="' + k + '" title="' + D.PURPOSE[k].label + '" class="' + (cur === k ? 'on' : '') + '">' + D.PURPOSE[k].short + '</button>';
      }).join('') + '</div>';
  }

  function tripSheet(trip, prefill) {
    var v = D.activeVehicle();
    var vs = D.vehicles();
    if (!v) { toast('먼저 차량을 등록해 주세요'); return; }
    var isNew = !trip;
    var t = trip ? Object.assign({}, trip) : Object.assign({
      id: '', vehicleId: v.id, date: CL.todayStr(), startTime: CL.nowHM(), endTime: '', from: '', to: '',
      purpose: 'commute', odoStart: D.lastOdoEnd(v.id), odoEnd: null, dist: null,
      driver: v.driver, dept: v.dept, memo: '', gps: false
    }, prefill || {});

    var fromList = D.recentPlaces(null, 'from').map(function (p) { return '<option value="' + CL.esc(p) + '">'; }).join('');
    var toList = D.recentPlaces(null, 'to').map(function (p) { return '<option value="' + CL.esc(p) + '">'; }).join('');

    var body = '' +
      '<div class="field"><label>차량</label><select id="trVeh">' + vs.map(function (x) {
        return '<option value="' + CL.esc(x.id) + '"' + (x.id === t.vehicleId ? ' selected' : '') + '>' + CL.esc(x.name) + (x.plate ? ' · ' + CL.esc(x.plate) : '') + '</option>';
      }).join('') + '</select></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>사용일자</label><input type="date" id="trDate" value="' + CL.esc(t.date) + '"></div>' +
      '<div class="field"><label>구분</label>' + purposeSeg(t.purpose, 'trPurpose') + '</div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>출발 시각</label><input type="time" id="trStart" value="' + CL.esc(t.startTime || '') + '"></div>' +
      '<div class="field"><label>도착 시각</label><input type="time" id="trEnd" value="' + CL.esc(t.endTime || '') + '"></div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>출발지</label><input id="trFrom" list="fromList" value="' + CL.esc(t.from) + '" placeholder="예) 순천 조례동"><datalist id="fromList">' + fromList + '</datalist></div>' +
      '<div class="field"><label>도착지</label><input id="trTo" list="toList" value="' + CL.esc(t.to) + '" placeholder="예) 순천 해룡면"><datalist id="toList">' + toList + '</datalist></div>' +
      '</div>' +
      '<div class="grid3">' +
      '<div class="field"><label>주행 전 계기판</label><input type="number" step="0.1" inputmode="decimal" id="trOdoStart" value="' + (t.odoStart == null ? '' : t.odoStart) + '" placeholder="km"></div>' +
      '<div class="field"><label>주행 후 계기판</label><input type="number" step="0.1" inputmode="decimal" id="trOdoEnd" value="' + (t.odoEnd == null ? '' : t.odoEnd) + '" placeholder="km"></div>' +
      '<div class="field"><label>주행거리</label><input type="number" step="0.1" inputmode="decimal" id="trDist" value="' + (t.dist == null ? '' : t.dist) + '" placeholder="km"></div>' +
      '</div>' +
      '<div class="field"><div class="calc-note" id="trNote"></div></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>운전자</label><input id="trDriver" value="' + CL.esc(t.driver || '') + '" placeholder="성명"></div>' +
      '<div class="field"><label>부서</label><input id="trDept" value="' + CL.esc(t.dept || '') + '" placeholder="예) 물류팀"></div>' +
      '</div>' +
      '<div class="field"><label>메모 (비고)</label><input id="trMemo" value="' + CL.esc(t.memo || '') + '" placeholder="예) 거래처 미팅"></div>' +
      (t.gps ? '<div class="tiny" style="margin-bottom:6px">📍 GPS로 잰 거리입니다. 필요하면 고쳐 주세요.</div>' : '');

    var foot = (trip ? '<button class="btn danger" id="trDel" style="flex:none">삭제</button>' : '') +
      '<button class="btn" data-x>취소</button><button class="btn primary" id="trSave">저장</button>';

    openSheet({
      title: isNew ? '운행 기록' : '운행 기록 수정',
      body: body, foot: foot,
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        var purpose = t.purpose;
        var note = el('trNote');

        function calcFromOdo() {
          var a = numOrNull(el('trOdoStart').value), b = numOrNull(el('trOdoEnd').value);
          if (a != null && b != null && b >= a) el('trDist').value = CL.round(b - a, 1);
          showNote();
        }
        function calcOdoEnd() {
          var a = numOrNull(el('trOdoStart').value), d = numOrNull(el('trDist').value);
          if (a != null && d != null) el('trOdoEnd').value = CL.round(a + d, 1);
          showNote();
        }
        function showNote() {
          var d = numOrNull(el('trDist').value);
          var p = D.PURPOSE[purpose];
          var txt = p.key === 'personal'
            ? '개인(비업무) 운행 — 업무사용비율에서 빠집니다.'
            : '업무용 사용거리에 포함됩니다 (' + p.label + ').';
          if (d != null) txt += ' 이번 달 업무사용비율에 바로 반영됩니다.';
          note.textContent = txt;
          note.className = 'calc-note' + (p.key === 'personal' ? ' warn' : '');
        }
        el('trOdoStart').addEventListener('input', calcFromOdo);
        el('trOdoEnd').addEventListener('input', calcFromOdo);
        el('trDist').addEventListener('input', function () {
          var d = numOrNull(el('trDist').value), a = numOrNull(el('trOdoStart').value);
          if (d != null && a != null) el('trOdoEnd').value = CL.round(a + d, 1);
          showNote();
        });
        el('trVeh').addEventListener('change', function () {
          var nv = D.vehicle(el('trVeh').value);
          if (nv && isNew) {
            el('trOdoStart').value = D.lastOdoEnd(nv.id) == null ? '' : D.lastOdoEnd(nv.id);
            if (!el('trDriver').value) el('trDriver').value = nv.driver || '';
            if (!el('trDept').value) el('trDept').value = nv.dept || '';
          }
        });
        CL.$$('#trPurpose button', w).forEach(function (b) {
          b.onclick = function () {
            purpose = b.dataset.p;
            CL.$$('#trPurpose button', w).forEach(function (x) { x.classList.toggle('on', x === b); });
            showNote();
          };
        });
        showNote();
        /* 거리는 있는데 후 계기판이 비어 있으면 앞 계기판 + 거리로 채운다 (GPS 운행 등) */
        if (!el('trOdoEnd').value) {
          var d0 = numOrNull(el('trDist').value), a0 = numOrNull(el('trOdoStart').value);
          if (d0 != null && a0 != null) el('trOdoEnd').value = CL.round(a0 + d0, 1);
        }

        el('trSave').onclick = async function () {
          var vid = el('trVeh').value;
          var date = el('trDate').value;
          if (!date) { toast('사용일자를 넣어 주세요'); return; }
          var odoStart = numOrNull(el('trOdoStart').value);
          var odoEnd = numOrNull(el('trOdoEnd').value);
          var dist = numOrNull(el('trDist').value);
          if (odoStart != null && odoEnd != null && odoEnd < odoStart) { toast('주행 후 계기판이 더 작아요'); return; }
          if (dist == null && odoStart != null && odoEnd != null) dist = CL.round(odoEnd - odoStart, 1);
          if (dist == null) { toast('주행거리를 넣어 주세요'); return; }
          if (dist < 0) { toast('주행거리를 확인해 주세요'); return; }
          if (dist === 0) { toast('0km 운행은 기록하지 않아요'); return; }

          var rec = {
            id: t.id || CL.uid('t'), vehicleId: vid, date: date,
            startTime: el('trStart').value, endTime: el('trEnd').value,
            from: el('trFrom').value.trim(), to: el('trTo').value.trim(), purpose: purpose,
            odoStart: odoStart, odoEnd: odoEnd != null ? odoEnd : (odoStart != null ? CL.round(odoStart + dist, 1) : null),
            dist: CL.round(dist, 1), driver: el('trDriver').value.trim(), dept: el('trDept').value.trim(),
            memo: el('trMemo').value.trim(), gps: !!t.gps, upd: Date.now()
          };
          var arr = CL.Store.state.trips;
          var i = arr.findIndex(function (x) { return x.id === rec.id; });
          if (i >= 0) arr[i] = rec; else arr.push(rec);
          if (rec.odoEnd != null) D.bumpOdo(vid, rec.odoEnd);
          if (CL.Store.state.tomb[rec.id]) delete CL.Store.state.tomb[rec.id];
          closeSheet();
          await CL.Store.saveNow();
          if (CL.monthOf(rec.date) !== st.month) st.month = CL.monthOf(rec.date);
          renderAll();
          toast('운행 1건을 저장했어요 · ' + CL.fmtNum(rec.dist, 1) + ' km');
        };
        var del = el('trDel');
        if (del) del.onclick = function () {
          closeSheet();
          confirmSheet('이 운행을 지울까요?', CL.esc(t.date) + ' ' + CL.esc([t.from, t.to].filter(Boolean).join(' → ') || '운행') + ' 기록을 지웁니다.', '지우기', async function () {
            D.remove('trips', t.id);
            await CL.Store.saveNow();
            renderAll();
            toast('운행 기록을 지웠어요');
          }, true);
        };
      }
    });
  }

  /* ---------- 주유 시트 ---------- */
  function fuelSheet(fuel) {
    var v = D.activeVehicle();
    if (!v) { toast('먼저 차량을 등록해 주세요'); return; }
    var f = fuel ? Object.assign({}, fuel) : {
      id: '', vehicleId: v.id, date: CL.todayStr(), odo: D.currentOdo(v.id), liters: '', amount: '', station: '', memo: ''
    };
    var body = '' +
      '<div class="grid2">' +
      '<div class="field"><label>날짜</label><input type="date" id="fuDate" value="' + CL.esc(f.date) + '"></div>' +
      '<div class="field"><label>계기판 (km)</label><input type="number" step="0.1" inputmode="decimal" id="fuOdo" value="' + (f.odo === '' ? '' : f.odo) + '"></div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>주유량 (L)</label><input type="number" step="0.01" inputmode="decimal" id="fuLiters" value="' + CL.esc(f.liters) + '" placeholder="예) 33.2"></div>' +
      '<div class="field"><label>금액 (원)</label><input type="number" step="10" inputmode="numeric" id="fuAmount" value="' + CL.esc(f.amount) + '" placeholder="예) 55000"></div>' +
      '</div>' +
      '<div class="field"><label>주유소</label><input id="fuStation" value="' + CL.esc(f.station || '') + '" placeholder="예) GS칼텍스 조례점"></div>' +
      '<div class="field"><label>메모</label><input id="fuMemo" value="' + CL.esc(f.memo || '') + '" placeholder="선택"></div>' +
      '<div class="field"><div class="calc-note" id="fuNote">주유량과 계기판을 넣으면 실연비가 계산됩니다.</div></div>';

    openSheet({
      title: fuel ? '주유 기록 수정' : '주유 기록',
      body: body,
      foot: (fuel ? '<button class="btn danger" id="fuDel" style="flex:none">삭제</button>' : '') +
        '<button class="btn" data-x>취소</button><button class="btn primary" id="fuSave">저장</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        function preview() {
          var vid = f.vehicleId;
          var odo = numOrNull(el('fuOdo').value);
          var lt = numOrNull(el('fuLiters').value);
          var amt = numOrNull(el('fuAmount').value);
          var note = el('fuNote');
          if (odo == null || lt == null || lt <= 0) {
            note.textContent = '주유량과 계기판을 넣으면 실연비가 계산됩니다.';
            note.className = 'calc-note';
            return;
          }
          var prev = null;
          D.fuelList(vid).forEach(function (x) { if (x.id !== f.id && x.odo < odo && (!prev || x.odo > prev.odo)) prev = x; });
          if (!prev) {
            note.textContent = '첫 주유 기록입니다. 다음 주유부터 실연비가 나와요.';
            note.className = 'calc-note';
            return;
          }
          var dist = odo - prev.odo;
          var eff = dist / lt;
          note.textContent = '직전 주유 이후 ' + CL.fmtNum(dist, 1) + ' km ÷ ' + CL.fmtNum(lt, 2) + ' L = 실연비 ' + eff.toFixed(2) + ' km/L' +
            (amt ? ' · ' + CL.fmtNum(Math.round(amt / lt)) + '원/L' : '');
          note.className = 'calc-note';
        }
        ['fuOdo', 'fuLiters', 'fuAmount'].forEach(function (id) { el(id).addEventListener('input', preview); });
        preview();

        el('fuSave').onclick = async function () {
          var odo = numOrNull(el('fuOdo').value);
          var lt = numOrNull(el('fuLiters').value);
          var amt = numOrNull(el('fuAmount').value);
          if (odo == null) { toast('계기판(km)을 넣어 주세요'); return; }
          if (!lt || lt <= 0) { toast('주유량을 넣어 주세요'); return; }
          var rec = {
            id: f.id || CL.uid('fu'), vehicleId: f.vehicleId, date: el('fuDate').value || CL.todayStr(),
            odo: CL.round(odo, 1), liters: CL.round(lt, 2), amount: amt || 0,
            station: el('fuStation').value.trim(), memo: el('fuMemo').value.trim(), upd: Date.now()
          };
          var arr = CL.Store.state.fuels;
          var i = arr.findIndex(function (x) { return x.id === rec.id; });
          if (i >= 0) arr[i] = rec; else arr.push(rec);
          D.bumpOdo(f.vehicleId, rec.odo);
          if (CL.Store.state.tomb[rec.id]) delete CL.Store.state.tomb[rec.id];
          closeSheet();
          await CL.Store.saveNow();
          renderAll();
          toast('주유를 저장했어요');
        };
        var del = el('fuDel');
        if (del) del.onclick = function () {
          closeSheet();
          confirmSheet('주유 기록을 지울까요?', '이 주유 기록을 지웁니다.', '지우기', async function () {
            D.remove('fuels', f.id);
            await CL.Store.saveNow();
            renderAll();
            toast('주유 기록을 지웠어요');
          }, true);
        };
      }
    });
  }

  /* ---------- 정비 시트 ---------- */
  function maintSheet(m) {
    var v = D.activeVehicle();
    if (!v) { toast('먼저 차량을 등록해 주세요'); return; }
    var r = m ? Object.assign({}, m) : { id: '', vehicleId: v.id, date: CL.todayStr(), kind: '', cost: '', odo: D.currentOdo(v.id), memo: '', nextOdo: '', nextDate: '' };
    var body = '' +
      '<div class="grid2">' +
      '<div class="field"><label>날짜</label><input type="date" id="mtDate" value="' + CL.esc(r.date) + '"></div>' +
      '<div class="field"><label>종류</label><input id="mtKind" list="mtKinds" value="' + CL.esc(r.kind) + '" placeholder="예) 엔진오일">' +
      '<datalist id="mtKinds">' + D.MAINT_KINDS.map(function (k) { return '<option value="' + CL.esc(k) + '">'; }).join('') + '</datalist></div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>비용 (원)</label><input type="number" step="10" inputmode="numeric" id="mtCost" value="' + CL.esc(r.cost) + '" placeholder="예) 89000"></div>' +
      '<div class="field"><label>계기판 (km)</label><input type="number" step="0.1" inputmode="decimal" id="mtOdo" value="' + (r.odo == null ? '' : r.odo) + '"></div>' +
      '</div>' +
      '<div class="field"><label>메모</label><input id="mtMemo" value="' + CL.esc(r.memo || '') + '" placeholder="예) 엔진오일 + 필터"></div>' +
      '<div class="sect"><h4>다음 교체 알림 (선택)</h4>' +
      '<div class="grid2">' +
      '<div class="field"><label>다음 교체 계기판 (km)</label><input type="number" step="1" inputmode="numeric" id="mtNextOdo" value="' + (r.nextOdo == null ? '' : r.nextOdo) + '" placeholder="예) 53210"></div>' +
      '<div class="field"><label>다음 교체 예정일</label><input type="date" id="mtNextDate" value="' + CL.esc(r.nextDate || '') + '"></div>' +
      '</div><div class="tiny">계기판이나 날짜를 넣어 두면 500km·30일 전부터 알려 드려요.</div></div>';

    openSheet({
      title: m ? '정비 기록 수정' : '정비 기록',
      body: body,
      foot: (m ? '<button class="btn danger" id="mtDel" style="flex:none">삭제</button>' : '') +
        '<button class="btn" data-x>취소</button><button class="btn primary" id="mtSave">저장</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        el('mtSave').onclick = async function () {
          var kind = el('mtKind').value.trim();
          if (!kind) { toast('정비 종류를 넣어 주세요'); return; }
          var rec = {
            id: r.id || CL.uid('m'), vehicleId: r.vehicleId, date: el('mtDate').value || CL.todayStr(),
            kind: kind, cost: numOrNull(el('mtCost').value) || 0, odo: numOrNull(el('mtOdo').value),
            memo: el('mtMemo').value.trim(), nextOdo: numOrNull(el('mtNextOdo').value) || null,
            nextDate: el('mtNextDate').value || '', upd: Date.now()
          };
          var arr = CL.Store.state.maint;
          var i = arr.findIndex(function (x) { return x.id === rec.id; });
          if (i >= 0) arr[i] = rec; else arr.push(rec);
          if (rec.odo != null) D.bumpOdo(r.vehicleId, rec.odo);
          if (CL.Store.state.tomb[rec.id]) delete CL.Store.state.tomb[rec.id];
          closeSheet();
          await CL.Store.saveNow();
          renderAll();
          toast('정비 기록을 저장했어요');
        };
        var del = el('mtDel');
        if (del) del.onclick = function () {
          closeSheet();
          confirmSheet('정비 기록을 지울까요?', '이 정비 기록을 지웁니다.', '지우기', async function () {
            D.remove('maint', r.id);
            await CL.Store.saveNow();
            renderAll();
            toast('정비 기록을 지웠어요');
          }, true);
        };
      }
    });
  }

  /* ---------- 차량 시트 ---------- */
  function vehicleSheet(v) {
    var r = v ? Object.assign({}, v) : { id: '', name: '', plate: '', kind: '승용', fuel: '가솔린', odo: '', driver: '', dept: '', memo: '' };
    var body = '' +
      '<div class="field"><label>차량명</label><input id="vhName" value="' + CL.esc(r.name) + '" placeholder="예) 아반떼 CN7"></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>차량번호</label><input id="vhPlate" value="' + CL.esc(r.plate) + '" placeholder="예) 12가 3456"></div>' +
      '<div class="field"><label>차종</label><input id="vhKind" list="vhKinds" value="' + CL.esc(r.kind) + '" placeholder="승용">' +
      '<datalist id="vhKinds"><option value="승용"><option value="화물(1t)"><option value="승합"><option value="이륜"><option value="기타"></datalist></div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>연료</label><select id="vhFuel">' +
      ['가솔린', '디젤', 'LPG', '전기', '하이브리드'].map(function (x) { return '<option' + (r.fuel === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>누적 주행거리 (km)</label><input type="number" step="0.1" inputmode="decimal" id="vhOdo" value="' + (r.odo === '' ? '' : r.odo) + '" placeholder="계기판"></div>' +
      '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>기본 운전자</label><input id="vhDriver" value="' + CL.esc(r.driver) + '" placeholder="성명"></div>' +
      '<div class="field"><label>부서</label><input id="vhDept" value="' + CL.esc(r.dept) + '" placeholder="예) 물류팀"></div>' +
      '</div>' +
      '<div class="field"><label>메모</label><input id="vhMemo" value="' + CL.esc(r.memo) + '" placeholder="예) 출퇴근·업무 겸용"></div>' +
      '<div class="tiny">누적 주행거리는 마지막 운행·주유의 계기판으로도 자동 갱신됩니다.</div>';

    openSheet({
      title: v ? '차량 수정' : '차량 등록',
      body: body,
      foot: '<button class="btn" data-x>취소</button><button class="btn primary" id="vhSave">저장</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        el('vhSave').onclick = async function () {
          var name = el('vhName').value.trim();
          if (!name) { toast('차량명을 넣어 주세요'); return; }
          var rec = {
            id: r.id || CL.uid('v'), name: name, plate: el('vhPlate').value.trim(), kind: el('vhKind').value.trim() || '승용',
            fuel: el('vhFuel').value, odo: numOrNull(el('vhOdo').value) || 0,
            driver: el('vhDriver').value.trim(), dept: el('vhDept').value.trim(), memo: el('vhMemo').value.trim(), upd: Date.now()
          };
          var arr = CL.Store.state.vehicles;
          var i = arr.findIndex(function (x) { return x.id === rec.id; });
          if (i >= 0) arr[i] = rec; else arr.push(rec);
          if (!CL.Store.state.activeVehicle) CL.Store.state.activeVehicle = rec.id;
          if (CL.Store.state.tomb[rec.id]) delete CL.Store.state.tomb[rec.id];
          closeSheet();
          await CL.Store.saveNow();
          renderAll();
          toast('차량을 저장했어요');
        };
      }
    });
  }

  /* ---------- 즐겨찾기 시트 ---------- */
  function favSheet(f) {
    var vs = D.vehicles();
    var r = f ? Object.assign({}, f) : { id: '', name: '', from: '', to: '', purpose: 'commute', dist: '', vehicleId: (D.activeVehicle() || {}).id || '' };
    var body = '' +
      '<div class="field"><label>이름</label><input id="fvName" value="' + CL.esc(r.name) + '" placeholder="예) 집 ↔ 회사"></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>출발지</label><input id="fvFrom" value="' + CL.esc(r.from) + '" placeholder="예) 순천 조례동"></div>' +
      '<div class="field"><label>도착지</label><input id="fvTo" value="' + CL.esc(r.to) + '" placeholder="예) 순천 해룡면"></div>' +
      '</div>' +
      '<div class="field"><label>구분</label>' + purposeSeg(r.purpose, 'fvPurpose') + '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>거리 (km)</label><input type="number" step="0.1" inputmode="decimal" id="fvDist" value="' + (r.dist == null ? '' : r.dist) + '" placeholder="예) 18.6"></div>' +
      '<div class="field"><label>차량</label><select id="fvVeh"><option value="">모든 차량</option>' + vs.map(function (x) {
        return '<option value="' + CL.esc(x.id) + '"' + (x.id === r.vehicleId ? ' selected' : '') + '>' + CL.esc(x.name) + '</option>';
      }).join('') + '</select></div>' +
      '</div>' +
      '<div class="tiny">거리를 비워 두면 기록할 때 직접 넣게 됩니다.</div>';

    openSheet({
      title: f ? '구간 수정' : '즐겨찾기 구간 추가',
      body: body,
      foot: '<button class="btn" data-x>취소</button><button class="btn primary" id="fvSave">저장</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        var purpose = r.purpose;
        CL.$$('#fvPurpose button', w).forEach(function (b) {
          b.onclick = function () {
            purpose = b.dataset.p;
            CL.$$('#fvPurpose button', w).forEach(function (x) { x.classList.toggle('on', x === b); });
          };
        });
        el('fvSave').onclick = async function () {
          var from = el('fvFrom').value.trim(), to = el('fvTo').value.trim();
          var name = el('fvName').value.trim() || (from && to ? from + ' → ' + to : '');
          if (!name) { toast('이름이나 출발·도착지를 넣어 주세요'); return; }
          var rec = {
            id: r.id || CL.uid('f'), name: name, from: from, to: to, purpose: purpose,
            dist: numOrNull(el('fvDist').value), vehicleId: el('fvVeh').value, upd: Date.now()
          };
          var arr = CL.Store.state.favs;
          var i = arr.findIndex(function (x) { return x.id === rec.id; });
          if (i >= 0) arr[i] = rec; else arr.push(rec);
          if (CL.Store.state.tomb[rec.id]) delete CL.Store.state.tomb[rec.id];
          closeSheet();
          await CL.Store.saveNow();
          renderAll();
          toast('구간을 저장했어요');
        };
      }
    });
  }

  /* ---------- GPS 운행 ---------- */
  function startDrive() {
    var v = D.activeVehicle();
    if (!v) { toast('먼저 차량을 등록해 주세요'); return; }
    if (st.live) { toast('이미 운행 중이에요'); return; }
    st.live = {
      id: CL.uid('live'), vehicleId: v.id, startTime: CL.nowHM(), startedAt: Date.now(),
      dist: 0, points: [], acc: null, error: ''
    };
    CL.writeJSON(CL.LS.live, st.live);
    watchPosition();
    tickLive();
    renderAll();
    toast('운행을 시작했어요 · 도착하면 ‘운행 종료’');
  }

  function watchPosition() {
    if (!st.live) return;
    if (!navigator.geolocation) {
      st.live.error = '이 기기에서는 GPS를 쓸 수 없어요. 거리는 직접 넣어 주세요.';
      paintLive();
      return;
    }
    try {
      st.liveWatch = navigator.geolocation.watchPosition(function (pos) {
        if (!st.live) return;
        var c = pos.coords || {};
        if (!c.latitude || !c.longitude) return;
        st.live.acc = c.accuracy || null;
        var pts = st.live.points;
        var last = pts[pts.length - 1];
        var p = { lat: c.latitude, lon: c.longitude, t: Date.now() };
        if (!last) {
          pts.push(p);
        } else {
          var d = CL.haversine(last.lat, last.lon, p.lat, p.lon);
          /* 흔들림(8m 이하)과 튐(3km 이상)은 거리로 치지 않는다 */
          if (d >= 8 && d <= 3000 && (!c.accuracy || c.accuracy <= 100)) {
            st.live.dist += d;
            pts.push(p);
            if (pts.length > 4000) pts.splice(0, 1000);
            CL.writeJSON(CL.LS.live, st.live);
          }
        }
        paintLive();
      }, function (err) {
        if (!st.live) return;
        st.live.error = err && err.code === 1
          ? 'GPS 권한이 꺼져 있어요. 거리는 직접 넣을 수 있어요.'
          : 'GPS 위치를 받지 못했어요. 거리는 직접 넣을 수 있어요.';
        paintLive();
      }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 });
    } catch (e) {
      st.live.error = 'GPS를 시작하지 못했어요. 거리는 직접 넣어 주세요.';
    }
  }

  function tickLive() {
    clearInterval(st.liveTimer);
    st.liveTimer = setInterval(paintLive, 1000);
  }

  function paintLive() {
    if (!st.live) return;
    var t = document.getElementById('liveTime');
    var d = document.getElementById('liveDist');
    var a = document.getElementById('liveAcc');
    var n = document.getElementById('liveNote');
    if (t) {
      var sec = Math.max(0, Math.floor((Date.now() - st.live.startedAt) / 1000));
      t.textContent = CL.pad(Math.floor(sec / 60)) + ':' + CL.pad(sec % 60);
    }
    if (d) d.textContent = (st.live.dist / 1000).toFixed(2) + ' km';
    if (a) a.textContent = st.live.acc ? '±' + Math.round(st.live.acc) + 'm' : '-';
    if (n && st.live.error) n.textContent = st.live.error;
  }

  function stopPosition() {
    if (st.liveWatch != null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(st.liveWatch); } catch (e) {}
    }
    st.liveWatch = null;
    clearInterval(st.liveTimer);
    st.liveTimer = null;
  }

  function stopDrive(toSheet) {
    if (!st.live) return;
    stopPosition();
    var live = st.live;
    st.live = null;
    CL.removeKey(CL.LS.live);
    renderAll();
    if (!toSheet) return;
    var dist = live.dist >= 200 ? CL.round(live.dist / 1000, 1) : null;
    var hour = Number((live.startTime || '09:00').split(':')[0]);
    var purpose = (hour < 10 || hour >= 17) ? 'commute' : 'work';
    tripSheet(null, {
      vehicleId: live.vehicleId, date: CL.todayStr(), startTime: live.startTime, endTime: CL.nowHM(),
      purpose: purpose, dist: dist, gps: true,
      odoStart: D.lastOdoEnd(live.vehicleId),
      memo: dist == null ? 'GPS 거리 없음 — 직접 입력' : ''
    });
  }

  function resumeLive() {
    var live = CL.readJSON(CL.LS.live, null);
    if (!live || !live.startedAt) return;
    st.live = live;
    st.live.points = live.points || [];
    st.live.dist = Number(live.dist) || 0;
    watchPosition();
    tickLive();
  }

  /* ---------- 예시 자료 ---------- */
  async function loadSample() {
    var has = CL.Store.state.vehicles.length || CL.Store.state.trips.length;
    var msg = '예시 차량 2대 · 지난달 한 달 + 이번 달 오늘까지를 불러왔어요';
    var run = async function () {
      CL.Store.state = D.generateSample();
      await CL.Store.saveNow();
      st.month = CL.thisMonth();
      renderAll();
      go('home');
      toast(msg);
    };
    if (has) {
      confirmSheet('예시로 채울까요?', '지금 있는 기록에 <b>예시 차량 2대와 한 달치 운행</b>을 더합니다. 실제 기록은 그대로 남습니다.', '예시 더하기', function () {
        var add = D.generateSample();
        CL.Store.state = D.mergeStates(CL.Store.state, add);
        CL.Store.saveNow().then(function () { st.month = CL.thisMonth(); renderAll(); go('home'); toast('예시 자료를 더했어요'); });
      });
      return;
    }
    await run();
  }

  async function clearSample() {
    confirmSheet('예시를 지울까요?', '예시로 넣은 차량 2대와 그 운행·주유·정비 기록을 지웁니다. 직접 넣은 기록은 그대로 남습니다.', '예시 지우기', function () {
      var s = CL.Store.state;
      var isSample = function (x) { return String(x.id).indexOf('sm') === 0; };
      ['vehicles', 'favs', 'trips', 'fuels', 'maint'].forEach(function (k) {
        s[k] = s[k].filter(function (x) { if (isSample(x)) s.tomb[x.id] = Date.now(); return !isSample(x); });
      });
      s.activeVehicle = s.vehicles[0] ? s.vehicles[0].id : '';
      s.sample = false;
      CL.Store.saveNow().then(function () { renderAll(); toast('예시 자료를 지웠어요'); });
    }, true);
  }

  /* ---------- 설정 ---------- */
  function settingsSheet() {
    var lockOn = !!CL.Store.lockRec;
    var sync = CL.Sync.info();
    var body = '' +
      '<div class="sect"><h4>🔒 잠금</h4>' +
      '<div class="tiny" style="margin-bottom:8px">' + (lockOn ? 'PIN 잠금이 켜져 있어요. 앱을 열 때 PIN 을 넣어야 합니다.' : 'PIN 을 정하면 앱을 열 때 PIN 을 넣어야 하고, 기기 안 자료는 PIN 으로만 풀립니다.') + '</div>' +
      '<div class="row">' +
      (lockOn
        ? '<button class="btn" data-s="changePin">PIN 바꾸기</button><button class="btn danger" data-s="offPin">잠금 해제</button>'
        : '<button class="btn primary" data-s="setPin">PIN 4자리 정하기</button>') +
      '</div></div>' +
      '<div class="sect"><h4>☁️ 구글 시트 동기화</h4>' +
      '<div class="tiny" style="margin-bottom:8px" id="syncState">' +
      (sync.url ? '연결됨 · 마지막 ' + (sync.at ? new Date(sync.at).toLocaleString('ko-KR') : '기록 없음') : '아직 연결하지 않았어요. 폰과 PC 기록을 같은 시트로 맞출 수 있습니다.') +
      '</div>' +
      '<div class="row"><button class="btn sub" data-s="sync">연결 설정</button>' +
      (sync.url ? '<button class="btn" data-s="syncNow">지금 동기화</button>' : '') + '</div></div>' +
      '<div class="sect"><h4>✨ 예시 · 자료</h4>' +
      '<div class="row"><button class="btn" data-s="sample">예시 불러오기</button>' +
      (CL.Store.state.sample ? '<button class="btn danger" data-s="clearSample">예시 지우기</button>' : '') +
      '</div></div>' +
      '<div class="sect"><h4>🔐 이 앱이 지키는 것</h4>' +
      '<div class="tiny" style="line-height:1.75">· 기록은 이 기기 안에서 <b>AES-256-GCM</b>으로 잠가 저장합니다. 저장소에 평문이 남지 않습니다.<br>' +
      '· PIN 은 <b>SHA-256</b> 해시로만 두고, PIN 으로 기기 열쇠를 감쌉니다.<br>' +
      '· 구글 시트에는 암호문만 오르고, 암호키는 기기에만 있습니다.<br>' +
      '· 잠금 화면에 초기 비밀번호 같은 힌트는 두지 않습니다.</div></div>';

    openSheet({
      title: '설정',
      body: body,
      foot: '<button class="btn" data-x>닫기</button>',
      onMount: function (w) {
        CL.$$('[data-s]', w).forEach(function (b) {
          b.onclick = function () {
            var a = b.dataset.s;
            if (a === 'setPin') { closeSheet(); pinSheet('set'); }
            else if (a === 'changePin') { closeSheet(); pinSheet('change'); }
            else if (a === 'offPin') { closeSheet(); pinSheet('off'); }
            else if (a === 'sync') { closeSheet(); syncSheet(); }
            else if (a === 'sample') { closeSheet(); loadSample(); }
            else if (a === 'clearSample') { closeSheet(); clearSample(); }
            else if (a === 'syncNow') {
              b.disabled = true;
              CL.Sync.syncNow().then(function () {
                closeSheet(); renderAll();
                toast('구글 시트와 맞췄어요');
              }).catch(function (e) { b.disabled = false; toast(e.message || '동기화하지 못했어요'); });
            }
          };
        });
      }
    });
  }

  function syncSheet() {
    var inf = CL.Sync.info();
    var body = '' +
      '<div class="field"><label>구글 Apps Script 웹앱 주소</label>' +
      '<input id="syUrl" value="' + CL.esc((inf.url || '').replace(/"/g, '&quot;')) + '" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></div>' +
      '<div class="field"><label>동기화 암호키 (6자 이상)</label>' +
      '<input id="syKey" type="password" placeholder="' + (inf.key ? '저장됨 — 바꿀 때만 입력' : '내가 정한 암호키') + '" autocomplete="new-password">' +
      '<div class="hint">이 암호키는 서버에 보내지 않고, 시트 암호문을 풀 열쇠를 만드는 데만 씁니다. 잊으면 다른 기기에서 열 수 없으니 꼭 기억해 주세요.</div></div>' +
      '<div class="sect"><h4>연결 3단계</h4>' +
      '<ol class="steps">' +
      '<li>구글 드라이브에서 새 스프레드시트를 만들고, 메뉴 <b>확장 프로그램 → Apps Script</b>를 엽니다.</li>' +
      '<li>아래 코드를 모두 붙여 넣고 <b>배포 → 새 배포 → 웹앱</b>을 고른 뒤, 실행 ‘나’ · 액세스 ‘모든 사용자’로 배포합니다.</li>' +
      '<li>나온 <b>/exec</b> 주소를 위 칸에 넣고, 원하는 암호키와 함께 연결을 누릅니다. 다른 기기에서도 같은 주소·암호키로 연결합니다.</li>' +
      '</ol>' +
      '<div class="row" style="margin:8px 0 6px"><button class="btn sm sub" id="syCode">동기화 코드 보기</button>' +
      '<button class="btn sm" id="syCopy" disabled>코드 복사</button></div>' +
      '<textarea class="code-box" id="syCodeBox" readonly placeholder="‘동기화 코드 보기’를 누르면 Apps Script 에 붙여 넣을 코드가 나옵니다"></textarea>' +
      '</div>' +
      (inf.url ? '<div class="sect"><h4>연결됨</h4><div class="tiny">마지막 동기화: ' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '기록 없음') + '</div>' +
        '<div class="row" style="margin-top:8px"><button class="btn" id="syNow">지금 동기화</button><button class="btn danger" id="syOff">연결 해제</button></div></div>' : '');

    openSheet({
      title: '구글 시트 동기화',
      body: body,
      foot: '<button class="btn" data-x>닫기</button><button class="btn primary" id="syConnect">연결</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        el('syCode').onclick = async function () {
          try {
            var txt = await CL.Sync.loadScript();
            el('syCodeBox').value = txt;
            el('syCopy').disabled = false;
            toast('아래 코드를 모두 붙여 넣으세요');
          } catch (e) { toast('코드를 불러오지 못했어요'); }
        };
        el('syCopy').onclick = async function () {
          var box = el('syCodeBox');
          if (!box.value) return;
          try {
            await navigator.clipboard.writeText(box.value);
            toast('코드를 복사했어요');
          } catch (e) {
            box.select();
            toast('선택했어요 — 길게 눌러 복사해 주세요');
          }
        };
        el('syConnect').onclick = async function () {
          var b = el('syConnect');
          var url = el('syUrl').value.trim();
          var pw = el('syKey').value.trim();
          if (!url) { toast('웹앱 주소를 넣어 주세요'); return; }
          if (!pw && (!inf.key || inf.url !== url.replace(/\/+$/, ''))) {
            toast(inf.key ? '주소를 바꾸면 암호키도 함께 넣어 주세요' : '동기화 암호키를 정해 주세요');
            return;
          }
          b.disabled = true;
          try {
            if (pw) await CL.Sync.connect(url, pw);
            else { var cur = CL.Sync.info(); cur.url = url; CL.writeJSON(CL.LS.sync, cur); }
            var r = await CL.Sync.syncNow();
            closeSheet();
            renderAll();
            toast('구글 시트와 연결했어요 · 운행 ' + r.count + '건');
          } catch (e) {
            b.disabled = false;
            toast(e.message || '연결하지 못했어요');
          }
        };
        var now = el('syNow');
        if (now) now.onclick = async function () {
          now.disabled = true;
          try {
            await CL.Sync.syncNow();
            closeSheet(); renderAll();
            toast('지금 동기화했어요');
          } catch (e) { now.disabled = false; toast(e.message || '동기화하지 못했어요'); }
        };
        var off = el('syOff');
        if (off) off.onclick = function () {
          CL.Sync.disconnect();
          closeSheet(); renderAll();
          toast('동기화 연결을 끊었어요 (시트 자료는 그대로)');
        };
      }
    });
  }

  /* ---------- PIN ---------- */
  function pinSheet(mode) {
    var title = mode === 'set' ? 'PIN 정하기' : (mode === 'change' ? 'PIN 바꾸기' : '잠금 해제');
    var body = '';
    if (mode === 'change' || mode === 'off') {
      body += '<div class="field"><label>지금 PIN</label><input id="pnOld" type="password" inputmode="numeric" maxlength="8" placeholder="숫자 4~8자리"></div>';
    }
    if (mode !== 'off') {
      body += '<div class="field"><label>새 PIN</label><input id="pnNew" type="password" inputmode="numeric" maxlength="8" placeholder="숫자 4자리"></div>' +
        '<div class="field"><label>새 PIN 한 번 더</label><input id="pnNew2" type="password" inputmode="numeric" maxlength="8" placeholder="같은 번호"></div>' +
        '<div class="tiny">정한 PIN 은 되찾을 수 없습니다. 잊으면 잠긴 자료를 지우고 새로 시작해야 합니다.</div>';
    } else {
      body += '<div class="tiny">잠금을 풀면 앱을 열 때 PIN 을 묻지 않습니다. 기기 안 자료는 계속 암호문으로 저장됩니다.</div>';
    }
    openSheet({
      title: title,
      body: body,
      foot: '<button class="btn" data-x>취소</button><button class="btn primary" id="pnOk">' + (mode === 'off' ? '잠금 해제' : '저장') + '</button>',
      onMount: function (w) {
        var el = function (id) { return w.querySelector('#' + id); };
        el('pnOk').onclick = async function () {
          var b = el('pnOk');
          b.disabled = true;
          try {
            if (mode === 'set') {
              var p = el('pnNew').value.trim(), p2 = el('pnNew2').value.trim();
              if (p !== p2) throw new Error('두 번 넣은 PIN 이 달라요');
              await CL.Store.setLock(p);
              closeSheet(); renderAll(); toast('PIN 잠금을 켰어요');
            } else if (mode === 'change') {
              var o = el('pnOld').value.trim(), n = el('pnNew').value.trim(), n2 = el('pnNew2').value.trim();
              if (n !== n2) throw new Error('두 번 넣은 PIN 이 달라요');
              await CL.Store.changePin(o, n);
              closeSheet(); renderAll(); toast('PIN 을 바꿨어요');
            } else {
              await CL.Store.clearLock(el('pnOld').value.trim());
              closeSheet(); renderAll(); toast('잠금을 풀었어요');
            }
          } catch (e) {
            b.disabled = false;
            toast(e.message || 'PIN 을 확인해 주세요');
          }
        };
      }
    });
  }

  /* ---------- 잠금 화면 ---------- */
  var pinBuf = '';
  function showLock() {
    document.getElementById('app').hidden = true;
    var scr = document.getElementById('lockScreen');
    scr.hidden = false;
    pinBuf = '';
    paintDots();
    document.getElementById('lockMsg').textContent = '';
  }
  function paintDots() {
    var dots = document.getElementById('pinDots');
    dots.innerHTML = '';
    var n = Math.max(4, pinBuf.length);
    for (var i = 0; i < n; i++) {
      var s = document.createElement('i');
      if (i < pinBuf.length) s.className = 'on';
      dots.appendChild(s);
    }
  }
  async function tryUnlock() {
    var msg = document.getElementById('lockMsg');
    try {
      await CL.Store.unlock(pinBuf);
      document.getElementById('lockScreen').hidden = true;
      document.getElementById('app').hidden = false;
      pinBuf = '';
      renderAll();
      if (CL.Sync.isOn()) {
        CL.Sync.syncNow().then(function () { renderAll(); }).catch(function () {});
      }
    } catch (e) {
      msg.textContent = e.message || 'PIN 이 맞지 않습니다';
      pinBuf = '';
      paintDots();
    }
  }
  function bindLock() {
    var pad = document.getElementById('pinPad');
    pad.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-k]');
      if (!b) return;
      var k = b.dataset.k;
      if (k === 'del') { pinBuf = pinBuf.slice(0, -1); paintDots(); return; }
      if (k === 'ok') { if (pinBuf.length >= 4) tryUnlock(); else document.getElementById('lockMsg').textContent = 'PIN 4자리 이상을 넣어 주세요'; return; }
      if (pinBuf.length >= 8) return;
      pinBuf += k;
      paintDots();
      if (pinBuf.length >= 4 && CL.Store.lockRec && !CL.Store.lockRec.len) { /* 4자리는 자동 시도하지 않음 */ }
    });
    document.addEventListener('keydown', function (e) {
      if (document.getElementById('lockScreen').hidden) return;
      if (/^\d$/.test(e.key)) {
        if (pinBuf.length < 8) { pinBuf += e.key; paintDots(); }
      } else if (e.key === 'Backspace') { pinBuf = pinBuf.slice(0, -1); paintDots(); }
      else if (e.key === 'Enter' && pinBuf.length >= 4) tryUnlock();
    });
    document.getElementById('lockReset').onclick = function () {
      confirmSheet('잠긴 자료를 지울까요?', 'PIN 을 잊었을 때만 쓰세요. <b>이 기기에 저장된 차량·운행 기록이 모두 지워집니다.</b> 되돌릴 수 없습니다.', '지우고 새로 시작', async function () {
        await CL.Store.resetLockedData();
        document.getElementById('lockScreen').hidden = true;
        document.getElementById('app').hidden = false;
        renderAll();
        toast('새로 시작합니다');
      }, true);
    };
  }

  global.CL.UI = {
    st: st, renderAll: renderAll, renderView: renderView, go: go, month: month,
    toast: toast, syncBadge: syncBadge, openSheet: openSheet, closeSheet: closeSheet,
    tripSheet: tripSheet, fuelSheet: fuelSheet, maintSheet: maintSheet, vehicleSheet: vehicleSheet, favSheet: favSheet,
    settingsSheet: settingsSheet, syncSheet: syncSheet, pinSheet: pinSheet,
    showLock: showLock, bindLock: bindLock, resumeLive: resumeLive, startDrive: startDrive, stopDrive: stopDrive
  };
})(window);
