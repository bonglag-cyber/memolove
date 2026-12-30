/**
 * 📚 내 이북 서재 · Google 시트 + Google 드라이브 백엔드 (Code.gs)
 * ------------------------------------------------------------------
 * 사용법
 *  1) 새 구글 시트를 만들고 [확장 프로그램 → Apps Script]를 엽니다.
 *  2) 기본 Code.gs 내용을 지우고 이 파일 전체를 붙여넣은 뒤 저장합니다.
 *  3) [배포 → 새 배포] → 유형: 웹 앱
 *       - 실행 계정: 나
 *       - 액세스 권한: 모든 사용자
 *     로 배포하고 권한을 승인합니다.
 *  4) 나온 웹 앱 주소(끝이 /exec)를 이북리더기 HTML의 [⚙️ 연결 설정]에 붙여넣습니다.
 *
 * 시트: 현재 스프레드시트의 "Books" 시트를 자동으로 만들고 헤더를 채웁니다.
 *       id | title | author | fileName | fileSize | fileId | mimeType |
 *       progressPct | chapterIdx | scrollRatio | bookmarksJson | updatedAt | createdAt
 * 드라이브: "이북리더기_서재" 폴더에 실제 EPUB 파일을 저장합니다.
 *       (구글 시트 셀 50,000자 제한을 피하려고 파일 본문은 시트가 아니라 드라이브에 둡니다.)
 *       올리는 도중의 조각 파일은 "이북리더기_서재_올리는중" 폴더에 잠시 두었다가 합친 뒤 지웁니다.
 *
 * 공개 범위: 보기(list) · 받기(download) · 올리기(upload*) · 진행률/북마크(update*)는
 *       비밀번호나 로그인 없이 누구나 바로 할 수 있습니다. (SECRET_TOKEN 기본 빈 값)
 *       삭제(delete)만 DELETE_PASSWORD('1004')를 확인합니다.
 *
 * 요청(CORS 프리플라이트 없음):
 *   GET  ?action=ping | list | get&id=… | downloadInfo&id=… | downloadChunk&id=…&index=N
 *   POST (Content-Type: text/plain;charset=utf-8, JSON 본문)
 *        { action: 'upload', … } / { action: 'uploadInit' } → 'uploadChunk' × N → 'uploadFinish'
 *        { action: 'updateProgress', id, progressPct, chapterIdx, scrollRatio, bookmarksJson? }
 *        { action: 'updateBookmarks', id, bookmarksJson }
 *        { action: 'delete', id, deletePassword }
 */

// ── 설정 ──────────────────────────────────────────────
const SHEET_NAME = 'Books';                        // 책 목록 시트 이름
const FOLDER_NAME = '이북리더기_서재';              // EPUB 원본을 두는 드라이브 폴더
const TEMP_FOLDER_NAME = '이북리더기_서재_올리는중'; // 청크 업로드 조각을 잠시 두는 폴더

// 선택: 비밀 토큰을 쓰려면 문자열을 넣으세요. (기본 빈 값 = 검사 안 함)
// 값을 넣으면 웹 화면의 /exec 주소 끝에 &token=값 을 붙여야 합니다.
const SECRET_TOKEN = '';

// 삭제 비밀번호 — 1004 로 고정합니다.
// 보기·받기·올리기·진행률/북마크 저장은 누구나 바로 가능하고, 삭제만 이 비밀번호를 확인합니다.
const DELETE_PASSWORD = '1004';

const HEADERS = [
  'id', 'title', 'author', 'fileName', 'fileSize', 'fileId', 'mimeType',
  'progressPct', 'chapterIdx', 'scrollRatio', 'bookmarksJson', 'updatedAt', 'createdAt'
];
const BOOKMARKS_CELL_LIMIT = 49000; // 구글 시트 셀 한도 50,000자에서 여유를 둔 값
const DOWNLOAD_CHUNK_CHARS = 512 * 1024; // downloadChunk 한 번에 돌려주는 base64 글자 수 (4의 배수)

