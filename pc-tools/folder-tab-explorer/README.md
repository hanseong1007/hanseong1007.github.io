# 폴더 탭 탐색기 (Folder Tab Explorer)

윈도우 탐색기 위쪽에 **폴더 탭**을 여러 개 두고, 자주 가는 폴더(구례축협 · 경덕농수산 · 구례농협 …)를
한 번 등록해 두면 클릭 한 번으로 바로 오갈 수 있는 프로그램입니다.

- 실행 파일: `폴더탭탐색기.exe` (설치 없이 실행 — 윈도우 10/11 64비트)
- 개발: Python + PySide6(Qt 6)

## 쓰는 법

1. `폴더탭탐색기.exe` 를 두 번 눌러 실행합니다.
2. 위쪽 탭 바에서 폴더를 눌러 이동합니다. 탭을 다시 누르거나 `🏠` 버튼을 누르면 등록한 원래 폴더로 돌아옵니다.
3. 지금 보고 있는 폴더를 탭으로 만들려면 **현재 폴더 등록** 버튼을 누릅니다.
   다른 폴더를 고르려면 **탭 추가** 버튼을 누릅니다.
4. 탭을 **오른쪽 클릭**하면 이름 바꾸기 · 폴더 경로 변경 · 색상 변경 · 순서 이동 · 새 창/탐색기에서 열기 · 탭 삭제를 할 수 있습니다.
5. 끄고 다시 켜도 탭과 마지막 폴더, 창 크기, 정렬 상태가 그대로 남습니다.

## 탭 바

| 기능 | 설명 |
| --- | --- |
| 탭 클릭 | 등록한 폴더로 바로 이동 |
| 탭 더블클릭 / `🏠` | 하위 폴더에 들어와 있어도 등록한 폴더로 복귀 |
| `+ 탭 추가` | 폴더 선택 창에서 새 폴더를 탭으로 등록(이름·색 지정) |
| `현재 폴더 등록` | 지금 보고 있는 폴더를 바로 탭으로 등록 |
| 탭 우클릭 | 이름 바꾸기 · 경로 변경 · 색상 변경 · 왼쪽/오른쪽 이동 · 새 창 · 탐색기에서 열기 · 삭제 |
| 탭의 `✕` | 탭만 닫기(폴더와 파일은 그대로) |

## 탐색기 기능

- **내비게이션**: `←` 뒤로, `→` 앞으로, `↑` 상위 폴더, `↻` 새로고침, `🏠` 등록 폴더로
- **경로**: 클릭 가능한 경로(빵가루)와 직접 입력(✏️ 버튼 또는 `Ctrl+L`)
- **검색**: 오른쪽 위 검색창에서 현재 폴더 안 파일 이름으로 바로 걸러 보기 — **탭마다 검색어를 따로 기억**해서 탭을 바꿔도 검색어가 섞이지 않습니다
- **목록**: 이름 · 수정한 날짜 · 유형 · 크기 열 정렬(탭마다 따로 기억), 윈도우 기본 아이콘
- **왼쪽 사이드바**: 고정 탭 목록 + 내 PC 드라이브
- **미리 보기(오른쪽)**: 이미지 썸네일(PNG/JPG/BMP/GIF/WEBP), 텍스트(TXT/CSV/JSON/LOG/MD …), 파일 정보
  - 윈도우에서는 그 밖의 파일(BarTender `.btw` 라벨, PDF, Word/Excel/PowerPoint, 한글 `.hwp`·`.hwpx`, 동영상 등)도
    **윈도우 탐색기처럼** 미리 보기 처리기(`IPreviewHandler`) 또는 셸 썸네일(`IShellItemImageFactory`)로 보여 줍니다.
    (윈도우에 해당 파일의 미리 보기·썸네일 공급자가 설치돼 있어야 그림이 나옵니다.)
- **하단 상태 표시줄**: 전체 항목 수 · 검색 결과 수 · 선택 항목 수(항목 이름·크기)

### 단축키

| 키 | 하는 일 |
| --- | --- |
| `F2` | 이름 바꾸기 |
| `Del` | 휴지통으로 보내기 |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | 복사 / 잘라내기 / 붙여넣기 |
| `Ctrl+Shift+N` | 새 폴더 |
| `Ctrl+Shift+C` | 선택한 항목 경로 복사 |
| `F5` | 새로고침 |
| `Ctrl+F` | 검색창으로 (검색어 전체 선택) |
| `Ctrl+T` | 새 탭 추가 |
| `Ctrl+W` | 지금 탭 닫기 |
| `Ctrl+L` | 경로 직접 입력 |
| `Alt+←` / `Alt+→` / `Backspace` | 뒤로 / 앞으로 / 상위 폴더 |

## 설정 파일

등록한 탭은 아래 파일에 자동 저장됩니다.

```
%APPDATA%\FolderTabExplorer\tabs.json
```

(리눅스·맥에서는 `~/.config/FolderTabExplorer/tabs.json`, `~/Library/Application Support/FolderTabExplorer/tabs.json`)

환경변수 `FOLDER_TAB_EXPLORER_HOME` 으로 저장 위치를 바꿀 수 있습니다(테스트용).
파일을 지우면 다음 실행 때 기본 탭(바탕화면 · 문서 · 다운로드)으로 새로 시작합니다.

## 개발

```bash
pip install -r requirements.txt
python main.py                     # 실행
python -m pytest -q                # 자동 테스트(114개)
python tools/make_preview.py out.png   # 오프스크린 화면 캡처
```

테스트는 `QT_QPA_PLATFORM=offscreen` 에서 화면 없이 돌아갑니다.

## 윈도우 실행 파일 만들기

### 1) 내 PC 에서 바로 만들기 (가장 간단)

`build\build_exe.bat` 를 두 번 누르면 파이썬 패키지 설치부터 빌드까지 한 번에 끝나고,
`dist\폴더탭탐색기.exe` 가 만들어집니다. (파이썬이 먼저 설치되어 있어야 합니다 — 설치 때 "Add python.exe to PATH" 체크)

### 2) 직접 명령으로

```bash
pip install pyinstaller
pyinstaller --noconfirm --clean --onefile --windowed --name 폴더탭탐색기 main.py
```

### 3) GitHub Actions 로 자동 빌드

워크플로 파일은 `build\build-folder-explorer.workflow.yml` 에 있습니다.
GitHub 저장소의 **Add file → Create new file** 에서 파일 이름을
`.github/workflows/build-folder-explorer.yml` 로 하고 내용을 그대로 붙여 넣은 뒤 커밋하면,
**Actions → Build Folder Tab Explorer → Run workflow** 로 윈도우에서 빌드해 `.exe` 를 내려받을 수 있습니다.

> 연결된 GitHub 앱에 워크플로 작성 권한이 없어 이 파일만은 자동으로 올리지 못했습니다.
> 권한을 켜거나 위 방법으로 파일을 한 번 올려 두면 이후에는 자동으로 빌드됩니다.
