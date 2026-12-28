FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ make git \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir platformio

ENV PLATFORMIO_CORE_DIR=/opt/pio-core
ENV PLATFORMIO_SETTING_ENABLE_TELEMETRY=0
RUN mkdir -p /opt/pio-proj/src /opt/pio-core && \
    printf '[env:native]\nplatform = native\nlib_deps = fabiobatsilva/ArduinoFake\nbuild_flags = -std=c++17\n' \
    > /opt/pio-proj/platformio.ini && \
    printf '#include <ArduinoFake.h>\nint main(){return 0;}\n' > /opt/pio-proj/src/main.cpp && \
    pio run -d /opt/pio-proj && \
    rm -rf /opt/pio-proj/.pio/build && \
    chmod -R a+rX /opt/pio-core /opt/pio-proj

COPY runner_driver.cpp /runner/runner_driver.cpp
COPY harness.py /runner/harness.py
USER 65532:65532
WORKDIR /build
