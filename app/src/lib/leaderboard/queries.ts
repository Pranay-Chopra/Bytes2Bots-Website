import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isSafeDocId } from "@/lib/auth/security";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  DIFFICULTY_OPTIONS,
  type DifficultyOption,
} from "@/lib/registration/types";
import { rankMembers, rankTeams, toFiniteNumber, toIsoTimestamp } from "./rank";
import type {
  LeaderboardConfig,
  LeaderboardFilter,
  LeaderboardResponse,
  LeaderboardTeamDetailResponse,
  RawMemberScoreRow,
  RawTeamScoreRow,
} from "./types";

const CONFIG_DOC = "leaderboard";
const SNAPSHOT_DOC = "current";
export const LEADERBOARD_TEAMS_TAG = "leaderboard-teams";

type SnapshotTeamEntry = RawTeamScoreRow & {
  members: RawMemberScoreRow[];
};

function isDifficultyOption(value: unknown): value is DifficultyOption {
  return (
    typeof value === "string" &&
    (DIFFICULTY_OPTIONS as readonly string[]).includes(value)
  );
}

export function parseDifficultyFilter(
  raw: string | null,
): LeaderboardFilter | null {
  if (!raw || raw.trim() === "") return "ALL";
  const normalized = raw.trim().toUpperCase();
  if (normalized === "ALL") return "ALL";
  if (isDifficultyOption(normalized)) return normalized;
  return null;
}

export function isValidTeamDocId(id: string): boolean {
  return isSafeDocId(id) && !/^__.*__$/.test(id);
}

export async function getLeaderboardConfig(): Promise<LeaderboardConfig> {
  const snap = await getAdminDb().collection("config").doc(CONFIG_DOC).get();
  if (!snap.exists) {
    return {
      frozen: false,
      frozenAt: null,
      frozenBy: null,
      hidden: true,
      updatedAt: null,
      updatedBy: null,
    };
  }
  const data = snap.data() ?? {};
  return {
    frozen: data.frozen === true,
    frozenAt: toIsoTimestamp(data.frozenAt),
    frozenBy: typeof data.frozenBy === "string" ? data.frozenBy : null,
    hidden: data.hidden !== false,
    updatedAt: toIsoTimestamp(data.updatedAt),
    updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
  };
}

type CachedTeamRow = Omit<
  RawTeamScoreRow,
  "score" | "solvedCount" | "lastAcceptedAt"
>;

type CachedScores = {
  fetchedAt: string;
  byTeam: Record<
    string,
    Pick<RawTeamScoreRow, "score" | "solvedCount" | "lastAcceptedAt">
  >;
};

// These two reads cost one Firestore read per team, so every viewer shares one
// remote cache entry instead of paying for them on each page load. Teams rarely
// change and admin edits drop the tag, so they are kept longer than scores.
async function getCachedTeams(): Promise<CachedTeamRow[]> {
  "use cache: remote";
  cacheTag(LEADERBOARD_TEAMS_TAG);
  cacheLife({ stale: 0, revalidate: 600, expire: 1200 });

  const snap = await getAdminDb().collection("teams").get();
  const rows: CachedTeamRow[] = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    if (!isDifficultyOption(d.difficulty)) continue;
    rows.push({
      teamId: doc.id,
      teamName: typeof d.name === "string" ? d.name : doc.id,
      college: typeof d.college === "string" ? d.college : "",
      difficulty: d.difficulty,
      memberCount: Array.isArray(d.memberAuthUids)
        ? d.memberAuthUids.length
        : Math.max(0, Math.floor(toFiniteNumber(d.memberCount))),
    });
  }
  return rows;
}

async function getCachedScores(): Promise<CachedScores> {
  "use cache: remote";
  cacheLife({ stale: 0, revalidate: 120, expire: 240 });

  const snap = await getAdminDb().collection("teamScores").get();
  const byTeam: CachedScores["byTeam"] = {};
  for (const doc of snap.docs) {
    const d = doc.data();
    byTeam[doc.id] = {
      score: toFiniteNumber(d.score),
      solvedCount: Math.max(0, Math.floor(toFiniteNumber(d.solvedCount))),
      lastAcceptedAt: toIsoTimestamp(d.lastAcceptedAt),
    };
  }
  return { fetchedAt: new Date().toISOString(), byTeam };
}

