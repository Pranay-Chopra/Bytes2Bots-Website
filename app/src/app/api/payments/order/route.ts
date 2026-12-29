import { jsonNoStore, verifySameOrigin } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { createTeamOrder, PaymentError } from "@/lib/payments/store";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  const auth = await requireRole(["participant"]);
  if (!auth.session) return auth.response;
  if (!auth.session.teamId) {
    return jsonNoStore({ error: "You're not in a team." }, { status: 409 });
  }

  try {
    return jsonNoStore({ ...(await createTeamOrder(auth.session.teamId)) });
  } catch (err) {
    if (err instanceof PaymentError) {
      return jsonNoStore({ error: err.message }, { status: err.status });
    }
    console.error("[payments/order] Error:", err);
    return jsonNoStore(
      { error: "Payments are unavailable right now. Please try again later." },
      { status: 503 },
    );
  }
}
