import type { HTMLAttributes } from "react"
import { cn } from "@lib/utils"

export type PriceProps = HTMLAttributes<HTMLDivElement> & {
  price: string
  originalPrice?: string
}

export function Price({
  price,
  originalPrice,
  className,
  ...props
}: PriceProps) {
  return (
    <div className={cn("flex items-baseline gap-2", className)} {...props}>
      {originalPrice && (
        <span className="text-xs font-medium text-slate-400 line-through">
          {originalPrice}
        </span>
      )}
      <span className="text-lg font-black text-emerald-700">{price}</span>
    </div>
  )
}