async function fetchLiveTeams(): Promise<{
  fetchedAt: string;
  rows: RawTeamScoreRow[];
}> {
  const [teams, scores] = await Promise.all([
    getCachedTeams(),
    getCachedScores(),
  ]);
  return {
    fetchedAt: scores.fetchedAt,
    rows: teams.map((team) => ({
      ...team,
      score: scores.byTeam[team.teamId]?.score ?? 0,
      solvedCount: scores.byTeam[team.teamId]?.solvedCount ?? 0,
      lastAcceptedAt: scores.byTeam[team.teamId]?.lastAcceptedAt ?? null,
    })),
  };
}

async function fetchSnapshot(): Promise<{
  frozenAt: string | null;
  entries: SnapshotTeamEntry[];
} | null> {
  const snap = await getAdminDb()
    .collection("leaderboardSnapshots")
    .doc(SNAPSHOT_DOC)
    .get();
  if (!snap.exists) return null;

  const data = snap.data() ?? {};
  const rawEntries = Array.isArray(data.entries) ? data.entries : [];
  const entries: SnapshotTeamEntry[] = [];

  for (const item of rawEntries) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.teamId !== "string" || !isDifficultyOption(row.difficulty)) {
      continue;
    }

    const rawMembers = Array.isArray(row.members) ? row.members : [];
    const members: RawMemberScoreRow[] = [];
    for (const m of rawMembers) {
      if (!m || typeof m !== "object") continue;
      const md = m as Record<string, unknown>;
      if (typeof md.participantUid !== "string") continue;
      members.push({
        participantUid: md.participantUid,
        displayName:
          typeof md.displayName === "string"
            ? md.displayName
            : md.participantUid,
        score: toFiniteNumber(md.score),
        solvedCount: Math.max(0, Math.floor(toFiniteNumber(md.solvedCount))),
        lastAcceptedAt: toIsoTimestamp(md.lastAcceptedAt),
      });
    }

    entries.push({
      teamId: row.teamId,
      teamName: typeof row.teamName === "string" ? row.teamName : row.teamId,
      college: typeof row.college === "string" ? row.college : "",
      difficulty: row.difficulty,
      memberCount: Math.max(
        members.length,
        Math.floor(toFiniteNumber(row.memberCount)),
      ),
      score: toFiniteNumber(row.score),
      solvedCount: Math.max(0, Math.floor(toFiniteNumber(row.solvedCount))),
      lastAcceptedAt: toIsoTimestamp(row.lastAcceptedAt),
      members,
    });
  }

  return { frozenAt: toIsoTimestamp(data.frozenAt), entries };
}

function buildPublicConfig(
  config: LeaderboardConfig,
  isAdmin: boolean,
): LeaderboardConfig {
  if (isAdmin) return config;
  return {
    frozen: config.frozen,
    frozenAt: config.frozenAt,
    frozenBy: null,
    hidden: config.hidden,
    updatedAt: config.updatedAt,
    updatedBy: null,
  };
}

