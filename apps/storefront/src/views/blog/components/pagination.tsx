import Link from "next/link"

import { Button } from "@components/ui"
import type { Pagination as PaginationData } from "@lib/strapi/types"
import { ArrowLeft, ArrowRight } from "@medusajs/icons"

export function BlogPagination({
  pagination,
  pathname,
  labels,
}: {
  pagination: PaginationData
  pathname: string
  labels: { previous: string; next: string; page: string; of: string }
}) {
  if (pagination.pageCount <= 1) return null
  const href = (page: number) => `${pathname}?page=${page}`
  return (
    <nav
      aria-label={labels.page}
      className="mt-10 flex flex-wrap items-center justify-center gap-2 rounded-large border border-border bg-muted p-2 small:gap-3"
    >
      {pagination.page > 1 ? (
        <Button asChild variant="outline" size="sm" className="min-h-10">
          <Link href={href(pagination.page - 1)} rel="prev">
            <ArrowRight className="size-4" aria-hidden="true" />
            {labels.previous}
          </Link>
        </Button>
      ) : (
        <span aria-disabled="true" className="inline-flex min-h-10 items-center px-3 text-xs text-muted-foreground">
          <ArrowRight className="size-4" aria-hidden="true" />
          {labels.previous}
        </span>
      )}
      <span aria-current="page" className="inline-flex min-h-10 items-center rounded-full bg-card px-4 text-sm font-bold text-foreground shadow-sm">
        {labels.page} {pagination.page} {labels.of} {pagination.pageCount}
      </span>
      {pagination.page < pagination.pageCount ? (
        <Button asChild variant="outline" size="sm" className="min-h-10">
          <Link href={href(pagination.page + 1)} rel="next">
            {labels.next}
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <span aria-disabled="true" className="inline-flex min-h-10 items-center px-3 text-xs text-muted-foreground">
          {labels.next}
          <ArrowLeft className="size-4" aria-hidden="true" />
        </span>
      )}
    </nav>
  )
}
