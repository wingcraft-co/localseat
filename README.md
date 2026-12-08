# localseat

홈서버에서 돌아가는 localseat 서비스 저장소입니다.
**인프라(CI/CD·서버·포트)는 준비돼 있고, 앱 코드를 채우면 됩니다.**
지금 들어 있는 `app/main.py`는 배포 파이프라인 확인용 임시 서버입니다. 통째로 바꿔도 됩니다.

## 한눈에

| 항목 | 값 |
|---|---|
| 서버 포트 | **`127.0.0.1:9006`** (홈서버 안에서만 열림, 외부 공개는 Cloudflare Tunnel로) |
| 컨테이너 안 포트 | `8000` |
| 헬스체크 | `GET /api/health` → `200` |
| 서버 폴더 | `/srv/users/hyojin/localseat` |
| 컨테이너 이름 | `hyojin-localseat` |
| 이미지 | `ghcr.io/wingcraft-co/localseat:sha-<커밋>` (공개) |
| 저장소 | **공개(public)** — 코드·이슈·CI 로그를 누구나 볼 수 있음 |
| 공개 도메인 | 아직 연결 안 함 |

## 배포 흐름

```
브랜치 → PR → CI(빌드 + 운영 조건으로 띄워서 헬스체크)
      → main 머지 → CI가 GHCR에 이미지 업로드
      → 홈서버 home-deployer가 5분 안에 받아서 교체
```

- **서버에서는 빌드하지 않습니다.** CI가 만든 이미지를 받아서 띄우기만 합니다.
- main에 직접 push하지 말고 PR로 올려 주세요. PR의 CI가 초록이어야 머지합니다.
- 배포 결과는 이 저장소 이슈로 남습니다.
  - `deploy:success`: 배포 알림용. 12시간 뒤 자동으로 닫힙니다.
  - `deploy:failed`: 헬스체크 실패 등. 이전 버전으로 자동 롤백되고 이슈가 열려 있습니다.
- 배포 때 서버의 `.env`와 `data/`는 건드리지 않습니다.

## 배포 계약 (앱 코드가 지켜야 할 것)

스택은 자유입니다(Node, Python, Rust 등). 아래 다섯 가지만 지키면 CI와 자동 배포가 그대로 돌아갑니다.

1. **루트의 `Dockerfile` 하나로 앱 전체가 빌드될 것.** 프런트·백엔드가 나뉘어 있으면 멀티 스테이지로 묶어 주세요.
2. **컨테이너 안 `8000`번 포트에서 HTTP를 받을 것.** `0.0.0.0:8000`으로 열어야 합니다(`127.0.0.1` 아님).
3. **`GET /api/health`가 `200`을 돌려줄 것**, 그리고 Dockerfile의 `HEALTHCHECK`를 유지할 것.
   home-deployer는 컨테이너가 `healthy`가 될 때까지 최대 3분 기다리고, 안 되면 롤백합니다.
4. **UID `1000`으로 실행되고, 쓰기는 `/app/data`와 `/tmp`에만 할 것.**
   운영 컨테이너는 루트 파일 시스템이 읽기 전용이고 권한(capability)이 모두 빠져 있습니다.
   CI도 같은 조건으로 띄워서 확인하므로, 여기서 통과하면 서버에서도 뜹니다.
5. **남아야 하는 데이터(SQLite DB, 업로드 파일 등)는 `/app/data`에 둘 것.**
   서버의 `./data`가 여기에 마운트되고, 배포 전마다 백업됩니다(SQLite는 `data/*.db` 자동 백업).
   PostgreSQL 같은 별도 DB 컨테이너가 필요하면 먼저 말해 주세요. 배포기 설정을 바꿔야 합니다.

**이 저장소와 이미지는 공개입니다.** 비밀 값(API 키, 비밀번호, 토큰, 개인 정보)은 코드·커밋·이미지·CI 로그에
절대 넣지 말고 환경 변수로 받아 주세요. 실수로 올렸다면 커밋을 지우는 것으로는 부족하니, 그 키를 바로 폐기하고 새로 발급해야 합니다.
새 환경 변수를 쓰면 `.env.example`에 이름과 설명을 추가하고, 실제 값은 서버 관리자에게 전달해 주세요.

## 스택별 테스트를 CI에 붙이기

`scripts/ci-test.sh`가 있으면 CI가 이미지 빌드 전에 실행합니다.
`scripts/ci-test.sh.example`을 복사해서 맞는 명령만 남기면 됩니다.

## 폴더 구조

```
.
├── .github/workflows/ci.yml   # PR·main: 빌드 + 스모크 테스트, main: GHCR 업로드
├── Dockerfile                 # 앱 이미지 (지금은 임시 서버, 바꿔도 됨)
├── docker-compose.yml         # 서버 실행 설정 (포트 9006, 보안 옵션) — 바꾸기 전에 상의
├── app/main.py                # 임시 서버: / 와 /api/health 만 응답
├── scripts/ci-test.sh.example # CI 테스트 훅 예시
└── .env.example               # 서버 환경 변수 목록 (값은 비움)
```

`docker-compose.yml`, `.github/workflows/ci.yml`은 서버 배포와 맞물려 있어서, 바꿔야 하면 PR에 이유를 적어 주세요.

## 로컬에서 실행

```bash
docker compose up --build
curl -s http://127.0.0.1:9006/api/health
```

운영과 같은 제약(읽기 전용, UID 1000)으로 띄워지므로, 로컬에서 뜨면 서버에서도 뜹니다.
Docker 없이 임시 서버만 볼 때는 `python3 app/main.py` → `http://127.0.0.1:8000`.

## 서버 운영 (서버 관리자용)

```bash
ssh home-server
cd /srv/users/hyojin/localseat
docker compose ps                       # 상태
docker logs --tail 100 hyojin-localseat # 로그
curl -s http://127.0.0.1:9006/api/health
home-deployer status                    # 자동 배포 상태
```

- `.env`: `cp .env.example .env && chmod 600 .env` 후 값 입력, 바꾼 뒤에는 `docker compose up -d`.
- home-deployer 등록 줄(`/etc/home-deployer/hyojin.conf`, 탭 구분):
  ```text
  localseat	wingcraft-co/localseat	/srv/users/hyojin/localseat	hyojin-localseat	sqlite	-
  ```
- 공개 저장소·공개 이미지라 배포기에 추가 토큰이 필요 없습니다(tripwiki·mealwiki와 같음).
- 비상 수동 배포: `sudo systemctl stop home-deployer@hyojin.timer`로 자동 배포를 멈춘 뒤,
  머지된 커밋을 서버 폴더에 받아 `docker compose up -d --build`, 끝나면 타이머를 다시 켭니다.

### 공개 도메인 연결 (필요할 때)

Cloudflare Tunnel(`home-server`) → Public Hostname 추가 → Service `HTTP` → `127.0.0.1:9006`.
공개 전에는 Zero Trust Access로 막아 두는 것을 권장합니다.
