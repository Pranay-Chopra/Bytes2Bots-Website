export const TEAM_SIZE = {
  min: 1, // TODO: confirm with Pranay (content.ts says [TBD])
  max: 4, // TODO: confirm with Pranay
} as const;

export const DIFFICULTY_OPTIONS = ["easy", "medium", "hard"] as const; // TODO: confirm allowed values with Pranay

export type DifficultyOption = (typeof DIFFICULTY_OPTIONS)[number];

export interface RegistrationMemberInput {
  name: string;
  college?: string;
  mobile: string;
  email: string;
  password: string; // TODO: adjust if Pranay prefers auto-generated / email reset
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
