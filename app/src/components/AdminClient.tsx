"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useRef, useState, type FormEvent } from "react";
import type {
  AdminAccountEntry,
  AdminOverview,
  AdminTeamDetail,
  AdminTeamSummary,
} from "@/lib/admin/types";
import { AdminProblemsTab } from "@/components/admin/AdminProblemsTab";
import { AdminSubmissionsTab } from "@/components/admin/AdminSubmissionsTab";
import { RegisterForm } from "@/components/RegisterForm";
import type { AdminRole } from "@/lib/auth/types";
import { FEE_LABELS } from "@/lib/payments/pricing";
import type { TeamPaymentInfo } from "@/lib/payments/types";
import {
  DIFFICULTY_OPTIONS,
  type DifficultyOption,
} from "@/lib/registration/types";

type TabId = "overview" | "teams" | "problems" | "submissions" | "admins";
type DifficultyFilter = "ALL" | DifficultyOption;

const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  user_admin: "User Admin",
  problem_admin: "Problem Admin",
};

const DIFFICULTY_LABELS: Record<DifficultyOption, string> = {
  EAS: "Easy",
  MED: "Medium",
  HRD: "Hard",
};

const PAYMENT_LABELS: Record<TeamPaymentInfo["status"], string> = {
  unpaid: "Unpaid",
  paid: "Paid, not settled",
  settled: "Settled",
  offline: "Paid offline or waived",
};

const RAS_LABELS: Record<TeamPaymentInfo["rasStatus"], string> = {
  none: "Not claimed",
  pending: "Pending approval",
  verified: "Verified",
  rejected: "Rejected",
};

const IST_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return `${IST_FORMATTER.format(new Date(ms))} IST`;
}

type Props = {
  role: AdminRole;
  actorEmail: string | null;
  initialOverview: AdminOverview;
};

