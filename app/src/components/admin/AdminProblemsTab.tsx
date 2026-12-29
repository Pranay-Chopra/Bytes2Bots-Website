"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { accentBtn, ghostBtn } from "@/components/styles";

type Track = "opencv" | "micropython" | "embedded_c" | "simulation" | "cad";

interface AdminProblem {
  id: string;
  title: string;
  track: Track;
  description: string;
  starterCode: string;
  inputModes: ("inline" | "file")[];
  allowedExtensions: string[];
  maxFileBytes: number;
  maxInlineBytes: number;
  timeLimitSec: number;
  memoryLimitMb: number;
  cpuLimit: number;
  cooldownSec: number;
  maxScore: number;
  opensAt: string | null;
  closesAt: string | null;
  isPublished: boolean;
  harnessId: string;
  rubricNotes: string;
  updatedAt?: string;
  updatedBy?: string;
}

const DEFAULT_EXTS: Record<Track, string> = {
  opencv: "py",
  micropython: "py",
  embedded_c: "ino,cpp,c",
  simulation: "py",
  cad: "stl",
};

interface FormState {
  id: string;
  title: string;
  track: Track;
  description: string;
  starterCode: string;
  allowInline: boolean;
  allowFile: boolean;
  allowedExtensions: string;
  maxFileMb: string;
  maxInlineKb: string;
  timeLimitSec: string;
  memoryLimitMb: string;
  cpuLimit: string;
  cooldownSec: string;
  maxScore: string;
  opensAt: string;
  closesAt: string;
  isPublished: boolean;
  harnessId: string;
  rubricNotes: string;
}

function emptyForm(): FormState {
  return {
    id: "",
    title: "",
    track: "opencv",
    description: "",
    starterCode: "",
    allowInline: true,
    allowFile: true,
    allowedExtensions: "py",
    maxFileMb: "10",
    maxInlineKb: "64",
    timeLimitSec: "15",
    memoryLimitMb: "512",
    cpuLimit: "1",
    cooldownSec: "45",
    maxScore: "100",
    opensAt: "",
    closesAt: "",
    isPublished: false,
    harnessId: "default",
    rubricNotes: "",
  };
}

