@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title MuJoCo Studio - 강화학습

rem Python 찾기: PyTorch 가 지원하는 3.12, 3.11, 3.10 을 먼저 찾고, 없으면 python
set "PY="
where py >nul 2>nul
if not errorlevel 1 (
  for %%v in (3.12 3.11 3.10 3.13) do (
    if not defined PY (
      py -%%v -c "import sys" >nul 2>nul
      if not errorlevel 1 set "PY=py -%%v"
    )
  )
)
if not defined PY (
  where python >nul 2>nul
  if errorlevel 1 (
    echo [오류] Python 이 없습니다. https://www.python.org 에서 Python 3.11 또는 3.12 를 설치한 뒤 다시 실행하세요.
    pause
    exit /b 1
  )
  set "PY=python"
)

if not exist ".venv\Scripts\python.exe" (
  echo 처음 실행: 가상 환경 .venv 를 만들고 필요한 패키지를 설치합니다. 몇 분 걸립니다...
  %PY% -m venv .venv
  if errorlevel 1 ( echo [오류] 가상 환경을 만들지 못했습니다. & pause & exit /b 1 )
  ".venv\Scripts\python.exe" -m pip install --upgrade pip
  ".venv\Scripts\python.exe" -m pip install torch --index-url https://download.pytorch.org/whl/cpu
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 ( echo [오류] 패키지 설치에 실패했습니다. & pause & exit /b 1 )
)

echo.
echo 1) 브라우저와 같은 환경인지 확인
".venv\Scripts\python.exe" check_env.py
echo.
echo 2) 학습 시작 (Ctrl+C 로 멈추면 그때까지 학습한 정책을 저장합니다)
".venv\Scripts\python.exe" train.py %*
echo.
echo 끝났습니다. policy.onnx 를 MuJoCo Studio 의 강화학습 화면에서 '정책 불러오기'로 여세요.
pause
