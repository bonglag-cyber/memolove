# 무료 TV — 공식 무료 방송 모음 (`tv/`)

라이브: **https://bonglag-cyber.github.io/memolove/tv/**

봉락님 요청 "무료로 한국 티비 채널 볼 수있는 웹페이지 깔끔하게 만들어줘"로 만든 단독 HTML 페이지.
**공식 유튜브 라이브**와 **방송사 공식 온에어**만 모았고, 불법 IPTV·비공식 스트림·광고 우회는 전혀 없다.

## 화면과 기능

- **진한 미색 녹차** 테마(`#dce3cf` / `#eef2e6` / `#3f5a34` / `#2b4325`) + **태백은하수체 굵은체**(`../fonts/TAEBAEKmilkyway.woff2`) + 깔끔한 고딕 본문.
- **상단 플레이어**: 공식 유튜브 **`https://www.youtube.com/embed/{현재 라이브 videoId}`** 16:9 재생(`autoplay=1&playsinline=1&rel=0&mute=0`), `접기`(재생 멈춤·최소 막대) / `✕ 닫기`, 플레이어 아래 **`▶ 유튜브 라이브 직접 열기`**(`/channel/{UC}/live`, 항상 최신 라이브로 이동) · **`↗ 공식 사이트 열기`**.
- **라이브 안내·1탭 폴백**:
  - `<meta name="referrer" content="strict-origin-when-cross-origin">` + iframe `referrerpolicy="strict-origin-when-cross-origin"` (유튜브 Referer 요구·Error 153 예방).
  - YouTube IFrame API 로 재생 오류(`onError` 2/5/100/101/150, `isPlayable:false`)를 감지.
  - 고정 24시간 4개 채널(한경TV·MTN·CBS TV·아리랑TV)은 실패 시 `embed/live_stream?channel={UC}`로 한 번 더 시도.
  - 그래도 실패하거나 방송이 바뀐 변동 라이브 채널은 검은 죽은 플레이어 대신 **안내 패널 + `▶ 유튜브 라이브 직접 열기` 1탭 버튼**을 바로 보여 준다.
  - 플레이어 아래 안내문(`pNote`)으로 "방송이 바뀌면 라이브 영상이 달라져요 / 최신 라이브는 직접 열기 버튼으로" 안내.
- **카테고리 칩**: `전체` · `★ 즐겨찾기` · `뉴스` · `지상파` · `종편` · `기독교` · `교양·공공` (각 개수 표시).
- **검색**: 채널 이름·영문 키워드·한글 **초성**(예: `ㅇㅎㄴㅅ` → 연합뉴스TV, `ㅈㅅ` → TV조선) 실시간 검색, `✕` 지우기, 빈 결과 `전체 보기`.
- **즐겨찾기**: 카드 별표 토글, `localStorage`(`bonglag_tv_favorites_v1`)에 저장해 새로고침·재방문에도 유지.
- **카드**: 채널 컬러 뱃지/이니셜 + 채널명 + 한 줄 설명 + 배지(`▶ 내장 재생` / `↗ 공식 사이트`, `무료` / `로그인 필요`) + 별표.
- **반응형**: 모바일 2열 · 태블릿 3열 · PC 4열, 가로 스크롤 0. iOS 홈 화면 웹앱(`apple-mobile-web-app-capable=yes`, `viewport-fit=cover`, 180×180 불투명 RGB `apple-touch-icon.png`).

## 2027-01-02 수정 — "내장 재생이 안 됨!" 원인과 해결

### 원인 (실제 Chromium·referer=`https://bonglag-cyber.github.io/` 로 확인)

- 기존 코드는 `https://www.youtube.com/embed/live_stream?channel={UC}` 만 사용했다. 이 채널 ID 라이브 엔드포인트는 유튜브가 공식 문서에도 없는 비공개 방식으로, 현재 **12개 중 8개 채널에서 `ERROR 150` / `이 동영상은 볼 수 없습니다`** 로 실패한다(IFrame API `isPlayable:false`, `errorCode:auth`). 같은 채널의 현재 라이브 **`embed/{videoId}` 는 12개 모두 `isPlayable:true`, 오류 0** 으로 정상 로드됐다.
- `live_stream?channel=` 이 살아 있는 4개(한국경제TV·MTN·CBS TV·아리랑TV)는 채널에 **24시간 고정 라이브가 1개만** 있는 채널이고, 실패한 8개(뉴스 채널)는 **현재 라이브가 여러 개(방송이 바뀌는 라이브)** 인 채널이었다.
- Referer 는 정상 전송되고 있었다(요청 헤더 `referer: https://bonglag-cyber.github.io/`) → Error 153(Referer 누락)이 아니라 엔드포인트 문제였다. 그래도 요구대로 `<meta name="referrer">` 를 추가하고 iframe `referrerpolicy` 를 유지했다.
- `youtube-nocookie.com/embed/live_stream?channel=` 도 동일하게 실패했다.

### 채널별 실제 확인 결과 (2027-01-02 18:20~18:30 KST, Chromium)

