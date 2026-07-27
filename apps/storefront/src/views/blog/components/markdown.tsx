import Image from "next/image"
import type { Components } from "react-markdown"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { isTrustedStrapiMediaUrl } from "@lib/strapi/media"

const safeUrl = (url?: string) =>
  url && (/^(https?:|mailto:)/i.test(url) || /^\/(?!\/)/.test(url))
    ? url
    : undefined

const components: Components = {
  a({ children, href }) {
    const safeHref = safeUrl(href)

    if (!safeHref) return <>{children}</>

    const external = safeHref.startsWith("http")
    return (
      <a
        href={safeHref}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className="font-bold text-primary underline underline-offset-4"
      >
        {children}
      </a>
    )
  },
  img({ alt, src }) {
    const safeSrc =
      typeof src === "string" ? isTrustedStrapiMediaUrl(src) : null

    return safeSrc ? (
      <figure className="my-7">
        <Image
          src={safeSrc}
          alt={alt || ""}
          width={1200}
          height={675}
          className="h-auto w-full rounded-large object-cover"
        />
        {alt ? (
          <figcaption className="mt-2 text-center text-xs text-muted-foreground">
            {alt}
          </figcaption>
        ) : null}
      </figure>
    ) : null
  },
  blockquote({ children }) {
    return (
      <blockquote className="my-6 border-r-4 border-primary pr-4 text-lg leading-8 text-muted-foreground">
        {children}
      </blockquote>
    )
  },
  code({ children, className }) {
    const block = className?.startsWith("language-")
    return block ? (
      <code dir="ltr" className="text-sm text-card">
        {children}
      </code>
    ) : (
      <code dir="ltr" className="rounded-base bg-muted px-1.5 py-0.5 text-xs">
        {children}
      </code>
    )
  },
  pre({ children }) {
    return (
      <pre
        dir="ltr"
        className="my-6 overflow-x-auto rounded-large bg-foreground p-4 text-left"
      >
        {children}
      </pre>
    )
  },
  table({ children }) {
    return (
      <div className="my-7 overflow-x-auto">
        <table className="min-w-full border-collapse text-right text-sm">
          {children}
        </table>
      </div>
    )
  },
  th({ children }) {
    return (
      <th className="border border-border bg-muted px-3 py-2 font-bold">
        {children}
      </th>
    )
  },
  td({ children }) {
    return (
      <td className="border border-border px-3 py-2 align-top">{children}</td>
    )
  },
  hr() {
    return <hr className="my-8 border-border" />
  },
}

/** Markdown is parsed by react-markdown; raw HTML is deliberately skipped. */
export function Markdown({ source }: { source: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
      {source}
    </ReactMarkdown>
  )
}
