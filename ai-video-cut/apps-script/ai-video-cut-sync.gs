/**
 * ✂️ AI 영상편집기 — 구글 시트 동기화 서버 (Google Apps Script)
 * ================================================================
 * 이 코드는 암호문만 보관합니다. 프로젝트(대본·컷 구간·자막)·자막 설정·프리셋·Groq 키는
 * 브라우저에서 AES-256-GCM 으로 잠근 {iv, ct} 로만 올라오고, 시트에는 평문으로 남지 않습니다.
 * 동기화 암호는 사용자의 기기 안에만 있습니다.
 *
 * 쓰는 법
 *  1. 구글 시트 「AI영상편집기 동기화」에서 확장 프로그램 → Apps Script 를 엽니다.
 *  2. 이 코드를 붙여 넣고 저장합니다.
 *  3. 배포 → 새 배포 → 유형 '웹앱' · 실행 '나' · 액세스 '모든 사용자' 로 배포합니다.
 *  4. 나온 /exec 주소를 앱 설정 → 구글 시트 동기화에 붙여 넣고 암호(6자 이상)를 정해 연결합니다.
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
/* 시트에 붙은(컨테이너 바인딩) 스크립트가 아니어도 이 시트를 쓴다 */
var SPREADSHEET_ID = '1MfEQekyobC5dz8MFmjEyzVXC-RDqho9iv0EmFMyjMXQ';

function getSS_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (!ss) ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  return ss;
}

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
    var ss = getSS_();
    if (!ss) throw new Error('이 스크립트를 시트에 붙인 프로젝트에서 배포해 주세요');
    if (action === 'ping') {
      var cur = readDoc_(tab_(ss), norm_(body.doc));
      out = { ok: true, app: 'ai-video-cut', at: Date.now(), rev: cur ? cur.rev : 0 };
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
function norm_(v) { return String(v == null ? '' : v).trim().toLowerCase().slice(0, 64) || 'aivideocut'; }

/* ─────────── 읽기: 2행부터 key/value 를 훑어 meta + chunk 로 되살린다 ─────────── */
function readDoc_(sh, doc) {
  var lr = sh.getLastRow();
  if (lr < 2) return null;
  var rows = sh.getRange(2, 1, lr - 1, 3).getValues();
  var meta = null, chunks = {};
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] == null ? '' : rows[i][0]).trim();
    if (!k) continue;
    if (k === 'meta:' + doc) {
      try { meta = JSON.parse(String(rows[i][1] == null ? '' : rows[i][1])); } catch (e) { meta = null; }
    } else if (k.indexOf('chunk:' + doc + ':') === 0) {
      chunks[k.slice(('chunk:' + doc + ':').length)] = String(rows[i][1] == null ? '' : rows[i][1]);
    }
  }
  if (!meta) return null;
  var n = Number(meta.chunks) || 0, text = '';
  for (var j = 0; j < n; j++) {
    if (!(j in chunks)) return null;      /* 일부가 없으면 깨진 자료로 본다 */
    text += chunks[j];
  }
  return { rev: Number(meta.rev) || 0, at: Number(meta.at) || 0, n: Number(meta.n) || 0,
           iv: String(meta.iv || ''), ct: text };
}

/* ─────────── 쓰기: 동기화 탭을 통째로 다시 쓴다(찌꺼기 행이 남지 않게) ─────────── */
function writeDoc_(sh, doc, meta, text) {
  var lr = sh.getLastRow();
  if (lr >= 2) sh.getRange(2, 1, lr - 1, 3).clearContent();
  var n = Math.ceil(text.length / CHUNK) || 1;
  meta.chunks = n;
  var now = String(Date.now());
  var rows = [['meta:' + doc, JSON.stringify(meta), now]];
  for (var i = 0; i < n; i++) rows.push(['chunk:' + doc + ':' + i, text.slice(i * CHUNK, (i + 1) * CHUNK), now]);
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  return n;
}

function getDoc_(ss, body) {
  var doc = norm_(body.doc);
  var sh = tab_(ss);
  var m = readDoc_(sh, doc);
  if (!m) return { ok: true, doc: doc, rev: 0, at: 0, n: 0, iv: '', ct: '' };
  return { ok: true, doc: doc, rev: m.rev, at: m.at, n: m.n, ct: m.ct, iv: m.iv };
}

function putDoc_(ss, body) {
  var doc = norm_(body.doc);
  var sh = tab_(ss);
  var m = readDoc_(sh, doc);
  var curRev = m ? (Number(m.rev) || 0) : 0;
  var baseRev = body.baseRev == null ? null : Number(body.baseRev);
  if (baseRev != null && baseRev !== curRev) return { ok: false, error: 'conflict', rev: curRev };
  var ct = String(body.ct || ''), iv = String(body.iv || '');
  if (!ct || !iv) return { ok: false, error: 'empty' };
  var next = { rev: curRev + 1, at: Date.now(), n: Number(body.n) || 0, iv: iv };
  var chunks = writeDoc_(sh, doc, next, ct);
  addLog_(ss, { at: next.at, action: 'put', rev: next.rev, n: next.n, bytes: ct.length });
  return { ok: true, rev: next.rev, at: next.at, chunks: chunks };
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
  var ss = getSS_();
  tab_(ss);
  var sh = ss.getSheetByName(T_HELP);
  if (!sh) sh = ss.insertSheet(T_HELP);
  var lines = [
    ['✂️ AI 영상편집기 — 구글 시트 동기화', ''],
    ['', ''],
    ['1', '이 시트는 AI 영상편집기 앱의 암호문만 보관합니다.'],
    ['2', '프로젝트(대본·컷 구간·자막)·자막 설정·프리셋·Groq 키는 암호(AES-256-GCM)로 잠긴 채로만 올라옵니다.'],
    ['3', '영상 파일 자체는 올라가지 않습니다(기기에서만 처리).'],
    ['4', '동기화 암호는 사용자 기기 안에만 있고 이 시트에는 없습니다.'],
    ['5', '앱 설정 → 구글 시트 동기화 에서 암호만 정해 연결하면 폰·PC 가 이어집니다.'],
    ['', ''],
    ['동기화 탭', 'meta / chunk 형태로 암호문 조각이 저장됩니다(직접 고치지 마세요)'],
    ['기록 탭', '저장할 때마다 rev·프로젝트 수·크기가 한 줄씩 남습니다']
  ];
  sh.clear();
  sh.getRange(1, 1, lines.length, 2).setValues(lines);
  sh.setColumnWidth(1, 120);
  sh.setColumnWidth(2, 620);
}