export async function getLeaderboardData(options: {
  difficulty: LeaderboardFilter;
  isAdmin: boolean;
  viewerTeamId: string | null;
  viewLive: boolean;
  config?: LeaderboardConfig;
}): Promise<LeaderboardResponse> {
  const config = options.config ?? (await getLeaderboardConfig());
  const useSnapshot = config.frozen && !(options.isAdmin && options.viewLive);

  let source: "live" | "snapshot" = "live";
  let rawRows: RawTeamScoreRow[];
  let updatedAt: string;

  if (useSnapshot) {
    const snapshot = await fetchSnapshot();
    if (snapshot) {
      source = "snapshot";
      rawRows = snapshot.entries;
      updatedAt =
        snapshot.frozenAt ?? config.frozenAt ?? new Date().toISOString();
    } else {
      console.warn(
        "[leaderboard] Config is frozen but leaderboardSnapshots/current is missing; falling back to live rows.",
      );
      ({ rows: rawRows, fetchedAt: updatedAt } = await fetchLiveTeams());
    }
  } else {
    ({ rows: rawRows, fetchedAt: updatedAt } = await fetchLiveTeams());
  }

  const overallRanked = rankTeams(rawRows);
  const overallRankById = new Map(overallRanked.map((r) => [r.teamId, r.rank]));

  const filteredRows =
    options.difficulty === "ALL"
      ? overallRanked
      : rankTeams(
          overallRanked.filter((r) => r.difficulty === options.difficulty),
        );

  return {
    difficulty: options.difficulty,
    source,
    config: buildPublicConfig(config, options.isAdmin),
    updatedAt,
    entries: filteredRows.map((row) => ({
      ...row,
      teamId: options.isAdmin ? row.teamId : "",
      overallRank: overallRankById.get(row.teamId) ?? row.rank,
      isCurrentTeam:
        options.viewerTeamId !== null && row.teamId === options.viewerTeamId,
    })),
  };
}

export async function getTeamMembersBreakdown(options: {
  teamId: string;
  viewLive: boolean;
}): Promise<LeaderboardTeamDetailResponse | null> {
  const config = await getLeaderboardConfig();
  const useSnapshot = config.frozen && !options.viewLive;

  if (useSnapshot) {
    const snapshot = await fetchSnapshot();
    if (snapshot) {
      const team = snapshot.entries.find((e) => e.teamId === options.teamId);
      if (!team) return null;
      return {
        teamId: team.teamId,
        source: "snapshot",
        members: rankMembers(team.members),
      };
    }
  }

  const db = getAdminDb();
  const teamSnap = await db.collection("teams").doc(options.teamId).get();
  if (!teamSnap.exists) return null;

  const teamData = teamSnap.data() ?? {};
  const memberAuthUids = Array.isArray(teamData.memberAuthUids)
    ? teamData.memberAuthUids.filter(
        (id): id is string => typeof id === "string" && isValidTeamDocId(id),
      )
    : [];

  if (memberAuthUids.length === 0) {
    return { teamId: options.teamId, source: "live", members: [] };
  }

  const userRefs = memberAuthUids.map((uid) => db.collection("users").doc(uid));
  const scoreRefs = memberAuthUids.map((uid) =>
    db.collection("memberScores").doc(uid),
  );
  const [userSnaps, scoreSnaps] = await Promise.all([
    db.getAll(...userRefs),
    db.getAll(...scoreRefs),
  ]);

  const rawMembers: RawMemberScoreRow[] = memberAuthUids.map((authUid, i) => {
    const u = userSnaps[i]?.exists ? (userSnaps[i].data() ?? {}) : {};
    const s = scoreSnaps[i]?.exists ? (scoreSnaps[i].data() ?? {}) : {};
    const participantUid =
      typeof u.participantUid === "string" ? u.participantUid : authUid;
    return {
      participantUid,
      displayName:
        typeof u.displayName === "string" ? u.displayName : participantUid,
      score: toFiniteNumber(s.score),
      solvedCount: Math.max(0, Math.floor(toFiniteNumber(s.solvedCount))),
      lastAcceptedAt: toIsoTimestamp(s.lastAcceptedAt),
    };
  });

  return {
    teamId: options.teamId,
    source: "live",
    members: rankMembers(rawMembers),
  };
}

