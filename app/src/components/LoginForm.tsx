"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { signInWithGoogleForIdToken } from "../lib/firebase-client";

interface SessionUser {
  uid: string;
  email: string | null;
  role: string;
  authType: "participant" | "admin";
  participantUid?: string | null;
  teamId?: string | null;
  unregistered?: boolean;
  displayName?: string | null;
}

export function LoginForm() {
  const router = useRouter();
  const identifierId = useId();
  const passwordId = useId();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionUser | null>(null);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const res = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!active) return;

        if (res.ok) {
          const data = (await res.json().catch(() => null)) as {
            user?: SessionUser;
          } | null;
          const user = data?.user ?? null;
          setSession(user);
          if (user?.authType === "admin") {
            router.replace("/admin");
          } else if (user?.unregistered) {
            router.replace("/payment");
          }
        } else if (res.status === 401) {
          // Next.js can restore this page with the last user still in state.
          setSession(null);
        }
      } catch {
        // Ignore network errors on initial session check.
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    void loadSession();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(event: { preventDefault(): void }) {
    event.preventDefault();
    setError(null);

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setError("Enter your email or UID.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          identifier: trimmedIdentifier,
          password,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        user?: SessionUser;
        error?: string;
      } | null;

      if (!res.ok || !data?.user) {
        setError(data?.error ?? "Unable to sign in. Please try again.");
        return;
      }

      const next = new URLSearchParams(window.location.search).get("next");
      if (data.user.unregistered || next === "/payment") {
        setPassword("");
        router.replace("/payment");
        return;
      }

      setPassword("");
      setSession(data.user);
      if (data.user.authType === "participant") {
        router.replace("/problems");
      } else if (data.user.authType === "admin") {
        router.replace("/admin");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminGoogleLogin() {
    setError(null);
    setAdminSubmitting(true);
    try {
      const idToken = await signInWithGoogleForIdToken();
      const res = await fetch("/api/auth/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ idToken }),
      });

      const data = (await res.json().catch(() => null)) as {
        user?: SessionUser;
        error?: string;
      } | null;

      if (!res.ok || !data?.user) {
        setError(data?.error ?? "Admin sign-in failed. Please try again.");
        return;
      }

      setPassword("");
      setSession(data.user);
      if (data.user.authType === "admin") {
        router.replace("/admin");
      }
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code)
          : undefined;
      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request"
      ) {
        return;
      }
      if (code === "auth/popup-blocked") {
        setError(
          "Popup blocked. Allow popups for this site (or disable ad/content blockers blocking Firebase) and try again.",
        );
        return;
      }
      if (code === "auth/unauthorized-domain") {
        setError("This domain is not authorized in Firebase Auth settings.");
        return;
      }
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setAdminSubmitting(false);
    }
  }

  async function handleLogout() {
    setError(null);
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setError("Failed to log out. Please try again.");
        return;
      }
      setSession(null);
    } catch {
      setError("Network error while logging out.");
    } finally {
      setLoggingOut(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="space-y-4 animate-pulse" aria-label="Checking session">
        <div className="space-y-2">
          <div className="h-4 w-24 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-11 w-full rounded-md bg-zinc-200 dark:bg-zinc-800" />
        </div>
        <div className="space-y-2">
          <div className="h-4 w-20 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-11 w-full rounded-md bg-zinc-200 dark:bg-zinc-800" />
        </div>
        <div className="h-11 w-full rounded-md bg-zinc-200 dark:bg-zinc-800" />
      </div>
    );
  }

  if (session) {
    return (
      <div className="space-y-5">
        <div className="rounded-md border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            Signed in
          </p>
          <dl className="mt-3 space-y-1.5 text-zinc-600 dark:text-zinc-300">
            {session.displayName && (
              <div className="flex justify-between gap-4">
                <dt>Name</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {session.displayName}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt>Role</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                {session.role}
              </dd>
            </div>
            {session.email && (
              <div className="flex justify-between gap-4">
                <dt>Email</dt>
                <dd className="truncate">{session.email}</dd>
              </div>
            )}
            {session.participantUid && (
              <div className="flex justify-between gap-4">
                <dt>UID</dt>
                <dd>{session.participantUid}</dd>
              </div>
            )}
            {session.teamId && (
              <div className="flex justify-between gap-4">
                <dt>Team</dt>
                <dd>{session.teamId}</dd>
              </div>
            )}
          </dl>
        </div>

        {session.authType === "admin" && (
          <div className="space-y-3">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Redirecting to admin console…
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Link
                href="/admin"
                prefetch={false}
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                Open admin console
              </Link>
              <Link
                href="/leaderboard"
                prefetch={false}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-300 px-4 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                Open leaderboard
              </Link>
            </div>
          </div>
        )}

        {session.authType === "participant" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Link
              href="/problems"
              prefetch={false}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              Open problems
            </Link>
            <Link
              href="/leaderboard"
              prefetch={false}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-300 px-4 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              Open leaderboard
            </Link>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border border-zinc-300 px-5 text-sm font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          {loggingOut ? "Logging out..." : "Log out"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label
            htmlFor={identifierId}
            className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
          >
            Email or UID
          </label>
          <input
            id={identifierId}
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              if (error) setError(null);
            }}
            placeholder="you@example.com or your UID"
            className="mt-2 block min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus-visible:outline-zinc-100"
          />
        </div>

        <div>
          <label
            htmlFor={passwordId}
            className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
          >
            Password
          </label>
          <div className="relative mt-2">
            <input
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter your password"
              className="block min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3.5 pr-16 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus-visible:outline-zinc-100"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-1 my-1 inline-flex items-center rounded px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || adminSubmitting}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md bg-zinc-900 px-5 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          {submitting ? "Logging in..." : "Log in"}
        </button>
      </form>

      <p className="border-t border-zinc-200 pt-5 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
        New here?{" "}
        <Link
          href="/register"
          prefetch={false}
          className="font-medium text-zinc-900 underline underline-offset-4 hover:opacity-80 dark:text-zinc-100"
        >
          Register your team
        </Link>
      </p>

      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
          Admin login
        </p>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Sign in with an authorized Google account.
        </p>
        <button
          type="button"
          onClick={handleAdminGoogleLogin}
          disabled={adminSubmitting || submitting}
          className="mt-3 inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border border-zinc-300 bg-white px-5 text-sm font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          {adminSubmitting
            ? "Signing in with Google..."
            : "Continue with Google"}
        </button>
      </div>
    </div>
  );
}
