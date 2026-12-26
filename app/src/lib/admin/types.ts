import type { AdminRole } from "@/lib/auth/types";
import type { DifficultyOption } from "@/lib/registration/types";

export type AdminOverview = {
  totalTeams: number;
  totalParticipants: number;
  byDifficulty: Record<DifficultyOption, number>;
  totalAdmins: number;
  leaderboard: {
    hidden: boolean;
    frozen: boolean;
    frozenAt: string | null;
  };
};

export type AdminTeamSummary = {
  id: string;
  name: string;
  college: string;
  difficulty: DifficultyOption;
  memberCount: number;
  createdAt: string | null;
  updatedAt: string | null;
};

export type AdminTeamMember = {
  authUid: string;
  participantUid: string;
  displayName: string;
  email: string;
  college: string;
  mobile: string;
  disabled: boolean;
  createdAt: string | null;
};

export type AdminTeamDetail = AdminTeamSummary & {
  members: AdminTeamMember[];
};

export type AdminAccountEntry = {
  email: string;
  role: AdminRole;
  active: boolean;
  source: "env" | "firestore";
  addedBy: string | null;
  updatedAt: string | null;
};
