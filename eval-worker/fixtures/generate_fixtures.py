from __future__ import annotations

import argparse
import json
import math
import random
import struct
import zlib
from pathlib import Path


def write_png_rgb(path: Path, width: int, height: int, rgb_bytes: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def write_bin_stl(path: Path, tris: list[tuple], header: bytes = b"Bytes2Bots fixture") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(header[:80].ljust(80, b"\x00"))
        f.write(struct.pack("<I", len(tris)))
        for a, b, c in tris:
            ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
            vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
            nx = uy * vz - uz * vy
            ny = uz * vx - ux * vz
            nz = ux * vy - uy * vx
            mag = math.sqrt(nx * nx + ny * ny + nz * nz)
            if mag > 0.0:
                nx, ny, nz = nx / mag, ny / mag, nz / mag
            else:
                nx = ny = nz = 0.0
            f.write(struct.pack("<12fH", nx, ny, nz, *a, *b, *c, 0))


def build_l_bracket_tris(w: float = 60.0, d: float = 40.0, h: float = 40.0, t: float = 6.0) -> list[tuple]:
    poly = [(0.0, 0.0), (w, 0.0), (w, t), (t, t), (t, h), (0.0, h)]
    tris_2d = [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)]
    tris = []
    for i, j, k in tris_2d:
        tris.append(((poly[i][0], 0.0, poly[i][1]), (poly[j][0], 0.0, poly[j][1]), (poly[k][0], 0.0, poly[k][1])))
        tris.append(((poly[i][0], d, poly[i][1]), (poly[k][0], d, poly[k][1]), (poly[j][0], d, poly[j][1])))
    for i in range(len(poly)):
        j = (i + 1) % len(poly)
        p00 = (poly[i][0], 0.0, poly[i][1])
        p10 = (poly[j][0], 0.0, poly[j][1])
        p11 = (poly[j][0], d, poly[j][1])
        p01 = (poly[i][0], d, poly[i][1])
        tris.append((p10, p00, p01))
        tris.append((p10, p01, p11))
    return tris


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def gen_opencv(root: Path, ref_root: Path) -> None:
    base = root / "opencv" / "opencv-line-gate-v1"
    w, h = 320, 240
    specs = [
        {"id": "pub_center", "cx": 160.0, "angle": 0.0, "noise": 4.0, "shadow": False, "distractor": False, "hidden": False, "weight": 15},
        {"id": "pub_left_tilt", "cx": 112.0, "angle": -14.0, "noise": 6.0, "shadow": False, "distractor": False, "hidden": False, "weight": 15},
        {"id": "pub_right_tilt", "cx": 218.0, "angle": 18.0, "noise": 6.0, "shadow": False, "distractor": False, "hidden": False, "weight": 15},
        {"id": "hid_shadow", "cx": 184.0, "angle": -10.0, "noise": 10.0, "shadow": True, "distractor": False, "hidden": True, "weight": 20},
        {"id": "hid_distractor", "cx": 135.0, "angle": 22.0, "noise": 10.0, "shadow": True, "distractor": True, "hidden": True, "weight": 20},
        {"id": "hid_no_line", "cx": None, "angle": 0.0, "noise": 10.0, "shadow": True, "distractor": True, "hidden": True, "weight": 15},
    ]

    cases = []
    for idx, s in enumerate(specs):
        rng = random.Random(100 + idx)
        buf = bytearray(w * h * 3)
        slope = math.tan(math.radians(s["angle"])) if s["cx"] is not None else 0.0
        for y in range(h):
            line_x = (s["cx"] + slope * (y - h / 2.0)) if s["cx"] is not None else -999.0
            for x in range(w):
                grad = -18.0 + 36.0 * (x / max(1, w - 1))
                r = g = b = 215.0 + grad
                if s["shadow"] and x < w // 2:
                    r -= 45.0
                    g -= 45.0
                    b -= 45.0
                if s["distractor"] and 90 <= y < 150 and 250 <= x < 290:
                    r, g, b = 220.0, 40.0, 30.0
                if s["cx"] is not None and abs(x - line_x) <= 10.0:
                    r = g = b = 20.0
                n = rng.gauss(0.0, s["noise"])
                off = (y * w + x) * 3
                buf[off] = max(0, min(255, int(round(r + n))))
                buf[off + 1] = max(0, min(255, int(round(g + n))))
                buf[off + 2] = max(0, min(255, int(round(b + n))))

        rel = f"cases/{s['id']}.png"
        write_png_rgb(base / rel, w, h, bytes(buf))
        expected = (
            {"detected": True, "cx": s["cx"], "angle_deg": s["angle"]}
            if s["cx"] is not None
            else {"detected": False, "cx": None, "angle_deg": None}
        )
        cases.append({
            "id": s["id"],
            "image": rel,
            "mode": "dict_tol",
            "hidden": s["hidden"],
            "weight": s["weight"],
            "meta": {"roiY0": 60, "roiY1": 180},
            "expected": expected,
            "tol": {"cx": 3.0, "angle_deg": 2.5},
        })

    write_json(base / "manifest.json", {"harnessId": "opencv-line-gate-v1", "cases": cases})
    ref_dir = ref_root / "opencv"
    ref_dir.mkdir(parents=True, exist_ok=True)
    (ref_dir / "solution.py").write_text(
        """import math
import numpy as np


def solve(img, meta):
    y0 = int(meta.get("roiY0", 60))
    y1 = int(meta.get("roiY1", 180))
    roi = img[y0:y1, :, :]
    gray = 0.114 * roi[:, :, 0] + 0.587 * roi[:, :, 1] + 0.299 * roi[:, :, 2]
    ys, xs = np.nonzero(gray < 60.0)
    if xs.size < 200:
        return {"detected": False, "cx": None, "angle_deg": None}
    cx = float(xs.mean())
    cy = float(ys.mean())
    dx = xs - cx
    dy = ys - cy
    angle = math.degrees(math.atan2(float(np.dot(dx, dy)), float(np.dot(dy, dy)) + 1e-9))
    return {"detected": True, "cx": round(cx, 2), "angle_deg": round(angle, 2)}
""",
        encoding="utf-8",
    )


