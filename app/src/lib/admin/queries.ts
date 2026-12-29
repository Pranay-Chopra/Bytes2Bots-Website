import "server-only";
import { isSafeDocId } from "@/lib/auth/security";
import { isAdminRole, type AdminRole } from "@/lib/auth/types";
import {
  getAdminEmailDomain,
  getSuperAdminDefaultIds,
  getSuperAdminEmails,
} from "@/lib/env";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { toPaymentInfo } from "@/lib/payments/store";
import {
  DIFFICULTY_OPTIONS,
  type DifficultyOption,
} from "@/lib/registration/types";
import {
  hashTeamName,
  normalizeTeamName,
  toTeamUidSlug,
} from "@/lib/registration/uid";
import type {
  AdminAccountEntry,
  AdminOverview,
  AdminTeamDetail,
  AdminTeamMember,
  AdminTeamSummary,
} from "./types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class AdminNotFoundError extends Error {}
export class AdminConflictError extends Error {}
export class AdminValidationError extends Error {}
export class AdminForbiddenError extends Error {}

export function isValidDocId(id: string): boolean {
  return isSafeDocId(id) && !/^__.*__$/.test(id);
}

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email) || !isValidDocId(email)) return null;
  return email;
}

export function isDifficultyOption(value: unknown): value is DifficultyOption {
  return (
    typeof value === "string" &&
    (DIFFICULTY_OPTIONS as readonly string[]).includes(value)
  );
}

function toIsoString(value: unknown): string | null {
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    if (date instanceof Date && Number.isFinite(date.getTime())) {
      return date.toISOString();
    }
  }
  return null;
}

function getErrorCode(err: unknown): string {
  return err && typeof err === "object" && "code" in err
    ? String((err as { code?: unknown }).code)
    : "";
}

export function getEnvSuperAdminEmails(): Set<string> {
  const set = new Set<string>();
  for (const email of getSuperAdminEmails()) {
    const normalized = email.trim().toLowerCase();
    if (normalized) set.add(normalized);
  }
  const domain = getAdminEmailDomain()?.trim().toLowerCase() ?? "";
  if (domain) {
    for (const id of getSuperAdminDefaultIds()) {
      const cleanId = id.trim().toLowerCase();
      if (cleanId) set.add(`${cleanId}@${domain}`);
    }
  }
  return set;
}

async function revokeAuthSessionByEmail(email: string): Promise<void> {
  const adminAuth = getAdminAuth();
  try {
    const user = await adminAuth.getUserByEmail(email);
    await adminAuth.revokeRefreshTokens(user.uid);
  } catch (err) {
    if (getErrorCode(err) !== "auth/user-not-found") {
      console.error("[admin] Failed to revoke refresh tokens:", email, err);
    }
  }
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const db = getAdminDb();
  const [teamsSnap, adminsSnap, lbConfigSnap] = await Promise.all([
    db.collection("teams").get(),
    db.collection("admins").get(),
    db.collection("config").doc("leaderboard").get(),
  ]);

  const byDifficulty: Record<DifficultyOption, number> = {
    EAS: 0,
    MED: 0,
    HRD: 0,
  };
  let totalParticipants = 0;

  for (const doc of teamsSnap.docs) {
    const d = doc.data();
    if (isDifficultyOption(d.difficulty)) {
      byDifficulty[d.difficulty] += 1;
    }
    const count = Array.isArray(d.memberAuthUids)
      ? d.memberAuthUids.length
      : typeof d.memberCount === "number" && Number.isFinite(d.memberCount)
        ? Math.max(0, Math.floor(d.memberCount))
        : 0;
    totalParticipants += count;
  }

  const activeAdmins = new Set<string>(getEnvSuperAdminEmails());
  for (const doc of adminsSnap.docs) {
    const d = doc.data();
    if (d.active !== false && isAdminRole(d.role)) {
      activeAdmins.add(doc.id.trim().toLowerCase());
    }
  }

  const lbData = lbConfigSnap.exists ? (lbConfigSnap.data() ?? {}) : {};

  return {
    totalTeams: teamsSnap.size,
    totalParticipants,
    byDifficulty,
    totalAdmins: activeAdmins.size,
    leaderboard: {
      hidden: lbData.hidden !== false,
      frozen: lbData.frozen === true,
      frozenAt: toIsoString(lbData.frozenAt),
    },
  };
}

