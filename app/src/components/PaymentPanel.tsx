"use client";

import { useRouter } from "next/navigation";
import Script from "next/script";
import { useRef, useState } from "react";
import { RasProofEmail } from "@/components/RasProofEmail";
import { accentBtn } from "@/components/styles";
import { FEE_LABELS } from "@/lib/payments/pricing";
import type {
  CreateOrderResponse,
  TeamPaymentInfo,
} from "@/lib/payments/types";

type CheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open(): void };
  }
}

type Props = {
  teamId: string;
  teamName: string;
  payment: TeamPaymentInfo;
  payer: { name: string; email: string };
  /** Open checkout as soon as it loads, without waiting for a click. */
  autoStart?: boolean;
  onPaid?: () => void;
};

function statusMessage(payment: TeamPaymentInfo): string {
  if (payment.status === "settled") {
    return "Payment confirmed. Your team's registration is complete.";
  }
  if (payment.status === "paid") {
    return "Payment received. We'll email your whole team a confirmation once the funds reach our account, which can take a few working days.";
  }
  if (payment.needsRasReview) {
    return "We're checking your team's IEEE RAS memberships. You can pay here once they're verified.";
  }
  if (payment.rasStatus === "rejected" && payment.category === "base") {
    return "We couldn't verify your team's IEEE RAS memberships, so the standard fee applies.";
  }
  return "One payment covers the whole team.";
}

export function PaymentPanel({
  teamId,
  teamName,
  payment: initialPayment,
  payer,
  autoStart = false,
  onPaid,
}: Props) {
  const router = useRouter();
  const autoStarted = useRef(false);
  const [paidWith, setPaidWith] = useState<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const payment: TeamPaymentInfo =
    paidWith && initialPayment.status === "unpaid"
      ? { ...initialPayment, status: "paid", paymentId: paidWith }
      : initialPayment;
  const canPay =
    payment.status === "unpaid" && !payment.needsRasReview && !notice;

  async function confirmPayment(result: CheckoutResult) {
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(result),
      });
      const data = (await res.json().catch(() => null)) as {
        paid?: boolean;
      } | null;
      if (res.ok && data?.paid) {
        setPaidWith(result.razorpay_payment_id);
        onPaid?.();
        return;
      }
    } catch {
      // The webhook records the payment even if this request fails.
    }
    setNotice(
      `Payment ${result.razorpay_payment_id} is being processed. Don't pay again. Log in and open Team fee in a few minutes to check it.`,
    );
  }

  async function pay() {
    if (busy || !window.Razorpay) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/order", {
        method: "POST",
        credentials: "same-origin",
      });
      const order = (await res.json().catch(() => null)) as
        (Partial<CreateOrderResponse> & { error?: string }) | null;
      if (!res.ok || !order?.orderId) {
        setError(
          res.status === 401
            ? "Log in with any team member's account to pay."
            : (order?.error ?? "Couldn't start the payment. Try again."),
        );
        setBusy(false);
        // The team may have paid, or its fee changed, since this page loaded.
        if (res.status === 409) router.refresh();
        return;
      }

      new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "Bytes2Bots",
        description: `Team fee: ${teamName}`,
        prefill: payer,
        handler: (result: CheckoutResult) => {
          void confirmPayment(result).finally(() => setBusy(false));
        },
        modal: { ondismiss: () => setBusy(false) },
      }).open();
    } catch {
      setError("Couldn't start the payment. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-surface p-5 sm:p-8">
      <Script
        src="https://checkout.razorpay.com/v1/checkout.js"
        onReady={() => {
          setScriptReady(true);
          if (autoStart && canPay && !autoStarted.current) {
            autoStarted.current = true;
            void pay();
          }
        }}
        onError={() =>
          setError("Couldn't load Razorpay. Refresh the page to try again.")
        }
      />
      <p className="text-4xl font-extrabold tracking-tight tabular-nums">
        ₹{payment.amount}
      </p>
      <p className="mt-1 text-sm font-semibold text-muted">
        {FEE_LABELS[payment.category]}
      </p>

      <p role="status" className="mt-6 max-w-xl leading-relaxed">
        {notice ?? statusMessage(payment)}
      </p>
      {payment.paymentId && (
        <p className="mt-2 font-mono text-sm break-all text-muted">
          Payment ID: {payment.paymentId}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {canPay && (
        <button
          type="button"
          onClick={() => void pay()}
          disabled={busy || !scriptReady}
          className={`${accentBtn} mt-6 disabled:opacity-60`}
        >
          {busy ? "Opening payment…" : `Pay ₹${payment.amount}`}
        </button>
      )}
      {payment.status === "unpaid" && payment.rasStatus === "pending" && (
        <RasProofEmail
          teamId={teamId}
          teamName={teamName}
          needsRasReview={payment.needsRasReview}
        />
      )}
    </section>
  );
}
