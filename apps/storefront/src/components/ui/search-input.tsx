import { InputHTMLAttributes, forwardRef } from "react"
import { cn } from "@lib/utils"

export type SearchInputProps = InputHTMLAttributes<HTMLInputElement>

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ className, ...props }, ref) => (
    <div className="relative">
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">
        ⌕
      </span>
      <input
        ref={ref}
        type="search"
        className={cn(
          "h-12 w-full rounded-full border border-slate-200 bg-white pl-11 pr-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-100",
          className,
        )}
        {...props}
      />
    </div>
  ),
)

SearchInput.displayName = "SearchInput"
