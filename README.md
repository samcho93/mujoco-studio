# MuJoCo Studio

브라우저에서 동작하는 올인원 MuJoCo 도구입니다. 공식 MuJoCo WebAssembly(`@mujoco/mujoco` 4.1.0)를 사용하므로, 브라우저 안에서 실제 MuJoCo 엔진이 그대로 돌아갑니다.

## 실행

```powershell
npm install
npm run dev
```

브라우저에서 http://localhost:5173 을 엽니다. 배포용 정적 빌드는 `npm run build`로 만들고, 결과물은 `dist/`에 생깁니다.

## 데스크톱 앱 (Windows)

[Releases](https://github.com/samcho93/mujoco-studio/releases)에서 내려받을 수 있습니다.

- `MuJoCo-Studio-Setup-<버전>-x64.exe`: 설치형 (시작 메뉴·바탕 화면 바로 가기)
- `MuJoCo-Studio-<버전>-x64-portable.exe`: 설치 없이 바로 실행

코드 서명이 없어서 처음 실행할 때 Windows SmartScreen 경고가 뜰 수 있습니다. 이때는 **추가 정보 → 실행**을 누르세요. 저장한 프로젝트와 스크립트는 웹 버전과 따로, 앱 안에 저장됩니다.

직접 빌드하려면 다음 명령을 씁니다. 결과물은 `release/`에 생깁니다.

```powershell
npm run electron     # 빌드 후 Electron 창으로 실행
npm run dist:win     # 설치형 + 포터블 exe 만들기
```

## 기능

| 도구 | 내용 |
|---|---|
| 뷰어 | 모델 트리, 바디·관절·geom 속성, 관절 슬라이더로 기구학 확인 |
| 플레이그라운드 | 실시간 물리 시뮬레이션, 액추에이터 슬라이더, Ctrl+드래그로 힘 가하기, 실시간 그래프, JS 컨트롤러 스크립트, CSV 기록, 물리 옵션 |
| MJCF 에디터 | 구문 강조, 실시간 미리보기, 오류 줄 표시, 스니펫, 요소 레퍼런스, 정규화(mj_saveLastXML) |
| URDF → MJCF | MuJoCo 내장 URDF 파서로 변환. package:// 경로 자동 매칭, DAE/PLY/GLB 메시를 STL로 자동 변환, 액추에이터·바닥 자동 추가 |
| CAD 임포트 | STEP/IGES(OpenCascade WASM), STL/OBJ/PLY/glTF/3MF/DAE 지원. 파트를 링크로 묶고 관절·축·기준점·질량을 지정해 MJCF 생성 |
| 에셋 라이브러리 | 직접 제작한 내장 모델 29종, 내 컬렉션(IndexedDB, 백업/복원), MuJoCo Menagerie·공식 예제 온라인 가져오기 |
| 도구 모음 | 관성 계산기, 회전 변환기, 단위 변환, 색상→rgba, 모델 분석기, 메시 분석기 |
| 도움말 | 문서 30개 + MJCF 요소 사전 90개, 각 패널의 `?` 버튼, 툴팁, F1, 가이드 투어 |

## 구조

- `src/core/` — MuJoCo 로더, 워크스페이스, three.js 렌더러, 파일·메시 변환, 라이브러리
- `src/ui/` — DOM 헬퍼, 시뮬레이션 뷰, 코드 에디터, 차트, 도움말 시스템
- `src/pages/` — 각 도구 페이지
- `src/data/` — 내장 에셋(`assets.ts`), 도움말 문서(`helpDocs.ts`), MJCF 레퍼런스(`mjcfRef.ts`)
- `tools/validate-assets.mjs` — 내장 모델 검증 스크립트(Node 22.18 이상): `node tools/validate-assets.mjs`
- `docs/SPEC.md` — 기능 명세
