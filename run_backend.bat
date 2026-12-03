@echo off
cd /d "%~dp0Voice-Cloning"
if not exist ".env" (
  if not exist "..\.env" (
    echo [INFO] No .env found. Starting in local development mode ^(DJANGO_DEBUG=True^).
    echo [INFO] For production, copy .env.example to .env and configure DJANGO_SECRET_KEY.
    set "DJANGO_DEBUG=True"
  )
)
echo Starting Django VoiceClone Studio server with Maya 2 Native...
"venv\Scripts\python.exe" manage.py runserver
pause
