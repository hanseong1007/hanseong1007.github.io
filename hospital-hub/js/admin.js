/* ============================================================
   병원 통합그룹웨어 — admin.js
   👥 관리자 — 직원 명부·가입 승인·병원 설정·동기화·보안 기록·자료 관리
   ============================================================ */
(function (global) {
  'use strict';
  var HH = global.HH, U = HH.U, D = HH.Data, UI = HH.UI;
  var $ = U.$, $$ = U.$$, esc = U.esc;

  function st() { return HH.Store.state; }
  function me() { return HH.Auth.current; }
  function sub() { return UI.sub.admin || (me().role === 'staff' ? 'me' : 'staff'); }
  function isAdmin() { return me().role === 'admin' || me().role === 'director'; }

  /* ---------------- 직원 ---------------- */
  function addStaff() {
    var s = st();
    HH.form({
      title: '직원 추가',
      intro: '저장하면 <b>임시 PIN</b>이 한 번 나옵니다. 그 PIN을 직원에게 알려 주면 직원이 첫 로그인 때 새 PIN으로 바꿉니다.',
      fields: [
        { k: 'name', label: '이름', required: true, half: true },
        { k: 'dept', label: '부서', type: 'select', options: D.depts(s), half: true },
        { k: 'position', label: '직책', value: '직원', half: true },
        { k: 'role', label: '권한', type: 'select', value: 'staff', half: true, options: [
          { value: 'staff', label: '직원 — 내 근무·결재·공지만' },
          { value: 'manager', label: '부서장 — 자기 부서 관리 + 1차 결재' },
          { value: 'director', label: '원장 — 전체 + 경영' },
          { value: 'admin', label: '관리자 — 전체 + 설정' }
        ] },
        { k: 'phone', label: '연락처', type: 'tel', half: true },
        { k: 'hireDate', label: '입사일', type: 'date', value: U.todayStr(), half: true },
        { k: 'empType', label: '고용형태', type: 'select', options: ['정규직', '계약직', '시간제', '파트타임'], half: true },
        { k: 'leaveDays', label: '연차 부여일(비우면 기본 ' + s.settings.leaveBase + '일)', type: 'number', min: 0, half: true }
      ],
      submitLabel: '추가',
      onSubmit: async function (v) {
        if (st().users.some(function (u) { return u.name === v.name && u.active !== false; })) return '같은 이름이 이미 있습니다.';
        var r = await HH.Auth.addUser(v);
        showPin(r.user, r.pin);
        UI.rerender();
      }
    });
  }

  function showPin(u, pin) {
    HH.modal({
      title: '임시 PIN — 지금만 보입니다',
      html: '<p class="intro">' + esc(u.name) + ' (' + esc(u.dept) + ')</p>' +
        '<div style="text-align:center;font-size:34px;font-weight:800;letter-spacing:6px;padding:14px;background:var(--brand-soft);border-radius:14px;color:var(--brand)">' + esc(pin) + '</div>' +
        '<p class="small muted" style="margin-top:10px">이 창을 닫으면 다시 볼 수 없습니다. 직원에게 직접 알려 주세요.<br>직원은 로그인하면 새 PIN을 정하게 됩니다.</p>',
      buttons: [{ label: '복사', kind: 'ghost', keep: true, onClick: function () { try { navigator.clipboard.writeText(pin); HH.toast('복사했습니다'); } catch (e) { } } },
      { label: '확인', kind: 'primary' }]
    });
  }

  function editStaff(u) {
    var s = st();
    HH.form({
      title: '직원 수정 — ' + u.name,
      fields: [
        { k: 'name', label: '이름', required: true, value: u.name, half: true },
        { k: 'dept', label: '부서', type: 'select', value: u.dept, options: D.depts(s), half: true },
        { k: 'position', label: '직책', value: u.position || '', half: true },
        { k: 'role', label: '권한', type: 'select', value: u.role, half: true, options: [
          { value: 'staff', label: '직원' }, { value: 'manager', label: '부서장' },
          { value: 'director', label: '원장' }, { value: 'admin', label: '관리자' }
        ] },
        { k: 'phone', label: '연락처', type: 'tel', value: u.phone || '', half: true },
        { k: 'hireDate', label: '입사일', type: 'date', value: u.hireDate || U.todayStr(), half: true },
        { k: 'empType', label: '고용형태', type: 'select', value: u.empType || '정규직', options: ['정규직', '계약직', '시간제', '파트타임'], half: true },
        { k: 'leaveDays', label: '연차 부여일', type: 'number', value: u.leaveDays == null ? '' : u.leaveDays, half: true },
        { k: 'active', label: '사용', type: 'check', text: '이 직원 계정을 쓸 수 있게 둡니다', value: u.active !== false }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        if (u.id === me().id && v.role !== 'admin' && me().role === 'admin') {
          if (!(await HH.confirm('내 관리자 권한을 내리면 관리자 화면을 쓸 수 없습니다. 계속할까요?', '내리기', 'bad'))) return '취소했습니다.';
        }
        Object.assign(u, v, { leaveDays: v.leaveDays === '' ? null : v.leaveDays, updatedAt: Date.now() });
        HH.Auth.log('직원 수정', { text: u.name + ' · ' + (D.ROLES[u.role] || {}).label });
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  async function resetPin(u) {
    if (!(await HH.confirm(u.name + '님의 PIN을 새로 만들까요? 지금 PIN은 쓸 수 없게 됩니다.', '새 PIN 만들기'))) return;
    var pin = HH.Crypto.randomPin(6);
    u.pin = await HH.Crypto.hashPin(pin);
    u.tempPin = true;
    u.updatedAt = Date.now();
    HH.Auth.log('PIN 재발급', { text: u.name });
    HH.Store.touch(); await HH.Store.saveNow();
    showPin(u, pin);
  }

  /* ---------------- 가입 승인 ---------------- */
  async function approveJoin(j) {
    var r = await HH.Auth.addUser({ name: j.name, dept: j.dept, position: '직원', role: 'staff', phone: j.phone });
    j.status = '승인';
    j.updatedAt = Date.now();
    HH.Auth.log('가입 승인', { text: j.name + ' · ' + j.dept });
    await HH.Store.saveNow();
    showPin(r.user, r.pin);
    UI.rerender();
  }

  /* ---------------- 설정 ---------------- */
  function orgForm() {
    var s = st();
    HH.form({
      title: '병원 설정',
      fields: [
        { k: 'name', label: '병원 이름', required: true, value: s.org.name, half: true },
        { k: 'logo', label: '로고 글자(이모지)', value: s.org.logo, half: true, ph: '🏥' },
        { k: 'depts', label: '부서 (쉼표로 구분)', value: s.org.depts.join(', '), required: true },
        { k: 'tel', label: '대표 전화', value: s.org.tel || '', half: true },
        { k: 'addr', label: '주소', value: s.org.addr || '', half: true },
        { k: 'leaveBase', label: '기본 연차(일)', type: 'number', value: s.settings.leaveBase, half: true },
        { k: 'weeklyLimit', label: '주 최대 근무(시간)', type: 'number', value: s.settings.weeklyLimit, half: true },
        { k: 'expenseThreshold', label: '원장 결재 기준 금액(원)', type: 'number', value: s.settings.expenseThreshold, half: true },
        { k: 'hourlyWage', label: '인건비 추정 시급(원)', type: 'number', value: s.settings.hourlyWage, half: true },
        { k: 'inviteCode', label: '초대 코드 (가입 신청용)', value: s.settings.inviteCode || '', half: true }
      ],
      submitLabel: '저장',
      onSubmit: async function (v) {
        s.org.name = v.name;
        s.org.logo = v.logo || '🏥';
        s.org.depts = U.uniq(v.depts.split(',').map(function (x) { return x.trim(); }).filter(Boolean));
        s.org.tel = v.tel; s.org.addr = v.addr;
        s.settings.leaveBase = U.int(v.leaveBase) || 15;
        s.settings.weeklyLimit = U.int(v.weeklyLimit) || 52;
        s.settings.expenseThreshold = U.int(v.expenseThreshold) || 500000;
        s.settings.hourlyWage = U.int(v.hourlyWage) || 12000;
        s.settings.inviteCode = v.inviteCode;
        HH.Auth.log('병원 설정 변경', { text: s.org.name });
        HH.Store.touch(); await HH.Store.saveNow();
        HH.toast('저장했습니다', 'ok');
        UI.rerender();
      }
    });
  }

  /* ---------------- 동기화 ---------------- */
  function syncForm(mode) {
    var inf = HH.Sync.info();
    HH.form({
      title: inf.url ? '동기화 연결 정보' : '구글 시트 동기화 연결',
      intro: '구글 시트에 <b>암호문만</b> 올라갑니다. 직원 이름·급여·민원은 시트에 평문으로 남지 않습니다.<br>' +
        '<span class="tiny muted">같은 병원 직원은 같은 주소와 <b>같은 동기화 암호</b>를 넣어야 자료가 합쳐집니다.</span>',
      fields: [
        { k: 'url', label: 'Apps Script 웹앱 주소 (/exec)', required: true, value: inf.url || HH.SYNC_DEFAULT_URL || '', ph: 'https://script.google.com/macros/s/…/exec' },
        { k: 'pw', label: '동기화 암호 (6자 이상)', type: 'password', required: !inf.url, ph: inf.url ? '바꿀 때만 넣으세요' : '병원에서 정한 암호' }
      ],
      submitLabel: inf.url ? '연결 유지/변경' : '연결',
      onSubmit: async function (v) {
        var pw = String(v.pw || '').trim();
        if (!pw && inf.url && inf.url === v.url) return '';
        if (!pw) return '동기화 암호를 넣어 주세요.';
        HH.toast('구글 시트에 연결하는 중…');
        try {
          await HH.Sync.connect(v.url, pw);
          HH.toast('연결했습니다. 처음 자료를 올리는 중…');
          var r = await HH.Sync.syncNow();
          HH.toast('처음 동기화 완료 (rev ' + r.rev + ')', 'ok');
          UI.rerender();
        } catch (e) {
          var msg = e.message || '연결하지 못했습니다.';
          if (/열지 못했습니다/.test(msg)) msg += ' (이 시트에 다른 암호로 잠긴 옛 자료가 있습니다. [시트 다시 맞추기]로 새로 시작할 수 있습니다.)';
          return msg;
        }
      }
    });
  }

  function syncHelp() {
    HH.modal({
      title: '구글 시트 동기화 준비 (4단계)',
      wide: true,
      html: '<ol class="small" style="padding-left:18px;line-height:1.9">' +
        '<li>새 구글 시트를 만들고 이름을 <b>병원 통합그룹웨어 동기화</b>로 정합니다.</li>' +
        '<li>메뉴 <b>확장 프로그램 → Apps Script</b>를 열고, 아래 <b>동기화 코드 복사</b>를 눌러 붙여 넣습니다.</li>' +
        '<li><b>배포 → 새 배포</b> · 유형 <b>웹앱</b> · 실행 <b>나</b> · 액세스 <b>모든 사용자</b> 로 배포합니다.</li>' +
        '<li>나온 <b>/exec 주소</b>를 위 칸에 붙여 넣고 동기화 암호를 정해 연결합니다.</li>' +
        '</ol>' +
        '<p class="small muted">앱은 20초 조용히 자동 동기화하고, 다른 기기에서 올린 자료는 앱을 열 때 받아옵니다.</p>',
      buttons: [
        { label: '동기화 코드 복사', kind: 'ghost', keep: true, onClick: function () {
          HH.Sync.loadScript().then(function (txt) {
            navigator.clipboard.writeText(txt).then(function () { HH.toast('복사했습니다 — Apps Script에 붙여넣으세요', 'ok'); })
              .catch(function () { HH.download('hospital-hub-sync.gs', txt, 'text/plain'); });
          });
        } },
        { label: '닫기', kind: 'primary' }
      ]
    });
  }

  /* ---------------- 자료 ---------------- */
  async function exportJSON() {
    if (!(await HH.confirm('자료를 JSON 파일로 내보냅니다. 이 파일에는 직원 이름 등이 평문으로 들어 있습니다. 안전한 곳에 보관하세요.', '내보내기'))) return;
    HH.download('병원통합그룹웨어-백업-' + U.todayStr() + '.json', JSON.stringify(HH.Store.state, null, 1));
  }
  function importJSON() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async function () {
      if (!inp.files || !inp.files[0]) return;
      try {
        var txt = await HH.readFileText(inp.files[0]);
        var obj = JSON.parse(txt);
        if (!obj.users) throw new Error('이 앱의 백업 파일이 아닙니다.');
        if (!(await HH.confirm('이 기기의 자료를 백업 파일로 바꿉니다. 계속할까요?', '바꾸기', 'bad'))) return;
        HH.Store.state = D.normalize(obj);
        await HH.Store.saveNow();
        HH.toast('가져왔습니다. 다시 로그인해 주세요.');
        setTimeout(function () { location.reload(); }, 900);
      } catch (e) { HH.toast(e.message || '가져오지 못했습니다', 'bad'); }
    };
    inp.click();
  }
  async function clearDemo() {
    if (!(await HH.confirm('시연용 샘플 자료(가상 직원·근무표·결재·자산 등)를 지웁니다. 관리자 계정은 남습니다. 계속할까요?', '지우기', 'bad'))) return;
    var s = st();
    var keep = s.users.filter(function (u) { return u.role === 'admin'; });
    var fresh = D.emptyState({ name: s.org.name, depts: s.org.depts, logo: s.org.logo });
    fresh.users = keep;
    fresh.settings = Object.assign(fresh.settings, {
      leaveBase: s.settings.leaveBase, weeklyLimit: s.settings.weeklyLimit,
      expenseThreshold: s.settings.expenseThreshold, hourlyWage: s.settings.hourlyWage,
      inviteCode: s.settings.inviteCode || ('HB-' + HH.Crypto.randomPin(4)), demo: false, seqDoc: 0
    });
    HH.Store.state = fresh;
    var now = D.user(fresh, me().id);
    if (now) HH.Auth.current = now;
    await HH.Store.saveNow();
    HH.toast('시연 자료를 지웠습니다', 'ok');
    UI.rerender();
  }

  /* ---------------- 내 정보 ---------------- */
  async function changePin() {
    HH.form({
      title: '내 PIN 바꾸기',
      fields: [
        { k: 'p1', label: '새 PIN (숫자 4~6자리)', type: 'password', required: true, attrs: ' inputmode="numeric" pattern="[0-9]*" maxlength="6"' },
        { k: 'p2', label: '한 번 더', type: 'password', required: true, attrs: ' inputmode="numeric" pattern="[0-9]*" maxlength="6"' }
      ],
      submitLabel: '바꾸기',
      onSubmit: async function (v) {
        if (!/^\d{4,6}$/.test(v.p1)) return 'PIN은 숫자 4~6자리입니다.';
        if (v.p1 !== v.p2) return '두 번 넣은 PIN이 다릅니다.';
        await HH.Auth.setPin(me().id, v.p1);
        HH.toast('PIN을 바꿨습니다', 'ok');
      }
    });
  }

  /* ---------------- 화면 ---------------- */
  var V = UI.View.admin = {};
  V.render = function () {
    var s = st(), u = me();
    if (u.role === 'staff') {
      return '<div class="page-head"><div><h2>👥 내 정보</h2><div class="sub">내 계정과 PIN</div></div></div>' +
        '<div class="card"><div class="list">' +
        '<div class="row"><div class="grow"><div class="s">이름</div><div class="t">' + esc(u.name) + '</div></div></div>' +
        '<div class="row"><div class="grow"><div class="s">부서·직책</div><div class="t">' + esc(u.dept) + ' · ' + esc(u.position || '') + '</div></div></div>' +
        '<div class="row"><div class="grow"><div class="s">권한</div><div class="t">' + esc(D.ROLES[u.role].label) + '</div></div></div>' +
        '<div class="row"><div class="grow"><div class="s">입사일</div><div class="t">' + esc(u.hireDate || '-') + '</div></div></div>' +
        '<div class="row"><div class="grow"><div class="s">연차</div><div class="t">' + D.leaveLeft(s, u) + '일 남음 (부여 ' + D.leaveGrant(s, u) + '일)</div></div></div>' +
        '</div></div>' +
        '<div class="card"><div class="btnrow"><button class="btn primary" id="myPin">PIN 바꾸기</button>' +
        '<button class="btn ghost" id="myLock">잠그기</button></div>' +
        '<p class="tiny muted" style="margin:10px 0 0">PIN을 잊었다면 병원 관리자에게 임시 PIN을 요청하세요.</p></div>';
    }
    var tabs = [['staff', '직원 명부'], ['join', '가입 승인'], ['org', '병원 설정'], ['sync', '동기화'], ['log', '보안 기록'], ['data', '자료']];
    var h = '<div class="page-head"><div><h2>👥 관리자</h2><div class="sub">직원·권한·설정·동기화</div></div></div>';
    h += '<div class="seg">' + tabs.map(function (t) {
      var cnt = t[0] === 'join' ? s.joins.filter(function (j) { return j.status === '대기'; }).length : 0;
      return '<button data-sub="' + t[0] + '" class="' + (sub() === t[0] ? 'on' : '') + '">' + t[1] + (cnt ? ' (' + cnt + ')' : '') + '</button>';
    }).join('') + '</div>';
    if (sub() === 'join') return h + viewJoin();
    if (sub() === 'org') return h + viewOrg();
    if (sub() === 'sync') return h + viewSync();
    if (sub() === 'log') return h + viewLog();
    if (sub() === 'data') return h + viewData();
    return h + viewStaff();
  };

  function viewStaff() {
    var s = st(), u = me();
    var rows = D.activeUsers(s).concat(s.users.filter(function (x) { return x.active === false; }))
      .filter(function (x) { return D.isBoss(u) || D.inScope(u, x.dept); })
      .map(function (x) {
        return Object.assign({}, x, { leave: D.leaveLeft(s, x), grant: D.leaveGrant(s, x) });
      });
    var h = '<div class="card"><div class="card-h"><h3>직원 명부</h3><span class="spacer"></span>' +
      '<button class="btn sm primary" id="staffAdd">+ 직원 추가</button><button class="btn sm ghost" id="staffCsv">CSV</button></div>';
    h += HH.table({
      cols: [
        { k: 'name', label: '이름', fmt: function (r) {
          return '<div class="strong">' + esc(r.name) + (r.tempPin ? ' <span class="chip warn">임시 PIN</span>' : '') +
            (r.active === false ? ' <span class="chip gray">사용중지</span>' : '') + '</div>' +
            '<div class="tiny muted">' + esc(r.dept) + ' · ' + esc(r.position || '') + '</div>';
        }, raw: true },
        { k: 'role', label: '권한', fmt: function (r) {
          var map = { admin: 'brand', director: 'ok', manager: 'warn', staff: 'gray' };
          return '<span class="chip ' + (map[r.role] || 'gray') + '">' + esc(D.ROLES[r.role].label) + '</span>';
        }, raw: true },
        { k: 'phone', label: '연락처', fmt: function (r) { return '<span class="tiny">' + esc(r.phone || '-') + '</span>'; }, raw: true },
        { k: 'leave', label: '연차', fmt: function (r) { return r.leave + '/' + r.grant; }, cls: 'num' },
        { k: 'act', label: '', fmt: function (r) {
          return '<button class="btn sm ghost" data-pin="' + r.id + '">PIN</button>';
        }, raw: true }
      ],
      rows: rows, onRow: editStaff, key: 'staff', search: true, searchPlace: '이름·부서·직책 검색', empty: '직원이 없습니다', emptyIcon: '👥', emptyHint: '+ 직원 추가로 시작하세요.'
    });
    h += '<p class="tiny muted" style="margin:8px 0 0">줄을 누르면 이름·부서·권한을 고칠 수 있습니다.</p></div>';
    var log = s.logs.slice(0, 5);
    h += '<div class="card"><div class="card-h"><h3>최근 기록</h3></div><div class="list">' + (log.length ? log.map(function (l) {
      return '<div class="row"><div class="grow"><div class="t" style="font-size:13px">' + esc(l.act) + ' <span class="tiny muted">' + esc(l.name || '') + '</span></div>' +
        '<div class="s">' + esc(l.detail || '') + '</div></div><div class="aside tiny muted">' + new Date(l.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</div></div>';
    }).join('') : '<div class="empty" style="padding:14px"><div class="empty-t">기록이 없습니다</div></div>') + '</div></div>';
    return h;
  }

  function viewJoin() {
    var s = st(), u = me();
    var rows = s.joins.slice().sort(function (a, b) { return b.at - a.at; });
    var h = '<div class="card"><div class="card-h"><h3>가입 신청</h3><span class="spacer"></span>' +
      '<span class="chip brand">초대 코드 ' + esc(s.settings.inviteCode || '-') + '</span></div>';
    h += rows.length ? '<div class="list">' + rows.map(function (j) {
      return '<div class="row"><div class="grow"><div class="t">' + esc(j.name) + ' <span class="chip gray">' + esc(j.dept) + '</span></div>' +
        '<div class="s">' + esc(j.phone || '') + (j.memo ? ' · ' + esc(j.memo) : '') + ' · ' + new Date(j.at).toLocaleDateString('ko-KR') + '</div></div>' +
        '<div class="aside">' + (j.status === '대기'
          ? '<button class="btn sm ok" data-approve="' + j.id + '">승인</button> <button class="btn sm ghost" data-reject="' + j.id + '">거절</button>'
          : '<span class="chip ' + (j.status === '승인' ? 'ok' : 'gray') + '">' + esc(j.status) + '</span>') + '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><div class="empty-ic">✉️</div><div class="empty-t">가입 신청이 없습니다</div>' +
      '<div class="empty-h">직원에게 초대 코드를 알려 주면 로그인 화면에서 가입 신청을 보냅니다.</div></div>';
    h += '</div>';
    return h;
  }

  function viewOrg() {
    var s = st();
    var h = '<div class="card"><div class="card-h"><h3>병원 정보</h3><span class="spacer"></span><button class="btn sm primary" id="orgEdit">수정</button></div>' +
      '<div class="row" style="border:0;padding-top:0"><div class="logo" style="width:44px;height:44px;border-radius:13px;background:var(--brand-soft);display:flex;align-items:center;justify-content:center;font-size:22px">' + esc(s.org.logo || '🏥') + '</div>' +
      '<div class="grow" style="margin-left:10px"><div class="t">' + esc(s.org.name) + '</div><div class="s">' + esc(s.org.tel || '') + ' ' + esc(s.org.addr || '') + '</div></div></div>' +
      '<div class="btnrow" style="margin-top:8px">' + s.org.depts.map(function (d) { return '<span class="chip brand">' + esc(d) + '</span>'; }).join('') + '</div></div>';
    h += '<div class="card"><div class="card-h"><h3>일하는 방식</h3></div>' +
      '<p class="small">기본 연차 <b>' + s.settings.leaveBase + '일</b> (근속 1년마다 +1일, 최대 +5일)</p>' +
      '<p class="small">주 최대 근무 <b>' + s.settings.weeklyLimit + '시간</b> — 넘으면 경고합니다</p>' +
      '<p class="small">원장 결재 기준 <b>' + U.won(s.settings.expenseThreshold) + '</b> 이상</p>' +
      '<p class="small">인건비 추정 시급 <b>' + U.won(s.settings.hourlyWage) + '</b></p></div>';
    return h;
  }

  function viewSync() {
    var inf = HH.Sync.info();
    var on = HH.Sync.isOn();
    var h = '<div class="card"><div class="card-h"><h3>구글 시트 동기화</h3><span class="spacer"></span>' +
      '<span class="chip ' + (on ? 'ok' : 'gray') + '">' + (on ? '켜짐' : '꺼짐') + '</span></div>';
    h += '<div class="list">' +
      '<div class="row"><div class="grow"><div class="s">주소</div><div class="t" style="font-size:12.5px;word-break:break-all">' + esc(inf.url || '연결 안 됨') + '</div></div></div>' +
      '<div class="row"><div class="grow"><div class="s">마지막 동기화</div><div class="t">' + (inf.at ? new Date(inf.at).toLocaleString('ko-KR') : '-') + '</div></div>' +
      '<div class="aside"><span class="chip gray">rev ' + (inf.rev || 0) + '</span></div></div>' +
      '<div class="row"><div class="grow"><div class="s">자동 동기화</div><div class="t">' + (inf.auto === false ? '꺼짐' : '켜짐 (20초 조용히)') + '</div></div>' +
      '<div class="aside"><button class="btn sm ghost" id="syncAuto">' + (inf.auto === false ? '켜기' : '끄기') + '</button></div></div>' +
      '</div>';
    h += '<div class="btnrow" style="margin-top:10px">' +
      '<button class="btn primary" id="syncConnect">' + (on ? '주소·암호 바꾸기' : '동기화 연결') + '</button>' +
      '<button class="btn soft" id="syncNow"' + (on ? '' : ' disabled') + '>지금 동기화</button>' +
      '<button class="btn ghost" id="syncHelp">준비 방법(4단계)</button>' +
      (on ? '<button class="btn ghost" id="syncOff">연결 해제</button>' : '') + '</div>';
    if (on) h += '<div class="btnrow" style="margin-top:8px">' +
      '<button class="btn ghost" id="syncReset">시트 다시 맞추기(모든 기기 초기화)</button></div>';
    h += '<p class="tiny muted" style="margin:10px 0 0">시트에는 <b>암호문</b>만 올라갑니다. 동기화 암호를 잊으면 시트 자료를 다시 열 수 없으니 병원에서 안전하게 보관하세요.</p>';
    h += '</div>';
    h += '<div class="card"><div class="card-h"><h3>여러 사람이 함께 쓰는 방법</h3></div>' +
      '<ol class="small" style="padding-left:18px;line-height:1.9">' +
      '<li>관리자가 동기화를 연결합니다(위 버튼).</li>' +
      '<li>직원에게 같은 <b>/exec 주소</b>와 <b>동기화 암호</b>를 알려 줍니다.</li>' +
      '<li>직원은 자기 폰에서 앱을 열고 관리자 → 동기화에 넣습니다.</li>' +
      '<li>이후 20초마다 조용히 합쳐집니다. 서로 다른 자료를 고쳐도 합쳐집니다.</li></ol>' +
      '<p class="tiny muted">같은 자료를 동시에 고치면 나중 것이 남습니다(삭제는 삭제로 남습니다).</p></div>';
    return h;
  }

  function viewLog() {
    var s = st();
    var rows = s.logs.slice(0, 200);
    var h = '<div class="card"><div class="card-h"><h3>보안 기록</h3><span class="spacer"></span><button class="btn sm ghost" id="logCsv">CSV</button></div>' +
      HH.table({
        cols: [
          { k: 'at', label: '시간', fmt: function (r) { return '<span class="tiny">' + new Date(r.at).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</span>'; }, raw: true },
          { k: 'name', label: '사람' },
          { k: 'act', label: '한 일' },
          { k: 'detail', label: '내용', fmt: function (r) { return '<span class="tiny muted">' + esc(r.detail || '') + '</span>'; }, raw: true }
        ],
        rows: rows, key: 'logs', search: true, searchPlace: '사람·한 일·내용 검색', empty: '기록이 없습니다', emptyIcon: '🛡️'
      }) + '<p class="tiny muted" style="margin:8px 0 0">로그인·로그인 실패·기안·승인·직원 변경·PIN 재발급이 남습니다.</p></div>';
    return h;
  }

  function viewData() {
    var s = st();
    var h = '<div class="card"><div class="card-h"><h3>자료</h3></div>' +
      '<div class="list">' +
      '<div class="row"><div class="grow"><div class="t">백업 파일 내보내기</div><div class="s">JSON 파일 — 직원·근태·결재 전체</div></div>' +
      '<div class="aside"><button class="btn sm soft" id="exportJson">내보내기</button></div></div>' +
      '<div class="row"><div class="grow"><div class="t">백업 파일 가져오기</div><div class="s">이 기기 자료를 파일로 바꿉니다</div></div>' +
      '<div class="aside"><button class="btn sm ghost" id="importJson">가져오기</button></div></div>' +
      (s.settings.demo ? '<div class="row"><div class="grow"><div class="t">시연용 자료 지우기</div><div class="s">가상 직원·예시 자료를 지우고 빈 병원으로 시작합니다</div></div>' +
        '<div class="aside"><button class="btn sm bad" id="clearDemo">지우기</button></div></div>' : '') +
      '<div class="row"><div class="grow"><div class="t">내 PIN 바꾸기</div><div class="s">관리자 PIN</div></div>' +
      '<div class="aside"><button class="btn sm ghost" id="myPin2">바꾸기</button></div></div>' +
      '</div></div>';
    var counts = [
      ['직원', s.users.length], ['근무표', s.shifts.length], ['출퇴근', s.attendance.length],
      ['결재', s.approvals.length], ['공지', s.notices.length], ['회의', s.meetings.length],
      ['설문', s.surveys.length], ['제안·민원', s.voc.length], ['자산', s.assets.length],
      ['경비', s.expenses.length], ['재고', s.inventory.length]
    ];
    h += '<div class="card"><div class="card-h"><h3>자료 현황</h3></div><div class="btnrow">' +
      counts.map(function (c) { return '<span class="chip gray">' + c[0] + ' ' + c[1] + '</span>'; }).join('') + '</div></div>';
    return h;
  }

  V.after = function (el) {
    $$('[data-sub]', el).forEach(function (b) {
      b.onclick = function () { UI.sub.admin = b.getAttribute('data-sub'); UI._keepScroll = true; UI.rerender(); };
    });
    var a = $('#staffAdd', el); if (a) a.onclick = addStaff;
    var c = $('#staffCsv', el); if (c) c.onclick = function () {
      HH.csv('직원명부', [{ k: 'name', label: '이름' }, { k: 'dept', label: '부서' }, { k: 'position', label: '직책' }, { k: 'role', label: '권한', csv: function (r) { return D.ROLES[r.role].label; } }, { k: 'phone', label: '연락처' }, { k: 'hireDate', label: '입사일' }], st().users);
    };
    $$('[data-pin]', el).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var u = D.user(st(), b.getAttribute('data-pin'));
        if (u) resetPin(u);
      };
    });
    $$('[data-approve]', el).forEach(function (b) {
      b.onclick = function () {
        var j = st().joins.filter(function (x) { return x.id === b.getAttribute('data-approve'); })[0];
        if (j) approveJoin(j);
      };
    });
    $$('[data-reject]', el).forEach(function (b) {
      b.onclick = async function () {
        var j = st().joins.filter(function (x) { return x.id === b.getAttribute('data-reject'); })[0];
        if (!j) return;
        j.status = '거절'; j.updatedAt = Date.now();
        await HH.Store.saveNow();
        UI.rerender();
      };
    });
    var oe = $('#orgEdit', el); if (oe) oe.onclick = orgForm;
    var sc = $('#syncConnect', el); if (sc) sc.onclick = function () { syncForm(); };
    var sh = $('#syncHelp', el); if (sh) sh.onclick = syncHelp;
    var sn = $('#syncNow', el); if (sn) sn.onclick = async function () {
      sn.disabled = true;
      try {
        var r = await HH.Sync.syncNow();
        HH.toast('동기화했습니다 (rev ' + r.rev + ')', 'ok');
        UI.rerender();
      } catch (e) { HH.toast(e.message, 'bad'); sn.disabled = false; }
    };
    var sa = $('#syncAuto', el); if (sa) sa.onclick = function () {
      var i = HH.Sync.info(); i.auto = i.auto === false; HH.Sync.saveInfo(i); UI.rerender();
    };
    var so = $('#syncOff', el); if (so) so.onclick = async function () {
      if (!(await HH.confirm('동기화 연결을 끊습니다. 시트의 자료는 그대로 남습니다.', '끊기'))) return;
      HH.Sync.disconnect(); UI.rerender(); HH.toast('연결을 끊었습니다');
    };
    var sr = $('#syncReset', el); if (sr) sr.onclick = async function () {
      if (!(await HH.confirm('지금 이 기기의 자료로 시트를 새로 맞춥니다. 다른 기기의 옛 자료는 시트에서 사라집니다(각 기기 자료는 그대로 남습니다). 동기화 암호를 바꿧을 때 쓸 수 있습니다.', '다시 맞추기', 'bad'))) return;
      sr.disabled = true;
      try { var rv = await HH.Sync.resetRemote(); HH.toast('시트를 다시 맞쳤습니다 (rev ' + rv + ')', 'ok'); UI.rerender(); }
      catch (e) { HH.toast(e.message, 'bad'); sr.disabled = false; }
    };
    var lc = $('#logCsv', el); if (lc) lc.onclick = function () {
      HH.csv('보안기록', [{ k: 'at', label: '시간', csv: function (r) { return new Date(r.at).toLocaleString('ko-KR'); } }, { k: 'name', label: '사람' }, { k: 'act', label: '한일' }, { k: 'detail', label: '내용' }], st().logs);
    };
    var ej = $('#exportJson', el); if (ej) ej.onclick = exportJSON;
    var ij = $('#importJson', el); if (ij) ij.onclick = importJSON;
    var cd = $('#clearDemo', el); if (cd) cd.onclick = clearDemo;
    var mp = $('#myPin', el) || $('#myPin2', el); if (mp) mp.onclick = changePin;
    var ml = $('#myLock', el); if (ml) ml.onclick = function () { HH.Auth.logout('직접 잠금'); UI.showLogin('잠갔습니다.'); };
  };

  HH.Admin = { addStaff: addStaff, orgForm: orgForm, syncForm: syncForm, showPin: showPin, resetPin: resetPin };
})(window);
