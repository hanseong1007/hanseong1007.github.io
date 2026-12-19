# ✂️ AI 영상편집기 (`ai-video-cut/`)

폰과 PC 브라우저에서 **무료로 바로 쓰는 간편 영상 컷편집·한 줄 자막 앱**(+전용 APK `AI영상편집기.apk`).
영상 파일은 **서버에 올리지 않고** 브라우저(기기) 안에서만 처리합니다.

| 항목 | 값 |
|---|---|
| Cloudflare Pages | https://kdw-portal.pages.dev/ai-video-cut/ |
| GitHub Pages | https://hanseong1007.github.io/ai-video-cut/ |
| 전용 APK | `downloads/AI영상편집기.apk` (패키지 `com.suho.aivideocut`, 세로 고정) |
| 구글 시트 | `AI영상편집기 동기화` (시트 ID `1MfEQekyobC5dz8MFmjEyzVXC-RDqho9iv0EmFMyjMXQ`) |
| Apps Script | 프로젝트 `AI영상편집기 동기화` (phs76041@gmail.com) · 웹앱 `/exec` 주소는 `js/sync.js` 에 내장 |

## 쓰는 법 (4줄)

1. **📹 영상** 탭에서 [영상 선택] → 폰 갤러리·PC의 MP4·MOV·WebM 영상을 고릅니다(로컬 처리, 업로드 없음).
   고르자마자 Web Audio 로 음량을 재서 **무음 구간을 자동으로 찾아** 컷 탭에 보여 줘요.
2. **✂️ 컷** 탭에서 파형·구간 카드를 확인합니다. 카드를 누르면 **유지 ↔ 자르기** 원터치 토글,
   슬라이더(임계값·최소 무음 길이·남길 여백)를 움직이면 바로 다시 분석해요.
3. **📝 자막** 탭에서
   - **🎙️ Groq Whisper로 받아쓰기**(무료 Groq 키를 ⚙️ 설정에 넣으면 이 기기에 암호화 저장), 또는
   - **📋 대본·SRT 붙여넣기** → 넷플릭스처럼 **한 줄씩(기본 16자 이하)** 자막으로 자동 분할,
   - **🔁 반복 문장 정리**: 비슷한 문장이 이어지면 **앞의 말실수**를 체크해 잘라내고 **뒷부분만** 남김,
   - 자막 카드에서 오타·고유명사를 고치고, 글자 크기·배경 박스·위치·색·프리셋을 정합니다.
4. **▶️ 미리보기** 탭에서 컷을 건너뛰며 자막이 입혀진 모습을 보고,
   [🎬 영상 내보내기]로 **컷·자막이 반영된 MP4**(브라우저가 MP4 녹화를 지원하지 않으면 WebM)와
   [⬇️ .srt] 자막 파일을 내려받습니다.

## 기능

- **영상 불러오기**: MP4·MOV·M4V·WebM·MKV, 파일 선택만 하면 프로젝트 자동 생성(파일 이름으로).
  영상 파일 자체는 어디에도 업로드／저장되지 않습니다(새로 열면 다시 고르기).
- **무음 자동 분석 & 컷**: 20ms 마다 RMS(dB) → 임계값(기본 -38dB) 이하가 최소 길이(기본 0.45초) 이상 이어지면 무음,
  앞뒤 여백(기본 0.08초)을 남겨 자릅니다. 맨 앞·맨 뒤 무음도 잘라요. 파형 타임라인(붉은 구간=자르기),
  구간 카드(원터치 토글), [모두 유지]·[무음만 자르기]·[🔍 무음 다시 분석].
- **받아쓰기 (Groq Whisper, 무료)**: 브라우저에서 바로 호출(CORS). 16kHz 모노 WAV 로 풀어 5분씩 나눠 올리고
  `whisper-large-v3-turbo`(기본)·`whisper-large-v3` 중 선택, `verbose_json` 세그먼트 → 한 줄 자막으로 분할.
  키는 **AES-256-GCM 암호문으로만** 기기·시트에 저장. [🔌 키 확인] 으로 `/v1/models` 확인.
  키가 없으면 대본·SRT 붙여넣기로 그대로 사용.
