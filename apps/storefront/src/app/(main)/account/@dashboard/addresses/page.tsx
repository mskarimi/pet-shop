import { Metadata } from "next"
import { notFound } from "next/navigation"

import { getIranRegion } from "@lib/data/regions"
import { retrieveCustomer } from "@lib/data/customer"
import { t } from "@lib/i18n"
import AddressBook from "@modules/account/components/address-book"

export const metadata: Metadata = {
  title: t("metadata.addresses.title"),
  description: t("metadata.addresses.description"),
}

export default async function Addresses() {
  const customer = await retrieveCustomer()
  const region = await getIranRegion()

  if (!customer || !region) {
    notFound()
  }

  return (
    <div className="w-full" data-testid="addresses-page-wrapper">
      <div className="mb-8 flex flex-col gap-y-4">
        <h1 className="text-2xl-semi">{t("account.shippingAddresses")}</h1>
        <p className="text-base-regular">{t("account.addressesIntro")}</p>
      </div>
      <AddressBook customer={customer} region={region} />
    </div>
  )
}
