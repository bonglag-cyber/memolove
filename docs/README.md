# 간단문서함 v1.0.0 — `/memolove/docs/`

진한 미색 녹차(`#dce3cf`) 바탕 · 딥 올리브(`#2b4325` / `#3f5a34`) · 태백은하수체 굵은체의
**오프라인 문서 뷰어·편집기**입니다. 외부 CDN·서버 요청 없이 브라우저 안에서만 문서를 처리합니다.

- 웹 앱: <https://bonglag-cyber.github.io/memolove/docs/>
- 안드로이드 앱: 같은 폴더의 [`KoreanDocViewer.apk`](KoreanDocViewer.apk) (`com.bonglag.kdocviewer`, v1.0.0,
  `INTERNET` 권한 없음 · 저장소 권한 없음 · SAF 전용)

## 웹(`docs/`)에서 되는 것 — 브라우저 단독 오프라인 파서 내장(`app.js`의 `WebCodec`)

| 형식 | 열람 | 편집 | 저장(내려받기) |
| --- | --- | --- | --- |
| `.hwpx` (한글 신형) | ✅ 문단·표 | ✅ 문단·표 셀·행/열 | ✅ 유효한 `.hwpx` (mimetype 첫 엔트리 STORED) |
| `.hwp` (한글 5.0) | ✅ CFB + raw-deflate + 레코드 파싱 | 열람 전용 안내 | ✅ `.hwpx` / `.txt` 변환 저장 |
| `.docx` (워드) | ✅ 문단·표 | ✅ | ✅ 유효한 `.docx` |
| `.xlsx` (엑셀) | ✅ 시트 탭 | ✅ 셀 | ✅ 유효한 `.xlsx` |
| `.csv` | ✅ EUC-KR(CP949)/UTF-8(BOM) 자동 감지 | ✅ 셀 | ✅ UTF-8 · UTF-8(BOM) · EUC-KR(CP949) |
| `.txt` / `.md` | ✅ | ✅ (`.md` 미리보기 토글) | ✅ UTF-8 · UTF-8(BOM) · EUC-KR(CP949) |
| `.pdf` | 브라우저 기본 PDF 뷰어로 새 탭에서 열기 | 열람 전용 | – |

그 밖에: ＋새 문서(`.hwpx`/`.docx`/`.xlsx`/`.txt`), 최근 연 문서(IndexedDB 보관 · 다시 열기 · 삭제),
본문 찾기, 글자 크기 4단계(작게/보통/크게/아주 크게), 미저장 이탈 경고, 공유(지원 기기).

## 안드로이드 앱(`KoreanDocViewer.apk`)과의 차이

- APK 는 **Java 네이티브 브리지**가 문서를 해석합니다: `PdfRenderer`(PDF 페이지를 앱 안에서 세로 스크롤·쪽 이동·확대/축소),
  Java ZIP/XML 코덱(`HwpxCodec` · `DocxCodec` · `XlsxCodec`), OLE2 CFB + `Inflater` + `HWPTAG_PARA_TEXT` 파서(`Hwp5Codec`).
- APK 는 Android **SAF**(`ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT` + `takePersistableUriPermission`)로
  원본 파일에 **덮어쓰기 저장**과 **다른 이름으로 저장**을 합니다. `INTERNET` 권한과 외부 저장소 권한은 없습니다.
- APK 는 `.hwpx/.hwp/.docx/.xlsx/.csv/.pdf/.txt/.md` 를 `ACTION_VIEW` 로 받아 카톡·내 파일에서 바로 열 수 있습니다.
- 웹은 브라우저 보안상 원본 덮어쓰기 대신 **내려받기(저장)** 로 저장합니다(데스크톱 크롬·엣지는 저장 위치 선택 창).

## 구성

- `index.html` · `app.js` — 화면과 오프라인 파서(둘 다 APK `assets/` 와 같은 파일)
- `fonts/TAEBAEKmilkyway.woff2` — 태백은하수체 굵은체(OFL, `TAEBAEK-LICENSE.txt`)
- `templates/blank.hwpx` · `blank.docx` · `blank.xlsx` — ＋새 문서 빈 서식
- `KoreanDocViewer.apk` — 안드로이드 앱 v1.0.0 (`/workspace/downloads/KoreanDocViewer.apk` 와 같은 바이트)
