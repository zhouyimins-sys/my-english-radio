@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   My English Radio - Windows PC 离线有声书预生成工具
echo ============================================================
".venv\Scripts\python.exe" "tools\pregen_book.py"
pause
