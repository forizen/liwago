# LiwaGo backend (FastAPI) for docker-compose.yml in the repository root. See docs/docker.md.
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim

ENV TZ=Asia/Dubai \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PATH=/app/.venv/bin:$PATH

WORKDIR /app

# Dependencies first: this layer is rebuilt only when the lock file changes.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .
# Place photos that ship with the code; the entrypoint copies them into the media volume.
RUN mv media /app/media-shipped 2>/dev/null || mkdir -p /app/media-shipped \
    && useradd --system --uid 10001 --home /app app \
    && chmod 755 /app/docker-entrypoint.sh

# Photos and logs live outside the container (volumes), so a new image keeps them.
ENV MEDIA_DIR=/data/media \
    LOG_DIR=/data/logs

EXPOSE 8100
ENTRYPOINT ["/app/docker-entrypoint.sh"]
