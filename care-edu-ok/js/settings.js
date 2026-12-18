/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 설정 (기관 정보 · 수료 기준 · 계정 · 동기화 · 백업)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc, num, digits } = E;

  function syncCfg() { return (window.EduSync && window.EduSync.cfg) || { url: '', key: '', auto: false, rev: 0, lastAt: 0 }; }

  E.views['/settings'] = function () {
    const s = E.state, o = s.org, r = s.settings.rules, w = s.settings.weights;
    const sc = syncCfg();
    let h = '<div class="page-head"><h2>설정</h2><div class="sub">' + esc(o.name || '교육원 출결OK') + '</div></div>';

    /* 기관 정보 */
    h += '<div class="card"><div class="card-head"><h2>🏫 기관 정보</h2></div>'
      + '<label class="field"><span>교육원 이름</span><input id="orgName" type="text" value="' + esc(o.name || '') + '" placeholder="예) 순천요양보호사교육원"></label>'
      + '<div class="row2"><label class="field"><span>원장 성명</span><input id="orgChief" type="text" value="' + esc(o.chief || '') + '"></label>'
      + '<label class="field"><span>전화번호</span><input id="orgPhone" type="tel" value="' + esc(o.phone || '') + '"></label></div>'
      + '<div class="row2"><label class="field"><span>지정번호 (선택)</span><input id="orgLic" type="text" value="' + esc(o.licenseNo || '') + '" placeholder="예) 제2026-01호"></label>'
      + '<label class="field"><span>주소 (선택)</span><input id="orgAddr" type="text" value="' + esc(o.address || '') + '"></label></div>'
      + '<button class="btn primary sm" type="button" data-act="set.orgSave">기관 정보 저장</button></div>';

    /* 수료 기준 */
    h += '<div class="card"><div class="card-head"><h2>📏 수료 기준 · 이수 인정 시간</h2></div>'
      + '<p class="tiny" style="line-height:1.6; margin-bottom:8px">기본값은 「노인복지법 시행규칙」 별표 10의2(2024 개정) 표준교육과정과 요양보호사 보수교육 운영지침 기준입니다. 우리 교육원 운영에 맞게 고칠 수 있습니다.</p>'
      + '<div class="att-wrap"><table class="att" style="min-width:560px">'
      + '<thead><tr><th style="text-align:left; padding:0 6px">과정</th><th>이론(h)</th><th>실기(h)</th><th>' + '실습·대면(h)' + '</th><th>출석률(%)</th><th>영역최소(h)</th></tr></thead><tbody>';
    [['general', '일반 (양성 320h)'], ['nurse', '간호사 (40h)'], ['welfare', '사회복지사 (50h)'], ['health', '간호조무사·물리·작업'], ['retrain', '대면 보수교육 (8h)']].forEach(([k, label]) => {
      const x = r[k];
      h += '<tr>'
        + '<td style="text-align:left; padding:0 6px; font-weight:800; font-size:11.5px">' + esc(label) + '</td>'
        + '<td><input data-rule="' + k + '.theory" type="number" inputmode="numeric" value="' + esc(x.theory) + '" aria-label="' + esc(label) + ' 이론" style="width:100%;height:36px;border:0;text-align:center;font:inherit;font-weight:700;background:transparent"></td>'
        + '<td><input data-rule="' + k + '.practice" type="number" inputmode="numeric" value="' + esc(x.practice) + '" aria-label="' + esc(label) + ' 실기" style="width:100%;height:36px;border:0;text-align:center;font:inherit;font-weight:700;background:transparent"></td>'
        + '<td><input data-rule="' + k + '.field" type="number" inputmode="numeric" value="' + esc(x.field) + '" aria-label="' + esc(label) + ' 실습" style="width:100%;height:36px;border:0;text-align:center;font:inherit;font-weight:700;background:transparent"></td>'
        + '<td><input data-rule="' + k + '.minRatio" type="number" inputmode="numeric" value="' + esc(x.minRatio) + '" aria-label="' + esc(label) + ' 출석률" style="width:100%;height:36px;border:0;text-align:center;font:inherit;font-weight:700;background:transparent"></td>'
        + '<td>' + (k === 'retrain' ? '<input data-rule="retrain.areaMin" type="number" inputmode="numeric" value="' + esc(x.areaMin == null ? 2 : x.areaMin) + '" aria-label="보수교육 영역 최소" style="width:100%;height:36px;border:0;text-align:center;font:inherit;font-weight:700;background:transparent">' : '<span class="tiny">—</span>') + '</td>'
        + '</tr>';
    });
    h += '</tbody></table></div>'
      + '<div class="card-head" style="margin:12px 0 6px"><h3>교시당 이수 인정 시간 (시간)</h3></div>'
      + '<div class="row3">'
      + E.STATUSES.map(m => '<label class="field"><span>' + m + '</span><input data-wt="' + m + '" type="number" inputmode="decimal" step="0.1" min="0" max="1" value="' + esc(w[m] == null ? 0 : w[m]) + '"></label>').join('')
      + '</div>'
      + '<button class="btn primary sm" type="button" data-act="set.rulesSave">기준 저장</button>'
      + '<p class="tiny" style="margin-top:7px;line-height:1.6">양성교육은 이론·실기·실습 각각 기준시간의 <b>출석률%</b> 이상이어야 수료로 봅니다. 대면 보수교육은 대면 이수시간(8h)과 4개 필수영역 각 2시간 이상을 함께 확인합니다.</p>'
      + '</div>';

    /* 계정 */
    h += '<div class="card"><div class="card-head"><h2>👤 계정 관리</h2><button class="btn xs line" type="button" data-act="set.acctNew">＋ 계정 추가</button></div>';
    E.accounts().forEach(a => {
      const t = a.teacherId ? E.teacherOf(a.teacherId) : null;
      h += '<div class="cert-row"><span class="badge ' + (a.role === 'manager' ? 'sky' : 'purple') + '">' + esc(E.ROLES[a.role] ? E.ROLES[a.role].label : a.role) + '</span>'
        + '<div><div class="nm">' + esc(a.name) + '</div><div class="mt">' + (t ? '강사 연결: ' + esc(t.name) : (a.role === 'manager' ? '모든 권한' : '출결·실습·근태·서식')) + '</div></div>'
        + '<div class="btns"><button class="btn xs line" type="button" data-act="set.acctPin" data-id="' + esc(a.id) + '">PIN 변경</button>'
        + (a.id === (E.currentUser() || {}).id ? '' : '<button class="btn xs ghost" type="button" data-act="set.acctDel" data-id="' + esc(a.id) + '">삭제</button>') + '</div></div>';
    });
    h += '</div>';

    /* 동기화 */
    h += '<div class="card"><div class="card-head"><h2>☁️ 구글 시트 동기화</h2><span class="badge ' + (sc.url && sc.key ? (sc.lastAt ? 'ok' : 'sky') : 'gray') + '">' + (sc.url && sc.key ? (sc.lastAt ? '연결됨 · ' + E.dateLabel(E.today()) : '설정됨') : '설정 안 됨') + '</span></div>'
      + '<p class="tiny" style="line-height:1.6; margin-bottom:8px">모든 기기의 자료를 한 덩어리로 <b>AES-GCM 암호화</b>해 구글 시트에 올립니다. 시트에는 <code>enc1:…</code> 암호문만 남고, 자동 동기화는 60초마다 또는 저장할 때 조용히(알림 없이) 돕니다 — 상단 상태 점으로만 표시됩니다.</p>'
      + '<label class="field"><span>Apps Script 웹앱 주소 (/exec)</span><input id="syUrl" type="url" value="' + esc(sc.url || '') + '" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>'
      + '<label class="field"><span>동기화 암호</span><input id="syKey" type="password" value="' + esc(sc.key || '') + '" placeholder="동기화 암호" autocomplete="new-password"></label>'
      + '<label class="check" style="margin-bottom:9px"><input id="syAuto" type="checkbox"' + (sc.auto ? ' checked' : '') + '> 자동 동기화 (60초마다 · 저장할 때)</label>'
      + '<div class="btn-row">'
      + '<button class="btn primary sm" type="button" data-act="sync.save">설정 저장</button>'
      + '<button class="btn line sm" type="button" data-act="sync.test">연결 시험</button>'
      + '<button class="btn line sm" type="button" data-act="sync.push">☁️ 지금 올리기</button>'
      + '<button class="btn line sm" type="button" data-act="sync.pull">⬇️ 지금 내려받기</button>'
      + '<button class="btn ghost sm" type="button" data-act="sync.code">Code.gs 보기</button>'
      + '</div>'
      + '<div class="tiny" id="syncMsg" style="margin-top:8px; line-height:1.7">' + (sc.lastAt ? '마지막 동기화: ' + esc(new Date(sc.lastAt).toLocaleString('ko-KR')) + ' · 판 ' + esc(sc.rev || 0) : '아직 동기화한 적이 없습니다.') + '</div>'
      + '</div>';

    /* 데이터 */
    h += '<div class="card"><div class="card-head"><h2>💾 데이터</h2></div>'
      + '<div class="btn-row">'
      + '<button class="btn line sm" type="button" data-act="set.backup">JSON 백업 내려받기</button>'
      + '<button class="btn line sm" type="button" data-act="set.restore">JSON 백업 복원</button>'
      + '<button class="btn line sm" type="button" data-act="set.demo">예시 자료 넣기</button>'
      + '<button class="btn danger sm" type="button" data-act="set.reset">전체 초기화</button>'
      + '</div>'
      + '<p class="tiny" style="margin-top:8px; line-height:1.6">이 기기에 저장된 자료(' + E.state.students.length + '명 교육생 · ' + E.state.att.length + '건 출결 · ' + E.state.classes.length + '개 반)는 브라우저에 보관되고, 구글 시트 동기화로 다른 기기와 합쳐집니다.</p>'
      + '</div>';

    h += '<div class="card flat"><div class="card-head"><h3>ℹ️ 교육원 출결OK</h3><span class="tiny">v1.0.0</span></div>'
      + '<div class="tiny" style="line-height:1.8">요양보호사 교육원 전자출결(양성교육·대면 보수교육) · 이수시간 자동 집계 · 강사 근태 · 법정/관리 서식 A4 인쇄와 엑셀 · 구글 시트 암호화 동기화.<br>'
      + '화면 잠금은 상단 🔒 버튼입니다. 교육생 현장 체크 화면은 📱 버튼 또는 로그인 화면에서 엽니다.</div></div>';
    return h;
  };

  /* ───────── 기관 정보 · 기준 ───────── */
  E.acts['set.orgSave'] = () => {
    if (!E.need('settings')) return;
    const o = E.state.org;
    o.name = ((E.$('#orgName') || {}).value || '').trim();
    o.chief = ((E.$('#orgChief') || {}).value || '').trim();
    o.phone = ((E.$('#orgPhone') || {}).value || '').trim();
    o.licenseNo = ((E.$('#orgLic') || {}).value || '').trim();
    o.address = ((E.$('#orgAddr') || {}).value || '').trim();
    E.save(); E.toast('기관 정보를 저장했습니다', 'ok'); E.render();
  };
  E.acts['set.rulesSave'] = () => {
    if (!E.need('settings')) return;
    const rules = E.state.settings.rules;
    E.$$('#main [data-rule]').forEach(inp => {
      const [k, f] = inp.getAttribute('data-rule').split('.');
      if (!rules[k]) return;
      rules[k][f] = Math.max(0, num(inp.value));
    });
    const w = E.state.settings.weights;
    E.$$('#main [data-wt]').forEach(inp => { w[inp.getAttribute('data-wt')] = Math.max(0, Math.min(1, num(inp.value))); });
    E.state.settings.updatedAt = Date.now();
    E.save(); E.toast('수료 기준과 이수 인정 시간을 저장했습니다', 'ok'); E.render();
  };

  /* ───────── 계정 ───────── */
  E.acts['set.acctNew'] = () => {
    if (!E.need('manageAccounts')) return;
    const teachers = E.state.teachers;
    const body = '<label class="field"><span>이름</span><input id="acName" type="text" placeholder="예) 김강사"></label>'
      + '<div class="row2"><label class="field"><span>역할</span><select id="acRole"><option value="teacher">강사</option><option value="manager">관리자</option></select></label>'
      + '<label class="field"><span>강사 연결 (선택)</span><select id="acTeacher"><option value="">(연결 안 함)</option>' + teachers.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('') + '</select></label></div>'
      + '<label class="field"><span>PIN 4자리</span><input id="acPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
      + '<p class="tiny">강사 계정은 출결 입력·실습일지·근태·서식 발급을 할 수 있고, 계정·기관 설정은 관리자만 바꿀 수 있습니다.</p>';
    E.openModal({
      title: '계정 추가', body: body,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '추가', cls: 'primary', run: () => {
          const name = ((E.$('#acName') || {}).value || '').trim();
          const role = (E.$('#acRole') || {}).value || 'teacher';
          const pin = digits((E.$('#acPin') || {}).value || '');
          if (!name) { E.toast('이름을 넣어 주세요', 'err'); return; }
          if (!/^\d{4}$/.test(pin)) { E.toast('PIN은 숫자 4자리로 정해 주세요', 'err'); return; }
          E.state.accounts.push({ id: E.uid('acc'), name: name, role: role, teacherId: (E.$('#acTeacher') || {}).value || '', pinHash: E.hashPin(pin), upd: Date.now() });
          E.save(); E.closeModal(); E.toast('계정을 추가했습니다', 'ok'); E.render();
        } }
      ]
    });
  };
  E.acts['set.acctPin'] = (el) => {
    if (!E.need('manageAccounts')) return;
    const id = el.getAttribute('data-id'); const a = E.accounts().find(x => x.id === id); if (!a) return;
    E.openModal({
      title: a.name + ' PIN 변경',
      body: '<label class="field"><span>새 PIN 4자리</span><input id="acNewPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>'
        + '<label class="field"><span>새 PIN 확인</span><input id="acNewPin2" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="new-password"></label>',
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '변경', cls: 'primary', run: () => {
          const p1 = digits((E.$('#acNewPin') || {}).value || ''), p2 = digits((E.$('#acNewPin2') || {}).value || '');
          if (!/^\d{4}$/.test(p1)) { E.toast('PIN은 숫자 4자리입니다', 'err'); return; }
          if (p1 !== p2) { E.toast('PIN 확인이 다릅니다', 'err'); return; }
          a.pinHash = E.hashPin(p1); a.upd = Date.now(); E.save(); E.closeModal(); E.toast('PIN을 바꿨습니다', 'ok'); E.render();
        } }
      ]
    });
  };
  E.acts['set.acctDel'] = (el) => {
    if (!E.need('manageAccounts')) return;
    const id = el.getAttribute('data-id'); const a = E.accounts().find(x => x.id === id); if (!a) return;
    if (a.role === 'manager' && E.accounts().filter(x => x.role === 'manager').length <= 1) { E.toast('관리자 계정이 마지막 하나라 삭제할 수 없습니다', 'err'); return; }
    E.confirmBox('<b>' + esc(a.name) + '</b> 계정을 삭제할까요?', '삭제', () => {
      E.state.accounts = E.state.accounts.filter(x => x.id !== id); E.tomb('account', id);
      E.save(); E.closeModal(); E.toast('계정을 삭제했습니다'); E.render();
    }, true);
  };

  /* ───────── 동기화 ───────── */
  function syncMsg(msg, kind) {
    const el = E.$('#syncMsg');
    if (el) { el.innerHTML = esc(msg); el.style.color = kind === 'err' ? 'var(--err)' : (kind === 'ok' ? 'var(--ok)' : ''); }
  }
  E.acts['sync.save'] = () => {
    if (!E.need('settings')) return;
    if (!window.EduSync) { E.toast('동기화 모듈을 불러오지 못했습니다', 'err'); return; }
    const url = ((E.$('#syUrl') || {}).value || '').trim();
    const key = ((E.$('#syKey') || {}).value || '').trim();
    const auto = !!((E.$('#syAuto') || {}).checked);
    if (url && !/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)/i.test(url)) { E.toast('웹앱 주소는 https://… /exec 주소를 넣어 주세요', 'err'); return; }
    window.EduSync.saveSetup(url, key, auto, false);
    E.toast('동기화 설정을 저장했습니다', 'ok');
    syncMsg(url && key ? '저장됨 — 연결 시험을 해 보세요' : '주소와 암호를 모두 넣어야 동기화합니다');
  };
  E.acts['sync.test'] = () => {
    if (!window.EduSync) return;
    window.EduSync.saveSetup(((E.$('#syUrl') || {}).value || '').trim(), ((E.$('#syKey') || {}).value || '').trim(), !!((E.$('#syAuto') || {}).checked), false);
    syncMsg('연결을 확인하는 중…');
    window.EduSync.test().then(res => {
      syncMsg(res && res.data ? '연결됨 · 시트에 자료가 있습니다 (판 ' + res.rev + ')' : '연결됨 · 시트가 비어 있습니다', 'ok');
      E.toast('동기화 서버에 연결되었습니다', 'ok');
    }).catch(e => { syncMsg('연결하지 못했습니다: ' + (e.message || e), 'err'); });
  };
  E.acts['sync.push'] = () => {
    if (!window.EduSync) return;
    window.EduSync.saveSetup(((E.$('#syUrl') || {}).value || '').trim(), ((E.$('#syKey') || {}).value || '').trim(), !!((E.$('#syAuto') || {}).checked), false);
    window.EduSync.push('merge', false);
  };
  E.acts['sync.pull'] = () => {
    if (!window.EduSync) return;
    window.EduSync.saveSetup(((E.$('#syUrl') || {}).value || '').trim(), ((E.$('#syKey') || {}).value || '').trim(), !!((E.$('#syAuto') || {}).checked), false);
    window.EduSync.pull('merge');
  };
  E.acts['sync.code'] = () => { if (window.EduSync) window.EduSync.openCode(); };

  /* ───────── 데이터 ───────── */
  E.acts['set.backup'] = () => {
    try {
      const blob = new Blob([JSON.stringify(E.state, null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = '교육원출결OK-백업-' + E.today().replace(/-/g, '') + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      E.toast('백업 파일을 내려받습니다', 'ok');
    } catch (e) { E.toast('백업을 만들지 못했습니다', 'err'); }
  };
  E.acts['set.restore'] = () => {
    if (!E.need('settings')) return;
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const obj = JSON.parse(String(fr.result || '{}'));
          if (!obj || typeof obj !== 'object' || !Array.isArray(obj.students)) throw new Error('백업 파일 형식이 아닙니다');
          E.confirmBox('백업 파일의 자료로 이 기기의 자료를 바꿀까요?<br><span class="tiny">' + esc(f.name) + ' · 교육생 ' + (obj.students || []).length + '명</span>', '복원', () => {
            E.replaceState(obj); E.closeModal(); E.toast('백업을 복원했습니다', 'ok');
          });
        } catch (e) { E.toast('백업 파일을 읽지 못했습니다', 'err'); }
      };
      fr.readAsText(f);
    });
    document.body.appendChild(inp); inp.click(); setTimeout(() => inp.remove(), 1500);
  };
  E.acts['set.demo'] = () => {
    if (!E.need('settings')) return;
    if (E.state.students.length) { E.confirmBox('이미 자료가 있습니다.<br>예시 자료를 <b>더 넣을까요?</b>', '예시 자료 넣기', () => { window.EduSeed.fill(false); }); return; }
    window.EduSeed.fill(false);
  };
  E.acts['set.reset'] = () => {
    if (!E.need('settings')) return;
    E.confirmBox('이 기기의 <b>모든 자료(반·교육생·출결·강사·계정)</b>를 지우고 처음 설정으로 돌아갈까요?<br><span class="tiny">구글 시트에 올린 자료는 그대로 남습니다.</span>', '전체 초기화', () => {
      try { localStorage.removeItem(E.LS); localStorage.removeItem('careedu.session.v1'); localStorage.removeItem('careedu.ui.v1'); localStorage.removeItem('careedu.sync.v1'); } catch (e) { }
      location.hash = '#/home'; location.reload();
    }, true);
  };
})();
