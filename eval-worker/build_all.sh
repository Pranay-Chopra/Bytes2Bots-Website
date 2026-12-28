#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

docker build -t b2b-runner-opencv:latest "$ROOT/runners/opencv"
docker build -t b2b-runner-micropython:latest "$ROOT/runners/micropython"
docker build -t b2b-runner-embedded-c:latest "$ROOT/runners/embedded_c"
docker build -t b2b-runner-simulation:latest "$ROOT/runners/simulation"
docker build -t b2b-runner-cad:latest "$ROOT/runners/cad"

echo "All 5 runner images built."
