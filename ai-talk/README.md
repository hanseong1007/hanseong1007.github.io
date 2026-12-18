# 💬 AI 단톡방 (`ai-talk/`)

여러 AI를 한 단톡방에 초대해 **`@all`로 한 번에 묻고, 팀장 AI가 마지막에 정리**해 주는
카카오톡 단톡방 스타일 웹앱(+전용 APK `AI단톡방.apk`).

| 항목 | 값 |
|---|---|
| Cloudflare Pages | https://kdw-portal.pages.dev/ai-talk/ |
| GitHub Pages | https://hanseong1007.github.io/ai-talk/ |
| 전용 APK | `downloads/AI단톡방.apk` (패키지 `com.suho.aitalk`, 세로 고정) |
| 구글 시트 | `AI단톡방 동기화` (시트 ID `18u9S1-3ecgQMekGLsvTcTxlmrv5jg9iVKZOLo1jdT6A`) |
| Apps Script | 프로젝트 `AI단톡방 동기화` (phs76041@gmail.com) · 웹앱 `/exec` 주소는 `js/sync.js` 에 내장 |

## 쓰는 법 (3줄)

1. 첫 화면의 **＋ 새 단톡방 만들기**(또는 역할 프리셋 카드 1탭)로 방을 만들어요.
2. 입력창에 질문을 적고 **`@all`** 을 붙여 보내면 방의 AI들이 순서대로 답하고, **👑 팀장 AI**가 마지막에 결론·할 일을 정리해요.
3. **`@이름`**(예: `@제미나이`, `@챗GPT`, `@클로드`, `@피클`)으로 특정 AI만 불러요. 입력창에 `@`를 치면 방에 있는 AI 목록이 떠요.

### 🥒 피클 멤버 (내 피클 비서와 연결)

기본 참여 AI에 **피클**이 들어 있어요(첫 실행 예시 방 『우리끼리 단톡방』에도 포함, 기존 사용자도 새로고침하면 자동 병합).
피클은 외부 API 키가 없어서, `@피클` 또는 `@all`로 부르면 오류 대신 **「🥒 피클을 불렀어요」 전용 말풍선**이 뜨고 흐름이 끊기지 않아요.

- **[📋 피클에게 질문 복사]** → 피클 앱에 붙여넣고, 받은 답을 **[📥 피클 답 붙여넣기]**로 올리면 이 방에 피클 답으로 남아요.
- 또는 구글 시트 **동기화 암호**를 피클에게 알려주면 피클이 시트를 읽고 답장을 직접 등록할 수 있어요.
- ⚙️ 설정의 피클 카드에서는 API 키 입력칸 대신 이 연결 안내가 나와요.

### AI 키는 무료부터

⚙️ **AI 연결·설정**에서 키를 넣으면 그 AI가 방에서 바로 답해요. 키는 이 기기와 구글 시트에 **AES-256-GCM 암호문으로만** 저장돼요.

| AI | 제공사 | 무료 티어 | 대표 모델 | 키 발급 |
|---|---|---|---|---|
| 제미나이 | Google Gemini | ✅ 무료 | `gemini-2.5-flash` · `gemini-2.0-flash` | https://aistudio.google.com/apikey |
| 그록 | Groq | ✅ 무료 | `llama-3.3-70b-versatile` | https://console.groq.com/keys |
| 오픈라우터 | OpenRouter | ✅ 무료 모델 | `meta-llama/llama-3.3-70b-instruct:free` 등 | https://openrouter.ai/keys |
| 챗GPT | OpenAI | 유료 | `gpt-4o-mini` 등 | https://platform.openai.com/api-keys |
| 클로드 | Anthropic | 유료 | `claude-sonnet-4-5` · `claude-haiku-4-5` 등 | https://console.anthropic.com/settings/keys |

각 AI 카드에서 **이름(부르는 말)·모델·역할 프롬프트·사용량**을 바꾸고 **[🔌 연결 시험]**으로 연결을 확인할 수 있어요.
브라우저에서 바로 호출하므로(CORS) Anthropic은 `anthropic-dangerous-direct-browser-access` 헤더를 함께 보냅니다.
**Gemini 모델 자동 폴백**: 설정한 모델이 404(`NOT_FOUND`, 모델 이름을 찾지 못함)이면 `gemini-2.0-flash` → `gemini-1.5-flash` → `gemini-2.5-flash-lite` 순서로, 그래도 안 되면 모델 목록(`GET /v1beta/models`)에서 `generateContent`를 지원하는 flash 모델을 찾아 자동 재시도하고, 동작한 모델을 `model`에 저장해 다음 호출부터 바로 그 모델로 답해요.

### 키가 하나도 없어도 OK — 복붙 브리지

방 아래 **[📋 질문 복사]** → 방 주제·역할·대화·질문이 한 덩어리 글로 복사돼요.
챗GPT·클로드 무료 웹, 피클 등에 붙여넣어 답을 받은 뒤 **[📥 답 붙여넣기]**로 그 AI(또는 외부 AI 이름) 말풍선으로 방에 올리면 끝이에요.
키 없는 AI를 `@all`로 부르면 이 방법을 안내하는 말풍선이 떠요.

