import type { Metadata } from "next"

import { t } from "@lib/i18n"
import { ShippingMethodsPage } from "@views/policies/shipping-methods-page"

export const metadata: Metadata = {
  title: t("metadata.shippingMethods.title"),
  description: t("metadata.shippingMethods.description"),
}

export default function ShippingPage() {
  return <ShippingMethodsPage />
}
