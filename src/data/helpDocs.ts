// MuJoCo Studio 도움말 문서 (한국어)
// 본문은 렌더러가 지원하는 Markdown 부분집합만 사용한다:
// #/##/### 제목, 문단, "- " / "1. " 목록(중첩 없음), **굵게**, *기울임*, `코드`,
// 언어 지정 코드 블록, "> " 팁 상자(💡/⚠️/ℹ️), 파이프 표, [텍스트](#doc:id) 내부 링크, 외부 링크.

export type HelpCategory = 'start' | 'tool' | 'concept' | 'mjcf' | 'faq';

export interface HelpDoc {
  id: string;
  title: string;
  category: HelpCategory;
  summary: string;
  body: string;
  related?: string[];
  keywords?: string[];
}

export const HELP_CATEGORIES: { id: HelpCategory; label: string; icon: string }[] = [
  { id: 'start', label: '시작하기', icon: '🚀' },
  { id: 'tool', label: '도구별 사용법', icon: '🛠️' },
  { id: 'concept', label: 'MuJoCo 핵심 개념', icon: '🧠' },
  { id: 'mjcf', label: 'MJCF 레퍼런스', icon: '📘' },
  { id: 'faq', label: 'FAQ / 문제 해결', icon: '❓' },
];

export const TOUR_STEPS: { target: string; title: string; text: string }[] = [
  {
    target: '#nav-home',
    title: 'MuJoCo Studio에 오신 것을 환영합니다',
    text: '설치 없이 브라우저에서 실제 MuJoCo 물리 엔진(공식 WASM)을 실행하는 올인원 도구입니다. 왼쪽 사이드바로 각 도구 페이지를 오갈 수 있고, 홈에서는 샘플 모델로 바로 시작할 수 있습니다.',
  },
  {
    target: '#topbar-open',
    title: '모델 열기',
    text: 'MJCF(.xml), URDF, 메시, zip, 폴더 전체를 불러옵니다. 창 어디에나 파일을 드래그 앤 드롭해도 됩니다. 불러온 파일은 "워크스페이스"에 담겨 모든 페이지가 함께 사용합니다.',
  },
  {
    target: '#nav-viewer',
    title: '뷰어 — 모델 살펴보기',
    text: '바디 계층 트리, 질량·관성·관절 범위 같은 속성을 확인하고, 관절 슬라이더로 물리 없이 자세만 바꿔 볼 수 있습니다.',
  },
  {
    target: '#nav-playground',
    title: '플레이그라운드 — 시뮬레이션',
    text: 'Space로 재생/일시정지, 액추에이터 슬라이더로 조종하고, Ctrl+드래그로 바디를 잡아당겨 보세요. 그래프, 컨트롤러 스크립트, CSV 기록도 여기에 있습니다.',
  },
  {
    target: '#nav-editor',
    title: 'MJCF 에디터',
    text: 'XML을 직접 고치고 Ctrl+S로 적용하면 오른쪽 3D 미리보기가 즉시 갱신됩니다. 스니펫 삽입과 요소 레퍼런스가 작성을 돕습니다.',
  },
  {
    target: '#nav-urdf',
    title: 'URDF → MJCF / CAD 임포트',
    text: 'ROS의 URDF 로봇이나 STEP 같은 CAD 기구도면을 MuJoCo 모델로 변환합니다. CAD 임포트에서는 파트를 링크로 묶고 관절을 지정할 수 있습니다.',
  },
  {
    target: '#nav-library',
    title: '에셋 라이브러리',
    text: '내장 예제 모델, 직접 모은 "내 컬렉션", 그리고 MuJoCo Menagerie 등 온라인 모델을 한곳에서 찾아 열 수 있습니다.',
  },
  {
    target: '#topbar-help',
    title: '언제든 도움말',
    text: '각 패널의 ? 버튼, F1 키, 또는 이 버튼으로 현재 화면의 도움말을 엽니다. 도움말 센터에서는 MuJoCo 개념과 MJCF 레퍼런스까지 검색할 수 있습니다.',
  },
];

