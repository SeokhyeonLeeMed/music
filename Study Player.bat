@echo off
chcp 65001 >nul
rem 공부용 음악 플레이어 실행. 처음 한 번은 파이썬 환경(.venv)을 만든다.
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
  echo 처음 실행: 파이썬 환경을 만드는 중입니다...
  python -m venv .venv || goto :fail
  ".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt || goto :fail
)
set PYTHONUTF8=1
start "" ".venv\Scripts\pythonw.exe" server.py
exit /b 0
:fail
echo 설치에 실패했습니다. Python 3.11 이상이 설치되어 있는지 확인하세요.
pause
