@echo off
setlocal
cd /d "%~dp0"
title Quack local DEV
echo Starting Quack? close this window to stop all services.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0quack.ps1"
echo.
echo All Quack services stopped.
pause
