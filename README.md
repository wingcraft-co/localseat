# localseat

홈서버에서 돌아가는 localseat 서비스 저장소입니다.
**인프라(CI/CD·서버·포트)는 준비돼 있고, 앱 코드를 채우면 됩니다.**
앱은 Astro 정적 빌드 + Node 22 서버(`server/app.mjs`)입니다.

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
| 공개 도메인 | `https://localseat.wingcraft.co` (Cloudflare Tunnel → `127.0.0.1:9006`) |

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

### 비밀 값과 공개 빌드 설정은 넣는 곳이 다릅니다

| 종류 | 예 | 넣는 곳 | 반영 시점 |
|---|---|---|---|
| 런타임 비밀 값 | `GOOGLE_MAPS_API_KEY`, `STAY_SEARCH_MONTHLY_CAP`, `PLACE_PHOTO_MONTHLY_CAP`, `GOOGLE_MAP_TILES_KEY` | 서버 `/srv/users/hyojin/localseat/.env` | 컨테이너 재시작 |
| 공개 빌드 설정 | `PUBLIC_BASE_URL`, `GA4_MEASUREMENT_ID`, `CLARITY_PROJECT_ID`, `NAVER_SITE_VERIFICATION` | GitHub 저장소 Settings → Secrets and variables → Actions → **Variables** | 다음 main 머지(이미지 재빌드) |

공개 빌드 설정은 HTML에 그대로 박히는 값이라 비밀이 아닙니다. 서버 `.env`에 넣어도 적용되지 않습니다.
값이 비어 있으면 해당 태그·스크립트를 넣지 않습니다.

## 스택별 테스트를 CI에 붙이기

`scripts/ci-test.sh`가 있으면 CI가 이미지 빌드 전에 실행합니다.
`scripts/ci-test.sh.example`을 복사해서 맞는 명령만 남기면 됩니다.

## 폴더 구조

```
.
├── .github/workflows/ci.yml   # PR·main: 빌드 + 스모크 테스트, main: GHCR 업로드
├── Dockerfile                 # 멀티 스테이지: Astro 빌드·검증 → Node 22 런타임
├── docker-compose.yml         # 서버 실행 설정 (포트 9006, 보안 옵션) — 바꾸기 전에 상의
├── src/                       # Astro 페이지·컴포넌트·데이터(src/data)
├── server/                    # 런타임 서버(app.mjs: 정적 파일 + /api/*, stay-proxy.mjs: 숙소 검색)
├── scripts/                   # 데이터 검증·테스트·빌드 결과 검사, ci-test.sh(CI 테스트 훅)
└── .env.example               # 환경 변수 목록 (값은 비움)
```

`docker-compose.yml`, `.github/workflows/ci.yml`은 서버 배포와 맞물려 있어서, 바꿔야 하면 PR에 이유를 적어 주세요.

## 로컬에서 실행

```bash
docker compose up --build
curl -s http://127.0.0.1:9006/api/health
```

운영과 같은 제약(읽기 전용, UID 1000)으로 띄워지므로, 로컬에서 뜨면 서버에서도 뜹니다.

## 서버 운영 (서버 관리자용)

```bash
ssh home-server
cd /srv/users/hyojin/localseat
docker compose ps                       # 상태
docker logs --tail 100 hyojin-localseat # 로그
curl -s http://127.0.0.1:9006/api/health
home-deployer status                    # 자동 배포 상태
```

- `.env`: `cp .env.example .env && chmod 600 .env` 후 값 입력. 바꾼 뒤에는 **지금 돌고 있는 이미지 그대로** 다시 띄웁니다
  (그냥 `docker compose up -d`를 하면 `IMAGE_TAG`가 비어 `:main`으로 바뀌거나 서버에서 빌드를 시도합니다).
  ```bash
  IMAGE_TAG="$(docker inspect -f '{{.Config.Image}}' hyojin-localseat | cut -d: -f2)" \
    docker compose up -d --no-build --pull never
  ```
- home-deployer 등록 줄(`/etc/home-deployer/hyojin.conf`, 탭 구분):
  ```text
  localseat	wingcraft-co/localseat	/srv/users/hyojin/localseat	hyojin-localseat	sqlite	-
  ```
- 공개 저장소·공개 이미지라 배포기에 추가 토큰이 필요 없습니다(tripwiki·mealwiki와 같음).
- 비상 수동 배포: `sudo systemctl stop home-deployer@hyojin.timer`로 자동 배포를 멈춘 뒤,
  머지된 커밋을 서버 폴더에 받아 `docker compose up -d --build`, 끝나면 타이머를 다시 켭니다.

### 공개 도메인

Cloudflare Tunnel(`home-server`) → Public Hostname `localseat.wingcraft.co` → Service `HTTP` → `127.0.0.1:9006`.
배경 지도는 Google Map Tiles API(2D roadmap)입니다. 서버가 `GOOGLE_MAP_TILES_KEY`로 세션을 만들어
`/api/map-tiles`로 내려 주고, 브라우저가 타일을 받습니다. 이 키는 브라우저에 보이므로 Places 키와 **따로** 만들고
API 제한을 Map Tiles API 하나로, Google Cloud 할당량 `2D tile requests per day`를 3,000으로 걸어 둡니다(월 무료 10만 장 이내).
한도를 넘거나 키가 없으면 배경만 비고 핀은 그대로 동작합니다.

### 사진

- **목록 카드**: 가게의 대표 요리 실사진(Wikimedia Commons, CC0·CC BY·CC BY-SA). `public/photos/dishes/*.webp`(800×600)에 직접 두고,
  작성자·라이선스·원본 링크는 `src/data/dish-photos.json`에 있습니다. 상세 화면과 페이지 하단 "요리 사진 출처"에 표시됩니다.
  가게별 사진 지정은 같은 파일의 `places`에서 바꿉니다. 여러 가게가 같은 요리 사진을 나눠 씁니다.
  새 가게를 추가할 때는 기존 사진을 먼저 쓰고, 꼭 필요할 때만 Commons 사진을 800×600 WebP로 추가합니다.
  `npm run validate`가 모든 가게의 사진 지정, 파일 존재, 라이선스, 쓰이지 않는 파일을 검사합니다.
- **상세 화면**: 열 때만 `/api/place-photo?id=`로 그 가게의 Google 사진 1장을 받습니다. 사진 목록은 Place Details(`photos` 필드만,
  과금 없음), 사진 주소는 Place Photos 1건(과금)이며 `PLACE_PHOTO_MONTHLY_CAP`(기본 900, 무료 1,000 이내)으로 막습니다.
  `src/data/google-places.chiangmai.json`에 있는 place ID만 받고, Google 정책대로 사진 이름은 저장하지 않으며
  작성자 표기를 함께 보여 줍니다. 한도·실패 시 요리 사진이 그대로 남습니다.
- **"구글맵 최신 리뷰 보기"**: `query_place_id`로 정확히 그 가게를 엽니다.
- **place ID**: 모든 가게에 하나씩 있어야 합니다(`npm run validate`가 `ChIJ` 형식, 누락, 중복을 검사).
  새 가게는 공식 Places API(Text Search)로 이름과 좌표가 맞는지 확인한 뒤 추가합니다. place ID는 Google 약관상 무기한 저장할 수 있습니다.

Cloudflare Web Analytics 비콘(`static.cloudflareinsights.com/beacon.min.js`)이 HTML에 자동 주입되므로
`src/lib/SeoHead.astro`의 CSP `script-src`에서 허용합니다(수집은 같은 도메인 `/cdn-cgi/rum`).
