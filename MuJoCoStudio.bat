@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title MuJoCo Studio

where npm >nul 2>nul
if errorlevel 1 (
  echo [오류] Node.js가 설치되어 있지 않습니다. https://nodejs.org 에서 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 처음 실행: 필요한 패키지를 설치합니다...
  call npm install
  if errorlevel 1 (
    echo [오류] 패키지 설치에 실패했습니다.
    pause
    exit /b 1
  )
)

rem ---- Claude Code 연결 (플레이그라운드의 🤖 AI 창) ----
set "AI_STARTED="
where claude >nul 2>nul
if errorlevel 1 (
  echo [안내] Claude Code^(claude^)가 없어 AI 창은 쓸 수 없습니다. 쓰려면: npm i -g @anthropic-ai/claude-code 설치 후 claude 로 로그인
) else (
  echo Claude Code 연결 창을 엽니다 ^(최소화된 "MuJoCo Studio AI" 창^)...
  start "MuJoCo Studio AI" /min node tools\ai-bridge.mjs
  set "AI_STARTED=1"
)

set "MODE=%~1"
if "%MODE%"=="" (
  echo.
  echo  MuJoCo Studio 실행 방식을 고르세요
  echo    1. 데스크톱 창으로 실행 ^(기본^)
  echo    2. 브라우저로 실행 ^(개발 서버, 코드 수정 즉시 반영^)
  echo.
  set /p "MODE=번호 입력 [1]: "
)
if "%MODE%"=="" set "MODE=1"

if "%MODE%"=="2" goto browser

:desktop
echo 빌드 후 데스크톱 창을 엽니다...
call npm run electron
if errorlevel 1 pause
goto done

:browser
echo 개발 서버를 시작하고 브라우저를 엽니다. 종료하려면 이 창에서 Ctrl+C 를 누르세요.
call npm run dev -- --open
goto done

:done
rem 앱을 닫으면 이 bat 이 띄운 AI 연결 창도 닫음
if defined AI_STARTED taskkill /fi "WINDOWTITLE eq MuJoCo Studio AI*" /t /f >nul 2>nul
exit /b
