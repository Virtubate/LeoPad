/** Shown while a page's data loads, so switching tabs answers at once instead of freezing on the old page. */
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-11 rounded-full bg-slate-100" />
      <div className="flex gap-2">
        {[20, 16, 14, 24].map((w, i) => <div key={i} className="h-8 rounded-full bg-slate-100" style={{ width: `${w * 4}px` }} />)}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-60 rounded-2xl bg-slate-100" />)}
      </div>
    </div>
  );
}
