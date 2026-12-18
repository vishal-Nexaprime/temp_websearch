export default function LoadingState() {
  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <p className="text-sm text-slate-500">Searching the web and evaluating results. This can take a few seconds...</p>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex animate-pulse gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="h-9 w-9 rounded-full bg-slate-200" />
          <div className="flex-1 space-y-3">
            <div className="h-4 w-2/5 rounded bg-slate-200" />
            <div className="h-3 w-4/5 rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}