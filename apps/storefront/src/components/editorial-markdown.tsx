"use client"

import type { Components } from "react-markdown"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

const safeHref = (value?: string) =>
  value && (/^(https?:|mailto:)/i.test(value) || /^\/(?![\\/])/.test(value))
    ? value
    : undefined

const components: Components = {
  h1({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  h2({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  h3({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  h4({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  h5({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  h6({ children }) {
    return <p className="font-semibold">{children}</p>
  },
  p({ children }) {
    return <p className="leading-8">{children}</p>
  },
  a({ children, href }) {
    const safe = safeHref(href)
    if (!safe) return <>{children}</>
    const external = safe.startsWith("http")
    return (
      <a
        href={safe}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className="font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </a>
    )
  },
  ul({ children }) {
    return <ul className="list-disc space-y-1 pr-5">{children}</ul>
  },
  ol({ children }) {
    return <ol className="list-decimal space-y-1 pr-5">{children}</ol>
  },
  img() {
    return null
  },
}

/** Short editorial Markdown; raw HTML is always skipped. */
export function EditorialMarkdown({
  source,
  className,
}: {
  source: string
  className?: string
}) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}
