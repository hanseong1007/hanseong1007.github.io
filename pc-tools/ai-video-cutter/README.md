# 🎬 AI 영상 자동 편집기 (AI Video Cutter)

윈도우 PC에서 클로드(유료) 없이, **무료로** 바로 쓰는 영상 자동 컷편집·자막 프로그램입니다.
페이스북에서 화제가 된 "클로드 코드로 영상 편집 자동화" 워크플로를 그대로 옮겼습니다.

- 실행 파일: `AI영상자동편집기.exe` (설치 없이 실행 — 윈도우 10/11 64비트)
- 개발: Python + PySide6(Qt 6) + FFmpeg(`imageio-ffmpeg` 번들 — 별도 FFmpeg 설치 불필요)

## 하는 일 (워크플로)

1. **영상 불러오기** — MP4 · MOV · MKV · AVI · WEBM 등을 끌어다 놓거나 `📂 영상 열기`.
   해상도 · 길이 · fps · 오디오(코덱·채널·Hz) · 파일 크기를 위쪽에 보여 줍니다.
2. **무음(조용한) 구간 자동 컷** — FFmpeg `silencedetect` 로 말이 멈춘 곳을 찾아 잘라낼 구간으로 표시합니다.
   - `조용한 기준(dB)` · `최소 무음 길이` · `앞뒤 여유` 슬라이더로 민감하게 조절
   - 파형 타임라인과 `✂ 컷 구간` 표에서 **체크 = 자르기 / 체크 해제 = 유지**
   - 빨간 영역 = 무음 컷, 보라 영역 = 반복 문장 컷
