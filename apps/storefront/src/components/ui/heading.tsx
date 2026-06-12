import type { ComponentPropsWithRef } from "react"
import { cn } from "@lib/utils"

type HeadingLevel = "h1" | "h2" | "h3" | "h4"

export type HeadingProps = ComponentPropsWithRef<HeadingLevel> & {
  level?: HeadingLevel
}

const styles: Record<HeadingLevel, string> = {
  h1: "text-4xl font-black tracking-tight text-slate-950 small:text-6xl",
  h2: "text-2xl font-black tracking-tight text-slate-950 small:text-4xl",
  h3: "text-lg font-bold text-slate-950 small:text-2xl",
  h4: "text-base font-bold text-slate-950 small:text-lg",
}

export function Heading({
  className,
  level: Component = "h2",
  ref,
  ...props
}: HeadingProps) {
  return (
    <Component
      ref={ref}
      className={cn(styles[Component], className)}
      {...props}
    />
  )
}
