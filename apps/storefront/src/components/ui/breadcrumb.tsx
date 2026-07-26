import Link from "next/link"

import { cn } from "@lib/utils"

export type BreadcrumbItem = {
  label: string
  href?: string
  current?: boolean
}

export type BreadcrumbProps = {
  items: BreadcrumbItem[]
  ariaLabel: string
  className?: string
}

export function Breadcrumb({ items, ariaLabel, className }: BreadcrumbProps) {
  return (
    <nav aria-label={ariaLabel} className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small-regular text-muted-foreground">
        {items.map((item, index) => {
          const isCurrent = item.current === true

          return (
            <li
              key={`${item.label}-${index}`}
              className="flex min-w-0 items-center gap-2"
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className="shrink-0 text-muted-foreground"
                >
                  /
                </span>
              ) : null}
              {isCurrent ? (
                <span
                  aria-current="page"
                  className="min-w-0 break-words text-foreground"
                >
                  {item.label}
                </span>
              ) : item.href ? (
                <Link
                  prefetch={false}
                  href={item.href}
                  className="min-w-0 break-words rounded-base transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {item.label}
                </Link>
              ) : (
                <span className="min-w-0 break-words">{item.label}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
