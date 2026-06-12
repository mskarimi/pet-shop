import type { ComponentPropsWithRef } from "react"
import { cn } from "@lib/utils"

export type ContainerProps = ComponentPropsWithRef<"div"> & {
  size?: "default" | "wide" | "narrow"
}

const sizes: Record<NonNullable<ContainerProps["size"]>, string> = {
  narrow: "max-w-5xl",
  default: "max-w-[1440px]",
  wide: "max-w-[1680px]",
}

export function Container({
  className,
  size = "default",
  ref,
  ...props
}: ContainerProps) {
  return (
    <div
      ref={ref}
      className={cn(
        "mx-auto w-full px-4 xsmall:px-6 small:px-8",
        sizes[size],
        className,
      )}
      {...props}
    />
  )
}
