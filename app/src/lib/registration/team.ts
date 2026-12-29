import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { isSafeDocId } from "@/lib/auth/security";
import { getAdminDb } from "@/lib/firebase/admin";
import type { DifficultyOption, Gender, RegisteredTeam } from "./types";
import {
  formatParticipantUid,
  generateTeamId,
  hashTeamName,
  normalizeTeamName,
  toTeamUidSlug,
} from "./uid";

export const TEAM_TAKEN_MSG = "Team name is already registered.";

/** An expected failure whose message is safe to show on the form. */
export class RegistrationError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** A member whose Firebase Auth account already exists. */
export type MemberAccount = {
  authUid: string;
  name: string;
  college: string;
  mobile: string;
  email: string;
  gender: Gender;
  ieeeNumber: string | null;
};

export type NewTeam = {
  name: string;
  college: string;
  difficulty: DifficultyOption;
  allGirls: boolean;
  members: MemberAccount[];
};

export function teamNameRef(name: string) {
  return getAdminDb()
    .collection("teamNames")
    .doc(hashTeamName(toTeamUidSlug(name).toLowerCase()));
}

async function isNameFree(
  tx: Transaction,
  name: string,
  size: number,
): Promise<boolean> {
  const uids = getAdminDb().collection("uids");
  const slug = toTeamUidSlug(name);
  const snaps = await tx.getAll(
    teamNameRef(name),
    ...Array.from({ length: size }, (_, i) =>
      uids.doc(formatParticipantUid(slug, i).toLowerCase()),
    ),
  );
  return snaps.every((snap) => !snap.exists);
}

/**
 * Creates the team and its participants. Do any other reads in the transaction
 * first. With `renameIfTaken`, a taken name gets a number added instead of
 * failing, for teams that have already paid.
 */
export async function writeTeam(
  tx: Transaction,
  team: NewTeam,
  extra: Record<string, unknown>,
  { renameIfTaken = false } = {},
): Promise<RegisteredTeam> {
  const db = getAdminDb();
  const { college, difficulty, allGirls, members } = team;

  let name = team.name;
  for (let n = 2; !(await isNameFree(tx, name, members.length)); n++) {
    if (!renameIfTaken) {
      throw new RegistrationError(TEAM_TAKEN_MSG, 409, {
        teamName: TEAM_TAKEN_MSG,
      });
    }
    name = `${team.name} ${n}`;
  }

  let teamId = generateTeamId();
  while ((await tx.get(db.collection("teams").doc(teamId))).exists) {
    teamId = generateTeamId();
  }

  const createdAt = new Date().toISOString();
  const normalizedName = normalizeTeamName(name);
  const uidSlug = toTeamUidSlug(name);
  const participants = members.map((m, i) => ({
    ...m,
    participantUid: formatParticipantUid(uidSlug, i),
  }));
  if (!participants.every((p) => isSafeDocId(p.participantUid))) {
    throw new Error("Generated participant UID is invalid.");
  }

  tx.set(teamNameRef(name), { teamId, normalizedName, uidSlug, createdAt });
  tx.set(db.collection("teams").doc(teamId), {
    id: teamId,
    name,
    normalizedName,
    uidSlug,
    college,
    difficulty,
    allGirls,
    memberUids: participants.map((p) => p.participantUid),
    memberAuthUids: participants.map((p) => p.authUid),
    memberCount: participants.length,
    createdAt,
    ...extra,
  });
  for (const p of participants) {
    tx.set(db.collection("uids").doc(p.participantUid.toLowerCase()), {
      email: p.email,
      authUid: p.authUid,
    });
    tx.set(db.collection("users").doc(p.authUid), {
      participantUid: p.participantUid,
      teamId,
      displayName: p.name,
      email: p.email,
      college: p.college,
      mobile: p.mobile,
      gender: p.gender,
      ieeeNumber: p.ieeeNumber,
      role: "participant",
      disabled: false,
      createdAt,
    });
  }

  return {
    team: { id: teamId, name, college, difficulty },
    participants: participants.map((p) => ({
      name: p.name,
      email: p.email,
      participantUid: p.participantUid,
    })),
  };
}
