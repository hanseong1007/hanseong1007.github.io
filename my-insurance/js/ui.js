/* ============================================================
   우리 가족 보험 보장분석 — ui.js
   화면 그리기와 조작
   ============================================================ */
(function (global) {
  'use strict';
  var MI = global.MI, D = MI.Data;
  var esc = MI.esc, money = MI.money, won = MI.won;

  function el(id) { return document.getElementById(id); }
  function st() { return MI.Store.state; }
  function me() { return D.activeMember(st()); }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var toastTimer = null;
  function toast(msg, isErr) {
    var t = el('toast');
    t.textContent = msg;
    t.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, isErr ? 4200 : 2600);
  }

  /* ---------- 시트(모달) ---------- */
  var sheetStack = [];
  function openSheet(html, onMount) {
    var root = el('modalRoot');
    var wrap = document.createElement('div');
    wrap.className = 'backdrop';
    wrap.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><button class="close" data-close aria-label="닫기">✕</button>' + html + '</div>';
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
    root.appendChild(wrap);
    var xb = wrap.querySelector('[data-close]');
    if (xb) xb.onclick = closeSheet;
    sheetStack.push(wrap);
    document.body.style.overflow = 'hidden';
    var sheet = wrap.firstElementChild;
    if (onMount) onMount(sheet, wrap);
    return sheet;
  }
  function closeSheet() {
    var w = sheetStack.pop();
    if (w && w.parentNode) w.parentNode.removeChild(w);
    if (!sheetStack.length) document.body.style.overflow = '';
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetStack.length) closeSheet(); });

  function confirmSheet(title, body, okLabel, onOk, danger) {
    openSheet(
      '<h3>' + esc(title) + '</h3><div class="sub">' + body + '</div>' +
      '<div class="row" style="margin-top:16px">' +
      '<button class="btn ghost" data-x="no" style="flex:1">취소</button>' +
      '<button class="btn ' + (danger ? 'primary' : 'primary') + '" data-x="ok" style="flex:1;' + (danger ? 'background:linear-gradient(135deg,#e5484d,#f06b6b)' : '') + '">' + esc(okLabel) + '</button></div>',
      function (sheet) {
        $('[data-x="no"]', sheet).onclick = closeSheet;
        $('[data-x="ok"]', sheet).onclick = function () { closeSheet(); onOk(); };
      }
    );
  }

  /* ---------- 숫자 ---------- */
  function numOf(v) {
    if (typeof v === 'number') return Math.max(0, Math.round(v));
    var s = String(v == null ? '' : v).trim();
    if (!s) return 0;
    if (/^[\d,]+$/.test(s)) return Number(s.replace(/,/g, '')) || 0;
    return MI.Parse.amountOf(s);
  }
  function scorer(s) {
    return Math.max(0, Math.min(100, Math.round(((s.ok + s.low * 0.5) / 25) * 100)));
  }

  /* ---------- 탭 ---------- */
  var view = 'home';
  function go(name) {
    view = name;
    ['home', 'policy', 'silbi', 'drive', 'report'].forEach(function (v) {
      var sec = el('v-' + v);
      if (sec) sec.hidden = v !== name;
    });
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.go === name); });
    try { global.scrollTo(0, 0); } catch (e) {}
    if (name === 'home') renderHome();
    if (name === 'policy') renderPolicies();
    if (name === 'silbi') renderSilbi();
    if (name === 'drive') renderDrive();
    if (name === 'report') renderReport();
  }

  /* ---------- 공통 조각 ---------- */
  function commit() {
    st().members.forEach(D.recompute);
    MI.Store.save();
    MI.Sync.schedule();
    renderAll();
  }

  function famTabsHTML() {
    var s = st();
    return s.members.map(function (m) {
      var stat = D.memberStats(m);
      return '<button data-mid="' + m.id + '" class="' + (m.id === s.active ? 'on' : '') + '">' +
        '<span class="dot"></span>' + esc(m.name) + (m.role && m.role !== m.name ? '<span style="opacity:.65;font-weight:600">' + esc(m.role) + '</span>' : '') + '</button>';
    }).join('') + '<button class="add" data-add-member="1">+ 가족</button>';
  }

  function renderFam() {
    var box = el('famTabs');
    box.innerHTML = famTabsHTML();
    $$('#famTabs button[data-mid]').forEach(function (b) {
      b.onclick = function () { st().active = b.dataset.mid; MI.Store.save(); renderAll(); };
    });
    var add = $('#famTabs [data-add-member]', box);
    if (add) add.onclick = function () { memberSheet(null); };
  }

  /* ---------- 홈 ---------- */
  function heroHTML(m, s) {
    return '<div class="hero">' +
      '<div class="who">' + esc(m.name) + (m.role && m.role !== m.name ? ' <em>' + esc(m.role) + (m.birth ? ' · ' + esc(m.birth.slice(0, 4)) + '년생' : '') + '</em>' : (m.birth ? ' <em>' + esc(m.birth.slice(0, 4)) + '년생</em>' : '')) + '</div>' +
      '<div class="amount">' + won(s.premium) + '<small>/월 · ' + s.policies + '건</small></div>' +
      '<div class="sub">25개 기둥 가운데 ' + s.covered + '개를 채웠어요</div>' +
      '<div class="hero-grid">' +
      '<div><div class="k">보장 점수</div><div class="v">' + scorer(s) + '점</div></div>' +
      '<div><div class="k">총 보장액</div><div class="v">' + (s.total ? money(s.total) : '—') + '</div></div>' +
      '<div><div class="k">부족</div><div class="v warn">' + s.low + '개</div></div>' +
      '<div><div class="k">미가입</div><div class="v bad">' + s.none + '개</div></div>' +
      '</div></div>';
  }

  function familyCardHTML(s) {
    if (s.members.length < 2) return '';
    var cur = st().active;
    return '<div class="card"><div class="card-head"><h2>가족 전체</h2><span class="tiny">월 ' + won(s.premium) + '</span></div>' +
      '<div class="famrow">' + s.members.map(function (m) {
        var ms = D.memberStats(m);
        return '<button class="famcard ' + (m.id === cur ? 'on' : '') + '" data-sw="' + m.id + '">' +
          '<div class="n">' + esc(m.name) + '</div>' + (m.role && m.role !== m.name ? '<div class="r">' + esc(m.role) + '</div>' : (m.birth ? '<div class="r">' + esc(m.birth.slice(0, 4)) + '년생</div>' : '<div class="r">&nbsp;</div>')) +
          '<div class="p">' + won(ms.premium) + '</div><div class="s">' + ms.covered + '/25 기둥 · ' + scorer(ms) + '점</div></button>';
      }).join('') + '</div></div>';
  }

  function shortageHTML(m) {
    var imp = ['cancer', 'brain', 'heart', 'silbi', 'drive', 'disability'];
    var rows = imp.map(function (k) {
      var p = MI.PILLAR_MAP[k], s = D.statusOf(m, p);
      return { p: p, s: s };
    }).filter(function (r) { return r.s.k === 'none' || r.s.k === 'low'; });
    var dup = MI.PILLARS.filter(function (p) { return D.statusOf(m, p).k === 'dup'; });
    if (!rows.length && !dup.length) {
      var s2 = D.memberStats(m);
      return '<div class="card"><div class="card-head"><h2>지금 보장 상태</h2></div><div class="note green">핵심 담보(암·뇌·심장·실손·운전자·후유장해)는 다 채워져 있어요.' +
        (s2.none ? ' 아래 25개 기둥 가운데 아직 비어 있는 ' + s2.none + '개를 함께 살펴보세요.' : '') + '</div></div>';
    }
    return '<div class="card"><div class="card-head"><h2>먼저 챙길 보장</h2><span class="tiny">권장액 기준</span></div>' +
      (rows.length ? '<div class="plist">' + rows.map(function (r) {
        var cur = Number((m.pillars[r.p.key] || {}).amount) || 0;
        return '<button class="pitem" data-pk="' + r.p.key + '"><div class="ic" style="background:' + MI.GROUPS[r.p.group].soft + '">' + MI.GROUPS[r.p.group].icon + '</div>' +
          '<div class="tx"><b>' + esc(r.p.name) + '</b><span>' + (cur ? '지금 ' + money(cur) : '아직 없어요') + ' · 권장 ' + (r.p.rec ? money(r.p.rec) : '-') + '</span></div>' +
          '<div class="rt"><span class="badge b-' + r.s.k + '" style="position:static">' + r.s.label + '</span></div></button>';
      }).join('') + '</div>' : '') +
      (dup.length ? '<div class="note" style="margin-top:10px">같은 담보가 2건 이상 겹쳐 있어요: ' + dup.map(function (p) { return esc(p.name); }).join(', ') + '. 보험료를 줄일 수 있는지 확인해 보세요.</div>' : '') +
      '</div>';
  }

  function pillarsHTML(m) {
    var out = '';
    Object.keys(MI.GROUPS).forEach(function (g) {
      var G = MI.GROUPS[g];
      var ps = MI.PILLARS.filter(function (p) { return p.group === g; });
      var cov = ps.filter(function (p) { return D.statusOf(m, p).k !== 'none'; }).length;
      out += '<div class="ghead"><span class="chip" style="background:' + G.color + '">' + G.icon + ' ' + G.name + '</span><h3>' + G.name + ' 보장</h3><span class="cnt">' + cov + '/' + ps.length + '</span></div>';
      out += '<div class="pgrid">' + ps.map(function (p) { return pillarCard(m, p); }).join('') + '</div>';
    });
    return out;
  }

  function pillarCard(m, p) {
    var G = MI.GROUPS[p.group], s = D.statusOf(m, p);
    var row = m.pillars[p.key] || {};
    var amt = Number(row.amount) || 0;
    var val, unit = p.unit;
    if (p.key === 'silbi') {
      var sg = D.silbiOf(m).filter(function (x) { return x.covered && x.gen; })[0];
      val = amt || sg ? '가입' : '미가입';
      unit = sg ? sg.gen + '세대 · ' + money(amt || 50000000) : '자기부담률로 확인';
    } else if (p.key === 'drive') {
      val = (row.count || 0) + '/3';
      unit = '3개 담보 중 가입';
    } else {
      val = amt ? money(amt) : '미가입';
      unit = amt ? p.unit : '눌러서 넣기';
    }
    return '<button class="pill ' + s.k + '" data-pk="' + p.key + '" style="--gc:' + G.color + '">' +
      '<div class="pn">' + esc(p.name) + '</div>' +
      '<div class="pv ' + (amt || p.key === 'drive' ? '' : 'none') + '">' + esc(val) + '</div>' +
      '<div class="pu">' + esc(unit) + '</div>' +
      '<span class="badge b-' + s.k + '">' + s.label + '</span></button>';
  }

  function emptyCardHTML() {
    return '<div class="card" style="background:linear-gradient(150deg,#fff,#f2fbfb);border:1px dashed #bfe6e4">' +
      '<div style="text-align:center;padding:6px 4px 2px"><div style="font-size:38px">📄</div>' +
      '<h2 style="font-size:17px;font-weight:900;margin-top:6px">증권 한 장으로 3분 만에 정리</h2>' +
      '<p class="tiny" style="margin-top:4px">보험증권 PDF나 사진을 올리면 25개 핵심 보장을 자동으로 채워 드려요.<br>서버로 보내지 않고 이 폰 안에서만 읽어요.</p></div>' +
      '<div class="row" style="margin-top:14px"><button class="btn primary block" id="emptyExample">예시 증권 불러오기</button></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn ghost block" id="emptyUpload">증권 PDF · 사진 올리기</button></div>' +
      '</div>';
  }

  function renderHome() {
    var m = me(), s = D.memberStats(m);
    var fam = D.familyStats(st());
    var html = '';
    var has = m.policies.length || Object.keys(m.pillars).some(function (k) { return Number((m.pillars[k] || {}).amount) > 0; });
    if (!has) html += emptyCardHTML();
    html += heroHTML(m, s);
    html += familyCardHTML(Object.assign({}, fam, { members: st().members }));
    html += shortageHTML(m);
    html += pillarsHTML(m);
    html += '<p class="tiny" style="padding:4px 4px 12px">권장액은 일반적인 참고 기준이에요. 실제 보장은 가입한 약관과 지급 조건에 따릅니다.</p>';
    var box = el('v-home');
    box.innerHTML = html;

    $$('#v-home [data-pk]').forEach(function (b) { b.onclick = function () { pillarSheet(b.dataset.pk); }; });
    $$('#v-home [data-sw]').forEach(function (b) { b.onclick = function () { st().active = b.dataset.sw; MI.Store.save(); renderAll(); }; });
    var ex = el('emptyExample'); if (ex) ex.onclick = loadExample;
    var up = el('emptyUpload'); if (up) up.onclick = function () { go('policy'); setTimeout(function () { var f = el('fileInput'); if (f) f.click(); }, 120); };
  }

  /* ---------- 기둥 시트 ---------- */
  function pillarSheet(key) {
    var m = me(), p = MI.PILLAR_MAP[key];
    if (!p) return;
    if (key === 'drive') { go('drive'); return; }
    var G = MI.GROUPS[p.group];
    var row = m.pillars[key] || {};
    var amt = Number(row.amount) || 0;
    var from = m.policies.filter(function (pol) { return Number((pol.covers[key] || {}).amount) > 0; });

    var extra = '';
    if (key === 'silbi') {
      var sg = D.silbiOf(m)[0];
      if (sg && sg.gen) {
        var info = MI.silbiInfo(sg.gen);
        extra = '<div class="note blue">이 실비는 <b>' + info.name + '</b> (자기부담 ' + esc(info.self) + ')예요. 자세한 비교는 <b>실비</b> 탭에서 볼 수 있어요.</div>';
      }
    }

    openSheet(
      '<h3>' + esc(p.name) + '</h3>' +
      '<div class="sub">' + G.icon + ' ' + G.name + (p.rec ? ' · 권장 ' + money(p.rec) + ' (' + esc(p.unit) + ')' : ' · ' + esc(p.unit)) + '</div>' +
      '<div style="display:flex;align-items:baseline;gap:8px;margin:2px 0 12px"><b style="font-size:26px;font-weight:900;letter-spacing:-.04em">' + (amt ? money(amt) : '미가입') + '</b>' +
      (from.length ? '<span class="tiny">증권 ' + from.length + '건에서 계산</span>' : '<span class="tiny">직접 넣을 수 있어요</span>') + '</div>' +
      (from.length ? '<div class="plist" style="margin-bottom:12px">' + from.map(function (pol) {
        return '<div class="pitem"><div class="ic">📄</div><div class="tx"><b>' + esc(pol.insurer || '보험사 미상') + '</b><span>' + esc(pol.product || '상품명 미상') + '</span></div><div class="rt"><b>' + money(Number((pol.covers[key] || {}).amount) || 0) + '</b></div></div>';
      }).join('') + '</div>' : '') +
      '<div class="field"><label>보장금액</label><input id="pvAmount" value="' + (amt ? MI.fmtNum(amt) : '') + '" placeholder="예) 30000000 또는 3천만" inputmode="numeric"></div>' +
      '<div class="field"><label>메모</label><input id="pvMemo" value="' + esc(row.memo || '') + '" placeholder="예) 2019년 가입, 80세 만기"></div>' +
      extra +
      '<div class="note" style="margin-bottom:14px">💡 ' + esc(p.tip) + '</div>' +
      '<div class="row">' +
      '<button class="btn primary" id="pvSave" style="flex:1">저장</button>' +
      (row.manual ? '<button class="btn ghost" id="pvReset">증권에서 다시 계산</button>' : '') +
      '</div>',
      function (sheet) {
        $('#pvSave', sheet).onclick = function () {
          var v = numOf($('#pvAmount', sheet).value);
          m.pillars[key] = { amount: v, memo: $('#pvMemo', sheet).value.trim(), manual: true };
          closeSheet(); commit(); toast(v ? money(v) + '으로 저장했어요' : '미가입으로 저장했어요');
        };
        var rb = $('#pvReset', sheet);
        if (rb) rb.onclick = function () {
          m.pillars[key] = { amount: 0, memo: '', manual: false };
          closeSheet(); commit(); toast('증권 금액으로 다시 계산했어요');
        };
      }
    );
  }

  /* ---------- 증권 ---------- */
  var busyFiles = false;
  function renderPolicies() {
    var m = me();
    var list = m.policies.length ? '<div class="plist">' + m.policies.map(function (p) {
      var n = Object.keys(p.covers || {}).length;
      var gen = (function () {
        var c = Number((p.covers.silbi || {}).amount) || 0;
        if (!c) return 0;
        return MI.silbiGen(p.startDate);
      })();
      return '<div class="pitem" data-pid="' + p.id + '"><div class="ic">🏢</div>' +
        '<div class="tx"><b>' + esc(p.insurer || '보험사 미상') + '</b><span>' + esc(p.product || '상품명 미상') + '</span>' +
        '<div style="margin-top:3px"><span class="tag">담보 ' + n + '개</span>' + (p.etc && p.etc.length ? '<span class="tag violet">기타 ' + p.etc.length + '</span>' : '') + (gen ? '<span class="tag teal">실비 ' + gen + '세대</span>' : '') +
        (p.startDate ? '<span class="tag">' + esc(p.startDate) + '</span>' : '') + '</div></div>' +
        '<div class="rt"><b>' + won(p.monthly) + '</b><span>월</span></div></div>';
    }).join('') + '</div>'
      : '<div class="tiny" style="padding:10px 2px">아직 올린 증권이 없어요.</div>';

    el('v-policy').innerHTML =
      '<div class="card">' +
      '<div class="card-head"><h2>' + esc(m.name) + ' 님의 증권</h2><span class="tiny">' + m.policies.length + '건</span></div>' +
      '<div class="drop" id="drop">' +
      '<div class="big">📄</div><b>증권 PDF · 사진을 끌어다 놓으세요</b>' +
      '<span>또는 눌러서 고르기 · 여러 개 한 번에 가능</span>' +
      '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary sm" id="pickFile">파일 고르기</button>' +
      '<button class="btn ghost sm" id="pasteText">글자 붙여넣기</button></div>' +
      '<input type="file" id="fileInput" accept=".pdf,image/*,.txt" multiple hidden>' +
      '</div>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="btn ghost sm" id="btnExample">예시 증권 불러오기</button>' +
      '<button class="btn ghost sm" id="btnImportFile">자료 파일(.json)</button>' +
      '<button class="btn ghost sm" id="btnManual">직접 입력</button>' +
      '</div>' +
      '<p class="tiny" style="margin-top:8px">PDF 글자는 브라우저 안에서 바로 뽑고, 사진·스캔본은 기기 안 OCR로 읽어요. 어디로도 올라가지 않습니다.' + (MI.AI.available() ? ' AI 키가 있어 스캔본은 AI로 한 번 더 확인할 수 있어요.' : '') + '</p>' +
      '</div>' +
      '<div class="card"><div class="card-head"><h2>보유 증권</h2><span class="tiny">눌러서 수정</span></div>' + list + '</div>' +
      '<div class="card"><div class="card-head"><h2>합계</h2></div>' +
      '<div class="row" style="gap:16px"><div><div class="tiny">월 보험료</div><b style="font-size:18px">' + won(D.memberStats(m).premium) + '</b></div>' +
      '<div><div class="tiny">연 납입</div><b style="font-size:18px">' + won(D.memberStats(m).premium * 12) + '</b></div></div></div>';

    configUpload();
    $$('#v-policy [data-pid]').forEach(function (b) { b.onclick = function () { policySheet(b.dataset.pid); }; });
  }

  function configUpload() {
    var drop = el('drop'), input = el('fileInput');
    if (!drop || !input) return;
    el('pickFile').onclick = function () { input.click(); };
    input.onchange = function () { if (input.files && input.files.length) handleFiles(input.files); input.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('hot'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('hot'); }); });
    drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });
    el('btnExample').onclick = loadExample;
    el('btnImportFile').onclick = function () { importDataSheet(); };
    el('btnManual').onclick = function () { reviewSheet({ insurer: '', product: '', monthly: 0, startDate: '', policyNo: '', covers: {} }, '직접 입력'); };
    el('pasteText').onclick = function () { pasteSheet(); };
  }

  function pasteSheet() {
    openSheet(
      '<h3>증권 글자 붙여넣기</h3><div class="sub">보험사 앱·홈페이지에서 복사한 보장내역 글자를 붙여 넣으면 담보를 찾아볼게요.</div>' +
      '<div class="field"><textarea id="pasteBox" rows="8" placeholder="예)&#10;일반암 진단비 30,000,000원&#10;질병수술비 2,000,000원&#10;가입일 2019년 8월 20일"></textarea></div>' +
      '<div class="row"><button class="btn primary" id="pasteGo" style="flex:1">담보 찾기</button></div>',
      function (sheet) {
        $('#pasteGo', sheet).onclick = function () {
          var txt = $('#pasteBox', sheet).value;
          if (!txt.trim()) return toast('글자를 붙여 넣어 주세요', true);
          var p = MI.Parse.parseText(txt, {});
          closeSheet();
          reviewSheet(p, '붙여넣은 글자');
        };
      }
    );
  }

  function progress(title, sub) {    return openSheet(
      '<h3>' + esc(title) + '</h3><div class="sub" id="pgSub">' + esc(sub) + '</div>' +
      '<div style="display:flex;align-items:center;gap:10px;padding:14px 0"><div class="spin"></div><div class="tiny" id="pgTxt">잠시만 기다려 주세요…</div></div>',
      function () {}
    );
  }
  function progressSet(txt) { var e = el('pgTxt'); if (e) e.textContent = txt; }

  /* 암호가 걸린 증권 PDF — 암호를 한 번만 묻는다(어디에도 저장하지 않는다) */
  function askPdfPassword(fileName) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (done) return; done = true; resolve(v); }
      openSheet(
        '<h3>암호가 걸린 PDF</h3>' +
        '<div class="sub">' + esc(fileName || '보험증권') + ' 은(는) 암호가 필요해요. 증권을 열 때 쓰는 암호(생년월일 6자리 등)를 넣어 주세요.</div>' +
        '<div class="field"><label>PDF 암호</label><input id="pdfPw" type="password" inputmode="text" autocomplete="off"></div>' +
        '<div class="note" style="margin-bottom:12px">암호는 이 폰 밖으로 나가지 않아요.</div>' +
        '<div class="row"><button class="btn ghost" id="pdfPwCancel">취소</button><button class="btn primary" id="pdfPwGo" style="flex:1">열기</button></div>',
        function (sheet) {
          var inp = $('#pdfPw', sheet);
          try { inp.focus(); } catch (e) {}
          inp.onkeydown = function (ev) { if (ev.key === 'Enter') { var v = inp.value.trim(); closeSheet(); finish(v || null); } };
          $('#pdfPwCancel', sheet).onclick = function () { closeSheet(); finish(null); };
          $('#pdfPwGo', sheet).onclick = function () { var v = inp.value.trim(); closeSheet(); finish(v || null); };
        }
      );
    });
  }

  async function handleFiles(files) {
    if (busyFiles) return;
    busyFiles = true;
    var arr = Array.prototype.slice.call(files).slice(0, 6);
    try {
      for (var i = 0; i < arr.length; i++) {
        var f = arr[i];
        progress('증권을 읽는 중', (f.name || '파일') + ' · ' + (i + 1) + '/' + arr.length);
        var r = null;
        try {
          r = await MI.Extract.readFile(f, {
            onProgress: function (s, p) {
              if (/scan|OCR|글자/.test(s)) progressSet(s + ' ' + Math.round((p || 0) * 100) + '%');
            }
          });
        } catch (e) {
          if (e && e.code === 'need_password') {
            /* 암호가 걸린 증권 PDF — 증권에 적힌 암호를 한 번만 물어본다 */
            closeSheet();
            var pw = await askPdfPassword(f.name);
            if (!pw) continue;
            progress('증권을 읽는 중', f.name);
            try {
              r = await MI.Extract.readFile(f, { password: pw });
            } catch (e2) {
              closeSheet();
              toast(e2 && e2.code === 'need_password' ? '암호가 맞지 않아요. 다시 한 번 확인해 주세요' : ('읽지 못했어요: ' + (e2.message || '')), true);
              continue;
            }
          } else {
            closeSheet();
            toast('읽지 못했어요: ' + e.message, true);
            continue;
          }
        }
        var parsed = MI.Parse.parseText(r.text || '', { fileName: f.name });
        parsed.raw = (r.text || '').slice(0, 6000);
        parsed.kind = r.kind;
        if (r.note) parsed.note = r.note;
        if ((MI.AI.available()) && (!parsed.ok || Object.keys(parsed.covers).length < 3)) {
          progressSet('AI로 한 번 더 확인하는 중…');
          try {
            var ai = await MI.AI.extractText(r.text || '');
            parsed = mergeParse(parsed, ai);
          } catch (e) { /* 무료 결과로 계속 */ }
        }
        closeSheet();
        reviewSheet(parsed, f.name, r);
      }
    } finally {
      busyFiles = false;
      var s = el('modalRoot');
    }
  }

  function mergeParse(a, b) {
    var out = Object.assign({}, a);
    out.insurer = a.insurer || b.insurer;
    out.product = a.product || b.product;
    out.monthly = a.monthly || b.monthly;
    out.startDate = a.startDate || b.startDate;
    out.policyNo = a.policyNo || b.policyNo;
    out.covers = Object.assign({}, b.covers, a.covers);
    out.byAI = true;
    return out;
  }

  /* 읽은 결과 확인 · 고치기 */
  function reviewSheet(parsed, label, raw) {
    var covers = parsed.covers || {};
    var keys = Object.keys(covers);
    var rows = keys.map(function (k) {
      var p = MI.PILLAR_MAP[k];
      if (!p) return '';
      return '<div class="cv" data-k="' + k + '"><span class="nm">' + esc(p.name) + '</span>' +
        '<input class="cvi" value="' + MI.fmtNum(Number(covers[k].amount) || 0) + '" inputmode="numeric"><button class="cvx" data-del="' + k + '" aria-label="빼기">✕</button></div>';
    }).join('');
    var allOpts = '<option value="">+ 담보 추가…</option>' + MI.PILLARS.filter(function (p) { return !p.summary && !covers[p.key]; }).map(function (p) {
      return '<option value="' + p.key + '">' + esc(p.name) + '</option>';
    }).join('') + MI.DRIVE_COVERS.filter(function (p) { return !covers[p.key]; }).map(function (p) {
      return '<option value="' + p.key + '">' + esc(p.name) + '</option>';
    }).join('');

    openSheet(
      '<h3>' + esc(label || '증권 확인') + '</h3>' +
      '<div class="sub">' + (Object.keys(covers).length ? '담보 <b>' + Object.keys(covers).length + '개</b>를 찾았어요. 금액이 다르면 고쳐 주세요.' : '담보를 찾지 못했어요. 직접 넣거나 AI로 다시 읽어 보세요.') + '</div>' +
      '<div class="grid2">' +
      '<div class="field"><label>보험사</label><input id="rvInsurer" value="' + esc(parsed.insurer || '') + '" placeholder="예) DB손해보험"></div>' +
      '<div class="field"><label>가입일</label><input id="rvStart" type="date" value="' + esc(parsed.startDate || '') + '"></div>' +
      '</div>' +
      '<div class="field"><label>상품명</label><input id="rvProduct" value="' + esc(parsed.product || '') + '" placeholder="예) 무배당 종합보험"></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>월 보험료(원)</label><input id="rvMonthly" value="' + (parsed.monthly ? MI.fmtNum(parsed.monthly) : '') + '" inputmode="numeric" placeholder="예) 68000"></div>' +
      '<div class="field"><label>증권번호</label><input id="rvNo" value="' + esc(parsed.policyNo || '') + '"></div>' +
      '</div>' +
      '<div class="field"><label>담보 <span class="tiny">(금액은 원 단위)</span></label><div class="covers" id="rvCovers">' + (rows || '<div class="tiny" style="padding:10px">찾은 담보가 없어요.</div>') + '</div>' +
      '<select id="rvAdd" style="margin-top:8px;width:100%;padding:9px;border:1px solid #e3e8f0;border-radius:10px">' + allOpts + '</select></div>' +
      (MI.AI.available() && raw && raw.text ? '<button class="btn ghost block sm" id="rvAI" style="margin-bottom:10px">🤖 AI로 더 정확히 읽기</button>' : '') +
      '<div class="note" style="margin-bottom:12px">금액이 비어 있는 담보는 저장 뒤 <b>보장</b> 탭에서 언제든 고칠 수 있어요.</div>' +
      '<div class="row"><button class="btn ghost" id="rvCancel">취소</button><button class="btn primary" id="rvSave" style="flex:1">이 증권 저장</button></div>',
      function (sheet) {
        $('#rvAdd', sheet).onchange = function () {
          var k = this.value; if (!k) return;
          var p = MI.PILLAR_MAP[k];
          var box = $('#rvCovers', sheet);
          if (box.querySelector('[data-k="' + k + '"]')) { this.value = ''; return; }
          var d = document.createElement('div');
          d.className = 'cv'; d.dataset.k = k;
          d.innerHTML = '<span class="nm">' + esc(p.name) + '</span><input class="cvi" value="" inputmode="numeric" placeholder="0"><button class="cvx">✕</button>';
          box.appendChild(d);
          this.value = '';
        };
        $('#rvCovers', sheet).addEventListener('click', function (e) {
          var b = e.target.closest('.cvx');
          if (b) b.parentNode.remove();
        });
        $('#rvCancel', sheet).onclick = closeSheet;
        var aiBtn = $('#rvAI', sheet);
        if (aiBtn) aiBtn.onclick = async function () {
          aiBtn.disabled = true; aiBtn.textContent = 'AI가 읽는 중…';
          try {
            var ai = await MI.AI.extractText(raw.text);
            closeSheet();
            reviewSheet(mergeParse(parsed, ai), label + ' · AI', raw);
            toast('AI로 다시 읽었어요');
          } catch (e) {
            toast(e.message, true);
            aiBtn.disabled = false; aiBtn.textContent = '🤖 AI로 더 정확히 읽기';
          }
        };
        $('#rvSave', sheet).onclick = function () {
          var pol = D.emptyPolicy();
          pol.insurer = $('#rvInsurer', sheet).value.trim();
          pol.product = $('#rvProduct', sheet).value.trim();
          pol.startDate = $('#rvStart', sheet).value;
          pol.monthly = numOf($('#rvMonthly', sheet).value);
          pol.policyNo = $('#rvNo', sheet).value.trim();
          pol.source = parsed.kind || 'manual';
          pol.raw = (parsed.raw || '').slice(0, 4000);
          var cv = {};
          $$('.cv', sheet).forEach(function (row) {
            var k = row.dataset.k;
            var v = numOf($('.cvi', row).value);
            if (v > 0) cv[k] = { amount: v, memo: '' };
          });
          pol.covers = cv;
          if (!pol.insurer && !pol.product && !Object.keys(cv).length) { toast('보험사나 담보를 하나는 넣어 주세요', true); return; }
          var m = me();
          var dup = m.policies.filter(function (p) {
            return pol.insurer && p.insurer === pol.insurer && pol.startDate && p.startDate === pol.startDate;
          })[0];
          function push() {
            m.policies.push(pol);
            m.upd = Date.now();
            closeSheet(); commit();
            toast('증권을 저장했어요 · 담보 ' + Object.keys(cv).length + '개');
          }
          if (dup) {
            confirmSheet('같은 증권이 이미 있어요', esc(pol.insurer) + ' ' + esc(pol.startDate) + ' 증권이 이미 있어요. 그대로 더하면 담보 금액이 두 배로 계산돼요.', '그래도 추가', push, true);
            return;
          }
          push();
        };
      }
    );
  }

  function policySheet(id) {
    var m = me();
    var pol = null;
    m.policies.forEach(function (p) { if (p.id === id) pol = p; });
    if (!pol) return;
    var keys = Object.keys(pol.covers || {});
    var rows = keys.map(function (k) {
      var p = MI.PILLAR_MAP[k]; if (!p) return '';
      return '<div class="cv" data-k="' + k + '"><span class="nm">' + esc(p.name) + '</span><input class="cvi" value="' + MI.fmtNum(Number(pol.covers[k].amount) || 0) + '" inputmode="numeric"><button class="cvx">✕</button></div>';
    }).join('');
    var opts = '<option value="">+ 담보 추가…</option>' + MI.PILLARS.filter(function (p) { return !p.summary && !pol.covers[p.key]; }).map(function (p) { return '<option value="' + p.key + '">' + esc(p.name) + '</option>'; }).join('') +
      MI.DRIVE_COVERS.filter(function (p) { return !pol.covers[p.key]; }).map(function (p) { return '<option value="' + p.key + '">' + esc(p.name) + '</option>'; }).join('');

    openSheet(
      '<h3>증권 수정</h3><div class="sub">' + esc(pol.insurer || '보험사 미상') + ' · ' + esc(pol.startDate || '가입일 미상') + '</div>' +
      '<div class="grid2"><div class="field"><label>보험사</label><input id="psInsurer" value="' + esc(pol.insurer) + '"></div>' +
      '<div class="field"><label>가입일</label><input id="psStart" type="date" value="' + esc(pol.startDate) + '"></div></div>' +
      '<div class="field"><label>상품명</label><input id="psProduct" value="' + esc(pol.product) + '"></div>' +
      '<div class="grid2"><div class="field"><label>월 보험료(원)</label><input id="psMonthly" value="' + (pol.monthly ? MI.fmtNum(pol.monthly) : '') + '" inputmode="numeric"></div>' +
      '<div class="field"><label>증권번호</label><input id="psNo" value="' + esc(pol.policyNo) + '"></div></div>' +
      '<div class="field"><label>메모</label><input id="psNotes" value="' + esc(pol.notes) + '" placeholder="예) 4세대 실비, 80세 만기"></div>' +
      '<div class="field"><label>담보</label><div class="covers" id="psCovers">' + (rows || '<div class="tiny" style="padding:10px">담보가 없어요.</div>') + '</div>' +
      '<select id="psAdd" style="margin-top:8px;width:100%;padding:9px;border:1px solid #e3e8f0;border-radius:10px">' + opts + '</select></div>' +
      (pol.etc && pol.etc.length ? '<div class="field"><label>기타 담보 <span class="tiny">(25개 기둥에 없는 담보 · ' + pol.etc.length + '개)</span></label>' +
        '<div class="covers" id="psEtc">' + pol.etc.map(function (e, i) {
          return '<div class="cv" data-etc="' + i + '"><span class="nm">' + esc(e.name) + '</span>' +
            '<b style="font-size:12.5px;text-align:right;padding-right:4px">' + (e.amount ? money(e.amount) + (e.unit ? ' · ' + esc(e.unit) : '') : '—') + '</b>' +
            '<button class="cvx" aria-label="빼기">✕</button></div>';
        }).join('') + '</div></div>' : '') +
      '<div class="row"><button class="btn ghost" id="psDel" style="color:#b42318">삭제</button><button class="btn primary" id="psSave" style="flex:1">저장</button></div>',
      function (sheet) {
        $('#psAdd', sheet).onchange = function () {
          var k = this.value; if (!k) return;
          var p = MI.PILLAR_MAP[k], box = $('#psCovers', sheet);
          if (box.querySelector('[data-k="' + k + '"]')) { this.value = ''; return; }
          var d = document.createElement('div'); d.className = 'cv'; d.dataset.k = k;
          d.innerHTML = '<span class="nm">' + esc(p.name) + '</span><input class="cvi" inputmode="numeric" placeholder="0"><button class="cvx">✕</button>';
          box.appendChild(d); this.value = '';
        };
        $('#psCovers', sheet).addEventListener('click', function (e) { var b = e.target.closest('.cvx'); if (b) b.parentNode.remove(); });
        var etcBox = $('#psEtc', sheet);
        if (etcBox) etcBox.addEventListener('click', function (e) { var b = e.target.closest('.cvx'); if (b) b.parentNode.remove(); });
        $('#psDel', sheet).onclick = function () {
          confirmSheet('이 증권을 지울까요?', '지우면 이 증권의 담보 금액이 보장분석에서 빠져요.', '지우기', function () {
            m.policies = m.policies.filter(function (p) { return p.id !== pol.id; });
            st().tomb[pol.id] = Date.now();
            m.pillars = {}; m.upd = Date.now();
            closeSheet(); commit(); toast('증권을 지웠어요');
          }, true);
        };
        $('#psSave', sheet).onclick = function () {
          pol.insurer = $('#psInsurer', sheet).value.trim();
          pol.product = $('#psProduct', sheet).value.trim();
          pol.startDate = $('#psStart', sheet).value;
          pol.monthly = numOf($('#psMonthly', sheet).value);
          pol.policyNo = $('#psNo', sheet).value.trim();
          pol.notes = $('#psNotes', sheet).value.trim();
          var cv = {};
          $$('#psCovers .cv', sheet).forEach(function (row) {
            var v = numOf($('.cvi', row).value);
            if (v > 0) cv[row.dataset.k] = { amount: v, memo: '' };
          });
          pol.covers = cv;
          if (pol.etc && pol.etc.length) {
            var keep = [];
            $$('#psEtc [data-etc]', sheet).forEach(function (row) {
              var i = Number(row.dataset.etc);
              if (pol.etc[i]) keep.push(pol.etc[i]);
            });
            pol.etc = keep;
          }
          pol.upd = Date.now();
          m.pillars = {}; m.upd = Date.now();
          closeSheet(); commit(); toast('저장했어요');
        };
      }
    );
  }

  /* ---------- 예시 ---------- */
  var SAMPLE_FILES = ['sample/01_종합보험_예시.pdf', 'sample/02_실손의료비_예시.pdf', 'sample/03_운전자보험_예시.pdf'];

  async function loadExample(opts) {
    opts = opts || {};
    var m0 = me();
    if (!opts.force && (m0.policies.length || Object.keys(m0.pillars).some(function (k) { return Number((m0.pillars[k] || {}).amount) > 0; }))) {
      confirmSheet('예시로 바꿀까요?', esc(m0.name) + ' 님의 증권 ' + m0.policies.length + '건이 예시 증권으로 바뀌어요. 지금 자료는 사라져요.', '예시로 바꾸기', function () { loadExample({ force: true }); }, true);
      return;
    }
    if (busyFiles) return;
    busyFiles = true;
    progress('예시 증권을 읽는 중', '진짜 PDF 3장을 무료 규칙 엔진으로 읽어요');
    var policies = [];
    try {
      for (var i = 0; i < SAMPLE_FILES.length; i++) {
        progressSet((i + 1) + '/' + SAMPLE_FILES.length + ' · ' + SAMPLE_FILES[i].split('/').pop());
        var res = await fetch(SAMPLE_FILES[i], { cache: 'no-store' });
        if (!res.ok) throw new Error('예시 파일을 찾지 못했습니다');
        var buf = await res.arrayBuffer();
        var r = await MI.Extract.pdfToText(buf);
        var p = MI.Parse.parseText(r.text, { fileName: SAMPLE_FILES[i] });
        p.raw = r.text.slice(0, 4000);
        p.kind = 'sample';
        if (Object.keys(p.covers).length) policies.push(p);
      }
    } catch (e) {
      console.warn('예시 PDF 읽기 실패', e);
    }

    closeSheet();
    busyFiles = false;

    var totalCovers = policies.reduce(function (n, p) { return n + Object.keys(p.covers).length; }, 0);
    if (policies.length >= 2 && totalCovers >= 6) {
      var m = me();
      m.policies = policies.map(function (p) {
        var pol = D.emptyPolicy();
        pol.insurer = p.insurer; pol.product = p.product; pol.monthly = p.monthly;
        pol.startDate = p.startDate; pol.policyNo = p.policyNo; pol.covers = p.covers;
        pol.source = 'sample'; pol.notes = (p.covers.silbi ? '실비 ' + (MI.silbiGen(p.startDate) || '') + '세대' : '');
        return pol;
      });
      m.upd = Date.now();
      if (st().members.length === 1 && !m.name) m.name = '본인';
      /* 가족 예시도 함께 (처음 써 보는 사람) */
      if (st().members.length === 1) {
        var full = D.sampleState();
        var extra = full.members.slice(1);
        st().members = st().members.concat(extra);
      }
      commit();
      toast('예시 증권 3건에서 담보 ' + totalCovers + '개를 읽었어요');
    } else {
      st().members = D.sampleState().members;
      st().active = st().members[0].id;
      commit();
      toast('예시 자료를 채웠어요');
    }
  }

  function loadSampleAll() {
    confirmSheet('예시 자료로 채울까요?', '지금 이 기기의 가족·증권 기록이 모두 예시 자료로 바뀌어요. 되돌릴 수 없어요.', '예시로 채우기', function () {
      var s = D.sampleState();
      st().members = s.members;
      st().active = s.members[0].id;
      st().tomb = {};
      commit();
      toast('예시 자료를 채웠어요');
    }, true);
  }

  /* ---------- 실비 ---------- */
  function renderSilbi() {
    var m = me();
    var list = D.silbiOf(m);
    var cards = list.length ? list.map(function (x) {
      var info = x.gen ? MI.silbiInfo(x.gen) : null;
      return '<div class="card"><div class="card-head"><h2>' + esc(x.policy.insurer || '실손보험') + '</h2><span class="tag teal">' + (info ? info.name : '세대 확인 필요') + '</span></div>' +
        '<div class="tiny" style="margin-bottom:6px">' + esc(x.policy.product) + ' · ' + esc(x.policy.startDate || '가입일 미상') + ' · ' + won(x.policy.monthly) + '/월</div>' +
        (info ? '<div class="note blue" style="margin-bottom:8px"><b>자기부담</b> ' + esc(info.self) + '</div><div class="tiny">' + esc(info.point) + '</div>' : '<div class="note">가입일을 넣으면 세대를 알려 드려요.</div>') +
        '</div>';
    }).join('') : '<div class="card"><div class="card-head"><h2>실비가 없어요</h2></div><div class="tiny">실손의료비는 병원비를 실제로 낸 만큼 돌려받는 가장 기본 담보예요. 지금 가입하면 5세대이고, 4세대보다 보험료가 약 30% 저렴해요.</div></div>';

    var table = '<div class="card"><div class="card-head"><h2>실비 1~5세대 비교</h2><span class="tiny">가입 시기로 갈려요</span></div>' +
      '<div class="genlist">' +
      MI.SILBI_GENS.map(function (g) {
        var mine = list.some(function (x) { return x.gen === g.gen; });
        return '<button class="genrow ' + (mine ? 'on' : '') + '" data-gen="' + g.gen + '">' +
          '<div class="gt"><b>' + esc(g.name) + '</b>' + (mine ? ' <span class="tag teal">내 것</span>' : '') + '</div>' +
          '<div class="gd">' + esc(g.when) + '</div>' +
          '<div class="gs">자기부담 · ' + esc(g.self) + '</div></button>';
      }).join('') + '</div><p class="tiny" style="margin-top:8px">세대를 누르면 장단점을 볼 수 있어요.</p></div>';

    var detail = '<div id="genDetail"></div>';

    el('v-silbi').innerHTML =
      '<div class="hero" style="background:linear-gradient(135deg,#0b3b4b,#0b7285 55%,#0ea5a4)">' +
      '<div class="who">실손의료비 세대 판별 <em>' + esc(m.name) + '</em></div>' +
      '<div class="amount">' + (list.filter(function (x) { return x.gen; }).map(function (x) { return x.gen; }).sort()[0] || '—') +
      '<small>' + (list.length ? '세대로 가입 중' : '가입 없음') + '</small></div>' +
      '<div class="sub">병원비를 실제로 낸 만큼 돌려받는 핵심 담보</div></div>' +
      cards + table + detail +
      '<div class="card"><div class="card-head"><h2>전환할까?</h2></div><div class="tiny" style="line-height:1.6">' +
      '· 1~4세대는 5세대로 <b>무심사 전환</b>할 수 있어요. 전환 뒤 보험금을 받지 않았다면 6개월 안에 되돌릴 수 있어요.<br>' +
      '· 2026년 11월부터 초기 실손 가입자를 위한 <b>선택형 할인 특약</b>과 <b>계약전환 할인</b>이 시행됐어요.<br>' +
      '· 병원을 자주 가거나 도수치료·비급여 주사를 많이 쓴다면 지금 세대가 유리할 수 있어요.</div></div>';

    $$('#v-silbi [data-gen]').forEach(function (tr) {
      tr.onclick = function () {
        genCard(Number(tr.dataset.gen));
        var box = el('genDetail');
        if (box) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
    });
    var mine = list.filter(function (x) { return x.gen; })[0];
    if (mine) genCard(mine.gen);
  }

  function genCard(gen) {
    var g = MI.silbiInfo(gen);
    if (!g) return;
    var box = el('genDetail');
    if (!box) return;
    box.innerHTML = '<div class="card"><div class="card-head"><h2>' + esc(g.name) + '</h2><span class="tiny">' + esc(g.when) + '</span></div>' +
      '<div class="note blue" style="margin-bottom:10px">' + esc(g.point) + '</div>' +
      '<div style="display:grid;gap:8px">' +
      '<div><div class="tiny" style="font-weight:800;color:#0f7a3d">좋은 점</div>' + g.good.map(function (x) { return '<div class="tiny">· ' + esc(x) + '</div>'; }).join('') + '</div>' +
      '<div><div class="tiny" style="font-weight:800;color:#b42318">아쉬운 점</div>' + g.bad.map(function (x) { return '<div class="tiny">· ' + esc(x) + '</div>'; }).join('') + '</div>' +
      '</div><div class="note" style="margin-top:10px">💡 ' + esc(g.tip) + '</div></div>';
  }

  /* ---------- 운전자 ---------- */
  function renderDrive() {
    var m = me();
    var cards = MI.DRIVE_COVERS.map(function (c) {
      var amt = Number((m.pillars[c.key] || {}).amount) || 0;
      var pct = Math.min(100, Math.round((amt / c.rec) * 100));
      return '<button class="card" data-dk="' + c.key + '" style="width:100%;text-align:left;margin-bottom:8px">' +
        '<div style="display:flex;align-items:center;gap:8px"><b style="font-size:13.5px;flex:1">' + esc(c.name) + '</b>' +
        '<span class="dk-amt ' + (amt >= c.rec ? '' : amt ? 'low' : 'none') + '">' + (amt ? money(amt) : '미가입') + '</span></div>' +
        '<div class="tiny" style="margin-top:2px">권장 ' + money(c.rec) + ' · ' + esc(c.unit) + '</div>' +
        '<div style="height:6px;background:#eef1f6;border-radius:99px;margin-top:7px;overflow:hidden"><i style="display:block;height:100%;width:' + pct + '%;background:linear-gradient(90deg,#f5a524,#e08a00)"></i></div>' +
        '<div class="tiny" style="margin-top:6px">' + esc(c.desc) + '</div></button>';
    }).join('');

    var checks = MI.DRIVE_CHECKS.map(function (c) {
      var on = !!(m.driveChecks || {})[c.key];
      return '<label class="chk"><input type="checkbox" data-ck="' + c.key + '" ' + (on ? 'checked' : '') + '><span>' + esc(c.text) + '</span></label>';
    }).join('');

    var tl = MI.DRIVE_HISTORY.map(function (h) {
      return '<div class="tli"><b>' + esc(h.when) + ' · ' + esc(h.tag) + '</b><div class="t">' + esc(h.title) + '</div><div class="b">' + esc(h.body) + '</div></div>';
    }).join('');

    var n = MI.DRIVE_COVERS.filter(function (c) { return Number((m.pillars[c.key] || {}).amount) > 0; }).length;

    el('v-drive').innerHTML =
      '<div class="hero" style="background:linear-gradient(135deg,#4a2a06,#b45309 55%,#f5a524)">' +
      '<div class="who">운전자보험 필수 담보 <em>' + esc(m.name) + '</em></div>' +
      '<div class="amount">' + n + '/3<small>개 담보 가입</small></div>' +
      '<div class="sub">사고 뒤 형사비용을 메워 주는 보험이에요</div></div>' +
      '<div class="card"><div class="card-head"><h2>핵심 3담보</h2><span class="tiny">눌러서 금액 수정</span></div>' + cards + '</div>' +
      '<div class="card"><div class="card-head"><h2>가입 전 체크리스트</h2><span class="tiny">' + Object.keys(m.driveChecks || {}).filter(function (k) { return m.driveChecks[k]; }).length + '/' + MI.DRIVE_CHECKS.length + '</span></div>' + checks + '</div>' +
      '<div class="card"><div class="card-head"><h2>운전자보험 변천사</h2><span class="tiny">2009 → 지금</span></div><div class="tl">' + tl + '</div>' +
      '<div class="note" style="margin-top:6px">같은 이름의 담보라도 가입 시기와 보험사에 따라 한도·지급 조건이 달라요. 꼭 내 증권의 특약을 확인하세요.</div></div>' +
      '<div class="card"><div class="card-head"><h2>운전자보험, 이렇게 보세요</h2></div>' +
      '<div style="display:grid;gap:10px">' +
      '<div><div class="tiny" style="font-weight:800;color:#0f7a3d">좋은 점</div>' +
      '<div class="tiny">· 자동차보험은 대인·대물 배상만 해요. 형사합의금·벌금·변호사비는 운전자보험이 메워요.<br>' +
      '· 운전을 거의 안 해도 가족이 운전한다면 한 건 있어야 안심이에요.<br>' +
      '· 보험료가 부담되면 교통사고처리지원금·변호사선임비용만이라도 담으세요.</div></div>' +
      '<div><div class="tiny" style="font-weight:800;color:#b42318">아쉬운 점</div>' +
      '<div class="tiny">· 한도 경쟁이 심해 필요보다 큰 금액을 권유받기 쉬워요.<br>' +
      '· 음주·무면허·땛소니 사고는 보상하지 않을 수 있어요.<br>' +
      '· 같은 담보라도 가입 시기·보험사에 따라 자기부담금과 지급 조건이 달라요.</div></div>' +
      '</div></div>';

    $$('#v-drive [data-dk]').forEach(function (b) {
      b.onclick = function () { driveCoverSheet(b.dataset.dk); };
    });
    $$('#v-drive [data-ck]').forEach(function (c) {
      c.onchange = function () {
        m.driveChecks = m.driveChecks || {};
        if (c.checked) m.driveChecks[c.dataset.ck] = true; else delete m.driveChecks[c.dataset.ck];
        m.upd = Date.now(); MI.Store.save(); renderDrive();
      };
    });
  }

  function driveCoverSheet(key) {
    var m = me(), c = MI.PILLAR_MAP[key];
    if (!c) return;
    var amt = Number((m.pillars[key] || {}).amount) || 0;
    openSheet(
      '<h3>' + esc(c.name) + '</h3><div class="sub">권장 ' + money(c.rec) + ' · ' + esc(c.unit) + '</div>' +
      '<div class="field"><label>가입 금액</label><input id="dkAmt" value="' + (amt ? MI.fmtNum(amt) : '') + '" inputmode="numeric" placeholder="예) 100000000 또는 1억"></div>' +
      '<div class="note" style="margin-bottom:12px">' + esc(c.desc) + '</div>' +
      '<div class="row"><button class="btn primary" id="dkSave" style="flex:1">저장</button></div>',
      function (sheet) {
        $('#dkSave', sheet).onclick = function () {
          var v = numOf($('#dkAmt', sheet).value);
          m.pillars[key] = { amount: v, memo: '', manual: true };
          m.upd = Date.now();
          closeSheet(); commit(); toast(v ? money(v) + '으로 저장했어요' : '미가입으로 저장했어요');
        };
      }
    );
  }

  /* ---------- 리포트 ---------- */
  var reportScope = 'member';
  function renderReport() {
    var m = me(), s = D.memberStats(m);
    var scopeBtn = '<div class="row no-print" style="margin-bottom:10px">' +
      '<button class="btn sm ' + (reportScope === 'member' ? 'navy' : 'ghost') + '" data-scope="member">' + esc(m.name) + '</button>' +
      '<button class="btn sm ' + (reportScope === 'family' ? 'navy' : 'ghost') + '" data-scope="family">가족 전체</button>' +
      '<span class="spacer"></span></div>' +
      '<div class="row no-print" style="margin-bottom:12px">' +
      '<button class="btn primary sm" id="btnPrint">🖨️ A4 인쇄 · PDF</button>' +
      '<button class="btn ghost sm" id="btnPng">🖼️ PNG 이미지</button></div>';

    el('v-report').innerHTML = scopeBtn + '<div class="print-sheet" id="reportSheet">' +
      (reportScope === 'member' ? memberReportHTML(m, s) : familyReportHTML()) + '</div>' +
      '<p class="tiny no-print" style="margin-top:10px">인쇄 창에서 “PDF로 저장”을 고르면 PDF 파일이 돼요. 이미지는 이 폰 갤러리·다운로드에 저장돼요.</p>';

    $$('#v-report [data-scope]').forEach(function (b) { b.onclick = function () { reportScope = b.dataset.scope; renderReport(); }; });
    el('btnPrint').onclick = function () {
      var b = el('btnPrint');
      if (b.disabled) return;
      b.disabled = true;
      setTimeout(function () { b.disabled = false; }, 1200);
      MI.Export.print();
    };
    el('btnPng').onclick = async function () {
      var b = el('btnPng'); b.disabled = true; b.textContent = '이미지 만드는 중…';
      try {
        var r = await MI.Export.toPng(el('reportSheet'), '보장분석_' + (reportScope === 'member' ? me().name : '가족') + '_' + MI.todayStr());
        toast('PNG로 저장했어요 (' + Math.round(r.size / 1024) + 'KB)');
      } catch (e) { toast(e.message || '이미지를 만들지 못했어요', true); }
      b.disabled = false; b.textContent = '🖼️ PNG 이미지';
    };
  }

  function memberReportHTML(m, s) {
    var sil = D.silbiOf(m).filter(function (x) { return x.covered; });
    var driveN = MI.DRIVE_COVERS.filter(function (c) { return Number((m.pillars[c.key] || {}).amount) > 0; }).length;
    var rowArr = MI.PILLARS.map(function (p) {
      var stt = D.statusOf(m, p), row = m.pillars[p.key] || {};
      var amt = Number(row.amount) || 0;
      var v = p.key === 'silbi' ? (amt ? '가입 ' + money(amt) : '미가입') : p.key === 'drive' ? (driveN + '/3 가입') : (amt ? money(amt) : '—');
      return '<tr><td>' + esc(p.name) + '</td><td class="n">' + esc(v) + '</td><td>' + esc(stt.label).replace(/ /g, '&nbsp;') + '</td></tr>';
    });
    var cols = '<colgroup><col style="width:46%"><col style="width:34%"><col style="width:20%"></colgroup>';
    function tbl(list, cls) {
      return '<table class="ps-tbl ' + cls + '">' + cols + '<thead><tr><th>담보</th><th>금액</th><th>상태</th></tr></thead><tbody>' + list.join('') + '</tbody></table>';
    }
    var low = MI.PILLARS.filter(function (p) { var k = D.statusOf(m, p).k; return k === 'low' || k === 'none'; });
    return '<div class="ps-head"><div><h2>보험 보장분석 리포트</h2><p>' + esc(m.name) + (m.role && m.role !== m.name ? ' · ' + esc(m.role) : '') + (m.birth ? ' · ' + esc(m.birth) : '') + '</p></div>' +
      '<div class="mark">' + MI.todayStr() + '<br>우리 가족 보험 보장분석</div></div>' +
      '<div class="ps-kpi">' +
      '<div><div class="k">월 보험료</div><div class="v">' + won(s.premium) + '</div></div>' +
      '<div><div class="k">총 보장액</div><div class="v">' + (s.total ? money(s.total) : '—') + '</div></div>' +
      '<div><div class="k">가입 기둥</div><div class="v">' + s.covered + ' / 25</div></div>' +
      '<div><div class="k">보장 점수</div><div class="v">' + scorer(s) + '점</div></div>' +
      '</div>' +
      '<div class="ps-sec">25개 보장 기둥</div>' +
      '<div class="ps-2col ps-wide">' + tbl(rowArr.slice(0, 13)) + tbl(rowArr.slice(13)) + '</div>' +
      tbl(rowArr, 'ps-narrow') +
      '<div class="ps-sec">실손의료비</div>' +
      (sil.length ? sil.map(function (x) {
        var info = x.gen ? MI.silbiInfo(x.gen) : null;
        return '<div style="font-size:10.5px">· ' + esc(x.policy.insurer) + ' — ' + (info ? esc(info.name) : '세대 미상') + ' / 자기부담 ' + (info ? esc(info.self) : '-') + '</div>';
      }).join('') : '<div style="font-size:10.5px">· 가입 없음</div>') +
      '<div class="ps-sec">운전자보험</div>' +
      MI.DRIVE_COVERS.map(function (c) {
        var a = Number((m.pillars[c.key] || {}).amount) || 0;
        return '<div style="font-size:10.5px">· ' + esc(c.name) + ' — ' + (a ? money(a) : '미가입') + ' (권장 ' + money(c.rec) + ')</div>';
      }).join('') +
      '<div class="ps-sec">챙길 보장</div>' +
      (low.length ? '<div style="font-size:10.5px;line-height:1.6">' + low.slice(0, 10).map(function (p) { return esc(p.name) + '(' + D.statusOf(m, p).label + ')'; }).join(' · ') + '</div>' : '<div style="font-size:10.5px">부족한 기둥이 없어요.</div>') +
      '<div class="ps-foot">이 리포트는 입력한 증권 내용과 일반적인 권장액을 기준으로 브라우저 안에서 계산했어요. 실제 보장 여부·금액은 가입한 약관과 지급 조건에 따르며, 보험금 지급을 보장하지 않습니다. 개인정보는 기기 밖으로 전송되지 않았습니다.</div>';
  }

  function familyReportHTML() {
    var s = D.familyStats(st());
    var rows = st().members.map(function (m) {
      var ms = D.memberStats(m);
      var sil = D.silbiOf(m).filter(function (x) { return x.covered && x.gen; })[0];
      return '<tr><td><b>' + esc(m.name) + '</b>' + (m.role && m.role !== m.name ? ' <span style="color:#8894a6">' + esc(m.role) + '</span>' : '') + '</td>' +
        '<td class="n">' + won(ms.premium) + '</td><td class="n">' + ms.policies + '건</td>' +
        '<td class="n">' + (ms.total ? money(ms.total) : '—') + '</td><td class="n">' + ms.covered + '/25</td>' +
        '<td class="n">' + (sil ? sil.gen + '세대' : '—') + '</td></tr>';
    }).join('');
    var low = [];
    st().members.forEach(function (m) {
      MI.PILLARS.forEach(function (p) {
        var k = D.statusOf(m, p).k;
        if (k === 'low' || k === 'none') low.push(m.name + ' ' + p.name);
      });
    });
    return '<div class="ps-head"><div><h2>가족 보장분석 리포트</h2><p>가족 ' + st().members.length + '명 합산</p></div><div class="mark">' + MI.todayStr() + '</div></div>' +
      '<div class="ps-kpi"><div><div class="k">가족 월 보험료</div><div class="v">' + won(s.premium) + '</div></div>' +
      '<div><div class="k">증권</div><div class="v">' + s.policies + '건</div></div>' +
      '<div><div class="k">가입 기둥</div><div class="v">' + s.covered + '/' + (25 * st().members.length) + '</div></div>' +
      '<div><div class="k">연 납입</div><div class="v">' + won(s.premium * 12) + '</div></div></div>' +
      '<div class="ps-sec">가족별 요약</div>' +
      '<table class="ps-tbl"><thead><tr><th>가족</th><th>월 보험료</th><th>증권</th><th>총 보장액</th><th>기둥</th><th>실비</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="ps-sec">비어 있는 보장 (앞 14개)</div><div style="font-size:10.5px;line-height:1.6">' + (low.length ? low.slice(0, 14).map(esc).join(' · ') : '없음') + '</div>' +
      '<div class="ps-foot">입력한 증권 내용을 기준으로 브라우저 안에서 계산했어요. 실제 보장은 약관에 따릅니다. 개인정보는 기기 밖으로 전송되지 않았습니다.</div>';
  }

  /* ---------- 가족 추가/수정 ---------- */
  function memberSheet(id) {
    var s = st();
    var m = id ? D.memberById(s, id) : null;
    openSheet(
      '<h3>' + (m ? '가족 정보 수정' : '가족 추가') + '</h3><div class="sub">이름과 관계만 넣으면 바로 시작할 수 있어요.</div>' +
      '<div class="field"><label>이름</label><input id="mbName" value="' + esc(m ? m.name : '') + '" placeholder="예) 배우자, 박은서"></div>' +
      '<div class="field"><label>관계</label><select id="mbRole">' + ['본인', '배우자', '자녀', '부모', '기타'].map(function (r) {
        return '<option ' + (m && m.role === r ? 'selected' : '') + '>' + r + '</option>';
      }).join('') + '</select></div>' +
      '<div class="grid2"><div class="field"><label>생년월일</label><input id="mbBirth" type="date" value="' + esc(m ? m.birth : '') + '"></div>' +
      '<div class="field"><label>성별</label><select id="mbSex"><option value="">선택</option><option ' + (m && m.sex === '남' ? 'selected' : '') + '>남</option><option ' + (m && m.sex === '여' ? 'selected' : '') + '>여</option></select></div></div>' +
      '<div class="row"><button class="btn primary" id="mbSave" style="flex:1">' + (m ? '저장' : '추가') + '</button>' +
      (m && s.members.length > 1 ? '<button class="btn ghost" id="mbDel" style="color:#b42318">삭제</button>' : '') + '</div>',
      function (sheet) {
        $('#mbSave', sheet).onclick = function () {
          var name = $('#mbName', sheet).value.trim() || '가족';
          if (m) {
            m.name = name; m.role = $('#mbRole', sheet).value; m.birth = $('#mbBirth', sheet).value; m.sex = $('#mbSex', sheet).value;
            m.upd = Date.now();
          } else {
            var nm = D.newMember(name, $('#mbRole', sheet).value);
            nm.birth = $('#mbBirth', sheet).value; nm.sex = $('#mbSex', sheet).value;
            s.members.push(nm); s.active = nm.id;
          }
          closeSheet(); commit(); toast('가족을 저장했어요');
        };
        var d = $('#mbDel', sheet);
        if (d) d.onclick = function () {
          confirmSheet('이 가족을 지울까요?', esc(m.name) + ' 님의 증권과 보장 기록이 함께 지워져요.', '지우기', function () {
            s.tomb[m.id] = Date.now();
            s.members = s.members.filter(function (x) { return x.id !== m.id; });
            s.active = s.members[0].id;
            closeSheet(); commit(); toast('지웠어요');
          }, true);
        };
      }
    );
  }

  /* ---------- 자료 파일(JSON) 내보내기 · 가져오기 ---------- */
  function exportDataFile() {
    var s = st();
    var out = {
      app: 'my-insurance', kind: 'insurance-data', v: 1,
      exportedAt: new Date().toISOString(),
      members: s.members.map(function (m) {
        return {
          name: m.name, role: m.role, birth: m.birth, sex: m.sex, memo: m.memo,
          pillars: m.pillars, driveChecks: m.driveChecks, policies: m.policies
        };
      })
    };
    var blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = '내보험_자료_' + MI.todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    toast('자료를 파일로 내보냈어요');
  }

  function importDataSheet() {
    openSheet(
      '<h3>파일 가져오기</h3><div class="sub">이 앱에서 내보낸 <b>.json</b> 자료를 이 기기에 합쳐요. 지금 있는 자료는 그대로 두고 더해요.</div>' +
      '<div class="field"><label>자료 파일</label><input type="file" id="importInput" accept=".json,application/json"></div>' +
      '<div class="note">가져오면 가족·증권을 하나씩 맞춰 보고, 이미 있는 증권은 건너뛰어요.</div>',
      function (sheet) {
        var inp = $('#importInput', sheet);
        inp.onchange = function () {
          if (!inp.files || !inp.files.length) return;
          var f = inp.files[0];
          closeSheet();
          readImportFile(f).catch(function (e) { toast((e && e.message) || '가져오지 못했어요', true); });
        };
      }
    );
  }

  async function readImportFile(file) {
    var text = await file.text();
    var j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('JSON 파일을 읽지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요.'); }
    var inc = incomingMembers(j);
    if (!inc.length) throw new Error('담보가 담긴 자료를 찾지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요.');
    importPreviewSheet(inc, file.name);
  }

  /* 가져올 자료를 이 앱 형태로 다듬는다 */
  function incomingMembers(j) {
    if (!j || typeof j !== 'object') return [];
    var arr = Array.isArray(j.members) ? j.members : (Array.isArray(j.가족) ? j.가족 : null);
    if (!arr) return [];
    return arr.map(function (m) {
      if (!m || typeof m !== 'object') return null;
      var pols = (Array.isArray(m.policies) ? m.policies : []).map(function (p) {
        if (!p || typeof p !== 'object') return null;
        var np = D.emptyPolicy();
        np.insurer = String(p.insurer || '').slice(0, 40);
        np.product = String(p.product || '').slice(0, 80);
        np.monthly = Number(p.monthly) || 0;
        np.startDate = String(p.startDate || '').slice(0, 10);
        np.policyNo = String(p.policyNo || '').slice(0, 40);
        np.notes = String(p.notes || '').slice(0, 300);
        np.source = 'import';
        np.covers = {};
        Object.keys(p.covers || {}).forEach(function (k) {
          if (!MI.PILLAR_MAP[k]) return;
          var c = p.covers[k];
          var v = Number(c && c.amount != null ? c.amount : c) || 0;
          if (v > 0) np.covers[k] = { amount: v, memo: String((c && c.memo) || '') };
        });
        np.etc = D.normalizeEtc(p.etc);
        np.upd = Date.now();
        return np;
      }).filter(function (p) { return p && (p.insurer || p.product || Object.keys(p.covers).length || p.etc.length); });
      if (!pols.length) return null;
      return {
        name: String(m.name || '').slice(0, 20),
        role: String(m.role || '').slice(0, 10),
        birth: String(m.birth || '').slice(0, 10),
        sex: String(m.sex || '').slice(0, 4),
        policies: pols
      };
    }).filter(Boolean);
  }

  function importPreviewSheet(inc, fileName) {
    var s = st();
    var polN = 0, covN = 0, etcN = 0;
    inc.forEach(function (m) {
      polN += m.policies.length;
      m.policies.forEach(function (p) { covN += Object.keys(p.covers).length; etcN += p.etc.length; });
    });
    var guess = s.members.filter(function (m) {
      return (inc[0].role && m.role === inc[0].role) || (inc[0].name && m.name === inc[0].name);
    })[0];
    var first = inc[0];
    var target = '<select id="impTarget" style="width:100%;padding:10px;border:1px solid #e3e8f0;border-radius:10px">' +
      s.members.map(function (m) {
        return '<option value="' + m.id + '"' + (guess && guess.id === m.id ? ' selected' : '') + '>' + esc(m.name) + (m.role && m.role !== m.name ? ' (' + esc(m.role) + ')' : '') + '에게 넣기</option>';
      }).join('') +
      '<option value=""' + (!guess ? ' selected' : '') + '>새 가족으로 추가</option></select>';

    openSheet(
      '<h3>' + esc(fileName || '자료 파일') + '</h3>' +
      '<div class="sub">가족 ' + inc.length + '명 · 증권 <b>' + polN + '건</b> · 담보 <b>' + covN + '개</b>' + (etcN ? ' · 기타 담보 ' + etcN + '개' : '') + '를 찾았어요.</div>' +
      inc.map(function (m) {
        return '<div class="pitem" style="border:1px solid #edf1f7;border-radius:12px;margin-bottom:8px">' +
          '<div class="tx"><b>' + esc(m.name || '가족') + (m.role ? ' · ' + esc(m.role) : '') + '</b>' +
          m.policies.map(function (p) {
            return '<span>' + esc(p.insurer || '보험사 미상') + ' ' + esc(p.product || '') + ' · ' + won(p.monthly) + '/월</span>';
          }).join('') + '</div></div>';
      }).join('') +
      '<div class="field"><label>어디에 넣을까요</label>' + target + '</div>' +
      '<div class="note" style="margin-bottom:12px">이미 있는 증권은 건너뛰어요. 담보 금액은 나중에 <b>증권</b> 탭에서 고칠 수 있어요.</div>' +
      '<div class="row"><button class="btn ghost" id="impCancel">취소</button><button class="btn primary" id="impGo" style="flex:1">가져오기</button></div>',
      function (sheet) {
        $('#impCancel', sheet).onclick = closeSheet;
        $('#impGo', sheet).onclick = function () {
          var tid = $('#impTarget', sheet).value;
          var res = applyImport(inc, tid);
          closeSheet();
          go('policy');
          toast('증권 ' + res.added + '건을 넣었어요' + (res.skipped ? ' · 이미 있던 ' + res.skipped + '건은 건너뛰었어요' : ''));
        };
      }
    );
  }

  function applyImport(inc, targetId) {
    var s = st();
    var added = 0, skipped = 0;
    inc.forEach(function (one, idx) {
      var m = null;
      if (idx === 0 && targetId) m = D.memberById(s, targetId);
      if (!m) {
        m = D.newMember(one.name || '가족', one.role || '가족');
        m.birth = one.birth || '';
        m.sex = one.sex || '';
        s.members.push(m);
      } else {
        if ((!m.name || m.name === '본인' || m.name === '가족') && one.name) m.name = one.name;
        if (!m.birth && one.birth) m.birth = one.birth;
        if (!m.sex && one.sex) m.sex = one.sex;
      }
      one.policies.forEach(function (p) {
        var dup = m.policies.filter(function (q) {
          var sameNo = p.policyNo && q.policyNo && p.policyNo === q.policyNo;
          var sameKey = p.insurer && q.insurer && p.insurer === q.insurer && p.startDate && q.startDate && p.startDate === q.startDate;
          return sameNo || sameKey;
        })[0];
        if (dup) { skipped++; return; }
        p.id = MI.uid('p');
        m.policies.push(p);
        added++;
      });
      m.upd = Date.now();
      s.active = m.id;
    });
    commit();
    return { added: added, skipped: skipped };
  }

  /* ---------- 설정 ---------- */
  function settingsSheet() {
    var s = st();
    var sync = MI.Sync.info();
    var locked = !!MI.Store.lockRec;
    openSheet(
      '<h3>설정</h3><div class="sub">자료는 이 기기 안에 암호로 잠겨 저장돼요.</div>' +
      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px">' +
      '<div class="card-head"><h2>🔒 잠금</h2><span class="tiny">' + (locked ? 'PIN 사용 중' : 'PIN 없음') + '</span></div>' +
      '<div class="row"><button class="btn sm ' + (locked ? 'ghost' : 'primary') + '" id="setPin">' + (locked ? 'PIN 바꾸기' : 'PIN 정하기') + '</button>' +
      (locked ? '<button class="btn sm ghost" id="offPin">PIN 끄기</button>' : '') +
      '<button class="btn sm ghost" id="lockNow">지금 잠그기</button></div></div>' +

      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px">' +
      '<div class="card-head"><h2>☁️ 구글 시트 동기화</h2><span class="tiny">' + (MI.Sync.isOn() ? '연결됨' : '꺼짐') + '</span></div>' +
      '<div class="tiny" style="margin-bottom:8px">내 구글 시트에 <b>암호문만</b> 올려 여러 기기에서 같은 자료를 봐요. 시트에는 이름·금액이 평문으로 남지 않아요.</div>' +
      (MI.Sync.isOn()
        ? '<div class="tiny" style="margin-bottom:8px">마지막: ' + (sync.at ? new Date(sync.at).toLocaleString('ko-KR') : '—') + ' · rev ' + (sync.rev || 0) + '</div>' +
          '<div class="row"><button class="btn sm primary" id="syncNow">지금 동기화</button><button class="btn sm ghost" id="syncOff">연결 해제</button></div>'
        : '<button class="btn sm primary" id="syncOn">3단계로 연결하기</button>') +
      '</div>' +

      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px">' +
      '<div class="card-head"><h2>🤖 AI 정밀 분석 (선택)</h2><span class="tiny">' + (MI.AI.available() ? '키 있음' : '무료 모드') + '</span></div>' +
      '<div class="tiny" style="margin-bottom:8px">무료 Gemini API 키를 넣으면 스캔 사진·복잡한 증권을 더 정확히 읽어요. 키가 없어도 무료 엔진으로 100% 동작해요.</div>' +
      '<div class="field"><input id="aiKey" value="' + esc(s.settings.geminiKey || '') + '" placeholder="AQ. 또는 AIza 로 시작하는 키" autocomplete="off"></div>' +
      '<div class="row"><button class="btn sm primary" id="aiSave">키 저장</button><button class="btn sm ghost" id="aiTest">연결 확인</button>' + (s.settings.geminiKey ? '<button class="btn sm ghost" id="aiClear">지우기</button>' : '') + '</div>' +
      '<div class="tiny" style="margin-top:6px">키와 함께 쓸 때만 증권 내용이 그때 한 번 구글로 전송돼요.</div></div>' +

      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px">' +
      '<div class="card-head"><h2>📦 자료</h2></div>' +
      '<div class="row"><button class="btn sm primary" id="impFile">파일로 가져오기</button><button class="btn sm ghost" id="expFile">파일로 내보내기</button></div>' +
      '<div class="tiny" style="margin:6px 0 10px">다른 기기나 받은 자료 파일(.json)을 합칠 수 있어요. 합쳐도 지금 자료는 그대로 남아요.</div>' +
      '<div class="row"><button class="btn sm ghost" id="loadEx">예시 자료 채우기</button><button class="btn sm ghost" id="wipe" style="color:#b42318">전부 지우기</button></div></div>' +
      '<div class="tiny" style="padding:6px 2px 4px;line-height:1.6">우리 가족 보험 보장분석 · 무료 · 서버 없이 동작해요.<br>권장 금액은 일반적인 참고 기준이며 보험금 지급을 보장하지 않습니다.</div>',
      function (sheet) {
        var pin = $('#setPin', sheet);
        if (pin) pin.onclick = function () { closeSheet(); pinSheet(locked ? 'change' : 'set'); };
        var off = $('#offPin', sheet);
        if (off) off.onclick = function () { closeSheet(); pinSheet('off'); };
        $('#lockNow', sheet).onclick = function () { closeSheet(); if (MI.Store.lockRec) { MI.Store.locked = true; showLock(); } else toast('먼저 PIN을 정해 주세요', true); };
        var sOn = $('#syncOn', sheet);
        if (sOn) sOn.onclick = function () { closeSheet(); syncGuide(); };
        var sNow = $('#syncNow', sheet);
        if (sNow) sNow.onclick = async function () {
          sNow.disabled = true; sNow.textContent = '동기화 중…';
          try { var r = await MI.Sync.syncNow(); toast('동기화 완료 (가족 ' + r.members + '명)'); closeSheet(); renderAll(); }
          catch (e) { toast(e.message, true); sNow.disabled = false; sNow.textContent = '지금 동기화'; }
        };
        var sOff = $('#syncOff', sheet);
        if (sOff) sOff.onclick = function () { MI.Sync.disconnect(); toast('동기화 연결을 끊었어요'); closeSheet(); renderAll(); };
        $('#aiSave', sheet).onclick = function () {
          s.settings.geminiKey = $('#aiKey', sheet).value.trim();
          MI.Store.saveNow(); closeSheet(); renderAll();
          toast(MI.AI.available() ? 'AI 키를 저장했어요 (이 기기에만)' : '키를 저장했어요. AQ. 또는 AIza 로 시작해야 동작해요');
        };
        $('#aiTest', sheet).onclick = async function () {
          var b = $('#aiTest', sheet); b.disabled = true; b.textContent = '확인 중…';
          try { await MI.AI.testKey(); toast('AI 연결이 잘 돼요'); } catch (e) { toast(e.message, true); }
          b.disabled = false; b.textContent = '연결 확인';
        };
        var ac = $('#aiClear', sheet);
        if (ac) ac.onclick = function () { s.settings.geminiKey = ''; MI.Store.saveNow(); closeSheet(); renderAll(); toast('키를 지웠어요'); };
        $('#loadEx', sheet).onclick = function () { closeSheet(); loadSampleAll(); };
        $('#impFile', sheet).onclick = function () { closeSheet(); importDataSheet(); };
        $('#expFile', sheet).onclick = function () { exportDataFile(); };
        $('#wipe', sheet).onclick = function () {
          confirmSheet('전부 지울까요?', '이 기기의 가족·증권·보장 기록이 모두 사라져요. 되돌릴 수 없어요.', '모두 지우기', async function () {
            await MI.Store.wipe(); MI.Store.state = D.emptyState(); MI.Store.state.active = MI.Store.state.members[0].id;
            await MI.Store.saveNow(); closeSheet(); renderAll(); toast('모두 지웠어요');
          }, true);
        };
      }
    );
  }

  /* PIN */
  function pinSheet(mode) {
    var isSet = mode === 'set';
    openSheet(
      '<h3>' + (isSet ? 'PIN 정하기' : mode === 'change' ? 'PIN 바꾸기' : 'PIN 끄기') + '</h3>' +
      '<div class="sub">숫자 4~8자리. 잊으면 자료를 열 수 없으니 꼭 기억해 주세요.</div>' +
      (mode === 'change' ? '<div class="field"><label>지금 PIN</label><input id="pinOld" type="password" inputmode="numeric" autocomplete="off"></div>' : '') +
      (mode === 'off' ? '' : '<div class="field"><label>' + (isSet ? '새 PIN' : '새 PIN') + '</label><input id="pinNew" type="password" inputmode="numeric" autocomplete="off"></div>' +
        '<div class="field"><label>한 번 더</label><input id="pinNew2" type="password" inputmode="numeric" autocomplete="off"></div>') +
      (mode === 'off' ? '<div class="field"><label>지금 PIN</label><input id="pinOld" type="password" inputmode="numeric" autocomplete="off"></div>' : '') +
      '<div class="row"><button class="btn primary" id="pinGo" style="flex:1">확인</button></div>',
      function (sheet) {
        $('#pinGo', sheet).onclick = async function () {
          try {
            if (mode === 'off') {
              await MI.Store.clearLock($('#pinOld', sheet).value);
              closeSheet(); toast('PIN 잠금을 껐어요'); renderAll();
              return;
            }
            var a = $('#pinNew', sheet).value, b = $('#pinNew2', sheet).value;
            if (a !== b) return toast('두 번 넣은 PIN이 달라요', true);
            if (mode === 'change') await MI.Store.changePin($('#pinOld', sheet).value, a);
            else await MI.Store.setLock(a);
            closeSheet(); toast('PIN을 정했어요'); renderAll();
          } catch (e) { toast(e.message, true); }
        };
      }
    );
  }

  /* 동기화 3단계 */
  async function syncGuide() {
    var code = '';
    try { code = await MI.Sync.loadScript(); } catch (e) {}
    openSheet(
      '<h3>구글 시트 동기화 · 3단계</h3><div class="sub">내 시트에 암호문만 백업해요. 5분이면 돼요.</div>' +
      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px;margin-bottom:8px">' +
      '<b style="font-size:13px">1. 시트를 만들고 코드 붙여넣기</b><div class="tiny" style="margin-top:4px">새 구글 시트 → 확장 프로그램 → Apps Script → 아래 코드를 모두 붙여넣고 저장하세요.</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn sm ghost" id="copyGs">📋 코드 복사</button><a class="btn sm ghost" href="apps-script/my-insurance-sync.gs" download style="text-decoration:none">⬇️ 파일 받기</a></div></div>' +
      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px;margin-bottom:8px">' +
      '<b style="font-size:13px">2. 웹앱으로 배포</b><div class="tiny" style="margin-top:4px">배포 → 새 배포 → 유형 <b>웹앱</b> · 실행 <b>나</b> · 액세스 <b>모든 사용자</b> → 배포. 나온 <b>/exec</b> 주소를 복사하세요.</div></div>' +
      '<div class="card" style="box-shadow:none;border:1px solid #edf1f7;padding:12px;margin-bottom:10px">' +
      '<b style="font-size:13px">3. 주소와 암호키 넣기</b>' +
      '<div class="field" style="margin-top:8px"><label>웹앱 주소 (/exec)</label><input id="syUrl" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<div class="field"><label>동기화 암호키 (6자 이상)</label><input id="syPw" type="password" autocomplete="new-password" placeholder="다른 기기에서도 같은 키를 넣어요"></div>' +
      '<button class="btn primary block" id="syGo">연결하기</button></div>' +
      '<div class="tiny">암호키는 어디에도 저장되지 않아요. 잊으면 시트 자료를 열 수 없으니 꼭 기억해 주세요.</div>',
      function (sheet) {
        var cp = $('#copyGs', sheet);
        if (cp) cp.onclick = async function () {
          try { await navigator.clipboard.writeText(code); toast('코드를 복사했어요'); }
          catch (e) { toast('복사가 막혔어요. 파일로 받아 주세요', true); }
        };
        $('#syGo', sheet).onclick = async function () {
          var b = $('#syGo', sheet); b.disabled = true; b.textContent = '연결하는 중…';
          try {
            await MI.Sync.connect($('#syUrl', sheet).value, $('#syPw', sheet).value);
            toast('연결됐어요. 이제 다른 기기와 같아져요');
            closeSheet();
            try { await MI.Sync.syncNow(); toast('처음 동기화까지 마쳤어요'); } catch (e) {}
            renderAll();
          } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = '연결하기'; }
        };
      }
    );
  }

  /* ---------- 잠금 화면 ---------- */
  var pinBuf = '';
  function showLock() {
    el('lockScreen').hidden = false;
    el('app').hidden = true;
    pinBuf = ''; drawDots();
  }
  function drawDots() {
    var d = el('pinDots');
    if (!d) return;
    d.innerHTML = pinBuf.split('').map(function () { return '<i class="on"></i>'; }).join('') + '<i></i><i></i><i></i>';
  }
  async function tryUnlock() {
    if (pinBuf.length < 4) { el('lockMsg').textContent = '4자리 이상 넣어 주세요'; return; }
    try {
      await MI.Store.unlock(pinBuf);
      el('lockScreen').hidden = true;
      el('app').hidden = false;
      pinBuf = ''; el('lockMsg').textContent = '';
      renderAll();
    } catch (e) {
      el('lockMsg').textContent = e.message;
      pinBuf = ''; drawDots();
    }
  }
  function bindLock() {
    el('pinPad').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var k = b.dataset.k;
      if (k === 'del') { pinBuf = pinBuf.slice(0, -1); drawDots(); return; }
      if (k === 'ok') { tryUnlock(); return; }
      if (pinBuf.length >= 8) return;
      pinBuf += k; drawDots();
      if (pinBuf.length === 8) tryUnlock();
    });
    el('lockReset').onclick = function () {
      confirmSheet('잠긴 자료를 지울까요?', 'PIN을 잊어 열 수 없는 자료를 지우고 새로 시작해요. 되돌릴 수 없어요.', '지우고 시작', async function () {
        await MI.Store.resetLockedData();
        el('lockScreen').hidden = true;
        el('app').hidden = false;
        renderAll();
      }, true);
    };
  }

  function renderAll() {
    if (MI.Store.locked) return;
    renderFam();
    renderHome();
    if (view === 'policy') renderPolicies();
    if (view === 'silbi') renderSilbi();
    if (view === 'drive') renderDrive();
    if (view === 'report') renderReport();
    var sub = el('subTitle');
    if (sub) {
      var synced = MI.Sync.isOn();
      sub.textContent = '내 폰 안에서만 · ' + (synced ? '시트 동기화 켜짐' : '서버로 보내지 않아요');
    }
  }

  function syncBadge(t) { var sub = el('subTitle'); if (sub) sub.textContent = t; }

  MI.UI = {
    go: go, renderAll: renderAll, renderFam: renderFam, renderHome: renderHome,
    toast: toast, openSheet: openSheet, closeSheet: closeSheet, settingsSheet: settingsSheet,
    memberSheet: memberSheet, showLock: showLock, bindLock: bindLock, syncBadge: syncBadge,
    loadExample: loadExample, pillarSheet: pillarSheet
  };
})(window);
