import { getAdminOverview } from "@/lib/admin/queries";
import { jsonNoStore } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { ADMIN_ROLES } from "@/lib/auth/types";

export async function GET() {
  const auth = await requireRole(ADMIN_ROLES);
  if (!auth.session) return auth.response;

  try {
    const overview = await getAdminOverview();
    return jsonNoStore({ overview });
  } catch (err) {
    console.error("[admin/overview] Error:", err);
    return jsonNoStore(
      { error: "Failed to load admin overview." },
      { status: 500 },
    );
  }
}
