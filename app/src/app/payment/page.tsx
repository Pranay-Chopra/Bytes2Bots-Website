import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { PaymentPanel } from "@/components/PaymentPanel";
import { accentBtn } from "@/components/styles";
import { getAccountSession } from "@/lib/auth/session";
import { getTeamPayment } from "@/lib/payments/store";

export const metadata: Metadata = {
  title: "Team fee | Bytes2Bots",
  description: "Pay your team's Bytes2Bots registration fee.",
};

async function PaymentGate() {
  // Verifying the session reads the clock, which can't happen in a prerender.
  await connection();
  const session = await getAccountSession();
  if (!session) {
    return (
      <div className="rounded-3xl border border-line bg-surface p-5 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">Team fee</h1>
        <p className="mt-3 text-muted">
          Log in with any team member&apos;s account to pay your team&apos;s
          fee.
        </p>
        <Link
          href="/login?next=/payment"
          prefetch={false}
          className={`${accentBtn} mt-6`}
        >
          Log in
        </Link>
      </div>
    );
  }

  // Only teams that registered at the IEEE RAS rate pay here.
  const team = session.teamId ? await getTeamPayment(session.teamId) : null;
  if (!team) redirect("/");

  if (team.payment.needsRasReview) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">
          Verification underway
        </h1>
        <LogoutButton />
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Team fee</h1>
      <p className="mt-1 mb-6 break-words text-muted">{team.teamName}</p>
      <PaymentPanel
        teamName={team.teamName}
        payment={team.payment}
        payer={{ name: session.displayName ?? "", email: session.email ?? "" }}
      />
      <LogoutButton />
    </>
  );
}

export default function PaymentPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="font-display text-[17px] font-bold tracking-tight text-ink"
          >
            Bytes2Bots
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-10 items-center justify-center rounded-full border border-line bg-surface px-4 text-sm font-medium text-muted hover:border-line-strong hover:text-ink"
          >
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <Suspense
          fallback={
            <p role="status" className="text-muted">
              Loading your team fee…
            </p>
          }
        >
          <PaymentGate />
        </Suspense>
      </main>
    </div>
  );
}
