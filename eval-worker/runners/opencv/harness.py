from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path
from typing import Any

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
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load submission module.")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, "solve") or not callable(mod.solve):
        raise AttributeError("Submission must define callable solve(image, meta).")
    return mod.solve


def _is_finite_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _score_dict_tol(pred: Any, expected: dict[str, Any], tol: dict[str, float]) -> tuple[float, str]:
    if not isinstance(pred, dict):
        return 0.0, f"expected dict, got {type(pred).__name__}"
    keys = list(expected.keys())
    if not keys:
        return 1.0, "ok"
    hits = 0.0
    errs: list[str] = []
    for k in keys:
        ev = expected[k]
        if k not in pred:
            errs.append(f"missing {k}")
            continue
        pv = pred[k]
        if ev is None:
            if pv is None:
                hits += 1.0
            else:
                errs.append(f"{k} expected null")
        elif isinstance(ev, bool):
            if isinstance(pv, bool) and pv is ev:
                hits += 1.0
            else:
                errs.append(f"{k} mismatch")
        elif _is_finite_num(ev):
            if _is_finite_num(pv):
                diff = abs(float(pv) - float(ev))
                lim = float(tol.get(k, 0.0))
                if diff <= lim:
                    hits += 1.0
                else:
                    errs.append(f"{k} err={diff:.2f}>{lim}")
            else:
                errs.append(f"{k} non-numeric")
        else:
            if pv == ev:
                hits += 1.0
            else:
                errs.append(f"{k} mismatch")
    return hits / len(keys), "ok" if not errs else "; ".join(errs)


def _score_scalar_tol(pred: Any, expected: float, tol: float) -> tuple[float, str]:
    if not _is_finite_num(pred):
        return 0.0, "expected finite number"
    diff = abs(float(pred) - float(expected))
    if diff <= tol:
        return 1.0, f"err={diff:.3f}"
    return 0.0, f"err={diff:.3f}>{tol}"


def _score_mask_iou(pred: Any, mask_path: Path, threshold: float) -> tuple[float, str]:
    gt = cv2.imread(str(mask_path), cv2.IMREAD_GRAYSCALE)
    if gt is None:
        raise RuntimeError(f"Missing ground-truth mask: {mask_path.name}")
    arr = np.asarray(pred)
    if arr.shape != gt.shape:
        return 0.0, f"shape {arr.shape} != {gt.shape}"
    p_bin = arr > 0
    g_bin = gt > 127
    union = int(np.logical_or(p_bin, g_bin).sum())
    if union == 0:
        return 1.0, "iou=1.000"
    iou = float(np.logical_and(p_bin, g_bin).sum()) / float(union)
    if iou >= threshold:
        return 1.0, f"iou={iou:.3f}"
    return max(0.0, iou / max(threshold, 1e-6)), f"iou={iou:.3f}<{threshold}"


def _score_points_match(pred: Any, expected_pts: list[list[float]], tol_px: float) -> tuple[float, str]:
    if not isinstance(pred, (list, tuple)):
        return 0.0, "expected list of [x, y] points"
    parsed: list[tuple[float, float]] = []
    for item in pred:
        if not isinstance(item, (list, tuple)) or len(item) != 2:
            return 0.0, "invalid point entry"
        if not (_is_finite_num(item[0]) and _is_finite_num(item[1])):
            return 0.0, "non-finite point coordinate"
        parsed.append((float(item[0]), float(item[1])))
    gt = [(float(p[0]), float(p[1])) for p in expected_pts]
    if not gt and not parsed:
        return 1.0, "f1=1.000"
    if not gt or not parsed:
        return 0.0, "point count mismatch"

    used = [False] * len(gt)
    tp = 0
    for px, py in parsed:
        best_i = -1
        best_d = tol_px + 1e-9
        for i, (gx, gy) in enumerate(gt):
            if used[i]:
                continue
            d = math.hypot(px - gx, py - gy)
            if d < best_d:
                best_d = d
                best_i = i
        if best_i >= 0:
            used[best_i] = True
            tp += 1
    f1 = (2.0 * tp) / (len(parsed) + len(gt))
    return f1, f"f1={f1:.3f} tp={tp}/{len(gt)}"


def main() -> None:
    sub_dir = Path("/submission")
    tests_dir = Path("/tests")
    out_dir = Path("/out")

    solve = load_entrypoint(sub_dir)
    manifest_path = tests_dir / "manifest.json"

    if not manifest_path.is_file():
        dummy = np.zeros((32, 32, 3), dtype=np.uint8)
        sample_out = solve(dummy, {"smoke": True})
        (out_dir / "result.json").write_text(
            json.dumps({
                "mode": "smoke",
                "sampleOutput": str(sample_out)[:200],
                "score": None,
            }),
            encoding="utf-8",
        )
        return

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    cases = manifest.get("cases", [])
    results: list[dict[str, Any]] = []
    passed = 0
    earned_w = 0.0
    total_w = 0.0

    for case in cases:
        cid = str(case["id"])
        weight = float(case.get("weight", 1.0))
        hidden = bool(case.get("hidden", False))
        mode = str(case.get("mode", "legacy"))
        total_w += weight

        img = cv2.imread(str(tests_dir / case["image"]), cv2.IMREAD_COLOR)
        if img is None:
            results.append({"case": cid, "hidden": hidden, "passed": False, "error": "Fixture failed to load"})
            continue

        try:
            actual = solve(img.copy(), dict(case.get("meta", {})))
            if mode == "dict_tol":
                frac, detail = _score_dict_tol(actual, case["expected"], case.get("tol", {}))
            elif mode == "scalar_tol":
                frac, detail = _score_scalar_tol(actual, float(case["expected"]), float(case.get("tol", 0.0)))
            elif mode == "mask_iou":
                frac, detail = _score_mask_iou(actual, tests_dir / case["expectedMask"], float(case.get("threshold", 0.75)))
            elif mode == "points_match":
                frac, detail = _score_points_match(actual, case["expected"], float(case.get("tolPx", 8.0)))
            else:
                expected = case.get("expected")
                if isinstance(actual, (list, tuple, np.ndarray)) and isinstance(expected, (list, tuple)):
                    ok_l = bool(np.allclose(np.asarray(actual, dtype=float), np.asarray(expected, dtype=float), atol=float(case.get("atol", 1.0))))
                else:
                    ok_l = actual == expected
                frac, detail = (1.0, "ok") if ok_l else (0.0, "mismatch")
        except Exception as exc:
            actual = None
            frac = 0.0
            detail = f"runtime error: {type(exc).__name__}" if hidden else f"{type(exc).__name__}: {exc}"

        ok = frac >= 0.999
        if ok:
            passed += 1
        earned_w += weight * frac

        entry: dict[str, Any] = {
            "case": cid,
            "hidden": hidden,
            "weight": weight,
            "passed": ok,
            "fraction": round(frac, 4),
            "message": ("passed" if ok else "mismatch") if hidden else detail,
        }
        if not hidden:
            entry["actual"] = actual if isinstance(actual, (int, float, str, list, dict, bool, type(None))) else str(actual)
        results.append(entry)

    score = round(100.0 * earned_w / total_w, 2) if total_w > 0 else 0.0
    (out_dir / "result.json").write_text(
        json.dumps({
            "mode": "graded",
            "passed": passed,
            "total": len(cases),
            "casesPassed": passed,
            "casesTotal": len(cases),
            "score": score,
            "cases": results,
        }, indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
