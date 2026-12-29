import { isValidDocId } from "@/lib/admin/queries";
import { jsonNoStore, verifySameOrigin } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { requestPayment } from "@/lib/payments/emails";
import { PaymentError } from "@/lib/payments/store";

type RouteContext = {
  params: Promise<{ teamId: string }>;
};

/** Emails an unpaid team its payment link. */
export async function POST(request: Request, context: RouteContext) {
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
    const emailSent = await requestPayment(teamId, request);
    return emailSent
      ? jsonNoStore({ emailSent })
      : jsonNoStore({ error: "The email couldn't be sent." }, { status: 502 });
  } catch (err) {
    if (err instanceof PaymentError) {
      return jsonNoStore({ error: err.message }, { status: err.status });
    }
    console.error("[admin/teams/payment-request] Error:", err);
    return jsonNoStore(
      { error: "Failed to request payment." },
      { status: 500 },
    );
  }
}
