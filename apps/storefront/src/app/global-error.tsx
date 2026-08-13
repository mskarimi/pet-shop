"use client"

import { ServerErrorState, type ServerErrorCopy } from "@components/ui"
import common from "@lib/i18n/locales/fa/common.json"
import "@styles/fonts.css"
import "@styles/globals.css"

type GlobalErrorProps = {
  error: Error & { digest?: string }
  reset: () => void
}

const copy: ServerErrorCopy = common.serverError

export default function GlobalError({
  error: _error,
  reset,
}: GlobalErrorProps) {
  return (
    <html lang="fa" dir="rtl" data-mode="light">
      <body className="font-iranSans antialiased">
        <ServerErrorState copy={copy} reset={reset} />
      </body>
    </html>
  )
}
