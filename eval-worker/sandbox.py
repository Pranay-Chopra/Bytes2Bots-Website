from __future__ import annotations

import os
import subprocess
import uuid
from dataclasses import dataclass
from pathlib import Path

MAX_LOG_BYTES = 256 * 1024


@dataclass
class SandboxResult:
    status: str  # "ok" | "tle" | "rle" | "error"
    exit_code: int | None
    stdout: bytes
    stderr: bytes
    error_message: str | None = None


def run_in_sandbox(
    *,
    image: str,
    cmd: list[str],
    submission_dir: Path,
    out_dir: Path,
    tests_dir: Path | None,
    time_limit_sec: int,
    memory_limit_mb: int,
    cpu_limit: float,
    runtime: str = "",
    seccomp_profile: str = "",
    exec_build_dir: bool = False,
) -> SandboxResult:
    cname = f"b2b-{uuid.uuid4().hex[:16]}"
    mem_flag = f"{int(memory_limit_mb)}m"

    docker_cmd = [
        "docker", "create",
        "--name", cname,
        "--init",
        "--network", "none",
        "--cap-drop=ALL",
        "--security-opt", "no-new-privileges",
        "--read-only",
        "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
        "--user", "65532:65532",
        "--cpus", str(cpu_limit),
        "--memory", mem_flag,
        "--memory-swap", mem_flag,
        "--pids-limit", "128",
        "--ulimit", "fsize=67108864:67108864",
        "--ulimit", "nofile=128:128",
        "--log-opt", "max-size=2m",
        "--log-opt", "max-file=1",
        "-e", "HOME=/tmp",
        "-e", "MPLCONFIGDIR=/tmp",
        "-e", "PYTHONDONTWRITEBYTECODE=1",
        "-e", "OPENBLAS_NUM_THREADS=1",
        "-e", "OMP_NUM_THREADS=1",
        "-v", f"{submission_dir.resolve()}:/submission:ro",
        "-v", f"{out_dir.resolve()}:/out:rw",
    ]

    if exec_build_dir:
        docker_cmd.extend(["--tmpfs", "/build:rw,exec,nosuid,size=128m,mode=1777"])
    if runtime:
        docker_cmd.extend(["--runtime", runtime])
    if seccomp_profile and Path(seccomp_profile).is_file():
        docker_cmd.extend(["--security-opt", f"seccomp={seccomp_profile}"])
    if tests_dir and tests_dir.exists():
        docker_cmd.extend(["-v", f"{tests_dir.resolve()}:/tests:ro"])

    docker_cmd.append(image)
    docker_cmd.extend(cmd)

    os.chmod(submission_dir, 0o755)
    os.chmod(out_dir, 0o777)

    created = False
    try:
        create_res = subprocess.run(docker_cmd, capture_output=True, text=True, timeout=30)
        if create_res.returncode != 0:
            return SandboxResult(
                status="error",
                exit_code=None,
                stdout=b"",
                stderr=create_res.stderr.encode("utf-8", errors="replace")[:MAX_LOG_BYTES],
                error_message="Failed to create sandbox container.",
            )
        created = True

        subprocess.run(["docker", "start", cname], check=True, capture_output=True, timeout=15)

        timed_out = False
        try:
            wait_res = subprocess.run(
                ["docker", "wait", cname],
                capture_output=True,
                text=True,
                timeout=time_limit_sec,
            )
            exit_code = int(wait_res.stdout.strip()) if wait_res.stdout.strip().isdigit() else None
        except subprocess.TimeoutExpired:
            timed_out = True
            exit_code = None
            subprocess.run(["docker", "kill", cname], capture_output=True, timeout=10)

        logs_res = subprocess.run(["docker", "logs", cname], capture_output=True, timeout=10)
        stdout = logs_res.stdout[:MAX_LOG_BYTES]
        stderr = logs_res.stderr[:MAX_LOG_BYTES]

        oom_killed = False
        insp = subprocess.run(
            ["docker", "inspect", "--format", "{{.State.OOMKilled}}", cname],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if insp.returncode == 0 and insp.stdout.strip().lower() == "true":
            oom_killed = True

        if timed_out:
            return SandboxResult("tle", exit_code, stdout, stderr, f"Time limit exceeded ({time_limit_sec}s).")
        if oom_killed or exit_code == 137:
            return SandboxResult("rle", exit_code, stdout, stderr, f"Memory/resource limit exceeded ({memory_limit_mb} MB).")
        if exit_code != 0:
            return SandboxResult("error", exit_code, stdout, stderr, f"Process exited with code {exit_code}.")

        return SandboxResult("ok", 0, stdout, stderr)
    except Exception as exc:
        return SandboxResult("error", None, b"", b"", f"Sandbox runner exception: {exc}")
    finally:
        if created:
            subprocess.run(["docker", "rm", "-f", cname], capture_output=True, timeout=10)