export async function listTeams(): Promise<AdminTeamSummary[]> {
  const snap = await getAdminDb().collection("teams").get();
  const teams: AdminTeamSummary[] = [];

  for (const doc of snap.docs) {
    const d = doc.data();
    if (!isDifficultyOption(d.difficulty)) continue;
    const memberCount = Array.isArray(d.memberAuthUids)
      ? d.memberAuthUids.length
      : typeof d.memberCount === "number" && Number.isFinite(d.memberCount)
        ? Math.max(0, Math.floor(d.memberCount))
        : 0;

    teams.push({
      id: doc.id,
      name: typeof d.name === "string" ? d.name : doc.id,
      college: typeof d.college === "string" ? d.college : "",
      difficulty: d.difficulty,
      memberCount,
      payment: toPaymentInfo(d),
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    });
  }

  teams.sort((a, b) => {
    const aMs = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bMs = b.createdAt ? Date.parse(b.createdAt) : 0;
    if (bMs !== aMs) return bMs - aMs;
    return a.name.localeCompare(b.name);
  });

  return teams;
}

export async function getTeamDetail(
  teamId: string,
): Promise<AdminTeamDetail | null> {
  const db = getAdminDb();
  const teamSnap = await db.collection("teams").doc(teamId).get();
  if (!teamSnap.exists) return null;

  const d = teamSnap.data() ?? {};
  const difficulty: DifficultyOption = isDifficultyOption(d.difficulty)
    ? d.difficulty
    : "EAS";
  const authUids = Array.isArray(d.memberAuthUids)
    ? d.memberAuthUids.filter(
        (id): id is string => typeof id === "string" && isValidDocId(id),
      )
    : [];

  let members: AdminTeamMember[] = [];
  if (authUids.length > 0) {
    const userRefs = authUids.map((uid) => db.collection("users").doc(uid));
    const userSnaps = await db.getAll(...userRefs);
    members = authUids.map((authUid, i) => {
      const u = userSnaps[i]?.exists ? (userSnaps[i].data() ?? {}) : {};
      return {
        authUid,
        participantUid:
          typeof u.participantUid === "string" ? u.participantUid : authUid,
        displayName:
          typeof u.displayName === "string" ? u.displayName : "Unknown",
        email: typeof u.email === "string" ? u.email : "",
        college: typeof u.college === "string" ? u.college : "",
        mobile: typeof u.mobile === "string" ? u.mobile : "",
        gender: typeof u.gender === "string" ? u.gender : "",
        ieeeNumber: typeof u.ieeeNumber === "string" ? u.ieeeNumber : "",
        disabled: u.disabled === true,
        createdAt: toIsoString(u.createdAt),
      };
    });
    members.sort((a, b) => a.participantUid.localeCompare(b.participantUid));
  }

  return {
    id: teamSnap.id,
    name: typeof d.name === "string" ? d.name : teamSnap.id,
    college: typeof d.college === "string" ? d.college : "",
    difficulty,
    memberCount: Math.max(members.length, authUids.length),
    payment: toPaymentInfo(d),
    createdAt: toIsoString(d.createdAt),
    updatedAt: toIsoString(d.updatedAt),
    members,
  };
}

export async function updateTeam(options: {
  teamId: string;
  name?: string;
  college?: string;
  difficulty?: DifficultyOption;
}): Promise<AdminTeamSummary> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(options.teamId);
  const now = new Date().toISOString();

  if (options.name !== undefined) {
    const trimmed = options.name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      throw new AdminValidationError(
        "Team name must be between 2 and 80 characters.",
      );
    }
    if (toTeamUidSlug(trimmed).length < 2) {
      throw new AdminValidationError(
        "Team name must contain at least 2 letters or numbers.",
      );
    }
  }

  if (options.college !== undefined) {
    const trimmed = options.college.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      throw new AdminValidationError(
        "College must be between 2 and 120 characters.",
      );
    }
  }

  return db.runTransaction(async (tx) => {
    const teamSnap = await tx.get(teamRef);
    if (!teamSnap.exists) {
      throw new AdminNotFoundError("Team not found.");
    }

    const current = teamSnap.data() ?? {};
    const currentName =
      typeof current.name === "string" ? current.name : teamSnap.id;
    const currentCollege =
      typeof current.college === "string" ? current.college : "";
    const currentDifficulty: DifficultyOption = isDifficultyOption(
      current.difficulty,
    )
      ? current.difficulty
      : "EAS";

    const nextName =
      options.name !== undefined ? options.name.trim() : currentName;
    const nextCollege =
      options.college !== undefined ? options.college.trim() : currentCollege;
    const nextDifficulty = options.difficulty ?? currentDifficulty;

    const oldSlug =
      typeof current.uidSlug === "string" && current.uidSlug.length > 0
        ? current.uidSlug
        : toTeamUidSlug(currentName);
    const newSlug = toTeamUidSlug(nextName);
    const newNormalized = normalizeTeamName(nextName);
    const oldHash = oldSlug ? hashTeamName(oldSlug.toLowerCase()) : null;
    const newHash = hashTeamName(newSlug.toLowerCase());

    const newNameRef = db.collection("teamNames").doc(newHash);
    const oldNameRef = oldHash ? db.collection("teamNames").doc(oldHash) : null;

    if (newHash !== oldHash) {
      const [newNameSnap, oldNameSnap] = await Promise.all([
        tx.get(newNameRef),
        oldNameRef ? tx.get(oldNameRef) : Promise.resolve(null),
      ]);

      if (newNameSnap.exists && newNameSnap.data()?.teamId !== options.teamId) {
        throw new AdminConflictError("Another team already uses that name.");
      }

      tx.set(newNameRef, {
        teamId: options.teamId,
        normalizedName: newNormalized,
        uidSlug: newSlug,
        createdAt:
          typeof current.createdAt === "string" ? current.createdAt : now,
        updatedAt: now,
      });

      if (
        oldNameRef &&
        oldNameSnap?.exists &&
        oldNameSnap.data()?.teamId === options.teamId
      ) {
        tx.delete(oldNameRef);
      }
    } else if (oldNameRef) {
      const existingSnap = await tx.get(oldNameRef);
      if (
        existingSnap.exists &&
        existingSnap.data()?.teamId === options.teamId
      ) {
        tx.update(oldNameRef, {
          normalizedName: newNormalized,
          updatedAt: now,
        });
      }
    }

    tx.update(teamRef, {
      name: nextName,
      normalizedName: newNormalized,
      uidSlug: newSlug,
      college: nextCollege,
      difficulty: nextDifficulty,
      updatedAt: now,
    });

    const memberCount = Array.isArray(current.memberAuthUids)
      ? current.memberAuthUids.length
      : typeof current.memberCount === "number" &&
          Number.isFinite(current.memberCount)
        ? Math.max(0, Math.floor(current.memberCount))
        : 0;

    return {
      id: options.teamId,
      name: nextName,
      college: nextCollege,
      difficulty: nextDifficulty,
      memberCount,
      payment: toPaymentInfo(current),
      createdAt: toIsoString(current.createdAt),
      updatedAt: now,
    };
  });
}

