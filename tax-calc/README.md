# 🧮 사장님 세무·절세 계산기 — 12가지 무료 계산 웹앱

사장님이 자주 쓰는 세금·인건비 계산 12가지를 한 화면에 모은 웹앱입니다.
회원가입 없이 바로 계산되고, 계산 결과는 이름·메모와 함께 **보관함**에 저장해 비교·A4 인쇄할 수 있어요.
자료는 이 기기에 **암호(AES-256-GCM)로만** 저장되고, 구글 시트에는 **암호문만** 올라갑니다.

| 항목 | 값 |
|---|---|
| 주소(Cloudflare) | https://kdw-portal.pages.dev/tax-calc/ |
| 주소(GitHub Pages) | https://hanseong1007.github.io/tax-calc/ |
| 전용 앱(APK) | `downloads/사장님세무계산기.apk` (`com.suho.taxcalc`, 시작 주소는 Cloudflare) |
| 동기화 시트 | 구글 시트 `사장님 세무계산기 동기화` (`1JHdZBrHAD17Kj52RcHzWWfRWIMFBItNTZ4md50UsE94`) |
| 동기화 서버 | Apps Script 웹앱 `/exec` — `js/sync.js` 의 `DEFAULT_URL` |
| 동기화 암호 | 사용자가 정한 6자 이상 값 (시트에는 암호문만 저장, 저장소에 암호를 적지 않음) |

## 12가지 계산기

| # | 분류 | 계산기 | 핵심 내용 |
|---|---|---|---|
| 1 | 대표·절세 | 👔 법인 대표 실수령 계산기 | 법인 이익 → 법인세·대표 소득세·4대보험·배당세 후 연/월 실수령 + **최적 급여·배당 구간** 스캔 |
| 2 | 대표·절세 | 🟡 사장님 노란우산 공제 계산기 | 개인사업자/법인 대표, 2025년 납입분부터 한도 600/500/400/200만, 예상 절세액, 추가 납입 가능액 |
| 3 | 인건비 | 👥 직원 인건비·4대보험 계산기 | 세전 월급/연봉 → 직원 실수령 vs 회사 부담 4대보험·퇴직금 충당 포함 총 인건비 |
| 4 | 인건비 | 🧾 프리랜서 3.3% 계산기 | 계약금액 ↔ 실지급액 양방향 역산 |
| 5 | 세금신고 | 🧮 부가가치세(VAT) 예상 계산기 | 일반과세자(10/110·카드 1.3% 공제) / 간이과세자(업종별 부가가치율·매입 0.5%·납부면제) |
| 6 | 세금신고 | 📄 종합소득세 예상 계산기 | 소득금액·기본공제·기납부세액 또는 과세표준 → 예상 납부/환급액 |
| 7 | 세금신고 | 🏢 법인세 예상 계산기 | 2026년 10/20/22/25% (2025년 9/19/21/24%) + 지방소득세 10%, 구간별 세액 |
| 8 | 대표·절세 | ⚖️ 급여 vs 배당 비교 계산기 | 같은 금액 인출 시 급여(소득세+4대보험) vs 배당(법인세+배당세+건보료) 실부담 비교 |
| 9 | 인건비 | 💼 퇴직금·퇴직소득세 계산기 | 입사일·퇴사일·최근 3개월 평균임금 → 퇴직금, 근속연수공제·환산급여공제·연분연승 퇴직소득세 |
| 10 | 인건비 | 🔨 일용직·알바 세금 계산기 | 일당 15만원 비과세, 실효 2.7%, 소액부징수(1,000원 미만), 고용보험 0.9% |
| 11 | 인건비 | 📅 주휴수당·연차수당 계산기 | 주휴시간·주휴수당·월 환산 급여·연차수당, 2026 최저임금 10,320원 경고 |
| 12 | 대표·절세 | 📊 손익분기점(BEP) & 절세 점검표 | 고정비·변동비율 → BEP·목표이익 달성 매출 + 저장·동기화되는 10개 점검표 |

