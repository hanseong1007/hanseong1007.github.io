/**
 * 경덕농수산 · 택배주소출력 거래처 시트 (parcel-label)
 * - 거래처목록 시트: 코드 | 고객명 | 전화번호 | 휴대폰 | 주소 | 사업장주소
 * - 계정 확인은 통합포털 공용 계정 시트(users_get)에서 실시간으로 받아 검증한다.
 * - 비밀번호를 아는 사람만 임시 토큰을 받고, 그 토큰으로만 목록·수정·삭제가 된다.
 * (토큰은 비밀번호에서 파생되지 않으므로, 공개된 계정 해시만으로는 만들 수 없다)
 *
 * 2026-12-08 수정 (시트 연결·저장 오류)
 *  · token = 포털(인증 서버) 세션 토큰, stoken = 이 앱의 시트 토큰(180일)으로 나눴다.
 *    화면이 포털 토큰을 token 칸에 덮어써서 목록·저장·삭제가 늘 '로그인 정보가 만료되었습니다'로 실패했다.
 *  · 계정 목록(users_get)은 포털 토큰을 함께 보내야 받을 수 있다(2026-11-27 인증 서버 변경).
 *    토큰 없이 부르면 usersJson 이 없어 JSON.parse(undefined) 로 '\"undefined\" is not valid JSON' 오류가 났다.
 *  · action=stoken: 포털 로그인만으로 이 앱의 시트 토큰을 발급한다 → 포털에서 들어오면 비밀번호를 다시 묻지 않는다.
 */
var REV = 'pl2026-12-08a';
var SHEET_NAME = '거래처목록';
var SHARED_USERS = 'https://script.google.com/macros/s/AKfycbx8vtZ9wxfqwEUhuIC5hhV5dncN7IbVmrbjbPS93hfibfXAxMpwx-YtCGiqHeZXfEY81Q/exec';
var TOKEN_DAYS = 180;
var COLS = 6;
var SEC_APP = 'parcel';

function doGet(e) { return handle_(e); }
function doPost(e) { return handle_(e); }

function jsonOut_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(e) {
  var req = {};
  var p = (e && e.parameter) || {}, k;
  for (k in p) req[k] = p[k];
  try {
    if (e && e.postData && e.postData.contents) {
      var b = JSON.parse(e.postData.contents);
      if (b && typeof b === 'object') for (k in b) req[k] = b[k];
    }
  } catch (err) {}
  if (typeof req.row === 'string') { try { req.row = JSON.parse(req.row); } catch (e2) { req.row = {}; } }
  var action = String(req.action || 'ping');
  try {
    if (action === 'login') return jsonOut_(login_(req));
    if (action === 'stoken') return jsonOut_(stoken_(req));
    if (action === 'ping') return jsonOut_(ping_());
    var who = auth_(req);
    if (!who.ok) return jsonOut_({ ok: false, error: who.error, needLogin: true });
    if (action === 'list') return jsonOut_(list_(req));
    if (action === 'save') return jsonOut_(save_(req, who));
    if (action === 'del') return jsonOut_(del_(req, who));
    return jsonOut_({ ok: false, error: '알 수 없는 요청: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ---------------- 시트 ---------------- */
function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    /* 첫 시트에 이미 자료가 있으면 그 시트를 쓴다(가져오기 직후 'Sheet1' 이름 그대로) */
    var first = ss.getSheets()[0];
    if (first && first.getLastRow() > 1 && first.getName() !== SHEET_NAME) {
      try { first.setName(SHEET_NAME); } catch (e) {}
      sh = first;
    } else {
      sh = ss.insertSheet(SHEET_NAME);
      sh.getRange(1, 1, 1, COLS).setValues([['코드', '고객명', '전화번호', '휴대폰', '주소', '사업장주소']]);
    }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, COLS).setValues([['코드', '고객명', '전화번호', '휴대폰', '주소', '사업장주소']]);
  }
  return sh;
}

function count_(sh) {
  var lr = sh.getLastRow();
  if (lr < 2) return 0;
  var codes = sh.getRange(2, 1, lr - 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < codes.length; i++) if (String(codes[i][0]).trim() !== '') n++;
  return n;
}

function rowObj_(r) {
  return {
    code: String(r[0] == null ? '' : r[0]).trim(),
    name: String(r[1] == null ? '' : r[1]).trim(),
    tel: String(r[2] == null ? '' : r[2]).trim(),
    mobile: String(r[3] == null ? '' : r[3]).trim(),
    addr: String(r[4] == null ? '' : r[4]).trim(),
    biz: String(r[5] == null ? '' : r[5]).trim()
  };
}

function ping_() {
  var sh = sheet_();
  return { ok: true, revision: REV, total: count_(sh), sheet: sh.getName(), at: new Date().toISOString() };
}

function list_(req) {
  var sh = sheet_();
  var lr = sh.getLastRow();
  if (lr < 2) return { ok: true, revision: REV, total: 0, rows: [], page: 1, pages: 1 };
  var size = Math.max(100, Math.min(1500, parseInt(req.size, 10) || 900));
  var values = sh.getRange(2, 1, lr - 1, COLS).getValues();
  var all = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === '' && String(values[i][1]).trim() === '') continue;
    var o = rowObj_(values[i]);
    all.push([o.code, o.name, o.tel, o.mobile, o.addr, o.biz]);
  }
  var pages = Math.max(1, Math.ceil(all.length / size));
  var page = Math.max(1, Math.min(pages, parseInt(req.page, 10) || 1));
  var from = (page - 1) * size;
  return { ok: true, revision: REV, total: all.length, page: page, pages: pages, size: size,
           rows: all.slice(from, from + size), at: new Date().toISOString() };
}

