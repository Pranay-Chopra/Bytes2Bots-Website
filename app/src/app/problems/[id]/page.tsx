import { Suspense } from "react";
import { ProblemWorkspace } from "@/components/problems/ProblemWorkspace";
import { container } from "@/components/styles";

type PageProps = {
  params: Promise<{ id: string }>;
};

async function ProblemLoader({ params }: PageProps) {
  const { id } = await params;
  return <ProblemWorkspace problemId={id} />;
}

export default function ProblemDetailPage({ params }: PageProps) {
  return (
    <main className={`${container} min-h-screen py-10 sm:py-14`}>
      <Suspense
        fallback={
          <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
            Loading workspace...
          </div>
        }
      >
        <ProblemLoader params={params} />
      </Suspense>
    </main>
  );
}
