from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any


def _run_bin(exe: Path, trace_path: Path, stdin_text: str, timeout_sec: float) -> tuple[int, dict[str, Any], str, str]:
    if trace_path.exists():
        trace_path.unlink()
    try:
        proc = subprocess.run(
            [str(exe)],
            input=stdin_text,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
        rc, out, err = proc.returncode, proc.stdout, proc.stderr
    except subprocess.TimeoutExpired:
        rc, out, err = 124, "", "Execution timed out."
    trace = json.loads(trace_path.read_text(encoding="utf-8")) if trace_path.is_file() else {"events": [], "virtual_time_ms": 0}
    return rc, trace, out, err


def _eval_checks(rc: int, trace: dict[str, Any], checks: list[dict[str, Any]]) -> tuple[float, float, list[dict[str, Any]]]:
    events = trace.get("events", [])
    earned = 0.0
    total = 0.0
    results: list[dict[str, Any]] = []

    for c in checks:
        w = float(c.get("weight", 1.0))
        hidden = bool(c.get("hidden", False))
        kind = str(c["type"])
        total += w
        ok = False
        msg = ""

        if kind == "exit_code":
            ok = rc == int(c.get("expected", 0))
            msg = f"exit={rc}"
        elif kind == "pin_final":
            pin = int(c["pin"])
            ev_kind = str(c.get("kind", "digital_write"))
            lo = int(c.get("min", c.get("expected", 0)))
            hi = int(c.get("max", c.get("expected", 0)))
            vals = [int(e["value"]) for e in events if e.get("kind") == ev_kind and int(e.get("pin", -1)) == pin]
            ok = bool(vals) and lo <= vals[-1] <= hi
            msg = f"pin {pin} final={vals[-1] if vals else None}"
        elif kind == "window_range":
            pin = int(c["pin"])
            ev_kind = str(c.get("kind", "analog_write"))
            t_lo = int(c["tMinMs"])
            t_hi = int(c["tMaxMs"])
            lo, hi = int(c["min"]), int(c["max"])
            vals = [
                int(e["value"]) for e in events
                if e.get("kind") == ev_kind
                and int(e.get("pin", -1)) == pin
                and t_lo <= int(e.get("t_ms", 0)) <= t_hi
            ]
            ok = bool(vals) and any(lo <= v <= hi for v in vals)
            msg = f"pin {pin} window={vals[:8]}"
        elif kind == "never_below":
            pin = int(c["pin"])
            ev_kind = str(c.get("kind", "analog_write"))
            floor_v = int(c["min"])
            t_lo = int(c.get("tMinMs", 0))
            vals = [
                int(e["value"]) for e in events
                if e.get("kind") == ev_kind
                and int(e.get("pin", -1)) == pin
                and int(e.get("t_ms", 0)) >= t_lo
            ]
            ok = bool(vals) and all(v >= floor_v for v in vals)
            msg = f"pin {pin} min={min(vals) if vals else None}"
        elif kind == "transition_count":
            pin = int(c["pin"])
            ev_kind = str(c.get("kind", "digital_write"))
            vals = [int(e["value"]) for e in events if e.get("kind") == ev_kind and int(e.get("pin", -1)) == pin]
            ok = int(c.get("min", 0)) <= len(vals) <= int(c.get("max", 100000))
            msg = f"pin {pin} count={len(vals)}"
        else:
            msg = f"unknown check: {kind}"

        if ok:
            earned += w
        results.append({
            "id": str(c.get("id", kind)),
            "hidden": hidden,
            "weight": w,
            "passed": ok,
            "message": ("passed" if ok else "failed") if hidden else msg,
        })

    return earned, total, results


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
            json.dumps({"compiled": False, "score": 0.0, "error": "Compilation failed"}),
            encoding="utf-8",
        )
        raise SystemExit(build_res.returncode)

    exe = build_dir / ".pio" / "build" / "native" / "program"
    if not exe.is_file():
        raise FileNotFoundError(f"Expected compiled binary at {exe}")

    trace_path = out_dir / "trace.json"
    manifest_path = tests_dir / "manifest.json"
    if not manifest_path.is_file():
        rc, trace, out, err = _run_bin(exe, trace_path, "", timeout_sec=10.0)
        if out:
            print(out[:131072], end="")
        if err:
            print(err[:131072], file=sys.stderr, end="")
        result = {
            "mode": "smoke",
            "compiled": True,
            "exitCode": rc,
            "eventCount": len(trace.get("events", [])),
            "virtualTimeMs": trace.get("virtual_time_ms", 0),
            "score": None,
        }
        (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        if rc != 0:
            raise SystemExit(rc)
        return

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    timeout_sec = float(manifest.get("caseTimeoutSec", 5.0))
    earned_sum = 0.0
    total_sum = 0.0
    all_cases: list[dict[str, Any]] = []
    public_trace: dict[str, Any] | None = None

    for sc in manifest.get("scenarios", []):
        sid = str(sc["id"])
        hidden = bool(sc.get("hidden", False))
        scen_text = (tests_dir / sc["inputFile"]).read_text(encoding="utf-8")
        rc, trace, out, err = _run_bin(exe, trace_path, scen_text, timeout_sec=timeout_sec)
        if not hidden:
            if public_trace is None:
                public_trace = trace
            if out:
                print(out[:32768], end="")
            if err:
                print(err[:32768], file=sys.stderr, end="")
        e, t, checks = _eval_checks(rc, trace, sc.get("checks", []))
        earned_sum += e
        total_sum += t
        for ch in checks:
            ch["id"] = f"{sid}:{ch['id']}"
            if hidden:
                ch["hidden"] = True
                ch["message"] = "passed" if ch["passed"] else "failed"
            all_cases.append(ch)

    if public_trace is not None:
        trace_path.write_text(json.dumps(public_trace), encoding="utf-8")
    elif trace_path.exists():
        trace_path.unlink()

    score = round(100.0 * earned_sum / total_sum, 2) if total_sum > 0 else 0.0
    passed_cnt = sum(1 for c in all_cases if c["passed"])
    (out_dir / "result.json").write_text(
        json.dumps({
            "mode": "graded",
            "compiled": True,
            "score": score,
            "passed": passed_cnt,
            "total": len(all_cases),
            "casesPassed": passed_cnt,
            "casesTotal": len(all_cases),
            "eventCount": len((public_trace or {}).get("events", [])),
            "virtualTimeMs": (public_trace or {}).get("virtual_time_ms", 0),
            "cases": all_cases,
        }, indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
