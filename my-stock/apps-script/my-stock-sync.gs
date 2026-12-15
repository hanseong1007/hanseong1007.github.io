/**
 * 내 주식 관리 — 구글 시트 동기화 서버 (Google Apps Script)
 * ========================================================
 * 이 코드는 암호문만 보관합니다. 종목·수량·평단·매매기록은 브라우저에서
 * AES-256-GCM 으로 잠근 {iv, ct} 로만 올라오고, 시트에는 평문으로 남지 않습니다.
 * 동기화 암호는 사용자의 기기 안에만 있습니다.
 *
 * 쓰는 법
 *  1. 구글 시트를 새로 만들고 메뉴 확장 프로그램 → Apps Script 에 이 코드를 붙여 넣습니다.
 *  2. 배포 → 새 배포 → 유형 '웹앱' · 실행 '나' · 액세스 '모든 사용자' 로 배포합니다.
 *  3. 나온 /exec 주소를 앱 설정 → 구글 시트 동기화에 붙여 넣고 암호(6자 이상)를 정해 연결합니다.
 *
 * action
 *  ping   연결 확인 + 지금 rev
 *  get    {doc}                        암호문 + rev
 *  put    {doc, baseRev, iv, ct, n}    새 암호문 저장 (baseRev 가 다르면 conflict)
 */

var T_DOC = '동기화';
var T_LOG = '기록';
var T_HELP = '사용안내';
var CHUNK = 45000;          /* 시트 한 칸 50,000자 제한 → 잘라서 여러 줄 저장 */
var LOCK_MS = 30000;
var MAX_LOG = 100;

function doGet(e) { return handle_((e && e.parameter) || {}); }
function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {}; } catch (err) { body = {}; }
  var p = (e && e.parameter) || {};
  for (var k in p) if (!(k in body)) body[k] = p[k];
  return handle_(body);
}

function handle_(body) {
  var action = String(body.action || 'get');
  var out;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(LOCK_MS);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('이 스크립트를 시트에 붙인 프로젝트에서 배포해 주세요');
    if (action === 'ping') {
      var cur = readDoc_(tab_(ss), norm_(body.doc));
      out = { ok: true, at: Date.now(), rev: cur ? cur.rev : 0 };
    } else if (action === 'get') {
      out = getDoc_(ss, body);
    } else if (action === 'put') {
      out = putDoc_(ss, body);
    } else {
      out = { ok: false, error: 'unknown_action', action: action };
    }
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
  out.action = action;
  out.serverTime = Date.now();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ─────────── 시트 준비 ─────────── */
function tab_(ss) {
  var sh = ss.getSheetByName(T_DOC);
  if (!sh) {
    sh = ss.insertSheet(T_DOC);
    sh.getRange(1, 1, 1, 3).setValues([['key', 'value', 'updatedAt']]);
    sh.setFrozenRows(1);
    sh.getRange('A:C').setNumberFormat('@');
  }
  return sh;
}
function norm_(v) { return String(v == null ? '' : v).trim().toLowerCase().slice(0, 64) || 'stock'; }

/* A열 key → B열 값 */
function readAll_(sh) {
  var map = {}, lr = sh.getLastRow();
  if (lr < 2) return map;
  var rows = sh.getRange(2, 1, lr - 1, 2).getValues();
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] == null ? '' : rows[i][0]).trim();
    if (!k) continue;
    map[k] = { row: i + 2, v: String(rows[i][1] == null ? '' : rows[i][1]) };
  }
  return map;
}
function writeKV_(sh, key, value, map) {
  if (map && map[key]) {
    sh.getRange(map[key].row, 2, 1, 2).setValues([[value, String(Date.now())]]);
    return;
  }
  sh.appendRow([key, value, String(Date.now())]);
}
function clearPrefix_(sh, prefix, map) {
  Object.keys(map).forEach(function (k) {
    if (k.indexOf(prefix) === 0) sh.getRange(map[k].row, 1, 1, 3).setValues([['', '', '']]);
  });
}
function writeChunks_(sh, prefix, meta, text, map) {
  clearPrefix_(sh, prefix, map);
  var n = Math.ceil(text.length / CHUNK) || 1;
  meta.chunks = n;
  var rows = [];
  for (var i = 0; i < n; i++) rows.push([prefix + '#' + i, text.slice(i * CHUNK, (i + 1) * CHUNK), String(Date.now())]);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  writeKV_(sh, prefix + '#meta', JSON.stringify(meta), map);
}
function readChunks_(prefix, map) {
  var metaRaw = map[prefix + '#meta'];
  if (!metaRaw || !metaRaw.v) return null;
  var meta;
  try { meta = JSON.parse(metaRaw.v); } catch (e) { return null; }
  var n = Number(meta.chunks) || 0, out = '';
  for (var i = 0; i < n; i++) {
    var c = map[prefix + '#' + i];
    if (!c) return null;
    out += c.v;
  }
  meta.text = out;
  return meta;
}