def gen_micropython(root: Path, ref_root: Path) -> None:
    base = root / "micropython" / "mp-safety-blink-v1"
    write_json(
        base / "manifest.json",
        {
            "harnessId": "mp-safety-blink-v1",
            "caseTimeoutSec": 8,
            "checks": [
                {"id": "exit_ok", "type": "exit_code", "expected": 0, "weight": 10},
                {"id": "pin2_seq", "type": "pin_sequence", "pin": 2, "values": [1, 0, 1, 0, 1, 0], "exact": True, "weight": 35},
                {"id": "pulse_on", "type": "pulse_width_range", "pin": 2, "level": 1, "minUs": 230000, "maxUs": 270000, "minCount": 3, "weight": 30},
                {"id": "duty_50", "type": "duty_cycle_range", "pin": 2, "minDuty": 0.45, "maxDuty": 0.55, "weight": 15},
                {"id": "total_time", "type": "virtual_time_range", "minUs": 1400000, "maxUs": 1600000, "hidden": True, "weight": 10},
            ],
        },
    )
    ref_dir = ref_root / "micropython"
    ref_dir.mkdir(parents=True, exist_ok=True)
    (ref_dir / "main.py").write_text(
        """from machine import Pin
import utime

led = Pin(2, Pin.OUT)
for _ in range(3):
    led.on()
    utime.sleep_ms(250)
    led.off()
    utime.sleep_ms(250)
""",
        encoding="utf-8",
    )


