# 🥗 제품영양성분 — 국문·영문 라벨 · 인쇄 · 내려받기

제품 하나의 영양성분을 한 번만 입력하면 **국문(식약처) 라벨과 영문(FDA Nutrition Facts) 라벨**을 동시에 만들고,
PNG·SVG 로 내려받거나 A4 라벨 시트로 여러 장 인쇄할 수 있는 웹앱입니다.
제품 목록은 이 기기에 **AES-256-GCM 암호문**으로만 저장되고, 연결하면 **암호문만** 구글 시트에 올라갑니다.

| 항목 | 값 |
|---|---|
| 주소(Cloudflare) | https://kdw-portal.pages.dev/nutrition-label/ |
| 주소(GitHub Pages) | https://hanseong1007.github.io/nutrition-label/ |
| 전용 앱(APK) | `downloads/제품영양성분.apk` (`com.suho.nutrition`, 시작 주소는 Cloudflare) |
| 동기화 시트 | 구글 시트 `제품영양성분 동기화` (`1D0CZUa1ief0pLvaSl2gxgm9zZf3zfpZMHKTQ9zanUXA`) |
| 동기화 서버 | Apps Script 프로젝트 `제품영양성분 동기화` (웹앱 `/exec`) — `js/sync.js` 의 `DEFAULT_URL` |
| 동기화 암호 | 기본 `영양성분2026` (앱 설정에서 바꿀 수 있음, 시트에는 암호문만 저장) |

## 화면

- **제품** — 저장된 제품 목록(검색·복사·삭제), ＋ 새 제품. 수산·건어물 예시 3종(재래김·볶음멸치·진미채)이 기본으로 들어 있습니다.
- **라벨** — 제품·언어(국문/영문/병기)·기준(1회 제공량/총 내용량/100 g)을 골라 미리보기, PNG(2·3·4배)·SVG 저장.
- **인쇄** — A4 한 장에 들어가는 개수를 자동으로 계산해 다단 배치(2×4·3×6·2×5·3×7·A4 맞춤), 재단선 표시, 브라우저/안드로이드 인쇄.
- **설정** — 구글 시트 동기화(연결·해제·지금 동기화), JSON 백업·복원, 기준치 안내, 전체 삭제.

## 🔍 인터넷 조회 (제품명 → 영양성분 자동 채움)

편집 화면 맨 위 **🔍 인터넷에서 영양성분 불러오기** — 제품명을 넣고 **조회**(또는 제품명 칸에서 엔터)를 누르면
인터넷 식품영양성분 DB에서 100 g(ml)당 값을 찾아 목록으로 보여 주고, 한 항목을 누르면 입력 칸이 **자동으로 채워집니다.**
새 제품을 만들자마자 바로 쓸 수 있고, 이미 값이 있으면 바꿀지 한 번 물어봅니다.

| 항목 | 내용 |
|---|---|
| 서버 | `/api/nutrition-search?q=제품명` — Cloudflare Pages Function (`cf/functions/api/nutrition-search.js`) |
| 1순위 자료 | **식약처 K-FIND 식품영양성분 데이터베이스**(`various.foodsafetykorea.go.kr`) — 가공식품·원재료성식품·음식, 열쇠 필요 없음 |
| 2순위 자료 | **USDA FoodData Central**(`DEMO_KEY`) — 영문 제품·수입 식품. kJ→kcal, 268→208 순으로 환산 |
| 채우는 값 | 제품명(국문/영문)·분류·1회 제공량(1회 섭취참고량) + 9대 영양소 + 찾은 선택 영양소(식이섬유·칼슘·철·칼륨·비타민 A/C/D·아연·마그네슘·인) |
| 단위 | ㎉→kcal, ㎎→mg, ㎍→ug, g↔mg 자동 환산(예: 트랜스지방 13 ㎎ → 0.013 g). 기준이 100 g이 아니면 100 g으로 환산 |
| 안내 | 찾는 중 표시, 결과 없음/서버 오류 안내 + ‘다시 조회’, 채운 출처와 ‘공식 자료 보기’ 링크, `값은 100 g당 — 실제 표시사항과 대조` 문구 |
| 캐시 | 같은 검색어 10분(Cloudflare Cache API), 앱은 `cache: no-store` |

