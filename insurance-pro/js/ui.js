/* ============================================================
   설계사 보험 워크스페이스 — ui.js
   5개 모듈 화면 · 고객/증권/서명 모달 · 설정 · 미리보기/인쇄
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP, D = IP.Data, esc = IP.esc;
  var UI = {};
  var view = 'cover';

  function cur() { return D.activeCustomer(IP.Store.state); }
  function st() { return IP.Store.state; }
  function designer() { return st().designer || D.emptyDesigner(); }
  function ensureCustomer() {
    var c = cur();
    if (c) return c;
    c = D.emptyCustomer('새 고객');
    st().customers.push(c);
    st().active = c.id;
    IP.Store.save();
    return c;
  }
  function toast(msg, ms) {
    var el = IP.$('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, ms || 2600);
  }
  function syncBadge(text) {
    var el = IP.$('#syncBadge');
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = text;
  }
  function onSynced() {
    var inf = IP.Sync.info();
    syncBadge('☁️ ' + new Date(inf.at || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' 동기화');
    renderAll();
  }

  /* ---------- 머리 ---------- */
  function renderHeader() {
    var s = st(), d = designer();
    IP.$('#brandSub').textContent = (d.org || d.name)
      ? (d.org ? d.org + ' · ' : '') + (d.name || '') + ' · 고객 정보는 이 기기 안에서만'
      : '고객 정보는 이 기기 안에서만 · AES-256 암호화';

    var opts = s.customers.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === s.active ? ' selected' : '') + '>' + esc(c.name || '이름 없음') + '</option>';
    }).join('');
    var c = cur();
    IP.$('#custBar').innerHTML =
      '<div class="cust-pick">👤' +
        '<select id="custSelect" aria-label="고객 선택">' + (opts || '<option value="">고객 없음</option>') + '</select>' +
        (c ? '<span class="who">' + (c.policies.length ? c.policies.length + '건' : '증권 없음') + '</span>' : '') +
      '</div>' +
      '<button class="btn sm" data-act="cust-new">＋ 고객</button>' +
      (c ? '<button class="btn sm ghost" data-act="cust-edit">정보 수정</button>' : '') +
      '<span class="spacer"></span>' +
      (s.customers.length ? '<button class="btn sm ghost" data-act="session-clear" title="고객 입력·PDF 자료를 즉시 비웁니다">🧹 자료 비우기</button>' : '');

    var nav = [
      { k: 'cover', i: '📊', n: '01', t: '보장분석' },
      { k: 'hira', i: '🔎', n: '02', t: '심평원 검토' },
      { k: 'silbi', i: '💊', n: '03', t: '실손 계산' },
      { k: 'claim', i: '📝', n: '04', t: '청구서' },
      { k: 'consent', i: '✍️', n: '05', t: '동의서·위임장' }
    ];
    IP.$('#sideNav').innerHTML = nav.map(function (x) {
      return '<button data-go="' + x.k + '" class="' + (view === x.k ? 'on' : '') + '"><span class="ti">' + x.i + '</span>' + x.t + '<span class="n">' + x.n + '</span></button>';
    }).join('');
    IP.$$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === view); });
  }

  /* ---------- 공통 조각 ---------- */
  function customerLine(c, compact) {
    if (!c) return '';
    var age = D.insuranceAge(c.birth);
    return '<div class="row" style="gap:10px;align-items:center">' +
      '<div style="font-weight:800;font-size:15px">' + esc(c.name) + '</div>' +
      (c.birth ? '<span class="tag navy">' + esc(c.birth) + (age ? ' · 보험나이 ' + age.ins + '세' : '') + '</span>' : '<span class="tag low">생년월일 미입력</span>') +
      (c.phone ? '<span class="tiny">' + esc(c.phone) + '</span>' : '') +
      (compact ? '' : '<span class="spacer"></span><button class="btn sm ghost" data-act="cust-edit">고객 정보 수정</button>') +
    '</div>';
  }
  function noCustomer() {
    return '<div class="card"><div class="empty">' +
      '<div class="big">👤</div><h3>먼저 고객을 추가해 주세요</h3>' +
      '<p>고객 정보를 한 번 넣으면 보장분석·심평원·실손·청구서·동의서가 모두 이어서 채워집니다.</p>' +
      '<button class="btn primary" data-act="cust-new">＋ 고객 추가</button>' +
      '<div class="tiny" style="margin-top:12px">설계사 본인 정보(이름·소속·연락처)는 ⚙️ 설정에서 넣으면 인쇄물에 자동으로 들어갑니다.</div>' +
    '</div></div>';
  }

  /* ============================================================
     01 보장분석
     ============================================================ */
  function viewCover() {
    var c = cur();
    if (!c) return noCustomer();
    D.recomputePillars(c);
    var s = D.pillarStats(c);
    var age = D.insuranceAge(c.birth);
    var total = s.ok + s.low + s.none || 1;
    var gen = silbiGenOf(c);
    var coverN = c.policies.length;

    var groups = {};
    D.PILLARS.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
    var rows = Object.keys(D.GROUPS).map(function (gk) {
      var g = D.GROUPS[gk], list = groups[gk] || [];
      if (!list.length) return '';
      var inner = list.map(function (p) {
        var row = c.pillars[p.key] || {};
        var amount = Number(row.amount) || 0;
        var stat = D.statusOf(c, p);
        var amountCell;
        if (p.key === 'silbi') {
          amountCell = '<select class="amt" data-bind="c.pillars.silbi.amount" data-manual="1" style="width:96px">' +
            '<option value="0"' + (!amount ? ' selected' : '') + '>미가입</option>' +
            '<option value="1"' + (amount ? ' selected' : '') + '>가입</option></select>';
        } else if (p.key === 'drive') {
          amountCell = '<span class="tiny">' + (row.count || 0) + ' / 3개</span>';
        } else {
          amountCell = '<input class="amt" type="text" inputmode="numeric" data-money="1" data-bind="c.pillars.' + p.key + '.amount" data-manual="1" value="' + (amount ? IP.fmtNum(amount) : '') + '" placeholder="0">';
        }
        return '<tr>' +
          '<td class="nm">' + esc(p.name) + (p.key === 'silbi' && gen.gen ? ' <span class="tag teal">' + gen.gen + '세대</span>' : '') +
            '<span class="rec-inline">권장 ' + (p.rec ? IP.money(p.rec) : '—') + '</span></td>' +
          '<td class="r">' + amountCell + '</td>' +
          '<td class="r rec col-rec">' + (p.rec ? IP.money(p.rec) : (p.key === 'silbi' ? '자기부담률' : '3개 묶음')) + '</td>' +
          '<td class="r"><span class="tag ' + stat.k + '">' + stat.label + '</span></td>' +
        '</tr>';
      }).join('');
      return '<tr class="grp"><td colspan="4">' + g.icon + ' ' + esc(g.name) + '</td></tr>' + inner;
    }).join('');

    var pols = c.policies.length ? c.policies.map(function (p) {
      var covers = Object.keys(p.covers || {}).filter(function (k) { return Number((p.covers[k] || {}).amount != null ? p.covers[k].amount : p.covers[k]) > 0; });
      return '<div class="pol">' +
        '<div class="hd"><b>' + esc(p.insurer || '보험사 미입력') + '</b>' +
          (p.product ? '<span class="tag navy">' + esc(p.product) + '</span>' : '') +
          '<span class="spacer"></span>' +
          '<button class="btn sm ghost" data-act="pol-edit" data-id="' + p.id + '">수정</button>' +
          '<button class="btn sm ghost" data-act="pol-del" data-id="' + p.id + '">삭제</button>' +
        '</div>' +
        '<div class="body">' +
          (p.policyNo ? '<span>증권 ' + esc(p.policyNo) + '</span>' : '') +
          (p.startDate ? '<span>가입 ' + esc(p.startDate) + '</span>' : '') +
          '<span>월 ' + IP.won(p.monthly) + '</span>' +
        '</div>' +
        (covers.length ? '<div class="cs">' + covers.slice(0, 10).map(function (k) {
          var p2 = D.PILLAR_MAP[k]; if (!p2) return '';
          return '<span>' + esc(p2.short) + ' ' + IP.money(Number((p.covers[k] || {}).amount != null ? p.covers[k].amount : p.covers[k])) + '</span>';
        }).join('') + (covers.length > 10 ? '<span>+' + (covers.length - 10) + '</span>' : '') + '</div>' : '<div class="tiny" style="margin-top:5px">담보 금액이 비어 있습니다. 수정에서 넣어 주세요.</div>') +
      '</div>';
    }).join('') : '<div class="tiny">증권을 추가하면 담보가 자동으로 25개 항목에 합산됩니다.</div>';

    return '' +
    '<div class="cust-head">' +
      '<div class="nm">' + esc(c.name || '이름 없음') + (c.sex ? '<span class="sex">' + esc(c.sex) + '</span>' : '') + '</div>' +
      '<div class="meta">' +
        '<span>' + (c.birth ? esc(c.birth) + (age ? ' (만 ' + age.man + '세 · 보험나이 ' + age.ins + '세)' : '') : '생년월일 미입력') + '</span>' +
        (c.phone ? '<span>' + esc(c.phone) + '</span>' : '') +
        (c.job ? '<span>' + esc(c.job) + '</span>' : '') +
        '<span>증권 ' + coverN + '건 · 월 ' + IP.won(s.premium) + '</span>' +
      '</div>' +
      '<div class="acts">' +
        '<button class="btn sm" data-act="cust-edit">고객 정보</button>' +
        '<button class="btn sm" data-act="pol-new">＋ 증권 추가</button>' +
        '<button class="btn sm ghost" data-act="read-file" data-target="cover">📄 증권 PDF·사진</button>' +
        '<button class="btn sm ghost" data-act="cover-print">🖨 A4 리포트</button>' +
        '<button class="btn sm ghost" data-act="cover-png">🖼 PNG 저장</button>' +
      '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>📊 보장 요약</h2><span class="tiny">25개 항목 기준</span></div>' +
      '<div class="kpis">' +
        '<div class="kpi ok"><b>' + s.ok + '</b><span>충족</span></div>' +
        '<div class="kpi low"><b>' + s.low + '</b><span>부족</span></div>' +
        '<div class="kpi none"><b>' + s.none + '</b><span>미가입</span></div>' +
        '<div class="kpi"><b>' + (gen.gen ? gen.gen + '세대' : '—') + '</b><span>실손</span></div>' +
      '</div>' +
      '<div class="bar"><i class="ok" style="width:' + (s.ok / total * 100) + '%"></i><i class="low" style="width:' + (s.low / total * 100) + '%"></i><i class="none" style="width:' + (s.none / total * 100) + '%"></i></div>' +
      '<div class="tiny" style="margin-top:8px">월 보험료 합계 <b>' + IP.won(s.premium) + '</b>' + (s.dup ? ' · <span style="color:#5f4bc4">중복 담보 ' + s.dup + '개</span>' : '') + '</div>' +
      (gen.gen ? '<div class="note blue" style="margin-top:9px">실손은 <b>' + gen.gen + '세대</b>로 보입니다' + (gen.policy ? ' (' + esc(gen.policy.insurer || '') + ' ' + esc(gen.policy.startDate || '') + ')' : '') + '. 실손 계산 탭에서 예상 지급액을 바로 계산할 수 있습니다.</div>' : '') +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>🛡 25개 보장 항목</h2><span class="tiny">금액을 직접 고치면 수동 입력으로 저장됩니다</span></div>' +
      '<div class="tbl-wrap"><table class="tbl">' +
        '<colgroup><col class="c-nm"><col class="c-amt"><col class="c-rec"><col class="c-st"></colgroup>' +
        '<thead><tr><th>보장 항목</th><th class="r">가입 금액(원)</th><th class="r col-rec">권장</th><th class="r">판정</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>📄 가입 증권</h2><span class="more" data-act="pol-new">＋ 추가</span></div>' +
      pols +
    '</div>' +

    '<div class="card" id="coverFileCard">' +
      '<div class="card-head"><h2>📥 증권 읽기</h2><span class="tiny">파일은 서버로 보내지 않습니다</span></div>' +
      '<div class="row">' +
        '<label class="btn primary sm" for="coverFile">📄 PDF·사진 올리기</label>' +
        '<input id="coverFile" type="file" accept=".pdf,image/*" data-file="cover" hidden>' +
        '<button class="btn sm ghost" data-act="cover-sample">샘플 증권 3장</button>' +
      '</div>' +
      '<div class="tiny" id="coverFileMsg" style="margin-top:8px">보험증권 PDF 또는 사진을 올리면 담보 이름과 금액을 찾아 표에 채워 드립니다. 스캔본은 글자 인식(OCR)을 씁니다.</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>🎂 보험나이·상령일</h2><span class="tiny">보험나이는 상령일에 한 살 올라갑니다</span></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>생년월일</label><input type="date" data-bind="c.birth" value="' + esc(c.birth) + '"></div>' +
        '<div class="field"><label>기준일</label><input type="date" data-bind="c.ageBase" value="' + esc(c.ageBase || IP.todayStr()) + '"></div>' +
      '</div>' +
      (age ? '<div class="kpis" style="margin-top:10px">' +
        '<div class="kpi"><b>' + age.man + '</b><span>만 나이</span></div>' +
        '<div class="kpi"><b>' + age.ins + '</b><span>보험나이</span></div>' +
        '<div class="kpi"><b>' + IP.kdate(age.nextSang) + '</b><span>다음 상령일</span></div>' +
        '<div class="kpi"><b>' + (age.daysToSang >= 0 ? age.daysToSang : 0) + '</b><span>남은 날</span></div>' +
      '</div>' +
      '<div class="note ' + (age.daysToSang <= 30 ? '' : 'blue') + '" style="margin-top:9px">' +
        (age.daysToSang <= 30
          ? '상령일이 <b>' + age.daysToSang + '일</b> 남았습니다. 지금 가입하면 보험나이 ' + age.ins + '세, 상령일 이후에는 ' + (age.ins + 1) + '세로 계산됩니다.'
          : '지금 보험나이는 <b>' + age.ins + '세</b>, 다음 상령일은 ' + IP.kdate(age.nextSang) + '입니다.') +
      '</div>' : '<div class="tiny" style="margin-top:8px">생년월일을 넣으면 보험나이와 다음 상령일을 계산합니다.</div>') +
    '</div>';
  }

  function silbiGenOf(c) {
    var best = { gen: 0, policy: null };
    (c.policies || []).forEach(function (p) {
      var raw = (p.covers || {}).silbi;
      var amt = Number(raw && raw.amount != null ? raw.amount : raw) || 0;
      if (amt > 0 || /실손|실비/.test((p.product || '') + ' ' + (p.notes || ''))) {
        var g = D.silbiGen(p.startDate);
        if (g && (!best.gen || g > best.gen)) best = { gen: g, policy: p };
      }
    });
    if (!best.gen) {
      var row = c.pillars.silbi || {};
      if (Number(row.amount) > 0) best.gen = 0;
    }
    return best;
  }

  /* ============================================================
     02 심평원 검토
     ============================================================ */
  function viewHira() {
    var c = cur();
    if (!c) return noCustomer();
    if (!c.hira.base) c.hira.base = IP.todayStr();
    var h = c.hira;
    var records = h.records || [];
    var cls = IP.Hira.classify(records, h.base);
    var ans = Object.assign({}, cls.answers, h.answers || {});
    var answersOverridden = Object.keys(h.answers || {}).length > 0;

    var crit = records.filter(IP.Hira.criticalOf);
    var chips = [
      { l: '통원', v: cls.stats.out + '건' },
      { l: '입원', v: cls.stats.in + '건' },
      { l: '수술', v: cls.stats.surgery + '건' },
      { l: '투약', v: cls.stats.medDays + '일' },
      { l: '재검사', v: cls.stats.recheck + '건' },
      { l: '중대질병', v: crit.length + '건' }
    ].map(function (x) { return '<span class="chip">' + x.l + ' <b>' + x.v + '</b></span>'; }).join('');

    var qs = IP.Hira.QUESTIONS.map(function (q, i) {
      var a = ans[q.key] || 'unknown';
      var hitIds = cls.hits[q.key] || [];
      var why = hitIds.map(function (id) {
        var r = records.filter(function (x) { return x.id === id; })[0];
        return r ? esc(IP.Hira.labelOf(r)) : '';
      }).filter(Boolean).slice(0, 4).join('<br>');
      var auto = cls.answers[q.key];
      return '<div class="qcard ' + (hitIds.length ? 'hit' : '') + '">' +
        '<div class="qhead"><span class="qn">' + (i + 1) + '</span>' +
          '<div class="qt">' + esc(q.text) +
            '<div class="tiny" style="margin-top:3px">자동 판정 <b>' + (auto === 'yes' ? '해당' : auto === 'no' ? '해당 없음' : '확인 필요') + '</b>' +
            (answersOverridden ? ' · 내가 고친 답 사용 중' : '') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="qa">' +
          '<button class="yes ' + (a === 'yes' ? 'on' : '') + '" data-act="hira-ans" data-q="' + q.key + '" data-v="yes">예</button>' +
          '<button class="no ' + (a === 'no' ? 'on' : '') + '" data-act="hira-ans" data-q="' + q.key + '" data-v="no">아니오</button>' +
          '<button class="unk ' + (a === 'unknown' ? 'on' : '') + '" data-act="hira-ans" data-q="' + q.key + '" data-v="unknown">확인 필요</button>' +
        '</div>' +
        (why ? '<div class="qwhy"><b>해당 기록</b><br>' + why + (hitIds.length > 4 ? '<br>외 ' + (hitIds.length - 4) + '건' : '') + '</div>' : '') +
      '</div>';
    }).join('');

    var recRows = records.length ? records.map(function (r) {
      return '<tr>' +
        '<td><input type="date" value="' + esc(r.date) + '" data-bind="hira.rec.' + r.id + '.date" style="width:118px;padding:4px;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px"></td>' +
        '<td><select data-bind="hira.rec.' + r.id + '.kind" style="padding:4px;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px">' +
          '<option value="out"' + (r.kind === 'out' ? ' selected' : '') + '>통원</option>' +
          '<option value="in"' + (r.kind === 'in' ? ' selected' : '') + '>입원</option>' +
          '<option value="med"' + (r.kind === 'med' ? ' selected' : '') + '>투약</option></select></td>' +
        '<td><input value="' + esc(r.hospital) + '" title="' + esc(r.hospital) + '" data-bind="hira.rec.' + r.id + '.hospital" style="width:108px;padding:4px;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px"></td>' +
        '<td><input value="' + esc(r.dx) + '" title="' + esc(r.dx) + '" data-bind="hira.rec.' + r.id + '.dx" placeholder="상병명" style="width:136px;padding:4px;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px"></td>' +
        '<td class="r"><input type="number" min="0" value="' + (r.medDays || '') + '" data-bind="hira.rec.' + r.id + '.medDays" style="width:52px;padding:4px;border:1px solid #e2e8f0;border-radius:6px;font-size:11.5px;text-align:right"></td>' +
        '<td><label class="tiny"><input type="checkbox" data-bind="hira.rec.' + r.id + '.surgery"' + (r.surgery ? ' checked' : '') + '> 수술</label> ' +
          '<label class="tiny"><input type="checkbox" data-bind="hira.rec.' + r.id + '.recheck"' + (r.recheck ? ' checked' : '') + '> 재검</label></td>' +
        '<td class="r"><button class="btn sm ghost" data-act="hira-del" data-id="' + r.id + '">✕</button></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="7" class="tiny" style="text-align:center;padding:18px">아직 진료 기록이 없습니다. 심평원 PDF를 올리거나 샘플로 시험해 보세요.</td></tr>';

    return '' +
    '<div class="card"><div class="card-head"><h2>🔎 심평원 진료내역 검토</h2><span class="tag teal">브라우저 안에서만</span></div>' +
      customerLine(c, true) +
      '<div class="note blue" style="margin-top:9px">심평원 <b>내 진료정보 열람</b> PDF를 올리면 통원·투약·입원·수술을 자동으로 나눠 3개월·1년·5년 고지대상 여부를 체크합니다. 파일은 이 브라우저 밖으로 나가지 않습니다.</div>' +
      '<div class="row" style="margin-top:10px">' +
        '<label class="btn primary sm" for="hiraFile">📄 PDF·사진 올리기</label>' +
        '<input id="hiraFile" type="file" accept=".pdf,image/*,.txt" data-file="hira" hidden>' +
        '<button class="btn sm ghost" data-act="hira-sample">샘플 텍스트로 시험</button>' +
        '<button class="btn sm ghost" data-act="hira-add">＋ 기록 직접 추가</button>' +
        '<button class="btn sm ghost" data-act="hira-clear">기록 지우기</button>' +
      '</div>' +
      '<div class="tiny" id="hiraMsg" style="margin-top:8px">' + (h.source ? '마지막 읽은 파일: ' + esc(h.source) + ' · ' + records.length + '건' : 'PDF는 서버에 저장되지 않습니다.') + '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>📅 판정 기준일</h2><span class="tiny">청약일(오늘) 기준으로 기간을 셉니다</span></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>기준일</label><input type="date" data-bind="c.hira.base" value="' + esc(h.base) + '"></div>' +
        '<div class="field"><label>기간 안내</label><div class="tiny" style="padding-top:9px">3개월 ' + IP.kdate(IP.addMonths(IP.ymdToDate(h.base) || new Date(), -3)) + ' 이후 · 5년 ' + IP.kdate(IP.addMonths(IP.ymdToDate(h.base) || new Date(), -60)) + ' 이후</div></div>' +
      '</div>' +
      '<div class="chips" style="margin-top:10px">' + chips + '</div>' +
      (crit.length ? '<div class="note red" style="margin-top:9px"><b>중대질병 키워드가 있는 기록</b><br>' +
        crit.slice(0, 5).map(function (r) { return '· ' + esc(IP.Hira.labelOf(r)); }).join('<br>') +
        (crit.length > 5 ? '<br>· 외 ' + (crit.length - 5) + '건' : '') +
        '<br>암·뇌혈관·심장·희귀난치 등은 10대 질병 고지와 함께 꼭 확인하세요.</div>' : '') +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>✅ 고지대상 체크리스트</h2><span class="tiny">표준 청약서 5문항</span></div>' +
      qs +
      '<div class="note" style="margin-top:9px">표준약관 문구와 기간은 상품·보험사마다 조금씩 다릅니다. 실제 청약서 질문 문구를 확인하고, 애매하면 보험사 심사담당자에게 문의하세요.</div>' +
      '<div class="row" style="margin-top:10px"><button class="btn sm navy" data-act="hira-print">🖨 고객 안내용 요약 인쇄</button></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>📋 진료 기록</h2><span class="tiny">' + records.length + '건 · 직접 고칠 수 있습니다</span></div>' +
      '<div class="tbl-wrap"><table class="tbl rec-tbl">' +
        '<thead><tr><th>진료일</th><th>구분</th><th>기관</th><th>상병명</th><th class="r">투약</th><th>수술·재검</th><th></th></tr></thead>' +
        '<tbody>' + recRows + '</tbody>' +
      '</table></div>' +
      (records.length ? '<div class="tiny" style="margin-top:8px">“계속하여 7일 이상 치료”는 같은 원인으로 실제 치료받은 날을 셉니다. 통원 횟수와 투약 일수를 함께 확인하세요.</div>' : '') +
    '</div>';
  }

  /* ============================================================
     03 실손 계산
     ============================================================ */
  function silbiInput(c) {
    c.silbi = Object.assign(IP.Silbi.input0(), c.silbi || {});
    if (!c.silbi.used) c.silbi.used = { manual: 0, injection: 0, mri: 0 };
    return c.silbi;
  }

  function viewSilbi() {
    var c = cur();
    if (!c) return noCustomer();
    var inp = silbiInput(c);
    var gens = IP.Silbi.GENS.map(function (g) {
      return '<button class="chip ' + (String(inp.gen) === String(g.key) ? 'on' : '') + '" data-act="silbi-gen" data-v="' + g.key + '">' +
        '<span>' + esc(g.name) + '</span><span class="sub">' + esc(g.sub.split(' · ')[0]) + '</span></button>';
    }).join('');
    var gensInfo = IP.Silbi.GENS.filter(function (g) { return String(g.key) === String(inp.gen); })[0] || {};

    var hosp = IP.Silbi.HOSP.map(function (h) {
      return '<option value="' + h.key + '"' + (inp.hospital === h.key ? ' selected' : '') + '>' + esc(h.name) + '</option>';
    }).join('');

    return '' +
    '<div class="card"><div class="card-head"><h2>💊 실손 예상 지급액</h2><span class="tiny">입력 즉시 계산</span></div>' +
      customerLine(c, true) +
      '<div class="chips" style="margin-top:10px">' + gens + '</div>' +
      '<div class="tiny" style="margin-top:7px">' + esc(gensInfo.name || '') + ' · ' + esc(gensInfo.sub || '') + ' · ' + esc(gensInfo.short || '') + '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>진료 내용</h2><span class="tiny">영수증의 본인부담금을 넣으세요</span></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>진료 형태</label><select data-bind="c.silbi.kind" data-live="silbi">' +
          '<option value="out"' + (inp.kind === 'out' ? ' selected' : '') + '>통원(외래)</option>' +
          '<option value="in"' + (inp.kind === 'in' ? ' selected' : '') + '>입원</option></select></div>' +
        '<div class="field"><label>의료기관 <span class="q">(통원)</span></label><select data-bind="c.silbi.hospital" data-live="silbi"' + (inp.kind === 'in' ? ' disabled' : '') + '>' + hosp + '</select></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>급여 본인부담금(원)</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.covered" data-live="silbi" value="' + (inp.covered ? IP.fmtNum(inp.covered) : '') + '" placeholder="320000"></div>' +
        '<div class="field"><label>비급여(원)</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.nonCovered" data-live="silbi" value="' + (inp.nonCovered ? IP.fmtNum(inp.nonCovered) : '') + '" placeholder="180000"></div>' +
      '</div>' +
      (String(inp.gen) === '5' ? '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>건강보험 본인부담률(%) <span class="q">통원 급여</span></label><select data-bind="c.silbi.nhc" data-live="silbi">' +
          [30, 40, 50, 60].map(function (v) { return '<option value="' + v + '"' + (Number(inp.nhc) === v ? ' selected' : '') + '>' + v + '%</option>'; }).join('') +
        '</select><span class="hint">의원 30 · 병원 40 · 종합 50 · 상급 60 (가중평균 기준)</span></div>' +
        '<div class="field"><label>중증(산정특례) 질환</label><select data-bind="c.silbi.critical" data-live="silbi">' +
          '<option value="false"' + (!inp.critical ? ' selected' : '') + '>해당 없음(비중증)</option>' +
          '<option value="true"' + (inp.critical ? ' selected' : '') + '>해당(암·뇌·심장·희귀난치)</option></select></div>' +
      '</div>' : '') +
      (String(inp.gen) === '3' || String(inp.gen) === '4' ? '<div class="field" style="margin-top:9px"><label>3대 비급여 특약 가입</label><select data-bind="c.silbi.rider" data-live="silbi">' +
        '<option value="true"' + (inp.rider ? ' selected' : '') + '>가입함</option>' +
        '<option value="false"' + (!inp.rider ? ' selected' : '') + '>미가입 / 모름</option></select></div>' : '') +
      (String(inp.gen) === '3' ? '<div class="field" style="margin-top:9px"><label>급여 자기부담률</label><select data-bind="c.silbi.coveredRate3" data-live="silbi">' +
        '<option value="20"' + (Number(inp.coveredRate3) === 20 ? ' selected' : '') + '>20% (표준형)</option>' +
        '<option value="10"' + (Number(inp.coveredRate3) === 10 ? ' selected' : '') + '>10% (선택형Ⅰ)</option></select></div>' : '') +
      (String(inp.gen) === 'un' ? '<div class="field" style="margin-top:9px"><label>가입 1년 미만 감액(50%)</label><select data-bind="c.silbi.y1" data-live="silbi">' +
        '<option value="false"' + (!inp.y1 ? ' selected' : '') + '>적용 안 함</option>' +
        '<option value="true"' + (inp.y1 ? ' selected' : '') + '>적용(상품에 따라)</option></select></div>' : '') +

      '<div class="card-head" style="margin:14px 0 6px"><h2 style="font-size:13px">3대 비급여</h2><span class="tiny">도수·주사·MRI</span></div>' +
      '<div class="grid3">' +
        '<div class="field"><label>도수·체외충격파·증식</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.manual" data-live="silbi" value="' + (inp.manual ? IP.fmtNum(inp.manual) : '') + '" placeholder="0"></div>' +
        '<div class="field"><label>비급여 주사</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.injection" data-live="silbi" value="' + (inp.injection ? IP.fmtNum(inp.injection) : '') + '" placeholder="0"></div>' +
        '<div class="field"><label>비급여 MRI·MRA</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.mri" data-live="silbi" value="' + (inp.mri ? IP.fmtNum(inp.mri) : '') + '" placeholder="0"></div>' +
      '</div>' +
      (String(inp.gen) === '3' || String(inp.gen) === '4' ? '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label class="q">올해 사용한 도수 금액</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.used.manual" data-live="silbi" value="' + (inp.used.manual ? IP.fmtNum(inp.used.manual) : '') + '"></div>' +
        '<div class="field"><label class="q">올해 사용한 주사 금액</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.used.injection" data-live="silbi" value="' + (inp.used.injection ? IP.fmtNum(inp.used.injection) : '') + '"></div>' +
        '<div class="field"><label class="q">올해 사용한 MRI 금액</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.silbi.used.mri" data-live="silbi" value="' + (inp.used.mri ? IP.fmtNum(inp.used.mri) : '') + '"></div>' +
      '</div>' : '') +
    '</div>' +

    '<div id="silbiResult">' + silbiResultHtml(c) + '</div>';
  }

  function silbiResultHtml(c) {
    var inp = silbiInput(c);
    var r = IP.Silbi.calc(inp);
    var rows = r.rows.map(function (x) {
      return '<tr><td>' + esc(x.label) + '</td><td>' + IP.won(x.base) + '</td><td>' + IP.won(x.deduct) + '</td><td>' + IP.won(x.pay) + '</td></tr>';
    }).join('');

    /* 세대별 비교 */
    var cmp = IP.Silbi.GENS.map(function (g) {
      var i2 = Object.assign({}, inp, { gen: g.key, critical: g.key === 5 ? inp.critical : false });
      if (g.key !== 5) i2.nhc = inp.nhc;
      var rr = IP.Silbi.calc(i2);
      return { g: g, pay: rr.pay };
    });
    var cmpHtml = '<div class="cmp">' + cmp.map(function (x) {
      return '<div class="c' + (String(x.g.key) === String(inp.gen) ? ' best' : '') + '"><b>' + (x.pay ? IP.fmtNum(Math.round(x.pay / 1000)) + '천' : '0') + '</b><span>' + esc(x.g.name) + '</span></div>';
    }).join('') + '</div>';

    return '<div class="result">' +
      '<div class="lbl">최종 예상 지급액</div>' +
      '<div class="pay">' + IP.won(r.pay) + '<small>보상률 ' + r.rate + '%</small></div>' +
      '<div class="sub">청구 ' + IP.won(r.base) + ' · 자기부담 ' + IP.won(r.deduct) + '</div>' +
      '<table><thead><tr><th>구분</th><th>청구</th><th>공제</th><th>지급</th></tr></thead><tbody>' + rows +
        '<tr class="sum"><td>합계</td><td>' + IP.won(r.base) + '</td><td>' + IP.won(r.deduct) + '</td><td>' + IP.won(r.pay) + '</td></tr></tbody></table>' +
      (r.notes.length ? '<div class="memo">' + r.notes.map(esc).join('<br>') + '</div>' : '') +
      (r.caps.length ? '<div class="memo">한도·기준: ' + r.caps.map(esc).join(' · ') + '</div>' : '') +
      '<div class="memo">같은 진료비를 세대별로 계산한 값입니다(특약 가입·중증 여부는 위 설정대로). 초록 테두리가 지금 고른 세대입니다.</div>' +
      cmpHtml +
    '</div>' +
    '<div class="row" style="margin-top:10px">' +
      '<button class="btn primary sm" data-act="silbi-print">🖨 고객 안내 리포트</button>' +
      '<button class="btn sm ghost" data-act="silbi-copy">📋 요약 복사</button>' +
      '<button class="btn sm ghost" data-act="silbi-reset">입력 초기화</button>' +
    '</div>' +
    '<div class="note" style="margin-top:9px">실제 지급은 보험사 심사와 약관에 따릅니다. 본인부담상한제 환급분, 상급병실료 차액, 부담보·면책 조항은 계산에 넣지 않았습니다.</div>';
  }

  function updateSilbi() {
    var c = cur();
    if (!c) return;
    var el = IP.$('#silbiResult');
    if (el) el.innerHTML = silbiResultHtml(c);
  }

  /* ============================================================
     04 청구서
     ============================================================ */
  function viewClaim() {
    var c = cur();
    if (!c) return noCustomer();
    var cl = c.claim;
    var types = D.CLAIM_TYPES.map(function (t) {
      return '<button class="chip ' + (cl.type === t.key ? 'on' : '') + '" data-act="claim-type" data-v="' + t.key + '">' + esc(t.name) + '</button>';
    }).join('');
    var docs = (D.CLAIM_TYPES.filter(function (t) { return t.key === cl.type; })[0] || {}).docs || [];
    var insurers = D.INSURERS.map(function (x) {
      var on = (cl.insurers || []).indexOf(x.id) >= 0;
      return '<div class="pick ' + (on ? 'on' : '') + '" data-act="claim-ins" data-v="' + x.id + '">' +
        '<span class="bx">' + (on ? '✓' : '') + '</span>' + esc(x.name) + '<span class="kind">' + esc(x.kind) + '</span></div>';
    }).join('');

    return '' +
    '<div class="card"><div class="card-head"><h2>📝 보험금 청구서</h2><span class="tag teal">한 번 입력 → 여러 보험사</span></div>' +
      customerLine(c, true) +
      '<div class="tiny" style="margin-top:8px">고객 정보(성명·생년월일·연락처·주소)는 고객 카드에서 그대로 가져옵니다. 바꾸려면 “고객 정보 수정”을 누르세요.</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>청구 종류</h2></div>' +
      '<div class="chips">' + types + '</div>' +
      '<div class="grid2" style="margin-top:10px">' +
        '<div class="field"><label>사고 구분</label><select data-bind="c.claim.cause">' +
          '<option value="질병"' + (cl.cause !== '상해' ? ' selected' : '') + '>질병</option>' +
          '<option value="상해"' + (cl.cause === '상해' ? ' selected' : '') + '>상해</option></select></div>' +
        '<div class="field"><label>사고·발병일</label><input type="date" data-bind="c.claim.accidentAt" value="' + esc(cl.accidentAt) + '"></div>' +
      '</div>' +
      '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label>피보험자 <span class="q">비우면 고객</span></label><input data-bind="c.claim.insuredName" value="' + esc(cl.insuredName) + '" placeholder="' + esc(c.name) + '"></div>' +
        '<div class="field"><label>피보험자 생년월일</label><input type="date" data-bind="c.claim.insuredBirth" value="' + esc(cl.insuredBirth || c.birth) + '"></div>' +
        '<div class="field"><label>수익자</label><input data-bind="c.claim.beneficiary" value="' + esc(cl.beneficiary) + '" placeholder="' + esc(c.name) + '"></div>' +
      '</div>' +
      '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label>진단명</label><input data-bind="c.claim.dx" value="' + esc(cl.dx) + '" placeholder="예) 급성 충수염"></div>' +
        '<div class="field"><label>의료기관</label><input data-bind="c.claim.hospital" value="' + esc(cl.hospital) + '" placeholder="예) 순천중앙병원"></div>' +
        '<div class="field"><label>계약자와의 관계</label><select data-bind="c.claim.relation">' +
          ['본인', '배우자', '자녀', '부모', '형제·자매', '기타'].map(function (v) {
            return '<option' + ((cl.relation || '본인') === v ? ' selected' : '') + '>' + v + '</option>';
          }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label>진료 시작</label><input type="date" data-bind="c.claim.from" value="' + esc(cl.from) + '"></div>' +
        '<div class="field"><label>진료 종료</label><input type="date" data-bind="c.claim.to" value="' + esc(cl.to) + '"></div>' +
        '<div class="field"><label>진료일수</label><input type="number" min="0" data-bind="c.claim.days" value="' + (cl.days || '') + '"></div>' +
      '</div>' +
      '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label>의료기관 종별</label><select data-bind="c.claim.hospitalType">' +
          IP.Silbi.HOSP.map(function (h) { return '<option value="' + h.key + '"' + (cl.hospitalType === h.key ? ' selected' : '') + '>' + esc(h.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>청구 금액(원)</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.claim.amount" value="' + (cl.amount ? IP.fmtNum(cl.amount) : '') + '"></div>' +
        '<div class="field"><label>본인 부담(원)</label><input type="text" inputmode="numeric" data-money="1" data-bind="c.claim.paid" value="' + (cl.paid ? IP.fmtNum(cl.paid) : '') + '"></div>' +
      '</div>' +
      '<div class="grid3" style="margin-top:9px">' +
        '<div class="field"><label>은행</label><input data-bind="c.claim.bank" value="' + esc(cl.bank) + '" placeholder="예) 농협"></div>' +
        '<div class="field"><label>계좌번호</label><input data-bind="c.claim.account" value="' + esc(cl.account) + '" inputmode="numeric"></div>' +
        '<div class="field"><label>예금주</label><input data-bind="c.claim.holder" value="' + esc(cl.holder) + '" placeholder="' + esc(c.name) + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:9px"><label>추가 기재사항</label><textarea data-bind="c.claim.memo" placeholder="예) 실손 청구, 도수치료 12회">' + esc(cl.memo) + '</textarea></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>✍️ 청구인 서명</h2><span class="tiny">청구서·동의서에 함께 들어갑니다</span></div>' +
      '<div class="row">' +
        '<div class="sig-box" style="flex:1;min-width:180px">' + (cl.signature ? '<img src="' + cl.signature + '" alt="서명">' : '서명 없음') + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px">' +
          '<button class="btn sm primary" data-act="sign-open">서명하기</button>' +
          (cl.signature ? '<button class="btn sm ghost" data-act="sign-clear">지우기</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>📎 필요 서류</h2><span class="tiny">' + esc((D.CLAIM_TYPES.filter(function (t) { return t.key === cl.type; })[0] || {}).name || '') + '</span></div>' +
      '<div class="docs" style="display:grid;gap:5px">' + docs.map(function (d) { return '<div class="tiny">☐ ' + esc(d) + '</div>'; }).join('') + '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>🏢 보험사 선택</h2><span class="tiny">' + (cl.insurers || []).length + '곳 선택</span></div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<button class="btn sm ghost" data-act="claim-ins-all">전체 선택</button>' +
        '<button class="btn sm ghost" data-act="claim-ins-none">전체 해제</button>' +
        '<span class="spacer"></span><span class="tiny">체크한 보험사마다 청구서 1장씩</span>' +
      '</div>' +
      '<div class="pick-grid">' + insurers + '</div>' +
      '<div class="row" style="margin-top:12px">' +
        '<button class="btn primary" data-act="claim-build">📄 청구서 생성</button>' +
        '<button class="btn ghost" data-act="claim-build-print">🖨 바로 인쇄</button>' +
      '</div>' +
      '<div class="note" style="margin-top:9px">보험사마다 서식과 요구 서류가 다릅니다. 이 양식은 표준 항목을 담은 실무용이며, 접수 전 해당 보험사 앱·고객센터의 안내를 확인하세요.</div>' +
    '</div>';
  }

  /* ============================================================
     05 동의서·위임장
     ============================================================ */
  function viewConsent() {
    var c = cur();
    if (!c) return noCustomer();
    var cs = c.consent, cl = c.claim;
    var scopes = ['진료기록부', '검사기록지', '영상자료(CT·MRI·X-ray)', '수술기록지', '처방전', '간호기록지', '진단서 사본'];
    return '' +
    '<div class="card"><div class="card-head"><h2>✍️ 진료기록 동의서·위임장</h2><span class="tag teal">청구 정보 그대로</span></div>' +
      customerLine(c, true) +
      '<div class="note blue" style="margin-top:9px">청구서에 넣은 진료기간·병원·진단명을 그대로 이어받습니다. ' +
        (cl.hospital || cl.from ? '<b>' + esc(cl.hospital || '병원 미입력') + '</b> ' + esc(cl.from || '') + ' ~ ' + esc(cl.to || '') : '청구서 탭에서 먼저 진료 정보를 넣으면 자동으로 채워집니다.') + '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="go-claim">청구서 정보 고치기 →</button></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>발급 정보</h2></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>열람·발급 목적</label><select data-bind="c.consent.purpose">' +
          ['보험금 청구', '보험 가입 심사', '본인 확인', '의료 분쟁 대응', '기타'].map(function (v) {
            return '<option' + (cs.purpose === v ? ' selected' : '') + '>' + v + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label>의료기관</label><input data-bind="c.consent.hospital" value="' + esc(cs.hospital || cl.hospital) + '" placeholder="' + esc(cl.hospital || '예) 순천중앙병원') + '"></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>대리인(수임인)</label><input data-bind="c.consent.delegateName" value="' + esc(cs.delegateName || designer().name) + '" placeholder="' + esc(designer().name || '설계사 이름') + '"></div>' +
        '<div class="field"><label>관계</label><input data-bind="c.consent.delegateRel" value="' + esc(cs.delegateRel || '보험설계사') + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:9px"><label>작성일</label><input type="date" data-bind="c.consent.date" value="' + esc(cs.date || IP.todayStr()) + '"></div>' +
      '<div class="card-head" style="margin:13px 0 6px"><h2 style="font-size:13px">열람·발급 범위</h2></div>' +
      '<div class="chips">' + scopes.map(function (s) {
        var on = (cs.scope || []).indexOf(s) >= 0;
        return '<button class="chip ' + (on ? 'on' : '') + '" data-act="consent-scope" data-v="' + esc(s) + '">' + (on ? '✓ ' : '') + esc(s) + '</button>';
      }).join('') + '</div>' +
      '<div class="row" style="margin-top:12px">' +
        '<button class="btn primary" data-act="consent-build">📄 동의서·위임장 생성</button>' +
        '<button class="btn ghost" data-act="consent-build-print">🖨 바로 인쇄</button>' +
      '</div>' +
      '<div class="note" style="margin-top:9px">의료기관마다 자체 양식을 요구하는 경우가 있습니다. 방문 전 발급 절차·수수료·필요 서류를 확인하세요. 「의료법」 제21조에 따라 환자는 진료기록 열람·사본 발급을 요청할 수 있습니다.</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-head"><h2>미리보기 요약</h2></div>' +
      '<table class="tbl"><tbody>' +
        '<tr><td class="tiny">환자</td><td><b>' + esc(c.name) + '</b> ' + esc(c.birth) + '</td></tr>' +
        '<tr><td class="tiny">의료기관</td><td>' + esc(cs.hospital || cl.hospital || '—') + '</td></tr>' +
        '<tr><td class="tiny">진료기간</td><td>' + esc(cl.from || '—') + ' ~ ' + esc(cl.to || '—') + '</td></tr>' +
        '<tr><td class="tiny">진단명</td><td>' + esc(cl.dx || '—') + '</td></tr>' +
        '<tr><td class="tiny">목적</td><td>' + esc(cs.purpose || '보험금 청구') + '</td></tr>' +
        '<tr><td class="tiny">대리인</td><td>' + esc(cs.delegateName || designer().name || '—') + ' (' + esc(cs.delegateRel || '보험설계사') + ')</td></tr>' +
      '</tbody></table>' +
      (cl.signature ? '<div class="tiny" style="margin-top:8px">서명이 청구서와 함께 들어갑니다.</div>' : '<div class="note" style="margin-top:8px">청구서 탭에서 서명을 먼저 넣으면 인쇄물에 서명이 함께 인쇄됩니다.</div>') +
    '</div>';
  }

  /* ============================================================
     렌더
     ============================================================ */
  function renderView() {
    var el = IP.$('#view');
    if (!el) return;
    if (view === 'cover') el.innerHTML = viewCover();
    else if (view === 'hira') el.innerHTML = viewHira();
    else if (view === 'silbi') el.innerHTML = viewSilbi();
    else if (view === 'claim') el.innerHTML = viewClaim();
    else if (view === 'consent') el.innerHTML = viewConsent();
  }
  function renderAll() {
    renderHeader();
    renderView();
  }
  function go(v) {
    view = v;
    renderAll();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
  }

  /* ---------- 모달 ---------- */
  function modal(opts) {
    var root = IP.$('#modalRoot');
    var cls = 'modal' + (opts.wide ? ' wide' : '') + (opts.full ? ' full' : '');
    root.innerHTML = '<div class="backdrop" data-act="modal-bg">' +
      '<div class="' + cls + '" role="dialog" aria-modal="true">' +
        '<div class="m-head"><h3>' + (opts.title || '') + '</h3><button class="icon-btn" style="background:#f1f5f9;color:#3a4658" data-act="modal-close">✕</button></div>' +
        '<div class="m-body">' + (opts.body || '') + '</div>' +
        (opts.foot ? '<div class="m-foot">' + opts.foot + '</div>' : '') +
      '</div></div>';
    var el = root.querySelector('.modal');
    return el;
  }
  function closeModal() { IP.$('#modalRoot').innerHTML = ''; }

  function confirmBox(msg, okText, onOk) {
    modal({
      title: '확인',
      body: '<div class="tiny" style="font-size:13.5px;color:#101a2b">' + msg + '</div>',
      foot: '<button class="btn ghost" data-act="modal-close">취소</button>' +
            '<button class="btn primary" data-act="confirm-ok">' + esc(okText || '확인') + '</button>'
    });
    var btn = IP.$('#modalRoot [data-act="confirm-ok"]');
    if (btn) btn.onclick = function () { closeModal(); onOk(); };
  }

  /* ---------- 고객 모달 ---------- */
  function customerModal() {
    var c = cur();
    var isNew = !c;
    if (isNew) { c = D.emptyCustomer(''); }
    var body = '' +
      '<div class="field"><label>이름</label><input id="cmName" value="' + esc(c.name) + '" placeholder="고객 이름"></div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>생년월일</label><input id="cmBirth" type="date" value="' + esc(c.birth) + '"></div>' +
        '<div class="field"><label>성별</label><select id="cmSex">' +
          '<option value=""' + (!c.sex ? ' selected' : '') + '>선택 안 함</option>' +
          '<option value="남"' + (c.sex === '남' ? ' selected' : '') + '>남</option>' +
          '<option value="여"' + (c.sex === '여' ? ' selected' : '') + '>여</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>연락처</label><input id="cmPhone" value="' + esc(c.phone) + '" inputmode="tel" placeholder="010-0000-0000"></div>' +
        '<div class="field"><label>직업</label><input id="cmJob" value="' + esc(c.job) + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:9px"><label>주소</label><input id="cmAddr" value="' + esc(c.address) + '" placeholder="청구서·동의서에 인쇄됩니다"></div>' +
      '<div class="field" style="margin-top:9px"><label>메모</label><textarea id="cmMemo">' + esc(c.memo) + '</textarea></div>' +
      (isNew ? '<div class="note blue" style="margin-top:10px">저장하면 이 고객의 보장분석·심평원·실손·청구서·동의서가 한 묶음으로 시작됩니다.</div>' : '');
    modal({
      title: isNew ? '고객 추가' : '고객 정보 수정',
      body: body,
      foot: (isNew ? '' : '<button class="btn ghost" data-act="cust-del">고객 삭제</button>') +
            '<button class="btn ghost" data-act="modal-close">취소</button>' +
            '<button class="btn primary" data-act="cust-save">저장</button>'
    });
    var save = IP.$('#modalRoot [data-act="cust-save"]');
    save.onclick = function () {
      var name = IP.$('#cmName').value.trim();
      if (!name) { toast('이름을 넣어 주세요'); return; }
      var target = c;
      if (isNew) { st().customers.push(target); st().active = target.id; }
      target.name = name;
      target.birth = IP.$('#cmBirth').value;
      target.sex = IP.$('#cmSex').value;
      target.phone = IP.$('#cmPhone').value.trim();
      target.job = IP.$('#cmJob').value.trim();
      target.address = IP.$('#cmAddr').value.trim();
      target.memo = IP.$('#cmMemo').value.trim();
      target.upd = Date.now();
      IP.Store.save();
      closeModal();
      renderAll();
      toast(isNew ? '고객을 추가했습니다' : '고객 정보를 저장했습니다');
    };
    var del = IP.$('#modalRoot [data-act="cust-del"]');
    if (del) del.onclick = function () {
      closeModal();
      confirmBox('‘' + esc(c.name) + '’ 고객의 자료(증권·진료기록·청구서)를 모두 지웁니다. 되돌릴 수 없습니다.', '삭제', function () {
        st().customers = st().customers.filter(function (x) { return x.id !== c.id; });
        st().tomb[c.id] = Date.now();
        st().active = st().customers[0] ? st().customers[0].id : '';
        IP.Store.save();
        renderAll();
        toast('고객을 삭제했습니다');
      });
    };
  }

  /* ---------- 증권 모달 ---------- */
  function policyModal(policyId, prefill) {
    var c = cur();
    if (!c) return;
    var p = policyId ? c.policies.filter(function (x) { return x.id === policyId; })[0] : Object.assign(D.emptyPolicy(), prefill || {});
    if (!p) return;
    var isNew = !policyId;
    var insOpts = ['<option value="">선택</option>'].concat(D.INSURERS.map(function (x) {
      return '<option value="' + esc(x.name) + '"' + (p.insurer === x.name ? ' selected' : '') + '>' + esc(x.name) + '</option>';
    })).join('');
    var pillarInputs = D.PILLARS.filter(function (x) { return x.key !== 'drive'; }).map(function (x) {
      var raw = (p.covers || {})[x.key];
      var amt = Number(raw && raw.amount != null ? raw.amount : raw) || 0;
      return '<div class="field"><label class="q">' + esc(x.short) + '</label><input type="text" inputmode="numeric" data-money="1" data-pc="' + x.key + '" value="' + (amt ? IP.fmtNum(amt) : '') + '" placeholder="0"></div>';
    }).join('') +
      ['drive_agreement', 'drive_lawyer', 'drive_fine'].map(function (k) {
        var d = D.PILLAR_MAP[k];
        var raw = (p.covers || {})[k];
        var amt = Number(raw && raw.amount != null ? raw.amount : raw) || 0;
        return '<div class="field"><label class="q">' + esc(d.name) + '</label><input type="text" inputmode="numeric" data-money="1" data-pc="' + k + '" value="' + (amt ? IP.fmtNum(amt) : '') + '" placeholder="0"></div>';
      }).join('');

    modal({
      title: isNew ? '증권 추가' : '증권 수정',
      wide: true,
      body:
        '<div class="grid2">' +
          '<div class="field"><label>보험사</label><select id="pmInsurer">' + insOpts + '</select></div>' +
          '<div class="field"><label>상품명</label><input id="pmProduct" value="' + esc(p.product) + '" placeholder="예) 무배당 종합보험"></div>' +
        '</div>' +
        '<div class="grid3" style="margin-top:9px">' +
          '<div class="field"><label>증권번호</label><input id="pmNo" value="' + esc(p.policyNo) + '"></div>' +
          '<div class="field"><label>가입일</label><input id="pmStart" type="date" value="' + esc(p.startDate) + '"></div>' +
          '<div class="field"><label>월 보험료(원)</label><input id="pmMonthly" type="text" inputmode="numeric" data-money="1" value="' + (p.monthly ? IP.fmtNum(p.monthly) : '') + '"></div>' +
        '</div>' +
        '<div class="card-head" style="margin:13px 0 6px"><h2 style="font-size:13px">담보 금액</h2><span class="tiny">원 단위 · 비어 있으면 미가입</span></div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:7px">' + pillarInputs + '</div>' +
        '<div class="note blue" style="margin-top:10px">금액을 넣으면 25개 보장 항목에 자동 합산됩니다. 실손은 담보 금액 대신 “가입” 여부만 표시됩니다.</div>',
      foot: (isNew ? '' : '<button class="btn ghost" data-act="pol-del-modal">삭제</button>') +
            '<button class="btn ghost" data-act="modal-close">취소</button>' +
            '<button class="btn primary" data-act="pol-save">저장</button>'
    });
    IP.$('#modalRoot [data-act="pol-save"]').onclick = function () {
      var covers = {};
      IP.$$('#modalRoot [data-pc]').forEach(function (inp) {
        var v = Number(String(inp.value).replace(/[,\s]/g, '')) || 0;
        if (v > 0) covers[inp.getAttribute('data-pc')] = { amount: v };
      });
      p.insurer = IP.$('#pmInsurer').value;
      p.product = IP.$('#pmProduct').value.trim();
      p.policyNo = IP.$('#pmNo').value.trim();
      p.startDate = IP.$('#pmStart').value;
      p.monthly = Number(String(IP.$('#pmMonthly').value).replace(/[,\s]/g, '')) || 0;
      p.covers = covers;
      p.upd = Date.now();
      if (isNew) c.policies.push(p);
      /* 수동으로 넣은 기둥 값은 유지 */
      D.recomputePillars(c);
      c.upd = Date.now();
      IP.Store.save();
      closeModal();
      renderAll();
      toast(isNew ? '증권을 추가했습니다' : '증권을 저장했습니다');
    };
    var delBtn = IP.$('#modalRoot [data-act="pol-del-modal"]');
    if (delBtn) delBtn.onclick = function () {
      closeModal();
      confirmBox('이 증권을 삭제할까요? 담보 합산에서 빠집니다.', '삭제', function () {
        c.policies = c.policies.filter(function (x) { return x.id !== p.id; });
        c.upd = Date.now();
        D.recomputePillars(c);
        IP.Store.save();
        renderAll();
        toast('증권을 삭제했습니다');
      });
    };
  }

  /* ---------- 서명 ---------- */
  function signatureModal() {
    var c = cur();
    if (!c) return;
    modal({
      title: '청구인 서명',
      body: '<div class="tiny" style="margin-bottom:8px">손가락이나 마우스로 서명해 주세요. 서명은 이 기기에 암호화되어 저장되고 인쇄물에만 쓰입니다.</div>' +
        '<canvas class="sigpad" id="sigPad"></canvas>' +
        '<div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="sig-reset">다시 쓰기</button>' +
        '<span class="spacer"></span><span class="tiny">서명 후 저장을 누르세요</span></div>',
      foot: '<button class="btn ghost" data-act="modal-close">취소</button>' +
            '<button class="btn primary" data-act="sig-save">서명 저장</button>'
    });
    var cv = IP.$('#sigPad');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = cv.getBoundingClientRect();
    cv.width = Math.max(320, rect.width * dpr);
    cv.height = 200 * dpr;
    var ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#101a2b';
    var drawing = false, dirty = false, last = null;
    function pos(e) {
      var r = cv.getBoundingClientRect();
      var t = e.touches ? e.touches[0] : e;
      return { x: t.clientX - r.left, y: t.clientY - r.top };
    }
    function down(e) { e.preventDefault(); drawing = true; last = pos(e); }
    function move(e) {
      if (!drawing) return;
      e.preventDefault();
      var p = pos(e);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p; dirty = true;
    }
    function up() { drawing = false; }
    cv.addEventListener('mousedown', down); cv.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    cv.addEventListener('touchstart', down, { passive: false });
    cv.addEventListener('touchmove', move, { passive: false });
    cv.addEventListener('touchend', up);
    IP.$('#modalRoot [data-act="sig-reset"]').onclick = function () { ctx.clearRect(0, 0, cv.width, cv.height); dirty = false; };
    IP.$('#modalRoot [data-act="sig-save"]').onclick = function () {
      if (!dirty) { toast('서명을 먼저 해 주세요'); return; }
      c.claim.signature = cv.toDataURL('image/png');
      c.upd = Date.now();
      IP.Store.save();
      closeModal();
      renderView();
      toast('서명을 저장했습니다');
    };
  }

  /* ---------- 미리보기 ---------- */
  function preview(html, name) {
    modal({
      title: '미리보기',
      full: true,
      body: '<div class="preview" id="pvBox">' + html + '</div>',
      foot: '<button class="btn ghost" data-act="modal-close">닫기</button>' +
            '<button class="btn ghost" data-act="pv-png">🖼 PNG 저장</button>' +
            '<button class="btn primary" data-act="pv-print">🖨 인쇄 / PDF 저장</button>'
    });
    IP.$('#modalRoot [data-act="pv-print"]').onclick = function () { printHtml(html); };
    IP.$('#modalRoot [data-act="pv-png"]').onclick = function () {
      var sheet = IP.$('#pvBox .sheet');
      if (!sheet) return;
      IP.Export.toPng(sheet, name || '보험워크스페이스').then(function (r) {
        toast(r.name + ' 저장 완료');
      }).catch(function (e) { toast(e.message || '이미지를 만들지 못했습니다'); });
    };
  }
  function printHtml(html) {
    IP.$('#printRoot').innerHTML = html;
    IP.Export.print();
  }

  /* ---------- 설정 ---------- */
  function settingsModal() {
    var d = designer();
    var sync = IP.Sync.info();
    var on = IP.Sync.isOn();
    var body = '' +
      '<div class="card-head"><h2>👤 설계사 정보</h2><span class="tiny">인쇄물 머리·꼬리말에 들어갑니다</span></div>' +
      '<div class="grid2">' +
        '<div class="field"><label>이름</label><input id="stName" value="' + esc(d.name) + '"></div>' +
        '<div class="field"><label>소속</label><input id="stOrg" value="' + esc(d.org) + '" placeholder="예) OO보험 순천지점"></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>자격·등록번호</label><input id="stLicense" value="' + esc(d.license) + '" placeholder="예) 손해보험 설계사"></div>' +
        '<div class="field"><label>연락처</label><input id="stPhone" value="' + esc(d.phone) + '" inputmode="tel"></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:9px">' +
        '<div class="field"><label>이메일</label><input id="stEmail" value="' + esc(d.email) + '" inputmode="email"></div>' +
        '<div class="field"><label>주소</label><input id="stAddr" value="' + esc(d.addr) + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:9px"><label>메모</label><input id="stMemo" value="' + esc(d.memo) + '"></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn primary sm" data-act="st-save">설계사 정보 저장</button></div>' +

      '<div class="card-head" style="margin:18px 0 8px"><h2>🔐 잠금</h2><span class="tiny">' + (IP.Store.lockRec ? 'PIN 잠금 켜짐' : 'PIN 잠금 꺼짐') + '</span></div>' +
      (IP.Store.lockRec
        ? '<div class="row"><button class="btn sm ghost" data-act="pin-change">PIN 변경</button><button class="btn sm ghost" data-act="pin-off">PIN 잠금 해제</button><button class="btn sm ghost" data-act="lock-now">지금 잠그기</button></div>'
        : '<div class="tiny" style="margin-bottom:8px">PIN 을 정하면 앱을 열 때마다 PIN 을 확인하고, 2시간 무입력이면 자동으로 잠깁니다. PIN 은 SHA-256 검증값으로만 저장됩니다.</div>' +
          '<button class="btn primary sm" data-act="pin-set">PIN 잠금 켜기</button>') +

      '<div class="card-head" style="margin:18px 0 8px"><h2>☁️ 구글 시트 동기화</h2><span class="tiny">' + (on ? '연결됨' : '연결 안 됨') + '</span></div>' +
      '<div class="tiny" style="margin-bottom:8px">기기 사이 백업용입니다. 시트에는 <b>AES-256-GCM 암호문</b>만 올라가고 암호키는 이 기기에만 있습니다.</div>' +
      '<div class="field"><label>Apps Script 웹앱 주소(/exec)</label><input id="syUrl" value="' + esc(sync.url) + '" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<div class="field" style="margin-top:9px"><label>동기화 암호키 <span class="q">6자 이상 · 다른 기기와 같게</span></label><input id="syKey" type="password" placeholder="' + (on ? '저장됨 (바꿀 때만 입력)' : '내가 정한 암호키') + '"></div>' +
      '<div class="row" style="margin-top:10px">' +
        '<button class="btn sm primary" data-act="sync-connect">연결 저장</button>' +
        '<button class="btn sm ghost" data-act="sync-now"' + (on ? '' : ' disabled') + '>지금 동기화</button>' +
        (on ? '<button class="btn sm ghost" data-act="sync-off">연결 해제</button>' : '') +
      '</div>' +
      '<div class="tiny" id="syncMsg" style="margin-top:7px">' + (on ? '마지막 동기화: ' + (sync.at ? new Date(sync.at).toLocaleString('ko-KR') : '없음') + ' · rev ' + (sync.rev || 0) : '') + '</div>' +
      '<div class="row" style="margin-top:8px">' +
        '<button class="btn sm ghost" data-act="sync-guide">📘 설정 3단계 안내</button>' +
        '<button class="btn sm ghost" data-act="sync-code">📄 Apps Script 코드</button>' +
      '</div>' +

      '<div class="card-head" style="margin:18px 0 8px"><h2>📦 자료</h2></div>' +
      '<div class="row">' +
        '<button class="btn sm ghost" data-act="data-export">JSON 내보내기</button>' +
        '<button class="btn sm ghost" data-act="data-clear">고객 자료 비우기</button>' +
        '<button class="btn sm ghost" data-act="data-reset">전체 초기화</button>' +
      '</div>' +
      '<div class="note red" style="margin-top:10px">고객 자료 비우기는 입력한 고객·증권·진료기록·청구서·서명을 즉시 지우고 설계사 본인 정보만 남깁니다. 상담이 끝난 뒤 눌러 주세요.</div>' +
      '<div class="tiny" style="margin-top:12px">설계사 보험 워크스페이스 v1 · 고객 정보는 이 브라우저 안에서만 처리됩니다. PDF·사진은 서버로 전송되지 않습니다.</div>';

    modal({ title: '설정', wide: true, body: body, foot: '<button class="btn primary" data-act="modal-close">닫기</button>' });

    var root = IP.$('#modalRoot');
    function bindAct(sel, fn) { var el = root.querySelector('[data-act="' + sel + '"]'); if (el) el.onclick = fn; }
    bindAct('st-save', function () {
      var s = st();
      s.designer = {
        name: IP.$('#stName').value.trim(), org: IP.$('#stOrg').value.trim(),
        license: IP.$('#stLicense').value.trim(), phone: IP.$('#stPhone').value.trim(),
        email: IP.$('#stEmail').value.trim(), addr: IP.$('#stAddr').value.trim(),
        memo: IP.$('#stMemo').value.trim()
      };
      IP.Store.save();
      renderAll();
      toast('설계사 정보를 저장했습니다');
    });
    function pinFlow(mode) {
      var isChange = mode === 'change', isOff = mode === 'off';
      modal({
        title: isOff ? 'PIN 잠금 해제' : (isChange ? 'PIN 변경' : 'PIN 잠금 켜기'),
        body: (isChange || isOff ? '<div class="field"><label>지금 PIN</label><input id="pinOld" type="password" inputmode="numeric" maxlength="8"></div>' : '') +
          (isOff ? '' : '<div class="field" style="margin-top:9px"><label>' + (isChange ? '새 PIN' : 'PIN') + ' (숫자 4~8자리)</label><input id="pinNew" type="password" inputmode="numeric" maxlength="8"></div>' +
            '<div class="field" style="margin-top:9px"><label>한 번 더</label><input id="pinNew2" type="password" inputmode="numeric" maxlength="8"></div>') +
          '<div class="tiny" style="margin-top:9px">PIN 원문은 저장하지 않고 SHA-256 검증값만 남깁니다. 잊으면 고객 자료를 지우고 새로 시작해야 합니다.</div>',
        foot: '<button class="btn ghost" data-act="modal-close">취소</button><button class="btn primary" data-act="pin-save">확인</button>'
      });
      IP.$('#modalRoot [data-act="pin-save"]').onclick = async function () {
        try {
          if (isOff) {
            await IP.Store.clearLock(IP.$('#pinOld').value);
            toast('PIN 잠금을 해제했습니다');
          } else {
            var a = IP.$('#pinNew').value, b = IP.$('#pinNew2').value;
            if (a !== b) throw new Error('두 PIN 이 다릅니다');
            if (isChange) await IP.Store.changePin(IP.$('#pinOld').value, a);
            else await IP.Store.setLock(a);
            toast('PIN 을 설정했습니다');
          }
          IP.Store.save();
          closeModal();
          settingsModal();
        } catch (e) { toast(e.message || '처리하지 못했습니다'); }
      };
    }
    bindAct('pin-set', function () { pinFlow('set'); });
    bindAct('pin-change', function () { pinFlow('change'); });
    bindAct('pin-off', function () { pinFlow('off'); });
    bindAct('lock-now', function () { closeModal(); lockNow(); });

    bindAct('sync-connect', async function () {
      var url = IP.$('#syUrl').value.trim();
      var key = IP.$('#syKey').value.trim();
      var inf = IP.Sync.info();
      if (key.length < 6) key = ''; /* 이미 저장된 키 유지 */
      try {
        if (key) await IP.Sync.connect(url, key);
        else if (url && inf.key) { /* 주소만 바뀐 경우 */
          var raw = IP.fromB64(inf.key);
          IP.writeJSON(IP.LS.sync, { url: url.replace(/\/+$/, ''), rev: 0, at: Date.now(), key: IP.toB64(raw), auto: true });
        } else throw new Error('동기화 암호키를 6자 이상 넣어 주세요');
        IP.$('#syncMsg').textContent = '연결을 저장했습니다. “지금 동기화”를 눌러 확인하세요.';
        toast('동기화 연결을 저장했습니다');
        settingsModal();
      } catch (e) { toast(e.message || '연결하지 못했습니다'); }
    });
    var sn = root.querySelector('[data-act="sync-now"]');
    if (sn) sn.onclick = async function () {
      sn.disabled = true;
      IP.$('#syncMsg').textContent = '동기화 중…';
      try {
        var r = await IP.Sync.syncNow();
        IP.$('#syncMsg').textContent = '동기화 완료 · 고객 ' + r.customers + '명 · rev ' + r.rev;
        syncBadge('☁️ ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' 동기화');
        renderAll();
        toast('동기화했습니다');
      } catch (e) {
        IP.$('#syncMsg').textContent = e.message || '동기화하지 못했습니다';
        toast(e.message || '동기화하지 못했습니다');
      } finally { sn.disabled = false; }
    };
    bindAct('sync-off', function () {
      IP.Sync.disconnect();
      syncBadge('');
      settingsModal();
      toast('동기화 연결을 해제했습니다');
    });
    bindAct('sync-guide', function () { syncGuide(); });
    bindAct('sync-code', async function () {
      try {
        var code = await IP.Sync.loadScript();
        modal({
          title: 'Apps Script 코드',
          wide: true,
          body: '<div class="tiny" style="margin-bottom:8px">구글 시트 → 확장 프로그램 → Apps Script 에 붙여 넣고, 배포 → 웹앱(실행: 나, 액세스: 모든 사용자)으로 배포하세요.</div>' +
            '<textarea id="gsCode" style="width:100%;height:320px;font-family:ui-monospace,Menlo,monospace;font-size:11px;border:1px solid #e2e8f0;border-radius:10px;padding:9px" readonly>' + esc(code) + '</textarea>',
          foot: '<button class="btn ghost" data-act="modal-close">닫기</button><button class="btn primary" data-act="gs-copy">코드 복사</button>'
        });
        IP.$('#modalRoot [data-act="gs-copy"]').onclick = function () {
          IP.Export.copy(code).then(function (ok) { toast(ok ? '코드를 복사했습니다' : '복사하지 못했습니다. 길게 눌러 복사해 주세요'); });
        };
      } catch (e) { toast(e.message || '코드를 불러오지 못했습니다'); }
    });
    bindAct('data-export', function () {
      var data = { designer: st().designer, customers: st().customers, exportedAt: new Date().toISOString(), app: 'insurance-pro' };
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '보험워크스페이스-백업-' + IP.todayStr() + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast('암호화되지 않은 백업 파일입니다. 보관에 주의하세요');
    });
    bindAct('data-clear', function () {
      closeModal();
      confirmBox('고객 자료(고객·증권·진료기록·청구서·서명)를 지금 모두 지웁니다. 설계사 본인 정보는 남습니다.' +
        (IP.Sync.isOn() ? '<br><br><b>구글 시트 동기화가 켜져 있어 백업(암호문)도 함께 비워집니다.</b>' : ''), '자료 비우기', function () { clearSession(); });
    });
    bindAct('data-reset', function () {
      closeModal();
      confirmBox('설계사 정보·PIN·동기화 설정까지 모두 지우고 처음 상태로 돌립니다.', '전체 초기화', function () {
        ['ip.data.v1', 'ip.dev.v1', 'ip.lock.v1', 'ip.sync.v1', 'ip.fail.v1', 'ip.idle.v1'].forEach(function (k) { IP.removeKey(k); });
        location.reload();
      });
    });
  }

  function syncGuide() {
    modal({
      title: '구글 시트 동기화 3단계',
      wide: true,
      body:
        '<div class="steps"><span class="step on"><b>1</b> 시트 만들기</span><span class="step on"><b>2</b> 코드 붙여넣기</span><span class="step on"><b>3</b> 웹앱 배포</span></div>' +
        '<ol class="tiny" style="font-size:13px;line-height:1.8;padding-left:18px">' +
        '<li>구글 드라이브에서 새 <b>스프레드시트</b>를 만듭니다. (이름은 아무거나)</li>' +
        '<li>메뉴 <b>확장 프로그램 → Apps Script</b> 를 열고, 설정의 “📄 Apps Script 코드”를 복사해 붙여 넣습니다.</li>' +
        '<li><b>배포 → 새 배포 → 유형 웹앱</b>, 실행 “나”, 액세스 “모든 사용자”로 배포합니다.</li>' +
        '<li>나오는 <b>/exec 주소</b>를 복사해 설정의 주소 칸에 넣고, 내가 정한 <b>동기화 암호키</b>를 넣어 연결합니다.</li>' +
        '</ol>' +
        '<div class="note blue" style="margin-top:10px">다른 기기(PC·태블릿)에서는 같은 주소와 <b>같은 암호키</b>를 넣으면 자료가 이어집니다. 암호키가 다르면 시트의 암호문을 열 수 없습니다.</div>' +
        '<div class="note" style="margin-top:8px">시트에는 암호문만 남습니다. 고객 이름·병력·금액은 시트에서 읽을 수 없습니다.</div>',
      foot: '<button class="btn primary" data-act="modal-close">확인</button>'
    });
  }

  function clearSession() {
    IP.Store.clearCustomers(true).then(function () {
      IP.removeKey(IP.LS.ui);
      renderAll();
      toast('고객 자료를 모두 비웠습니다');
    });
  }

  /* ---------- 잠금 ---------- */
  var pinBuf = '';
  function renderPin() {
    var dots = IP.$('#pinDots');
    if (!dots) return;
    dots.innerHTML = '';
    var n = Math.max(4, pinBuf.length);
    for (var i = 0; i < n; i++) {
      var el = document.createElement('i');
      if (i < pinBuf.length) el.className = 'on';
      dots.appendChild(el);
    }
  }
  async function tryUnlock() {
    try {
      await IP.Store.unlock(pinBuf);
      pinBuf = '';
      renderPin();
      IP.$('#lockMsg').textContent = '';
      IP.$('#lockScreen').hidden = true;
      IP.$('#app').hidden = false;
      IP.Idle.touch();
      renderAll();
    } catch (e) {
      IP.$('#lockMsg').textContent = e.message || 'PIN 이 맞지 않습니다';
      pinBuf = '';
      renderPin();
    }
  }
  function lockNow() {
    if (!IP.Store.lockRec) { toast('설정에서 PIN 잠금을 먼저 켜 주세요'); return; }
    IP.Store.locked = true;
    pinBuf = '';
    renderPin();
    IP.$('#lockMsg').textContent = '';
    IP.$('#lockScreen').hidden = false;
    IP.$('#app').hidden = true;
    closeModal();
  }
  function autoLock() {
    if (!IP.Store.lockRec) {
      IP.Idle.touch();
      toast('2시간 넘게 입력이 없었습니다. 설정에서 PIN 잠금을 켜 두면 자동으로 잠기고 고객 자료가 비워집니다.', 4200);
      return;
    }
    IP.Store.clearCustomers(false).then(function () {
      lockNow();
      toast('2시간 무입력이라 고객 자료를 비우고 잠갔습니다');
    });
  }

  IP.UI = {
    init: function () {
      renderPin();
      renderAll();
      IP.Idle.touch();
      IP.Idle.check();
      var inf = IP.Sync.info();
      if (IP.Sync.isOn()) {
        syncBadge('☁️ ' + (inf.at ? new Date(inf.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '') + ' 동기화');
        IP.Sync.syncNow().then(function () { onSynced(); }).catch(function () { syncBadge('☁️ 동기화 대기'); });
      }
    },
    renderAll: renderAll, renderView: renderView, go: go, toast: toast, syncBadge: syncBadge, onSynced: onSynced,
    modal: modal, closeModal: closeModal, confirmBox: confirmBox, preview: preview, printHtml: printHtml,
    customerModal: customerModal, policyModal: policyModal, signatureModal: signatureModal, settingsModal: settingsModal,
    syncGuide: syncGuide, clearSession: clearSession, lockNow: lockNow, autoLock: autoLock,
    updateSilbi: updateSilbi, silbiInput: silbiInput, tryUnlock: tryUnlock, pinKey: function (k) {
      if (k === 'del') { pinBuf = pinBuf.slice(0, -1); renderPin(); return; }
      if (k === 'ok') { tryUnlock(); return; }
      if (pinBuf.length < 8) { pinBuf += k; renderPin(); if (pinBuf.length >= 4) { /* 자동 시도하지 않음 */ } }
    },
    getView: function () { return view; }
  };
})(window);