| 채널 | 현재 라이브 videoId | `embed/{videoId}` | `live_stream?channel=` | 방식 |
|---|---|---|---|---|
| KBS 뉴스 | `hfl3XQ-7Oyc` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| MBC 뉴스 | `fXs-b2LsFOs` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| SBS 뉴스 | `YXGbmL9I9rw` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| YTN | `vtk9oQ-4LDM` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| 연합뉴스TV | `jQPa5xg_dV0` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| JTBC News | `g1tc3MjRYzM` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| 채널A 뉴스 | `kGnubmanFDc` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| TV조선 뉴스 | `4ASDAhzYzKI` | ✅ playable | ❌ ERROR 150 | 내장 재생 + 변동 라이브 안내 |
| 한국경제TV | `VlaCnp1fxI8` | ✅ playable | ✅ playable | 내장 재생 (실패 시 `live_stream` 폴백) |
| MTN 머니투데이방송 | `12VFt4XHSjE` | ✅ playable | ✅ playable | 내장 재생 (실패 시 `live_stream` 폴백) |
| CBS TV | `cxtw2RuOYac` | ✅ playable | ✅ playable | 내장 재생 (실패 시 `live_stream` 폴백) |
| 아리랑TV | `hvVlyZ5GiE8` | ✅ playable | ✅ playable | 내장 재생 (실패 시 `live_stream` 폴백) |

- 12개 모두 `oembed` 200 (임베드 허용) 확인. 외부 임베드 자체를 막은 채널은 없어서 `내장 재생` 배지를 뗀 채널은 없다.
- 변동 라이브 8개는 방송이 새 라이브로 바뀌면 `live` 값이 낡을 수 있어, 플레이어 아래 `▶ 유튜브 라이브 직접 열기`(`/channel/{UC}/live`)를 크게 유지하고 오류 시 1탭 안내 패널로 넘긴다. 고정 라이브 4개는 오래 유지되는 24/7 스트림이다.
- 이 작업 환경(해외 데이터센터 IP)에서는 유튜브가 `/youtubei/v1/player` 를 403(봇 확인)으로 막아 **실제 화면 재생(frame 영상)** 까지는 검증하지 못했다. 플레이어 메타데이터(`isPlayable:true`, 영상 제목)와 오류 이벤트 없음까지 확인했고, 일반 임베드 영상도 같은 403이 나는 환경임을 대조 확인했다.

## 수록 채널 30개 (2027-01-02 KST 기준 확인)

### 📰 뉴스 (12)
| 채널 | 방식 | 조건 | 링크 |
|---|---|---|---|
| KBS 뉴스 | ▶ 내장 재생 (`embed/hfl3XQ-7Oyc`) | 무료 | `UCcQTRi69dsVYHN3exePtZ1A` · news.kbs.co.kr |
| MBC 뉴스 | ▶ 내장 재생 (`embed/fXs-b2LsFOs`) | 무료 | `UCF4Wxdo3inmxP-Y59wXDsFw` · imnews.imbc.com |
| SBS 뉴스 | ▶ 내장 재생 (`embed/YXGbmL9I9rw`) | 무료 | `UCkinYTS9IHqOEwR1Sze2JTw` · news.sbs.co.kr |
| YTN | ▶ 내장 재생 (`embed/vtk9oQ-4LDM`) | 무료 | `UChlgI3UHCOnwUGzWzbJ3H5w` · ytn.co.kr |
| 연합뉴스TV | ▶ 내장 재생 (`embed/jQPa5xg_dV0`) | 무료 | `UCTHCOPwqNfZ0uiKOvFyhGwg` · yonhapnewstv.co.kr |
| JTBC News | ▶ 내장 재생 (`embed/g1tc3MjRYzM`) | 무료 | `UCsU-I-vHLiaMfV_ceaYz5rQ` · news.jtbc.co.kr |
| 채널A 뉴스 | ▶ 내장 재생 (`embed/kGnubmanFDc`) | 무료 | `UCfq4V1DAuaojnr2ryvWNysw` · ichannela.com 온에어 |
| TV조선 뉴스 | ▶ 내장 재생 (`embed/4ASDAhzYzKI`) | 무료 | `UCWlV3Lz_55UaX4JsMj-z__Q` · news.tvchosun.com |
| MBN 뉴스 | ↗ 공식 사이트 (MBN 온에어) | 무료 | mbn.co.kr/vod/onair (유튜브 `@mbn` 라이브는 방송 시간에만) |
| 한국경제TV | ▶ 내장 재생 (`embed/VlaCnp1fxI8`) | 무료 | `UCF8AeLlUbEpKju6v1H6p8Eg` · wowtv.co.kr |
| MTN 머니투데이방송 | ▶ 내장 재생 (`embed/12VFt4XHSjE`) | 무료 | `UClErHbdZKUnD1NyIUeQWvuQ` · mtn.co.kr |
| SBS Biz | ↗ 공식 사이트 (SBS Biz 온에어) | 무료 | biz.sbs.co.kr/onair.html |