3. **말소리 받아쓰기 & 반복 문장 자동 정리** — 무료 방법 세 가지를 모두 지원합니다.
   - ① **오프라인 로컬 Whisper** (`faster-whisper` 추천 / `openai-whisper` 선택, 모델 tiny~large-v3)
     → `⬇ 로컬 엔진 설치` 버튼으로 사용자 폴더(`%LOCALAPPDATA%\AIVideoCutter\pylibs`)에 한 번만 설치
   - ② **무료 Groq Whisper API** — [console.groq.com/keys](https://console.groq.com/keys) 에서 무료 키를 만들어 붙여넣으면
     설치 없이 초고속(모델 `whisper-large-v3-turbo` / `whisper-large-v3`, 긴 영상은 15분씩 나눠 전송)
   - ③ **대본 · SRT 붙여넣기** — 다른 AI/Whisper 로 뽑은 `.srt`(시간 유지) 또는 일반 대본(문장별 시간 추정)
   - 받아쓰기가 끝나면 **비슷한 문장이 두 번 나온 곳(말이 꼬여 다시 말한 앞부분)** 을 찾아
     앞부분을 삭제 추천 컷으로 넣습니다. `🔁 반복 문장 정리` 버튼과 유사도(%)로 다시 조정할 수 있습니다.
4. **넷플릭스 규칙 한 줄 자막 자동 생성**
   - 두 줄이 아니라 **한 줄씩** 끊어지는 자막(한 줄 최대 글자수 기본 16자, 조절 가능)
   - `💬 자막` 표에서 글자를 **두 번 눌러** 오타 · 고유명사를 바로 고치고, 체크로 넣고/빼기
   - 글꼴(맑은 고딕 · 나눔고딕 · 본고딕 등) · 크기 · 글자 색 · 외곽선 색/두께 · 아래 여백 · 굵게
5. **과하지 않은 화면 · 효과음 옵션**
   - 🎞 **부드러운 줌**: 장면(남긴 구간)이 시작할 때 아주 천천히 확대(1~8%, 기본 3%). 흔들림·급한 줌 없음
   - 🔔 **효과음**: `없음` 또는 `장면 전환 시에만 (아주 약하게)` — 컷으로 화면이 이어 붙는 지점에만 0.2초 '톡' 소리(기본 35%)
6. **미리보기 & 내보내기**
   - 타임라인을 클릭하면 그 위치의 프레임 위에 **자막이 실제 스타일 그대로** 그려진 미리보기
   - `▶ 미리보기 재생` 은 현재 위치부터 최대 30초를 잘라낸 구간·자막·효과가 적용된 mp4 로 만들어 재생
   - `🎬 MP4 저장` — FFmpeg(libx264/AAC)로 최종 영상 저장(화질 3단계)
   - `💬 자막 .srt 파일 저장` — 편집된 영상 시간에 맞춘 자막 파일
   - `💾 프로젝트 저장` / `📁 프로젝트 열기` — 컷 · 받아쓰기 · 자막 · 모양 설정을 `.json` 으로 저장해 이어서 편집

## 단축키

| 키 | 하는 일 |
| --- | --- |
| `Ctrl+O` | 영상 열기 |
| `Ctrl+S` | 프로젝트 저장 |
| `Ctrl+E` | MP4로 저장 |
| `Ctrl+P` | 미리보기 재생 |

## 처음 실행할 때 (윈도우)

- 스마트폰에서 받은 exe 는 윈도우 **SmartScreen** 이 "추가 정보 → 실행"을 물어볼 수 있습니다.
- FFmpeg 는 앱 안에 들어 있어 따로 설치할 필요가 없습니다.
- 로컬 Whisper(①)를 쓰려면 파이썬(Python 3.10~3.12)이 PC에 있어야 하고, 처음 받아쓰기 때 모델을 인터넷에서 한 번 내려받습니다.
  설치 없이 바로 받아쓰려면 **② Groq 무료 API 키**를 쓰세요(무료 티어로도 아주 빠릅니다).
- Groq API 키는 "이 PC에 키 저장"을 체크하면 `%LOCALAPPDATA%\AIVideoCutter\settings.ini` 에만 저장됩니다.

## 개발자용

```bash
python -m pip install -r requirements.txt
python -m ai_video_cutter            # 실행
python -m pytest -q                  # 테스트 (리눅스에서는 QT_QPA_PLATFORM=offscreen)
python tools/make_preview.py out.png # 화면 미리보기 PNG
```

### 구조

```
ai-video-cutter/
  main.py                     PyInstaller 진입점
  ai_video_cutter/
    app.py                    QApplication · 테마 · 시작
    theme.py                  윈도우 11 라이트 테마(QSS) · 한글 글꼴
    model.py                  영상 정보 · 컷 · 받아쓰기 문장 · 자막 · 스타일 · 효과 설정
    ffmpeg_util.py            번들 FFmpeg 찾기 · 영상 정보 · silencedetect · 파형 · 프레임/오디오
    silence.py                무음 구간 → 잘라낼 구간(앞뒤 여유 · 가장자리 처리 · 병합)
    repeats.py                반복 문장(앞부분 실수 구간) 감지 → 삭제 추천 컷
    speech.py                 로컬 Whisper(선택 설치) · Groq Whisper API · 대본/SRT 읽기
    subtitles.py              SRT · 대본 문장 나누기 · 넷플릭스 한 줄 자막 · ASS 자막
    render.py                 타임라인 계산(TimeMap) · FFmpeg 필터 그래프 · mp4 내보내기 · 효과음 합성
    project.py                프로젝트 .json 저장/불러오기
    workers.py                QThread 작업(분석 · 받아쓰기 · 설치 · 렌더 · 프레임)
    widgets.py                미리보기 캔버스 · 파형 타임라인 · 컷 표 · 자막 표 · 재생 창
    main_window.py            메인 창(탭 4개 · 상태줄)
  tests/                      pytest 131개 (파서 · 타임라인 · 필터 그래프 · 실제 FFmpeg 내보내기 · UI)
  tools/make_preview.py       오프스크린 화면 캡처
  build/                      build_exe.bat · 워크플로 사본(수동 추가용)
  .github/workflows/build-ai-video-cutter.yml   Windows exe 빌드(GitHub Actions)
```

## Windows .exe 빌드 (GitHub Actions)

저장소에 푸시하면 `build-ai-video-cutter.yml` 워크플로가 `windows-latest` 에서
PyInstaller `--onedir`(FFmpeg 번들 포함, `--windowed`)로 빌드하고,
`AI영상자동편집기.zip` 을 아티팩트로 올립니다.

- Actions → **Build AI Video Cutter (Windows exe)** → 최신 실행 → Artifacts → `ai-video-cutter-windows`
- zip 을 풀고 `AI영상자동편집기.exe` 를 실행
