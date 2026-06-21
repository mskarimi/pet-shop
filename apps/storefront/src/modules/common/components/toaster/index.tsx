"use client"

import { Toaster } from "sonner"

export default function AppToaster() {
  return (
    <Toaster
      closeButton
      dir="rtl"
      position="bottom-left"
      richColors
      toastOptions={{
        classNames: {
          toast:
            "rounded-large border border-ui-border-base bg-white text-right font-iranSans text-ui-fg-base shadow-elevation-card-hover",
          title: "text-sm font-medium leading-6",
          description: "text-xs text-ui-fg-muted",
          closeButton:
            "border-ui-border-base bg-white text-ui-fg-muted hover:bg-ui-bg-subtle hover:text-ui-fg-base",
          success: "border-emerald-200 text-emerald-800",
          error: "border-rose-200 text-rose-800",
        },
      }}
    />
  )
}
