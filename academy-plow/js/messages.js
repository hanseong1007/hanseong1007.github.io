/* ═══════════════════════════════════════════════════════════════════
   학원관리 플로우 — 메시지·알림 템플릿 (문자·카톡 공유)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const P = window.Plow;
  const { esc, money, comma, num } = P;

  const VARS = ['{이름}', '{학부모}', '{학원}', '{월}', '{금액}', '{계좌}', '{기한}', '{날짜}', '{시간}', '{반}', '{기간}', '{출석}', '{과제}', '{요약}'];

  function tpl(key) { return P.state.templates.find(t => t.key === key) || P.state.templates[0]; }

  /* ───────────────────────── 화면 ───────────────────────── */
  P.views.messages = function () {
    const logs = P.state.messages.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    let h = '';
    h += '<div class="page-head"><h2>메시지·알림</h2><div class="sub">템플릿으로 바로 보내기</div></div>';

    h += '<div class="card"><div class="card-head"><h2>빠른 발송</h2></div>'
      + '<div class="grid2">'
      + '<button class="btn line" type="button" data-act="messages.compose" data-k="arrive">🚸 등원 알림</button>'
      + '<button class="btn line" type="button" data-act="messages.compose" data-k="absent">🙅 결석 안내</button>'
      + '<button class="btn line" type="button" data-act="messages.compose" data-k="fee">💳 수강료 안내</button>'
      + '<button class="btn line" type="button" data-act="messages.compose" data-k="report">📝 학습 리포트</button>'
      + '</div></div>';

    h += '<div class="card"><div class="card-head"><h2>템플릿 ' + P.state.templates.length + '개</h2><button class="more" type="button" data-act="messages.newTpl">＋ 템플릿</button></div>';
    P.state.templates.forEach(t => {
      h += '<div class="list-line" style="align-items:flex-start;padding:9px 0">'
        + '<div class="vl"><b>' + esc(t.title) + '</b><div class="tiny" style="white-space:pre-wrap;margin-top:2px">' + esc((t.body || '').slice(0, 70)) + (t.body && t.body.length > 70 ? '…' : '') + '</div></div>'
        + '<button class="iconmini" type="button" data-act="messages.editTpl" data-t="' + esc(t.id) + '" aria-label="템플릿 수정">✏️</button></div>';
    });
    h += '</div>';

    h += '<div class="card"><div class="card-head"><h2>보낸 메시지</h2><span class="tiny">' + logs.length + '건</span></div>';
    if (!logs.length) h += '<div class="empty" style="padding:14px 4px">아직 보낸 메시지가 없습니다.<br><span class="tiny">문자를 누르면 보낸 기록이 여기에 남습니다.</span></div>';
    else logs.slice(0, 8).forEach(m => {
      const s = P.student(m.studentId);
      h += '<div class="list-line" style="align-items:flex-start;padding:8px 0"><span class="lb">' + esc(P.relDay(m.at)) + '</span>'
        + '<span class="vl" style="font-weight:600;font-size:12.5px"><b>' + esc(s ? s.name : '') + '</b> <span class="tiny">' + esc(m.channel === 'sms' ? '문자' : '공유') + '</span><br>'
        + '<span style="font-weight:500;white-space:pre-wrap">' + esc((m.text || '').slice(0, 60)) + '</span></span></div>';
    });
    h += '</div>';
    return h;
  };

  /* 템플릿 편집 */
  P.acts['messages.newTpl'] = () => editTpl(null);
  P.acts['messages.editTpl'] = (el) => editTpl(el.getAttribute('data-t'));

  function editTpl(id) {
    const t = id ? P.state.templates.find(x => x.id === id) : { title: '', body: '' };
    P.openModal({
      title: id ? '템플릿 수정' : '새 템플릿',
      body: '<label class="field"><span>이름</span><input id="tp_title" value="' + esc(t.title || '') + '" placeholder="예: 보강 안내"></label>'
        + '<label class="field" style="margin-top:9px"><span>내용</span><textarea id="tp_body" style="min-height:150px">' + esc(t.body || '') + '</textarea></label>'
        + '<div class="tiny" style="margin-top:6px">쓸 수 있는 값:</div><div class="var-chips">'
        + VARS.map(v => '<button type="button" data-act="messages.insertVar" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div>'
        + (id ? '<button class="btn sm danger" type="button" data-act="messages.delTpl" data-t="' + esc(id) + '" style="margin-top:12px">템플릿 삭제</button>' : ''),
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '저장', cls: 'primary', run: () => {
            const title = P.$('#tp_title').value.trim() || '템플릿';
            const body = P.$('#tp_body').value;
            if (!body.trim()) { P.toast('내용을 적어 주세요', 'err'); return; }
            if (id) { Object.assign(t, { title, body, upd: Date.now() }); }
            else P.state.templates.push({ id: P.uid('tp'), key: 'custom', title, body, upd: Date.now() });
            P.save(); P.closeModal(); P.render(); P.toast('템플릿을 저장했습니다', 'ok');
          }
        }
      ]
    });
  }

  P.acts['messages.insertVar'] = (el) => {
    const ta = P.$('#tp_body');
    if (!ta) return;
    const v = el.getAttribute('data-v');
    const s = ta.selectionStart || ta.value.length;
    ta.value = ta.value.slice(0, s) + v + ta.value.slice(ta.selectionEnd || s);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = s + v.length;
  };

  P.acts['messages.delTpl'] = (el) => {
    const id = el.getAttribute('data-t');
    P.state.templates = P.state.templates.filter(t => t.id !== id);
    P.save(); P.closeModal(); P.render(); P.toast('템플릿을 지웠습니다');
  };

  /* ───────────────────────── 보내기 ───────────────────────── */
  let composeKey = 'arrive';
  let picked = {};

  P.acts['messages.compose'] = (el) => { composeKey = el.getAttribute('data-k') || 'arrive'; picked = {}; compose(); };
  P.acts['messages.forStudent'] = (el) => {
    const sid = el.getAttribute('data-s');
    composeKey = 'report';
    picked = {};
    picked[sid] = true;
    compose();
  };

  function varValues(s) {
    const m = P.thisMonth();
    const bill = P.billOf(s.id, m);
    const att = P.state.attendance.filter(a => a.studentId === s.id && String(a.date || '').slice(0, 7) === m);
    const o = att.filter(a => a.status === 'O').length;
    const l = att.filter(a => a.status === 'L').length;
    const x = att.filter(a => a.status === 'X').length;
    const today = P.attOf(s.id, P.today());
    return {
      '{이름}': s.name || '',
      '{학부모}': s.parent || '학부모님',
      '{학원}': P.state.academy.name || '',
      '{월}': P.monthLabel(m),
      '{금액}': money(bill ? bill.amount : P.studentFee(s)),
      '{계좌}': P.state.academy.account || '',
      '{기한}': P.monthLabel(m) + ' 10일',
      '{날짜}': P.dateLabel(P.today()),
      '{시간}': today && today.at ? P.hm(today.at) : P.hm(Date.now()),
      '{반}': P.studentClassNames(s).join(', '),
      '{기간}': P.monthLabel(m),
      '{출석}': '출석 ' + o + ' · 지각 ' + l + ' · 결석 ' + x,
      '{과제}': ((P.state.tests.filter(t => t.studentId === s.id && t.grade).slice(-1)[0] || {}).grade || '양호'),
      '{요약}': '이번 달은 출석 ' + o + '회로 꾸준히 참여했습니다. 가정에서도 격려 부탁드립니다.'
    };
  }

  function fill(body, s) {
    let out = body;
    const v = varValues(s);
    Object.keys(v).forEach(k => { out = out.split(k).join(v[k]); });
    return out;
  }

  function recipients() {
    return P.activeStudents().filter(s => picked[s.id]);
  }

  function compose() {
    const t = tpl(composeKey) || P.state.templates[0];
    const byClass = {};
    P.activeStudents().forEach(s => {
      const k = P.studentClassNames(s).join(' · ') || '반 없음';
      (byClass[k] = byClass[k] || []).push(s);
    });
    const body = '<div class="field"><span>템플릿</span><select id="cp_tpl">'
      + P.state.templates.map(x => '<option value="' + esc(x.id) + '"' + (x.id === t.id ? ' selected' : '') + '>' + esc(x.title) + '</option>').join('')
      + '</select></div>'
      + '<div class="row wrap" style="margin-top:8px">'
      + '<button class="btn xs line" type="button" data-act="messages.all">전체 선택</button>'
      + '<button class="btn xs line" type="button" data-act="messages.none">선택 해제</button>'
      + Object.keys(byClass).map(k => '<button class="btn xs line" type="button" data-act="messages.pickClass" data-k="' + esc(k) + '">' + esc(k) + ' 전체</button>').join('')
      + '</div>'
      + '<div class="card" style="box-shadow:none;border:1px solid var(--line);margin-top:8px;max-height:190px;overflow:auto;padding:6px 10px">'
      + Object.keys(byClass).sort((a, b) => a.localeCompare(b, 'ko')).map(k =>
        '<div class="tiny" style="font-weight:800;color:var(--sub);margin:6px 0 2px">' + esc(k) + '</div>'
        + byClass[k].map(s => '<label class="chkline" style="font-weight:600"><input type="checkbox" class="cp_pick" value="' + esc(s.id) + '"' + (picked[s.id] ? ' checked' : '') + '>'
          + esc(s.name) + ' <span class="tiny">' + esc(P.phoneDash(s.parentPhone || s.phone) || '번호 없음') + '</span></label>').join('')
      ).join('')
      + '</div>'
      + '<label class="field" style="margin-top:9px"><span>보낼 내용 (고칠 수 있습니다)</span><textarea id="cp_text" style="min-height:150px;font-size:13px">' + esc(t.body || '') + '</textarea></label>'
      + '<div class="tiny" style="margin-top:6px">값 넣기:</div><div class="var-chips">'
      + VARS.map(v => '<button type="button" data-act="messages.insertCp" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div>'
      + '<div class="field" style="margin-top:10px"><span>미리보기 (<span id="cpWho">—</span>)</span></div>'
      + '<div class="msg-preview" id="cpPreview">학생을 선택하면 여기에 보입니다.</div>'
      + '<div class="tiny" id="cpCount" style="margin-top:8px">선택 0명</div>';

    P.openModal({
      title: '메시지 보내기', body,
      actions: [
        { label: '닫기', cls: 'ghost' },
        { label: '📋 전체 복사', cls: 'line', run: () => copyAll() },
        { label: '💬 문자 보내기', cls: 'primary', run: () => openSendList() }
      ],
      onOpen: (host) => {
        const sync = () => {
          picked = {};
          P.$$('.cp_pick', host).forEach(c => { if (c.checked) picked[c.value] = true; });
          const rs = recipients();
          const first = rs[0];
          const bodyTpl = P.$('#cp_text').value;
          P.$('#cpPreview').textContent = first ? fill(bodyTpl, first) : '학생을 선택하면 여기에 보입니다.';
          P.$('#cpWho').textContent = first ? first.name : '—';
          P.$('#cpCount').textContent = '선택 ' + rs.length + '명';
        };
        host.addEventListener('change', ev => {
          if (ev.target.classList && ev.target.classList.contains('cp_pick')) sync();
          if (ev.target.id === 'cp_tpl') {
            const nt = P.state.templates.find(x => x.id === ev.target.value);
            if (nt) P.$('#cp_text').value = nt.body || '';
            sync();
          }
        });
        host.addEventListener('input', ev => { if (ev.target.id === 'cp_text') sync(); });
        P.acts['messages.all'] = () => { P.$$('.cp_pick', host).forEach(c => { c.checked = true; }); sync(); };
        P.acts['messages.none'] = () => { P.$$('.cp_pick', host).forEach(c => { c.checked = false; }); sync(); };
        P.acts['messages.pickClass'] = (el2) => {
          const k = el2.getAttribute('data-k');
          P.$$('.cp_pick', host).forEach(c => {
            const s = P.student(c.value);
            if (s && (P.studentClassNames(s).join(' · ') || '반 없음') === k) c.checked = true;
          });
          sync();
        };
        sync();
      }
    });
  }

  P.acts['messages.insertCp'] = (el) => {
    const ta = P.$('#cp_text');
    if (!ta) return;
    const v = el.getAttribute('data-v');
    const s = ta.selectionStart || ta.value.length;
    ta.value = ta.value.slice(0, s) + v + ta.value.slice(ta.selectionEnd || s);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  };

  function copyAll() {
    const rs = recipients();
    const bodyTpl = P.$('#cp_text').value;
    if (!rs.length) { P.toast('받을 학생을 골라 주세요', 'err'); return; }
    const txt = rs.length === 1 ? fill(bodyTpl, rs[0])
      : rs.map(s => '[' + s.name + ']\n' + fill(bodyTpl, s)).join('\n\n');
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => P.toast(rs.length + '명 문구를 복사했습니다', 'ok'));
    else P.toast('길게 눌러 복사해 주세요');
  }

  function openSendList() {
    const rs = recipients();
    const bodyTpl = P.$('#cp_text').value;
    if (!rs.length) { P.toast('받을 학생을 골라 주세요', 'err'); return; }
    const rows = rs.map(s => {
      const to = P.digits(s.parentPhone || s.phone);
      const txt = fill(bodyTpl, s);
      return '<div class="list-line" style="padding:9px 0"><div class="vl"><b>' + esc(s.name) + '</b> '
        + '<div class="tiny">' + esc(P.phoneDash(to) || '번호 없음') + '</div>'
        + '<div class="tiny" style="white-space:pre-wrap;margin-top:3px;color:var(--sub)">' + esc(txt.slice(0, 60)) + (txt.length > 60 ? '…' : '') + '</div></div>'
        + '<div class="row" style="gap:5px;flex:0 0 auto">'
        + (to ? '<a class="btn xs line" href="sms:' + esc(to) + '?body=' + encodeURIComponent(txt) + '" data-act="messages.log" data-s="' + esc(s.id) + '">문자</a>' : '')
        + '<button class="btn xs ghost" type="button" data-act="messages.shareItem" data-s="' + esc(s.id) + '">공유</button></div>'
        + '</div>';
    }).join('');
    P.openModal({
      title: '문자로 보내기 (' + rs.length + '명)',
      body: rows + '<p class="tiny" style="margin-top:8px">문자 앱이 열리면 그대로 보내기를 누르면 됩니다. 보낸 기록이 남습니다.</p>',
      actions: [{ label: '닫기', cls: 'ghost' }]
    });
    /* 문자 링크를 누르면 이력에 남긴다 */
    const host = P.$('#modalHost');
    host.addEventListener('click', ev => {
      const a = ev.target.closest && ev.target.closest('a[data-act="messages.log"]');
      if (!a) return;
      const s = P.student(a.getAttribute('data-s'));
      if (!s) return;
      const txt = fill(bodyTpl, s);
      P.state.messages.push({ id: P.uid('m'), studentId: s.id, at: Date.now(), channel: 'sms', text: txt, tpl: composeKey, upd: Date.now() });
      P.save();
    }, { once: false });
  }

  P.acts['messages.shareItem'] = (el) => {
    const s = P.student(el.getAttribute('data-s'));
    if (!s) return;
    const ta = P.$('#cp_text');
    const txt = ta ? fill(ta.value, s) : '';
    if (!txt) return;
    if (navigator.share) {
      navigator.share({ text: txt }).then(() => {
        window.PlowMessages.log(s.id, txt, 'share');
        P.toast('공유했습니다', 'ok');
      }).catch(() => { });
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(txt).then(() => P.toast('공유 문구를 복사했습니다', 'ok'));
    }
  };

  /* 외부에서 학생별 메시지 기록 */
  window.PlowMessages = {
    log(studentId, text, channel) {
      P.state.messages.push({ id: P.uid('m'), studentId, at: Date.now(), channel: channel || 'share', text, upd: Date.now() });
      P.save();
    }
  };
})();
