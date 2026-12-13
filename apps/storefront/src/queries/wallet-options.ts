import { queryOptions } from "@tanstack/react-query"

import { retrieveCustomerWallet } from "@lib/data/wallet"

import { queryKeys } from "./keys"
import { runWithSessionEpoch } from "./session-cache"

export const walletQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.wallet.me,
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, () => retrieveCustomerWallet()),
  })
