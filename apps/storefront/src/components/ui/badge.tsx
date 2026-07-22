import type { ComponentPropsWithRef } from "react"
import { cn } from "@lib/utils"

export type BadgeProps = ComponentPropsWithRef<"span"> & {
  variant?: "emerald" | "amber" | "rose" | "slate" | "white"
}

const variants: Record<NonNullable<BadgeProps["variant"]>, string> = {
  emerald: "bg-muted text-primary",
  amber: "bg-accent text-accent-foreground",
  rose: "bg-destructive text-destructive-foreground",
  slate: "bg-muted text-muted-foreground",
  white: "bg-card text-card-foreground shadow-sm ring-1 ring-border",
}

export function Badge({
  className,
  variant = "slate",
  ref,
  ...props
}: BadgeProps) {
  return (
    <span
      ref={ref}
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-xs font-bold",
        variants[variant],
        className,
      )}
      {...props}
    />
  )
}
