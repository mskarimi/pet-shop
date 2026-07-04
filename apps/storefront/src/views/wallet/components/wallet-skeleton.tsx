export function WalletSkeleton() {
  return (
    <div
      className="rounded-3xl border border-slate-100 bg-white p-5 shadow-[0_20px_70px_-42px_rgba(15,23,42,0.45)] small:p-7"
      data-testid="wallet-skeleton"
      aria-hidden="true"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="h-3 w-28 animate-pulse rounded-full bg-slate-100" />
          <div className="mt-5 h-11 w-48 animate-pulse rounded-full bg-slate-100 small:w-64" />
        </div>
        <div className="size-12 shrink-0 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    </div>
  )
}
