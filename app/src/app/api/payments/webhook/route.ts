import { validateWebhookSignature } from "razorpay/dist/utils/razorpay-utils";
import { jsonNoStore } from "@/lib/auth/security";
import { getRazorpayWebhookSecret } from "@/lib/payments/razorpay";
import { processSettlement } from "@/lib/payments/settlement";
import { markOrderPaid } from "@/lib/payments/store";

export const maxDuration = 60;

type WebhookEvent = {
  event?: string;
  payload?: {
    payment?: {
      entity: { id: string; order_id: string | null; amount: number };
    };
    settlement?: {
      entity: { id: string; utr: string | null; created_at: number };
    };
  };
};

/**
 * Razorpay webhook. `payment.captured` only records the payment; teams are
 * sent their confirmation on `settlement.processed`, when the money is paid
 * out to our bank account. Any non-2xx response makes Razorpay redeliver.
 */
export async function POST(request: Request) {
  // The signature covers the exact bytes sent, so don't parse first.
  const body = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  try {
    if (
      !signature ||
      !validateWebhookSignature(body, signature, getRazorpayWebhookSecret())
    ) {
      return jsonNoStore({ error: "Invalid signature." }, { status: 400 });
    }

    const { event, payload } = JSON.parse(body) as WebhookEvent;
    const payment = payload?.payment?.entity;
    const settlement = payload?.settlement?.entity;

    if (event === "payment.captured" && payment?.order_id) {
      await markOrderPaid({
        orderId: payment.order_id,
        paymentId: payment.id,
        amountPaise: payment.amount,
      });
    } else if (event === "settlement.processed" && settlement) {
      await processSettlement({
        id: settlement.id,
        utr: settlement.utr,
        createdAt: settlement.created_at,
      });
    }
    return jsonNoStore({ ok: true });
  } catch (err) {
    console.error("[payments/webhook] Error:", err);
    return jsonNoStore({ error: "Webhook failed." }, { status: 500 });
  }
}