### 📺 지상파 (6)
| 채널 | 링크 | 조건 |
|---|---|---|
| KBS 1TV | onair.kbs.co.kr/?ch_code=11 | 무료 |
| KBS 2TV | onair.kbs.co.kr/?ch_code=12 | 무료 |
| MBC | onair.imbc.com | 무료 |
| SBS | sbs.co.kr/live (SBS·SBS Plus·SBS Biz 등 24시간 TV) | 무료 |
| EBS 1TV | ebs.co.kr/onair?channelCodeString=tv | 무료 |
| EBS 2TV | ebs.co.kr/onair?channelCodeString=tv2 | 무료 |

### 🎬 종편 (4)
| 채널 | 링크 | 조건 |
|---|---|---|
| JTBC | onair.jtbc.co.kr | 무료 (국내에서만) |
| MBN | mbn.co.kr/vod/onair | 무료 |
| TV조선 | broadcast.tvchosun.com/onair/on.cstv | 무료·**로그인 필요** (공식 안내 "로그인을 하시면 시청 가능합니다") |
| 채널A | ichannela.com/com/cmm/onair.do | 무료 (기본 화질 기준, 고화질은 유료) |

### ✝️ 기독교 (5)
| 채널 | 방식 | 조건 | 링크 |
|---|---|---|---|
| CBS TV | ▶ 내장 재생 (`embed/cxtw2RuOYac`, 유튜브 "CBSTV 실시간 방송보기") | 무료 | `UC0NOO9jkIj_4ML7IbtTwQHQ` · cbs.co.kr/tv |
| CBS 라디오 | ↗ 공식 사이트 | 무료 | cbs.co.kr/radio/onair |
| CTS 기독교TV | ↗ 공식 사이트 | 무료 | cts.tv (365일 24시간, 로그인 없이 시청) |
| GOODTV | ↗ 공식 사이트 | 무료 | tv.goodtv.co.kr/live.asp |
| CGN | ↗ 공식 사이트 (CGN 공식 OTT 퐁당 라이브) | 무료 | fondant.kr/live (CGN 실시간 채널) |

### 🏛️ 교양·공공 (3)
| 채널 | 방식 | 조건 | 링크 |
|---|---|---|---|
| KTV 국민방송 | ↗ 공식 사이트 | 무료 | m.ktv.go.kr/onair |
| 국회방송 NATV | ↗ 공식 사이트 | 무료 | natv.go.kr/natv/onair.do |
| 아리랑TV | ▶ 내장 재생 (`embed/hvVlyZ5GiE8`, 유튜브 "Live from KOREA 24/7") | 무료 | `UC-PHIZjV-oX8H7zD1cCN2NQ` · arirang.com/tv/live |

## 확인한 사실 (2027-01-02)

- 내장 재생 12개 채널은 모두 **공식 유튜브 채널 ID**(핸들→채널 ID 일치 확인)이며, 현재 라이브 `videoId` 는 각 채널 `/live` 리디렉트와 `/streams` 라이브 배지에서 확인했다.
- `oembed` 200(임베드 허용)은 12개 현재 라이브 videoId 모두 확인. IFrame API `getVideoData().isPlayable` 도 12개 모두 `true`.
- 공식 사이트 28개 중 26개는 HTTP 200. `ichannela.com/com/cmm/onair.do`(채널A)와 `www.cts.tv`(CTS)는 해외 데이터센터 IP를 막아 이 작업 환경에서는 403/타임아웃이었고, 공개 리더 프록시(`r.jina.ai`)로 페이지 제목("온에어", "CTS기독교TV")과 내용을 확인했다. 국내 회선에서는 정상 접속된다.
- MBN 뉴스·SBS Biz 뉴스·CTS·GOODTV·CGN·KTV·NATV·EBS 등은 확인 시각에 공식 유튜브 라이브가 없어 **공식 온에어 페이지**로 연결한다.
- 방송 편성·로그인·지역 제한은 방송사 사정에 따라 달라질 수 있어 카드와 하단 안내에 그대로 적었다.

## 검증

- Playwright E2E `/workspace/work/tv-portal/test_v2.py` — 배포 origin(`https://bonglag-cyber.github.io`)에서 로컬 파일 서빙, 데스크톱 1280×800 · 모바일 390×844.
  - 12개 내장 채널 각각 iframe src(`embed/{videoId}?autoplay=1&playsinline=1&rel=0&mute=0&enablejsapi=1&origin=…`), `referrerpolicy`, `pYt` 링크, 안내문, 오류 패널 미표시 확인.
  - 오류 폴백: videoId 를 망가뜨린 사본으로 (a) 변동 라이브 → 안내 패널 + 1탭 버튼, (b) 고정 라이브 → `live_stream?channel=` 폴백 시도 확인.
  - 접기/펼치기(iframe 제거·재마운트), 닫기, 칩·초성 검색·즐겨찾기 유지, `pageerror` 0.
  - 이 환경에서만 보이는 유튜브 403(봇 확인) 콘솔 메시지는 앱 코드 오류와 분리해 집계했다.
- 미리보기: `/workspace/downloads/tv_v2_desktop_list.png`, `tv_v2_mobile_kbs-news.png`, `tv_v2_fallback.png`.
