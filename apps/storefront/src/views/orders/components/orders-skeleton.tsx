import { Skeleton } from "@components/ui"

export function OrdersSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: 3 }).map((_, index) => (
        <article
          key={index}
          className="overflow-hidden rounded-3xl border border-slate-200/70 bg-white"
        >
          <div className="p-5 sm:p-6">
            <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Skeleton className="h-8 w-20 rounded-full bg-slate-100" />
                  <Skeleton className="h-8 w-28 rounded-full bg-slate-100" />
                  <Skeleton className="h-7 w-24 rounded-full bg-slate-100" />
                  <Skeleton className="h-7 w-28 rounded-full bg-slate-100" />
                </div>
                <Skeleton className="h-4 w-40 rounded-full bg-slate-100" />
              </div>

              <div className="rounded-2xl bg-slate-50 px-5 py-4 text-right ring-1 ring-slate-100 md:min-w-44">
                <Skeleton className="h-3 w-16 rounded-full bg-slate-200/80" />
                <Skeleton className="mt-3 h-7 w-28 rounded-full bg-emerald-100" />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 min-[540px]:grid-cols-2 md:grid-cols-2">
              {Array.from({ length: 2 }).map((__, itemIndex) => (
                <div
                  key={itemIndex}
                  className="relative flex min-w-0 flex-col overflow-visible rounded-[1.35rem] border-2 border-slate-900/10 bg-white p-3 shadow-[4px_4px_0_rgba(15,23,42,0.08)] before:pointer-events-none before:absolute before:inset-1 before:rounded-[1.1rem] before:border before:border-dashed before:border-slate-200 sm:flex-row sm:gap-3"
                >
                  <Skeleton className="relative z-10 aspect-square w-full shrink-0 rounded-2xl bg-slate-100 sm:h-20 sm:w-20" />
                  <div className="relative z-10 flex min-w-0 flex-1 flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between sm:pt-0">
                    <div className="flex min-w-0 items-start justify-between gap-3 sm:block sm:flex-1">
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-4/5 rounded-full bg-slate-100" />
                        <Skeleton className="h-4 w-2/3 rounded-full bg-slate-100" />
                      </div>
                      <Skeleton className="h-4 w-14 shrink-0 rounded-full bg-slate-100 sm:mt-1" />
                    </div>
                    <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:flex-col sm:items-end">
                      <Skeleton className="h-7 w-16 rounded-full bg-emerald-100" />
                      <Skeleton className="h-7 w-20 rounded-full bg-slate-100" />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <Skeleton className="h-4 w-full max-w-72 rounded-full bg-slate-100" />
              <Skeleton className="h-10 w-full rounded-2xl bg-slate-100 sm:w-28" />
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
