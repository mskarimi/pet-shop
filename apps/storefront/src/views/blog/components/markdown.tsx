import Image from "next/image"
import Link from "next/link"
import type { ReactNode } from "react"

import { isTrustedStrapiMediaUrl } from "@lib/strapi/media"

const safeUrl = (url: string) =>
  /^(https?:|mailto:)/i.test(url) || /^\/(?!\/)/.test(url) ? url : null
const safeImageUrl = (url: string) =>
  /^(https?:\/\/|\/[^/])/i.test(url) ? isTrustedStrapiMediaUrl(url) : null
const inline = (value: string): ReactNode[] =>
  value
    .split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, index) => {
      const link = part.match(/^\[([^\]]+)\]\(([^ )]+)\)$/)
      if (link) {
        const href = safeUrl(link[2])
        return href ? (
          <Link
            key={index}
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
            className="font-bold text-primary underline underline-offset-4"
          >
            {link[1]}
          </Link>
        ) : (
          link[1]
        )
      }
      if (part.startsWith("`"))
        return (
          <code
            key={index}
            dir="ltr"
            className="rounded-base bg-muted px-1.5 py-0.5 text-xs"
          >
            {part.slice(1, -1)}
          </code>
        )
      if (part.startsWith("**"))
        return <strong key={index}>{part.slice(2, -2)}</strong>
      return part
    })

/** Deliberately small Markdown subset. Raw HTML is output as text, never parsed. */
export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r/g, "").split("\n")
  const nodes: ReactNode[] = []
  let code: string[] | null = null
  let list: Array<{ ordered: boolean; value: string }> = []
  let table: string[] | null = null
  const flushList = () => {
    if (!list.length) return
    const ordered = list[0].ordered
    const List = ordered ? "ol" : "ul"
    nodes.push(
      <List
        key={`list-${nodes.length}`}
        className={`my-5 space-y-2 pr-6 ${ordered ? "list-decimal" : "list-disc"}`}
      >
        {list.map((item, index) => (
          <li key={index}>{inline(item.value)}</li>
        ))}
      </List>,
    )
    list = []
  }
  const tableCells = (line: string) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim())
  const flushTable = () => {
    if (!table || table.length < 2) {
      table = null
      return
    }
    const [header, , ...rows] = table
    nodes.push(
      <div key={`table-${nodes.length}`} className="my-7 overflow-x-auto">
        <table className="min-w-full border-collapse text-right text-sm">
          <thead className="bg-muted">
            <tr>
              {tableCells(header).map((cell, index) => (
                <th
                  key={index}
                  scope="col"
                  className="border border-border px-3 py-2 font-bold"
                >
                  {inline(cell)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {tableCells(row).map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="border border-border px-3 py-2 align-top"
                  >
                    {inline(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    )
    table = null
  }
  lines.forEach((line, index) => {
    if (table && /^\|.*\|\s*$/.test(line)) {
      table.push(line)
      return
    }
    flushTable()
    if (
      /^\|.*\|\s*$/.test(line) &&
      /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(
        lines[index + 1] || "",
      )
    ) {
      flushList()
      table = [line]
      return
    }
    if (line.startsWith("```")) {
      if (code) {
        nodes.push(
          <pre
            key={`code-${index}`}
            dir="ltr"
            className="my-6 overflow-x-auto rounded-large bg-foreground p-4 text-left text-sm text-card"
          >
            <code>{code.join("\n")}</code>
          </pre>,
        )
        code = null
      } else {
        flushList()
        code = []
      }
      return
    }
    if (code) {
      code.push(line)
      return
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    const image = line.match(/^!\[([^\]]*)\]\(([^ )]+)\)$/)
    if (image) {
      flushList()
      const src = safeImageUrl(image[2])
      if (src)
        nodes.push(
          <figure key={`image-${index}`} className="my-7">
            <Image
              src={src}
              alt={image[1]}
              width={1200}
              height={675}
              className="h-auto w-full rounded-large object-cover"
            />
            <figcaption className="mt-2 text-center text-xs text-muted-foreground">
              {image[1]}
            </figcaption>
          </figure>,
        )
      return
    }
    if (heading) {
      flushList()
      const Tag = `h${heading[1].length}` as "h1" | "h2" | "h3"
      nodes.push(
        <Tag
          key={`heading-${index}`}
          className="mt-9 text-2xl font-black leading-9 text-foreground"
        >
          {inline(heading[2])}
        </Tag>,
      )
      return
    }
    flushList()
    if (line.startsWith("> "))
      nodes.push(
        <blockquote
          key={`quote-${index}`}
          className="my-6 border-r-4 border-primary pr-4 text-lg leading-8 text-muted-foreground"
        >
          {inline(line.slice(2))}
        </blockquote>,
      )
    else if (line.trim())
      nodes.push(
        <p key={`p-${index}`} className="my-4 leading-8 text-foreground">
          {inline(line)}
        </p>,
      )
    const unordered = line.match(/^[-*+]\s+(.+)$/)
    const ordered = line.match(/^\d+[.)]\s+(.+)$/)
    if (unordered || ordered) {
      list.push({
        ordered: Boolean(ordered),
        value: (unordered || ordered)?.[1] || "",
      })
      return
    }
    flushList()
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line))
      nodes.push(<hr key={`hr-${index}`} className="my-8 border-border" />)
    else if (line.startsWith("> "))
      nodes.push(
        <blockquote
          key={`quote-${index}`}
          className="my-6 border-r-4 border-primary pr-4 text-lg leading-8 text-muted-foreground"
        >
          {inline(line.slice(2))}
        </blockquote>,
      )
    else if (line.trim())
      nodes.push(
        <p key={`p-${index}`} className="my-4 leading-8 text-foreground">
          {inline(line)}
        </p>,
      )
    flushList()
    if (line.startsWith("> "))
      nodes.push(
        <blockquote
          key={`quote-${index}`}
          className="my-6 border-r-4 border-primary pr-4 text-lg leading-8 text-muted-foreground"
        >
          {inline(line.slice(2))}
        </blockquote>,
      )
    else if (line.trim())
      nodes.push(
        <p key={`p-${index}`} className="my-4 leading-8 text-foreground">
          {inline(line)}
        </p>,
      )
  })
  flushTable()
  flushList()
  const trailingCode = code as unknown as string[] | null
  if (trailingCode)
    nodes.push(
      <pre
        key="code-final"
        dir="ltr"
        className="my-6 overflow-x-auto rounded-large bg-foreground p-4 text-left text-sm text-card"
      >
        <code>{trailingCode.join("\n")}</code>
      </pre>,
    )
  return <div>{nodes}</div>
}
