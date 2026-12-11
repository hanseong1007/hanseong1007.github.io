/* ============================================================
   설계사 보험 워크스페이스 — forms.js
   A4 인쇄물 HTML 만들기
   · 보장분석 리포트 · 실손 계산 요약 · 보험금 청구서 · 동의서/위임장
   ============================================================ */
(function (global) {
  'use strict';
  var IP = global.IP, D = IP.Data;
  var esc = IP.esc;

  function blank(v, w) {
    var s = v == null ? '' : String(v);
    if (!s.trim()) return '<span class="blank" style="min-width:' + (w || 70) + 'px"></span>';
    return esc(s);
  }
  function checkbox(on) { return '<span class="cb' + (on ? ' on' : '') + '">' + (on ? '✓' : '') + '</span>'; }
  function head(designer, right) {
    return '' +
      '<div class="sheet-head">' +
        '<div class="sh-left"><b>' + esc(designer.org || '보험설계 업무') + '</b>' +
          '<span>' + esc(designer.name || '') + (designer.license ? ' · ' + esc(designer.license) : '') + '</span></div>' +
        '<div class="sh-right">' + (designer.phone ? 'T. ' + esc(designer.phone) : '') +
          (designer.email ? '<br>' + esc(designer.email) : '') + (right || '') + '</div>' +
      '</div>';
  }
  function foot(designer, note) {
    return '<div class="sheet-foot">' +
      (note ? '<div>' + note + '</div>' : '') +
      '<div>' + esc(designer.org || '') + (designer.name ? ' · ' + esc(designer.name) : '') + (designer.phone ? ' · ' + esc(designer.phone) : '') + '</div>' +
      '</div>';
  }
  function signBlock(sig, dateStr, label) {
    return '<div class="sign-row">' +
      '<div class="sign-label">' + esc(label || '고객 확인') + ' (서명)</div>' +
      '<div class="sign-box">' + (sig ? '<img src="' + sig + '" alt="서명">' : '') + '</div>' +
      '<div class="sign-date">' + (dateStr ? esc(dateStr) : '20&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;.') + '</div>' +
    '</div>';
  }

  /* ---------- 1. 보장분석 리포트 ---------- */
  function coverReport(c, designer, opts) {
    opts = opts || {};
    var st = D.pillarStats(c);
    var age = D.insuranceAge(c.birth);
    var gen = (function () {
      var g = 0, p = null;
      c.policies.forEach(function (x) {
        if ((Number((x.covers || {}).silbi && (x.covers.silbi.amount != null ? x.covers.silbi.amount : x.covers.silbi)) || 0) > 0 || /실손|실비/.test(x.product || '')) {
          var gg = D.silbiGen(x.startDate); if (gg && (!g || gg > g)) { g = gg; p = x; }
        }
      });
      return { gen: g, policy: p };
    })();

    var groups = {};
    D.PILLARS.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });

    /* 두 단으로 나눠 A4 한 장에 담는다 */
    var blocks = Object.keys(D.GROUPS).map(function (gk) {
      var g = D.GROUPS[gk];
      var list = (groups[gk] || []).filter(function (p) { return !(opts.short && p.key === 'silbi'); });
      if (!list.length) return null;
      return { g: g, list: list };
    }).filter(Boolean);
    var totalRows = blocks.reduce(function (a, b) { return a + b.list.length + 1; }, 0);
    var cols = [[], []], acc = 0;
    blocks.forEach(function (b) {
      var n = b.list.length + 1;
      if (acc + n / 2 <= totalRows / 2) { cols[0].push(b); acc += n; }
      else cols[1].push(b);
    });

    function tableHtml(list) {
      var rows = list.map(function (b) {
        var head = '<tr class="grp"><td colspan="4">' + b.g.icon + ' ' + esc(b.g.name) + '</td></tr>';
        var inner = b.list.map(function (p) {
          var st2 = D.statusOf(c, p);
          var row = c.pillars[p.key] || {};
          var amt = Number(row.amount) || 0;
          return '<tr>' +
            '<td class="nm">' + esc(p.name) + '</td>' +
            '<td class="r">' + (p.key === 'silbi' ? (gen.gen ? gen.gen + '세대' : '미가입') : (p.key === 'drive' ? (row.count || 0) + '/3' : (amt ? IP.money(amt) : '—'))) + '</td>' +
            '<td class="r rec">' + (p.rec ? IP.money(p.rec) : (p.key === 'silbi' ? '자기부담' : '3개')) + '</td>' +
            '<td class="r"><span class="st ' + st2.k + '">' + st2.label + '</span></td>' +
          '</tr>';
        }).join('');
        return head + inner;
      }).join('');
      return '<table class="grid"><thead><tr><th>보장 항목</th><th class="r">가입</th><th class="r">권장</th><th class="r">판정</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }
    var body = '<div class="two-col">' + tableHtml(cols[0]) + tableHtml(cols[1]) + '</div>';

    var lacks = D.PILLARS.filter(function (p) {
      var s = D.statusOf(c, p);
      return s.k === 'none' || s.k === 'low';
    }).slice(0, 8);

    return '' +
    '<div class="sheet report">' +
      head(designer, '<div class="sh-doc">보장분석</div>') +
      '<div class="rep-title">' +
        '<h1>보장분석 리포트</h1>'
        + '<div class="rep-sub">' + esc(c.name) + ' 님 · ' + IP.todayStr().replace(/-/g, '.') + '</div>' +
      '</div>' +
      '<table class="info">' +
        '<tr><th>성명</th><td>' + blank(c.name) + '</td><th>생년월일</th><td>' + blank(c.birth) + (age ? ' (보험나이 ' + age.ins + '세)' : '') + '</td></tr>' +
        '<tr><th>연락처</th><td>' + blank(c.phone) + '</td><th>직업</th><td>' + blank(c.job) + '</td></tr>' +
        '<tr><th>가입 보험</th><td>' + c.policies.length + '건</td><th>월 보험료</th><td>' + (st.premium ? IP.won(st.premium) : '—') + '</td></tr>' +
      '</table>' +
      '<div class="kpis">' +
        '<div class="kpi"><b>' + st.ok + '</b><span>충족</span></div>' +
        '<div class="kpi low"><b>' + st.low + '</b><span>부족</span></div>' +
        '<div class="kpi none"><b>' + st.none + '</b><span>미가입</span></div>' +
        '<div class="kpi"><b>' + (gen.gen ? gen.gen + '세대' : '—') + '</b><span>실손 세대</span></div>' +
      '</div>' +
      '<h2 class="sec">보장 항목별 정리 <small>권장액은 일반적인 설계 기준이며 고객 상황에 맞게 조정하세요.</small></h2>' +
      body +
      (lacks.length ? '<div class="note-line"><b>우선 점검 항목</b> ' + lacks.map(function (p) { return esc(p.name) + '(' + D.statusOf(c, p).label + ')'; }).join(', ') + '</div>' : '') +
      '<h2 class="sec">상담 메모 · 다음 상담</h2>' +
      '<div class="memo-box">' + (c.memo ? esc(c.memo) : '') + '</div>' +
      '<div class="fine">' +
        '· 이 리포트는 입력한 증권 내용을 정리한 참고 자료입니다. 실제 보장 내용·지급 여부는 가입한 상품의 약관과 보험사 심사에 따릅니다.<br>' +
        '· 권장 보장액은 일반적인 기준으로, 가족력·소득·부채에 따라 달라집니다.' +
      '</div>' +
      signBlock(c.signature, opts.date, '고객 확인') +
      foot(designer, '') +
    '</div>';
  }

  /* ---------- 2. 실손 계산 요약 ---------- */
  function silbiReport(c, designer, inp, res, opts) {
    opts = opts || {};
    var gen = IP.Silbi.GENS.filter(function (g) { return g.key === inp.gen; })[0] || {};
    var hosp = IP.Silbi.HOSP.filter(function (h) { return h.key === inp.hospital; })[0] || {};
    var rows = res.rows.map(function (r) {
      return '<tr><td>' + esc(r.label) + '</td><td class="r">' + IP.won(r.base) + '</td><td class="r">' + IP.won(r.deduct) + '</td><td class="r b">' + IP.won(r.pay) + '</td>' +
        '<td class="sm">' + esc(r.note || '') + '</td></tr>';
    }).join('');
    return '' +
    '<div class="sheet silbi">' +
      head(designer, '<div class="sh-doc">실손 예상 지급액</div>') +
      '<div class="rep-title"><h1>실손의료비 예상 지급액</h1>' +
        '<div class="rep-sub">' + esc(c ? c.name : '고객') + ' 님 · ' + esc(gen.name || '') + ' (' + esc(gen.sub || '') + ') · ' + (inp.kind === 'out' ? '통원' : '입원') + (inp.kind === 'out' ? ' · ' + esc(hosp.name || '') : '') + '</div></div>' +
      '<table class="info">' +
        '<tr><th>급여 본인부담금</th><td class="r">' + IP.won(inp.covered) + '</td><th>비급여</th><td class="r">' + IP.won(inp.nonCovered) + '</td></tr>' +
        '<tr><th>3대 비급여</th><td class="r">' + IP.won((Number(inp.manual) || 0) + (Number(inp.injection) || 0) + (Number(inp.mri) || 0)) + '</td><th>중증(산정특례)</th><td>' + (inp.critical ? '해당' : '해당 없음') + '</td></tr>' +
      '</table>' +
      '<table class="grid calc">' +
        '<thead><tr><th>구분</th><th class="r">청구 금액</th><th class="r">자기부담금</th><th class="r">지급 예상</th><th>산식·비고</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
        '<tfoot><tr><td>합계</td><td class="r">' + IP.won(res.base) + '</td><td class="r">' + IP.won(res.deduct) + '</td><td class="r b">' + IP.won(res.pay) + '</td><td class="sm">보상률 ' + res.rate + '%</td></tr></tfoot>' +
      '</table>' +
      (res.notes.length ? '<ul class="notes">' + res.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '') +
      (res.caps.length ? '<div class="caps"><b>한도·기준</b> ' + res.caps.map(esc).join(' · ') + '</div>' : '') +
      (function () {
        var rows = IP.Silbi.GENS.map(function (g) {
          var i2 = Object.assign({}, inp, { gen: g.key });
          var rr = IP.Silbi.calc(i2);
          return '<tr' + (String(g.key) === String(inp.gen) ? ' class="on"' : '') + '>' +
            '<td>' + esc(g.name) + '</td><td class="sm">' + esc(g.sub) + '</td>' +
            '<td class="r b">' + IP.won(rr.pay) + '</td><td class="r">' + IP.won(rr.deduct) + '</td></tr>';
        }).join('');
        return '<h2 class="sec">같은 진료비의 세대별 비교</h2>' +
          '<table class="grid"><thead><tr><th>세대</th><th>가입 시기</th><th class="r">지급 예상</th><th class="r">자기부담</th></tr></thead><tbody>' + rows + '</tbody></table>';
      })() +
      '<div class="fine">· 예상 금액은 표준약관 구조로 계산한 참고값입니다. 실제 지급액은 보험사 심사, 본인부담상한제, 상급병실료 차액, 부담보·면책 조항에 따라 달라질 수 있습니다.</div>' +
      signBlock(c && c.signature, opts.date, '고객 안내 확인') +
      foot(designer, '') +
    '</div>';
  }

  /* ---------- 3. 보험금 청구서 ---------- */
  function claimForm(c, cl, insurer, designer, opts) {
    opts = opts || {};
    var typeName = (D.CLAIM_TYPES.filter(function (t) { return t.key === cl.type; })[0] || {}).name || '보험금';
    var docs = (D.CLAIM_TYPES.filter(function (t) { return t.key === cl.type; })[0] || {}).docs || [];
    var pol = (c.policies || []).filter(function (p) { return p.insurer && (p.insurer.indexOf(insurer.name) >= 0 || insurer.name.indexOf(p.insurer) >= 0); });
    var policyNo = pol.map(function (p) { return p.policyNo; }).filter(Boolean).join(' / ');
    var product = pol.map(function (p) { return p.product; }).filter(Boolean).join(' / ');
    return '' +
    '<div class="sheet claim">' +
      '<div class="claim-top">' +
        '<div class="ins-logo" style="border-color:' + insurer.tone + ';color:' + insurer.tone + '">' + esc(insurer.name) + '</div>' +
        '<div class="claim-title"><h1>보험금 청구서</h1><p>' + esc(insurer.name) + ' (' + esc(insurer.kind) + ') · ' + esc(typeName) + '</p></div>' +
        '<div class="claim-no"><div>접수번호</div><div class="box"></div><div>접수일자</div><div class="box"></div></div>' +
      '</div>' +
      '<table class="info tight">' +
        '<tr><th>계약자</th><td>' + blank(c.name) + '</td><th>피보험자</th><td>' + blank(cl.insuredName || c.name) + '</td></tr>' +
        '<tr><th>피보험자 생년월일</th><td class="nw">' + blank(cl.insuredBirth || c.birth) + '</td><th>연락처</th><td class="nw">' + blank(c.phone) + '</td></tr>' +
        '<tr><th>수익자</th><td>' + blank(cl.beneficiary || c.name) + '</td><th>계약자와의 관계</th><td>' + blank(cl.relation || '본인') + '</td></tr>' +
        '<tr><th>주소</th><td colspan="3">' + blank(c.address) + '</td></tr>' +
        '<tr><th>증권번호</th><td>' + blank(policyNo) + '</td><th>상품명</th><td>' + blank(product) + '</td></tr>' +
      '</table>' +
      '<h2 class="sec">청구 내용</h2>' +
      '<table class="info tight">' +
        '<tr><th>청구 종류</th><td>' + esc(typeName) + '</td><th>사고 구분</th><td>' + esc(cl.cause === '상해' ? '상해' : '질병') + '</td></tr>' +
        '<tr><th>사고·발병일</th><td>' + blank(cl.accidentAt) + '</td><th>진단명</th><td>' + blank(cl.dx) + '</td></tr>' +
        '<tr><th>진료기간</th><td class="nw">' + blank(cl.from) + ' ~ ' + blank(cl.to) + '</td><th>진료일수</th><td>' + (cl.days ? cl.days + '일' : blank('')) + '</td></tr>' +
        '<tr><th>의료기관</th><td>' + blank(cl.hospital) + '</td><th>종별</th><td>' + esc((IP.Silbi.HOSP.filter(function (h) { return h.key === cl.hospitalType; })[0] || {}).name || '') + '</td></tr>' +
        '<tr><th>청구 금액</th><td>' + (cl.amount ? IP.won(cl.amount) : blank('')) + '</td><th>본인 부담</th><td>' + (cl.paid ? IP.won(cl.paid) : blank('')) + '</td></tr>' +
        '<tr><th>지급 계좌</th><td class="nw">' + blank(cl.bank) + ' ' + blank(cl.account) + '</td><th>예금주</th><td>' + blank(cl.holder || c.name) + '</td></tr>' +
      '</table>' +
      (cl.memo ? '<div class="claim-memo"><b>추가 기재사항</b><br>' + esc(cl.memo).replace(/\n/g, '<br>') + '</div>' : '') +
      '<h2 class="sec">첨부 서류</h2>' +
      '<div class="docs">' + docs.map(function (d) { return '<span>' + checkbox(false) + ' ' + esc(d) + '</span>'; }).join('') + '</div>' +
      '<h2 class="sec">개인(신용)정보 수집·이용 동의</h2>' +
      '<p class="consent-text">본인은 보험금 지급 심사 및 보험계약 관리 목적으로 개인(신용)정보 및 의료정보를 ' + esc(insurer.name) + '이(가) 수집·이용하는 데 동의합니다. 위 정보는 목적 달성 후 관련 법령에 따라 보관·파기됩니다.</p>' +
      '<div class="agree-row"><span>' + checkbox(true) + ' 동의함</span><span class="date-line">20&nbsp;&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.</span><span class="name-line">청구인(서명) ' + blank(c.name, 90) + '</span></div>' +
      (cl.signature ? '<div class="sig-img"><img src="' + cl.signature + '" alt="서명"></div>' : '') +
      '<h2 class="sec">보험금 청구 안내</h2>' +
      '<ul class="notes">' +
        '<li>청구서와 첨부 서류를 준비해 해당 보험사 <b>앱·팩스·우편</b>으로 접수하세요. 접수번호를 받아 두면 진행을 확인할 수 있습니다.</li>' +
        '<li>진단서·소견서에는 <b>진단명과 질병분류코드</b>가 있어야 하며, 실손은 진료비 세부내역서가 필요합니다.</li>' +
        '<li>서류를 접수하면 보통 <b>3영업일 이내</b> 지급 여부를 안내받습니다. 조사가 필요하면 30영업일 이내에 지급 예정일을 통지합니다.</li>' +
        '<li>실제 지급액은 가입한 상품의 약관과 보험사 심사 결과에 따릅니다.</li>' +
      '</ul>' +
      '<div class="fine">· 본 서식은 실무에서 쓰는 표준 항목을 담은 양식입니다. 보험사마다 서식과 요구 서류가 다를 수 있으므로 접수 전 해당 보험사 양식과 안내를 확인하세요.</div>' +
      foot(designer, '<div class="claim-foot-ins">' + esc(insurer.name) + ' 귀중</div>') +
    '</div>';
  }

  /* ---------- 4. 진료기록 동의서 + 위임장 ---------- */
  function consentForm(c, cl, cs, designer, opts) {
    opts = opts || {};
    var scopes = ['진료기록부', '검사기록지', '영상자료(CT·MRI·X-ray)', '수술기록지', '처방전', '간호기록지', '진단서 사본'];
    var picked = cs.scope || [];
    return '' +
    '<div class="sheet consent">' +
      head(designer, '<div class="sh-doc">진료기록 열람·사본발급</div>') +
      '<div class="rep-title"><h1>진료기록 열람 및 사본발급 동의서</h1>' +
        '<div class="rep-sub">의료법 시행규칙 별지 서식의 항목을 따른 실무용 양식</div></div>' +
      '<h2 class="sec">1. 환자(정보주체)</h2>' +
      '<table class="info tight">' +
        '<tr><th>성명</th><td>' + blank(c.name) + '</td><th>생년월일</th><td>' + blank(c.birth) + '</td></tr>' +
        '<tr><th>연락처</th><td class="nw">' + blank(c.phone) + '</td><th>주민등록번호</th><td>' + blank('', 130) + '</td></tr>' +
        '<tr><th>주소</th><td colspan="3">' + blank(c.address) + '</td></tr>' +
      '</table>' +
      '<h2 class="sec">2. 열람·발급 대상</h2>' +
      '<table class="info tight">' +
        '<tr><th>의료기관</th><td colspan="3">' + blank(cs.hospital || cl.hospital) + '</td></tr>' +
        '<tr><th>진료기간</th><td class="nw">' + blank(cl.from) + ' ~ ' + blank(cl.to) + '</td><th>진단명</th><td>' + blank(cl.dx) + '</td></tr>' +
      '</table>' +
      '<div class="scope-grid">' + scopes.map(function (s) {
        return '<span>' + checkbox(picked.indexOf(s) >= 0) + ' ' + esc(s) + '</span>';
      }).join('') + '</div>' +
      '<h2 class="sec">3. 동의 내용</h2>' +
      '<p class="consent-text">본인은 위 의료기관에서 위 진료기간 동안 받은 진료기록의 열람 및 사본 발급에 동의하며, 아래 대리인에게 그 열람·수령을 위임합니다. 열람 목적은 <b>' + esc(cs.purpose || '보험금 청구') + '</b>이며, 발급받은 기록은 해당 목적 외에는 사용하지 않습니다.</p>' +
      '<h2 class="sec">4. 대리인(위임받는 사람)</h2>' +
      '<table class="info tight">' +
        '<tr><th>성명</th><td>' + blank(cs.delegateName || designer.name) + '</td><th>관계</th><td>' + blank(cs.delegateRel || '보험설계사') + '</td></tr>' +
        '<tr><th>연락처</th><td>' + blank(designer.phone) + '</td><th>소속</th><td>' + blank(designer.org) + '</td></tr>' +
        '<tr><th>주민등록번호</th><td colspan="3">' + blank('', 130) + '</td></tr>' +
      '</table>' +
      '<h2 class="sec">5. 유의사항</h2>' +
      '<ul class="notes">' +
        '<li>방문 시 <b>환자 신분증</b>과 <b>대리인 신분증</b>을 지참하세요. 의료기관에 따라 가족관계증명서를 요구하기도 합니다.</li>' +
        '<li>사본 발급 수수료는 의료기관이 정한 금액이며, 발급 전에 안내받을 수 있습니다.</li>' +
        '<li>발급받은 진료기록은 <b>보험금 청구 목적</b>에만 사용하고, 목적 달성 후에는 안전하게 파기하세요.</li>' +
        '<li>의료기관이 자체 양식을 요구하면 그 양식에 이 내용을 옮겨 적어도 같은 효력이 있습니다.</li>' +
      '</ul>' +
      '<div class="legal">' +
        '「의료법」 제21조 및 같은 법 시행규칙에 따라 환자는 진료기록의 열람·사본 발급을 요청할 수 있으며, 의료기관은 정당한 사유 없이 거부할 수 없습니다. 다만 다른 사람의 생명·신체를 해칠 우려가 있거나, 수사·재판 등 법령상 제한이 있는 경우는 예외입니다.' +
      '</div>' +
      '<div class="two-sign">' +
        '<div>' + signBlock(c.signature, cs.date || opts.date, '환자(정보주체)') + '</div>' +
      '</div>' +
      '<div class="fine">· 의료기관마다 자체 양식을 요구하는 경우가 있습니다. 방문 전 발급 절차·수수료·필요 서류를 확인하세요.</div>' +
      foot(designer, '') +
    '</div>' +

    '<div class="sheet consent">' +
      head(designer, '<div class="sh-doc">위임장</div>') +
      '<div class="rep-title"><h1>위임장</h1>' +
        '<div class="rep-sub">진료기록 열람·사본 발급 및 수령</div></div>' +
      '<table class="info tight">' +
        '<tr><th>위임인</th><td>' + blank(c.name) + ' (' + blank(c.birth) + ')</td></tr>' +
        '<tr><th>주소</th><td>' + blank(c.address) + '</td></tr>' +
        '<tr><th>수임인</th><td>' + blank(cs.delegateName || designer.name) + ' (' + blank(cs.delegateRel || '보험설계사') + ')</td></tr>' +
        '<tr><th>수임인 연락처</th><td>' + blank(designer.phone) + '</td></tr>' +
        '<tr><th>위임 기간</th><td>작성일로부터 위임 목적 달성 시까지</td></tr>' +
      '</table>' +
      '<h2 class="sec">위임 사항</h2>' +
      '<ol class="delegate">' +
        '<li>' + blank(cs.hospital || cl.hospital) + '에서 ' + blank(cl.from) + ' ~ ' + blank(cl.to) + ' 진료분의 진료기록 열람 및 사본 발급 신청</li>' +
        '<li>발급된 진료기록 사본의 수령</li>' +
        '<li>위 업무에 필요한 서류의 제출 및 확인</li>' +
      '</ol>' +
      '<p class="consent-text">본인은 위 사항을 ' + blank(cs.delegateName || designer.name) + '에게 위임하며, 위임 범위 내의 행위를 본인의 행위로 인정합니다. 위임 목적은 <b>' + esc(cs.purpose || '보험금 청구') + '</b>입니다.</p>' +
      '<h2 class="sec">첨부 서류</h2>' +
      '<div class="docs">' + ['위임인(환자) 신분증 사본', '수임인(대리인) 신분증 사본', '진료기록 열람·사본발급 동의서', '가족관계증명서(필요 시)'].map(function (d) { return '<span>' + checkbox(false) + ' ' + esc(d) + '</span>'; }).join('') + '</div>' +
      '<div class="today">' + (cs.date ? esc(cs.date) : '20&nbsp;&nbsp;&nbsp;&nbsp;년&nbsp;&nbsp;&nbsp;&nbsp;월&nbsp;&nbsp;&nbsp;&nbsp;일') + '</div>' +
      '<div class="sign-line">' +
        '<div>위임인 <span class="long-line">' + blank(c.name, 140) + '</span> (인)</div>' +
        '<div>수임인 <span class="long-line">' + blank(cs.delegateName || designer.name, 140) + '</span> (인)</div>' +
      '</div>' +
      (c.signature ? '<div class="sig-img right"><img src="' + c.signature + '" alt="서명"></div>' : '') +
      foot(designer, '') +
    '</div>';
  }

  /* ---------- 5. 심평원 고지 검토 요약 ---------- */
  function hiraReport(c, designer, cls, records, base) {
    var qs = IP.Hira.QUESTIONS.map(function (q, i) {
      var a = (cls.answers && cls.answers[q.key]) || 'no';
      var ids = (cls.hits && cls.hits[q.key]) || [];
      var list = ids.map(function (id) {
        var r = records.filter(function (x) { return x.id === id; })[0];
        return r ? IP.Hira.labelOf(r) : '';
      }).filter(Boolean);
      return '<tr><td class="q-num">' + (i + 1) + '</td><td>' + esc(q.text) + '</td>' +
        '<td class="q-ans ' + (a === 'yes' ? 'yes' : a === 'no' ? 'no' : 'unk') + '">' + (a === 'yes' ? '해당' : a === 'no' ? '해당 없음' : '확인 필요') + '</td></tr>' +
        (list.length ? '<tr><td></td><td colspan="2" class="sm">· ' + list.slice(0, 6).map(esc).join('<br>· ') + (list.length > 6 ? '<br>· 외 ' + (list.length - 6) + '건' : '') + '</td></tr>' : '');
    }).join('');
    return '' +
    '<div class="sheet hira">' +
      head(designer, '<div class="sh-doc">심평원 진료내역 검토</div>') +
      '<div class="rep-title"><h1>진료내역 고지대상 검토 요약</h1>' +
        '<div class="rep-sub">' + esc(c ? c.name : '') + ' 님 · 기준일 ' + esc(base || '') + '</div></div>' +
      '<table class="info tight">' +
        '<tr><th>통원</th><td>' + cls.stats.out + '건</td><th>입원</th><td>' + cls.stats.in + '건</td></tr>' +
        '<tr><th>수술</th><td>' + cls.stats.surgery + '건</td><th>투약</th><td>' + cls.stats.medDays + '일</td></tr>' +
        '<tr><th>재검사</th><td>' + cls.stats.recheck + '건</td><th>확인 기록</th><td>' + records.length + '건</td></tr>' +
      '</table>' +
      '<h2 class="sec">표준 청약서 질문별 판정 <small>3개월 · 1년 · 5년</small></h2>' +
      '<table class="grid q-table"><thead><tr><th style="width:22px">#</th><th>질문</th><th style="width:64px">판정</th></tr></thead><tbody>' + qs + '</tbody></table>' +
      '<div class="fine">· 이 요약은 심평원 진료내역에서 확인되는 기록만으로 판정한 참고 자료입니다. 청약서 문구·상품별 기간이 다를 수 있으므로 실제 청약 전 보험사 심사 기준을 확인하세요.<br>' +
        '· “계속하여 7일 이상 치료”는 같은 원인으로 실제 치료받은 날을, “30일 이상 투약”은 실제 복용 일수를 기준으로 봅니다.</div>' +
      signBlock(c && c.signature, cls.base, '고객 확인') +
      foot(designer, '') +
    '</div>';
  }

  IP.Forms = { coverReport: coverReport, silbiReport: silbiReport, claimForm: claimForm, consentForm: consentForm, hiraReport: hiraReport, blank: blank, checkbox: checkbox };
})(window);
