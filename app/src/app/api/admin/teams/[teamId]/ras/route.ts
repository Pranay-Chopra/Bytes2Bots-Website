import { isValidDocId } from "@/lib/admin/queries";
import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { requestPayment } from "@/lib/payments/emails";
import { PaymentError, reviewRas } from "@/lib/payments/store";

type RouteContext = {
  params: Promise<{ teamId: string }>;
};

/** Approves or rejects a pending RAS team. Approved teams are asked to pay. */
export async function POST(request: Request, context: RouteContext) {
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
  const body = (await request.json().catch(() => null)) as {
    status?: unknown;
  } | null;
  const status = body?.status;
  if (status !== "verified" && status !== "rejected") {
    return jsonNoStore(
      { error: "Status must be verified or rejected." },
      { status: 400 },
    );
  }

  try {
    const payment = await reviewRas(teamId, status, auth.session.email);
    const emailSent =
      status === "verified" ? await requestPayment(teamId, request) : null;
    return jsonNoStore({ payment, emailSent });
  } catch (err) {
    if (err instanceof PaymentError) {
      return jsonNoStore({ error: err.message }, { status: err.status });
    }
    console.error("[admin/teams/ras] Error:", err);
    return jsonNoStore({ error: "Failed to save review." }, { status: 500 });
  }
}
