import { jsonNoStore } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { ADMIN_ROLES } from "@/lib/auth/types";
import {
  getTeamMembersBreakdown,
  isValidTeamDocId,
} from "@/lib/leaderboard/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ teamId: string }> },
) {
  const auth = await requireRole(ADMIN_ROLES);
  if (!auth.session) return auth.response;

  const { teamId } = await context.params;
  if (!isValidTeamDocId(teamId)) {
    return jsonNoStore({ error: "Invalid team ID." }, { status: 400 });
  }

  const url = new URL(request.url);
  const viewLive = url.searchParams.get("view") === "live";

  try {
    const detail = await getTeamMembersBreakdown({ teamId, viewLive });
    if (!detail) {
      return jsonNoStore({ error: "Team not found." }, { status: 404 });
    }
    return jsonNoStore(detail);
  } catch (err) {
    console.error("[leaderboard/team] Error loading members:", err);
    return jsonNoStore(
      { error: "Failed to load team breakdown." },
      { status: 500 },
    );
  }
}
