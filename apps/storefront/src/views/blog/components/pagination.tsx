import Link from "next/link"

import { Button } from "@components/ui"
import type { Pagination as PaginationData } from "@lib/strapi/types"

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
      className="mt-10 flex items-center justify-center gap-3"
    >
      {pagination.page > 1 ? (
        <Button asChild variant="outline" size="sm">
          <Link href={href(pagination.page - 1)} rel="prev">
            {labels.previous}
          </Link>
        </Button>
      ) : (
        <span className="inline-flex h-9 items-center px-4 text-xs text-muted-foreground">
          {labels.previous}
        </span>
      )}
      <span aria-current="page" className="text-sm font-bold text-foreground">
        {labels.page} {pagination.page} {labels.of} {pagination.pageCount}
      </span>
      {pagination.page < pagination.pageCount ? (
        <Button asChild variant="outline" size="sm">
          <Link href={href(pagination.page + 1)} rel="next">
            {labels.next}
          </Link>
        </Button>
      ) : (
        <span className="inline-flex h-9 items-center px-4 text-xs text-muted-foreground">
          {labels.next}
        </span>
      )}
    </nav>
  )
}
