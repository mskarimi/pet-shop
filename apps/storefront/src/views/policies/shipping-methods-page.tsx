import { t } from "@lib/i18n"
import type { PolicyPage as CmsPolicyPage } from "@lib/strapi/types"

import { PolicyPage, type PolicyPageProps } from "."

const fallback = (): Omit<PolicyPageProps, "breadcrumbs"> => {
  const prefix = "pages.shippingMethods"

  return {
    eyebrow: t(`${prefix}.eyebrow`),
    title: t(`${prefix}.title`),
    description: t(`${prefix}.description`),
    introductionTitle: t(`${prefix}.introduction.title`),
    introduction: t(`${prefix}.introduction.description`),
    sections: [
      {
        title: t(`${prefix}.method.title`),
        description: t(`${prefix}.method.description`),
        items: [
          t(`${prefix}.method.coverage`),
          t(`${prefix}.method.cost`),
          t(`${prefix}.method.availability`),
        ],
      },
      {
        title: t(`${prefix}.address.title`),
        items: [
          t(`${prefix}.address.recipient`),
          t(`${prefix}.address.phone`),
          t(`${prefix}.address.location`),
          t(`${prefix}.address.postalCode`),
        ],
      },
    ],
    stepsTitle: t(`${prefix}.process.title`),
    steps: [
      t(`${prefix}.process.address`),
      t(`${prefix}.process.availability`),
      t(`${prefix}.process.review`),
      t(`${prefix}.process.preparation`),
      t(`${prefix}.process.delivery`),
    ],
    notes: [
      {
        title: t(`${prefix}.time.title`),
        description: t(`${prefix}.time.description`),
      },
      {
        title: t(`${prefix}.tracking.title`),
        description: t(`${prefix}.tracking.description`),
      },
      {
        title: t(`${prefix}.issue.title`),
        description: t(`${prefix}.issue.description`),
      },
      {
        title: t(`${prefix}.damage.title`),
        description: t(`${prefix}.damage.description`),
      },
    ],
    related: {
      href: "/returned",
      label: t(`${prefix}.related.label`),
      description: t(`${prefix}.related.description`),
    },
  }
}

const withCms = (
  content: CmsPolicyPage | null | undefined,
): Omit<PolicyPageProps, "breadcrumbs"> => {
  const local = fallback()
  if (!content) return local
  return {
    ...local,
    eyebrow: content.eyebrow ?? local.eyebrow,
    title: content.title,
    description: content.description ?? local.description,
    introductionTitle: content.introductionTitle ?? local.introductionTitle,
    introduction: content.introduction ?? local.introduction,
    sections: content.sections.length
      ? content.sections.map((section) => ({
          ...section,
          description: section.description ?? undefined,
        }))
      : local.sections,
    stepsTitle: content.stepsTitle ?? local.stepsTitle,
    steps: content.steps.length ? content.steps : local.steps,
    notes: content.notes.length ? content.notes : local.notes,
    related: content.related
      ? {
          href: content.related.href,
          label: content.related.label,
          description: content.related.description ?? local.related.description,
        }
      : local.related,
  }
}

export function ShippingMethodsPage({
  content,
}: {
  content?: CmsPolicyPage | null
}) {
  const props = withCms(content)
  return (
    <PolicyPage
      {...props}
      breadcrumbs={[
        { label: t("navigation.home"), href: "/" },
        { label: props.title, current: true },
      ]}
    />
  )
}
