import { queryOptions } from "@tanstack/react-query"

import { listStoreCreditAccounts } from "@lib/data/wallet"

import { queryKeys } from "./keys"

export const walletQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.wallet.storeCreditAccounts,
    queryFn: () => listStoreCreditAccounts(),
  })
