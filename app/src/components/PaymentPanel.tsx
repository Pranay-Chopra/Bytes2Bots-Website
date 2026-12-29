"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { confirmPayment, openCheckout } from "@/components/checkout";
import { RasProofEmail } from "@/components/RasProofEmail";
import { accentBtn } from "@/components/styles";
import { FEE_LABELS } from "@/lib/payments/pricing";
import type { Checkout, TeamPaymentInfo } from "@/lib/payments/types";

type Props = {
  teamId: string;
  teamName: string;
  payment: TeamPaymentInfo;
  payer: { name: string; email: string };
};

function statusMessage(payment: TeamPaymentInfo): string {
  if (payment.status === "settled") {
    return "Payment confirmed. Your team's registration is complete.";
  }
  if (payment.status === "paid") {
    return "Payment received, and your team is registered. We'll email your whole team a confirmation once the funds reach our account, which can take a few working days.";
  }
  if (payment.needsRasReview) {
    return "We're checking your team's IEEE RAS memberships. We'll email you when you can pay here.";
  }
  if (payment.rasStatus === "rejected" && payment.category === "base") {
    return "We couldn't verify your team's IEEE RAS memberships, so the standard fee applies. Pay it to complete your registration.";
  }
  return "Pay the fee to complete your registration. One payment covers the whole team.";
}

export function PaymentPanel({ teamId, teamName, payment, payer }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canPay =
    payment.status === "unpaid" && !payment.needsRasReview && !notice;

  async function pay() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/order", {
        method: "POST",
        credentials: "same-origin",
      });
      const order = (await res.json().catch(() => null)) as
        (Partial<Checkout> & { error?: string }) | null;
      if (!res.ok || !order?.orderId) {
        setError(order?.error ?? "Couldn't start the payment. Try again.");
        // The team may have paid, or its fee changed, since this page loaded.
        if (res.status === 409) router.refresh();
        return;
      }

      const result = await openCheckout(order as Checkout, {
        teamName,
        ...payer,
      });
      if (!result) return;
      if (await confirmPayment(result)) {
        router.refresh();
      } else {
        setNotice(
          `Payment ${result.razorpay_payment_id} is being processed. Don't pay again; refresh this page in a few minutes.`,
        );
      }
    } catch {
      setError("Couldn't start the payment. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-surface p-5 sm:p-8">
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
          disabled={busy}
          className={`${accentBtn} mt-6 disabled:opacity-60`}
        >
          {busy ? "Opening payment…" : `Pay ₹${payment.amount}`}
        </button>
      )}

      {payment.needsRasReview && (
        <div className="mt-6 border-t border-line pt-6">
          <RasProofEmail teamId={teamId} teamName={teamName} />
        </div>
      )}
    </section>
  );
}
