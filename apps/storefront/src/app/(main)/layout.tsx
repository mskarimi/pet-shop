import { Metadata } from "next"

import { retrieveCart } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import { getBaseURL } from "@lib/util/env"
import BottomNavigation from "@modules/layout/components/bottom-navigation"
import Footer from "@modules/layout/templates/footer"
import Nav from "@modules/layout/templates/nav"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
}

export default async function PageLayout(props: { children: React.ReactNode }) {
  const customer = await retrieveCustomer()
  const cart = await retrieveCart()

  return (
    <>
      <Nav customer={customer} />
      <div className="pb-24 md:pb-0">
        {props.children}
        <Footer />
      </div>
      <BottomNavigation customer={customer} cart={cart} />
    </>
  )
}
