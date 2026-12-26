import type { DifficultyOption } from "@/lib/registration/types";

export type LeaderboardFilter = "ALL" | DifficultyOption;

export type RawMemberScoreRow = {
  participantUid: string;
  displayName: string;
  score: number;
  solvedCount: number;
  lastAcceptedAt: string | null;
};

export type LeaderboardMemberEntry = RawMemberScoreRow & {
  rank: number;
};

export type RawTeamScoreRow = {
  teamId: string;
  teamName: string;
  college: string;
  difficulty: DifficultyOption;
  memberCount: number;
  score: number;
  solvedCount: number;
  lastAcceptedAt: string | null;
};

export type LeaderboardEntry = RawTeamScoreRow & {
  rank: number;
  overallRank: number;
  isCurrentTeam: boolean;
};

export type LeaderboardConfig = {
  frozen: boolean;
  frozenAt: string | null;
  frozenBy: string | null;
  hidden: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type LeaderboardResponse = {
  difficulty: LeaderboardFilter;
  source: "live" | "snapshot";
  config: LeaderboardConfig;
  updatedAt: string;
  entries: LeaderboardEntry[];
};

export type LeaderboardTeamDetailResponse = {
  teamId: string;
  source: "live" | "snapshot";
  members: LeaderboardMemberEntry[];
};