def gen_embedded_c(root: Path, ref_root: Path) -> None:
    base = root / "embedded_c" / "ec-watchdog-fsm-v1"
    cases_dir = base / "cases"
    cases_dir.mkdir(parents=True, exist_ok=True)

    (cases_dir / "nominal.txt").write_text("20 50\n0 a 0 600\n0 d 4 0\n", encoding="utf-8")
    (cases_dir / "obstacle_hold.txt").write_text("20 50\n0 a 0 600\n0 d 4 0\n200 a 0 120\n600 a 0 600\n", encoding="utf-8")
    (cases_dir / "glitch_debounce.txt").write_text("20 50\n0 a 0 600\n0 d 4 0\n300 a 0 100\n350 a 0 600\n", encoding="utf-8")
    (cases_dir / "estop_latch.txt").write_text("20 50\n0 a 0 600\n0 d 4 0\n200 d 4 1\n400 d 4 0\n", encoding="utf-8")

    write_json(
        base / "manifest.json",
        {
            "harnessId": "ec-watchdog-fsm-v1",
            "caseTimeoutSec": 5,
            "scenarios": [
                {
                    "id": "nominal",
                    "inputFile": "cases/nominal.txt",
                    "hidden": False,
                    "checks": [
                        {"id": "exit", "type": "exit_code", "expected": 0, "weight": 5},
                        {"id": "motor_on", "type": "pin_final", "kind": "analog_write", "pin": 9, "min": 150, "max": 220, "weight": 15},
                        {"id": "led_off", "type": "pin_final", "kind": "digital_write", "pin": 13, "expected": 0, "weight": 5},
                    ],
                },
                {
                    "id": "obstacle_hold",
                    "inputFile": "cases/obstacle_hold.txt",
                    "hidden": False,
                    "checks": [
                        {"id": "stopped", "type": "window_range", "kind": "analog_write", "pin": 9, "tMinMs": 200, "tMaxMs": 600, "min": 0, "max": 0, "weight": 15},
                        {"id": "fault_led", "type": "window_range", "kind": "digital_write", "pin": 13, "tMinMs": 200, "tMaxMs": 600, "min": 1, "max": 1, "weight": 5},
                        {"id": "recovered", "type": "pin_final", "kind": "analog_write", "pin": 9, "min": 150, "max": 220, "weight": 10},
                    ],
                },
                {
                    "id": "glitch_debounce",
                    "inputFile": "cases/glitch_debounce.txt",
                    "hidden": True,
                    "checks": [
                        {"id": "no_false_stop", "type": "never_below", "kind": "analog_write", "pin": 9, "min": 150, "tMinMs": 0, "weight": 20},
                    ],
                },
                {
                    "id": "estop_latch",
                    "inputFile": "cases/estop_latch.txt",
                    "hidden": True,
                    "checks": [
                        {"id": "motor_zero", "type": "pin_final", "kind": "analog_write", "pin": 9, "expected": 0, "weight": 15},
                        {"id": "led_latched", "type": "pin_final", "kind": "digital_write", "pin": 13, "expected": 1, "weight": 10},
                    ],
                },
            ],
        },
    )

    ref_dir = ref_root / "embedded_c"
    ref_dir.mkdir(parents=True, exist_ok=True)
    (ref_dir / "sketch.ino").write_text(
        """static int g_obs = 0;
static int g_clr = 0;
static int g_estop = 0;
static int g_halt = 0;

void setup()
{
    pinMode(4, INPUT);
    pinMode(9, OUTPUT);
    pinMode(13, OUTPUT);
    digitalWrite(13, LOW);
    analogWrite(9, 180);
}

void loop()
{
    if (g_estop || digitalRead(4) == HIGH)
    {
        g_estop = 1;
        analogWrite(9, 0);
        digitalWrite(13, HIGH);
        return;
    }

    int d = analogRead(0);
    if (d < 220)
    {
        g_obs++;
        g_clr = 0;
        if (g_obs >= 2)
        {
            g_halt = 1;
        }
    }
    else
    {
        g_clr++;
        g_obs = 0;
        if (g_clr >= 2)
        {
            g_halt = 0;
        }
    }

    if (g_halt)
    {
        analogWrite(9, 0);
        digitalWrite(13, HIGH);
    }
    else
    {
        analogWrite(9, 180);
        digitalWrite(13, LOW);
    }
}
""",
        encoding="utf-8",
    )


