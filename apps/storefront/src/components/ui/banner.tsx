import type { HTMLAttributes, ReactNode } from "react"
import { cn } from "@lib/utils"
import { Button } from "./button"

export type BannerProps = HTMLAttributes<HTMLDivElement> & {
  eyebrow?: string
  title: string
  description?: string
  actionLabel?: string
  icon?: ReactNode
  tone?: "mint" | "amber" | "blue" | "rose"
}

const tones: Record<NonNullable<BannerProps["tone"]>, string> = {
  mint: "from-emerald-50 to-teal-100 text-emerald-950",
  amber: "from-amber-50 to-orange-100 text-amber-950",
  blue: "from-sky-50 to-indigo-100 text-sky-950",
  rose: "from-rose-50 to-pink-100 text-rose-950",
}

export function Banner({
  className,
  eyebrow,
  title,
  description,
  actionLabel,
  icon,
  tone = "mint",
  ...props
}: BannerProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[2rem] bg-gradient-to-br p-6 shadow-sm ring-1 ring-black/5 small:p-8",
        tones[tone],
        className,
      )}
      {...props}
    >
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/45" />
      <div className="relative z-10 max-w-sm">
        {eyebrow && (
          <p className="mb-2 text-xs font-black uppercase tracking-[0.2em] opacity-70">
            {eyebrow}
          </p>
        )}
        <h3 className="text-2xl font-black tracking-tight">{title}</h3>
        {description && (
          <p className="mt-2 text-sm leading-6 opacity-75">{description}</p>
        )}
        {actionLabel && (
          <Button className="mt-5" variant="secondary" size="sm">
            {actionLabel}
          </Button>
        )}
      </div>
      {icon && (
        <div className="absolute bottom-4 right-5 text-6xl opacity-25 small:text-7xl">
          {icon}
        </div>
      )}
    </div>
  )
}