function save_(req, who) {
  var row = req.row || {};
  var name = String(row.name || '').trim();
  var code = String(row.code || '').trim();
  if (!name && !code) return { ok: false, error: '고객명이 비어 있습니다' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_();
    var lr = sh.getLastRow();
    var values = lr > 1 ? sh.getRange(2, 1, lr - 1, COLS).getValues() : [];
    var idx = -1;
    for (var i = 0; i < values.length; i++) {
      if (code && String(values[i][0]).trim() === code) { idx = i; break; }
    }
    if (!code) code = nextCode_(values);
    var rec = [code, name, String(row.tel || '').trim(), String(row.mobile || '').trim(),
               String(row.addr || '').trim(), String(row.biz || '').trim()];
    if (idx >= 0) {
      sh.getRange(idx + 2, 1, 1, COLS).setValues([rec]);
    } else {
      sh.appendRow(rec);
    }
    return { ok: true, revision: REV, saved: rowObj_(rec), created: idx < 0, by: who.id, total: count_(sh) };
  } finally {
    lock.releaseLock();
  }
}

function del_(req, who) {
  var code = String(req.code || '').trim();
  if (!code) return { ok: false, error: '코드가 없습니다' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_();
    var lr = sh.getLastRow();
    if (lr < 2) return { ok: false, error: '지울 거래처가 없습니다' };
    var codes = sh.getRange(2, 1, lr - 1, 1).getValues();
    for (var i = 0; i < codes.length; i++) {
      if (String(codes[i][0]).trim() === code) {
        sh.deleteRow(i + 2);
        return { ok: true, revision: REV, deleted: code, by: who.id, total: count_(sh) };
      }
    }
    return { ok: false, error: '코드 ' + code + ' 거래처를 찾지 못했습니다' };
  } finally {
    lock.releaseLock();
  }
}

function nextCode_(values) {
  var max = 0;
  for (var i = 0; i < values.length; i++) {
    var c = parseInt(String(values[i][0]).replace(/[^0-9]/g, ''), 10);
    if (!isNaN(c) && c > max) max = c;
  }
  return String(max + 1);
}

/* ---------------- 계정 · 토큰 ---------------- */
function sha256hex_(s) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < raw.length; i++) {
    var v = (raw[i] < 0 ? raw[i] + 256 : raw[i]).toString(16);
    out += v.length === 1 ? '0' + v : v;
  }
  return out;
}

/* 계정 목록은 포털(인증 서버) 토큰이 있어야 받을 수 있다 (2026-11-27 인증 서버 변경).
   토큰 없이 부르면 인증 서버가 {ok:false, needLogin:true} 만 돌려주고 usersJson 이 없어
   JSON.parse(undefined) → '"undefined" is not valid JSON' 오류가 났다. (2026-12-08 수정) */
function sharedUsers_(token) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('users');
  if (hit) {
    try { return JSON.parse(hit); } catch (err) {}
  }
  var url = SHARED_USERS + '?action=users_get&t=' + Date.now();
  if (token) url += '&token=' + encodeURIComponent(String(token));
  var res = UrlFetchApp['fetch'](url, { muteHttpExceptions: true });
  var j = null;
  try { j = JSON.parse(res.getContentText() || '{}'); } catch (err) { j = null; }
  if (!j) throw new Error('계정 목록을 읽지 못했습니다');
  if (!j.usersJson) {
    if (j.needLogin) throw new Error('포털 로그인이 만료되었습니다 · 포털에서 다시 로그인해 주세요');
    throw new Error('계정 목록을 받지 못했습니다' + (j.error ? ' (' + j.error + ')' : ''));
  }
  var doc = null;
  try { doc = JSON.parse(j.usersJson); } catch (err) { doc = null; }
  if (!doc || !doc.users) throw new Error('계정 목록을 읽지 못했습니다');
  cache.put('users', JSON.stringify(doc.users || []), 300);
  return doc.users || [];
}

function login_(req) {
  var id = String(req.id || '').trim().toLowerCase();
  var pw = String(req.pw || '');
  if (!id || !pw) return { ok: false, error: '아이디와 비밀번호를 넣어 주세요' };
  var users = sharedUsers_(req.token), u = null;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].id || '').toLowerCase() === id) { u = users[i]; break; }
  }
  if (!u) return { ok: false, error: '등록되지 않은 아이디입니다' };
  if (u.active === false) return { ok: false, error: '사용이 중지된 계정입니다' };
  var salt = String(u.salt || '');
  var want = String((u.hashes && u.hashes.portal) || u.hash || '');
  if (!salt || !want) return { ok: false, error: '통합포털에서 한 번 로그인해 비밀번호를 등록해 주세요' };
  if (sha256hex_('p1|' + salt + '|' + pw) !== want) return { ok: false, error: '비밀번호가 맞지 않습니다' };
  return issueToken_(id, u.name || id, (id === 'admin' || u.role === 'admin') ? 'admin' : 'user');
}