export async function deleteTeam(teamId: string): Promise<{
  deletedTeamId: string;
  deletedMembers: number;
  authCleanupWarnings: string[];
}> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);
  const teamSnap = await teamRef.get();
  if (!teamSnap.exists) {
    throw new AdminNotFoundError("Team not found.");
  }

  const data = teamSnap.data() ?? {};
  const authUids = Array.isArray(data.memberAuthUids)
    ? [
        ...new Set(
          data.memberAuthUids.filter(
            (id): id is string => typeof id === "string" && isValidDocId(id),
          ),
        ),
      ]
    : [];

  const lowerParticipantUids = new Set<string>();
  if (Array.isArray(data.memberUids)) {
    for (const uid of data.memberUids) {
      if (typeof uid === "string") {
        const lower = uid.trim().toLowerCase();
        if (isValidDocId(lower)) lowerParticipantUids.add(lower);
      }
    }
  }

  if (authUids.length > 0) {
    const userSnaps = await db.getAll(
      ...authUids.map((uid) => db.collection("users").doc(uid)),
    );
    for (const snap of userSnaps) {
      if (!snap.exists) continue;
      const u = snap.data() ?? {};
      if (typeof u.participantUid === "string") {
        const lower = u.participantUid.trim().toLowerCase();
        if (isValidDocId(lower)) lowerParticipantUids.add(lower);
      }
    }
  }

  const slug =
    typeof data.uidSlug === "string" && data.uidSlug.length > 0
      ? data.uidSlug
      : typeof data.name === "string"
        ? toTeamUidSlug(data.name)
        : "";
  const teamNameHash = slug ? hashTeamName(slug.toLowerCase()) : null;
  const teamNameSnap = teamNameHash
    ? await db.collection("teamNames").doc(teamNameHash).get()
    : null;

  const batch = db.batch();
  batch.delete(teamRef);
  batch.delete(db.collection("teamScores").doc(teamId));

  if (teamNameSnap?.exists && teamNameSnap.data()?.teamId === teamId) {
    batch.delete(teamNameSnap.ref);
  }
  for (const lowerUid of lowerParticipantUids) {
    batch.delete(db.collection("uids").doc(lowerUid));
  }
  for (const authUid of authUids) {
    batch.delete(db.collection("users").doc(authUid));
    batch.delete(db.collection("memberScores").doc(authUid));
  }
  await batch.commit();

  const adminAuth = getAdminAuth();
  const authCleanupWarnings: string[] = [];
  const results = await Promise.allSettled(
    authUids.map((uid) => adminAuth.deleteUser(uid)),
  );
  results.forEach((res, idx) => {
    if (res.status === "rejected") {
      if (getErrorCode(res.reason) !== "auth/user-not-found") {
        const failedUid = authUids[idx];
        console.error(
          "[admin] Failed to delete Auth user during team removal:",
          failedUid,
          res.reason,
        );
        authCleanupWarnings.push(failedUid);
      }
    }
  });

  return {
    deletedTeamId: teamId,
    deletedMembers: authUids.length,
    authCleanupWarnings,
  };
}

