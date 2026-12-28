from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sandbox import run_in_sandbox

TETRA_STL = """solid tetra
  facet normal 0 0 -1
    outer loop
      vertex 0 0 0
      vertex 0 10 0
      vertex 10 0 0
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex 0 0 0
      vertex 0 0 10
      vertex 0 10 0
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex 0 0 0
      vertex 10 0 0
      vertex 0 0 10
    endloop
  endfacet
  facet normal 1 1 1
    outer loop
      vertex 10 0 0
      vertex 0 10 0
      vertex 0 0 10
    endloop
  endfacet
endsolid tetra
"""


def run_case(label: str, *, image: str, cmd: list[str], files: dict[str, str], time_limit: int = 20, mem_mb: int = 512, exec_build: bool = False):
    with tempfile.TemporaryDirectory() as d:
        sub = Path(d) / "sub"
        out = Path(d) / "out"
        sub.mkdir()
        out.mkdir()
        for name, content in files.items():
            p = sub / name
            p.write_text(content, encoding="utf-8")
            p.chmod(0o644)

        res = run_in_sandbox(
            image=image,
            cmd=cmd,
            submission_dir=sub,
            out_dir=out,
            tests_dir=None,
            time_limit_sec=time_limit,
            memory_limit_mb=mem_mb,
            cpu_limit=1.0,
            exec_build_dir=exec_build,
        )
        artifacts = sorted(p.name for p in out.iterdir())
        summary = json.loads((out / "result.json").read_text(encoding="utf-8")) if (out / "result.json").is_file() else None
        trace_events = len(json.loads((out / "trace.json").read_text(encoding="utf-8")).get("events", [])) if (out / "trace.json").is_file() else None

        print(f"[{label}] status={res.status} exit={res.exit_code} artifacts={artifacts} summary={summary} trace_events={trace_events}")
        if res.status in ("error", "rle") and res.stdout:
            print("  stdout:", res.stdout.decode("utf-8", errors="replace")[-1200:])
        if res.status in ("error", "rle") and res.stderr:
            print("  stderr:", res.stderr.decode("utf-8", errors="replace")[-1200:])


def main() -> None:
    run_case("HARDEN-NET", image="b2b-runner-opencv:latest", cmd=["python3", "-c", "import socket; socket.create_connection(('1.1.1.1',80),1)"], files={}, time_limit=5, mem_mb=256)
    run_case("HARDEN-TLE", image="b2b-runner-opencv:latest", cmd=["python3", "-c", "while True: pass"], files={}, time_limit=2, mem_mb=256)
    run_case("HARDEN-RLE", image="b2b-runner-opencv:latest", cmd=["python3", "-c", "a=bytearray(512*1024*1024)"], files={}, time_limit=5, mem_mb=128)

    run_case(
        "OPENCV",
        image="b2b-runner-opencv:latest",
        cmd=["python3", "/runner/harness.py"],
        files={"solution.py": "def solve(img, meta):\n    return int(img.mean())\n"},
    )
    run_case(
        "MICROPYTHON",
        image="b2b-runner-micropython:latest",
        cmd=["python3", "/runner/harness.py"],
        files={"main.py": "from machine import Pin\nimport utime\np = Pin(2, Pin.OUT)\np.on()\nutime.sleep_ms(50)\np.off()\n"},
    )
    run_case(
        "EMBEDDED_C",
        image="b2b-runner-embedded-c:latest",
        cmd=["python3", "/runner/harness.py"],
        files={
            "blink.ino": (
                "void setup()\n{\n"
                "    pinMode(13, OUTPUT);\n"
                "}\n\n"
                "void loop()\n{\n"
                "    digitalWrite(13, HIGH);\n"
                "    delay(100);\n"
                "    digitalWrite(13, LOW);\n"
                "    delay(100);\n"
                "}\n"
            )
        },
        time_limit=45,
        mem_mb=1024,
        exec_build=True,
    )
    run_case(
        "SIMULATION",
        image="b2b-runner-simulation:latest",
        cmd=["python3", "/runner/harness.py"],
        files={"controller.py": "def control(obs, t):\n    return [1.0, 0.0, 0.0]\n"},
        time_limit=30,
        mem_mb=1024,
    )
    run_case(
        "CAD",
        image="b2b-runner-cad:latest",
        cmd=["python3", "/runner/validate_cad.py", "/submission/part.stl"],
        files={"part.stl": TETRA_STL},
    )


if __name__ == "__main__":
    main()
