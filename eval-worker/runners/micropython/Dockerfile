FROM python:3.11-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential git ca-certificates libffi-dev pkg-config \
    && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 https://github.com/micropython/micropython.git /src/micropython && \
    make -C /src/micropython/ports/unix submodules && \
    make -C /src/micropython/mpy-cross CFLAGS_EXTRA=-Wno-error -j"$(nproc)" && \
    make -C /src/micropython/ports/unix VARIANT=standard CFLAGS_EXTRA=-Wno-error -j"$(nproc)" && \
    BIN="$(find /src/micropython/ports/unix -maxdepth 2 -type f -name micropython | head -n 1)" && \
    test -n "$BIN" && \
    cp "$BIN" /usr/local/bin/micropython && \
    chmod 755 /usr/local/bin/micropython

FROM python:3.11-slim

COPY --from=builder /usr/local/bin/micropython /usr/local/bin/micropython
RUN apt-get update && apt-get install -y --no-install-recommends \
    libffi8 \
    && rm -rf /var/lib/apt/lists/* \
    && micropython -c "import json, sys; print('micropython ok')"

COPY mock_machine.py /runner/mock_machine.py
COPY harness.py /runner/harness.py
USER 65532:65532
WORKDIR /tmp
