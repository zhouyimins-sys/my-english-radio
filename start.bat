@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ====================================================
echo   My English Radio - 个人英文电台与口语助手
echo ====================================================
echo.
powershell -NoProfile -Command "if (Test-NetConnection -ComputerName 127.0.0.1 -Port 8765 -InformationLevel Quiet -WarningAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel%==0 (
    echo 检测到本地服务已在运行，直接为您打开网页...
    start "" http://localhost:8765
    timeout /t 2 >nul
    exit /b 0
)

echo 本机电脑访问: http://localhost:8765
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
    for /f "tokens=1" %%b in ("%%a") do (
        echo iPhone 同一 Wi-Fi 访问: http://%%b:8765
    )
)
echo.
echo 按 Ctrl+C 可停止服务。正在启动...
start "" http://localhost:8765
".venv\Scripts\python.exe" -m uvicorn app:app --host 0.0.0.0 --port 8765
pause
