"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { accentBtn, ghostBtn } from "@/components/styles";

type Track = "opencv" | "micropython" | "embedded_c" | "simulation" | "cad";

interface PublicProblemDetail {
  id: string;
  title: string;
  track: Track;
  description: string;
  starterCode: string;
  inputModes: ("inline" | "file")[];
  allowedExtensions: string[];
  maxFileBytes: number;
  maxInlineBytes: number;
  timeLimitSec: number;
  memoryLimitMb: number;
  cpuLimit: number;
  cooldownSec: number;
  maxScore: number;
  opensAt: string | null;
  closesAt: string | null;
}

interface SubmissionRow {
  id: string;
  problemId: string;
  track: Track;
  filename: string;
  status: string;
  score: number | null;
  resultSummary: Record<string, unknown> | null;
  errorMessage: string | null;
  submittedAt: string | null;
  finishedAt: string | null;
}

interface CadViewerInfo {
  url: string;
  format: string;
  filename: string;
}

interface SubmissionDetail {
  id: string;
  teamId: string;
  problemId: string;
  track: Track;
  filename: string;
  status: string;
  score: number | null;
  manualOverrideScore: number | null;
  resultSummary: Record<string, unknown> | null;
  errorMessage: string | null;
  stdoutUrl: string | null;
  stderrUrl: string | null;
  fileUrl: string | null;
  replayUrl: string | null;
  viewer: CadViewerInfo | null;
}

interface SimReplayFrame {
  t: number;
  pos: [number, number, number];
  orn?: number[];
}

interface SimReplayPayload {
  dt?: number;
  goal?: [number, number, number];
  frames?: SimReplayFrame[];
}

interface CaseResultRow {
  label: string;
  passed: boolean;
  hidden: boolean;
  message: string;
}

const POLL_FIRST_MS = 3000;
const POLL_MAX_MS = 60_000;
// Matches the server's limit on ids per request.
const POLL_MAX_IDS = 10;

function isActive(s: SubmissionRow): boolean {
  return s.status === "queued" || s.status === "running";
}

/** Merges fetched rows, returning `prev` itself when nothing changed. */
function mergeSubmissions(
  prev: SubmissionRow[],
  fetched: SubmissionRow[],
): SubmissionRow[] {
  const byId = new Map(fetched.map((s) => [s.id, s]));
  let changed = false;
  const merged = prev.map((old) => {
    const next = byId.get(old.id);
    byId.delete(old.id);
    if (!next) return old;
    if (
      next.status === old.status &&
      next.score === old.score &&
      next.finishedAt === old.finishedAt
    ) {
      return old;
    }
    changed = true;
    return next;
  });
  if (byId.size === 0) return changed ? merged : prev;
  return [...byId.values(), ...merged];
}

