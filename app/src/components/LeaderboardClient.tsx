"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { rankTeams } from "@/lib/leaderboard/rank";
import type {
  LeaderboardFilter,
  LeaderboardMemberEntry,
  LeaderboardResponse,
  LeaderboardTeamDetailResponse,
} from "@/lib/leaderboard/types";

const FILTER_OPTIONS: ReadonlyArray<{
  value: LeaderboardFilter;
  label: string;
}> = [
  { value: "ALL", label: "Combined" },
  { value: "EAS", label: "Easy (EAS)" },
  { value: "MED", label: "Medium (MED)" },
  { value: "HRD", label: "Hard (HRD)" },
];

const DIFFICULTY_LABELS: Record<string, string> = {
  EAS: "Easy",
  MED: "Medium",
  HRD: "Hard",
};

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

type Props = {
  initialData: LeaderboardResponse;
  isAdmin: boolean;
  isSuperAdmin: boolean;
};

export function LeaderboardClient({
  initialData,
  isAdmin,
  isSuperAdmin,
}: Props) {
  const [data, setData] = useState<LeaderboardResponse>(initialData);
  const [difficulty, setDifficulty] = useState<LeaderboardFilter>(
    initialData.difficulty,
  );
  const [viewLive, setViewLive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [memberCache, setMemberCache] = useState<
    Record<string, LeaderboardMemberEntry[]>
  >({});
  const [memberLoadingId, setMemberLoadingId] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  // Filtering here instead of refetching keeps filter clicks free of reads.
  const entries = useMemo(
    () =>
      difficulty === "ALL"
        ? data.entries
        : rankTeams(data.entries.filter((e) => e.difficulty === difficulty)),
    [data.entries, difficulty],
  );
  const reqIdRef = useRef(0);
  const memberReqIdRef = useRef(0);

  async function loadLeaderboard(nextViewLive: boolean) {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    setExpandedTeamId(null);
    setMemberCache({});
    setMemberError(null);

    const params = new URLSearchParams({ difficulty: "ALL" });
    if (isAdmin && nextViewLive) params.set("view", "live");

    try {
      const res = await fetch(`/api/leaderboard?${params.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as
        (LeaderboardResponse & { error?: string }) | null;
      if (reqId !== reqIdRef.current) return;
      if (!res.ok || !json || !Array.isArray(json.entries)) {
        setError(json?.error ?? "Unable to load leaderboard.");
        return;
      }
      setData(json);
      setViewLive(nextViewLive);
    } catch {
      if (reqId !== reqIdRef.current) return;
      setError("Network error while loading leaderboard.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }

  async function updateConfig(patch: { frozen?: boolean; hidden?: boolean }) {
    if (!isSuperAdmin || configBusy) return;
    setConfigBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/leaderboard/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(patch),
      });
      const json = (await res.json().catch(() => null)) as {
        config?: LeaderboardResponse["config"];
        error?: string;
      } | null;
      const nextConfig = json?.config;
      if (!res.ok || !nextConfig) {
        setError(json?.error ?? "Failed to update leaderboard settings.");
        return;
      }

      if ("frozen" in patch) {
        await loadLeaderboard(false);
      } else {
        setData((prev) => ({ ...prev, config: nextConfig }));
      }
    } catch {
      setError("Network error while updating settings.");
    } finally {
      setConfigBusy(false);
    }
  }

  async function toggleTeam(teamId: string) {
    if (!isAdmin || !teamId) return;
    if (expandedTeamId === teamId) {
      setExpandedTeamId(null);
      setMemberError(null);
      return;
    }

    setExpandedTeamId(teamId);
    setMemberError(null);
    if (memberCache[teamId]) return;

    const reqId = ++memberReqIdRef.current;
    setMemberLoadingId(teamId);
    const query = data.config.frozen && viewLive ? "?view=live" : "";

    try {
      const res = await fetch(
        `/api/leaderboard/${encodeURIComponent(teamId)}${query}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );
      const json = (await res.json().catch(() => null)) as
        (LeaderboardTeamDetailResponse & { error?: string }) | null;
      if (reqId !== memberReqIdRef.current) return;
      if (!res.ok || !json || !Array.isArray(json.members)) {
        setMemberError(json?.error ?? "Unable to load member breakdown.");
        return;
      }
      setMemberCache((prev) => ({ ...prev, [teamId]: json.members }));
    } catch {
      if (reqId !== memberReqIdRef.current) return;
      setMemberError("Network error while loading members.");
    } finally {
      if (reqId === memberReqIdRef.current) setMemberLoadingId(null);
    }
  }

  const toggleBtn =
    "btn inline-flex min-h-10 items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Difficulty filter"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = difficulty === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setDifficulty(opt.value)}
                className={`btn inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${
                  active
                    ? "border-ink bg-ink text-paper"
                    : "border-line-strong bg-surface text-ink hover:border-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLeaderboard(viewLive)}
            className={toggleBtn}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>

          {isAdmin && data.config.frozen && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadLeaderboard(!viewLive)}
              className={toggleBtn}
            >
              {viewLive ? "View frozen" : "Preview live"}
            </button>
          )}

          {isSuperAdmin && (
            <>
              <button
                type="button"
                disabled={configBusy || loading}
                onClick={() =>
                  void updateConfig({ frozen: !data.config.frozen })
                }
                className={toggleBtn}
              >
                {data.config.frozen ? "Unfreeze" : "Freeze rankings"}
              </button>
              <button
                type="button"
                disabled={configBusy || loading}
                onClick={() =>
                  void updateConfig({ hidden: !data.config.hidden })
                }
                className={toggleBtn}
              >
                {data.config.hidden
                  ? "Allow participants"
                  : "Restrict to admins"}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs uppercase">
          <span>
            Access:{" "}
            <strong className="text-ink">
              {data.config.hidden ? "Admins only" : "Participants allowed"}
            </strong>
          </span>
          <span>
            Status:{" "}
            <strong className="text-ink">
              {data.source === "snapshot"
                ? "Frozen snapshot"
                : data.config.frozen
                  ? "Frozen (previewing live)"
                  : "Live"}
            </strong>
          </span>
        </div>
        <span className="font-mono text-xs">
          Updated <time>{formatTimestamp(data.updatedAt)}</time>
        </span>
      </div>

      {data.config.frozen && (
        <p className="rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm text-ink">
          Rankings were frozen at{" "}
          <span className="font-mono font-semibold">
            {formatTimestamp(data.config.frozenAt)}
          </span>
          {isAdmin && data.config.frozenBy ? ` by ${data.config.frozenBy}` : ""}
          .{" "}
          {data.source === "snapshot"
            ? "Showing the saved snapshot."
            : "You are previewing live scores."}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        {entries.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-muted">
            {difficulty === "ALL"
              ? "No teams registered yet."
              : "No teams in this difficulty yet."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                  <th className="px-5 py-3.5">Rank</th>
                  <th className="px-5 py-3.5">Team</th>
                  <th className="px-5 py-3.5">Difficulty</th>
                  <th className="px-5 py-3.5">Members</th>
                  <th className="px-5 py-3.5 text-right">Score</th>
                  <th className="px-5 py-3.5 text-right">Last accepted</th>
                </tr>
              </thead>
              <tbody aria-busy={loading}>
                {entries.map((entry, idx) => {
                  const rowKey =
                    entry.teamId ||
                    `${entry.teamName}-${entry.overallRank}-${idx}`;
                  const isExpanded =
                    isAdmin &&
                    entry.teamId.length > 0 &&
                    expandedTeamId === entry.teamId;
                  const members = entry.teamId
                    ? memberCache[entry.teamId]
                    : undefined;

                  return (
                    <Fragment key={rowKey}>
                      <tr
                        className={`border-b border-line last:border-b-0 ${
                          entry.isCurrentTeam ? "bg-accent/5" : ""
                        }`}
                      >
                        <td className="px-5 py-4 font-mono font-semibold text-ink tabular-nums">
                          #{entry.rank}
                          {difficulty !== "ALL" && (
                            <span className="ml-2 text-xs font-normal text-faint">
                              overall #{entry.overallRank}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <span className="block font-semibold text-ink">
                            {entry.teamName}
                            {entry.isCurrentTeam && (
                              <span className="ml-2 font-mono text-[11px] font-medium text-accent uppercase">
                                Your team
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-muted">
                            {entry.college}
                            {isAdmin && entry.teamId
                              ? ` · ${entry.teamId}`
                              : ""}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <span className="inline-flex rounded-full border border-line-strong bg-paper px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink">
                            {DIFFICULTY_LABELS[entry.difficulty] ??
                              entry.difficulty}
                          </span>
                        </td>
                        <td className="px-5 py-4 font-mono text-muted tabular-nums">
                          {isAdmin && entry.teamId ? (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`${isExpanded ? "Hide" : "Show"} members for ${entry.teamName}`}
                              onClick={() => void toggleTeam(entry.teamId)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-xs font-semibold text-ink hover:border-ink"
                            >
                              {entry.memberCount} {isExpanded ? "Hide" : "View"}
                            </button>
                          ) : (
                            entry.memberCount
                          )}
                        </td>
                        <td className="px-5 py-4 text-right font-mono text-base font-bold text-ink tabular-nums">
                          {entry.score}
                        </td>
                        <td className="px-5 py-4 text-right font-mono text-xs text-muted tabular-nums">
                          {formatTimestamp(entry.lastAcceptedAt)}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="border-b border-line bg-paper/70 last:border-b-0">
                          <td colSpan={6} className="px-5 py-4">
                            {memberLoadingId === entry.teamId ? (
                              <p
                                role="status"
                                className="font-mono text-xs text-muted motion-safe:animate-pulse"
                              >
                                Loading member breakdown…
                              </p>
                            ) : memberError ? (
                              <p role="alert" className="text-sm text-red-700">
                                {memberError}
                              </p>
                            ) : !members || members.length === 0 ? (
                              <p className="text-sm text-muted">
                                No member records found.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                                  Member breakdown — {entry.teamName}
                                </p>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {members.map((m) => (
                                    <div
                                      key={m.participantUid}
                                      className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
                                    >
                                      <div className="min-w-0">
                                        <p className="truncate font-semibold text-ink">
                                          #{m.rank} {m.displayName}
                                        </p>
                                        <p className="truncate font-mono text-xs text-muted">
                                          {m.participantUid}
                                        </p>
                                      </div>
                                      <div className="shrink-0 text-right font-mono tabular-nums">
                                        <p className="text-sm font-bold text-ink">
                                          {m.score} pts
                                        </p>
                                        <p className="text-[11px] text-faint">
                                          {formatTimestamp(m.lastAcceptedAt)}
                                        </p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
