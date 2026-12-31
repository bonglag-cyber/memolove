# 진한 미색 녹차 전체화면 달력 (`calendar/`)

라이브: **https://bonglag-cyber.github.io/memolove/calendar/**

- 단독 실행 HTML 1개(`index.html`, 약 340KB) — 외부 CDN·폰트·트래커 요청 **0건**. 날씨를 불러올 때만 Open-Meteo API를 **1회** 호출하고, 나머지는 오프라인 동작.
- 배경 진한 미색 녹차 `#dce3cf`, 일요일·공휴일 테라코타 레드 `#b54534`, 토요일 슬레이트 블루 `#445f80`, 24절기 딥그린.
- 글꼴: 태백은하수체 굵은체(`TAEBAEKmilkyway.woff2`, data URI 내장).

## 기능

- **한 화면 전체**: `100dvw × 100dvh`, `viewport-fit=cover`, 스크롤 없음. 42칸(6주) 고정 그리드로 달 전체가 화면을 꽉 채움.
- **헤더**: `‹ 2026년 12월 ›`(제목 아래 간지·띠), `📍 현위치/전주`(위치·날씨 새로고침), `오늘`, `상세/간략` 토글. 연·월을 탭하면 연·월 빠른 선택 창(2023~2036년).
- **칸 표시**: 양력 숫자(크게), 음력(`11.23`, 초하루·보름·윤달 강조), 공휴일/국경일/대체공휴일 라벨(테라코타), 24절기 라벨(딥그린), 기념일·세시(차분한 올리브). 오늘은 진한 초록 배지+테두리.
- **칸 날씨**: 아이콘(이모지) + 최고기온°. 넓은 화면(≥700px)에서는 최고/최저를 함께(`-2°/-8°`) 칸 오른쪽 위에, 좁은 모바일에서는 음력 아래에 아이콘+최고°만. 이웃 달 칸·범위 밖 날짜·간략 모드에서는 숨김.
- **이동**: 좌/우 스와이프, `←`/`→`(달), `PageUp`/`PageDown`(해), `Home`(오늘).
- **날짜 탭 → 하단 상세 카드**: 양력·요일·오늘 기준 D-day, 음력(윤달·평달), 간지(세차·월건·일진·띠), **날씨**(아이콘·한국어 설명·`최저 ~ 최고°C`·강수확률·기준 위치 `현위치`/`전주(기본)`), 24절기(입기 시각 KST), 공휴일/대체공휴일, 기념일·세시, 손없는 날(음력 9·10·19·20·29·30일).
- **간략 모드**: 음력·절기·기념일·날씨 숨김(숫자·공휴일만).

## GPS 일별 날씨

| 항목 | 내용 |
|---|---|
| 위치 | `navigator.geolocation.getCurrentPosition` (`enableHighAccuracy:false`, `timeout:7000`, `maximumAge:600000` — 10분 캐시). 첫 로드 때 1회 자동 요청, 헤더의 `📍` 배지를 탭하면 언제든 재요청 |
| 폴백 | 권한 거부·미지원·타임아웃·오프라인 → 마지막 성공 위치(`localStorage`) → 없으면 **전주 기본 좌표 `35.8242, 127.1480`**. 배지·상세 카드에 `전주`/`전주(기본)`와 `현위치`를 구분 표시하고, 수동 갱신 실패 시 토스트로 안내 |
| API | Open-Meteo Forecast API 1회: `https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&past_days=31&forecast_days=16` (무료·키 없음·CORS `*`) → 오늘 기준 **지난 31일 ~ 앞 16일** |
| 프라이버시 | 좌표는 **소수 둘째 자리(약 1km)로 반올림**해 전송하고 화면에는 숫자 좌표를 표시하지 않음. 위치·날씨 캐시는 이 브라우저의 `localStorage`에만 저장 (`memolove.cal.geo.v1`, `memolove.cal.wx.v1`) |
| 캐시 | 성공 응답을 1시간 TTL(같은 날짜 기준)로 저장. 새로고침 시 캐시가 신선하면 추가 요청 없음. 요청 실패 시 기존 캐시를 그대로 유지하고, 캐시도 없으면 날씨 칸·상세 행만 조용히 생략 |
| 아이콘 | WMO `weather_code` → 한국어 설명+이모지 (맑음 ☀️, 구름조금 🌤️, 구름많음 ⛅, 흐림 ☁️, 안개 🌫️, 이슬비 🌦️, 비 🌧️, 눈 ❄️, 소나기/소낙눈, 뇌우 ⛈️) |

