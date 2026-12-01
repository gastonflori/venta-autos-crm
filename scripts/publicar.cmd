@echo off
REM Publica los cambios: commit + push a GitHub. Railway despliega automaticamente.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\deploy-v2.ps1"
