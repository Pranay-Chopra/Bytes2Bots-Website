import "server-only";
import { createHash, randomBytes } from "node:crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars (no I, O, 0, 1)

function randomCode(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (const byte of bytes) {
    out += CODE_ALPHABET[byte & 31];
  }
  return out;
}

export function normalizeTeamName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function hashTeamName(normalizedName: string): string {
  return createHash("sha256").update(normalizedName).digest("hex");
}

// Placeholder format pending final confirmation.
export function generateParticipantUid(): string {
  return `B2B-${randomCode(6)}`;
}

export function generateTeamId(): string {
  return `TEAM-${randomCode(6)}`;
}
