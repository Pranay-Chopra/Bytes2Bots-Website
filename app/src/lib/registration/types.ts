import type { TeamPaymentInfo } from "@/lib/payments/types";

export const TEAM_SIZE = {
  min: 2,
  max: 4,
} as const;

export const DIFFICULTY_OPTIONS = ["EAS", "MED", "HRD"] as const;

export type DifficultyOption = (typeof DIFFICULTY_OPTIONS)[number];

export const GENDER_OPTIONS = ["female", "male", "other"] as const;

export type Gender = (typeof GENDER_OPTIONS)[number];

export interface RegistrationMemberInput {
  name: string;
  college?: string;
  mobile: string;
  email: string;
  password: string;
  gender: Gender;
  /** Required when the team claims the IEEE RAS rate. */
  ieeeNumber?: string;
}

export interface RegistrationRequest {
  teamName: string;
  college: string;
  difficulty: DifficultyOption;
  /** Everyone in the team is an IEEE RAS member (checked by an admin). */
  allRasMembers: boolean;
  members: RegistrationMemberInput[];
}

export interface RegistrationResult {
  team: {
    id: string;
    name: string;
    college: string;
    difficulty: DifficultyOption;
  };
  participants: Array<{
    name: string;
    email: string;
    participantUid: string;
  }>;
  payment: TeamPaymentInfo;
}

export interface RegistrationErrorResponse {
  error: string;
  fieldErrors?: Record<string, string>;
}
