"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { confirmPayment, openCheckout } from "@/components/checkout";
import type { Registration } from "@/components/RegisterFlow";
import { accentBtn, ghostBtn } from "@/components/styles";
import {
  EARLY_BIRD_ENDS_AT,
  FEE_LABELS,
  FEES,
  quoteFee,
} from "@/lib/payments/pricing";
import {
  TEAM_SIZE,
  DIFFICULTY_OPTIONS,
  GENDER_OPTIONS,
  type Gender,
  type RegistrationRequest,
  type RegisterResponse,
  type RegistrationErrorResponse,
} from "@/lib/registration/types";
type Labels = Record<string, string>;
const difficultyLabels: Labels = { EAS: "Easy", MED: "Medium", HRD: "Hard" };
const genderLabels: Record<Gender, string> = {
  female: "Female",
  male: "Male",
  other: "Other",
};
const panel = "rounded-3xl border border-line bg-surface p-5 sm:p-8";
const heading = "text-2xl font-bold tracking-tight";
const grid = "grid gap-5 sm:grid-cols-2";
const controlBase =
  "block min-h-12 w-full rounded-xl border border-line-strong bg-paper px-3 text-base font-normal text-ink focus:border-accent aria-invalid:border-red-600 dark:aria-invalid:border-red-400";
const control = `mt-2 ${controlBase}`;
const errorText =
  "mt-1 block text-sm font-normal text-red-700 dark:text-red-400";

export function RegisterFormSkeleton() {
  return (
    <div
      role="status"
      className={`${panel} space-y-6 motion-safe:animate-pulse`}
    >
      <span className="sr-only">Loading registration form…</span>
      <div className="h-7 w-40 rounded bg-line" />
      <div className={grid}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-14 rounded-xl bg-paper" />
        ))}
      </div>
    </div>
  );
}

export type AddedTeam = {
  team: { id: string; name: string };
  /** null when no payment email was needed. */
  emailSent: boolean | null;
};

type Props =
  | { onSuccess: (data: Registration) => void; onAdminAdd?: undefined }
  /** Adds a team from the admin console instead of registering and paying. */
  | { onAdminAdd: (data: AddedTeam) => void; onSuccess?: undefined };

