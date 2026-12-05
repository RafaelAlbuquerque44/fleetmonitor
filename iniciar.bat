@echo off
title FleetMonitor
cls

cd /d "%~dp0"

if exist "%USERPROFILE%\.bun\bin\bun.exe" (
    set "PATH=%USERPROFILE%\.bun\bin;%PATH%"
)

where bun >nul 2>&1
if %errorlevel% neq 0 (
    echo ========================================================================
    echo [ERRO] O runtime Bun nao foi encontrado!
    echo.
    echo Para instalar o Bun, abra o PowerShell e execute:
    echo     powershell -c "irm bun.sh/install.ps1 | iex"
    echo.
    echo ========================================================================
    pause
    exit /b 1
)

echo ========================================================================
echo                 FLEETMONITOR - INICIANDO SISTEMA
echo ========================================================================
echo.

bun run dev.ts

echo.
echo [i] FleetMonitor finalizado.
pause
