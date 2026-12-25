import { resolveAdminRole } from "@/lib/auth/roles";
import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import type { RegistrationResult } from "@/lib/registration/types";
import {
  generateParticipantUid,
  generateTeamId,
  hashTeamName,
  normalizeTeamName,
} from "@/lib/registration/uid";
import { validateRegistration } from "@/lib/registration/validate";

const EMAIL_TAKEN_MSG = "An account with this email already exists.";
const TEAM_TAKEN_MSG = "Team name is already registered.";

class TeamNameTakenError extends Error {}
class IdAllocationError extends Error {}

function getErrorCode(err: unknown): string {
  return err && typeof err === "object" && "code" in err
    ? String((err as { code?: unknown }).code)
    : "";
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }

  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = validateRegistration(body);
  if (!parsed.ok) {
    return jsonNoStore(
      { error: parsed.error, fieldErrors: parsed.fieldErrors },
      { status: 400 },
    );
  }

  const { teamName, college, difficulty, members } = parsed.data;
  const normalizedName = normalizeTeamName(teamName);
  const teamNameHash = hashTeamName(normalizedName);
  const db = getAdminDb();
  const adminAuth = getAdminAuth();
  const createdAuthUids: string[] = [];

  async function rollbackAuthUsers() {
    if (createdAuthUids.length === 0) return;
    const results = await Promise.allSettled(
      createdAuthUids.map((uid) => adminAuth.deleteUser(uid)),
    );
    results.forEach((res, idx) => {
      if (res.status === "rejected") {
        console.error(
          "[register] Failed to rollback auth user:",
          createdAuthUids[idx],
          res.reason,
        );
      }
    });
  }

  try {
    const existingTeam = await db
      .collection("teamNames")
      .doc(teamNameHash)
      .get();
    if (existingTeam.exists) {
      return jsonNoStore(
        {
          error: TEAM_TAKEN_MSG,
          fieldErrors: { teamName: TEAM_TAKEN_MSG },
        },
        { status: 409 },
      );
    }

    // Match the generic duplicate-email response so admin emails stay private.
    const adminChecks = await Promise.all(
      members.map((m) => resolveAdminRole(m.email)),
    );
    const adminFieldErrors: Record<string, string> = {};
    adminChecks.forEach((role, i) => {
      if (role !== null) {
        adminFieldErrors[`members.${i}.email`] = EMAIL_TAKEN_MSG;
      }
    });
    if (Object.keys(adminFieldErrors).length > 0) {
      return jsonNoStore(
        { error: EMAIL_TAKEN_MSG, fieldErrors: adminFieldErrors },
        { status: 409 },
      );
    }

    const createdMembers: Array<{
      authUid: string;
      name: string;
      college: string;
      mobile: string;
      email: string;
    }> = [];

    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      try {
        const userRecord = await adminAuth.createUser({
          email: m.email,
          password: m.password,
          displayName: m.name,
        });
        createdAuthUids.push(userRecord.uid);
        createdMembers.push({
          authUid: userRecord.uid,
          name: m.name,
          college: m.college,
          mobile: m.mobile,
          email: m.email,
        });
      } catch (err) {
        await rollbackAuthUsers();
        const code = getErrorCode(err);
        if (code === "auth/email-already-exists") {
          return jsonNoStore(
            {
              error: EMAIL_TAKEN_MSG,
              fieldErrors: { [`members.${i}.email`]: EMAIL_TAKEN_MSG },
            },
            { status: 409 },
          );
        }
        if (code === "auth/invalid-email") {
          return jsonNoStore(
            {
              error: "Invalid email address.",
              fieldErrors: {
                [`members.${i}.email`]: "Enter a valid email address.",
              },
            },
            { status: 400 },
          );
        }
        if (code === "auth/invalid-password") {
          return jsonNoStore(
            {
              error: "Password does not meet requirements.",
              fieldErrors: {
                [`members.${i}.password`]:
                  "Password must be between 8 and 128 characters.",
              },
            },
            { status: 400 },
          );
        }
        throw err;
      }
    }

    const now = new Date().toISOString();
    const teamNameRef = db.collection("teamNames").doc(teamNameHash);

    const result: RegistrationResult = await db.runTransaction(async (tx) => {
      const teamNameSnap = await tx.get(teamNameRef);
      if (teamNameSnap.exists) {
        throw new TeamNameTakenError();
      }

      let teamId = "";
      let teamRef = db.collection("teams").doc();
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateTeamId();
        const candidateRef = db.collection("teams").doc(candidate);
        const snap = await tx.get(candidateRef);
        if (!snap.exists) {
          teamId = candidate;
          teamRef = candidateRef;
          break;
        }
      }
      if (!teamId) {
        throw new IdAllocationError("Could not allocate a unique team ID.");
      }

      const usedLowerUids = new Set<string>();
      const assignedMembers: Array<{
        authUid: string;
        name: string;
        college: string;
        mobile: string;
        email: string;
        participantUid: string;
        lowerUid: string;
      }> = [];

      for (const m of createdMembers) {
        let participantUid = "";
        let lowerUid = "";

        for (let attempt = 0; attempt < 5; attempt++) {
          const candidate = generateParticipantUid();
          const lower = candidate.toLowerCase();
          if (usedLowerUids.has(lower) || !isSafeDocId(lower)) continue;

          const uidSnap = await tx.get(db.collection("uids").doc(lower));
          if (!uidSnap.exists) {
            participantUid = candidate;
            lowerUid = lower;
            usedLowerUids.add(lower);
            break;
          }
        }

        if (!participantUid) {
          throw new IdAllocationError(
            "Could not allocate a unique participant UID.",
          );
        }

        assignedMembers.push({ ...m, participantUid, lowerUid });
      }

      tx.set(teamNameRef, {
        teamId,
        normalizedName,
        createdAt: now,
      });

      tx.set(teamRef, {
        id: teamId,
        name: teamName,
        normalizedName,
        college,
        difficulty,
        memberUids: assignedMembers.map((m) => m.participantUid),
        memberAuthUids: assignedMembers.map((m) => m.authUid),
        memberCount: assignedMembers.length,
        createdAt: now,
      });

      for (const m of assignedMembers) {
        tx.set(db.collection("uids").doc(m.lowerUid), {
          email: m.email,
          authUid: m.authUid,
        });

        tx.set(db.collection("users").doc(m.authUid), {
          participantUid: m.participantUid,
          teamId,
          displayName: m.name,
          email: m.email,
          college: m.college,
          mobile: m.mobile,
          role: "participant",
          disabled: false,
          createdAt: now,
        });
      }

      return {
        team: {
          id: teamId,
          name: teamName,
          college,
          difficulty,
        },
        participants: assignedMembers.map((m) => ({
          name: m.name,
          email: m.email,
          participantUid: m.participantUid,
        })),
      };
    });

    return jsonNoStore(
      { team: result.team, participants: result.participants },
      { status: 201 },
    );
  } catch (err) {
    await rollbackAuthUsers();
    if (err instanceof TeamNameTakenError) {
      return jsonNoStore(
        {
          error: TEAM_TAKEN_MSG,
          fieldErrors: { teamName: TEAM_TAKEN_MSG },
        },
        { status: 409 },
      );
    }
    if (err instanceof IdAllocationError) {
      console.error("[register] ID allocation failed:", err.message);
      return jsonNoStore(
        { error: "Registration service is busy. Please try again." },
        { status: 503 },
      );
    }
    console.error("[register] Error:", err);
    return jsonNoStore(
      { error: "Registration service error." },
      { status: 500 },
    );
  }
}
