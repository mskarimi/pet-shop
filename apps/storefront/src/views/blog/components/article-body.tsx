import Image from "next/image"

import type { ArticleBlock } from "@lib/strapi/types"
import { Markdown } from "./markdown"

export function ArticleBody({ blocks }: { blocks: ArticleBlock[] }) {
  return (
    <div className="text-base leading-8 text-foreground small:text-[1.0625rem] small:leading-9">
      {blocks.map((block, index) => {
        if (block.type === "rich-text")
          return <Markdown key={index} source={block.body} />
        if (block.type === "quote")
          return (
            <blockquote
              key={index}
              className="my-8 rounded-large border border-border border-r-4 border-r-primary bg-muted px-5 py-6 small:my-10 small:px-7"
            >
              <p className="text-lg font-bold leading-9 text-foreground">
                {block.body}
              </p>
              {block.title ? (
                <footer className="mt-3 text-sm text-muted-foreground">
                  {block.title}
                </footer>
              ) : null}
            </blockquote>
          )
        if (block.type === "media" && block.file)
          return (
            <figure key={index} className="my-8 small:my-10">
              {block.file.mime?.startsWith("video/") ? (
                <video
                  controls
                  className="h-auto w-full rounded-large border border-border"
                  preload="metadata"
                >
                  <source src={block.file.url} type={block.file.mime} />
                </video>
              ) : (
                <Image
                  src={block.file.url}
                  alt={block.file.alternativeText || ""}
                  width={block.file.width || 1200}
                  height={block.file.height || 675}
                  className="h-auto w-full rounded-large border border-border object-cover"
                />
              )}
            </figure>
          )
        if (block.type === "slider" && block.files.length)
          return (
            <div
              key={index}
              className="my-8 grid gap-4 small:my-10 small:grid-cols-2"
            >
              {block.files.map((file) => (
                <Image
                  key={file.url}
                  src={file.url}
                  alt={file.alternativeText || ""}
                  width={file.width || 800}
                  height={file.height || 600}
                  className="h-auto w-full rounded-large border border-border object-cover"
                />
              ))}
            </div>
          )
        return null
      })}
    </div>
  )
}