- 외부로 나가는 요청은 이 Open-Meteo 호출 **하나뿐**이며(헤더·폰트·이미지 CDN 없음), 위치 갱신 탭·1시간 만료·자정 경과 때만 다시 호출한다.

## 데이터와 출처

| 데이터 | 범위 | 출처·검증 |
|---|---|---|
| 음력·윤달 | 2023~2036년 | 한국천문연구원(KASI) 기준 음력표(`KOREAN_LUNAR_YEARS`, `simple-browser` home.html 검증본). `korean_lunar_calendar`로 2023-01-22~2037-02-13 **5,137일 전수 일치**. 표 밖은 `Intl('ko-KR-u-ca-chinese')` 폴백 |
| 공휴일·대체공휴일 | 2023~2036년(규칙 계산) | 2026-05-11 시행 개정 규칙(home.html 로직 재사용): 신정·현충일 대체 없음, 설·추석 연휴는 일요일 겹침만, 노동절(5/1)·제헌절(7/17)은 **2026년부터** 공휴일. 2027년 공휴일 24일·대체 7일이 `calendar-2027/holidays-2027.json`과 완전 일치. 선거일 3건(2024-04-10, 2025-06-03, 2026-06-03) 별도 반영 |
| 24절기 | 2023~2036년 336건 | Skyfield + JPL DE421로 태양 겉보기 황경 15° 배수 입기 시각 계산(KST, 분 단위 반올림). KASI 달력자료 2023~2027년 **122건과 분 단위 전부 일치** (예: 2026 대설 12/7 11:53, 동지 12/22 05:50, 2027 입춘 2/4 10:46) |
| 기념일·세시 | 2023~2036년 | 정월대보름·단오·칠석·백중·중양절(음력), 한식(전년 동지+105일), 초복·중복(하지 후 3·4번째 경일)·말복(입추 후 첫 경일), 식목일·어버이날·스승의날·5·18·6·25·유엔군 참전의 날·국군의 날. KASI 삼복·한식과 2023~2027년 일치 |
| 간지·띠 | 전 날짜 | 세차·띠=음력 해(2026 병오년 말띠), 월건=절기 월지+음력 해 천간, 일진=JDN. `korean_lunar_calendar.getGapJaString()`과 대조 일치 (2026-12-31 병오년 경자월 기묘일, 2027-01-01 병오년 경자월 경진일) |
| 일별 날씨 | 오늘-31일 ~ 오늘+15일 | Open-Meteo Forecast API(러닝타임 호출). WMO 코드 매핑은 `WMO` 표 |

## 빌드·검증

```bash
cd /workspace/work/memolove-calendar
python3 build_terms.py     # (선택) 24절기 재계산 — Skyfield de421.bsp 필요
python3 build.py           # → dist/calendar/index.html
PYTHONPATH=/workspace/tools/pylib \
LD_LIBRARY_PATH=/workspace/tools/lib/usr/lib/x86_64-linux-gnu \
python3 e2e_test.py        # 로컬 http 서버 Playwright E2E 176 PASS (2027-01-01 기준)
CAL_URL=https://bonglag-cyber.github.io/memolove/calendar/ python3 e2e_test.py   # 라이브 검증
```

- E2E 구성: ① 모바일 390×844 GPS 허용(전주 좌표 모의) — Open-Meteo 1회 요청·좌표 반올림·칸/상세 날씨·📍 재요청·1시간 캐시·TTL 만료 재요청·실패 시 캐시 유지 ② 모바일 GPS 거부 — 전주 기본 좌표 폴백·안내 토스트 ③ 모바일 오프라인 첫 로드 — 깨짐 없음 ④ 데스크톱 1280×720 GPS 허용 — 최고/최저 표시, 5개 달 라벨 잘림·겹침·넘침 0 ⑤ 기존 KASI 음력·24절기·공휴일·간지·손없는 날·스와이프·키보드·연월 선택·태백은하수체 회귀.
- 배포 파일: `work/memolove-repo/calendar/index.html` (이 README 포함).
- 스크린샷: `/workspace/downloads/calendar_weather_mobile.png`(390×844 2027년 1월 일별 날씨), `/workspace/downloads/calendar_weather_detail.png`(2027-01-01 신정 상세 카드 날씨), `/workspace/downloads/calendar_weather_desktop.png`(1280×720).
