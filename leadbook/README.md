# 🎼 리드북(LeadBook) — 사보·리드시트 웹앱

리드북 2.0 스타일의 **사보·리드시트 편집기**입니다. 음표·코드 키패드로 입력하고, 손글씨(펜슬)로 그리면 인식해 악보에 바로 반영하며, 한 번에 조옮김하고 가이드 오디오로 재생합니다. PDF 악보는 디지털이면 코드를 읽어 리드시트로, 스캔·사진이면 배경 악보로 열어 코드·메모를 얹습니다.
악보는 이 기기에 **암호(AES-256-GCM)** 로만 저장되고, 구글 시트에는 **암호문만** 올라갑니다.

| 항목 | 값 |
|---|---|
| 주소(Cloudflare) | https://kdw-portal.pages.dev/leadbook/ |
| 주소(GitHub Pages) | https://hanseong1007.github.io/leadbook/ |
| 전용 앱(APK) | `downloads/리드북악보.apk` (`com.suho.leadbook`, 시작 주소는 Cloudflare) |
| 동기화 | 구글 시트 `리드북 악보 동기화` (`1PMA-Xwg2udpXPRWHq49txVKcFtPgfWdf_hfgedI_RIk`) + Apps Script 웹앱(`/exec`) — 앱에 기본 주소 내장 |
| 동기화 암호(안내용) | `리드북2026` — 설정 → 구글 시트 동기화에 입력 → 연결하기 (기기마다 한 번) |

## 화면

- **편집** — SVG 오선보(전용 글꼴 Bravura), 곡 제목, 조·박자·음자리표·마디 맞추기·마디 간격 칩, 도구줄(마디 이동·＋마디·되돌리기·A4 인쇄·내보내기)
- **♪ 음표 패드** — 온/2분/4분/8분/16분·점음표·쉼표, ♯♭♮, ▲▼ 음높이, C4~C6 피치 키 15개(1탭 입력)
- **C 코드 패드** — 현재 조 다이어토닉 빠른 코드 1탭, 루트 12키 × 품질 12종(메이저·m·7·m7·maj7·sus4·add9·6·dim·aug·m7b5·sus2), 직접 입력(F/A 등)
- **✏️ 펜(손글씨 스케치)** — 악보 위 캔버스에 그리면 인식: 동그라미=4분음표, 동그라미+기둥=2분음표, 기둥+깃발=8분음표, 지그재그=쉼표, 오선 위 A~G 글씨=코드(모양 판별 + 후보 칩으로 교정). 지우개·획 되돌리기·전체 지우기.
- **▶ 재생** — Web Audio API 가이드 오디오(멜로디 + 코드 반주 + 메트로놈), 템포 40~200 BPM, 음량, 재생 중인 마디 하이라이트
- **🎹 조옮김** — 12키 그리드 또는 ±1·±12반음 → 모든 음표와 코드 기호를 동시에 이동(원곡 키 메모 유지)
- **보관함** — 샘플 3곡(은혜 아니면 / 주만 바라볼찌라 / 나로부터 시작되리 — 스타일 샘플) 기본 탑재, 검색·복제·삭제
- **📄 PDF 가져오기** — PDF.js로 글자 층에서 코드 기호를 찾아 리드시트로 변환 / 글자가 없는 스캔·사진 PDF는 **배경 악보 모드**로 열어 페이지 위에 코드·메모·조옮김 메모를 얹음(음표 그림 자동 인식은 하지 않는다고 안내)
- **내보내기·인쇄** — A4 인쇄(쪽 나눔 SVG, `window.print()`), PNG 그림, JSON(곡/보관함 전체), MusicXML(멜로디·코드·템포), JSON 가져오기
- **설정** — 구글 시트 동기화(연결·지금 동기화·해제), 샘플 다시 넣기, 전체 지우기

## 파일 구조

```
leadbook/
├── index.html                     화면 뼈대
├── app.css                        스타일(폰 세로 우선, PC 2단, A4 인쇄 규칙)
├── js/core.js                     암호 저장소(AES-256-GCM)·도구
├── js/theory.js                   12키 조표·음이름 표기·코드 기호·반주 구성
├── js/model.js                    곡 자료 구조·편집 연산·조옮김·샘플 3곡·MusicXML
├── js/render.js                   SVG 오선보 레이아웃·그리기(마디 맞추기·마디 간격·인쇄 쪽 나눔)
├── js/audio.js                    가이드 오디오(멜로디·코드 반주·메트로놈·하이라이트)
├── js/sketch.js                   손글씨 스케치 인식(모양 판별 + 코드 글씨 템플릿 매칭)
├── js/pdfimport.js                PDF 가져오기(PDF.js 글자 추출·배경 악보)
├── js/sync.js                     구글 시트 동기화(암호문만, 무음 자동 동기화)
├── js/ui.js                       화면·입력 패드·모달·인쇄·내보내기·설정
├── js/app.js                      시작
├── assets/bravura.otf             음악 글꼴(SMuFL, SIL OFL)
├── vendor/pdf.min.js / pdf.worker.min.js   PDF.js (Apache-2.0)
├── apps-script/leadbook-sync.gs   Apps Script 서버 코드(전체 주석판)
├── apps-script/leadbook-sync-compact.gs    실제 배포한 축약판(1437자)
├── icons/, manifest.webmanifest, sw.js
└── tools/make_icons.py            앱 아이콘 생성
```

## 배포

```bash
# GitHub Pages
git add leadbook
git commit -m "..." && git pull --rebase origin main && git push origin HEAD:main

# Cloudflare Pages (Functions 유지 — 반드시 배포 폴더 안에서 실행)
D=/workspace/tmp/cf-leadbook; rm -rf $D; mkdir -p $D
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
cd $D && wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
# 로그에 "✨ Compiled Worker successfully" · "✨ Uploading Functions bundle" 가 보여야 Functions 가 살아 있습니다
```

## 동기화 요청 형식 (Apps Script)

`POST <exec 주소>` · `Content-Type: text/plain;charset=utf-8` · 본문 JSON

| action | 보내는 값 | 받는 값 |
|---|---|---|
| `ping` | `{doc}` | `{ok:1, rev}` |
| `get` | `{doc}` | `{ok:1, rev, iv, ct}` (암호문) |
| `put` | `{doc, baseRev, iv, ct, n}` | `{ok:1, rev}` / `{ok:0, error:'conflict', rev}` |

키 유도: `PBKDF2-SHA256(암호, salt = SHA-256('leadbook|' + 주소), 150000회, 32바이트)` → `AES-256-GCM`.
시트 `s` 탭 A1 에 meta JSON(`rev·iv·chunks`), A2..An 에 base64 암호문 조각(45,000자 단위)이 저장됩니다.

## 확인 명령

```bash
U="https://script.google.com/macros/s/AKfycbx4yRr5ruZ4rRhGhG57VB6o6_FYm60H9Ovvts7PLh6-8NB_k9dBeWHBSUUDx1Zi58kf6w/exec"
curl -sL -m 40 -H "Content-Type: text/plain;charset=utf-8" -d '{"action":"ping","doc":"leadbook"}' "$U"
```

검증 스크립트(핸드오프 폴더): `verify_local.py`(모의 서버 124항목), `verify_live.py`(두 주소 라이브), `verify_sync.py`(실제 시트 동기화).
스크린샷: `downloads/leadbook-shots/`.