async function buildSnapshotEntries(): Promise<SnapshotTeamEntry[]> {
  const db = getAdminDb();
  const [teamsSnap, teamScoresSnap, usersSnap, memberScoresSnap] =
    await Promise.all([
      db.collection("teams").get(),
      db.collection("teamScores").get(),
      db.collection("users").get(),
      db.collection("memberScores").get(),
    ]);

  const teamScoresById = new Map<
    string,
    { score: number; solvedCount: number; lastAcceptedAt: string | null }
  >();
  for (const doc of teamScoresSnap.docs) {
    const d = doc.data();
    teamScoresById.set(doc.id, {
      score: toFiniteNumber(d.score),
      solvedCount: Math.max(0, Math.floor(toFiniteNumber(d.solvedCount))),
      lastAcceptedAt: toIsoTimestamp(d.lastAcceptedAt),
    });
  }

  const usersByAuthUid = new Map<
    string,
    { participantUid: string; displayName: string }
  >();
  for (const doc of usersSnap.docs) {
    const d = doc.data();
    const participantUid =
      typeof d.participantUid === "string" ? d.participantUid : doc.id;
    usersByAuthUid.set(doc.id, {
      participantUid,
      displayName:
        typeof d.displayName === "string" ? d.displayName : participantUid,
    });
  }

  const memberScoresByAuthUid = new Map<
    string,
    { score: number; solvedCount: number; lastAcceptedAt: string | null }
  >();
  for (const doc of memberScoresSnap.docs) {
    const d = doc.data();
    memberScoresByAuthUid.set(doc.id, {
      score: toFiniteNumber(d.score),
      solvedCount: Math.max(0, Math.floor(toFiniteNumber(d.solvedCount))),
      lastAcceptedAt: toIsoTimestamp(d.lastAcceptedAt),
    });
  }

  const entries: SnapshotTeamEntry[] = [];
  for (const doc of teamsSnap.docs) {
    const d = doc.data();
    if (!isDifficultyOption(d.difficulty)) continue;
    const scoreData = teamScoresById.get(doc.id);
    const authUids = Array.isArray(d.memberAuthUids)
      ? d.memberAuthUids.filter((id): id is string => typeof id === "string")
      : [];

    const members: RawMemberScoreRow[] = authUids.map((authUid) => {
      const u = usersByAuthUid.get(authUid);
      const s = memberScoresByAuthUid.get(authUid);
      const participantUid = u?.participantUid ?? authUid;
      return {
        participantUid,
        displayName: u?.displayName ?? participantUid,
        score: s?.score ?? 0,
        solvedCount: s?.solvedCount ?? 0,
        lastAcceptedAt: s?.lastAcceptedAt ?? null,
      };
    });

    entries.push({
      teamId: doc.id,
      teamName: typeof d.name === "string" ? d.name : doc.id,
      college: typeof d.college === "string" ? d.college : "",
      difficulty: d.difficulty,
      memberCount: Math.max(
        members.length,
        Math.floor(toFiniteNumber(d.memberCount)),
      ),
      score: scoreData?.score ?? 0,
      solvedCount: scoreData?.solvedCount ?? 0,
      lastAcceptedAt: scoreData?.lastAcceptedAt ?? null,
      members,
    });
  }

  return entries;
}

export async function updateLeaderboardConfig(options: {
  frozen?: boolean;
  hidden?: boolean;
  updatedBy: string;
}): Promise<LeaderboardConfig> {
  const db = getAdminDb();
  const current = await getLeaderboardConfig();
  const now = new Date().toISOString();
  const configRef = db.collection("config").doc(CONFIG_DOC);
  const snapshotRef = db.collection("leaderboardSnapshots").doc(SNAPSHOT_DOC);

  const nextFrozen = options.frozen ?? current.frozen;
  const nextHidden = options.hidden ?? current.hidden;
  let nextFrozenAt = current.frozenAt;
  let nextFrozenBy = current.frozenBy;

  if (options.frozen === true) {
    // Write snapshot before flipping frozen=true so readers never observe a missing snapshot.
    const entries = await buildSnapshotEntries();
    await snapshotRef.set({
      frozenAt: now,
      frozenBy: options.updatedBy,
      entries,
    });
    nextFrozenAt = now;
    nextFrozenBy = options.updatedBy;
  } else if (options.frozen === false) {
    nextFrozenAt = null;
    nextFrozenBy = null;
  }

  const nextConfig: LeaderboardConfig = {
    frozen: nextFrozen,
    frozenAt: nextFrozenAt,
    frozenBy: nextFrozenBy,
    hidden: nextHidden,
    updatedAt: now,
    updatedBy: options.updatedBy,
  };

  await configRef.set(nextConfig, { merge: true });

  if (options.frozen === false) {
    await snapshotRef.delete();
  }

  return nextConfig;
}
