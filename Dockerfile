# localseat — 임시(placeholder) 이미지
# 동업자가 실제 스택(Node, Python, Rust 등)에 맞게 이 파일을 통째로 바꿔도 됩니다.
# 바꿀 때도 README "배포 계약"은 유지해 주세요:
#   - 컨테이너 안 8000번 포트에서 HTTP 응답
#   - GET /api/health → 200
#   - 아래 HEALTHCHECK 유지 (home-deployer가 healthy를 기다렸다가 배포 성공으로 판단)
#   - UID 1000으로 실행, 쓰기는 /app/data 와 /tmp 에만
FROM python:3.12-slim AS runtime

# CI가 넣어 주는 빌드 커밋 (헬스체크 응답의 version에 표시)
ARG GIT_SHA=""

ENV LOCALSEAT_GIT_SHA=${GIT_SHA} \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Seoul \
    APP_PORT=8000

RUN apt-get update && apt-get install -y --no-install-recommends tzdata ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 appgroup \
    && useradd -u 1000 -g 1000 -m -s /usr/sbin/nologin appuser

WORKDIR /app
COPY app ./app
RUN mkdir -p /app/data && chown -R 1000:1000 /app

USER 1000:1000
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["python", "app/main.py"]
