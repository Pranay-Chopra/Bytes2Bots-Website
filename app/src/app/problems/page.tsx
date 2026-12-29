import { Suspense } from "react";
import { ProblemsPortal } from "@/components/problems/ProblemsPortal";
import { container } from "@/components/styles";

export default function ProblemsPage() {
  return (
    <main className={`${container} min-h-screen py-10 sm:py-14`}>
      <Suspense
        fallback={
          <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
            Loading problems...
          </div>
        }
      >
        <ProblemsPortal />
      </Suspense>
    </main>
  );
}