def gen_simulation(root: Path, ref_root: Path) -> None:
    base = root / "simulation" / "sim-r2d2-goal-v1"
    base.mkdir(parents=True, exist_ok=True)
    (base / "scene.py").write_text(
        '''from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pybullet_data

SCENARIOS = [
    {"id": "pub_forward", "goal": [2.0, 0.0], "dist": [0.0, 0.0], "tol": 0.10, "weight": 25, "hidden": False},
    {"id": "pub_diagonal", "goal": [1.5, 1.2], "dist": [0.0, 0.0], "tol": 0.10, "weight": 25, "hidden": False},
    {"id": "hid_crosswind", "goal": [1.8, -1.0], "dist": [0.0, 1.5], "tol": 0.16, "weight": 25, "hidden": True},
    {"id": "hid_reverse_gust", "goal": [-1.6, 1.1], "dist": [-1.0, -1.0], "tol": 0.16, "weight": 25, "hidden": True},
]


def _run_case(p, client, control_fn, sc):
    dt = 1.0 / 240.0
    steps = 960
    sample_every = 8
    max_f = 20.0
    gx, gy = sc["goal"]
    dfx, dfy = sc["dist"]

    p.resetSimulation(physicsClientId=client)
    p.setAdditionalSearchPath(pybullet_data.getDataPath(), physicsClientId=client)
    p.setGravity(0, 0, -9.81, physicsClientId=client)
    p.setTimeStep(dt, physicsClientId=client)

    plane_id = p.loadURDF("plane.urdf", physicsClientId=client)
    p.changeDynamics(plane_id, -1, lateralFriction=0.0, spinningFriction=0.0, rollingFriction=0.0, physicsClientId=client)

    col = p.createCollisionShape(p.GEOM_BOX, halfExtents=[0.2, 0.15, 0.1], physicsClientId=client)
    vis = p.createVisualShape(p.GEOM_BOX, halfExtents=[0.2, 0.15, 0.1], rgbaColor=[0.1, 0.7, 0.9, 1.0], physicsClientId=client)
    bot_id = p.createMultiBody(baseMass=2.0, baseCollisionShapeIndex=col, baseVisualShapeIndex=vis, basePosition=[0.0, 0.0, 0.1], physicsClientId=client)
    p.changeDynamics(bot_id, -1, lateralFriction=0.0, linearDamping=0.8, angularDamping=0.9, physicsClientId=client)

    frames = []
    tail_errs = []
    slew = 0.0
    prev_f = (0.0, 0.0, 0.0)
    err_msg = None

    for s in range(steps):
        pos, orn = p.getBasePositionAndOrientation(bot_id, physicsClientId=client)
        vel, ang = p.getBaseVelocity(bot_id, physicsClientId=client)
        obs = {
            "pos": [round(float(x), 4) for x in pos],
            "orn": [round(float(x), 4) for x in orn],
            "vel": [round(float(x), 4) for x in vel],
            "ang": [round(float(x), 4) for x in ang],
            "goal": [gx, gy, 0.1],
        }
        try:
            action = control_fn(obs, round(s * dt, 4))
            vals = [float(v) for v in action]
            if len(vals) != 3 or not all(math.isfinite(v) for v in vals):
                raise ValueError("control must return 3 finite floats")
            fx = float(np.clip(vals[0], -max_f, max_f))
            fy = float(np.clip(vals[1], -max_f, max_f))
            fz = 0.0
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}"
            break

        slew += abs(fx - prev_f[0]) + abs(fy - prev_f[1])
        prev_f = (fx, fy, fz)

        p.applyExternalForce(bot_id, -1, [fx + dfx, fy + dfy, fz], pos, p.WORLD_FRAME, physicsClientId=client)
        p.stepSimulation(physicsClientId=client)

        err = math.hypot(gx - pos[0], gy - pos[1])
        if s >= steps - 120:
            tail_errs.append(err)
        if s % sample_every == 0:
            frames.append({"t": round(s * dt, 3), "pos": obs["pos"], "orn": obs["orn"]})

    pos, _ = p.getBasePositionAndOrientation(bot_id, physicsClientId=client)
    final_err = math.hypot(gx - pos[0], gy - pos[1])
    mean_tail = (sum(tail_errs) / len(tail_errs)) if tail_errs else final_err
    avg_slew = slew / max(1, len(frames) * sample_every)

    if err_msg is not None:
        return {"score": 0.0, "passed": False, "finalErrM": round(final_err, 4), "error": err_msg}, frames

    err_pts = 70.0 * max(0.0, 1.0 - mean_tail / 0.8)
    tol = float(sc["tol"])
    settle_pts = 20.0 if final_err <= tol else 20.0 * max(0.0, 1.0 - (final_err - tol) / 0.6)
    smooth_pts = 10.0 * max(0.0, 1.0 - avg_slew / 10.0)
    sc_score = round(min(100.0, err_pts + settle_pts + smooth_pts), 2)
    return {
        "score": sc_score,
        "passed": final_err <= tol,
        "finalErrM": round(final_err, 4),
        "meanTailErrM": round(mean_tail, 4),
        "avgSlew": round(avg_slew, 4),
    }, frames


def run_eval(p, client, control_fn, out_dir: Path):
    total_w = 0.0
    weighted = 0.0
    passed_cnt = 0
    cases = []
    replay_payload = None

    for sc in SCENARIOS:
        w = float(sc["weight"])
        total_w += w
        res, frames = _run_case(p, client, control_fn, sc)
        weighted += w * (res["score"] / 100.0)
        if res["passed"]:
            passed_cnt += 1
        hidden = bool(sc["hidden"])
        if not hidden and replay_payload is None:
            replay_payload = {"dt": round(8.0 / 240.0, 4), "goal": [sc["goal"][0], sc["goal"][1], 0.1], "frames": frames}
        cases.append({
            "id": sc["id"],
            "hidden": hidden,
            "weight": w,
            "passed": res["passed"],
            "score": res["score"],
            "message": ("passed" if res["passed"] else "failed") if hidden else f"score={res['score']} finalErr={res['finalErrM']}m",
        })

    if replay_payload is not None:
        (out_dir / "replay.json").write_text(json.dumps(replay_payload), encoding="utf-8")

    return {
        "mode": "graded",
        "score": round(100.0 * weighted / total_w, 2) if total_w > 0 else 0.0,
        "passed": passed_cnt,
        "total": len(cases),
        "casesPassed": passed_cnt,
        "casesTotal": len(cases),
        "cases": cases,
    }
''',
        encoding="utf-8",
    )

    ref_dir = ref_root / "simulation"
    ref_dir.mkdir(parents=True, exist_ok=True)
    (ref_dir / "controller.py").write_text(
        """def control(obs, _t):
    gx, gy = obs["goal"][0], obs["goal"][1]
    x, y = obs["pos"][0], obs["pos"][1]
    vx, vy = obs["vel"][0], obs["vel"][1]
    fx = 18.0 * (gx - x) - 8.5 * vx
    fy = 18.0 * (gy - y) - 8.5 * vy
    return [fx, fy, 0.0]
""",
        encoding="utf-8",
    )


