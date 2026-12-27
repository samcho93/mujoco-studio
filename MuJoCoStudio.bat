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

rem ---- 웹 버전으로 실행 ----
rem 개발 서버가 같은 창 안에서 Claude Code 연결(플레이그라운드의 🤖 AI 창)도 함께 시작합니다 (별도 창 없음).
where claude >nul 2>nul
if errorlevel 1 echo [안내] Claude Code^(claude^)가 없어 AI 창은 쓸 수 없습니다. 쓰려면: npm i -g @anthropic-ai/claude-code 설치 후 claude 로 로그인

echo MuJoCo Studio 를 브라우저로 엽니다. 종료하려면 이 창에서 Ctrl+C 를 누르거나 창을 닫으세요.
call npm run dev -- --open
exit /b
