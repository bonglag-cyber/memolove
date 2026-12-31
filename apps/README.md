# 진한 미색 녹차 앱 서랍 (`apps/`)

라이브: **https://bonglag-cyber.github.io/memolove/apps/**

- 단독 실행 HTML 1개(`index.html`, 약 320KB) — 외부 요청 **0건**, 오프라인 동작.
- 배경 진한 미색 녹차 `#dce3cf`, 깊은 올리브·숲 녹색 포인트(`#2b4325`, `#3f5a34`).
- 글꼴: 태백은하수체 굵은체(`TAEBAEKmilkyway.woff2`, data URI 내장).
- 전체화면: `100dvw × 100dvh`, `viewport-fit=cover`, 스크롤은 앱 격자 영역만.

## 화면

- **상단**: `앱 서랍` 제목 · `＋ 앱 추가` 버튼 · `⋯`(백업·복원) 버튼.
- **검색**: 실시간 검색(대소문자·공백 무시, 초성 매칭 `ㅇㅂㅊㅈ` → 이북서재), 지우기 버튼.
- **필터 칩**: `전체 / 즐겨찾기 / 앱 / 웹앱` — 각 개수 표시.
- **즐겨찾기 섹션**(★ 고정한 앱) + **전체 앱** 4열 아이콘 격자, 이름 한 줄 말줄임.
- **하단 안내**: "아이콘을 길게 누르면 편집 · 고정 · 순서 변경".

## 기본 바로가기 18개

| 종류 | 이름 | 실행 대상 |
|---|---|---|
| 앱 | 전화 | `tel:` |
| 앱 | 문자 | `sms:` |
| 앱 | 카카오톡 | `kakaotalk://` |
| 앱 | 네이버 | `https://m.naver.com/` |
| 앱 | 유튜브 | `https://m.youtube.com/` |
| 앱 | 구글 | `https://www.google.com/` |
| 앱 | 지도 | `https://www.google.com/maps/` |
| 앱 | 이메일 | `mailto:` |
| 앱 | 카메라 | `intent:#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end` |
| 앱 | 갤러리 | `intent:#Intent;action=android.intent.action.VIEW;type=vnd.android.cursor.dir/image;end` |
| 앱 | 설정 | `intent:#Intent;action=android.settings.SETTINGS;end` |
| 웹앱 | MEMOLOVE | `/memolove/` |
| 웹앱 | 간단메모장 | `/memolove/sheet-memo/` |
| 웹앱 | 이북서재 | `/memolove/cloud-reader/` |
| 웹앱 | 달력 | `/memolove/calendar/` |
| 웹앱 | 그림 짝 맞추기 | `/memolove/match/` |
| 웹앱 | 천사 | `/memolove/angel/` |
| 웹앱 | 맞고(고도리) | `/memolove/godori/` |

기본 즐겨찾기: 전화 · 카카오톡 · 유튜브 · MEMOLOVE.

## 조작

- **탭** → 바로가기 실행 (`https?://` 는 이 화면에서 이동, `tel:`·`sms:`·`kakaotalk://`·`intent:` 는 앱 스킴으로 넘김).
- **길게 누르기(0.52초) 또는 우클릭** → 편집 시트: 이름·주소·종류·아이콘 글자·색 수정, 즐겨찾기 고정 토글, `◀ 앞으로 / 뒤로 ▶` 순서 이동, `삭제`(두 번 눌러 확인).
- **`＋ 앱 추가`** → 이름·주소(스킴)·종류(앱/웹앱)·아이콘 글자(1~2자)·색(16색 팔레트)을 골라 추가. 주소에 `example.com` 처럼 도메인만 쓰면 `https://` 를 자동으로 붙임.
- **`⋯` → 백업 · 복원**: 내보내기(JSON 파일 `app-drawer-backup-YYYYMMDD.json`), 가져오기(JSON), 처음 상태로 되돌리기(두 번 확인).
- 검색 결과가 없거나 목록이 비면 안내 문구와 `＋ 앱 추가` 버튼 표시.

## 저장

- 브라우저 `localStorage` 키 **`bonglag_app_drawer_v1`** 에 `{ v: 1, items: [...] }` 로 저장.
- 항목 형식: `{ id, name, target, kind: "app"|"webapp", icon: "svg:heart"|"톡", bg: "#fee500", fav: true }`.
- 백업 JSON 형식: `{ app: "bonglag-app-drawer", version: 1, exportedAt: "...", items: [...] }` (항목 배열만 든 파일도 불러오기 가능).
- 저장값이 없거나 깨져 있으면 기본 18개로 시작.

## 참고

- 순수 웹페이지라서 폰에 설치된 전체 앱 목록을 자동으로 읽지는 못합니다(안드로이드·브라우저 보안). 자주 쓰는 앱을 직접 등록하는 방식입니다.
- `intent:` 스킴(카메라·갤러리·설정)은 Android Chrome 에서만 동작하고, 기기에 따라 열리지 않을 수 있습니다. 안 열리면 아이콘을 길게 눌러 주소를 바꿀 수 있습니다.
- `kakaotalk://` 는 카카오톡이 설치되어 있을 때 앱으로 넘어갑니다.

## 빌드 · 검증

```bash
cd /workspace/work/app-drawer
python3 build.py          # src/index.html → dist/apps/index.html + work/memolove-repo/apps/index.html

PYTHONPATH=/workspace/tools/pylib \
LD_LIBRARY_PATH=/workspace/tools/lib/usr/lib/x86_64-linux-gnu \
python3 e2e_test.py       # Playwright (모바일 390×844 · 데스크톱 1280×720)
```

검증 결과 (2026-12-31): **PASS 86 · FAIL 0** — 모바일 390×844(레거시 22개 항목 M01~M69) + 데스크톱 1280×720(D01~D16). 외부 요청 0건, 콘솔·페이지 오류 0건, 가로 넘침 0, 이름 한 줄 고정, 추가·편집·고정·순서·삭제·새로고침 유지·JSON 내보내기/가져오기·초기화 모두 통과. 결과 파일 `shots/e2e_result.json`.
라이브(`https://bonglag-cyber.github.io/memolove/apps/`) 스모크: 18개 앱·22개 타일·태백은하수체 로드·오류 0·페이지 외 요청 0건, 라이브 HTML SHA-256 `fb43adbf…a3e4974`.

미리보기: `/workspace/downloads/apps_preview_mobile.png`(기본 화면) · `/workspace/downloads/apps_preview_add.png`(앱 추가 시트).

파일:

```
work/app-drawer/
  README.md
  build.py
  src/index.html
  dist/apps/index.html
  e2e_test.py
  shots/
```
