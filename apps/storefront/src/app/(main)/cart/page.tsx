import { retrieveCart } from "@lib/data/cart"
import { t } from "@lib/i18n"
import { retrieveCustomer } from "@lib/data/customer"
import { CartView } from "@views/cart"
import { Metadata } from "next"
import { notFound } from "next/navigation"

export const metadata: Metadata = {
  title: t("metadata.cart.title"),
  description: t("metadata.cart.description"),
}

export default async function Cart() {
  const cart = await retrieveCart().catch((error) => {
    console.error(error)
    return notFound()
  })

  const customer = await retrieveCustomer()

  return <CartView cart={cart} customer={customer} />
}
