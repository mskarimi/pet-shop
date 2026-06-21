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
    "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus-visible:ring-emerald-600 disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none",
  secondary:
    "bg-slate-950 text-white shadow-sm hover:bg-slate-800 focus-visible:ring-slate-950 disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none",
  outline:
    "border border-slate-200 bg-white text-slate-900 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:ring-emerald-600 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400",
  ghost:
    "text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:ring-slate-400 disabled:bg-transparent disabled:text-slate-400",
  soft: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 focus-visible:ring-emerald-600 disabled:bg-slate-100 disabled:text-slate-400",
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
