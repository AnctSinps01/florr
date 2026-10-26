@echo off
setlocal
cd /d "%~dp0"
node tools\start-flowrix.js
if errorlevel 1 pause
