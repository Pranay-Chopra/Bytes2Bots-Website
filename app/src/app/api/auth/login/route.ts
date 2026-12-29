import { getFirebaseWebApiKey, getSessionMaxAgeMs } from "@/lib/env";
import { resolveAdminRole } from "@/lib/auth/roles";
import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { isTeamUnregistered, setSessionCookie } from "@/lib/auth/session";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";

const INVALID_CREDENTIALS_MSG = "Invalid email/UID or password.";

function invalidCredentials() {
  return jsonNoStore({ error: INVALID_CREDENTIALS_MSG }, { status: 401 });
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

  if (!body || typeof body !== "object") {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  const { identifier, password } = body as {
    identifier?: unknown;
    password?: unknown;
  };

  if (
    typeof identifier !== "string" ||
    typeof password !== "string" ||
    identifier.trim().length === 0 ||
    identifier.trim().length > 254 ||
    password.length === 0 ||
    password.length > 1024
  ) {
    return jsonNoStore(
      { error: "Email/UID and password are required." },
      { status: 400 },
    );
  }

  try {
    const normalized = identifier.trim().toLowerCase();
    let email: string;

    if (normalized.includes("@")) {
      email = normalized;
    } else {
      if (!isSafeDocId(normalized)) return invalidCredentials();

      const uidDoc = await getAdminDb()
        .collection("uids")
        .doc(normalized)
        .get();
      const mappedEmail = uidDoc.exists ? uidDoc.data()?.email : undefined;
      if (typeof mappedEmail !== "string" || !mappedEmail.trim()) {
        return invalidCredentials();
      }
      email = mappedEmail.trim().toLowerCase();
    }

    const apiKey = getFirebaseWebApiKey();
    const authRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          returnSecureToken: true,
        }),
        cache: "no-store",
      },
    );

    const authData = (await authRes.json().catch(() => null)) as {
      idToken?: unknown;
      error?: { message?: string };
    } | null;

    if (!authRes.ok || typeof authData?.idToken !== "string") {
      const code = authData?.error?.message ?? "";
      if (code === "TOO_MANY_ATTEMPTS_TRY_LATER") {
        return jsonNoStore(
          { error: "Too many login attempts. Please try again later." },
          { status: 429 },
        );
      }
      if (code === "USER_DISABLED") {
        return jsonNoStore(
          { error: "This account has been disabled." },
          { status: 403 },
        );
      }
      return invalidCredentials();
    }

    const idToken = authData.idToken;
    const adminAuth = getAdminAuth();
    const decoded = await adminAuth.verifyIdToken(idToken, true);
    const verifiedEmail = decoded.email ? decoded.email.toLowerCase() : null;

    // Checked after password verification so admin emails cannot be enumerated.
    if (verifiedEmail && (await resolveAdminRole(verifiedEmail)) !== null) {
      return jsonNoStore(
        { error: "Admin accounts must sign in with OAuth." },
        { status: 403 },
      );
    }

    const userSnap = await getAdminDb()
      .collection("users")
      .doc(decoded.uid)
      .get();
    if (!userSnap.exists) {
      return jsonNoStore(
        { error: "This account is no longer active." },
        { status: 403 },
      );
    }

    const userData = userSnap.data();
    if (!userData || userData.disabled === true) {
      return jsonNoStore(
        { error: "This account has been disabled." },
        { status: 403 },
      );
    }

    const sessionCookie = await adminAuth.createSessionCookie(idToken, {
      expiresIn: getSessionMaxAgeMs(),
    });

    const response = jsonNoStore({
      user: {
        uid: decoded.uid,
        email: verifiedEmail,
        role: "participant",
        authType: "participant",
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
      },
    });
    setSessionCookie(response, sessionCookie);
    return response;
  } catch (err) {
    const firebaseCode =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    if (firebaseCode === "auth/user-disabled") {
      return jsonNoStore(
        { error: "This account has been disabled." },
        { status: 403 },
      );
    }
    console.error("[auth/login] Error:", err);
    return jsonNoStore(
      { error: "Authentication service error." },
      { status: 500 },
    );
  }
}