export async function listAdmins(): Promise<AdminAccountEntry[]> {
  const envEmails = getEnvSuperAdminEmails();
  const snap = await getAdminDb().collection("admins").get();
  const byEmail = new Map<string, AdminAccountEntry>();

  for (const email of envEmails) {
    byEmail.set(email, {
      email,
      role: "super_admin",
      active: true,
      source: "env",
      addedBy: null,
      updatedAt: null,
    });
  }

  for (const doc of snap.docs) {
    const email = doc.id.trim().toLowerCase();
    if (envEmails.has(email)) continue;
    const d = doc.data();
    const role: AdminRole = isAdminRole(d.role) ? d.role : "problem_admin";
    byEmail.set(email, {
      email,
      role,
      active: d.active !== false,
      source: "firestore",
      addedBy: typeof d.addedBy === "string" ? d.addedBy : null,
      updatedAt: toIsoString(d.updatedAt ?? d.createdAt),
    });
  }

  return [...byEmail.values()].sort((a, b) => {
    if (a.source !== b.source) return a.source === "env" ? -1 : 1;
    return a.email.localeCompare(b.email);
  });
}

export async function createAdmin(options: {
  email: string;
  role: AdminRole;
  addedBy: string;
}): Promise<AdminAccountEntry> {
  const email = normalizeEmail(options.email);
  if (!email) {
    throw new AdminValidationError("Enter a valid admin email address.");
  }
  if (getEnvSuperAdminEmails().has(email)) {
    throw new AdminConflictError(
      "This email is already configured as an environment super admin.",
    );
  }

  const ref = getAdminDb().collection("admins").doc(email);
  const existing = await ref.get();
  if (existing.exists) {
    throw new AdminConflictError(
      "An admin entry for this email already exists.",
    );
  }

  const now = new Date().toISOString();
  await ref.set({
    email,
    role: options.role,
    active: true,
    addedBy: options.addedBy,
    createdAt: now,
    updatedAt: now,
  });

  return {
    email,
    role: options.role,
    active: true,
    source: "firestore",
    addedBy: options.addedBy,
    updatedAt: now,
  };
}

export async function updateAdmin(options: {
  email: string;
  actorEmail: string | null;
  role?: AdminRole;
  active?: boolean;
}): Promise<AdminAccountEntry> {
  const email = normalizeEmail(options.email);
  if (!email) {
    throw new AdminValidationError("Invalid admin email.");
  }
  if (getEnvSuperAdminEmails().has(email)) {
    throw new AdminForbiddenError(
      "Environment super admins must be changed in deployment env vars.",
    );
  }

  const isSelf =
    options.actorEmail !== null &&
    options.actorEmail.trim().toLowerCase() === email;
  if (isSelf) {
    if (options.active === false) {
      throw new AdminForbiddenError("You cannot deactivate your own account.");
    }
    if (options.role !== undefined && options.role !== "super_admin") {
      throw new AdminForbiddenError("You cannot demote your own account.");
    }
  }

  const ref = getAdminDb().collection("admins").doc(email);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminNotFoundError("Admin entry not found.");
  }

  const current = snap.data() ?? {};
  const nextRole: AdminRole =
    options.role ??
    (isAdminRole(current.role) ? current.role : "problem_admin");
  const nextActive = options.active ?? current.active !== false;
  const now = new Date().toISOString();

  await ref.set(
    {
      role: nextRole,
      active: nextActive,
      updatedAt: now,
    },
    { merge: true },
  );

  if (
    options.active === false ||
    (options.role && options.role !== current.role)
  ) {
    await revokeAuthSessionByEmail(email);
  }

  return {
    email,
    role: nextRole,
    active: nextActive,
    source: "firestore",
    addedBy: typeof current.addedBy === "string" ? current.addedBy : null,
    updatedAt: now,
  };
}

export async function deleteAdmin(options: {
  email: string;
  actorEmail: string | null;
}): Promise<void> {
  const email = normalizeEmail(options.email);
  if (!email) {
    throw new AdminValidationError("Invalid admin email.");
  }
  if (getEnvSuperAdminEmails().has(email)) {
    throw new AdminForbiddenError(
      "Environment super admins must be removed in deployment env vars.",
    );
  }
  if (
    options.actorEmail !== null &&
    options.actorEmail.trim().toLowerCase() === email
  ) {
    throw new AdminForbiddenError("You cannot remove your own admin account.");
  }

  const ref = getAdminDb().collection("admins").doc(email);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AdminNotFoundError("Admin entry not found.");
  }

  await ref.delete();
  await revokeAuthSessionByEmail(email);
}
