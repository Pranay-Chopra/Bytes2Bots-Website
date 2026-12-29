"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { ghostBtn } from "@/components/styles";

interface AdminSubmission {
  id: string;
  teamId: string;
  problemId: string;
  track: string;
  filename: string;
  fileExt: string;
  status: string;
  attempts: number;
  workerId: string | null;
  score: number | null;
  manualOverrideScore: number | null;
  resultSummary: Record<string, unknown> | null;
  errorMessage: string | null;
  submittedAt: string | null;
  finishedAt: string | null;
}

interface SubmissionInspect {
  stdoutUrl: string | null;
  stderrUrl: string | null;
  fileUrl: string | null;
  replayUrl: string | null;
  inlineCode?: string | null;
}

interface FilterValues {
  problemId: string;
  teamId: string;
  track: string;
  status: string;
}

const IST_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return `${IST_FORMATTER.format(new Date(ms))} IST`;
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

function buildQuery(f: FilterValues): string {
  const qs = new URLSearchParams({ limit: "100" });
  if (f.problemId.trim()) qs.set("problemId", f.problemId.trim());
  if (f.teamId.trim()) qs.set("teamId", f.teamId.trim());
  if (f.track) qs.set("track", f.track);
  if (f.status) qs.set("status", f.status);
  return qs.toString();
}

