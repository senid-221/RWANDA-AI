@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Python launcher was not found. Install Python 3.10+ from https://www.python.org/downloads/windows/
  pause
  exit /b 1
)
if not exist .venv\Scripts\python.exe py -3 -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
if not exist .env copy .env.example .env
if "%GEMINI_API_KEY%"=="" (
  echo Add GEMINI_API_KEY to glimmer-windows\.env, then run this file again.
  notepad .env
  pause
  exit /b 1
)
python main.py --interactive
pause
