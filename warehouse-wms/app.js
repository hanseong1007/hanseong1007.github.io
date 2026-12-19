/* 경덕농수산 · 창고·재고 관리(WMS) — 화면
   ─────────────────────────────────────────────
   · 품목(마스터) · 로트(재고) · 입출고 기록을 한 문서에 담아 암호화해 시트에 동기화한다.
   · 모든 처리는 누르는 즉시 이 기기에 저장되고, 1.5초 뒤 시트로 올라간다.
*/
(function () {
  'use strict';
  var K = window.KD, $ = K.$, $$ = K.$$, esc = K.esc, toast = K.toast;
  var fmt = K.fmtNum, num = K.num;

  var store = null;
  var tab = 'home';
  var ui = { q: '', zone: 'all', st: 'all', sort: 'name', hist: '7', htype: 'all', countZone: 'all', countItem: '' };
  var flow = { type: 'in', itemId: '', lotId: '', auto: true };
  var seeded = false;

  var TYPES = {
    in:     { label: '입고',   icon: '📥', cls: 'in' },
    out:    { label: '출고',   icon: '📤', cls: 'out' },
    move:   { label: '창고이동', icon: '🔀', cls: 'mv' },
    return: { label: '반품입고', icon: '↩️', cls: 'ret' },
    adjust: { label: '재고조정', icon: '🧮', cls: 'adj' },
    cancel: { label: '취소',   icon: '🚫', cls: 'cancel' }
  };

  /* ══════════ 자료 꺼내기 ══════════ */
  function all() { return store ? store.list() : []; }
  function items() { return all().filter(function (x) { return x && x.k === 'item' && x.name; }); }
  function lots() { return all().filter(function (x) { return x && x.k === 'lot' && x.itemId; }); }
  function txs() { return all().filter(function (x) { return x && x.k === 'tx'; }); }
  function locs() {
    var seen = {}, out = [];
    all().forEach(function (x) {
      if (x && x.k === 'loc' && x.name && !seen[x.name]) { seen[x.name] = 1; out.push(x.name); }
    });
    return out.sort(function (a, b) { return String(a).localeCompare(String(b), 'ko'); });
  }
  function itemById(id) { var it = store ? store.get(id) : null; return (it && it.k === 'item') ? it : null; }
  function lotsOf(id) {
    return lots().filter(function (l) { return l.itemId === id; });
  }
  function stockLots(id) {
    return lotsOf(id).filter(function (l) { return num(l.qty) !== 0; });
  }
  function stockOf(id) {
    return stockLots(id).reduce(function (s, l) { return s + num(l.qty); }, 0);
  }
  function lotSort(a, b) {
    var ea = a.expiry || '9999-12-31', eb = b.expiry || '9999-12-31';
    if (ea !== eb) return ea < eb ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }
  function userName() {
    var s = K.session();
    return (s && (s.name || s.userId)) || '직원';
  }
  function statusOf(it) {
    var ls = stockLots(it.id), qty = 0, low = false, soon = false, expired = false, minLeft = null;
    ls.forEach(function (l) {
      qty += num(l.qty);
      if (l.expiry) {
        var d = K.daysLeft(l.expiry);
        if (d != null) {
          if (minLeft == null || d < minLeft) minLeft = d;
          if (d < 0) expired = true; else if (d <= 30) soon = true;
        }
      }
    });
    if (num(it.safety) > 0 && qty <= num(it.safety)) low = true;
    return { qty: qty, lots: ls.length, low: low, soon: soon, expired: expired, minLeft: minLeft };
  }
  function expBadge(l) {
    if (!l || !l.expiry) return '<span class="badge gray">기한 없음</span>';
    var d = K.daysLeft(l.expiry);
    if (d == null) return '<span class="badge gray">' + esc(K.fmtDateShort(l.expiry)) + '</span>';
    if (d < 0) return '<span class="badge red">만료 ' + Math.abs(d) + '일 지남</span>';
    if (d <= 30) return '<span class="badge warn">' + d + '일 남음</span>';
    return '<span class="badge">' + esc(K.fmtDateShort(l.expiry)) + '</span>';
  }
  function statusBadge(st) {
    if (st.expired) return '<span class="badge red">만료</span>';
    if (st.soon) return '<span class="badge warn">임박</span>';
    if (st.low) return '<span class="badge warn">부족</span>';
    return '<span class="badge">정상</span>';
  }
  function todayLine() {
    var d = new Date();
    var w = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + w + ')';
  }
  function fmtTime(ms) {
    var d = new Date(ms || 0);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  /* ══════════ 시작 ══════════ */
  function paintSync() {
    var c = $('#sync-chip');
    if (!c || !store) return;
    c.textContent = store.statusText();
    c.className = 'chip sync' + (store.status === 'ok' ? ' ok' : (store.status === 'error' ? ' err' : ''));
  }
  function showGate(which) {
    ['gate-nosession', 'gate-lock', 'gate-boot'].forEach(function (id) {
      var el = $('#' + id); if (el) el.hidden = (id !== which);
    });
    $('#app').hidden = !!which;
    $('#nav').hidden = !!which;
  }
  function boot() {
    if (window.KDWSEC && !KDWSEC.guard('wms')) return;
    var s = K.session();
    if (!s) { showGate('gate-nosession'); return; }
    $('#who-chip').hidden = false;
    $('#who-chip').textContent = s.name || s.userId;
    showGate('gate-boot');
    store = new K.Store(K.docName());
    window.__kdWms = store;
    store.hooks = {
      paint: paintSync,
      afterPull: function () {
        if (!seeded && !locs().length && !items().length) { seeded = true; seedLocations(); }
        render();
      }
    };
    store.unlock().then(function (r) {
      if (r.ok) { openApp(); return; }
      if (r.reason === 'nokek' || r.reason === 'nosession') { showGate('gate-nosession'); return; }
      return K.api({ action: 'get', doc: store.name }).then(function (j) {
        if (!j.iv) {
          /* 시트에 자료가 아직 없다 — 이 기기에서 새로 시작한다(비밀번호는 자동 생성) */
          return store.initNew().then(function () {
            openApp();
            toast('새 창고 자료를 만들었습니다 · 설정에서 자료 비밀번호를 확인할 수 있습니다');
          });
        }
        showGate('gate-lock');
      }).catch(function (e) {
        showGate('gate-lock');
        $('#lock-msg').textContent = '시트에 연결하지 못했습니다 · ' + K.errText(e);
      });
    }).catch(function () { showGate('gate-nosession'); });
  }
  function openApp() {
    showGate(null);
    store.start();
    render();
  }
  function seedLocations() {
    ['냉동-A1', '냉장-B1', '상온-C1'].forEach(function (n) {
      store.put({ k: 'loc', name: n, memo: '' });
    });
  }

  /* ══════════ 화면 틀 ══════════ */
  function render() {
    if (!store || !store.doc) return;
    var v = $('#view');
    if (tab === 'home') v.innerHTML = homeHtml();
    else if (tab === 'stock') v.innerHTML = stockHtml();
    else if (tab === 'io') v.innerHTML = ioHtml();
    else if (tab === 'count') v.innerHTML = countHtml();
    else v.innerHTML = histHtml();
    $$('#nav button').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.className = on ? 'on' : '';
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    if (tab === 'io') updatePlan();
    if (tab === 'count') updateCountDiff();
    window.scrollTo(0, 0);
  }
  function go(t) { tab = t; render(); }

  /* ══════════ 홈 ══════════ */
  function homeHtml() {
    var its = items();
    var totalQty = 0, lowN = 0, expN = 0, alerts = [];
    its.forEach(function (it) {
      var st = statusOf(it);
      totalQty += st.qty;
      if (st.low) { lowN++; alerts.push({ it: it, st: st, kind: st.expired ? 'exp' : (st.soon ? 'soon' : 'low') }); }
      else if (st.expired || st.soon) { expN++; alerts.push({ it: it, st: st, kind: st.expired ? 'exp' : 'soon' }); }
      else if (st.qty === 0) { alerts.push({ it: it, st: st, kind: 'zero' }); }
      if (st.expired) expN += 0;
    });
    var expCount = its.filter(function (it) { var s = statusOf(it); return s.expired || s.soon; }).length;
    alerts.sort(function (a, b) {
      var rank = { exp: 0, soon: 1, low: 2, zero: 3 };
      return (rank[a.kind] || 9) - (rank[b.kind] || 9);
    });
    var recent = txs().sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 5);

    var h = '<p class="hello">' + esc(todayLine()) + ' · 누르면 바로 저장됩니다</p>';
    h += '<div class="kpis">' +
      '<div class="kpi ok"><div class="k">📦 품목</div><div class="v">' + fmt(its.length) + '<small>개</small></div></div>' +
      '<div class="kpi"><div class="k">🗃️ 총 재고</div><div class="v">' + fmt(totalQty) + '<small>개</small></div></div>' +
      '<div class="kpi ' + (lowN ? 'warn' : '') + '"><div class="k">⚠️ 재고 부족</div><div class="v">' + fmt(lowN) + '<small>개</small></div></div>' +
      '<div class="kpi ' + (expCount ? 'red' : '') + '"><div class="k">⏰ 임박·만료</div><div class="v">' + fmt(expCount) + '<small>개</small></div></div>' +
      '</div>';

    h += '<div class="quick">' +
      '<button type="button" data-act="quick" data-id="in"><span class="e">📥</span><span>입고</span></button>' +
      '<button type="button" data-act="quick" data-id="out"><span class="e">📤</span><span>출고</span></button>' +
      '<button type="button" data-act="quick" data-id="move"><span class="e">🔀</span><span>이동</span></button>' +
      '<button type="button" data-act="quick" data-id="count"><span class="e">✅</span><span>실사</span></button>' +
      '</div>';

    if (!its.length) {
      h += '<div class="card"><h2>👋 창고를 시작해 볼까요?</h2>' +
        '<p class="sub">품목을 먼저 등록하면 입고·출고·실사를 바로 쓸 수 있습니다. 경덕 원물정보·단가표의 품목을 붙여넣어 한 번에 등록할 수도 있어요.</p>' +
        '<div class="row"><button class="btn" type="button" data-act="new-item">＋ 첫 품목 등록</button>' +
        '<button class="btn soft" type="button" data-act="import-sample">예시 5개 불러오기</button></div>' +
        '<p class="note">예시는 조미쥐치포·백진미채·바베큐오징어·왕꽃새우·볶음땅콩입니다. 지우고 실제 품목으로 바꿔 쓰세요.</p></div>';
      return h;
    }

    h += '<div class="card"><h2>🔔 챙길 것 <span class="badge gray">' + alarms2(alerts) + '</span></h2>';
    if (!alerts.length) {
      h += '<p class="sub" style="margin:6px 0 0">지금은 부족하거나 기한이 임박한 품목이 없습니다 👍</p>';
    } else {
      alerts.slice(0, 8).forEach(function (a) {
        var it = a.it, st = a.st;
        var line = [];
        if (a.kind === 'exp') line.push('소비기한 지남');
        else if (a.kind === 'soon') line.push((st.minLeft == null ? '' : st.minLeft + '일 남음'));
        else if (a.kind === 'zero') line.push('재고 없음');
        else line.push('안전재고 ' + fmt(num(it.safety)) + ' 이하');
        if (a.kind !== 'zero') line.push('재고 ' + fmt(st.qty) + (it.unit || '개'));
        var bd = a.kind === 'exp' ? '<span class="badge red">만료</span>'
          : (a.kind === 'soon' ? '<span class="badge warn">임박</span>'
          : (a.kind === 'zero' ? '<span class="badge gray">재고0</span>' : '<span class="badge warn">부족</span>'));
        h += '<button class="pickrow" type="button" data-act="open-item" data-id="' + esc(it.id) + '">' +
          '<span class="tx"><b>' + esc(it.name) + (it.spec ? ' <span class="mini">' + esc(it.spec) + '</span>' : '') + '</b>' +
          '<span>' + esc(line.join(' · ')) + '</span></span>' + bd +
          '</button>';
      });
    }
    h += '</div>';

    h += '<div class="card"><h2>🧾 최근 입출고</h2>';
    if (!recent.length) h += '<p class="sub" style="margin:6px 0 0">아직 기록이 없습니다. 위의 입고·출고를 눌러 시작하세요.</p>';
    else h += recent.map(function (t) { return histRow(t, true); }).join('');
    if (recent.length) h += '<button class="btn gray block" type="button" data-act="go" data-id="hist" style="margin-top:10px">기록 전체 보기</button>';
    h += '</div>';
    return h;
  }
  function alarms2(a) {
    var n = { exp: 0, soon: 0, low: 0, zero: 0 };
    a.forEach(function (x) { n[x.kind]++; });
    var out = [];
    if (n.exp) out.push('만료 ' + n.exp);
    if (n.soon) out.push('임박 ' + n.soon);
    if (n.low) out.push('부족 ' + n.low);
    if (n.zero) out.push('재고0 ' + n.zero);
    return out.join(' · ') || '없음';
  }

  /* ══════════ 재고 ══════════ */
  function filteredItems() {
    var q = ui.q;
    var list = items().filter(function (it) {
      return K.matchQuery(it.name, q) || K.matchQuery(it.spec, q) || K.matchQuery(it.barcode, q) ||
        K.matchQuery(it.category, q) || K.matchQuery(it.aliases, q) || K.matchQuery(it.memo, q);
    });
    var zones = {};
    list.forEach(function (it) {
      var zs = {};
      stockLots(it.id).forEach(function (l) { if (l.loc) zs[l.loc] = 1; });
      zones[it.id] = Object.keys(zs);
    });
    list = list.filter(function (it) {
      var st = statusOf(it);
      if (ui.st === 'low' && !st.low) return false;
      if (ui.st === 'soon' && !(st.soon || st.expired)) return false;
      if (ui.st === 'exp' && !st.expired) return false;
      if (ui.zone !== 'all' && zones[it.id].indexOf(ui.zone) < 0) return false;
      return true;
    });
    list.sort(function (a, b) {
      if (ui.sort === 'qty') return stockOf(b.id) - stockOf(a.id);
      if (ui.sort === 'exp') {
        var ea = minExp(a.id), eb = minExp(b.id);
        return String(ea || '9999').localeCompare(String(eb || '9999'));
      }
      return String(a.name).localeCompare(String(b.name), 'ko');
    });
    return { list: list, total: items().length };
  }
  function minExp(id) {
    var v = null;
    stockLots(id).forEach(function (l) { if (l.expiry && (v == null || l.expiry < v)) v = l.expiry; });
    return v;
  }
  function stockHtml() {
    var r = filteredItems();
    var counts = { all: items().length, low: 0, soon: 0, exp: 0 };
    items().forEach(function (it) {
      var st = statusOf(it);
      if (st.low) counts.low++;
      if (st.soon) counts.soon++;
      if (st.expired) counts.exp++;
    });
    var h = '<div class="searchbar"><input class="inp" id="q" type="search" autocomplete="off" placeholder="품목명·규격·바코드·초성 검색" value="' + esc(ui.q) + '">' +
      '<button class="btn gray" type="button" data-act="scan-item" aria-label="바코드 스캔" title="바코드 스캔" style="min-width:52px">📷</button>' +
      '<button class="btn lbtn" type="button" data-act="label-item" aria-label="라벨 촬영 (품명·용량)" title="라벨 촬영 — 흰색 스티커 라벨을 찍으면 품명·규격·소비기한을 채웁니다" style="min-width:52px">🏷️</button>' +
      '<button class="btn" type="button" data-act="new-item" style="min-width:52px">＋</button></div>';
    h += '<div class="filters"><div class="frow">' +
      chip('all', '전체', counts.all) + chip('low', '부족', counts.low) + chip('soon', '임박', counts.soon) + chip('exp', '만료', counts.exp) +
      '</div></div>';
    h += '<div class="fsort"><span class="n" id="stock-count">' + fmt(r.list.length) + '개 품목</span><span style="display:flex;gap:6px">' +
      '<select id="zone-sel" aria-label="보관 구역">' + zoneOptions(ui.zone, '전체 구역') + '</select>' +
      '<select id="sort-sel" aria-label="정렬">' +
      '<option value="name"' + (ui.sort === 'name' ? ' selected' : '') + '>이름순</option>' +
      '<option value="exp"' + (ui.sort === 'exp' ? ' selected' : '') + '>기한 임박순</option>' +
      '<option value="qty"' + (ui.sort === 'qty' ? ' selected' : '') + '>재고 많은순</option>' +
      '</select></span></div>';

    h += '<div id="stock-list">' + stockListHtml() + '</div>';
    return h;
  }
  function stockListHtml() {
    var r = filteredItems();
    if (!r.list.length) {
      return '<div class="empty"><span class="em">🔍</span>' + (r.total ? '조건에 맞는 품목이 없습니다.' : '등록된 품목이 없습니다.<br>＋ 로 첫 품목을 등록해 보세요.') + '</div>';
    }
    var h = '<div class="list">' + r.list.map(function (it) {
      var st = statusOf(it);
      var zones = {};
      stockLots(it.id).forEach(function (l) { if (l.loc) zones[l.loc] = 1; });
      var zt = Object.keys(zones).join(', ');
      var sub = [];
      if (it.spec) sub.push(it.spec);
      if (it.barcode) sub.push(it.barcode);
      var sub2 = '로트 ' + st.lots + '개' + (zt ? ' · ' + zt : '') + (st.minLeft == null ? '' : ' · ' + (st.minLeft < 0 ? '만료' : st.minLeft + '일'));
      return '<button class="item" type="button" data-act="open-item" data-id="' + esc(it.id) + '">' +
        '<span class="thumb">📦</span>' +
        '<span class="tx"><b>' + esc(it.name) + ' ' + statusBadge(st) + '</b>' +
        '<span>' + esc(sub.join(' · ') || '규격 없음') + '</span><span>' + esc(sub2) + '</span></span>' +
        '<span class="rt"><b>' + fmt(st.qty) + '</b><span class="u">' + esc(it.unit || '개') + '</span></span></button>';
    }).join('') + '</div>';
    return h;
  }
  function chip(k, label, n) {
    return '<button class="fchip' + (ui.st === k ? ' on' : '') + '" type="button" data-act="st" data-id="' + k + '">' + label +
      (n ? '<span class="n">' + n + '</span>' : '') + '</button>';
  }
  function zoneOptions(cur, allLabel) {
    var ls = locs();
    var h = '<option value="all"' + (cur === 'all' ? ' selected' : '') + '>' + esc(allLabel || '전체 구역') + '</option>';
    ls.forEach(function (n) { h += '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n) + '</option>'; });
    return h;
  }

  /* ══════════ 품목 상세 ══════════ */
  function openItem(id) {
    var it = itemById(id);
    if (!it) return;
    var st = statusOf(it);
    var ls = lotsOf(id).sort(lotSort);
    var h = '<div class="dl">' +
      '<dt>품목명</dt><dd><b>' + esc(it.name) + '</b></dd>' +
      '<dt>규격</dt><dd>' + esc(it.spec || '-') + '</dd>' +
      '<dt>바코드</dt><dd>' + esc(it.barcode || '-') + '</dd>' +
      (it.origin ? '<dt>원산지</dt><dd>' + esc(it.origin) + '</dd>' : '') +
      (it.expiry ? '<dt>기본 소비기한</dt><dd>' + esc(it.expiry) + '</dd>' : '') +
      '<dt>분류·단위</dt><dd>' + esc(it.category || '-') + ' · ' + esc(it.unit || '개') + '</dd>' +
      '<dt>안전재고</dt><dd>' + (num(it.safety) ? fmt(num(it.safety)) + ' ' + esc(it.unit || '개') : '없음') + '</dd>' +
      '<dt>기본 구역</dt><dd>' + esc(it.locDefault || '-') + '</dd>' +
      '<dt>현재고</dt><dd><b style="font-size:17px;color:var(--brand-dark)">' + fmt(st.qty) + ' ' + esc(it.unit || '개') + '</b> ' + statusBadge(st) + '</dd>' +
      (it.memo ? '<dt>메모</dt><dd>' + esc(it.memo) + '</dd>' : '') +
      '</div>';
    h += '<div class="sec-title">로트 · 보관 위치 (' + ls.length + ')</div>';
    if (!ls.length) h += '<p class="note" style="margin:2px 0 0">아직 로트가 없습니다. 아래 <b>입고</b>로 첫 재고를 넣어 주세요.</p>';
    else h += ls.map(function (l) {
      var left = l.expiry ? K.daysLeft(l.expiry) : null;
      return '<div class="lot' + (num(l.qty) === 0 ? ' zero' : '') + '">' +
        '<div class="l1"><b>' + esc(l.lotNo || '로트번호 없음') + '</b>' + expBadge(l) + '<span class="sp"></span>' +
        '<span class="q">' + fmt(num(l.qty)) + ' ' + esc(it.unit || '개') + '</span></div>' +
        '<div class="l2"><span>📍 ' + esc(l.loc || '위치 없음') + '</span><span class="sp"></span>' +
        '<span>' + (l.expiry ? esc(l.expiry) : '소비기한 없음') + (left == null ? '' : (left < 0 ? ' · 지남' : ' · ' + left + '일')) + '</span></div>' +
        '</div>';
    }).join('');
    var foot = '<button class="btn soft" type="button" data-act="flow" data-id="in" data-item="' + esc(id) + '">입고</button>' +
      '<button class="btn" type="button" data-act="flow" data-id="out" data-item="' + esc(id) + '">출고</button>' +
      '<button class="btn gray" type="button" data-act="flow" data-id="move" data-item="' + esc(id) + '">이동</button>' +
      '<button class="btn gray" type="button" data-act="edit-item" data-id="' + esc(id) + '" style="flex:0 0 68px">수정</button>';
    sheetOpen(it.name, h, foot);
  }

  function editItem(id) {
    var it = id ? itemById(id) : null;
    var h = '<input type="hidden" id="ei-id" value="' + esc(it ? it.id : '') + '">' +
      '<button class="btn lbtn" type="button" data-act="label-edit" style="width:100%;height:44px;margin-bottom:10px">🏷️ 라벨 촬영 — 품명·규격·용량·소비기한·원산지 채우기</button>' +
      '<div class="field"><label class="lbl" for="ei-name">품목명 <span class="req">*</span></label>' +
      '<input class="inp" id="ei-name" type="text" value="' + esc(it ? it.name : '') + '" placeholder="예: 조미쥐치포"></div>' +
      '<div class="grid2"><div class="field"><label class="lbl" for="ei-spec">규격</label>' +
      '<input class="inp" id="ei-spec" type="text" value="' + esc(it ? (it.spec || '') : '') + '" placeholder="예: 1kg"></div>' +
      '<div class="field"><label class="lbl" for="ei-unit">단위</label>' +
      '<input class="inp" id="ei-unit" type="text" value="' + esc(it ? (it.unit || '개') : '개') + '" placeholder="개·박스·kg"></div></div>' +
      '<div class="field"><label class="lbl" for="ei-barcode">바코드</label>' +
      '<input class="inp" id="ei-barcode" type="text" inputmode="numeric" value="' + esc(it ? (it.barcode || '') : '') + '" placeholder="숫자 (스캔하면 자동 입력)"></div>' +
      '<div class="grid2"><div class="field"><label class="lbl" for="ei-origin">원산지</label>' +
      '<input class="inp" id="ei-origin" type="text" value="' + esc(it ? (it.origin || '') : '') + '" placeholder="예: 러시아"></div>' +
      '<div class="field"><label class="lbl" for="ei-exp">기본 소비기한</label>' +
      '<input class="inp" id="ei-exp" type="date" value="' + esc(it ? (it.expiry || '') : '') + '"></div></div>' +
      '<div class="grid2"><div class="field"><label class="lbl" for="ei-cat">분류</label>' +
      '<input class="inp" id="ei-cat" type="text" value="' + esc(it ? (it.category || '') : '') + '" placeholder="건어물·수산물·공산품"></div>' +
      '<div class="field"><label class="lbl" for="ei-safety">안전재고</label>' +
      '<input class="inp" id="ei-safety" type="number" inputmode="decimal" min="0" step="any" value="' + (it && num(it.safety) ? num(it.safety) : '') + '" placeholder="0"></div></div>' +
      '<div class="field"><label class="lbl" for="ei-zone">기본 보관 구역</label>' +
      '<select class="inp" id="ei-zone">' + locOptions(it ? (it.locDefault || '') : '', '구역 선택') + '</select></div>' +
      '<div class="field"><label class="lbl" for="ei-alias">별칭 · 검색어</label>' +
      '<input class="inp" id="ei-alias" type="text" value="' + esc(it ? (it.aliases || '') : '') + '" placeholder="쉼표로 구분"></div>' +
      '<div class="field"><label class="lbl" for="ei-memo">메모</label>' +
      '<textarea class="inp" id="ei-memo" placeholder="거래처·포장 단위 등">' + esc(it ? (it.memo || '') : '') + '</textarea></div>';
    var foot = (it ? '<button class="btn danger" type="button" data-act="del-item" data-id="' + esc(it.id) + '" style="flex:0 0 76px">삭제</button>' : '') +
      '<button class="btn" type="button" data-act="save-item">저장</button>';
    sheetOpen(it ? '품목 수정' : '새 품목', h, foot);
    setTimeout(function () { var n = $('#ei-name'); if (n && !it) n.focus(); }, 60);
  }
  function locOptions(cur, emptyLabel) {
    var ls = locs();
    var h = '<option value="">' + esc(emptyLabel || '구역 선택') + '</option>';
    ls.forEach(function (n) { h += '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n) + '</option>'; });
    return h;
  }
  function saveItem() {
    var id = $('#ei-id').value;
    var name = ($('#ei-name').value || '').trim();
    if (!name) { toast('품목명을 넣어 주세요', true); return; }
    var o = id ? itemById(id) : { k: 'item', createdAt: Date.now() };
    if (!o) o = { k: 'item', createdAt: Date.now() };
    o.k = 'item';
    o.name = name;
    o.spec = ($('#ei-spec').value || '').trim();
    o.unit = ($('#ei-unit').value || '개').trim() || '개';
    o.barcode = ($('#ei-barcode').value || '').replace(/\s+/g, '');
    o.origin = ($('#ei-origin') ? $('#ei-origin').value || '' : '').trim();
    o.expiry = $('#ei-exp') ? ($('#ei-exp').value || '') : '';
    o.category = ($('#ei-cat').value || '').trim();
    o.safety = num($('#ei-safety').value);
    o.locDefault = $('#ei-zone').value || '';
    o.aliases = ($('#ei-alias').value || '').trim();
    o.memo = ($('#ei-memo').value || '').trim();
    store.put(o).then(function () {
      sheetClose(); render();
      toast(id ? '품목을 저장했습니다' : '품목을 등록했습니다');
    });
  }
  function delItem(id) {
    var it = itemById(id);
    if (!it) return;
    var n = lotsOf(id).filter(function (l) { return num(l.qty) !== 0; }).length;
    if (n) { toast('재고가 남아 있는 품목은 지울 수 없습니다 · 먼저 재고를 0으로 맞춰 주세요', true); return; }
    if (!confirm('"' + it.name + '" 품목을 지울까요?\n지난 입출고 기록은 그대로 남습니다.')) return;
    store.remove(id);
    sheetClose(); render(); toast('품목을 지웠습니다');
  }

  /* ══════════ 입출고 ══════════ */
  function ioHtml() {
    var t = flow.type;
    var h = '<div class="seg">' +
      '<button type="button" class="' + (t === 'in' ? 'on' : '') + '" data-act="flow-type" data-id="in">📥 입고</button>' +
      '<button type="button" class="' + (t === 'out' ? 'on out' : '') + '" data-act="flow-type" data-id="out">📤 출고</button>' +
      '<button type="button" class="' + (t === 'move' ? 'on mv' : '') + '" data-act="flow-type" data-id="move">🔀 이동</button>' +
      '<button type="button" class="' + (t === 'return' ? 'on ret' : '') + '" data-act="flow-type" data-id="return">↩️ 반품</button>' +
      '</div>';

    var it = flow.itemId ? itemById(flow.itemId) : null;
    if (!it) {
      h += '<div class="searchbar"><input class="inp" id="io-q" type="search" autocomplete="off" placeholder="품목 검색 (이름·바코드)">' +
        '<button class="btn gray" type="button" data-act="scan" aria-label="바코드 스캔" title="바코드 스캔" style="min-width:52px">📷</button>' +
        '<button class="btn lbtn" type="button" data-act="label" aria-label="라벨 촬영 (품명·용량)" title="라벨 촬영 — 라벨을 찍으면 품목을 고르거나 소비기한을 채웁니다" style="min-width:52px">🏷️</button></div>';
      var list = items().slice(0, 8).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
      h += '<p class="mini" style="margin:0 2px 8px">품목을 고르거나 바코드를 찍으세요.</p>';
      if (!list.length) {
        h += '<div class="empty"><span class="em">📦</span>먼저 품목을 등록해 주세요.<br><button class="btn" type="button" data-act="new-item" style="margin-top:12px">＋ 품목 등록</button></div>';
        return h;
      }
      h += '<div id="io-list">' + list.map(pickRow).join('') + '</div>' +
        '<p class="note">목록에 없으면 위 검색창에 이름을 넣으세요.</p>';
      return h;
    }

    var st = statusOf(it);
    h += '<div class="picked"><b>' + esc(it.name) + (it.spec ? ' <span style="font-weight:700;font-size:12.5px">' + esc(it.spec) + '</span>' : '') + '</b>' +
      '<span>현재고 ' + fmt(st.qty) + ' ' + esc(it.unit || '개') + (it.barcode ? ' · ' + esc(it.barcode) : '') + '</span></div>' +
      '<div class="row" style="margin-bottom:10px"><button class="btn gray sm" type="button" data-act="flow-clear">다른 품목</button>' +
      '<button class="btn soft sm" type="button" data-act="open-item" data-id="' + esc(it.id) + '">품목 상세</button></div>';

    if (t === 'in' || t === 'return') {
      var defLot = ymdShort(new Date());
      h += '<div class="card" style="margin:0 0 10px">' +
        '<div class="grid2"><div class="field"><label class="lbl" for="io-lot">로트 번호</label>' +
        '<input class="inp" id="io-lot" type="text" value="' + esc(defLot) + '" placeholder="예: 261208-1"></div>' +
        '<div class="field"><label class="lbl" for="io-exp">소비기한</label>' +
        '<input class="inp" id="io-exp" type="date" value="' + esc(flow.prefillExp || it.expiry || '') + '"></div></div>' +
        '<div class="grid2"><div class="field"><label class="lbl" for="io-zone">보관 구역</label>' +
        '<select class="inp" id="io-zone">' + locOptions(it.locDefault || (locs()[0] || ''), '구역 선택') + '</select></div>' +
        '<div class="field"><label class="lbl" for="io-qty">수량 (' + esc(it.unit || '개') + ')</label>' +
        '<div class="qtybox"><button class="st" type="button" data-act="qty" data-id="-1">−</button>' +
        '<input class="inp" id="io-qty" type="number" inputmode="decimal" min="0" step="any" value="1">' +
        '<button class="st" type="button" data-act="qty" data-id="1">＋</button></div></div></div>' +
        '<div class="field" style="margin-bottom:0"><label class="lbl" for="io-memo">메모</label>' +
        '<input class="inp" id="io-memo" type="text" placeholder="거래처·차량 등 (선택)" value="' + (t === 'return' ? '반품' : '') + '"></div>' +
        '</div>' +
        '<button class="btn block" type="button" data-act="save-flow">' + (t === 'return' ? '↩️ 반품 입고 저장' : '📥 입고 저장') + '</button>' +
        '<p class="note">저장하면 이 기기에 바로 반영되고, 잠시 뒤 구글 시트로도 올라갑니다.</p>';
      return h;
    }

    if (t === 'out') {
      var ls = stockLots(it.id).sort(lotSort);
      if (!ls.length) {
        h += '<div class="errbox">이 품목은 재고가 없습니다. 먼저 <b>입고</b>로 재고를 넣어 주세요.</div>' +
          '<button class="btn block" type="button" data-act="flow-type" data-id="in" style="margin-top:10px">📥 입고로 가기</button>';
        return h;
      }
      h += '<div class="card" style="margin:0 0 10px"><h2 style="font-size:14px">먼저 나갈 로트 (선입선출)</h2>' +
        '<p class="sub">소비기한이 가장 짧은 로트부터 자동으로 빼 드립니다. 다른 로트를 쓰려면 눌러서 고르세요.</p>' +
        '<div id="lot-pick">' + ls.map(function (l) {
          var on = flow.auto ? false : (flow.lotId === l.id);
          return '<button class="lot' + (on ? ' rec' : '') + '" type="button" data-act="pick-lot" data-id="' + esc(l.id) + '" style="width:100%;text-align:left">' +
            '<div class="l1"><b>' + esc(l.loc || '위치 없음') + ' · ' + esc(l.lotNo || '로트') + '</b>' + expBadge(l) + '<span class="sp"></span>' +
            '<span class="q">' + fmt(num(l.qty)) + '</span></div>' +
            '<div class="l2"><span>' + (l.expiry ? esc(l.expiry) + ' 소비기한' : '소비기한 없음') + '</span><span class="sp"></span><span>' + (on ? '선택됨' : (flow.auto ? '자동' : '')) + '</span></div></button>';
        }).join('') + '</div>' +
        '<div class="row" style="margin-top:6px"><button class="btn ' + (flow.auto ? '' : 'gray') + ' sm" type="button" data-act="auto-on">선입선출 자동으로</button></div>' +
        '</div>' +
        '<div class="card" style="margin:0 0 10px">' +
        '<div class="field"><label class="lbl" for="io-qty">출고 수량 (' + esc(it.unit || '개') + ')</label>' +
        '<div class="qtybox"><button class="st" type="button" data-act="qty" data-id="-1">−</button>' +
        '<input class="inp" id="io-qty" type="number" inputmode="decimal" min="0" step="any" value="1">' +
        '<button class="st" type="button" data-act="qty" data-id="1">＋</button></div></div>' +
        '<div id="plan"></div>' +
        '<div class="field" style="margin:10px 0 0"><label class="lbl" for="io-memo">메모</label>' +
        '<input class="inp" id="io-memo" type="text" placeholder="거래처·주문번호 등 (선택)"></div>' +
        '</div>' +
        '<button class="btn block" type="button" data-act="save-flow" style="background:var(--danger)">📤 출고 저장</button>';
      return h;
    }

    /* 이동 */
    var mls = stockLots(it.id).sort(lotSort);
    if (!mls.length) {
      h += '<div class="errbox">옮길 재고가 없습니다.</div>';
      return h;
    }
    if (!flow.lotId || !mls.some(function (l) { return l.id === flow.lotId; })) flow.lotId = mls[0].id;
    var sel = mls.filter(function (l) { return l.id === flow.lotId; })[0] || mls[0];
    h += '<div class="card" style="margin:0 0 10px"><h2 style="font-size:14px">옮길 로트</h2>' +
      '<p class="sub">로트를 누르면 아래 수량이 그 로트의 재고로 바뀝니다.</p>' +
      mls.map(function (l) {
        var on = l.id === sel.id;
        return '<button class="lot' + (on ? ' rec' : '') + '" type="button" data-act="pick-lot" data-id="' + esc(l.id) + '" style="width:100%;text-align:left">' +
          '<div class="l1"><b>' + esc(l.loc || '위치 없음') + ' · ' + esc(l.lotNo || '로트') + '</b>' + expBadge(l) + '<span class="sp"></span>' +
          '<span class="q">' + fmt(num(l.qty)) + '</span></div></button>';
      }).join('') + '</div>' +
      '<div class="card" style="margin:0 0 10px">' +
      '<div class="field"><label class="lbl" for="io-qty">옮길 수량 (' + esc(it.unit || '개') + ' · 이 로트 ' + fmt(num(sel.qty)) + ')</label>' +
      '<div class="qtybox"><button class="st" type="button" data-act="qty" data-id="-1">−</button>' +
      '<input class="inp" id="io-qty" type="number" inputmode="decimal" min="0" step="any" value="' + num(sel.qty) + '">' +
      '<button class="st" type="button" data-act="qty" data-id="1">＋</button></div></div>' +
      '<div class="field"><label class="lbl" for="io-to">옮길 구역</label>' +
      '<select class="inp" id="io-to">' + locOptions('', '구역 선택') + '</select></div>' +
      '<div class="field" style="margin-bottom:0"><label class="lbl" for="io-memo">메모</label>' +
      '<input class="inp" id="io-memo" type="text" placeholder="이동 사유 (선택)"></div>' +
      '</div>' +
      '<button class="btn block" type="button" data-act="save-flow" style="background:var(--blue)">🔀 이동 저장</button>';
    return h;
  }
  function pickRow(it) {
    var st = statusOf(it);
    return '<button class="pickrow" type="button" data-act="pick-item" data-id="' + esc(it.id) + '">' +
      '<span class="tx"><b>' + esc(it.name) + (it.spec ? ' <span class="mini">' + esc(it.spec) + '</span>' : '') + '</b>' +
      '<span>재고 ' + fmt(st.qty) + ' ' + esc(it.unit || '개') + (it.barcode ? ' · ' + esc(it.barcode) : '') + '</span></span>' +
      '<span class="badge gray">선택</span></button>';
  }
  function ymdShort(d) {
    return String(d.getFullYear()).slice(2) + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  }
  function updatePlan() {
    var box = $('#plan');
    if (!box || flow.type !== 'out' || !flow.itemId) return;
    var qty = num($('#io-qty') ? $('#io-qty').value : 0);
    var it = itemById(flow.itemId);
    if (!it) return;
    var plan, short;
    if (flow.auto) {
      var r = fifoPlan(it.id, qty);
      plan = r.plan; short = r.short;
    } else {
      var l = store.get(flow.lotId);
      if (!l) { box.innerHTML = ''; return; }
      var take = Math.min(num(l.qty), qty);
      plan = [{ lot: l, take: take }];
      short = Math.max(0, qty - take);
    }
    var h = '<div class="plan"><div style="font-weight:800;color:var(--brand-dark);margin-bottom:4px">' +
      (flow.auto ? '🤖 선입선출 자동 배분' : '📌 고른 로트에서만') + ' <span class="badge">' + fmt(qty) + ' ' + esc(it.unit || '개') + '</span></div>';
    if (!qty) h += '<div class="pl">수량을 넣어 주세요.</div>';
    else if (!plan.length) h += '<div class="pl">뺄 로트가 없습니다.</div>';
    else h += plan.map(function (p) {
      return '<div class="pl"><span class="fr">📍 ' + esc(p.lot.loc || '-') + ' · ' + esc(p.lot.lotNo || '로트') +
        (p.lot.expiry ? ' · ' + esc(K.fmtDateShort(p.lot.expiry)) : '') + '</span><b>− ' + fmt(p.take) + '</b></div>';
    }).join('');
    if (short > 0) h += '<div class="pl" style="color:var(--danger);font-weight:800">재고가 ' + fmt(short) + '개 부족합니다</div>';
    h += '</div>';
    box.innerHTML = h;
  }
  function fifoPlan(itemId, qty) {
    var ls = stockLots(itemId).sort(lotSort);
    var remain = qty, plan = [];
    for (var i = 0; i < ls.length && remain > 0; i++) {
      var take = Math.min(num(ls[i].qty), remain);
      if (take > 0) { plan.push({ lot: ls[i], take: take }); remain -= take; }
    }
    return { plan: plan, short: remain };
  }

  function saveFlow() {
    var it = itemById(flow.itemId);
    if (!it) { toast('품목을 먼저 골라 주세요', true); return; }
    var t = flow.type;
    var qty = num($('#io-qty') ? $('#io-qty').value : 0);
    var memo = $('#io-memo') ? ($('#io-memo').value || '').trim() : '';
    if (qty <= 0) { toast('수량을 1 이상 넣어 주세요', true); return; }

    if (t === 'in' || t === 'return') {
      var lotNo = ($('#io-lot').value || '').trim();
      var exp = $('#io-exp').value || '';
      var zone = $('#io-zone').value || '';
      if (!zone) { toast('보관 구역을 골라 주세요 · 설정에서 구역을 추가할 수 있습니다', true); return; }
      var same = lotsOf(it.id).filter(function (l) {
        return (l.lotNo || '') === lotNo && (l.expiry || '') === exp && (l.loc || '') === zone;
      })[0];
      var lot = same || { k: 'lot', itemId: it.id, lotNo: lotNo, expiry: exp, loc: zone, qty: 0, createdAt: Date.now() };
      lot.qty = num(lot.qty) + qty;
      store.put(lot);
      addTx({ type: t, itemId: it.id, itemName: it.name, spec: it.spec || '', unit: it.unit || '개',
        lotId: lot.id, lotNo: lotNo, expiry: exp, qty: qty, toLoc: zone, memo: memo });
      var msg = (t === 'return' ? '반품 입고' : '입고') + ' ' + fmt(qty) + (it.unit || '개') + ' · ' + zone + ' · ' + (lotNo || '로트');
      afterSave(msg);
      return;
    }

    if (t === 'out') {
      var plan, short;
      if (flow.auto) { var r = fifoPlan(it.id, qty); plan = r.plan; short = r.short; }
      else {
        var l = store.get(flow.lotId);
        if (!l) { toast('로트를 골라 주세요', true); return; }
        var take = Math.min(num(l.qty), qty);
        plan = [{ lot: l, take: take }];
        short = qty - take;
      }
      if (short > 0) { toast('재고가 ' + fmt(short) + '개 부족합니다 · 수량을 줄여 주세요', true); return; }
      var kept = 0;
      plan.forEach(function (p) {
        var lo = store.get(p.lot.id);
        if (!lo) return;
        lo.qty = num(lo.qty) - p.take;
        store.put(lo);
        addTx({ type: 'out', itemId: it.id, itemName: it.name, spec: it.spec || '', unit: it.unit || '개',
          lotId: lo.id, lotNo: lo.lotNo, expiry: lo.expiry, qty: p.take, fromLoc: lo.loc, memo: memo });
        if (num(lo.qty) <= 0) kept++;
      });
      afterSave('출고 ' + fmt(qty) + (it.unit || '개') + ' · ' + (plan.length > 1 ? plan.length + '개 로트에서' : (plan[0].lot.loc || '')) + ' 차감');
      return;
    }

    /* 이동 */
    var from = store.get(flow.lotId);
    if (!from) { toast('옮길 로트를 골라 주세요', true); return; }
    var to = $('#io-to').value || '';
    if (!to) { toast('옮길 구역을 골라 주세요', true); return; }
    if (to === from.loc) { toast('지금 있는 구역과 같습니다', true); return; }
    var have = num(from.qty);
    if (qty > have) { toast('이 로트에는 ' + fmt(have) + '개만 있습니다', true); return; }
    var fromLoc = from.loc || '';
    if (qty === have) {
      from.loc = to;
      store.put(from);
      addTx({ type: 'move', itemId: it.id, itemName: it.name, spec: it.spec || '', unit: it.unit || '개',
        lotId: from.id, lotNo: from.lotNo, expiry: from.expiry, qty: qty, fromLoc: fromLoc, toLoc: to, memo: memo });
    } else {
      from.qty = have - qty;
      store.put(from);
      var nl = { k: 'lot', itemId: it.id, lotNo: from.lotNo, expiry: from.expiry, loc: to, qty: qty, createdAt: Date.now() };
      store.put(nl);
      addTx({ type: 'move', itemId: it.id, itemName: it.name, spec: it.spec || '', unit: it.unit || '개',
        lotId: nl.id, lotNo: from.lotNo, expiry: from.expiry, qty: qty, fromLoc: fromLoc, toLoc: to, memo: memo });
    }
    afterSave('이동 ' + fmt(qty) + (it.unit || '개') + ' · ' + (fromLoc || '-') + ' → ' + to);
  }
  function addTx(o) {
    o.k = 'tx';
    o.at = Date.now();
    o.by = userName();
    return store.put(o);
  }
  function afterSave(msg) {
    toast(msg);
    K.vibrate(60); K.beep(1180);
    render();
  }

  /* ══════════ 실사 ══════════ */
  function countHtml() {
    var ls = lots().filter(function (l) { return l.itemId; });
    if (ui.countItem) ls = ls.filter(function (l) { return l.itemId === ui.countItem; });
    if (ui.countZone !== 'all') ls = ls.filter(function (l) { return (l.loc || '') === ui.countZone; });
    ls = ls.filter(function (l) { return num(l.qty) !== 0; }).sort(function (a, b) {
      var ia = itemById(a.itemId), ib = itemById(b.itemId);
      var na = ia ? ia.name : '', nb = ib ? ib.name : '';
      if (na !== nb) return String(na).localeCompare(String(nb), 'ko');
      return lotSort(a, b);
    });
    var h = '<div class="fsort" style="justify-content:space-between">' +
      '<span class="mini">실제 수량을 넣으면 차이를 계산합니다</span>' +
      '<select id="count-zone" aria-label="실사 구역">' + zoneOptions(ui.countZone, '전체 구역') + '</select></div>';
    if (ui.countItem) {
      var ci = itemById(ui.countItem);
      h += '<p class="mini" style="margin:0 2px 8px">품목: <b>' + esc(ci ? ci.name : '') + '</b> · <button class="btn gray sm" type="button" data-act="count-item-clear">전체 품목</button></p>';
    }
    if (!ls.length) {
      h += '<div class="empty"><span class="em">✅</span>실사할 재고가 없습니다.<br>입고를 먼저 해 주세요.</div>';
      return h;
    }
    h += '<div class="card" style="margin:0 0 10px"><div class="crow" style="border-bottom:1px solid var(--line);padding-top:0">' +
      '<div class="nm" style="font-size:11.5px;font-weight:800;color:var(--muted)">품목 · 로트</div>' +
      '<div style="font-size:11.5px;font-weight:800;color:var(--muted);text-align:center">실제 수량</div>' +
      '<div style="font-size:11.5px;font-weight:800;color:var(--muted);text-align:right">차이</div></div>';
    var lastItem = '';
    ls.forEach(function (l) {
      var it = itemById(l.itemId);
      if (!it) return;
      if (it.name !== lastItem) {
        h += '<div class="sec-title" style="margin:8px 0 2px">' + esc(it.name) + (it.spec ? ' <span class="mini">' + esc(it.spec) + '</span>' : '') + '</div>';
        lastItem = it.name;
      }
      h += '<div class="crow"><div class="nm"><b>' + esc(l.lotNo || '로트') + ' · ' + esc(l.loc || '위치 없음') + '</b>' +
        '<span>' + (l.expiry ? '소비기한 ' + esc(l.expiry) : '소비기한 없음') + ' · 장부 ' + fmt(num(l.qty)) + '</span></div>' +
        '<input type="number" inputmode="decimal" step="any" data-lot="' + esc(l.id) + '" data-cur="' + num(l.qty) + '" placeholder="' + num(l.qty) + '">' +
        '<div class="df" id="df-' + esc(l.id) + '"></div></div>';
    });
    h += '</div>';
    h += '<div class="row"><button class="btn gray" type="button" data-act="count-clear">입력 지우기</button>' +
      '<button class="btn" type="button" data-act="count-apply">차이 반영</button></div>' +
      '<p class="note">비워 둔 칸은 그대로 둡니다. 차이가 있는 로트만 재고조정 기록이 남습니다.</p>';
    return h;
  }
  function updateCountDiff() {
    var n = 0;
    $$('input[data-lot]').forEach(function (inp) {
      var id = inp.getAttribute('data-lot');
      var cur = num(inp.getAttribute('data-cur'));
      var out = $('#df-' + id);
      if (!out) return;
      if (inp.value === '') { out.className = 'df'; out.textContent = ''; return; }
      var v = num(inp.value), d = v - cur;
      out.className = 'df' + (d > 0 ? ' plus' : (d < 0 ? ' minus' : ''));
      out.textContent = d > 0 ? '+' + fmt(d) : (d < 0 ? fmt(d) : '0');
      if (d !== 0) n++;
    });
    var b = document.querySelector('[data-act="count-apply"]');
    if (b) b.textContent = n ? '차이 ' + n + '건 반영' : '차이 반영';
  }
  function applyCount() {
    var rows = [];
    $$('input[data-lot]').forEach(function (inp) {
      if (inp.value === '') return;
      var id = inp.getAttribute('data-lot');
      var lot = store.get(id);
      if (!lot) return;
      var cur = num(lot.qty), v = num(inp.value), d = v - cur;
      if (d !== 0) rows.push({ lot: lot, cur: cur, v: v, d: d });
    });
    if (!rows.length) { toast('차이가 있는 칸이 없습니다'); return; }
    if (!confirm('재고 ' + rows.length + '건을 실제 수량으로 맞출까요?\n차이만큼 재고조정 기록이 남습니다.')) return;
    rows.forEach(function (r) {
      var it = itemById(r.lot.itemId);
      r.lot.qty = r.v;
      store.put(r.lot);
      addTx({ type: 'adjust', itemId: r.lot.itemId, itemName: it ? it.name : '', spec: it ? (it.spec || '') : '', unit: it ? (it.unit || '개') : '개',
        lotId: r.lot.id, lotNo: r.lot.lotNo, expiry: r.lot.expiry, qty: r.d, fromLoc: r.lot.loc, memo: '재고 실사 (' + fmt(r.cur) + ' → ' + fmt(r.v) + ')' });
    });
    toast('재고 ' + rows.length + '건을 반영했습니다');
    render();
  }

  /* ══════════ 기록 ══════════ */
  function histList() {
    var now = Date.now();
    var span = ui.hist === 'all' ? 0 : (ui.hist === 'today' ? 1 : Number(ui.hist) || 0);
    var from = 0;
    if (span) {
      var d = new Date(); d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (span - 1));
      from = d.getTime();
    }
    return txs().filter(function (t) {
      if (from && (t.at || 0) < from) return false;
      if (ui.htype !== 'all' && t.type !== ui.htype) return false;
      return true;
    }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  }
  function histRow(t, compact) {
    var ty = TYPES[t.type] || { label: t.type, icon: '•', cls: '' };
    var unit = t.unit || '개';
    var sign = (t.type === 'out') ? '−' : (t.type === 'cancel' ? '' : '+');
    if (t.type === 'move') sign = '';
    if (t.type === 'adjust') sign = num(t.qty) > 0 ? '+' : '−';
    var qtyTxt = t.type === 'move' ? fmt(num(t.qty)) + unit : (sign + fmt(Math.abs(num(t.qty))) + unit);
    if (t.type === 'cancel') qtyTxt = '취소';
    var sub = [];
    if (t.lotNo) sub.push(t.lotNo);
    if (t.type === 'move') sub.push((t.fromLoc || '-') + ' → ' + (t.toLoc || '-'));
    else if (t.toLoc) sub.push(t.toLoc);
    else if (t.fromLoc) sub.push(t.fromLoc);
    if (t.memo) sub.push(t.memo);
    sub.push((t.by || '') + ' · ' + fmtTime(t.at));
    var h = '<div class="hrow ' + ty.cls + (t.cancelled ? ' cancel' : '') + '">' +
      '<div class="ic">' + ty.icon + '</div>' +
      '<div class="tx"><b>' + esc(t.itemName || '-') + (t.spec ? ' <span class="mini">' + esc(t.spec) + '</span>' : '') +
      (t.cancelled ? ' <span class="badge gray">취소됨</span>' : '') + '</b>' +
      '<span>' + esc(sub.filter(Boolean).join(' · ')) + '</span></div>' +
      '<div class="rt"><b style="color:' + (t.type === 'out' ? 'var(--danger)' : (t.type === 'move' ? 'var(--blue)' : 'var(--brand-dark)')) + '">' + esc(qtyTxt) + '</b>';
    if (!compact && !t.cancelled && t.type !== 'cancel') {
      h += '<button class="btn gray sm" type="button" data-act="cancel-tx" data-id="' + esc(t.id) + '" style="height:28px;font-size:11.5px;margin-top:3px">취소</button>';
    }
    h += '</div></div>';
    return h;
  }
  function histHtml() {
    var list = histList();
    var h = '<div class="filters"><div class="frow">' +
      hchip('today', '오늘') + hchip('7', '7일') + hchip('30', '30일') + hchip('all', '전체') + '</div></div>';
    h += '<div class="filters"><div class="frow">' +
      tchip('all', '전체') + tchip('in', '입고') + tchip('out', '출고') + tchip('move', '이동') + tchip('return', '반품') + tchip('adjust', '조정') + tchip('cancel', '취소') +
      '</div></div>';
    h += '<div class="fsort"><span class="n">' + fmt(list.length) + '건</span>' +
      '<span style="display:flex;gap:6px"><button class="btn gray sm" type="button" data-act="csv-hist">CSV</button>' +
      '<button class="btn gray sm" type="button" data-act="print-hist">A4 인쇄</button></span></div>';
    if (!list.length) h += '<div class="empty"><span class="em">🧾</span>이 기간에 기록이 없습니다.</div>';
    else h += '<div class="card" style="padding:4px 14px">' + list.map(function (t) { return histRow(t); }).join('') + '</div>';
    return h;
  }
  function hchip(k, label) {
    return '<button class="fchip' + (ui.hist === k ? ' on' : '') + '" type="button" data-act="hist-range" data-id="' + k + '">' + label + '</button>';
  }
  function tchip(k, label) {
    return '<button class="fchip' + (ui.htype === k ? ' on' : '') + '" type="button" data-act="hist-type" data-id="' + k + '">' + label + '</button>';
  }

  /* 거래 취소(되돌리기) */
  function cancelTx(id) {
    var t = store.get(id);
    if (!t || t.k !== 'tx') return;
    if (t.cancelled) { toast('이미 취소된 기록입니다'); return; }
    if (!confirm('이 ' + (TYPES[t.type] || {}).label + ' 기록을 취소하고 재고를 되돌릴까요?')) return;
    var ok = true, msg = '';
    if (t.type === 'in' || t.type === 'return') {
      var l = store.get(t.lotId);
      if (l) {
        if (num(l.qty) < num(t.qty)) { ok = false; msg = '이미 출고되어 되돌릴 수 없습니다 (남은 재고 ' + fmt(num(l.qty)) + ')'; }
        else { l.qty = num(l.qty) - num(t.qty); store.put(l); }
      }
    } else if (t.type === 'out') {
      var l2 = store.get(t.lotId);
      if (l2) { l2.qty = num(l2.qty) + num(t.qty); store.put(l2); }
      else {
        var nl = { k: 'lot', itemId: t.itemId, lotNo: t.lotNo, expiry: t.expiry, loc: t.fromLoc || '', qty: num(t.qty), createdAt: Date.now() };
        store.put(nl);
      }
    } else if (t.type === 'move') {
      var l3 = store.get(t.lotId);
      if (l3) {
        if (num(l3.qty) < num(t.qty)) { ok = false; msg = '옮긴 재고가 이미 빠져나가 되돌릴 수 없습니다'; }
        else { l3.qty = num(l3.qty) - num(t.qty); store.put(l3); }
        if (ok) {
          var back = lots().filter(function (x) {
            return x.itemId === t.itemId && (x.lotNo || '') === (t.lotNo || '') && (x.expiry || '') === (t.expiry || '') && (x.loc || '') === (t.fromLoc || '');
          })[0];
          if (back) { back.qty = num(back.qty) + num(t.qty); store.put(back); }
          else store.put({ k: 'lot', itemId: t.itemId, lotNo: t.lotNo, expiry: t.expiry, loc: t.fromLoc || '', qty: num(t.qty), createdAt: Date.now() });
        }
      }
    } else if (t.type === 'adjust') {
      var l4 = store.get(t.lotId);
      if (l4) { l4.qty = num(l4.qty) - num(t.qty); store.put(l4); }
    }
    if (!ok) { toast(msg, true); return; }
    t.cancelled = true;
    store.put(t);
    addTx({ type: 'cancel', itemId: t.itemId, itemName: t.itemName, spec: t.spec, unit: t.unit, lotId: t.lotId, lotNo: t.lotNo,
      expiry: t.expiry, qty: 0, memo: '취소: ' + (TYPES[t.type] || {}).label + ' ' + fmt(num(t.qty)) + (t.unit || '개'), cancelOf: t.id });
    toast('기록을 취소하고 재고를 되돌렸습니다');
    render();
  }

  /* ══════════ 설정 · 구역 · 불러오기 ══════════ */
  function openSettings() {
    var h = '';
    h += '<div class="card" style="margin:0 0 10px"><h2>☁️ 구글 시트 동기화</h2>' +
      '<p class="sub" id="set-sync-state">자료는 암호화해 시트에 올라갑니다. 다른 기기에서도 같은 자료가 열립니다.</p>' +
      '<div class="row"><button class="btn soft" type="button" data-act="sync-now">지금 동기화</button>' +
      '<button class="btn gray" type="button" data-act="pull-now">시트에서 새로 받기</button></div></div>';
    h += '<div class="card" style="margin:0 0 10px"><h2>🔑 자료 비밀번호</h2>' +
      '<p class="sub">직원이 다른 기기에서 처음 열 때 한 번 필요합니다. 이 화면은 포털 로그인으로 열린 상태에서만 보입니다.</p>' +
      '<div class="row"><button class="btn soft" type="button" data-act="show-pw">비밀번호 보기</button>' +
      '<button class="btn gray" type="button" data-act="copy-pw">복사</button></div>' +
      '<p class="note" id="set-pw-out"></p></div>';
    h += '<div class="card" style="margin:0 0 10px"><h2>📍 창고 구역</h2>' +
      '<p class="sub">냉동·냉장·상온 구역을 자유롭게 만들고 이름을 바꿀 수 있습니다.</p>' +
      '<div id="loc-list">' + locManageHtml() + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:8px"><input class="inp" id="loc-new" type="text" placeholder="예: 냉동-A2">' +
      '<button class="btn" type="button" data-act="add-loc" style="min-width:72px">추가</button></div></div>';
    h += '<div class="card" style="margin:0 0 10px"><h2>📦 품목 관리</h2>' +
      '<p class="sub">품목 ' + items().length + '개 · 재고 로트 ' + lots().filter(function (l) { return num(l.qty) !== 0; }).length + '개</p>' +
      '<div class="row"><button class="btn soft" type="button" data-act="new-item">＋ 새 품목</button>' +
      '<button class="btn gray" type="button" data-act="open-import">원물·단가표에서 불러오기</button></div></div>';
    h += '<div class="card" style="margin:0 0 10px"><h2>📤 내려받기</h2>' +
      '<div class="row"><button class="btn gray" type="button" data-act="csv-stock">재고 현황 CSV</button>' +
      '<button class="btn gray" type="button" data-act="csv-hist">입출고 내역 CSV</button></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn gray" type="button" data-act="print-stock">재고 현황 A4 인쇄</button>' +
      '<button class="btn gray" type="button" data-act="print-hist">입출고 내역 A4 인쇄</button></div></div>';
    h += '<p class="note">창고·재고 자료는 이 기기에서 AES-256-GCM 으로 잠가 두고, 구글 시트에는 암호문만 올라갑니다.</p>';
    sheetOpen('설정', h, '');
  }
  function locManageHtml() {
    var ls = locs();
    if (!ls.length) return '<p class="note">구역이 없습니다. 아래에서 추가해 주세요.</p>';
    return ls.map(function (n) {
      var l = all().filter(function (x) { return x.k === 'loc' && x.name === n; })[0];
      var used = lots().filter(function (x) { return x.loc === n && num(x.qty) !== 0; }).length;
      return '<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">' +
        '<input class="inp" type="text" value="' + esc(n) + '" data-loc-edit="' + esc(l ? l.id : '') + '" style="height:38px">' +
        '<span class="mini" style="white-space:nowrap">' + used + '로트</span>' +
        '<button class="btn danger sm" type="button" data-act="del-loc" data-id="' + esc(l ? l.id : '') + '" style="flex:0 0 auto">삭제</button></div>';
    }).join('');
  }
  function openImport() {
    var h = '<p class="sub">엑셀에서 <b>품목명·규격·바코드·보관구역·소비기한·수량·안전재고</b> 순서로 복사해 붙여넣으면 한 번에 등록됩니다. 머리글 줄이 있어도 됩니다.</p>' +
      '<div class="field"><label class="lbl" for="imp-text">붙여넣기 (탭 또는 쉼표 구분)</label>' +
      '<textarea class="inp" id="imp-text" style="min-height:150px" placeholder="품목명\t규격\t바코드\t보관구역\t소비기한\t수량\t안전재고&#10;조미쥐치포\t1kg\t8801234567890\t냉동-A1\t2027-05-01\t30\t10"></textarea></div>' +
      '<div class="row"><button class="btn soft" type="button" data-act="imp-sample">예시 5개 채우기</button>' +
      '<button class="btn gray" type="button" data-act="imp-file">파일(CSV·TXT) 고르기</button></div>' +
      '<input type="file" id="imp-file" accept=".csv,.txt,text/csv,text/plain" hidden>' +
      '<p class="note">같은 이름·규격의 품목이 이미 있으면 새로 만들지 않고 그 품목에 연결합니다. 수량이 있으면 입고 기록이 함께 남습니다.</p>';
    sheetOpen('품목 불러오기', h, '<button class="btn" type="button" data-act="imp-run">등록하기</button>');
  }
  var SAMPLE_ROWS = [
    ['조미쥐치포', '1kg', '8801234567890', '냉동-A1', '2027-05-01', '30', '10'],
    ['백진미채', '500g', '8801234567891', '냉동-A1', '2027-02-10', '18', '10'],
    ['바베큐오징어', '500g', '8801234567892', '냉동-A2', '2026-12-28', '8', '10'],
    ['왕꽃새우', '1kg', '8801234567893', '냉동-A2', '2027-08-15', '12', '5'],
    ['볶음땅콩', '1kg', '8801234567894', '상온-C1', '2027-04-30', '24', '8']
  ];
  function sampleText() {
    return SAMPLE_ROWS.map(function (r) { return r.join('\t'); }).join('\n');
  }
  function runImport() {
    var txt = ($('#imp-text').value || '').trim();
    if (!txt) { toast('붙여넣은 내용이 없습니다', true); return; }
    var lines = txt.split(/\r?\n/).filter(function (s) { return s.trim(); });
    var made = 0, lotsMade = 0, skipped = 0;
    var first = lines[0];
    if (/품목명|name|품명/i.test(first) && !/\d{4}-\d{2}-\d{2}/.test(first)) lines.shift();
    lines.forEach(function (line) {
      var c = line.split(line.indexOf('\t') >= 0 ? '\t' : ',');
      c = c.map(function (x) { return String(x == null ? '' : x).replace(/^"|"$/g, '').trim(); });
      var name = c[0];
      if (!name) { skipped++; return; }
      var spec = c[1] || '', barcode = (c[2] || '').replace(/\s+/g, ''), zone = c[3] || '';
      var exp = c[4] ? K.parseShort(c[4]) || c[4] : '';
      var qty = num(c[5]), safety = num(c[6]);
      var it = items().filter(function (x) {
        if (barcode && x.barcode === barcode) return true;
        return String(x.name) === name && String(x.spec || '') === spec;
      })[0];
      if (!it) {
        it = { k: 'item', name: name, spec: spec, barcode: barcode, category: '', unit: '개', safety: safety,
          locDefault: zone, aliases: '', memo: '', createdAt: Date.now() };
        store.put(it);
        made++;
      }
      if (qty > 0) {
        var lot = { k: 'lot', itemId: it.id, lotNo: '불러오기', expiry: exp, loc: zone || it.locDefault || '', qty: qty, createdAt: Date.now() };
        store.put(lot);
        addTx({ type: 'in', itemId: it.id, itemName: it.name, spec: it.spec || '', unit: it.unit || '개',
          lotId: lot.id, lotNo: lot.lotNo, expiry: exp, qty: qty, toLoc: lot.loc, memo: '불러오기' });
        lotsMade++;
      }
    });
    sheetClose(); render();
    toast('품목 ' + made + '개 · 재고 ' + lotsMade + '건을 등록했습니다' + (skipped ? ' (' + skipped + '줄 건너뜀)' : ''));
  }

  /* ══════════ CSV · 인쇄 ══════════ */
  function csvStock() {
    var rows = [['품목명', '규격', '바코드', '분류', '단위', '총재고', '안전재고', '상태', '로트수', '가장임박', '보관구역']];
    items().forEach(function (it) {
      var st = statusOf(it);
      var zones = {};
      stockLots(it.id).forEach(function (l) { if (l.loc) zones[l.loc] = 1; });
      rows.push([it.name, it.spec || '', it.barcode || '', it.category || '', it.unit || '개', st.qty, num(it.safety),
        st.expired ? '만료' : (st.soon ? '임박' : (st.low ? '부족' : '정상')), st.lots, minExp(it.id) || '', Object.keys(zones).join(' ')]);
    });
    K.download('창고재고현황_' + K.todayIso() + '.csv', K.csvText(rows), 'text/csv;charset=utf-8');
    toast('재고 현황 CSV를 내려받았습니다');
  }
  function csvHist() {
    var rows = [['일시', '유형', '품목', '규격', '수량', '단위', '로트', '소비기한', '구역', '이동전', '이동후', '작업자', '메모', '상태']];
    histList().slice().reverse().forEach(function (t) {
      var d = new Date(t.at || 0);
      rows.push([d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + ' ' +
        ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2),
        (TYPES[t.type] || {}).label || t.type, t.itemName || '', t.spec || '', num(t.qty), t.unit || '개', t.lotNo || '',
        t.expiry || '', t.toLoc || t.fromLoc || '', t.fromLoc || '', t.toLoc || '', t.by || '', t.memo || '',
        t.cancelled ? '취소됨' : '']);
    });
    K.download('창고입출고_' + K.todayIso() + '.csv', K.csvText(rows), 'text/csv;charset=utf-8');
    toast('입출고 내역 CSV를 내려받았습니다');
  }
  function printStock() {
    var rows = '';
    items().forEach(function (it, i) {
      var st = statusOf(it);
      var zones = {};
      stockLots(it.id).forEach(function (l) { if (l.loc) zones[l.loc] = 1; });
      rows += '<tr><td>' + (i + 1) + '</td><td>' + esc(it.name) + '</td><td>' + esc(it.spec || '') + '</td>' +
        '<td class="num">' + fmt(st.qty) + '</td><td>' + esc(it.unit || '개') + '</td><td class="num">' + (num(it.safety) ? fmt(num(it.safety)) : '') + '</td>' +
        '<td>' + esc(Object.keys(zones).join(' ')) + '</td><td class="num">' + (minExp(it.id) || '') + '</td>' +
        '<td>' + (st.expired ? '만료' : (st.soon ? '임박' : (st.low ? '부족' : '정상'))) + '</td></tr>';
    });
    var h = '<div class="pdoc"><h1>창 고 재 고 현 황 표</h1>' +
      '<div class="pmeta"><span>(주)경덕농수산</span><span>' + esc(K.fmtDateKo(K.todayIso())) + ' 기준</span></div>' +
      '<table><thead><tr><th>No</th><th>품목명</th><th>규격</th><th>재고</th><th>단위</th><th>안전재고</th><th>보관구역</th><th>소비기한</th><th>상태</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="9" style="text-align:center">등록된 품목이 없습니다</td></tr>') + '</tbody></table>' +
      '<div class="pfoot"><span>품목 ' + items().length + '개</span><span class="sg">확인 <b></b> (인)</span></div></div>';
    K.printHTML(h);
  }
  function printHist() {
    var list = histList().slice().reverse();
    var rows = list.map(function (t) {
      var d = new Date(t.at || 0);
      var ty = TYPES[t.type] || {};
      return '<tr><td>' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + '</td>' +
        '<td>' + esc(ty.label || t.type) + '</td><td>' + esc(t.itemName || '') + '</td><td>' + esc(t.spec || '') + '</td>' +
        '<td class="num">' + fmt(num(t.qty)) + '</td><td>' + esc(t.unit || '개') + '</td><td>' + esc(t.lotNo || '') + '</td>' +
        '<td>' + esc(t.toLoc || t.fromLoc || '') + '</td><td>' + esc(t.by || '') + '</td><td>' + esc(t.memo || '') + (t.cancelled ? ' (취소)' : '') + '</td></tr>';
    }).join('');
    var h = '<div class="pdoc"><h1>창 고 입 출 고 내 역</h1>' +
      '<div class="pmeta"><span>(주)경덕농수산</span><span>' + esc(histRangeText()) + ' · ' + list.length + '건</span></div>' +
      '<table><thead><tr><th>일시</th><th>구분</th><th>품목</th><th>규격</th><th>수량</th><th>단위</th><th>로트</th><th>구역</th><th>작업자</th><th>메모</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="10" style="text-align:center">기록이 없습니다</td></tr>') + '</tbody></table>' +
      '<div class="pfoot"><span>' + esc(K.fmtDateKo(K.todayIso())) + '</span><span class="sg">확인 <b></b> (인)</span></div></div>';
    K.printHTML(h);
  }
  function histRangeText() {
    if (ui.hist === 'today') return '오늘';
    if (ui.hist === 'all') return '전체';
    return '최근 ' + ui.hist + '일';
  }

  /* ══════════ 바코드 스캔 ══════════ */
  var SC = { open: false, stream: null, raf: null, detector: null, engine: null, busy: false, last: '', lastAt: 0, cb: null, zx: null, canvas: null, torch: false, fails: 0 };

  function bcFormats() {
    return ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf'];
  }
  function bcEnsureZX() {
    if (window.ZXing && window.ZXing.MultiFormatReader) return Promise.resolve(true);
    if (SC.zx) return SC.zx;
    SC.zx = new Promise(function (res) {
      var s = document.createElement('script');
      s.src = 'vendor/zxing.min.js'; s.async = true;
      s.onload = function () { SC.zx = null; res(!!(window.ZXing && window.ZXing.MultiFormatReader)); };
      s.onerror = function () { SC.zx = null; res(false); };
      document.head.appendChild(s);
    });
    return SC.zx;
  }
  function bcReader() {
    var Z = window.ZXing;
    if (!Z || !Z.MultiFormatReader) return null;
    if (SC.reader) return SC.reader;
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A,
      Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.ITF]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    var r = new Z.MultiFormatReader();
    r.setHints(hints);
    SC.reader = r; SC.hints = hints;
    return r;
  }
  function bcDecodeCanvas(cv) {
    var Z = window.ZXing, r = bcReader();
    if (!Z || !r || !cv) return '';
    try {
      var lum = new Z.HTMLCanvasElementLuminanceSource(cv);
      var bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(lum));
      var res = r.decode(bmp, SC.hints);
      return res ? String(res.getText() || '').replace(/\s+/g, '') : '';
    } catch (e) { return ''; }
  }
  function bcDecodeVideo(v) {
    if (!v || !v.videoWidth) return '';
    if (!SC.canvas) SC.canvas = document.createElement('canvas');
    var cv = SC.canvas, max = 1000;
    var scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    var cw = Math.round(v.videoWidth * scale), ch = Math.round(v.videoHeight * scale);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    try { ctx.drawImage(v, 0, 0, cw, ch); } catch (e) { return ''; }
    return bcDecodeCanvas(cv);
  }
  function bcStart() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      bcFail('이 주소에서는 카메라를 열 수 없습니다. 사진으로 읽거나 번호를 직접 넣어 주세요.');
      return;
    }
    SC.detector = null; SC.engine = null;
    var tries = [
      { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, advanced: [{ focusMode: 'continuous' }] } },
      { audio: false, video: { facingMode: { ideal: 'environment' } } },
      { audio: false, video: true }
    ];
    var i = 0;
    function next(err) {
      if (i >= tries.length) { bcFail(errText(err)); return; }
      var p;
      try { p = navigator.mediaDevices.getUserMedia(tries[i++]); } catch (e) { return next(e); }
      Promise.resolve(p).then(function (st) { attach(st); }, next);
    }
    next();
  }
  function attach(stream) {
    SC.stream = stream;
    var v = $('#scan-video');
    try { v.srcObject = stream; } catch (e) {}
    var pp = v.play(); if (pp && pp.catch) pp.catch(function () {});
    $('#scan-stage').classList.remove('off');
    $('#scan-msg').textContent = '바코드를 네모 안에 맞춰 주세요.';
    tryTorch(stream);
    loop();
  }
  function tryTorch(stream) {
    var b = $('#scan-torch'), cap = null;
    SC.track = null;
    try { SC.track = stream.getVideoTracks()[0]; } catch (e) {}
    try { cap = SC.track && SC.track.getCapabilities ? SC.track.getCapabilities() : null; } catch (e) {}
    if (b) b.style.display = (cap && cap.torch) ? 'inline-flex' : 'none';
  }
  function loop() {
    if (!SC.open || !SC.stream) return;
    SC.raf = requestAnimationFrame(tick);
    function tick(ts) {
      if (!SC.open || !SC.stream) return;
      SC.raf = requestAnimationFrame(tick);
      if (SC.busy) return;
      var now = ts || Date.now();
      if (now - SC.lastAt < 260) return;
      var v = $('#scan-video');
      if (!v || v.readyState < 2 || !v.videoWidth) return;
      SC.busy = true;
      if (SC.engine === 'zx') {
        var code = bcDecodeVideo(v);
        SC.busy = false;
        if (code) hit(code);
        return;
      }
      if (!SC.detector) {
        SC.busy = false;
        useNativeOrZX();
        return;
      }
      var p;
      try { p = SC.detector.detect(v); } catch (e) { SC.busy = false; fallbackZX(); return; }
      Promise.resolve(p).then(function (list) {
        SC.busy = false;
        if (!SC.open) return;
        if (list && list.length) {
          var c = String(list[0].rawValue == null ? '' : list[0].rawValue).replace(/\s+/g, '');
          if (c) { SC.fails = 0; hit(c); }
        } else {
          SC.fails++;
          if (SC.fails > 25) fallbackZX();
        }
      }, function () { SC.busy = false; fallbackZX(); });
    }
  }
  function useNativeOrZX() {
    if ('BarcodeDetector' in window) {
      try {
        SC.detector = new window.BarcodeDetector({ formats: bcFormats() });
        SC.engine = 'native';
        return;
      } catch (e) {
        try { SC.detector = new window.BarcodeDetector(); SC.engine = 'native'; return; } catch (e2) {}
      }
    }
    fallbackZX();
  }
  function fallbackZX() {
    if (SC.zxTried) return;
    SC.zxTried = true;
    $('#scan-pill').textContent = '내장 인식기로 읽는 중';
    bcEnsureZX().then(function (ok) {
      if (!ok) { bcFail('바코드 인식기를 불러오지 못했습니다. 사진으로 읽거나 번호를 직접 넣어 주세요.'); return; }
      SC.detector = null; SC.engine = 'zx'; SC.fails = 0;
      $('#scan-pill').textContent = '내장 인식기 사용';
      loop();
    });
  }
  function bcFail(msg) {
    $('#scan-stage').classList.add('off');
    $('#scan-fb').textContent = msg;
    if (SC.stream) { try { SC.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} SC.stream = null; }
  }
  function errText(e) {
    var n = (e && e.name) || '';
    if (n === 'NotAllowedError' || n === 'SecurityError') return '카메라 권한이 막혀 있습니다. 자물쇠(설정)에서 카메라를 허용하거나 사진으로 읽어 주세요.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return '카메라를 찾지 못했습니다. 사진으로 읽거나 번호를 직접 넣어 주세요.';
    return '카메라를 열지 못했습니다. 사진으로 읽거나 번호를 직접 넣어 주세요.';
  }
  function openScan(cb) {
    SC.cb = cb; SC.open = true; SC.zxTried = false; SC.fails = 0; SC.last = '';
    $('#scan-mask').hidden = false;
    $('#scan-stage').classList.remove('off');
    $('#scan-fb').textContent = '카메라를 켜는 중…';
    $('#scan-msg').textContent = '바코드를 네모 안에 맞춰 주세요.';
    $('#scan-pill').textContent = '';
    bcStart();
  }
  function closeScan() {
    SC.open = false;
    if (SC.raf) { cancelAnimationFrame(SC.raf); SC.raf = null; }
    if (SC.stream) { try { SC.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} SC.stream = null; }
    var v = $('#scan-video'); try { v.pause(); v.srcObject = null; } catch (e) {}
    $('#scan-mask').hidden = true;
  }
  function hit(code) {
    var now = Date.now();
    if (code === SC.last && now - SC.lastAt < 1800) return;
    SC.last = code; SC.lastAt = now;
    K.beep(1320); K.vibrate(60);
    var cb = SC.cb;
    closeScan();
    if (cb) cb(code);
  }
  function findItemByCode(code) {
    var c = String(code || '').replace(/\s+/g, '');
    if (!c) return null;
    var list = items();
    for (var i = 0; i < list.length; i++) {
      var b = String(list[i].barcode || '').replace(/\s+/g, '');
      if (!b) continue;
      if (b === c) return list[i];
      if (c.length === 12 && '0' + c === b) return list[i];
      if (b.length === 12 && '0' + b === c) return list[i];
      if (c.length === 13 && c.charAt(0) === '0' && c.slice(1) === b) return list[i];
    }
    return null;
  }
  function scanForItem() {
    openScan(function (code) {
      var it = findItemByCode(code);
      if (it) { openItem(it.id); return; }
      toast('등록되지 않은 바코드입니다 · ' + code, true);
      if (confirm('이 바코드로 새 품목을 등록할까요?\n바코드: ' + code)) {
        tab = 'stock'; render();
        editItem(null);
        setTimeout(function () { var b = $('#ei-barcode'); if (b) b.value = code; var n = $('#ei-name'); if (n) n.focus(); }, 80);
      }
    });
  }
  function scanForFlow() {
    openScan(function (code) {
      var it = findItemByCode(code);
      if (it) { flow.itemId = it.id; flow.lotId = ''; flow.auto = true; tab = 'io'; render(); return; }
      toast('등록되지 않은 바코드입니다 · ' + code, true);
    });
  }

  /* ══════════ 🏷️ 라벨 촬영 (ML Kit · 무료 OCR) ══════════
     기존 📷 바코드 스캔과 별도 — 흰색 스티커 라벨을 찍어 품명·규격(용량)·소비기한·원산지·바코드를 읽는다. */
  function labelNormName(s) { return String(s || '').replace(/\s+/g, '').replace(/[()\[\]{}·,.\-_\/]/g, '').toLowerCase(); }
  function labelFindExisting(o) {
    if (!o) return null;
    var code = String(o.barcode || '').replace(/\s+/g, '');
    if (code.length >= 8) { var byBc = findItemByCode(code); if (byBc) return byBc; }
    var nm = labelNormName(o.name || '');
    if (nm.length >= 2) {
      var list = items();
      for (var i = 0; i < list.length; i++) { if (labelNormName(list[i].name) === nm) return list[i]; }
      for (var j = 0; j < list.length; j++) {
        var a = labelNormName(list[j].name);
        if (a.length >= 3 && (a.indexOf(nm) >= 0 || nm.indexOf(a) >= 0)) return list[j];
      }
    }
    return null;
  }
  function labelMatchOpt(o) {
    var it = labelFindExisting(o);
    if (!it) return null;
    return { name: it.name, label: '기존 품목과 일치: ' + it.name + (it.spec ? ' (' + it.spec + ')' : '') };
  }
  function labelApplyToEditForm(o) {
    if (!o) return;
    var f = function (id, v) { var el = $('#' + id); if (el && v != null && v !== '') el.value = v; };
    f('ei-name', o.name); f('ei-spec', o.capacity); f('ei-barcode', o.barcode);
    f('ei-origin', o.origin); f('ei-exp', o.expiry);
    var al = $('#ei-alias');
    if (al && !al.value && o.productName && o.productName !== o.name) al.value = o.productName;
    toast('라벨에서 읽은 값으로 채웠습니다 · 확인하고 저장하세요');
  }
  function labelScanEdit() {
    KdwLabelScan.scan({ match: labelMatchOpt }, function (o) {
      if (!o) return;
      labelApplyToEditForm(o);
    });
  }
  function labelScanItem() {
    KdwLabelScan.scan({ match: labelMatchOpt }, function (o) {
      if (!o) return;
      var it = labelFindExisting(o);
      if (it) { openItem(it.id); toast('🏷️ 기존 품목과 일치합니다 · ' + it.name); return; }
      editItem(null);
      labelApplyToEditForm(o);
    });
  }
  function labelScanFlow() {
    KdwLabelScan.scan({ match: labelMatchOpt }, function (o) {
      if (!o) return;
      var it = labelFindExisting(o);
      if (it) {
        flow.itemId = it.id; flow.lotId = ''; flow.auto = true;
        flow.prefillExp = o.expiry || it.expiry || '';
        tab = 'io'; render();
        toast('🏷️ ' + it.name + ' 선택' + (o.expiry ? ' · 소비기한 ' + o.expiry : ''));
        return;
      }
      toast('라벨과 맞는 품목이 없습니다 · 새 품목으로 등록해 주세요', true);
      editItem(null);
      labelApplyToEditForm(o);
    });
  }

  /* ══════════ 시트(모달) ══════════ */
  function sheetOpen(title, body, foot) {
    $('#sheet-title').textContent = title || '';
    $('#sheet-body').innerHTML = body || '';
    var f = $('#sheet-foot');
    if (foot) { f.innerHTML = foot; f.hidden = false; } else { f.innerHTML = ''; f.hidden = true; }
    $('#sheet-mask').hidden = false;
    $('#sheet-body').scrollTop = 0;
  }
  function sheetClose() { $('#sheet-mask').hidden = true; }

  /* ══════════ 이벤트 ══════════ */
  document.addEventListener('click', function (e) {
    var nav = e.target.closest('#nav button');
    if (nav) { go(nav.getAttribute('data-tab')); return; }
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (act === 'go') { go(id); return; }
    if (act === 'quick') {
      if (id === 'count') { ui.countItem = ''; go('count'); return; }
      flow.type = id; flow.itemId = ''; flow.lotId = ''; flow.auto = true; flow.prefillExp = ''; go('io'); return;
    }
    if (act === 'st') { ui.st = id; render(); return; }
    if (act === 'hist-range') { ui.hist = id; render(); return; }
    if (act === 'hist-type') { ui.htype = id; render(); return; }
    if (act === 'open-item') { openItem(id); return; }
    if (act === 'new-item') { editItem(null); return; }
    if (act === 'edit-item') { sheetClose(); editItem(id); return; }
    if (act === 'save-item') { saveItem(); return; }
    if (act === 'del-item') { delItem(id); return; }
    if (act === 'flow') { flow.type = id; flow.itemId = el.getAttribute('data-item') || ''; flow.lotId = ''; flow.auto = true; flow.prefillExp = ''; sheetClose(); go('io'); return; }
    if (act === 'flow-type') {
      flow.type = id; flow.lotId = ''; flow.auto = true;
      render(); return;
    }
    if (act === 'flow-clear') { flow.itemId = ''; flow.lotId = ''; flow.auto = true; flow.prefillExp = ''; render(); return; }
    if (act === 'pick-item') { flow.itemId = id; flow.lotId = ''; flow.auto = true; flow.prefillExp = ''; render(); return; }
    if (act === 'pick-lot') {
      flow.lotId = id; flow.auto = false;
      if (flow.type === 'move') { var l = store.get(id); var q = $('#io-qty'); if (l && q) q.value = num(l.qty); }
      render(); return;
    }
    if (act === 'auto-on') { flow.auto = true; flow.lotId = ''; render(); return; }
    if (act === 'qty') {
      var input = $('#io-qty'); if (!input) return;
      var v = num(input.value) + Number(id);
      if (v < 0) v = 0;
      input.value = v; updatePlan();
      return;
    }
    if (act === 'save-flow') { saveFlow(); return; }
    if (act === 'scan') { scanForFlow(); return; }
    if (act === 'scan-item') { scanForItem(); return; }
    if (act === 'label') { labelScanFlow(); return; }
    if (act === 'label-item') { labelScanItem(); return; }
    if (act === 'label-edit') { labelScanEdit(); return; }
    if (act === 'count-clear') { $$('input[data-lot]').forEach(function (i) { i.value = ''; }); updateCountDiff(); return; }
    if (act === 'count-apply') { applyCount(); return; }
    if (act === 'count-item-clear') { ui.countItem = ''; render(); return; }
    if (act === 'cancel-tx') { cancelTx(id); return; }
    if (act === 'csv-stock') { csvStock(); return; }
    if (act === 'csv-hist') { csvHist(); return; }
    if (act === 'print-stock') { printStock(); return; }
    if (act === 'print-hist') { printHist(); return; }
    if (act === 'import-sample') { seedSample(); return; }
    if (act === 'open-import') { sheetClose(); openImport(); return; }
    if (act === 'imp-sample') { $('#imp-text').value = sampleText(); return; }
    if (act === 'imp-run') { runImport(); return; }
    if (act === 'imp-file') { $('#imp-file').click(); return; }
    if (act === 'add-loc') { addLoc(); return; }
    if (act === 'del-loc') { delLoc(id); return; }
    if (act === 'sync-now') { doSync(true); return; }
    if (act === 'pull-now') { doPull(); return; }
    if (act === 'show-pw') { showPw(); return; }
    if (act === 'copy-pw') { copyPw(); return; }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'q') {
      ui.q = t.value;
      var box = $('#stock-list'); if (box) box.innerHTML = stockListHtml();
      var c = $('#stock-count'); if (c) c.textContent = fmt(filteredItems().list.length) + '개 품목';
      return;
    }
    if (t.id === 'io-q') {
      var l = $('#io-list');
      if (l) {
        var qq = t.value;
        var list = items().filter(function (x) {
          return K.matchQuery(x.name, qq) || K.matchQuery(x.spec, qq) || K.matchQuery(x.barcode, qq) || K.matchQuery(x.aliases, qq);
        }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); }).slice(0, 30);
        l.innerHTML = list.length ? list.map(pickRow).join('') : '<p class="note">찾는 품목이 없습니다. 이름으로 검색하거나 새로 등록해 주세요.</p>';
      }
      return;
    }
    if (t.id === 'io-qty') { updatePlan(); return; }
    if (t.getAttribute && t.getAttribute('data-lot')) { updateCountDiff(); return; }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'zone-sel') { ui.zone = t.value; render(); return; }
    if (t.id === 'sort-sel') { ui.sort = t.value; render(); return; }
    if (t.id === 'count-zone') { ui.countZone = t.value; render(); return; }
    if (t.id === 'imp-file' && t.files && t.files[0]) {
      var f = t.files[0];
      var r = new FileReader();
      r.onload = function () { var ta = $('#imp-text'); if (ta) { ta.value = String(r.result || ''); toast('파일을 읽었습니다 · 등록하기를 누르세요'); } };
      r.readAsText(f, 'utf-8');
      return;
    }
    if (t.getAttribute && t.getAttribute('data-loc-edit')) {
      var id = t.getAttribute('data-loc-edit');
      var l = id ? store.get(id) : null;
      if (l) { l.name = (t.value || '').trim() || l.name; store.put(l); toast('구역 이름을 바꿨습니다'); render(); }
      return;
    }
  });

  $('#sheet-close').onclick = function () { sheetClose(); };
  $('#sheet-mask').addEventListener('click', function (e) { if (e.target === $('#sheet-mask')) sheetClose(); });
  $('#scan-close').onclick = closeScan;
  $('#scan-photo').onclick = function () { $('#scan-file').click(); };
  $('#scan-manual-go').onclick = function () {
    var v = ($('#scan-manual').value || '').replace(/\s+/g, '');
    if (!v) { toast('바코드 번호를 넣어 주세요', true); return; }
    hit(v);
  };
  $('#scan-manual').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#scan-manual-go').click(); });
  $('#scan-torch').onclick = function () {
    var t = SC.track;
    if (!t || !t.applyConstraints) { toast('이 기기에서는 손전등을 켤 수 없습니다', true); return; }
    var on = !SC.torch;
    Promise.resolve(t.applyConstraints({ advanced: [{ torch: on }] })).then(function () {
      SC.torch = on; $('#scan-torch').classList.toggle('on', on);
    }, function () { toast('이 기기에서는 손전등을 켤 수 없습니다', true); });
  };
  $('#scan-file').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var img = new Image();
    var url = URL.createObjectURL(f);
    img.onload = function () {
      var cv = document.createElement('canvas');
      var max = 1400, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var code = '';
      if ('BarcodeDetector' in window) {
        try {
          var det = new window.BarcodeDetector({ formats: bcFormats() });
          Promise.resolve(det.detect(cv)).then(function (list) {
            var c = list && list.length ? String(list[0].rawValue || '').replace(/\s+/g, '') : '';
            if (c) { hit(c); return; }
            bcEnsureZX().then(function (ok) {
              var z = ok ? bcDecodeCanvas(cv) : '';
              if (z) hit(z); else toast('사진에서 바코드를 찾지 못했습니다 · 번호를 직접 넣어 주세요', true);
            });
          }, function () {
            bcEnsureZX().then(function (ok) {
              var z = ok ? bcDecodeCanvas(cv) : '';
              if (z) hit(z); else toast('사진에서 바코드를 찾지 못했습니다', true);
            });
          });
          return;
        } catch (er) {}
      }
      bcEnsureZX().then(function (ok) {
        code = ok ? bcDecodeCanvas(cv) : '';
        if (code) hit(code); else toast('사진에서 바코드를 찾지 못했습니다 · 번호를 직접 넣어 주세요', true);
      });
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast('사진을 열지 못했습니다', true); };
    img.src = url;
    e.target.value = '';
  });

  $('#btn-portal').onclick = K.goPortal;
  $('#btn-gate-portal').onclick = K.goPortal;
  $('#btn-set').onclick = function () { if (store && store.key) openSettings(); };
  $('#sync-chip').onclick = function () { if (store) doSync(true); };
  $('#btn-lock').onclick = function () {
    var pw = ($('#lock-pw').value || '').trim();
    if (!pw) { $('#lock-msg').textContent = '비밀번호를 넣어 주세요'; return; }
    $('#lock-msg').textContent = '확인 중…';
    store.unlockWith(pw).then(function (r) {
      if (r.ok) { toast('자료를 열었습니다'); openApp(); return; }
      $('#lock-msg').textContent = (r.reason === 'badpw') ? '비밀번호가 맞지 않습니다' :
        (r.reason === 'nodata' ? '시트에 자료가 없습니다 · 새로고침해 주세요' : ('열지 못했습니다 · ' + (r.error || '')));
    });
  };
  $('#lock-pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#btn-lock').click(); });

  function doSync(manual) {
    if (!store) return;
    store.push().then(function (ok) {
      if (manual) toast(ok ? '시트에 저장했습니다' : '저장하지 못했습니다 · ' + (store.lastErr || ''), !ok);
    });
  }
  function doPull() {
    if (!store) return;
    store.pull(true).then(function (n) {
      render();
      toast(n ? '시트에서 새 자료를 받았습니다' : '이미 최신입니다');
    });
  }
  function showPw() {
    var out = $('#set-pw-out');
    if (!out) return;
    out.textContent = store && store.password ? '자료 비밀번호: ' + store.password : '비밀번호를 확인할 수 없습니다 · 포털에서 다시 로그인해 주세요';
  }
  function copyPw() {
    if (!store || !store.password) { toast('비밀번호가 없습니다', true); return; }
    var done = function () { toast('자료 비밀번호를 복사했습니다'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(store.password).then(done, function () { window.prompt('자료 비밀번호', store.password); });
    } else window.prompt('자료 비밀번호', store.password);
  }
  function addLoc() {
    var v = ($('#loc-new').value || '').trim();
    if (!v) { toast('구역 이름을 넣어 주세요', true); return; }
    if (locs().indexOf(v) >= 0) { toast('이미 있는 구역입니다', true); return; }
    store.put({ k: 'loc', name: v, memo: '' });
    $('#loc-new').value = '';
    $('#loc-list').innerHTML = locManageHtml();
    toast('구역 "' + v + '"을(를) 추가했습니다');
  }
  function delLoc(id) {
    var l = id ? store.get(id) : null;
    if (!l) return;
    var used = lots().filter(function (x) { return x.loc === l.name && num(x.qty) !== 0; }).length;
    if (used) { toast('재고가 있는 구역은 지울 수 없습니다 (' + used + '로트)', true); return; }
    if (!confirm('구역 "' + l.name + '"을(를) 지울까요?')) return;
    store.remove(l.id);
    $('#loc-list').innerHTML = locManageHtml();
    toast('구역을 지웠습니다');
  }
  function seedSample() {
    if (items().length) { if (!confirm('이미 품목이 있습니다. 예시를 더 넣을까요?')) return; }
    var made = 0;
    SAMPLE_ROWS.forEach(function (r) {
      var it = items().filter(function (x) { return x.name === r[0]; })[0];
      if (!it) {
        it = { k: 'item', name: r[0], spec: r[1], barcode: r[2], category: '', unit: '개', safety: num(r[6]), locDefault: r[3], aliases: '', memo: '', createdAt: Date.now() };
        store.put(it); made++;
      }
      var lot = { k: 'lot', itemId: it.id, lotNo: '예시-' + (made), expiry: r[4], loc: r[3], qty: num(r[5]), createdAt: Date.now() };
      store.put(lot);
      addTx({ type: 'in', itemId: it.id, itemName: it.name, spec: it.spec, unit: '개', lotId: lot.id, lotNo: lot.lotNo,
        expiry: r[4], qty: num(r[5]), toLoc: r[3], memo: '예시 자료' });
    });
    render();
    toast('예시 ' + made + '개를 넣었습니다 · 실제 품목으로 바꿔 쓰세요');
  }

  /* 시작 */
  boot();
})();
