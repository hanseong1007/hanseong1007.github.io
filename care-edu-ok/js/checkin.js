/* ═══════════════════════════════════════════════════════════════════
   교육원 출결OK — 교육생 현장 체크 (키패드 번호+PIN · QR 스캔 · 입실/외출/복귀/퇴실)
   관리자·강사 화면과 분리된 전용 화면 (#/checkin)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.Edu;
  const { esc } = E;

  let open = false;
  let step = 'num';       // num | pin | act | ok
  let numBuf = '';
  let pinBuf = '';
  let msg = '';
  let pickedId = '';
  let lastOk = null;      // { name, act, time, line }
  let listOpen = false;
  let resetTimer = null;
  let scan = { on: false, stream: null, video: null, timer: null, detector: null, zxTried: false, zxLoading: null, status: '', busy: false, canvas: null };

  function curClassId() {
    const want = E.getUi('ck.class', '');
    let c = E.classOf(want);
    if (!c) {
      const all = E.activeClasses();
      const t = E.today();
      c = all.find(x => E.sessionOf(x.id, t) && E.studentsOfClass(x.id).length)
        || all.find(x => E.studentsOfClass(x.id).length) || all[0] || null;
      if (c) E.setUi('ck.class', c.id);
    }
    return c ? c.id : '';
  }
  function isOpen() { return open; }

  function openScreen() {
    if (location.hash !== '#/checkin') { location.hash = '#/checkin'; return; }
    open = true; step = 'num'; numBuf = ''; pinBuf = ''; msg = ''; pickedId = ''; listOpen = false;
    const cs = E.$('#checkScreen'); if (!cs) return;
    cs.hidden = false;
    const app = E.$('#app'); if (app) app.hidden = true;
    const auth = E.$('#authScreen'); if (auth) auth.hidden = true;
    cs.scrollTop = 0;
    renderCheck();
  }
  function closeScreen() {
    open = false; stopScan();
    if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; }
    const cs = E.$('#checkScreen'); if (cs) { cs.hidden = true; cs.innerHTML = ''; }
    if (location.hash === '#/checkin') location.hash = '#/home';
    if (E.currentUser()) { const app = E.$('#app'); if (app) app.hidden = false; E.render(); }
    else E.renderAuth();
  }

  function todayAtt(st) { return E.attOf(curClassId(), E.today(), st.id); }
  function todayLine(st) {
    const a = todayAtt(st);
    if (!a) return '오늘 기록 없음';
    const outs = a.outs || [];
    const openOut = outs.some(o => o.start && !o.end);
    let s = '<b>입실</b> ' + esc(a.inAt || '—') + ' · <b>외출</b> ' + outs.length + '회' + (openOut ? ' (외출 중)' : '') + ' · <b>퇴실</b> ' + esc(a.outAt || '—');
    return s;
  }
  function todayCounts(cid) {
    const t = E.today();
    const list = E.studentsOfClass(cid);
    let inN = 0, outNow = 0, leaveN = 0;
    list.forEach(st => {
      const a = E.attOf(cid, t, st.id); if (!a) return;
      if (a.inAt) inN++;
      if (a.outAt) leaveN++;
      if ((a.outs || []).some(o => o.start && !o.end) && !a.outAt) outNow++;
    });
    return { total: list.length, inN: inN, outNow: outNow, leaveN: leaveN };
  }

  function keypadHtml() {
    return '<div class="keypad">'
      + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => '<button type="button" data-caact="key" data-k="' + k + '">' + k + '</button>').join('')
      + '<button type="button" class="fn" data-caact="key" data-k="clear">지우기</button>'
      + '<button type="button" data-caact="key" data-k="0">0</button>'
      + '<button type="button" class="fn" data-caact="key" data-k="back">⌫</button>'
      + '</div>';
  }
  function dotsHtml(n, total, err) {
    return '<div class="pin-dots' + (err ? ' err' : '') + '">' + Array.from({ length: total }).map((_, i) => '<i class="' + (i < n ? 'on' : '') + '"></i>').join('') + '</div>';
  }

  function renderCheck() {
    const cs = E.$('#checkScreen'); if (!cs) return;
    const classes = E.activeClasses();
    const cid = curClassId();
    const cls = E.classOf(cid);
    const list = cls ? E.studentsOfClass(cls.id) : [];
    let h = '<div class="ck-top">'
      + '<div class="ttl">📱 현장 출결<small>교육생 셀프 체크 · 오늘 ' + esc(E.dateLabel(E.today())) + '</small></div>'
      + '<div class="sp"></div>'
      + (classes.length ? '<select data-caact="cls" aria-label="반 선택">' + classes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === cid ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' : '')
      + '<button class="xbtn" type="button" data-caact="close">' + (E.currentUser() ? '닫기' : '관리자 화면') + '</button>'
      + '</div>';

    h += '<div class="ck-body">';
    if (!classes.length || !cls) {
      h += '<div class="ck-card"><div class="empty"><span class="big">🎓</span>등록된 반이 없습니다.<br>관리자 화면에서 반과 교육생을 먼저 등록해 주세요.</div></div></div>';
      cs.innerHTML = h; return;
    }
    if (!list.length) {
      h += '<div class="ck-card"><div class="empty"><span class="big">👥</span>' + esc(cls.name) + '에 등록된 교육생이 없습니다.<br>관리자 화면의 교육생 탭에서 등록해 주세요.</div></div></div>';
      cs.innerHTML = h; return;
    }

    if (step === 'num') {
      if (!listOpen) {
        h += '<div class="ck-card">'
          + '<div class="ck-title">교육생 번호 4자리를 눌러 주세요</div>'
          + '<div class="ck-sub">' + esc(cls.name) + ' · 번호 → PIN 순서로 입력하면<br>입실 · 외출 · 복귀 · 퇴실을 바로 기록합니다.</div>'
          + '<div class="ck-center"><div class="ck-form" id="ckNum">' + esc(numBuf.padEnd(4, '·')) + '</div></div>'
          + '<div class="pin-msg">' + esc(msg) + '</div>'
          + keypadHtml()
          + '<div class="ck-tool"><button class="btn line sm" type="button" data-caact="scan">📷 QR 스캔</button>'
          + '<button class="btn line sm" type="button" data-caact="list">' + (listOpen ? '닫기' : '이름으로 찾기') + '</button></div>'
          + '</div>';
        const tc = todayCounts(cls.id);
        h += '<div class="ck-card" style="padding:11px 14px"><div class="ck-today">오늘 ' + esc(cls.name) + ' · 전체 <b>' + tc.total + '</b>명 · 입실 <b>' + tc.inN + '</b> · 외출 중 <b>' + tc.outNow + '</b> · 퇴실 <b>' + tc.leaveN + '</b></div></div>';
      } else {
        h += '<div class="ck-card">'
          + '<div class="ck-title">이름을 눌러 주세요</div>'
          + '<div class="ck-sub">' + esc(cls.name) + ' · ' + list.length + '명</div>'
          + '<input id="ckSearch" type="search" placeholder="이름 · 번호로 찾기" autocomplete="off" style="width:100%; height:40px; border:1px solid var(--line); border-radius:11px; padding:0 11px; margin:10px 0 8px">'
          + '<div class="ck-list" id="ckList">' + list.map(st => '<button class="ck-pick" type="button" data-caact="pick" data-s="' + esc(st.id) + '">' + esc(st.name) + '<small>' + esc(st.no) + ' · ' + esc(st.courseType || '') + '</small></button>').join('') + '</div>'
          + '<div class="ck-tool"><button class="btn line sm" type="button" data-caact="list">← 번호 입력으로</button></div>'
          + '</div>';
      }
    } else if (step === 'pin') {
      const st = E.studentOf(pickedId);
      if (!st) { step = 'num'; renderCheck(); return; }
      h += '<div class="ck-card">'
        + '<div class="ck-who"><div class="av">' + esc(E.initial(st.name)) + '</div><div><div class="nm">' + esc(st.name) + '</div><div class="mt">번호 ' + esc(st.no) + ' · ' + esc(cls.name) + '</div></div></div>'
        + '<div class="ck-title" style="margin-top:12px">PIN 4자리를 눌러 주세요</div>'
        + dotsHtml(pinBuf.length, 4, !!msg)
        + '<div class="pin-msg">' + esc(msg) + '</div>'
        + keypadHtml()
        + '<div class="ck-tool"><button class="btn line sm" type="button" data-caact="backnum">← 번호 다시 입력</button></div>'
        + '</div>';
    } else if (step === 'act') {
      const st = E.studentOf(pickedId);
      if (!st) { step = 'num'; renderCheck(); return; }
      const a = todayAtt(st) || {};
      const hasIn = !!a.inAt, hasOut = !!a.outAt;
      const openOut = (a.outs || []).some(o => o.start && !o.end);
      h += '<div class="ck-card">'
        + '<div class="ck-who"><div class="av">' + esc(E.initial(st.name)) + '</div><div><div class="nm">' + esc(st.name) + '</div><div class="mt">번호 ' + esc(st.no) + ' · ' + esc(cls.name) + '</div></div></div>'
        + '<div class="ck-today" style="margin-top:10px">' + todayLine(st) + '</div>'
        + '<div class="ck-acts">'
        + '<button class="in" type="button" data-caact="punch" data-p="in"' + (hasIn ? ' disabled' : '') + '>입실<small>' + (hasIn ? esc(a.inAt) + ' 기록됨' : '지금 입실') + '</small></button>'
        + '<button class="out" type="button" data-caact="punch" data-p="out"' + (!hasIn || hasOut || openOut ? ' disabled' : '') + '>외출<small>' + (openOut ? '외출 중' : '잠깐 외출') + '</small></button>'
        + '<button class="back" type="button" data-caact="punch" data-p="back"' + (openOut ? '' : ' disabled') + '>복귀<small>' + (openOut ? '돌아왔어요' : '외출 후 복귀') + '</small></button>'
        + '<button class="leave" type="button" data-caact="punch" data-p="leave"' + (!hasIn || hasOut ? ' disabled' : '') + '>퇴실<small>' + (hasOut ? esc(a.outAt) + ' 퇴실' : '오늘 수업 끝') + '</small></button>'
        + '</div>'
        + '<div class="ck-tool"><button class="btn line sm" type="button" data-caact="backnum">← 처음으로</button></div>'
        + '</div>';
    } else if (step === 'ok' && lastOk) {
      h += '<div class="ck-card"><div class="ck-ok"><div class="big">✅</div><h3>' + esc(lastOk.name) + ' 님 ' + esc(lastOk.act) + '</h3>'
        + '<p>' + esc(lastOk.line) + '<br>잠시 후 처음 화면으로 돌아갑니다.</p>'
        + '<div class="btn-row" style="justify-content:center; margin-top:12px"><button class="btn primary sm" type="button" data-caact="reset">확인</button></div>'
        + '</div></div>';
    }
    h += '</div>';
    cs.innerHTML = h;

    /* 이름 찾기 검색 */
    const si = E.$('#ckSearch');
    if (si) si.addEventListener('input', () => {
      const kw = si.value.trim().toLowerCase(); const host = E.$('#ckList'); if (!host) return;
      host.innerHTML = list.filter(st => (st.name + ' ' + (st.no || '')).toLowerCase().indexOf(kw) >= 0)
        .map(st => '<button class="ck-pick" type="button" data-caact="pick" data-s="' + esc(st.id) + '">' + esc(st.name) + '<small>' + esc(st.no) + ' · ' + esc(st.courseType || '') + '</small></button>').join('') || '<div class="tiny" style="text-align:center;padding:10px">찾는 교육생이 없습니다</div>';
    });
  }

  /* ───────── 키패드 · 동작 ───────── */
  function pressKey(k) {
    if (step === 'num') {
      if (k === 'clear') numBuf = '';
      else if (k === 'back') numBuf = numBuf.slice(0, -1);
      else if (numBuf.length < 4) numBuf += k;
      msg = '';
      if (numBuf.length === 4) {
        const cid = curClassId();
        const st = E.state.students.find(x => x.classId === cid && String(x.no) === numBuf);
        if (st) { pickedId = st.id; step = 'pin'; pinBuf = ''; msg = ''; }
        else { msg = '이 반에 ' + numBuf + '번 교육생이 없습니다'; numBuf = ''; }
      }
      renderCheck();
      return;
    }
    if (step === 'pin') {
      if (k === 'clear') pinBuf = '';
      else if (k === 'back') pinBuf = pinBuf.slice(0, -1);
      else if (pinBuf.length < 4) pinBuf += k;
      msg = '';
      if (pinBuf.length === 4) {
        const st = E.studentOf(pickedId);
        if (st && String(st.pin) === pinBuf) { step = 'act'; msg = ''; }
        else { msg = 'PIN이 맞지 않습니다'; pinBuf = ''; }
      }
      renderCheck();
    }
  }
  function setClass(cid) { E.setUi('ck.class', cid); step = 'num'; numBuf = ''; pinBuf = ''; pickedId = ''; msg = ''; listOpen = false; renderCheck(); }
  function reset() { if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; } step = 'num'; numBuf = ''; pinBuf = ''; pickedId = ''; msg = ''; lastOk = null; renderCheck(); }

  function pickLesson(lessons, hm) {
    const now = E.hmToMin(hm); if (now == null) return null;
    const ls = lessons.slice().sort((a, b) => a.no - b.no);
    const inside = ls.find(l => E.hmToMin(l.start) != null && E.hmToMin(l.end) != null && E.hmToMin(l.start) - 5 <= now && now <= E.hmToMin(l.end));
    if (inside) return inside;
    let best = null, bd = 1e9;
    ls.forEach(l => { const s = E.hmToMin(l.start); if (s == null) return; const d = Math.abs(s - now); if (d < bd) { bd = d; best = l; } });
    return best || ls[0] || null;
  }
  function punch(act) {
    const st = E.studentOf(pickedId); if (!st) return;
    const cid = curClassId(); const date = E.today(); const now = E.nowHM();
    E.ensureSession(cid, date, { quiet: true });
    const a = E.ensureAtt(cid, date, st.id);
    const les = pickLesson(E.lessonsOf(cid, date), now);
    let line = '', label = '';
    if (act === 'in') {
      if (a.inAt) { E.toast('이미 입실 기록이 있습니다', 'err'); return; }
      a.inAt = now;
      if (les && !a.marks[les.no]) {
        const lateMin = (les.start && E.hmToMin(les.start) != null) ? (E.hmToMin(now) - E.hmToMin(les.start)) : 0;
        a.marks[les.no] = lateMin > 10 ? '지각' : '출석';
      }
      label = '입실'; line = '입실 시각 ' + now + (les ? ' · ' + les.no + '교시 ' + (a.marks[les.no] || '출석') : '');
    } else if (act === 'out') {
      if (!a.inAt) { E.toast('먼저 입실을 기록해 주세요', 'err'); return; }
      if ((a.outs || []).some(o => o.start && !o.end)) { E.toast('이미 외출 중입니다', 'err'); return; }
      a.outs = a.outs || []; a.outs.push({ start: now, end: '' });
      if (les) a.marks[les.no] = '외출';
      label = '외출'; line = '외출 시작 ' + now + (les ? ' · ' + les.no + '교시 외출' : '');
    } else if (act === 'back') {
      const o = (a.outs || []).slice().reverse().find(x => x.start && !x.end);
      if (!o) { E.toast('외출 중인 기록이 없습니다', 'err'); return; }
      o.end = now;
      if (les && a.marks[les.no] === '외출') a.marks[les.no] = '출석';
      label = '복귀'; line = '복귀 ' + now + ' (외출 ' + o.start + '~' + now + ')';
    } else if (act === 'leave') {
      if (!a.inAt) { E.toast('먼저 입실을 기록해 주세요', 'err'); return; }
      if (a.outAt) { E.toast('이미 퇴실 기록이 있습니다', 'err'); return; }
      const o = (a.outs || []).slice().reverse().find(x => x.start && !x.end);
      if (o) o.end = now;
      a.outAt = now;
      if (les && (!a.marks[les.no] || a.marks[les.no] === '결석')) a.marks[les.no] = '출석';
      label = '퇴실'; line = '퇴실 시각 ' + now + ' · 오늘 수고하셨습니다';
    }
    a.upd = Date.now();
    E.save();
    lastOk = { name: st.name, act: label, line: line };
    step = 'ok';
    renderCheck();
    if (resetTimer) clearTimeout(resetTimer);
    resetTimer = setTimeout(() => { if (open && step === 'ok') reset(); }, 2400);
  }

  /* ───────── QR 스캔 ───────── */
  const ZX_PATH = (function () {
    try { return new URL('vendor/zxing.min.js', location.href).href; } catch (e) { return 'vendor/zxing.min.js'; }
  })();
  function zxReady() { return !!(window.ZXing && window.ZXing.MultiFormatReader); }
  function ensureZX() {
    if (zxReady()) return Promise.resolve(true);
    if (scan.zxLoading) return scan.zxLoading;
    scan.zxLoading = new Promise(res => {
      const s = document.createElement('script'); s.src = ZX_PATH; s.async = true;
      s.onload = () => { scan.zxLoading = null; res(zxReady()); };
      s.onerror = () => { scan.zxLoading = null; res(false); };
      document.head.appendChild(s);
    });
    return scan.zxLoading;
  }
  function zxDecode(video) {
    const Z = window.ZXing; if (!Z || !Z.MultiFormatReader) return '';
    try {
      if (!scan.canvas) scan.canvas = document.createElement('canvas');
      const cv = scan.canvas; const sc = Math.min(1, 900 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
      cv.width = Math.max(1, Math.round((video.videoWidth || 1) * sc)); cv.height = Math.max(1, Math.round((video.videoHeight || 1) * sc));
      cv.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, cv.width, cv.height);
      const lum = new Z.HTMLCanvasElementLuminanceSource(cv);
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(lum));
      if (!scan.reader) scan.reader = new Z.MultiFormatReader();
      const res = scan.reader.decode(bmp);
      return res ? String(res.getText() || '') : '';
    } catch (e) { return ''; }
  }
  function scanStatus(t) { const el = E.$('#ckScanStat'); if (el) el.textContent = t; }
  function stopScan() {
    scan.on = false;
    if (scan.timer) { clearTimeout(scan.timer); scan.timer = null; }
    try { if (scan.stream) scan.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
    scan.stream = null;
    const ov = E.$('#ckScan'); if (ov) ov.remove();
  }
  function openScan() {
    stopScan();
    const ov = document.createElement('div');
    ov.className = 'ck-scan'; ov.id = 'ckScan';
    ov.innerHTML = '<div class="bar">📷 QR 카드 스캔<button type="button" data-caact="scanClose">닫기</button></div>'
      + '<div class="cam"><video id="ckVideo" playsinline muted></video><div class="frame"></div><div class="hint">교육생의 QR 카드를 네모 안에 맞춰 주세요</div></div>'
      + '<div class="stat" id="ckScanStat">카메라를 준비하는 중…</div>';
    document.getElementById('checkScreen').appendChild(ov);
    scan.on = true;
    const video = E.$('#ckVideo');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanStatus('이 기기에서는 카메라를 쓸 수 없습니다 — 번호 입력을 이용해 주세요'); return;
    }
    scanStatus('카메라를 여는 중…');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(stream => {
        if (!scan.on) { try { stream.getTracks().forEach(t => t.stop()); } catch (e) { } return; }
        scan.stream = stream; video.srcObject = stream;
        return video.play().catch(() => { });
      })
      .then(() => {
        scanStatus('QR 카드를 비춰 주세요');
        if (window.BarcodeDetector) { try { scan.detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { scan.detector = null; } }
        if (!scan.detector) ensureZX().then(ok => { if (!ok) scanStatus('QR 인식기를 불러오지 못했습니다 — 번호 입력을 이용해 주세요'); });
        loop();
      })
      .catch(() => { scanStatus('카메라를 열 수 없습니다 — 번호 입력을 이용해 주세요'); });
  }
  function loop() {
    if (!scan.on) return;
    const v = E.$('#ckVideo');
    if (v && v.readyState >= 2 && !scan.busy) {
      scan.busy = true;
      const done = (txt) => {
        scan.busy = false;
        if (txt) onScanCode(txt);
      };
      if (scan.detector) {
        scan.detector.detect(v).then(codes => done(codes && codes.length ? String(codes[0].rawValue || '') : ''), () => done(''));
      } else if (zxReady()) {
        done(zxDecode(v));
      } else { scan.busy = false; }
    }
    scan.timer = setTimeout(loop, 280);
  }
  function onScanCode(text) {
    const parsed = E.parseQr(text);
    if (!parsed) { scanStatus('이 교육원 QR 카드가 아닙니다 — 다시 비춰 주세요'); return; }
    stopScan();
    const st = parsed.student; const cls = parsed.cls;
    E.setUi('ck.class', cls.id);
    pickedId = st.id; pinBuf = ''; msg = '';
    step = 'act';
    renderCheck();
    E.toast(st.name + ' 님 QR 확인', 'ok');
  }

  /* ───────── 이벤트 ───────── */
  const caacts = {
    close: () => closeScreen(),
    cls: (el) => setClass(el.value),
    key: (el) => pressKey(el.getAttribute('data-k')),
    pick: (el) => { pickedId = el.getAttribute('data-s'); step = 'pin'; pinBuf = ''; msg = ''; renderCheck(); },
    list: () => { listOpen = !listOpen; numBuf = ''; msg = ''; renderCheck(); },
    backnum: () => reset(),
    reset: () => reset(),
    punch: (el) => punch(el.getAttribute('data-p')),
    scan: () => openScan(),
    scanClose: () => { stopScan(); }
  };
  document.addEventListener('click', ev => {
    if (!open) return;
    const el = ev.target.closest ? ev.target.closest('[data-caact]') : null;
    if (!el) return;
    const fn = caacts[el.getAttribute('data-caact')];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('change', ev => {
    if (!open) return;
    const el = ev.target.closest ? ev.target.closest('[data-caact="cls"]') : null;
    if (el) setClass(el.value);
  });
  document.addEventListener('keydown', ev => {
    if (!open) return;
    const mh = E.$('#modalHost'); if (mh && !mh.hidden) return;
    if (ev.key === 'Escape') { if (scan.on) { stopScan(); return; } }
    if (scan.on) return;
    if (step === 'num' || step === 'pin') {
      if (/^[0-9]$/.test(ev.key)) { pressKey(ev.key); ev.preventDefault(); }
      else if (ev.key === 'Backspace') { pressKey('back'); ev.preventDefault(); }
    }
  });

  window.EduCheck = {
    open: openScreen, close: closeScreen, isOpen: isOpen, _render: renderCheck,
    _scanCode: onScanCode, _state: () => ({ step: step, pickedId: pickedId, num: numBuf, pin: pinBuf })
  };
})();
