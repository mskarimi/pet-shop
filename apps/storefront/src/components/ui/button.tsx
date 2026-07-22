import { Slot } from "@radix-ui/react-slot"
import type { ComponentPropsWithRef, ReactNode } from "react"
import { cn } from "@lib/utils"

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "soft"
export type ButtonSize = "sm" | "md" | "lg" | "icon"

export type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: ButtonVariant
  size?: ButtonSize
  isLoading?: boolean
  loadingContent?: ReactNode
  asChild?: boolean
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover active:bg-primary-active focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none",
  secondary:
    "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary-hover focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none",
  outline:
    "border border-border bg-card text-card-foreground hover:border-primary hover:bg-muted hover:text-primary focus-visible:ring-ring disabled:border-border disabled:bg-disabled disabled:text-disabled-foreground",
  ghost:
    "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring disabled:bg-transparent disabled:text-disabled-foreground",
  soft: "bg-muted text-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground",
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-9 rounded-full px-4 text-xs",
  md: "h-11 rounded-full px-5 text-sm",
  lg: "h-12 rounded-full px-6 text-base",
  icon: "h-10 w-10 rounded-full p-0",
}

export function Button({
  className,
  variant = "primary",
  size = "md",
  isLoading = false,
  loadingContent = "Loading…",
  asChild = false,
  disabled,
  children,
  ref,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      ref={ref}
      disabled={disabled || isLoading}
      className={cn(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {isLoading ? loadingContent : children}
    </Comp>
  )
}
