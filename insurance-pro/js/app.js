/* ============================================================
   설계사 보험 워크스페이스 — app.js
   부팅 · 입력 바인딩 · 버튼 동작 · 파일 읽기
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP, D = IP.Data, UI, esc = IP.esc;

  function cur() { return D.activeCustomer(IP.Store.state); }
  function st() { return IP.Store.state; }
  function designer() { return st().designer || D.emptyDesigner(); }

  /* ---------- 값 넣기 ---------- */
  function resolve(path) {
    var c = cur();
    if (!c) return null;
    var p = String(path).split('.');
    if (p[0] === 'c') { p.shift(); return c; }
    if (p[0] === 'hira' && p[1] === 'rec') {
      var id = p[2];
      var rec = (c.hira.records || []).filter(function (r) { return r.id === id; })[0];
      if (!rec) return null;
      return { obj: rec, keys: p.slice(3) };
    }
    return c;
  }
  function setPath(path, value, el) {
    var p = String(path).split('.');
    if (p[0] === 'hira' && p[1] === 'rec') {
      var c0 = cur(); if (!c0) return;
      var id = p[2];
      var rec = (c0.hira.records || []).filter(function (r) { return r.id === id; })[0];
      if (!rec) return;
      rec[p[3]] = coerce(rec[p[3]], value, el);
      c0.upd = Date.now();
      IP.Store.save();
      return;
    }
    if (p[0] !== 'c') return;
    var c = cur();
    if (!c) return;
    var keys = p.slice(1);
    var obj = c;
    for (var i = 0; i < keys.length - 1; i++) {
      var k = keys[i];
      if (obj[k] == null || typeof obj[k] !== 'object') obj[k] = {};
      obj = obj[k];
    }
    var last = keys[keys.length - 1];
    obj[last] = coerce(obj[last], value, el);
    /* 25개 항목을 손으로 고치면 수동 입력으로 표시 */
    if (keys[0] === 'pillars' && keys.length === 3 && keys[2] === 'amount') {
      if (keys[1] !== 'drive') c.pillars[keys[1]].manual = true;
    }
    c.upd = Date.now();
    IP.Store.save();
    IP.Sync.schedule();
  }
  function coerce(prev, value, el) {
    var t = el && el.type;
    if (t === 'checkbox') return !!el.checked;
    if (t === 'number' || (el && el.getAttribute && el.getAttribute('data-money'))) {
      var raw = String(value == null ? '' : value).replace(/[,\s]/g, '');
      return raw === '' ? 0 : Number(raw);
    }
    if (typeof prev === 'boolean') return value === 'true' || value === true;
    if (typeof prev === 'number' && value !== '' && !isNaN(Number(value))) return Number(value);
    return value;
  }

  /* ---------- 입력 이벤트 ---------- */
  function onInput(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    IP.Idle.touch();
    var bind = el.getAttribute('data-bind');
    if (bind) {
      setPath(bind, el.value, el);
      if (el.getAttribute('data-live') === 'silbi') UI.updateSilbi();
    }
  }
  function onChange(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.id === 'custSelect') {
      st().active = el.value;
      IP.Store.save();
      UI.renderAll();
      return;
    }
    var bind = el.getAttribute('data-bind');
    if (bind) {
      setPath(bind, el.type === 'checkbox' ? el.checked : el.value, el);
    }
    var fileAttr = el.getAttribute('data-file');
    if (fileAttr) { handleFile(fileAttr, el.files && el.files[0]); return; }
    if (el.getAttribute && el.getAttribute('data-money') && el.value !== '') {
      var n = Number(String(el.value).replace(/[,\s]/g, ''));
      if (!isNaN(n)) el.value = n.toLocaleString('ko-KR');
    }
    /* 청구서: 진료기간을 넣으면 일수·발병일을 자동으로 채운다 */
    if (bind === 'c.claim.from' || bind === 'c.claim.to') {
      var c2 = cur();
      if (c2) {
        var a = IP.ymdToDate(c2.claim.from), b = IP.ymdToDate(c2.claim.to);
        if (a && b && b.getTime() >= a.getTime()) c2.claim.days = IP.daysBetween(a, b) + 1;
        if (c2.claim.from && !c2.claim.accidentAt) c2.claim.accidentAt = c2.claim.from;
        IP.Store.save();
      }
    }
    /* 5세대는 의료기관을 고르면 건강보험 본인부담률 기본값을 맞춘다 */
    if (bind === 'c.silbi.hospital') {
      var cc = cur();
      if (cc && String(cc.silbi.gen) === '5') {
        var map = { clinic: 30, hospital: 40, general: 50, tertiary: 60 };
        cc.silbi.nhc = map[el.value] || 30;
        IP.Store.save();
        UI.renderView();
        return;
      }
    }
    if (bind && (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date')) {
      UI.renderView();
    }
  }

  /* ---------- 파일 ---------- */
  function msg(text) {
    var el = IP.$('#coverFileMsg') || IP.$('#hiraMsg');
    if (el) el.textContent = text;
  }
  async function handleFile(kind, file) {
    if (!file) return;
    var c = cur();
    if (!c) { UI.toast('먼저 고객을 추가해 주세요'); return; }
    var target = kind === 'hira' ? IP.$('#hiraMsg') : IP.$('#coverFileMsg');
    if (target) target.textContent = '파일을 읽는 중… (' + file.name + ')';
    try {
      var r = await IP.Extract.readFile(file, {
        onProgress: function (s, p) { if (target) target.textContent = s + ' ' + Math.round((p || 0) * 100) + '%'; }
      });
      var text = String(r.text || '');
      if (!text.replace(/\s/g, '')) {
        if (target) target.textContent = '글자를 찾지 못했습니다. 스캔 상태가 좋은 사진으로 다시 시도해 주세요.';
        return;
      }
      if (kind === 'hira') {
        var recs = IP.Hira.parse(text);
        c.hira.records = recs;
        c.hira.source = file.name;
        c.hira.raw = text.slice(0, 200000);
        c.hira.base = IP.todayStr();
        c.hira.answers = {};
        c.hira.at = Date.now();
        c.upd = Date.now();
        await IP.Store.saveNow();
        UI.renderView();
        UI.toast('진료 기록 ' + recs.length + '건을 정리했습니다');
      } else {
        var found = parsePolicyText(text);
        var n = Object.keys(found.covers || {}).length;
        if (target) target.textContent = n ? ('담보 ' + n + '개를 찾았습니다. 확인 후 저장하세요.') : '담보 금액을 찾지 못했습니다. 증권 수정에서 직접 넣어 주세요.';
        UI.policyModal(null, {
          insurer: found.insurer || '',
          product: found.product || file.name.replace(/\.pdf$/i, ''),
          startDate: found.startDate || '',
          monthly: found.monthly || 0,
          covers: found.covers || {}
        });
      }
    } catch (err) {
      if (target) target.textContent = err.message || '파일을 읽지 못했습니다';
      UI.toast(err.message || '파일을 읽지 못했습니다');
    }
  }

  /* 증권 글자에서 담보·금액 찾기 */
  var KW = {
    cancer: [/일반암\s*(진단|보장|담보)/, /암\s*진단비/],
    sim_cancer: [/유사암|소액암|갑상선암|제자리암|경계성/],
    high_cancer: [/고액암|3대\s*암|5대\s*암|특정암/],
    brain: [/뇌혈관/],
    stroke: [/뇌졸중|뇌경색/],
    hemorrhage: [/뇌출혈|지주막하|경막하/],
    heart: [/허혈성\s*심장|협심증/],
    ami: [/급성심근경색|심근경색/],
    surg_disease: [/질병\s*수술/],
    surg_injury: [/상해\s*수술|재해\s*수술/],
    surg_1to5: [/1\s*[~\-–]\s*5\s*종/],
    surg_ntype: [/N\s*대\s*수술|엔대수술/],
    hosp_disease: [/질병\s*입원/],
    hosp_injury: [/상해\s*입원|재해\s*입원/],
    care: [/간병|간호간병/],
    fracture: [/골절/],
    fracture5: [/5대\s*골절/],
    burn: [/화상/],
    disability: [/질병\s*(후유)?장해/],
    disability_i: [/상해\s*(후유)?장해|재해\s*(후유)?장해/],
    death_disease: [/질병\s*사망/],
    death_injury: [/상해\s*사망|재해\s*사망/],
    liability: [/배상책임|일상생활\s*배상/],
    silbi: [/실손|실비/],
    drive_agreement: [/교통사고처리/],
    drive_lawyer: [/변호사\s*선임/],
    drive_fine: [/자동차\s*사고\s*벌금|교통사고\s*벌금/]
  };
  var KW_ORDER = ['sim_cancer', 'high_cancer', 'surg_1to5', 'surg_ntype', 'surg_disease', 'surg_injury',
    'hosp_disease', 'hosp_injury', 'death_disease', 'death_injury', 'disability', 'disability_i',
    'stroke', 'hemorrhage', 'brain', 'ami', 'heart', 'fracture5', 'fracture', 'care', 'burn',
    'liability', 'silbi', 'drive_agreement', 'drive_lawyer', 'drive_fine', 'cancer'];

  function moneyFromText(s) {
    var m = /([\d,]+(?:\.\d+)?)\s*억\s*(?:([\d,]+(?:\.\d+)?)\s*만)?\s*원?/.exec(s);
    if (m) {
      var eok = Number(String(m[1]).replace(/,/g, '')) || 0;
      var man = m[2] ? Number(String(m[2]).replace(/,/g, '')) || 0 : 0;
      return Math.round(eok * 100000000 + man * 10000);
    }
    m = /([\d,]+(?:\.\d+)?)\s*만\s*원?/.exec(s);
    if (m) return Math.round((Number(String(m[1]).replace(/,/g, '')) || 0) * 10000);
    m = /([\d,]{4,})\s*원/.exec(s);
    if (m) return Math.round(Number(String(m[1]).replace(/,/g, '')) || 0);
    return 0;
  }
  function parsePolicyText(text) {
    var out = { insurer: '', product: '', startDate: '', covers: {} };
    D.INSURERS.forEach(function (x) { if (!out.insurer && text.indexOf(x.name) >= 0) out.insurer = x.name; });
    var m = /(?:가입일|계약일|청약일|보험기간\s*시작)\s*[:：]?\s*(20\d{2})\s*[.\-년\/]\s*(\d{1,2})\s*[.\-월\/]\s*(\d{1,2})/.exec(text);
    if (m) out.startDate = m[1] + '-' + IP.pad(Number(m[2])) + '-' + IP.pad(Number(m[3]));
    var p = /(?:상품명|보험종목|종목|상품)\s*[:：]?\s*([^\n]{2,40})/.exec(text);
    if (p) out.product = p[1].trim();
    var mm = /월\s*보험료\s*[:：]?\s*([\d,]+)\s*원/.exec(text) || /보험료\s*[:：]?\s*([\d,]+)\s*원/.exec(text);
    if (mm) out.monthly = Number(String(mm[1]).replace(/,/g, '')) || 0;

    var lines = String(text).split(/\r?\n/);
    function nextText(i) {
      for (var j = i + 1; j < lines.length && j <= i + 2; j++) {
        if (lines[j] && lines[j].replace(/\s/g, '').length) return lines[j];
      }
      return '';
    }
    lines.forEach(function (line, i) {
      if (line.replace(/\s/g, '').length < 3) return;
      for (var k = 0; k < KW_ORDER.length; k++) {
        var key = KW_ORDER[k];
        if (out.covers[key]) continue;
        var hit = KW[key].some(function (re) { return re.test(line); });
        if (!hit) continue;
        /* 금액이 같은 줄에 없으면 다음 줄에서 찾는다(증권 표 형식) */
        var amt = moneyFromText(line);
        if (!amt) amt = moneyFromText(nextText(i));
        if (amt > 0) {
          out.covers[key] = { amount: amt };
          break;
        }
      }
    });
    /* 실손은 금액 대신 가입 표시 */
    var line2 = lines.filter(function (l) { return /실손|실비/.test(l); })[0];
    if (line2) out.covers.silbi = { amount: 1 };
    if (!out.product && out.insurer) out.product = out.insurer;
    return out;
  }

  /* ---------- PNG ---------- */
  function capturePng(html, name) {
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px;background:#fff;z-index:-1';
    box.innerHTML = html;
    document.body.appendChild(box);
    var sheet = box.querySelector('.sheet') || box;
    IP.Export.toPng(sheet, name).then(function (r) {
      box.remove();
      UI.toast(r.name + ' 저장 완료');
    }).catch(function (e) {
      box.remove();
      UI.toast(e.message || '이미지를 만들지 못했습니다');
    });
  }

  /* ---------- 청구서/동의서 만들기 ---------- */
  function buildClaims() {
    var c = cur();
    if (!c) return '';
    if (!(c.claim.insurers || []).length) { UI.toast('보험사를 한 곳 이상 선택해 주세요'); return ''; }
    var out = c.claim.insurers.map(function (id) {
      var ins = D.INSURER_MAP[id];
      return ins ? IP.Forms.claimForm(c, c.claim, ins, designer(), { date: IP.todayStr() }) : '';
    }).join('');
    return out;
  }
  function buildConsent() {
    var c = cur();
    if (!c) return '';
    return IP.Forms.consentForm(c, c.claim, c.consent, designer(), { date: IP.todayStr() });
  }

  /* ---------- 클릭 ---------- */
  async function onClick(e) {
    var t = e.target.closest('[data-act],[data-go]');
    if (!t) return;
    var go = t.getAttribute('data-go');
    if (go) { UI.go(go); return; }
    var act = t.getAttribute('data-act');
    if (!act) return;
    IP.Idle.touch();
    var c = cur();

    switch (act) {
      case 'modal-close': UI.closeModal(); break;
      case 'modal-bg': if (e.target.classList.contains('backdrop')) UI.closeModal(); break;

      case 'cust-new': case 'cust-edit': UI.customerModal(); break;
      case 'session-clear':
        UI.confirmBox('지금 입력한 <b>고객·증권·진료기록·청구서·서명</b>을 모두 지웁니다. 설계사 본인 정보는 남습니다. 상담이 끝났다면 눌러 주세요.', '자료 비우기', function () { UI.clearSession(); });
        break;

      case 'pol-new': if (!c) { UI.toast('먼저 고객을 추가해 주세요'); break; } UI.policyModal(); break;
      case 'pol-edit': UI.policyModal(t.getAttribute('data-id')); break;
      case 'pol-del':
        (function () {
          var id = t.getAttribute('data-id');
          UI.confirmBox('이 증권을 삭제할까요?', '삭제', function () {
            var cc = cur();
            cc.policies = cc.policies.filter(function (x) { return x.id !== id; });
            D.recomputePillars(cc);
            IP.Store.save(); UI.renderView(); UI.toast('증권을 삭제했습니다');
          });
        })();
        break;

      case 'read-file':
        (function () {
          var inp = IP.$('#coverFile') || IP.$('#hiraFile');
          if (inp) inp.click();
        })();
        break;
      case 'cover-sample': await loadSamples(); break;
      case 'cover-print':
        if (!c) break;
        UI.preview(IP.Forms.coverReport(c, designer(), { date: IP.todayStr() }), c.name + '-보장분석');
        break;
      case 'cover-png':
        if (!c) break;
        capturePng(IP.Forms.coverReport(c, designer(), { date: IP.todayStr() }), c.name + '-보장분석');
        break;

      case 'hira-sample': {
        if (!c) break;
        var recs = IP.Hira.parse(IP.Hira.SAMPLE);
        c.hira.records = recs;
        c.hira.source = '샘플 텍스트';
        c.hira.base = IP.todayStr();
        c.hira.answers = {};
        c.hira.at = Date.now(); c.upd = Date.now();
        await IP.Store.saveNow();
        UI.renderView();
        UI.toast('샘플 기록 ' + recs.length + '건으로 시험했습니다');
        break;
      }
      case 'hira-add': {
        if (!c) break;
        c.hira.records = c.hira.records || [];
        c.hira.records.push({ id: IP.uid('h'), date: IP.todayStr(), kind: 'out', hospital: '', dept: '', dx: '', medDays: 0, surgery: false, recheck: false, auto: false, raw: '' });
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      }
      case 'hira-clear':
        if (!c || !(c.hira.records || []).length) break;
        UI.confirmBox('읽은 진료 기록을 모두 지울까요?', '지우기', function () {
          var cc = cur();
          cc.hira.records = []; cc.hira.answers = {}; cc.hira.source = ''; cc.hira.raw = '';
          cc.upd = Date.now(); IP.Store.save(); UI.renderView(); UI.toast('기록을 지웠습니다');
        });
        break;
      case 'hira-ans': {
        if (!c) break;
        var q = t.getAttribute('data-q'), v = t.getAttribute('data-v');
        c.hira.answers = c.hira.answers || {};
        if (c.hira.answers[q] === v) delete c.hira.answers[q]; else c.hira.answers[q] = v;
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      }
      case 'hira-del': {
        if (!c) break;
        var rid = t.getAttribute('data-id');
        c.hira.records = (c.hira.records || []).filter(function (r) { return r.id !== rid; });
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      }
      case 'hira-print': {
        if (!c) break;
        var cls = IP.Hira.classify(c.hira.records || [], c.hira.base || IP.todayStr());
        var merged = Object.assign({}, cls, { answers: Object.assign({}, cls.answers, c.hira.answers || {}) });
        /* 내가 고친 답을 반영 */
        Object.keys(c.hira.answers || {}).forEach(function (k) { merged.answers[k] = c.hira.answers[k]; });
        UI.preview(IP.Forms.hiraReport(c, designer(), merged, c.hira.records || [], c.hira.base), c.name + '-고지검토');
        break;
      }

      case 'silbi-gen':
        if (!c) break;
        var v = t.getAttribute('data-v');
        UI.silbiInput(c).gen = v === 'un' ? 'un' : Number(v);
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      case 'silbi-print':
        if (!c) break;
        UI.preview(IP.Forms.silbiReport(c, designer(), UI.silbiInput(c), IP.Silbi.calc(UI.silbiInput(c)), { date: IP.todayStr() }), c.name + '-실손계산');
        break;
      case 'silbi-copy': {
        if (!c) break;
        var inp = UI.silbiInput(c), r = IP.Silbi.calc(inp);
        var g = IP.Silbi.GENS.filter(function (x) { return String(x.key) === String(inp.gen); })[0] || {};
        var txt = '[' + (g.name || '') + ' 실손 예상]\n' +
          '청구 ' + IP.won(r.base) + ' (급여 ' + IP.won(inp.covered) + ' + 비급여 ' + IP.won(inp.nonCovered) + ')\n' +
          r.rows.map(function (x) { return '· ' + x.label + ': 공제 ' + IP.won(x.deduct) + ' → 지급 ' + IP.won(x.pay); }).join('\n') +
          '\n최종 예상 지급 ' + IP.won(r.pay) + ' / 자기부담 ' + IP.won(r.deduct);
        IP.Export.copy(txt).then(function (ok) { UI.toast(ok ? '요약을 복사했습니다' : '복사하지 못했습니다'); });
        break;
      }
      case 'silbi-reset':
        if (!c) break;
        c.silbi = IP.Silbi.input0();
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;

      case 'claim-type':
        if (!c) break;
        c.claim.type = t.getAttribute('data-v');
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      case 'claim-ins': {
        if (!c) break;
        var id = t.getAttribute('data-v');
        var arr = c.claim.insurers || [];
        var i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1); else arr.push(id);
        c.claim.insurers = arr;
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      }
      case 'claim-ins-all':
        if (!c) break;
        c.claim.insurers = D.INSURERS.map(function (x) { return x.id; });
        IP.Store.save(); UI.renderView();
        break;
      case 'claim-ins-none':
        if (!c) break;
        c.claim.insurers = [];
        IP.Store.save(); UI.renderView();
        break;
      case 'claim-build': case 'claim-build-print': {
        if (!c) break;
        if (!c.name) { UI.toast('고객 이름을 먼저 넣어 주세요'); break; }
        var html = buildClaims();
        if (!html) break;
        if (act === 'claim-build-print') UI.printHtml(html);
        else UI.preview(html, c.name + '-보험금청구서');
        break;
      }
      case 'sign-open': UI.signatureModal(); break;
      case 'sign-clear':
        if (!c) break;
        c.claim = c.claim || {};
        c.claim.signature = '';
        IP.Store.save(); UI.renderView(); UI.toast('서명을 지웠습니다');
        break;

      case 'consent-scope':
        if (!c) break;
        var s = t.getAttribute('data-v');
        var sc = c.consent.scope || [];
        var j = sc.indexOf(s);
        if (j >= 0) sc.splice(j, 1); else sc.push(s);
        c.consent.scope = sc;
        c.upd = Date.now(); IP.Store.save(); UI.renderView();
        break;
      case 'consent-build': case 'consent-build-print': {
        if (!c) break;
        var h = buildConsent();
        if (act === 'consent-build-print') UI.printHtml(h);
        else UI.preview(h, c.name + '-진료기록동의서');
        break;
      }
      case 'go-claim': UI.go('claim'); break;
      case 'pv-print': case 'pv-png': break; /* 미리보기 안에서 직접 처리 */
      case 'st-save': break;
      default: break;
    }
  }

  /* ---------- 샘플 증권 ---------- */
  async function loadSamples() {
    var c = cur();
    if (!c) { UI.toast('먼저 고객을 추가해 주세요'); return; }
    var files = ['sample/01_종합보험_예시.pdf', 'sample/02_실손의료비_예시.pdf', 'sample/03_운전자보험_예시.pdf'];
    var msgEl = IP.$('#coverFileMsg');
    if (msgEl) msgEl.textContent = '샘플 증권을 읽는 중…';
    var added = 0, found = 0;
    for (var i = 0; i < files.length; i++) {
      try {
        var res = await fetch(files[i], { cache: 'no-store' });
        if (!res.ok) continue;
        var buf = await res.arrayBuffer();
        var r = await IP.Extract.pdfToText(buf);
        var f = parsePolicyText(r.text || '');
        var n = Object.keys(f.covers || {}).length;
        if (!n) continue;
        var pol = Object.assign(D.emptyPolicy(), {
          insurer: f.insurer, product: f.product || files[i].split('/').pop().replace('.pdf', ''),
          startDate: f.startDate, monthly: f.monthly || 0, covers: f.covers, notes: '샘플 증권'
        });
        c.policies.push(pol);
        added++; found += n;
      } catch (e) { console.warn('샘플 읽기 실패', files[i], e); }
    }
    D.recomputePillars(c);
    c.upd = Date.now();
    await IP.Store.saveNow();
    UI.renderView();
    if (msgEl) msgEl.textContent = added ? ('샘플 증권 ' + added + '건 · 담보 ' + found + '개를 채웠습니다.') : '샘플 증권을 읽지 못했습니다.';
    UI.toast(added ? '샘플 증권 ' + added + '건을 추가했습니다' : '샘플을 읽지 못했습니다');
  }

  /* ---------- 부팅 ---------- */
  async function boot() {
    UI = IP.UI;
    await IP.Store.init();

    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onChange, true);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', function (e) {
      IP.Idle.touch();
      if (e.key === 'Escape') UI.closeModal();
    }, true);
    document.addEventListener('pointerdown', function () { IP.Idle.touch(); }, true);

    /* PIN 패드 */
    var pad = IP.$('#pinPad');
    if (pad) pad.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-k]');
      if (!b) return;
      UI.pinKey(b.getAttribute('data-k'));
    });
    var reset = IP.$('#lockReset');
    if (reset) reset.onclick = function () {
      UI.confirmBox('PIN 을 잊은 경우, 잠긴 고객 자료를 지우고 새로 시작할 수 있습니다. 이 기기의 자료는 되살릴 수 없습니다.', '지우고 시작', async function () {
        await IP.Store.resetLockedData();
        IP.$('#lockScreen').hidden = true;
        IP.$('#app').hidden = false;
        UI.renderAll();
        UI.toast('새로 시작했습니다. 설정에서 PIN 을 다시 정할 수 있습니다.');
      });
    };
    IP.$('#btnLockNow').onclick = function () { UI.lockNow(); };
    IP.$('#btnSettings').onclick = function () { UI.settingsModal(); };

    if (IP.Store.locked) {
      IP.$('#lockScreen').hidden = false;
      IP.$('#app').hidden = true;
    } else {
      IP.$('#lockScreen').hidden = true;
      IP.$('#app').hidden = false;
      UI.init();
    }

    /* 2시간 무입력 */
    setInterval(function () { IP.Idle.check(); }, 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) IP.Idle.check();
    });

    /* 첫 방문 안내 */
    if (!IP.Store.locked && !st().designer.name && !st().customers.length) {
      setTimeout(function () {
        UI.modal({
          title: '설계사 보험 워크스페이스',
          body: '<div class="tiny" style="font-size:13.5px;line-height:1.7;color:#101a2b">' +
            '고객 <b>한 명</b>을 넣으면 <b>보장분석 · 심평원 검토 · 실손 계산 · 청구서 · 동의서</b>가 한 흐름으로 이어집니다.<br><br>' +
            '· 고객 정보·PDF는 이 브라우저 안에서만 처리하고, 기기 저장은 <b>AES-256-GCM 암호문</b>만 남깁니다.<br>' +
            '· <b>2시간</b> 무입력이면 자동으로 잠기고, “자료 비우기”로 고객 자료를 즉시 지울 수 있습니다.<br>' +
            '· ⚙️ 설정에서 <b>설계사 정보</b>(인쇄물에 들어감)와 <b>PIN 잠금</b>을 먼저 정해 두세요.</div>',
          foot: '<button class="btn ghost" data-act="modal-close">둘러보기</button><button class="btn primary" data-act="go-settings">설계사 정보 넣기</button>'
        });
        var b = IP.$('#modalRoot [data-act="go-settings"]');
        if (b) b.onclick = function () { UI.closeModal(); UI.settingsModal(); };
      }, 400);
    }
  }

  global.IP = IP;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
