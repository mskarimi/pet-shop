import Link from "next/link"
import { AnchorHTMLAttributes, ReactNode } from "react"

type HomeLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  countryCode: string
  href: string
  children: ReactNode
}

export function HomeLink({
  countryCode,
  href,
  children,
  ...props
}: HomeLinkProps) {
  return (
    <Link href={`/${countryCode}${href}`} {...props}>
      {children}
    </Link>
  )
}
