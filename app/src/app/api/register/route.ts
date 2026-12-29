import { resolveAdminRole } from "@/lib/auth/roles";
import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { toPaymentInfo } from "@/lib/payments/store";
import type { Gender, RegistrationResult } from "@/lib/registration/types";
import {
  formatParticipantUid,
  generateTeamId,
  hashTeamName,
  normalizeTeamName,
  toTeamUidSlug,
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

  const { teamName, college, difficulty, allRasMembers, members } = parsed.data;
  const pricing = {
    allGirls: members.every((m) => m.gender === "female"),
    rasStatus: allRasMembers ? ("pending" as const) : ("none" as const),
  };
  const normalizedName = normalizeTeamName(teamName);
  const teamSlug = toTeamUidSlug(teamName);
  if (teamSlug.length < 2) {
    return jsonNoStore(
      {
        error: "Please fix the highlighted fields.",
        fieldErrors: {
          teamName: "Team name must contain at least 2 letters or numbers.",
        },
      },
      { status: 400 },
    );
  }
  const teamNameHash = hashTeamName(teamSlug.toLowerCase());
  const db = getAdminDb();
  const adminAuth = getAdminAuth();
  const createdAuthUids: string[] = [];

  async function rollbackAuthUsers() {
    const uids = createdAuthUids.splice(0);
    if (uids.length === 0) return;
    const results = await Promise.allSettled(
      uids.map((uid) => adminAuth.deleteUser(uid)),
    );
    results.forEach((res, idx) => {
      if (res.status === "rejected") {
        console.error(
          "[register] Failed to rollback auth user:",
          uids[idx],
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
      gender: Gender;
      ieeeNumber: string | null;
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
          gender: m.gender,
          ieeeNumber: m.ieeeNumber,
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

      const assignedMembers: Array<{
        authUid: string;
        name: string;
        college: string;
        mobile: string;
        email: string;
        gender: Gender;
        ieeeNumber: string | null;
        participantUid: string;
        lowerUid: string;
      }> = [];

      for (let i = 0; i < createdMembers.length; i++) {
        const m = createdMembers[i];
        const participantUid = formatParticipantUid(teamSlug, i);
        const lowerUid = participantUid.toLowerCase();
        if (!isSafeDocId(lowerUid)) {
          throw new IdAllocationError("Generated participant UID is invalid.");
        }

        const uidSnap = await tx.get(db.collection("uids").doc(lowerUid));
        if (uidSnap.exists) {
          throw new TeamNameTakenError();
        }

        assignedMembers.push({ ...m, participantUid, lowerUid });
      }

      tx.set(teamNameRef, {
        teamId,
        normalizedName,
        uidSlug: teamSlug,
        createdAt: now,
      });

      tx.set(teamRef, {
        id: teamId,
        name: teamName,
        normalizedName,
        uidSlug: teamSlug,
        college,
        difficulty,
        memberUids: assignedMembers.map((m) => m.participantUid),
        memberAuthUids: assignedMembers.map((m) => m.authUid),
        memberCount: assignedMembers.length,
        ...pricing,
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
          gender: m.gender,
          ieeeNumber: m.ieeeNumber,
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
        payment: toPaymentInfo(pricing),
      };
    });

    return jsonNoStore(
      {
        team: result.team,
        participants: result.participants,
        payment: result.payment,
      },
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