// ── GET: 연결 확인 · 목록 · 받기 ───────────────────────
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    checkToken_(params.token);
    const action = String(params.action || 'ping');

    if (action === 'ping') {
      return json_({
        ok: true, pong: true, app: '내 이북 서재', version: '1.0.0',
        deletePasswordRequired: !!DELETE_PASSWORD, time: new Date().toISOString()
      });
    }
    if (action === 'list') {
      return json_({ ok: true, books: listBooks_() });
    }
    if (action === 'get') {
      const book = findBook_(String(params.id || ''));
      if (!book) return json_({ ok: false, error: '책을 찾을 수 없어요: ' + String(params.id || '') });
      return json_({ ok: true, book: book });
    }
    if (action === 'downloadInfo') {
      return json_(downloadInfo_(String(params.id || '')));
    }
    if (action === 'downloadChunk') {
      return json_(downloadChunk_(String(params.id || ''), params.index));
    }
    return json_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err) {
    return json_({ ok: false, error: errorText_(err) });
  }
}

// ── POST: 올리기 · 진행률 · 북마크 · 삭제 ─────────────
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
    if (action === 'upload') return json_(uploadSingle_(body));
    if (action === 'uploadInit') return json_(uploadInit_(body));
    if (action === 'uploadChunk') return json_(uploadChunk_(body));
    if (action === 'uploadFinish') return json_(uploadFinish_(body));
    if (action === 'updateProgress') return json_(updateProgress_(body));
    if (action === 'updateBookmarks') return json_(updateBookmarks_(body));
    if (action === 'delete') return json_(deleteBook_(body));
    return json_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err) {
    return json_({ ok: false, error: errorText_(err) });
  }
}

// ── 올리기: 작은 파일은 한 번에 ────────────────────────
function uploadSingle_(body) {
  const b64 = String(body.dataBase64 || '');
  if (!b64) return { ok: false, error: '올릴 파일 내용이 비어 있어요.' };
  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { ok: false, error: '파일 내용(base64)을 읽지 못했어요.' };
  }
  return saveUploadedBook_(body, bytes);
}

// ── 올리기: 큰 파일은 조각내어 (uploadInit → uploadChunk → uploadFinish) ──
function uploadInit_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const uploadId = Utilities.getUuid();
    const temp = getTempFolder_();
    const meta = {
      uploadId: uploadId,
      id: sanitizeId_(body.id),
      title: String(body.title || ''),
      author: String(body.author || ''),
      fileName: String(body.fileName || ''),
      fileSize: Number(body.fileSize) || 0,
      mimeType: String(body.mimeType || ''),
      progressPct: body.progressPct,
      chapterIdx: body.chapterIdx,
      scrollRatio: body.scrollRatio,
      bookmarksJson: body.bookmarksJson,
      createdAt: new Date().toISOString()
    };
    temp.createFile(Utilities.newBlob(JSON.stringify(meta), 'application/json', uploadId + '__meta.json'));
    return { ok: true, uploadId: uploadId };
  } finally {
    lock.releaseLock();
  }
}

function uploadChunk_(body) {
  const uploadId = sanitizeUploadId_(body.uploadId);
  if (!uploadId) return { ok: false, error: 'uploadId가 없어요. 다시 올려 주세요.' };
  const index = Number(body.index);
  if (!isFinite(index) || index < 0 || Math.floor(index) !== index) {
    return { ok: false, error: '청크 번호가 올바르지 않아요.' };
  }
  const b64 = String(body.dataBase64 || '');
  if (!b64) return { ok: false, error: '청크 내용이 비어 있어요.' };
  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { ok: false, error: '청크 base64를 읽지 못했어요.' };
  }
  const name = chunkName_(uploadId, index);
  const temp = getTempFolder_();
  /* uploadInit 으로 시작한 업로드인지 먼저 확인한다 (엉뚱한 조각 파일이 남지 않게) */
  if (!temp.getFilesByName(uploadId + '__meta.json').hasNext()) {
    return { ok: false, error: '업로드 세션을 찾지 못했어요. 다시 올려 주세요.' };
  }
  // 같은 조각을 다시 보낸 경우 이전 조각을 치우고 새로 씁니다.
  const old = temp.getFilesByName(name);
  while (old.hasNext()) {
    try { old.next().setTrashed(true); } catch (e) { /* 무시 */ }
  }
  temp.createFile(Utilities.newBlob(bytes, 'application/octet-stream', name));
  return { ok: true, uploadId: uploadId, index: index, bytes: bytes.length };
}

