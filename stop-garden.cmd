@echo off
setlocal
cd /d "%~dp0"
node tools\stop-service.js garden
if errorlevel 1 pause
