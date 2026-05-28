import { HTMLAttributes, forwardRef } from "react"
import { cn } from "@lib/utils"

type HeadingLevel = "h1" | "h2" | "h3" | "h4"

export type HeadingProps = HTMLAttributes<HTMLHeadingElement> & {
  level?: HeadingLevel
}

const styles: Record<HeadingLevel, string> = {
  h1: "text-4xl font-black tracking-tight text-slate-950 small:text-6xl",
  h2: "text-2xl font-black tracking-tight text-slate-950 small:text-4xl",
  h3: "text-lg font-bold text-slate-950 small:text-2xl",
  h4: "text-base font-bold text-slate-950 small:text-lg",
}

export const Heading = forwardRef<HTMLHeadingElement, HeadingProps>(
  ({ className, level: Component = "h2", ...props }, ref) => (
    <Component
      ref={ref}
      className={cn(styles[Component], className)}
      {...props}
    />
  ),
)

Heading.displayName = "Heading"
