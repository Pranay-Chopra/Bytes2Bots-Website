import { jsonNoStore, verifySameOrigin } from "@/lib/auth/security";
import { getAccountSession } from "@/lib/auth/session";
import { createTeamOrder, PaymentError } from "@/lib/payments/store";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  const session = await getAccountSession();
  if (!session) return jsonNoStore({ error: "Unauthorized." }, { status: 401 });
  if (!session.teamId) {
    return jsonNoStore({ error: "You're not in a team." }, { status: 409 });
  }

  try {
    return jsonNoStore({ ...(await createTeamOrder(session.teamId)) });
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