function uploadFinish_(body) {
  const uploadId = sanitizeUploadId_(body.uploadId);
  if (!uploadId) return { ok: false, error: 'uploadId가 없어요. 다시 올려 주세요.' };
  const temp = getTempFolder_();

  // uploadInit 때 적어 둔 정보 읽기
  let meta = {};
  let metaFile = null;
  const mit = temp.getFilesByName(uploadId + '__meta.json');
  if (mit.hasNext()) {
    metaFile = mit.next();
    try { meta = JSON.parse(metaFile.getBlob().getDataAsString()); } catch (e) { meta = {}; }
  }

  // 조각 모으기 — 이름이 <uploadId>__<번호>.part
  const parts = [];
  const it = temp.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const n = f.getName();
    if (n.indexOf(uploadId + '__') !== 0) continue;
    if (!/\.part$/.test(n)) continue;
    const idx = parseInt(n.slice(uploadId.length + 2), 10);
    if (isFinite(idx) && idx >= 0) parts.push({ idx: idx, file: f });
  }
  parts.sort(function (a, b) { return a.idx - b.idx; });
  if (!parts.length) return { ok: false, error: '올라온 조각이 없어요. 다시 올려 주세요.' };
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].idx !== i) return { ok: false, error: '조각이 빠졌어요 (' + i + '번 조각). 다시 올려 주세요.' };
  }

  // 조각을 이어 붙여 하나의 파일로
  const chunkBytes = [];
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const cb = parts[i].file.getBlob().getBytes();
    chunkBytes.push(cb);
    total += cb.length;
  }
  const bytes = [];
  for (let i = 0; i < chunkBytes.length; i++) {
    const cb = chunkBytes[i];
    for (let k = 0; k < cb.length; k++) bytes.push(cb[k] & 255);
  }

  const merged = {
    id: body.id != null && body.id !== '' ? body.id : meta.id,
    title: body.title != null && body.title !== '' ? body.title : meta.title,
    author: body.author != null && body.author !== '' ? body.author : meta.author,
    fileName: body.fileName != null && body.fileName !== '' ? body.fileName : meta.fileName,
    mimeType: body.mimeType != null && body.mimeType !== '' ? body.mimeType : meta.mimeType,
    progressPct: body.progressPct != null ? body.progressPct : meta.progressPct,
    chapterIdx: body.chapterIdx != null ? body.chapterIdx : meta.chapterIdx,
    scrollRatio: body.scrollRatio != null ? body.scrollRatio : meta.scrollRatio,
    bookmarksJson: body.bookmarksJson != null ? body.bookmarksJson : meta.bookmarksJson
  };
  const res = saveUploadedBook_(merged, bytes);
  if (!res.ok) return res;

  // 합치기 성공 → 임시 조각 치우기
  for (let i = 0; i < parts.length; i++) {
    try { parts[i].file.setTrashed(true); } catch (e) { /* 무시 */ }
  }
  if (metaFile) { try { metaFile.setTrashed(true); } catch (e) { /* 무시 */ } }
  return res;
}

