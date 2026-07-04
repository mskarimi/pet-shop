import { Metadata } from "next"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { t } from "@lib/i18n"
import { createQueryClient } from "@lib/react-query"
import { walletQueryOptions } from "@queries/wallet-options"
import { WalletView } from "@views/wallet"

export const metadata: Metadata = {
  title: t("metadata.wallet.title"),
  description: t("metadata.wallet.description"),
}

export default async function Wallet() {
  const queryClient = createQueryClient()
  const walletOptions = walletQueryOptions()

  await queryClient.prefetchQuery(walletOptions)

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WalletView />
    </HydrationBoundary>
  )
}
