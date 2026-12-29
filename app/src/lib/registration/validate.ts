import {
  DIFFICULTY_OPTIONS,
  GENDER_OPTIONS,
  TEAM_SIZE,
  type DifficultyOption,
  type Gender,
} from "./types";

export interface ValidatedMember {
  name: string;
  college: string;
  mobile: string;
  email: string;
  password: string;
  gender: Gender;
  ieeeNumber: string | null;
}

export interface ValidatedRegistration {
  teamName: string;
  college: string;
  difficulty: DifficultyOption;
  allRasMembers: boolean;
  members: ValidatedMember[];
}

export type ValidationOutcome =
  | { ok: true; data: ValidatedRegistration }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^\+?\d{10,15}$/;
// Shape check only; an admin confirms the membership itself.
const IEEE_NUMBER_RE = /^\d{5,12}$/;

function collapseSpaces(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function isDifficultyOption(value: string): value is DifficultyOption {
  return (DIFFICULTY_OPTIONS as readonly string[]).includes(value);
}

export function validateRegistration(body: unknown): ValidationOutcome {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid request payload.", fieldErrors: {} };
  }

  const raw = body as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const teamName =
    typeof raw.teamName === "string" ? collapseSpaces(raw.teamName) : "";
  if (teamName.length < 2 || teamName.length > 80) {
    fieldErrors.teamName = "Team name must be between 2 and 80 characters.";
  } else if (teamName.replace(/[^A-Za-z0-9]/g, "").length < 2) {
    fieldErrors.teamName =
      "Team name must contain at least 2 letters or numbers.";
  }

  const teamCollege =
    typeof raw.college === "string" ? collapseSpaces(raw.college) : "";
  if (teamCollege.length < 2 || teamCollege.length > 120) {
    fieldErrors.college = "College name must be between 2 and 120 characters.";
  }

  const rawDifficulty =
    typeof raw.difficulty === "string"
      ? raw.difficulty.trim().toUpperCase()
      : "";
  if (!isDifficultyOption(rawDifficulty)) {
    fieldErrors.difficulty = "Select a valid difficulty (EAS, MED, or HRD).";
  }

  const allRasMembers = raw.allRasMembers === true;

  if (!Array.isArray(raw.members)) {
    fieldErrors.members = "Members list is required.";
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  if (
    raw.members.length < TEAM_SIZE.min ||
    raw.members.length > TEAM_SIZE.max
  ) {
    fieldErrors.members = `Team must have between ${TEAM_SIZE.min} and ${TEAM_SIZE.max} member(s).`;
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  const seenEmails = new Set<string>();
  const members: ValidatedMember[] = [];

  for (let i = 0; i < raw.members.length; i++) {
    const entry = raw.members[i];
    const prefix = `members.${i}`;

    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      fieldErrors[prefix] = "Invalid member entry.";
      continue;
    }

    const m = entry as Record<string, unknown>;
    const name = typeof m.name === "string" ? collapseSpaces(m.name) : "";
    if (name.length < 2 || name.length > 80) {
      fieldErrors[`${prefix}.name`] =
        "Name must be between 2 and 80 characters.";
    }

    const rawMemberCollege =
      typeof m.college === "string" ? collapseSpaces(m.college) : "";
    let memberCollege = teamCollege;
    if (rawMemberCollege.length > 0) {
      if (rawMemberCollege.length < 2 || rawMemberCollege.length > 120) {
        fieldErrors[`${prefix}.college`] =
          "College name must be between 2 and 120 characters.";
      } else {
        memberCollege = rawMemberCollege;
      }
    }

    const mobile =
      typeof m.mobile === "string" ? m.mobile.replace(/[\s\-()]/g, "") : "";
    if (!MOBILE_RE.test(mobile)) {
      fieldErrors[`${prefix}.mobile`] =
        "Enter a valid mobile number (10–15 digits).";
    }

    const email =
      typeof m.email === "string" ? m.email.trim().toLowerCase() : "";
    if (email.length === 0 || email.length > 254 || !EMAIL_RE.test(email)) {
      fieldErrors[`${prefix}.email`] = "Enter a valid email address.";
    } else if (seenEmails.has(email)) {
      fieldErrors[`${prefix}.email`] = "Duplicate email within this team.";
    } else {
      seenEmails.add(email);
    }

    const password = typeof m.password === "string" ? m.password : "";
    if (password.length < 8 || password.length > 128) {
      fieldErrors[`${prefix}.password`] =
        "Password must be between 8 and 128 characters.";
    }

    const gender = GENDER_OPTIONS.find((g) => g === m.gender);
    if (!gender) {
      fieldErrors[`${prefix}.gender`] = "Select an option.";
    }

    const ieeeNumber =
      allRasMembers && typeof m.ieeeNumber === "string"
        ? m.ieeeNumber.trim()
        : "";
    if (allRasMembers && !IEEE_NUMBER_RE.test(ieeeNumber)) {
      fieldErrors[`${prefix}.ieeeNumber`] =
        "Enter a valid IEEE membership number (digits only).";
    }

    members.push({
      name,
      college: memberCollege,
      mobile,
      email,
      password,
      // A missing gender is a field error, so this fallback is never returned.
      gender: gender ?? "other",
      ieeeNumber: ieeeNumber || null,
    });
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      teamName,
      college: teamCollege,
      difficulty: rawDifficulty as DifficultyOption,
      allRasMembers,
      members,
    },
  };
}