/* 이 앱의 시트 토큰 발급 (비밀번호 확인 또는 포털 인증을 통과한 뒤에만 부른다) */
function issueToken_(id, name, role) {
  var token = Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + TOKEN_DAYS * 24 * 3600 * 1000;
  var props = PropertiesService.getScriptProperties();
  props.setProperty('tok|' + token, JSON.stringify({ id: id, exp: exp, at: Date.now() }));
  /* 만료된 옛 토큰이 속성 한도를 넘기지 않게 가끔 정리한다 */
  try {
    var n = Number(props.getProperty('tokn') || '0') + 1;
    props.setProperty('tokn', String(n));
    if (n % 20 === 0) {
      var all = props.getProperties(), now = Date.now(), k;
      for (k in all) {
        if (k.indexOf('tok|') !== 0) continue;
        try { var r = JSON.parse(all[k]); if (!r || !r.exp || r.exp < now) props.deleteProperty(k); }
        catch (e2) { props.deleteProperty(k); }
      }
    }
  } catch (e3) {}
  return { ok: true, revision: REV, token: token, exp: exp, id: id, name: name || id,
           role: (id === 'admin' || role === 'admin') ? 'admin' : 'user' };
}

/* 포털(인증 서버) 토큰이 진짜인지 확인한다 — 확인 결과는 10분간 기억한다 */
function secVerify_(token) {
  token = String(token || '').trim();
  if (!token) return { ok: false, error: 'auth_required' };
  var cache = null, ck = '';
  try {
    cache = CacheService.getScriptCache();
    ck = 'tk_' + token.slice(-48) + '_' + SEC_APP;
    var hit = cache.get(ck);
    if (hit) return JSON.parse(hit);
  } catch (eC) { cache = null; }
  try {
    var res = UrlFetchApp['fetch'](SHARED_USERS, {
      method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      payload: JSON.stringify({ action: 'verify', token: token, app: SEC_APP })
    });
    var j = null;
    try { j = JSON.parse(res.getContentText() || '{}'); } catch (eP) { j = null; }
    var out = (j && j.ok === true) ? { ok: true, user: j.user || null } : { ok: false, error: (j && j.error) || 'auth_failed' };
    try { if (cache) cache.put(ck, JSON.stringify(out), 600); } catch (e2) {}
    return out;
  } catch (err) {
    return { ok: false, error: 'auth_unreachable' };
  }
}

/* 포털 로그인만으로 이 앱의 시트 토큰을 받는다 — 앱에서 비밀번호를 다시 묻지 않는다 */
function stoken_(req) {
  var v = secVerify_(req && req.token);
  if (!v.ok) return { ok: false, error: 'auth_required', needLogin: true };
  var user = v.user || {};
  var id = String(user.id || '').trim().toLowerCase();
  if (!id) return { ok: false, error: 'auth_required', needLogin: true };
  var name = user.name || id;
  var role = user.role || 'user';
  try {
    var users = sharedUsers_(req && req.token), hit = null;
    for (var i = 0; i < users.length; i++) {
      if (String(users[i].id || '').toLowerCase() === id) { hit = users[i]; break; }
    }
    if (hit) {
      if (hit.active === false) return { ok: false, error: '사용이 중지된 계정입니다' };
      var isAdmin = String(hit.role || '') === 'admin' || id === 'admin' || id === '0001';
      if (!isAdmin && hit.menus && hit.menus.length && hit.menus.indexOf(SEC_APP) < 0) {
        return { ok: false, error: '이 화면을 쓸 권한이 없습니다' };
      }
      name = hit.name || name;
      role = hit.role || role;
    }
  } catch (e) {}
  return issueToken_(id, name, role);
}

function auth_(req) {
  /* stoken = 이 앱의 시트 토큰(180일), token = 포털 세션 토큰 (2026-12-08 분리) */
  var token = String(req.stoken || req.token || '').trim();
  if (!token) return { ok: false, error: '로그인이 필요합니다' };
  var raw = PropertiesService.getScriptProperties().getProperty('tok|' + token);
  if (!raw) return { ok: false, error: '로그인 정보가 만료되었습니다' };
  var rec;
  try { rec = JSON.parse(raw); } catch (err) { return { ok: false, error: '로그인 정보를 읽지 못했습니다' }; }
  if (!rec || !rec.exp || rec.exp < Date.now()) return { ok: false, error: '로그인 정보가 만료되었습니다' };
  return { ok: true, id: rec.id };
}

/* 에디터에서 한 번 실행해 시트 상태를 확인할 때 쓴다 */
function checkSheet() {
  var info = ping_();
  Logger.log(JSON.stringify(info));
  return info;
}
