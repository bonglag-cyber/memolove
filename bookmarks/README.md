# 진한 미색 녹차 북마크 (`bookmarks/`)

라이브: **https://bonglag-cyber.github.io/memolove/bookmarks/**

- 단독 실행 HTML 1개(`index.html`) — 외부 요청은 간단메모장 읽기(GET)와 사이트 파비콘뿐.
- 배경 진한 미색 녹차 `#dce4cf`, 깊은 올리브·숲 녹색 포인트(`#2b4325`, `#3f5a34`), 카드 톤 `#eef2e6`.
- 글꼴: 태백은하수체 굵은체 `../fonts/TAEBAEKmilkyway.woff2`.
- 전체화면: `100dvw × 100dvh`, `viewport-fit=cover`, 스크롤은 북마크 격자 영역만.
- iOS 홈 화면: `apple-mobile-web-app-capable=yes`, `apple-mobile-web-app-title="북마크"`,
  `./apple-touch-icon.png`(180×180 불투명 RGB, 미색 녹차 배경 + 올리브 타일 + 북마크 리본).

## 화면

- **상단**: `북마크` 제목 · 상태 배지(`동기화됨` / `동기화 중…` / `캐시 표시 중` / `불러오기 실패` / `북마크 없음`) ·
  `마지막 동기화 · 방금` 시각 · **`🔄 새로고침`** 버튼.
- **검색**: 실시간 검색 — 이름, 한글 초성(`ㄷㅎㄹㅇㅈ` → 딥 호라이즌), 주소(도메인·경로)로 찾고 `✕`로 지움.
- **격자**: 4열 아이콘 격자, 이름은 한 줄 말줄임. 아이콘은 사이트 파비콘(Google s2, 64px)을 흰 둥근 상자에 얹고,
  불러오지 못하거나 파비콘을 모르는 사이트(16px 기본 지구본)면 사이트별 색 타일의 글자 폴백(앞 글자,
  앞 기호·이모지는 건너뛰고 첫 글자/숫자).
- **탭** → 해당 사이트를 새 탭(`target="_blank" rel="noopener noreferrer"`)으로 엶. `http://`·`https://` 주소만 허용.
- **개수 줄**: `북마크 21개` 또는 검색 중 `찾은 3개 / 전체 21개`, 건너뛴 위험 주소가 있으면 `건너뜀 N개`.
- 지울 비밀번호·설정 창은 없다. 화면에는 읽기 전용 목록만 보인다.

## 데이터 — 간단메모장 북마크 자동 동기화(읽기 전용)

- 고정 주소: 초간단 브라우저·심플런처가 쓰는 간단메모장 Apps Script `/exec`
  (`.../AKfycbzluOjQHdrbYvxfrht1EIy_mU9A9htgibXacmLnl1XSRDNaRWXb4x0CuENcAciIwGb5QA/exec`).
- 요청은 **GET 뿐** — `GET ?action=list`, `GET ?action=file&id=…`, (중계가 없을 때만) 첨부 파일 `GET`.
  **쓰기·삭제 요청(POST)은 코드에 없다.**
- 목록에서 `simple_browser_bookmarks_*.json` 파일이 붙은 메모를 찾는다(최근 수정 순, 같은 시각이면
  `[초간단브라우저 북마크 자동백업]` 메모 우선 · 그 메모는 `simple_browser_bookmarks_auto.json` 우선) —
  초간단 브라우저·심플런처의 자동 동기화 규칙과 같다.
- **파일 내용 읽기 순서**
  1. **간단메모장 읽기 전용 중계** `GET /exec?action=file&id=<첨부파일 id>` → `{ ok:true, content:"<백업 JSON>" }`
     (Apps Script `doGet`의 `readAttachedFile_`: 메모에 첨부된 `simple_browser_bookmarks_*.json` 파일만 1MB까지 읽는다).
     Google Drive가 2024년부터 다른 사이트 브라우저 요청(`Sec-Fetch-Site: cross-site`)을 403으로 막아서 이 중계가 기본 경로다.
  2. 중계가 없거나 실패하면 Drive 직접 주소 폴백: `drive.usercontent.google.com/download?id=…&export=download&confirm=t`
     다음 원래 `downloadUrl`. (브라우저에서는 보통 403이라 중계 배포 전에는 목록을 못 읽고 캐시/안내만 보인다.)
- 백업 JSON 형식: `{ "app": "SimpleBrowser", "version": 1, "exportedAt": "…", "bookmarks": [{ "title", "url" }] }`
  또는 항목 배열 `[{ "title", "url" }]`.
- 정리 규칙: 주소 앞뒤 공백 제거 · `http://`/`https://`만 허용(`javascript:`·`data:`·`file:`·`ftp:` 등 건너뜀) ·
  같은 주소(끝 슬래시 · `#조각` 무시)는 한 번만 · 제목은 공백 정리 후 200자까지(비면 도메인).
- **로컬 캐시**: `localStorage` 키 `bonglag_bookmarks_web_v1` 에
  `{ v:1, savedAt, syncedAt, items:[{title,url}] }`. 화면을 열면 캐시를 먼저 즉시 보여 주고 곧바로 서버와 맞춘다.
  - 성공: 목록·시각을 새로 저장 → 배지 `동기화됨`.
  - 실패(네트워크·CORS·형식 오류): 캐시가 있으면 그대로 보여 주며 배지 `캐시 표시 중` + 이유 안내, 캐시가 없으면
    `불러오기 실패` 안내와 `다시 시도` 버튼.
  - 서버에 북마크 메모가 없음: 캐시가 있으면 유지(안내), 없으면 `아직 북마크가 없어요` 안내.
  - 캐시를 읽을 때도 같은 주소 검증을 다시 거친다(저장값이 손상·변조돼도 위험 주소는 그리지 않음).

## 파일

- `index.html` — 단독 페이지(HTML+CSS+JS 내장)
- `apple-touch-icon.png` — iOS 홈 화면 아이콘 180×180
