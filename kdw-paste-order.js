/* ============================================================
   경덕농수산 · 쇼핑몰 주문 화면 '복사 → 붙여넣기' 파서
   ------------------------------------------------------------
   택배주소출력(parcel-label)과 쿠팡택배(coupang-order) 두 앱이 함께 쓴다.

   롯데택배 ALPS에 넣을 이름·연락처·주소·품목만 뽑아낸다.
   - 앱코리아(카페24 관리자) 주문 상세의 '수신자정보' 블록
       수신자 / 우편번호 / 주소(2줄) / 전화번호 / 휴대전화 / 전달글
   - 스마트스토어 '상품주문정보 조회' + '배송지 정보'
       상품명 / 구매자명 / 주문수량 / 수취인명 / 연락처1 / 배송지(2줄) / 배송메모
   - 그 밖의 카페24·카톡·직접 쓴 글 (라벨이 있어도 없어도)
   - '구매 내역' 표를 같이 복사한 경우 상품명 칸 찾기

   규칙 몇 가지 (사용자가 겪은 실제 화면 기준):
   · 수취인명이 있으면 구매자명보다 먼저 쓴다 (받는 사람 이름이 라벨에 찍혀야 한다).
   · 주소가 여러 줄이면 공백 하나로 붙이고, `South Korea (Republic of)` 같은 나라 줄은 버린다.
   · 우편번호가 주소 앞에 `[55759]` 처럼 붙어 있으면 떼어 따로 담는다.
   · 탭으로 구분된 라벨/값, `라벨: 값`, `라벨 값` 세 가지를 모두 읽는다.
   · 한 번에 여러 건을 붙여넣으면 사람(수취인)마다 한 건으로 나눈다.

   이 파일은 화면에 아무것도 그리지 않는다. 파싱만 하고, 고객 정보를
   저장하지도 바깥으로 보내지도 않는다.
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KDWPaste = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var VERSION = '1.0.0';

  /* ---------- 라벨 사전 ----------
     왼쪽 이름은 앱들이 쓰는 칸 이름, 오른쪽은 화면에 찍히는 라벨(띄어쓰기 무시). */
  var FIELDS = [
    ['name', /^(수신자명|수신자|수취인명|수취인|수하인명|수하인|수령인명|수령인|받는분명|받는분|받는사람|받으시는분|받는이|성명|성함|고객명|이름|예금주)$/i],
    ['buyer', /^(구매자명|구매자|주문자명|주문자|회원명|주문자성명)$/i],
    ['zip', /^(우편번호|우편번호\(5자리\)|배송지우편번호|수취인우편번호|주소우편번호|우편|zipcode|zip)$/i],
    ['addr2', /^(상세주소|주소상세|나머지주소|상세주소1|상세주소2)$/],
    ['addr', /^(주소|배송지|배송지주소|수령인주소|수령인주소\(전체\)|주소\(전체\)|기본주소|도로명주소|도로명|지번주소|받는주소|수취인주소|배송주소|주소1)$/],
    ['msg', /^(배송메모|배송메세지|배송메시지|배송요청사항|배송요청|요청사항|전달글|전달사항|메모|메시지)$/],
    ['qty', /^(주문수량|수량|구매수량|구매수|개수|수량\(개\))$/],
    ['item', /^(상품명|제품명|품목|품목명|상품|주문상품명|노출상품명|상품이름|상품정보)$/],
    ['orderNo', /^(상품주문번호|주문번호|주문서번호|주문코드|주문아이디|주문no|주문고유번호)$/i],
    ['status', /^(상품주문상태|주문상태|배송상태|배송상태명)$/],
    ['phoneAny', /^(전화번호|전화|연락처|연락처1|연락처2|전화번호1|전화번호2|휴대전화|휴대폰|핸드폰|모바일|휴대전화번호|휴대폰번호|핸드폰번호|유선전화|일반전화|집전화|배송지전화번호|수취인전화번호|수령인전화번호|수취인연락처1|수취인연락처2|수신자전화번호|수신자휴대전화)$/]
  ];

  /* 값이 이런 말뿐이면 라벨이 아니라 화면 제목이다 (예: '배송지 정보') */
  var STOP_VALUE = /^(정보|내역|상세|상세정보|목록|조회|선택|변경|입력|확인|관리|없음|-|--|n|y)$/i;

  /* 화면의 구역 제목 — 이름·주소·품목으로 쓰면 안 되는 줄 */
  var HEADING = /^(수신자정보|수취인정보|주문자정보|구매\s*내역|배송지\s*정보|주문\s*상세정보|상품주문정보(\s*조회)?|주문\s*옵션|주문\s*처리\s*이력|배송\s*정보|주문\s*정보|결제\s*정보|상품\s*정보|배송\s*조회)$/;
  function isHeading(s) { return HEADING.test(squeeze(s)); }

  /* ---------- 글 다듬기 ---------- */
  function norm(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00a0\u2007\u202f]/g, ' ')
      .replace(/[\u200b-\u200f\ufeff]/g, '');
  }
  function squeeze(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function digits(s) { return String(s == null ? '' : s).replace(/[^0-9]/g, ''); }

  function isCountry(s) {
    var t = String(s || '').trim();
    if (!t) return false;
    if (/\(Republic\s+of\)/i.test(t)) return true;
    return /^(south\s*korea|korea|republic\s*of\s*korea|대한민국|한국|korea,\s*republic\s*of)$/i.test(t);
  }
  function isPhoneLike(s) {
    var t = String(s || '').trim();
    if (!/^[+0-9][0-9\-().\s]{6,19}$/.test(t)) return false;
    var d = digits(t);
    return d.length >= 8 && d.length <= 13;
  }

  function fieldOfLabel(label) {
    var raw = String(label || '').replace(/\s+/g, '').replace(/[:：]$/, '');
    if (!raw) return '';
    for (var i = 0; i < FIELDS.length; i++) {
      if (FIELDS[i][1].test(raw)) return FIELDS[i][0];
    }
    return '';
  }

  /* ---------- 한 줄 → 라벨/값 ---------- */
  /* 탭으로 나뉜 줄, `라벨: 값`, `라벨 값` 을 모두 읽는다. 라벨을 못 알아보면 null. */
  function splitKV(line) {
    var s = String(line == null ? '' : line);
    var i, f, lab, cells, m, words, k, cand;

    if (s.indexOf('\t') >= 0) {
      cells = s.split('\t');
      lab = cells[0].trim();
      f = lab ? fieldOfLabel(lab) : '';
      if (f && lab.length <= 20) {
        return { field: f, label: lab, value: squeeze(cells.slice(1).join(' ')), cells: cells };
      }
      return null;
    }

    m = /^([^:：]{1,20})[:：]\s*(.*)$/.exec(s);
    if (m) {
      lab = m[1].trim();
      f = fieldOfLabel(lab);
      if (f) return { field: f, label: lab, value: squeeze(m[2]) };
    }

    /* 라벨 + 공백 + 값 — 라벨은 한 낱말~세 낱말까지만 본다 */
    words = squeeze(s).split(' ');
    for (k = 1; k <= Math.min(3, words.length - 1); k++) {
      cand = words.slice(0, k).join(' ');
      f = fieldOfLabel(cand);
      if (f) return { field: f, label: cand, value: words.slice(k).join(' ') };
    }
    return null;
  }

  /* ---------- 글 전체 → 줄 단위 목록 ----------
     주소는 값이 다음 줄로 넘어가는 경우가 많아(앱코리아 주소 2줄, 스마트스토어 배송지 2줄)
     주소 라벨 뒤에 이어지는 줄을 붙여 준다. 나라 줄은 버린다. */
  function scan(text) {
    var lines = norm(text).split('\n');
    var out = [], i = 0;

    while (i < lines.length) {
      var line = lines[i].replace(/[ ]+$/, '');   /* 줄 끝의 칸 띄어쓰기만 지운다(탭은 라벨 구분자라 남긴다) */
      if (!line.trim()) { out.push({ kind: 'blank' }); i++; continue; }

      var kv = splitKV(line);
      if (!kv) {
        out.push({ kind: 'text', value: squeeze(line), cells: line.split('\t') });
        i++;
        continue;
      }

      var vals = [];
      if (kv.value && !STOP_VALUE.test(kv.value)) vals.push(kv.value);

      if (kv.field === 'addr' || kv.field === 'addr2') {
        var j = i + 1, extra = 0;
        while (j < lines.length && extra < 5) {
          var nx = lines[j].replace(/[ ]+$/, '');
          if (!nx.trim()) break;                       /* 빈 줄에서 멈춘다 */
          if (splitKV(nx)) break;                      /* 다음 라벨이 왔다 */
          if (isCountry(nx)) { j++; continue; }        /* South Korea (Republic of) 는 버린다 */
          if (isPhoneLike(nx)) break;
          if (isHeading(nx)) break;
          vals.push(squeeze(nx));
          extra++; j++;
        }
        i = j;
        out.push({ kind: 'kv', field: kv.field, label: kv.label, value: vals.join(' ').trim() });
        continue;
      }

      out.push({ kind: 'kv', field: kv.field, label: kv.label, value: vals.join(' ').trim(), cells: kv.cells });
      i++;
    }
    return out;
  }

  /* ---------- 주소 합치기 ---------- */
  function joinAddress(parts) {
    var out = [];
    (parts || []).forEach(function (p) {
      String(p == null ? '' : p).split('\n').forEach(function (one) {
        var s = squeeze(one).replace(/^[,·ㆍ]+|[,·ㆍ]+$/g, '');
        if (!s) return;
        if (isCountry(s)) return;
        if (/^(주소|배송지|주소지)$/.test(s)) return;
        if (out.length && out[out.length - 1] === s) return;
        out.push(s);
      });
    });
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }

  /* 주소 앞에 붙은 우편번호 떼어 내기 : `[55759] 전북…`, `(55759) 전북…`, `55759 전북…` */
  function takeZipFromAddr(o) {
    if (!o || o.zip) return o;
    var s = String(o.addr || '');
    var m = /^[\[(]?(\d{5})[\])]?[\s,]*(.+)$/.exec(s);
    if (m && /[가-힣]/.test(m[2])) { o.zip = m[1]; o.addr = squeeze(m[2]); }
    return o;
  }

  /* ---------- 전화번호 ---------- */
  /* 이미 `010-2662-5491` 처럼 보기 좋게 적힌 번호는 그대로 둔다.
     `+82 10-1234-5678` 만 국내 표기로 되돌린다. */
  function normPhone(v) {
    var s = String(v == null ? '' : v).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var d = digits(s);
    if (d.length < 8 || d.length > 13) return '';
    if (/^\+?82/.test(s.replace(/\s/g, ''))) {
      d = '0' + d.replace(/^82/, '');
      s = d;
    }
    if (/^0?10\d{8}$/.test(d) && d.length === 11) { /* 그대로 둔다 */ }
    return s.replace(/^\+/, '');
  }
  function isMobileNo(v) { return /^01[016789]/.test(digits(v)); }
  function pushPhones(o, value) {
    String(value || '').split(/[\/,;]|\s{2,}/).forEach(function (one) {
      var p = normPhone(one);
      if (!p) return;
      for (var i = 0; i < o.phones.length; i++) if (digits(o.phones[i]) === digits(p)) return;
      o.phones.push(p);
    });
  }

  /* ---------- 상품명 ---------- */
  function plausibleItem(s) {
    s = String(s == null ? '' : s).trim();
    if (s.length < 2 || s.length > 90) return false;
    if (/^[\d,.()\-\s%]+$/.test(s)) return false;                 /* 숫자·금액만 */
    if (/^[A-Z0-9_\-()]+$/i.test(s)) return false;                /* 상품코드·고유번호 */
    if (/\d{6,}/.test(s)) return false;                           /* 긴 숫자(코드·전화) */
    if (!/[가-힣]/.test(s) && !/[A-Za-z]{3,}/.test(s)) return false;
    if (/^(이미지|상품명|모델명|고유번호|수량|단가|금액|배송비|합계|총액|배송료|옵션|주문|없음)$/.test(s)) return false;
    return true;
  }
  /* '구매 내역' 표를 같이 복사한 경우 — `상품명` 칸의 값을 찾는다.
     표 칸이 접혀 열이 밀려도(이미지 칸이 비어 있는 경우) 가장 그럴듯한 칸을 고른다. */
  function itemFromTable(entries) {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.kind !== 'text') continue;
      var cells = (e.cells || []).map(function (c) { return squeeze(c); });
      var at = -1;
      for (var c = 0; c < cells.length; c++) {
        if (/^(상품명|품목명|주문상품명|상품)$/.test(cells[c])) { at = c; break; }
      }
      if (at < 0) continue;
      for (var j = i + 1; j < entries.length && j <= i + 6; j++) {
        var t = entries[j];
        if (t.kind !== 'text') continue;
        var cs = (t.cells || []).map(function (x) { return squeeze(x); });
        if (cs[at] && plausibleItem(cs[at])) return cs[at];
        var best = '';
        cs.forEach(function (x) { if (plausibleItem(x) && x.length > best.length) best = x; });
        if (best) return best;
      }
    }
    return '';
  }

  /* ---------- 라벨 없는 글 ---------- */
  function looksName(s) {
    var t = squeeze(s);
    if (!/^[가-힣]{2,5}$/.test(t)) return false;
    if (fieldOfLabel(t)) return false;
    if (isHeading(t)) return false;
    if (/(정보|내역|상세|목록|조회|이력|합계|금액|배송|주문|상품|구매|수신|수취|회원|옵션|결제|처리|현황|요청)/.test(t)) return false;
    return !/^(주소|배송지|상품명|수량|전화|휴대폰|주문|결제|배송|정보|내역|합계|금액)$/.test(t);
  }
  function looksAddr(s) {
    var t = squeeze(s);
    if (t.length < 8 || !/[가-힣]/.test(t)) return false;
    if (!/(특별시|광역시|특별자치시|특별자치도|도|시|군|구|읍|면)/.test(t)) return false;
    return /(로|길|동|리|번지|\d+\s*(층|호)|\d+-\d+|\d)/.test(t);
  }
  function looksZip(s) { return /^\d{5}$/.test(squeeze(s)); }

  /* ---------- 주문 한 건 만들기 ---------- */
  function buildOrder(entries) {
    var o = {
      name: '', buyer: '', zip: '', addr: '', addr2: '',
      phones: [], items: [], qty: '', msg: '', orderNo: '', status: '',
      mall: '', sourceText: ''
    };
    var addrParts = [], addr2Parts = [], texts = [];

    entries.forEach(function (e) {
      if (e.kind === 'kv') {
        var v = squeeze(e.value);
        switch (e.field) {
          case 'name': if (!o.name && v) o.name = v; break;
          case 'buyer': if (!o.buyer && v) o.buyer = v; break;
          case 'zip': if (!o.zip && v) o.zip = digits(v).slice(0, 5) || v; break;
          case 'addr': if (v) addrParts.push(v); break;
          case 'addr2': if (v) addr2Parts.push(v); break;
          case 'phoneAny': pushPhones(o, v); break;
          case 'item': if (v && plausibleItem(v)) o.items.push(v); break;
          case 'qty': if (!o.qty && v) o.qty = digits(v) || v; break;
          case 'msg': if (!o.msg && v) o.msg = v; break;
          case 'orderNo': if (!o.orderNo && v) o.orderNo = v; break;
          case 'status': if (!o.status && v) o.status = v; break;
        }
      } else if (e.kind === 'text') {
        texts.push(e);
      }
    });

    o.addr = joinAddress(addrParts);
    o.addr2 = joinAddress(addr2Parts);

    /* 라벨이 하나도 없거나 비어 있는 칸은 글 모양을 보고 채운다 (카톡·직접 쓴 글) */
    texts.forEach(function (t) {
      var v = squeeze(t.value);
      if (!v) return;
      if (isHeading(v)) return;
      if (!o.phones.length && isPhoneLike(v)) { pushPhones(o, v); return; }
      if (!o.zip && looksZip(v)) { o.zip = v; return; }
      if (!o.addr && looksAddr(v)) { o.addr = joinAddress([v]); return; }
      if (!o.name && looksName(v)) { o.name = v; return; }
    });

    /* 한 줄에 이름·전화·주소가 같이 있는 글 (예: `홍길동 010-1234-5678 서울 …`) */
    if ((!o.name || !o.phones.length) && texts.length) {
      for (var i = 0; i < texts.length; i++) {
        var line = squeeze(texts[i].value);
        var pm = /(0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4})/.exec(line.replace(/\s+/g, ' '));
        if (!pm) continue;
        if (!o.phones.length) pushPhones(o, pm[1]);
        if (!o.name) {
          var before = squeeze(line.slice(0, pm.index).replace(/[,:]$/, ''));
          if (looksName(before)) o.name = before;
        }
        if (!o.addr) {
          var after = squeeze(line.slice(pm.index + pm[1].length).replace(/^[,]/, ''));
          if (looksAddr(after)) o.addr = joinAddress([after]);
        }
        break;
      }
    }

    if (!o.name && o.buyer) o.name = o.buyer;   /* 받는 사람 이름이 없을 때만 주문자 이름 */

    if (!o.items.length) {
      var fromTable = itemFromTable(texts);
      if (fromTable) o.items.push(fromTable);
    }
    if (!o.items.length) {
      /* 남은 글 중 상품처럼 생긴 줄 — 주소·이름으로 이미 쓰인 줄은 건너뛴다 */
      for (var k = 0; k < texts.length; k++) {
        var tv = squeeze(texts[k].value);
        if (!tv || tv === o.name || tv === o.addr) continue;
        if (isHeading(tv)) continue;
        if (plausibleItem(tv) && tv.length >= 3) { o.items.push(tv); break; }
      }
    }

    o.item = o.items.join('\n');
    o.zip = digits(o.zip);
    takeZipFromAddr(o);
    o.mobile = '';
    o.tel = '';
    o.phones.forEach(function (p) {
      if (!o.mobile && isMobileNo(p)) o.mobile = p;
      else if (!o.tel && !isMobileNo(p)) o.tel = p;
    });
    if (!o.mobile && !o.tel && o.phones.length) o.tel = o.phones[0];
    o.phone = o.mobile || o.tel || '';
    o.qty = o.qty || '1';
    o.ready = !!(o.name && (o.addr || o.phones.length));
    return o;
  }

  /* ---------- 어느 쇼핑몰인지 ---------- */
  function detectMall(text) {
    var t = norm(text);
    if (/앱코리아|앱코[\s:)]|appkorea|APPKOREA/.test(t)) return 'appkorea';
    if (/카페24|cafe24|echosting|에코스팅/i.test(t)) return 'cafe24';
    if (/상품주문번호|수취인명|연락처1|스마트스토어|smartstore/i.test(t)) return 'smartstore';
    if (/수신자정보|수신자\s|우편번호|전달글|수령인/.test(t)) return 'cafe24';
    return 'etc';
  }

  /* ---------- 여러 건 나누기 ---------- */
  function parse(text) {
    var entries = scan(text);
    var blocks = [], cur = [];
    entries.forEach(function (e) {
      /* 수취인 이름이 또 나오면 다음 사람으로 넘어간다 */
      if (e.kind === 'kv' && e.field === 'name' && squeeze(e.value) && hasName(cur)) {
        blocks.push(cur); cur = [];
      }
      cur.push(e);
    });
    blocks.push(cur);

    var mall = detectMall(text);
    var out = [];
    blocks.forEach(function (b) {
      var o = buildOrder(b);
      if (!o.name && !o.addr && !o.phones.length && !o.items.length) return;
      o.mall = mall;
      o.sourceText = norm(text).trim();
      out.push(o);
    });
    return out;
  }
  function hasName(entries) {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.kind === 'kv' && e.field === 'name' && squeeze(e.value)) return true;
    }
    return false;
  }

  /* ---------- ALPS로 넘길 값 ---------- */
  /* 택배주소출력·쿠팡택배가 같은 모양으로 확장프로그램에 넘긴다. */
  function alpsPayload(o, extra) {
    if (!o) return null;
    var phone = String(o.phone || o.mobile || o.tel || '').trim();
    var mob = isMobileNo(phone);
    var p = {
      name: String(o.name || '').trim(),
      phone: phone,
      mobile: mob ? phone : '',
      tel: mob ? '' : phone,
      addr: String((o.addr || '') + (o.addr2 ? ' ' + o.addr2 : '')).trim(),
      zip: digits(o.zip || ''),
      item: String(o.item || '').trim(),
      ts: Date.now()
    };
    if (extra) Object.keys(extra).forEach(function (k) { if (extra[k] != null) p[k] = extra[k]; });
    return p;
  }
  function alpsClipboard(p) {
    if (!p) return '';
    return '[KDW-ALPS]' + JSON.stringify({
      name: p.name, phone: p.phone, mobile: p.mobile, tel: p.tel, addr: p.addr, item: p.item
    });
  }

  return {
    version: VERSION,
    parse: parse,
    parseOne: function (t) { var a = parse(t); return a.length ? a[0] : null; },
    detectMall: detectMall,
    alpsPayload: alpsPayload,
    alpsClipboard: alpsClipboard,
    isMobileNo: isMobileNo,
    normPhone: normPhone,
    splitKV: splitKV,
    scan: scan
  };
});
