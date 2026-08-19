import { t } from "@lib/i18n"
import type { PolicyPage as CmsPolicyPage } from "@lib/strapi/types"

import { PolicyPage, type PolicyPageProps } from "."

const fallback = (): Omit<PolicyPageProps, "breadcrumbs"> => {
  const prefix = "pages.returnPolicy"
  return {
    eyebrow: t(`${prefix}.eyebrow`),
    title: t(`${prefix}.title`),
    description: t(`${prefix}.description`),
    introductionTitle: t(`${prefix}.introduction.title`),
    introduction: t(`${prefix}.introduction.description`),
    sections: [
      {
        title: t(`${prefix}.eligibility.title`),
        items: [
          t(`${prefix}.eligibility.used`),
          t(`${prefix}.eligibility.condition`),
        ],
      },
      {
        title: t(`${prefix}.inspection.title`),
        description: t(`${prefix}.inspection.description`),
        items: [
          t(`${prefix}.inspection.exchange`),
          t(`${prefix}.inspection.resend`),
          t(`${prefix}.inspection.refund`),
        ],
      },
    ],
    stepsTitle: t(`${prefix}.request.title`),
    steps: [
      t(`${prefix}.request.contact`),
      t(`${prefix}.request.order`),
      t(`${prefix}.request.images`),
      t(`${prefix}.request.guidance`),
    ],
    notes: [
      {
        title: t(`${prefix}.refund.title`),
        description: t(`${prefix}.refund.description`),
      },
      {
        title: t(`${prefix}.cancellation.title`),
        description: t(`${prefix}.cancellation.description`),
      },
      {
        title: t(`${prefix}.damage.title`),
        description: t(`${prefix}.damage.description`),
      },
      {
        title: t(`${prefix}.cost.title`),
        description: t(`${prefix}.cost.description`),
      },
    ],
    related: {
      href: "/shipping",
      label: t(`${prefix}.related.label`),
      description: t(`${prefix}.related.description`),
    },
  }
}

export function ReturnPolicyPage({
  content,
}: {
  content?: CmsPolicyPage | null
}) {
  const local = fallback()
  const props = content
    ? {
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
              description:
                content.related.description ?? local.related.description,
            }
          : local.related,
      }
    : local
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
