from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


def _run_once(target: Path, trace_path: Path, timeout_sec: float, scenario: dict[str, Any] | None = None) -> tuple[int, dict[str, Any], str, str]:
    if trace_path.exists():
        trace_path.unlink()

    scen_file = Path("/tmp/_mp_scenario.json")
    if scenario is not None:
        scen_file.write_text(json.dumps(scenario), encoding="utf-8")
        load_line = f'import json\nwith open({str(scen_file)!r}) as sf:\n    _scen = json.load(sf)'
    else:
        if scen_file.exists():
            scen_file.unlink()
        load_line = "_scen = None"

    wrapper = Path("/tmp/_mp_wrap.py")
    wrapper.write_text(
        f"""
import sys
sys.path.insert(0, "/runner")
sys.path.insert(0, {str(target.parent)!r})
import mock_machine
{load_line}
dump = mock_machine.install({str(trace_path)!r}, _scen)
try:
    with open({str(target)!r}) as fh:
        exec(fh.read(), {{"__name__": "__main__"}})
finally:
    dump()
""",
        encoding="utf-8",
    )

    try:
        proc = subprocess.run(
            ["micropython", str(wrapper)],
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
        rc, out, err = proc.returncode, proc.stdout, proc.stderr
    except subprocess.TimeoutExpired:
        rc, out, err = 124, "", "Execution timed out."
    finally:
        if scen_file.exists():
            scen_file.unlink()

    trace = json.loads(trace_path.read_text(encoding="utf-8")) if trace_path.is_file() else {"events": [], "virtual_time_us": 0}
    return rc, trace, out, err


def _pin_writes(events: list[dict[str, Any]], pin: int) -> list[dict[str, Any]]:
    return [e for e in events if e.get("kind") == "pin_write" and int(e.get("pin", -1)) == pin]


def _extract_pulses(edges: list[dict[str, Any]], level: int) -> list[int]:
    pulses: list[int] = []
    start: int | None = None
    for e in edges:
        val = int(e.get("value", 0))
        t = int(e.get("t_us", 0))
        if val == level and start is None:
            start = t
        elif val != level and start is not None:
            pulses.append(t - start)
            start = None
    return pulses


def _eval_checks(rc: int, trace: dict[str, Any], checks: list[dict[str, Any]]) -> tuple[float, float, list[dict[str, Any]]]:
    events = trace.get("events", [])
    vt_us = int(trace.get("virtual_time_us", 0))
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
        elif kind == "virtual_time_range":
            ok = int(c["minUs"]) <= vt_us <= int(c["maxUs"])
            msg = f"virtualTimeUs={vt_us}"
        elif kind == "max_events":
            ok = len(events) <= int(c["limit"])
            msg = f"eventCount={len(events)}"
        elif kind == "pin_sequence":
            pin = int(c["pin"])
            want = [int(v) for v in c["values"]]
            seq = [int(e["value"]) for e in _pin_writes(events, pin)]
            if c.get("exact", True):
                ok = seq == want
            else:
                it = iter(seq)
                ok = all(v in it for v in want)
            msg = f"pin {pin} seq={seq}"
        elif kind == "pulse_width_range":
            pin = int(c["pin"])
            level = int(c.get("level", 1))
            lo, hi = int(c["minUs"]), int(c["maxUs"])
            min_n = int(c.get("minCount", 1))
            pulses = _extract_pulses(_pin_writes(events, pin), level)
            ok = len(pulses) >= min_n and all(lo <= p <= hi for p in pulses)
            msg = f"pin {pin} pulses={pulses}"
        elif kind == "duty_cycle_range":
            pin = int(c["pin"])
            lo, hi = float(c["minDuty"]), float(c["maxDuty"])
            denom = max(1, vt_us)
            high_us = 0
            last_t = 0
            last_v = 0
            for e in _pin_writes(events, pin):
                t = int(e.get("t_us", 0))
                if last_v == 1:
                    high_us += max(0, t - last_t)
                last_t = t
                last_v = int(e.get("value", 0))
            if last_v == 1:
                high_us += max(0, denom - last_t)
            duty = high_us / denom
            ok = lo <= duty <= hi
            msg = f"pin {pin} duty={duty:.3f}"
        elif kind == "pwm_freq_range":
            pin = int(c["pin"])
            vals = [int(e["freq"]) for e in events if e.get("kind") in ("pwm_init", "pwm_freq") and int(e.get("pin", -1)) == pin]
            ok = bool(vals) and int(c["minHz"]) <= vals[-1] <= int(c["maxHz"])
            msg = f"pin {pin} freq={vals[-1] if vals else None}"
        elif kind == "pwm_duty_range":
            pin = int(c["pin"])
            vals = [int(e["duty"]) for e in events if e.get("kind") in ("pwm_init", "pwm_duty") and int(e.get("pin", -1)) == pin]
            ok = bool(vals) and int(c["minDuty"]) <= vals[-1] <= int(c["maxDuty"])
            msg = f"pin {pin} duty={vals[-1] if vals else None}"
        elif kind == "uart_contains":
            hay = "".join(str(e.get("data", "")) for e in events if e.get("kind") == "uart_write")
            ok = str(c["text"]) in hay
            msg = f"found={ok}"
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
    tests_dir = Path("/tests")
    out_dir = Path("/out")
    entries = sorted(sub_dir.rglob("main.py")) + sorted(sub_dir.rglob("*.py"))
    if not entries:
        raise FileNotFoundError("No .py file found in submission.")

    target = entries[0]
    trace_path = out_dir / "trace.json"
    manifest_path = tests_dir / "manifest.json"

    if not manifest_path.is_file():
        rc, trace, out, err = _run_once(target, trace_path, timeout_sec=10.0)
        if out:
            print(out[:131072], end="")
        if err:
            print(err[:131072], file=sys.stderr, end="")
        result = {
            "mode": "smoke",
            "eventCount": len(trace.get("events", [])),
            "virtualTimeUs": trace.get("virtual_time_us", 0),
            "exitCode": rc,
            "score": None,
        }
        (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        if rc != 0:
            raise SystemExit(rc)
        return

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    timeout_sec = float(manifest.get("caseTimeoutSec", 10.0))
    scenarios = manifest.get("scenarios")
    earned_sum = 0.0
    total_sum = 0.0
    all_cases: list[dict[str, Any]] = []
    public_trace: dict[str, Any] | None = None
    last_rc = 0
    last_trace: dict[str, Any] = {"events": [], "virtual_time_us": 0}

    if scenarios:
        for sc in scenarios:
            rc, trace, out, err = _run_once(target, trace_path, timeout_sec=timeout_sec, scenario=sc.get("input"))
            last_rc, last_trace = rc, trace
            if not sc.get("hidden", False):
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
                ch["id"] = f"{sc['id']}:{ch['id']}"
                all_cases.append(ch)
    else:
        rc, trace, out, err = _run_once(target, trace_path, timeout_sec=timeout_sec)
        last_rc, last_trace = rc, trace
        public_trace = trace
        if out:
            print(out[:131072], end="")
        if err:
            print(err[:131072], file=sys.stderr, end="")
        earned_sum, total_sum, all_cases = _eval_checks(rc, trace, manifest.get("checks", []))

    if public_trace is not None:
        trace_path.write_text(json.dumps(public_trace), encoding="utf-8")
    elif trace_path.exists():
        trace_path.unlink()

    score = round(100.0 * earned_sum / total_sum, 2) if total_sum > 0 else 0.0
    passed_cnt = sum(1 for c in all_cases if c["passed"])
    (out_dir / "result.json").write_text(
        json.dumps({
            "mode": "graded",
            "score": score,
            "passed": passed_cnt,
            "total": len(all_cases),
            "casesPassed": passed_cnt,
            "casesTotal": len(all_cases),
            "eventCount": len((public_trace or last_trace).get("events", [])),
            "virtualTimeUs": (public_trace or last_trace).get("virtual_time_us", 0),
            "exitCode": last_rc,
            "cases": all_cases,
        }, indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
