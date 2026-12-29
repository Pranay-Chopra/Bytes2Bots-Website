import { validatePaymentVerification } from "razorpay/dist/utils/razorpay-utils";
import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getRazorpay, getRazorpayKeySecret } from "@/lib/payments/razorpay";
import { markOrderPaid, orderBelongsToTeam } from "@/lib/payments/store";

/** Called by the browser after checkout, so the page updates straight away. */
export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }
  const auth = await requireRole(["participant"]);
  if (!auth.session) return auth.response;

  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const orderId = body?.razorpay_order_id;
  const paymentId = body?.razorpay_payment_id;
  const signature = body?.razorpay_signature;
  if (
    typeof orderId !== "string" ||
    typeof paymentId !== "string" ||
    typeof signature !== "string" ||
    !isSafeDocId(orderId)
  ) {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  try {
    const valid = validatePaymentVerification(
      { order_id: orderId, payment_id: paymentId },
      signature,
      getRazorpayKeySecret(),
    );
    if (
      !valid ||
      !auth.session.teamId ||
      !(await orderBelongsToTeam(orderId, auth.session.teamId))
    ) {
      return jsonNoStore({ error: "Invalid payment." }, { status: 400 });
    }

    const payment = await getRazorpay().payments.fetch(paymentId);
    // Not captured yet: the payment.captured webhook will finish the job.
    if (payment.status !== "captured") return jsonNoStore({ paid: false });

    await markOrderPaid({
      orderId,
      paymentId,
      amountPaise: Number(payment.amount),
    });
    return jsonNoStore({ paid: true });
  } catch (err) {
    console.error("[payments/verify] Error:", err);
    return jsonNoStore(
      { error: "Couldn't confirm the payment yet." },
      { status: 500 },
    );
  }
}