export function AdminSubmissionsTab() {
  const [rows, setRows] = useState<AdminSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [draft, setDraft] = useState<FilterValues>({
    problemId: "",
    teamId: "",
    track: "",
    status: "",
  });
  const [applied, setApplied] = useState<FilterValues>({
    problemId: "",
    teamId: "",
    track: "",
    status: "",
  });

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inspectMap, setInspectMap] = useState<
    Record<string, SubmissionInspect>
  >({});
  const [inspectBusyId, setInspectBusyId] = useState<string | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<AdminSubmission | null>(
    null,
  );
  const [overrideScore, setOverrideScore] = useState("");
  const [overrideNote, setOverrideNote] = useState("");
  const [acting, setActing] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/admin/submissions?${buildQuery(applied)}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      submissions?: AdminSubmission[];
      error?: string;
    } | null;
    if (!res.ok) {
      setError(
        body?.error ?? `Failed to load submissions (HTTP ${res.status}).`,
      );
      setLoading(false);
      return;
    }
    setRows(body?.submissions ?? []);
    setError(null);
    setLoading(false);
  }, [applied]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch(
          `/api/admin/submissions?${buildQuery(applied)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
          },
        );
        const body = (await res.json().catch(() => null)) as {
          submissions?: AdminSubmission[];
          error?: string;
        } | null;
        if (cancelled) return;
        if (!res.ok) {
          setError(
            body?.error ?? `Failed to load submissions (HTTP ${res.status}).`,
          );
          return;
        }
        setRows(body?.submissions ?? []);
        setError(null);
      } catch {
        if (!cancelled) setError("Network error while loading submissions.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [applied]);

  function handleApplyFilters(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setApplied({ ...draft });
  }

  async function loadDetails(subId: string) {
    setInspectBusyId(subId);
    setError(null);
    try {
      const res = await fetch(`/api/submissions/${encodeURIComponent(subId)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as
        (SubmissionInspect & { error?: string }) | null;
      if (!res.ok || !body) {
        throw new Error(
          body?.error ?? `Failed to inspect submission (HTTP ${res.status}).`,
        );
      }
      setInspectMap((prev) => ({
        ...prev,
        [subId]: {
          stdoutUrl: body.stdoutUrl ?? null,
          stderrUrl: body.stderrUrl ?? null,
          fileUrl: body.fileUrl ?? null,
          replayUrl: body.replayUrl ?? null,
          inlineCode: body.inlineCode ?? null,
        },
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to inspect submission.",
      );
    } finally {
      setInspectBusyId(null);
    }
  }

  async function handleRerun(id: string) {
    setActing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/submissions/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rerun" }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) throw new Error(body?.error ?? "Rerun failed.");
      setNotice(`Re-queued submission ${id}.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rerun failed.");
    } finally {
      setActing(false);
    }
  }

  async function handleOverrideSubmit(event: FormEvent) {
    event.preventDefault();
    if (!overrideTarget) return;
    setActing(true);
    setError(null);
    setNotice(null);
    try {
      const scoreNum = Number(overrideScore);
      if (!Number.isFinite(scoreNum)) {
        throw new Error("Enter a valid numeric score.");
      }
      const res = await fetch(
        `/api/admin/submissions/${encodeURIComponent(overrideTarget.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "override",
            score: scoreNum,
            note: overrideNote.trim(),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) throw new Error(body?.error ?? "Override failed.");
      setNotice(`Overrode ${overrideTarget.id} to ${scoreNum}.`);
      setOverrideTarget(null);
      setOverrideScore("");
      setOverrideNote("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Override failed.");
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">
            Submissions
          </h2>
          <p className="text-sm text-muted">
            Filter team runs, inspect logs and artifacts, trigger reruns, or
            apply manual judge score overrides.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className={ghostBtn}
        >
          Refresh
        </button>
      </div>

      <form
        onSubmit={handleApplyFilters}
        className="flex flex-wrap items-end gap-2.5 rounded-2xl border border-line bg-surface p-4"
      >
        <input
          value={draft.problemId}
          onChange={(e) => setDraft({ ...draft, problemId: e.target.value })}
          placeholder="problemId"
          className="rounded-xl border border-line-strong bg-paper px-3 py-2 font-mono text-xs text-ink"
        />
        <input
          value={draft.teamId}
          onChange={(e) => setDraft({ ...draft, teamId: e.target.value })}
          placeholder="teamId"
          className="rounded-xl border border-line-strong bg-paper px-3 py-2 font-mono text-xs text-ink"
        />
        <select
          value={draft.track}
          onChange={(e) => setDraft({ ...draft, track: e.target.value })}
          className="rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
        >
          <option value="">All tracks</option>
          <option value="opencv">opencv</option>
          <option value="micropython">micropython</option>
          <option value="embedded_c">embedded_c</option>
          <option value="simulation">simulation</option>
          <option value="cad">cad</option>
        </select>
        <select
          value={draft.status}
          onChange={(e) => setDraft({ ...draft, status: e.target.value })}
          className="rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
        >
          <option value="">All statuses</option>
          <option value="awaiting_upload">awaiting_upload</option>
          <option value="queued">queued</option>
          <option value="running">running</option>
          <option value="graded">graded</option>
          <option value="failed">failed</option>
          <option value="error">error</option>
          <option value="tle">tle</option>
          <option value="rle">rle</option>
        </select>
        <button
          type="submit"
          className="btn rounded-full border border-accent bg-accent px-4 py-2 font-display text-xs font-bold text-on-accent"
        >
          Apply Filters
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-rose-600/30 bg-rose-500/10 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-accent/30 bg-accent/10 p-4 text-sm text-accent">
          {notice}
        </div>
      )}

      {overrideTarget && (
        <form
          onSubmit={(e) => void handleOverrideSubmit(e)}
          className="space-y-3 rounded-2xl border border-amber-600/30 bg-amber-500/10 p-4"
        >
          <div className="text-xs font-medium text-amber-900">
            Manual Override —{" "}
            <span className="font-mono">{overrideTarget.id}</span> (raw:{" "}
            {overrideTarget.score ?? "null"})
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={overrideScore}
              onChange={(e) => setOverrideScore(e.target.value)}
              placeholder="Score"
              className="w-28 rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs text-ink"
            />
            <input
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder="Reason / judge note"
              className="min-w-[220px] flex-1 rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs text-ink"
            />
            <button
              type="submit"
              disabled={acting}
              className="rounded-full bg-amber-600 px-4 py-2 font-display text-xs font-bold text-white disabled:opacity-50"
            >
              Apply Override
            </button>
            <button
              type="button"
              onClick={() => setOverrideTarget(null)}
              className="rounded-full border border-line-strong bg-surface px-4 py-2 font-display text-xs font-bold text-ink"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[840px] border-collapse text-left text-xs">
          <thead className="border-b border-line bg-paper font-mono text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3">Submission</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Problem</th>
              <th className="px-4 py-3">Track</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Raw / Override</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Loading submissions...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No submissions match these filters.
                </td>
              </tr>
            ) : (
              rows.map((s) => {
                const detail = inspectMap[s.id];
                return (
                  <Fragment key={s.id}>
                    <tr className="hover:bg-paper/60">
                      <td className="px-4 py-3 font-mono text-ink">
                        {s.id.slice(0, 8)}…
                        <div className="text-[11px] text-faint">
                          {s.filename}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-ink-soft">
                        {s.teamId}
                      </td>
                      <td className="px-4 py-3 font-mono text-ink">
                        {s.problemId}
                      </td>
                      <td className="px-4 py-3 font-mono text-ink-soft">
                        {s.track}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] ${statusPillClass(
                            s.status,
                          )}`}
                        >
                          {s.status}
                        </span>
                        <span className="ml-1 font-mono text-[10px] text-faint">
                          ({s.attempts})
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-ink">
                        {s.score ?? "—"}
                        {s.manualOverrideScore !== null && (
                          <span className="ml-1 text-amber-800">
                            → {s.manualOverrideScore}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(expandedId === s.id ? null : s.id)
                          }
                          className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-ink"
                        >
                          {expandedId === s.id ? "Hide" : "Info"}
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void handleRerun(s.id)}
                          className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[11px] font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
                        >
                          Rerun
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideTarget(s);
                            setOverrideScore(
                              String(s.manualOverrideScore ?? s.score ?? ""),
                            );
                            setOverrideNote("");
                          }}
                          className="rounded-full border border-amber-600/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-500/20"
                        >
                          Override
                        </button>
                      </td>
                    </tr>
                    {expandedId === s.id && (
                      <tr className="bg-paper/70">
                        <td colSpan={7} className="space-y-3 px-4 py-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-muted">
                              ID: {s.id} · Worker: {s.workerId ?? "—"} ·
                              Submitted: {formatTimestamp(s.submittedAt)} ·
                              Finished: {formatTimestamp(s.finishedAt)}
                            </span>
                            <button
                              type="button"
                              disabled={inspectBusyId === s.id}
                              onClick={() => void loadDetails(s.id)}
                              className="rounded-full border border-line-strong bg-surface px-3 py-1 font-mono text-[11px] text-ink hover:border-ink disabled:opacity-50"
                            >
                              {inspectBusyId === s.id
                                ? "Loading..."
                                : "Load logs & code"}
                            </button>
                          </div>

                          {s.errorMessage && (
                            <div className="rounded-xl border border-rose-600/30 bg-rose-500/10 p-2.5 text-xs text-rose-800">
                              {s.errorMessage}
                            </div>
                          )}

                          {detail && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-2">
                                {detail.stdoutUrl && (
                                  <a
                                    href={detail.stdoutUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded-full border border-line-strong bg-surface px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                                  >
                                    stdout.log ↗
                                  </a>
                                )}
                                {detail.stderrUrl && (
                                  <a
                                    href={detail.stderrUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded-full border border-line-strong bg-surface px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                                  >
                                    stderr.log ↗
                                  </a>
                                )}
                                {detail.fileUrl && (
                                  <a
                                    href={detail.fileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded-full border border-line-strong bg-surface px-3 py-1 font-mono text-[11px] text-ink hover:border-ink"
                                  >
                                    Submitted file ↗
                                  </a>
                                )}
                                {detail.replayUrl && (
                                  <a
                                    href={detail.replayUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-[11px] text-accent hover:border-accent"
                                  >
                                    replay.json ↗
                                  </a>
                                )}
                              </div>
                              {detail.inlineCode && (
                                <pre className="max-h-56 overflow-auto rounded-xl border border-coal-line bg-coal p-3 font-mono text-[11px] text-paper">
                                  {detail.inlineCode}
                                </pre>
                              )}
                            </div>
                          )}

                          <pre className="max-h-56 overflow-auto rounded-xl border border-coal-line bg-coal p-3 font-mono text-[11px] text-paper">
                            {JSON.stringify(s.resultSummary ?? {}, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
