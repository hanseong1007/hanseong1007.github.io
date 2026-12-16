/* ══════════════════════════════════════════════════════════════════
   케어허브 — 👥 수급자 · 직원 · 일정 관리
   · 장기요양등급·본인부담률 · 2026 공단 기준 월 한도액/본인부담금 자동 계산
   · 직원 역할·PIN · 일정/출결 · A4 인쇄(일정표·주간·월별 출결표)
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const esc = C.esc, $ = C.$;

  let ptab = 'residents';
  let schedDate = C.today();

  function gBadge(r) { return C.home ? C.home.gradeBadge(r) : '<span class="badge">' + esc(C.gradeLabel(r)) + '</span>'; }
  function roleBadge(s) { const rl = C.ROLES[s.role] || C.ROLES.caregiver; return '<span class="badge">' + rl.icon + ' ' + esc(rl.label) + '</span>'; }
  function stClass(st) { return st === '완료' ? 'done' : st === '예정' ? 'wait' : st === '결석' ? 'miss' : 'off'; }

  C.views.people = function (arg, query) {
    if (query && query.tab) ptab = query.tab;
    const tabs = [['residents', '👵 수급자'], ['staff', '🧑‍⚕️ 직원'], ['schedule', '🗓️ 일정·출결']];
    let html = '<div class="page-head"><h2>👥 수급자·직원·일정</h2><span class="sub">' + esc(C.mode().label) + ' 모드</span></div>'
      + '<div class="subtab" role="tablist">' + tabs.map(t => '<button type="button" class="' + (ptab === t[0] ? 'on' : '') + '" data-act="people.tab" data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
    if (ptab === 'residents') html += viewResidents();
    else if (ptab === 'staff') html += viewStaff();
    else html += viewSchedule();
    return html;
  };
  C.acts['people.tab'] = function (el) { ptab = el.getAttribute('data-tab'); C.render(); };

  /* ══════════════ 수급자 ══════════════ */
  function viewResidents() {
    const rs = C.state.residents.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    let h = '<div class="card"><div class="card-head"><h2>수급자 명단</h2><span class="more">' + C.activeResidents().length + '명 이용 중' + (rs.length > C.activeResidents().length ? ' · 종결 ' + (rs.length - C.activeResidents().length) : '') + '</span></div>';
    if (C.can('manageResident')) h += '<div class="btn-row" style="margin-bottom:9px"><button class="btn primary sm" type="button" data-act="resident.new">＋ 수급자 등록</button></div>';
    if (!rs.length) {
      h += '<div class="empty"><span class="big">👵</span>등록된 수급자가 없어요.<br>수급자를 등록하거나 샘플 데이터로 둘러보세요.</div>'
        + '<div class="btn-row" style="justify-content:center"><button class="btn accent sm" type="button" data-act="demo.fill">🌱 샘플 데이터</button></div>';
    } else {
      h += '<div class="list">' + rs.map(r => {
        const b = C.calcBenefit(r, C.state.mode);
        const off = r.status === '종결';
        return '<div class="rowcard click" data-act="res.open" data-id="' + esc(r.id) + '" style="' + (off ? 'opacity:.55' : '') + '">'
          + '<div class="avatar">' + esc(C.initial(r.name)) + '</div>'
          + '<div class="main-info"><div class="nm">' + esc(r.name) + ' ' + gBadge(r) + ' <span class="badge gray">본인부담 ' + b.copayRate + '%</span>' + (off ? ' <span class="badge gray">종결</span>' : '') + '</div>'
          + '<div class="sub">' + esc(r.birth ? C.ageOf(r.birth) + '세 · ' : '') + '월 한도 ' + C.comma(b.limit) + '원 · 본인 ' + C.comma(b.copay) + '원' + (r.guardian ? ' · 보호자 ' + esc(r.guardian) : '') + '</div></div>'
          + '<div class="right"><div class="tm" style="color:var(--faint); font-weight:400">›</div></div>'
          + '</div>';
      }).join('') + '</div>';
    }
    h += '</div>';

    // 2026 월 한도액 안내표
    h += '<div class="card"><div class="card-head"><h2>📊 2026년 장기요양 월 한도액 <span class="tiny">(재가급여)</span></h2></div>'
      + '<div style="overflow-x:auto"><table class="table"><tr><th>등급</th><th class="r">월 한도액</th><th class="r">일반 15%</th><th class="r">감경 9%</th><th class="r">감경 6%</th></tr>'
      + C.GRADES.map(g => '<tr><td><b>' + esc(g.label) + '</b></td><td class="r">' + C.comma(g.limit) + '</td><td class="r">' + C.comma(Math.round(g.limit * 0.15)) + '</td><td class="r">' + C.comma(Math.round(g.limit * 0.09)) + '</td><td class="r">' + C.comma(Math.round(g.limit * 0.06)) + '</td></tr>').join('')
      + '</table></div>'
      + '<p class="hint" style="margin-top:7px">출처: 보건복지부 고시 2026.1.1. 시행 기준 · 요양원(시설급여) 모드에서는 노인요양시설 1일 수가(1등급 93,070 · 2등급 86,340 · 3~5등급 81,540원) × 30일과 시설 본인부담률(20/12/8/0%)로 계산합니다. 식비 등 비급여는 별도입니다.</p></div>';
    return h;
  }

  function openResidentModal(r) {
    const isNew = !r;
    const x = r || { name: '', birth: '', gender: '', grade: '3', copay: 15, certNo: '', guardian: '', guardianPhone: '', address: '', service: C.mode().services[0], admissionDate: C.today(), status: '이용중', memo: '' };
    const body = '<input type="hidden" id="resId" value="' + esc(r ? r.id : '') + '">'
      + '<div class="form-grid"><label class="field"><span>이름 *</span><input id="resName" type="text" value="' + esc(x.name) + '"></label>'
      + '<label class="field"><span>생년월일</span><input id="resBirth" type="date" value="' + esc(x.birth) + '"></label></div>'
      + '<div class="form-grid"><label class="field"><span>성별</span><select id="resGender"><option value="">—</option><option' + (x.gender === '남' ? ' selected' : '') + '>남</option><option' + (x.gender === '여' ? ' selected' : '') + '>여</option></select></label>'
      + '<label class="field"><span>장기요양등급</span><select id="resGrade">' + C.GRADES.map(g => '<option value="' + g.key + '"' + (String(x.grade) === g.key ? ' selected' : '') + '>' + esc(g.label) + '</option>').join('') + '</select></label></div>'
      + '<div class="form-grid"><label class="field"><span>본인부담</span><select id="resCopay">' + C.COPAY.map(c => '<option value="' + c.v + '"' + (Number(x.copay) === c.v ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>인정번호</span><input id="resCertNo" type="text" placeholder="L1234567890" value="' + esc(x.certNo) + '"></label></div>'
      + '<div class="alert info" id="resBenefitPreview" style="line-height:1.6"></div>'
      + '<div class="form-grid"><label class="field"><span>보호자 이름</span><input id="resGuardian" type="text" value="' + esc(x.guardian) + '"></label>'
      + '<label class="field"><span>보호자 연락처</span><input id="resGuardianPhone" type="tel" inputmode="tel" value="' + esc(x.guardianPhone) + '"></label></div>'
      + '<label class="field"><span>주소 · 병실</span><input id="resAddress" type="text" placeholder="방문요양: 주소 / 요양원: 2층 201호" value="' + esc(x.address) + '"></label>'
      + '<div class="form-grid"><label class="field"><span>급여종류</span><select id="resService">' + ['방문요양', '방문목욕', '방문간호', '주야간보호', '치매전담실', '요양원(시설)', '간호·요양', '치료실', '기타'].map(s => '<option' + ((x.service || '') === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>이용 시작일</span><input id="resAdmit" type="date" value="' + esc(x.admissionDate || C.today()) + '"></label></div>'
      + '<div class="form-grid"><label class="field"><span>상태</span><select id="resStatus"><option' + (x.status !== '종결' ? ' selected' : '') + '>이용중</option><option' + (x.status === '종결' ? ' selected' : '') + '>종결</option></select></label>'
      + '<label class="field"><span>메모</span><input id="resMemo" type="text" placeholder="예) 치매, 낙상 주의" value="' + esc(x.memo) + '"></label></div>';

    C.openModal({
      title: isNew ? '👵 수급자 등록' : '👵 수급자 수정',
      body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: isNew ? '등록' : '저장', cls: 'primary', run: () => C.acts['res.save']() }
      ],
      onOpen: function (host) {
        function upd() {
          const b = C.calcBenefit({ grade: host.querySelector('#resGrade').value, copay: host.querySelector('#resCopay').value }, C.state.mode);
          host.querySelector('#resBenefitPreview').innerHTML = '<b>' + esc(b.grade.label) + '</b> · ' + (b.kind === 'facility' ? '시설급여 1일 ' + C.comma(b.daily) + '원 × 30일 = ' : '재가 월 한도액 ') + '<b>' + C.money(b.limit) + '</b><br>본인부담 (' + b.copayRate + '%) <b>' + C.money(b.copay) + '</b> · 공단부담 ' + C.money(b.insurer) + '<br><span class="tiny">' + esc(b.note) + '</span>';
        }
        host.querySelector('#resGrade').addEventListener('change', upd);
        host.querySelector('#resCopay').addEventListener('change', upd);
        upd();
      }
    });
  }

  C.acts['resident.new'] = function () { if (!C.need('manageResident')) return; openResidentModal(null); };
  C.acts['res.edit'] = function (el) { if (!C.need('manageResident')) return; const r = C.resident(el.getAttribute('data-id')); if (r) openResidentModal(r); };
  C.acts['res.save'] = function () {
    if (!C.need('manageResident')) return;
    const g = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const id = g('resId');
    const name = g('resName');
    if (!name) { C.toast('이름을 입력해 주세요', 'err'); return; }
    const data = {
      name: name, birth: g('resBirth'), gender: g('resGender'), grade: g('resGrade'), copay: Number(g('resCopay')),
      certNo: g('resCertNo'), guardian: g('resGuardian'), guardianPhone: g('resGuardianPhone'), address: g('resAddress'),
      service: g('resService'), admissionDate: g('resAdmit'), status: g('resStatus') || '이용중', memo: g('resMemo'), upd: Date.now()
    };
    if (id) { const ex = C.resident(id); if (ex) Object.assign(ex, data); }
    else { data.id = C.uid('res'); data.createdAt = Date.now(); data.demo = false; C.state.residents.push(data); }
    C.save(); C.closeModal(); C.render(); C.toast(id ? '수급자 정보를 저장했습니다' : '수급자를 등록했습니다', 'ok');
  };

  C.acts['res.open'] = function (el) {
    const r = C.resident(el.getAttribute('data-id')); if (!r) return;
    const b = C.calcBenefit(r, C.state.mode);
    const vs = C.vitalsOf(r.id); const ls = C.logsOf(r.id); const risk = C.latestRisk(r.id); const plan = C.latestPlan(r.id);
    const age = C.ageOf(r.birth);
    const lastV = vs[0];
    const body = '<div class="doc-kv" style="grid-template-columns:auto 1fr auto 1fr">'
      + '<span class="k">이름</span><span class="v">' + esc(r.name) + '</span><span class="k">등급</span><span class="v">' + esc(C.gradeLabel(r)) + '</span>'
      + '<span class="k">생년월일</span><span class="v">' + esc(r.birth || '—') + (age ? ' (' + age + '세)' : '') + '</span><span class="k">성별</span><span class="v">' + esc(r.gender || '—') + '</span>'
      + '<span class="k">인정번호</span><span class="v">' + esc(r.certNo || '—') + '</span><span class="k">급여종류</span><span class="v">' + esc(r.service || '—') + '</span>'
      + '<span class="k">보호자</span><span class="v">' + esc(r.guardian || '—') + (r.guardianPhone ? ' · ' + esc(C.phoneDash(r.guardianPhone)) : '') + '</span><span class="k">상태</span><span class="v">' + esc(r.status || '이용중') + '</span>'
      + '<span class="k">주소·병실</span><span class="v" style="grid-column:span 3">' + esc(r.address || '—') + '</span>'
      + (r.memo ? '<span class="k">메모</span><span class="v" style="grid-column:span 3">' + esc(r.memo) + '</span>' : '')
      + '</div>'
      + '<div class="alert info" style="margin-top:8px; line-height:1.65"><div><b>' + esc(b.grade.label) + '</b> · ' + (b.kind === 'facility' ? '시설급여 1일 ' + C.comma(b.daily) + '원 × 30일' : '2026 재가 월 한도액') + ' <b>' + C.money(b.limit) + '</b><br>본인부담 (' + b.copayRate + '%) <b>' + C.money(b.copay) + '</b> · 공단부담 ' + C.money(b.insurer) + '<br><span class="tiny">' + esc(b.note) + '</span></div></div>'
      + '<div class="tiles" style="margin-top:10px">'
      + '<div class="tile"><div class="lb">누적 일지</div><div class="val">' + ls.length + '<small>건</small></div></div>'
      + '<div class="tile"><div class="lb">최근 바이탈</div><div class="val">' + (lastV ? esc(C.dotDate(lastV.date).slice(5)) : '—') + '</div></div>'
      + '<div class="tile"><div class="lb">위험도 평가</div><div class="val" style="font-size:14px">' + (risk ? esc(risk.fall.level) + ' / ' + esc(risk.bedsore.level) : '없음') + '</div></div>'
      + '<div class="tile"><div class="lb">급여계획서</div><div class="val" style="font-size:14px">' + (plan ? esc(C.dotDate(plan.date).slice(2)) : '없음') + '</div></div>'
      + '</div>'
      + '<div class="btn-row" style="margin-top:10px">'
      + '<button class="btn sm primary" type="button" data-act="res.toJournal" data-id="' + esc(r.id) + '">📝 일지 쓰기</button>'
      + '<button class="btn sm line" type="button" data-act="res.toVital" data-id="' + esc(r.id) + '">🩺 바이탈</button>'
      + '<button class="btn sm line" type="button" data-act="res.toPlan" data-id="' + esc(r.id) + '">🗂️ 급여계획서</button>'
      + '<button class="btn sm line" type="button" data-act="res.toRisk" data-id="' + esc(r.id) + '">⚠️ 위험도 평가</button>'
      + '</div>'
      + '<div class="btn-row" style="margin-top:7px">'
      + (C.can('manageResident') ? '<button class="btn sm line" type="button" data-act="res.edit" data-id="' + esc(r.id) + '">✏️ 정보 수정</button>' : '')
      + (C.can('manageResident') ? '<button class="btn sm ghost" type="button" data-act="res.del" data-id="' + esc(r.id) + '">삭제</button>' : '')
      + '</div>';
    C.openModal({ title: '👵 ' + r.name, body: body, actions: [{ label: '닫기', cls: 'ghost' }] });
  };
  C.acts['res.toJournal'] = function (el) { const id = el.getAttribute('data-id'); C.closeModal(); C.prefill = { rid: id, date: C.today() }; C.go('/journal'); };
  C.acts['res.toVital'] = function (el) { const id = el.getAttribute('data-id'); C.closeModal(); C.prefillVital = { rid: id, date: C.today() }; C.go('/vitals'); };
  C.acts['res.toPlan'] = function (el) { const id = el.getAttribute('data-id'); C.closeModal(); C.prefillPlan = { rid: id }; C.go('/journal'); };
  C.acts['res.toRisk'] = function (el) { const id = el.getAttribute('data-id'); C.closeModal(); C.prefillRisk = { rid: id }; C.go('/journal'); };
  C.acts['res.del'] = function (el) {
    if (!C.need('manageResident')) return;
    const id = el.getAttribute('data-id'); const r = C.resident(id); if (!r) return;
    C.closeModal();
    C.confirmBox('<b>' + esc(r.name) + '</b> 수급자를 삭제할까요? 이 수급자의 일지·바이탈·계획서도 함께 지워집니다.', '삭제', () => {
      C.state.residents = C.state.residents.filter(x => x.id !== id); C.tomb('resident', id);
      ['logs', 'vitals', 'plans', 'risks', 'records', 'schedules'].forEach(k => {
        C.state[k].filter(x => x.residentId === id).forEach(x => C.tomb(k === 'logs' ? 'log' : k === 'vitals' ? 'vital' : k === 'plans' ? 'plan' : k === 'risks' ? 'risk' : k === 'records' ? 'record' : 'schedule', x.id));
        C.state[k] = C.state[k].filter(x => x.residentId !== id);
      });
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ══════════════ 직원 ══════════════ */
  function viewStaff() {
    const list = C.state.staff.slice().sort((a, b) => (a.active === false ? 1 : 0) - (b.active === false ? 1 : 0) || String(a.name || '').localeCompare(String(b.name || '')));
    let h = '<div class="card"><div class="card-head"><h2>직원 명단</h2><span class="more">' + C.activeStaff().length + '명</span></div>';
    if (C.can('manageStaff')) h += '<div class="btn-row" style="margin-bottom:9px"><button class="btn primary sm" type="button" data-act="staff.new">＋ 직원 추가</button></div>';
    h += '<div class="list">' + list.map(s => {
      const rl = C.ROLES[s.role] || C.ROLES.caregiver;
      return '<div class="rowcard' + (C.can('manageStaff') ? ' click' : '') + '"' + (C.can('manageStaff') ? ' data-act="staff.edit" data-id="' + esc(s.id) + '"' : '') + ' style="' + (s.active === false ? 'opacity:.5' : '') + '">'
        + '<div class="avatar warm">' + rl.icon + '</div>'
        + '<div class="main-info"><div class="nm">' + esc(s.name) + ' ' + roleBadge(s) + (s.id === (C.currentUser() || {}).id ? ' <span class="badge num">나</span>' : '') + (s.active === false ? ' <span class="badge gray">비활성</span>' : '') + '</div>'
        + '<div class="sub">' + esc([s.title, s.phone ? C.phoneDash(s.phone) : '', s.cert].filter(Boolean).join(' · ') || '—') + ' · PIN ' + (s.pinHash ? '설정됨' : '미설정') + '</div></div></div>';
    }).join('') + '</div>'
      + '<p class="hint" style="margin-top:8px">권한: 👑 관리자 — 모든 기능 · 🧑‍💼 사회복지사 — 수급자·일지·계획서·평가 · 🧑‍⚕️ 요양보호사 — 일지·바이탈·일정 · 👀 조회 전용 — 보기만</p></div>';
    return h;
  }
  function openStaffModal(s) {
    const isNew = !s;
    const x = s || { name: '', title: '', role: 'caregiver', phone: '', cert: '', active: true, pinHash: '' };
    const body = '<input type="hidden" id="stId" value="' + esc(s ? s.id : '') + '">'
      + '<div class="form-grid"><label class="field"><span>이름 *</span><input id="stName" type="text" value="' + esc(x.name) + '"></label>'
      + '<label class="field"><span>직함</span><input id="stTitle" type="text" placeholder="예) 시설장, 요양보호사" value="' + esc(x.title || '') + '"></label></div>'
      + '<div class="form-grid"><label class="field"><span>역할</span><select id="stRole">' + Object.keys(C.ROLES).map(k => '<option value="' + k + '"' + (x.role === k ? ' selected' : '') + '>' + C.ROLES[k].icon + ' ' + C.ROLES[k].label + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>연락처</span><input id="stPhone" type="tel" inputmode="tel" value="' + esc(x.phone || '') + '"></label></div>'
      + '<label class="field"><span>자격·면허</span><input id="stCert" type="text" placeholder="예) 요양보호사 1급" value="' + esc(x.cert || '') + '"></label>'
      + '<label class="field"><span>' + (isNew ? 'PIN 4자리 (나중에 설정 가능)' : 'PIN 재설정 (4자리 · 비우면 그대로)') + '</span><input id="stPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
      + '<label class="chkline"><input type="checkbox" id="stActive"' + (x.active !== false ? ' checked' : '') + '> 사용 중 (해제하면 로그인·배정에서 제외)</label>'
      + '<p class="hint">PIN은 이 기기 앱 잠금용입니다. 직원이 PIN을 잊으면 여기서 새 PIN으로 바꿔 주세요.</p>';
    C.openModal({
      title: isNew ? '🧑‍⚕️ 직원 추가' : '🧑‍⚕️ 직원 수정',
      body: body,
      actions: [{ label: '취소', cls: 'ghost' }, { label: isNew ? '추가' : '저장', cls: 'primary', run: () => C.acts['staff.save']() }]
    });
  }
  C.acts['staff.new'] = function () { if (!C.need('manageStaff')) return; openStaffModal(null); };
  C.acts['staff.edit'] = function (el) { if (!C.need('manageStaff')) return; const s = C.staffOf(el.getAttribute('data-id')); if (s) openStaffModal(s); };
  C.acts['staff.save'] = function () {
    if (!C.need('manageStaff')) return;
    const g = id => { const el = $('#' + id); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : ''; };
    const id = g('stId'); const name = g('stName');
    if (!name) { C.toast('이름을 입력해 주세요', 'err'); return; }
    const role = g('stRole'); const active = !!g('stActive');
    const pin = C.digits(g('stPin'));
    if (pin && pin.length !== 4) { C.toast('PIN은 숫자 4자리로 넣어 주세요', 'err'); return; }
    const ex = id ? C.staffOf(id) : null;
    if (ex) {
      // 마지막 활성 관리자를 막는 실수 방지
      const managers = C.state.staff.filter(s => s.role === 'manager' && s.active !== false);
      if (ex.role === 'manager' && ex.active !== false && managers.length <= 1 && (role !== 'manager' || !active)) {
        C.toast('마지막 관리자는 역할을 바꾸거나 비활성화할 수 없어요', 'err'); return;
      }
      ex.name = name; ex.title = g('stTitle'); ex.role = role; ex.phone = g('stPhone'); ex.cert = g('stCert'); ex.active = active; ex.upd = Date.now();
      if (pin) ex.pinHash = C.hashPin(pin);
    } else {
      C.state.staff.push({ id: C.uid('st'), name: name, title: g('stTitle'), role: role, phone: g('stPhone'), cert: g('stCert'), active: active, pinHash: pin ? C.hashPin(pin) : '', demo: false, upd: Date.now() });
    }
    C.save(); C.closeModal(); C.render(); C.toast(id ? '직원 정보를 저장했습니다' : '직원을 추가했습니다', 'ok');
  };

  /* ══════════════ 일정 · 출결 ══════════════ */
  function viewSchedule() {
    if (!schedDate) schedDate = C.today();
    const list = C.schedulesOn(schedDate);
    const md = C.mode();
    const dow = C.dowNo(schedDate);
    const weekStart = C.shiftDate(schedDate, -dow);
    let h = '<div class="card">'
      + '<div class="day-nav"><button type="button" data-act="sched.prev" aria-label="이전 날">‹</button>'
      + '<div class="dlabel">' + esc(C.dateLong(schedDate)) + '</div>'
      + '<button type="button" data-act="sched.next" aria-label="다음 날">›</button></div>'
      + '<div class="btn-row" style="margin-bottom:9px">'
      + '<button class="btn xs line" type="button" data-act="sched.today">오늘</button>'
      + '<input type="date" id="schedJump" value="' + esc(schedDate) + '" data-change="sched.jump" style="border:1px solid var(--line); border-radius:10px; padding:4px 8px; font-size:12px">'
      + (C.can('manageSchedule') ? '<button class="btn sm primary" type="button" data-act="sched.new">＋ 일정 추가</button>' : '')
      + '</div>';
    if (list.length) {
      h += '<div class="list">' + list.map(x => {
        const r = C.resident(x.residentId);
        const st = x.status || '예정';
        return '<div class="rowcard click" data-act="sched.edit" data-id="' + esc(x.id) + '" style="flex-wrap:wrap">'
          + '<div class="avatar">' + esc(C.initial(C.residentName(x.residentId))) + '</div>'
          + '<div class="main-info"><div class="nm">' + esc(C.staffName(x.staffId)) + ' → ' + esc(C.residentName(x.residentId)) + (r ? ' ' + gBadge(r) : '') + '</div>'
          + '<div class="sub">' + esc(x.start || '') + (x.end ? '~' + esc(x.end) : '') + ' · ' + esc(x.service || md.services[0]) + (x.memo ? ' · ' + esc(x.memo) : '') + '</div></div>'
          + '<div class="right"><div class="tm">' + esc(x.start || '—') + '</div><div class="st ' + stClass(st) + '">' + esc(st) + '</div></div>'
          + '</div>';
      }).join('') + '</div>';
    } else {
      h += '<div class="empty"><span class="big">📭</span>' + esc(C.dateLabel(schedDate)) + '에 ' + esc(md.visitWord) + ' 일정이 없어요.</div>';
    }
    h += '<div class="btn-row" style="margin-top:10px">'
      + '<button class="btn line sm" type="button" data-act="sched.printDay">🖨️ 일정표 인쇄</button>'
      + '<button class="btn line sm" type="button" data-act="sched.printWeek">🖨️ 주간 일정표</button>'
      + '<button class="btn line sm" type="button" data-act="sched.printAtt">🖨️ 월별 출결표</button>'
      + '</div></div>';

    // 이번 주
    let week = '';
    for (let i = 0; i < 7; i++) {
      const d = C.shiftDate(weekStart, i);
      const arr = C.schedulesOn(d);
      if (!arr.length && d !== schedDate) continue;
      week += '<div style="margin-bottom:8px"><div class="small" style="font-weight:800; margin-bottom:4px">' + esc(C.dateLabel(d)) + ' <span class="tiny">' + arr.length + '건</span></div>'
        + (arr.length ? arr.map(x => '<div class="small" style="padding:4px 0; border-bottom:1px dashed var(--line); display:flex; gap:6px"><b style="flex:0 0 44px; color:var(--brand-d)">' + esc(x.start || '') + '</b><span style="flex:1">' + esc(C.residentName(x.residentId)) + ' · ' + esc(x.service || '') + '</span><span class="st ' + stClass(x.status || '예정') + '" style="font-size:11px;font-weight:800">' + esc(x.status || '예정') + '</span></div>').join('') : '<div class="tiny">일정 없음</div>')
        + '</div>';
    }
    h += '<div class="card"><div class="card-head"><h2>🗓️ 이번 주 일정</h2><span class="more">' + esc(C.dotDate(weekStart).slice(5)) + ' ~ ' + esc(C.dotDate(C.shiftDate(weekStart, 6)).slice(5)) + '</span></div>' + (week || '<div class="empty">이번 주 일정이 없어요</div>') + '</div>';
    return h;
  }

  C.acts['sched.prev'] = function () { schedDate = C.shiftDate(schedDate, -1); C.render(); };
  C.acts['sched.next'] = function () { schedDate = C.shiftDate(schedDate, 1); C.render(); };
  C.acts['sched.today'] = function () { schedDate = C.today(); C.render(); };
  C.acts['sched.jump'] = function (el) { if (el.value) { schedDate = el.value; C.render(); } };

  function openSchedModal(x0) {
    const isNew = !x0;
    const x = x0 || { date: schedDate, start: '09:00', end: '10:00', residentId: '', staffId: (C.currentUser() || {}).id || '', service: C.mode().services[0], status: '예정', memo: '' };
    const rs = C.activeResidents(); const ss = C.activeStaff();
    const svcs = ['방문요양', '방문목욕', '방문간호', '주야간보호', '치매전담실', '요양원(시설)', '간호·요양', '치료실', '기타'];
    if (svcs.indexOf(x.service) < 0 && x.service) svcs.unshift(x.service);
    const body = '<input type="hidden" id="scId" value="' + esc(x0 ? x0.id : '') + '">'
      + '<div class="form-grid"><label class="field"><span>날짜</span><input id="scDate" type="date" value="' + esc(x.date) + '"></label>'
      + '<label class="field"><span>급여종류</span><select id="scService">' + svcs.map(s => '<option' + (x.service === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label></div>'
      + '<div class="form-grid"><label class="field"><span>시작</span><input id="scStart" type="time" value="' + esc(x.start || '') + '"></label>'
      + '<label class="field"><span>종료</span><input id="scEnd" type="time" value="' + esc(x.end || '') + '"></label></div>'
      + '<label class="field"><span>수급자 *</span><select id="scResident"><option value="">— 선택 —</option>' + rs.map(r => '<option value="' + esc(r.id) + '"' + (x.residentId === r.id ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(C.gradeLabel(r)) + ')</option>').join('') + '</select></label>'
      + '<label class="field"><span>담당 직원</span><select id="scStaff">' + ss.map(s => '<option value="' + esc(s.id) + '"' + (x.staffId === s.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc((C.ROLES[s.role] || {}).label || '') + ')</option>').join('') + '</select></label>'
      + '<div class="form-grid"><label class="field"><span>상태</span><select id="scStatus">' + ['예정', '완료', '결석', '취소'].map(s => '<option' + (x.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>메모</span><input id="scMemo" type="text" value="' + esc(x.memo || '') + '"></label></div>';
    const actions = [{ label: '취소', cls: 'ghost' }];
    if (!isNew) actions.push({ label: '삭제', cls: 'danger', run: () => C.acts['sched.del']() });
    actions.push({ label: isNew ? '추가' : '저장', cls: 'primary', run: () => C.acts['sched.save']() });
    C.openModal({ title: isNew ? '🗓️ 일정 추가' : '🗓️ 일정 수정', body: body, actions: actions });
  }
  C.acts['sched.new'] = function () { if (!C.need('manageSchedule')) return; openSchedModal(null); };
  C.acts['sched.edit'] = function (el) {
    const x = C.state.schedules.find(v => v.id === el.getAttribute('data-id'));
    if (!x) return;
    openSchedModal(x);
  };
  C.acts['sched.save'] = function () {
    if (!C.need('manageSchedule')) return;
    const g = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const id = g('scId');
    const rid = g('scResident');
    if (!rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    const data = { date: g('scDate') || C.today(), start: g('scStart'), end: g('scEnd'), residentId: rid, staffId: g('scStaff'), service: g('scService'), status: g('scStatus') || '예정', memo: g('scMemo'), upd: Date.now() };
    if (id) { const ex = C.state.schedules.find(v => v.id === id); if (ex) Object.assign(ex, data); }
    else { data.id = C.uid('sch'); data.createdAt = Date.now(); data.demo = false; C.state.schedules.push(data); }
    schedDate = data.date;
    C.save(); C.closeModal(); C.render(); C.toast(id ? '일정을 저장했습니다' : '일정을 추가했습니다', 'ok');
  };
  C.acts['sched.del'] = function () {
    if (!C.need('manageSchedule')) return;
    const id = ($('#scId') || {}).value || '';
    if (!id) return;
    C.closeModal();
    C.confirmBox('이 일정을 삭제할까요?', '삭제', () => {
      C.state.schedules = C.state.schedules.filter(v => v.id !== id); C.tomb('schedule', id);
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };

  /* ───────── 일정 인쇄 ───────── */
  function printSchedules(list, title, sub) {
    const org = C.state.org;
    const rows = list.map(x => {
      const r = C.resident(x.residentId);
      return '<tr><td>' + esc(C.dotDate(x.date)) + ' (' + esc(C.dow(x.date)) + ')</td><td>' + esc(x.start || '') + (x.end ? '~' + esc(x.end) : '') + '</td><td>' + esc(C.residentName(x.residentId)) + '</td><td>' + esc(r ? C.gradeLabel(r) : '') + '</td><td>' + esc(x.service || '') + '</td><td>' + esc(C.staffName(x.staffId)) + '</td><td>' + esc(x.status || '예정') + '</td><td></td></tr>';
    }).join('');
    const h = C.sheet(
      C.printHead(title, sub, org.name)
      + '<div class="p-sec"><table class="p-table"><tr><th>날짜</th><th>시간</th><th>수급자</th><th>등급</th><th>급여종류</th><th>담당</th><th>상태</th><th style="width:24mm">확인(서명)</th></tr>'
      + (rows || '<tr><td colspan="8">일정이 없습니다</td></tr>') + '</table></div>'
      + C.printFoot(title + ' · 1/1')
    );
    C.printDoc(h);
  }
  C.acts['sched.printDay'] = function () { printSchedules(C.schedulesOn(schedDate), '일정표', C.dateLong(schedDate) + ' · ' + C.mode().label); };
  C.acts['sched.printWeek'] = function () {
    const dow = C.dowNo(schedDate); const ws = C.shiftDate(schedDate, -dow); const we = C.shiftDate(ws, 6);
    const list = C.state.schedules.filter(x => x.date >= ws && x.date <= we).sort((a, b) => String(a.date + (a.start || '')).localeCompare(String(b.date + (b.start || ''))));
    printSchedules(list, '주간 일정표', C.dateLong(ws) + ' ~ ' + C.dateLong(we) + ' · ' + C.mode().label);
  };
  C.acts['sched.printAtt'] = function () {
    const m = C.thisMonth(); const dim = C.daysInMonth(m);
    const [yy, mm] = m.split('-').map(Number);
    const rs = C.activeResidents();
    let head = '<tr><th class="left">수급자</th>' + Array.from({ length: dim }, (_, i) => '<th>' + (i + 1) + '</th>').join('') + '<th>완료</th><th>결석</th></tr>';
    let body = '';
    rs.forEach(r => {
      const map = {};
      C.state.schedules.filter(x => x.residentId === r.id && String(x.date || '').slice(0, 7) === m).forEach(x => { map[Number(x.date.slice(8, 10))] = x.status || '예정'; });
      let o = 0, xx = 0;
      body += '<tr><td class="left">' + esc(r.name) + '</td>';
      for (let d = 1; d <= dim; d++) {
        const st = map[d];
        if (st === '완료' || st === '예정') { body += '<td>' + (st === '완료' ? 'O' : '○') + '</td>'; if (st === '완료') o++; }
        else if (st === '결석') { body += '<td>X</td>'; xx++; }
        else body += '<td></td>';
      }
      body += '<td>' + o + '</td><td>' + xx + '</td></tr>';
    });
    const h = C.sheet(
      C.printHead('월별 출결표', C.monthLabel(m) + ' · ' + C.mode().label, C.state.org.name)
      + '<div class="p-sec"><table class="p-table tight">' + head + (body || '<tr><td colspan="' + (dim + 3) + '">수급자가 없습니다</td></tr>') + '</table>'
      + '<div class="p-legend">O 완료 · ○ 예정 · X 결석 · 빈칸 미배정</div></div>'
      + C.printFoot('월별 출결표 · 1/1')
    );
    C.printDoc(h);
  };

  C.people = { openResidentModal, openStaffModal, openSchedModal };
})();
