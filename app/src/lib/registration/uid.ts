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

export function toTeamUidSlug(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function hashTeamName(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function formatParticipantUid(teamSlug: string, index: number): string {
  return `${teamSlug}-${String(index + 1).padStart(2, "0")}`;
}

export function generateTeamId(): string {
  return `TEAM-${randomCode(6)}`;
}
