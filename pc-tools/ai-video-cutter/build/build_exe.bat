@echo off
chcp 65001 > nul
rem AI 영상 자동 편집기 — 윈도우에서 직접 exe 로 빌드할 때 (Python 3.10~3.12 필요)
cd /d "%~dp0\.."

python -m pip install --upgrade pip
python -m pip install PySide6 imageio-ffmpeg numpy pillow pyinstaller pytest

set QT_QPA_PLATFORM=offscreen
python -m pytest -q
if errorlevel 1 goto :fail

pyinstaller --noconfirm --clean --onedir --windowed ^
  --name AI영상자동편집기 ^
  --collect-all imageio_ffmpeg ^
  --hidden-import PySide6.QtMultimedia ^
  --hidden-import PySide6.QtMultimediaWidgets ^
  main.py
if errorlevel 1 goto :fail

powershell -NoProfile -Command "Compress-Archive -Path 'dist\AI영상자동편집기\*' -DestinationPath 'dist\AI영상자동편집기.zip' -Force"
echo.
echo 빌드 완료: dist\AI영상자동편집기\AI영상자동편집기.exe
echo 압축 파일: dist\AI영상자동편집기.zip
exit /b 0

:fail
echo 빌드 실패!
exit /b 1
