import { revalidateTag } from "next/cache";
import {
  AdminConflictError,
  AdminNotFoundError,
  AdminValidationError,
  deleteTeam,
  getTeamDetail,
  isDifficultyOption,
  isValidDocId,
  updateTeam,
} from "@/lib/admin/queries";
import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { LEADERBOARD_TEAMS_TAG } from "@/lib/leaderboard/queries";

type RouteContext = {
  params: Promise<{ teamId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  void request;
  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  const { teamId } = await context.params;
  if (!isValidDocId(teamId)) {
    return jsonNoStore({ error: "Invalid team ID." }, { status: 400 });
  }

  try {
    const team = await getTeamDetail(teamId);
    if (!team) {
      return jsonNoStore({ error: "Team not found." }, { status: 404 });
    }
    return jsonNoStore({ team });
  } catch (err) {
    console.error("[admin/teams/detail] Error:", err);
    return jsonNoStore(
      { error: "Failed to load team details." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  const { teamId } = await context.params;
  if (!isValidDocId(teamId)) {
    return jsonNoStore({ error: "Invalid team ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  const raw = body as {
    name?: unknown;
    college?: unknown;
    difficulty?: unknown;
  };
  const hasName = "name" in raw;
  const hasCollege = "college" in raw;
  const hasDifficulty = "difficulty" in raw;

  if (!hasName && !hasCollege && !hasDifficulty) {
    return jsonNoStore(
      { error: "Provide name, college, and/or difficulty to update." },
      { status: 400 },
    );
  }
  if (hasName && typeof raw.name !== "string") {
    return jsonNoStore(
      { error: "Team name must be a string." },
      { status: 400 },
    );
  }
  if (hasCollege && typeof raw.college !== "string") {
    return jsonNoStore({ error: "College must be a string." }, { status: 400 });
  }
  if (hasDifficulty && !isDifficultyOption(raw.difficulty)) {
    return jsonNoStore(
      { error: "Difficulty must be EAS, MED, or HRD." },
      { status: 400 },
    );
  }

  try {
    const team = await updateTeam({
      teamId,
      name: hasName ? (raw.name as string) : undefined,
      college: hasCollege ? (raw.college as string) : undefined,
      difficulty: hasDifficulty
        ? (raw.difficulty as "EAS" | "MED" | "HRD")
        : undefined,
    });
    revalidateTag(LEADERBOARD_TEAMS_TAG, { expire: 0 });
    return jsonNoStore({ team });
  } catch (err) {
    if (err instanceof AdminValidationError) {
      return jsonNoStore({ error: err.message }, { status: 400 });
    }
    if (err instanceof AdminNotFoundError) {
      return jsonNoStore({ error: err.message }, { status: 404 });
    }
    if (err instanceof AdminConflictError) {
      return jsonNoStore({ error: err.message }, { status: 409 });
    }
    console.error("[admin/teams/patch] Error:", err);
    return jsonNoStore({ error: "Failed to update team." }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }

  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  const { teamId } = await context.params;
  if (!isValidDocId(teamId)) {
    return jsonNoStore({ error: "Invalid team ID." }, { status: 400 });
  }

  try {
    const result = await deleteTeam(teamId);
    revalidateTag(LEADERBOARD_TEAMS_TAG, { expire: 0 });
    return jsonNoStore(result);
  } catch (err) {
    if (err instanceof AdminNotFoundError) {
      return jsonNoStore({ error: err.message }, { status: 404 });
    }
    console.error("[admin/teams/delete] Error:", err);
    return jsonNoStore({ error: "Failed to delete team." }, { status: 500 });
  }
}
