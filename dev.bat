@echo off
rem Start MySQL, Backend (Laravel :8000) and Frontend (Vite :5173). See scripts\dev.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dev.ps1"
