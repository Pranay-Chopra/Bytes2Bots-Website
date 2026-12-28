from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import cv2
import numpy as np


def _blocked_gui(*_args, **_kwargs):
    raise RuntimeError("GUI functions (imshow/waitKey/namedWindow) are disabled in headless eval.")


cv2.imshow = _blocked_gui
cv2.waitKey = lambda *_a, **_k: -1
cv2.namedWindow = _blocked_gui
cv2.destroyAllWindows = lambda *_a, **_k: None


def load_entrypoint(sub_dir: Path):
    candidates = sorted(sub_dir.rglob("solution.py")) + sorted(sub_dir.rglob("main.py"))
    if not candidates:
        raise FileNotFoundError("Expected solution.py or main.py in submission.")
    entry = candidates[0]
    sys.path.insert(0, str(entry.parent))
    spec = importlib.util.spec_from_file_location("submission_mod", entry)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, "solve"):
        raise AttributeError("Submission must define solve(image, meta).")
    return mod.solve


def main() -> None:
    sub_dir = Path("/submission")
    tests_dir = Path("/tests")
    out_dir = Path("/out")

    solve = load_entrypoint(sub_dir)
    manifest_path = tests_dir / "manifest.json"

    if not manifest_path.is_file():
        dummy = np.zeros((32, 32, 3), dtype=np.uint8)
        sample_out = solve(dummy, {"smoke": True})
        (out_dir / "result.json").write_text(json.dumps({
            "mode": "smoke",
            "sampleOutput": str(sample_out)[:200],
            "score": None,
        }), encoding="utf-8")
        return

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    cases = manifest.get("cases", [])
    results = []
    passed = 0

    for case in cases:
        img = cv2.imread(str(tests_dir / case["image"]))
        if img is None:
            results.append({"case": case["id"], "passed": False, "error": "Fixture failed to load"})
            continue
        actual = solve(img.copy(), case.get("meta", {}))
        expected = case.get("expected")
        ok = actual == expected
        if isinstance(actual, (list, tuple, np.ndarray)) and isinstance(expected, (list, tuple)):
            ok = np.allclose(np.asarray(actual, dtype=float), np.asarray(expected, dtype=float), atol=case.get("atol", 1.0))
        if ok:
            passed += 1
        results.append({
            "case": case["id"],
            "passed": bool(ok),
            "actual": actual if isinstance(actual, (int, float, str, list, dict, bool, type(None))) else str(actual),
        })

    score = round(100.0 * passed / len(cases), 2) if cases else 0.0
    (out_dir / "result.json").write_text(json.dumps({
        "passed": passed,
        "total": len(cases),
        "score": score,
        "cases": results,
    }, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
