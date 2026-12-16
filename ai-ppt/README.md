# 📊 AI PPT 스튜디오 — 주제·메모 → 개요 → 슬라이드 → 실제 `.pptx`

스냅덱(Snapdeck)처럼 **주제나 자료를 넣으면 발표 개요(목차) → 슬라이드 디자인 → 실시간 편집 → 실제 `.pptx` 내보내기**까지 되는 AI PPT 웹앱입니다.
유료 API 없이 100% 동작하고, 원하면 Gemini·OpenAI 키를 넣어 문구를 더 다듬을 수 있습니다.
발표자료는 이 기기에 **AES-256-GCM 암호문**으로 저장되고, 구글 시트에는 **암호문만** 올라갑니다.

| 항목 | 값 |
|---|---|
| 주소(Cloudflare) | https://kdw-portal.pages.dev/ai-ppt/ |
| 주소(GitHub Pages) | https://hanseong1007.github.io/ai-ppt/ |
| 전용 앱(APK) | `downloads/AI피피티.apk` (`com.suho.aippt` · 118,821 B · sha256 `b2ef9ed1…bef899`, 시작 주소는 Cloudflare) |
| 동기화 | 구글 시트 `AI PPT 동기화` + Apps Script 웹앱(`/exec`, 기본 주소 내장) |
| 외부 라이브러리 | PptxGenJS 3.12 (`.pptx` 생성) · JSZip 3.10 (`.pptx` 읽기) — `vendor/`에 번들 |

## 3단계 흐름

1. **주제·자료 입력** — 발표 주제, 대상/목적, 슬라이드 수(5~15장), 비율(16:9·4:3), 용도(제안서·보고서·키노트·교회·교육·SNS 카드뉴스), 원문 메모.
   빠른 체험 예시 3개(경덕농수산 신규 거래처 제안서 · 덕신교회 성탄절·연말 감사 보고 · AI 업무 자동화 소개), 기존 `.pptx` 불러오기.
2. **개요 확인·수정** — 장별 제목·핵심 포인트·레이아웃(표지/목차/핵심요약/2단 비교/3열 카드/표/타임라인/핵심 포인트/마무리)을 바로 고치고, ↑↓ 순서·추가·삭제.
   메모를 넣으면 문장을 키워드로 장에 붙이고 남는 문장은 별도 장·요약 장에 살립니다. 7장 이상이면 목차를 자동 구성.
3. **디자인·편집기** — 왼쪽 썸네일, 가운데 슬라이드(**글자를 직접 눌러 수정**), 오른쪽 `이 장 편집`·`테마·컬러` 패널.
   - 🎨 **테마 7종**: 네이비 프로 · 모던 웜페이퍼 · 에메랄드 클린 · 딥 퍼플 키노트 · 교회 웜골드 · 미니멀 블랙 · 오션 블루 + 브랜드 컬러·배경 색·글꼴 커스텀
   - ✨ **Magic 스타일**: 기본 → 색 반전 → 컬러 밴드 → 미니멀 → 프레임 (한 장씩 변형)
   - 🔄 **이 장 다시**: 레이아웃 원클릭 전환, 같은 장 내용 새로 쓰기(메모가 있으면 다른 문장으로, 없으면 틀 변형)
   - 🖼 **PNG**(현재 장 2560×1440) · 🖨 **PDF·인쇄**(`window.print()`, 장마다 한 쪽) · ⬇️ **`.pptx`**(실제 파워포인트 파일, 발표자 메모 포함)

## 파일 구조

```
ai-ppt/
├── index.html                 3단계 화면 뼈대 + 모달(보관함·다시 만들기·설정)
├── app.css                    앱 스타일 + 슬라이드 렌더링(미리보기·썸네일·인쇄·PNG 공용)
├── js/core.js                 암호 저장소(AES-256-GCM)·보관함·상태 합치기
├── js/themes.js               테마 7종·폰트·브랜드 컬러 커스텀
├── js/engine.js               무료 스마트 개요 엔진·레이아웃 변환·다시 만들기·선택형 AI(Gemini/OpenAI)
├── js/render.js               슬라이드 HTML 렌더·contenteditable 경로·PNG·인쇄 영역
├── js/pptx-io.js              .pptx 내보내기(PptxGenJS)·불러오기(JSZip)
├── js/sync.js                 구글 시트 동기화(암호문만)·무음 자동 동기화
├── js/ui.js                   화면 그리기·입력·편집기·보관함·설정
├── js/app.js                  시작
├── apps-script/ai-ppt-sync.gs 구글 시트 동기화 서버 코드(붙여넣기용)
├── vendor/pptxgen.bundle.js   PptxGenJS 3.12.0
├── vendor/jszip.min.js        JSZip 3.10.1
└── icons/, manifest.webmanifest, sw.js
```

