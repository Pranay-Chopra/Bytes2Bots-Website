import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RegisterFormSkeleton } from "@/components/RegisterForm";
import { RegisterFlow } from "@/components/RegisterFlow";

export const metadata: Metadata = {
  title: "Register | Bytes2Bots",
  description: "Register your team for the Bytes2Bots robotics challenge.",
};

export default function RegisterPage() {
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
        <Suspense fallback={<RegisterFormSkeleton />}>
          <RegisterFlow />
        </Suspense>
      </main>
    </div>
  );
}
