import { ReactNode } from "react"
import { cn } from "@lib/utils"

export type ProductCarouselProps = {
  children: ReactNode
  className?: string
}

export function ProductCarousel({ children, className }: ProductCarouselProps) {
  return (
    <div
      className={cn(
        "-mx-4 overflow-x-auto px-4 pb-4 no-scrollbar small:mx-0 small:px-0",
        className,
      )}
    >
      <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-4 small:auto-cols-[minmax(250px,1fr)] medium:auto-cols-[minmax(280px,1fr)]">
        {children}
      </div>
    </div>
  )
}
