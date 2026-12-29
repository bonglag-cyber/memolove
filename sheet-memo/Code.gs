/**
 * 간단메모장 · Google 시트 + Google 드라이브 백엔드 (Code.gs)
 * ------------------------------------------------------------
 * 사용법
 *  1) 새 구글 시트를 만들고 [확장 프로그램 → Apps Script]를 엽니다.
 *  2) 기본 Code.gs 내용을 지우고 이 파일 전체를 붙여넣은 뒤 저장합니다.
 *  3) [배포 → 새 배포] → 유형: 웹 앱
 *       - 실행 계정: 나
 *       - 액세스 권한: 모든 사용자
 *     로 배포하고 권한을 승인합니다.
 *  4) 나온 웹 앱 주소(끝이 /exec)를 간단메모장의 [⚙️ 연결 설정]에 붙여넣습니다.
 *
 * 시트: 현재 스프레드시트의 "Memos" 시트를 자동으로 만들고
 *       헤더(id | createdAt | updatedAt | title | content | filesJson)를 채웁니다.
 * 드라이브: "간단메모장_첨부파일" 폴더를 자동으로 찾거나 만들어 첨부 파일을 저장합니다.
 *       (저장한 파일은 링크를 아는 사람이 볼 수 있게 공유 설정합니다.)
 *
 * 공개 범위: 보기(list)·작성(create)·첨부·수정(update)은 비밀번호나 로그인 없이 누구나
 *       바로 할 수 있습니다. (배포 액세스: 모든 사용자, SECRET_TOKEN은 기본 빈 값)
 *       삭제(delete)만 DELETE_PASSWORD를 설정했을 때 비밀번호를 확인합니다.
 */

// ── 설정 ──────────────────────────────────────────────
const SHEET_NAME = 'Memos';                 // 메모를 저장할 시트 이름
const FOLDER_NAME = '간단메모장_첨부파일';    // 첨부 파일을 저장할 드라이브 폴더 이름

// 선택: 비밀 토큰을 쓰려면 문자열을 넣으세요. (기본 빈 값 = 검사 안 함)
// 값을 넣으면 웹 화면의 /exec 주소 끝에 &token=값 을 붙여야 합니다.
const SECRET_TOKEN = '';

// 삭제 비밀번호: 메모를 삭제할 때만 확인합니다. (보기·작성·첨부·수정은 누구나 바로 가능)
// 기본 빈 값 = 검사 안 함(지금 쓰는 배포와 그대로 호환).
// 값을 넣으면 삭제 요청의 deletePassword가 같을 때만 행을 지웁니다.
// 화면 설정 모달의 [🔒 삭제 비밀번호]에 같은 값을 넣으면 화면과 서버 양쪽에서 확인합니다.
const DELETE_PASSWORD = '';

const HEADERS = ['id', 'createdAt', 'updatedAt', 'title', 'content', 'filesJson'];

// ── GET: 연결 확인(ping) / 목록(list) ─────────────────
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    checkToken_(params.token);
    const action = String(params.action || 'ping');

    if (action === 'ping') {
      return json_({ ok: true, pong: true, app: '간단메모장', time: new Date().toISOString() });
    }
    if (action === 'list') {
      return json_({ ok: true, memos: listMemos_() });
    }
    return json_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err) {
    return json_({ ok: false, error: errorText_(err) });
  }
}

// ── POST: create / update / delete ────────────────────
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    let body;
    try {
      body = JSON.parse(raw);
    } catch (parseErr) {
      return json_({ ok: false, error: '요청 본문을 읽지 못했어요(JSON 아님).' });
    }
    const paramToken = e && e.parameter ? e.parameter.token : '';
    checkToken_(body.token || paramToken);

    const action = String(body.action || '');
    if (action === 'create') return json_(createMemo_(body));
    if (action === 'update') return json_(updateMemo_(body));
    if (action === 'delete') return json_(deleteMemo_(body));
    return json_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err) {
    return json_({ ok: false, error: errorText_(err) });
  }
}

// ── 메모 만들기 ───────────────────────────────────────
function createMemo_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const now = new Date().toISOString();
    const memo = {
      id: Utilities.getUuid(),
      createdAt: now,
      updatedAt: now,
      title: String(body.title || ''),
      content: String(body.content || ''),
      files: uploadFiles_(body.files || [])
    };
    writeRow_(sheet, sheet.getLastRow() + 1, memo);
    return { ok: true, memo: memo };
  } finally {
    lock.releaseLock();
  }
}

// ── 메모 수정 ─────────────────────────────────────────
function updateMemo_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const id = String(body.id || '');
    const row = findRow_(sheet, id);
    if (row < 0) return { ok: false, error: '수정할 메모를 찾을 수 없어요: ' + id };

    const prev = rowToMemo_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0]);
    const memo = {
      id: prev.id,
      createdAt: prev.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      title: String(body.title || ''),
      content: String(body.content || ''),
      files: uploadFiles_(body.files || [])
    };
    writeRow_(sheet, row, memo);
    return { ok: true, memo: memo };
  } finally {
    lock.releaseLock();
  }
}

