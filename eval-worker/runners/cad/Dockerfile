FROM python:3.11-slim

RUN pip install --no-cache-dir numpy trimesh networkx lxml

COPY validate_cad.py /runner/validate_cad.py
USER 65532:65532
WORKDIR /tmp
