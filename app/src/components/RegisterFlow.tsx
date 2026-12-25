"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { CopyControl } from "@/components/CopyControl";
import { accentBtn } from "@/components/styles";
import type {
  DifficultyOption,
  RegistrationResult,
} from "@/lib/registration/types";

const DIFFICULTY_LABELS: Record<DifficultyOption, string> = {
  EAS: "Easy",
  MED: "Medium",
  HRD: "Hard",
};

function FormSkeleton() {
  return (
    <div
      role="status"
      className="space-y-6 rounded-3xl border border-line bg-surface p-5 motion-safe:animate-pulse sm:p-8"
    >
      <span className="sr-only">Loading registration form…</span>
      <div className="h-7 w-40 rounded bg-line" />
      <div className="grid gap-5 sm:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-14 rounded-xl bg-paper" />
        ))}
      </div>
    </div>
  );
}

const RegisterForm = dynamic(
  () => import("@/components/RegisterForm").then((mod) => mod.RegisterForm),
  { loading: () => <FormSkeleton /> },
);

export function RegisterFlow() {
  const [result, setResult] = useState<RegistrationResult | null>(null);

  function handleSuccess(data: RegistrationResult) {
    setResult(data);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Temporary minimal confirmation view until Mayank adds RegistrationSuccess.tsx.
  if (result) {
    const { team, participants } = result;
    return (
      <div className="mx-auto w-full max-w-2xl">
        <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
          <span className="text-accent">[Registered]</span>
          <span aria-hidden="true" className="h-px w-10 bg-line-strong" />
          Team confirmed
        </p>
        <h1 className="mt-4 text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
          You&apos;re in, {team.name}.
        </h1>
        <dl className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
          <div className="bg-surface p-6">
            <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
              Team ID
            </dt>
            <dd className="mt-2 flex flex-wrap items-center gap-3">
              <span className="font-mono text-base font-semibold text-ink break-all">
                {team.id}
              </span>
              <CopyControl value={team.id} />
            </dd>
          </div>
          <div className="bg-surface p-6">
            <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
              Difficulty
            </dt>
            <dd className="mt-2 text-base font-semibold text-ink">
              {DIFFICULTY_LABELS[team.difficulty]}
            </dd>
          </div>
        </dl>
        <ul className="mt-6 space-y-2">
          {participants.map((p) => (
            <li
              key={p.participantUid}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{p.name}</span>
                <span className="block text-sm break-words text-muted">
                  {p.email}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-sm text-ink break-all">
                  {p.participantUid}
                </span>
                <CopyControl value={p.participantUid} />
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm leading-relaxed text-muted">
          Save your team ID for reference and each participant&apos;s UID before
          closing this tab — you can log in with your email or UID and password.
        </p>
        <div className="mt-8">
          <Link href="/login" prefetch={false} className={accentBtn}>
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
        <span className="text-accent">[Registration]</span>
        <span aria-hidden="true" className="h-px w-10 bg-line-strong" />2 to 4
        members
      </p>
      <h1 className="mt-4 font-display text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
        Register your team
      </h1>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">
        Create accounts for every member in one step. Each participant receives
        a unique UID to log in with alongside their email.
      </p>
      <div className="mt-8">
        <RegisterForm onSuccess={handleSuccess} />
      </div>
    </div>
  );
}
