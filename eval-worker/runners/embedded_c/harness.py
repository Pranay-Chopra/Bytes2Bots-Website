from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


def main() -> None:
    sub_dir = Path("/submission")
    out_dir = Path("/out")
    build_dir = Path("/build/proj")
    pio_core = Path("/build/pio-core")
    tests_dir = Path("/tests")

    shutil.copytree("/opt/pio-core", pio_core, dirs_exist_ok=True)
    shutil.copytree("/opt/pio-proj", build_dir, dirs_exist_ok=True)
    src_dir = build_dir / "src"
    for f in src_dir.iterdir():
        f.unlink()

    entries = (
        sorted(sub_dir.rglob("*.ino"))
        + sorted(sub_dir.rglob("*.cpp"))
        + sorted(sub_dir.rglob("*.c"))
    )
    if not entries:
        raise FileNotFoundError("No .ino/.cpp/.c source file found in submission.")

    for hdr in sub_dir.rglob("*.h"):
        shutil.copy2(hdr, src_dir / hdr.name)

    for idx, src in enumerate(entries):
        text = src.read_text(encoding="utf-8", errors="replace")
        if src.suffix == ".ino":
            if "#include <Arduino.h>" not in text and "#include <ArduinoFake.h>" not in text:
                text = "#include <Arduino.h>\n" + text
            dest = src_dir / f"sub_{idx}.cpp"
            dest.write_text(text, encoding="utf-8")
        else:
            shutil.copy2(src, src_dir / src.name)

    custom_driver = tests_dir / "driver.cpp"
    driver_src = custom_driver if custom_driver.is_file() else Path("/runner/runner_driver.cpp")
    shutil.copy2(driver_src, src_dir / "driver_main.cpp")

    env = os.environ.copy()
    env["PLATFORMIO_CORE_DIR"] = str(pio_core)
    env["PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL"] = "99999"
    env["PLATFORMIO_SETTING_CHECK_LIBRARIES_INTERVAL"] = "99999"
    env["PLATFORMIO_SETTING_CHECK_PLATFORMS_INTERVAL"] = "99999"
    env["PLATFORMIO_SETTING_ENABLE_TELEMETRY"] = "0"

    build_res = subprocess.run(
        ["pio", "run", "-d", str(build_dir), "-j", "1"],
        env=env,
        capture_output=True,
        text=True,
    )
    if build_res.returncode != 0:
        print(build_res.stderr[-65536:], file=sys.stderr, end="")
        print(build_res.stdout[-65536:], end="")
        (out_dir / "result.json").write_text(
            json.dumps({"compiled": False, "score": 0, "error": "Compilation failed"}),
            encoding="utf-8",
        )
        raise SystemExit(build_res.returncode)

    exe = build_dir / ".pio" / "build" / "native" / "program"
    if not exe.is_file():
        raise FileNotFoundError(f"Expected compiled binary at {exe}")

    run_res = subprocess.run([str(exe)], capture_output=True, text=True)
    if run_res.stdout:
        print(run_res.stdout[:131072], end="")
    if run_res.stderr:
        print(run_res.stderr[:131072], file=sys.stderr, end="")

    trace_path = out_dir / "trace.json"
    trace = json.loads(trace_path.read_text(encoding="utf-8")) if trace_path.is_file() else {"events": []}
    result = {
        "compiled": True,
        "exitCode": run_res.returncode,
        "eventCount": len(trace.get("events", [])),
        "virtualTimeMs": trace.get("virtual_time_ms", 0),
        "score": None,
    }
    (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")

    if run_res.returncode != 0:
        raise SystemExit(run_res.returncode)


if __name__ == "__main__":
    main()
