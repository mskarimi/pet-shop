"use client"

import { cn } from "@lib/utils"
import type { ReactNode } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { usePathname } from "next/navigation"

const normalizePath = (path: string) => path.replace(/\/$/, "") || "/"

type CategoryNavigationLinkProps = {
  href: string
  children: ReactNode
  testId: string
}

const CategoryNavigationLink = ({
  href,
  children,
  testId,
}: CategoryNavigationLinkProps) => {
  const pathname = normalizePath(usePathname() || "/")
  const normalizedHref = normalizePath(href)
  const isActive =
    pathname === normalizedHref ||
    (normalizedHref !== "/" && pathname.startsWith(`${normalizedHref}/`))

  return (
    <LocalizedClientLink
      className={cn(
        "inline-flex min-h-10 items-center rounded-2xl px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2",
        isActive
          ? "bg-emerald-50 text-emerald-700"
          : "text-slate-500 hover:bg-slate-50 hover:text-slate-950",
      )}
      href={href}
      aria-current={isActive ? "page" : undefined}
      data-testid={testId}
    >
      {children}
    </LocalizedClientLink>
  )
}

export default CategoryNavigationLink
