import { listTeams } from "@/lib/admin/queries";
import { jsonNoStore } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";

export async function GET() {
  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  try {
    const teams = await listTeams();
    return jsonNoStore({ teams });
  } catch (err) {
    console.error("[admin/teams] Error:", err);
    return jsonNoStore({ error: "Failed to load teams." }, { status: 500 });
  }
}
