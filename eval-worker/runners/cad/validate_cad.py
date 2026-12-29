from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
import trimesh

MESH_EXTS = {".stl", ".obj", ".ply", ".3mf", ".glb", ".gltf"}
BREP_EXTS = {".sldprt", ".sldasm", ".f3d", ".f3z"}


def _overhang_fraction(geom: trimesh.Trimesh, overhang_deg: float) -> float:
    area = float(geom.area)
    if area <= 0.0:
        return 0.0
    cos_lim = -math.cos(math.radians(overhang_deg))
    min_z = float(geom.bounds[0][2])
    normals_z = np.asarray(geom.face_normals[:, 2], dtype=float)
    max_z = np.asarray(geom.triangles[:, :, 2].max(axis=1), dtype=float)
    areas = np.asarray(geom.area_faces, dtype=float)
    mask = (normals_z < cos_lim) & (max_z > (min_z + 0.05))
    return round(float(areas[mask].sum()) / area, 4)


def _eval_rubric(report: dict[str, Any], checks_spec: list[dict[str, Any]]) -> tuple[float, int, list[dict[str, Any]]]:
    earned = 0.0
    total = 0.0
    passed_cnt = 0
    details: list[dict[str, Any]] = []

    for c in checks_spec:
        w = float(c.get("weight", 1.0))
        kind = str(c["type"])
        total += w
        ok = False
        msg = ""

        if kind == "watertight":
            ok = bool(report["watertight"])
            msg = f"watertight={ok}"
        elif kind == "positive_volume":
            sv = report.get("signedVolumeMm3")
            ok = sv is not None and float(sv) > float(c.get("minMm3", 0.0))
            msg = f"signedVolumeMm3={sv}"
        elif kind == "volume_range":
            v = report.get("volumeMm3")
            lo, hi = float(c["minMm3"]), float(c["maxMm3"])
            ok = v is not None and lo <= float(v) <= hi
            msg = f"volumeMm3={v} expected=[{lo},{hi}]"
        elif kind == "bbox_mm":
            want = [float(x) for x in c["expectedMm"]]
            got = [float(x) for x in report["extentsMm"]]
            tol = float(c.get("tolMm", 1.0))
            if not c.get("strictAxis", False):
                want = sorted(want)
                got = sorted(got)
            ok = all(abs(g - t) <= tol for g, t in zip(got, want))
            msg = f"extentsMm={report['extentsMm']} target={c['expectedMm']} tol={tol}"
        elif kind == "max_overhang":
            lim = float(c["maxFraction"])
            frac = float(report.get("overhangFraction", 0.0))
            ok = frac <= lim
            msg = f"overhang={frac:.4f} limit={lim}"
        elif kind == "triangle_range":
            n = int(report["faces"])
            ok = int(c.get("min", 1)) <= n <= int(c.get("max", 500000))
            msg = f"faces={n}"
        else:
            msg = f"unknown check: {kind}"

        if ok:
            earned += w
            passed_cnt += 1
        details.append({"id": str(c.get("id", kind)), "weight": w, "passed": ok, "message": msg})

    score = round(100.0 * earned / total, 2) if total > 0 else 0.0
    return score, passed_cnt, details


def check_mesh(path: Path, spec: dict[str, Any]) -> dict[str, Any]:
    geom = trimesh.load(str(path), force="mesh")
    if isinstance(geom, trimesh.Scene):
        meshes = [g for g in geom.geometry.values() if isinstance(g, trimesh.Trimesh)]
        if not meshes:
            return {"valid": False, "score": 0.0 if spec.get("checks") else None, "error": "Scene contains no mesh geometry."}
        geom = trimesh.util.concatenate(meshes)

    if geom.is_empty or len(geom.faces) == 0:
        return {"valid": False, "score": 0.0 if spec.get("checks") else None, "error": "Mesh is empty."}

    extents = [round(float(x), 3) for x in geom.extents]
    watertight = bool(geom.is_watertight)
    signed_vol = round(float(geom.volume), 3) if watertight else None
    vol = round(abs(signed_vol), 3) if signed_vol is not None else None
    overhang_deg = float(spec.get("overhangDeg", 45.0))
    overhang_frac = _overhang_fraction(geom, overhang_deg)

    report: dict[str, Any] = {
        "valid": True,
        "needsManualReview": True,
        "format": path.suffix.lower().lstrip("."),
        "bytes": path.stat().st_size,
        "vertices": int(len(geom.vertices)),
        "faces": int(len(geom.faces)),
        "extentsMm": extents,
        "watertight": watertight,
        "signedVolumeMm3": signed_vol,
        "volumeMm3": vol,
        "surfaceAreaMm2": round(float(geom.area), 3),
        "overhangFraction": overhang_frac,
        "score": None,
        "checks": {},
    }

    max_ext = spec.get("maxExtentsMm")
    if max_ext and len(max_ext) == 3:
        fits = all(a <= b for a, b in zip(sorted(extents), sorted(max_ext)))
        report["checks"]["fitsBoundingBox"] = fits
    if spec.get("requireWatertight"):
        report["checks"]["watertight"] = watertight

    rubric = spec.get("checks")
    if isinstance(rubric, list) and rubric:
        score, passed_cnt, details = _eval_rubric(report, rubric)
        report["mode"] = "graded"
        report["score"] = score
        report["casesPassed"] = passed_cnt
        report["casesTotal"] = len(details)
        report["caseDetails"] = details
        if spec.get("autoGrade") is True and passed_cnt == len(details):
            report["needsManualReview"] = False
    else:
        report["mode"] = "smoke"

    return report


def check_brep_or_other(path: Path) -> dict[str, Any]:
    size = path.stat().st_size
    ext = path.suffix.lower()
    return {
        "valid": size > 0,
        "needsManualReview": True,
        "format": ext.lstrip("."),
        "bytes": size,
        "note": "Native CAD file checked for non-empty integrity; review in /admin.",
        "score": None,
    }


def main() -> None:
    if len(sys.argv) < 2:
        raise ValueError("Missing CAD file path argument.")
    path = Path(sys.argv[1])
    if not path.is_file():
        raise FileNotFoundError(f"CAD file not found: {path}")

    spec_path = Path("/tests/spec.json")
    spec = json.loads(spec_path.read_text(encoding="utf-8")) if spec_path.is_file() else {}

    ext = path.suffix.lower()
    if ext in MESH_EXTS:
        report = check_mesh(path, spec)
    elif ext in BREP_EXTS:
        report = check_brep_or_other(path)
    else:
        report = {
            "valid": path.stat().st_size > 0,
            "needsManualReview": True,
            "format": ext.lstrip("."),
            "bytes": path.stat().st_size,
            "note": "Archive/unparsed format; review manually in /admin.",
            "score": None,
        }

    Path("/out/result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