- **대본·SRT 붙여넣기**: SRT(`00:00:01,200 --> …`) · `00:05 문장` · 그냥 줄글 대본(영상 길이에 글자 수 비례로 배치) 모두 지원.
- **한 줄 자막**: 문장부호 → 띄어쓰기 순으로 ≤ N자(기본 16자) 한 줄씩 자동 분할, 글자 수 비례로 시간 배분.
  카드에서 문장·시간 수정, 추가·삭제. 자막 시간은 **원본 영상 기준**이고, .srt 로 내보낼 때 컷을 뺀 **편집 후 시간**으로 바꿔 줍니다.
- **반복 문장 정리**: 이웃한 자막끼리 문자 bigram Dice 유사도 + 겹침(포함) + 앞말 재시작(공통 접두) 점수로
  "앞 말실수 → 뒤 정정" 쌍을 찾아 체크리스트로 보여 주고, 체크한 **앞부분을 잘라내기**(컷 구간 `repeat`)·**되돌리기**.
- **자막 스타일**: 프리셋 4종(넷플릭스 박스·유튜브 옐로우·심플 화이트·상단 안내) + 내 프리셋 저장,
  글자 크기(% of 영상 가로폭)·배경 박스 on/off·박스 진하기·위치(상단/가운데/하단)·글자색.
- **미리보기**: 한 줄 자막 오버레이(스타일 그대로) + rAF 로 잘라낸 구간을 16ms 단위로 건너뛰는 재생,
  파형 타임라인 눌러서 이동, 편집 후 길이 표시.
- **내보내기**: 전용 `<video>` + Canvas(프레임 + 자막 번인) + WebAudio(오디오) + `MediaRecorder`.
  - 형식 우선순위: `video/mp4;codecs=avc1,mp4a.40.2` → `avc1,opus` → `avc1` → `video/mp4` → `webm(vp9)` → `webm(vp8)`.
    (Android Chrome/WebView·Windows Chrome 은 H.264+AAC MP4, 오픈소스 Chromium 은 H.264+Opus MP4 로 저장)
  - 화질: 원본 / 1280(기본, 긴 변 기준) / 854. 편집 후 길이만큼 실시간(1배속)으로 녹화하며 진행률·남은 시간 표시·취소 지원.
  - `.srt` 도 같이 내려받기(다운로드 폴더, APK 에서는 `Downloads/AI영상편집기/`).
- **보안·저장**: 로그인·비밀번호 화면 없음. localStorage `avc.data.v1` 에는 `{iv, ct}` AES-256-GCM 암호문만
  (프로젝트·자막·컷·설정·Groq 키 평문 없음). 기기 열쇠는 `avc.dev.v1`.
- **구글 시트 암호화 동기화**: 설정에 `/exec` 주소가 미리 채워져 있고 **암호(6자 이상)만 정해 연결**하면 끝.
  바뀐 내용은 15초 뒤 조용히 자동 동기화(토스트 없음·상단 상태 점만). `ping/get/put` + `baseRev` 충돌 시 재내려받아 합친 뒤 재시도.
  프로젝트는 `updatedAt` 이 더 새로운 쪽(같으면 내용이 많은 쪽), 삭제는 `tomb` 으로 되살아나지 않음, 프리셋·설정도 합침.

## 파일 구조

```
ai-video-cut/
  index.html · app.css · manifest.webmanifest · sw.js
  js/core.js        AES-256-GCM 저장소 · 프로젝트/구간/자막 정규화 · 두 기기 상태 합치기(mergeStates) · 컷/유지 구간 도우미
  js/media.js       영상 읽기 · decodeAudioData · 20ms RMS · 무음 감지 · 파형 타임라인 캔버스 · WAV(16k) 만들기
  js/text.js        SRT·대본 파싱 · 한 줄 분할 · 유사도/반복 감지 · .srt 생성(컷 반영)
  js/transcribe.js  Groq Whisper 받아쓰기(5분 청크) · 키 확인
  js/export.js      자막 오버레이/캔버스 그리기 · MediaRecorder 내보내기(H.264 MP4 우선, WebM 폴백)
  js/sync.js        구글 시트 암호문 동기화 (DEFAULT_URL 내장, 조용한 자동 동기화)
  js/ui.js          탭·카드·모달·이벤트·미리보기(컷 건너뛰기)·받아쓰기/붙여넣기 흐름
  js/app.js         시작 · 서비스워커 등록
  apps-script/ai-video-cut-sync.gs   시트에 둘 Apps Script 코드
  tools/make_icons.py               웹/안드로이드 아이콘 생성
```

