export const ADMIN_ROLES = [
  "super_admin",
  "user_admin",
  "problem_admin",
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];
export type UserRole = "participant" | AdminRole;

export interface AuthSession {
  uid: string;
  email: string | null;
  role: UserRole;
  authType: "participant" | "admin";
  provider: string;
  participantUid: string | null;
  teamId: string | null;
  /** The team is still waiting for approval or payment. */
  unregistered: boolean;
  displayName: string | null;
}

export function isAdminRole(value: unknown): value is AdminRole {
  return (
    typeof value === "string" &&
    (ADMIN_ROLES as readonly string[]).includes(value)
  );
}
