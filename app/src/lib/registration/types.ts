export const TEAM_SIZE = {
  min: 2,
  max: 4,
} as const;

export const DIFFICULTY_OPTIONS = ["EAS", "MED", "HRD"] as const;

export type DifficultyOption = (typeof DIFFICULTY_OPTIONS)[number];

export interface RegistrationMemberInput {
  name: string;
  college?: string;
  mobile: string;
  email: string;
  password: string;
}

export interface RegistrationRequest {
  teamName: string;
  college: string;
  difficulty: DifficultyOption;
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
}

export interface RegistrationErrorResponse {
  error: string;
  fieldErrors?: Record<string, string>;
}
