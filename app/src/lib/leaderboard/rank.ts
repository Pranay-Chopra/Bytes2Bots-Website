import type {
  LeaderboardMemberEntry,
  RawMemberScoreRow,
  RawTeamScoreRow,
} from "./types";

export type RankedTeamRow = RawTeamScoreRow & {
  rank: number;
};

export function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function toIsoTimestamp(value: unknown): string | null {
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    if (date instanceof Date && Number.isFinite(date.getTime())) {
      return date.toISOString();
    }
  }
  return null;
}

function toSortMs(iso: string | null): number {
  if (!iso) return Infinity;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Infinity;
}

export function rankTeams(rows: readonly RawTeamScoreRow[]): RankedTeamRow[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aMs = toSortMs(a.lastAcceptedAt);
    const bMs = toSortMs(b.lastAcceptedAt);
    if (aMs !== bMs) return aMs - bMs;
    const nameCmp = a.teamName.localeCompare(b.teamName);
    if (nameCmp !== 0) return nameCmp;
    return a.teamId.localeCompare(b.teamId);
  });

  let prevScore: number | null = null;
  let prevMs: number | null = null;
  let currentRank = 0;

  return sorted.map((row, index) => {
    const ms = toSortMs(row.lastAcceptedAt);
    if (prevScore !== row.score || prevMs !== ms) {
      currentRank = index + 1;
      prevScore = row.score;
      prevMs = ms;
    }
    return { ...row, rank: currentRank };
  });
}

export function rankMembers(
  rows: readonly RawMemberScoreRow[],
): LeaderboardMemberEntry[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aMs = toSortMs(a.lastAcceptedAt);
    const bMs = toSortMs(b.lastAcceptedAt);
    if (aMs !== bMs) return aMs - bMs;
    const nameCmp = a.displayName.localeCompare(b.displayName);
    if (nameCmp !== 0) return nameCmp;
    return a.participantUid.localeCompare(b.participantUid);
  });

  let prevScore: number | null = null;
  let prevMs: number | null = null;
  let currentRank = 0;

  return sorted.map((row, index) => {
    const ms = toSortMs(row.lastAcceptedAt);
    if (prevScore !== row.score || prevMs !== ms) {
      currentRank = index + 1;
      prevScore = row.score;
      prevMs = ms;
    }
    return { ...row, rank: currentRank };
  });
}
