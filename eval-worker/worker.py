from __future__ import annotations

import json
import os
import shutil
import signal
import stat
import tempfile
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import boto3
import firebase_admin
from botocore.config import Config
from firebase_admin import credentials, firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from sandbox import SandboxResult, run_in_sandbox

WORKER_ID = os.environ.get("WORKER_ID", "worker-1")
WORKER_TRACKS = [
    t.strip()
    for t in os.environ.get("WORKER_TRACKS", "opencv,micropython,embedded_c,simulation,cad").split(",")
    if t.strip()
]
CODE_CONCURRENCY = int(os.environ.get("CODE_CONCURRENCY", "2"))
CAD_CONCURRENCY = int(os.environ.get("CAD_CONCURRENCY", "1"))
# New jobs arrive through a Firestore listener. This slower check only covers a
# listener that has stopped without the worker noticing.
BACKUP_POLL_SEC = float(os.environ.get("BACKUP_POLL_SEC", "60"))
RETRY_MIN_SEC = 2.0
RETRY_MAX_SEC = 60.0
LEASE_SEC = int(os.environ.get("LEASE_SEC", "180"))
WORK_DIR = Path(os.environ.get("WORK_DIR", "/tmp/b2b-worker"))
TESTS_ROOT = Path(os.environ.get("TESTS_ROOT", "/opt/b2b-tests"))
SANDBOX_RUNTIME = os.environ.get("SANDBOX_RUNTIME", "")
SANDBOX_SECCOMP_PROFILE = os.environ.get("SANDBOX_SECCOMP_PROFILE", "")

S3_ENDPOINT = os.environ["S3_ENDPOINT"].rstrip("/")
S3_REGION = os.environ["S3_REGION"]
S3_ACCESS_KEY_ID = os.environ["S3_ACCESS_KEY_ID"]
S3_SECRET_ACCESS_KEY = os.environ["S3_SECRET_ACCESS_KEY"]
S3_BUCKET = os.environ["S3_BUCKET"]

MAX_ZIP_ENTRIES = 200
MAX_ZIP_BYTES = 100 * 1024 * 1024
MAX_ARTIFACT_BYTES = 20 * 1024 * 1024

TRACK_IMAGES = {
    "opencv": os.environ.get("IMAGE_OPENCV", "b2b-runner-opencv:latest"),
    "micropython": os.environ.get("IMAGE_MICROPYTHON", "b2b-runner-micropython:latest"),
    "embedded_c": os.environ.get("IMAGE_EMBEDDED_C", "b2b-runner-embedded-c:latest"),
    "simulation": os.environ.get("IMAGE_SIMULATION", "b2b-runner-simulation:latest"),
    "cad": os.environ.get("IMAGE_CAD", "b2b-runner-cad:latest"),
}

STOP_EVENT = threading.Event()


def init_firestore():
    cred_path = os.environ.get("FIREBASE_CREDENTIALS_PATH", "").strip()
    if cred_path:
        cred = credentials.Certificate(cred_path)
    else:
        project_id = os.environ.get("FIREBASE_PROJECT_ID", "").strip()
        client_email = os.environ.get("FIREBASE_CLIENT_EMAIL", "").strip()
        private_key_raw = os.environ.get("FIREBASE_PRIVATE_KEY", "")
        if not project_id or not client_email or not private_key_raw:
            raise RuntimeError(
                "Set FIREBASE_CREDENTIALS_PATH or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY."
            )
        private_key = private_key_raw.strip().strip('"').strip("'").replace("\\n", "\n")
        cred = credentials.Certificate({
            "type": "service_account",
            "project_id": project_id,
            "client_email": client_email,
            "private_key": private_key,
            "token_uri": "https://oauth2.googleapis.com/token",
        })
    firebase_admin.initialize_app(cred)
    return firestore.client()


def init_s3():
    try:
        cfg = Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        )
    except TypeError:
        cfg = Config(signature_version="s3v4", s3={"addressing_style": "path"})

    return boto3.client(
        "s3",
        endpoint_url=S3_ENDPOINT,
        region_name=S3_REGION,
        aws_access_key_id=S3_ACCESS_KEY_ID,
        aws_secret_access_key=S3_SECRET_ACCESS_KEY,
        config=cfg,
    )


def download_object(s3, storage_path: str, dest: Path, max_bytes: int) -> None:
    obj = s3.get_object(Bucket=S3_BUCKET, Key=storage_path)
    body = obj["Body"]
    total = 0
    with dest.open("wb") as fh:
        while True:
            chunk = body.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("Downloaded object exceeds max allowed size.")
            fh.write(chunk)


