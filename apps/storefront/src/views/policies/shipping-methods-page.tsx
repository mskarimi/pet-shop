import { t } from "@lib/i18n"

import { PolicyPage } from "."

export function ShippingMethodsPage() {
  const prefix = "pages.shippingMethods"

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
      ]}
      stepsTitle={t(`${prefix}.process.title`)}
      steps={[
        t(`${prefix}.process.address`),
        t(`${prefix}.process.availability`),
        t(`${prefix}.process.review`),
        t(`${prefix}.process.preparation`),
        t(`${prefix}.process.delivery`),
      ]}
      notes={[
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
      ]}
      related={{
        href: "/returned",
        label: t(`${prefix}.related.label`),
        description: t(`${prefix}.related.description`),
      }}
    />
  )
}
