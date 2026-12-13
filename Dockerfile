# Production Multi-User Dockerfile (Ready for Hugging Face Spaces, Railway, Render, Fly.io, VPS)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    MAX_CONCURRENT_JOBS=2 \
    MAX_QUESTIONS=150 \
    JOB_TTL_MINUTES=30 \
    STUDIO_DATA_DIR=/tmp/quiz_studio_data \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-noto-core \
    fonts-noto-color-emoji \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY server/requirements.txt /app/server/requirements.txt
RUN pip install --no-cache-dir -r /app/server/requirements.txt \
    && mkdir -p /ms-playwright \
    && playwright install chromium \
    && playwright install-deps chromium \
    && chmod -R a+rX /ms-playwright

COPY docs /app/docs
COPY server /app/server

# Non-root user (compatible with Hugging Face Spaces UID 1000)
RUN useradd -m -u 1000 user \
    && mkdir -p /tmp/quiz_studio_data \
    && chown -R user:user /app /tmp/quiz_studio_data

USER user

EXPOSE 7860

CMD ["sh", "-c", "uvicorn server:app --app-dir /app/server --host 0.0.0.0 --port ${PORT:-7860}"]