function toLocalDatetime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export function AdminProblemsTab() {
  const [problems, setProblems] = useState<AdminProblem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  const loadProblems = useCallback(async () => {
    const res = await fetch("/api/admin/problems", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      problems?: AdminProblem[];
      error?: string;
    } | null;
    if (!res.ok) {
      setError(body?.error ?? `Failed to load problems (HTTP ${res.status}).`);
      setLoading(false);
      return;
    }
    setProblems(body?.problems ?? []);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch("/api/admin/problems", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const body = (await res.json().catch(() => null)) as {
          problems?: AdminProblem[];
          error?: string;
        } | null;
        if (cancelled) return;
        if (!res.ok) {
          setError(
            body?.error ?? `Failed to load problems (HTTP ${res.status}).`,
          );
          return;
        }
        setProblems(body?.problems ?? []);
      } catch {
        if (!cancelled) setError("Network error while loading problems.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  function startEdit(p: AdminProblem) {
    setEditingId(p.id);
    setNotice(null);
    setError(null);
    setForm({
      id: p.id,
      title: p.title,
      track: p.track,
      description: p.description ?? "",
      starterCode: p.starterCode ?? "",
      allowInline: p.track !== "cad" && p.inputModes.includes("inline"),
      allowFile: p.inputModes.includes("file"),
      allowedExtensions: (p.allowedExtensions ?? []).join(","),
      maxFileMb: String(
        Math.round((p.maxFileBytes / (1024 * 1024)) * 100) / 100,
      ),
      maxInlineKb: String(Math.round(p.maxInlineBytes / 1024)),
      timeLimitSec: String(p.timeLimitSec),
      memoryLimitMb: String(p.memoryLimitMb),
      cpuLimit: String(p.cpuLimit),
      cooldownSec: String(p.cooldownSec),
      maxScore: String(p.maxScore),
      opensAt: toLocalDatetime(p.opensAt),
      closesAt: toLocalDatetime(p.closesAt),
      isPublished: p.isPublished,
      harnessId: p.harnessId ?? "default",
      rubricNotes: p.rubricNotes ?? "",
    });
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const inputModes =
        form.track === "cad"
          ? ["file"]
          : [
              ...(form.allowInline ? ["inline"] : []),
              ...(form.allowFile ? ["file"] : []),
            ];

      const slug = form.id.trim().toLowerCase();
      const payload = {
        ...(editingId ? {} : { id: slug }),
        title: form.title.trim(),
        track: form.track,
        description: form.description,
        starterCode: form.starterCode,
        inputModes: inputModes.length > 0 ? inputModes : ["file"],
        allowedExtensions: form.allowedExtensions
          .split(",")
          .map((x) => x.replace(/^\./, "").trim().toLowerCase())
          .filter(Boolean),
        maxFileBytes: Math.round(Number(form.maxFileMb || "10") * 1024 * 1024),
        maxInlineBytes: Math.round(Number(form.maxInlineKb || "64") * 1024),
        timeLimitSec: Number(form.timeLimitSec || "15"),
        memoryLimitMb: Number(form.memoryLimitMb || "512"),
        cpuLimit: Number(form.cpuLimit || "1"),
        cooldownSec: Number(form.cooldownSec || "45"),
        maxScore: Number(form.maxScore || "100"),
        opensAt: form.opensAt ? new Date(form.opensAt).toISOString() : null,
        closesAt: form.closesAt ? new Date(form.closesAt).toISOString() : null,
        isPublished: form.isPublished,
        harnessId: form.harnessId.trim() || "default",
        rubricNotes: form.rubricNotes,
      };

      const url = editingId
        ? `/api/admin/problems/${encodeURIComponent(editingId)}`
        : "/api/admin/problems";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error ?? `Save failed (HTTP ${res.status}).`);
      }

      setNotice(editingId ? `Updated "${editingId}".` : `Created "${slug}".`);
      setEditingId(null);
      setForm(emptyForm());
      await loadProblems();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save problem.");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublished(p: AdminProblem) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/problems/${encodeURIComponent(p.id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublished: !p.isPublished }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      setError(body?.error ?? "Failed to update publish status.");
      return;
    }
    setNotice(`"${p.id}" is now ${!p.isPublished ? "published" : "a draft"}.`);
    await loadProblems();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">Problems</h2>
          <p className="text-sm text-muted">
            Author challenges, bind each slug to a worker harness ID, and
            control publishing windows.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadProblems()}
          className={ghostBtn}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-600/30 bg-rose-500/10 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-accent/30 bg-accent/10 p-4 text-sm text-accent">
          {notice}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[740px] border-collapse text-left text-xs">
          <thead className="border-b border-line bg-paper font-mono text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3">Slug ID</th>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Track</th>
              <th className="px-4 py-3">Modes</th>
              <th className="px-4 py-3">Harness</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Loading problems...
                </td>
              </tr>
            ) : problems.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No problems created yet.
                </td>
              </tr>
            ) : (
              problems.map((p) => (
                <tr key={p.id} className="hover:bg-paper/60">
                  <td className="px-4 py-3 font-mono text-ink">{p.id}</td>
                  <td className="px-4 py-3 font-medium text-ink">{p.title}</td>
                  <td className="px-4 py-3 font-mono text-ink-soft">
                    {p.track}
                  </td>
                  <td className="px-4 py-3 font-mono text-muted">
                    {p.inputModes.join(", ")}
                  </td>
                  <td className="px-4 py-3 font-mono text-muted">
                    {p.harnessId}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => void togglePublished(p)}
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                        p.isPublished
                          ? "border-accent/30 bg-accent/10 text-accent hover:bg-accent/20"
                          : "border-line-strong bg-paper text-muted hover:border-ink"
                      }`}
                    >
                      {p.isPublished ? "Published" : "Draft"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="rounded-full border border-line-strong bg-surface px-3 py-1 font-display text-xs font-bold text-ink hover:border-ink"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="space-y-4 rounded-2xl border border-line bg-surface p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <h3 className="font-display text-lg font-bold text-ink">
            {editingId ? `Edit Problem: ${editingId}` : "Create Problem"}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm());
              }}
              className="font-mono text-xs text-muted hover:text-ink"
            >
              Cancel edit
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-xs font-medium text-muted">
            Slug ID (a-z, 0-9, -)
            <input
              required
              disabled={Boolean(editingId)}
              value={form.id}
              onChange={(e) => setForm({ ...form, id: e.target.value })}
              placeholder="opencv-line-gate-v1"
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 font-mono text-xs text-ink disabled:opacity-60"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Title
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Track
            <select
              value={form.track}
              onChange={(e) => {
                const track = e.target.value as Track;
                setForm({
                  ...form,
                  track,
                  allowInline: track === "cad" ? false : form.allowInline,
                  allowFile: true,
                  allowedExtensions: DEFAULT_EXTS[track],
                });
              }}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            >
              <option value="opencv">opencv</option>
              <option value="micropython">micropython</option>
              <option value="embedded_c">embedded_c</option>
              <option value="simulation">simulation</option>
              <option value="cad">cad (file-only)</option>
            </select>
          </label>
        </div>

        <label className="block text-xs font-medium text-muted">
          Problem Statement
          <textarea
            rows={4}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
          />
        </label>

        <label className="block text-xs font-medium text-muted">
          Starter Code
          <textarea
            rows={5}
            spellCheck={false}
            value={form.starterCode}
            onChange={(e) => setForm({ ...form, starterCode: e.target.value })}
            className="mt-1 w-full rounded-xl border border-coal-line bg-coal px-3 py-2 font-mono text-xs text-paper"
          />
        </label>

        <div className="flex flex-wrap items-center gap-6 text-xs text-ink-soft">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={form.track === "cad"}
              checked={form.track !== "cad" && form.allowInline}
              onChange={(e) =>
                setForm({ ...form, allowInline: e.target.checked })
              }
              className="accent-[#16a34a]"
            />
            Allow inline
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={form.track === "cad"}
              checked={form.track === "cad" || form.allowFile}
              onChange={(e) =>
                setForm({ ...form, allowFile: e.target.checked })
              }
              className="accent-[#16a34a]"
            />
            Allow file upload
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isPublished}
              onChange={(e) =>
                setForm({ ...form, isPublished: e.target.checked })
              }
              className="accent-[#16a34a]"
            />
            Published
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <label className="text-xs font-medium text-muted">
            Extensions (CSV)
            <input
              value={form.allowedExtensions}
              onChange={(e) =>
                setForm({ ...form, allowedExtensions: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 font-mono text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Max File (MB, keep ≤50 on Free)
            <input
              type="number"
              min="0.01"
              max="100"
              step="0.5"
              value={form.maxFileMb}
              onChange={(e) => setForm({ ...form, maxFileMb: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Max Inline (KB, ≤64)
            <input
              type="number"
              min="1"
              max="64"
              value={form.maxInlineKb}
              onChange={(e) =>
                setForm({ ...form, maxInlineKb: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Max Score
            <input
              type="number"
              value={form.maxScore}
              onChange={(e) => setForm({ ...form, maxScore: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Time Limit (s)
            <input
              type="number"
              value={form.timeLimitSec}
              onChange={(e) =>
                setForm({ ...form, timeLimitSec: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Memory (MB)
            <input
              type="number"
              value={form.memoryLimitMb}
              onChange={(e) =>
                setForm({ ...form, memoryLimitMb: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            CPU Cores
            <input
              type="number"
              step="0.25"
              value={form.cpuLimit}
              onChange={(e) => setForm({ ...form, cpuLimit: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Cooldown (s)
            <input
              type="number"
              value={form.cooldownSec}
              onChange={(e) =>
                setForm({ ...form, cooldownSec: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Opens At
            <input
              type="datetime-local"
              value={form.opensAt}
              onChange={(e) => setForm({ ...form, opensAt: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            Closes At
            <input
              type="datetime-local"
              value={form.closesAt}
              onChange={(e) => setForm({ ...form, closesAt: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
            />
          </label>
          <label className="text-xs font-medium text-muted md:col-span-2">
            Harness ID (private, folder under TESTS_ROOT/&lt;track&gt;/)
            <input
              value={form.harnessId}
              onChange={(e) => setForm({ ...form, harnessId: e.target.value })}
              className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 font-mono text-xs text-ink"
            />
          </label>
        </div>

        <label className="block text-xs font-medium text-muted">
          Rubric Notes (private, hidden from participants)
          <textarea
            rows={2}
            value={form.rubricNotes}
            onChange={(e) => setForm({ ...form, rubricNotes: e.target.value })}
            className="mt-1 w-full rounded-xl border border-line-strong bg-paper px-3 py-2 text-xs text-ink"
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          className={`${accentBtn} disabled:opacity-50`}
        >
          {saving ? "Saving..." : editingId ? "Save Changes" : "Create Problem"}
        </button>
      </form>
    </div>
  );
}
