/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 설정 · 동기화 · 백업/복원
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money } = P;

  P.views.settings = function () {
    const a = P.state.academy;
    const cfg = window.PlowSync ? window.PlowSync.cfg : {};
    const st = P.monthStats(P.thisMonth());

    let h = '';
    h += '<div class="page-head"><h2>설정·백업</h2><div class="sub">' + esc(a.name || '학원관리 플로우') + '</div></div>';

    /* 동기화 */
    h += '<div class="card"><div class="card-head"><h2>☁️ 구글 시트 동기화</h2>'
      + '<span class="b ' + (cfg.url && cfg.key ? 'ok' : 'mute') + '">' + (cfg.url && cfg.key ? '연결됨' : '연결 안 됨') + '</span></div>'
      + '<div class="tiny" style="line-height:1.7">' + (cfg.url && cfg.key
        ? '마지막 동기화 ' + esc(P.stamp(cfg.lastAt)) + ' · ' + (cfg.auto ? '자동 동기화 켜짐' : '자동 동기화 꺼짐')
        : '한 번만 연결하면 폰·태블릿·PC가 같은 자료를 씁니다. 자료는 암호화되어 시트에는 암호문만 남습니다.') + '</div>'
      + '<div class="grid3" style="margin-top:10px">'
      + '<button class="btn sm line" type="button" data-act="sync.setup">설정</button>'
      + '<button class="btn sm line" type="button" data-act="sync.push">⬆ 올리기</button>'
      + '<button class="btn sm line" type="button" data-act="sync.pull">⬇ 내려받기</button>'
      + '</div></div>';

    /* 학원 정보 */
    h += '<div class="card"><div class="card-head"><h2>학원 정보</h2><button class="more" type="button" data-act="settings.save">저장</button></div>'
      + '<div class="form-grid">'
      + '<label class="field full"><span>학원 이름</span><input id="ac_name" value="' + esc(a.name || '') + '" placeholder="플로우 학원"></label>'
      + '<label class="field"><span>원장(대표)</span><input id="ac_owner" value="' + esc(a.owner || '') + '"></label>'
      + '<label class="field"><span>전화</span><input id="ac_phone" type="tel" value="' + esc(a.phone || '') + '"></label>'
      + '<label class="field full"><span>입금 계좌 (청구서에 표시)</span><input id="ac_account" value="' + esc(a.account || '') + '" placeholder="농협 000-0000-0000-00 (예금주)"></label>'
      + '<label class="field full"><span>주소</span><input id="ac_address" value="' + esc(a.address || '') + '"></label>'
      + '</div></div>';

    /* 인쇄 */
    h += '<div class="card"><div class="card-head"><h2>인쇄</h2></div>'
      + '<label class="chkline"><input type="checkbox" id="st_sign"' + (P.state.settings.sign ? ' checked' : '') + '> 결재·확인란 넣기</label>'
      + '<div class="form-grid" style="margin-top:6px">'
      + '<label class="field"><span>직함 1</span><input id="st_sign1" value="' + esc(P.state.settings.sign1 || '담당') + '"></label>'
      + '<label class="field"><span>직함 2</span><input id="st_sign2" value="' + esc(P.state.settings.sign2 || '원장') + '"></label>'
      + '</div>'
      + '<button class="btn sm line" type="button" data-act="settings.savePrint" style="margin-top:9px">인쇄 설정 저장</button></div>';

    /* 자료 */
    h += '<div class="card"><div class="card-head"><h2>자료 관리</h2><span class="tiny">' + P.state.students.length + '명 · 청구 ' + P.state.bills.length + '건</span></div>'
      + '<div class="grid2">'
      + '<button class="btn line" type="button" data-act="settings.backup">⬇ JSON 백업</button>'
      + '<button class="btn line" type="button" data-act="settings.restore">⬆ 백업 복원</button>'
      + '<button class="btn line" type="button" data-act="settings.sample">🧪 샘플 채우기</button>'
      + '<button class="btn danger" type="button" data-act="settings.clear">전체 지우기</button>'
      + '</div>'
      + '<div class="tiny" style="margin-top:8px">백업 파일에는 모든 학생·출결·청구·상담이 들어 있습니다. 아이폰·태블릿으로 옮길 때 쓰세요.</div></div>';

    /* 사용법 */
    h += '<div class="card"><div class="card-head"><h2>이렇게 씁니다</h2></div>'
      + '<div class="tiny" style="line-height:2">'
      + '① <b>출결</b> — 학생이 오면 키패드에 번호 뒤 4자리 → 바로 등원<br>'
      + '② <b>학생</b> — 등록·엑셀 일괄 등록, 카드에서 상담·점수·청구 확인<br>'
      + '③ <b>수업</b> — 반을 만들고 수업일지를 쓰면 리포트가 자동으로 만들어집니다<br>'
      + '④ <b>청구</b> — 이번 달 일괄 청구 → 수납 → 청구서·영수증 인쇄<br>'
      + '⑤ <b>메시지</b> — 템플릿으로 등원·결석·수강료 안내를 문자로'
      + '</div></div>';

    h += '<div class="card" style="text-align:center"><div class="tiny" style="line-height:1.8">학원관리 플로우 v1.0.0<br>'
      + '이번 달 청구 ' + money(st.billed) + ' · 수납 ' + money(st.paid) + '<br>'
      + 'https://hanseong1007.github.io/academy-plow/</div></div>';

    return h;
  };

  P.acts['settings.size'] = () => { };

  P.acts['settings.save'] = () => {
    const a = P.state.academy;
    a.name = P.$('#ac_name').value.trim();
    a.owner = P.$('#ac_owner').value.trim();
    a.phone = P.$('#ac_phone').value.trim();
    a.account = P.$('#ac_account').value.trim();
    a.address = P.$('#ac_address').value.trim();
    P.save(); P.render(); P.toast('학원 정보를 저장했습니다', 'ok');
  };

  P.acts['settings.savePrint'] = () => {
    P.state.settings.sign = !!P.$('#st_sign').checked;
    P.state.settings.sign1 = P.$('#st_sign1').value.trim() || '담당';
    P.state.settings.sign2 = P.$('#st_sign2').value.trim() || '원장';
    P.save(); P.toast('인쇄 설정을 저장했습니다', 'ok');
  };

  P.acts['settings.sample'] = () => { if (window.PlowSeed) window.PlowSeed.fill(); };

  P.acts['settings.backup'] = () => {
    const data = JSON.stringify(P.state, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '학원관리플로우_백업_' + P.today() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    P.state.settings.lastBackup = Date.now();
    P.save();
    P.toast('백업 파일을 내려받았습니다', 'ok');
  };

  P.acts['settings.restore'] = () => {
    const host = P.$('#fileInputHost');
    host.innerHTML = '<input type="file" id="bkFile" accept=".json,application/json" hidden>';
    const inp = P.$('#bkFile');
    inp.addEventListener('change', ev => {
      const f = ev.target.files && ev.target.files[0];
      host.innerHTML = '';
      if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const obj = JSON.parse(String(fr.result));
          const cnt = (obj.students || []).length;
          P.confirmBox('백업 파일에서 <b>학생 ' + cnt + '명</b>을 읽었습니다.<br>지금 기기의 자료를 이 백업으로 바꿀까요?', '복원', () => {
            P.replaceState(obj);
            P.go('/home');
            P.toast('백업을 복원했습니다', 'ok');
          }, true);
        } catch (e) {
          P.toast('백업 파일을 읽지 못했습니다', 'err');
        }
      };
      fr.readAsText(f);
    });
    inp.click();
  };

  P.acts['settings.clear'] = () => {
    P.confirmBox('학생·출결·청구 등 <b>모든 자료를 지웁니다.</b><br>지우기 전에 JSON 백업을 받아 두세요. 계속할까요?', '모두 지우기', () => {
      P.clearAll();
      P.go('/home');
      P.toast('모든 자료를 지웠습니다');
    }, true);
  };

  P.acts['settings.guide'] = () => {
    P.openModal({
      title: '처음 쓰는 분께',
      body: '<div class="tiny" style="line-height:2">'
        + '1. <b>수업</b> 탭에서 반을 만들고 요일·시간·수강료를 넣습니다.<br>'
        + '2. <b>학생</b> 탭에서 학생을 등록하고 반에 넣습니다.<br>'
        + '3. 아침에 <b>출결</b> 키패드에 학생 번호 뒤 4자리를 누르면 등원 기록과 학부모 알림 문구가 나옵니다.<br>'
        + '4. 월초에 <b>청구</b> 탭에서 일괄 청구를 누르면 반 수강료로 청구서가 만들어집니다.<br>'
        + '5. 수납하면 청구서·영수증을 A4로 인쇄하거나 PDF로 저장할 수 있습니다.'
        + '</div>',
      actions: [{ label: '알겠습니다', cls: 'primary' }]
    });
  };
})();