## 검증 (2026-12-19)

- **로컬 E2E** `work/ai-video-cut-test/test_local.py`: **104/104 통과** — 390px 모바일 + 1280px 데스크톱, 콘솔 오류 0,
  가로 넘침 0. 25.41초 세로 테스트 영상(실제 한국어 TTS 음성 4구간 + 무음)으로
  무음 6곳 자동 감지(→00:25→00:14)·카드 토글·슬라이더 재분석·받아쓰기(모의 Groq: multipart WAV 확인)→한 줄 8줄(≤16자)·
  반복 3곳 감지·앞부분 자르기·되돌리기·재적용(편집 후 11.3초)·자막 수정/추가/삭제·프리셋·사용자 프리셋·
  .srt 4블록(잘린 자막 제외)·미리보기 자막 오버레이 스타일·4.55초에서 10.5초 이후로 컷 건너뛰기·
  **내보내기 MP4(H.264 540×960 · 11.72초 · 2.9MB) + 자막 번인 픽셀 비교**·AES 저장 평문 없음·새로고침 복원·
  같은 영상 재연결·모의 시트 왕복(기기 A→B, B 수정→A 반영)·SRT/줄글 대본 파싱.
- **라이브 스모크** `work/ai-video-cut-test/live_smoke.py`: **36/36 통과** — Cloudflare Pages·GitHub Pages 두 주소 모두
  HTTP 200·제목·탭 5·스크립트 로드·가로 넘침 없음·영상 → 무음 6곳 자동 컷·MP4 우선순위·키 없음 안내·`/exec` 주소 기본 내장·
  Apps Script 코드 안내 로드·콘솔 오류 0 + 정적 파일 12개 MD5 로컬=라이브 일치.
- **라이브 동기화** `test_sync_live.py`: **13/13 통과** — Cloudflare Pages 라이브 + 실제 Apps Script `/exec` 로
  기기 A(SRT 자막·스타일·키 → rev 1, 시트에 암호문만·평문 없음 확인) → 기기 B(빈 저장소) 복원 → B 수정 → A 반영,
  검증 후 시트를 비우고 **rev 0** 확인(사용자는 깨끗한 시트에서 시작).
- **실제 Groq Whisper** `test_groq_live.py`: **10/10 통과** — 금고 `GROQ_API_KEY` 를 새 브라우저 저장소에만 입력해
  라이브 페이지에서 [키 확인] → [받아쓰기] → 25.41초 테스트 영상이 0.9초 만에 9줄 한 줄 자막(≤16자)으로: “안녕하세요. / 오늘은 영상 편집 앱을 / 테스트합니다. …”
- **APK**: `documents/ai-video-cut-apk/` — `downloads/AI영상편집기.apk` (176,401 B · sha256 `b80c9168…d2ba` · v2·v3 서명 · zipalign 통과 · lint 0 errors/2 warnings),
  `tools/verify_apk.py` 전 항목 통과, `test_apk_hooks.py` **12/12 통과**(라이브 페이지에 JS_HOOKS 주입 — `.srt` → `saveBase64`, 큰 blob 2.4MB → `beginSave/writeChunk`×5/`finishSave` 바이트 일치, 복사 → `copy`).
  실기기 설치·첫 실행은 확인하지 못했습니다.

## APK

`downloads/AI영상편집기.apk` — `https://kdw-portal.pages.dev/ai-video-cut/` 을 WebView 로 감싼 앱.
세로 고정, `<input type=file>` → 안드로이드 문서 선택기(`onShowFileChooser`, `video/*`), 내보내기 Blob →
`Downloads/AI영상편집기/` 저장(큰 영상은 청크로 나눠 `AIVIDEOApp.beginSave/writeChunk/finishSave`, 작은 파일은 `saveBase64`),
뒤로가기 두 번 종료, 오프라인 안내. 프로젝트: `documents/ai-video-cut-apk/README.md`.

## 새 버전을 올릴 때

- 웹앱만 고치면 APK 는 다시 만들 필요 없습니다(앱은 늘 최신 웹앱을 불러옵니다).
- `js/*.js` 를 고치면 `index.html` 의 `?v=` 와 `sw.js` 의 `CACHE` 를 올려 주세요.
- Apps Script 코드를 고치면: 편집기 저장 → 배포 → 배포 관리 → 편집 → 새 버전 → 배포(`/exec` 주소 유지).