## 기능

- **채팅방 목록**: 새 방, 방별 주제·참여 AI·팀장 AI·역할 배지·역할 프롬프트, 보관함(📦), 방 삭제
- **역할 프리셋 4종(1탭 생성)**: 💡 아이디어 회의팀 · ✍️ 글쓰기·기획팀 · ⚖️ 찬반 토론방 · 💬 자유 질문방
- **말풍선**: 사람은 오른쪽 노란 말풍선, AI는 고유 아바타·색·역할 배지·👑 팀장 배지가 달린 왼쪽 말풍선
- **`@all` 순차 응답 + 팀장 요약 카드**(👑 팀장 정리, 복사 버튼), **`@이름` 지목 호출**, `@` 자동완성(키보드 ↑↓·Enter 선택), 답변 중 ■ 멈추기
- **내보내기**: 대화 전체 / 팀장 요약만 → 텍스트 복사 · 마크다운(`.md`) 파일 저장
- **설정**: AI 6종(API 5종 + 🥒 피클) 키·모델·역할·이름, 연결 시험(성공/오류), 오늘·누적 사용량, 구글 시트 동기화(주소·암호·자동 동기화)
- **보안**: 앱에 비밀번호·힌트 화면이 없음. localStorage 에는 `{iv, ct}` 암호문만. 구글 시트에도 암호문 청크만 올라감
- **오프라인/설치**: PWA(manifest·service worker), APK 는 세로 고정·파일/이미지 선택·내보내기(`Downloads/AI단톡방/`) 지원

## 구글 시트 암호화 동기화

1. ⚙️ 설정 → **☁️ 구글 시트 동기화**. 주소(`…/exec`)는 이미 들어 있어요.
2. **동기화 암호(6자 이상)** 를 정해 **[연결하기]** → 첫 연결 뒤에는 바뀐 내용이 있을 때 15초 뒤 조용히 한 번씩 동기화돼요(상단 상태 점만 표시).
3. 폰과 PC 에서 같은 주소·암호로 연결하면 방·대화·AI 키가 그대로 이어져요. 서로 다른 기기에서 바꾼 내용은 합쳐지고, 지운 방은 삭제 표시(`tomb`)로 되살아나지 않아요.
4. 서버 규약(`apps-script/ai-talk-sync.gs`): `ping` / `get` / `put`, `put` 은 `baseRev` 가 다르면 `conflict` 를 돌려주고 앱은 다시 받아 합친 뒤 재시도해요.

**내 시트로 직접 쓰려면**: 설정 → [코드·설치 방법]에서 `Code.gs` 를 복사해 새 Apps Script 에 붙여넣고(스프레드시트 ID 확인), 웹앱(실행: 나 · 액세스: 모든 사용자)으로 배포한 `/exec` 주소를 넣으면 돼요.

## 파일 구조

```
ai-talk/
  index.html · app.css · manifest.webmanifest · sw.js
  js/core.js    AES-256-GCM 저장소 · 상태 정규화(피클 멤버 마이그레이션) · 두 기기 상태 합치기(mergeStates)
  js/ai.js      AI 제공자(API 5종 + 피클) · Gemini 404 모델 폴백 · 프리셋 4종 · @멘션 · 프롬프트/요청/응답 · 내보내기 · 복붙 브리지 글
  js/sync.js    구글 시트 암호문 동기화 (DEFAULT_URL 내장, rev 충돌 보호, 조용한 자동 동기화)
  js/ui.js      방 목록·대화·모달(새 방/방 설정/AI 설정/붙여넣기)·이벤트
  js/app.js     시작
  apps-script/ai-talk-sync.gs   시트에 둘 Apps Script 코드
  tools/make_icons.py           웹/안드로이드 아이콘 생성
```

## 검증 (2026-12-18~19)

- 로컬 E2E `work/ai-talk-test/test_local.py`: **139/139 통과** — 390px 모바일 + 1280px 데스크톱, 콘솔 오류 0, 겹침 0, 가로 넘침 0,
  🥒 피클 멤버 표시·`@피클` 자동완성·전용 말풍선·질문 복사·답 붙여넣기·기존 데이터 마이그레이션과 예시 방 피클 병합,
  Gemini 404 모델 자동 폴백(다음 모델 재시도 + 모델 목록 조회 + `ai.model` 자동 저장),
  `@all` 순차 응답(제미나이→챗GPT→클로드→피클 말풍선→팀장 요약), `@이름`, 자동완성, 복붙 브리지, 프리셋/방 설정/보관/삭제,
  내보내기, AES 로컬 저장(평문 없음), 모의 Apps Script 왕복(기기 A→B, rev 충돌 재시도)
- 라이브 동기화 `work/ai-talk-test/test_sync_live.py`: Cloudflare Pages + 실제 `/exec` 왕복(기기 A→시트→기기 B) 확인 후 시트는 빈 상태로 정리
- APK: `documents/ai-talk-apk` (`tools/verify_apk.py` 로 서명·권한·시작 주소 확인)
