import { Metadata } from "next"
import { notFound } from "next/navigation"

import { getIranRegion } from "@lib/data/regions"
import { retrieveCustomer } from "@lib/data/customer"
import { t } from "@lib/i18n"
import ProfilePhone from "@modules/account//components/profile-phone"
import ProfileBillingAddress from "@modules/account/components/profile-billing-address"
import ProfileEmail from "@modules/account/components/profile-email"
import ProfileName from "@modules/account/components/profile-name"

export const metadata: Metadata = {
  title: t("metadata.profile.title"),
  description: t("metadata.profile.description"),
}

export default async function Profile() {
  const customer = await retrieveCustomer()
  const region = await getIranRegion()

  if (!customer || !region) {
    notFound()
  }

  return (
    <div className="w-full" data-testid="profile-page-wrapper">
      <div className="mb-8 flex flex-col gap-y-4">
        <h1 className="text-2xl-semi">{t("account.profile")}</h1>
        <p className="text-base-regular">{t("account.profileIntro")}</p>
      </div>
      <div className="flex flex-col gap-y-8 w-full">
        <ProfileName customer={customer} />
        <Divider />
        <ProfileEmail customer={customer} />
        <Divider />
        <ProfilePhone customer={customer} />
        <Divider />
        {/* <ProfilePassword customer={customer} />
        <Divider /> */}
        <ProfileBillingAddress customer={customer} regions={[region]} />
      </div>
    </div>
  )
}

const Divider = () => {
  return <div className="w-full h-px bg-gray-200" />
}
