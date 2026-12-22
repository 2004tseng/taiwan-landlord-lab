@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 全台灣包租公決策實驗室 - 本機網站預覽

cd /d "%~dp0"

set "PORT=4173"
set "URL=http://127.0.0.1:%PORT%/"

echo ============================================================
echo   全台灣包租公決策實驗室｜本機預覽伺服器
echo   目錄：%CD%
echo ============================================================
echo.

if not exist "dist\index.html" (
  echo [提示] 尚未找到 dist\index.html，嘗試自動建置...
  where npm >nul 2>nul
  if !errorlevel! equ 0 (
    call npm run build
  ) else if exist "C:\Users\admin\.gemini\antigravity\scratch\.tools\node-v22.14.0-win-x64\npm.cmd" (
    set "PATH=C:\Users\admin\.gemini\antigravity\scratch\.tools\node-v22.14.0-win-x64;!PATH!"
    call npm.cmd run build
  ) else (
    echo [錯誤] 找不到 dist\index.html，且系統未安裝 Node.js/npm。
    pause
    exit /b 1
  )
)

echo [1/2] 正在開啟瀏覽器：%URL%
echo [2/2] 啟動靜態伺服器中（請保持此視窗開啟；關閉此視窗即停止伺服器）...
echo.

where python >nul 2>nul
if %errorlevel% equ 0 (
  start "" cmd /c "timeout /t 1 /nobreak >nul && start "" "%URL%""
  python -m http.server %PORT% --bind 127.0.0.1 -d dist
  goto :end
)

where py >nul 2>nul
if %errorlevel% equ 0 (
  start "" cmd /c "timeout /t 1 /nobreak >nul && start "" "%URL%""
  py -3 -m http.server %PORT% --bind 127.0.0.1 -d dist
  goto :end
)

if exist "node_modules\.bin\vite.cmd" (
  where node >nul 2>nul
  if !errorlevel! neq 0 if exist "C:\Users\admin\.gemini\antigravity\scratch\.tools\node-v22.14.0-win-x64\node.exe" (
    set "PATH=C:\Users\admin\.gemini\antigravity\scratch\.tools\node-v22.14.0-win-x64;!PATH!"
  )
  start "" cmd /c "timeout /t 2 /nobreak >nul && start "" "%URL%""
  call node_modules\.bin\vite.cmd preview --host 127.0.0.1 --port %PORT%
  goto :end
)

echo [錯誤] 找不到 Python 或 Node.js，無法啟動本機伺服器。
echo 請安裝 Python 3 或直接將本專案推送至 GitHub Pages 使用！
pause

:end
endlocal