GitHub Pages(`hanseong1007.github.io`)에서 열면 같은 API 를 `https://kdw-portal.pages.dev/api/nutrition-search` 로 부릅니다(CORS 열려 있음).

## 영양성분 입력

| 구분 | 내용 |
|---|---|
| 기본 | 열량(kcal) · 나트륨(mg) · 탄수화물(g) · 당류(g) · 지방(g) · 트랜스지방(g) · 포화지방(g) · 콜레스테롤(mg) · 단백질(g) |
| 선택 | 식이섬유 · 칼슘 · 철 · 칼륨 · 비타민 A/C/D · 아연 · 마그네슘 · 인 + 직접 입력(이름·단위·기준치) |
| 환산 | `100 g/ml 당` ↔ `총 내용량 기준` 토글 — 값을 자동으로 환산하고, 화면 아래에 `1회 제공량` 기준 값도 함께 보여 줍니다 |

`%` 는 **1일 영양성분 기준치 대비 비율**로 자동 계산합니다.

- 국문(식약처): 나트륨 2,000mg · 탄수화물 324g · 당류 100g · 지방 54g · 포화지방 15g · 콜레스테롤 300mg · 단백질 55g · 식이섬유 25g · 칼슘 700mg · 철 12mg · 칼륨 3,500mg
- 영문(FDA): 나트륨 2,300mg · 탄수화물 275g · 식이섬유 28g · 지방 78g · 포화지방 20g · 콜레스테롤 300mg · 단백질 50g · 첨가당 50g · 칼슘 1,300mg · 철 18mg · 칼륨 4,700mg

## 라벨 3가지 모양

| 모양 | 크기 | 쓰임 |
|---|---|---|
| 세로 표준형 | 60 × 90 mm | 봉투·박스 뒷면 |
| 가로형 | 92 × 56 mm | 납작한 파우치·라벨 (국문은 왼쪽 안내 + 오른쪽 표) |
| 콤팩트형 | 64 × 46 mm | 소형 스티커 (영문은 두 칸 배치, 이름을 줄여 씀) |

- 글자 크기(작게/보통/크게), 배경(흰색/투명), 테두리(없음~굵게), 제품명 표시 여부를 제품마다 저장합니다.
- 병기 모드는 두 라벨을 나란히 붙여 한 장으로 만듭니다(예: 세로형 124 mm 폭).
- 라벨은 모두 **SVG 로 그립니다** — 미리보기·PNG·SVG·인쇄가 같은 그림이고, 벡터라 확대해도 깨지지 않습니다.

## 내려받기 · 인쇄

### 내려받기

| 형식 | 내용 |
|---|---|
| **PNG** | 2배(약 192dpi) · 3배(288dpi) · 4배(384dpi), 배경 흰색 또는 투명 — BarTender·포토샵에 그대로 얹기 |
| **SVG** | mm 단위(width="60mm") 벡터 — 확대해도 깨지지 않음 |
| **📊 엑셀(.xlsx)** | 제품 목록을 표로 — 현재 제품 또는 전체 제품, 기준(1회 제공량/총 내용량/100 g) 선택 |
| **📝 텍스트(.txt)** | 국문/영문/병기 그대로 — 쇼핑몰 상세페이지·라벨에 붙여넣기 좋은 영양성분표 |
| **JSON** | 전체 제품 백업/복원 (다른 기기에서 불러오면 합쳐지고, 불러온 제품은 지운 기록보다 우선) |

엑셀 열: 제품명(국·영문)·분류·총 내용량·단위·1회 제공량·총 제공 횟수·기준·열량·9대 영양소 값과 %기준치·
첨가당·선택 영양소 10종(값·%)·직접 입력 영양소·원재료(국·영문)·알레르기·보관방법·제조원·최종 수정.
BarTender 데이터 원본이나 재고표로 바로 쓸 수 있게 한 행에 한 제품으로 넣습니다.