export const HELP_DOCS: HelpDoc[] = [
  // ───────────────────────────── 시작하기 ─────────────────────────────
  {
    id: 'welcome',
    title: 'MuJoCo Studio 소개',
    category: 'start',
    summary: 'MuJoCo Studio가 무엇이고 어떤 도구들로 구성되어 있는지 한눈에 살펴봅니다.',
    keywords: ['소개', '개요', '기능', 'overview', 'introduction', 'about', '기능 지도'],
    related: ['quickstart', 'workspace', 'shortcuts', 'faq-general'],
    body: `# MuJoCo Studio 소개

**MuJoCo Studio**는 브라우저에서 동작하는 올인원 MuJoCo 도구입니다. 공식 MuJoCo WebAssembly 빌드(\`@mujoco/mujoco\`)를 사용하므로 데스크톱 MuJoCo와 **같은 물리 엔진**이 그대로 브라우저 안에서 실행됩니다. 별도의 Python 환경이나 설치 없이 모델을 열고, 살펴보고, 시뮬레이션하고, 고치고, 변환할 수 있습니다.

> 💡 처음이라면 [5분 시작 가이드](#doc:quickstart)부터 따라 해 보세요. 홈 화면의 **가이드 투어**로 화면 구성을 빠르게 익힐 수도 있습니다.

## 무엇을 할 수 있나요?

- MJCF(.xml) / URDF 모델을 열어 구조와 물리 속성을 **검사**
- 실제 물리 시뮬레이션을 **실행**하고 액추에이터를 직접 조종, 그래프로 신호 관찰
- JavaScript **컨트롤러 스크립트**로 간단한 제어기 실험
- 구문 강조와 실시간 미리보기가 있는 **MJCF 에디터**로 모델 작성
- ROS **URDF를 MJCF로 변환** (MuJoCo 내장 파서 사용)
- STEP/IGES/STL 등 **CAD 기구도면을 MJCF 로봇 모델로** 조립
- 내장 예제, 내 컬렉션, MuJoCo Menagerie 등 **모델 라이브러리** 관리
- 관성·회전·단위 계산기, 모델/메시 분석기 같은 **보조 도구**

## 전체 기능 지도

| 페이지 | 하는 일 | 도움말 |
|---|---|---|
| 홈 | 도구 카드, 최근 프로젝트, 샘플로 빠른 시작, 가이드 투어 | [소개](#doc:welcome) |
| 뷰어 | 모델 트리·통계·속성 확인, 관절 슬라이더로 기구학 확인, 키프레임 적용 | [뷰어](#doc:viewer) |
| 플레이그라운드 | 물리 시뮬레이션, 액추에이터 조종, 물리 옵션, 그래프, 스크립트, CSV 기록 | [플레이그라운드](#doc:playground) |
| MJCF 에디터 | XML 편집, 실시간 미리보기, 오류 콘솔, 스니펫·요소 레퍼런스 | [에디터](#doc:editor) |
| URDF → MJCF | URDF+메시를 MJCF로 변환, 액추에이터 자동 생성 | [URDF 변환기](#doc:urdf) |
| CAD 임포트 | STEP/IGES/STL 등 파트를 링크로 묶고 관절을 지정해 MJCF 생성 | [CAD 임포트](#doc:cad) |
| 에셋 라이브러리 | 기본 에셋, 내 컬렉션, 온라인(Menagerie·공식 예제) | [라이브러리](#doc:library) |
| 도구 모음 | 관성 계산기, 회전 변환기, 단위 변환, 색상, 모델/메시 분석기 | [도구 모음](#doc:tools) |
| 도움말 | 전체 문서 검색, 개념·레퍼런스·FAQ | 지금 보고 있는 곳 |

## 핵심 개념: 워크스페이스

모든 페이지는 하나의 **워크스페이스(현재 프로젝트)** 를 공유합니다. 워크스페이스는 메인 XML 파일과 메시·텍스처 같은 부속 파일을 담는 가상 파일 묶음입니다. 뷰어에서 연 모델을 그대로 플레이그라운드에서 돌리고, 에디터에서 고치고, 다시 내보낼 수 있습니다. 자세한 내용은 [워크스페이스와 프로젝트](#doc:workspace)를 참고하세요.

## 화면 구성

- **왼쪽 사이드바**: 홈 / 뷰어 / 플레이그라운드 / MJCF 에디터 / URDF → MJCF / CAD 임포트 / 에셋 라이브러리 / 도구 모음 / 도움말
- **상단 바**: 현재 프로젝트 이름, **[열기]**, **[라이브러리에 저장]**, **[내보내기(zip)]**, **[? 도움말]**
- **3D 뷰**: 마우스로 회전·이동·확대, 보기 옵션 툴바 ([3D 뷰 조작](#doc:view-controls) 참고)

## 도움말 사용법

- 각 패널 제목 옆의 **?** 버튼 → 오른쪽 도움말 서랍에 해당 주제가 열립니다.
- 버튼이나 옵션에 마우스를 올리면 **툴팁**으로 짧은 설명이 나옵니다.
- **F1** 또는 **?** 키 → 현재 페이지의 도움말을 엽니다.
- 도움말 센터에서 **전체 검색**: 한국어와 영어 키워드(예: "timestep", "마찰") 모두 검색됩니다.

> ℹ️ MuJoCo 자체가 처음이라면 [MJCF 파일 구조](#doc:concept-mjcf-structure) → [바디·geom·관절](#doc:concept-body-geom-joint) → [액추에이터](#doc:concept-actuators) 순서로 읽으면 좋습니다.
`,
  },
  {
    id: 'quickstart',
    title: '5분 시작 가이드',
    category: 'start',
    summary: '샘플을 열고, 시뮬레이션하고, 수정하고, 내보내기까지 전체 흐름을 5분 안에 따라 해 봅니다.',
    keywords: ['빠른 시작', '튜토리얼', '처음', 'quick start', 'tutorial', 'getting started', '샘플'],
    related: ['welcome', 'workspace', 'playground', 'editor'],
    body: `# 5분 시작 가이드

이 가이드를 따라 하면 MuJoCo Studio의 기본 흐름인 **열기 → 시뮬레이션 → 수정 → 내보내기**를 모두 경험할 수 있습니다.

## 1단계: 샘플 모델 열기

1. 왼쪽 사이드바에서 **홈**을 누릅니다.
2. **빠른 시작** 영역에서 샘플 모델 하나를 고릅니다. (또는 **에셋 라이브러리 → 기본 에셋** 탭에서 원하는 모델 카드의 **[뷰어]** 버튼)
3. 모델이 워크스페이스에 들어오고 뷰어가 열립니다. 상단 바에 프로젝트 이름이 표시됩니다.

> 💡 내 파일이 있다면 창 아무 곳에나 .xml / .urdf / .zip / 폴더를 **드래그 앤 드롭**하면 됩니다.

## 2단계: 뷰어에서 살펴보기

1. 3D 뷰에서 **왼쪽 드래그**로 회전, **오른쪽 드래그**로 이동, **휠**로 확대·축소합니다. **F** 키를 누르면 모델 전체가 화면에 맞춰집니다.
2. 왼쪽 **모델 트리**에서 바디를 클릭하면 오른쪽에 위치·질량·관성 등 속성이 표시됩니다.
3. 하단 **관절 슬라이더**를 움직여 보세요. 물리 없이 자세만 바뀌므로 관절 축과 범위가 맞는지 확인하기 좋습니다.

## 3단계: 플레이그라운드에서 시뮬레이션

1. 사이드바에서 **플레이그라운드**로 이동합니다. 같은 모델이 그대로 로드됩니다.
2. **Space**를 눌러 재생합니다. 중력에 따라 모델이 움직이기 시작합니다.
3. **액추에이터 패널**의 슬라이더를 움직여 모터를 조종해 보세요.
4. **Ctrl + 왼쪽 드래그**로 바디를 잡아당겨 외력을 가할 수 있습니다.
5. **Backspace**로 초기 상태로 리셋합니다.

## 4단계: 에디터에서 수정

1. **MJCF 에디터**로 이동합니다.
2. 예를 들어 어떤 \`<geom>\`의 \`rgba\`를 \`"1 0 0 1"\`(빨강)로 바꾸거나 \`<option timestep="0.001"/>\`을 추가해 봅니다.
3. **Ctrl + S**(또는 툴바의 **적용**)를 누르면 오른쪽 미리보기가 갱신됩니다.
4. 오류가 있으면 하단 콘솔에 줄 번호와 함께 표시됩니다.

\`\`\`xml
<geom name="ball" type="sphere" size="0.05" rgba="1 0 0 1"/>
\`\`\`

## 5단계: 저장과 내보내기

- 작업 내용은 브라우저에 **자동 저장**됩니다. 창을 닫았다가 다시 열어도 유지됩니다.
- **[라이브러리에 저장]**: 내 컬렉션에 이 모델을 보관합니다.
- **[내보내기(zip)]**: XML과 메시·텍스처를 폴더 구조 그대로 zip으로 내려받습니다. 데스크톱 MuJoCo(\`python -m mujoco.viewer\`, \`simulate\`)에서 그대로 열 수 있습니다.

> 💡 다음 단계로 [플레이그라운드 상세](#doc:playground), [컨트롤러 스크립트](#doc:playground-script), [MJCF 치트시트](#doc:mjcf-cheatsheet)를 읽어 보세요.
`,
  },
  {
    id: 'workspace',
    title: '워크스페이스와 프로젝트',
    category: 'start',
    summary: '모든 페이지가 공유하는 워크스페이스의 개념, 파일 불러오기, 경로 규칙, 자동 저장, zip 내보내기를 설명합니다.',
    keywords: ['워크스페이스', '프로젝트', '파일', '경로', '자동 저장', '드래그', 'zip', 'export', 'import', 'workspace', 'IndexedDB', 'meshdir'],
    related: ['quickstart', 'editor', 'library', 'concept-meshes', 'faq-troubleshooting'],
    body: `# 워크스페이스와 프로젝트

**워크스페이스(현재 프로젝트)** 는 MuJoCo Studio의 중심 개념입니다. 메인 XML 파일 하나와 그 모델이 참조하는 부속 파일(메시 .stl/.obj/.msh, 텍스처 .png, include 되는 다른 XML 등)을 하나로 묶은 **가상 파일 묶음**입니다.

## 특징

- **모든 페이지가 공유**: 뷰어, 플레이그라운드, 에디터, 도구 모음의 모델 분석기 등이 같은 워크스페이스를 봅니다. 페이지를 이동해도 내용이 유지됩니다.
- **자동 저장**: 브라우저의 IndexedDB에 자동으로 저장됩니다. 새로고침하거나 브라우저를 다시 열어도 마지막 프로젝트가 복원됩니다.
- **최근 프로젝트**: 홈 화면에서 최근에 작업한 프로젝트를 다시 열 수 있습니다.
- **메인 파일**: 워크스페이스에 XML이 여러 개 있을 수 있지만, 컴파일되는 것은 **메인 파일**로 지정된 하나입니다. 메인 파일은 MJCF 에디터의 파일 목록에서 지정합니다.

## 파일 불러오기

다음 방법 중 아무거나 사용하면 됩니다.

- 상단 바 **[열기]** → 파일 / 폴더 / zip 선택
- 창 어디에나 **드래그 앤 드롭**: \`.xml\`, \`.mjcf\`, \`.urdf\`, 메시·텍스처 파일, \`.zip\`, **폴더 전체**
- 에셋 라이브러리의 카드에서 [뷰어] / [플레이그라운드] / [에디터]
- URDF 변환기·CAD 임포트의 결과를 "에디터/플레이그라운드에서 열기"

> 💡 메시가 있는 모델은 **폴더째** 또는 **zip으로** 불러오는 것이 가장 확실합니다. XML 하나만 끌어 놓으면 메시 파일을 찾지 못해 컴파일 오류가 납니다.

## 파일 경로 규칙

MuJoCo는 XML 안의 \`file="..."\` 경로를 다음 규칙으로 찾습니다. 워크스페이스 안에서도 똑같이 동작합니다.

1. 경로는 **메인 XML 파일이 있는 폴더 기준 상대 경로**로 해석됩니다.
2. \`<compiler meshdir="meshes" texturedir="textures"/>\`를 지정하면 메시는 \`meshes/\`, 텍스처는 \`textures/\` 아래에서 찾습니다. (\`assetdir\`는 둘을 한 번에 지정)
3. 대소문자를 구분합니다. \`Base.STL\`과 \`base.stl\`은 다른 파일입니다.
4. 절대 경로(\`C:\\...\`, \`/home/...\`)는 브라우저에서 사용할 수 없습니다. 상대 경로로 바꾸세요.
5. URDF의 \`package://패키지/경로\`는 URDF 변환기가 업로드된 파일명과 자동으로 매칭합니다.

\`\`\`xml
<mujoco>
  <compiler meshdir="meshes" texturedir="textures"/>
  <asset>
    <mesh name="base" file="base.stl"/>          <!-- meshes/base.stl -->
    <texture name="wood" type="2d" file="wood.png"/>  <!-- textures/wood.png -->
  </asset>
</mujoco>
\`\`\`

예시 폴더 구조:

\`\`\`text
my_robot/
├─ robot.xml        ← 메인 파일
├─ meshes/
│  ├─ base.stl
│  └─ link1.obj
└─ textures/
   └─ wood.png
\`\`\`

## 저장과 내보내기

| 동작 | 위치 | 설명 |
|---|---|---|
| 자동 저장 | 항상 | 현재 워크스페이스를 IndexedDB에 저장 |
| 라이브러리에 저장 | 상단 바 | 내 컬렉션에 사본을 보관 (이름·태그·메모 편집 가능) |
| 내보내기(zip) | 상단 바 | 워크스페이스 전체를 폴더 구조 그대로 zip 다운로드 |
| 다운로드 | MJCF 에디터 툴바 | 현재 편집 중인 XML 파일만 다운로드 |

> ⚠️ 자동 저장은 **이 브라우저의 이 사이트 저장소**에만 있습니다. 브라우저 데이터 삭제, 시크릿 모드 종료, 다른 브라우저/PC에서는 볼 수 없습니다. 중요한 작업은 반드시 **zip으로 내보내거나** 내 컬렉션의 **전체 백업(zip)** 을 받아 두세요.

## 새 프로젝트로 전환

새 파일을 열면 현재 워크스페이스가 새 내용으로 바뀝니다. 지금 작업을 보관하고 싶다면 먼저 **[라이브러리에 저장]** 이나 **[내보내기(zip)]** 를 해 두세요.
`,
  },
  {
    id: 'shortcuts',
    title: '단축키와 마우스 조작',
    category: 'start',
    summary: 'MuJoCo Studio의 모든 키보드 단축키와 3D 뷰 마우스 조작을 표로 정리했습니다.',
    keywords: ['단축키', '키보드', '마우스', 'shortcut', 'hotkey', 'keyboard', 'mouse', 'Space', 'F1'],
    related: ['view-controls', 'playground', 'editor'],
    body: `# 단축키와 마우스 조작

## 3D 뷰 마우스 조작 (뷰어·플레이그라운드·에디터 미리보기·URDF·CAD 공통)

| 조작 | 동작 |
|---|---|
| 왼쪽 드래그 | 카메라 회전 (궤도) |
| 오른쪽 드래그 | 카메라 이동 (pan) |
| 마우스 휠 | 확대 / 축소 |
| 클릭 | 바디 선택 (하이라이트) |
| 더블클릭 | 클릭한 위치로 시점 중심 이동 |
| Ctrl + 왼쪽 드래그 | (플레이그라운드) 바디를 잡아당겨 힘 가하기 |
| F | 모델 전체가 보이도록 카메라 맞춤 |

## 플레이그라운드

| 키 | 동작 |
|---|---|
| Space | 재생 / 일시정지 |
| → (오른쪽 화살표) | 한 스텝 진행 (일시정지 상태에서) |
| Backspace | 시뮬레이션 리셋 |
| T | 카메라 따라가기 켜기 / 끄기 (🎯) |
| Ctrl + 왼쪽 드래그 | 바디 끌기 (perturbation) |

## MJCF 에디터

| 키 | 동작 |
|---|---|
| Ctrl + S | 적용 (컴파일 후 미리보기 갱신) |
| Tab | 들여쓰기 |
| Ctrl + F | 찾기 (브라우저 기본 찾기) |

## 도움말

| 키 | 동작 |
|---|---|
| F1 | 현재 페이지 도움말 열기 |
| ? | 현재 페이지 도움말 열기 |

> ℹ️ 텍스트 입력란(에디터, 스크립트 편집기, 숫자 입력 등)에 커서가 있을 때는 Space·Backspace·? 같은 키가 글자 입력으로 처리되고 시뮬레이션 단축키로 동작하지 않습니다. 3D 뷰를 한 번 클릭한 뒤 단축키를 사용하세요.

> 💡 macOS에서는 Ctrl 대신 같은 위치의 Control 키를 사용합니다.
`,
  },
  {
    id: 'view-controls',
    title: '3D 뷰 조작과 보기 옵션',
    category: 'start',
    summary: '3D 뷰의 카메라 조작과 보기 옵션 툴바(그림자, 와이어프레임, 접촉점, geom 그룹 등) 각 항목을 설명합니다.',
    keywords: ['3D', '카메라', '보기 옵션', '툴바', '와이어프레임', '그림자', '투명', '접촉점', 'COM', '무게중심', 'geom group', '스크린샷', 'camera', 'wireframe', 'contact'],
    related: ['shortcuts', 'viewer', 'playground', 'concept-contacts'],
    body: `# 3D 뷰 조작과 보기 옵션

뷰어, 플레이그라운드, MJCF 에디터 미리보기, URDF 변환기, CAD 임포트의 3D 뷰는 모두 같은 방식으로 조작합니다.

## 카메라 조작

- **왼쪽 드래그**: 시점 중심을 기준으로 회전합니다.
- **오른쪽 드래그**: 화면을 상하좌우로 이동(pan)합니다.
- **휠**: 확대·축소합니다.
- **더블클릭**: 클릭한 지점으로 회전 중심을 옮깁니다. 큰 모델의 특정 부분을 자세히 볼 때 유용합니다.
- **클릭**: 바디를 선택해 하이라이트합니다. 뷰어에서는 오른쪽 속성 패널에 해당 바디가 표시됩니다.
- **F**: 모델 전체가 화면에 들어오도록 카메라를 맞춥니다.
- **Ctrl + 왼쪽 드래그** (플레이그라운드 전용): 바디를 잡아 끌어 힘을 가합니다.
- **🎯 카메라 따라가기 / T** (플레이그라운드 전용): 걷거나 달리는 로봇이 화면 밖으로 나가지 않도록 카메라가 따라갑니다. 클릭해 선택한 바디가 속한 최상위 바디(예: 다리를 누르면 몸통)를, 선택이 없으면 free joint가 달린 첫 바디를 따라가며, 그 무게중심을 기준으로 보는 각도와 거리는 그대로 둔 채 평행이동합니다. 켜 두면 다음 방문에도 유지됩니다.

> ℹ️ MuJoCo는 **Z축이 위쪽**인 좌표계를 사용합니다. 바닥은 XY 평면이고 중력은 기본적으로 -Z 방향입니다. 자세한 내용은 [좌표계와 회전 표현](#doc:concept-coordinates)을 보세요.

## 보기 옵션 툴바

| 항목 | 설명 | 언제 쓰나 |
|---|---|---|
| 그림자 | 광원에 의한 그림자 표시 | 깊이감 확인. 느린 PC에서는 끄면 빨라집니다 |
| 와이어프레임 | 메시를 삼각형 선으로 표시 | 메시 해상도·삼각형 밀도 확인 |
| 투명 모드 | 모든 geom을 반투명하게 표시 | 안쪽의 관절 축, 충돌 형상, 겹침 확인 |
| 바디 프레임 축 | 각 바디의 로컬 좌표축(X 빨강, Y 초록, Z 파랑) 표시 | pos/quat가 의도대로인지 확인 |
| 무게중심(COM) | 각 바디의 질량 중심 표시 | 관성 설정 점검, 넘어지는 원인 분석 |
| 관절 축 | hinge/slide 관절의 회전·이동 축 표시 | 관절 axis가 맞는지 확인 |
| 접촉점·접촉력 | 접촉 위치와 접촉력 벡터 표시 | 관통, 떨림, 이상한 접촉 디버깅 |
| 사이트 | \`<site>\` 요소 표시 | 센서·텐던 부착점 확인 |
| geom 그룹 0~5 | 그룹별 geom 표시/숨김 | 시각용/충돌용 geom 분리 확인 |
| 카메라 리셋 | 기본 카메라 위치로 복귀 | 시점이 엉켰을 때 |
| 스크린샷(PNG) | 현재 3D 뷰를 PNG로 저장 | 문서·보고서용 이미지 |
| 🎯 카메라 따라가기 (플레이그라운드) | 선택한 바디(없으면 몸통)를 카메라가 따라감, 단축키 T | 보행 로봇·차량이 화면 밖으로 나갈 때 |

## geom 그룹 활용

MJCF의 \`<geom group="N">\` 속성(0~5)으로 geom을 분류할 수 있습니다. 관례적으로 많이 쓰는 방식은 다음과 같습니다(MuJoCo Menagerie 모델 다수가 이 관례를 따름).

- **그룹 2**: 시각용 메시 (\`contype="0" conaffinity="0"\`으로 충돌 제외)
- **그룹 3**: 충돌용 단순 형상
- **그룹 0**: 그룹을 지정하지 않은 기본 geom

\`\`\`xml
<default>
  <default class="visual">
    <geom group="2" contype="0" conaffinity="0"/>
  </default>
  <default class="collision">
    <geom group="3"/>
  </default>
</default>
\`\`\`

> 💡 그룹 3만 켜 보면 **실제 충돌에 쓰이는 형상**만 볼 수 있습니다. 로봇이 이상하게 부딪힌다면 먼저 충돌 형상을 확인하세요.

## 접촉 시각화 읽는 법

- 접촉점은 두 geom이 닿거나 \`margin\` 안에 들어온 위치입니다.
- 접촉력 화살표가 비정상적으로 길거나 깜빡인다면 관통, 너무 큰 timestep, 질량 비율 문제를 의심하세요. [문제 해결](#doc:faq-troubleshooting)을 참고하세요.
`,
  },
  // ───────────────────────────── 도구별 사용법 ─────────────────────────────
  {
    id: 'viewer',
    title: '뷰어 (Model Inspector)',
    category: 'tool',
    summary: '모델 트리, 통계, 선택 요소 속성, 관절 슬라이더, 키프레임으로 모델 구조를 검사하는 방법을 설명합니다.',
    keywords: ['뷰어', '인스펙터', '모델 트리', '통계', '관절 슬라이더', '기구학', '키프레임', 'viewer', 'inspector', 'qpos', 'nq', 'nv', 'keyframe'],
    related: ['view-controls', 'concept-body-geom-joint', 'concept-inertia', 'playground', 'tools'],
    body: `# 뷰어 (Model Inspector)

뷰어는 **물리를 돌리지 않고** 모델의 구조와 속성을 확인하는 페이지입니다. 새 모델을 받았거나 변환한 직후 "제대로 만들어졌는지" 점검하는 첫 단계로 쓰세요.

## 화면 구성

- **왼쪽**: 모델 트리 + 모델 통계
- **가운데**: 3D 뷰 ([조작 방법](#doc:view-controls))
- **오른쪽**: 선택한 요소의 속성
- **하단**: 관절 슬라이더, 키프레임 적용

## 모델 트리

바디의 부모-자식 계층을 그대로 보여 줍니다. 최상위는 항상 \`world\` 바디입니다. 각 바디 아래에는 그 바디에 속한 **관절(joint)**, **geom**, **사이트(site)** 가 표시됩니다.

1. 트리에서 항목을 클릭하면 3D 뷰에서 해당 바디가 하이라이트되고 오른쪽에 속성이 나옵니다.
2. 반대로 3D 뷰에서 바디를 클릭해도 트리의 해당 항목이 선택됩니다.
3. 이름이 없는 요소는 종류와 인덱스(예: geom #3)로 표시됩니다.

> 💡 이름을 붙여 두면 트리, 그래프, 스크립트 어디서든 찾기 쉽습니다. 특히 액추에이터·센서·관절에는 \`name\`을 꼭 붙이세요.

## 모델 통계

| 항목 | 의미 |
|---|---|
| nq | 위치 좌표 수 (\`qpos\` 길이). free 관절은 7, ball은 4, hinge/slide는 1 |
| nv | 자유도 수 (\`qvel\` 길이). free 6, ball 3, hinge/slide 1 |
| nu | 액추에이터 수 (\`ctrl\` 길이) |
| nbody | 바디 수 (world 포함) |
| ngeom | geom 수 |
| 총 질량 | 모든 바디 질량의 합 |
| timestep | 물리 스텝 간격(초). 기본값 0.002 |

> ℹ️ nq와 nv가 다른 이유: free/ball 관절의 회전은 쿼터니언(4개 값)으로 저장되지만 각속도는 3개 값이기 때문입니다.

## 선택 요소 속성

- **바디**: 이름, 부모, 위치(pos), 방향(quat), 질량, 관성(diaginertia), 무게중심 위치
- **관절**: 종류(free/ball/slide/hinge), 축, 범위(range), limited 여부, damping, stiffness, armature
- **geom**: 종류, 크기, 질량 기여, 마찰, contype/conaffinity, 그룹
- **사이트**: 위치, 크기, 소속 바디

> ⚠️ 질량이 0이거나 매우 작은 바디, 관성이 비정상적으로 큰 바디는 시뮬레이션 불안정의 흔한 원인입니다. [질량과 관성](#doc:concept-inertia)을 참고하고 도구 모음의 **모델 분석기**로 진단해 보세요.

## 관절 슬라이더 (기구학 확인)

물리 계산 없이 \`qpos\`만 바꿔서 자세를 확인합니다. 중력, 충돌, 액추에이터는 무시됩니다.

1. 하단 패널에 hinge/slide 관절마다 슬라이더가 나타납니다.
2. 범위(\`range\`)가 있는 관절은 그 범위 안에서, 범위가 없는 관절은 ±π 안에서 움직입니다.
3. 슬라이더를 움직이며 관절 **축 방향**, **회전 중심(관절 위치)**, **범위**가 의도대로인지 확인합니다.
4. 보기 옵션의 **관절 축**을 켜면 축이 화살표로 보여 더 확인하기 쉽습니다.

> 💡 "팔꿈치가 반대로 꺾인다"면 \`axis\` 부호를, "엉뚱한 곳을 중심으로 돈다"면 관절의 \`pos\` 또는 바디의 \`pos\`를 확인하세요.

## 키프레임 적용

모델에 \`<keyframe>\`이 정의되어 있으면 목록에서 골라 해당 자세(qpos)를 바로 적용할 수 있습니다. 초기 자세, 대기 자세(home) 등을 확인할 때 씁니다.

\`\`\`xml
<keyframe>
  <key name="home" qpos="0 -0.5 1.2 0"/>
</keyframe>
\`\`\`

## 활용 팁

- URDF·CAD 변환 직후에는 반드시 뷰어에서 관절 방향과 질량을 확인한 뒤 플레이그라운드로 넘어가세요.
- 바디 프레임 축과 COM 표시를 함께 켜면 관성 설정 오류를 빠르게 찾을 수 있습니다.
`,
  },
  {
    id: 'playground',
    title: '플레이그라운드 (Simulation)',
    category: 'tool',
    summary: '재생 제어, 액추에이터 조종, 물리 옵션, 그래프, 컨트롤러 스크립트, CSV 기록 등 시뮬레이션 페이지의 모든 기능을 설명합니다.',
    keywords: ['플레이그라운드', '시뮬레이션', '재생', '액추에이터', '물리 옵션', '그래프', '플롯', 'CSV', '기록', '중력', 'timestep', 'integrator', 'perturbation', 'simulation', 'plot', 'record'],
    related: ['playground-script', 'concept-actuators', 'concept-solver-options', 'concept-sensors', 'shortcuts'],
    body: `# 플레이그라운드 (Simulation)

플레이그라운드는 워크스페이스의 모델로 **실제 MuJoCo 물리 시뮬레이션**을 실행하는 페이지입니다.

## 재생 제어

| 컨트롤 | 단축키 | 설명 |
|---|---|---|
| 재생 / 일시정지 | Space | 시뮬레이션 시작·정지 |
| 한 스텝 | → | 일시정지 상태에서 timestep 하나만큼 진행 |
| 리셋 | Backspace | 초기 상태(qpos0, 또는 모델 기본 상태)로 되돌림 |
| 속도 | — | 0.1x ~ 4x. 느린 동작으로 접촉을 관찰하거나 빠르게 감기 |

화면에는 **시뮬레이션 시간**(\`data.time\`)과 **실시간 배율**이 표시됩니다. 실시간 배율이 설정한 속도보다 낮다면 브라우저가 계산을 따라가지 못하는 것입니다. 모델이 크거나 timestep이 매우 작을 때 발생합니다.

## 바디 끌기 (perturbation)

**Ctrl + 왼쪽 드래그**로 바디를 잡아당기면 마우스 방향으로 스프링 같은 힘이 가해집니다. 로봇을 밀어 보거나 물체를 던져 보며 안정성·충돌을 테스트할 수 있습니다.

## 액추에이터 패널

- 모델의 \`<actuator>\` 마다 슬라이더가 하나씩 생깁니다.
- 슬라이더 범위는 액추에이터의 \`ctrlrange\`입니다. ctrlrange가 없으면 기본 범위가 사용됩니다.
- **0으로 리셋** 버튼으로 모든 ctrl을 0으로 돌립니다.
- 슬라이더 값의 의미는 액추에이터 종류에 따라 다릅니다: motor는 **토크/힘**, position은 **목표 위치**, velocity는 **목표 속도**. [액추에이터](#doc:concept-actuators) 참고.

> ⚠️ 컨트롤러 스크립트가 실행 중이면 스크립트가 매 스텝 \`data.ctrl\`을 덮어쓰므로 슬라이더 값이 무시될 수 있습니다.

## 관절 상태

각 관절의 **qpos**(위치)와 **qvel**(속도)이 실시간으로 표시됩니다. hinge 관절은 라디안·라디안/초, slide 관절은 미터·미터/초 단위입니다.

## 물리 옵션

모델의 \`<option>\` 값을 실행 중에 바꿔 볼 수 있습니다. (원본 XML은 바뀌지 않습니다. 영구 반영하려면 에디터에서 \`<option>\`을 수정하세요.)

| 옵션 | 설명 |
|---|---|
| 중력 on/off · 벡터 | 기본 \`0 0 -9.81\`. 끄면 무중력 |
| timestep | 스텝 간격(초). 작을수록 정확·안정하지만 느림. 기본 0.002 |
| 적분기 | Euler(기본), RK4, implicit, implicitfast |
| 접촉 on/off | 끄면 모든 충돌이 무시됨 (기구학/동역학만 보기) |
| 반복 횟수 | 제약 솔버 최대 반복(iterations) |

자세한 의미는 [솔버와 물리 옵션](#doc:concept-solver-options)을 보세요.

## 키프레임 불러오기

\`<keyframe>\`에 정의된 상태(qpos, qvel, ctrl, act 등)로 시뮬레이션 상태를 바꿉니다. 로봇을 서 있는 자세에서 시작하게 하거나 특정 상황을 반복 재현할 때 유용합니다.

## 그래프

1. 그래프 패널에서 신호 종류(**qpos / qvel / ctrl / sensordata**)와 항목을 고릅니다.
2. 여러 신호를 함께 띄워 비교할 수 있습니다.
3. 시뮬레이션이 진행되는 동안 실시간으로 플롯됩니다.

> 💡 PD 게인을 조정할 때 목표값(ctrl)과 실제 위치(qpos)를 함께 띄우면 오버슈트·진동을 바로 확인할 수 있습니다.

## 컨트롤러 스크립트

매 물리 스텝마다 실행되는 JavaScript 함수 \`control(model, data, t)\`를 작성해 적용합니다. 사인파, PD 제어 예제 템플릿이 준비되어 있습니다. 자세한 API와 예제는 [컨트롤러 스크립트](#doc:playground-script) 문서를 보세요.

## 기록 (CSV)

1. **녹화 시작**을 누르면 매 스텝(또는 기록 주기마다)의 시간과 상태 값이 메모리에 쌓입니다.
2. **녹화 정지** 후 **다운로드**로 CSV 파일을 받습니다.
3. Excel, Python(pandas), MATLAB 등에서 분석할 수 있습니다.

> ⚠️ 아주 긴 녹화는 메모리를 많이 씁니다. 필요한 구간만 녹화하세요.

## 자주 겪는 상황

- **누르자마자 모델이 폭발한다** → timestep을 줄이거나 implicitfast 적분기를 써 보세요. [문제 해결](#doc:faq-troubleshooting)
- **물체가 바닥을 뚫고 떨어진다** → 바닥 geom이 있는지, contype/conaffinity가 맞는지 확인. [접촉](#doc:concept-contacts)
- **로봇이 힘없이 주저앉는다** → 액추에이터 게인(kp) 또는 gear가 너무 작거나, ctrlrange/forcerange가 너무 좁을 수 있습니다.
`,
  },
  {
    id: 'playground-script',
    title: '컨트롤러 스크립트 API',
    category: 'tool',
    summary: '플레이그라운드에서 매 스텝 실행되는 control(model, data, t) 함수의 API와 사인파·PD·뱅뱅·센서 예제를 설명합니다.',
    keywords: ['스크립트', '컨트롤러', '제어', 'JavaScript', 'control', 'ctrl', 'PD', '사인파', 'sine', 'bang-bang', 'sensordata', 'qpos', 'qvel', 'script', 'controller'],
    related: ['playground', 'concept-actuators', 'concept-sensors'],
    body: `# 컨트롤러 스크립트 API

플레이그라운드의 컨트롤러 스크립트 패널에서는 **매 물리 스텝마다 호출되는 JavaScript 함수**를 작성해 로봇을 제어할 수 있습니다.

## 기본 형태

함수 이름과 인자는 반드시 다음과 같아야 합니다.

\`\`\`js
function control(model, data, t) {
  // 매 물리 스텝마다 호출됩니다.
  // data.ctrl[i] 에 값을 쓰면 i번째 액추에이터 입력이 됩니다.
}
\`\`\`

1. 스크립트를 작성합니다. (또는 예제 템플릿 선택: 사인파, PD 제어)
2. **적용**을 누릅니다.
3. 재생(Space)하면 매 스텝 \`control\`이 호출된 뒤 물리가 진행됩니다.

- 함수는 **아무것도 반환하지 않아도 됩니다.** \`data.ctrl\`에 값을 쓰는 것으로 충분합니다.
- 스크립트에서 **오류가 발생하면 스크립트 실행이 중지**되고 오류 메시지가 스크립트 패널에 표시됩니다. 수정 후 다시 적용하세요.

## 사용할 수 있는 값

| 이름 | 설명 |
|---|---|
| \`t\` | 현재 시뮬레이션 시간(초). \`data.time\`과 같음 |
| \`data.time\` | 시뮬레이션 시간(초) |
| \`data.ctrl[i]\` | i번째 액추에이터 입력 (쓰기). 길이 \`model.nu\` |
| \`data.qpos[i]\` | 일반화 좌표(관절 위치). 길이 nq |
| \`data.qvel[i]\` | 일반화 속도. 길이 nv |
| \`data.sensordata[i]\` | 센서 출력값을 이어 붙인 배열 |
| \`model.nu\` | 액추에이터 수 |
| \`model.opt.timestep\` | 물리 스텝 간격(초) |

> ⚠️ 인덱스는 **선언 순서**를 따릅니다. \`data.ctrl[0]\`은 XML의 \`<actuator>\` 안 첫 번째 액추에이터입니다. \`qpos\` 인덱스는 관절 선언 순서이지만, **free 관절은 7칸(위치 3 + 쿼터니언 4), ball 관절은 4칸**을 차지하므로 뒤 관절의 인덱스가 밀립니다. 뷰어의 모델 통계와 관절 상태 패널에서 확인하세요.

> ℹ️ 별도의 헬퍼 객체(예: ctx)는 제공되지 않습니다. 시그니처는 항상 \`control(model, data, t)\`입니다. 여러 스텝에 걸친 상태를 저장하고 싶다면 함수 바깥에 변수를 선언하세요.

## 예제 1: 사인파

모든 액추에이터에 주기 2초, 진폭 0.5의 사인파를 넣습니다.

\`\`\`js
function control(model, data, t) {
  const amp = 0.5;
  const freq = 0.5; // Hz
  for (let i = 0; i < model.nu; i++) {
    // 액추에이터마다 위상을 조금씩 다르게
    data.ctrl[i] = amp * Math.sin(2 * Math.PI * freq * t + i * 0.5);
  }
}
\`\`\`

## 예제 2: PD 제어로 목표 자세 유지

**motor** 액추에이터(토크 입력)로 관절을 목표 각도에 붙잡아 두는 예제입니다. 각 액추에이터 i가 hinge 관절 i를 구동하고, 관절이 qpos/qvel의 i번째에 있다고 가정합니다(free 관절이 없는 고정 베이스 로봇).

\`\`\`js
const target = [0.0, -0.8, 1.2, 0.0, 0.5, 0.0];
const kp = 50;
const kd = 2;

function control(model, data, t) {
  for (let i = 0; i < model.nu; i++) {
    const q = data.qpos[i];
    const qd = data.qvel[i];
    const qref = target[i] !== undefined ? target[i] : 0;
    data.ctrl[i] = kp * (qref - q) - kd * qd;
  }
}
\`\`\`

> 💡 액추에이터가 이미 **position** 타입이면 MuJoCo가 내부에서 PD를 해 주므로 \`data.ctrl[i] = qref\`처럼 목표 위치만 넣으면 됩니다.

> ⚠️ 계산된 토크가 \`ctrlrange\`를 넘으면 MuJoCo가 잘라냅니다(\`ctrllimited\`일 때). 게인이 너무 크면 timestep에 비해 시스템이 딱딱해져 진동하거나 발산할 수 있습니다.

## 예제 3: 뱅뱅(bang-bang) 제어

목표 위치보다 작으면 최대 힘, 크면 최소 힘을 줍니다. 슬라이더(slide 관절)나 카트를 왕복시키는 간단한 예입니다.

\`\`\`js
let direction = 1;

function control(model, data, t) {
  const x = data.qpos[0];
  if (x > 0.3) direction = -1;
  if (x < -0.3) direction = 1;
  data.ctrl[0] = direction * 1.0; // ctrlrange 끝값 사용
}
\`\`\`

## 예제 4: 센서 값 읽기

센서는 XML의 \`<sensor>\` 선언 순서대로 \`data.sensordata\`에 이어 붙습니다. 센서마다 차원이 다릅니다: \`jointpos\`·\`touch\`는 1, \`accelerometer\`·\`gyro\`·\`framepos\`는 3, \`framequat\`는 4.

\`\`\`xml
<sensor>
  <touch name="foot" site="foot_site"/>          <!-- sensordata[0] -->
  <accelerometer name="imu_acc" site="imu"/>     <!-- sensordata[1..3] -->
</sensor>
\`\`\`

\`\`\`js
function control(model, data, t) {
  const footForce = data.sensordata[0];
  const accZ = data.sensordata[3];
  // 발이 땅에 닿으면 첫 번째 액추에이터를 멈춘다
  if (footForce > 1.0) {
    data.ctrl[0] = 0;
  } else {
    data.ctrl[0] = 0.5 * Math.sin(4 * t);
  }
}
\`\`\`

## 예제 5: 일정 주기로만 제어 (제어 주기 < 물리 주기)

실제 로봇처럼 제어 주기를 물리 timestep보다 길게 하려면 마지막 제어 시각을 기억해 둡니다.

\`\`\`js
const controlDt = 0.01; // 100 Hz
let lastT = -1;
let u = 0;

function control(model, data, t) {
  if (t - lastT >= controlDt - 1e-9) {
    lastT = t;
    u = -10 * data.qpos[0] - 1 * data.qvel[0];
  }
  data.ctrl[0] = u; // 다음 갱신까지 이전 값 유지 (zero-order hold)
}
\`\`\`

## 주의 사항

- 함수는 매 스텝 호출되므로(기본 timestep 0.002초 → 초당 500회) 무거운 계산이나 \`console.log\` 남발은 시뮬레이션을 느리게 합니다.
- 리셋(Backspace)해도 함수 바깥 전역 변수는 초기화되지 않을 수 있습니다. \`t\`가 0 근처일 때 상태를 초기화하는 코드를 넣으면 안전합니다.
- NaN이나 Infinity를 ctrl에 쓰면 시뮬레이션이 불안정해집니다.
`,
  },
  {
    id: 'editor',
    title: 'MJCF 에디터',
    category: 'tool',
    summary: '3D에서 클릭·드래그(이동·회전·크기 기즈모)로 MJCF를 편집하고, 선택한 요소의 XML 위치를 하이라이트하는 그래픽 에디터 사용법.',
    keywords: ['에디터', '기즈모', '하이라이트', '구조 트리', '속성 패널', 'gizmo', 'outline', '편집기', 'XML', 'MJCF', '스니펫', '자동 적용', '포맷', '컴파일 오류', '요소 레퍼런스', 'editor', 'snippet', 'compile', 'error'],
    related: ['mjcf-cheatsheet', 'mjcf-templates', 'concept-mjcf-structure', 'workspace', 'shortcuts'],
    body: `# MJCF 에디터

MJCF(MuJoCo XML)를 **그래픽 툴처럼** 편집하는 페이지입니다. 3D 뷰에서 물체를 클릭해 끌어 옮기면 XML이 바로 고쳐지고, 선택한 요소의 **XML 위치가 노랗게 하이라이트**됩니다. 반대로 XML이나 구조 트리에서 요소를 고르면 3D에서 해당 부분이 강조됩니다.

## 화면 구성

| 영역 | 내용 |
|---|---|
| 왼쪽 · **구조** 탭 | MJCF 요소 트리(worldbody → body → geom/joint/site …). 클릭으로 선택, 더블클릭으로 초점, 끌어다 놓아 부모 바꾸기, 우클릭 메뉴 |
| 왼쪽 · **파일** 탭 | 워크스페이스 파일 목록(추가·이름 변경·메인 지정·삭제) |
| 가운데 · **편집 툴바** | 선택/이동/회전/크기 도구, 좌표계, 스냅, 선택 단위, 추가·복제·삭제·초점, 실행 취소 |
| 가운데 · **3D 뷰** | 설계 자세(qpos0)로 그린 모델. 선택한 요소는 파란 발광 + 주황 경계 상자로 표시 |
| 오른쪽 위 · **속성** 탭 | 선택한 요소의 변환(위치·회전), 형상(타입·크기·색·재질), 모든 속성 편집 |
| 오른쪽 위 · **레퍼런스** 탭 | 요소 설명과 속성 목록(공식 문서 링크) |
| 오른쪽 아래 | XML 코드 에디터 + 컴파일 콘솔 |

가운데와 오른쪽 사이, 속성과 코드 사이의 경계선은 끌어서 크기를 바꿀 수 있습니다.

## 3D ↔ XML 연결

- **3D에서 클릭** → 해당 geom(또는 바디)이 선택되고 XML의 그 요소 범위가 하이라이트되며 코드가 그 위치로 스크롤됩니다. 여는 태그 줄은 더 진하게 표시됩니다.
- **XML에서 커서 이동** → 커서가 있는 요소가 3D에서 강조됩니다. joint·site·inertial을 고르면 소속 바디가, actuator·sensor를 고르면 그것이 가리키는 관절/site의 바디가 강조됩니다.
- **구조 트리 클릭** → 3D와 XML이 함께 따라갑니다.
- 선택 단위: 툴바의 **geom / 바디** 버튼(B) — 클릭이 geom 하나를 고를지 바디 전체를 고를지 정합니다. **Alt+클릭**은 반대 단위로 고릅니다. 속성 패널 위의 경로(worldbody › arm › …)를 눌러 상위 바디로 올라갈 수도 있습니다(↑ 키).

> 💡 연결은 **메인 XML 파일**에서 동작합니다. include된 파일이나 replicate로 생성된 요소는 3D에서 선택은 되지만 기즈모 편집은 되지 않습니다.

## 그래픽 편집 도구

| 도구 | 키 | 동작 → XML 반영 |
|---|---|---|
| 선택 | Q | 선택만(기즈모 숨김) |
| 이동 | W | 화살표/평면을 끌어 이동 → \`pos\` (fromto geom은 \`fromto\`) |
| 회전 | E | 고리를 끌어 회전 → \`quat\` (원래 \`euler\`로 썼다면 compiler의 angle·eulerseq 규칙대로 \`euler\` 유지) |
| 크기 | R | 상자를 끌어 크기 조절 → \`size\` (sphere·capsule·cylinder·box·ellipsoid. 메시는 에셋의 scale로 조절) |
| 월드/로컬 | X | 기즈모 축을 월드 축 또는 요소 자신의 축에 맞춤 |
| 스냅 | — | 이동 1 cm · 회전 15° · 크기 10% 단위 |

값은 **부모 좌표계 기준**으로 계산되어 적힙니다(중간의 \`<frame>\` 포함). 편집 중에는 키프레임이 아닌 설계 자세(qpos0)를 보여 주므로 화면 위치와 XML 값이 일치합니다.

## 추가 · 복제 · 삭제 · 옮기기

- **＋ 추가**: 상자·구·캡슐·원기둥·타원체 geom, 자유 물체(freejoint)·힌지 링크·슬라이드 링크·빈 바디, 관절·site·카메라·조명. 선택한 바디 안(없으면 worldbody, 카메라 시점 중심)에 이름이 겹치지 않게 들어갑니다.
- **복제 (Ctrl+D)**: 선택 요소를 바로 뒤에 복사하고 이름을 새로 붙인 뒤 X로 0.15 m 비켜 놓습니다.
- **삭제 (Delete)**: 다른 요소가 이름으로 참조하고 있으면 먼저 경고합니다.
- **트리에서 끌어다 놓기**: body/geom/site 등을 다른 body·worldbody·frame 위에 놓으면 그 안으로 옮겨집니다(pos는 새 부모 기준으로 그대로 유지).
- **실행 취소 / 다시 실행**: Ctrl+Z / Ctrl+Y. 시각 편집 한 번이 한 단계입니다.

## 속성 패널

- **변환**: 위치 X/Y/Z, 회전 X/Y/Z(°). 축 라벨(X·Y·Z)을 **좌우로 드래그**하면 값이 연속으로 바뀌고 3D가 실시간으로 따라옵니다(Shift 10배, Alt 0.1배).
- **형상**: geom 타입, 타입별 크기(반지름·반길이·반폭), 메시 선택, 색상(rgba)과 불투명도, 재질.
- **속성**: 요소에 적힌 모든 속성을 직접 수정(Enter로 반영), ✕로 삭제, **＋ 속성 추가**로 레퍼런스에 있는 속성을 기본값과 함께 추가.

편집은 해당 속성 글자만 바꾸므로 **주석과 들여쓰기는 그대로** 남습니다.

## 코드 에디터

- XML **구문 강조**와 **줄 번호**, **Tab** 들여쓰기, **Ctrl + S** 적용(컴파일)
- **자동** 적용: 입력을 멈추면 0.7초 뒤 컴파일
- **⇥ 포맷**: 들여쓰기 정리 · **스니펫**: 자주 쓰는 블록 삽입 · **♻**: MuJoCo 해석 결과로 정규화(mj_saveLastXML)
- **⬇ / zip**: 현재 파일 / 프로젝트 전체 다운로드

## 오류·경고 콘솔

컴파일에 실패하면 MuJoCo가 돌려준 오류 메시지가 표시되고, 가능하면 **오류가 난 줄**이 강조됩니다. 오류가 있는 동안 미리보기는 마지막으로 성공한 모델을 유지합니다.

자주 보는 오류 메시지:

| 메시지 (일부) | 원인과 해결 |
|---|---|
| \`XML parse error\` | 태그가 닫히지 않았거나 따옴표 누락. 해당 줄 주변 확인 |
| \`unrecognized attribute\` | 철자 오류이거나 그 요소에 없는 속성 |
| \`unrecognized element\` | 잘못된 위치(부모)에 쓴 요소. 예: \`<geom>\`을 \`<actuator>\` 안에 |
| \`could not open file\` / \`resource not found\` | 메시·텍스처 경로가 틀림. [워크스페이스 경로 규칙](#doc:workspace) |
| \`mass and inertia of moving bodies must be larger than mjMINVAL\` | 질량 0인 움직이는 바디. [질량과 관성](#doc:concept-inertia) |
| \`repeated name\` | 같은 종류의 요소에 중복 이름 |
| \`unknown default class\` | 정의되지 않은 class 참조 |

## 추천 작업 흐름

1. [MJCF 템플릿](#doc:mjcf-templates)이나 **＋ 추가** 메뉴로 뼈대를 만듭니다.
2. 3D에서 기즈모로 배치하고, 속성 패널에서 크기·색·관절 축을 다듬습니다. XML 하이라이트로 무엇이 바뀌는지 확인합니다.
3. 바디 하나를 추가할 때마다 관절 축·위치가 맞는지 뷰어 슬라이더로 점검합니다.
4. 완성되면 **플레이그라운드에서 열기**로 동역학을 확인합니다.

> ⚠️ 자동 적용은 큰 모델(메시가 많은 로봇)에서는 컴파일이 자주 일어나 느릴 수 있습니다. 그럴 땐 끄고 Ctrl+S로 적용하세요.
`,
  },
  {
    id: 'urdf',
    title: 'URDF → MJCF 변환기',
    category: 'tool',
    summary: 'URDF와 메시를 업로드해 MuJoCo 내장 파서로 MJCF로 변환하고, 옵션·결과·후처리를 확인하는 방법을 설명합니다.',
    keywords: ['URDF', '변환', 'ROS', 'package://', 'fusestatic', 'discardvisual', 'balanceinertia', 'freejoint', '액추에이터 자동 생성', 'convert', 'xacro'],
    related: ['concept-urdf-vs-mjcf', 'concept-meshes', 'concept-actuators', 'faq-troubleshooting', 'viewer'],
    body: `# URDF → MJCF 변환기

ROS에서 쓰는 URDF 로봇 모델을 MuJoCo의 MJCF로 변환합니다. 변환은 **MuJoCo 엔진에 내장된 URDF 파서**로 컴파일한 뒤 \`mj_saveLastXML\`로 MJCF를 저장하는 방식이라, 공식 \`compile\` 도구로 변환한 것과 같은 결과를 얻습니다. 여기에 바닥·조명·액추에이터 추가 같은 후처리를 더합니다.

## 1. 파일 업로드

- URDF 파일과 메시 파일을 함께 올립니다. **폴더 전체** 또는 **zip**으로 올리는 것이 가장 편합니다.
- \`package://패키지명/meshes/base.stl\` 같은 경로와 상대 경로는 **업로드된 파일명과 자동 매칭**됩니다.
- 메시는 MuJoCo가 읽을 수 있는 **STL, OBJ, MSH** 형식이어야 합니다. DAE(Collada) 메시는 MuJoCo가 직접 읽지 못하므로 미리 STL/OBJ로 바꾸세요. ([CAD 임포트](#doc:cad)에서 DAE를 읽어 변환할 수 있습니다.)

> ⚠️ **xacro** 파일은 바로 변환할 수 없습니다. ROS 환경에서 \`xacro robot.urdf.xacro > robot.urdf\`로 먼저 URDF를 생성하세요.

## 2. 변환 옵션

| 옵션 | 설명 |
|---|---|
| 바닥·조명 추가 | 바닥 plane과 조명을 추가해 바로 시뮬레이션 가능하게 함 |
| 베이스 고정 / 자유 | 고정: 루트 링크가 world에 붙음(로봇 팔). 자유: 루트에 \`<freejoint>\` 추가(이동 로봇, 휴머노이드) |
| 액추에이터 자동 생성 | 없음 / motor / position / velocity. position이면 kp 지정 |
| 시각 메시 유지 | \`discardvisual="false"\`. URDF의 visual 메시를 보존 (기본 변환은 visual을 버림) |
| 고정 링크 병합 | \`fusestatic\`. fixed 관절로 연결된 링크를 부모 바디에 합침 |
| 관성 보정 | \`balanceinertia\`. 삼각 부등식을 만족하지 않는 관성 값을 보정 |
| 기본 timestep | 생성될 \`<option timestep>\` 값 |

### 옵션 선택 가이드

- **로봇 팔**: 베이스 고정 + position 액추에이터(kp 50~500 정도부터 시작)
- **이동 로봇/휴머노이드**: 베이스 자유 + 바닥 추가
- **시각 품질이 중요**: 시각 메시 유지 ON. 이때 visual geom은 충돌에서 빼는 것이 좋습니다(그룹 분리).
- **fixed 관절로 센서 프레임을 많이 붙인 URDF**: fusestatic ON이면 바디 수가 줄어 깔끔하지만, 병합된 링크 이름으로는 접근할 수 없게 됩니다. 그 프레임이 필요하면 OFF로 두세요.
- **"inertia must satisfy A + B >= C" 오류**: 관성 보정 ON

## 3. 결과 확인

- **MJCF 코드**: 생성된 XML
- **3D 미리보기**: 변환된 모델
- **변환 로그/경고**: 누락 메시, 무시된 태그, 보정된 관성 등
- **원본 대비 요약**: URDF의 링크·관절 수와 MJCF의 바디·관절 수 비교 (fusestatic을 켜면 바디 수가 줄어드는 것이 정상)

## 4. 다음 동작

- **zip 다운로드**: MJCF + 메시를 묶어 받기
- **에디터에서 열기 / 플레이그라운드에서 열기**: 워크스페이스로 보내 계속 작업
- **라이브러리에 저장**: 내 컬렉션에 보관

## 변환 후 꼭 확인할 것

1. 뷰어에서 관절 슬라이더로 각 관절의 **축·방향·범위** 확인 (URDF는 라디안을 쓰고, \`mj_saveLastXML\`로 저장된 MJCF도 \`<compiler angle="radian"/>\`을 사용합니다. 직접 수정할 때 각도를 도 단위로 쓰지 않도록 주의)
2. 바디 **질량**이 0이거나 비정상적으로 작지 않은지 (URDF에 \`<inertial>\`이 없는 링크)
3. 충돌 형상: URDF collision 메시는 MuJoCo에서 **볼록 껍질(convex hull)** 로 처리됩니다. 오목한 부분이 메워지는 것이 정상입니다.
4. 액추에이터 게인과 ctrlrange가 실제 로봇 사양과 맞는지 (URDF \`<limit effort>\`는 forcerange 등으로 반영될 수 있음)

> 💡 URDF 안에 \`<mujoco><compiler .../></mujoco>\` 확장 태그를 넣어 변환 옵션을 지정할 수도 있습니다. [URDF와 MJCF의 차이](#doc:concept-urdf-vs-mjcf)를 참고하세요.
`,
  },
  {
    id: 'cad',
    title: 'CAD 임포트 (기구도면 → MJCF)',
    category: 'tool',
    summary: 'STEP/IGES/STL 등 CAD 파일을 불러와 파트를 링크로 묶고 관절·질량·충돌 형상을 지정해 MJCF 로봇을 만드는 방법을 설명합니다.',
    keywords: ['CAD', 'STEP', 'STP', 'IGES', 'STL', 'OBJ', 'PLY', 'glTF', 'GLB', '3MF', 'DAE', 'Collada', '기구도면', '어셈블리', '링크', '관절', 'OpenCascade', 'import'],
    related: ['concept-meshes', 'concept-body-geom-joint', 'concept-inertia', 'concept-coordinates', 'tools'],
    body: `# CAD 임포트 (기구도면 → MJCF)

SolidWorks, Fusion 360, Inventor, FreeCAD 등에서 내보낸 기구 도면을 불러와 **움직이는 MuJoCo 모델**로 조립하는 도구입니다.

## 지원 형식

| 형식 | 확장자 | 비고 |
|---|---|---|
| STEP | .step, .stp | 어셈블리 트리 유지. OpenCascade WASM으로 메시화 |
| IGES | .iges, .igs | OpenCascade WASM |
| STL | .stl | 단일 메시 |
| OBJ | .obj | |
| PLY | .ply | |
| glTF / GLB | .gltf, .glb | |
| 3MF | .3mf | |
| DAE (Collada) | .dae | |

> ℹ️ STEP/IGES는 정확한 곡면(B-rep) 데이터를 삼각형 메시로 바꾸는 과정이 필요해 큰 어셈블리는 불러오는 데 시간이 걸립니다. 진행 중에는 탭을 닫지 마세요.

## 1. 불러오기와 단위·좌표계

1. 파일을 업로드하거나 드래그 앤 드롭합니다.
2. **단위**를 선택합니다: mm / cm / m / inch. 대부분의 기계 CAD는 **mm**입니다. MuJoCo는 **미터(m)** 를 쓰므로 단위를 잘못 고르면 모델이 1000배 커지거나 작아집니다.
3. **좌표계**: CAD가 Y-up이면 **Y-up → Z-up 변환**을 고르세요. MuJoCo는 Z-up입니다. glTF는 규격상 Y-up입니다.

> ⚠️ 모델이 거대하게 보이거나 점처럼 작다면 단위를, 옆으로 누워 있다면 좌표계 설정을 확인하세요.

## 2. 파트를 링크(바디)로 묶기

- 파트 목록에는 STEP 어셈블리 트리가 그대로 표시됩니다.
- **함께 움직이는 파트들을 선택**해 하나의 **링크(바디)** 로 묶습니다. 예: 볼트, 브래킷, 하우징이 모두 상완(upper arm)에 붙어 함께 움직인다면 한 링크로.
- 링크 하나 = MJCF의 \`<body>\` 하나가 됩니다.

## 3. 링크별 설정

| 설정 | 설명 |
|---|---|
| 이름 | 바디 이름 (영문 권장, 중복 불가) |
| 부모 링크 | 계층 구조. 최상위 링크(베이스)는 world가 부모 |
| 관절 종류 | fixed(관절 없음) / hinge(회전) / slide(직선) / ball(구면) / free(6자유도) |
| 관절 축 | X / Y / Z / 사용자 지정 벡터 |
| 관절 기준점 | 바운딩박스 중심/최소/최대, **3D 화면 클릭으로 지정**, 직접 입력 |
| 범위 | 관절 한계(hinge는 도, slide는 m) |
| 질량 또는 밀도 | 직접 질량을 주거나 재료 밀도(예: 알루미늄 2700, 강철 7850, ABS 약 1050 kg/m³)로 계산 |
| 색상 | 시각 색상 (rgba) |
| 충돌 형상 | 메시 convex / 박스 / 구 / 캡슐 / 원기둥 / 없음 |

### 관절 기준점 잡는 요령

회전 관절은 **회전축이 지나는 점**을 정확히 지정해야 합니다.

1. 축 방향(X/Y/Z)을 먼저 정합니다.
2. 3D 화면에서 **축(샤프트, 베어링, 핀)의 중심**을 클릭하거나, 원통형 부품을 기준으로 바운딩박스 중심을 사용합니다.
3. 숫자를 알고 있다면 직접 입력합니다.
4. 생성 후 뷰어의 관절 슬라이더로 회전이 자연스러운지 확인합니다.

### 충돌 형상 선택 요령

- **박스/구/캡슐/원기둥**: 가장 빠르고 안정적. 가능하면 이걸 쓰세요.
- **메시 convex**: 형상을 대략 따르지만 볼록 껍질이라 오목한 부분(그리퍼 안쪽 등)이 메워집니다.
- **없음**: 충돌이 필요 없는 장식 부품.

## 4. 전역 옵션

- **바닥 추가**: 바닥 plane과 조명 추가
- **액추에이터 자동 생성**: 각 관절에 액추에이터 추가
- **베이스 고정**: 최상위 링크를 world에 고정. 끄면 free 관절로 떨어지는 물체가 됨

## 5. MJCF 생성

**[MJCF 생성]** 을 누르면 워크스페이스에 XML과 \`meshes/*.stl\`이 만들어집니다. 이후 에디터나 플레이그라운드로 이동하거나 zip으로 다운로드할 수 있습니다.

> 💡 CAD 메시는 삼각형 수가 매우 많은 경우가 흔합니다. 도구 모음의 **메시 분석기**로 삼각형 수를 확인하고, 수십만 개가 넘으면 CAD에서 내보낼 때 해상도를 낮추세요. [메시 다루기](#doc:concept-meshes)

> ⚠️ 밀도로 질량을 계산하면 메시가 **닫힌(watertight) 형상**이어야 부피가 정확합니다. 얇은 판이나 열린 표면은 질량을 직접 입력하세요.
`,
  },
  {
    id: 'library',
    title: '에셋 라이브러리',
    category: 'tool',
    summary: '기본 에셋, 내 컬렉션, 온라인 탭으로 모델을 찾고 보관·백업하는 방법을 설명합니다.',
    keywords: ['라이브러리', '에셋', '컬렉션', '백업', '복원', '태그', '검색', 'library', 'asset', 'collection', 'backup', 'sample', '샘플'],
    related: ['library-online', 'workspace', 'quickstart'],
    body: `# 에셋 라이브러리

모델을 찾고, 열고, 모아 두는 곳입니다. 세 개의 탭으로 구성됩니다. 모든 탭에서 **검색**과 **카테고리/태그 필터**를 쓸 수 있습니다.

## 탭 1: 기본 에셋

MuJoCo Studio에 내장된 MJCF 예제 모델 모음입니다. 인터넷 연결 없이 바로 쓸 수 있습니다.

| 카테고리 | 어떤 모델이 있나 |
|---|---|
| 기초 도형 | 상자·구·캡슐 같은 기본 geom을 이용한 간단한 장면 |
| 기구/메커니즘 | 진자, 링크 기구 등 관절과 구속을 보여 주는 메커니즘 |
| 로봇 | 액추에이터가 달린 간단한 로봇 모델 |
| 물리 현상 | 마찰, 충돌, 스프링 등 물리 효과를 관찰하는 장면 |
| 환경/지형 | 바닥, 경사, 장애물 등 환경 구성 |

각 카드에는 썸네일, 이름, 설명, 태그와 세 개의 버튼이 있습니다.

- **[뷰어]**: 구조를 살펴보기
- **[플레이그라운드]**: 바로 시뮬레이션
- **[에디터]**: XML을 열어 수정

> 💡 MJCF를 배우는 가장 빠른 방법은 기본 에셋을 에디터로 열어 속성을 하나씩 바꿔 보는 것입니다.

## 탭 2: 내 컬렉션

직접 모은 모델을 보관합니다. 브라우저 IndexedDB에 저장됩니다.

- **현재 프로젝트 저장**: 지금 워크스페이스를 컬렉션에 추가 (상단 바의 [라이브러리에 저장]과 같음)
- **파일에서 추가**: XML/URDF/zip/폴더를 직접 컬렉션에 추가
- **편집**: 이름, 태그, 메모 수정
- **삭제**: 컬렉션에서 제거
- **전체 백업(zip)**: 컬렉션 전체를 zip 하나로 내려받기
- **복원**: 백업 zip에서 컬렉션 되살리기

> ⚠️ 내 컬렉션은 이 브라우저에만 저장됩니다. 브라우저 데이터를 지우면 사라지므로 **주기적으로 전체 백업**을 받아 두세요. 다른 PC로 옮길 때도 백업 → 복원을 사용합니다.

> 💡 태그를 잘 붙여 두면(예: "팔", "그리퍼", "실험용", "완성") 모델이 많아져도 필터로 빠르게 찾을 수 있습니다.

## 탭 3: 온라인

MuJoCo Menagerie와 MuJoCo 공식 예제 모델을 GitHub에서 메시까지 자동으로 가져옵니다. 임의의 GitHub raw URL도 가져올 수 있습니다. 자세한 내용은 [온라인 모델 가져오기](#doc:library-online)를 보세요.
`,
  },
  {
    id: 'library-online',
    title: '온라인 모델 가져오기 (Menagerie·공식 예제)',
    category: 'tool',
    summary: 'MuJoCo Menagerie와 공식 예제 모델, 임의의 GitHub raw URL에서 모델과 메시를 가져오는 방법과 주의 사항을 설명합니다.',
    keywords: ['온라인', 'Menagerie', '메나저리', 'GitHub', 'raw', 'URL', '다운로드', '라이선스', 'license', 'online', 'download', 'Franka', 'UR5e', 'Unitree'],
    related: ['library', 'faq-general', 'faq-troubleshooting', 'workspace'],
    body: `# 온라인 모델 가져오기

에셋 라이브러리의 **온라인** 탭에서는 인터넷의 공개 MuJoCo 모델을 워크스페이스로 바로 가져올 수 있습니다.

> ⚠️ 이 기능은 **네트워크 연결이 필요**합니다. 회사·학교 방화벽이나 프록시가 \`raw.githubusercontent.com\`을 막고 있으면 실패할 수 있습니다.

## MuJoCo Menagerie

[MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie)는 Google DeepMind가 관리하는 고품질 로봇 모델 모음입니다. 로봇 팔(Franka, UR5e, Kinova 등), 사족 보행 로봇, 휴머노이드, 그리퍼, 핸드 등이 포함되어 있습니다.

1. 목록에서 모델을 고릅니다.
2. **가져오기**를 누르면 메인 XML을 내려받고, XML이 참조하는 **메시·텍스처까지 자동으로** 받아 워크스페이스에 넣습니다.
3. 완료되면 뷰어/플레이그라운드/에디터로 엽니다.

> 💡 Menagerie의 각 모델 폴더에는 보통 로봇만 있는 파일(예: \`panda.xml\`)과 바닥·조명이 포함된 \`scene.xml\`이 있습니다. 바로 시뮬레이션하려면 **scene.xml**을 메인 파일로 쓰세요.

## MuJoCo 공식 예제

[MuJoCo 저장소](https://github.com/google-deepmind/mujoco)의 \`model/\` 폴더에 있는 예제(휴머노이드, 천·플렉스, 복합 객체, 텐던 예제 등)를 가져옵니다. MuJoCo 기능을 배우기에 좋습니다.

## 임의의 GitHub raw URL

GitHub에 공개된 다른 MJCF 모델도 가져올 수 있습니다.

1. GitHub에서 XML 파일을 열고 **Raw** 버튼을 눌러 주소를 복사합니다.
2. URL 입력란에 붙여 넣고 가져옵니다.
3. 메시 경로는 XML 위치와 \`<compiler meshdir>\`를 기준으로 같은 저장소에서 자동으로 찾습니다.

URL 형식 규칙:

\`\`\`text
https://raw.githubusercontent.com/<사용자>/<저장소>/<브랜치>/<경로>/model.xml
\`\`\`

- \`github.com/.../blob/...\` 형식의 일반 페이지 주소가 아니라 **raw** 주소여야 합니다.
- 브랜치 이름(\`main\`, \`master\`) 또는 커밋 해시가 경로에 포함되어야 합니다.
- 공개(public) 저장소만 가능합니다. 비공개 저장소는 가져올 수 없습니다.
- Git LFS로 저장된 큰 메시는 raw 주소에서 실제 파일 대신 포인터 텍스트가 내려올 수 있습니다. 이 경우 저장소를 zip으로 받아 직접 열어 주세요.

## 라이선스

> ℹ️ 가져온 모델의 **라이선스는 각 모델 저장소의 라이선스를 따릅니다.** Menagerie는 모델마다 라이선스가 다르며(각 폴더의 LICENSE 파일 참고), 일부는 제조사 CAD에서 파생되었습니다. 연구·상업적 사용, 재배포 전에 반드시 해당 저장소의 라이선스를 확인하세요. MuJoCo Studio는 모델을 대신 배포하지 않고 사용자의 브라우저가 GitHub에서 직접 내려받습니다.

## 가져온 모델 보관

가져온 모델은 워크스페이스에 들어오므로 자동 저장됩니다. 계속 쓰고 싶다면 **[라이브러리에 저장]** 으로 내 컬렉션에 보관하면 다음부터는 오프라인에서도 열 수 있습니다.
`,
  },
  {
    id: 'tools',
    title: '도구 모음',
    category: 'tool',
    summary: '관성 계산기, 회전 변환기, 단위 변환, 색상 변환, 모델 분석기, 메시 분석기 사용법을 설명합니다.',
    keywords: ['도구', '관성 계산기', '회전 변환', '쿼터니언', '오일러', '단위 변환', '색상', 'rgba', '모델 분석기', '메시 분석기', 'inertia', 'quaternion', 'euler', 'unit', 'analyzer', 'tools'],
    related: ['concept-inertia', 'concept-coordinates', 'concept-meshes', 'faq-troubleshooting'],
    body: `# 도구 모음

모델을 만들 때 자주 필요한 계산과 점검을 도와주는 작은 도구들입니다.

## 관성 계산기

기본 형상의 치수와 질량(또는 밀도)을 넣으면 **mass**와 **diaginertia**를 계산하고 MJCF \`<inertial>\` 요소로 출력합니다.

지원 형상: 상자, 원기둥, 구, 캡슐, 속 빈 원기둥

| 형상 | 주요 공식 (질량 m) |
|---|---|
| 상자 (변 길이 a, b, c) | Ixx = m(b²+c²)/12, Iyy = m(a²+c²)/12, Izz = m(a²+b²)/12 |
| 원기둥 (반지름 r, 높이 h, Z축) | Izz = mr²/2, Ixx = Iyy = m(3r²+h²)/12 |
| 구 (반지름 r) | I = 2mr²/5 |
| 속 빈 원기둥 (내경 r1, 외경 r2) | Izz = m(r1²+r2²)/2, Ixx = Iyy = m(3(r1²+r2²)+h²)/12 |

\`\`\`xml
<inertial pos="0 0 0" mass="1.2" diaginertia="0.0031 0.0031 0.0024"/>
\`\`\`

> ⚠️ MJCF의 geom \`size\`는 **절반 크기(half-size)** 또는 반지름입니다. 상자 \`size="0.1 0.2 0.3"\`은 실제로 0.2 × 0.4 × 0.6 m입니다. 계산기에 넣을 때 전체 길이인지 절반인지 확인하세요.

## 회전 변환기

다음 표현들을 서로 변환합니다.

- **Euler XYZ** (도 또는 라디안)
- **쿼터니언** — MuJoCo 순서 **w x y z**
- **axis-angle** (축 + 각도)
- **회전행렬** (3×3)

결과를 \`quat="..."\`, \`euler="..."\`, \`axisangle="..."\` 같은 MJCF 속성으로 바로 복사할 수 있습니다.

> ⚠️ 다른 라이브러리(ROS, SciPy, Unity, three.js 등)는 쿼터니언을 **x y z w** 순서로 쓰는 경우가 많습니다. MuJoCo는 **w가 맨 앞**입니다. 순서를 섞으면 엉뚱한 방향이 됩니다. [좌표계와 회전](#doc:concept-coordinates)

## 단위 변환

길이(mm, cm, m, inch, ft), 각도(도, 라디안), 질량(g, kg, lb), 토크(N·m, kgf·cm, lbf·in 등)를 변환합니다. MuJoCo는 단위를 강제하지 않지만 관례적으로 **SI 단위(m, kg, s, rad 또는 deg)** 를 씁니다.

> 💡 모터 데이터시트의 토크가 kgf·cm로 되어 있다면 N·m로 바꿔 \`forcerange\`나 \`ctrlrange\`에 넣으세요. (1 kgf·cm ≈ 0.098 N·m)

## 색상 → rgba

색상 선택기나 HEX 코드(\`#FF8800\`)를 MuJoCo의 \`rgba="1 0.533 0 1"\` 형식(0~1 범위 4개 값)으로 바꿉니다. 마지막 값은 투명도(alpha)입니다.

## 모델 분석기

현재 워크스페이스 모델을 분석해 요약하고 **잠재적 문제를 진단**합니다.

**요약**: 자유도(nq, nv), 총 질량, 바디별 질량, 액추에이터·센서 목록

**진단 항목 예시**:

- 질량이 0이거나 매우 작은 바디
- 범위(range)가 없는 관절
- 너무 큰 timestep
- 질량 비율이 극단적인 바디 쌍 등

> 💡 시뮬레이션이 불안정할 때 가장 먼저 모델 분석기를 돌려 보세요. 원인의 상당수가 여기서 잡힙니다.

## 메시 분석기

메시 파일(STL/OBJ 등)을 넣으면 다음을 계산합니다.

- 삼각형 수, 정점 수
- 바운딩박스 크기 (단위 확인에 유용: 0.3이면 m, 300이면 mm일 가능성)
- 부피
- 밀도 기반 질량과 관성

> ⚠️ 부피·관성 계산은 **닫힌(watertight)** 메시에서만 정확합니다. 구멍 난 메시나 뒤집힌 법선이 있으면 값이 틀릴 수 있습니다.
`,
  },
  // ───────────────────────────── MuJoCo 핵심 개념 ─────────────────────────────
  {
    id: 'concept-mjcf-structure',
    title: 'MJCF 파일 구조',
    category: 'concept',
    summary: 'MJCF XML의 최상위 요소(compiler, option, default, asset, worldbody, actuator, sensor 등)의 역할과 순서를 설명합니다.',
    keywords: ['MJCF', 'XML', '구조', 'mujoco', 'compiler', 'option', 'default', 'asset', 'worldbody', 'actuator', 'sensor', 'equality', 'tendon', 'keyframe', 'contact', 'include', 'structure'],
    related: ['concept-body-geom-joint', 'concept-defaults-classes', 'mjcf-cheatsheet', 'mjcf-templates'],
    body: `# MJCF 파일 구조

**MJCF**는 MuJoCo의 모델 기술 형식(XML)입니다. 하나의 \`<mujoco>\` 루트 아래에 여러 섹션이 들어갑니다. 섹션 순서는 자유롭고, 같은 섹션을 여러 번 써도 됩니다.

\`\`\`xml
<mujoco model="example">
  <compiler angle="degree" meshdir="meshes"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <default> ... </default>
  <asset> ... </asset>

  <worldbody>
    <light pos="0 0 3"/>
    <geom type="plane" size="5 5 0.1"/>
    <body name="link1" pos="0 0 1"> ... </body>
  </worldbody>

  <contact> ... </contact>
  <equality> ... </equality>
  <tendon> ... </tendon>
  <actuator> ... </actuator>
  <sensor> ... </sensor>
  <keyframe> ... </keyframe>
</mujoco>
\`\`\`

## 섹션별 역할

| 요소 | 역할 |
|---|---|
| \`<mujoco model="">\` | 루트. model 속성은 모델 이름 |
| \`<compiler>\` | XML을 해석하는 방식: 각도 단위(\`angle\`), 메시 폴더(\`meshdir\`), 관성 자동 계산(\`inertiafromgeom\`), 자동 한계(\`autolimits\`) 등 |
| \`<option>\` | 물리 시뮬레이션 설정: \`timestep\`, \`gravity\`, \`integrator\`, \`solver\`, \`iterations\`, 공기 밀도·점성 등. 하위 \`<flag>\`로 기능 on/off |
| \`<size>\` | 메모리 크기 관련 설정(대부분 자동이라 거의 안 씀) |
| \`<visual>\` | 렌더링 관련 설정(헤드라이트, 안개, 시각화 크기 등) |
| \`<statistic>\` | 모델 크기·중심 등 시각화 기준값 |
| \`<default>\` | 요소별 기본 속성값과 클래스. [기본값과 클래스](#doc:concept-defaults-classes) |
| \`<asset>\` | 메시(\`mesh\`), 텍스처(\`texture\`), 재질(\`material\`), 높이맵(\`hfield\`) 등 재사용 리소스 |
| \`<worldbody>\` | 실제 모델의 바디 트리. world 바디 자체에 해당 |
| \`<contact>\` | 특정 geom 쌍 충돌 강제(\`pair\`) 또는 바디 쌍 충돌 제외(\`exclude\`) |
| \`<equality>\` | 등식 구속: 바디 연결(\`connect\`), 고정(\`weld\`), 관절 결합(\`joint\`), 텐던 결합 |
| \`<tendon>\` | 관절 선형 결합(\`fixed\`) 또는 사이트를 잇는 줄(\`spatial\`) |
| \`<actuator>\` | 모터 등 구동기. \`data.ctrl\`의 순서가 여기 선언 순서 |
| \`<sensor>\` | 센서. \`data.sensordata\`의 순서가 여기 선언 순서 |
| \`<keyframe>\` | 저장된 상태(qpos, qvel, ctrl 등) 모음 |
| \`<include file="">\` | 다른 XML 파일을 그 자리에 끼워 넣음 |

## compiler와 option의 차이

- \`<compiler>\`는 **모델을 컴파일할 때** 한 번 적용됩니다. 예: "XML의 각도는 도 단위다", "메시는 meshes 폴더에 있다".
- \`<option>\`은 **시뮬레이션이 진행될 때** 쓰이는 값입니다. 실행 중에 바꿀 수 있습니다(플레이그라운드의 물리 옵션 패널이 이 값을 바꿉니다).

## worldbody의 규칙

- \`<worldbody>\` 바로 아래에 둔 geom은 **world에 고정**된 정적 물체입니다(바닥, 벽).
- 관절 없이 world 아래에 둔 \`<body>\`도 world에 고정됩니다.
- 움직이려면 바디 안에 \`<joint>\` 또는 \`<freejoint/>\`가 있어야 합니다.

## 이름과 참조

대부분의 요소는 \`name\`을 가질 수 있으며, 다른 요소가 이름으로 참조합니다. 예: 액추에이터의 \`joint="elbow"\`, geom의 \`mesh="base"\`, 센서의 \`site="imu"\`. 같은 종류 안에서 이름은 고유해야 합니다.

> 💡 \`<compiler autolimits="true"/>\`(MuJoCo 2.3 이후 기본값)이면 \`range\`나 \`ctrlrange\`를 적는 것만으로 한계가 활성화됩니다. 예전 모델에서 보이는 \`limited="true"\`, \`ctrllimited="true"\`는 대부분 생략해도 됩니다.
`,
  },
  {
    id: 'concept-body-geom-joint',
    title: '바디, geom, 관절',
    category: 'concept',
    summary: 'MuJoCo 모델의 기본 단위인 body(강체), geom(형상), joint(자유도)의 관계와 종류를 설명합니다.',
    keywords: ['body', 'geom', 'joint', '바디', '관절', '형상', 'hinge', 'slide', 'ball', 'free', 'freejoint', 'site', 'kinematic tree', '기구학 트리', 'capsule', 'mesh', 'plane'],
    related: ['concept-mjcf-structure', 'concept-coordinates', 'concept-inertia', 'concept-contacts'],
    body: `# 바디, geom, 관절

MuJoCo 모델은 **바디(body)들의 트리**입니다. 각 바디는 **geom**(형상)으로 모양과 질량을 갖고, **joint**(관절)로 부모에 대해 움직일 자유도를 얻습니다.

## body — 강체

- \`<body>\`는 질량과 관성을 가진 강체 하나입니다.
- 바디는 중첩되어 **부모-자식 트리**를 만듭니다. 자식의 \`pos\`, \`quat\`은 **부모 바디 좌표계 기준**입니다.
- 관절이 없으면 자식은 부모에 **용접(weld)** 된 것처럼 함께 움직입니다.
- 닫힌 고리(4절 링크 등)는 트리로 표현할 수 없으므로 \`<equality connect>\`로 고리를 닫습니다. [텐던과 등식 구속](#doc:concept-tendons-equality)

## geom — 형상

geom은 충돌과 시각화, (기본적으로) 질량 계산에 쓰이는 형상입니다. 한 바디에 여러 geom을 붙일 수 있습니다.

| type | size 의미 | 비고 |
|---|---|---|
| plane | 반폭 X, 반폭 Y, 격자 간격 | 무한 평면으로 충돌. 정적 바디에만 |
| sphere | 반지름 | 가장 빠른 충돌 |
| capsule | 반지름, 반길이 | 로봇 링크에 매우 많이 씀. \`fromto\` 사용 가능 |
| ellipsoid | 반지름 x, y, z | |
| cylinder | 반지름, 반길이 | |
| box | 반폭 x, y, z | **절반 크기**임에 주의 |
| mesh | (메시에서 결정) | \`mesh="이름"\`. 충돌은 볼록 껍질 |
| hfield | (hfield 에셋에서 결정) | 높이맵 지형 |
| sdf | (플러그인) | 부호거리함수 형상 |

> ⚠️ \`size\`는 대부분 **절반 크기**입니다. \`<geom type="box" size="0.5 0.5 0.5"/>\`는 한 변 1 m 정육면체입니다.

주요 속성: \`rgba\`, \`material\`, \`density\`(기본 1000 kg/m³), \`mass\`, \`friction\`, \`contype\`, \`conaffinity\`, \`condim\`, \`group\`, \`margin\`.

## joint — 관절

관절은 바디가 **부모에 대해** 움직일 수 있는 자유도를 만듭니다. 관절은 자신이 선언된 바디 안에 위치합니다.

| type | 자유도 | qpos 크기 | 설명 |
|---|---|---|---|
| hinge | 1 | 1 | 축(\`axis\`) 둘레 회전. 기본 type |
| slide | 1 | 1 | 축 방향 직선 이동 |
| ball | 3 | 4 (쿼터니언) | 구면 관절, \`range\`는 최대 회전각 |
| free | 6 | 7 (위치 3 + 쿼터니언 4) | 자유 강체. 최상위 바디(world의 자식)에만 |

주요 속성:

- \`axis\`: 관절 축 (바디 좌표계). 기본 \`0 0 1\`
- \`pos\`: 관절 위치 (바디 좌표계). 회전 중심이 됨
- \`range\`: 한계. hinge는 compiler angle 단위(기본 도), slide는 길이
- \`damping\`: 점성 감쇠, \`stiffness\`: 스프링 강성, \`springref\`: 스프링 기준 위치
- \`armature\`: 회전자 관성(기어 감속기 모터 모델링에 중요, 안정성 향상)
- \`frictionloss\`: 건마찰(정지 마찰)
- \`ref\`: 기준 위치(qpos0에서의 값)

\`\`\`xml
<body name="upper_arm" pos="0 0 0.1">
  <joint name="shoulder" type="hinge" axis="0 1 0" range="-90 90" damping="0.5"/>
  <geom type="capsule" fromto="0 0 0 0 0 0.3" size="0.04"/>
  <body name="forearm" pos="0 0 0.3">
    <joint name="elbow" axis="0 1 0" range="0 150"/>
    <geom type="capsule" fromto="0 0 0 0 0 0.25" size="0.035"/>
  </body>
</body>
\`\`\`

> 💡 \`<freejoint/>\`는 \`<joint type="free"/>\`의 간단한 표기입니다. 던질 수 있는 물체, 이동 로봇·휴머노이드의 몸통에 씁니다.

## site — 표시점

\`<site>\`는 질량도 충돌도 없는 **표시용 좌표계**입니다. 센서 부착 위치(IMU, 터치), 텐던 경유점, 목표점 표시, 액추에이터 site 전달 등에 씁니다.

## 바디 하나에 관절 여러 개

한 바디에 관절을 여러 개 넣으면 순서대로 합성됩니다. 예: slide X + slide Y + hinge Z = 평면 이동 로봇(2D 베이스).

## 정리

- 바디: "무엇이 함께 움직이는가"
- geom: "어떤 모양이고 얼마나 무거운가, 무엇과 부딪히는가"
- joint: "부모에 대해 어떻게 움직일 수 있는가"
`,
  },
  {
    id: 'concept-coordinates',
    title: '좌표계와 회전 표현',
    category: 'concept',
    summary: 'MuJoCo의 Z-up 좌표계, 쿼터니언(w x y z), 오일러 각과 compiler angle, pos/quat/axisangle/xyaxes/zaxis/fromto 사용법을 설명합니다.',
    keywords: ['좌표계', '회전', '쿼터니언', '오일러', 'Z-up', 'quat', 'euler', 'eulerseq', 'axisangle', 'xyaxes', 'zaxis', 'fromto', 'angle', 'degree', 'radian', '도', '라디안', 'frame', 'orientation'],
    related: ['tools', 'concept-body-geom-joint', 'concept-urdf-vs-mjcf', 'cad'],
    body: `# 좌표계와 회전 표현

## 기본 좌표계

- MuJoCo는 **오른손 좌표계, Z축이 위**(Z-up)입니다.
- 중력 기본값은 \`0 0 -9.81\` (−Z 방향).
- 단위는 강제되지 않지만 관례상 **미터, 킬로그램, 초**를 씁니다.
- 모든 \`pos\`와 방향은 **부모 바디 좌표계 기준**입니다. world의 자식이면 전역 좌표입니다.

> ⚠️ Blender·three.js·Unity·glTF 등 그래픽 도구는 **Y-up**인 경우가 많습니다. 그런 곳에서 가져온 메시가 옆으로 누워 있다면 X축으로 90° 회전이 필요합니다.

## 방향을 지정하는 5가지 방법

바디, geom, site, camera 등의 방향은 다음 중 **하나만** 써서 지정합니다.

| 속성 | 형식 | 설명 |
|---|---|---|
| \`quat\` | w x y z | 쿼터니언. 기본 \`1 0 0 0\`. 자동 정규화됨 |
| \`axisangle\` | x y z a | 축(x,y,z) 둘레로 각도 a 회전 |
| \`euler\` | a b c | 오일러 각. 회전 순서는 \`compiler eulerseq\` (기본 xyz) |
| \`xyaxes\` | x1 y1 z1 x2 y2 z2 | 새 X축, 새 Y축 벡터 (Z는 외적으로 계산) |
| \`zaxis\` | x y z | 기본 Z축을 이 벡터로 돌리는 최소 회전 |

\`\`\`xml
<!-- 모두 "X축 둘레로 90도 회전" -->
<body quat="0.7071 0.7071 0 0"/>
<body axisangle="1 0 0 90"/>
<body euler="90 0 0"/>
<body xyaxes="1 0 0 0 0 1"/>
\`\`\`

## 쿼터니언 순서: w x y z

MuJoCo 쿼터니언은 **스칼라(w)가 맨 앞**입니다.

| 라이브러리 | 순서 |
|---|---|
| MuJoCo | **w x y z** |
| ROS (geometry_msgs), SciPy \`as_quat()\`, three.js, Unity, Eigen 계수 저장 | x y z w |

> ⚠️ 다른 도구에서 복사한 쿼터니언을 그대로 넣으면 완전히 다른 방향이 됩니다. 도구 모음의 **회전 변환기**로 변환하세요.

## 각도 단위: compiler angle

- MJCF의 기본값은 \`<compiler angle="degree"/>\` — **도 단위**입니다.
- 이 설정은 \`euler\`, \`axisangle\`의 각도, 관절 \`range\` 등 XML 안의 각도에 적용됩니다.
- **URDF는 라디안**을 씁니다. MuJoCo가 URDF를 읽을 때는 라디안으로 처리하며, \`mj_saveLastXML\`로 저장한 MJCF에는 \`angle="radian"\`이 기록됩니다.
- \`quat\`은 단위와 무관합니다.
- 시뮬레이션 데이터(\`data.qpos\` 등)는 **항상 라디안**입니다.

> 💡 "관절 범위가 이상하게 좁다/넓다" → angle 설정과 range 값의 단위가 맞는지 확인하세요. \`range="-1.57 1.57"\`을 도 단위 모델에 쓰면 ±1.57°밖에 안 됩니다.

## 오일러 순서: eulerseq

\`<compiler eulerseq="xyz"/>\`가 기본입니다. **소문자**는 회전하는 축 기준(intrinsic), **대문자**는 고정 축 기준(extrinsic)입니다. 예: \`eulerseq="XYZ"\`.

## fromto — 두 점으로 지정

capsule, cylinder(그리고 box, ellipsoid)는 \`fromto="x1 y1 z1 x2 y2 z2"\`로 양 끝점을 지정할 수 있습니다. 위치·방향·길이가 한 번에 정해지므로 로봇 링크에 매우 편리합니다. 이때 \`size\`에는 반지름만 적습니다.

\`\`\`xml
<geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.03"/>
\`\`\`

## 관절 위치와 축

- 관절의 \`pos\`, \`axis\`는 **관절이 속한 바디의 좌표계** 기준입니다.
- 바디를 회전시키면(quat) 그 안의 관절 축도 함께 회전합니다.

> 💡 보기 옵션의 **바디 프레임 축**을 켜면 각 바디의 좌표계(X 빨강, Y 초록, Z 파랑)를 확인할 수 있습니다.
`,
  },
  {
    id: 'concept-inertia',
    title: '질량과 관성',
    category: 'concept',
    summary: 'geom으로부터 질량·관성을 자동 계산하는 방식, inertial 직접 지정, 그리고 질량 0이 문제가 되는 이유를 설명합니다.',
    keywords: ['질량', '관성', 'mass', 'inertia', 'inertial', 'density', '밀도', 'diaginertia', 'fullinertia', 'inertiafromgeom', 'COM', '무게중심', 'balanceinertia', 'boundmass', 'mjMINVAL'],
    related: ['tools', 'concept-body-geom-joint', 'faq-troubleshooting', 'viewer'],
    body: `# 질량과 관성

강체의 동역학은 **질량**, **무게중심(COM) 위치**, **관성 텐서**로 결정됩니다. MuJoCo에서는 이를 두 가지 방법으로 정합니다.

## 방법 1: geom에서 자동 계산 (기본)

\`<inertial>\`이 없는 바디는 소속 geom들의 형상과 밀도로 질량·관성을 계산합니다(\`<compiler inertiafromgeom="auto"/>\`, 기본값).

- geom 기본 밀도는 \`density="1000"\` (물, kg/m³)
- \`mass="..."\`를 geom에 쓰면 밀도 대신 그 질량을 사용
- 여러 geom이면 합성(평행축 정리 적용)
- 메시 geom은 메시 부피로 계산 (닫힌 메시여야 정확)

\`\`\`xml
<body>
  <geom type="box" size="0.1 0.05 0.02" density="2700"/>   <!-- 알루미늄 -->
  <geom type="cylinder" size="0.02 0.05" mass="0.3"/>
</body>
\`\`\`

> 💡 시각용 geom이 질량 계산에 끼지 않게 하려면 시각 geom에 \`mass="0"\`이나 \`density="0"\`을 주거나, \`<compiler inertiagrouprange>\`로 질량 계산에 포함할 geom 그룹을 제한하세요.

## 방법 2: inertial 직접 지정

실제 로봇 데이터(CAD에서 계산한 값, 제조사 URDF)가 있으면 직접 넣는 것이 정확합니다.

\`\`\`xml
<body name="link1">
  <inertial pos="0 0 0.12" mass="1.85" diaginertia="0.011 0.011 0.0024"/>
  ...
</body>
\`\`\`

- \`pos\`: 바디 좌표계에서 COM 위치
- \`mass\`: 질량
- \`diaginertia\`: 주관성모멘트 (주축 좌표계 기준) — 주축 방향은 \`quat\` 등으로 지정
- \`fullinertia="Ixx Iyy Izz Ixy Ixz Iyz"\`: 전체 관성 텐서 (COM 기준, 바디 좌표계 축). 컴파일 시 주축으로 분해됨

\`<inertial>\`이 있으면 기본적으로 geom에서 계산하지 않습니다. (\`inertiafromgeom="true"\`면 항상 geom 기준으로 덮어씀)

## 관성 값의 물리적 조건

주관성모멘트 A, B, C는 **삼각 부등식** A + B ≥ C (모든 조합)을 만족해야 합니다. CAD나 URDF에서 반올림된 값이 이를 어기면 컴파일 오류가 납니다. \`<compiler balanceinertia="true"/>\`로 자동 보정할 수 있습니다.

## 질량 0이 왜 문제인가

움직이는 바디(관절이 있는 바디)의 질량이나 관성이 0(또는 아주 작은 값)이면:

- 컴파일 오류: \`mass and inertia of moving bodies must be larger than mjMINVAL\`
- 오류가 안 나더라도 매우 작은 질량은 **가속도가 폭발**해 시뮬레이션이 불안정해짐
- 무거운 바디와 아주 가벼운 바디가 연결되면(질량비 수천 배 이상) 솔버 수렴이 나빠짐

해결 방법:

- 해당 바디에 geom을 추가하거나 \`<inertial>\`을 직접 지정
- URDF에서 \`<inertial>\`이 빠진 링크 → 값을 추가하거나 \`fusestatic\`으로 병합
- 최소값 강제: \`<compiler boundmass="0.001" boundinertia="0.00001"/>\`
- 관절 \`armature\`를 약간 주면 가벼운 말단의 안정성이 크게 좋아짐

> ℹ️ 관절이 없는(world나 부모에 고정된) 바디는 질량이 0이어도 괜찮습니다. 예: 센서 마운트용 빈 바디.

## 점검 방법

- **뷰어**: 바디 선택 → 질량·관성 확인, 보기 옵션 **무게중심(COM)** 표시
- **도구 모음 → 모델 분석기**: 질량 0/극소 바디 자동 진단
- **도구 모음 → 관성 계산기 / 메시 분석기**: 올바른 \`<inertial>\` 값 계산
`,
  },
  {
    id: 'concept-actuators',
    title: '액추에이터',
    category: 'concept',
    summary: 'motor, position, velocity, general 액추에이터의 동작 원리와 gear, ctrlrange, forcerange, kp/kv 설정법을 설명합니다.',
    keywords: ['액추에이터', '모터', 'actuator', 'motor', 'position', 'velocity', 'general', 'gear', 'ctrlrange', 'forcerange', 'kp', 'kv', 'PD', '서보', 'servo', 'transmission', 'muscle', 'intvelocity'],
    related: ['playground', 'playground-script', 'concept-tendons-equality', 'mjcf-cheatsheet'],
    body: `# 액추에이터

액추에이터는 **제어 입력**(\`data.ctrl\`)을 받아 관절·텐던·사이트에 **힘/토크**를 만들어 내는 요소입니다. \`<actuator>\` 섹션에 선언하며, 선언 순서가 \`ctrl\` 배열의 순서입니다.

## 기본 구조

MuJoCo의 모든 액추에이터는 내부적으로 같은 식을 따릅니다.

\`\`\`text
force = gain * (ctrl 또는 내부상태 act) + bias
관절에 가해지는 힘 = gear * force
\`\`\`

\`motor\`, \`position\`, \`velocity\` 등은 이 gain/bias를 미리 정해 둔 **단축 표기**입니다.

## 종류별 정리

| 종류 | ctrl의 의미 | 힘 계산 | 주요 속성 |
|---|---|---|---|
| \`motor\` | 토크/힘 | force = ctrl | gear, ctrlrange |
| \`position\` | 목표 위치 | force = kp·(ctrl − q) − kv·q̇ | kp, kv(또는 dampratio), ctrlrange |
| \`velocity\` | 목표 속도 | force = kv·(ctrl − q̇) | kv |
| \`intvelocity\` | 목표 속도(적분해 위치 서보) | 내부 상태 act를 적분 | kp, actrange |
| \`damper\` | 감쇠 계수 | force = −kv·ctrl·q̇ | kv |
| \`cylinder\`, \`muscle\` | 공압 실린더, 근육 모델 | 활성화 동역학 포함 | |
| \`adhesion\` | 흡착력 | 접촉면에 끌어당기는 힘 | gain |
| \`general\` | 사용자 정의 | gainprm/biasprm/dynprm로 지정 | gaintype, biastype, dyntype |

\`\`\`xml
<actuator>
  <motor    name="m_shoulder" joint="shoulder" gear="100" ctrlrange="-1 1"/>
  <position name="p_elbow"    joint="elbow"    kp="200" kv="10" ctrlrange="0 2.6"/>
  <velocity name="v_wheel"    joint="wheel"    kv="5"   ctrlrange="-20 20"/>
</actuator>
\`\`\`

## gear — 전달비

- \`gear\`는 액추에이터 힘에 곱해지는 비율입니다. 감속기 비율로 생각하면 됩니다.
- motor의 ctrlrange를 -1~1로 두고 gear를 최대 토크로 두면 ctrl을 **정규화된 명령**으로 쓸 수 있습니다.
- position 액추에이터에 gear를 바꾸면 목표 위치 의미도 바뀌므로 보통 기본값 1로 둡니다.

## ctrlrange와 forcerange

- \`ctrlrange="min max"\`: 입력 ctrl을 이 범위로 자름 (플레이그라운드 슬라이더 범위)
- \`forcerange="min max"\`: 출력 힘을 이 범위로 자름 — 실제 모터의 **최대 토크** 표현
- 최신 MuJoCo에서는 범위만 적으면 자동으로 limited가 됩니다(\`autolimits\`)

> 💡 position 액추에이터라도 \`forcerange\`를 꼭 주세요. 실제 모터는 무한한 토크를 내지 못합니다. 없으면 kp가 큰 서보가 비현실적인 힘으로 물체를 밀어냅니다.

## kp, kv 정하기 (position 서보)

- \`kp\`가 클수록 목표를 빨리, 강하게 따라감. 너무 크면 진동·발산
- \`kv\`는 속도 감쇠. 오버슈트를 줄임. 관절 \`damping\`과 비슷한 효과
- 시작점: 링크 관성이 작은 소형 팔은 kp 10~100, 산업용 팔 크기는 수백~수천
- 안정 조건 대략: kp가 클수록 timestep을 작게 하거나 \`implicitfast\` 적분기 + 관절 \`armature\`를 사용

> ⚠️ kp를 크게 올렸는데 Euler 적분기에서 진동이 생긴다면, \`<option integrator="implicitfast"/>\`로 바꾸면 kv(속도 관련 힘)를 암시적으로 처리해 훨씬 안정해집니다.

## 전달 대상(transmission)

| 속성 | 대상 |
|---|---|
| \`joint="이름"\` | 관절 (가장 일반적) |
| \`tendon="이름"\` | 텐던 길이에 힘 (케이블 구동, 결합 관절) |
| \`site="이름"\` | 사이트에 힘/토크 (추진기, 쿼드로터 프로펠러) |
| \`body="이름"\` | 접촉면 흡착 (adhesion) |
| \`jointinparent\` | ball/free 관절을 부모 좌표계 기준으로 |

## 액추에이터 vs 관절 직접 힘

- 플레이그라운드의 액추에이터 패널과 스크립트의 \`data.ctrl\`은 **액추에이터가 있어야** 동작합니다.
- 액추에이터가 없는 모델(nu = 0)은 조종할 수 없습니다. 에디터의 스니펫 삽입으로 액추에이터를 추가하세요.
`,
  },
  {
    id: 'concept-contacts',
    title: '접촉과 충돌',
    category: 'concept',
    summary: 'contype/conaffinity 비트마스크, condim, 마찰 계수, solref/solimp, margin 등 MuJoCo 접촉 모델을 설명합니다.',
    keywords: ['접촉', '충돌', 'contact', 'collision', 'contype', 'conaffinity', 'condim', 'friction', '마찰', 'solref', 'solimp', 'margin', 'gap', 'exclude', 'pair', '관통', 'penetration', 'priority'],
    related: ['concept-solver-options', 'view-controls', 'faq-troubleshooting', 'concept-meshes'],
    body: `# 접촉과 충돌

MuJoCo는 geom 사이의 충돌을 감지하고, 접촉을 **부드러운 구속(soft constraint)** 으로 풉니다. 약간의 관통을 허용하며 그 정도를 solref/solimp로 조절합니다.

## 어떤 geom끼리 충돌하나: contype / conaffinity

각 geom에는 32비트 마스크 \`contype\`과 \`conaffinity\`가 있습니다(기본 둘 다 1). 두 geom A, B는 다음 중 하나가 참이면 충돌 검사 대상이 됩니다.

\`\`\`text
(A.contype & B.conaffinity) != 0  또는  (B.contype & A.conaffinity) != 0
\`\`\`

| 설정 | 효과 |
|---|---|
| \`contype="0" conaffinity="0"\` | 아무것과도 충돌하지 않음 (시각용 geom) |
| 기본값 (1, 1) | 모두와 충돌 |
| A: contype=2 conaffinity=0, B: contype=0 conaffinity=2 | A와 B만 충돌하는 그룹 만들기 |

추가 규칙:

- **같은 바디**에 속한 geom끼리는 충돌하지 않습니다.
- **부모-자식 바디** 사이도 기본적으로 충돌하지 않습니다(\`<flag filterparent>\`, 단 부모가 world면 예외).
- 둘 다 world 등 정적 바디에 있으면 충돌하지 않습니다.
- \`<contact><exclude body1="" body2=""/></contact>\`: 특정 바디 쌍 제외
- \`<contact><pair geom1="" geom2=""/></contact>\`: 마스크와 상관없이 특정 쌍을 명시적으로 충돌시키고 속성 지정

## condim — 접촉 차원

| condim | 의미 |
|---|---|
| 1 | 마찰 없음 (법선 방향만) |
| 3 | 미끄럼 마찰 (기본값) |
| 4 | + 비틀림(torsional) 마찰 — 접촉점 둘레 회전 저항 |
| 6 | + 구름(rolling) 마찰 — 공이 굴러가는 것에 대한 저항 |

> 💡 물체를 손가락으로 잡는(grasp) 시뮬레이션은 condim 4 이상이 물체가 손가락 사이에서 도는 것을 막아 줍니다. 공이 끝없이 굴러간다면 condim 6과 구름 마찰을 주세요.

## friction — 마찰 계수

\`friction="미끄럼 비틀림 구름"\` — 기본 \`1 0.005 0.0001\`

- 첫 값: 일반적인 쿨롱 마찰 계수 μ (고무 ~1, 금속 ~0.3–0.6, 얼음 ~0.05)
- 두 접촉 geom의 마찰은 기본적으로 **큰 값(max)** 을 사용합니다. \`priority\`가 높은 geom이 있으면 그쪽 값을 씁니다.

## solref / solimp — 접촉의 강성과 감쇠

**solref** = \`"timeconst dampratio"\` (기본 \`0.02 1\`)

- timeconst: 관통이 회복되는 시간 상수(초). 작을수록 딱딱함
- dampratio: 감쇠비. 1이면 임계 감쇠(튀지 않음), 1보다 작으면 튀어 오름
- **timeconst는 timestep의 2배 이상**이어야 안정적입니다. timestep 0.002면 0.004 이상

**solimp** = \`"dmin dmax width midpoint power"\` (기본 \`0.9 0.95 0.001 0.5 2\`)

- 구속의 "임피던스"(0~1). 관통 깊이에 따라 dmin에서 dmax로 변함
- 값이 1에 가까울수록 단단(관통 적음)하지만 수치적으로 까다로움

> 💡 튀는 공을 만들려면: \`solref="0.02 0.1"\`처럼 dampratio를 낮추거나, 음수 형식 \`solref="-10000 -10"\`(강성, 감쇠 직접 지정)을 쓰세요.

## margin과 gap

- \`margin\`: 이 거리 안에 들어오면 접촉을 **미리** 생성 (기본 0)
- \`gap\`: margin 안에서도 이 거리까지는 힘을 내지 않음
- 빠른 물체가 얇은 벽을 통과하는 문제(tunneling)를 줄이는 데 약간의 margin이 도움이 될 수 있습니다

## 충돌 형상에 대한 팁

- primitive(구·캡슐·박스) 충돌이 가장 빠르고 안정적입니다.
- 메시는 **볼록 껍질(convex hull)** 로 충돌합니다. 오목한 형상은 여러 볼록 조각으로 나누세요. [메시 다루기](#doc:concept-meshes)
- plane은 무한 평면이며 정적 바디에만 둘 수 있습니다.
- 접촉이 너무 많으면 느려집니다. 시각용 메시는 충돌에서 빼세요.

## 디버깅

보기 옵션에서 **접촉점·접촉력**을 켜면 어디서 접촉이 생기는지 볼 수 있습니다. 예상치 못한 곳에 접촉점이 있다면 충돌 형상이 겹쳐 있는 것입니다(예: 인접 링크의 메시가 관절 부근에서 겹침 → exclude 추가).
`,
  },
  {
    id: 'concept-solver-options',
    title: '솔버와 물리 옵션',
    category: 'concept',
    summary: 'timestep, 적분기(Euler/RK4/implicit/implicitfast), 솔버와 반복 횟수 등 <option> 설정과 안정성 확보 요령을 설명합니다.',
    keywords: ['솔버', 'option', 'timestep', '적분기', 'integrator', 'Euler', 'RK4', 'implicit', 'implicitfast', 'iterations', 'tolerance', 'Newton', 'CG', 'PGS', 'cone', 'elliptic', 'pyramidal', 'gravity', '안정성', 'stability', 'flag'],
    related: ['playground', 'concept-contacts', 'faq-troubleshooting', 'concept-actuators'],
    body: `# 솔버와 물리 옵션

\`<option>\` 요소는 시뮬레이션이 어떻게 계산될지를 정합니다. 플레이그라운드의 **물리 옵션** 패널에서 실행 중에 바꿔 볼 수 있습니다.

\`\`\`xml
<option timestep="0.002" integrator="implicitfast" gravity="0 0 -9.81"
        solver="Newton" iterations="100" tolerance="1e-8" cone="pyramidal">
  <flag contact="enable" gravity="enable"/>
</option>
\`\`\`

## timestep

- 물리 한 스텝의 시간 간격(초). **기본 0.002** (500 Hz)
- 작을수록 정확·안정하지만 같은 시간을 시뮬레이션하는 데 더 많은 계산이 필요
- 일반적인 범위: 0.001 ~ 0.005. 딱딱한 접촉, 높은 게인, 가벼운 링크가 있으면 작게
- 접촉 \`solref\`의 timeconst는 timestep의 2배 이상이어야 함

## 적분기 (integrator)

| 적분기 | 특징 | 추천 상황 |
|---|---|---|
| \`Euler\` | 기본값. 반암시적 오일러 + 관절 damping은 암시적 처리 | 단순한 모델 |
| \`RK4\` | 4차 룽게-쿠타. 매끄러운 동역학에서 정확도 높음 | 접촉이 적은 정밀 궤도(진자, 천체) |
| \`implicit\` | 속도 관련 힘(감쇠, kv, 유체 저항 등)을 완전 암시적 처리 | 매우 큰 감쇠·게인 |
| \`implicitfast\` | implicit의 빠른 근사(코리올리 항 생략) | **대부분의 로봇 모델에 추천** |

> 💡 Menagerie의 많은 로봇 모델이 \`implicitfast\`를 씁니다. 불안정한 모델을 만나면 가장 먼저 시도할 만한 설정입니다.

## 제약 솔버

| 속성 | 기본값 | 설명 |
|---|---|---|
| \`solver\` | Newton | Newton(빠른 수렴, 기본), CG, PGS |
| \`iterations\` | 100 | 최대 반복 횟수 |
| \`tolerance\` | 1e-8 | 수렴 판정 기준 |
| \`ls_iterations\` | 50 | 선 탐색 반복 |
| \`cone\` | pyramidal | 마찰 원뿔 근사. elliptic이 더 사실적이지만 약간 느림 |
| \`noslip_iterations\` | 0 | 미끄럼 방지 후처리. 그립이 미끄러질 때 사용 |

> ℹ️ Newton 솔버는 보통 몇 번 만에 수렴하므로 iterations를 크게 올려도 속도 차이가 크지 않습니다. 반대로 너무 작게(예: 1~5) 두면 접촉이 물렁해지고 관통이 늘 수 있습니다.

## 환경 속성

- \`gravity\`: 기본 \`0 0 -9.81\`
- \`density\`, \`viscosity\`: 매질(공기·물)의 밀도·점성 → 유체 저항. 기본 0(진공)
- \`wind\`: 매질의 속도
- \`magnetic\`: 자기장 (magnetometer 센서용)

## flag — 기능 켜고 끄기

\`<flag contact="disable"/>\`처럼 개별 기능을 끕니다. 자주 쓰는 것: \`contact\`, \`gravity\`, \`limit\`, \`equality\`, \`actuation\`, \`warmstart\`, \`filterparent\`, \`energy\`.

## 안정성 체크리스트

1. 적분기를 **implicitfast**로
2. timestep을 절반으로 (0.002 → 0.001)
3. 질량 0/극소 바디 제거, 질량비 줄이기 ([질량과 관성](#doc:concept-inertia))
4. 관절에 \`armature\`(예: 0.01)와 약간의 \`damping\` 추가
5. 액추에이터 kp 낮추기, forcerange 지정
6. 초기 자세에서 geom이 서로 **겹쳐 있지 않은지** 확인
7. 메시 충돌을 primitive로 바꾸기

자세한 증상별 해결은 [문제 해결](#doc:faq-troubleshooting)을 참고하세요.
`,
  },
  {
    id: 'concept-sensors',
    title: '센서',
    category: 'concept',
    summary: '관절·프레임·IMU·접촉 센서 등 MuJoCo 센서 종류와 sensordata 배열 구성, noise·cutoff 속성을 설명합니다.',
    keywords: ['센서', 'sensor', 'sensordata', 'touch', 'accelerometer', 'gyro', 'IMU', 'jointpos', 'jointvel', 'framepos', 'framequat', 'force', 'torque', 'rangefinder', 'actuatorfrc', 'noise', 'cutoff', '가속도계', '자이로'],
    related: ['playground-script', 'playground', 'concept-body-geom-joint'],
    body: `# 센서

\`<sensor>\` 섹션에 선언한 센서들은 매 스텝 계산되어 \`data.sensordata\` 배열에 **선언 순서대로 이어 붙어** 저장됩니다. 플레이그라운드의 그래프와 컨트롤러 스크립트에서 읽을 수 있습니다.

## 자주 쓰는 센서

| 센서 | 부착 대상 | 차원 | 출력 |
|---|---|---|---|
| \`jointpos\` | joint | 1 | 관절 위치 (hinge/slide) |
| \`jointvel\` | joint | 1 | 관절 속도 |
| \`actuatorpos\` / \`actuatorvel\` | actuator | 1 | 액추에이터 길이/속도 |
| \`actuatorfrc\` | actuator | 1 | 액추에이터가 내는 힘 |
| \`jointactuatorfrc\` | joint | 1 | 관절에 걸린 총 액추에이터 힘 |
| \`touch\` | site | 1 | 사이트 영역 안 접촉 법선력의 합 |
| \`accelerometer\` | site | 3 | 선가속도 (사이트 좌표계, 중력 포함) |
| \`velocimeter\` | site | 3 | 선속도 (사이트 좌표계) |
| \`gyro\` | site | 3 | 각속도 (사이트 좌표계) |
| \`force\` / \`torque\` | site | 3 | 사이트가 속한 바디와 부모 사이의 상호작용 힘/토크 (힘/토크 센서) |
| \`magnetometer\` | site | 3 | 자기장 |
| \`rangefinder\` | site | 1 | 사이트 Z축 방향 광선의 거리 (없으면 -1) |
| \`framepos\` | objtype/objname | 3 | 바디·사이트·geom 등의 전역 위치 |
| \`framequat\` | objtype/objname | 4 | 방향 쿼터니언 (w x y z) |
| \`framelinvel\` / \`frameangvel\` | objtype/objname | 3 | 선속도/각속도 |
| \`subtreecom\` | body | 3 | 하위 트리 무게중심 |
| \`clock\` | — | 1 | 시뮬레이션 시간 |

## 예시: IMU와 발 접촉 센서

\`\`\`xml
<worldbody>
  <body name="torso">
    <site name="imu" pos="0 0 0" size="0.01"/>
    ...
    <body name="foot">
      <site name="foot_touch" type="sphere" size="0.03" pos="0 0 -0.05"/>
    </body>
  </body>
</worldbody>

<sensor>
  <accelerometer name="acc"  site="imu"/>          <!-- sensordata[0..2] -->
  <gyro          name="gyro" site="imu"/>          <!-- sensordata[3..5] -->
  <touch         name="foot" site="foot_touch"/>   <!-- sensordata[6] -->
  <framepos      name="torso_pos" objtype="body" objname="torso"/>  <!-- [7..9] -->
</sensor>
\`\`\`

> ℹ️ 정지해 있는 IMU의 가속도계는 위쪽(+Z)으로 약 9.81을 읽습니다. 실제 가속도계처럼 **중력 반작용이 포함**되기 때문입니다.

> 💡 \`touch\` 센서는 사이트의 **부피 안**에 들어온 접촉만 셉니다. 사이트 크기를 발바닥이나 손가락 끝을 덮을 만큼 잡으세요.

## 공통 속성

- \`name\`: 그래프와 스크립트에서 식별용
- \`noise\`: 가우시안 노이즈 표준편차 (주의: 엔진은 이 값을 저장만 하고 자동으로 더하지 않습니다. 사용자 코드에서 활용)
- \`cutoff\`: 출력 절댓값 상한 (포화)
- \`user\`: 사용자 데이터

## sensordata 인덱스 계산

센서 차원을 앞에서부터 더하면 됩니다. 위 예에서 touch는 3 + 3 = 6번 인덱스입니다. 헷갈리면 플레이그라운드 그래프 목록의 센서 이름을 확인하세요.
`,
  },
  {
    id: 'concept-tendons-equality',
    title: '텐던과 등식 구속',
    category: 'concept',
    summary: 'fixed/spatial 텐던과 connect/weld/joint/tendon 등식 구속으로 결합 관절, 케이블, 닫힌 고리 기구를 만드는 방법을 설명합니다.',
    keywords: ['텐던', 'tendon', 'fixed', 'spatial', 'equality', '등식 구속', 'connect', 'weld', 'polycoef', '닫힌 고리', 'closed loop', '4절 링크', 'four-bar', '케이블', 'cable', 'coupling', 'mimic'],
    related: ['concept-actuators', 'concept-body-geom-joint', 'concept-urdf-vs-mjcf', 'mjcf-cheatsheet'],
    body: `# 텐던과 등식 구속

## 텐던(tendon)

텐던은 **길이를 가진 추상 요소**입니다. 길이 한계, 스프링, 감쇠를 줄 수 있고 액추에이터의 전달 대상이 될 수 있습니다.

### fixed 텐던 — 관절의 선형 결합

길이 = Σ coef × 관절 위치. 여러 관절을 묶어 하나의 액추에이터로 구동하거나 결합할 때 씁니다.

\`\`\`xml
<tendon>
  <fixed name="finger_sum">
    <joint joint="finger1" coef="1"/>
    <joint joint="finger2" coef="1"/>
  </fixed>
</tendon>
<actuator>
  <position tendon="finger_sum" kp="20" ctrlrange="0 1.5"/>
</actuator>
\`\`\`

### spatial 텐던 — 사이트를 잇는 줄

사이트들을 순서대로 잇는 경로이며, 원기둥·구 geom을 감아 돌 수(wrap) 있습니다. 케이블 구동, 근육, 스프링 줄에 씁니다.

\`\`\`xml
<tendon>
  <spatial name="cable" width="0.003" limited="true" range="0 0.5" stiffness="100">
    <site site="anchor_top"/>
    <geom geom="pulley"/>
    <site site="anchor_bottom"/>
  </spatial>
</tendon>
\`\`\`

텐던 주요 속성: \`range\`(길이 한계, 줄처럼 늘어나지 않게), \`stiffness\`, \`damping\`, \`springlength\`, \`width\`, \`rgba\`.

## 등식 구속(equality)

등식 구속은 "이 두 값이 같아야 한다"는 조건을 부드러운 구속으로 강제합니다.

| 종류 | 효과 | 대표 용도 |
|---|---|---|
| \`connect\` | 두 바디의 한 점을 일치 (볼 조인트) | **닫힌 고리 기구**(4절 링크, 평행 링크) |
| \`weld\` | 두 바디의 상대 위치·자세 고정 | 물체를 손에 붙이기, 모캡 바디로 끌기 |
| \`joint\` | joint1 = 다항식(joint2) | 결합 관절, URDF의 mimic 대체 |
| \`tendon\` | tendon1 = 다항식(tendon2) | 텐던 결합 |
| \`flex\` | flex 요소의 형상 유지 | 변형체 |

### 4절 링크 닫기 예시

\`\`\`xml
<equality>
  <connect body1="coupler" body2="rocker" anchor="0.2 0 0"/>
</equality>
\`\`\`

\`anchor\`는 body1 좌표계의 점이며, 초기 자세에서 두 바디의 해당 점이 일치하도록 모델을 배치하는 것이 좋습니다.

### 관절 결합 (그리퍼 양쪽 손가락)

\`\`\`xml
<equality>
  <joint joint1="finger_left" joint2="finger_right" polycoef="0 1 0 0 0"/>
</equality>
\`\`\`

polycoef \`a0 a1 a2 a3 a4\`: joint1 = a0 + a1·joint2 + a2·joint2² + … 위 예는 두 손가락이 같은 값으로 움직입니다. -1을 쓰면 반대로 움직입니다.

## 구속 강도

등식 구속도 \`solref\`, \`solimp\`를 가집니다. 구속이 늘어지는 것처럼 보이면 solref timeconst를 줄이고(단 timestep의 2배 이상), 떨린다면 늘리세요. \`active="false"\`로 처음에 꺼 두었다가 실행 중에 켤 수도 있습니다.
`,
  },
  {
    id: 'concept-urdf-vs-mjcf',
    title: 'URDF와 MJCF의 차이',
    category: 'concept',
    summary: 'URDF와 MJCF의 구조적 차이, 변환 시 바뀌거나 사라지는 정보, URDF 안의 <mujoco> 확장 태그를 설명합니다.',
    keywords: ['URDF', 'MJCF', '차이', '변환', 'ROS', 'link', 'joint', 'revolute', 'continuous', 'prismatic', 'fixed', 'mimic', 'transmission', 'gazebo', 'discardvisual', 'fusestatic', 'strippath', 'package://', 'mujoco 태그'],
    related: ['urdf', 'concept-meshes', 'concept-coordinates', 'concept-tendons-equality', 'faq-troubleshooting'],
    body: `# URDF와 MJCF의 차이

**URDF**(Unified Robot Description Format)는 ROS 생태계의 표준 로봇 기술 형식이고, **MJCF**는 MuJoCo 고유 형식입니다. MuJoCo는 URDF를 직접 읽을 수 있지만, 표현력의 차이 때문에 변환 시 알아 둘 점이 많습니다.

## 구조 비교

| 항목 | URDF | MJCF |
|---|---|---|
| 구조 | link와 joint를 나열, joint가 parent/child 연결 | body를 중첩해 트리 표현 |
| 관절 위치 | joint의 origin이 child 링크 프레임을 정의 | body의 pos/quat, joint는 body 안에 |
| 각도 단위 | 라디안 | 기본 도 (\`compiler angle\`) |
| 쿼터니언 | 주로 rpy 사용 | quat는 w x y z |
| 닫힌 고리 | 불가 | equality connect로 가능 |
| 액추에이터 | 없음 (transmission은 ros_control용) | actuator 섹션 |
| 센서 | 표준 없음 (gazebo 확장) | sensor 섹션 |
| 접촉 파라미터 | 없음 | friction, solref, solimp, condim 등 |
| 시뮬레이션 옵션 | 없음 | option (timestep, integrator 등) |
| 메시 형식 | STL, DAE 등 | STL, OBJ, MSH |

## 관절 타입 대응

| URDF | MJCF |
|---|---|
| revolute | hinge + range |
| continuous | hinge (범위 없음) |
| prismatic | slide + range |
| fixed | 관절 없음 (자식 바디가 부모에 고정). fusestatic이면 부모에 병합 |
| floating | free |

## 변환 시 바뀌거나 사라지는 것

- **visual 요소**: MuJoCo URDF 파서의 기본값은 \`discardvisual="true"\` — collision 형상만 남기고 visual은 버립니다. 보존하려면 \`discardvisual="false"\`.
- **fixed 링크**: 기본적으로 URDF 로딩 시 \`fusestatic\`이 켜져 fixed 관절로 붙은 링크가 부모에 병합됩니다. 병합된 링크 이름은 사라집니다.
- **mimic 관절**: 변환되지 않습니다. 필요하면 \`<equality joint polycoef>\`로 직접 추가하세요.
- **transmission, gazebo, ros2_control 태그**: 무시됩니다. 액추에이터는 변환기 옵션이나 직접 추가해야 합니다.
- **effort / velocity limit**: 시뮬레이션 동작에 그대로 반영된다고 가정하지 마세요. 액추에이터의 \`forcerange\`, \`ctrlrange\`로 명시하는 것이 안전합니다.
- **inertial 없는 링크**: 질량 0이 됩니다 → 움직이는 링크라면 오류. 값을 넣거나 병합하세요.
- **메시 경로**: 기본 \`strippath="true"\`라 경로가 제거되고 **파일명만** 사용됩니다. \`package://\`는 MuJoCo가 해석하지 못하므로, 변환기가 업로드된 파일명과 매칭합니다.
- **DAE 메시**: MuJoCo가 읽지 못합니다. STL/OBJ로 변환 필요.
- **충돌 메시**: 볼록 껍질로 바뀝니다.

## URDF 안의 mujoco 확장 태그

URDF의 \`<robot>\` 바로 아래에 \`<mujoco>\` 요소를 넣으면 MuJoCo가 URDF를 읽을 때 compiler 옵션을 적용합니다. 다른 URDF 도구는 이 태그를 무시하므로 원본 호환성을 해치지 않습니다.

\`\`\`xml
<robot name="my_robot">
  <mujoco>
    <compiler meshdir="meshes/" balanceinertia="true"
              discardvisual="false" fusestatic="false" strippath="false"/>
  </mujoco>

  <link name="base_link"> ... </link>
  ...
</robot>
\`\`\`

## 권장 흐름

1. URDF 변환기로 변환 (옵션: 베이스 고정/자유, 액추에이터, discardvisual, fusestatic)
2. 뷰어에서 관절 축·범위·질량 확인
3. 에디터에서 MJCF만의 요소 추가: \`<option>\`, 액추에이터 게인, 센서, 접촉 파라미터, 기본 클래스
4. 이후에는 **MJCF를 원본으로** 관리하는 것이 편합니다
`,
  },
  {
    id: 'concept-meshes',
    title: '메시 다루기',
    category: 'concept',
    summary: '지원 메시 형식(STL/OBJ/MSH), 충돌용 볼록 껍질, scale과 meshdir, 삼각형 수 관리, CAD 단위 문제를 설명합니다.',
    keywords: ['메시', 'mesh', 'STL', 'OBJ', 'MSH', 'convex hull', '볼록 껍질', 'scale', 'meshdir', '삼각형', 'triangle', 'decimate', '단순화', 'CoACD', 'V-HACD', '단위', 'mm', 'maxhullvert'],
    related: ['cad', 'workspace', 'tools', 'concept-contacts', 'faq-troubleshooting'],
    body: `# 메시 다루기

## 지원 형식

MuJoCo가 \`<mesh file="...">\`로 직접 읽을 수 있는 형식:

| 형식 | 비고 |
|---|---|
| STL | 가장 흔함. **바이너리 STL** 권장 |
| OBJ | 텍스처 좌표(UV) 사용 가능. 텍스처 입힌 시각 메시에 적합 |
| MSH | MuJoCo 고유 바이너리 형식 |

DAE, PLY, glTF, STEP 등은 MuJoCo가 직접 읽지 못합니다. MuJoCo Studio의 [CAD 임포트](#doc:cad)를 쓰면 이런 형식을 불러와 STL로 바꾼 MJCF를 만들 수 있습니다.

## 메시 선언과 사용

\`\`\`xml
<compiler meshdir="meshes"/>
<asset>
  <mesh name="base_vis" file="base.obj"/>
  <mesh name="base_col" file="base_collision.stl"/>
  <mesh name="bracket"  file="bracket.stl" scale="0.001 0.001 0.001"/>
</asset>
<worldbody>
  <body name="base">
    <geom type="mesh" mesh="base_vis" contype="0" conaffinity="0" group="2"/>
    <geom type="mesh" mesh="base_col" group="3"/>
  </body>
</worldbody>
\`\`\`

- \`meshdir\`: 메시 파일을 찾을 폴더 (메인 XML 기준 상대 경로)
- \`scale\`: 축별 배율. 음수를 주면 대칭(미러) 메시
- \`name\`을 생략하면 파일명(확장자 제외)이 이름이 됨

## 충돌은 볼록 껍질(convex hull)

MuJoCo는 메시 geom의 충돌 검사에 메시의 **볼록 껍질**을 사용합니다. 렌더링은 원래 메시로 하지만, 충돌할 때는 메시를 고무막으로 감싼 듯한 형상으로 취급합니다.

- 컵, 그리퍼 안쪽, U자 브래킷처럼 **오목한 부분은 메워집니다**. 컵 안에 물체를 넣을 수 없는 이유입니다.
- 해결: 형상을 여러 개의 볼록 조각으로 나누기(**convex decomposition**). CoACD, V-HACD 같은 도구로 분해한 뒤 각 조각을 별도 geom으로 넣으세요.
- 또는 primitive(박스·캡슐) 여러 개로 근사하기 — 가장 빠르고 안정적
- \`maxhullvert\` 속성으로 볼록 껍질의 정점 수를 제한해 충돌 속도를 높일 수 있습니다.

## 메시 품질과 삼각형 수

| 용도 | 권장 |
|---|---|
| 시각용 | 파트당 수천~수만 삼각형이면 충분. 모델 전체 수십만 이하 |
| 충돌용 | 단순할수록 좋음. 볼록 조각당 수십~수백 정점 |

- CAD에서 STL로 내보낼 때 **해상도(chord tolerance, 각도 허용치)** 를 낮추면 삼각형 수가 크게 줄어듭니다.
- 이미 무거운 메시는 Blender의 Decimate, MeshLab의 Quadric Edge Collapse 등으로 단순화합니다.
- 도구 모음의 **메시 분석기**로 삼각형 수와 크기를 확인하세요.

> ⚠️ 삼각형이 수백만 개인 메시는 로딩과 렌더링이 매우 느려지고, 브라우저 메모리가 부족할 수 있습니다.

## CAD 단위 문제

MuJoCo는 단위를 모르기 때문에 메시 좌표 숫자를 **그대로 미터로** 해석합니다. 대부분의 기계 CAD는 **mm**로 내보내므로 그대로 쓰면 1000배 큰 모델이 됩니다.

- 해결 1: \`scale="0.001 0.001 0.001"\`
- 해결 2: CAD에서 내보낼 때 단위를 m로 지정
- 해결 3: CAD 임포트에서 단위를 mm로 선택

> 💡 메시 분석기에서 바운딩박스가 300처럼 크게 나오면 mm, 0.3처럼 나오면 m일 가능성이 높습니다.

## 메시 원점과 위치

- 메시의 정점 좌표는 메시 파일의 원점을 기준으로 합니다. CAD에서 파트마다 원점이 어디인지(어셈블리 원점 vs 파트 원점) 확인하세요.
- MuJoCo는 내부적으로 메시를 질량 중심과 주축에 맞춰 다시 배치하지만, geom 위치를 그만큼 보정하므로 화면에는 원래 좌표대로 보입니다.
- 메시가 닫혀 있지 않거나 법선이 뒤집혀 있으면 부피가 음수/0이 되어 질량 계산 오류가 날 수 있습니다. 이때는 메시를 수리하거나 \`<inertial>\`을 직접 지정하세요. (\`<mesh inertia="shell">\` 옵션으로 표면 기반 관성 계산도 가능)

## 움직이는 궤도 벨트 (Studio 전용 확장)

MuJoCo에는 바퀴를 감고 도는 벨트를 표현하는 요소가 없고, 텍스처 스크롤도 지원하지 않습니다. 그래서 MuJoCo Studio는 \`<custom>\`의 \`<text>\`로 벨트를 선언하면 **렌더러가 관절 각도에 맞춰 러그(돌기)를 경로를 따라 움직여** 그립니다. 물리에는 영향이 없고, 다른 MuJoCo 뷰어는 이 선언을 무시하므로 정적인 벨트 geom을 함께 두면 어디서든 자연스럽게 보입니다.

\`\`\`xml
<custom>
  <text name="studio:track:left" data="body=chassis joint=left_sprocket_spin
        x0=-0.365 x1=0.365 zc=0.135 r=0.127 y=0.36 width=0.12 pitch=0.034
        hide=left_belt,left_lug"/>
</custom>
\`\`\`

| 키 | 의미 |
|---|---|
| \`body\` | 벨트가 붙은 몸체 (보통 차체) |
| \`joint\` | 벨트를 끄는 회전 관절 — 각도 × \`r\` 만큼 벨트가 이동 |
| \`x0\`, \`x1\`, \`zc\` | 뒤·앞 끝 원의 중심 x와 높이 (몸체 좌표) |
| \`r\`, \`y\`, \`width\` | 벨트 바깥면 반지름, 중심 y, 폭 |
| \`pitch\`, \`thick\`, \`lug\` | 러그 간격, 벨트 두께, 러그 높이 |
| \`color\`, \`lugcolor\` | \`r,g,b\` (0~1) |
| \`hide\` | 이 이름으로 시작하는 geom은 Studio에서 숨김 (정적인 벨트 대체) |

> 💡 라이브러리의 **궤도형 구동부** 두 모델이 이 방식을 씁니다.

## 바닥에 남는 발자국 (Studio 전용 확장)

MuJoCo 바닥은 눌려도 변형되지 않습니다. 대신 Studio는 물리 엔진이 계산한 **실제 접촉력**으로 바닥을 누른 압력을 구해 흔적을 그립니다. 압력 = (발과 바닥 사이 법선 접촉력의 합) ÷ (발바닥 면적 π·a·b, a·b = 발 geom 크기)이고, 흔적은 실제 접촉점에 발 모양 타원으로 남습니다. 세게 누를수록 진해지고, 발이 미끄러지면 끌린 자국이 됩니다. 시뮬레이션을 리셋하면 지워집니다.

\`\`\`xml
<custom>
  <text name="studio:prints" data="ground=grass_field
        geoms=front_l_foot,front_r_foot,hind_l_foot,hind_r_foot
        kpa=20 min=3 res=1024 fade=0"/>
</custom>
\`\`\`

| 키 | 의미 |
|---|---|
| \`ground\` | 흔적을 그릴 바닥 geom (plane 또는 hfield) |
| \`geoms\` | 발 geom 이름 (쉼표 구분) |
| \`min\`, \`kpa\` | 흔적이 생기기 시작하는 압력, 가장 진해지는 압력 (kPa) |
| \`res\` | 흔적 지도 해상도 (px, 바닥 전체) |
| \`color\`, \`soil\` | 눌린 풀 색, 아주 세게 눌려 드러난 흙 색 (\`r,g,b\` 0~1) |
| \`fade\` | 풀이 다시 일어서는 반감기(초). 0이면 흔적이 계속 남음 |

> 💡 **로봇 거북이**(20 kg)는 걸을 때 발 하나가 50~110 N으로 눌러 약 5~11 kPa가 됩니다. 질량을 바꾸면 흔적의 진하기도 함께 바뀝니다.
`,
  },
  {
    id: 'concept-defaults-classes',
    title: '기본값과 클래스 (default)',
    category: 'concept',
    summary: '<default>와 class/childclass로 반복되는 속성을 한곳에서 관리하는 방법과 상속 규칙을 설명합니다.',
    keywords: ['default', '기본값', 'class', 'childclass', '클래스', '상속', 'inheritance', 'main'],
    related: ['concept-mjcf-structure', 'mjcf-cheatsheet', 'view-controls'],
    body: `# 기본값과 클래스 (default)

로봇 모델에는 같은 속성이 수십 번 반복되기 쉽습니다(관절 damping, geom 색상, 충돌 설정 등). \`<default>\`를 쓰면 이런 값을 한 곳에서 관리할 수 있습니다.

## 기본 사용법

\`\`\`xml
<default>
  <!-- 최상위 default = "main" 클래스. 모든 요소에 적용 -->
  <joint damping="0.5" armature="0.01"/>
  <geom rgba="0.8 0.6 0.4 1" friction="0.8 0.005 0.0001"/>

  <default class="visual">
    <geom contype="0" conaffinity="0" group="2"/>
  </default>
  <default class="collision">
    <geom group="3" rgba="0.5 0.5 0.5 0.3"/>
  </default>
  <default class="big_joint">
    <joint damping="5" armature="0.1"/>
  </default>
</default>
\`\`\`

## 클래스 적용

- \`class="이름"\`: 이 요소 하나에 클래스 적용
- \`childclass="이름"\`: 바디에 쓰면 **그 바디와 모든 자손 요소**의 기본 클래스가 됨

\`\`\`xml
<body name="arm" childclass="big_joint">
  <joint name="shoulder" axis="0 1 0"/>              <!-- damping=5 -->
  <geom class="visual" type="mesh" mesh="arm_vis"/>  <!-- 시각 전용 -->
  <geom class="collision" type="capsule" fromto="0 0 0 0 0 0.3" size="0.04"/>
</body>
\`\`\`

## 상속 규칙

1. 최상위 \`<default>\`는 이름이 **main**인 클래스입니다. 클래스를 지정하지 않은 요소는 main을 따릅니다.
2. 중첩된 \`<default class="자식">\`은 부모 클래스의 값을 **상속**하고, 다시 적은 속성만 덮어씁니다.
3. 요소에 직접 적은 속성이 항상 우선합니다.
4. 우선순위: 요소 자체 속성 > \`class\` > 가장 가까운 조상의 \`childclass\` > main

> ⚠️ 클래스 이름 오타는 \`unknown default class\` 컴파일 오류가 납니다.

> 💡 Menagerie 모델들은 대부분 \`visual\` / \`collision\` 클래스로 시각용·충돌용 geom을 분리합니다. 좋은 참고 자료입니다.

## 언제 쓰면 좋은가

- 같은 종류의 관절·모터가 여러 개인 로봇 (다리 4개의 사족 로봇 등)
- 시각/충돌 geom 분리
- 모든 geom의 마찰이나 solref를 한 번에 바꾸고 싶을 때
- 액추에이터 kp, ctrlrange를 그룹별로 관리할 때 (\`<default><position kp="100"/></default>\`)
`,
  },
  // ───────────────────────────── MJCF 레퍼런스 ─────────────────────────────
  {
    id: 'mjcf-cheatsheet',
    title: 'MJCF 치트시트',
    category: 'mjcf',
    summary: '바디, geom, 관절, 액추에이터, 센서, 조명, 카메라, 재질, 텐던 등 주요 요소의 자주 쓰는 코드 조각 모음입니다.',
    keywords: ['치트시트', '스니펫', '예제', '레퍼런스', 'cheatsheet', 'snippet', 'reference', 'light', 'camera', 'material', 'texture', 'floor', '바닥', '조명', '카메라', '재질', 'hfield', 'keyframe'],
    related: ['mjcf-templates', 'editor', 'concept-mjcf-structure', 'concept-defaults-classes'],
    body: `# MJCF 치트시트

자주 쓰는 MJCF 조각 모음입니다. MJCF 에디터의 **스니펫 삽입**으로도 같은 블록을 넣을 수 있습니다.

## compiler / option

\`\`\`xml
<compiler angle="degree" meshdir="meshes" texturedir="textures" autolimits="true"/>
<option timestep="0.002" integrator="implicitfast" gravity="0 0 -9.81"/>
\`\`\`

각도 단위, 에셋 폴더, 물리 스텝과 적분기를 정합니다.

## 바닥 (체크무늬)

\`\`\`xml
<asset>
  <texture name="grid" type="2d" builtin="checker" width="512" height="512"
           rgb1="0.2 0.3 0.4" rgb2="0.1 0.2 0.3"/>
  <material name="grid" texture="grid" texrepeat="4 4" reflectance="0.1"/>
</asset>
<worldbody>
  <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
</worldbody>
\`\`\`

plane의 size가 \`0 0\`이면 렌더링상 무한 평면입니다.

## 조명과 하늘

\`\`\`xml
<asset>
  <texture type="skybox" builtin="gradient" rgb1="0.3 0.5 0.7" rgb2="0 0 0" width="512" height="512"/>
</asset>
<worldbody>
  <light name="sun" pos="0 0 4" dir="0 0 -1" directional="true" castshadow="true"/>
  <light name="spot" pos="1 1 3" dir="-1 -1 -3" diffuse="0.6 0.6 0.6"/>
</worldbody>
\`\`\`

## 카메라

\`\`\`xml
<camera name="front" pos="2 0 1" xyaxes="0 1 0 -0.4 0 1" fovy="45"/>
<camera name="track" mode="trackcom" pos="0 -3 1" xyaxes="1 0 0 0 0.3 1"/>
\`\`\`

\`mode="trackcom"\`은 바디 무게중심을 따라가는 카메라입니다. 바디 안에 넣으면 그 바디에 붙어 움직입니다.

## 바디 + 자유 관절 (떨어지는 상자)

\`\`\`xml
<body name="box" pos="0 0 1">
  <freejoint/>
  <geom type="box" size="0.1 0.1 0.1" rgba="0.9 0.4 0.2 1" mass="1"/>
</body>
\`\`\`

## 회전 관절 체인

\`\`\`xml
<body name="link1" pos="0 0 0.1">
  <joint name="j1" type="hinge" axis="0 0 1" range="-180 180" damping="0.1"/>
  <geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.03"/>
  <body name="link2" pos="0.3 0 0">
    <joint name="j2" axis="0 1 0" range="-90 90"/>
    <geom type="capsule" fromto="0 0 0 0.25 0 0" size="0.025"/>
  </body>
</body>
\`\`\`

## 직선 관절 (리니어 스테이지)

\`\`\`xml
<body name="carriage">
  <joint name="slider" type="slide" axis="1 0 0" range="-0.5 0.5"/>
  <geom type="box" size="0.05 0.05 0.02"/>
</body>
\`\`\`

## geom 종류 모음

\`\`\`xml
<geom type="sphere"    size="0.05"/>
<geom type="capsule"   size="0.03" fromto="0 0 0 0 0 0.2"/>
<geom type="cylinder"  size="0.04 0.1"/>
<geom type="box"       size="0.1 0.05 0.02"/>
<geom type="ellipsoid" size="0.1 0.05 0.03"/>
<geom type="mesh"      mesh="part1"/>
\`\`\`

## 재질과 텍스처

\`\`\`xml
<asset>
  <texture name="wood" type="2d" file="wood.png"/>
  <material name="wood" texture="wood" specular="0.3" shininess="0.5"/>
  <material name="red_metal" rgba="0.8 0.1 0.1 1" specular="0.8" shininess="0.9" reflectance="0.2"/>
</asset>
<geom type="box" size="0.2 0.2 0.02" material="wood"/>
\`\`\`

## 메시

\`\`\`xml
<asset>
  <mesh name="part1" file="part1.stl" scale="0.001 0.001 0.001"/>
</asset>
<geom type="mesh" mesh="part1" rgba="0.7 0.7 0.7 1"/>
\`\`\`

## 사이트

\`\`\`xml
<site name="tool_tip" pos="0 0 0.1" size="0.01" rgba="1 0 0 1"/>
\`\`\`

## 액추에이터

\`\`\`xml
<actuator>
  <motor    name="tau1" joint="j1" gear="50" ctrlrange="-1 1"/>
  <position name="pos2" joint="j2" kp="100" kv="5" ctrlrange="-1.57 1.57" forcerange="-30 30"/>
  <velocity name="vel3" joint="wheel" kv="2" ctrlrange="-10 10"/>
</actuator>
\`\`\`

## 센서

\`\`\`xml
<sensor>
  <jointpos      name="j1_pos" joint="j1"/>
  <jointvel      name="j1_vel" joint="j1"/>
  <accelerometer name="acc"    site="imu"/>
  <gyro          name="gyro"   site="imu"/>
  <touch         name="tip"    site="tool_tip"/>
  <framepos      name="ee_pos" objtype="site" objname="tool_tip"/>
</sensor>
\`\`\`

## 텐던

\`\`\`xml
<tendon>
  <fixed name="couple">
    <joint joint="j1" coef="1"/>
    <joint joint="j2" coef="-1"/>
  </fixed>
  <spatial name="rope" width="0.002" range="0 1">
    <site site="a"/>
    <site site="b"/>
  </spatial>
</tendon>
\`\`\`

## 등식 구속

\`\`\`xml
<equality>
  <connect body1="link3" body2="link4" anchor="0.1 0 0"/>
  <weld    body1="gripper" body2="object"/>
  <joint   joint1="finger_l" joint2="finger_r" polycoef="0 1 0 0 0"/>
</equality>
\`\`\`

## 접촉 제외 / 쌍 지정

\`\`\`xml
<contact>
  <exclude body1="upper_arm" body2="forearm"/>
  <pair geom1="finger" geom2="object" friction="1.5 1.5 0.01 0.001 0.001" condim="4"/>
</contact>
\`\`\`

pair의 friction은 5개 값(미끄럼 2, 비틀림 1, 구름 2)입니다.

## 키프레임

\`\`\`xml
<keyframe>
  <key name="home" qpos="0 0.5 -1.0" ctrl="0 0.5 -1.0"/>
</keyframe>
\`\`\`

qpos 길이는 모델의 nq와 같아야 합니다(free 관절은 7개 값: x y z qw qx qy qz).

## 높이맵 지형

\`\`\`xml
<asset>
  <hfield name="terrain" file="terrain.png" size="5 5 0.5 0.1"/>
</asset>
<geom type="hfield" hfield="terrain"/>
\`\`\`

size = 반폭 X, 반폭 Y, 최대 높이, 바닥 두께.

## include

\`\`\`xml
<include file="robot.xml"/>
\`\`\`

다른 MJCF 파일을 그 자리에 삽입합니다. 장면(scene.xml)과 로봇을 분리할 때 유용합니다. 포함되는 파일도 \`<mujoco>\` 루트를 가져야 합니다.
`,
  },
  {
    id: 'mjcf-templates',
    title: 'MJCF 템플릿',
    category: 'mjcf',
    summary: '빈 장면, 2자유도 로봇 팔, 차동 구동 이동 로봇의 완전한 최소 MJCF 템플릿을 제공합니다.',
    keywords: ['템플릿', '예제', '시작', 'template', 'example', 'scene', '로봇 팔', 'arm', '이동 로봇', 'mobile robot', 'differential drive', '차동 구동'],
    related: ['mjcf-cheatsheet', 'editor', 'quickstart', 'concept-mjcf-structure'],
    body: `# MJCF 템플릿

아래 템플릿을 복사해 MJCF 에디터에 붙여 넣고 **적용(Ctrl+S)** 하면 바로 동작합니다. 새 모델을 시작할 때 출발점으로 쓰세요.

## 1. 빈 장면

바닥, 조명, 하늘, 떨어지는 공 하나가 있는 가장 기본적인 장면입니다.

\`\`\`xml
<mujoco model="empty_scene">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <visual>
    <headlight diffuse="0.6 0.6 0.6" ambient="0.3 0.3 0.3" specular="0 0 0"/>
  </visual>

  <asset>
    <texture type="skybox" builtin="gradient" rgb1="0.3 0.5 0.7" rgb2="0 0 0"
             width="512" height="512"/>
    <texture name="grid" type="2d" builtin="checker" width="512" height="512"
             rgb1="0.1 0.2 0.3" rgb2="0.2 0.3 0.4"/>
    <material name="grid" texture="grid" texrepeat="2 2" texuniform="true" reflectance="0.2"/>
  </asset>

  <worldbody>
    <light pos="0 0 3" dir="0 0 -1" directional="true"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>

    <body name="ball" pos="0 0 1">
      <freejoint/>
      <geom type="sphere" size="0.1" rgba="0.9 0.3 0.2 1"/>
    </body>
  </worldbody>
</mujoco>
\`\`\`

## 2. 2자유도 로봇 팔

베이스가 고정된 2관절 평면 팔입니다. position 액추에이터로 각도를 지령합니다.

\`\`\`xml
<mujoco model="two_link_arm">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <default>
    <joint damping="0.5" armature="0.01"/>
    <geom rgba="0.7 0.7 0.8 1"/>
    <position kp="50" kv="2" forcerange="-20 20"/>
  </default>

  <asset>
    <texture name="grid" type="2d" builtin="checker" width="512" height="512"
             rgb1="0.1 0.2 0.3" rgb2="0.2 0.3 0.4"/>
    <material name="grid" texture="grid" texrepeat="4 4"/>
  </asset>

  <worldbody>
    <light pos="0 0 3" dir="0 0 -1" directional="true"/>
    <geom type="plane" size="0 0 0.05" material="grid"/>

    <body name="base" pos="0 0 0.05">
      <geom type="cylinder" size="0.08 0.05" rgba="0.3 0.3 0.3 1"/>

      <body name="link1" pos="0 0 0.05">
        <joint name="shoulder" axis="0 1 0" range="-120 120"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.4" size="0.04"/>

        <body name="link2" pos="0 0 0.4">
          <joint name="elbow" axis="0 1 0" range="-150 150"/>
          <geom type="capsule" fromto="0 0 0 0 0 0.3" size="0.035"/>
          <site name="tip" pos="0 0 0.3" size="0.02" rgba="1 0 0 1"/>
        </body>
      </body>
    </body>
  </worldbody>

  <actuator>
    <position name="shoulder" joint="shoulder" ctrlrange="-2.09 2.09"/>
    <position name="elbow"    joint="elbow"    ctrlrange="-2.61 2.61"/>
  </actuator>

  <sensor>
    <jointpos name="shoulder_pos" joint="shoulder"/>
    <jointpos name="elbow_pos"    joint="elbow"/>
    <framepos name="tip_pos" objtype="site" objname="tip"/>
  </sensor>

  <keyframe>
    <key name="home" qpos="0.5 -1.0" ctrl="0.5 -1.0"/>
  </keyframe>
</mujoco>
\`\`\`

> ℹ️ \`range\`는 compiler angle에 따라 도 단위지만, position 액추에이터의 \`ctrlrange\`는 관절 위치(\`qpos\`)와 같은 **라디안**으로 해석됩니다. 120° ≈ 2.09 rad.

## 3. 차동 구동 이동 로봇

자유롭게 움직이는 몸체에 좌우 바퀴 두 개와 볼 캐스터가 달린 로봇입니다. velocity 액추에이터로 바퀴 속도를 지령합니다.

\`\`\`xml
<mujoco model="diff_drive">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <asset>
    <texture name="grid" type="2d" builtin="checker" width="512" height="512"
             rgb1="0.1 0.2 0.3" rgb2="0.2 0.3 0.4"/>
    <material name="grid" texture="grid" texrepeat="8 8"/>
  </asset>

  <worldbody>
    <light pos="0 0 3" dir="0 0 -1" directional="true"/>
    <geom type="plane" size="0 0 0.05" material="grid" friction="1 0.005 0.0001"/>

    <body name="chassis" pos="0 0 0.06">
      <freejoint/>
      <geom name="body" type="box" size="0.15 0.1 0.03" rgba="0.2 0.5 0.8 1" mass="2"/>
      <site name="imu" pos="0 0 0.03" size="0.01"/>

      <body name="wheel_left" pos="0 0.12 -0.01">
        <joint name="left" type="hinge" axis="0 1 0" damping="0.01"/>
        <geom type="cylinder" size="0.05 0.015" euler="90 0 0"
              rgba="0.1 0.1 0.1 1" mass="0.2" condim="4"/>
      </body>

      <body name="wheel_right" pos="0 -0.12 -0.01">
        <joint name="right" type="hinge" axis="0 1 0" damping="0.01"/>
        <geom type="cylinder" size="0.05 0.015" euler="90 0 0"
              rgba="0.1 0.1 0.1 1" mass="0.2" condim="4"/>
      </body>

      <body name="caster" pos="-0.12 0 -0.04">
        <joint type="ball" damping="0.0001"/>
        <geom type="sphere" size="0.02" friction="0.1 0.005 0.0001" mass="0.05"/>
      </body>
    </body>
  </worldbody>

  <actuator>
    <velocity name="left"  joint="left"  kv="1" ctrlrange="-20 20"/>
    <velocity name="right" joint="right" kv="1" ctrlrange="-20 20"/>
  </actuator>

  <sensor>
    <gyro name="gyro" site="imu"/>
    <framepos name="pos" objtype="body" objname="chassis"/>
  </sensor>
</mujoco>
\`\`\`

> 💡 두 바퀴에 같은 값을 주면 직진, 반대 값을 주면 제자리 회전합니다. 컨트롤러 스크립트로 \`data.ctrl[0] = 10; data.ctrl[1] = 5;\`처럼 넣으면 원을 그리며 돕니다.

## 템플릿 활용 팁

- 바퀴 cylinder의 \`euler="90 0 0"\`은 기본 Z축 원기둥을 Y축 방향으로 눕히는 회전입니다.
- 새 링크를 추가할 때는 \`fromto\` 캡슐로 먼저 뼈대를 만들고, 나중에 메시로 바꾸면 편합니다.
- 질량을 명시하지 않으면 밀도 1000(물)로 계산됩니다. 실제 로봇과 비슷하게 하려면 \`mass\`를 지정하세요.
`,
  },
  // ───────────────────────────── FAQ / 문제 해결 ─────────────────────────────
  {
    id: 'faq-troubleshooting',
    title: '문제 해결',
    category: 'faq',
    summary: '모델 폭발, 관통, 메시 누락, package:// 경로, 느린 STEP, 바닥 뚫림, 성능, WASM 로드 실패, 데이터 저장 위치 등 자주 겪는 문제의 해결법입니다.',
    keywords: ['문제 해결', '오류', '에러', '폭발', '불안정', '관통', '메시 못 찾음', 'package', 'STEP 느림', '바닥 뚫림', '성능', '느림', 'WASM', '저장 위치', 'troubleshooting', 'error', 'unstable', 'explode', 'NaN', 'penetration', 'not found', 'slow'],
    related: ['concept-solver-options', 'concept-contacts', 'concept-inertia', 'workspace', 'concept-urdf-vs-mjcf', 'concept-meshes'],
    body: `# 문제 해결

## 모델이 폭발하거나 불안정해요

시뮬레이션을 시작하자마자 바디가 날아가거나, 떨리거나, 경고(\`Nan, Inf or huge value in QACC\` 등)가 나오는 경우입니다.

1. 적분기를 **implicitfast**로 바꿔 보세요 (플레이그라운드 물리 옵션 → 적분기).
2. **timestep을 줄이세요** (0.002 → 0.001 → 0.0005).
3. **질량 0/극소 바디**가 없는지 확인 (도구 모음 → 모델 분석기). 질량비가 1000배 이상인 바디가 연결되어 있지 않은지 확인.
4. 초기 자세에서 **geom이 서로 겹쳐 있지 않은지** 확인. 겹친 상태로 시작하면 큰 반발력이 생깁니다. 보기 옵션의 접촉점 표시로 확인하세요.
5. 액추에이터 **kp가 너무 크지 않은지**, \`forcerange\`가 있는지 확인.
6. 관절에 \`armature\`(0.001~0.1)와 \`damping\`을 조금 주세요.
7. 접촉 \`solref\`의 timeconst가 timestep의 2배 이상인지 확인.

## 물체가 서로 파고들어요 (관통)

- MuJoCo 접촉은 부드러운 구속이라 **약간의 관통은 정상**입니다(보통 1 mm 이하).
- 많이 파고든다면: 솔버 iterations를 늘리기, timestep 줄이기, \`solimp\`의 dmin/dmax를 1에 가깝게(예: \`0.95 0.99 0.001\`), \`solref\` timeconst 줄이기
- 무거운 물체를 얇은 geom이 받치는 구조라면 충돌 형상을 두껍게

## 물체가 바닥을 뚫고 떨어져요

- **바닥 geom이 있는지** 확인하세요. \`<geom type="plane" .../>\`이 worldbody에 있어야 합니다.
- 바닥이나 물체의 \`contype\`/\`conaffinity\`가 0이 아닌지, 서로 비트가 맞는지 확인 ([접촉](#doc:concept-contacts)).
- 물체 geom이 시각용(group 2, contype 0)만 있고 충돌용 geom이 없는 경우가 흔합니다.
- 물리 옵션에서 **접촉이 꺼져 있지 않은지** 확인.
- 매우 빠른 작은 물체는 한 스텝에 바닥을 통과할 수 있습니다 → timestep 줄이기, margin 약간 주기.

## 메시를 찾을 수 없다는 오류 (could not open file / resource not found)

- XML만 불러오고 메시는 안 불러온 경우입니다. **폴더째 또는 zip으로** 불러오세요.
- 경로 확인: \`file\` 경로는 메인 XML 위치 + \`meshdir\` 기준입니다.
- 대소문자 확인: \`Link1.STL\` ≠ \`link1.stl\`
- 절대 경로(\`C:/...\`, \`/home/...\`)는 쓸 수 없습니다.
- 메시 형식이 STL/OBJ/MSH인지 확인 (DAE 불가).

자세한 규칙은 [워크스페이스 경로 규칙](#doc:workspace)을 보세요.

## URDF의 package:// 경로

- MuJoCo 자체는 \`package://\`를 이해하지 못합니다.
- **URDF 변환기**는 \`package://패키지/경로/파일.stl\`에서 파일명을 추출해 업로드된 파일과 자동 매칭합니다. 메시 파일들을 URDF와 함께 업로드하세요.
- 같은 파일명이 여러 폴더에 있으면 잘못 매칭될 수 있습니다. 변환 로그를 확인하고 필요하면 파일명을 바꾸세요.

## STEP 불러오기가 너무 느려요

- STEP은 곡면 데이터를 메시로 변환하는 계산이 필요합니다. 수백 개 파트의 어셈블리는 수십 초 이상 걸릴 수 있습니다.
- CAD에서 볼트·너트·나사산 등 **불필요한 작은 파트를 제거**하거나 단순화한 뒤 내보내세요.
- 가능하면 CAD에서 직접 **STL(적당한 해상도)** 로 파트별 내보내기를 하는 것이 더 빠릅니다.
- 메모리가 부족하면 탭이 멈출 수 있습니다. 다른 탭을 닫고 다시 시도하세요.

## 브라우저가 느려요 (성능)

- 보기 옵션에서 **그림자**를 끄세요. 렌더링 부담이 큽니다.
- 접촉력 표시, 투명 모드 등 시각화 옵션을 필요할 때만 켜세요.
- 메시 삼각형 수를 줄이세요 (메시 분석기로 확인).
- 충돌 메시를 primitive로 바꾸면 물리 계산이 빨라집니다.
- timestep이 너무 작으면 실시간을 따라가지 못합니다 (실시간 배율 표시 확인).
- 컨트롤러 스크립트에서 매 스텝 \`console.log\`를 하지 마세요.
- 그래프 신호를 너무 많이 띄우지 마세요.
- 하드웨어 가속(GPU)이 켜진 최신 Chrome/Edge/Firefox를 사용하세요.

## WASM 로드 실패 / 엔진을 불러오지 못함

- MuJoCo 엔진은 WebAssembly로 동작합니다. **WebAssembly를 지원하는 최신 브라우저**가 필요합니다.
- 페이지를 **새로고침**(캐시 무시: Ctrl+Shift+R)해 보세요.
- 회사 보안 정책·확장 프로그램이 WASM을 막을 수 있습니다. 확장 프로그램을 끄거나 다른 브라우저로 시도하세요.
- 파일을 직접 더블클릭해 \`file://\`로 열면 동작하지 않습니다. \`npm run dev\` 등으로 **로컬 서버를 통해** 접속하세요.
- 메모리가 부족한 기기(오래된 모바일)에서는 큰 모델 로딩이 실패할 수 있습니다.

## 데이터는 어디에 저장되나요?

- 워크스페이스(현재 프로젝트), 최근 프로젝트, 내 컬렉션은 모두 **브라우저의 IndexedDB**에 저장됩니다. 서버로 업로드되지 않습니다.
- 브라우저별·사이트 주소별로 따로 저장됩니다. 주소(포트 포함)가 바뀌면 다른 저장소로 취급됩니다.
- 브라우저 "인터넷 사용 기록 삭제 → 쿠키 및 사이트 데이터"를 지우면 함께 삭제됩니다.
- 시크릿/개인 정보 보호 창에서는 창을 닫으면 사라집니다.
- 안전하게 보관하려면 **[내보내기(zip)]** 또는 내 컬렉션 **전체 백업(zip)** 을 사용하세요.

## 관절이 반대로 돌거나 엉뚱한 곳을 중심으로 돌아요

- 관절 \`axis\` 부호를 바꾸거나, 관절 \`pos\`(회전 중심)를 확인하세요.
- 각도 단위(도/라디안)가 맞는지 확인하세요 ([좌표계](#doc:concept-coordinates)).
- 뷰어의 관절 슬라이더와 보기 옵션의 **관절 축** 표시로 확인하는 것이 가장 빠릅니다.

## 액추에이터 슬라이더를 움직여도 로봇이 안 움직여요

- 컨트롤러 스크립트가 적용되어 있으면 슬라이더 값을 덮어씁니다. 스크립트를 해제하세요.
- \`gear\`나 \`kp\`가 너무 작거나, \`forcerange\`가 너무 좁을 수 있습니다.
- 관절 \`damping\`/\`frictionloss\`가 너무 크지 않은지 확인하세요.
- 시뮬레이션이 일시정지 상태가 아닌지 확인하세요 (Space).
`,
  },
  {
    id: 'faq-general',
    title: '자주 묻는 질문',
    category: 'faq',
    summary: 'MuJoCo가 무엇인지, 라이선스, 오프라인 사용, 지원 브라우저 등 일반적인 질문에 답합니다.',
    keywords: ['FAQ', '질문', 'MuJoCo란', '라이선스', 'license', 'Apache', '오프라인', 'offline', '브라우저', 'browser', 'Chrome', 'Firefox', 'Safari', 'Python', '호환'],
    related: ['welcome', 'library-online', 'faq-troubleshooting', 'workspace'],
    body: `# 자주 묻는 질문

## MuJoCo가 뭔가요?

**MuJoCo**(Multi-Joint dynamics with Contact)는 로봇 공학, 생체역학, 강화학습 연구에 널리 쓰이는 물리 엔진입니다. 원래 Emo Todorov가 개발했고, 2021년 Google DeepMind가 인수해 오픈 소스로 공개했습니다. 관절로 연결된 다물체 시스템과 접촉을 빠르고 정확하게 시뮬레이션하는 것이 강점입니다.

## MuJoCo Studio의 물리는 데스크톱 MuJoCo와 같나요?

네. 공식 MuJoCo WebAssembly 빌드(\`@mujoco/mujoco\`)를 사용하므로 같은 엔진 코드로 계산합니다. 같은 모델·같은 옵션이면 Python \`mujoco\` 패키지와 본질적으로 같은 결과를 냅니다(부동소수점·빌드 차이로 아주 작은 수치 차이는 있을 수 있습니다). 여기서 만든 MJCF는 데스크톱 MuJoCo에서 그대로 열 수 있습니다.

## 라이선스는 어떻게 되나요?

- **MuJoCo 엔진**은 **Apache License 2.0**으로 무료이며 상업적 사용도 가능합니다.
- **모델 파일**의 라이선스는 각 모델을 따릅니다. 온라인 탭에서 가져온 Menagerie 모델 등은 각 저장소의 LICENSE를 확인하세요. [온라인 모델 가져오기](#doc:library-online)
- 직접 만든 모델은 여러분의 것입니다.

## 인터넷 없이 쓸 수 있나요?

대부분의 기능은 오프라인에서 동작합니다. 앱을 한 번 로드하면 물리 엔진, 뷰어, 에디터, 변환기, 도구 모음, 기본 에셋, 내 컬렉션은 모두 브라우저 안에서 실행됩니다. 단, 다음은 네트워크가 필요합니다.

- 에셋 라이브러리 **온라인** 탭 (Menagerie, 공식 예제, GitHub URL)
- 도움말의 외부 링크

## 내 파일이 서버로 올라가나요?

아니요. 불러온 모든 파일은 **브라우저 안에서만** 처리되고 IndexedDB에 저장됩니다. 온라인 탭에서 모델을 가져올 때만 GitHub에서 파일을 내려받습니다.

## 어떤 브라우저를 지원하나요?

| 브라우저 | 지원 |
|---|---|
| Chrome / Edge (최신) | 권장. 가장 많이 테스트됨 |
| Firefox (최신) | 지원 |
| Safari (최신) | 대부분 동작. 큰 모델에서 메모리 제약이 있을 수 있음 |
| 모바일 브라우저 | 보기 위주로 가능하나 화면이 작고 성능이 제한적 |

WebAssembly와 WebGL이 필요합니다. 하드웨어 가속을 켜 두세요.

## Python에서 만든 모델을 열 수 있나요?

네. MJCF(.xml)라면 그대로 열립니다. Python에서 \`mujoco.MjModel\`을 만들고 \`mujoco.mj_saveLastXML("out.xml", model)\`로 저장한 파일도 열 수 있습니다. 메시가 있다면 폴더째 불러오세요.

## 여기서 만든 모델을 Python에서 쓰려면?

**[내보내기(zip)]** 로 받아 압축을 푼 뒤:

\`\`\`text
python -m mujoco.viewer --mjcf=path/to/model.xml
\`\`\`

또는 코드에서 \`mujoco.MjModel.from_xml_path("model.xml")\`로 불러옵니다.

## 강화학습 학습도 할 수 있나요?

MuJoCo Studio는 모델 제작·검사·간단한 제어 실험용 도구입니다. 대규모 학습은 Python(\`mujoco\`, Gymnasium, MJX 등)에서 하고, 여기서는 모델을 만들고 검증하는 데 쓰는 것을 권장합니다.

## 더 배우려면?

- [MuJoCo 공식 문서](https://mujoco.readthedocs.io)
- [MJCF XML 레퍼런스](https://mujoco.readthedocs.io/en/stable/XMLreference.html)
- [MuJoCo GitHub](https://github.com/google-deepmind/mujoco)
- [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie)
- 이 도움말의 [핵심 개념](#doc:concept-mjcf-structure) 문서들
`,
  },
];
