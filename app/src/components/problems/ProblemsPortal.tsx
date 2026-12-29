"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ghostBtn } from "@/components/styles";

type Track = "opencv" | "micropython" | "embedded_c" | "simulation" | "cad";

interface PublicProblemItem {
  id: string;
  title: string;
  track: Track;
  description: string;
  inputModes: ("inline" | "file")[];
  allowedExtensions: string[];
  maxFileBytes: number;
  timeLimitSec: number;
  cooldownSec: number;
  maxScore: number;
  opensAt: string | null;
  closesAt: string | null;
  isPublished: boolean;
}

interface SubmissionItem {
  id: string;
  problemId: string;
  track: Track;
  filename: string;
  status: string;
  score: number | null;
  submittedAt: string | null;
}

const TRACK_LABELS: Record<Track, string> = {
  opencv: "OpenCV",
  micropython: "MicroPython",
  embedded_c: "Embedded C",
  simulation: "Simulation",
  cad: "CAD",
};

const ALL_TRACKS: Track[] = [
  "opencv",
  "micropython",
  "embedded_c",
  "simulation",
  "cad",
];

function getWindowState(
  p: PublicProblemItem,
  nowMs: number,
): "open" | "upcoming" | "closed" {
  if (p.opensAt && nowMs < Date.parse(p.opensAt)) return "upcoming";
  if (p.closesAt && nowMs > Date.parse(p.closesAt)) return "closed";
  return "open";
}

function formatDate(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString();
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

export function ProblemsPortal() {
  const router = useRouter();
  const [problems, setProblems] = useState<PublicProblemItem[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [selectedTrack, setSelectedTrack] = useState<Track | "all">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [pRes, sRes] = await Promise.all([
          fetch("/api/problems", { cache: "no-store" }),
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
          throw new Error(body.error ?? "Failed to load problems.");
        }
        const pData = (await pRes.json()) as {
          problems?: PublicProblemItem[];
        };
        const sData = sRes.ok
          ? ((await sRes.json()) as { submissions?: SubmissionItem[] })
          : { submissions: [] };
        if (!cancelled) {
          setProblems(pData.problems ?? []);
          setSubmissions(sData.submissions ?? []);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load portal.",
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
  }, [router]);

  const bestByProblem = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of submissions) {
      if (typeof s.score === "number") {
        const prev = map.get(s.problemId);
        if (prev === undefined || s.score > prev) {
          map.set(s.problemId, s.score);
        }
      }
    }
    return map;
  }, [submissions]);

  const filtered = useMemo(() => {
    if (selectedTrack === "all") return problems;
    return problems.filter((p) => p.track === selectedTrack);
  }, [problems, selectedTrack]);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-wider text-muted">
            <Link href="/" className="hover:text-ink">
              Bytes2Bots
            </Link>
            <span>/</span>
            <span className="text-ink">Problems</span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            Challenges &amp; Submissions
          </h1>
          <p className="max-w-2xl text-sm text-muted">
            Pick a track challenge to submit code or CAD files, track grading
            status, and inspect logs or replays.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/leaderboard" className={ghostBtn}>
            Leaderboard
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedTrack("all")}
          className={`btn rounded-full border px-4 py-2 font-display text-xs font-bold ${
            selectedTrack === "all"
              ? "border-accent bg-accent text-on-accent"
              : "border-line-strong bg-surface text-ink-soft hover:border-ink"
          }`}
        >
          All ({problems.length})
        </button>
        {ALL_TRACKS.map((t) => {
          const count = problems.filter((p) => p.track === t).length;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setSelectedTrack(t)}
              className={`btn rounded-full border px-4 py-2 font-display text-xs font-bold ${
                selectedTrack === t
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line-strong bg-surface text-ink-soft hover:border-ink"
              }`}
            >
              {TRACK_LABELS[t]} ({count})
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-600/30 bg-rose-500/10 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-sm text-muted">
          Loading published problems...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
          No published problems match this track filter yet.
        </div>
      ) : (
        <section className="grid gap-5 md:grid-cols-2">
          {filtered.map((p) => {
            const win = getWindowState(p, nowMs);
            const best = bestByProblem.get(p.id);
            return (
              <Link
                key={p.id}
                href={`/problems/${encodeURIComponent(p.id)}`}
                className="card-lift group flex flex-col justify-between rounded-2xl border border-line bg-surface p-6"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-line-strong bg-paper px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink-soft">
                      {TRACK_LABELS[p.track]}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] uppercase ${
                        win === "open"
                          ? "border-accent/30 bg-accent/10 text-accent"
                          : win === "upcoming"
                            ? "border-amber-600/30 bg-amber-500/10 text-amber-800"
                            : "border-line-strong bg-paper text-muted"
                      }`}
                    >
                      {win}
                    </span>
                    {best !== undefined && (
                      <span className="ml-auto font-mono text-xs font-semibold text-accent">
                        Best {best}/{p.maxScore}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-ink group-hover:text-accent">
                    {p.title}
                  </h2>
                  <p className="mt-1.5 line-clamp-2 text-sm text-muted">
                    {p.description ||
                      "Open the problem workspace to view details and submit."}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 font-mono text-[11px] text-faint">
                  <span>{p.inputModes.join(" / ")}</span>
                  <span>
                    {p.allowedExtensions.map((e) => `.${e}`).join(", ")}
                  </span>
                  <span>{p.timeLimitSec}s limit</span>
                  <span>{p.maxScore} pts</span>
                  {p.closesAt && (
                    <span className="ml-auto">
                      Closes {formatDate(p.closesAt)}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">
          Recent Submissions
        </h2>
        {submissions.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
            No submissions yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="border-b border-line bg-paper font-mono text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Problem</th>
                  <th className="px-4 py-3">Track</th>
                  <th className="px-4 py-3">File</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Score</th>
                  <th className="px-4 py-3">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {submissions.slice(0, 15).map((s) => (
                  <tr key={s.id} className="hover:bg-paper/60">
                    <td className="px-4 py-3">
                      <Link
                        href={`/problems/${encodeURIComponent(s.problemId)}`}
                        className="font-medium text-accent hover:underline"
                      >
                        {s.problemId}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {TRACK_LABELS[s.track] ?? s.track}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-soft">
                      {s.filename}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${statusPillClass(
                          s.status,
                        )}`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink">
                      {s.score === null ? "-" : s.score}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {formatDate(s.submittedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
