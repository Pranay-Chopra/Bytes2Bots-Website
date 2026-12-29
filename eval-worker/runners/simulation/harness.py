from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import pybullet as p
import pybullet_data


def load_module(path: Path, name: str):
    sys.path.insert(0, str(path.parent))
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load module: {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main() -> None:
    sub_dir = Path("/submission")
    tests_dir = Path("/tests")
    out_dir = Path("/out")

    entries = sorted(sub_dir.rglob("controller.py")) + sorted(sub_dir.rglob("main.py"))
    if not entries:
        raise FileNotFoundError("Expected controller.py or main.py in submission.")

    ctrl_mod = load_module(entries[0], "submission_ctrl")
    if not hasattr(ctrl_mod, "control") or not callable(ctrl_mod.control):
        raise AttributeError("Submission must define callable control(obs, t).")

    client = p.connect(p.DIRECT)
    p.setAdditionalSearchPath(pybullet_data.getDataPath(), physicsClientId=client)
    p.setGravity(0, 0, -9.81, physicsClientId=client)
    dt = 1.0 / 240.0
    p.setTimeStep(dt, physicsClientId=client)

    scene_file = tests_dir / "scene.py"
    if scene_file.is_file():
        scene_mod = load_module(scene_file, "eval_scene")
        summary = scene_mod.run_eval(p, client, ctrl_mod.control, out_dir)
        (out_dir / "result.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        p.disconnect(client)
        return

    p.loadURDF("plane.urdf", physicsClientId=client)
    bot_id = p.loadURDF("r2d2.urdf", [0, 0, 0.5], physicsClientId=client)

    steps = 480
    sample_every = 8
    frames = []
    np.random.seed(42)

    for s in range(steps):
        pos, orn = p.getBasePositionAndOrientation(bot_id, physicsClientId=client)
        vel, ang = p.getBaseVelocity(bot_id, physicsClientId=client)
        obs = {
            "pos": [round(float(x), 4) for x in pos],
            "orn": [round(float(x), 4) for x in orn],
            "vel": [round(float(x), 4) for x in vel],
            "ang": [round(float(x), 4) for x in ang],
        }
        action = ctrl_mod.control(obs, round(s * dt, 4))
        if isinstance(action, (list, tuple)) and len(action) == 3:
            vals = [float(v) for v in action]
            if all(np.isfinite(vals)):
                force = [float(np.clip(v, -20.0, 20.0)) for v in vals]
                p.applyExternalForce(bot_id, -1, force, [0, 0, 0], p.WORLD_FRAME, physicsClientId=client)

        p.stepSimulation(physicsClientId=client)
        if s % sample_every == 0:
            frames.append({"t": round(s * dt, 3), "pos": obs["pos"], "orn": obs["orn"]})

    (out_dir / "replay.json").write_text(json.dumps({"dt": round(dt * sample_every, 4), "frames": frames}), encoding="utf-8")
    (out_dir / "result.json").write_text(json.dumps({
        "mode": "smoke",
        "steps": steps,
        "frameCount": len(frames),
        "finalPos": frames[-1]["pos"] if frames else None,
        "score": None,
    }, indent=2), encoding="utf-8")

    p.disconnect(client)


if __name__ == "__main__":
    main()