export function AdminClient({ role, actorEmail, initialOverview }: Props) {
  const router = useRouter();
  const canManageTeams = role === "super_admin" || role === "user_admin";
  const canManageAdmins = role === "super_admin";
  const canManageEval = role === "super_admin" || role === "problem_admin";

  const [tab, setTab] = useState<TabId>("overview");
  const [overview, setOverview] = useState<AdminOverview>(initialOverview);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Teams tab state
  const [teamsLoaded, setTeamsLoaded] = useState(false);
  const [teamsBusy, setTeamsBusy] = useState(false);
  const [teams, setTeams] = useState<AdminTeamSummary[]>([]);
  const [teamQuery, setTeamQuery] = useState("");
  const [difficultyFilter, setDifficultyFilter] =
    useState<DifficultyFilter>("ALL");
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [teamDetails, setTeamDetails] = useState<
    Record<string, AdminTeamDetail>
  >({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [editTeamId, setEditTeamId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCollege, setEditCollege] = useState("");
  const [editDifficulty, setEditDifficulty] = useState<DifficultyOption>("EAS");
  const [addingTeam, setAddingTeam] = useState(false);
  const [teamActionBusy, setTeamActionBusy] = useState(false);
  const [deleteTeamId, setDeleteTeamId] = useState<string | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const detailReqRef = useRef(0);

  // Admins tab state
  const [adminsLoaded, setAdminsLoaded] = useState(false);
  const [adminsBusy, setAdminsBusy] = useState(false);
  const [admins, setAdmins] = useState<AdminAccountEntry[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>("problem_admin");
  const [adminActionEmail, setAdminActionEmail] = useState<string | null>(null);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(
    null,
  );

  const normalizedActor = actorEmail?.trim().toLowerCase() ?? null;

  async function refreshOverview() {
    setOverviewBusy(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/admin/overview", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        overview?: AdminOverview;
        error?: string;
      } | null;
      if (!res.ok || !json?.overview) {
        setBannerError(json?.error ?? "Unable to refresh overview.");
        return;
      }
      setOverview(json.overview);
    } catch {
      setBannerError("Network error while refreshing overview.");
    } finally {
      setOverviewBusy(false);
    }
  }

  async function loadTeams() {
    if (!canManageTeams) return;
    setTeamsBusy(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/admin/teams", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        teams?: AdminTeamSummary[];
        error?: string;
      } | null;
      if (!res.ok || !Array.isArray(json?.teams)) {
        setBannerError(json?.error ?? "Unable to load teams.");
        return;
      }
      setTeams(json.teams);
      setTeamsLoaded(true);
    } catch {
      setBannerError("Network error while loading teams.");
    } finally {
      setTeamsBusy(false);
    }
  }

  async function loadAdmins() {
    if (!canManageAdmins) return;
    setAdminsBusy(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/admin/admins", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        admins?: AdminAccountEntry[];
        error?: string;
      } | null;
      if (!res.ok || !Array.isArray(json?.admins)) {
        setBannerError(json?.error ?? "Unable to load admins.");
        return;
      }
      setAdmins(json.admins);
      setAdminsLoaded(true);
    } catch {
      setBannerError("Network error while loading admins.");
    } finally {
      setAdminsBusy(false);
    }
  }

  function handleTabChange(next: TabId) {
    setTab(next);
    setBannerError(null);
    setBannerNotice(null);
    if (next === "teams" && !teamsLoaded && !teamsBusy) {
      void loadTeams();
    } else if (next === "admins" && !adminsLoaded && !adminsBusy) {
      void loadAdmins();
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setBannerError("Sign out failed. Please try again.");
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      setBannerError("Network error while signing out.");
    } finally {
      setSigningOut(false);
    }
  }

  async function toggleTeamExpand(team: AdminTeamSummary) {
    if (expandedTeamId === team.id) {
      setExpandedTeamId(null);
      setEditTeamId(null);
      setDeleteTeamId(null);
      setDeleteConfirmText("");
      return;
    }

    setExpandedTeamId(team.id);
    setEditTeamId(null);
    setDeleteTeamId(null);
    setDeleteConfirmText("");
    setBannerError(null);
    setBannerNotice(null);

    if (teamDetails[team.id]) return;

    const reqId = ++detailReqRef.current;
    setDetailLoadingId(team.id);
    try {
      const res = await fetch(
        `/api/admin/teams/${encodeURIComponent(team.id)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );
      const json = (await res.json().catch(() => null)) as {
        team?: AdminTeamDetail;
        error?: string;
      } | null;
      if (reqId !== detailReqRef.current) return;
      if (!res.ok || !json?.team) {
        setBannerError(json?.error ?? "Unable to load team details.");
        return;
      }
      setTeamDetails((prev) => ({ ...prev, [team.id]: json.team! }));
    } catch {
      if (reqId !== detailReqRef.current) return;
      setBannerError("Network error while loading team details.");
    } finally {
      if (reqId === detailReqRef.current) setDetailLoadingId(null);
    }
  }

  function startEditTeam(team: AdminTeamSummary) {
    setEditTeamId(team.id);
    setEditName(team.name);
    setEditCollege(team.college);
    setEditDifficulty(team.difficulty);
    setDeleteTeamId(null);
    setDeleteConfirmText("");
    setBannerError(null);
    setBannerNotice(null);
  }

  async function saveTeamEdit(teamId: string) {
    if (teamActionBusy) return;
    setTeamActionBusy(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/teams/${encodeURIComponent(teamId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            name: editName,
            college: editCollege,
            difficulty: editDifficulty,
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        team?: AdminTeamSummary;
        error?: string;
      } | null;
      const updated = json?.team;
      if (!res.ok || !updated) {
        setBannerError(json?.error ?? "Failed to update team.");
        return;
      }

      setTeams((prev) => prev.map((t) => (t.id === teamId ? updated : t)));
      setTeamDetails((prev) => {
        const existing = prev[teamId];
        if (!existing) return prev;
        return {
          ...prev,
          [teamId]: { ...existing, ...updated },
        };
      });
      setEditTeamId(null);
      setBannerNotice(
        overview.leaderboard.frozen
          ? `Updated ${updated.name}. Leaderboard is frozen — unfreeze and re-freeze to update the snapshot.`
          : `Updated ${updated.name}.`,
      );
      void refreshOverview();
    } catch {
      setBannerError("Network error while updating team.");
    } finally {
      setTeamActionBusy(false);
    }
  }

  async function reviewRas(teamId: string, status: "verified" | "rejected") {
    if (teamActionBusy) return;
    setTeamActionBusy(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/teams/${encodeURIComponent(teamId)}/ras`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ status }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        payment?: TeamPaymentInfo;
        emailSent?: boolean | null;
        error?: string;
      } | null;
      const payment = json?.payment;
      if (!res.ok || !payment) {
        setBannerError(json?.error ?? "Failed to save the RAS review.");
        return;
      }
      setTeams((prev) =>
        prev.map((t) => (t.id === teamId ? { ...t, payment } : t)),
      );
      if (status === "rejected") {
        setBannerNotice("RAS claim rejected. The standard fee now applies.");
      } else if (json?.emailSent) {
        setBannerNotice("Team approved and emailed a payment link.");
      } else {
        setBannerError(
          "Team approved, but the email couldn't be sent. Use “Email payment link” to try again.",
        );
      }
    } catch {
      setBannerError("Network error while saving the RAS review.");
    } finally {
      setTeamActionBusy(false);
    }
  }

  async function emailPaymentLink(teamId: string) {
    if (teamActionBusy) return;
    setTeamActionBusy(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/teams/${encodeURIComponent(teamId)}/payment-request`,
        { method: "POST", credentials: "same-origin" },
      );
      if (res.ok) {
        setBannerNotice("Payment link emailed to the team.");
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      setBannerError(json?.error ?? "Failed to email the payment link.");
    } catch {
      setBannerError("Network error while emailing the payment link.");
    } finally {
      setTeamActionBusy(false);
    }
  }

  async function confirmDeleteTeam(teamId: string) {
    if (teamActionBusy || deleteConfirmText.trim() !== teamId) return;
    setTeamActionBusy(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/teams/${encodeURIComponent(teamId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        },
      );
      const json = (await res.json().catch(() => null)) as {
        deletedTeamId?: string;
        deletedMembers?: number;
        authCleanupWarnings?: string[];
        error?: string;
      } | null;
      if (!res.ok) {
        setBannerError(json?.error ?? "Failed to delete team.");
        return;
      }

      setTeams((prev) => prev.filter((t) => t.id !== teamId));
      setTeamDetails((prev) => {
        const copy = { ...prev };
        delete copy[teamId];
        return copy;
      });
      setExpandedTeamId(null);
      setDeleteTeamId(null);
      setDeleteConfirmText("");

      const warnings = json?.authCleanupWarnings ?? [];
      if (warnings.length > 0) {
        setBannerNotice(
          `Deleted team ${teamId} from Firestore, but ${warnings.length} Firebase Auth user(s) failed cleanup: ${warnings.join(", ")}.`,
        );
      } else {
        setBannerNotice(
          overview.leaderboard.frozen
            ? `Deleted team ${teamId}. Leaderboard is frozen — unfreeze and re-freeze to refresh the snapshot.`
            : `Deleted team ${teamId} and ${json?.deletedMembers ?? 0} member account(s).`,
        );
      }
      void refreshOverview();
    } catch {
      setBannerError("Network error while deleting team.");
    } finally {
      setTeamActionBusy(false);
    }
  }

  async function handleAddAdmin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageAdmins || adminActionEmail !== null) return;
    setAdminActionEmail("__new__");
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch("/api/admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: newAdminEmail, role: newAdminRole }),
      });
      const json = (await res.json().catch(() => null)) as {
        admin?: AdminAccountEntry;
        error?: string;
      } | null;
      const created = json?.admin;
      if (!res.ok || !created) {
        setBannerError(json?.error ?? "Failed to add admin.");
        return;
      }
      setAdmins((prev) => [...prev, created]);
      setNewAdminEmail("");
      setBannerNotice(
        `Added ${created.email} as ${ROLE_LABELS[created.role]}.`,
      );
      void refreshOverview();
    } catch {
      setBannerError("Network error while adding admin.");
    } finally {
      setAdminActionEmail(null);
    }
  }

  async function handleUpdateAdmin(
    email: string,
    patch: { role?: AdminRole; active?: boolean },
  ) {
    if (!canManageAdmins || adminActionEmail !== null) return;
    setAdminActionEmail(email);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/admins/${encodeURIComponent(email)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(patch),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        admin?: AdminAccountEntry;
        error?: string;
      } | null;
      const updated = json?.admin;
      if (!res.ok || !updated) {
        setBannerError(json?.error ?? "Failed to update admin.");
        return;
      }
      setAdmins((prev) =>
        prev.map((a) => (a.email === updated.email ? updated : a)),
      );
      setBannerNotice(`Updated ${updated.email}.`);
      void refreshOverview();
    } catch {
      setBannerError("Network error while updating admin.");
    } finally {
      setAdminActionEmail(null);
    }
  }

  async function handleRemoveAdmin(email: string) {
    if (!canManageAdmins || adminActionEmail !== null) return;
    setAdminActionEmail(email);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await fetch(
        `/api/admin/admins/${encodeURIComponent(email)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        },
      );
      const json = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setBannerError(json?.error ?? "Failed to remove admin.");
        return;
      }
      setAdmins((prev) => prev.filter((a) => a.email !== email));
      setConfirmRemoveEmail(null);
      setBannerNotice(`Removed ${email} from admins.`);
      void refreshOverview();
    } catch {
      setBannerError("Network error while removing admin.");
    } finally {
      setAdminActionEmail(null);
    }
  }

  const normalizedQuery = teamQuery.trim().toLowerCase();
  const filteredTeams = teams.filter((team) => {
    if (difficultyFilter !== "ALL" && team.difficulty !== difficultyFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    return (
      team.name.toLowerCase().includes(normalizedQuery) ||
      team.id.toLowerCase().includes(normalizedQuery) ||
      team.college.toLowerCase().includes(normalizedQuery)
    );
  });

  const pillBtn =
    "btn inline-flex min-h-10 items-center justify-center rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-50";
  const inputCls =
    "w-full rounded-xl border border-line-strong bg-paper px-3.5 py-2.5 text-sm text-ink placeholder:text-faint focus:border-ink focus:outline-none";

  const tabs: ReadonlyArray<{ id: TabId; label: string }> = [
    { id: "overview", label: "Overview" },
    ...(canManageTeams
      ? [{ id: "teams" as const, label: "Teams & Users" }]
      : []),
    ...(canManageEval
      ? [
          { id: "problems" as const, label: "Problems" },
          { id: "submissions" as const, label: "Submissions" },
        ]
      : []),
    ...(canManageAdmins
      ? [{ id: "admins" as const, label: "Admins & Roles" }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label="Admin sections"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(t.id)}
                className={`btn inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${
                  active
                    ? "border-ink bg-ink text-paper"
                    : "border-line-strong bg-surface text-ink hover:border-ink"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-muted uppercase">
            {ROLE_LABELS[role]}
            {actorEmail ? ` · ${actorEmail}` : ""}
          </span>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className={pillBtn}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700"
        >
          {bannerError}
        </div>
      )}

      {bannerNotice && (
        <div
          role="status"
          className="rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm text-ink"
        >
          {bannerNotice}
        </div>
      )}

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                Registered teams
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-ink tabular-nums">
                {overview.totalTeams}
              </p>
            </div>
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                Participants
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-ink tabular-nums">
                {overview.totalParticipants}
              </p>
            </div>
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                By difficulty
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-sm text-ink tabular-nums">
                <span>EAS {overview.byDifficulty.EAS}</span>
                <span>MED {overview.byDifficulty.MED}</span>
                <span>HRD {overview.byDifficulty.HRD}</span>
              </div>
            </div>
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                Active admins
              </p>
              <p className="mt-2 font-mono text-3xl font-bold text-ink tabular-nums">
                {overview.totalAdmins}
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col justify-between gap-5 rounded-3xl border border-line bg-surface p-6">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                  Protected rankings
                </p>
                <h2 className="mt-2 font-display text-xl font-bold text-ink">
                  Leaderboard
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Access is currently{" "}
                  <strong className="text-ink">
                    {overview.leaderboard.hidden
                      ? "admins only"
                      : "open to participants"}
                  </strong>
                  . Status:{" "}
                  <strong className="text-ink">
                    {overview.leaderboard.frozen
                      ? `frozen (${formatTimestamp(overview.leaderboard.frozenAt)})`
                      : "live"}
                  </strong>
                  .
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/leaderboard"
                  prefetch={false}
                  className="btn inline-flex min-h-10 items-center rounded-full border border-ink bg-ink px-5 text-sm font-semibold text-paper"
                >
                  Open leaderboard
                </Link>
                <button
                  type="button"
                  disabled={overviewBusy}
                  onClick={() => void refreshOverview()}
                  className={pillBtn}
                >
                  {overviewBusy ? "Refreshing…" : "Refresh counts"}
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-5 rounded-3xl border border-line bg-surface p-6">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                  Round 01 authoring
                </p>
                <h2 className="mt-2 font-display text-xl font-bold text-ink">
                  Problems
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Waiting on final problem format and grading rules before
                  enabling problem creation and attachments.
                </p>
              </div>
              <div>
                <span className="inline-flex rounded-full border border-line-strong bg-paper px-3 py-1 font-mono text-[11px] font-medium text-muted uppercase">
                  Pending spec
                </span>
              </div>
            </div>
          </div>

          {(canManageTeams || canManageAdmins) && (
            <div className="flex flex-wrap gap-3 rounded-2xl border border-line bg-surface px-5 py-4">
              {canManageTeams && (
                <button
                  type="button"
                  onClick={() => handleTabChange("teams")}
                  className={pillBtn}
                >
                  Manage teams &amp; users
                </button>
              )}
              {canManageAdmins && (
                <button
                  type="button"
                  onClick={() => handleTabChange("admins")}
                  className={pillBtn}
                >
                  Manage admins &amp; roles
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "teams" && canManageTeams && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[260px]">
              <input
                type="search"
                value={teamQuery}
                onChange={(e) => setTeamQuery(e.target.value)}
                placeholder="Search team name, TEAM-ID, or college…"
                aria-label="Search teams"
                className="w-full max-w-sm rounded-full border border-line-strong bg-surface px-4 py-2 text-sm text-ink placeholder:text-faint focus:border-ink focus:outline-none"
              />
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filter teams by difficulty"
              >
                {(["ALL", ...DIFFICULTY_OPTIONS] as const).map((opt) => {
                  const active = difficultyFilter === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDifficultyFilter(opt)}
                      className={`btn inline-flex min-h-9 items-center rounded-full border px-3.5 text-xs font-semibold ${
                        active
                          ? "border-ink bg-ink text-paper"
                          : "border-line-strong bg-surface text-ink hover:border-ink"
                      }`}
                    >
                      {opt === "ALL" ? "All" : opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={teamsBusy}
              onClick={() => void loadTeams()}
              className={pillBtn}
            >
              {teamsBusy ? "Loading…" : "Refresh"}
            </button>
            <button
              type="button"
              aria-expanded={addingTeam}
              onClick={() => setAddingTeam((open) => !open)}
              className={pillBtn}
            >
              {addingTeam ? "Cancel" : "Add team"}
            </button>
          </div>

          {addingTeam && (
            <RegisterForm
              onAdminAdd={({ team, emailSent }) => {
                setAddingTeam(false);
                // loadTeams() clears the banners, so set them afterwards.
                void loadTeams().then(() => {
                  if (emailSent === false) {
                    setBannerError(
                      `Added ${team.name} (${team.id}), but the payment email couldn't be sent. Use “Email payment link” to try again.`,
                    );
                  } else {
                    setBannerNotice(
                      emailSent
                        ? `Added ${team.name} (${team.id}) and emailed a payment link.`
                        : `Added ${team.name} (${team.id}).`,
                    );
                  }
                });
                void refreshOverview();
              }}
            />
          )}

          <div className="overflow-hidden rounded-3xl border border-line bg-surface">
            {teamsBusy && !teamsLoaded ? (
              <p
                role="status"
                className="px-6 py-12 text-center font-mono text-xs text-muted motion-safe:animate-pulse"
              >
                Loading teams…
              </p>
            ) : filteredTeams.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-muted">
                {teams.length === 0
                  ? "No teams registered yet."
                  : "No teams match your current filter."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                      <th className="px-5 py-3.5">Team</th>
                      <th className="px-5 py-3.5">Difficulty</th>
                      <th className="px-5 py-3.5">Members</th>
                      <th className="px-5 py-3.5">Fee</th>
                      <th className="px-5 py-3.5">Registered</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTeams.map((team) => {
                      const isExpanded = expandedTeamId === team.id;
                      const detail = teamDetails[team.id];
                      const isEditing = editTeamId === team.id;
                      const isConfirmingDelete = deleteTeamId === team.id;

                      return (
                        <Fragment key={team.id}>
                          <tr className="border-b border-line last:border-b-0">
                            <td className="px-5 py-4">
                              <span className="block font-semibold text-ink">
                                {team.name}
                              </span>
                              <span className="block font-mono text-xs text-muted">
                                {team.id} · {team.college}
                              </span>
                            </td>
                            <td className="px-5 py-4">
                              <span className="inline-flex rounded-full border border-line-strong bg-paper px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink">
                                {DIFFICULTY_LABELS[team.difficulty]}
                              </span>
                            </td>
                            <td className="px-5 py-4 font-mono text-muted tabular-nums">
                              {team.memberCount}
                            </td>
                            <td className="px-5 py-4">
                              <span className="block font-semibold text-ink tabular-nums">
                                ₹{team.payment.amount}
                              </span>
                              <span className="block text-xs text-muted">
                                {PAYMENT_LABELS[team.payment.status]}
                              </span>
                              {team.payment.status === "unpaid" &&
                                team.payment.rasStatus === "pending" && (
                                  <span className="block text-xs font-semibold text-ink">
                                    Pending approval
                                  </span>
                                )}
                            </td>
                            <td className="px-5 py-4 font-mono text-xs text-muted tabular-nums">
                              {formatTimestamp(team.createdAt)}
                            </td>
                            <td className="px-5 py-4 text-right">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => void toggleTeamExpand(team)}
                                className="btn inline-flex min-h-9 items-center rounded-full border border-line-strong px-3.5 text-xs font-semibold text-ink hover:border-ink"
                              >
                                {isExpanded ? "Hide" : "Manage"}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="border-b border-line bg-paper/70 last:border-b-0">
                              <td colSpan={6} className="space-y-5 px-5 py-5">
                                {detailLoadingId === team.id ? (
                                  <p
                                    role="status"
                                    className="font-mono text-xs text-muted motion-safe:animate-pulse"
                                  >
                                    Loading member records…
                                  </p>
                                ) : detail ? (
                                  <div className="space-y-2">
                                    <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                                      Members ({detail.members.length})
                                    </p>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      {detail.members.map((m) => (
                                        <div
                                          key={m.authUid}
                                          className="rounded-2xl border border-line bg-surface p-4 text-sm"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <p className="font-semibold text-ink">
                                              {m.displayName}
                                            </p>
                                            {m.disabled && (
                                              <span className="rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-red-700 uppercase">
                                                Disabled
                                              </span>
                                            )}
                                          </div>
                                          <p className="mt-1 font-mono text-xs text-ink break-all">
                                            {m.participantUid}
                                          </p>
                                          <p className="mt-1 text-xs text-muted break-all">
                                            {m.email}
                                          </p>
                                          <p className="mt-0.5 font-mono text-xs text-faint">
                                            {m.mobile || "—"}
                                          </p>
                                          <p className="mt-0.5 text-xs text-muted">
                                            Gender: {m.gender || "—"}
                                            {m.ieeeNumber &&
                                              ` · IEEE no. ${m.ieeeNumber}`}
                                          </p>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ) : null}

                                <div className="space-y-2 text-sm">
                                  <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                                    Payment
                                  </p>
                                  <p>
                                    ₹{team.payment.amount} (
                                    {FEE_LABELS[team.payment.category]}),{" "}
                                    {PAYMENT_LABELS[
                                      team.payment.status
                                    ].toLowerCase()}
                                    {team.payment.status === "settled" &&
                                      (team.payment.confirmationSent
                                        ? ". Confirmation sent."
                                        : ". Confirmation not sent yet.")}
                                  </p>
                                  {team.payment.paymentId && (
                                    <p className="font-mono text-xs text-muted">
                                      {team.payment.paymentId}
                                    </p>
                                  )}
                                  {team.payment.rasStatus !== "none" && (
                                    <p>
                                      IEEE RAS membership:{" "}
                                      {RAS_LABELS[team.payment.rasStatus]}
                                    </p>
                                  )}
                                  {team.payment.rasStatus !== "none" &&
                                    team.payment.status === "unpaid" && (
                                      <div className="flex flex-wrap gap-2">
                                        <button
                                          type="button"
                                          disabled={
                                            teamActionBusy ||
                                            team.payment.rasStatus ===
                                              "verified"
                                          }
                                          onClick={() =>
                                            void reviewRas(team.id, "verified")
                                          }
                                          className={`${pillBtn} disabled:opacity-50`}
                                        >
                                          Approve and ask to pay
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            teamActionBusy ||
                                            team.payment.rasStatus ===
                                              "rejected"
                                          }
                                          onClick={() =>
                                            void reviewRas(team.id, "rejected")
                                          }
                                          className={`${pillBtn} disabled:opacity-50`}
                                        >
                                          Reject RAS claim
                                        </button>
                                      </div>
                                    )}
                                  {team.payment.status === "unpaid" &&
                                    !team.payment.needsRasReview && (
                                      <button
                                        type="button"
                                        disabled={teamActionBusy}
                                        onClick={() =>
                                          void emailPaymentLink(team.id)
                                        }
                                        className={`${pillBtn} disabled:opacity-50`}
                                      >
                                        Email payment link
                                      </button>
                                    )}
                                </div>

                                {!isEditing && !isConfirmingDelete && (
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => startEditTeam(team)}
                                      className={pillBtn}
                                    >
                                      Edit team
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDeleteTeamId(team.id);
                                        setDeleteConfirmText("");
                                        setEditTeamId(null);
                                      }}
                                      className="btn inline-flex min-h-10 items-center rounded-full border border-red-500/40 bg-surface px-4 text-sm font-semibold text-red-700 hover:border-red-600"
                                    >
                                      Delete team
                                    </button>
                                  </div>
                                )}

                                {isEditing && (
                                  <div className="space-y-4 rounded-2xl border border-line bg-surface p-4">
                                    <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                                      Edit team details
                                    </p>
                                    <div className="grid gap-3 sm:grid-cols-3">
                                      <label className="block space-y-1 text-xs font-medium text-muted">
                                        <span>Team name</span>
                                        <input
                                          type="text"
                                          value={editName}
                                          onChange={(e) =>
                                            setEditName(e.target.value)
                                          }
                                          className={inputCls}
                                        />
                                      </label>
                                      <label className="block space-y-1 text-xs font-medium text-muted">
                                        <span>College</span>
                                        <input
                                          type="text"
                                          value={editCollege}
                                          onChange={(e) =>
                                            setEditCollege(e.target.value)
                                          }
                                          className={inputCls}
                                        />
                                      </label>
                                      <label className="block space-y-1 text-xs font-medium text-muted">
                                        <span>Difficulty</span>
                                        <select
                                          value={editDifficulty}
                                          onChange={(e) =>
                                            setEditDifficulty(
                                              e.target
                                                .value as DifficultyOption,
                                            )
                                          }
                                          className={inputCls}
                                        >
                                          {DIFFICULTY_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {DIFFICULTY_LABELS[opt]} ({opt})
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                    </div>
                                    <p className="text-xs text-muted">
                                      Existing participant login UIDs stay
                                      unchanged when renaming a team.
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={teamActionBusy}
                                        onClick={() =>
                                          void saveTeamEdit(team.id)
                                        }
                                        className="btn inline-flex min-h-10 items-center rounded-full border border-ink bg-ink px-5 text-sm font-semibold text-paper disabled:opacity-50"
                                      >
                                        {teamActionBusy
                                          ? "Saving…"
                                          : "Save changes"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={teamActionBusy}
                                        onClick={() => setEditTeamId(null)}
                                        className={pillBtn}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {isConfirmingDelete && (
                                  <div className="space-y-3 rounded-2xl border border-red-500/40 bg-red-500/5 p-4">
                                    <p className="text-sm font-semibold text-red-700">
                                      Delete {team.name} and all member accounts
                                    </p>
                                    <p className="text-xs text-muted">
                                      Removes the team, uniqueness lock, score
                                      docs, participant UIDs, and Firebase Auth
                                      users. Type{" "}
                                      <span className="font-mono font-semibold text-ink">
                                        {team.id}
                                      </span>{" "}
                                      to confirm.
                                    </p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <input
                                        type="text"
                                        value={deleteConfirmText}
                                        onChange={(e) =>
                                          setDeleteConfirmText(e.target.value)
                                        }
                                        placeholder={team.id}
                                        aria-label="Confirm team ID"
                                        className="w-48 rounded-xl border border-line-strong bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-red-600 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={
                                          teamActionBusy ||
                                          deleteConfirmText.trim() !== team.id
                                        }
                                        onClick={() =>
                                          void confirmDeleteTeam(team.id)
                                        }
                                        className="btn inline-flex min-h-10 items-center rounded-full border border-red-600 bg-red-600 px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        {teamActionBusy
                                          ? "Deleting…"
                                          : "Confirm delete"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={teamActionBusy}
                                        onClick={() => {
                                          setDeleteTeamId(null);
                                          setDeleteConfirmText("");
                                        }}
                                        className={pillBtn}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "admins" && canManageAdmins && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleAddAdmin(e)}
            className="space-y-4 rounded-3xl border border-line bg-surface p-6"
          >
            <div>
              <p className="font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                Add admin
              </p>
              <p className="mt-1 text-sm text-muted">
                Admins sign in on /login with Google OAuth using the email
                listed here.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
              <label className="block space-y-1 text-xs font-medium text-muted">
                <span>Google account email</span>
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="name@lnmiit.ac.in"
                  className={inputCls}
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-muted">
                <span>Role</span>
                <select
                  value={newAdminRole}
                  onChange={(e) => setNewAdminRole(e.target.value as AdminRole)}
                  className={inputCls}
                >
                  {(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={adminActionEmail !== null}
                className="btn inline-flex min-h-[42px] items-center justify-center rounded-full border border-ink bg-ink px-5 text-sm font-semibold text-paper disabled:opacity-50"
              >
                {adminActionEmail === "__new__" ? "Adding…" : "Add admin"}
              </button>
            </div>
          </form>

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={adminsBusy}
              onClick={() => void loadAdmins()}
              className={pillBtn}
            >
              {adminsBusy ? "Loading…" : "Refresh"}
            </button>
          </div>

          <div className="overflow-hidden rounded-3xl border border-line bg-surface">
            {adminsBusy && !adminsLoaded ? (
              <p
                role="status"
                className="px-6 py-12 text-center font-mono text-xs text-muted motion-safe:animate-pulse"
              >
                Loading admins…
              </p>
            ) : admins.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-muted">
                No admins configured.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line font-mono text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
                      <th className="px-5 py-3.5">Email</th>
                      <th className="px-5 py-3.5">Role</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5">Source</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {admins.map((admin) => {
                      const isEnv = admin.source === "env";
                      const isSelf =
                        normalizedActor !== null &&
                        admin.email === normalizedActor;
                      const busy = adminActionEmail === admin.email;
                      const confirming = confirmRemoveEmail === admin.email;

                      return (
                        <tr
                          key={admin.email}
                          className="border-b border-line last:border-b-0"
                        >
                          <td className="px-5 py-4">
                            <span className="block font-medium text-ink break-all">
                              {admin.email}
                              {isSelf && (
                                <span className="ml-2 font-mono text-[11px] font-medium text-accent uppercase">
                                  You
                                </span>
                              )}
                            </span>
                            {admin.addedBy && (
                              <span className="block text-xs text-faint">
                                Added by {admin.addedBy}
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            {isEnv || isSelf ? (
                              <span className="font-mono text-xs text-ink">
                                {ROLE_LABELS[admin.role]}
                              </span>
                            ) : (
                              <select
                                aria-label={`Role for ${admin.email}`}
                                disabled={busy || adminActionEmail !== null}
                                value={admin.role}
                                onChange={(e) =>
                                  void handleUpdateAdmin(admin.email, {
                                    role: e.target.value as AdminRole,
                                  })
                                }
                                className="rounded-xl border border-line-strong bg-paper px-2.5 py-1.5 text-xs font-medium text-ink focus:border-ink focus:outline-none"
                              >
                                {(Object.keys(ROLE_LABELS) as AdminRole[]).map(
                                  (r) => (
                                    <option key={r} value={r}>
                                      {ROLE_LABELS[r]}
                                    </option>
                                  ),
                                )}
                              </select>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                                admin.active
                                  ? "border-line-strong bg-paper text-ink"
                                  : "border-red-500/40 bg-red-500/10 text-red-700"
                              }`}
                            >
                              {admin.active ? "Active" : "Disabled"}
                            </span>
                          </td>
                          <td className="px-5 py-4 font-mono text-xs text-muted uppercase">
                            {isEnv ? "Env" : "Firestore"}
                          </td>
                          <td className="px-5 py-4 text-right">
                            {isEnv ? (
                              <span className="font-mono text-xs text-faint">
                                Env managed
                              </span>
                            ) : isSelf ? (
                              <span className="font-mono text-xs text-faint">
                                Locked
                              </span>
                            ) : confirming ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy || adminActionEmail !== null}
                                  onClick={() =>
                                    void handleRemoveAdmin(admin.email)
                                  }
                                  className="btn inline-flex min-h-9 items-center rounded-full border border-red-600 bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  {busy ? "Removing…" : "Confirm"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmRemoveEmail(null)}
                                  className="btn inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs font-semibold text-ink"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={busy || adminActionEmail !== null}
                                  onClick={() =>
                                    void handleUpdateAdmin(admin.email, {
                                      active: !admin.active,
                                    })
                                  }
                                  className="btn inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs font-semibold text-ink hover:border-ink disabled:opacity-50"
                                >
                                  {admin.active ? "Disable" : "Enable"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || adminActionEmail !== null}
                                  onClick={() =>
                                    setConfirmRemoveEmail(admin.email)
                                  }
                                  className="btn inline-flex min-h-9 items-center rounded-full border border-red-500/40 px-3 text-xs font-semibold text-red-700 hover:border-red-600 disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "problems" && canManageEval && <AdminProblemsTab />}
      {tab === "submissions" && canManageEval && <AdminSubmissionsTab />}
    </div>
  );
}