### 인쇄 (용지 3가지)

| 용지 | 쓰임 |
|---|---|
| **📄 A4 시트** | A4 한 장에 여러 개(2×4·3×6·2×5·3×7·A4 맞춤), 간격·재단선 조절. A4(194×281mm)에 들어가는 최대 개수를 자동 계산 |
| **🏷 라벨 73×90mm** | TSC TTP-244 Pro 같은 감열 라벨 프린터. 한 장에 하나 — **위 여백 15mm**(택배주소출력과 같은 값, 라벨지 상단에 미리 인쇄된 회사 로고 자리) · 아래 3mm · 좌우 3.5mm 안쪽(66×72mm)에 세로형 라벨을 **꽉 차게 다시 그립니다**(글자도 그만큼 커짐). 위·아래·좌우 여백은 **−/+ 버튼**(위·아래 1mm, 좌우 0.5mm)이나 숫자로 직접 0~35mm 조절하고 브라우저(localStorage)에 저장합니다. 미리보기의 빨간 점선은 위·아래 여백 경계 안내선이라 인쇄되지 않습니다. **외곽선 기본 꺼짐**(라벨지의 빨간 테두리와 겹치지 않게, 원하면 켬). 가로형·병기형은 비율 그대로 가운데 |
| **🏷 100×150mm** | 배송 라벨 크기. 같은 방식으로 한 장에 하나(위·아래 3mm · 좌우 3.5mm 기본) |

### 여백 조절 (−/+) · 상하 균등 자동 정렬 · 글꼴 · 글자 크기

- **위·아래·좌우 여백 −/+ 스텝퍼** — 누르는 즉시 미리보기(`#printPreview`)가 다시 그려지고 `localStorage`(`nl.ui.v1.print.lp`)에 저장됩니다. 숫자칸 직접 입력도 입력하는 즉시 반영. 좌우는 0.5mm, 위·아래는 1mm씩, 0~35mm 범위.
- **상하 균등 자동 정렬** (기본 켜짐, `상하 균등 자동 정렬` 스위치) — 세로형(국문·영문·병기) 라벨을 위·아래 여백 안쪽 높이에 맞춰 다시 그릴 때
  - 맨 위 `제품명 / 영양정보`(영문 `Nutrition Facts`)를 **위 여백 선**에, 맨 아래 각주 끝을 **아래 여백 선**에 맞춥니다.
  - 그 사이 표의 행 높이와 섹션 간격을 **상하 균등하게** 배분합니다(영문 FDA 양식은 본문·굵은 선 자리·비타민 행이 모두 같은 행 간격).
  - 여백을 키워 높이가 줄어도 글자가 겹치거나 잘리지 않게 행 높이에 맞춰 자동으로 줄입니다.
- **미리보기 안내선** — 위 여백(73×90: 회사 로고 자리)과 **아래 여백 경계**를 빨간 점선으로 보여 줍니다(화면 전용, 인쇄물에는 안 나감).
- **글꼴 5종** — 고딕(기본, Arial/Helvetica/맑은 고딕) · 나눔고딕 · 노토산스 · 바탕·명조(Nanum Myeongjo/Georgia) · 굵은 고딕(Black Han Sans/Impact/Arial Black). 웹폰트는 Google Fonts 에서 받고 없으면 기기 글꼴로 폴백, 글자색은 늘 순검정 `#000000`.
- **글자 크기 70~140%** — `−`/`+` 버튼으로 5%씩 조절(기본 100%). 라벨에 들어가는 만큼만 키우고(예: 73×90 국문은 100%가 한계 → 안내 문구로 ‘최대 100%로 맞췄어요’), 100×150 처럼 자리가 있으면 140%까지 그대로 커집니다. 인쇄 미리보기·PDF·인쇄물 모두 같은 배율입니다.
- 글꼴·글자 크기·여백·균등 설정은 모두 `nl.ui.v1.print` 에 저장되어 새로고침해도 그대로 복원됩니다.