// ── 메모 삭제 ─────────────────────────────────────────
// 시트의 행만 지웁니다. 첨부 파일은 드라이브 폴더에 그대로 남습니다.
// DELETE_PASSWORD를 설정한 경우에만 deletePassword를 확인합니다.
function deleteMemo_(body) {
  if (DELETE_PASSWORD && String((body && body.deletePassword) || '') !== DELETE_PASSWORD) {
    return { ok: false, needDeletePassword: true, error: '삭제 비밀번호가 맞지 않아요.' };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const id = String(body.id || '');
    const row = findRow_(sheet, id);
    if (row < 0) return { ok: false, error: '삭제할 메모를 찾을 수 없어요: ' + id };
    sheet.deleteRow(row);
    return { ok: true, deleted: id };
  } finally {
    lock.releaseLock();
  }
}

// ── 시트 ──────────────────────────────────────────────
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('구글 시트에서 [확장 프로그램 → Apps Script]로 연 스크립트여야 해요.');
  }
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    const head = sheet.getRange(1, 1, 1, HEADERS.length);
    head.setNumberFormat('@');
    head.setValues([HEADERS]);
    head.setFontWeight('bold');
    head.setBackground('#e7ece0');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 260);
    sheet.setColumnWidth(2, 170);
    sheet.setColumnWidth(3, 170);
    sheet.setColumnWidth(4, 220);
    sheet.setColumnWidth(5, 380);
    sheet.setColumnWidth(6, 380);
  }
  return sheet;
}

function writeRow_(sheet, row, memo) {
  const range = sheet.getRange(row, 1, 1, HEADERS.length);
  range.setNumberFormat('@'); // 날짜 문자열이 날짜 값으로 바뀌지 않게 글자 형식으로 저장
  range.setValues([[
    memo.id,
    memo.createdAt,
    memo.updatedAt,
    memo.title,
    memo.content,
    JSON.stringify(memo.files || [])
  ]]);
}

function findRow_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function listMemos_() {
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const rows = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const memos = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] === '' || rows[i][0] == null) continue;
    memos.push(rowToMemo_(rows[i]));
  }
  memos.sort(function (a, b) {
    return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
  });
  return memos;
}

function rowToMemo_(row) {
  let files = [];
  try {
    files = row[5] ? JSON.parse(String(row[5])) : [];
  } catch (err) {
    files = [];
  }
  if (!Array.isArray(files)) files = [];
  return {
    id: String(row[0]),
    createdAt: toIsoText_(row[1]),
    updatedAt: toIsoText_(row[2]),
    title: row[3] == null ? '' : String(row[3]),
    content: row[4] == null ? '' : String(row[4]),
    files: files
  };
}

function toIsoText_(v) {
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return v.toISOString();
  return String(v);
}

// ── 드라이브 첨부 파일 ────────────────────────────────
function getFolder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

/**
 * files 배열의 각 항목
 *  - 새 파일: { name, mimeType, size, dataBase64 }
 *  - 이미 올라간 파일(수정 시 유지): { id, name, mimeType, size, url, downloadUrl, previewUrl }
 * 결과: { id, name, mimeType, size, url, downloadUrl, previewUrl } 배열
 */
function uploadFiles_(files) {
  const out = [];
  if (!files || !files.length) return out;
  let folder = null;

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f) continue;

    if (f.dataBase64) {
      if (!folder) folder = getFolder_();
      const bytes = Utilities.base64Decode(String(f.dataBase64));
      const mimeType = String(f.mimeType || 'application/octet-stream');
      const name = String(f.name || ('첨부_' + new Date().getTime()));
      const blob = Utilities.newBlob(bytes, mimeType, name);
      const file = folder.createFile(blob);
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (shareErr) {
        // 공유 정책상 링크 공유가 막힌 조직도 있습니다. 파일은 저장되지만 링크 열기가 안 될 수 있어요.
      }
      out.push(fileInfo_(file, bytes.length));
    } else if (f.id) {
      const fid = String(f.id);
      out.push({
        id: fid,
        name: String(f.name || '첨부파일'),
        mimeType: String(f.mimeType || ''),
        size: Number(f.size) || 0,
        url: String(f.url || ('https://drive.google.com/file/d/' + fid + '/view')),
        downloadUrl: String(f.downloadUrl || ('https://drive.google.com/uc?export=download&id=' + fid)),
        previewUrl: String(f.previewUrl || ('https://drive.google.com/thumbnail?id=' + fid + '&sz=w400'))
      });
    }
  }
  return out;
}

function fileInfo_(file, size) {
  const id = file.getId();
  return {
    id: id,
    name: file.getName(),
    mimeType: file.getMimeType(),
    size: size,
    url: 'https://drive.google.com/file/d/' + id + '/view',
    downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id,
    previewUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w400'
  };
}

// ── 공통 ──────────────────────────────────────────────
function checkToken_(given) {
  if (SECRET_TOKEN && String(given || '') !== SECRET_TOKEN) {
    throw new Error('토큰이 맞지 않아요.');
  }
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function errorText_(err) {
  if (!err) return '알 수 없는 오류';
  return String(err.message || err);
}
