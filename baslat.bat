@echo off
title Lazer Kazima
cd /d "%~dp0"
echo Lazer Kazima Kontrol Paneli baslatiliyor...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sunucu.ps1"
if errorlevel 1 pause
