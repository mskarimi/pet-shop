import { Container, Skeleton } from "@components/ui"

function ArticleCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-large border border-border bg-card shadow-sm">
      <Skeleton className="aspect-[16/9] w-full rounded-none" />
      <div className="space-y-3 p-5">
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-7 w-11/12" />
        <Skeleton className="h-7 w-8/12" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-9/12" />
        <div className="flex gap-3 border-t border-border pt-4">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      </div>
    </div>
  )
}

export default function Loading() {
  return (
    <Container className="py-10 small:py-16">
      <div className="rounded-large border border-border bg-muted px-5 py-7 small:px-8 small:py-8">
        <Skeleton className="h-10 w-56 small:h-12" />
        <Skeleton className="mt-4 h-6 w-full max-w-xl" />
      </div>
      <div className="mt-6 flex gap-2 overflow-hidden">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-11 w-28 shrink-0 rounded-full" />
        ))}
      </div>
      <Skeleton className="mt-10 h-8 w-28" />
      <div className="mt-7 grid gap-5 xsmall:grid-cols-2 small:mt-8 small:grid-cols-3 small:gap-6">
        {Array.from({ length: 6 }, (_, index) => (
          <ArticleCardSkeleton key={index} />
        ))}
      </div>
      <Skeleton className="mx-auto mt-10 h-14 w-full max-w-sm rounded-large" />
    </Container>
  )
}
