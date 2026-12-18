export default function EmptyState({ keyword }: { keyword: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <p className="font-medium text-slate-900">No relevant websites found</p>
      <p className="mt-1 text-sm text-slate-500">
        Nothing verifiable came back for &ldquo;{keyword}&rdquo;. Try a broader or different keyword.
      </p>
    </div>
  );
}