function defaultFilename(track: Track, exts: string[]): string {
  if (track === "opencv") return "solution.py";
  if (track === "micropython") return "main.py";
  if (track === "embedded_c") return "sketch.ino";
  if (track === "simulation") return "controller.py";
  return `model.${exts[0] ?? "stl"}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusPillClass(status: string): string {
  if (status === "graded") {
    return "border-accent/30 bg-accent/10 text-accent";
  }
  if (status === "running" || status === "queued") {
    return "border-amber-600/30 bg-amber-500/10 text-amber-800";
  }
  if (
    status === "failed" ||
    status === "error" ||
    status === "tle" ||
    status === "rle"
  ) {
    return "border-rose-600/30 bg-rose-500/10 text-rose-700";
  }
  return "border-line-strong bg-paper text-muted";
}

function parseCaseRows(
  summary: Record<string, unknown> | null,
): CaseResultRow[] {
  if (!summary) return [];
  const raw = Array.isArray(summary.cases)
    ? summary.cases
    : Array.isArray(summary.caseDetails)
      ? summary.caseDetails
      : [];
  const out: CaseResultRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = String(obj.id ?? obj.case ?? `case-${out.length + 1}`);
    out.push({
      label,
      passed: Boolean(obj.passed),
      hidden: Boolean(obj.hidden),
      message: String(obj.message ?? (obj.passed ? "passed" : "failed")),
    });
  }
  return out;
}

function SimReplayCanvas({ payload }: { payload: SimReplayPayload }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frames = useMemo(() => payload.frames ?? [], [payload.frames]);
  const maxIdx = Math.max(0, frames.length - 1);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const ms = Math.max(16, Math.round((payload.dt ?? 0.033) * 1000));
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => {
        if (prev >= maxIdx) {
          setPlaying(false);
          return maxIdx;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [playing, frames.length, maxIdx, payload.dt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || frames.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#15171a";
    ctx.fillRect(0, 0, w, h);

    const xs = frames.map((f) => f.pos[0]);
    const ys = frames.map((f) => f.pos[1]);
    if (payload.goal) {
      xs.push(payload.goal[0]);
      ys.push(payload.goal[1]);
    }
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const spanX = Math.max(1.0, Math.max(...xs) - Math.min(...xs) + 0.6);
    const spanY = Math.max(1.0, Math.max(...ys) - Math.min(...ys) + 0.6);
    const scale = Math.min((w - 40) / spanX, (h - 40) / spanY);
    const toX = (x: number) => w / 2 + (x - cx) * scale;
    const toY = (y: number) => h / 2 - (y - cy) * scale;

    ctx.strokeStyle = "#2b2e33";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, toY(0));
    ctx.lineTo(w, toY(0));
    ctx.moveTo(toX(0), 0);
    ctx.lineTo(toX(0), h);
    ctx.stroke();

    if (payload.goal) {
      const gx = toX(payload.goal[0]);
      const gy = toY(payload.goal[1]);
      ctx.strokeStyle = "#16a34a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gx, gy, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#4ade80";
      ctx.beginPath();
      ctx.arc(gx, gy, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const idx = Math.min(frameIdx, maxIdx);
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= idx; i++) {
      const p = frames[i].pos;
      if (i === 0) ctx.moveTo(toX(p[0]), toY(p[1]));
      else ctx.lineTo(toX(p[0]), toY(p[1]));
    }
    ctx.stroke();

    const cur = frames[idx].pos;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#16a34a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(cur[0]), toY(cur[1]), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }, [frames, frameIdx, maxIdx, payload.goal]);

  if (frames.length === 0) return null;
  const cur = frames[Math.min(frameIdx, maxIdx)];
  const goalErr = payload.goal
    ? Math.hypot(payload.goal[0] - cur.pos[0], payload.goal[1] - cur.pos[1])
    : null;

  return (
    <div className="space-y-3 rounded-xl border border-coal-line bg-coal p-4 text-paper">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-paper/75">
        <span>Simulation Replay (top-down XY)</span>
        <span>
          t={cur.t.toFixed(2)}s pos=({cur.pos[0].toFixed(2)},{" "}
          {cur.pos[1].toFixed(2)})
          {goalErr !== null ? ` err=${goalErr.toFixed(3)}m` : ""}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        width={480}
        height={240}
        className="w-full rounded-lg border border-coal-line"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (frameIdx >= maxIdx) setFrameIdx(0);
            setPlaying((v) => !v);
          }}
          className="rounded-full border border-white/25 px-3 py-1 font-mono text-[11px] text-paper hover:border-white/60"
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          min={0}
          max={maxIdx}
          value={Math.min(frameIdx, maxIdx)}
          onChange={(e) => {
            setPlaying(false);
            setFrameIdx(Number(e.target.value));
          }}
          className="flex-1 accent-[#16a34a]"
        />
      </div>
    </div>
  );
}

export function ProblemWorkspace({ problemId }: { problemId: string }) {
  const router = useRouter();
  const [problem, setProblem] = useState<PublicProblemDetail | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<"inline" | "file">("inline");
  const [filename, setFilename] = useState("solution.py");
  const [code, setCode] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [previewText, setPreviewText] = useState<{
    label: string;
    text: string;
  } | null>(null);
  const [simReplay, setSimReplay] = useState<SimReplayPayload | null>(null);

  /** Fetches the given submissions, or the team's whole recent list. */
  const fetchSubmissions = useCallback(
    async (ids?: string) => {
      const query = ids ? `?ids=${encodeURIComponent(ids)}` : "";
      const res = await fetch(`/api/submissions${query}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { submissions?: SubmissionRow[] };
      const rows = (data.submissions ?? []).filter(
        (s) => s.problemId === problemId,
      );
      setSubmissions((prev) => (ids ? mergeSubmissions(prev, rows) : rows));
    },
    [problemId, router],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [pRes, sRes] = await Promise.all([
          fetch(`/api/problems/${encodeURIComponent(problemId)}`, {
            cache: "no-store",
          }),
          fetch("/api/submissions", { cache: "no-store" }),
        ]);
        if (pRes.status === 401 || sRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (!pRes.ok) {
          const body = (await pRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(body.error ?? "Problem not found.");
        }
        const pBody = (await pRes.json()) as { problem: PublicProblemDetail };
        const p = pBody.problem;
        const sData = sRes.ok
          ? ((await sRes.json()) as { submissions?: SubmissionRow[] })
          : { submissions: [] };

        if (!cancelled) {
          setProblem(p);
          const allowInline =
            p.track !== "cad" && p.inputModes.includes("inline");
          setMode(allowInline ? "inline" : "file");
          setFilename(defaultFilename(p.track, p.allowedExtensions));
          setCode(p.starterCode ?? "");
          setSubmissions(
            (sData.submissions ?? []).filter((s) => s.problemId === problemId),
          );
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load problem.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [problemId, router]);

  const activeIds = useMemo(
    () =>
      submissions
        .filter(isActive)
        .slice(0, POLL_MAX_IDS)
        .map((s) => s.id)
        .join(","),
    [submissions],
  );

  // Every poll costs Firestore reads, so check less often the longer a job
  // takes and stop while the tab is in the background.
  useEffect(() => {
    if (!activeIds) return;
    let stopped = false;
    let polling = false;
    let delay = POLL_FIRST_MS;
    let timer: number | null = null;

    function schedule() {
      timer = window.setTimeout(() => void poll(), delay);
      delay = Math.min(delay * 1.5, POLL_MAX_MS);
    }
    async function poll() {
      timer = null;
      if (document.hidden) return;
      polling = true;
      try {
        await fetchSubmissions(activeIds);
      } catch {
        // Network error: the next poll retries.
      } finally {
        polling = false;
      }
      if (!stopped) schedule();
    }
    function onVisibilityChange() {
      if (!document.hidden && timer === null && !polling) void poll();
    }

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [activeIds, fetchSubmissions]);

  useEffect(() => {
    if (cooldownUntil <= nowMs) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil, nowMs]);

  useEffect(() => {
    if (!selectedSubId) return;
    let cancelled = false;
    async function loadDetail() {
      const res = await fetch(
        `/api/submissions/${encodeURIComponent(selectedSubId!)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const d = (await res.json()) as SubmissionDetail;
      if (!cancelled) {
        setDetail(d);
      }
    }
    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedSubId, submissions]);

  const inlineBytes = useMemo(
    () => new TextEncoder().encode(code).length,
    [code],
  );
  const cooldownLeft = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));

  async function handleInlineSubmit() {
    if (!problem) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    if (!code.trim()) {
      setSubmitError("Code cannot be empty.");
      return;
    }
    if (inlineBytes > problem.maxInlineBytes) {
      setSubmitError(
        `Code exceeds ${formatBytes(problem.maxInlineBytes)} limit.`,
      );
      return;
    }

    setSubmitting(true);
    setSubmitStage("Queuing submission...");
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problemId: problem.id, filename, code }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
      };
      if (res.status === 429) {
        const retryHeader = Number(res.headers.get("Retry-After"));
        const waitSec =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? retryHeader
            : problem.cooldownSec;
        const now = Date.now();
        setNowMs(now);
        setCooldownUntil(now + waitSec * 1000);
        throw new Error(body.error ?? `Cooldown active. Wait ${waitSec}s.`);
      }
      if (!res.ok) throw new Error(body.error ?? "Submission failed.");

      const now = Date.now();
      setNowMs(now);
      setCooldownUntil(now + problem.cooldownSec * 1000);
      setSubmitSuccess(`Queued submission ${body.id ?? ""}`);
      if (body.id) {
        setSelectedSubId(body.id);
        setPreviewText(null);
        setSimReplay(null);
        await fetchSubmissions(body.id);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
      setSubmitStage(null);
    }
  }

  async function handleFileSubmit() {
    if (!problem) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    if (!selectedFile) {
      setSubmitError("Choose a file first.");
      return;
    }
    const ext = selectedFile.name.split(".").pop()?.toLowerCase() ?? "";
    if (!problem.allowedExtensions.includes(ext)) {
      setSubmitError(`Extension .${ext} is not allowed.`);
      return;
    }
    if (selectedFile.size <= 0 || selectedFile.size > problem.maxFileBytes) {
      setSubmitError(
        `File must be between 1 B and ${formatBytes(problem.maxFileBytes)}.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      setSubmitStage("Requesting signed upload URL...");
      const upRes = await fetch("/api/submissions/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId: problem.id,
          filename: selectedFile.name,
          sizeBytes: selectedFile.size,
        }),
      });
      const upData = (await upRes.json().catch(() => ({}))) as {
        submissionId?: string;
        signedUrl?: string;
        error?: string;
      };
      if (!upRes.ok || !upData.signedUrl || !upData.submissionId) {
        throw new Error(upData.error ?? "Could not obtain upload URL.");
      }

      setSubmitStage("Uploading file to storage...");
      const putRes = await fetch(upData.signedUrl, {
        method: "PUT",
        body: selectedFile,
      });
      if (!putRes.ok) {
        throw new Error(`Storage upload failed (HTTP ${putRes.status}).`);
      }

      setSubmitStage("Finalizing & queuing...");
      const finRes = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId: upData.submissionId }),
      });
      const finData = (await finRes.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
      };
      if (finRes.status === 429) {
        const retryHeader = Number(finRes.headers.get("Retry-After"));
        const waitSec =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? retryHeader
            : problem.cooldownSec;
        const now = Date.now();
        setNowMs(now);
        setCooldownUntil(now + waitSec * 1000);
        throw new Error(finData.error ?? `Cooldown active. Wait ${waitSec}s.`);
      }
      if (!finRes.ok) {
        throw new Error(finData.error ?? "Failed to finalize submission.");
      }

      const now = Date.now();
      setNowMs(now);
      setCooldownUntil(now + problem.cooldownSec * 1000);
      setSubmitSuccess(
        `Queued submission ${finData.id ?? upData.submissionId}`,
      );
      const submissionId = finData.id ?? upData.submissionId;
      setSelectedSubId(submissionId);
      setPreviewText(null);
      setSimReplay(null);
      setSelectedFile(null);
      await fetchSubmissions(submissionId);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setSubmitting(false);
      setSubmitStage(null);
    }
  }

  async function inspectLink(label: string, url: string) {
    setPreviewText(null);
    setSimReplay(null);
    const res = await fetch(url);
    if (!res.ok) {
      setPreviewText({
        label,
        text: `Failed to fetch ${label} (HTTP ${res.status}).`,
      });
      return;
    }
    const text = await res.text();
    if (label === "replay.json") {
      try {
        setSimReplay(JSON.parse(text) as SimReplayPayload);
        return;
      } catch {
        // fall through to raw text
      }
    }
    setPreviewText({ label, text: text.slice(0, 20000) || "(empty)" });
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 text-sm text-muted">
        Loading problem workspace...
      </div>
    );
  }
  if (error || !problem) {
    return (
      <div className="space-y-4">
        <Link href="/problems" className={ghostBtn}>
          ← Back to problems
        </Link>
        <div className="rounded-2xl border border-rose-600/30 bg-rose-500/10 p-6 text-sm text-rose-800">
          {error ?? "Problem not found."}
        </div>
      </div>
    );
  }

  const allowInline =
    problem.track !== "cad" && problem.inputModes.includes("inline");
  const allowFile = problem.inputModes.includes("file");
  const caseRows = parseCaseRows(detail?.resultSummary ?? null);
  const effectiveScore = detail
    ? (detail.manualOverrideScore ?? detail.score)
    : null;

  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line pb-6">
        <Link
          href="/problems"
          className="inline-block font-mono text-xs uppercase tracking-wider text-muted hover:text-ink"
        >
          ← Back to problems
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
            {problem.title}
          </h1>
          <span className="rounded-full border border-line-strong bg-surface px-3 py-0.5 font-mono text-xs font-medium text-ink-soft">
            {problem.track}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted">
          <span>Max score: {problem.maxScore}</span>
          <span>Time: {problem.timeLimitSec}s</span>
          <span>Memory: {problem.memoryLimitMb} MB</span>
          <span>CPU: {problem.cpuLimit}</span>
          <span>Cooldown: {problem.cooldownSec}s</span>
          <span>
            Allowed: {problem.allowedExtensions.map((e) => `.${e}`).join(", ")}
          </span>
        </div>
      </header>

      <section className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Problem Statement
        </h2>
        <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink-soft">
          {problem.description || "No description provided yet."}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {allowInline && (
              <button
                type="button"
                onClick={() => setMode("inline")}
                className={`btn rounded-full border px-4 py-2 font-display text-xs font-bold ${
                  mode === "inline"
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-paper text-ink-soft hover:border-ink"
                }`}
              >
                Inline Code
              </button>
            )}
            {allowFile && (
              <button
                type="button"
                onClick={() => setMode("file")}
                className={`btn rounded-full border px-4 py-2 font-display text-xs font-bold ${
                  mode === "file"
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-paper text-ink-soft hover:border-ink"
                }`}
              >
                File Upload
              </button>
            )}
          </div>
          {cooldownLeft > 0 && (
            <span className="rounded-full border border-amber-600/30 bg-amber-500/10 px-3 py-1 font-mono text-xs text-amber-800">
              Cooldown: {cooldownLeft}s
            </span>
          )}
        </div>

        {mode === "inline" && allowInline ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-muted">
                Filename
                <input
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  className="ml-2 rounded-lg border border-line-strong bg-paper px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <span
                className={`ml-auto font-mono text-xs ${
                  inlineBytes > problem.maxInlineBytes
                    ? "text-rose-700"
                    : "text-faint"
                }`}
              >
                {formatBytes(inlineBytes)} /{" "}
                {formatBytes(problem.maxInlineBytes)}
              </span>
            </div>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Tab") {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  setCode(`${code.slice(0, start)}    ${code.slice(end)}`);
                  window.requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 4;
                  });
                }
              }}
              spellCheck={false}
              rows={16}
              className="w-full rounded-xl border border-coal-line bg-coal p-4 font-mono text-xs leading-relaxed text-paper outline-none focus:border-accent"
            />
            <button
              type="button"
              disabled={submitting || cooldownLeft > 0}
              onClick={() => void handleInlineSubmit()}
              className={`${accentBtn} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {submitting ? (submitStage ?? "Submitting...") : "Submit Code"}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-paper p-8 text-center transition hover:border-accent">
              <span className="font-display text-sm font-bold text-ink">
                {selectedFile
                  ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                  : "Click to choose a submission file"}
              </span>
              <span className="mt-1 font-mono text-xs text-muted">
                Allowed:{" "}
                {problem.allowedExtensions.map((e) => `.${e}`).join(", ")} · Max{" "}
                {formatBytes(problem.maxFileBytes)}
              </span>
              <input
                type="file"
                accept={problem.allowedExtensions.map((e) => `.${e}`).join(",")}
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
            <button
              type="button"
              disabled={submitting || !selectedFile || cooldownLeft > 0}
              onClick={() => void handleFileSubmit()}
              className={`${accentBtn} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {submitting ? (submitStage ?? "Uploading...") : "Upload & Submit"}
            </button>
          </div>
        )}

        {submitError && (
          <div className="rounded-xl border border-rose-600/30 bg-rose-500/10 p-3 text-xs text-rose-800">
            {submitError}
          </div>
        )}
        {submitSuccess && (
          <div className="rounded-xl border border-accent/30 bg-accent/10 p-3 text-xs text-accent">
            {submitSuccess}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-ink">
            Your Submissions
          </h2>
          <button
            type="button"
            onClick={() => void fetchSubmissions()}
            className="btn rounded-full border border-line-strong bg-surface px-4 py-1.5 font-display text-xs font-bold text-ink hover:border-ink"
          >
            Refresh
          </button>
        </div>

        {submissions.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
            No submissions for this problem yet.
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-paper font-mono text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-3 py-3">File</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Score</th>
                    <th className="px-3 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {submissions.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => {
                        setSelectedSubId(s.id);
                        setPreviewText(null);
                        setSimReplay(null);
                      }}
                      className={`cursor-pointer hover:bg-paper ${
                        selectedSubId === s.id ? "bg-accent/5" : ""
                      }`}
                    >
                      <td className="px-3 py-3 font-mono text-ink">
                        {s.filename}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] ${statusPillClass(
                            s.status,
                          )}`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-ink">
                        {s.score === null ? "-" : s.score}
                      </td>
                      <td className="px-3 py-3 text-muted">
                        {s.submittedAt
                          ? new Date(s.submittedAt).toLocaleTimeString()
                          : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-4 rounded-2xl border border-line bg-surface p-5">
              {!detail ? (
                <div className="text-xs text-muted">
                  Select a submission row to inspect test checks, logs, and
                  artifacts.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-muted">
                      {detail.id}
                    </span>
                    <span className="font-mono text-xs font-semibold text-ink">
                      {detail.status} · Score:{" "}
                      <span className="text-accent">
                        {effectiveScore ?? "-"}
                      </span>
                      {detail.manualOverrideScore !== null &&
                        detail.score !== null && (
                          <span className="ml-1 text-faint">
                            (raw {detail.score})
                          </span>
                        )}
                    </span>
                  </div>

                  {detail.errorMessage && (
                    <div className="rounded-xl border border-rose-600/30 bg-rose-500/10 p-3 text-xs text-rose-800">
                      {detail.errorMessage}
                    </div>
                  )}

                  {detail.viewer && (
                    <div className="rounded-xl border border-line bg-paper p-3 text-xs text-ink-soft">
                      <div className="font-medium text-ink">
                        CAD File: {detail.viewer.filename} (
                        {detail.viewer.format.toUpperCase()})
                      </div>
                      <a
                        href={detail.viewer.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-block font-mono text-[11px] text-accent hover:underline"
                      >
                        Download mesh ↗
                      </a>
                    </div>
                  )}

                  {caseRows.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-line">
                      <table className="w-full text-left text-[11px]">
                        <thead className="border-b border-line bg-paper font-mono uppercase text-muted">
                          <tr>
                            <th className="px-3 py-2">Check</th>
                            <th className="px-3 py-2">Result</th>
                            <th className="px-3 py-2">Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {caseRows.map((c) => (
                            <tr key={c.label}>
                              <td className="px-3 py-2 font-mono text-ink">
                                {c.label}
                              </td>
                              <td
                                className={`px-3 py-2 font-mono font-semibold ${
                                  c.passed ? "text-accent" : "text-rose-700"
                                }`}
                              >
                                {c.passed ? "PASS" : "FAIL"}
                              </td>
                              <td className="px-3 py-2 font-mono text-muted">
                                {c.message}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {detail.stdoutUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void inspectLink("stdout.log", detail.stdoutUrl!)
                        }
                        className="rounded-full border border-line-strong bg-paper px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                      >
                        Preview stdout
                      </button>
                    )}
                    {detail.stderrUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void inspectLink("stderr.log", detail.stderrUrl!)
                        }
                        className="rounded-full border border-line-strong bg-paper px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                      >
                        Preview stderr
                      </button>
                    )}
                    {detail.replayUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void inspectLink("replay.json", detail.replayUrl!)
                        }
                        className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-[11px] text-accent hover:border-accent"
                      >
                        Load Replay
                      </button>
                    )}
                    {detail.fileUrl && (
                      <a
                        href={detail.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-line-strong bg-paper px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                      >
                        Download file ↗
                      </a>
                    )}
                  </div>

                  {simReplay && <SimReplayCanvas payload={simReplay} />}

                  {previewText && (
                    <div className="space-y-1">
                      <div className="font-mono text-[11px] text-muted">
                        {previewText.label}
                      </div>
                      <pre className="max-h-60 overflow-auto rounded-xl border border-coal-line bg-coal p-3 font-mono text-[11px] text-paper">
                        {previewText.text}
                      </pre>
                    </div>
                  )}

                  {detail.resultSummary && (
                    <details className="rounded-xl border border-line bg-paper p-3">
                      <summary className="cursor-pointer font-mono text-[11px] text-muted">
                        Raw result.json
                      </summary>
                      <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-coal p-3 font-mono text-[11px] text-paper">
                        {JSON.stringify(detail.resultSummary, null, 2)}
                      </pre>
                    </details>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
