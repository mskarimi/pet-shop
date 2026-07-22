import Link from "next/link"
import type { HTMLAttributes, ReactNode } from "react"
import { cn } from "@lib/utils"

export type CategoryCardProps = HTMLAttributes<HTMLAnchorElement> & {
  href: string
  title: string
  description?: string
  icon: ReactNode
  accent?: string
}

export function CategoryCard({
  href,
  title,
  description,
  icon,
  accent = "bg-muted",
  className,
  ...props
}: CategoryCardProps) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-h-36 flex-col justify-between rounded-[1.75rem] border border-border bg-card p-5 shadow-sm transition hover:-translate-y-1 hover:border-primary hover:shadow-md",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "flex h-14 w-14 items-center justify-center rounded-2xl text-3xl text-primary transition group-hover:scale-110",
          accent,
        )}
      >
        {icon}
      </span>
      <span>
        <span className="block text-base font-black text-card-foreground">
          {title}
        </span>
        {description && (
          <span className="mt-1 block text-sm text-muted-foreground">
            {description}
          </span>
        )}
      </span>
    </Link>
  )
}
