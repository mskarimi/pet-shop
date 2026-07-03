import { t } from "@lib/i18n"
import { CartView } from "@views/cart"
import { Metadata } from "next"

export const metadata: Metadata = {
  title: t("metadata.cart.title"),
  description: t("metadata.cart.description"),
}

export default function Cart() {
  return <CartView />
}
