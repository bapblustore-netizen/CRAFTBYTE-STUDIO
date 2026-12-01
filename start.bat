@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Please install Python 3.11 or newer from python.org, including the py launcher.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto error
)
if not exist ".venv\installed.ok" (
  .venv\Scripts\python.exe -m pip install -r requirements.txt
  if errorlevel 1 goto error
  echo installed > .venv\installed.ok
)
echo craftbyte Studio: http://127.0.0.1:8080
.venv\Scripts\python.exe server.py
if errorlevel 1 goto error
exit /b 0
:error
echo Setup or startup failed. Read the error above.
pause
exit /b 1
