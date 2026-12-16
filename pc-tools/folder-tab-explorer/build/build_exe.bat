@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================
echo  폴더 탭 탐색기 - 윈도우 실행 파일 만들기
echo ============================================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo [안내] 파이썬이 설치되어 있지 않습니다.
  echo        https://www.python.org/downloads/windows/ 에서 설치한 뒤
  echo        이 파일을 다시 실행해 주세요. (설치 때 "Add python.exe to PATH" 체크)
  pause
  exit /b 1
)

echo 1) 필요한 패키지를 설치합니다...
python -m pip install --upgrade pip >nul
python -m pip install PySide6 pyinstaller
if errorlevel 1 goto fail

echo.
echo 2) 실행 파일을 만듭니다... (1~3분 걸립니다)
python -m PyInstaller --noconfirm --clean --onefile --windowed --name 폴더탭탐색기 main.py
if errorlevel 1 goto fail

echo.
if exist "dist\폴더탭탐색기.exe" (
  echo 완성: %~dp0dist\폴더탭탐색기.exe
  explorer dist
) else (
  echo [안내] dist 폴더에 실행 파일이 보이지 않습니다. 위 로그를 확인해 주세요.
)
pause
exit /b 0

:fail
echo.
echo [오류] 빌드에 실패했습니다. 위의 메시지를 확인해 주세요.
pause
exit /b 1