// 올라온 바이트를 드라이브 폴더에 파일로 저장하고 시트 한 행을 쓰거나 고칩니다.
function saveUploadedBook_(body, bytes) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const folder = getFolder_();
    const id = sanitizeId_(body.id) || Utilities.getUuid();
    let fileName = String(body.fileName || '').trim() || ('이북_' + id + '.epub');
    if (!/\.epub$/i.test(fileName)) fileName += '.epub';
    const mimeType = String(body.mimeType || '').trim() || 'application/epub+zip';

    const existingRow = findRow_(sheet, id);
    const existing = existingRow > 0
      ? rowToBook_(sheet.getRange(existingRow, 1, 1, HEADERS.length).getValues()[0])
      : null;

    // 같은 id 로 다시 올리면 예전 드라이브 파일은 휴지통으로
    if (existing && existing.fileId) {
      try { DriveApp.getFileById(existing.fileId).setTrashed(true); } catch (e) { /* 무시 */ }
    }

    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    const file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {
      // 공유 정책상 링크 공유가 막힌 조직도 있습니다. 파일은 저장됩니다.
    }

    const now = new Date().toISOString();
    let bookmarksJson = normalizeBookmarksJson_(body.bookmarksJson != null
      ? body.bookmarksJson
      : (existing ? existing.bookmarksJson : '[]'));
    if (bookmarksJson.length > BOOKMARKS_CELL_LIMIT) bookmarksJson = '[]';

    const book = {
      id: id,
      title: String(body.title || '').trim() || fileName.replace(/\.epub$/i, ''),
      author: String(body.author || '').trim(),
      fileName: fileName,
      fileSize: bytes.length,
      fileId: file.getId(),
      mimeType: mimeType,
      progressPct: clampNum_(body.progressPct, 0, 100, existing ? existing.progressPct : 0),
      chapterIdx: Math.max(0, Math.floor(numOr_(body.chapterIdx, existing ? existing.chapterIdx : 0))),
      scrollRatio: clampNum_(body.scrollRatio, 0, 1, existing ? existing.scrollRatio : 0),
      bookmarksJson: bookmarksJson,
      updatedAt: now,
      createdAt: existing && existing.createdAt ? existing.createdAt : now
    };
    const row = existingRow > 0 ? existingRow : sheet.getLastRow() + 1;
    writeRow_(sheet, row, book);
    return { ok: true, book: book };
  } finally {
    lock.releaseLock();
  }
}

// ── 받기: downloadInfo → downloadChunk × N ─────────────
function downloadInfo_(id) {
  const book = findBook_(id);
  if (!book) return { ok: false, error: '책을 찾을 수 없어요: ' + id };
  if (!book.fileId) return { ok: false, error: '드라이브 파일 정보가 없어요.' };
  let file;
  try {
    file = DriveApp.getFileById(book.fileId);
  } catch (e) {
    return { ok: false, error: '드라이브에서 파일을 찾지 못했어요. 삭제되었을 수 있어요.' };
  }
  const size = Number(file.getSize()) || book.fileSize || 0;
  const b64len = 4 * Math.ceil(size / 3);
  const totalChunks = Math.max(1, Math.ceil(b64len / DOWNLOAD_CHUNK_CHARS));
  return {
    ok: true, id: book.id, fileName: book.fileName, fileSize: size,
    chunkChars: DOWNLOAD_CHUNK_CHARS, totalChunks: totalChunks
  };
}

function downloadChunk_(id, index) {
  const book = findBook_(id);
  if (!book) return { ok: false, error: '책을 찾을 수 없어요: ' + id };
  if (!book.fileId) return { ok: false, error: '드라이브 파일 정보가 없어요.' };
  const idx = Number(index);
  if (!isFinite(idx) || idx < 0 || Math.floor(idx) !== idx) {
    return { ok: false, error: '청크 번호가 올바르지 않아요.' };
  }
  let bytes;
  try {
    bytes = DriveApp.getFileById(book.fileId).getBlob().getBytes();
  } catch (e) {
    return { ok: false, error: '드라이브에서 파일을 읽지 못했어요: ' + errorText_(e) };
  }
  const b64 = Utilities.base64Encode(bytes);
  const start = idx * DOWNLOAD_CHUNK_CHARS;
  if (start >= b64.length) return { ok: false, error: '청크 범위를 벗어났어요.' };
  const totalChunks = Math.max(1, Math.ceil(b64.length / DOWNLOAD_CHUNK_CHARS));
  return {
    ok: true, id: id, index: idx, totalChunks: totalChunks,
    dataBase64: b64.slice(start, start + DOWNLOAD_CHUNK_CHARS)
  };
}

