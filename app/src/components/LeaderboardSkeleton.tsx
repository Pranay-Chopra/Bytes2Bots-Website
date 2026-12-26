export function LeaderboardSkeleton() {
  return (
    <div
      role="status"
      className="space-y-5 rounded-3xl border border-line bg-surface p-5 motion-safe:animate-pulse sm:p-8"
    >
      <span className="sr-only">Loading leaderboard…</span>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-10 w-24 rounded-full bg-paper" />
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-12 rounded-xl bg-paper" />
        ))}
      </div>
    </div>
  );
}
