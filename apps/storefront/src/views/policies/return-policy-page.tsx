import { t } from "@lib/i18n"

import { PolicyPage } from "."

export function ReturnPolicyPage() {
  const prefix = "pages.returnPolicy"

  return (
    <PolicyPage
      currentLabel={t(`${prefix}.title`)}
      eyebrow={t(`${prefix}.eyebrow`)}
      title={t(`${prefix}.title`)}
      description={t(`${prefix}.description`)}
      introductionTitle={t(`${prefix}.introduction.title`)}
      introduction={t(`${prefix}.introduction.description`)}
      breadcrumbs={[
        { label: t("navigation.home"), href: "/" },
        { label: t(`${prefix}.title`), current: true },
      ]}
      sections={[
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
      ]}
      stepsTitle={t(`${prefix}.request.title`)}
      steps={[
        t(`${prefix}.request.contact`),
        t(`${prefix}.request.order`),
        t(`${prefix}.request.images`),
        t(`${prefix}.request.guidance`),
      ]}
      notes={[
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
      ]}
      related={{
        href: "/shipping",
        label: t(`${prefix}.related.label`),
        description: t(`${prefix}.related.description`),
      }}
    />
  )
}
