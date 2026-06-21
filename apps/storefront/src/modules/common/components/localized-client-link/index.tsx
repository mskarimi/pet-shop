"use client"

import Link from "next/link"
import React from "react"

const LocalizedClientLink = ({
  children,
  href,
  ...props
}: {
  children?: React.ReactNode
  href: string
  className?: string
  onClick?: () => void
  passHref?: true
  [x: string]: unknown
}) => {
  return (
    <Link href={href} prefetch={false} {...props}>
      {children}
    </Link>
  )
}

export default LocalizedClientLink
