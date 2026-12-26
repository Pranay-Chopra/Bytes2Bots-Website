import { jsonNoStore } from "@/lib/auth/security";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/types";
import {
  getLeaderboardConfig,
  getLeaderboardData,
  parseDifficultyFilter,
} from "@/lib/leaderboard/queries";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return jsonNoStore({ error: "Unauthorized." }, { status: 401 });
  }

  const url = new URL(request.url);
  const difficulty = parseDifficultyFilter(url.searchParams.get("difficulty"));
  if (!difficulty) {
    return jsonNoStore(
      { error: "Invalid difficulty filter. Use ALL, EAS, MED, or HRD." },
      { status: 400 },
    );
  }

  try {
    const isAdmin = isAdminRole(session.role);
    const config = await getLeaderboardConfig();

    if (!isAdmin && config.hidden) {
      return jsonNoStore(
        { error: "Leaderboard is restricted to admins." },
        { status: 403 },
      );
    }

    const viewLive = isAdmin && url.searchParams.get("view") === "live";
    const data = await getLeaderboardData({
      difficulty,
      isAdmin,
      viewerTeamId: session.teamId,
      viewLive,
      config,
    });

    return jsonNoStore(data);
  } catch (err) {
    console.error("[leaderboard] Error loading rankings:", err);
    return jsonNoStore(
      { error: "Failed to load leaderboard." },
      { status: 500 },
    );
  }
}
