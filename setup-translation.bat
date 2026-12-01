@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto failed
)
.venv\Scripts\python.exe -m pip install -r requirements-translation.txt
if errorlevel 1 goto failed
echo Ready. For local translation, install Ollama and run: ollama pull qwen2.5:7b
echo For OpenAI, set OPENAI_API_KEY and OPENAI_TEXT_MODEL in .env.
echo Run start.bat to open craftbyte Studio.
pause
exit /b 0
:failed
echo Setup failed. Check Python, internet access and free disk space.
pause
exit /b 1
