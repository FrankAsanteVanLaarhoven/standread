# Multi-stage build. The runtime image carries no build toolchain and no tests.
FROM python:3.12-slim AS builder

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /build

COPY pyproject.toml README.md ./
COPY src ./src

RUN python -m pip install --upgrade pip build \
 && python -m build --wheel --outdir /dist


FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

# Unprivileged runtime user. The service never needs to write to its own image.
RUN groupadd --system nqfin && useradd --system --gid nqfin --home /app nqfin

WORKDIR /app

COPY --from=builder /dist/*.whl /tmp/
RUN python -m pip install /tmp/*.whl && rm -rf /tmp/*.whl

COPY migrations ./migrations
COPY alembic.ini ./

USER nqfin

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).status == 200 else 1)"

CMD ["uvicorn", "nqfin.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
