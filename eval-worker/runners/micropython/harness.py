from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path


def main() -> None:
    sub_dir = Path("/submission")
    out_dir = Path("/out")
    entries = sorted(sub_dir.rglob("main.py")) + sorted(sub_dir.rglob("*.py"))
    if not entries:
        raise FileNotFoundError("No .py file found in submission.")

    target = entries[0]
    trace_path = out_dir / "trace.json"
    wrapper = Path("/tmp/_mp_wrap.py")
    wrapper.write_text(
        f"""
import sys
sys.path.insert(0, "/runner")
sys.path.insert(0, {str(target.parent)!r})
import mock_machine
dump = mock_machine.install({str(trace_path)!r})
try:
    with open({str(target)!r}) as fh:
        exec(fh.read(), {{"__name__": "__main__"}})
finally:
    dump()
""",
        encoding="utf-8",
    )

    proc = subprocess.run(["micropython", str(wrapper)], capture_output=True, text=True)
    if proc.stdout:
        print(proc.stdout[:131072], end="")
    if proc.stderr:
        print(proc.stderr[:131072], file=sys.stderr, end="")

    trace = json.loads(trace_path.read_text(encoding="utf-8")) if trace_path.is_file() else {"events": []}
    result = {
        "eventCount": len(trace.get("events", [])),
        "virtualTimeUs": trace.get("virtual_time_us", 0),
        "exitCode": proc.returncode,
        "score": None,
    }
    (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")

    if proc.returncode != 0:
        raise SystemExit(proc.returncode)


if __name__ == "__main__":
    main()
