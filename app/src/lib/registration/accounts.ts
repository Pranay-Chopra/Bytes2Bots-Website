import "server-only";
import { resolveAdminRole } from "@/lib/auth/roles";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { releaseCheckout } from "@/lib/payments/store";
import { RegistrationError, type MemberAccount } from "./team";
import type { ValidatedMember } from "./validate";

const EMAIL_TAKEN_MSG = "An account with this email already exists.";
const FRESH_MS = 2 * 60 * 1000;

function getErrorCode(err: unknown): string {
  return err && typeof err === "object" && "code" in err
    ? String((err as { code?: unknown }).code)
    : "";
}

export async function deleteAccounts(authUids: string[]): Promise<void> {
  if (authUids.length === 0) return;
  const { errors } = await getAdminAuth().deleteUsers(authUids);
  for (const { index, error } of errors) {
    console.error("[register] Failed to delete:", authUids[index], error);
  }
}

/** Frees an email left behind by a registration that was never paid for. */
async function releaseEmail(email: string): Promise<boolean> {
  const user = await getAdminAuth().getUserByEmail(email);
  const profile = await getAdminDb().collection("users").doc(user.uid).get();
  if (profile.exists) return false;

  const abandoned = await releaseCheckout(user.uid);
  if (abandoned === "paid") return false;
  if (abandoned) {
    await deleteAccounts(abandoned);
    return true;
  }
  // No checkout yet: another request may be creating it right now.
  if (Date.now() - Date.parse(user.metadata.creationTime) < FRESH_MS) {
    return false;
  }
  await deleteAccounts([user.uid]);
  return true;
}

function toFieldError(err: unknown, index: number): unknown {
  const fail = (status: number, field: string, message: string) =>
    new RegistrationError(message, status, {
      [`members.${index}.${field}`]: message,
    });
  switch (getErrorCode(err)) {
    case "auth/email-already-exists":
      return fail(409, "email", EMAIL_TAKEN_MSG);
    case "auth/invalid-email":
      return fail(400, "email", "Enter a valid email address.");
    case "auth/invalid-password":
      return fail(
        400,
        "password",
        "Password must be between 8 and 128 characters.",
      );
    default:
      return err;
  }
}

/**
 * Creates a Firebase Auth account per member. They can't log in until
 * writeTeam() adds their profile. Leaves nothing behind if it throws.
 */
export async function createAccounts(
  members: ValidatedMember[],
): Promise<MemberAccount[]> {
  // Match the generic duplicate-email response so admin emails stay private.
  const adminRoles = await Promise.all(
    members.map((m) => resolveAdminRole(m.email)),
  );
  const fieldErrors: Record<string, string> = {};
  adminRoles.forEach((role, i) => {
    if (role !== null) fieldErrors[`members.${i}.email`] = EMAIL_TAKEN_MSG;
  });
  if (Object.keys(fieldErrors).length > 0) {
    throw new RegistrationError(EMAIL_TAKEN_MSG, 409, fieldErrors);
  }

  const accounts: MemberAccount[] = [];
  for (const [i, { password, ...member }] of members.entries()) {
    const create = () =>
      getAdminAuth().createUser({
        email: member.email,
        password,
        displayName: member.name,
      });
    try {
      const user = await create().catch(async (err) => {
        if (
          getErrorCode(err) === "auth/email-already-exists" &&
          (await releaseEmail(member.email))
        ) {
          return create();
        }
        throw err;
      });
      accounts.push({ ...member, authUid: user.uid });
    } catch (err) {
      await deleteAccounts(accounts.map((a) => a.authUid));
      throw toFieldError(err, i);
    }
  }
  return accounts;
}
