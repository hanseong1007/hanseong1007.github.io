/* ══════════════════════════════════════════════════════════════════
   케어허브 — ⚙️ 설정
   기관 정보 · 계정 · Gemini(선택) · 데모 데이터 · 구글 시트 동기화 · 백업/복원
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const esc = C.esc, $ = C.$;

  function syncCfg() {
    return (window.CareSync && window.CareSync.cfg) ? window.CareSync.cfg : { url: '', key: '', auto: false, lastAt: 0 };
  }
  function demoCounts() {
    const s = C.state; const out = {};
    ['residents', 'staff', 'schedules', 'logs', 'records', 'vitals', 'plans', 'risks', 'meetings'].forEach(k => {
      const n = (s[k] || []).filter(x => x.demo).length; if (n) out[k] = n;
    });
    return out;
  }
  const KIND_LABEL = { residents: '수급자', staff: '직원', schedules: '일정', logs: '일지', records: '급여기록지', vitals: '바이탈', plans: '계획서', risks: '위험도 평가', meetings: '회의록' };

  C.views.settings = function () {
    const s = C.state, me = C.currentUser(), org = s.org;
    const isMgr = C.can('settings');
    const cfg = syncCfg();
    const dc = demoCounts();
    const demoN = Object.keys(dc).reduce((a, k) => a + dc[k], 0);
    const ro = isMgr ? '' : ' disabled';
    let html = '<div class="page-head"><h2>⚙️ 설정</h2><span class="sub">' + esc(me.name) + ' · ' + esc((C.ROLES[me.role] || {}).label || '') + '</span></div>';

    /* 계정 */
    html += '<div class="card"><div class="card-head"><h2>👤 내 계정</h2><span class="more">' + esc((C.ROLES[me.role] || {}).label || '') + '</span></div>'
      + '<div class="rowcard" style="background:#fff"><div class="avatar">' + esc(C.initial(me.name)) + '</div><div class="main-info"><div class="nm">' + esc(me.name) + (me.title ? ' <span class="tiny">' + esc(me.title) + '</span>' : '') + '</div><div class="sub">' + esc(s.org.name || '') + '</div></div></div>'
      + '<div class="btn-row" style="margin-top:9px"><button class="btn sm line" type="button" data-act="auth.lock">🔒 화면 잠금</button><button class="btn sm ghost" type="button" data-act="auth.logout">로그아웃</button></div>'
      + '<p class="hint" style="margin-top:6px">다른 직원으로 바꾸려면 화면 잠금 후 직원을 고르고 PIN을 입력하세요. 직원 추가·PIN 변경은 [관리 → 직원]에서 관리자가 합니다.</p></div>';

    /* 기관 정보 */
    html += '<div class="card"><div class="card-head"><h2>🏥 기관 정보</h2>' + (isMgr ? '' : '<span class="more">관리자만 변경</span>') + '</div>'
      + '<div class="form-grid"><label class="field"><span>기관 이름</span><input id="orgName" type="text" value="' + esc(org.name || '') + '"' + ro + '></label>'
      + '<label class="field"><span>장기요양기관 기호</span><input id="orgCode" type="text" placeholder="예) 12345678" value="' + esc(org.code || '') + '"' + ro + '></label></div>'
      + '<div class="form-grid"><label class="field"><span>대표자</span><input id="orgOwner" type="text" value="' + esc(org.owner || '') + '"' + ro + '></label>'
      + '<label class="field"><span>전화</span><input id="orgPhone" type="tel" inputmode="tel" value="' + esc(org.phone || '') + '"' + ro + '></label></div>'
      + '<label class="field"><span>주소</span><input id="orgAddress" type="text" value="' + esc(org.address || '') + '"' + ro + '></label>'
      + '<label class="field"><span>서명 표기 (인쇄 서명란)</span><div class="form-grid"><input id="orgSign1" type="text" placeholder="담당자" value="' + esc(s.settings.sign1 || '담당자') + '"' + ro + '><input id="orgSign2" type="text" placeholder="시설장" value="' + esc(s.settings.sign2 || '시설장') + '"' + ro + '></div></label>'
      + (isMgr ? '<button class="btn primary sm" type="button" data-act="org.save">💾 기관 정보 저장</button>' : '')
      + '</div>';

    /* 동기화 */
    html += '<div class="card"><div class="card-head"><h2>☁️ 구글 시트 동기화 <span class="tiny">암호화</span></h2><span class="more" id="syncState">' + (cfg.url && cfg.key ? '연결됨' : '설정 필요') + '</span></div>'
      + '<div class="alert info"><span>🔐</span><div>자료는 이 기기에서 <b>AES-GCM</b> 으로 잠가 시트에는 <b>enc1:…</b> 암호문만 올라갑니다. 자동 동기화(60초마다)는 조용히 돌아갑니다.<br>' + (cfg.lastAt ? '마지막 동기화: <b>' + esc(C.relDay(cfg.lastAt)) + '</b>' : '아직 동기화한 적이 없습니다') + '</div></div>'
      + '<label class="field"><span>웹앱 주소 (/exec)</span><input id="syncUrl" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url || '') + '"' + ro + '></label>'
      + '<label class="field"><span>동기화 암호</span><input id="syncKey" type="text" autocomplete="off" value="' + esc(cfg.key || '') + '"' + ro + '></label>'
      + '<label class="chkline"><input type="checkbox" id="syncAuto"' + (cfg.auto ? ' checked' : '') + ro + '> 자동 동기화 (앱을 열 때 · 60초마다 · 조용히)</label>'
      + '<label class="chkline"><input type="checkbox" id="syncShowToast"' + (cfg.showToast ? ' checked' : '') + ro + '> 자동 동기화 결과를 토스트로 보여 주기 (기본 꺼짐 — 조용히)</label>'
      + '<div class="btn-row" style="margin-top:8px">'
      + '<button class="btn primary sm" type="button" data-act="sync.save">설정 저장</button>'
      + '<button class="btn line sm" type="button" data-act="sync.test">연결 시험</button>'
      + '<button class="btn line sm" type="button" data-act="sync.push">⬆️ 지금 올리기</button>'
      + '<button class="btn line sm" type="button" data-act="sync.pull">⬇️ 지금 내려받기</button>'
      + '<button class="btn ghost sm" type="button" data-act="sync.code">📄 Code.gs</button>'
      + '</div>'
      + '<p class="hint" style="margin-top:8px">시트 이름은 <b>케어허브 요양관리 동기화</b> 입니다. 같은 주소·암호를 다른 기기에 넣으면 자료가 자동으로 합쳐집니다. 항목별로 최신 것(수정 시각)이 남고, 지운 항목은 되살아나지 않습니다.</p>'
      + '</div>';

    /* AI 키 */
    html += '<div class="card"><div class="card-head"><h2>✨ AI 문장 다듬기 (선택)</h2><span class="more">' + (C.state.settings.geminiKey ? '키 있음' : '무료 모드') + '</span></div>'
      + '<p class="small muted" style="line-height:1.65; margin-bottom:8px">일지·기록지·계획서·위험도 초안은 <b>무료 규칙 기반</b>으로 키 없이도 전부 만들어집니다. Gemini API 키를 넣으면 일지 문장을 AI가 더 자연스럽게 다듬어 줍니다(선택).</p>'
      + '<label class="field"><span>Gemini API 키</span><input id="geminiKey" type="password" autocomplete="off" placeholder="AIza…" value="' + esc(s.settings.geminiKey || '') + '"' + ro + '></label>'
      + (isMgr ? '<button class="btn line sm" type="button" data-act="gemini.save">키 저장</button>' : '')
      + '</div>';

    /* 데모 데이터 */
    html += '<div class="card"><div class="card-head"><h2>🌱 샘플(데모) 데이터</h2><span class="more">' + (demoN ? demoN + '건' : '없음') + '</span></div>'
      + '<p class="small muted" style="line-height:1.65; margin-bottom:8px">처음 화면을 둘러볼 수 있도록 예시 수급자·직원·일정·일지·바이탈·회의록을 채웁니다. 샘플에는 <b>샘플</b> 표시가 붙어 있어, 지울 때 직접 입력한 자료는 그대로 남습니다.</p>'
      + (demoN ? '<div class="vmeta">' + Object.keys(dc).map(k => '<span class="m">' + esc(KIND_LABEL[k] || k) + ' ' + dc[k] + '</span>').join('') + '</div>' : '')
      + '<div class="btn-row" style="margin-top:9px">'
      + '<button class="btn accent sm" type="button" data-act="demo.fill">🌱 샘플 데이터 ' + (demoN ? '다시 채우기' : '채우기') + '</button>'
      + (demoN ? '<button class="btn line sm" type="button" data-act="demo.clear">🧹 데모 데이터만 지우기</button>' : '')
      + '</div></div>';

    /* 백업 · 초기화 */
    html += '<div class="card"><div class="card-head"><h2>💾 백업 · 초기화</h2></div>'
      + '<div class="btn-row">'
      + '<button class="btn line sm" type="button" data-act="backup.export">⬇️ JSON 백업 내려받기</button>'
      + '<label class="btn line sm" style="cursor:pointer">⬆️ JSON 복원<input type="file" id="backupFile" accept=".json,application/json" data-change="backup.import" hidden></label>'
      + (isMgr ? '<button class="btn ghost sm" type="button" data-act="app.reset">모든 자료 지우기</button>' : '')
      + '</div>'
      + '<p class="hint" style="margin-top:7px">저장 위치: 이 기기 브라우저(localStorage) · 마지막 저장 ' + esc(C.relDay(s.lastSaved || s.savedAt)) + ' · 화면 ' + (s.savedAt ? '변경됨' : '—') + '</p></div>';

    html += '<div class="card flat"><div class="tiny" style="line-height:1.8">케어허브 v1.0 · 방문요양 · 주야간보호 · 요양원 AI 관리<br>2026년 장기요양 수가·월 한도액은 보건복지부 고시 기준이며, 실제 청구·정산 전 공단(1577-1000) 확인을 권장합니다.</div></div>';
    return html;
  };

  C.acts['auth.lock'] = function () { C.logout('화면을 잠갔습니다'); };
  C.acts['auth.logout'] = function () { C.logout('로그아웃했습니다'); };

  C.acts['org.save'] = function () {
    if (!C.need('settings')) return;
    const g = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const o = C.state.org;
    o.name = g('orgName') || '우리 요양기관'; o.code = g('orgCode'); o.owner = g('orgOwner'); o.phone = g('orgPhone'); o.address = g('orgAddress');
    C.state.settings.sign1 = g('orgSign1') || '담당자'; C.state.settings.sign2 = g('orgSign2') || '시설장';
    C.state.org.upd = Date.now();
    C.save(); C.render(); C.toast('기관 정보를 저장했습니다', 'ok');
  };
  C.acts['gemini.save'] = function () {
    if (!C.need('settings')) return;
    C.state.settings.geminiKey = (($('#geminiKey') || {}).value || '').trim();
    C.save(); C.render(); C.toast(C.state.settings.geminiKey ? 'Gemini 키를 저장했습니다' : 'Gemini 키를 지웠습니다', 'ok');
  };

  /* 동기화 설정 — sync.js 의 CareSync 에 맡김 */
  C.acts['sync.save'] = function () {
    if (!C.need('settings')) return;
    if (!window.CareSync) { C.toast('동기화 모듈을 불러오지 못했어요', 'err'); return; }
    const url = (($('#syncUrl') || {}).value || '').trim();
    const key = (($('#syncKey') || {}).value || '').trim();
    const auto = !!($('#syncAuto') || {}).checked;
    const showToast = !!($('#syncShowToast') || {}).checked;
    if (!url || !key) { C.toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) { C.toast('/exec 로 끝나는 https 주소를 넣어 주세요', 'err'); return; }
    window.CareSync.saveSetup(url, key, auto, showToast);
    C.render(); C.toast('동기화 설정을 저장했습니다', 'ok');
  };
  C.acts['sync.test'] = function () {
    if (!window.CareSync) return;
    const url = (($('#syncUrl') || {}).value || '').trim();
    const key = (($('#syncKey') || {}).value || '').trim();
    if (!url || !key) { C.toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    C.toast('연결을 확인하는 중…');
    window.CareSync.test(url, key).then(res => {
      C.toast(res.data ? '연결됨 · 시트에 자료가 있습니다 (판 ' + (res.rev || 0) + ')' : '연결됨 · 시트가 비어 있습니다', 'ok');
    }).catch(e => C.toast('연결하지 못했습니다: ' + (e.message || e), 'err'));
  };
  C.acts['sync.push'] = function () { if (window.CareSync) window.CareSync.push(); };
  C.acts['sync.pull'] = function () { if (window.CareSync) window.CareSync.pull(); };
  C.acts['sync.code'] = function () { if (window.CareSync) window.CareSync.openCode(); };

  /* 백업 */
  C.acts['backup.export'] = function () {
    const data = JSON.stringify(C.state, null, 1);
    const name = '케어허브-백업-' + C.today().replace(/-/g, '') + '.json';
    try {
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
      C.state.settings.lastBackup = Date.now(); C.save();
      C.toast('⬇️ JSON 백업 파일을 만들었습니다', 'ok');
    } catch (e) { C.toast('백업 파일을 만들지 못했습니다', 'err'); }
  };
  C.acts['backup.import'] = function (el) {
    const f = el.files && el.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const obj = JSON.parse(String(rd.result || '{}'));
        if (!obj || typeof obj !== 'object') throw new Error('형식 오류');
        C.confirmBox('백업 파일의 자료로 <b>이 기기 자료를 바꿉니다</b>. 계속할까요? (동기화를 켜 두었다면 합쳐집니다)', '복원', () => {
          const keepSessionStaff = (C.currentUser() || {}).id;
          C.replaceState(obj);
          const st = C.state.staff.find(s => s.id === keepSessionStaff) || C.state.staff[0];
          if (st) C.loginAs(st);
          C.toast('백업을 복원했습니다', 'ok');
        });
      } catch (e) { C.toast('백업 파일을 읽지 못했습니다: ' + (e.message || e), 'err'); }
    };
    rd.readAsText(f);
    el.value = '';
  };
  C.acts['app.reset'] = function () {
    if (!C.need('settings')) return;
    C.confirmBox('이 기기의 <b>모든 자료</b>를 지웁니다. 되돌릴 수 없습니다. (구글 시트에 올라간 자료는 남습니다)<br>정말 지우려면 아래 <b>모든 자료 지우기</b>를 누르세요.', '모든 자료 지우기', () => {
      C.state = C.normalize({});
      C.save();
      const st = C.state.staff[0];
      if (st) C.loginAs(st); else C.logout();
      C.toast('모든 자료를 지웠습니다');
    }, true);
  };
})();
