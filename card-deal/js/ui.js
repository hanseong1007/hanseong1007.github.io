/* ============================================================
   카드할인 최저가 — ui.js
   화면 그리기 · 입력 폼 · 조합 순위 · 설정
   ============================================================ */
(function (global) {
  'use strict';
  var CD = global.CD, D = CD.Data, I = CD.Import;
  var esc = CD.esc, won = CD.won, n = CD.num;

  var VIEWS = ['home', 'products', 'cards', 'calc', 'set'];

  function el(id) { return document.getElementById(id); }
  function setHTML(id, html) { var e = el(id); if (e) e.innerHTML = html; }
  function state() { return CD.Store.state; }

  var UI = {
    view: 'home',
    detailPid: '',
    detailAll: false,
    calcRows: [],
    _pre: null,

    /* ---------------- 시작 ---------------- */
    init() {
      var ui = CD.readJSON(CD.LS.ui, null) || {};
      this.view = VIEWS.indexOf(ui.view) >= 0 ? ui.view : 'home';
      if (!this.calcRows.length) this.calcRows = [newCalcRow('A'), newCalcRow('B')];
      this.bind();
      try { if (global.CD.Search && CD.Search.init) CD.Search.init(); } catch (e) { console.warn('search', e); }
      this.go(this.view, true);
      this.renderAll();
    },

    bind() {
      var self = this;
      el('tabs').addEventListener('click', function (e) {
        var b = e.target.closest('[data-go]');
        if (b) self.go(b.getAttribute('data-go'));
      });
      el('btnSync').onclick = function () { self.openSync(); };
      el('btnLockNow').onclick = function () { self.lockNow(); };

      document.addEventListener('click', function (e) {
        var go = e.target.closest('[data-go]');
        if (go && !go.closest('#tabs')) { self.go(go.getAttribute('data-go')); return; }
        var b = e.target.closest('[data-act]');
        if (!b) return;
        var act = b.getAttribute('data-act');
        var id = b.getAttribute('data-id') || '';
        self.onAct(act, id, b, e);
      });

      document.addEventListener('input', function (e) {
        var t = e.target;
        if (t.getAttribute && t.getAttribute('data-c')) {
          self.calcInput(t);
          return;
        }
        var f = t.closest ? t.closest('form[data-form="offer"]') : null;
        if (f) self.offerPreviewSoon(f);
      });
      document.addEventListener('change', function (e) {
        var t = e.target;
        if (t.getAttribute && t.getAttribute('data-c')) self.calcInput(t);
        if (t.id === 'ocrFile' && t.files && t.files[0]) {
          var file = t.files[0];
          t.value = '';
          self.handleOcr(file);
        }
        if (t.id === 'restoreFile' && t.files && t.files[0]) {
          var f2 = t.files[0];
          t.value = '';
          self.handleRestoreFile(f2);
        }
      });

      document.addEventListener('submit', function (e) {
        var f = e.target;
        if (!f || !f.getAttribute || !f.getAttribute('data-form')) return;
        e.preventDefault();
        self.onSubmit(f);
      });
    },

    go(view, silent) {
      if (VIEWS.indexOf(view) < 0) view = 'home';
      this.view = view;
      VIEWS.forEach(function (v) {
        var s = el('v-' + v);
        if (s) s.hidden = v !== view;
      });
      CD.$$('#tabs button').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-go') === view);
      });
      var ui = CD.readJSON(CD.LS.ui, {}) || {};
      ui.view = view;
      CD.writeJSON(CD.LS.ui, ui);
      if (!silent && view === 'calc') this.renderCalc();
      if (window.scrollTo) window.scrollTo(0, 0);
    },

    renderAll() {
      if (!CD.Store.state) return;
      this.renderHome();
      this.renderProducts();
      this.renderCards();
      this.renderCalc();
      this.renderSettings();
      try { if (CD.Search) { CD.Search.setCardLine(); CD.Search.render(); } } catch (e) {}
      if (this.detailPid && document.querySelector('#modalRoot .backdrop')) this.refreshDetail();
    },

    toast(msg, ms) {
      var t = el('toast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(this._tt);
      this._tt = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
    },

    syncBadge(text) {
      var b = el('syncBadge');
      if (!b) return;
      if (text) { b.textContent = text; return; }
      var inf = CD.Sync.info();
      b.textContent = inf.url ? '구글 시트와 암호문으로 동기화 중' : '내 카드로 계산한 실제 결제금액';
    },

    lockNow() {
      if (!CD.Store.lockRec) { this.toast('먼저 설정에서 PIN 을 정해 주세요'); this.go('set'); return; }
      location.reload();
    },

    /* ---------------- 시트 ---------------- */
    sheet(html) {
      var root = el('modalRoot');
      root.innerHTML = '<div class="backdrop" data-bd="1"><div class="sheet" role="dialog" aria-modal="true">' +
        '<div class="grab"></div>' + html + '</div></div>';
      var bd = root.querySelector('.backdrop');
      bd.addEventListener('click', function (e) {
        if (e.target === bd) UI.closeSheet();
      });
      var first = root.querySelector('input,textarea,select');
      if (first && window.matchMedia && window.matchMedia('(min-width:640px)').matches) {
        setTimeout(function () { try { first.focus(); } catch (e) {} }, 120);
      }
      return root;
    },
    closeSheet() {
      this.detailPid = '';
      this.detailAll = false;
      var root = el('modalRoot');
      if (root) root.innerHTML = '';
    },
    sheetOpen() { return !!document.querySelector('#modalRoot .backdrop'); },

    /* ---------------- 홈 ---------------- */
    renderHome() {
      var s = state();
      if (!s) return;
      var st = D.stats(s);
      setHTML('hSaved', CD.fmtNum(st.saved) + '<small>원</small>');
      setHTML('hGoals', st.goals + '개');
      setHTML('hProducts', st.products + '개');

      var empty = !s.cards.length && !s.products.length;
      var hero = document.querySelector('#v-home > #homePanel > .hero');
      if (hero) hero.hidden = empty;
      if (empty) {
        setHTML('homeWelcome',
          '<div class="card" style="border:1px solid #cdd9f6">' +
          '<div class="card-head"><h2>👋 이렇게 쓰면 돼요</h2></div>' +
          '<p class="muted" style="font-size:13px;line-height:1.75">위 검색창에 <b>상품 이름만</b> 적으면 인터넷에서 실제로 파는 곳을 찾아와요. ' +
          '어느 몰에서 <b>내 카드</b>로 사야 실제 결제금액이 가장 낮은지 계산해 줄게요.</p>' +
          '<ol class="steps" style="margin-top:10px">' +
          '<li>검색창에 <b>삼성 노트북</b>처럼 적기</li>' +
          '<li><b>내 카드</b>를 넣으면 할인·한도까지 계산해 <b>실결제 최저가</b>로 줄을 세워요</li>' +
          '<li>마음에 드는 건 <b>바로가기 ↗</b>로 사고, <b>비교함</b>에 담아 두고 봐요</li>' +
          '</ol>' +
          '<button class="btn gold big" type="button" data-act="sample" style="margin-top:12px">✨ 예시로 먼저 해 보기</button>' +
          '<button class="btn primary big" type="button" data-act="add-card" style="margin-top:8px">💳 내 카드 넣기</button>' +
          '<p class="tiny" style="margin-top:10px">예시는 카드 3장(신한·삼성·국민)이에요. 언제든 지울 수 있습니다.</p>' +
          '</div>');
      } else {
        setHTML('homeWelcome', '');
      }

      var goals = D.goalProducts(s);
      if (goals.length) {
        setHTML('homeGoals',
          '<div class="card"><div class="card-head"><h2>🎯 목표가 달성</h2><button class="more" data-go="products">전체 보기 ›</button></div>' +
          goals.slice(0, 3).map(function (g) { return productCard(g.product); }).join('') + '</div>');
      } else {
        setHTML('homeGoals', '');
      }

      var recent = D.recentProducts(s, 3);
      if (recent.length) {
        setHTML('homeProducts',
          '<div class="card"><div class="card-head"><h2>🛒 비교 중인 상품</h2><button class="more" data-go="products">전체 보기 ›</button></div>' +
          recent.map(function (p) { return productCard(p); }).join('') + '</div>');
      } else if (!empty) {
        setHTML('homeProducts',
          '<div class="card"><div class="card-head"><h2>🛒 비교 중인 상품</h2></div>' +
          '<div class="empty">아직 상품이 없어요.<br>상품을 넣으면 카드 조합별 최저가를 찾아 드려요.<br><br>' +
          '<button class="btn primary" type="button" data-act="add-product">＋ 첫 상품 넣기</button></div></div>');
      } else {
        setHTML('homeProducts', '');
      }

      var buys = D.recentPurchases(s, 4);
      if (buys.length) {
        setHTML('homeBuys',
          '<div class="card"><div class="card-head"><h2>🧾 산 기록</h2><span class="more">모두 ' + won(st.saved) + ' 아꼈어요</span></div>' +
          buys.map(function (b) {
            return '<div class="combo"><div class="rk">✓</div><div class="body">' +
              '<div class="s">' + esc(b.name || '상품') + '</div>' +
              '<div class="d">' + esc(b.store || '') + ' · ' + esc(b.card || '') + ' · ' + CD.ago(b.at) + '</div></div>' +
              '<div class="amt"><b>' + won(b.price) + '</b><span class="off">' + (n(b.saved) ? '−' + CD.fmtNum(b.saved) + '원' : '') + '</span></div></div>';
          }).join('') + '</div>');
      } else {
        setHTML('homeBuys', '');
      }
    },

    /* ---------------- 상품 ---------------- */
    renderProducts() {
      var s = state();
      if (!s) return;
      var list = (s.products || []).slice().sort(function (a, b) { return (n(b.upd) || 0) - (n(a.upd) || 0); });
      if (!list.length) {
        setHTML('productList', '<div class="card"><div class="empty">비교할 상품이 없어요.<br>상품을 넣고 판매처를 2~3곳 적으면 가장 싼 조합을 찾아 드려요.</div></div>');
        return;
      }
      setHTML('productList', list.map(function (p) { return productCard(p); }).join(''));
    },

    /* ---------------- 카드 ---------------- */
    renderCards() {
      var s = state();
      if (!s) return;
      if (!s.cards.length) {
        setHTML('cardList', '<div class="empty">카드를 넣으면 그 카드의 할인·적립과 한도까지 계산해요.<br><br>' +
          '<button class="btn primary sm" type="button" data-act="add-card">＋ 첫 카드 넣기</button></div>');
      } else {
        setHTML('cardList', s.cards.map(cardBlock).join(''));
      }
      if (!s.memberships.length) {
        setHTML('memList', '<div class="empty">쿠팡 와우·네이버플러스처럼 무료배송이나 추가 적립이 있으면 넣어 두세요.</div>');
      } else {
        setHTML('memList', s.memberships.map(function (m) {
          return '<button class="mem" type="button" data-act="edit-mem" data-id="' + esc(m.id) + '">' +
            '<div class="ico">' + (m.freeShipping ? '🚚' : '🎟️') + '</div>' +
            '<div class="b"><b>' + esc(m.name || '멤버십') + '</b>' +
            '<span>' + esc(m.store || '쇼핑몰 미지정') + ' · ' + (n(m.extraRate) ? n(m.extraRate) + '% 추가 적립' : '추가 적립 없음') +
            (n(m.monthlyFee) ? ' · 월 ' + won(m.monthlyFee) : '') + (m.active === false ? ' · 꺼 둠' : '') + '</span></div>' +
            '<div class="r">›</div></button>';
        }).join(''));
      }
    },

    /* ---------------- 계산기 ---------------- */
    renderCalc() {
      var s = state();
      if (!s) return;
      if (!this.calcRows.length) this.calcRows = [newCalcRow('A'), newCalcRow('B')];
      var cards = (s.cards || []).filter(function (c) { return c.active !== false; });
      var self = this;
      setHTML('calcRows', this.calcRows.map(function (r, i) {
        var opts = '<option value="">카드 없이</option>' + cards.map(function (c) {
          return '<option value="' + esc(c.id) + '"' + (r.cardId === c.id ? ' selected' : '') + '>' + esc(D.cardTitle(c)) + '</option>';
        }).join('');
        return '<div class="crow' + (i === 0 ? ' first' : '') + '">' +
          '<div class="crhead"><span class="lbl">' + esc(r.label) + '</span>' +
          (self.calcRows.length > 1 ? '<button class="rm" type="button" data-act="calc-del" data-id="' + i + '">빼기 ✕</button>' : '') + '</div>' +
          '<div class="grid">' +
          calcField('가격(원)', 'price', i, r.price) +
          calcField('배송비(원)', 'ship', i, r.ship) +
          calcField('할인 %', 'couponPct', i, r.couponPct) +
          calcField('정액 할인(원)', 'couponAmt', i, r.couponAmt) +
          calcField('적립 %', 'pointPct', i, r.pointPct) +
          calcField('적립액(원)', 'pointAmt', i, r.pointAmt) +
          '</div>' +
          '<div style="margin-top:7px"><label class="tiny">카드</label><select data-c="cardId" data-i="' + i + '">' + opts + '</select></div>' +
          '</div>';
      }).join(''));
      this.renderCalcResult();
    },

    calcInput(t) {
      var i = Number(t.getAttribute('data-i'));
      var key = t.getAttribute('data-c');
      var row = this.calcRows[i];
      if (!row || !key) return;
      row[key] = key === 'cardId' ? t.value : CD.num(t.value);
      this.renderCalcResult();
    },

    calcResultRows() {
      var s = state();
      var self = this;
      return this.calcRows.map(function (r) {
        var card = r.cardId ? D.cardOf(s, r.cardId) : null;
        var offer = { id: 'calc', store: '', price: r.price, ship: r.ship, couponAmt: r.couponAmt, couponPct: r.couponPct, pointAmt: r.pointAmt, pointPct: r.pointPct, cardPromos: [] };
        var q = D.quote(s, offer, card);
        return Object.assign({ label: r.label, row: r }, q);
      }).filter(function (x) { return n(x.price) > 0; });
    },

    renderCalcResult() {
      var rows = this.calcResultRows();
      if (!rows.length) {
        setHTML('calcResult', '<div class="card"><div class="empty">가격을 넣으면 체감가가 바로 나와요.</div></div>');
        return;
      }
      rows.sort(function (a, b) { return a.final - b.final; });
      setHTML('calcResult',
        '<div class="card"><div class="card-head"><h2>계산 결과</h2><span class="more">' + rows.length + '가지 조건</span></div>' +
        rows.map(function (r, i) {
          return '<div class="combo' + (i === 0 && rows.length > 1 ? ' best' : '') + '">' +
            '<div class="rk">' + (i === 0 && rows.length > 1 ? '🏆' : esc(r.label)) + '</div>' +
            '<div class="body"><div class="s">' + esc(r.label) + ' · ' + esc(r.cardName) + '</div>' +
            '<div class="d">판매가 ' + won(r.price) + (r.ship ? ' + 배송 ' + won(r.ship) : '') +
            (r.coupon ? ' − 몰 ' + won(r.coupon) : '') + (r.cardCash ? ' − 카드 ' + won(r.cardCash) : '') +
            (r.pointsValue ? ' − 적립 ' + won(r.pointsValue) : '') + '</div></div>' +
            '<div class="amt"><b>' + won(r.final) + '</b><span>체감가</span></div></div>';
        }).join('') +
        '<p class="tiny" style="margin-top:10px">실결제(청구액)와 적립을 함께 본 금액이에요. 카드를 고르면 그 카드의 이번 달 남은 한도까지 반영합니다.</p>' +
        '</div>');
    },

    /* ---------------- 설정 ---------------- */
    renderSettings() {
      var s = state();
      if (!s) return;
      var inf = CD.Sync.info();
      var lockOn = !!CD.Store.lockRec;
      var key = I.getKey();
      var nv = { id: String((s.settings && s.settings.naverId) || ''), sec: String((s.settings && s.settings.naverSecret) || '') };
      var st = D.stats(s);
      var html = '';

      html += '<div class="card"><div class="card-head"><h2>🔒 잠금</h2>' +
        '<span class="badge ' + (lockOn ? 'hot' : '') + '">' + (lockOn ? 'PIN 켜짐' : '꺼짐') + '</span></div>' +
        '<div class="set-item"><div class="si">' + (lockOn ? '🔐' : '🔓') + '</div><div class="st"><b>' +
        (lockOn ? '앱을 열 때 PIN 을 물어봐요' : 'PIN 잠금이 꺼져 있어요') + '</b><span>' +
        (lockOn ? '자료는 그대로 AES-256-GCM 으로 암호화되어 있어요' : 'PIN 을 정하면 폰을 남이 봐도 열리지 않아요') + '</span></div></div>' +
        '<div class="row" style="margin-top:10px">' +
        (lockOn
          ? '<button class="btn sm" type="button" data-act="pin-change">PIN 바꾸기</button><button class="btn sm" type="button" data-act="pin-off">잠금 해제</button><button class="btn sm primary" type="button" data-act="lock-now">지금 잠그기</button>'
          : '<button class="btn sm primary" type="button" data-act="pin-set">PIN 정하기</button>') +
        '</div></div>';

      html += '<div class="card"><div class="card-head"><h2>☁️ 구글 시트 백업·동기화</h2>' +
        '<span class="badge ' + (inf.url ? 'save' : '') + '">' + (inf.url ? (inf.rev ? 'rev ' + inf.rev : '연결됨') : '연결 안 됨') + '</span></div>' +
        '<div class="set-item"><div class="si">☁️</div><div class="st"><b>' +
        (inf.url ? '암호문만 올라가요' : '여러 기기에서 같은 자료로 쓰기') + '</b><span>' +
        (inf.url ? (inf.at ? CD.ago(inf.at) + ' 동기화 · ' : '') + '열쇠는 이 기기에만 있어요' : '구글 시트를 내 저장소로 써서 폰·PC 자료를 맞춰요') + '</span></div></div>' +
        '<div class="row" style="margin-top:10px">' +
        (inf.url
          ? '<button class="btn sm primary" type="button" data-act="sync-now">지금 동기화</button><button class="btn sm" type="button" data-act="sync-open">설정 바꾸기</button><button class="btn sm danger" type="button" data-act="sync-off">끊기</button>'
          : '<button class="btn sm primary" type="button" data-act="sync-open">3단계로 연결하기</button>') +
        '</div>' +
        '<ol class="steps">' +
        '<li><b>구글 시트 새로 만들기</b> — sheet.new 로 빈 시트를 하나 만듭니다.</li>' +
        '<li><b>확장 프로그램 → Apps Script</b> 에 붙여넣기 — 아래 <b>동기화 코드 복사</b>를 눌러 그대로 넣고 저장합니다.</li>' +
        '<li><b>배포 → 새 배포 → 웹앱</b> · 실행 ‘나’ · 액세스 ‘모든 사용자’ → 나온 <b>/exec</b> 주소를 여기에 넣습니다.</li>' +
        '</ol>' +
        '<div class="row" style="margin-top:10px"><button class="btn sm" type="button" data-act="gs-copy">동기화 코드 복사</button>' +
        '<button class="btn sm" type="button" data-act="gs-download">파일로 받기</button></div>' +
        '</div>';

      html += '<div class="card"><div class="card-head"><h2>✨ 글자·캡처 자동 입력</h2><span class="badge ' + (key ? 'save' : '') + '">' + (key ? 'Gemini 연결됨' : '무료 모드') + '</span></div>' +
        '<p class="tiny" style="margin-bottom:10px">키가 없어도 <b>글자 붙여넣기</b>는 무료로 동작해요. Gemini 키를 넣으면 <b>상품 캡처 사진</b>에서도 값을 읽어요. 키는 이 기기 안에만 암호화되어 저장됩니다.</p>' +
        '<form data-form="ai" autocomplete="off">' +
        '<label class="field"><span>Gemini API 키 (AQ.… 또는 AIza…)</span>' +
        '<input name="key" type="password" placeholder="' + (key ? esc(I.maskKey(key)) : 'aistudio.google.com/apikey 에서 무료로') + '" autocomplete="off"></label>' +
        '<div class="row"><button class="btn sm primary" type="submit">키 저장</button>' +
        '<button class="btn sm" type="button" data-act="ai-test">연결 확인</button>' +
        (key ? '<button class="btn sm danger" type="button" data-act="ai-clear">키 지우기</button>' : '') +
        '</div></form></div>';

      html += '<div class="card"><div class="card-head"><h2>🔎 실시간 검색</h2><span class="badge ' + (nv ? 'save' : '') + '">' + (nv ? '네이버 연결됨' : '기본 검색') + '</span></div>' +
        '<p class="tiny" style="margin-bottom:10px">키 없이도 <b>에누리</b>에서 11번가·G마켓·옥션·롯데ON 등 실제 판매 가격을 찾아옵니다. ' +
        '<b>네이버 검색 API</b> 키(무료, 하루 2만5천건)를 넣으면 <b>쿠팡·스마트스토어</b>까지 함께 찾고, 내 카드 할인까지 계산해요.</p>' +
        '<form data-form="naverkey" autocomplete="off">' +
        '<div class="two"><label class="field"><span>네이버 Client ID</span><input name="nid" value="' + esc(nv.id) + '" placeholder="선택 · developers.naver.com" autocomplete="off"></label>' +
        '<label class="field"><span>Client Secret</span><input name="nsec" type="password" value="' + esc(nv.sec) + '" placeholder="선택" autocomplete="off"></label></div>' +
        '<div class="row"><button class="btn sm primary" type="submit">키 저장</button>' +
        (nv.id ? '<button class="btn sm danger" type="button" data-act="naver-clear">키 지우기</button>' : '') +
        '</div></form>' +
        '<p class="tiny" style="margin-top:8px">검색어는 어느 사이트에도 저장되지 않고, 네이버 키는 이 기기 안에 암호문으로만 넣혀 있어요.</p></div>';

      html += '<div class="card"><div class="card-head"><h2>💾 자료</h2></div>' +
        '<div class="set-item"><div class="si">📦</div><div class="st"><b>암호화 백업</b><span>암호를 걸어 파일로 내려받고, 다른 기기에서 되살려요</span></div></div>' +
        '<div class="row" style="margin-top:10px">' +
        '<button class="btn sm" type="button" data-act="backup">백업 내려받기</button>' +
        '<label class="btn sm" for="restoreFile">백업 되살리기</label>' +
        '<input type="file" id="restoreFile" accept=".cdbk,.json,application/json" hidden>' +
        '</div>' +
        '<div class="row" style="margin-top:8px">' +
        '<button class="btn sm gold" type="button" data-act="sample">✨ 예시 불러오기</button>' +
        '<button class="btn sm danger" type="button" data-act="wipe">전체 지우기</button></div>' +
        '<p class="tiny" style="margin-top:10px">상품 ' + st.products + '개 · 판매처 ' + st.offers + '곳 · 카드 ' + s.cards.length + '장 · 가격 기록 ' + st.records + '개</p>' +
        '</div>';

      html += '<div class="card"><div class="card-head"><h2>ℹ️ 앱 정보</h2></div>' +
        '<div class="calc-note">' +
        '<p><b>카드할인 최저가</b> 1.0.0 · 개인용</p>' +
        '<p>자료는 이 기기 안에 <b>AES-256-GCM 암호문</b>으로만 저장되고, 잠금은 <b>SHA-256 PIN</b>으로 지켜요. 구글 시트에는 암호문만 올라갑니다.</p>' +
        '<p class="tiny">가격은 검색할 때 가져온 쇼핑몰 표시가, 할인은 직접 넉은 내 카드 조건으로 계산합니다. 실제 결제 전에 쇼핑몰의 최종 금액·쿠폰을 한 번만 확인해 주세요.</p>' +
        '</div></div>';

      setHTML('setBody', html);
    },

    /* ---------------- 동작 ---------------- */
    onAct(act, id, btn, ev) {
      var s = state();
      switch (act) {
        case 'close': this.closeSheet(); break;
        case 'add-product': this.openProductForm(null); break;
        case 'edit-product': this.openProductForm(D.productOf(s, id || this.detailPid)); break;
        case 'open-product': this.openDetail(id); break;
        case 'del-product': this.confirmDeleteProduct(id || this.detailPid); break;
        case 'add-offer': this.openOfferForm(this.detailPid, null); break;
        case 'edit-offer': this.openOfferForm(this.detailPid, D.offerOf(D.productOf(s, this.detailPid), id)); break;
        case 'del-offer': this.deleteOffer(id); break;
        case 'add-promo': this.addPromoRow(btn); break;
        case 'del-promo': var pr = btn.closest('.promo-row'); if (pr) pr.remove(); this.offerPreviewSoon(btn.closest('form')); break;
        case 'detail-all': this.detailAll = !this.detailAll; this.refreshDetail(); break;
        case 'add-card': this.openCardForm(null); break;
        case 'edit-card': this.openCardForm(D.cardOf(s, id)); break;
        case 'del-card': this.confirmDelete('카드', 'cards', id); break;
        case 'add-mem': this.openMemForm(null); break;
        case 'edit-mem': this.openMemForm((s.memberships || []).filter(function (m) { return m.id === id; })[0]); break;
        case 'del-mem': this.confirmDelete('멤버십', 'memberships', id); break;
        case 'buy': this.openBuy(this.detailPid); break;
        case 'record-price': this.recordNow(this.detailPid); break;
        case 'sample': case 'load-sample': this.loadSample(); break;
        case 'wipe': this.confirmWipe(); break;
        case 'paste': this.openPaste(); break;
        case 'parse-text': break;
        case 'pin-set': this.openPinSet(); break;
        case 'pin-change': this.openPinChange(); break;
        case 'pin-off': this.openPinOff(); break;
        case 'lock-now': this.lockNow(); break;
        case 'sync-open': this.openSync(); break;
        case 'sync-now': this.syncNow(); break;
        case 'sync-off': this.syncOff(); break;
        case 'gs-copy': this.copyGs(); break;
        case 'gs-download': this.downloadGs(); break;
        case 'ai-test': this.testAI(); break;
        case 'ai-clear': this.clearAI(); break;
        case 'naver-clear':
          s.settings = s.settings || {};
          s.settings.naverId = '';
          s.settings.naverSecret = '';
          CD.Store.saveNow();
          this.renderSettings();
          this.toast('네이버 검색 키를 지웠어요');
          break;
        case 'backup': this.openBackup(); break;
        case 'calc-add': this.addCalcRow(); break;
        case 'calc-del': this.calcRows.splice(Number(id), 1); this.renderCalc(); break;
        case 'calc-reset': this.calcRows = [newCalcRow('A'), newCalcRow('B')]; this.renderCalc(); break;
        case 'calc-save': this.calcToProduct(); break;
        default:
          if (act.indexOf('srch-') === 0 && CD.Search) { CD.Search.onAct(act, id, btn, ev); }
          break;
      }
    },

    /* ---------------- 상품 상세 ---------------- */
    openDetail(pid) {
      this.detailPid = pid;
      this.detailAll = false;
      var p = D.productOf(state(), pid);
      if (!p) return;
      this.sheet(this.detailHTML(p));
    },
    refreshDetail() {
      var p = D.productOf(state(), this.detailPid);
      if (!p) { this.closeSheet(); return; }
      var sheetEl = document.querySelector('#modalRoot .sheet');
      if (sheetEl) sheetEl.innerHTML = '<div class="grab"></div>' + this.detailHTML(p);
    },

    detailHTML(p) {
      var s = state();
      var rows = D.rankProduct(s, p);
      var best = rows.length ? rows[0] : null;
      var worst = rows.length ? rows[rows.length - 1] : null;
      var show = this.detailAll ? rows : rows.slice(0, 6);
      var target = n(p.target);

      var h = '<h3>' + esc(p.name || '상품') + '<button class="close" type="button" data-act="close">✕</button></h3>';
      h += '<div class="sub">' + (target ? '🎯 목표가 ' + won(target) : '목표가를 정하면 달성할 때 알려 드려요') +
        (p.memo ? ' · ' + esc(p.memo) : '') + '</div>';

      if (!best) {
        h += '<div class="ok-note">판매처를 넣으면 조합별 최저가를 계산해요.</div>';
      } else {
        h += '<div class="hero" style="padding:15px 16px;margin-bottom:12px">' +
          '<div class="label">가장 싼 조합 ' + (D.goalHit(p, best) ? '· 🎯 목표가 달성' : '') + '</div>' +
          '<div class="amount" style="font-size:26px;margin:2px 0 6px">' + CD.fmtNum(best.final) + '<small>원</small></div>' +
          '<div style="font-size:12.5px;opacity:.9">' + esc(best.store) + ' · ' + esc(best.cardName) + '</div>' +
          '<div style="font-size:11.5px;opacity:.75;margin-top:8px;line-height:1.7">' +
          '판매가 ' + won(best.price) + (best.ship ? ' + 배송 ' + won(best.ship) : '') +
          (best.coupon ? ' − 몰 ' + won(best.coupon) : '') + (best.cardCash ? ' − 카드 ' + won(best.cardCash) : '') +
          ' = 실결제 ' + won(best.pay) + '<br>적립 ' + won(best.pointsValue) +
          (best.membership ? ' (' + esc(best.membership) + ' 포함)' : '') + ' → 체감 ' + won(best.final) +
          (worst && worst !== best ? '<br>가장 비싼 조합 ' + won(worst.final) + '보다 ' + won(worst.final - best.final) + ' 아껴요' : '') +
          '</div></div>';
      }

      h += '<div class="row" style="margin-bottom:14px">' +
        '<button class="btn primary sm" type="button" data-act="buy">✓ 샀어요</button>' +
        '<button class="btn sm" type="button" data-act="add-offer">＋ 판매처</button>' +
        '<button class="btn sm" type="button" data-act="record-price">가격 기록</button></div>';

      if (rows.length) {
        h += '<div class="card-head" style="margin-bottom:6px"><h2>조합 순위 ' + rows.length + '개</h2>' +
          (rows.length > 6 ? '<button class="more" type="button" data-act="detail-all">' + (this.detailAll ? '접기' : '전체 보기') + '</button>' : '') + '</div>';
        h += show.map(function (r) { return comboRow(r); }).join('');
      }

      var offers = p.offers || [];
      h += '<div class="card-head" style="margin:16px 0 4px"><h2>판매처 ' + offers.length + '곳</h2></div>';
      if (!offers.length) h += '<div class="tiny">아직 판매처가 없어요.</div>';
      offers.forEach(function (o) {
        var base = D.quote(s, o, null);
        h += '<div class="combo"><div class="rk">🏬</div><div class="body">' +
          '<div class="s">' + esc(o.store || '쇼핑몰') + '</div>' +
          '<div class="d">' + won(o.price) + (n(o.ship) ? ' + 배송 ' + won(o.ship) : ' 무료배송') +
          (o.couponAmt || o.couponPct ? ' · 몰 할인 ' + won(base.coupon) : '') +
          ((o.cardPromos || []).length ? ' · 카드 프로모션 ' + o.cardPromos.length + '개' : '') + '</div></div>' +
          '<div class="amt"><button class="btn sm" type="button" data-act="edit-offer" data-id="' + esc(o.id) + '">수정</button></div></div>';
      });

      if ((p.history || []).length) {
        var hist = p.history.slice(-8).reverse();
        h += '<div class="card-head" style="margin:16px 0 4px"><h2>가격 기록</h2><span class="more">' + p.history.length + '회</span></div>';
        h += hist.map(function (x, i) {
          var prev = hist[i + 1];
          var diff = prev ? n(x.price) - n(prev.price) : 0;
          return '<div class="hist"><span class="w">' + CD.dayLabel(x.at) + '</span>' +
            '<span class="muted" style="font-size:11px">' + esc(x.store || '') + '</span>' +
            '<span class="p">' + won(x.price) + '</span>' +
            '<span class="' + (diff < 0 ? 'dn' : diff > 0 ? 'up' : 'muted') + '" style="font-size:11px;width:64px;text-align:right">' +
            (diff ? (diff < 0 ? '▼' : '▲') + CD.fmtNum(Math.abs(diff)) : '—') + '</span></div>';
        }).join('');
      }

      h += '<div class="sheet-actions">' +
        '<button class="btn" type="button" data-act="edit-product">상품 수정</button>' +
        '<button class="btn danger" type="button" data-act="del-product">상품 삭제</button></div>';
      return h;
    },

    /* ---------------- 폼: 상품 ---------------- */
    openProductForm(p) {
      var pre = this._pre;
      var isNew = !p;
      var v = p || { name: pre ? pre.name : '', target: pre && pre.price ? pre.price : 0, memo: pre && pre.notes ? pre.notes.join(' ') : '', link: '' };
      var h = '<h3>' + (isNew ? '상품 추가' : '상품 수정') + '<button class="close" type="button" data-act="close">✕</button></h3>';
      h += '<form data-form="product" data-id="' + esc(p ? p.id : '') + '" autocomplete="off">' +
        '<label class="field"><span>상품명</span><input name="name" value="' + esc(v.name || '') + '" placeholder="예) 삼성 오디세이 노트북" required></label>' +
        '<div class="two">' +
        '<label class="field"><span>목표가 (원)</span><input name="target" inputmode="numeric" value="' + (n(v.target) ? n(v.target) : '') + '" placeholder="이 가격이면 사요"></label>' +
        '<label class="field"><span>메모</span><input name="memo" value="' + esc(v.memo || '') + '" placeholder="언제까지, 누구 것"></label>' +
        '</div>' +
        '<label class="field"><span>상품 링크 <span class="hint">(선택)</span></span><input name="link" value="' + esc(v.link || '') + '" placeholder="https://"></label>';

      if (isNew) {
        h += '<div class="card-head" style="margin:8px 0 8px"><h2>첫 판매처 <span class="hint" style="font-weight:500;color:#94a1b3">(나중에 더 넣을 수 있어요)</span></h2></div>' +
          '<div class="two"><label class="field"><span>쇼핑몰</span><input name="store" value="' + esc(pre && pre.store ? pre.store : '') + '" placeholder="쿠팡, 11번가…"></label>' +
          '<label class="field"><span>판매가 (원)</span><input name="price" inputmode="numeric" value="' + (pre && pre.price ? n(pre.price) : '') + '"></label></div>' +
          '<div class="two"><label class="field"><span>배송비 (원)</span><input name="ship" inputmode="numeric" value="' + (pre && pre.shipFound ? n(pre.ship) : '') + '" placeholder="0"></label>' +
          '<label class="field"><span>몰 할인 (원)</span><input name="couponAmt" inputmode="numeric" value="' + (pre && pre.couponAmt ? n(pre.couponAmt) : '') + '"></label></div>' +
          '<div class="two"><label class="field"><span>몰 할인 (%)</span><input name="couponPct" inputmode="decimal" value="' + (pre && pre.couponPct ? pre.couponPct : '') + '"></label>' +
          '<label class="field"><span>적립 (%)</span><input name="pointPct" inputmode="decimal" value="' + (pre && pre.pointPct ? pre.pointPct : '') + '"></label></div>' +
          '<input type="hidden" name="promos" value="' + esc(pre && pre.cardPromos && pre.cardPromos.length ? JSON.stringify(pre.cardPromos) : '') + '">' +
          (pre && pre.cardPromos && pre.cardPromos.length
            ? '<div class="preview">카드 혜택도 찾았어요: ' + pre.cardPromos.map(function (x) { return esc(x.card) + ' ' + x.pct + '%'; }).join(', ') + '</div>'
            : '') +
          (pre && pre.notes && pre.notes.length ? '<div class="note" style="margin-bottom:10px">' + pre.notes.map(esc).join('<br>') + '</div>' : '');
      }

      h += '<div class="sheet-actions"><button class="btn primary" type="submit">저장</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this._pre = null;
      this.sheet(h);
    },

    /* ---------------- 폼: 판매처 ---------------- */
    openOfferForm(pid, o) {
      var p = D.productOf(state(), pid);
      if (!p) return;
      var v = o || { store: '', price: p.offers && p.offers.length ? p.offers[p.offers.length - 1].price : '', ship: 0, couponAmt: 0, couponPct: 0, pointAmt: 0, pointPct: 0 };
      var issuers = D.ISSUERS;
      var h = '<h3>' + (o ? '판매처 수정' : '판매처 추가') + '<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<div class="sub">' + esc(p.name) + '</div>' +
        '<form data-form="offer" data-pid="' + esc(pid) + '" data-id="' + esc(o ? o.id : '') + '" autocomplete="off">' +
        '<div class="two"><label class="field"><span>쇼핑몰</span><input name="store" value="' + esc(v.store || '') + '" placeholder="쿠팡, 11번가…" required></label>' +
        '<label class="field"><span>판매가 (원)</span><input name="price" inputmode="numeric" value="' + (n(v.price) ? n(v.price) : '') + '" required></label></div>' +
        '<div class="two"><label class="field"><span>배송비 (원)</span><input name="ship" inputmode="numeric" value="' + (n(v.ship) ? n(v.ship) : '') + '" placeholder="0 = 무료"></label>' +
        '<label class="field"><span>몰 할인 (원)</span><input name="couponAmt" inputmode="numeric" value="' + (n(v.couponAmt) ? n(v.couponAmt) : '') + '"></label></div>' +
        '<div class="two"><label class="field"><span>몰 할인 (%)</span><input name="couponPct" inputmode="decimal" value="' + (n(v.couponPct) ? n(v.couponPct) : '') + '"></label>' +
        '<label class="field"><span>적립 (%)</span><input name="pointPct" inputmode="decimal" value="' + (n(v.pointPct) ? n(v.pointPct) : '') + '"></label></div>' +
        '<div class="two"><label class="field"><span>적립액 (원)</span><input name="pointAmt" inputmode="numeric" value="' + (n(v.pointAmt) ? n(v.pointAmt) : '') + '"></label>' +
        '<label class="field"><span>메모</span><input name="memo" value="' + esc(v.memo || '') + '"></label></div>' +
        '<label class="field"><span>이 몰의 카드 혜택 <span class="hint">(예: 신한카드 5% 즉시할인)</span></span></label>' +
        '<div id="promoRows">' +
        ((v.cardPromos || []).map(function (x, i) { return promoRowHTML(issuers, x); }).join('') || '') +
        '</div>' +
        '<button class="btn sm" type="button" data-act="add-promo">＋ 카드 혜택</button>' +
        '<div class="preview" id="offerPreview" style="margin-top:12px">값을 넣으면 카드별 체감가가 나와요.</div>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">저장</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
      var f = document.querySelector('#modalRoot form[data-form="offer"]');
      if (f) this.offerPreview(f);
    },

    addPromoRow(btn) {
      var box = document.getElementById('promoRows');
      if (!box) return;
      box.insertAdjacentHTML('beforeend', promoRowHTML(D.ISSUERS, {}));
    },
    offerPreviewSoon(f) {
      var self = this;
      clearTimeout(this._pv);
      this._pv = setTimeout(function () { if (f && f.isConnected) self.offerPreview(f); }, 220);
    },
    offerPreview(f) {
      if (!f) return;
      var box = document.getElementById('offerPreview');
      if (!box) return;
      var s = state();
      var offer = readOfferForm(f);
      if (!n(offer.price)) { box.textContent = '판매가를 넣으면 카드별 체감가가 나와요.'; return; }
      var cards = (s.cards || []).filter(function (c) { return c.active !== false; });
      var list = cards.map(function (c) { var q = D.quote(s, offer, c); return { c: c, q: q }; })
        .sort(function (a, b) { return a.q.final - b.q.final; });
      var base = D.quote(s, offer, null);
      var html = '<div style="margin-bottom:6px">카드 없이 <b>' + won(base.final) + '</b></div>';
      html += list.slice(0, 4).map(function (x) {
        return '<div>' + esc(D.cardTitle(x.c)) + ' <b>' + won(x.q.final) + '</b>' +
          (x.q.cardBlocked ? ' <span style="opacity:.7">(' + esc(x.q.cardBlocked) + ')</span>' : '') +
          (x.q.cardLimited ? ' <span style="opacity:.7">한도 적용</span>' : '') + '</div>';
      }).join('');
      box.innerHTML = html;
    },

    /* ---------------- 폼: 카드 ---------------- */
    openCardForm(c) {
      var v = c || { issuer: '신한카드', name: '', rate: 5, rateType: 'discount', monthlyLimit: 30000, usedLimit: 0, txnLimit: 0, minPay: 0, prevSpend: 0, prevSpendNeed: 0, active: true, memo: '' };
      var h = '<h3>' + (c ? '카드 수정' : '카드 추가') + '<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<form data-form="card" data-id="' + esc(c ? c.id : '') + '" autocomplete="off">' +
        '<div class="two"><label class="field"><span>카드사</span><select name="issuer">' +
        D.ISSUERS.map(function (i) { return '<option value="' + esc(i.name) + '"' + (v.issuer === i.name ? ' selected' : '') + '>' + esc(i.name) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>카드 이름·별칭</span><input name="name" value="' + esc(v.name || '') + '" placeholder="예) Deep Dream"></label></div>' +
        '<div class="two"><label class="field"><span>기본 할인·적립 (%)</span><input name="rate" inputmode="decimal" value="' + (n(v.rate) || '') + '"></label>' +
        '<label class="field"><span>혜택 방식</span><select name="rateType">' +
        D.PAY_TYPE.map(function (t) { return '<option value="' + t.v + '"' + (v.rateType === t.v ? ' selected' : '') + '>' + esc(t.t) + '</option>'; }).join('') +
        '</select></label></div>' +
        '<div class="two"><label class="field"><span>월 혜택 한도 (원) <span class="hint">0 = 무제한</span></span><input name="monthlyLimit" inputmode="numeric" value="' + (n(v.monthlyLimit) ? n(v.monthlyLimit) : '') + '"></label>' +
        '<label class="field"><span>이번 달 이미 받은 혜택 (원)</span><input name="usedLimit" inputmode="numeric" value="' + (n(v.usedLimit) ? n(v.usedLimit) : '') + '"></label></div>' +
        '<div class="two"><label class="field"><span>건당 최대 할인 (원) <span class="hint">0 = 없음</span></span><input name="txnLimit" inputmode="numeric" value="' + (n(v.txnLimit) ? n(v.txnLimit) : '') + '"></label>' +
        '<label class="field"><span>최소 결제금액 (원)</span><input name="minPay" inputmode="numeric" value="' + (n(v.minPay) ? n(v.minPay) : '') + '"></label></div>' +
        '<div class="two"><label class="field"><span>전월실적 조건 (원)</span><input name="prevSpendNeed" inputmode="numeric" value="' + (n(v.prevSpendNeed) ? n(v.prevSpendNeed) : '') + '"></label>' +
        '<label class="field"><span>지난달 실적 (원)</span><input name="prevSpend" inputmode="numeric" value="' + (n(v.prevSpend) ? n(v.prevSpend) : '') + '"></label></div>' +
        '<label class="check"><input type="checkbox" name="active"' + (v.active !== false ? ' checked' : '') + '> 이 카드로 계산하기</label>' +
        '<label class="field" style="margin-top:6px"><span>메모</span><input name="memo" value="' + esc(v.memo || '') + '"></label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">저장</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div>' +
        (c ? '<div class="danger-line"><button type="button" data-act="del-card" data-id="' + esc(c.id) + '">이 카드 지우기</button></div>' : '') +
        '</form>';
      this.sheet(h);
    },

    /* ---------------- 폼: 멤버십 ---------------- */
    openMemForm(m) {
      var v = m || { name: '', store: '', monthlyFee: 0, freeShipping: true, extraRate: 0, active: true, memo: '' };
      var h = '<h3>' + (m ? '멤버십 수정' : '멤버십 추가') + '<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<form data-form="mem" data-id="' + esc(m ? m.id : '') + '" autocomplete="off">' +
        '<div class="two"><label class="field"><span>이름</span><input name="name" value="' + esc(v.name || '') + '" placeholder="쿠팡 와우"></label>' +
        '<label class="field"><span>쇼핑몰</span><input name="store" value="' + esc(v.store || '') + '" placeholder="쿠팡"></label></div>' +
        '<div class="two"><label class="field"><span>월 회비 (원)</span><input name="monthlyFee" inputmode="numeric" value="' + (n(v.monthlyFee) ? n(v.monthlyFee) : '') + '"></label>' +
        '<label class="field"><span>추가 적립 (%)</span><input name="extraRate" inputmode="decimal" value="' + (n(v.extraRate) ? n(v.extraRate) : '') + '"></label></div>' +
        '<label class="check"><input type="checkbox" name="freeShipping"' + (v.freeShipping ? ' checked' : '') + '> 이 쇼핑몰은 무료배송</label>' +
        '<label class="check"><input type="checkbox" name="active"' + (v.active !== false ? ' checked' : '') + '> 계산에 넣기</label>' +
        '<label class="field" style="margin-top:6px"><span>메모</span><input name="memo" value="' + esc(v.memo || '') + '"></label>' +
        '<p class="tiny">쇼핑몰 이름이 판매처 이름에 들어 있으면 자동으로 연결돼요. (예: 쇼핑몰 “쿠팡” ↔ 판매처 “쿠팡”)</p>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">저장</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div>' +
        (m ? '<div class="danger-line"><button type="button" data-act="del-mem" data-id="' + esc(m.id) + '">이 멤버십 지우기</button></div>' : '') +
        '</form>';
      this.sheet(h);
    },

    /* ---------------- 사기 ---------------- */
    openBuy(pid) {
      var p = D.productOf(state(), pid);
      if (!p) return;
      var rows = D.rankProduct(state(), p);
      if (!rows.length) { this.toast('먼저 판매처를 넣어 주세요'); return; }
      var worst = rows[rows.length - 1];
      var h = '<h3>산 기록 남기기<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<div class="sub">' + esc(p.name) + '</div>' +
        '<form data-form="buy" data-pid="' + esc(pid) + '">' +
        '<label class="field"><span>어떤 조합으로 샀나요</span><select name="combo">' +
        rows.map(function (r, i) {
          return '<option value="' + esc(r.oid + '|' + (r.cardId || '')) + '"' + (i === 0 ? ' selected' : '') + '>' +
            esc(r.store) + ' · ' + esc(r.cardName) + ' — ' + won(r.final) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="preview">가장 비싼 조합(' + won(worst.final) + ')으로 샀다면 ' + esc(worst.store) + '에서 샀을 거예요. 고른 조합과의 차이를 <b>아낀 돈</b>으로 쌓아 둡니다.</div>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">기록하기</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
    },

    recordNow(pid) {
      var p = D.productOf(state(), pid);
      if (!p) return;
      var r = D.recordPrice(p, true);
      CD.Store.save();
      if (r) this.toast('가격을 기록했어요 · ' + won(r.price));
      this.refreshDetail();
      this.renderHome();
    },

    /* ---------------- 지우기 ---------------- */
    confirmDelete(label, listKey, id) {
      var s = state();
      if (!s) return;
      if (!confirm('이 ' + label + '을(를) 지울까요?')) return;
      s[listKey] = D.remove(s[listKey], id, s);
      CD.Store.save();
      this.closeSheet();
      this.renderAll();
      this.toast(label + '을(를) 지웠어요');
    },
    confirmDeleteProduct(pid) {
      var s = state();
      var p = D.productOf(s, pid);
      if (!p) return;
      if (!confirm('"' + (p.name || '상품') + '"을(를) 지울까요? 가격 기록도 함께 지워져요.')) return;
      s.products = D.remove(s.products, pid, s);
      CD.Store.save();
      this.closeSheet();
      this.renderAll();
      this.toast('상품을 지웠어요');
    },
    deleteOffer(oid) {
      var s = state();
      var p = D.productOf(s, this.detailPid);
      if (!p) return;
      if (!confirm('이 판매처를 지울까요?')) return;
      var keep = (p.offers || []).filter(function (o) { return o.id !== oid; });
      p.offers = keep;
      p.upd = Date.now();
      CD.Store.save();
      this.refreshDetail();
      this.renderAll();
      this.toast('판매처를 지웠어요');
    },
    confirmWipe() {
      if (!confirm('카드·상품·기록을 모두 지울까요? 되돌릴 수 없어요.')) return;
      if (!confirm('정말 지울까요? 한 번 더 확인합니다.')) return;
      CD.Store.wipe().then(function () {
        document.getElementById('modalRoot').innerHTML = '';
        CD.UI.renderAll();
        CD.UI.toast('모두 지웠어요');
      });
    },
    loadSample() {
      var s = state();
      var empty = !s.cards.length && !s.products.length;
      if (!empty && !confirm('예시 카드 3장과 상품 2개를 지금 자료에 더할까요? (기존 자료는 그대로 둡니다)')) return;
      var added = D.sampleData();
      this.closeSheet();
      this.renderAll();
      this.toast(empty ? '예시를 불러왔어요 — 상품을 눌러 조합 순위를 보세요' : '예시를 더했어요 · 카드 ' + added.cards + '장');
    },

    /* ---------------- 글자·캡처 ---------------- */
    openPaste() {
      var h = '<h3>✨ 글자·캡처로 추가<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<p class="sub">쇼핑몰 화면의 상품 설명을 그대로 붙여넣으세요. 가격·배송비·쿠폰·적립·카드 혜택을 찾아 채워 드려요. 넣기 전에 확인할 수 있습니다.</p>' +
        '<form data-form="paste">' +
        '<label class="field"><span>붙여넣기</span><textarea name="text" rows="7" placeholder="예)&#10;삼성 오디세이 노트북 NT750XHA&#10;판매가 949,000원 (14% 할인)&#10;무료배송 · 쿠팡 와우 2% 적립&#10;신한카드 5% 즉시할인"></textarea></label>' +
        '<div class="row"><button class="btn primary" type="submit">글자에서 찾기</button>' +
        '<label class="btn" for="ocrFile">📷 캡처 사진으로</label>' +
        '<input type="file" id="ocrFile" accept="image/*" hidden></div>' +
        '<p class="tiny" style="margin-top:10px">캡처 읽기는 설정에서 Gemini 무료 키를 넣었을 때만 돼요. 키가 없으면 글자로 붙여넣어 주세요.</p>' +
        '</form>';
      this.sheet(h);
    },

    async handleOcr(file) {
      if (!I.hasKey()) {
        this.toast('캡처 읽기는 Gemini 키가 필요해요');
        this.openPaste();
        return;
      }
      this.toast('사진을 읽는 중…', 6000);
      try {
        var parsed = await I.readImage(file);
        this._pre = parsed;
        if (!parsed.store) parsed.store = I.guessStore(parsed.name || '');
        this.openProductForm(null);
        this.toast('사진에서 값을 채웠어요 — 확인해 주세요');
      } catch (e) {
        this.toast(e.message || '사진을 읽지 못했어요', 4000);
      }
    },

    /* ---------------- 잠금 ---------------- */
    openPinSet() {
      var h = '<h3>PIN 정하기<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<p class="sub">숫자 4~8자리. 잊으면 자료를 지우고 새로 시작해야 하니 기억하기 쉬운 번호로 정해 주세요.</p>' +
        '<form data-form="pin-set">' +
        '<label class="field"><span>새 PIN</span><input name="pin1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<label class="field"><span>한 번 더</span><input name="pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">정하기</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
    },
    openPinChange() {
      var h = '<h3>PIN 바꾸기<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<form data-form="pin-change">' +
        '<label class="field"><span>지금 PIN</span><input name="old" type="password" inputmode="numeric" maxlength="8"></label>' +
        '<label class="field"><span>새 PIN</span><input name="pin1" type="password" inputmode="numeric" maxlength="8"></label>' +
        '<label class="field"><span>새 PIN 한 번 더</span><input name="pin2" type="password" inputmode="numeric" maxlength="8"></label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">바꾸기</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
    },
    openPinOff() {
      var h = '<h3>잠금 해제<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<p class="sub">PIN 을 지금 넣으면 잠금이 풀립니다. 자료는 계속 암호화되어 있어요.</p>' +
        '<form data-form="pin-off">' +
        '<label class="field"><span>지금 PIN</span><input name="pin" type="password" inputmode="numeric" maxlength="8"></label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">잠금 해제</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
    },

    /* ---------------- 동기화 ---------------- */
    openSync() {
      var inf = CD.Sync.info();
      var h = '<h3>구글 시트 동기화<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<p class="sub">구글 시트를 내 저장소로 씁니다. 올라가는 것은 <b>암호문</b>뿐이라 시트를 열어도 카드·상품·가격이 보이지 않아요. 암호키는 이 기기에만 있습니다.</p>' +
        '<form data-form="sync">' +
        '<label class="field"><span>웹앱 주소 (/exec)</span><input name="url" value="' + esc(inf.url || '') + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
        '<label class="field"><span>동기화 암호키 <span class="hint">6자 이상 · 다른 기기에도 같은 걸 넣어요</span></span>' +
        '<input name="pw" type="password" placeholder="' + (inf.key ? '저장됨 — 바꿀 때만 새로' : '나만 아는 문구') + '" autocomplete="new-password"></label>' +
        '<label class="check"><input type="checkbox" name="auto"' + (inf.auto !== false ? ' checked' : '') + '> 자료가 바뀌면 자동으로 동기화</label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">연결</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>' +
        '<ol class="steps" style="margin-top:6px">' +
        '<li><b>시트 만들기</b> — sheet.new</li>' +
        '<li><b>확장 프로그램 → Apps Script</b> 에 동기화 코드를 붙여넣고 저장</li>' +
        '<li><b>배포 → 새 배포 → 웹앱</b> · 실행 ‘나’ · 액세스 ‘모든 사용자’ → /exec 주소를 위에 넣기</li></ol>' +
        '<div class="row"><button class="btn sm" type="button" data-act="gs-copy">동기화 코드 복사</button>' +
        '<button class="btn sm" type="button" data-act="gs-download">파일로 받기</button></div>';
      this.sheet(h);
    },
    async syncNow() {
      try {
        this.toast('동기화 중…', 5000);
        var r = await CD.Sync.syncNow();
        this.renderAll();
        this.toast('동기화했어요 · 상품 ' + r.count + '개');
      } catch (e) {
        this.toast(e.message || '동기화하지 못했어요', 3500);
      }
    },
    syncOff() {
      if (!confirm('이 기기에서 구글 시트 동기화를 끊을까요? 시트의 암호문은 그대로 남습니다.')) return;
      CD.Sync.disconnect();
      this.renderSettings();
      this.toast('동기화를 끊었어요');
    },
    async copyGs() {
      try {
        var code = await CD.Sync.loadScript();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
          this.toast('동기화 코드를 복사했어요 — Apps Script 에 붙여넣으세요', 3200);
        } else {
          this.sheet('<h3>동기화 코드<button class="close" type="button" data-act="close">✕</button></h3>' +
            '<p class="sub">아래 글자를 길게 눌러 복사해 Apps Script 에 붙여넣으세요.</p>' +
            '<textarea rows="12" style="width:100%;font-size:11px;border:1px solid #e6eaf2;border-radius:12px;padding:10px">' + esc(code) + '</textarea>');
        }
      } catch (e) { this.toast('코드를 불러오지 못했어요'); }
    },
    async downloadGs() {
      try {
        var code = await CD.Sync.loadScript();
        download('카드할인-최저가-동기화.gs', code, 'text/plain;charset=utf-8');
        this.toast('동기화 코드 파일을 내려받았어요');
      } catch (e) { this.toast('코드를 불러오지 못했어요'); }
    },

    /* ---------------- AI 키 ---------------- */
    async testAI() {
      if (!I.hasKey()) { this.toast('먼저 키를 저장해 주세요'); return; }
      try {
        this.toast('연결 확인 중…', 5000);
        await I.testKey();
        this.toast('연결됐어요 ✨');
      } catch (e) { this.toast(e.message || '연결하지 못했어요', 4000); }
    },
    clearAI() {
      if (!confirm('Gemini 키를 지울까요? 캡처 읽기만 멈추고 다른 기능은 그대로예요.')) return;
      I.setKey('', '');
      this.renderSettings();
      this.toast('키를 지웠어요');
    },

    /* ---------------- 백업 ---------------- */
    openBackup() {
      var h = '<h3>암호화 백업<button class="close" type="button" data-act="close">✕</button></h3>' +
        '<p class="sub">백업 파일도 암호화되어 저장됩니다. 암호를 잊으면 되살릴 수 없어요.</p>' +
        '<form data-form="backup">' +
        '<label class="field"><span>백업 암호 (6자 이상)</span><input name="pw" type="password" autocomplete="new-password"></label>' +
        '<label class="field"><span>한 번 더</span><input name="pw2" type="password" autocomplete="new-password"></label>' +
        '<div class="sheet-actions"><button class="btn primary" type="submit">내려받기</button>' +
        '<button class="btn" type="button" data-act="close">취소</button></div></form>';
      this.sheet(h);
    },
    async makeBackup(pw) {
      var s = state();
      var salt = crypto.getRandomValues(new Uint8Array(16));
      var key = await CD.aesKey(await CD.pbkdf2(pw, salt, 150000));
      var text = JSON.stringify({
        cards: s.cards, memberships: s.memberships, products: s.products,
        purchases: s.purchases, tomb: s.tomb, updatedAt: s.updatedAt
      });
      var blob = await CD.aesEnc(key, text);
      return JSON.stringify({
        app: 'card-deal', v: 1, kdf: 'PBKDF2-SHA256', iter: 150000,
        salt: CD.toB64(salt), iv: blob.iv, ct: blob.ct, at: Date.now()
      }, null, 1);
    },
    async handleRestoreFile(file) {
      var text = await file.text();
      var pw = prompt('백업 암호를 넣어 주세요');
      if (!pw) return;
      try {
        var j = JSON.parse(text);
        if (j.app !== 'card-deal' || !j.ct) throw new Error('카드할인 최저가 백업 파일이 아니에요');
        var key = await CD.aesKey(await CD.pbkdf2(pw, CD.fromB64(j.salt), Number(j.iter) || 150000));
        var json = await CD.aesDec(key, j.iv, j.ct);
        var remote = CD.normalizeState(JSON.parse(json));
        var merged = D.mergeStates(CD.Store.state, remote);
        ['cards', 'memberships', 'products', 'purchases', 'tomb', 'updatedAt'].forEach(function (k) {
          CD.Store.state[k] = merged[k];
        });
        await CD.Store.saveNow();
        this.closeSheet();
        this.renderAll();
        this.toast('백업을 되살렸어요');
      } catch (e) {
        this.toast(e.message || '백업을 열지 못했어요 (암호 확인)', 4000);
      }
    },

    /* ---------------- 계산기 저장 ---------------- */
    addCalcRow() {
      if (this.calcRows.length >= 4) { this.toast('조건은 4개까지 넣을 수 있어요'); return; }
      var label = 'ABCD'[this.calcRows.length] || String(this.calcRows.length + 1);
      this.calcRows.push(newCalcRow(label));
      this.renderCalc();
    },
    calcToProduct() {
      var rows = this.calcResultRows();
      if (!rows.length) { this.toast('가격을 먼저 넣어 주세요'); return; }
      rows.sort(function (a, b) { return a.final - b.final; });
      var r = rows[0];
      this._pre = {
        name: '', store: '', price: n(r.row.price), ship: n(r.row.ship),
        shipFound: true, couponAmt: n(r.row.couponAmt), couponPct: n(r.row.couponPct),
        pointAmt: n(r.row.pointAmt), pointPct: n(r.row.pointPct), cardPromos: [], notes: []
      };
      this.openProductForm(null);
    },

    /* ---------------- 폼 제출 ---------------- */
    async onSubmit(f) {
      var kind = f.getAttribute('data-form');
      var self = this;
      var s = state();
      try {
        if (kind === 'product') {
          var id = f.getAttribute('data-id');
          var rec = {
            id: id || undefined,
            name: f.elements.name.value.trim(),
            target: CD.num(f.elements.target.value),
            memo: f.elements.memo.value.trim(),
            link: f.elements.link.value.trim()
          };
          if (!rec.name) { this.toast('상품명을 넣어 주세요'); return; }
          var old = id ? D.productOf(s, id) : null;
          if (old) { rec.offers = old.offers; rec.history = old.history; rec.bought = old.bought; }
          var saved = D.saveProduct(s, rec);
          if (!id && f.elements.store) {
            var price = CD.num(f.elements.price.value);
            var store = f.elements.store.value.trim();
            if (store && price > 0) {
              var promos = [];
              try { promos = JSON.parse(f.elements.promos.value || '[]'); } catch (e) { promos = []; }
              D.saveOffer(s, saved, {
                store: store, price: price, ship: CD.num(f.elements.ship.value),
                couponAmt: CD.num(f.elements.couponAmt.value), couponPct: CD.num(f.elements.couponPct.value),
                pointAmt: 0, pointPct: CD.num(f.elements.pointPct.value), cardPromos: promos
              });
            }
          }
          CD.Store.save();
          this.closeSheet();
          this.renderAll();
          this.toast(id ? '상품을 고쳤어요' : '상품을 넣었어요 — 판매처를 더 넣어 보세요');
          if (!id) setTimeout(function () { CD.UI.openDetail(saved.id); }, 120);
          return;
        }
        if (kind === 'offer') {
          var pid = f.getAttribute('data-pid');
          var p = D.productOf(s, pid);
          if (!p) return;
          var offer = readOfferForm(f);
          offer.id = f.getAttribute('data-id') || undefined;
          if (!offer.store) { this.toast('쇼핑몰 이름을 넣어 주세요'); return; }
          if (!(offer.price > 0)) { this.toast('판매가를 넣어 주세요'); return; }
          D.saveOffer(s, p, offer);
          CD.Store.save();
          this.closeSheet();
          this.detailPid = pid;
          this.openDetail(pid);
          this.renderAll();
          this.toast('판매처를 저장했어요');
          return;
        }
        if (kind === 'card') {
          var cid = f.getAttribute('data-id');
          D.saveCard(s, {
            id: cid || undefined,
            issuer: f.elements.issuer.value,
            name: f.elements.name.value.trim(),
            rate: CD.num(f.elements.rate.value),
            rateType: f.elements.rateType.value,
            monthlyLimit: CD.num(f.elements.monthlyLimit.value),
            usedLimit: CD.num(f.elements.usedLimit.value),
            txnLimit: CD.num(f.elements.txnLimit.value),
            minPay: CD.num(f.elements.minPay.value),
            prevSpendNeed: CD.num(f.elements.prevSpendNeed.value),
            prevSpend: CD.num(f.elements.prevSpend.value),
            active: f.elements.active.checked,
            memo: f.elements.memo.value.trim()
          });
          CD.Store.save();
          this.closeSheet();
          this.renderAll();
          this.toast(cid ? '카드를 고쳤어요' : '카드를 넣었어요');
          return;
        }
        if (kind === 'mem') {
          var mid = f.getAttribute('data-id');
          D.saveMembership(s, {
            id: mid || undefined,
            name: f.elements.name.value.trim(),
            store: f.elements.store.value.trim(),
            monthlyFee: CD.num(f.elements.monthlyFee.value),
            extraRate: CD.num(f.elements.extraRate.value),
            freeShipping: f.elements.freeShipping.checked,
            active: f.elements.active.checked,
            memo: f.elements.memo.value.trim()
          });
          CD.Store.save();
          this.closeSheet();
          this.renderAll();
          this.toast(mid ? '멤버십을 고쳤어요' : '멤버십을 넣었어요');
          return;
        }
        if (kind === 'buy') {
          var bp = D.productOf(s, f.getAttribute('data-pid'));
          if (!bp) return;
          var parts = String(f.elements.combo.value || '').split('|');
          var oid = parts[0], ccid = parts[1] || '';
          var rows = D.rankProduct(s, bp);
          var pick = rows.filter(function (r) { return r.oid === oid && (r.cardId || '') === ccid; })[0] || rows[0];
          var rec2 = D.buyProduct(s, bp, pick);
          CD.Store.save();
          this.closeSheet();
          this.renderAll();
          if (rec2) this.toast(won(rec2.price) + '에 샀어요 · ' + won(rec2.saved) + ' 아꼈어요', 3200);
          return;
        }
        if (kind === 'paste') {
          var text = f.elements.text.value;
          var parsed = I.parseText(text);
          parsed.store = parsed.store || I.guessStore(text) || I.guessStore(parsed.name);
          if (!parsed.price && !parsed.name) { this.toast('상품 정보를 찾지 못했어요'); return; }
          this._pre = parsed;
          this.openProductForm(null);
          this.toast('찾은 값을 채웠어요 — 확인해 주세요');
          return;
        }
        if (kind === 'pin-set') {
          var p1 = f.elements.pin1.value, p2 = f.elements.pin2.value;
          if (p1 !== p2) { this.toast('두 번 넣은 PIN 이 달라요'); return; }
          await CD.Store.setLock(p1);
          this.closeSheet();
          this.renderSettings();
          this.toast('PIN 을 정했어요 — 이제 앱을 열 때 물어봐요');
          return;
        }
        if (kind === 'pin-change') {
          var np1 = f.elements.pin1.value, np2 = f.elements.pin2.value;
          if (np1 !== np2) { this.toast('새 PIN 두 개가 달라요'); return; }
          await CD.Store.changePin(f.elements.old.value, np1);
          this.closeSheet();
          this.renderSettings();
          this.toast('PIN 을 바꿨어요');
          return;
        }
        if (kind === 'pin-off') {
          await CD.Store.clearLock(f.elements.pin.value);
          this.closeSheet();
          this.renderSettings();
          this.toast('잠금을 풀었어요');
          return;
        }
        if (kind === 'sync') {
          var url = f.elements.url.value.trim();
          var pw = f.elements.pw.value;
          var cur = CD.Sync.info();
          if (!url) { this.toast('웹앱 주소를 넣어 주세요'); return; }
          if (!pw && cur.key && cur.url === url) {
            cur.auto = f.elements.auto.checked;
            CD.writeJSON(CD.LS.sync, cur);
            this.closeSheet();
            this.renderSettings();
            this.toast('설정을 저장했어요');
            return;
          }
          this.toast('연결하는 중…', 5000);
          await CD.Sync.connect(url, pw);
          var after = CD.Sync.info();
          after.auto = f.elements.auto.checked;
          CD.writeJSON(CD.LS.sync, after);
          this.closeSheet();
          this.renderSettings();
          this.toast('연결했어요 — 지금 동기화를 눌러 보세요');
          return;
        }
        if (kind === 'ai') {
          var k = f.elements.key.value.trim();
          if (!k) { this.toast('키를 넣어 주세요'); return; }
          if (!I.looksLikeKey(k)) { this.toast('키 모양이 아니에요 (AQ.… 또는 AIza…)'); return; }
          I.setKey(k, '');
          this.renderSettings();
          this.toast('키를 저장했어요 — 연결 확인을 눌러 보세요');
          return;
        }
        if (kind === 'naverkey') {
          var nid = f.elements.nid.value.trim();
          var nsec = f.elements.nsec.value.trim();
          s.settings = s.settings || {};
          s.settings.naverId = nid;
          s.settings.naverSecret = nsec;
          CD.Store.saveNow();
          this.closeSheet();
          this.renderSettings();
          if (CD.Search) CD.Search.setCardLine();
          this.toast(nid && nsec ? '네이버 검색 키를 저장했어요 — 쿠팡·네이버도 함께 찾아요' : '네이버 검색 키를 지웠어요');
          return;
        }
        if (kind === 'backup') {
          var bpw = f.elements.pw.value, bpw2 = f.elements.pw2.value;
          if (bpw.length < 6) { this.toast('암호는 6자 이상으로 정해 주세요'); return; }
          if (bpw !== bpw2) { this.toast('두 번 넣은 암호가 달라요'); return; }
          var text2 = await this.makeBackup(bpw);
          download('카드할인-최저가-백업-' + CD.todayStr() + '.cdbk', text2, 'application/json');
          this.closeSheet();
          this.toast('백업 파일을 내려받았어요');
          return;
        }
      } catch (e) {
        this.toast(e.message || '저장하지 못했어요', 4000);
      }
    }
  };

  /* ---------------- 조각 ---------------- */
  function newCalcRow(label) {
    return { label: label || 'A', price: 0, ship: 0, couponPct: 0, couponAmt: 0, pointPct: 0, pointAmt: 0, cardId: '' };
  }
  function calcField(label, key, i, val) {
    return '<div><label>' + esc(label) + '</label><input data-c="' + key + '" data-i="' + i + '" inputmode="numeric" value="' + (n(val) ? n(val) : '') + '"></div>';
  }
  function productCard(p) {
    var best = D.bestOf(state(), p);
    var cnt = (p.offers || []).length;
    var combos = best ? D.rankProduct(state(), p).length : 0;
    var tags = [];
    if (best && D.goalHit(p, best)) tags.push('<span class="badge goal">🎯 목표가 달성</span>');
    if (p.bought) tags.push('<span class="badge buy">✓ 샀어요</span>');
    if (best && best.benefit > 0) tags.push('<span class="badge save">−' + CD.fmtNum(best.benefit) + '원</span>');
    if (!p.bought && tags.length === 0) tags.push('<span class="badge">비교 중</span>');
    return '<button class="prod" type="button" data-act="open-product" data-id="' + esc(p.id) + '">' +
      '<div class="ph"><div class="nm">' + esc(p.name || '상품') + '</div><div class="go">›</div></div>' +
      '<div class="meta"><span>판매처 ' + cnt + '곳</span><span>조합 ' + combos + '개</span>' +
      (n(p.target) ? '<span>목표 ' + won(p.target) + '</span>' : '') + '</div>' +
      '<div class="bestline">' +
      (best
        ? '<div class="price">' + CD.fmtNum(best.final) + '<small>원</small></div>' +
          '<div class="who">' + esc(best.store) + '<br>' + esc(best.cardName) + '</div>'
        : '<div class="muted" style="font-size:13px">판매처를 넣어 주세요</div>') +
      '</div>' +
      '<div class="tagrow">' + tags.join('') + '</div></button>';
  }
  function comboRow(r) {
    return '<div class="combo' + (r.rank === 1 ? ' best' : '') + '">' +
      '<div class="rk">' + (r.rank === 1 ? '🏆' : r.rank) + '</div>' +
      '<div class="body"><div class="s">' + esc(r.store) + ' <span class="cardname">' + esc(r.cardName) + '</span></div>' +
      '<div class="d">실결제 ' + won(r.pay) + ' · 적립 ' + won(r.pointsValue) +
      (r.cardLimited ? ' · 한도 적용' : '') + (r.cardBlocked ? ' · ' + esc(r.cardBlocked) : '') + '</div></div>' +
      '<div class="amt"><b>' + won(r.final) + '</b><span>체감가</span></div></div>';
  }
  function promoRowHTML(issuers, v) {
    return '<div class="promo-row" style="display:grid;grid-template-columns:1.3fr .8fr .8fr auto;gap:6px;align-items:end;margin-bottom:6px">' +
      '<div><span class="tiny">카드</span><select class="pr-card">' +
      issuers.filter(function (i) { return i.name !== '기타'; }).map(function (i) {
        var sel = v && v.card === i.short ? ' selected' : '';
        return '<option value="' + esc(i.short) + '"' + sel + '>' + esc(i.short) + '</option>';
      }).join('') + '</select></div>' +
      '<div><span class="tiny">%</span><input class="pr-pct" inputmode="decimal" value="' + (v && n(v.pct) ? n(v.pct) : '') + '"></div>' +
      '<div><span class="tiny">원</span><input class="pr-amt" inputmode="numeric" value="' + (v && n(v.amt) ? n(v.amt) : '') + '"></div>' +
      '<button class="btn sm" type="button" data-act="del-promo">✕</button></div>';
  }
  function readOfferForm(f) {
    var offer = {
      store: f.elements.store.value.trim(),
      price: CD.num(f.elements.price.value),
      ship: CD.num(f.elements.ship.value),
      couponAmt: CD.num(f.elements.couponAmt.value),
      couponPct: CD.num(f.elements.couponPct.value),
      pointAmt: CD.num(f.elements.pointAmt.value),
      pointPct: CD.num(f.elements.pointPct.value),
      memo: f.elements.memo ? f.elements.memo.value.trim() : '',
      cardPromos: []
    };
    CD.$$('.promo-row', f).forEach(function (row) {
      var card = row.querySelector('.pr-card').value;
      var pct = CD.num(row.querySelector('.pr-pct').value);
      var amt = CD.num(row.querySelector('.pr-amt').value);
      if (card && (pct || amt)) offer.cardPromos.push({ card: card, pct: pct, amt: amt });
    });
    return offer;
  }
  function cardBlock(c) {
    var iss = D.issuerInfo(c.issuer || c.name);
    var left = D.monthlyLeft(c);
    var lim = n(c.monthlyLimit);
    var pct = lim > 0 ? Math.min(100, Math.round(n(c.usedLimit) / lim * 100)) : 0;
    var off = c.active === false;
    return '<div class="credit' + (off ? ' off' : '') + '">' +
      '<div class="ch"><span class="iss" style="background:' + iss.color + '">' + esc(iss.short) + '</span>' +
      '<span class="nm">' + esc(c.name || iss.name) + '</span>' +
      '<span class="pts">' + n(c.rate) + '% ' + (c.rateType === 'point' ? '적립' : '할인') + '</span></div>' +
      '<div class="cl"><span>월 한도 ' + (lim > 0 ? won(lim) : '무제한') + '</span>' +
      '<span>' + (lim > 0 ? '남은 ' + won(left) : '') + '</span>' +
      (n(c.minPay) ? '<span>최소 ' + won(c.minPay) + '</span>' : '') +
      (n(c.prevSpendNeed) ? '<span>' + (n(c.prevSpend) >= n(c.prevSpendNeed) ? '실적 충족' : '실적 부족') + '</span>' : '') + '</div>' +
      (lim > 0 ? '<div class="gauge' + (pct >= 100 ? ' full' : '') + '"><i style="width:' + pct + '%"></i></div>' : '') +
      '<div class="acts"><button type="button" data-act="edit-card" data-id="' + esc(c.id) + '">수정</button></div>' +
      '</div>';
  }
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1500);
  }

  global.CD.UI = UI;
})(window);
