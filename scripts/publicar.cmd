@echo off
REM Publica los cambios (commit + push). Railway despliega automaticamente.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0publicar.ps1"
