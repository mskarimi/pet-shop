import { HTMLAttributes, ReactNode, forwardRef } from "react"
import { cn } from "@lib/utils"
import { Container } from "./container"
import { Heading } from "./heading"

export type SectionProps = HTMLAttributes<HTMLElement> & {
  eyebrow?: string
  title?: string
  description?: string
  action?: ReactNode
  contained?: boolean
}

export const Section = forwardRef<HTMLElement, SectionProps>(
  (
    {
      className,
      children,
      eyebrow,
      title,
      description,
      action,
      contained = true,
      ...props
    },
    ref,
  ) => {
    const content = (
      <>
        {(title || description || action || eyebrow) && (
          <div className="mb-6 flex flex-col gap-4 small:mb-8 small:flex-row small:items-end small:justify-between">
            <div className="max-w-2xl">
              {eyebrow && (
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.24em] text-emerald-600">
                  {eyebrow}
                </p>
              )}
              {title && <Heading level="h2">{title}</Heading>}
              {description && (
                <p className="mt-2 text-sm leading-6 text-slate-600 small:text-base">
                  {description}
                </p>
              )}
            </div>
            {action}
          </div>
        )}
        {children}
      </>
    )

    return (
      <section
        ref={ref}
        className={cn("py-8 small:py-12", className)}
        {...props}
      >
        {contained ? <Container>{content}</Container> : content}
      </section>
    )
  },
)

Section.displayName = "Section"
