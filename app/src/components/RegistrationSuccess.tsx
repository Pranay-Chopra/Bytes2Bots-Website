"use client";

import { useState } from "react";
import { CopyControl } from "@/components/CopyControl";
import { PaymentPanel } from "@/components/PaymentPanel";
import type { RegistrationResult } from "@/lib/registration/types";

const DIFFICULTY_LABELS: Record<string, string> = {
  EAS: "Easy",
  MED: "Medium",
  HRD: "Hard",
};

function difficultyLabel(code: string): string {
  return DIFFICULTY_LABELS[code.toUpperCase()] ?? code;
}

export function RegistrationSuccess({ data }: { data: RegistrationResult }) {
  const { team, participants, payment } = data;
  const [paid, setPaid] = useState(false);

  return (
    <div className="mx-auto w-full max-w-2xl">
      <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
        <span className="text-accent">[Registered]</span>
        <span aria-hidden="true" className="h-px w-10 bg-line-strong" />
        {paid ? "Payment received" : "Payment pending"}
      </p>
      <h1 className="mt-4 text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
        {paid ? "You're in" : "Almost there"}, {team.name}.
      </h1>

      <h2 className="mt-8 mb-3 font-display text-[17px] font-bold tracking-tight text-ink">
        Team fee
      </h2>
      <PaymentPanel
        teamId={team.id}
        teamName={team.name}
        payment={payment}
        payer={{ name: participants[0].name, email: participants[0].email }}
        autoStart
        onPaid={() => setPaid(true)}
      />

      <dl className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
        <div className="bg-surface p-6">
          <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
            Team name
          </dt>
          <dd className="mt-2 text-[17px] font-semibold tracking-tight text-ink break-words">
            {team.name}
          </dd>
        </div>
        <div className="bg-surface p-6">
          <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
            College
          </dt>
          <dd className="mt-2 text-[17px] font-semibold tracking-tight text-ink break-words">
            {team.college}
          </dd>
        </div>
        <div className="bg-surface p-6">
          <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
            Difficulty
          </dt>
          <dd className="mt-2 text-[17px] font-semibold tracking-tight text-ink">
            {difficultyLabel(team.difficulty)}
          </dd>
        </div>
        <div className="bg-surface p-6">
          <dt className="font-mono text-[11px] font-medium tracking-[0.04em] text-faint uppercase">
            Team ID
          </dt>
          <dd className="mt-2 flex flex-wrap items-center gap-3">
            <span className="text-[17px] font-semibold tracking-tight text-ink break-all">
              {team.id}
            </span>
            <CopyControl value={team.id} />
          </dd>
        </div>
      </dl>

      <div className="mt-8">
        <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">
          Participants
        </h2>
        <ul className="mt-3 space-y-1">
          {participants.map((participant) => (
            <li
              key={participant.participantUid}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5"
            >
              <span className="min-w-0">
                <span className="block font-display text-[15px] font-bold tracking-tight text-ink">
                  {participant.name}
                </span>
                <span className="block text-sm break-words text-muted">
                  {participant.email}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-sm text-ink break-all">
                  {participant.participantUid}
                </span>
                <CopyControl value={participant.participantUid} />
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted">
        Save your team ID for reference and each participant&apos;s UID
        somewhere safe before closing this tab — you can log in with your email
        or UID and password, and we can&apos;t show this screen again.
      </p>
    </div>
  );
}
