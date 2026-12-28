import {
  ALL_TRACKS,
  type ProblemDoc,
  type PublicProblem,
  type SubmissionInputMode,
  type Track,
} from "./types";

export const MAX_INLINE_CODE_BYTES = 64 * 1024;
export const HARD_MAX_FILE_BYTES = 100 * 1024 * 1024;
export const DEFAULT_COOLDOWN_SEC = 45;
export const UPLOAD_URL_TTL_SEC = 10 * 60;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const STORAGE_KEY_RE = /^[a-zA-Z0-9/_.-]+$/;

export function isTrack(value: unknown): value is Track {
  return (
    typeof value === "string" &&
    (ALL_TRACKS as readonly string[]).includes(value)
  );
}

export function isValidProblemSlug(id: string): boolean {
  return SLUG_RE.test(id);
}

export function clampFinite(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(num, max));
}

export function parseOptionalIso(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function sanitizeInputModes(
  raw: unknown,
  track: Track,
): SubmissionInputMode[] {
  if (track === "cad") return ["file"];
  if (!Array.isArray(raw)) return ["inline", "file"];
  const valid = raw.filter(
    (m): m is SubmissionInputMode => m === "inline" || m === "file",
  );
  return valid.length > 0 ? Array.from(new Set(valid)) : ["inline", "file"];
}

export function sanitizeFilename(raw: string): {
  safeName: string;
  ext: string;
} {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/^\.+/, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);

  if (!cleaned || !cleaned.includes(".")) {
    throw new Error("Filename must include a valid extension.");
  }

  const ext = cleaned.split(".").pop()!.toLowerCase();
  if (!ext) {
    throw new Error("Filename must include a valid extension.");
  }
  return { safeName: cleaned, ext };
}

export function assertProblemWindowOpen(
  problem: ProblemDoc,
  nowMs = Date.now(),
): void {
  if (!problem.isPublished) {
    throw new Error("Problem is not published.");
  }
  if (problem.opensAt && nowMs < Date.parse(problem.opensAt)) {
    throw new Error("Submission window has not opened yet.");
  }
  if (problem.closesAt && nowMs > Date.parse(problem.closesAt)) {
    throw new Error("Submission deadline has passed.");
  }
}

export function toPublicProblem(problem: ProblemDoc): PublicProblem {
  const {
    harnessId: _harness,
    rubricNotes: _rubric,
    ...publicFields
  } = problem;
  void _harness;
  void _rubric;
  return publicFields;
}

export function isSafeStorageKey(key: string): boolean {
  return (
    STORAGE_KEY_RE.test(key) && !key.includes("..") && !key.startsWith("/")
  );
}
