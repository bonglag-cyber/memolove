# 무료 TV — 공식 무료 방송 모음 (`tv/`)

라이브: **https://bonglag-cyber.github.io/memolove/tv/**

봉락님 요청 "무료로 한국 티비 채널 볼 수있는 웹페이지 깔끔하게 만들어줘"로 만든 단독 HTML 페이지.
**공식 유튜브 라이브**와 **방송사 공식 온에어**만 모았고, 불법 IPTV·비공식 스트림·광고 우회는 전혀 없다.

## 화면과 기능

- **진한 미색 녹차** 테마(`#dce3cf` / `#eef2e6` / `#3f5a34` / `#2b4325`) + **태백은하수체 굵은체**(`../fonts/TAEBAEKmilkyway.woff2`) + 깔끔한 고딕 본문.
- **상단 플레이어**: 공식 유튜브 `https://www.youtube.com/embed/live_stream?channel=UC…` 16:9 재생, `접기`(재생 멈춤·최소 막대) / `✕ 닫기`, 플레이어 아래 **`▶ 유튜브에서 직접 보기`** · **`↗ 공식 사이트 열기`**.
- **카테고리 칩**: `전체` · `★ 즐겨찾기` · `뉴스` · `지상파` · `종편` · `기독교` · `교양·공공` (각 개수 표시).
- **검색**: 채널 이름·영문 키워드·한글 **초성**(예: `ㅇㅎㄴㅅ` → 연합뉴스TV, `ㅈㅅ` → TV조선) 실시간 검색, `✕` 지우기, 빈 결과 `전체 보기`.
- **즐겨찾기**: 카드 별표 토글, `localStorage`(`bonglag_tv_favorites_v1`)에 저장해 새로고침·재방문에도 유지.
- **카드**: 채널 컬러 뱃지/이니셜 + 채널명 + 한 줄 설명 + 배지(`▶ 내장 재생` / `↗ 공식 사이트`, `무료` / `로그인 필요`) + 별표.
- **반응형**: 모바일 2열 · 태블릿 3열 · PC 4열, 가로 스크롤 0. iOS 홈 화면 웹앱(`apple-mobile-web-app-capable=yes`, `viewport-fit=cover`, 180×180 불투명 RGB `apple-touch-icon.png`).

## 수록 채널 30개 (2027-01-02 KST 기준 확인)

### 📰 뉴스 (12)
| 채널 | 방식 | 조건 | 링크 |
|---|---|---|---|
| KBS 뉴스 | ▶ 내장 재생 (유튜브 24시간 라이브) | 무료 | `UCcQTRi69dsVYHN3exePtZ1A` · news.kbs.co.kr |
| MBC 뉴스 | ▶ 내장 재생 (유튜브 라이브) | 무료 | `UCF4Wxdo3inmxP-Y59wXDsFw` · imnews.imbc.com |
| SBS 뉴스 | ▶ 내장 재생 (유튜브 라이브) | 무료 | `UCkinYTS9IHqOEwR1Sze2JTw` · news.sbs.co.kr |
| YTN | ▶ 내장 재생 (유튜브 24시간 라이브) | 무료 | `UChlgI3UHCOnwUGzWzbJ3H5w` · ytn.co.kr |
| 연합뉴스TV | ▶ 내장 재생 (유튜브 24시간 라이브) | 무료 | `UCTHCOPwqNfZ0uiKOvFyhGwg` · yonhapnewstv.co.kr |
| JTBC News | ▶ 내장 재생 (유튜브 라이브) | 무료 | `UCsU-I-vHLiaMfV_ceaYz5rQ` · news.jtbc.co.kr |
| 채널A 뉴스 | ▶ 내장 재생 (유튜브 라이브) | 무료 | `UCfq4V1DAuaojnr2ryvWNysw` · ichannela.com 온에어 |
| TV조선 뉴스 | ▶ 내장 재생 (유튜브 라이브) | 무료 | `UCWlV3Lz_55UaX4JsMj-z__Q` · news.tvchosun.com |
| MBN 뉴스 | ↗ 공식 사이트 (MBN 온에어) | 무료 | mbn.co.kr/vod/onair (유튜브 `@mbn` 라이브는 방송 시간에만) |
| 한국경제TV | ▶ 내장 재생 (유튜브 24시간 라이브) | 무료 | `UCF8AeLlUbEpKju6v1H6p8Eg` · wowtv.co.kr |
| MTN 머니투데이방송 | ▶ 내장 재생 (유튜브 24시간 라이브) | 무료 | `UClErHbdZKUnD1NyIUeQWvuQ` · mtn.co.kr |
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
| CBS TV | ▶ 내장 재생 (유튜브 "CBSTV 실시간 방송보기") | 무료 | `UC0NOO9jkIj_4ML7IbtTwQHQ` · cbs.co.kr/tv |
| CBS 라디오 | ↗ 공식 사이트 | 무료 | cbs.co.kr/radio/onair |
| CTS 기독교TV | ↗ 공식 사이트 | 무료 | cts.tv (365일 24시간, 로그인 없이 시청) |
| GOODTV | ↗ 공식 사이트 | 무료 | tv.goodtv.co.kr/live.asp |
| CGN | ↗ 공식 사이트 (CGN 공식 OTT 퐁당 라이브) | 무료 | fondant.kr/live (CGN 실시간 채널) |

### 🏛️ 교양·공공 (3)
| 채널 | 방식 | 조건 | 링크 |
|---|---|---|---|
| KTV 국민방송 | ↗ 공식 사이트 | 무료 | m.ktv.go.kr/onair |
| 국회방송 NATV | ↗ 공식 사이트 | 무료 | natv.go.kr/natv/onair.do |
| 아리랑TV | ▶ 내장 재생 (유튜브 "Live from KOREA 24/7") | 무료 | `UC-PHIZjV-oX8H7zD1cCN2NQ` · arirang.com/tv/live |

## 확인한 사실 (2027-01-02)

- 내장 재생 12개 채널은 모두 **공식 유튜브 채널 ID**(핸들→채널 ID 일치 확인)이며, `oembed` 200(임베드 허용)과 `/live` 페이지의 `isLive:true`(현재 라이브 중)를 확인했다.
- 공식 사이트 28개 중 26개는 HTTP 200. `ichannela.com/com/cmm/onair.do`(채널A)와 `www.cts.tv`(CTS)는 해외 데이터센터 IP를 막아 이 작업 환경에서는 403/타임아웃이었고, 공개 리더 프록시(`r.jina.ai`)로 페이지 제목("온에어", "CTS기독교TV")과 내용을 확인했다. 국내 회선에서는 정상 접속된다.
- MBN 뉴스·SBS Biz 뉴스·CTS·GOODTV·CGN·KTV·NATV·EBS 등은 확인 시각에 공식 유튜브 라이브가 없어 **공식 온에어 페이지**로 연결한다.
- 방송 편성·로그인·지역 제한은 방송사 사정에 따라 달라질 수 있어 카드와 하단 안내에 그대로 적었다.

## 검증

- Playwright E2E `/workspace/work/tv-portal/test_e2e.py` — 데스크톱 1280×800 · 모바일 390×844, 62/62 PASS (가로 스크롤 0, 콘솔 오류 0, 칩·검색·초성·즐겨찾기 유지·내장 재생 iframe src·접기/펼치기/닫기·새 탭·아이콘 180×180 RGB).
- 미리보기: `/workspace/downloads/tv_portal_desktop.png`, `/workspace/downloads/tv_portal_mobile.png`.
