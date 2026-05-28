import { HTMLAttributes, forwardRef } from "react"
import { cn } from "@lib/utils"

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  variant?: "emerald" | "amber" | "rose" | "slate" | "white"
}

const variants: Record<NonNullable<BadgeProps["variant"]>, string> = {
  emerald: "bg-emerald-100 text-emerald-700",
  amber: "bg-amber-100 text-amber-800",
  rose: "bg-rose-100 text-rose-700",
  slate: "bg-slate-100 text-slate-700",
  white: "bg-white/90 text-slate-900 shadow-sm ring-1 ring-slate-200/70",
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = "slate", ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-xs font-bold",
        variants[variant],
        className,
      )}
      {...props}
    />
  ),
)

Badge.displayName = "Badge"
