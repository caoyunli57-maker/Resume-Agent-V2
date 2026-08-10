@echo off
chcp 65001 >nul
title RM-V2 - DeepSeek CLI
set "RMV2_ROOT=%~dp0"
cd /d "%RMV2_ROOT%client"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%RMV2_ROOT%Start-RM-V2.ps1"
set "RMV2_EXIT_CODE=%ERRORLEVEL%"

if not "%RMV2_EXIT_CODE%"=="0" (
  echo.
  echo RM-V2 did not start successfully. Exit code: %RMV2_EXIT_CODE%
  echo The window will stay open so you can read the error above.
  pause
)

exit /b %RMV2_EXIT_CODE%
