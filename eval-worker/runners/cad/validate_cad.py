from __future__ import annotations

import json
import sys
from pathlib import Path

import trimesh

MESH_EXTS = {".stl", ".obj", ".ply", ".3mf", ".glb", ".gltf"}
BREP_EXTS = {".sldprt", ".sldasm", ".f3d", ".f3z"}


def check_mesh(path: Path, spec: dict) -> dict:
    geom = trimesh.load(str(path), force="mesh")
    if isinstance(geom, trimesh.Scene):
        meshes = [g for g in geom.geometry.values() if isinstance(g, trimesh.Trimesh)]
        if not meshes:
            return {"valid": False, "error": "Scene contains no mesh geometry."}
        geom = trimesh.util.concatenate(meshes)

    if geom.is_empty or len(geom.faces) == 0:
        return {"valid": False, "error": "Mesh is empty."}

    extents = [round(float(x), 3) for x in geom.extents]
    watertight = bool(geom.is_watertight)
    volume = round(float(geom.volume), 3) if watertight else None

    report = {
        "valid": True,
        "needsManualReview": True,
        "format": path.suffix.lower().lstrip("."),
        "bytes": path.stat().st_size,
        "vertices": int(len(geom.vertices)),
        "faces": int(len(geom.faces)),
        "extentsMm": extents,
        "watertight": watertight,
        "volumeMm3": volume,
        "score": None,
        "checks": {},
    }

    max_ext = spec.get("maxExtentsMm")
    if max_ext and len(max_ext) == 3:
        fits = all(a <= b for a, b in zip(sorted(extents), sorted(max_ext)))
        report["checks"]["fitsBoundingBox"] = fits
    if spec.get("requireWatertight"):
        report["checks"]["watertight"] = watertight

    return report


def check_brep_or_other(path: Path) -> dict:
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
