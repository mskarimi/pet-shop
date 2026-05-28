import { Metadata } from "next"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { getIranRegion } from "@lib/data/regions"
import { t } from "@lib/i18n"
import { HomeView } from "@views/home"

export const metadata: Metadata = {
  title: t("metadata.home.title"),
  description: t("metadata.home.description"),
}

export default async function Home() {
  const region = await getIranRegion()

  if (!region) {
    return null
  }

  return <HomeView countryCode={IRAN_COUNTRY_CODE} region={region} />
}
