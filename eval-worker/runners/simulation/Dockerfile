FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir numpy pybullet

COPY harness.py /runner/harness.py
USER 65532:65532
WORKDIR /tmp
