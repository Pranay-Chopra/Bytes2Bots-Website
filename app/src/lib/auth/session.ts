import "server-only";
import { cookies } from "next/headers";
import { connection, type NextResponse } from "next/server";
import { getAllowedAdminProviders, getSessionMaxAgeMs } from "@/lib/env";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { isUnregistered } from "@/lib/payments/status";
import { resolveAdminRole } from "./roles";
import { jsonNoStore } from "./security";
import type { AuthSession, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "__session";

export function setSessionCookie(
  response: NextResponse,
  sessionCookie: string,
): void {
  const maxAgeMs = getSessionMaxAgeMs();
  response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(maxAgeMs / 1000),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/** Whether this team still has to be approved or pay before it can take part. */
export async function isTeamUnregistered(teamId: unknown): Promise<boolean> {
  if (typeof teamId !== "string" || !teamId) return false;
  const team = await getAdminDb().collection("teams").doc(teamId).get();
  return isUnregistered(team.data() ?? {});
}

/** The logged-in user, unless their team isn't registered yet. */
export async function getSession(): Promise<AuthSession | null> {
  const session = await getAccountSession();
  return session?.unregistered ? null : session;
}

/**
 * The logged-in user, including teams that aren't registered yet. Use only for
 * account and payment pages; everything else should use getSession().
 */
export async function getAccountSession(): Promise<AuthSession | null> {
  // Verifying the cookie reads the clock, which can't happen in a prerender.
  await connection();
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) return null;

  try {
    const decoded = await getAdminAuth().verifySessionCookie(
      sessionCookie,
      true,
    );
    const provider = decoded.firebase?.sign_in_provider ?? "";
    const email = decoded.email ? decoded.email.toLowerCase() : null;

    // Derive session type from Firebase's verified sign_in_provider so
    // admins cannot bypass OAuth via password login.
    if (provider === "password") {
      if (email && (await resolveAdminRole(email)) !== null) {
        return null;
      }

      const userSnap = await getAdminDb()
        .collection("users")
        .doc(decoded.uid)
        .get();
      if (!userSnap.exists) return null;

      const userData = userSnap.data();
      if (!userData || userData.disabled === true) return null;

      return {
        uid: decoded.uid,
        email,
        role: "participant",
        authType: "participant",
        provider,
        participantUid:
          typeof userData.participantUid === "string"
            ? userData.participantUid
            : null,
        teamId: typeof userData.teamId === "string" ? userData.teamId : null,
        unregistered: await isTeamUnregistered(userData.teamId),
        displayName:
          typeof userData.displayName === "string"
            ? userData.displayName
            : typeof decoded.name === "string"
              ? decoded.name
              : null,
      };
    }

    if (getAllowedAdminProviders().includes(provider)) {
      if (!email || decoded.email_verified !== true) return null;

      const role = await resolveAdminRole(email);
      if (!role) return null;

      return {
        uid: decoded.uid,
        email,
        role,
        authType: "admin",
        provider,
        participantUid: null,
        teamId: null,
        unregistered: false,
        displayName: typeof decoded.name === "string" ? decoded.name : null,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function requireRole(
  allowedRoles: readonly UserRole[],
): Promise<
  | { session: AuthSession; response: null }
  | { session: null; response: NextResponse }
> {
  const session = await getSession();
  if (!session) {
    return {
      session: null,
      response: jsonNoStore({ error: "Unauthorized." }, { status: 401 }),
    };
  }

  if (!allowedRoles.includes(session.role)) {
    return {
      session: null,
      response: jsonNoStore({ error: "Forbidden." }, { status: 403 }),
    };
  }

  return { session, response: null };
}
