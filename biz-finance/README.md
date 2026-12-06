# 그랜터 비즈 — 사업자 AI 재무회계

개인용 가계부(`my-finance/`)와 별도로, **사업자·회사 재무회계**에 초점을 맞춘 독립 PWA 입니다.

- GitHub Pages: https://hanseong1007.github.io/biz-finance/
- Cloudflare Pages: https://kdw-portal.pages.dev/biz-finance/

## 기능

| 탭 | 내용 |
|---|---|
| 🏠 홈 | 이번 달 매출·비용·순이익, 순자산·미수금·미지급금·부가세 예상, 고정비/변동비 비율, 고정 지출 D-day, AI 분류 대기함 |
| 📒 거래·증빙 | 계좌·사업용 카드·세금계산서·현금영수증·매출·수기 통합장부, 엑셀/CSV 업로드, 텍스트 붙여넣기, 영수증 사진 첨부, 거래처·계정과목·태그 필터 |
| 🤖 AI 분류 | 내 규칙 + 과거 거래처 승인 패턴 + 내장 키워드로 계정과목 제안 → 승인/수정/반려, 세금계산서↔결제 자동 대사, 장부 자연어 질의 |
| 📈 손익·분석 | 월/분기/연 손익계산서(매출−매출원가=매출총이익−판관비=영업이익), 고정비·변동비 3개월 추이, 거래처 TOP, 지점·사업부별 손익 |
| 🧾 세무·설정 | 부가세 매출·매입세액과 납부 예상, 증빙 누락 점검표, 세무사 전달 CSV, A4 인쇄, PIN 잠금, JSON 백업/복원, 암호화 구글 시트 동기화 |

무료 API 만으로 100% 동작하며, 선택적으로 **무료 Gemini API 키**를 넣으면 미분류 일괄 추천과 자연어 심층 분석이 더해집니다.

## 보안

- 장부는 기기에서 **AES-256-GCM** 으로 잠가 `localStorage` 에 암호문만 저장합니다.
- PIN 은 SHA-256 해시로만 저장하고, PIN 으로 기기 열쇠를 감쌉니다.
- 구글 시트에는 `{iv, ct}` 암호문만 오르며 암호키는 기기 밖으로 나가지 않습니다.
- `noindex` — 검색엔진에 노출하지 않습니다.
- 기본 관리자 비밀번호 같은 계정을 만들지 않습니다.

## 구글 시트 동기화

1. 새 구글 시트 → 확장 프로그램 → Apps Script
2. `apps-script/biz-finance-sync.gs` 코드를 붙여 넣고 **배포 → 새 배포 → 웹앱**(실행: 나, 액세스: 모든 사용자)
3. 나온 `/exec` 주소를 앱 세무·설정 → 구글 시트 동기화에 붙여 넣고 암호키(6자 이상)를 정합니다.
4. GitHub·Cloudflare 두 사이트에 같은 주소·암호키를 넣으면 같은 시트로 이어집니다.

## 파일

```
index.html · app.css · sw.js · manifest.webmanifest
js/core.js     암호화 저장·PIN
js/data.js     계정과목·분류 엔진·손익·증빙 대사·샘플
js/import.js   엑셀/CSV/텍스트 읽기·내보내기
js/ai.js       내장 질의·Gemini(선택)
js/ui.js       화면
js/app.js      시작·잠금
apps-script/biz-finance-sync.gs
vendor/xlsx.full.min.js
```
