"use client"

import Spinner from "@modules/common/icons/spinner"
import { usePathname, useRouter } from "next/navigation"
import { useLayoutEffect } from "react"

function Default() {
  const router = useRouter()
  const pathname = usePathname()

  useLayoutEffect(() => {
    console.log({ pathname })
    router.replace("/account")
  }, [])

  return (
    <div className="flex items-center justify-center w-full h-full text-ui-fg-base">
      <Spinner size={36} />
    </div>
  )
}

export default Default
