import type { ComponentPropsWithRef } from "react"
import { cn } from "@lib/utils"

export type SearchInputProps = ComponentPropsWithRef<"input">

export function SearchInput({ className, ref, ...props }: SearchInputProps) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
        ⌕
      </span>
      <input
        ref={ref}
        type="search"
        className={cn(
          "h-12 w-full rounded-full border border-input bg-card pl-11 pr-4 text-sm text-card-foreground outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-4 focus:ring-ring/20",
          className,
        )}
        {...props}
      />
    </div>
  )
}
