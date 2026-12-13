import { Skeleton } from "@components/ui/skeleton"

const skeletonItems = [0, 1, 2]

export function CartItemsSkeleton() {
  return (
    <div className="flex flex-col gap-4" data-testid="cart-items-skeleton">
      {skeletonItems.map((item) => (
        <article
          key={item}
          className="grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-3 rounded-3xl border border-slate-100 bg-white p-3 shadow-sm sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-4 sm:p-4 xl:grid-cols-[7rem_minmax(0,1fr)]"
          aria-hidden="true"
        >
          <Skeleton className="aspect-square w-full rounded-2xl bg-slate-100" />

          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-2.5">
              <Skeleton className="h-5 w-4/5 max-w-72 rounded-full bg-slate-100 md:h-6" />
              <Skeleton className="h-4 w-1/2 max-w-44 rounded-full bg-slate-100" />
            </div>

            <div className="space-y-2 sm:shrink-0 sm:text-end">
              <Skeleton className="h-3 w-16 rounded-full bg-slate-100 sm:ms-auto" />
              <Skeleton className="h-5 w-24 rounded-full bg-slate-100 sm:ms-auto" />
            </div>
          </div>

          <div className="col-span-full flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-slate-50 px-3 py-2">
            <div className="space-y-2">
              <Skeleton className="h-3 w-16 rounded-full bg-slate-200" />
              <Skeleton className="h-5 w-24 rounded-full bg-slate-200" />
            </div>

            <div className="ms-auto flex items-center gap-2">
              <Skeleton className="h-3 w-8 rounded-full bg-slate-200" />
              <Skeleton className="h-11 w-16 rounded-full bg-slate-200" />
              <Skeleton className="h-11 w-14 rounded-lg bg-slate-200" />
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
