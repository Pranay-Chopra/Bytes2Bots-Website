import type { Checkout } from "@/lib/payments/types";
import type { RegisteredTeam } from "@/lib/registration/types";

export type CheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open(): void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("Couldn't load Razorpay."));
    };
    document.head.append(script);
  });
}

/** Opens Razorpay. Resolves to null if it's closed without paying. */
export async function openCheckout(
  checkout: Checkout,
  payer: { teamName: string; name: string; email: string; contact?: string },
): Promise<CheckoutResult | null> {
  await loadRazorpay();
  const { teamName, ...prefill } = payer;
  return new Promise((resolve) => {
    new window.Razorpay!({
      key: checkout.keyId,
      order_id: checkout.orderId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: "Bytes2Bots",
      description: `Team fee: ${teamName}`,
      prefill,
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}

/**
 * Asks the server to confirm a payment, allowing time for Razorpay to capture
 * it. Resolves to null if it's still pending; the webhook then finishes it.
 */
export async function confirmPayment(
  result: CheckoutResult,
): Promise<{ registered: RegisteredTeam | null } | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000));
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(result),
      });
      const data = (await res.json()) as {
        paid?: boolean;
        registered?: RegisteredTeam | null;
      };
      if (res.ok && data.paid) return { registered: data.registered ?? null };
    } catch {
      // Try again.
    }
  }
  return null;
}
