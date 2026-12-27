FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py content_catalog.py ./
COPY static ./static

ENV CACHE_DIR=/tmp/english-radio-cache
RUN mkdir -p /tmp/english-radio-cache && chmod -R 777 /tmp/english-radio-cache

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860}"]
