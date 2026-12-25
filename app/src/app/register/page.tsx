import type { Metadata } from "next";
import Link from "next/link";
import { RegisterFlow } from "@/components/RegisterFlow";
import { ghostBtn } from "@/components/styles";

export const metadata: Metadata = {
  title: "Register | Bytes2Bots",
  description: "Register your team for Bytes2Bots.",
};

export default function RegisterPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="font-display text-base font-bold tracking-tight text-ink"
          >
            Bytes2Bots
          </Link>
          <Link href="/" className={ghostBtn}>
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <RegisterFlow />
      </main>
    </div>
  );
}
