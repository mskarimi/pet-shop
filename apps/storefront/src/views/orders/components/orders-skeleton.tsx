import { Skeleton } from "@components/ui"

export function OrdersSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: 3 }).map((_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-[2rem] border border-slate-100 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-col gap-4 small:flex-row small:items-center small:justify-between">
            <div className="space-y-3">
              <Skeleton className="h-5 w-32 bg-slate-100" />
              <Skeleton className="h-4 w-56 bg-slate-100" />
            </div>
            <Skeleton className="h-10 w-28 rounded-full bg-slate-100" />
          </div>
          <div className="mt-5 grid grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((__, itemIndex) => (
              <Skeleton
                key={itemIndex}
                className="aspect-square rounded-2xl bg-slate-100"
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