def upload_bytes(s3, storage_path: str, payload: bytes, content_type: str) -> None:
    s3.put_object(
        Bucket=S3_BUCKET,
        Key=storage_path,
        Body=payload,
        ContentType=content_type,
    )


def safe_extract_zip(zip_path: Path, target_dir: Path) -> None:
    target_resolved = target_dir.resolve()
    total_written = 0
    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise ValueError("Zip archive contains too many entries.")
        for info in infos:
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise ValueError("Symlinks are forbidden inside zip submissions.")
            if info.is_dir():
                continue
            dest = (target_resolved / info.filename).resolve()
            if not str(dest).startswith(str(target_resolved) + os.sep):
                raise ValueError("Zip Slip path traversal detected.")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, dest.open("wb") as out:
                while True:
                    buf = src.read(65536)
                    if not buf:
                        break
                    total_written += len(buf)
                    if total_written > MAX_ZIP_BYTES:
                        raise ValueError("Uncompressed zip contents exceed size limit.")
                    out.write(buf)
            os.chmod(dest, 0o644)


def build_runner_cmd(track: str, filename: str) -> list[str]:
    if track in ("opencv", "micropython", "embedded_c", "simulation"):
        return ["python3", "/runner/harness.py"]
    if track == "cad":
        return ["python3", "/runner/validate_cad.py", f"/submission/{filename}"]
    raise ValueError(f"Unsupported track: {track}")


def queued_query(db, tracks: list[str]):
    return (
        db.collection("submissions")
        .where(filter=FieldFilter("status", "==", "queued"))
        .where(filter=FieldFilter("track", "in", tracks))
        .order_by("submittedAt")
        .limit(5)
    )


def claim_one_job(db, tracks: list[str]) -> tuple[str, dict[str, Any]] | None:
    if not tracks:
        return None
    candidates = list(queued_query(db, tracks).stream())
    for snap in candidates:
        doc_ref = snap.reference

        @firestore.transactional
        def _txn(tx):
            cur = doc_ref.get(transaction=tx)
            if not cur.exists:
                return None
            data = cur.to_dict()
            if data.get("status") != "queued":
                return None
            now = datetime.now(timezone.utc)
            lease_exp = now + timedelta(seconds=LEASE_SEC)
            attempts = int(data.get("attempts", 0)) + 1
            tx.update(doc_ref, {
                "status": "running",
                "workerId": WORKER_ID,
                "attempts": attempts,
                "startedAt": now,
                "leaseExpiresAt": lease_exp,
            })
            data["attempts"] = attempts
            return (doc_ref.id, data)

        claimed = _txn(db.transaction())
        if claimed:
            return claimed
    return None


def sweep_expired_leases(db) -> None:
    now = datetime.now(timezone.utc)
    expired = (
        db.collection("submissions")
        .where(filter=FieldFilter("status", "==", "running"))
        .where(filter=FieldFilter("leaseExpiresAt", "<=", now))
        .limit(10)
        .stream()
    )
    for snap in expired:
        doc_ref = snap.reference

        @firestore.transactional
        def _reap(tx):
            cur = doc_ref.get(transaction=tx)
            if not cur.exists:
                return
            data = cur.to_dict()
            if data.get("status") != "running":
                return
            lease = data.get("leaseExpiresAt")
            if lease and lease > datetime.now(timezone.utc):
                return
            if int(data.get("attempts", 0)) < int(data.get("maxAttempts", 3)):
                tx.update(doc_ref, {
                    "status": "queued",
                    "workerId": None,
                    "leaseExpiresAt": None,
                })
            else:
                tx.update(doc_ref, {
                    "status": "error",
                    "errorMessage": "Worker lease expired after max attempts.",
                    "finishedAt": datetime.now(timezone.utc),
                })

        _reap(db.transaction())


