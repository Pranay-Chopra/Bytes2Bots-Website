export function AdminSkeleton() {
  return (
    <div role="status" className="space-y-6 motion-safe:animate-pulse">
      <span className="sr-only">Loading admin console…</span>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-10 w-32 rounded-full bg-surface" />
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div
            key={i}
            className="h-28 rounded-3xl border border-line bg-surface"
          />
        ))}
      </div>
      <div className="h-56 rounded-3xl border border-line bg-surface" />
    </div>
  );
}
