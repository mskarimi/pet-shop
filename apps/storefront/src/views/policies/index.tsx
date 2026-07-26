import { Container } from "@components/ui"
import { ArrowLeft, CheckCircle, InformationCircle } from "@medusajs/icons"
import Link from "next/link"

type PolicyListSection = {
  title: string
  description?: string
  items: string[]
}

type PolicyPageProps = {
  currentLabel: string
  eyebrow: string
  title: string
  description: string
  introductionTitle: string
  introduction: string
  sections: PolicyListSection[]
  stepsTitle: string
  steps: string[]
  notes: Array<{ title: string; description: string }>
  related: { href: string; label: string; description: string }
  breadcrumbs: { home: string; current: string }
}

const Section = ({ title, description, items }: PolicyListSection) => (
  <section className="rounded-large border border-border bg-card p-5 shadow-sm small:p-7">
    <h2 className="text-xl-semi text-foreground">{title}</h2>
    {description ? (
      <p className="mt-3 max-w-3xl text-base-regular leading-8 text-muted-foreground">
        {description}
      </p>
    ) : null}
    <ul className="mt-5 grid gap-3" role="list">
      {items.map((item) => (
        <li
          key={item}
          className="flex items-start gap-3 text-base-regular leading-7 text-foreground"
        >
          <CheckCircle
            className="mt-1 size-5 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  </section>
)

export function PolicyPage({
  currentLabel,
  eyebrow,
  title,
  description,
  introductionTitle,
  introduction,
  sections,
  stepsTitle,
  steps,
  notes,
  related,
  breadcrumbs,
}: PolicyPageProps) {
  return (
    <article className="pb-12 pt-6 small:pb-20 small:pt-10">
      <Container>
        <nav
          aria-label={breadcrumbs.current}
          className="mb-6 text-small-regular text-muted-foreground"
        >
          <ol className="flex flex-wrap items-center gap-2" role="list">
            <li>
              <Link
                href="/"
                className="rounded-base hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {breadcrumbs.home}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-foreground">
              {currentLabel}
            </li>
          </ol>
        </nav>

        <header className="rounded-large border border-primary/20 bg-muted px-5 py-8 small:px-10 small:py-12">
          <p className="text-small-semi text-primary">{eyebrow}</p>
          <h1 className="mt-3 max-w-3xl text-3xl-semi text-foreground">
            {title}
          </h1>
          <p className="mt-4 max-w-3xl text-base-regular leading-8 text-muted-foreground small:text-large-regular">
            {description}
          </p>
        </header>

        <section
          className="mt-6 rounded-large border border-accent bg-accent/40 p-5 small:mt-8 small:p-7"
          aria-labelledby="policy-introduction-title"
        >
          <div className="flex items-start gap-3">
            <InformationCircle
              className="mt-1 size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div>
              <h2
                id="policy-introduction-title"
                className="text-xl-semi text-foreground"
              >
                {introductionTitle}
              </h2>
              <p className="mt-2 max-w-4xl text-base-regular leading-8 text-foreground">
                {introduction}
              </p>
            </div>
          </div>
        </section>

        <div className="mt-6 grid gap-5 small:mt-8 small:grid-cols-2">
          {sections.map((section) => (
            <Section key={section.title} {...section} />
          ))}
        </div>

        <section
          className="mt-6 rounded-large border border-border bg-card p-5 shadow-sm small:mt-8 small:p-7"
          aria-labelledby="policy-steps-title"
        >
          <h2 id="policy-steps-title" className="text-xl-semi text-foreground">
            {stepsTitle}
          </h2>
          <ol className="mt-5 grid gap-4" role="list">
            {steps.map((step, index) => (
              <li
                key={step}
                className="grid grid-cols-[2.25rem_1fr] items-start gap-3"
              >
                <span
                  className="flex size-9 items-center justify-center rounded-full bg-primary text-base-semi text-primary-foreground"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <p className="pt-1 text-base-regular leading-7 text-foreground">
                  {step}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <div className="mt-6 grid gap-5 small:mt-8 small:grid-cols-2">
          {notes.map((note) => (
            <section
              key={note.title}
              className="rounded-large border border-border bg-card p-5 small:p-7"
            >
              <h2 className="text-xl-semi text-foreground">{note.title}</h2>
              <p className="mt-3 text-base-regular leading-8 text-muted-foreground">
                {note.description}
              </p>
            </section>
          ))}
        </div>

        <aside className="mt-6 rounded-large bg-primary p-6 text-primary-foreground small:mt-8 small:flex small:items-center small:justify-between small:gap-8 small:p-8">
          <div>
            <h2 className="text-xl-semi">{related.label}</h2>
            <p className="mt-2 max-w-2xl text-base-regular leading-7 text-primary-foreground/85">
              {related.description}
            </p>
          </div>
          <Link
            href={related.href}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-base bg-card px-4 py-2 text-base-semi text-foreground transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-primary small:mt-0 small:shrink-0"
          >
            {related.label}
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        </aside>
      </Container>
    </article>
  )
}
