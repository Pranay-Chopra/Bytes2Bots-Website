"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ghostBtn } from "@/components/styles";

export function LogoutButton() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function logout() {
    setState("busy");
    const res = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    }).catch(() => null);
    if (res?.ok) router.replace("/login");
    else setState("failed");
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={() => void logout()}
        disabled={state === "busy"}
        className={`${ghostBtn} disabled:opacity-60`}
      >
        {state === "busy" ? "Logging out…" : "Log out"}
      </button>
      {state === "failed" && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          Couldn&apos;t log out. Try again.
        </p>
      )}
    </div>
  );
}
