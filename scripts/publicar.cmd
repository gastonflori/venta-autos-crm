@echo off
REM Publica en GitHub (commit + push). Luego activar deploy en Railway.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0publicar.ps1"
