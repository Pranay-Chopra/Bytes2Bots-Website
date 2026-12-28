FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir numpy opencv-python-headless

COPY harness.py /runner/harness.py
USER 65532:65532
ENV OPENCV_IO_ENABLE_OPENEXR=0
WORKDIR /tmp