## 무료 스마트 엔진 vs 선택형 AI

- **내장 엔진(기본, 무료·오프라인)** — 원문 메모를 문장으로 나누고 키워드로 장르별 틀(제안서 6·보고서 5·키노트 4·교회 4·SNS 4 + 여분 틀)에 붙입니다.
  비교·카드·표·타임라인은 내용이 맞을 때만 메모 문장으로 바꾸고, 아니면 잘 다듬어진 기본 틀을 씁니다. 장 수(5~15)에 정확히 맞춥니다.
- **선택형 AI** — ⚙ 설정 → AI API 키(Gemini 기본 `gemini-2.5-flash` / OpenAI `gpt-4o-mini`)를 넣으면 `개요 만들기`와 `이 장 다시 → 내용 새로 쓰기`가 AI로 더 자연스러워집니다.
  키는 이 기기에만 저장되고 시트로 동기화되지 않습니다. AI 호출이 실패하면 내장 엔진으로 자동 대체합니다.

## 구글 시트 동기화

- 시트: **AI PPT 동기화** (phs76041@gmail.com) — https://docs.google.com/spreadsheets/d/18Nfs6Rv7Q4VaATz9yY6QlO4foGU3vqI9x6cHsddn8Zk/edit
  · 탭: `동기화`(meta/chunk 암호문), `기록`(저장 이력), `사용안내`
- Apps Script 웹앱 배포 완료(프로젝트 `AI PPT 동기화`, 실행=나, 액세스=모든 사용자):
  `https://script.google.com/macros/s/AKfycbxYGD4yCwDGosgtB81xMh1p-lFK-A7e-4R0JX7UGkoVkOhi1oF2RX78DM9RmbC_2pm5NQ/exec`
  → 앱 설정 칸에 **미리 채워져 있어** 사용자는 암호(6자 이상)만 정하면 됩니다.
- 암호문(AES-256-GCM, PBKDF2 150,000회)만 올라가고 시트에는 평문이 남지 않습니다. 보관함은 기기끼리 `updatedAt` 기준으로 합치고 삭제는 tomb으로 전파합니다.
- 자동 동기화는 **무음**(5초 뒤 조용히, 헤더의 작은 상태 점만).

## 배포

```bash
# GitHub Pages
cd work/repos/hanseong1007.github.io
git add ai-ppt && git commit -m "..." && git pull --rebase origin main && git push origin HEAD:main

# Cloudflare Pages (Functions 유지 — 반드시 배포 폴더 안에서)
export PATH=/workspace/work/node/node-v22.20.0-linux-x64/bin:$PATH
set -a && . work/.cloudflare.env && set +a && export CI=true WRANGLER_SEND_METRICS=false
D=/workspace/tmp/cf-aippt; rm -rf $D; mkdir -p $D
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
cd $D && wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
# 로그에 "Compiled Worker successfully" · "Uploading Functions bundle" 확인
```

## 검증

- `verify_local.py`(핸드오프 폴더): 모의 Gemini·모의 Apps Script로 **129항목** — 3단계 흐름, 개요 편집·순서·추가/삭제, 캔버스 직접 편집, 패널 편집, 레이아웃 전환, 다시 쓰기, Magic, 테마·컬러·글꼴,
  장 추가/복제/삭제, 새로고침 유지, PNG·PDF·PPTX(python-pptx 검증), PPTX 불러오기, AI 개요·다시 쓰기, JSON 백업/복원, 동기화 2기기·틀린 암호 거부, 4:3, 폰 390px — 콘솔 오류 0.
- `verify_live.py`: GitHub Pages·Cloudflare Pages 두 라이브 주소 **54항목** — 파일 해시 동일, 3단계 흐름, 편집·Magic·테마, PNG·PDF·PPTX(python-pptx), 새로고침 유지, 폰 390px, Functions 회귀 — 콘솔 오류 0.
- `verify_sync.py`: **실제 배포된 Apps Script**로 **19항목** — A기기 저장 → `/exec` 암호문 직접 복호화(같은 암호만 성공·평문 없음) → B기기(GitHub 주소) 복원(7장) → 틀린 암호 거부(암호문 유지) → 시트 비움(rev 0).
- 스크린샷: `downloads/ai-ppt-shots/`.
