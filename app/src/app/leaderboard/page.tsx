import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LeaderboardClient } from "@/components/LeaderboardClient";
import { LeaderboardSkeleton } from "@/components/LeaderboardSkeleton";
import { ghostBtn } from "@/components/styles";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/types";
import {
  getLeaderboardConfig,
  getLeaderboardData,
} from "@/lib/leaderboard/queries";

export const metadata: Metadata = {
  title: "Leaderboard | Bytes2Bots",
  description: "Protected rankings for Bytes2Bots.",
};

async function LeaderboardGate() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const isAdmin = isAdminRole(session.role);
  const config = await getLeaderboardConfig();

  if (!isAdmin && config.hidden) {
    return (
      <div className="rounded-3xl border border-line bg-surface p-8 text-center">
        <h2 className="font-display text-xl font-bold text-ink">
          Restricted access
        </h2>
        <p className="mt-2 text-sm text-muted">
          Leaderboard is currently restricted to admins.
        </p>
        <div className="mt-6">
          <Link href="/" className={ghostBtn}>
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  const initialData = await getLeaderboardData({
    difficulty: "ALL",
    isAdmin,
    viewerTeamId: session.teamId,
    viewLive: false,
    config,
  });

  return (
    <LeaderboardClient
      initialData={initialData}
      isAdmin={isAdmin}
      isSuperAdmin={session.role === "super_admin"}
    />
  );
}

export default function LeaderboardPage() {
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
            <Link href="/login" prefetch={false} className={ghostBtn}>
              Account
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
          <span className="text-accent">[Rankings]</span>
          <span aria-hidden="true" className="h-px w-10 bg-line-strong" />
          Protected leaderboard
        </p>
        <h1 className="mt-4 font-display text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
          Leaderboard
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
          Ranked by total points, then earliest last accepted time.
        </p>

        <div className="mt-8">
          <Suspense fallback={<LeaderboardSkeleton />}>
            <LeaderboardGate />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
