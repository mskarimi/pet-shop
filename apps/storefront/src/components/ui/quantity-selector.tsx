"use client"

import type { ButtonHTMLAttributes } from "react"
import { cn } from "@lib/utils"

type QuantitySelectorProps = {
  value: number
  min?: number
  max?: number
  onChange: (value: number) => void
  className?: string
}

function StepButton({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-40",
        className,
      )}
      {...props}
    />
  )
}

export function QuantitySelector({
  value,
  min = 1,
  max = 99,
  onChange,
  className,
}: QuantitySelectorProps) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white p-1",
        className,
      )}
    >
      <StepButton
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        aria-label="Decrease quantity"
      >
        −
      </StepButton>
      <span
        className="min-w-8 text-center text-sm font-bold text-slate-900"
        aria-live="polite"
      >
        {value}
      </span>
      <StepButton
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        aria-label="Increase quantity"
      >
        +
      </StepButton>
    </div>
  )
}
