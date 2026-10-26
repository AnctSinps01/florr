@echo off
setlocal
cd /d "%~dp0"
node --require .\tools\service-control.cjs server\index.js
if errorlevel 1 pause