- 상단 분류 탭: **전체 · 대표·절세 · 인건비 · 세금신고 · 보관함**
- 하단 탭: **홈 · 보관함 · 설정**
- 모든 결과에 **참고용 예상 금액(2025·2026 세법·4대보험 요율 기준)** 안내가 붙습니다. 실제 신고는 세무사·국세청 확인이 필요합니다.

## 보관함 · 비교 · A4 인쇄

- 계산기 화면의 **💾 보관함에 저장** → 이름(라벨)·메모를 붙여 저장
- 보관함에서 2~4개를 골라 **📊 비교하기**: 같은 계산기는 항목별 표로, 다른 계산기는 카드로 나란히 비교
- **🖨 A4 인쇄**: 현재 계산 결과 / 보관함 목록 / 비교표 (브라우저 인쇄 → PDF 저장, APK에서는 안드로이드 인쇄)

## 구글 시트 동기화 (무음 · 암호문만)

- 시트: `사장님 세무계산기 동기화` — `동기화`(meta/chunk 암호문), `기록`(rev 로그), `사용안내`
- Apps Script 프로젝트: `사장님 세무계산기 동기화` (시트에 붙은 스크립트, 웹앱 `/exec`, 액세스: 모든 사용자)
- 암호: PBKDF2-SHA256(`'tax-calc|' + 주소`, 150,000회) → AES-256-GCM. 시트에는 `{iv, ct}`만 저장
- 자동 동기화: 변경 후 20초 뒤, 앱을 열 때, 5분마다 — **조용히**(토스트 없음, 상단 상태 점만)
- 코드: `apps-script/tax-calc-sync.gs`, 앱 안 `설정 → 시트·코드 준비 방법` 에서 복사 가능

## 파일 구조

```
tax-calc/
├── index.html                  화면 뼈대 (홈·계산기·보관함·설정)
├── app.css                     스타일(폰 세로 우선, PC 2단, A4 인쇄 규칙)
├── js/core.js                  암호 저장소(AES-256-GCM)·도구
├── js/tax.js                   12가지 계산 엔진(순수 함수, node 테스트 가능)
├── js/data.js                  보관함·점검표·기기 간 합치기(mergeStates)
├── js/sync.js                  구글 시트 동기화(암호문만), 자동 동기화(무음)
├── js/ui.js                    화면 그리기·입력·비교·A4 인쇄
├── js/app.js                   시작·탭·버튼 연결
├── apps-script/tax-calc-sync.gs   구글 시트 동기화 서버 코드
├── tools/make_icons.py         웹/안드로이드 아이콘 생성
└── icons/, manifest.webmanifest, sw.js
```

## 배포

```bash
# GitHub Pages
cd work/repos/hanseong1007.github.io
git add tax-calc cf/functions && git commit -m "사장님 세무·절세 계산기 웹앱 추가"
git pull --rebase origin main && git push origin HEAD:main

# Cloudflare Pages (Functions 유지 — 반드시 배포 폴더 안에서 실행)
D=/workspace/tmp/cf-tax-calc; rm -rf $D; mkdir -p $D
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
cd $D && wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
# 로그에 "Compiled Worker successfully" · "Uploading Functions bundle" 가 보여야 Functions 가 살아 있습니다
```

## 확인 명령

```bash
# 동기화 서버 ping
curl -sL 'https://script.google.com/macros/s/AKfycbzsfyIJmUuVBlOXqvsST1kBRdt9o_ut0B26k-goSQJMUvuyCOWG3tlH1uufkpGofot8/exec' \
  -H 'Content-Type: text/plain;charset=utf-8' --data-raw '{"action":"ping"}'
```

검증 스크립트(핸드오프 폴더): `test_tax_engine.js`(계산 엔진 65항목), `verify_local.py`(로컬 Playwright 95항목),
`verify_live.py`(두 주소 라이브), `verify_sync.py`(실제 시트 왕복 동기화) — 스크린샷은 `downloads/tax-calc-shots/`.
