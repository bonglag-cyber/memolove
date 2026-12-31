# 진한 미색 녹차 전체화면 달력 (`calendar/`)

라이브: **https://bonglag-cyber.github.io/memolove/calendar/**

- 단독 실행 HTML 1개(`index.html`, 약 332KB) — 외부 CDN·API·폰트 요청 **0건**, 오프라인 동작.
- 배경 진한 미색 녹차 `#dce3cf`, 일요일·공휴일 테라코타 레드 `#b54534`, 토요일 슬레이트 블루 `#445f80`, 24절기 딥그린.
- 글꼴: 태백은하수체 굵은체(`TAEBAEKmilkyway.woff2`, data URI 내장).

## 기능

- **한 화면 전체**: `100dvw × 100dvh`, `viewport-fit=cover`, 스크롤 없음. 42칸(6주) 고정 그리드로 달 전체가 화면을 꽉 채움.
- **헤더**: `‹ 2026년 12월 ›`(제목 아래 간지·띠), `오늘`, `상세/간략` 토글. 연·월을 탭하면 연·월 빠른 선택 창(2023~2036년).
- **칸 표시**: 양력 숫자(크게), 음력(`11.23`, 초하루·보름·윤달 강조), 공휴일/국경일/대체공휴일 라벨(테라코타), 24절기 라벨(딥그린), 기념일·세시(차분한 올리브). 오늘은 진한 초록 배지+테두리.
- **이동**: 좌/우 스와이프, `←`/`→`(달), `PageUp`/`PageDown`(해), `Home`(오늘).
- **날짜 탭 → 하단 상세 카드**: 양력·요일·오늘 기준 D-day, 음력(윤달·평달), 간지(세차·월건·일진·띠), 24절기(입기 시각 KST), 공휴일/대체공휴일, 기념일·세시, 손없는 날(음력 9·10·19·20·29·30일).
- **간략 모드**: 음력·절기·기념일 숨김(숫자·공휴일만).

## 데이터와 출처

| 데이터 | 범위 | 출처·검증 |
|---|---|---|
| 음력·윤달 | 2023~2036년 | 한국천문연구원(KASI) 기준 음력표(`KOREAN_LUNAR_YEARS`, `simple-browser` home.html 검증본). `korean_lunar_calendar`로 2023-01-22~2037-02-13 **5,137일 전수 일치**. 표 밖은 `Intl('ko-KR-u-ca-chinese')` 폴백 |
| 공휴일·대체공휴일 | 2023~2036년(규칙 계산) | 2026-05-11 시행 개정 규칙(home.html 로직 재사용): 신정·현충일 대체 없음, 설·추석 연휴는 일요일 겹침만, 노동절(5/1)·제헌절(7/17)은 **2026년부터** 공휴일. 2027년 공휴일 24일·대체 7일이 `calendar-2027/holidays-2027.json`과 완전 일치. 선거일 3건(2024-04-10, 2025-06-03, 2026-06-03) 별도 반영 |
| 24절기 | 2023~2036년 336건 | Skyfield + JPL DE421로 태양 겉보기 황경 15° 배수 입기 시각 계산(KST, 분 단위 반올림). KASI 달력자료 2023~2027년 **122건과 분 단위 전부 일치** (예: 2026 대설 12/7 11:53, 동지 12/22 05:50, 2027 입춘 2/4 10:46) |
| 기념일·세시 | 2023~2036년 | 정월대보름·단오·칠석·백중·중양절(음력), 한식(전년 동지+105일), 초복·중복(하지 후 3·4번째 경일)·말복(입추 후 첫 경일), 식목일·어버이날·스승의날·5·18·6·25·유엔군 참전의 날·국군의 날. KASI 삼복·한식과 2023~2027년 일치 |
| 간지·띠 | 전 날짜 | 세차·띠=음력 해(2026 병오년 말띠), 월건=절기 월지+음력 해 천간, 일진=JDN. `korean_lunar_calendar.getGapJaString()`과 대조 일치 (2026-12-31 병오년 경자월 기묘일) |

## 빌드·검증

```bash
cd /workspace/work/memolove-calendar
python3 build_terms.py     # (선택) 24절기 재계산 — Skyfield de421.bsp 필요
python3 build.py           # → dist/calendar/index.html
PYTHONPATH=/workspace/tools/pylib \
LD_LIBRARY_PATH=/workspace/tools/lib/usr/lib/x86_64-linux-gnu \
python3 e2e_test.py        # Playwright E2E 111 PASS
```

- 배포 파일: `work/memolove-repo/calendar/index.html` (이 README 포함).
- 스크린샷: `/workspace/downloads/calendar_preview_mobile.png`, `/workspace/downloads/calendar_preview_detail.png`.