라벨 프린터 용지는 `@page { size: 73mm 90mm; margin: 0 }` 를 인쇄 시점에 넣어 **실제 PDF 크기가 73.0×90.0mm** 로 나옵니다
(검증: PDF MediaBox 206.93×255.12pt = 73×90mm). 인쇄 장수도 지정할 수 있습니다.

### 감열 프린터용 순검정 · 영문(FDA) 라벨 양식

- 라벨의 모든 글자·선·구분선은 **순수 검정 `#000000`** 만 씁니다(회색 `#444`·`#c9c9c9`, 준검정 `#111111` 금지 — TSC TTP-244 Pro(203dpi)는 검정이 아닌 색을 하프톤 도트로 찍어 글자가 깨집니다).
- 표 구분선은 `0.18mm` 실선 + `shape-rendering="crispEdges"`, 인쇄 CSS에 `print-color-adjust: exact`를 넣었습니다.
- 글꼴: 영문은 `Arial`·`Helvetica` 계열, 국문은 `Malgun Gothic`·`Noto Sans KR` 계열의 선명한 산세리프.
- 영문 세로형(FDA) 양식 — `Nutrition Facts` 가운데 → `1 Serving Per Container` / `Serving Size 1 serving 3.527oz (100g)`(g→oz ÷28.3495, 소수 3자리) → 굵은 선 → `Amount Per Serving` · `Calories` → 굵은 선 → `% Daily Value*` → 본문 `Sodium → Total Carbohydrate → Dietary Fiber → Total Sugars → Added Sugars → Total Fat → Trans Fat → Saturated Fat → Cholesterol → Protein` (`1,650mg / 72%` 꼴, 기준치 없으면 `-`, 입력값 없으면 `- / 0%`) → 굵은 선 → `Vitamin D · Calcium · Iron · Potassium` → 굵은 선 → 각주 `* The % Daily Value (DV) tells you how much a nutrient...` (순검정, 1.85mm 이상).

## 구글 시트 동기화 (무음 · 암호문만)

- 시트 `제품영양성분 동기화` — `동기화`(meta/chunk 암호문), `기록`(rev 로그), `사용안내` 탭
- 암호: PBKDF2-SHA256(`'nutrition-label|' + 주소`, 150,000회) → AES-256-GCM. 시트에는 `{iv, ct}`만 저장
- 자동 동기화: 값이 바뀌면 1.5초 뒤, 앱을 열 때, 60초마다 — **조용히**(토스트 없음, 상단 상태 점만)
- 합치기: 제품별 `updatedAt` 이 더 최근인 것, 지운 제품은 `tomb`(지운 시각)으로 남겨 다른 기기에서도 지워짐
- 처음 열면 기본 주소·기본 암호로 자동 연결됩니다. 설정에서 암호를 바꾸면 다른 기기도 같은 암호로 연결해야 합니다.
- 서버 코드: `apps-script/nutrition-label-sync.gs` (시트를 직접 만들고 ID 를 스크립트 속성에 저장)

## 파일 구조

```
nutrition-label/
├── index.html                 화면 뼈대(제품·편집·라벨·인쇄·설정)
├── app.css                    스타일(폰 세로 우선, PC 가운데, A4 인쇄 규칙)
├── js/core.js                 암호 저장소(AES-256-GCM)·도구
├── js/data.js                 영양소 정의·기준치·예시 제품·환산·병합
├── js/label.js                라벨 SVG 생성(국문/영문/병기, 3가지 모양)
├── js/sync.js                 구글 시트 동기화(암호문만), 조용한 자동 동기화
├── js/ui.js                   화면·입력·미리보기·내려받기·인쇄
├── js/lookup.js               🔍 인터넷 조회(제품명 → 영양성분 자동 채움)
├── js/app.js                  시작
├── apps-script/nutrition-label-sync.gs   구글 시트 동기화 서버
├── tools/make_icons.py        웹/안드로이드 아이콘 생성
└── icons/, manifest.webmanifest, sw.js
```

## 배포