// ── 진행률 · 북마크 저장 ──────────────────────────────
function updateProgress_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const id = String(body.id || '');
    const row = findRow_(sheet, id);
    if (row < 0) return { ok: false, error: '수정할 책을 찾을 수 없어요: ' + id };
    const prev = rowToBook_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0]);
    let bookmarksJson = prev.bookmarksJson;
    if (body.bookmarksJson != null) {
      bookmarksJson = normalizeBookmarksJson_(body.bookmarksJson);
      if (bookmarksJson.length > BOOKMARKS_CELL_LIMIT) {
        return { ok: false, error: '북마크가 너무 많아 시트에 저장할 수 없어요.' };
      }
    }
    const book = {
      id: prev.id,
      title: prev.title,
      author: prev.author,
      fileName: prev.fileName,
      fileSize: prev.fileSize,
      fileId: prev.fileId,
      mimeType: prev.mimeType,
      progressPct: body.progressPct != null ? clampNum_(body.progressPct, 0, 100, prev.progressPct) : prev.progressPct,
      chapterIdx: body.chapterIdx != null ? Math.max(0, Math.floor(numOr_(body.chapterIdx, prev.chapterIdx))) : prev.chapterIdx,
      scrollRatio: body.scrollRatio != null ? clampNum_(body.scrollRatio, 0, 1, prev.scrollRatio) : prev.scrollRatio,
      bookmarksJson: bookmarksJson,
      updatedAt: new Date().toISOString(),
      createdAt: prev.createdAt
    };
    writeRow_(sheet, row, book);
    return { ok: true, book: book };
  } finally {
    lock.releaseLock();
  }
}

function updateBookmarks_(body) {
  return updateProgress_({
    id: body.id,
    bookmarksJson: body.bookmarksJson != null ? body.bookmarksJson : '[]'
  });
}

// ── 삭제 (비밀번호 확인) ──────────────────────────────
function deleteBook_(body) {
  const given = String(
    (body && body.deletePassword != null) ? body.deletePassword
      : ((body && body.password != null) ? body.password : '')
  );
  if (DELETE_PASSWORD && given !== String(DELETE_PASSWORD)) {
    return { ok: false, needDeletePassword: true, error: '삭제 비밀번호가 맞지 않아요.' };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const id = String((body && body.id) || '');
    const row = findRow_(sheet, id);
    if (row < 0) return { ok: false, error: '삭제할 책을 찾을 수 없어요: ' + id };
    const book = rowToBook_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0]);
    let fileDeleted = false;
    if (book.fileId) {
      try { DriveApp.getFileById(book.fileId).setTrashed(true); fileDeleted = true; } catch (e) { fileDeleted = false; }
    }
    sheet.deleteRow(row);
    return { ok: true, deleted: id, fileDeleted: fileDeleted };
  } finally {
    lock.releaseLock();
  }
}

// ── 시트 ──────────────────────────────────────────────
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('구글 시트에서 [확장 프로그램 → Apps Script]로 연 스크립트여야 해요.');
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    const head = sheet.getRange(1, 1, 1, HEADERS.length);
    head.setNumberFormat('@');
    head.setValues([HEADERS]);
    head.setFontWeight('bold');
    head.setBackground('#e7ece0');
    sheet.setFrozenRows(1);
    const widths = [220, 220, 140, 220, 90, 240, 150, 90, 80, 90, 320, 170, 170];
    for (let i = 0; i < widths.length; i++) sheet.setColumnWidth(i + 1, widths[i]);
  }
  return sheet;
}