export function RegisterForm({ onSuccess, onAdminAdd }: Props) {
  const id = useId();
  const [rows, setRows] = useState(() =>
    Array.from({ length: TEAM_SIZE.min }, (_, i) => i),
  );
  const [genders, setGenders] = useState<Record<number, Gender>>({});
  const [allRas, setAllRas] = useState(false);
  // Set on interaction: reading the clock during render breaks prerendering.
  const [now, setNow] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<RegistrationErrorResponse | null>(null);
  /** Set once a payment is made but not confirmed yet, so nobody pays twice. */
  const [processingId, setProcessingId] = useState<string | null>(null);
  const Heading = onAdminAdd ? "h2" : "h1";
  const fields = error?.fieldErrors;
  const fee =
    now !== null && rows.every((key) => genders[key])
      ? quoteFee(
          {
            allGirls: rows.every((key) => genders[key] === "female"),
            rasStatus: allRas ? "pending" : "none",
          },
          now,
        )
      : null;

  function updateRows(next: number[]) {
    if (next.length < TEAM_SIZE.min || next.length > TEAM_SIZE.max) return;
    setRows(next);
    setError(null);
  }

  function clearFieldError(name: string) {
    setError((prev) => {
      if (!prev?.fieldErrors) return prev;
      const hasKey = name in prev.fieldErrors;
      const memberMatch = name.match(/^(members\.\d+)\./);
      const groupKey = memberMatch ? memberMatch[1] : null;
      const hasGroup = Boolean(groupKey && groupKey in prev.fieldErrors);
      const hasMembers = Boolean(memberMatch && "members" in prev.fieldErrors);
      if (!hasKey && !hasGroup && !hasMembers) return prev;
      const nextFields = { ...prev.fieldErrors };
      if (hasKey) delete nextFields[name];
      if (groupKey && hasGroup) delete nextFields[groupKey];
      if (hasMembers) delete nextFields.members;
      return {
        ...prev,
        fieldErrors:
          Object.keys(nextFields).length > 0 ? nextFields : undefined,
      };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const read = (key: string) => String(values.get(key) ?? "");
    const difficulty = DIFFICULTY_OPTIONS.find((d) => d === read("difficulty"));
    if (!difficulty) return;

    const request: RegistrationRequest = {
      teamName: read("teamName"),
      college: read("college"),
      difficulty,
      allRasMembers: allRas,
      members: rows.map((key, i) => ({
        name: read(`members.${i}.name`),
        college: read(`members.${i}.college`),
        mobile: read(`members.${i}.mobile`),
        email: read(`members.${i}.email`),
        password: read(`members.${i}.password`),
        gender: genders[key],
        ieeeNumber: allRas ? read(`members.${i}.ieeeNumber`) : undefined,
      })),
    };

    setLoading(true);
    setError(null);
    try {
      const url = onAdminAdd ? "/api/admin/teams" : "/api/register";
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(
          onAdminAdd ? { ...request, fee: read("fee") } : request,
        ),
      });
      if (response.status !== 201) {
        const data = (await response
          .json()
          .catch(() => null)) as RegistrationErrorResponse | null;
        setError(
          data?.error
            ? data
            : { error: "Registration failed. Please try again." },
        );
        return;
      }

      if (onAdminAdd) {
        onAdminAdd((await response.json()) as AddedTeam);
        return;
      }

      const data = (await response.json()) as RegisterResponse;
      if ("registered" in data) {
        onSuccess({ ...data, paid: false });
        return;
      }

      const result = await openCheckout(data.checkout, {
        teamName: request.teamName,
        name: request.members[0].name,
        email: request.members[0].email,
        contact: request.members[0].mobile,
      });
      if (!result) {
        setError({
          error:
            "Your team isn't registered yet. Pay the team fee to complete your registration.",
        });
        return;
      }
      const confirmed = await confirmPayment(result);
      if (confirmed?.registered) {
        onSuccess({
          registered: confirmed.registered,
          fee: data.checkout.quote,
          paid: true,
        });
      } else {
        setProcessingId(result.razorpay_payment_id);
      }
    } catch {
      setError({
        error:
          "Couldn’t complete registration. Check your connection and try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  function field(name: string, label: string, type = "text", hint?: string) {
    const message = fields?.[name];
    const inputId = `${id}-${name}`;
    return (
      <div className="min-w-0">
        <label htmlFor={inputId} className="text-sm font-semibold">
          {label}
        </label>
        <input
          id={inputId}
          name={name}
          type={type}
          required={!name.endsWith(".college")}
          autoComplete={type === "password" ? "new-password" : "off"}
          className={control}
          onChange={() => clearFieldError(name)}
          aria-invalid={!!message}
          aria-describedby={message || hint ? `${inputId}-note` : undefined}
        />
        <div id={`${inputId}-note`}>
          {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
          {message && <p className={errorText}>{message}</p>}
        </div>
      </div>
    );
  }

  if (processingId) {
    return (
      <div role="status" className={panel}>
        <h1 className={heading}>Your payment is being processed</h1>
        <p className="mt-3 leading-relaxed text-muted">
          Don&apos;t pay again. Your team is registered as soon as the payment
          goes through, and you can then log in with your email and password.
        </p>
        <p className="mt-3 font-mono text-sm break-all">
          Payment ID: {processingId}
        </p>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} aria-busy={loading} className="text-ink">
      <fieldset disabled={loading} className="min-w-0 space-y-6">
        <section className={panel}>
          <Heading className={heading}>Team details</Heading>
          <div className={`mt-6 ${grid}`}>
            {field("teamName", "Team name")}
            {field("college", "Team college")}
            <div className="min-w-0">
              <label htmlFor={id} className="text-sm font-semibold">
                Difficulty
              </label>
              <div className="relative mt-2 flex w-full items-center">
                <select
                  id={id}
                  name="difficulty"
                  onChange={() => clearFieldError("difficulty")}
                  className={`${controlBase} appearance-none pr-10`}
                  aria-invalid={!!fields?.difficulty}
                  aria-describedby={
                    fields?.difficulty ? `${id}-error` : undefined
                  }
                >
                  {DIFFICULTY_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {difficultyLabels[option] ??
                        option[0].toUpperCase() + option.slice(1)}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 shrink-0 -translate-y-1/2 text-muted"
                >
                  <path
                    d="M5 7.5L10 12.5L15 7.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              {fields?.difficulty && (
                <p id={`${id}-error`} className={errorText}>
                  {fields.difficulty}
                </p>
              )}
            </div>
          </div>
        </section>

        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={heading}>Team members</h2>
            <span aria-live="polite" className="font-mono text-sm text-muted">
              {rows.length} / {TEAM_SIZE.max}
            </span>
          </div>
          {fields?.members && <p className={errorText}>{fields.members}</p>}
          {rows.map((key, i) => {
            const prefix = `members.${i}`;
            return (
              <div key={key} className="mt-6 border-t border-line py-5">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-lg font-bold">Member {i + 1}</h3>
                  {rows.length > TEAM_SIZE.min && (
                    <button
                      type="button"
                      className="py-2 text-sm font-semibold text-red-700 dark:text-red-400 hover:underline"
                      aria-label={`Remove member ${i + 1}`}
                      onClick={() => updateRows(rows.filter((n) => n !== key))}
                    >
                      Remove
                    </button>
                  )}
                </div>
                {fields?.[prefix] && (
                  <p className={errorText}>{fields[prefix]}</p>
                )}
                <div className={grid}>
                  {field(`${prefix}.name`, "Full name")}
                  {field(
                    `${prefix}.college`,
                    "College (optional)",
                    "text",
                    "Leave blank to use the team college.",
                  )}
                  {field(`${prefix}.mobile`, "Mobile number", "tel")}
                  {field(`${prefix}.email`, "Email address", "email")}
                  {field(
                    `${prefix}.password`,
                    "Password",
                    "password",
                    "Use 8–128 characters.",
                  )}
                  <div className="min-w-0">
                    <label
                      htmlFor={`${id}-${prefix}.gender`}
                      className="text-sm font-semibold"
                    >
                      Gender
                    </label>
                    <select
                      id={`${id}-${prefix}.gender`}
                      required
                      value={genders[key] ?? ""}
                      onChange={(event) => {
                        const gender = event.target.value as Gender;
                        setGenders((prev) => ({ ...prev, [key]: gender }));
                        setNow(Date.now());
                      }}
                      className={control}
                      aria-invalid={!!fields?.[`${prefix}.gender`]}
                      aria-describedby={
                        fields?.[`${prefix}.gender`]
                          ? `${id}-${prefix}.gender-note`
                          : undefined
                      }
                    >
                      <option value="" disabled>
                        Select
                      </option>
                      {GENDER_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {genderLabels[option]}
                        </option>
                      ))}
                    </select>
                    {fields?.[`${prefix}.gender`] && (
                      <p
                        id={`${id}-${prefix}.gender-note`}
                        className={errorText}
                      >
                        {fields[`${prefix}.gender`]}
                      </p>
                    )}
                  </div>
                  {allRas &&
                    field(`${prefix}.ieeeNumber`, "IEEE membership number")}
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className={`${ghostBtn} disabled:opacity-50`}
            disabled={rows.length >= TEAM_SIZE.max}
            onClick={() => updateRows([...rows, Math.max(...rows) + 1])}
          >
            + Add member
          </button>
        </section>

        <section className={panel}>
          <h2 className={heading}>Team fee</h2>
          <label className="mt-6 flex items-start gap-3">
            <input
              type="checkbox"
              checked={allRas}
              onChange={(event) => {
                setAllRas(event.target.checked);
                setNow(Date.now());
              }}
              className="mt-1 size-5 shrink-0 accent-accent"
            />
            <span>
              <span className="block font-semibold">
                {onAdminAdd
                  ? "Everyone in the team is an IEEE RAS member"
                  : "Everyone in our team is an IEEE RAS member"}
              </span>
              <span className="mt-1 block text-sm text-muted">
                {onAdminAdd
                  ? "Check each membership yourself before you tick this. The team won't need approval."
                  : `Add each member's IEEE membership number above. We check every membership before the ₹${FEES.ras} RAS rate applies.`}
              </span>
            </span>
          </label>
          <div aria-live="polite" className="mt-6 border-t border-line pt-6">
            {fee ? (
              <>
                <p className="text-3xl font-extrabold tracking-tight tabular-nums">
                  ₹{fee.amount}
                </p>
                <p className="mt-1 text-sm font-semibold text-muted">
                  {FEE_LABELS[fee.category]}
                </p>
                {fee.category === "early_bird" && !onAdminAdd && (
                  <p className="mt-2 text-sm text-muted">
                    Pay by{" "}
                    {new Intl.DateTimeFormat("en-IN", {
                      timeZone: "Asia/Kolkata",
                      day: "numeric",
                      month: "long",
                    }).format(EARLY_BIRD_ENDS_AT - 1)}{" "}
                    to get this price.
                  </p>
                )}
                {fee.needsRasReview && !onAdminAdd && (
                  <p className="mt-2 text-sm text-muted">
                    We&apos;ll email you a payment link once your memberships
                    are verified. If they can&apos;t be, the fee is ₹{FEES.base}
                    .
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted">
                Select each member&apos;s gender to see the team fee.
              </p>
            )}
          </div>
          {onAdminAdd && (
            <fieldset className="mt-6 space-y-3 border-t border-line pt-6">
              <legend className="sr-only">How the fee is handled</legend>
              <label className="flex items-center gap-3">
                <input
                  type="radio"
                  name="fee"
                  value="offline"
                  defaultChecked
                  className="size-5 shrink-0 accent-accent"
                />
                Already paid offline, or waived
              </label>
              <label className="flex items-center gap-3">
                <input
                  type="radio"
                  name="fee"
                  value="online"
                  className="size-5 shrink-0 accent-accent"
                />
                Email the team a link to pay online
              </label>
            </fieldset>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-700 dark:text-red-300"
          >
            {error.error}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-5">
          <button
            type="submit"
            disabled={loading}
            className={`${accentBtn} disabled:opacity-60`}
          >
            {loading
              ? "Please wait…"
              : onAdminAdd
                ? "Add team"
                : fee && !fee.needsRasReview
                  ? `Register and pay ₹${fee.amount}`
                  : fee
                    ? "Submit for RAS verification"
                    : "Register team"}
          </button>
          {!onAdminAdd && (
            <Link
              href="/login"
              prefetch={false}
              className="text-sm font-semibold underline underline-offset-4"
            >
              Already registered? Log in
            </Link>
          )}
        </div>
      </fieldset>
    </form>
  );
}