```bash
# GitHub Pages
cd work/repos/hanseong1007.github.io
git add nutrition-label && git commit -m "제품영양성분 수정" && git pull --rebase origin main && git push origin HEAD:main

# Cloudflare Pages (Functions 유지 — 반드시 배포 폴더 안에서 실행)
D=/workspace/tmp/cf-nutrition; rm -rf $D; mkdir -p $D
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
cd $D && CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_TOKEN" \
  /workspace/tmp/cf/node_modules/.bin/wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
# 로그에 "Compiled Worker successfully" · "Uploading Functions bundle" 가 보여야 Functions 가 살아 있습니다
```

## 확인

```bash
# 동기화 서버
curl -s -L 'https://script.google.com/macros/s/AKfycbyBB_4aKBC2Hhb1Wip0K8_13hQBZOm95J9vqUUe-I6ZGjXl9dg4z8PnDmvHRbK4PT0G/exec'

# 인터넷 조회 API
curl -s 'https://kdw-portal.pages.dev/api/nutrition-search?q=%EC%9E%AC%EB%9E%98%EA%B9%80' | head -c 400
curl -s 'https://kdw-portal.pages.dev/api/nutrition-search?q=%EB%B3%B6%EC%9D%8C%EB%A9%B8%EC%B9%98' | head -c 400

# 검증 스크립트(핸드오프 폴더: work/nutrition-test/)
#   test_local.py    로컬 60항목(제품 CRUD·환산·라벨·겹침 검사·PNG/SVG·인쇄·JSON·암호 저장)
#   test_lookup.py   🔍 인터넷 조회 38항목(조회·결과 목록·자동 채움·단위·접기·오류 안내·저장 유지)
#   test_export_print.py  인쇄·내보내기 85항목(위 여백 15mm·안내선·순검정·FDA 양식·PDF 크기·외곽선·엑셀·텍스트·여백 저장)
#   test_margin_font.py   여백·정렬·글꼴·글자 크기 94항목(−/+ 스텝퍼·위15/아래3·위20/아래10 균등 정렬·행 간격 균등·안내선·글꼴 5종·70~140%·PDF 반영·저장 복원)
#   test_sync.py     실제 시트 왕복 13항목(자동 연결·두 기기 병합·삭제 전파·다른 암호 차단)
#   test_live_label.py  CF·GH 라이브(HTTP 200·MD5 일치·순검정·FDA 양식·인쇄 미리보기·새 여백/글꼴/글자 크기)
#   report/          보고용 스크린샷(50~56: 73×90mm 인쇄 미리보기·PDF 렌더링, 70~79: 여백·균등 정렬·글꼴·글자 크기 PDF 렌더링)
```

2026-12-18 확인: 로컬 60/60 · **인터넷 조회 38/38** · 인쇄·내보내기 **85/85** · 여백·균등 정렬·글꼴·글자 크기 **94/94** · 단위 테스트 전항목 통과 · 라이브(CF·GH) 통과, 콘솔 오류 0건.

인터넷 조회 실제 값(2026-12-18, `/api/nutrition-search`): 재래김 → 사조씨푸드金 600 kcal·나트륨 1,367 mg·탄 25 g·단 25 g·지 50 g(100 g당) ·
볶음멸치 → 194 kcal·나트륨 813 mg·단백질 37.5 g·칼슘 1,069 mg · 신라면 → 417 kcal·나트륨 1,492 mg · 아몬드 6종 · 우유 6종.
미국 USDA 폴백은 영문 검색어일 때만 시도합니다(`DEMO_KEY` 는 시간당 호출 제한이 있어 안 되면 식약처 결과만 돌려줍니다).
PDF 실제 크기 — 라벨 73×90mm: 206.93×255.12pt(73.0×90.0mm, 종전 표기 206.88) · 100×150mm · A4 210×297mm 확인.
엑셀 파일은 openpyxl 로 열어 헤더·행·열 수를 확인했습니다.

## 참고

- 표시 형식은 실무 참고용입니다. 실제 표시·광고 기준은 「식품등의 표시기준」과 수입국 규정을 확인해 주세요.
- 영문 콤팩트형은 좁아서 일부 이름을 줄여 씁니다(Total Carb. · Added Sug. · Chol. 등).
