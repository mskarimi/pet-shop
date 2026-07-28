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
  h1({ children }) {
    return (
      <h2 className="mt-12 text-2xl font-black leading-[1.65] tracking-tight text-foreground small:mt-16 small:text-3xl">
        {children}
      </h2>
    )
  },
  h2({ children }) {
    return (
      <h2 className="mt-12 text-2xl font-black leading-[1.65] tracking-tight text-foreground small:mt-16 small:text-3xl">
        {children}
      </h2>
    )
  },
  h3({ children }) {
    return (
      <h3 className="mt-10 text-xl font-black leading-[1.65] text-foreground small:mt-12 small:text-2xl">
        {children}
      </h3>
    )
  },
  h4({ children }) {
    return (
      <h4 className="mt-8 text-lg font-bold leading-8 text-foreground small:mt-10">
        {children}
      </h4>
    )
  },
  p({ children }) {
    return (
      <p className="mt-5 leading-8 text-foreground small:mt-6 small:leading-9">
        {children}
      </p>
    )
  },
  strong({ children }) {
    return <strong className="font-black text-foreground">{children}</strong>
  },
  em({ children }) {
    return <em className="text-foreground">{children}</em>
  },
  a({ children, href }) {
    const safeHref = safeUrl(href)

    if (!safeHref) return <>{children}</>

    const external = safeHref.startsWith("http")
    return (
      <a
        href={safeHref}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className="font-bold text-primary underline decoration-primary/50 underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {children}
      </a>
    )
  },
  img({ alt, src }) {
    const safeSrc =
      typeof src === "string" ? isTrustedStrapiMediaUrl(src) : null

    return safeSrc ? (
      <figure className="my-8 small:my-10">
        <Image
          src={safeSrc}
          alt={alt || ""}
          width={1200}
          height={675}
          className="h-auto w-full rounded-large border border-border object-cover"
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
      <blockquote className="my-8 rounded-large border border-border border-r-4 border-r-primary bg-muted px-5 py-6 text-lg leading-9 text-foreground small:my-10 small:px-7">
        {children}
      </blockquote>
    )
  },
  ul({ children }) {
    return (
      <ul className="my-6 list-disc space-y-2 pr-6 marker:text-primary small:my-8">
        {children}
      </ul>
    )
  },
  ol({ children }) {
    return (
      <ol className="my-6 list-decimal space-y-2 pr-6 marker:font-bold marker:text-primary small:my-8">
        {children}
      </ol>
    )
  },
  li({ children }) {
    return <li className="pr-1 leading-8 small:leading-9">{children}</li>
  },
  code({ children, className }) {
    const block = className?.startsWith("language-")
    return block ? (
      <code dir="ltr" className="text-sm text-card">
        {children}
      </code>
    ) : (
      <code
        dir="ltr"
        className="rounded-base bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
      >
        {children}
      </code>
    )
  },
  pre({ children }) {
    return (
      <pre
        dir="ltr"
        className="my-8 max-w-full overflow-x-auto rounded-large bg-foreground p-4 text-left leading-7 shadow-sm [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-card [&_code]:text-sm small:my-10 small:p-5"
      >
        {children}
      </pre>
    )
  },
  table({ children }) {
    return (
      <div className="my-8 max-w-full overflow-x-auto rounded-large border border-border small:my-10">
        <table className="min-w-full border-collapse text-right text-sm leading-7">
          {children}
        </table>
      </div>
    )
  },
  tr({ children }) {
    return (
      <tr className="border-b border-border last:border-b-0">{children}</tr>
    )
  },
  th({ children }) {
    return (
      <th className="bg-muted px-4 py-3 text-start font-black">{children}</th>
    )
  },
  td({ children }) {
    return <td className="px-4 py-3 text-start align-top">{children}</td>
  },
  hr() {
    return <hr className="my-10 border-border small:my-12" />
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
