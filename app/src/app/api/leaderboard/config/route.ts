import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { updateLeaderboardConfig } from "@/lib/leaderboard/queries";

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }

  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  const auth = await requireRole(["super_admin"]);
  if (!auth.session) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  const raw = body as { frozen?: unknown; hidden?: unknown };
  const hasFrozen = "frozen" in raw;
  const hasHidden = "hidden" in raw;

  if (!hasFrozen && !hasHidden) {
    return jsonNoStore(
      { error: "Provide frozen and/or hidden boolean fields." },
      { status: 400 },
    );
  }

  if (
    (hasFrozen && typeof raw.frozen !== "boolean") ||
    (hasHidden && typeof raw.hidden !== "boolean")
  ) {
    return jsonNoStore(
      { error: "frozen and hidden must be booleans." },
      { status: 400 },
    );
  }

  try {
    const config = await updateLeaderboardConfig({
      frozen: hasFrozen ? (raw.frozen as boolean) : undefined,
      hidden: hasHidden ? (raw.hidden as boolean) : undefined,
      updatedBy: auth.session.email ?? auth.session.uid,
    });
    return jsonNoStore({ config });
  } catch (err) {
    console.error("[leaderboard/config] Error updating config:", err);
    return jsonNoStore(
      { error: "Failed to update leaderboard settings." },
      { status: 500 },
    );
  }
}
