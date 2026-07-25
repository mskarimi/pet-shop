import { clx } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export type FooterLink = {
  href: string
  label: string
  isPlaceholder?: boolean
}

export type FooterSection = {
  title: string
  links: FooterLink[]
  testId?: string
}

type FooterLinkListProps = {
  section: FooterSection
}

export const FooterLinkList = ({ section }: FooterLinkListProps) => (
  <div className="flex flex-col gap-y-4">
    <h3 className="text-small leading-[1.3rem] font-medium text-ui-fg-base">
      {section.title}
    </h3>
    <ul
      className="grid grid-cols-1 gap-y-3 text-small-regular text-ui-fg-subtle"
      data-testid={section.testId}
    >
      {section.links.map((link) => (
        <li key={`${section.title}-${link.label}`}>
          <LocalizedClientLink
            className={clx(
              "transition-colors hover:text-ui-fg-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              link.isPlaceholder && "text-ui-fg-muted",
            )}
            href={link.href}
            data-testid={
              section.testId === "footer-categories" ? "category-link" : undefined
            }
            aria-disabled={link.isPlaceholder}
          >
            {link.label}
          </LocalizedClientLink>
        </li>
      ))}
    </ul>
  </div>
)