function writeRow_(sheet, row, book) {
  const range = sheet.getRange(row, 1, 1, HEADERS.length);
  range.setNumberFormat('@'); // 날짜 · 숫자 · = 로 시작하는 글자가 수식/날짜로 바뀌지 않게 글자 형식으로 저장
  range.setValues([[
    book.id,
    book.title,
    book.author,
    book.fileName,
    String(book.fileSize),
    book.fileId,
    book.mimeType,
    String(book.progressPct),
    String(book.chapterIdx),
    String(book.scrollRatio),
    book.bookmarksJson,
    book.updatedAt,
    book.createdAt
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

function listBooks_() {
  const sheet = getSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const rows = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const books = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] === '' || rows[i][0] == null) continue;
    books.push(rowToBook_(rows[i]));
  }
  books.sort(function (a, b) {
    return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
  });
  return books;
}

function findBook_(id) {
  const want = String(id || '');
  if (!want) return null;
  const all = listBooks_();
  for (let i = 0; i < all.length; i++) {
    if (all[i].id === want) return all[i];
  }
  return null;
}

function rowToBook_(row) {
  const bookmarksRaw = row[10] == null ? '' : String(row[10]);
  return {
    id: String(row[0]),
    title: row[1] == null ? '' : String(row[1]),
    author: row[2] == null ? '' : String(row[2]),
    fileName: row[3] == null ? '' : String(row[3]),
    fileSize: Number(row[4]) || 0,
    fileId: row[5] == null ? '' : String(row[5]),
    mimeType: row[6] == null ? '' : String(row[6]),
    progressPct: Number(row[7]) || 0,
    chapterIdx: Math.max(0, Math.floor(Number(row[8]) || 0)),
    scrollRatio: Number(row[9]) || 0,
    bookmarksJson: bookmarksRaw || '[]',
    updatedAt: toIsoText_(row[11]),
    createdAt: toIsoText_(row[12])
  };
}

function toIsoText_(v) {
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return v.toISOString();
  return String(v);
}

// ── 드라이브 폴더 ─────────────────────────────────────
function getFolder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

function getTempFolder_() {
  const it = DriveApp.getFoldersByName(TEMP_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(TEMP_FOLDER_NAME);
}

// ── 공통 ──────────────────────────────────────────────
function checkToken_(given) {
  if (SECRET_TOKEN && String(given || '') !== SECRET_TOKEN) {
    throw new Error('토큰이 맞지 않아요.');
  }
}

function sanitizeId_(v) {
  return String(v == null ? '' : v).trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function sanitizeUploadId_(v) {
  return String(v == null ? '' : v).trim().replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
}

function chunkName_(uploadId, index) {
  let n = String(index);
  while (n.length < 4) n = '0' + n;
  return uploadId + '__' + n + '.part';
}

function numOr_(v, fallback) {
  if (v === '' || v == null) return Number(fallback) || 0;
  const n = Number(v);
  return isFinite(n) ? n : (Number(fallback) || 0);
}

function clampNum_(v, min, max, fallback) {
  const n = (v === '' || v == null) ? (Number(fallback) || 0) : Number(v);
  if (!isFinite(n)) return Number(fallback) || 0;
  return Math.max(min, Math.min(max, n));
}

function normalizeBookmarksJson_(v) {
  if (v == null || v === '') return '[]';
  if (Object.prototype.toString.call(v) === '[object Array]') {
    try { return JSON.stringify(v); } catch (e) { return '[]'; }
  }
  const s = String(v);
  try {
    const parsed = JSON.parse(s);
    if (Object.prototype.toString.call(parsed) === '[object Array]') return JSON.stringify(parsed);
  } catch (e) { /* 아래에서 빈 배열 */ }
  // 이미 문자열로 된 JSON 배열이 아니면 빈 배열로 둡니다.
  return '[]';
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
