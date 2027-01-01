# MuJoCo Studio 강화학습 패키지

MuJoCo Studio 의 **🧠 강화학습** 화면에서 정의한 과제를 PC 에서 학습하는 패키지입니다.
학습이 끝나면 `policy.onnx` 가 생기고, 이 파일을 Studio 에서 열면 학습된 동작을 3D 화면과 플레이그라운드에서 볼 수 있습니다.

## 빠른 시작 (Windows)

1. Python 3.11 또는 3.12 를 설치합니다 (https://www.python.org).
2. 이 폴더의 **`train.bat`** 을 더블클릭합니다.
   - 처음에는 가상 환경(`.venv`)을 만들고 MuJoCo·PyTorch·Stable-Baselines3 를 설치합니다 (몇 분).
   - 먼저 `check_env.py` 로 브라우저와 같은 환경인지 확인하고, 이어서 학습합니다.
3. 끝나면 `policy.onnx` 를 Studio 의 🧠 강화학습 → **정책 불러오기** 로 엽니다.

학습을 더 오래 하려면: `train.bat --steps 5000000`
데스크톱 뷰어로 보려면: `play.bat` (무작위 행동으로 과제 확인: `play.bat --random`)

## 직접 실행 (macOS / Linux / Windows)

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
python check_env.py                  # 브라우저와 같은 환경인지 확인
python train.py --steps 1000000      # 학습 → policy.onnx
python play.py                       # 데스크톱 뷰어로 보기
```

## 학습하는 동안 실시간으로 보기

`train.py` 는 학습하는 동안 이 컴퓨터에서만 열리는 작은 서버(`http://127.0.0.1:8765`)를 띄우고, 20초마다 최신 정책을 올립니다.
MuJoCo Studio 에서 같은 모델을 열고 **🧠 강화학습 → 🎓 학습 → 📡 학습 실시간 보기 → 연결** 을 누르면:

- 새 정책이 나올 때마다 3D 화면의 로봇이 그 정책으로 바뀝니다 (다음 에피소드부터)
- 학습 곡선(평균 보상·평균 길이)과 진행률이 보입니다

`--live-every 10` 으로 간격을, `--live-port 8766` 으로 포트를 바꿀 수 있고, `--live-port 0` 이면 끕니다.

## 파일

| 파일 | 내용 |
|---|---|
| `env.json` | 과제 명세: 관측·행동·보상·종료·랜덤화 (Studio 에서 만든 것) |
| `model/` | MuJoCo 모델 (MJCF 와 메시 파일) |
| `studio_env.py` | Gymnasium 환경. Studio 와 같은 식으로 관측·보상을 계산 |
| `train.py` | PPO 학습 (Stable-Baselines3). `--steps`, `--envs`, `--net`, `--resume`, `--live-port` |
| `live.py` | 학습 실시간 보기 서버 (train.py 가 자동으로 켬) |
| `export_onnx.py` | 학습 결과(runs/폴더)를 `policy.onnx` 로 다시 내보내기 |
| `play.py` | 정책을 MuJoCo 데스크톱 뷰어로 재생 |
| `check_env.py` | `reference.json`(브라우저가 만든 기준 궤적)과 비교 |
| `runs/` | 학습 기록·체크포인트 (학습하면 생김) |

## 얼마나 학습해야 하나요?

| 과제 | 대략 |
|---|---|
| 균형 잡기 (카트폴 등) | 10만 ~ 30만 스텝 (몇 분) |
| 목표 도달 (로봇 팔) | 50만 ~ 200만 스텝 |
| 서 있기 · 걷기 | 200만 ~ 1000만 스텝 (수십 분 ~ 몇 시간) |

학습 중 화면의 `ep_rew_mean` (에피소드 평균 보상)이 꾸준히 오르면 잘 되고 있는 것입니다.
잘 안 되면 Studio 에서 보상 가중치를 바꾸고 다시 내보내세요. 흔한 해결책:

- 넘어지기만 한다 → 종료 벌점(penalty)을 키우거나, 살아 있음(alive) 보상을 줄여 '버티기만 하는' 정책을 막기
- 떨면서 움직인다 → 행동 변화(action_rate) 벌점 키우기, 행동 배율(scale) 줄이기
- 한쪽으로 돈다 → 방향 틀어짐(yaw_rate)·옆 미끄러짐(lateral_vel) 벌점 키우기
- 실제 로봇처럼 튼튼하게 → 도메인 랜덤화(마찰·질량·밀기) 켜기