def gen_cad(root: Path, ref_root: Path) -> None:
    base = root / "cad" / "cad-motor-mount-v1"
    tris = build_l_bracket_tris(w=60.0, d=40.0, h=40.0, t=6.0)
    write_bin_stl(base / "reference_bracket.stl", tris)
    write_json(
        base / "spec.json",
        {
            "maxExtentsMm": [65.0, 45.0, 45.0],
            "requireWatertight": True,
            "autoGrade": True,
            "overhangDeg": 45.0,
            "checks": [
                {"id": "watertight", "type": "watertight", "weight": 30},
                {"id": "outward_normals", "type": "positive_volume", "minMm3": 1.0, "weight": 15},
                {"id": "bbox", "type": "bbox_mm", "expectedMm": [60.0, 40.0, 40.0], "tolMm": 1.5, "strictAxis": False, "weight": 25},
                {"id": "volume", "type": "volume_range", "minMm3": 20000.0, "maxMm3": 25000.0, "weight": 20},
                {"id": "overhang", "type": "max_overhang", "maxFraction": 0.15, "weight": 10},
            ],
        },
    )
    write_bin_stl(ref_root / "cad_pass" / "pass_bracket.stl", tris)
    write_bin_stl(ref_root / "cad_fail" / "fail_open_shell.stl", tris[:-1])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="./b2b-tests")
    ap.add_argument("--ref-out", default="./b2b-ref")
    args = ap.parse_args()
    out = Path(args.out)
    ref_out = Path(args.ref_out)
    gen_opencv(out, ref_out)
    gen_micropython(out, ref_out)
    gen_embedded_c(out, ref_out)
    gen_simulation(out, ref_out)
    gen_cad(out, ref_out)
    print(f"Generated fixtures in {out.resolve()} and reference solutions in {ref_out.resolve()}")


if __name__ == "__main__":
    main()
