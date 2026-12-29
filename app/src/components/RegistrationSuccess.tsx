import Link from "next/link";
import { CopyControl } from "@/components/CopyControl";
import { RasProofEmail } from "@/components/RasProofEmail";
import type { Registration } from "@/components/RegisterFlow";
import { FEE_LABELS } from "@/lib/payments/pricing";

const DIFFICULTY_LABELS: Record<string, string> = {
  EAS: "Easy",
  MED: "Medium",
  HRD: "Hard",
};

function difficultyLabel(code: string): string {
  return DIFFICULTY_LABELS[code.toUpperCase()] ?? code;
}

export function RegistrationSuccess({ registered, fee, paid }: Registration) {
  const { team, participants } = registered;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <p className="flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
        <span className="text-accent">
          [{paid ? "Registered" : "Submitted"}]
        </span>
        <span aria-hidden="true" className="h-px w-10 bg-line-strong" />
        {paid ? "Payment received" : "Awaiting RAS verification"}
      </p>
      <h1 className="mt-4 text-3xl leading-[1.12] font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
        {paid ? "You're in" : "Almost there"}, {team.name}.
      </h1>

      <h2 className="mt-8 mb-3 font-display text-[17px] font-bold tracking-tight text-ink">
        Team fee
      </h2>
      <div className="rounded-2xl border border-line bg-surface p-6">
        <p className="text-3xl font-extrabold tracking-tight tabular-nums">
          ₹{fee.amount}
        </p>
        <p className="mt-1 text-sm font-semibold text-muted">
          {FEE_LABELS[fee.category]}
        </p>
        {paid ? (
          <p className="mt-4 leading-relaxed">
            We&apos;ll email your whole team a confirmation once the funds reach
            our account, which can take a few working days.
          </p>
        ) : (
          <>
            <p className="mt-4 mb-6 leading-relaxed">
              Your team isn&apos;t registered until you pay. We&apos;ll email
              you when your memberships are verified, then you can pay on the{" "}
              <Link
                href="/payment"
                prefetch={false}
                className="font-semibold underline underline-offset-4"
              >
                payment page
              </Link>
              .
            </p>
            <RasProofEmail teamId={team.id} teamName={team.name} />
          </>
        )}
      </div>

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
