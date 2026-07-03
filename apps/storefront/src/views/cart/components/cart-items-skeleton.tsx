import { Skeleton } from "@components/ui/skeleton"

const skeletonItems = [0, 1, 2]

export function CartItemsSkeleton() {
  return (
    <div className="flex flex-col gap-4" data-testid="cart-items-skeleton">
      {skeletonItems.map((item) => (
        <article
          key={item}
          className="grid gap-4 rounded-3xl border border-slate-100 bg-white p-3 shadow-sm md:grid-cols-[132px_minmax(0,1fr)] md:p-4"
          aria-hidden="true"
        >
          <Skeleton className="aspect-square w-full rounded-2xl bg-slate-100 md:w-[132px]" />

          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 space-y-2.5">
                <Skeleton className="h-5 w-4/5 max-w-72 rounded-full bg-slate-100 md:h-6" />
                <Skeleton className="h-4 w-1/2 max-w-44 rounded-full bg-slate-100" />
              </div>

              <div className="space-y-2 md:min-w-32 md:text-right">
                <Skeleton className="h-3 w-16 rounded-full bg-slate-100 md:ms-auto" />
                <Skeleton className="h-5 w-24 rounded-full bg-slate-100 md:ms-auto" />
              </div>
            </div>

            <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_auto_auto] md:items-center">
              <div className="space-y-2">
                <Skeleton className="h-3 w-16 rounded-full bg-slate-200" />
                <Skeleton className="h-5 w-24 rounded-full bg-slate-200" />
              </div>

              <div className="flex items-center gap-2 md:justify-center">
                <Skeleton className="h-3 w-12 rounded-full bg-slate-200" />
                <Skeleton className="h-10 w-16 rounded-full bg-slate-200" />
              </div>

              <Skeleton className="h-9 w-20 rounded-full bg-slate-200 md:justify-self-end" />
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
