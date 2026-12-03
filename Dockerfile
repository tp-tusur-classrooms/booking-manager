FROM ghcr.io/astral-sh/uv:0.13.9 AS uv

FROM python:3.13-slim-bookworm

ENV PATH="/app/.venv/bin:${PATH}" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_PYTHON_DOWNLOADS=never

RUN apt-get update \
    && apt-get install -y --no-install-recommends libmagic1 tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
    uv sync --locked --no-dev --no-install-project --no-cache

COPY main.py alembic.ini ./
COPY src/ src/
COPY alembic/ alembic/
COPY config/example/config.json config/example/
COPY scripts/create_admin.py scripts/

RUN groupadd --gid 10001 booking \
    && useradd --uid 10001 --gid booking --no-create-home booking \
    && install -d -o booking -g booking /app/public /app/log

USER booking
EXPOSE 4001
CMD ["uvicorn", "main:create_app", "--factory", "--host", "0.0.0.0", "--port", "4001"]