/* ─────────── 문서 하나 ─────────── */
function readDoc_(sh, doc) {
  var map = readAll_(sh);
  var m = readChunks_('doc:' + doc, map);
  if (!m) return null;
  return { rev: Number(m.rev) || 0, at: Number(m.at) || 0, n: Number(m.n) || 0,
           iv: String(m.iv || ''), ct: m.text || '' };
}
function getDoc_(ss, body) {
  var doc = norm_(body.doc);
  var sh = tab_(ss);
  var m = readDoc_(sh, doc);
  if (!m) return { ok: true, doc: doc, rev: 0, at: 0, n: 0, iv: '', ct: '' };
  return { ok: true, doc: doc, rev: m.rev, at: m.at, n: m.n, iv: m.iv, ct: m.ct };
}
function putDoc_(ss, body) {
  var doc = norm_(body.doc);
  var sh = tab_(ss);
  var map = readAll_(sh);
  var m = readChunks_('doc:' + doc, map);
  var curRev = m ? (Number(m.rev) || 0) : 0;
  var baseRev = body.baseRev == null ? null : Number(body.baseRev);
  if (baseRev != null && baseRev !== curRev) return { ok: false, error: 'conflict', rev: curRev };
  var ct = String(body.ct || ''), iv = String(body.iv || '');
  if (!ct || !iv) return { ok: false, error: 'empty' };
  var next = { rev: curRev + 1, at: Date.now(), n: Number(body.n) || 0, iv: iv };
  writeChunks_(sh, 'doc:' + doc, next, ct, map);
  addLog_(ss, { at: next.at, action: 'put', rev: next.rev, n: next.n, bytes: ct.length });
  return { ok: true, rev: next.rev, at: next.at };
}

function addLog_(ss, rec) {
  var sh = ss.getSheetByName(T_LOG);
  if (!sh) {
    sh = ss.insertSheet(T_LOG);
    sh.getRange(1, 1, 1, 5).setValues([['at', 'action', 'rev', 'n', 'bytes']]);
    sh.setFrozenRows(1);
  }
  sh.appendRow([new Date(rec.at), rec.action, String(rec.rev || ''), String(rec.n || ''), String(rec.bytes || '')]);
  var extra = sh.getLastRow() - 1 - MAX_LOG;
  if (extra > 0) sh.deleteRows(2, extra);
}

/* 시트를 처음 만들었을 때 안내 탭을 채워 두고 싶으면 이 함수를 한 번 실행하세요 */
function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  tab_(ss);
  var sh = ss.getSheetByName(T_HELP);
  if (!sh) sh = ss.insertSheet(T_HELP);
  var lines = [
    ['내 주식 관리 — 구글 시트 동기화', ''],
    ['', ''],
    ['1', '이 시트는 내 주식 관리 앱의 암호문만 보관합니다.'],
    ['2', '종목·수량·평단·매매기록은 암호(AES-256-GCM)로 잠긴 채로만 올라옵니다.'],
    ['3', '동기화 암호는 사용자 기기 안에만 있고 이 시트에는 없습니다.'],
    ['4', '앱 설정 → 구글 시트 동기화 에 /exec 주소와 같은 암호를 넣으면 폰·PC 가 이어집니다.'],
    ['', ''],
    ['동기화 탭', 'key/value 형태로 암호문 조각이 저장됩니다(직접 고치지 마세요)'],
    ['기록 탭', '저장할 때마다 rev·건수·크기가 한 줄씩 남습니다']
  ];
  sh.clear();
  sh.getRange(1, 1, lines.length, 2).setValues(lines);
  sh.setColumnWidth(1, 120);
  sh.setColumnWidth(2, 620);
}
