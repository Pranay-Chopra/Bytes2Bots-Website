import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminClient } from "@/components/AdminClient";
import { AdminSkeleton } from "@/components/AdminSkeleton";
import { ghostBtn } from "@/components/styles";
import { getAdminOverview } from "@/lib/admin/queries";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/types";

export const metadata: Metadata = {
  title: "Admin | Bytes2Bots",
  description: "Admin console for Bytes2Bots.",
};

async function AdminGate() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!isAdminRole(session.role)) {
    return (
      <div className="rounded-3xl border border-line bg-surface p-8 text-center">
        <h2 className="font-display text-xl font-bold text-ink">
          Restricted access
        </h2>
        <p className="mt-2 text-sm text-muted">
          This console is restricted to event admins.
        </p>
        <div className="mt-6">
          <Link href="/" className={ghostBtn}>
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  const initialOverview = await getAdminOverview();

  return (
    <AdminClient
      role={session.role}
      actorEmail={session.email}
      initialOverview={initialOverview}
    />
  );
}

export default function AdminPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="font-display text-base font-bold tracking-tight text-ink"
          >
            Bytes2Bots
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/problems" prefetch={false} className={ghostBtn}>
              Problems
            </Link>
            <Link href="/leaderboard" prefetch={false} className={ghostBtn}>
              Leaderboard
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
          <span className="text-accent">[Admin]</span>
          <span aria-hidden="true" className="h-px w-10 bg-line-strong" />
          Event console
        </p>
        <h1 className="mt-4 font-display text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
          Admin Console
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
          Overview of registrations, team records, role access, problem
          authoring, and submission reviews.
        </p>

        <div className="mt-8">
          <Suspense fallback={<AdminSkeleton />}>
            <AdminGate />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
