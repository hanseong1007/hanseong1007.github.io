# 📈 내 주식 관리 — 개인용 주식 관리 웹앱

내가 가진 종목의 평가손익·물타기 계산·오늘 이슈·매매 복기를 한 화면에서 보는 개인용 앱입니다.
자료는 이 기기에 **암호(AES-256-GCM)로만** 저장되고, 구글 시트에는 **암호문만** 올라갑니다.

| 항목 | 값 |
|---|---|
| 주소(Cloudflare) | https://kdw-portal.pages.dev/my-stock/ |
| 주소(GitHub Pages) | https://hanseong1007.github.io/my-stock/ |
| 전용 앱(APK) | `downloads/내주식관리.apk` (`com.suho.mystock`, 시작 주소는 Cloudflare) |
| 시세·뉴스 API | `/api/stock-quote` · `/api/stock-news` (Cloudflare Pages Functions, 키 없이 무료) |
| 동기화 | 구글 시트 `내 주식 관리 동기화` + Apps Script 웹앱(`/exec`) |

## 화면

- **홈** — 총 평가금액·총 매입금액·평가손익(원/%)·오늘 손익, 종목별 카드(현재가·수익률·비중·목표/손절 배지·매수이유)
- **계산** — 물타기 계산기: 추가 매수 금액 또는 수량 + 살 때 가격 → 새 평단, 현재가 기준 손익, 본전까지 필요한 상승률, 목표가·손절가
- **이슈** — 코스피·코스닥·원/달러·나스닥 요약 + 보유/관심 종목의 최신 뉴스를 호재/악재/중립으로 표시
- **복기** — 매매 일지(매도 시 실현손익 자동), 나만의 매매 원칙 체크리스트, 복기 노트
- **설정** — 시세 자동, 구글 시트 동기화, A4 인쇄 2종(포트폴리오·복기 요약), JSON 백업/복원, 전체 지우기

## 파일 구조

```
my-stock/
├── index.html                 화면 뼈대
├── app.css                    스타일(폰 세로 우선, PC 2단, A4 인쇄 규칙)
├── js/core.js                 암호 저장소(AES-256-GCM)·숫자/호가 단위 도구
├── js/data.js                 평가손익·물타기 계산·거래 반영·기기 간 합치기
├── js/quotes.js               시세·지수·뉴스 호출, 뉴스 호재/악재 판정
├── js/sync.js                 구글 시트 동기화(암호문만), 자동 동기화(무음)
├── js/ui.js                   화면 그리기·입력 창·A4 인쇄
├── js/app.js                  시작·탭·버튼 연결
├── apps-script/my-stock-sync.gs   구글 시트 동기화 서버 코드(붙여넣기용)
└── icons/, manifest.webmanifest, sw.js
```

## 시세·뉴스는 어디서 오나

- 시세: 네이버 금융 공개 시세(`polling.finance.naver.com`, `m.stock.naver.com`) — 종목 시세·지수·환율·종목 이름 검색
- 뉴스: 빙 뉴스 RSS(먼저) → 구글 뉴스 RSS → 네이버 증권 뉴스 순으로 시도해 먼저 오는 것을 씁니다
- 브라우저에서 네이버를 직접 부르면 CORS 로 막히므로 **Cloudflare Pages Functions**(`/api/stock-quote`, `/api/stock-news`)를 거칩니다.
  GitHub Pages 쪽 앱도 같은 API(`https://kdw-portal.pages.dev/api/...`)를 부릅니다.

## 배포

```bash
# GitHub Pages
git add my-stock cf/functions/api/stock-*.js
git commit -m "..." && git pull --rebase origin main && git push origin HEAD:main

# Cloudflare Pages (Functions 유지 — 반드시 배포 폴더 안에서 실행)
D=/workspace/tmp/cf-stock; rm -rf $D; mkdir -p $D
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
cd $D && wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
# 로그에 "✨ Compiled Worker successfully" · "✨ Uploading Functions bundle" 가 보여야 Functions 가 살아 있습니다
```

## 확인 명령

```bash
curl -s "https://kdw-portal.pages.dev/api/stock-quote?codes=005930,000660" | head -c 200
curl -s "https://kdw-portal.pages.dev/api/stock-quote?indices=1" | head -c 200
curl -s "https://kdw-portal.pages.dev/api/stock-news?q=%EC%82%BC%EC%84%B1%EC%A0%84%EC%9E%90%3A005930&n=3" | head -c 300
```

검증 스크립트(핸드오프 폴더): `verify_local.py`(모의 API 45항목), `verify_live.py`(두 주소 라이브 37항목),
`verify_sync.py`(실제 시트 동기화 10항목) — 스크린샷은 `downloads/my-stock-shots/`.
