/* ══════════════════════════════════════════════════════════════════
   케어허브 — 🩺 바이탈 · 말로 기록
   문장/음성 → 구조화(혈압·맥박·체온·혈당·산소·체중·식사·배변·수면) → 카드·그래프·A4
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const C = window.Care;
  const AI = window.CareAI;
  const esc = C.esc, $ = C.$;

  let v = blankV();
  let vText = '';
  function blankV() {
    return { rid: '', date: C.today(), time: C.nowHM ? C.nowHM() : nowHM(), bpS: '', bpD: '', pulse: '', temp: '', glucose: '', spo2: '', weight: '', meal: '', bowel: '', sleep: '', memo: '' };
  }
  function nowHM() { const d = new Date(); return C.pad2(d.getHours()) + ':' + C.pad2(d.getMinutes()); }
  function n(vv) { const x = Number(String(vv).replace(/[^\d.]/g, '')); return isFinite(x) && String(vv).trim() !== '' ? x : null; }
  const MEALS = ['전량', '2/3', '1/2', '1/3', '적음', '없음'];
  const BOWELS = ['정상', '변비', '설사', '없음', '기저귀'];

  C.views.vitals = function () {
    if (C.prefillVital) {
      const pf = C.prefillVital; C.prefillVital = null;
      v = blankV();
      v.rid = pf.rid || ''; v.date = pf.date || C.today();
      if (pf.text) { vText = pf.text; applyParsed(AI.parseVitalText(pf.text)); }
    }
    if (!v.date) v.date = C.today();

    const act = C.activeResidents();
    const cur = v.rid ? C.resident(v.rid) : null;
    const preview = cur ? {
      bpS: n(v.bpS), bpD: n(v.bpD), pulse: n(v.pulse), temp: n(v.temp), glucose: n(v.glucose), spo2: n(v.spo2)
    } : null;
    const flags = preview ? AI.vitalFlags(preview) : [];

    let html = '<div class="page-head"><h2>🩺 바이탈 · 말로 기록</h2><span class="sub">"혈압 130 85 맥박 78" 처럼 말해 보세요</span></div>';

    html += '<div class="card">'
      + '<div class="form-grid" style="margin-bottom:8px">'
      + '<label class="field"><span>수급자</span><select id="vResident"><option value="">— 수급자 선택 —</option>'
      + act.map(r => '<option value="' + esc(r.id) + '"' + (v.rid === r.id ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(C.gradeLabel(r)) + ')</option>').join('') + '</select></label>'
      + '<label class="field"><span>날짜</span><input id="vDate" type="date" value="' + esc(v.date) + '"></label>'
      + '</div>'
      + '<div class="field"><span>말하거나 적어 주세요</span>'
      + '<div class="quickbox"><textarea id="vText" placeholder="예) 혈압 135 82 맥박 76 체온 36.6 식사 2/3 배변 정상 수면 7시간">' + esc(vText) + '</textarea>'
      + '<button class="mic-btn" type="button" data-act="vitals.mic" title="말로 기록" aria-label="말로 기록">🎙️</button></div></div>'
      + '<div class="btn-row"><button class="btn primary" type="button" data-act="vitals.parse">✨ 자동으로 칸 채우기</button>'
      + '<button class="btn line" type="button" data-act="vitals.clear">칸 비우기</button></div>'
      + '</div>';

    html += '<div class="card"><div class="card-head"><h2>📋 기록 칸</h2>' + (v.rid ? '<span class="more">' + esc(C.residentName(v.rid)) + '</span>' : '') + '</div>'
      + '<div class="form-grid">'
      + '<label class="field"><span>혈압 수축 (mmHg)</span><input id="vBpS" type="text" inputmode="numeric" placeholder="130" value="' + esc(v.bpS) + '"></label>'
      + '<label class="field"><span>혈압 이완 (mmHg)</span><input id="vBpD" type="text" inputmode="numeric" placeholder="85" value="' + esc(v.bpD) + '"></label>'
      + '<label class="field"><span>맥박 (회/분)</span><input id="vPulse" type="text" inputmode="numeric" placeholder="76" value="' + esc(v.pulse) + '"></label>'
      + '<label class="field"><span>체온 (℃)</span><input id="vTemp" type="text" inputmode="decimal" placeholder="36.6" value="' + esc(v.temp) + '"></label>'
      + '<label class="field"><span>혈당 (mg/dL)</span><input id="vGlucose" type="text" inputmode="numeric" placeholder="110" value="' + esc(v.glucose) + '"></label>'
      + '<label class="field"><span>산소포화도 (%)</span><input id="vSpo2" type="text" inputmode="numeric" placeholder="97" value="' + esc(v.spo2) + '"></label>'
      + '<label class="field"><span>체중 (kg)</span><input id="vWeight" type="text" inputmode="decimal" placeholder="58.2" value="' + esc(v.weight) + '"></label>'
      + '<label class="field"><span>수면 (시간)</span><input id="vSleep" type="text" inputmode="numeric" placeholder="7" value="' + esc(v.sleep) + '"></label>'
      + '<label class="field"><span>식사량</span><select id="vMeal"><option value="">—</option>' + MEALS.map(x => '<option' + (v.meal === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>배변</span><select id="vBowel"><option value="">—</option>' + BOWELS.map(x => '<option' + (v.bowel === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>'
      + '</div>'
      + '<label class="field" style="margin-top:8px"><span>메모 · 특이사항</span><textarea id="vMemo" placeholder="예) 식사 후 구역감 호소">' + esc(v.memo) + '</textarea></label>'
      + (flags.length ? '<div class="btn-row" style="margin-bottom:8px">' + flags.map(f => '<span class="badge ' + (f.level === 'err' ? 'err' : 'warn') + '">⚠ ' + esc(f.text) + '</span>').join('') + '</div>' : '')
      + '<div class="btn-row"><button class="btn primary" type="button" data-act="vitals.save">💾 저장</button>'
      + '<button class="btn line" type="button" data-act="vitals.printMonth">🖨️ 이번 달 기록표 인쇄</button></div>'
      + '</div>';

    /* 그래프 + 목록 */
    const all = C.state.vitals.slice().sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    const list = v.rid ? all.filter(x => x.residentId === v.rid) : all.slice(0, 20);
    if (v.rid) {
      html += '<div class="card"><div class="card-head"><h2>📈 ' + esc(C.residentName(v.rid)) + ' 바이탈 추이</h2><span class="more">최근 ' + Math.min(list.length, 14) + '건</span></div>'
        + chart(list.slice(0, 14).slice().reverse()) + '</div>';
    }
    html += '<div class="card"><div class="card-head"><h2>' + (v.rid ? esc(C.residentName(v.rid)) + ' 기록' : '최근 바이탈 기록') + '</h2><span class="more">' + list.length + '건</span></div>';
    if (!list.length) html += '<div class="empty"><span class="big">🩺</span>아직 바이탈 기록이 없어요.<br>위에서 말하거나 적어 첫 기록을 남겨 보세요.</div>';
    else html += list.map(vitalCard).join('');
    html += '</div>';
    return html;
  };

  function vitalCard(x, saved) {
    const flags = AI.vitalFlags(x);
    const r = C.resident(x.residentId);
    let g = '';
    if (x.bpS || x.bpD) g += '<div class="v' + (x.bpS >= 140 || x.bpD >= 90 ? ' hi' : '') + '"><b>' + esc(x.bpS || '—') + '/' + esc(x.bpD || '—') + '</b><span>혈압</span></div>';
    if (x.pulse) g += '<div class="v' + (x.pulse >= 100 || x.pulse < 60 ? ' hi' : '') + '"><b>' + esc(x.pulse) + '</b><span>맥박</span></div>';
    if (x.temp) g += '<div class="v' + (x.temp >= 37.5 ? ' hi' : '') + '"><b>' + esc(x.temp) + '℃</b><span>체온</span></div>';
    if (x.spo2) g += '<div class="v' + (x.spo2 < 95 ? ' hi' : '') + '"><b>' + esc(x.spo2) + '%</b><span>산소</span></div>';
    if (x.glucose) g += '<div class="v' + (x.glucose >= 180 || x.glucose < 70 ? ' hi' : '') + '"><b>' + esc(x.glucose) + '</b><span>혈당</span></div>';
    if (x.weight) g += '<div class="v"><b>' + esc(x.weight) + 'kg</b><span>체중</span></div>';
    let meta = '';
    if (x.meal) meta += '<span class="m">🍚 식사 ' + esc(x.meal) + '</span>';
    if (x.bowel) meta += '<span class="m">🚻 배변 ' + esc(x.bowel) + '</span>';
    if (x.sleep !== null && x.sleep !== undefined && x.sleep !== '') meta += '<span class="m">🌙 수면 ' + esc(x.sleep) + '시간</span>';
    return '<div class="vcard' + (flags.length ? ' warn' : '') + '">'
      + '<div class="vh"><span class="avatar" style="width:30px;height:30px;border-radius:10px;background:var(--brand-l);color:var(--brand-d);display:grid;place-items:center;font-weight:800;font-size:13px">' + esc(C.initial(C.residentName(x.residentId))) + '</span>'
      + '<span class="who">' + esc(C.residentName(x.residentId)) + '</span>' + (flags.length ? flags.map(f => '<span class="badge ' + (f.level === 'err' ? 'err' : 'warn') + '">' + esc(f.text) + '</span>').join('') : '')
      + '<span class="when">' + esc(C.dotDate(x.date)) + ' ' + esc(x.time || '') + '</span></div>'
      + (g ? '<div class="vgrid">' + g + '</div>' : '')
      + ((meta || x.memo) ? '<div class="vmeta">' + meta + '</div>' : '')
      + (x.memo ? '<div class="small" style="margin-top:6px; color:var(--sub); white-space:pre-wrap">' + esc(x.memo) + '</div>' : '')
      + (r ? '' : '')
      + (saved === false ? '' : '<div class="btn-row" style="margin-top:7px"><button class="btn xs ghost" type="button" data-act="vitals.del" data-id="' + esc(x.id) + '">삭제</button></div>')
      + '</div>';
  }

  /* ───────── 그래프 ───────── */
  function chart(list) {
    if (!list.length) return '<div class="empty">기록이 없어요</div>';
    const W = 340, H = 170, L = 30, R = 10, T = 12, B = 22;
    const pts = list.map(x => ({ date: x.date, time: x.time || '', s: n(x.bpS), d: n(x.bpD), p: n(x.pulse) }));
    const MIN = 40, MAX = 200;
    const xAt = i => L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1));
    const yAt = val => T + (MAX - Math.min(MAX, Math.max(MIN, val))) * (H - T - B) / (MAX - MIN);
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="170" role="img" aria-label="바이탈 추이 그래프" style="max-width:560px; display:block">';
    [60, 100, 140, 180].forEach(gv => {
      const y = yAt(gv);
      svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="#ece4d8" stroke-width="1"/>'
        + '<text x="' + (L - 4) + '" y="' + (y + 3) + '" font-size="8" fill="#9aa8a4" text-anchor="end">' + gv + '</text>';
    });
    function line(key, color) {
      const seg = [];
      pts.forEach((p, i) => { if (p[key] != null) seg.push([xAt(i), yAt(p[key])]); });
      if (!seg.length) return '';
      let s = '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + seg.map(a => a[0].toFixed(1) + ',' + a[1].toFixed(1)).join(' ') + '"/>';
      seg.forEach(a => { s += '<circle cx="' + a[0].toFixed(1) + '" cy="' + a[1].toFixed(1) + '" r="2.6" fill="' + color + '"/>'; });
      return s;
    }
    svg += line('d', '#2563a8') + line('s', '#e06d4f') + line('p', '#0f766e');
    const first = pts[0], last = pts[pts.length - 1];
    const fmt = p => Number(p.date.slice(5, 7)) + '/' + Number(p.date.slice(8, 10));
    svg += '<text x="' + L + '" y="' + (H - 6) + '" font-size="8" fill="#62736f">' + fmt(first) + '</text>';
    if (pts.length > 1) svg += '<text x="' + (W - R) + '" y="' + (H - 6) + '" font-size="8" fill="#62736f" text-anchor="end">' + fmt(last) + '</text>';
    svg += '</svg>';
    return '<div class="chart-legend"><span><i style="background:#e06d4f"></i>수축기</span><span><i style="background:#2563a8"></i>이완기</span><span><i style="background:#0f766e"></i>맥박</span></div><div class="chart-wrap">' + svg + '</div>';
  }

  function applyParsed(p) {
    const set = (k) => { if (p[k] !== null && p[k] !== undefined) v[k] = p[k]; };
    ['bpS', 'bpD', 'pulse', 'temp', 'glucose', 'spo2', 'weight', 'meal', 'bowel'].forEach(set);
    if (p.sleep !== null && p.sleep !== undefined) v.sleep = p.sleep;
    if (p.memo) v.memo = p.memo;
  }
  function collectForm() {
    const g = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    v.rid = ($('#vResident') || {}).value !== undefined ? $('#vResident').value : v.rid;
    v.date = g('vDate') || v.date;
    v.bpS = g('vBpS'); v.bpD = g('vBpD'); v.pulse = g('vPulse'); v.temp = g('vTemp'); v.glucose = g('vGlucose'); v.spo2 = g('vSpo2'); v.weight = g('vWeight'); v.sleep = g('vSleep');
    v.meal = g('vMeal'); v.bowel = g('vBowel'); v.memo = g('vMemo');
    const ta = $('#vText'); if (ta) vText = ta.value.trim();
  }

  C.acts['vitals.mic'] = function (el) {
    const ta = $('#vText'); if (!ta) return;
    CareSpeech.toggle(el, (fin) => { if (!fin) return; ta.value = (ta.value + (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + fin).trim(); vText = ta.value; });
  };
  C.acts['vitals.parse'] = function () {
    collectForm();
    if (!vText) { C.toast('먼저 말하거나 글로 적어 주세요', 'err'); return; }
    const p = AI.parseVitalText(vText);
    applyParsed(p);
    C.render();
    const any = ['bpS', 'bpD', 'pulse', 'temp', 'glucose', 'spo2', 'weight', 'meal', 'bowel', 'sleep'].some(k => v[k] !== '' && v[k] !== null && v[k] !== undefined);
    C.toast(any ? '✨ 칸에 맞춰 정리했어요 — 확인 후 저장해 주세요' : '숫자를 찾지 못했어요. "혈압 130 85" 처럼 말해 보세요', any ? 'ok' : 'err');
  };
  C.acts['vitals.clear'] = function () { const rid = v.rid, date = v.date; v = blankV(); v.rid = rid; v.date = date; vText = ''; C.render(); };
  C.acts['vitals.save'] = function () {
    if (!C.need('writeVital')) return;
    collectForm();
    if (!v.rid) { C.toast('수급자를 골라 주세요', 'err'); return; }
    const rec = {
      id: C.uid('vit'), residentId: v.rid, date: v.date, time: nowHM(),
      bpS: n(v.bpS), bpD: n(v.bpD), pulse: n(v.pulse), temp: n(v.temp), glucose: n(v.glucose), spo2: n(v.spo2), weight: n(v.weight),
      meal: v.meal || '', bowel: v.bowel || '', sleep: v.sleep === '' ? null : n(v.sleep),
      memo: v.memo || '', staffId: C.currentUser().id, staffName: C.currentUser().name, upd: Date.now(), createdAt: Date.now(), demo: false
    };
    if (rec.bpS == null && rec.bpD == null && rec.pulse == null && rec.temp == null && rec.glucose == null && rec.spo2 == null && rec.weight == null && !rec.meal && !rec.bowel && rec.sleep == null && !rec.memo) {
      C.toast('기록할 내용이 없어요', 'err'); return;
    }
    C.state.vitals.push(rec); C.save();
    const keepRid = v.rid, keepDate = v.date;
    v = blankV(); v.rid = keepRid; v.date = keepDate; vText = '';
    C.render();
    C.toast('💾 바이탈을 저장했습니다', 'ok');
  };
  C.acts['vitals.del'] = function (el) {
    if (!C.need('writeVital')) return;
    const id = el.getAttribute('data-id');
    C.confirmBox('이 바이탈 기록을 삭제할까요?', '삭제', () => {
      C.state.vitals = C.state.vitals.filter(x => x.id !== id); C.tomb('vital', id);
      C.save(); C.render(); C.toast('삭제했습니다');
    }, true);
  };
  C.acts['vitals.printMonth'] = function () {
    const rid = v.rid;
    if (!rid) { C.toast('인쇄할 수급자를 먼저 골라 주세요', 'err'); return; }
    printVitalTable(rid);
  };

  function printVitalTable(rid) {
    const r = C.resident(rid); const org = C.state.org;
    const m = C.thisMonth();
    let list = C.vitalsOf(rid).filter(x => String(x.date || '').slice(0, 7) === m);
    if (!list.length) list = C.vitalsOf(rid).slice(0, 30);
    list = list.slice().sort((a, b) => String(a.date + (a.time || '')).localeCompare(String(b.date + (b.time || ''))));
    let rows = '';
    list.forEach(x => {
      const f = AI.vitalFlags(x).map(z => z.text).join(', ');
      rows += '<tr><td>' + esc(C.dotDate(x.date)) + ' ' + esc(x.time || '') + '</td><td>' + (x.bpS || x.bpD ? esc(x.bpS || '-') + '/' + esc(x.bpD || '-') : '—') + '</td><td>' + (x.pulse || '—') + '</td><td>' + (x.temp || '—') + '</td><td>' + (x.glucose || '—') + '</td><td>' + (x.spo2 || '—') + '</td><td>' + (x.meal || '—') + '</td><td>' + (x.bowel || '—') + '</td><td>' + (x.sleep === null || x.sleep === undefined || x.sleep === '' ? '—' : x.sleep + 'h') + '</td><td class="left">' + esc(x.memo || f || '') + '</td></tr>';
    });
    if (!rows) rows = '<tr><td colspan="10">기록이 없습니다</td></tr>';
    const h = C.sheet(
      C.printHead('바이탈 기록표', C.monthLabel(m) + ' · ' + C.residentName(rid), org.name)
      + '<div class="p-sec"><table class="p-table">'
      + '<tr><th>수급자</th><td>' + esc(r ? r.name : '') + '</td><th>등급</th><td>' + esc(r ? C.gradeLabel(r) : '') + '</td><th>생년월일</th><td>' + esc(r && r.birth ? r.birth : '—') + '</td></tr>'
      + '<tr><th>기간</th><td colspan="3">' + esc(C.monthLabel(m)) + '</td><th>작성자</th><td>' + esc(C.currentUser().name) + '</td></tr></table></div>'
      + '<div class="p-sec"><h4>측정 기록</h4><table class="p-table tight"><tr><th>일시</th><th>혈압</th><th>맥박</th><th>체온</th><th>혈당</th><th>산소</th><th>식사</th><th>배변</th><th>수면</th><th>메모</th></tr>' + rows + '</table></div>'
      + '<div class="p-legend">※ 혈압 140/90mmHg 이상, 맥박 100회 이상 또는 60회 미만, 체온 37.5℃ 이상은 주의 관찰이 필요합니다.</div>'
      + C.signBoxes('작성자', '확인')
      + C.printFoot('바이탈 기록표 · 1/1')
    );
    C.printDoc(h);
  }

  C.vitals = { vitalCard, chart, printVitalTable };
})();