def process_job(db, s3, sub_id: str, sub: dict[str, Any]) -> None:
    sub_ref = db.collection("submissions").document(sub_id)
    track = sub["track"]
    print(f"[{WORKER_ID}] Claimed {sub_id} (track={track}, file={sub.get('filename')})", flush=True)
    hb_stop = threading.Event()

    def heartbeat():
        while not hb_stop.wait(timeout=max(15, LEASE_SEC // 3)):
            try:
                sub_ref.update({"leaseExpiresAt": datetime.now(timezone.utc) + timedelta(seconds=LEASE_SEC)})
            except Exception:
                pass

    hb_thread = threading.Thread(target=heartbeat, daemon=True)
    hb_thread.start()

    WORK_DIR.mkdir(parents=True, exist_ok=True)
    job_dir = Path(tempfile.mkdtemp(prefix=f"{sub_id[:8]}-", dir=WORK_DIR))
    os.chmod(job_dir, 0o700)
    submission_dir = job_dir / "submission"
    out_dir = job_dir / "out"
    submission_dir.mkdir()
    out_dir.mkdir()

    try:
        problem_snap = db.collection("problems").document(sub["problemId"]).get()
        if not problem_snap.exists:
            raise ValueError("Associated problem document missing.")
        problem = problem_snap.to_dict()

        if track not in TRACK_IMAGES:
            raise ValueError(f"Unsupported track '{track}'.")

        if sub.get("inputMode") == "inline" and sub.get("inlineCode") is not None:
            dest = submission_dir / sub["filename"]
            dest.write_text(sub["inlineCode"], encoding="utf-8")
            os.chmod(dest, 0o644)
        else:
            dl_target = job_dir / sub["filename"]
            download_object(s3, sub["storagePath"], dl_target, int(problem.get("maxFileBytes", 100 * 1024 * 1024)))
            if sub.get("fileExt") == "zip":
                safe_extract_zip(dl_target, submission_dir)
                dl_target.unlink(missing_ok=True)
            else:
                dest = submission_dir / sub["filename"]
                shutil.move(str(dl_target), str(dest))
                os.chmod(dest, 0o644)

        harness_id = problem.get("harnessId", "default")
        tests_dir = TESTS_ROOT / track / harness_id
        if not tests_dir.exists():
            tests_dir = None

        res: SandboxResult = run_in_sandbox(
            image=TRACK_IMAGES[track],
            cmd=build_runner_cmd(track, sub["filename"]),
            submission_dir=submission_dir,
            out_dir=out_dir,
            tests_dir=tests_dir,
            time_limit_sec=int(problem.get("timeLimitSec", 15)),
            memory_limit_mb=int(problem.get("memoryLimitMb", 512)),
            cpu_limit=float(problem.get("cpuLimit", 1.0)),
            runtime=SANDBOX_RUNTIME,
            seccomp_profile=SANDBOX_SECCOMP_PROFILE,
            exec_build_dir=(track == "embedded_c"),
        )

        stdout_path = f"results/{sub_id}/stdout.log"
        stderr_path = f"results/{sub_id}/stderr.log"
        upload_bytes(s3, stdout_path, res.stdout, "text/plain")
        upload_bytes(s3, stderr_path, res.stderr, "text/plain")

        result_summary = None
        score = None
        result_file = out_dir / "result.json"
        if result_file.is_file() and not result_file.is_symlink():
            try:
                result_summary = json.loads(result_file.read_text(encoding="utf-8")[:256 * 1024])
                if isinstance(result_summary.get("score"), (int, float)):
                    score = float(result_summary["score"])
            except Exception:
                pass

        artifact_paths: list[str] = []
        uploaded_bytes = 0
        for p in sorted(out_dir.iterdir()):
            if p.name == "result.json" or p.is_symlink() or not p.is_file():
                continue
            size = p.stat().st_size
            if uploaded_bytes + size > MAX_ARTIFACT_BYTES:
                break
            remote_path = f"results/{sub_id}/{p.name}"
            ctype = "application/json" if p.suffix == ".json" else "application/octet-stream"
            upload_bytes(s3, remote_path, p.read_bytes(), ctype)
            artifact_paths.append(remote_path)
            uploaded_bytes += size

        final_status = "graded" if res.status == "ok" else res.status
        sub_ref.update({
            "status": final_status,
            "score": score,
            "resultSummary": result_summary,
            "stdoutPath": stdout_path,
            "stderrPath": stderr_path,
            "artifactPaths": artifact_paths,
            "errorMessage": res.error_message,
            "leaseExpiresAt": None,
            "finishedAt": datetime.now(timezone.utc),
        })
        print(f"[{WORKER_ID}] Finished {sub_id} -> status={final_status} score={score} artifacts={len(artifact_paths)}", flush=True)
    except Exception as exc:
        sub_ref.update({
            "status": "error",
            "errorMessage": str(exc)[:500],
            "leaseExpiresAt": None,
            "finishedAt": datetime.now(timezone.utc),
        })
        print(f"[{WORKER_ID}] Error {sub_id}: {exc}", flush=True)
    finally:
        hb_stop.set()
        hb_thread.join(timeout=2)
        shutil.rmtree(job_dir, ignore_errors=True)


def ensure_listener(db, tracks: list[str], wake: threading.Event, watch):
    """Returns a live listener that sets `wake` when queued jobs change."""
    if watch is not None:
        if watch.is_active:
            return watch
        print(f"[{WORKER_ID}] Queue listener stopped (tracks={tracks}); reconnecting.", flush=True)
        close_listener(watch)
    return queued_query(db, tracks).on_snapshot(lambda _docs, _changes, _read_time: wake.set())


def close_listener(watch) -> None:
    if watch is None:
        return
    try:
        watch.unsubscribe()
    except Exception as exc:
        print(f"[{WORKER_ID}] Could not close queue listener: {exc!r}", flush=True)


def run_lane(db, s3, tracks: list[str], concurrency: int, wake: threading.Event) -> None:
    if not tracks or concurrency <= 0:
        return

    def on_job_done(future) -> None:
        exc = future.exception()
        if exc is not None:
            print(f"[{WORKER_ID}] Job crashed (tracks={tracks}): {exc!r}", flush=True)
        wake.set()  # A slot is free, so look for waiting jobs.

    watch = None
    retry_sec = RETRY_MIN_SEC
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        active = set()
        while True:
            # Clear before checking the queue: a job that arrives during the
            # check sets this again, so the wait below returns immediately.
            wake.clear()
            if STOP_EVENT.is_set():
                break
            try:
                active = {f for f in active if not f.done()}
                while len(active) < concurrency and not STOP_EVENT.is_set():
                    job = claim_one_job(db, tracks)
                    if job is None:
                        break
                    future = pool.submit(process_job, db, s3, *job)
                    active.add(future)
                    future.add_done_callback(on_job_done)
                # After claiming, so a listener failure can't hold up jobs.
                watch = ensure_listener(db, tracks, wake, watch)
            except Exception as exc:
                # An uncaught error here would end this lane for good while the
                # process, and so systemd, still looked healthy.
                print(f"[{WORKER_ID}] Queue check failed (tracks={tracks}), retrying in {retry_sec:.0f}s: {exc!r}", flush=True)
                STOP_EVENT.wait(timeout=retry_sec)
                retry_sec = min(retry_sec * 2, RETRY_MAX_SEC)
                continue
            retry_sec = RETRY_MIN_SEC
            wake.wait(timeout=BACKUP_POLL_SEC)
        close_listener(watch)


def main() -> None:
    db = init_firestore()
    s3 = init_s3()
    print(f"[{WORKER_ID}] Online | tracks={WORKER_TRACKS} | bucket={S3_BUCKET} | code={CODE_CONCURRENCY} cad={CAD_CONCURRENCY}", flush=True)

    def _handle_stop(_sig, _frame):
        STOP_EVENT.set()

    signal.signal(signal.SIGINT, _handle_stop)
    signal.signal(signal.SIGTERM, _handle_stop)

    code_tracks = [t for t in WORKER_TRACKS if t in ("opencv", "micropython", "embedded_c", "simulation")]
    cad_tracks = ["cad"] if "cad" in WORKER_TRACKS else []

    code_wake = threading.Event()
    cad_wake = threading.Event()
    threads = [
        threading.Thread(target=run_lane, args=(db, s3, code_tracks, CODE_CONCURRENCY, code_wake), daemon=True),
        threading.Thread(target=run_lane, args=(db, s3, cad_tracks, CAD_CONCURRENCY, cad_wake), daemon=True),
    ]
    for t in threads:
        t.start()

    last_sweep = 0.0
    while not STOP_EVENT.is_set():
        if time.monotonic() - last_sweep > 30:
            try:
                sweep_expired_leases(db)
            except Exception as exc:
                print(f"[{WORKER_ID}] Lease sweep failed: {exc!r}", flush=True)
            last_sweep = time.monotonic()
        STOP_EVENT.wait(timeout=2)

    # Lanes may be waiting for work, so wake them to see STOP_EVENT.
    code_wake.set()
    cad_wake.set()
    for t in threads:
        t.join(timeout=10)
    print(f"[{WORKER_ID}] Stopped.", flush=True)


if __name__ == "__main__":
    main()
