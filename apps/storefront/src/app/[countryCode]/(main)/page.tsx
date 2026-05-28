import { Metadata } from "next"

import { getRegion } from "@lib/data/regions"
import { HomeView } from "@views/home"

export const metadata: Metadata = {
  title: "Pet Shop | Premium pet food, care, and essentials",
  description:
    "Shop a modern pet marketplace experience with curated food, treats, toys, care essentials, campaigns, and helpful pet-parent guides.",
}

export default async function Home(props: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await props.params
  const region = await getRegion(countryCode)

  if (!region) {
    return null
  }

  return <HomeView countryCode={countryCode} region={region} />
}
