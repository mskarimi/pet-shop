"use client"

import Spinner from "@modules/common/icons/spinner"
import {
  clearIntentionalLogoutRedirect,
  isIntentionalLogoutRedirect,
} from "@queries/use-session-epoch"
import { usePathname, useRouter } from "next/navigation"
import { useLayoutEffect } from "react"

function Default() {
  const router = useRouter()
  const pathname = usePathname()

  useLayoutEffect(() => {
    if (isIntentionalLogoutRedirect()) {
      router.replace("/account")
      const timer = window.setTimeout(clearIntentionalLogoutRedirect, 250)
      return () => window.clearTimeout(timer)
    }

    router.replace(`/account?callbackUrl=${pathname}`)
  }, [pathname, router])

  return (
    <div className="flex items-center justify-center w-full h-full text-ui-fg-base">
      <Spinner size={36} />
    </div>
  )
}

export default Default
